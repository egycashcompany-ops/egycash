// The fold and the cascade — the two things the placement filters do that a reader can get wrong.
//
// The fold is the one that produced this file's second version: «الأمن» is one record per branch,
// eight in this company, and the dropdown listed all eight identically. It is one department to the
// company, so it is one choice here, standing for every branch copy in scope.
import { describe, expect, it } from 'vitest';
import { type OrgUnitOptionDto } from '@ecms/contracts';
import {
  departmentGroupsIn,
  departmentIdsFor,
  groupKeyOf,
  hasPlacementFilter,
  jobTitlesIn,
  jobTitlesPlacedFirst,
  keepJobTitlesAfter,
  keepJobTitlesIn,
  prunePlacement,
  sectionGroupsIn,
  sectionIdsFor,
  type PlacedJob,
} from './placement-filters';

const unit = (
  id: string,
  parentId: string | null,
  name: string,
  catalogId: string | null = `cat-${name}`,
): OrgUnitOptionDto => ({
  id,
  code: id.toUpperCase(),
  name: { ar: name, en: name },
  parentId,
  catalogId,
});

const BRANCH_A = 'branch-a';
const BRANCH_B = 'branch-b';
// «الأمن» in two sites, «الحركة» in one: three records, two departments.
const DEPARTMENTS = [
  unit('sec-a', BRANCH_A, 'الأمن'),
  unit('sec-b', BRANCH_B, 'الأمن'),
  unit('mov-a', BRANCH_A, 'الحركة'),
];
// «التشغيل» under each of the three, «الصيانة» under one.
const SECTIONS = [
  unit('ops-sec-a', 'sec-a', 'التشغيل'),
  unit('ops-sec-b', 'sec-b', 'التشغيل'),
  unit('ops-mov-a', 'mov-a', 'التشغيل'),
  unit('mnt-mov-a', 'mov-a', 'الصيانة'),
];

const at = (over: Partial<Parameters<typeof prunePlacement>[0]> = {}) => ({
  branchIds: [] as string[],
  departmentKeys: [] as string[],
  sectionKeys: [] as string[],
  jobTitleIds: [] as string[],
  ...over,
});

const SECURITY = groupKeyOf(DEPARTMENTS[0] as OrgUnitOptionDto);
const MOVEMENT = groupKeyOf(DEPARTMENTS[2] as OrgUnitOptionDto);
const OPERATIONS = groupKeyOf(SECTIONS[0] as OrgUnitOptionDto);

describe('one department, not one per branch', () => {
  /** THE FOLD. Three records, two names, two choices. */
  it('offers «الأمن» once though it exists in two sites', () => {
    const groups = departmentGroupsIn(DEPARTMENTS, []);
    expect(groups.map((g) => g.name.ar)).toEqual(['الأمن', 'الحركة']);
  });

  it('makes that one choice stand for every branch copy', () => {
    expect(departmentIdsFor(DEPARTMENTS, at({ departmentKeys: [SECURITY] }))).toEqual(['sec-a', 'sec-b']);
  });

  it('narrows the choice to the one copy in a chosen site', () => {
    expect(departmentIdsFor(DEPARTMENTS, at({ branchIds: [BRANCH_B], departmentKeys: [SECURITY] }))).toEqual([
      'sec-b',
    ]);
  });

  it('offers only the departments the chosen site actually has', () => {
    expect(departmentGroupsIn(DEPARTMENTS, [BRANCH_B]).map((g) => g.name.ar)).toEqual(['الأمن']);
  });

  /** A unit never linked to the catalog is still recognisably «الأمن» — folded by its name. */
  it('folds an unlinked copy in with its namesakes by name', () => {
    const withUnlinked = [...DEPARTMENTS, unit('sec-c', 'branch-c', 'الأمن', null)];
    // Unlinked keys by name, linked by catalog — two groups, because they cannot be proven the same.
    const groups = departmentGroupsIn(withUnlinked, []);
    expect(groups.filter((g) => g.name.ar === 'الأمن')).toHaveLength(2);
    expect(groupKeyOf(unit('x', null, 'الأمن', null))).toBe('name:الأمن');
  });

  it('sends nothing when no department is chosen', () => {
    expect(departmentIdsFor(DEPARTMENTS, at())).toEqual([]);
  });
});

