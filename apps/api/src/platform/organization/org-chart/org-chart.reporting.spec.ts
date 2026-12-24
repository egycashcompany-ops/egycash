// The rules a reporting line must keep (P-ORG-4 §4.1), judged without a database.
import { describe, expect, it } from 'vitest';
import { ErrorCodes, superiorPlaceOf, type ReportingLine } from '@ecms/contracts';
import {
  boxesOf,
  indexOrgChart,
  placementEntries,
  type ChartInput,
  type ChartPlace,
} from './org-chart.groups';
import { judgeReportingLine, loopThrough, normalizeLine, refuseLine } from './org-chart.reporting';

const to = (
  toPlaceId: string | null,
  exceptions: ReportingLine['exceptions'] = [],
): ReportingLine => ({
  toPlaceId,
  isTop: false,
  exceptions,
});
const top: ReportingLine = { toPlaceId: null, isTop: true, exceptions: [] };
const lines = (record: Record<string, ReportingLine | null>) => new Map(Object.entries(record));

describe('superiorPlaceOf', () => {
  it('is the branch’s exception, else the line’s own; nobody at the top', () => {
    const line = to('head', [{ branchId: 'alex', toPlaceId: 'manager' }]);
    expect(superiorPlaceOf(line, 'alex')).toBe('manager');
    expect(superiorPlaceOf(line, 'cairo')).toBe('head');
    expect(superiorPlaceOf(line, null)).toBe('head');
    expect(superiorPlaceOf(top, 'alex')).toBeNull();
    expect(superiorPlaceOf(null, 'alex')).toBeNull();
    // Only an exception: everywhere else nothing is chosen.
    expect(superiorPlaceOf(to(null, line.exceptions), 'cairo')).toBeNull();
  });
});

describe('loopThrough', () => {
  it('finds none in a chart that ends', () => {
    expect(loopThrough('tech', lines({ tech: to('head'), head: to('gm'), gm: top }))).toBeNull();
    expect(loopThrough('tech', lines({ tech: to('head') }))).toBeNull();
  });

  it('names the jobs on the way round, in order', () => {
    const chart = lines({ tech: to('head'), head: to('gm'), gm: to('tech') });
    expect(loopThrough('tech', chart)).toEqual(['tech', 'head', 'gm']);
  });

  it('finds one that only a branch’s exception closes, on whichever box it is', () => {
    const chart = lines({
      tech: to('head'),
      head: to('gm', [{ branchId: 'alex', toPlaceId: 'tech' }]),
      gm: top,
    });
    expect(loopThrough('tech', chart)).toEqual(['tech', 'head']);
    // Another branch's exception does not combine with it.
    const apart = lines({
      tech: to(null, [{ branchId: 'cairo', toPlaceId: 'head' }]),
      head: to(null, [{ branchId: 'alex', toPlaceId: 'tech' }]),
    });
    expect(loopThrough('tech', apart)).toBeNull();
  });

  it('is not stopped by a loop elsewhere that the box only leads into', () => {
    const chart = lines({ tech: to('head'), head: to('gm'), gm: to('head') });
    expect(loopThrough('tech', chart)).toBeNull();
    expect(loopThrough('head', chart)).toEqual(['head', 'gm']);
  });
});

