// «البرمجيات والإصدارات» — what the page makes of each row, pure.
//
// Every verdict is the server's (`software-stack.logic.ts` in the API): the security status, the
// support status and the one recommendation per row arrive computed. What is decided here is only
// how the page SHOWS them — the tone of each badge, which rows count as a problem, and how the
// list is filtered and grouped — so the same row never reads differently in the figures above the
// list and in the list itself.
import {
  ADVISORY_SEVERITIES,
  SOFTWARE_CATEGORIES,
  SOFTWARE_CHECK_SOURCES,
  type SoftwareAdvisoryDto,
  type SoftwareCategory,
  type SoftwareCheckSource,
  type SoftwareComponentDto,
  type SoftwareRecommendation,
  type SoftwareRunsIn,
  type SoftwareSecurityStatus,
  type SoftwareStackDto,
  type SoftwareSupportStatus,
} from '@ecms/contracts';
import { type Tone } from '../../../../shared/ui';

/**
 * A row's security status as a badge. `low` is information rather than a warning (npm's own
 * reading of it); an advisory nobody has rated (`unrated`, every PyPI record) is not assumed to be
 * mild and warns like a moderate one.
 */
export const SECURITY_TONE: Readonly<Record<SoftwareSecurityStatus, Tone>> = {
  none: 'success',
  critical: 'danger',
  high: 'danger',
  unrated: 'warning',
  moderate: 'warning',
  low: 'info',
  waived: 'neutral',
  notChecked: 'neutral',
  notApplicable: 'neutral',
};

export const SUPPORT_TONE: Readonly<Record<SoftwareSupportStatus, Tone>> = {
  supported: 'success',
  endingSoon: 'warning',
  ended: 'danger',
  notTracked: 'neutral',
  notChecked: 'neutral',
};

export const RECOMMENDATION_TONE: Readonly<Record<SoftwareRecommendation, Tone>> = {
  upToDate: 'success',
  patch: 'info',
  minor: 'info',
  major: 'warning',
  planUpgrade: 'warning',
  deprecated: 'warning',
  securityUpdate: 'danger',
  unsupported: 'danger',
  notChecked: 'neutral',
  notReported: 'neutral',
  notTracked: 'neutral',
  managed: 'neutral',
};

type RowFacts = Pick<SoftwareComponentDto, 'devOnly' | 'optional' | 'configured'>;

/**
 * An optional component this deployment does not turn on (the OCR rows without
 * `NATIONAL_ID_OCR_URL`, ClamAV without `CLAMAV_HOST`): it is listed, because the repository
 * carries it, but nothing it says is a problem of THIS deployment.
 */
export const isDormant = (row: RowFacts): boolean =>
  row.optional !== null && row.configured === false;

/**
 * The tone a badge is drawn in, for this row. A development tool is not shipped, so it never reads
 * past a warning; a dormant optional component reads neutral whatever its facts are.
 */
export const shownTone = (tone: Tone, row: RowFacts): Tone => {
  if (isDormant(row)) return 'neutral';
  if (row.devOnly && tone === 'danger') return 'warning';
  return tone;
};

/** The «show» filter's values, and the figures above the list that set it. */
export const STACK_PROBLEMS = ['any', 'security', 'support', 'outdated', 'notChecked'] as const;
export type StackProblem = (typeof STACK_PROBLEMS)[number];

export const isStackProblem = (value: string): value is StackProblem =>
  (STACK_PROBLEMS as readonly string[]).includes(value);

const isActiveAdvisoryStatus = (status: SoftwareSecurityStatus): boolean =>
  (ADVISORY_SEVERITIES as readonly string[]).includes(status);

/**
 * Whether a row has the kind of problem asked about.
 *   • `security`   — an advisory against it that no waiver covers;
 *   • `support`    — support has ended or ends within six months, or its authors deprecated (npm)
 *                    or yanked (PyPI) the installed version — such a row's Support column may read
 *                    «لا يُتتبع», so the figure and the filter say «or the release stopped» too;
 *   • `outdated`   — the recommendation is a newer major version;
 *   • `notChecked` — some fact about it the last check did not cover;
 *   • `any`        — one of the first three. «Not checked» is not a problem of the software, so it
 *                    is its own view rather than part of «only problems».
 * A dormant optional component has none of them.
 */
export const hasProblem = (row: SoftwareComponentDto, kind: StackProblem): boolean => {
  if (isDormant(row)) return false;
  switch (kind) {
    case 'security':
      return isActiveAdvisoryStatus(row.security.status);
    case 'support':
      return (
        row.support.status === 'ended' || row.support.status === 'endingSoon' || row.deprecated
      );
    case 'outdated':
      return row.recommendation === 'major';
    case 'notChecked':
      return (
        row.security.status === 'notChecked' ||
        (row.security.status !== 'notApplicable' && !row.security.complete) ||
        row.support.status === 'notChecked' ||
        row.latest.status === 'notChecked'
      );
    case 'any':
      return (
        hasProblem(row, 'security') || hasProblem(row, 'support') || hasProblem(row, 'outdated')
      );
  }
};