describe('sections, folded the same way', () => {
  it('offers «التشغيل» once across a company-wide department', () => {
    const groups = sectionGroupsIn(SECTIONS, DEPARTMENTS, at({ departmentKeys: [SECURITY] }));
    expect(groups.map((g) => g.name.ar)).toEqual(['التشغيل']);
    expect(groups[0]?.ids).toEqual(['ops-sec-a', 'ops-sec-b']);
  });

  it('narrows to the chosen site’s copy when both site and department are chosen', () => {
    expect(
      sectionIdsFor(SECTIONS, DEPARTMENTS, at({ branchIds: [BRANCH_A], departmentKeys: [SECURITY], sectionKeys: [OPERATIONS] })),
    ).toEqual(['ops-sec-a']);
  });

  /** A site narrows sections even with no department chosen — not every section in the company. */
  it('offers the sections of every department in a chosen site', () => {
    const groups = sectionGroupsIn(SECTIONS, DEPARTMENTS, at({ branchIds: [BRANCH_A] }));
    expect(groups.map((g) => g.name.ar)).toEqual(['التشغيل', 'الصيانة']);
    expect(groups.find((g) => g.name.ar === 'التشغيل')?.ids).toEqual(['ops-sec-a', 'ops-mov-a']);
  });

  it('offers every section when nothing above it is chosen', () => {
    expect(sectionGroupsIn(SECTIONS, DEPARTMENTS, at())).toHaveLength(2);
  });
});

describe('what has to be dropped when the reader changes their mind', () => {
  /** THE ONE THAT MATTERS: a stale child would filter the list to nothing and say nothing. */
  it('drops a department the newly chosen site does not have, and a section only it had', () => {
    const maintenance = groupKeyOf(SECTIONS[3] as OrgUnitOptionDto);
    const next = prunePlacement(
      at({ branchIds: [BRANCH_B], departmentKeys: [MOVEMENT], sectionKeys: [maintenance] }),
      DEPARTMENTS,
      SECTIONS,
    );
    expect(next.departmentKeys).toEqual([]);
    expect(next.sectionKeys).toEqual([]);
  });

  /**
   * A section that is still real in the new scope is KEPT, even though the department it was
   * chosen under is gone: «التشغيل» exists in site B under «الأمن», so "التشغيل in site B" is a
   * narrowing that returns people. Dropping it would throw away a choice that still means something.
   */
  it('keeps a section that still exists in the new scope under another department', () => {
    const next = prunePlacement(
      at({ branchIds: [BRANCH_B], departmentKeys: [MOVEMENT], sectionKeys: [OPERATIONS] }),
      DEPARTMENTS,
      SECTIONS,
    );
    expect(next.departmentKeys).toEqual([]);
    expect(next.sectionKeys).toEqual([OPERATIONS]);
  });

  it('keeps a department the new site does have, and its section', () => {
    const next = prunePlacement(
      at({ branchIds: [BRANCH_B], departmentKeys: [SECURITY], sectionKeys: [OPERATIONS] }),
      DEPARTMENTS,
      SECTIONS,
    );
    expect(next.departmentKeys).toEqual([SECURITY]);
    expect(next.sectionKeys).toEqual([OPERATIONS]);
  });

  it('drops only the section when the department changes to one without it', () => {
    const maintenance = groupKeyOf(SECTIONS[3] as OrgUnitOptionDto);
    const next = prunePlacement(
      at({ departmentKeys: [SECURITY], sectionKeys: [maintenance] }),
      DEPARTMENTS,
      SECTIONS,
    );
    expect(next.departmentKeys).toEqual([SECURITY]);
    expect(next.sectionKeys).toEqual([]);
  });

  /** The job title hangs under nothing, so nothing the reader picks above it can invalidate it. */
  it('never touches the job title', () => {
    const next = prunePlacement(
      at({ branchIds: [BRANCH_B], departmentKeys: [MOVEMENT], jobTitleIds: ['job-1'] }),
      DEPARTMENTS,
      SECTIONS,
    );
    expect(next.jobTitleIds).toEqual(['job-1']);
  });
});

