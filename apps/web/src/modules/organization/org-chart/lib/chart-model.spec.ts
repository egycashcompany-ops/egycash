import { describe, expect, it } from 'vitest';
import { type OrgChartDto, type OrgChartJobDto, type OrgStructure } from '@ecms/contracts';
import {
  boxChoices,
  boxesWithoutLine,
  columnsOf,
  departmentsIn,
  dropIndex,
  isPlacedAt,
  moveTargets,
  otherPlaceLabels,
  pickDepartment,
  pickStructure,
  placeAt,
  placesAfter,
  reorderedIds,
  sameOrder,
  type StructureDepartment,
} from './chart-model';

const OPS = 'a'.repeat(24);
const SEC = 'b'.repeat(24);
const TREASURY = 'c'.repeat(24);
const COUNTING = 'd'.repeat(24);

const ops: StructureDepartment = {
  key: `catalog:${OPS}`,
  structure: 'branches',
  departmentCatalogId: OPS,
  editable: true,
  name: { ar: 'العمليات', en: 'Operations' },
  branches: [],
  linkedBranchIds: [],
  sections: [
    {
      key: `catalog:${TREASURY}`,
      sectionCatalogId: TREASURY,
      editable: true,
      name: { ar: 'الخزينة', en: 'Treasury' },
      branches: [],
      catalogVersion: 0,
    },
    {
      key: 'name:قديم',
      sectionCatalogId: null,
      editable: false,
      name: { ar: 'قديم', en: 'Old' },
      branches: [],
      catalogVersion: null,
    },
    {
      key: `catalog:${COUNTING}`,
      sectionCatalogId: COUNTING,
      editable: true,
      name: { ar: 'العد', en: 'Counting' },
      branches: [],
      catalogVersion: 0,
    },
  ],
};
const sec: StructureDepartment = {
  ...ops,
  key: `catalog:${SEC}`,
  departmentCatalogId: SEC,
  name: { ar: 'الأمن', en: 'Security' },
  sections: [],
};

const inBranches = (departmentCatalogId: string, sectionCatalogId: string | null) => ({
  structure: 'branches' as const,
  departmentCatalogId,
  sectionCatalogId,
});

const job = (id: string, places: OrgChartJobDto['places']): OrgChartJobDto => ({
  id,
  code: id.toUpperCase(),
  name: { ar: id, en: id },
  version: 3,
  places,
});