export interface StackTotals {
  components: number;
  security: number;
  support: number;
  outdated: number;
  notChecked: number;
}

/** The figures above the list — over every row, so each is a view of the whole list. */
export const stackTotals = (rows: readonly SoftwareComponentDto[]): StackTotals => ({
  components: rows.length,
  security: rows.filter((row) => hasProblem(row, 'security')).length,
  support: rows.filter((row) => hasProblem(row, 'support')).length,
  outdated: rows.filter((row) => hasProblem(row, 'outdated')).length,
  notChecked: rows.filter((row) => hasProblem(row, 'notChecked')).length,
});

export interface StackFilters {
  q: string;
  category: SoftwareCategory | '';
  runsIn: SoftwareRunsIn | '';
  problems: StackProblem | '';
}

/**
 * The rows the filters keep. The search reads the brand name, the row's id and every package name
 * («ابحث بالاسم أو الحزمة»): an administrator who read `qs` in an advisory finds the row by it.
 * Filtering is here rather than on the server: the list is about ninety rows, all already loaded.
 */
export const filterRows = (
  rows: readonly SoftwareComponentDto[],
  filters: StackFilters,
): SoftwareComponentDto[] => {
  const q = filters.q.trim().toLowerCase();
  return rows.filter((row) => {
    if (filters.category !== '' && row.category !== filters.category) return false;
    if (filters.runsIn !== '' && !row.runsIn.includes(filters.runsIn)) return false;
    if (filters.problems !== '' && !hasProblem(row, filters.problems)) return false;
    if (q === '') return true;
    return (
      row.name.toLowerCase().includes(q) ||
      row.id.toLowerCase().includes(q) ||
      row.packages.some((name) => name.toLowerCase().includes(q))
    );
  });
};

export interface StackGroup {
  category: SoftwareCategory;
  rows: SoftwareComponentDto[];
}

/** One group per category that has rows, in `SOFTWARE_CATEGORIES` order, each sorted by name. */
export const groupByCategory = (rows: readonly SoftwareComponentDto[]): StackGroup[] =>
  SOFTWARE_CATEGORIES.flatMap((category) => {
    const inCategory = rows
      .filter((row) => row.category === category)
      .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
    return inCategory.length === 0 ? [] : [{ category, rows: inCategory }];
  });

/**
 * A check is waiting or running — the page asks again every few seconds until it is over, and the
 * button stays busy. Both leases expire on the server (15 and 10 minutes), so this ends by itself
 * even if the worker died mid-run.
 */
export const checkInFlight = (dto: SoftwareStackDto | undefined): boolean =>
  dto !== undefined && (dto.check.requestedAt !== null || dto.check.running);

/**
 * What the page's polite live region holds next, from the SERVER's word on a check (`checkInFlight`)
 * — never from «فحص الآن» being on its way, which a refusal (409, 429) or a failed request ends
 * with no check at all. Emptied when a check starts, so the next «اكتمل الفحص» is a change a screen
 * reader announces again; said when one this page followed ends; otherwise left as it is.
 */
export const announcementAfter = (
  wasInFlight: boolean,
  inFlight: boolean,
  current: string,
  finished: string,
): string => {
  if (inFlight) return '';
  if (wasInFlight) return finished;
  return current;
};

/**
 * A left-to-right value inside a sentence (LRI … PDI). An Arabic sentence otherwise reorders it:
 * «عبر @babel/traverse» shows as «babel/traverse@ عبر», «^7.8.5» as «7.8.5^», «7.0.0-rc.1» as
 * «rc.1-7.0.0». For text with no element of its own to carry `dir="ltr"` — a translated sentence's
 * parameter, a `title`.
 */
export const ltrIsolate = (text: string): string => `\u2066${text}\u2069`;

/** The sources that failed for at least one item in the last check, in the contract's order. */
export const failedSources = (dto: SoftwareStackDto | undefined): SoftwareCheckSource[] => {
  const sources = dto?.check.sources ?? null;
  if (sources === null) return [];
  return SOFTWARE_CHECK_SOURCES.filter((source) => sources[source].failed > 0);
};

/** Worst first; a waived advisory after every active one; then by id, so the order is stable. */
export const sortAdvisories = (advisories: readonly SoftwareAdvisoryDto[]): SoftwareAdvisoryDto[] =>
  [...advisories].sort((a, b) => {
    const waived = Number(a.waivedUntil !== null) - Number(b.waivedUntil !== null);
    if (waived !== 0) return waived;
    const rank = ADVISORY_SEVERITIES.indexOf(a.severity) - ADVISORY_SEVERITIES.indexOf(b.severity);
    return rank !== 0 ? rank : a.id.localeCompare(b.id, 'en');
  });