describe('whether the bar shows a reset', () => {
  it('says nothing is narrowed when nothing is chosen', () => {
    expect(hasPlacementFilter(at())).toBe(false);
  });

  it.each([['branchIds'], ['departmentKeys'], ['sectionKeys'], ['jobTitleIds']] as const)(
    'says something is narrowed when %s has a pick',
    (key) => {
      expect(hasPlacementFilter(at({ [key]: ['x'] }))).toBe(true);
    },
  );
});

// «هنخلي كل الفلترز multi زي checkbox كدا اقدر اختار اكتر من حاجه».
describe('several picks in one filter', () => {
  it('ORs the picks of one filter: two departments stand for every copy of both', () => {
    expect(departmentIdsFor(DEPARTMENTS, at({ departmentKeys: [SECURITY, MOVEMENT] })).sort()).toEqual(
      ['mov-a', 'sec-a', 'sec-b'],
    );
  });

  it('offers the departments of every chosen site, still once each', () => {
    expect(departmentGroupsIn(DEPARTMENTS, [BRANCH_A, BRANCH_B]).map((g) => g.name.ar)).toEqual([
      'الأمن',
      'الحركة',
    ]);
  });

  it('narrows the department picks to the chosen sites\' copies', () => {
    expect(
      departmentIdsFor(DEPARTMENTS, at({ branchIds: [BRANCH_B], departmentKeys: [SECURITY, MOVEMENT] })),
    ).toEqual(['sec-b']);
  });

  it('drops only the picks that no longer belong, and keeps the rest', () => {
    const next = prunePlacement(
      at({ branchIds: [BRANCH_B], departmentKeys: [SECURITY, MOVEMENT] }),
      DEPARTMENTS,
      SECTIONS,
    );
    expect(next.departmentKeys).toEqual([SECURITY]);
  });
});