describe('the org chart page model (P-ORG-3)', () => {
  it('opens the asked tile, else the first', () => {
    expect(pickDepartment([ops, sec], `catalog:${SEC}`)?.key).toBe(sec.key);
    expect(pickDepartment([ops, sec], 'catalog:gone')?.key).toBe(ops.key);
    expect(pickDepartment([ops, sec], null)?.key).toBe(ops.key);
    expect(pickDepartment([], null)).toBeNull();
  });

  it('puts each job in its columns, skipping places that are not shown, and counts jobs once', () => {
    const driver = job('driver', [
      { id: 'place', structure: 'branches', reporting: null, departmentCatalogId: OPS, sectionCatalogId: null, shown: true, position: null },
      { id: 'place', structure: 'branches', reporting: null, departmentCatalogId: OPS, sectionCatalogId: TREASURY, shown: true, position: null },
      { id: 'place', structure: 'branches', reporting: null, departmentCatalogId: SEC, sectionCatalogId: null, shown: true, position: null },
    ]);
    const hidden = job('hidden', [
      { id: 'place', structure: 'branches', reporting: null, departmentCatalogId: OPS, sectionCatalogId: COUNTING, shown: false, position: null },
    ]);
    const columns = columnsOf(ops, [driver, hidden]);
    expect(columns.direct.map((j) => j.id)).toEqual(['driver']);
    expect(columns.bySection.get(TREASURY)?.map((j) => j.id)).toEqual(['driver']);
    expect(columns.bySection.get(COUNTING)).toBeUndefined();
    expect(columns.jobCount).toBe(1);
  });

  it('offers moves to «directly under» and the editable sections only', () => {
    expect(moveTargets(ops).map((t) => t.sectionCatalogId)).toEqual([null, TREASURY, COUNTING]);
  });

  it('sends the whole set after one change, keeping stopped places and merging a move onto an existing one', () => {
    const driver = job('driver', [
      { id: 'place', structure: 'branches', reporting: null, departmentCatalogId: OPS, sectionCatalogId: TREASURY, shown: true, position: null },
      { id: 'place', structure: 'branches', reporting: null, departmentCatalogId: OPS, sectionCatalogId: COUNTING, shown: true, position: null },
      { id: 'place', structure: 'branches', reporting: null, departmentCatalogId: SEC, sectionCatalogId: null, shown: false, position: null },
    ]);
    expect(
      placesAfter(driver, { kind: 'move', structure: 'branches', departmentCatalogId: OPS, from: TREASURY, to: COUNTING }),
    ).toEqual([
      { structure: 'branches', departmentCatalogId: OPS, sectionCatalogId: COUNTING },
      { structure: 'branches', departmentCatalogId: SEC, sectionCatalogId: null },
    ]);
    expect(
      placesAfter(driver, { kind: 'remove', structure: 'branches', departmentCatalogId: OPS, sectionCatalogId: TREASURY }),
    ).toHaveLength(2);
    expect(
      placesAfter(driver, { kind: 'add', structure: 'branches', departmentCatalogId: OPS, sectionCatalogId: null }),
    ).toHaveLength(4);
    expect(isPlacedAt(driver, inBranches(OPS, COUNTING))).toBe(true);
    expect(isPlacedAt(driver, inBranches(OPS, null))).toBe(false);
  });

  it("names a job's other places for the add dialog", () => {
    const chart: OrgChartDto = { headOfficeBranchId: null, departments: [ops, sec], jobs: [] };
    const driver = job('driver', [
      { id: 'place', structure: 'branches', reporting: null, departmentCatalogId: OPS, sectionCatalogId: TREASURY, shown: true, position: null },
      { id: 'place', structure: 'branches', reporting: null, departmentCatalogId: SEC, sectionCatalogId: null, shown: true, position: null },
    ]);
    expect(
      otherPlaceLabels(driver, chart, 'ar', inBranches(SEC, null)),
    ).toEqual(['العمليات › الخزينة']);
  });

  // «لما باجي أشد حاجة عشان أغير ترتيبها» (§5.7).
  it('orders a column by position, unpositioned places after, else in the chart\'s job order', () => {
    const at = (position: number | null, sectionCatalogId: string | null = null) => ({
      id: 'place',
      structure: 'branches' as const,
      reporting: null,
      departmentCatalogId: OPS,
      sectionCatalogId,
      shown: true,
      position,
    });
    const senior = job('senior', [at(1), at(null, TREASURY)]);
    const manager = job('manager', [at(0), at(0, TREASURY)]);
    const consultant = job('consultant', [at(null)]);
    const analyst = job('analyst', [at(null)]);
    const columns = columnsOf(ops, [consultant, senior, analyst, manager]);
    expect(columns.direct.map((j) => j.id)).toEqual(['manager', 'senior', 'consultant', 'analyst']);
    // Each column on its own: in Treasury the manager is first, the senior unpositioned after it.
    expect(columns.bySection.get(TREASURY)?.map((j) => j.id)).toEqual(['manager', 'senior']);
  });

  it('moves a job to the index it is to have, and reads a drop above or below a row', () => {
    const ids = ['a', 'b', 'c', 'd'];
    expect(reorderedIds(ids, 'c', 0)).toEqual(['c', 'a', 'b', 'd']);
    expect(reorderedIds(ids, 'a', 3)).toEqual(['b', 'c', 'd', 'a']);
    expect(reorderedIds(ids, 'a', 99)).toEqual(['b', 'c', 'd', 'a']);
    expect(reorderedIds(ids, 'x', 0)).toEqual(ids);
    // Dropped on the upper half of «b» → before it; on its lower half → after it.
    expect(reorderedIds(ids, 'd', dropIndex(ids, 'd', 1, false))).toEqual(['a', 'd', 'b', 'c']);
    expect(reorderedIds(ids, 'a', dropIndex(ids, 'a', 1, true))).toEqual(['b', 'a', 'c', 'd']);
    // Dropped on itself, either half: no change.
    expect(sameOrder(reorderedIds(ids, 'b', dropIndex(ids, 'b', 1, false)), ids)).toBe(true);
    expect(sameOrder(reorderedIds(ids, 'b', dropIndex(ids, 'b', 1, true)), ids)).toBe(true);
    // Just below the row before it, or just above the row after it: no change either.
    expect(sameOrder(reorderedIds(ids, 'b', dropIndex(ids, 'b', 0, true)), ids)).toBe(true);
    expect(sameOrder(reorderedIds(ids, 'b', dropIndex(ids, 'b', 2, false)), ids)).toBe(true);
  });
});