const ID = {
  gm: 'p-gm',
  head: 'p-head',
  tech: 'p-tech',
  stopped: 'p-stopped',
};
const chart = (
  over: Partial<Record<keyof typeof ID, ChartPlace['reporting']>> = {},
): ChartInput => {
  const at = new Date(0);
  const place = (key: keyof typeof ID, sectionCatalogId: string | null): ChartPlace => ({
    id: ID[key],
    jobTitleId: `j-${key}`,
    departmentCatalogId: 'it',
    sectionCatalogId,
    position: null,
    reporting: over[key] ?? null,
  });
  const names = { gm: 'المدير', head: 'رئيس القسم', tech: 'أخصائي', stopped: 'موقوفة' };
  return {
    departmentEntries: [
      { id: 'it', code: 'IT', name: { ar: 'التكنولوجيا', en: 'IT' }, status: 'active', version: 0 },
    ],
    sectionEntries: [
      {
        id: 'support',
        code: 'S',
        name: { ar: 'الدعم', en: 'Support' },
        status: 'active',
        version: 0,
        departmentCatalogId: 'it',
      },
      {
        id: 'misfiled',
        code: 'M',
        name: { ar: 'أخرى', en: 'Other' },
        status: 'active',
        version: 0,
        departmentCatalogId: 'hr',
      },
    ],
    departmentRows: [
      {
        id: 'row-it',
        code: 'D1',
        name: { ar: 'التكنولوجيا', en: 'IT' },
        catalogId: 'it',
        status: 'active',
        branchId: 'cairo',
        createdAt: at,
      },
      {
        id: 'row-free',
        code: 'D2',
        name: { ar: 'غير مربوطة', en: 'Free' },
        catalogId: null,
        status: 'active',
        branchId: 'cairo',
        createdAt: at,
      },
    ],
    sectionRows: [
      {
        id: 'row-support',
        code: 'S1',
        name: { ar: 'الدعم', en: 'Support' },
        catalogId: 'support',
        status: 'active',
        branchId: 'cairo',
        departmentId: 'row-it',
        createdAt: at,
      },
      {
        id: 'row-loose',
        code: 'S2',
        name: { ar: 'بدون ربط', en: 'Loose' },
        catalogId: null,
        status: 'active',
        branchId: 'cairo',
        departmentId: 'row-it',
        createdAt: at,
      },
      {
        id: 'row-misfiled',
        code: 'S3',
        name: { ar: 'أخرى', en: 'Other' },
        catalogId: 'misfiled',
        status: 'active',
        branchId: 'cairo',
        departmentId: 'row-it',
        createdAt: at,
      },
    ],
    branches: [
      { id: 'cairo', name: { ar: 'القاهرة', en: 'Cairo' } },
      { id: 'alex', name: { ar: 'الإسكندرية', en: 'Alexandria' } },
    ],
    jobs: (['gm', 'head', 'tech', 'stopped'] as const).map((key) => ({
      id: `j-${key}`,
      code: key,
      name: { ar: names[key], en: key },
      version: 0,
      status: key === 'stopped' ? ('inactive' as const) : ('active' as const),
    })),
    places: [
      place('gm', null),
      place('head', 'support'),
      place('tech', 'support'),
      place('stopped', 'support'),
    ],
  };
};

const judge = (key: keyof typeof ID, line: ReportingLine, input = chart()) => {
  const place = input.places.find((p) => p.id === ID[key]);
  if (place === undefined) throw new Error('no place');
  return refuseLine(place, line, input, boxesOf(input, indexOrgChart(input)));
};