// «لما اجي مثلا اعمل فلتر علي الاداره … فالوظيفه مش بيجبلي الحاجات المقتصره علي الاداره او القسم».
describe('the job filter follows the department and section filters (ADR-038 places)', () => {
  // «الحركة» (catalog mov) with its section «الصيانة» (catalog mov-mnt); «الأمن» (catalog sec).
  const MOV = 'catalog:mov';
  const MOV_MNT = 'catalog:mov-mnt';
  const SEC = 'catalog:sec';
  const job = (id: string, ...places: [string, string | null][]): PlacedJob => ({
    id,
    places: places.map(([departmentCatalogId, sectionCatalogId]) => ({ departmentCatalogId, sectionCatalogId })),
  });
  const DRIVER = job('driver', ['mov', null]);
  const MECHANIC = job('mechanic', ['mov', 'mov-mnt']);
  const GUARD = job('guard', ['sec', null]);
  const CLERK = job('clerk', ['mov', null], ['sec', null]);
  const NOWHERE = job('nowhere');
  const JOBS = [DRIVER, MECHANIC, GUARD, CLERK, NOWHERE];
  const ids = (jobs: readonly PlacedJob[]) => jobs.map((j) => j.id);

  it('offers every job while no department or section is chosen', () => {
    expect(ids(jobTitlesIn(JOBS, at()))).toEqual(ids(JOBS));
  });

  it('a department offers its own jobs and its sections\' jobs — and nothing placed nowhere', () => {
    expect(ids(jobTitlesIn(JOBS, at({ departmentKeys: [MOV] })))).toEqual(['driver', 'mechanic', 'clerk']);
  });

  it('a section offers its own jobs only', () => {
    expect(ids(jobTitlesIn(JOBS, at({ departmentKeys: [MOV], sectionKeys: [MOV_MNT] })))).toEqual(['mechanic']);
  });

  it('ORs the picks: two departments offer the jobs of both', () => {
    expect(ids(jobTitlesIn(JOBS, at({ departmentKeys: [MOV, SEC] })))).toEqual([
      'driver',
      'mechanic',
      'guard',
      'clerk',
    ]);
  });

  it('a department never linked to the company list narrows nothing: no place can name it', () => {
    expect(ids(jobTitlesIn(JOBS, at({ departmentKeys: [SEC, 'name:قديمة'] })))).toEqual(ids(JOBS));
  });

  it('an unlinked section falls back to its department', () => {
    expect(ids(jobTitlesIn(JOBS, at({ departmentKeys: [SEC], sectionKeys: ['name:قديم'] })))).toEqual([
      'guard',
      'clerk',
    ]);
  });

  it('keeps a job already picked on the list, so it is never ticked out of sight', () => {
    expect(ids(jobTitlesIn(JOBS, at({ departmentKeys: [SEC] }), ['driver']))).toEqual(['driver', 'guard', 'clerk']);
  });

  it('a linked section with no job placed in it falls back to its department', () => {
    expect(ids(jobTitlesIn(JOBS, at({ departmentKeys: [MOV], sectionKeys: ['catalog:mov-new'] })))).toEqual([
      'driver',
      'mechanic',
      'clerk',
    ]);
  });

  it('a linked department with no job placed in it narrows nothing', () => {
    expect(ids(jobTitlesIn(JOBS, at({ departmentKeys: ['catalog:empty'] })))).toEqual(ids(JOBS));
  });

  it('drops a picked job the new department does not hold, and keeps the rest', () => {
    const before = at({ departmentKeys: [MOV], jobTitleIds: ['guard', 'driver'] });
    expect(keepJobTitlesAfter(before, { ...before, departmentKeys: [SEC] }, JOBS)).toEqual(['guard']);
  });

  it('keeps every pick when only a job or the branch changed', () => {
    const before = at({ departmentKeys: [SEC], jobTitleIds: ['driver'] });
    expect(keepJobTitlesAfter(before, { ...before, jobTitleIds: ['driver', 'guard'] }, JOBS)).toEqual([
      'driver',
      'guard',
    ]);
    expect(keepJobTitlesAfter(before, { ...before, branchIds: [BRANCH_B] }, JOBS)).toEqual(['driver']);
  });

  it('keeps the picks while the job list has not loaded, and when nothing narrows', () => {
    expect(keepJobTitlesIn(['driver'], [], at({ departmentKeys: [SEC] }))).toEqual(['driver']);
    expect(keepJobTitlesIn(['nowhere'], JOBS, at())).toEqual(['nowhere']);
  });

  it('a form puts the placed jobs first and keeps the others — in the order they came', () => {
    const department = unit('mov-a', BRANCH_A, 'الحركة', 'mov');
    const split = jobTitlesPlacedFirst(JOBS, department, undefined);
    expect(ids(split.jobs)).toEqual(['driver', 'mechanic', 'clerk', 'guard', 'nowhere']);
    expect([...split.others]).toEqual(['guard', 'nowhere']);
    const maintenance = unit('mnt-mov-a', 'mov-a', 'الصيانة', 'mov-mnt');
    expect(ids(jobTitlesPlacedFirst(JOBS, department, maintenance).jobs)[0]).toBe('mechanic');
  });

  it('a form whose section holds no job puts its department\'s jobs first', () => {
    const department = unit('mov-a', BRANCH_A, 'الحركة', 'mov');
    const fresh = unit('new-mov-a', 'mov-a', 'جديد', 'mov-new');
    const split = jobTitlesPlacedFirst(JOBS, department, fresh);
    expect(ids(split.jobs)).toEqual(['driver', 'mechanic', 'clerk', 'guard', 'nowhere']);
    expect([...split.others]).toEqual(['guard', 'nowhere']);
  });

  it('a form with nothing chosen, an unlinked department, or one holding no job keeps the list as it came', () => {
    const unlinked = unit('old-a', BRANCH_A, 'قديمة', null);
    const holdingNone = unit('x-a', BRANCH_A, 'خالية', 'empty');
    for (const department of [undefined, unlinked, holdingNone]) {
      const split = jobTitlesPlacedFirst(JOBS, department, undefined);
      expect(ids(split.jobs)).toEqual(ids(JOBS));
      expect(split.others.size).toBe(0);
    }
  });
});