describe('reporting lines on the page (P-ORG-4)', () => {
  const above = {
    placeId: 'p-above',
    jobTitleId: 'above',
    job: { ar: 'أعلى', en: 'above' },
    department: { ar: 'العمليات', en: 'Operations' },
    section: null,
    structure: null,
    shown: true,
  };
  const at = (
    id: string,
    departmentCatalogId: string,
    sectionCatalogId: string | null,
    over: Partial<OrgChartJobDto['places'][number]> = {},
  ): OrgChartJobDto['places'][number] => ({
    id,
    structure: 'branches',
    departmentCatalogId,
    sectionCatalogId,
    shown: true,
    position: null,
    reporting: null,
    ...over,
  });

  it('counts the department’s shown boxes with no line; the top is one, an exception alone is not', () => {
    const line = { isTop: false, targets: [], exceptions: [], version: 1 };
    const jobs = [
      job('none', [at('p1', OPS, null), at('p2', SEC, null)]),
      job('set', [at('p3', OPS, null, { reporting: { ...line, targets: [above] } })]),
      job('top', [at('p4', OPS, null, { reporting: { ...line, isTop: true } })]),
      job('exceptionOnly', [
        at('p5', OPS, TREASURY, {
          reporting: {
            ...line,
            exceptions: [{ branchId: 'b1', branch: { ar: 'طنطا', en: 'Tanta' }, targets: [above] }],
          },
        }),
      ]),
      job('stopped', [at('p6', OPS, COUNTING, { shown: false })]),
    ];
    expect(boxesWithoutLine(ops, jobs)).toBe(2);
    expect(boxesWithoutLine({ ...ops, departmentCatalogId: null }, jobs)).toBe(0);
  });

  it('offers every shown box but its own, its department’s first, each told from another of its title', () => {
    const chart: OrgChartDto = {
      headOfficeBranchId: null,
      departments: [sec, ops],
      jobs: [
        job('guard', [at('p-guard', SEC, null)]),
        job('driver', [at('p-direct', OPS, null), at('p-treasury', OPS, TREASURY)]),
        job('clerk', [at('p-stopped', OPS, COUNTING, { shown: false })]),
      ],
    };
    expect(boxChoices(chart, { placeId: 'p-direct', structure: 'branches', departmentCatalogId: OPS }, 'ar')).toEqual([
      { placeId: 'p-treasury', label: 'driver — العمليات › الخزينة' },
      { placeId: 'p-guard', label: 'guard — الأمن' },
    ]);
  });

  it('finds the job’s own box in a column', () => {
    const driver = job('driver', [at('p-direct', OPS, null), at('p-treasury', OPS, TREASURY)]);
    expect(placeAt(driver, ops, TREASURY)?.id).toBe('p-treasury');
    expect(placeAt(driver, ops, COUNTING)).toBeUndefined();
    expect(placeAt(driver, { ...ops, departmentCatalogId: null }, null)).toBeUndefined();
  });
});