describe('refuseLine', () => {
  it('takes a line to a box the chart shows, with an exception', () => {
    expect(judge('tech', to(ID.head, [{ branchId: 'alex', toPlaceId: ID.gm }]))).toBeNull();
    expect(judge('gm', top)).toBeNull();
    expect(judge('tech', to(null))).toBeNull();
  });

  it('refuses what a line cannot name', () => {
    const invalid = { code: ErrorCodes.REPORTING_TARGET_INVALID };
    expect(judge('tech', to(ID.tech))).toMatchObject(invalid);
    expect(judge('tech', to('gone'))).toMatchObject(invalid);
    expect(judge('tech', to(ID.stopped))).toMatchObject(invalid);
    expect(judge('tech', { ...top, toPlaceId: ID.head })).toMatchObject(invalid);
    expect(
      judge('tech', { ...top, exceptions: [{ branchId: 'alex', toPlaceId: ID.gm }] }),
    ).toMatchObject(invalid);
    expect(judge('tech', to(null, [{ branchId: 'luxor', toPlaceId: ID.gm }]))).toMatchObject(
      invalid,
    );
    const twice = [
      { branchId: 'alex', toPlaceId: ID.gm },
      { branchId: 'alex', toPlaceId: ID.head },
    ];
    expect(judge('tech', to(null, twice))).toMatchObject(invalid);
  });

  it('keeps a target, and a branch, that were stored and have stopped since', () => {
    const reporting = { ...to(ID.stopped, [{ branchId: 'closed', toPlaceId: ID.gm }]), version: 1 };
    const input = chart({ tech: reporting });
    expect(judge('tech', to(ID.stopped, reporting.exceptions), input)).toBeNull();
  });

  it('refuses a circle, naming its jobs', () => {
    const input = chart({ head: { ...to(ID.gm), version: 1 }, gm: { ...to(ID.tech), version: 1 } });
    expect(judge('tech', to(ID.head), input)).toEqual({
      code: ErrorCodes.REPORTING_LOOP,
      message: expect.any(String),
      details: expect.any(Array),
    });
    // Once in each language: the screen shows the reader's.
    const details = judge('tech', to(ID.head), input)?.details ?? [];
    expect(details.filter((job) => job.code === 'job.ar').map((job) => job.message)).toEqual([
      'أخصائي',
      'رئيس القسم',
      'المدير',
    ]);
    expect(details.filter((job) => job.code === 'job.en')).toHaveLength(3);
  });
});

describe('judgeReportingLine', () => {
  const input = chart({ tech: { ...to(ID.head), version: 3 } });
  const judge = (placeId: string, line: ReportingLine, basedOn: number) =>
    judgeReportingLine(input, boxesOf(input, indexOrgChart(input)), placeId, {
      toPlaceId: line.toPlaceId,
      isTop: line.isTop,
      exceptions: [...line.exceptions],
      basedOn,
    });

  it('finds the box at the version the form was opened on, and refuses another', () => {
    expect(judge(ID.tech.toUpperCase(), top, 3)).toMatchObject({
      place: { id: ID.tech },
      line: top,
    });
    expect(judge(ID.head, top, 0).place.id).toBe(ID.head);
    expect(() => judge(ID.tech, top, 2)).toThrow(/reload the chart/);
    expect(() => judge('gone', top, 0)).toThrow(/no longer/);
  });

  it('throws the refusal under its own code', () => {
    expect(() => judge(ID.head, to(ID.tech), 0)).toThrow(
      expect.objectContaining({ code: ErrorCodes.REPORTING_LOOP }) as Error,
    );
  });

  it('reads ids as the server holds them', () => {
    expect(normalizeLine(to('ABC', [{ branchId: 'DEF', toPlaceId: 'FED' }]))).toEqual(
      to('abc', [{ branchId: 'def', toPlaceId: 'fed' }]),
    );
  });
});

describe('placementEntries — a person’s own rows on the chart', () => {
  const entries = placementEntries(indexOrgChart(chart()));

  it('gives the department and section their rows stand for', () => {
    expect(entries('row-it', 'row-support')).toEqual({
      departmentCatalogId: 'it',
      sectionCatalogId: 'support',
    });
    expect(entries('row-it', null)).toEqual({ departmentCatalogId: 'it', sectionCatalogId: null });
  });

  it('reads a section nothing links, or another department’s, as directly under the department', () => {
    expect(entries('row-it', 'row-loose')?.sectionCatalogId).toBeNull();
    expect(entries('row-it', 'row-misfiled')?.sectionCatalogId).toBeNull();
    expect(entries('row-it', 'gone')?.sectionCatalogId).toBeNull();
  });

  it('is nowhere for a department the company list does not have', () => {
    expect(entries('row-free', null)).toBeNull();
    expect(entries('gone', null)).toBeNull();
  });
});
