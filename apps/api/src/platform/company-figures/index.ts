// Company figures — the seam a company-wide screen reads every module's numbers through.
//
// A module may not read another module's collections (CONTRIBUTING §5), so the module that OWNS a
// figure computes it and registers it here; the reader asks this file and never learns where a
// number came from. Same shape as the directory's lookups and the approvals' request types.
//
// Two rules the reader depends on:
//   - A group that fails makes its keys `unavailable`. It never becomes a zero: «0 شحنة» and
//     «تعذر حساب الشحنات» are different news to a general manager.
//   - A group is asked only when one of its keys is wanted, so a screen that shows one department
//     does not run the other seven's queries.
import {
  type CompanyFigureBranch,
  type CompanyFigureKey,
  type CompanyFigureReading,
  type CompanyFigureValue,
} from '@ecms/contracts';
import { logger } from '../../infrastructure/logging/logger';

export interface CompanyFiguresWindow {
  /** First Cairo day of the period, 'YYYY-MM-DD'. */
  from: string;
  /** Last Cairo day of the period, inclusive. */
  to: string;
  /** One clock for the whole request, so two groups never disagree about what «today» is. */
  now: Date;
}

export interface CompanyFigureGroup {
  moduleId: string;
  keys: readonly CompanyFigureKey[];
  read: (window: CompanyFiguresWindow) => Promise<CompanyFigureReading[]>;
}

export interface CompanyFigureDay {
  /** Cairo day, 'YYYY-MM-DD'. */
  day: string;
  byBranch: { branchId: string | null; value: number }[];
}

export type CompanyFigureSeries = (window: CompanyFiguresWindow) => Promise<CompanyFigureDay[]>;

export interface CompanyFigures {
  readings: Map<CompanyFigureKey, CompanyFigureReading>;
  unavailable: CompanyFigureKey[];
}

// ── Building a reading ──────────────────────────────────────────────────────

/** Adds figures up; `of` stays null when none of them has one. */
export const sumFigures = (rows: readonly CompanyFigureValue[]): CompanyFigureValue => ({
  value: rows.reduce((sum, row) => sum + row.value, 0),
  of: rows.every((row) => row.of === null)
    ? null
    : rows.reduce((sum, row) => sum + (row.of ?? 0), 0),
});

/** One number for the whole company, with no branches under it. */
export const companyReading = (key: CompanyFigureKey, value: number): CompanyFigureReading => ({
  key,
  total: { value, of: null },
  byBranch: null,
  money: [],
  filedUnder: [],
});

/** A figure split by branch; the company's total is its rows added up, the unplaced included. */
export const branchReading = (
  key: CompanyFigureKey,
  byBranch: CompanyFigureBranch[],
): CompanyFigureReading => ({
  key,
  total: sumFigures(byBranch),
  byBranch,
  money: [],
  filedUnder: [],
});

/** `BaseRepository.countBy`'s rows as a branch figure. */
export const branchCounts = (
  key: CompanyFigureKey,
  rows: readonly { id: string | null; count: number }[],
): CompanyFigureReading =>
  branchReading(
    key,
    rows.map((row) => ({ branchId: row.id, value: row.count, of: null })),
  );

// ── The registry ────────────────────────────────────────────────────────────

const groups: CompanyFigureGroup[] = [];
const series = new Map<CompanyFigureKey, CompanyFigureSeries>();

/** Called once per group, when the owning module's manifest loads. */
export const registerCompanyFigures = (group: CompanyFigureGroup): void => {
  const taken = groups.flatMap((g) => g.keys).filter((key) => group.keys.includes(key));
  if (taken.length > 0) {
    throw new Error(`company figure registered twice: ${taken.join(', ')} (${group.moduleId})`);
  }
  groups.push(group);
};

/** The day-by-day form of one figure, for a chart. */
export const registerCompanyFigureSeries = (
  key: CompanyFigureKey,
  read: CompanyFigureSeries,
): void => {
  series.set(key, read);
};

export const registeredCompanyFigureKeys = (): CompanyFigureKey[] => groups.flatMap((g) => g.keys);

export const collectCompanyFigures = async (
  window: CompanyFiguresWindow,
  wanted: readonly CompanyFigureKey[],
): Promise<CompanyFigures> => {
  const asked = groups.filter((group) => group.keys.some((key) => wanted.includes(key)));
  const settled = await Promise.allSettled(asked.map(async (group) => group.read(window)));
  const readings = new Map<CompanyFigureKey, CompanyFigureReading>();
  settled.forEach((result, index) => {
    if (result.status === 'fulfilled') {
      for (const reading of result.value) {
        if (wanted.includes(reading.key)) readings.set(reading.key, reading);
      }
      return;
    }
    logger.error(
      { err: result.reason as unknown, moduleId: asked[index]?.moduleId },
      'company figures: a group failed',
    );
  });
  // Whatever was wanted and did not arrive — its group failed, or its module is not loaded.
  return { readings, unavailable: wanted.filter((key) => !readings.has(key)) };
};

/** The day-by-day figure, or null when it could not be computed. */
export const collectCompanyFigureSeries = async (
  key: CompanyFigureKey,
  window: CompanyFiguresWindow,
): Promise<CompanyFigureDay[] | null> => {
  const read = series.get(key);
  if (read === undefined) return null;
  try {
    return await read(window);
  } catch (err) {
    logger.error({ err, key }, 'company figures: a series failed');
    return null;
  }
};