// «المهندسين (المقر الرئيسي) ليه هيكل .. وباقى الأفرع ليهم هيكل مختلف (بس واحد للأفرع)» (§12).
describe('two structures', () => {
  const HQ = { id: 'hq', name: { ar: 'المهندسين', en: 'Mohandessin' } };
  const TANTA = { id: 'tanta', name: { ar: 'طنطا', en: 'Tanta' } };
  const [treasury, , counting] = ops.sections;
  if (treasury === undefined || counting === undefined) throw new Error('fixture');
  const at = (
    structure: OrgStructure,
    id: string,
    sectionCatalogId: string | null = null,
  ): OrgChartJobDto['places'][number] => ({
    ...inBranches(OPS, sectionCatalogId),
    id,
    structure,
    shown: true,
    position: null,
    reporting: null,
  });
  const chart: OrgChartDto = {
    headOfficeBranchId: HQ.id,
    departments: [
      {
        ...ops,
        branches: [HQ, TANTA],
        linkedBranchIds: [HQ.id, TANTA.id],
        sections: [
          { ...treasury, branches: [HQ, TANTA] },
          { ...counting, branches: [HQ] },
        ],
      },
      { ...sec, branches: [HQ], linkedBranchIds: [HQ.id] },
    ],
    jobs: [
      job('driver', [at('headOffice', 'hq-driver'), at('branches', 'br-driver')]),
      job('cfo', [at('headOffice', 'hq-cfo')]),
      job('branchManager', [at('branches', 'br-manager')]),
    ],
  };
  const inHeadOffice = departmentsIn(chart, 'headOffice');
  const inTheBranches = departmentsIn(chart, 'branches');

  it('opens on the head office’s, and on the only one while the company has none', () => {
    expect(pickStructure(chart, null)).toBe('headOffice');
    expect(pickStructure(chart, 'branches')).toBe('branches');
    expect(pickStructure(chart, 'anything')).toBe('headOffice');
    expect(pickStructure({ headOfficeBranchId: null }, 'headOffice')).toBe('branches');
  });

  it('shows each its own departments, sections and branches', () => {
    expect(inHeadOffice.map((d) => d.key)).toEqual([ops.key, sec.key]);
    expect(inTheBranches.map((d) => d.key)).toEqual([ops.key]);
    expect(inHeadOffice[0]?.sections.map((s) => s.key)).toEqual([treasury.key, counting.key]);
    expect(inTheBranches[0]?.sections.map((s) => s.key)).toEqual([treasury.key]);
    expect(inTheBranches[0]).toMatchObject({ branches: [TANTA], linkedBranchIds: [TANTA.id] });
  });

  it('shows each its own jobs, and counts its own boxes without a line', () => {
    const direct = (department = inHeadOffice[0]): string[] =>
      department === undefined ? [] : columnsOf(department, chart.jobs).direct.map((j) => j.id);
    expect(direct()).toEqual(['driver', 'cfo']);
    expect(direct(inTheBranches[0])).toEqual(['driver', 'branchManager']);
    expect(boxesWithoutLine(inTheBranches[0] ?? { ...ops, structure: 'branches' }, chart.jobs)).toBe(2);
  });

  it('an edit in one leaves the job’s place in the other', () => {
    const [driver] = chart.jobs;
    if (driver === undefined) throw new Error('fixture');
    expect(
      placesAfter(driver, {
        kind: 'remove',
        structure: 'branches',
        departmentCatalogId: OPS,
        sectionCatalogId: null,
      }),
    ).toEqual([{ ...inBranches(OPS, null), structure: 'headOffice' }]);
  });

  it('offers the boxes of both to answer to, its own structure’s first, and says which is which', () => {
    const own = { placeId: 'br-manager', structure: 'branches' as const, departmentCatalogId: OPS };
    expect(boxChoices(chart, own, 'ar').map((box) => box.label)).toEqual([
      'driver — العمليات (الفروع)',
      'cfo — العمليات (المقر الرئيسي)',
      'driver — العمليات (المقر الرئيسي)',
    ]);
  });
});
