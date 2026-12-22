// The group editor's lists once branches are chosen (`lib/branch-lists.ts`, design §4.9):
// «كل حاجه تكون موجوده للفرع المختار بس ولو حطيت اكتر من فرع تظهر اللي موجوده فالافرع دي بس».
//
// Three invented branches. Cairo has «الحركة» with «الصيانة» only, «الأمن» and «إدارة العمليات»;
// Maadi has «الأمن» only; Alexandria has «الحركة» with «الصيانة», «التشغيل» and «الورش», «الأمن»,
// «الخزينة» with «العد», and «الإدارية», a department never linked to the company list.
import { describe, expect, it } from 'vitest';
import {
  type JobTitleOptionDto,
  type OrgUnitOptionDto,
  type StatusOfficerJobHoldingDto,
} from '@ecms/contracts';
import { departmentChoicesAt, jobTitlesAt, sectionChoicesAt } from './lib/branch-lists';

const unit = (
  id: string,
  ar: string,
  parentId: string | null,
  catalogId: string | null,
): OrgUnitOptionDto => ({ id, code: id, name: { ar, en: id }, parentId, catalogId });

const CAIRO = 'b-cairo';
const MAADI = 'b-maadi';
const ALEX = 'b-alex';

const departments = [
  unit('c-mov', 'الحركة', CAIRO, 'mov'),
  unit('c-sec', 'الأمن', CAIRO, 'sec'),
  unit('c-ops', 'إدارة العمليات', CAIRO, 'ops'),
  unit('m-sec', 'الأمن', MAADI, 'sec'),
  unit('a-mov', 'الحركة', ALEX, 'mov'),
  unit('a-sec', 'الأمن', ALEX, 'sec'),
  unit('a-trs', 'الخزينة', ALEX, 'trs'),
  unit('a-adm', 'الإدارية', ALEX, null),
];

const sections = [
  unit('c-mnt', 'الصيانة', 'c-mov', 'mnt'),
  unit('a-mnt', 'الصيانة', 'a-mov', 'mnt'),
  unit('a-run', 'التشغيل', 'a-mov', 'run'),
  unit('a-wrk', 'الورش', 'a-mov', 'wrk'),
  unit('a-cnt', 'العد', 'a-trs', 'cnt'),
];

const job = (id: string, places: JobTitleOptionDto['places'] = []): JobTitleOptionDto => ({
  ...unit(id, id, null, null),
  places,
});

const jobs = [
  job('driver', [{ departmentCatalogId: 'mov', sectionCatalogId: null }]),
  job('mechanic', [{ departmentCatalogId: 'mov', sectionCatalogId: 'mnt' }]),
  job('coordinator', [{ departmentCatalogId: 'mov', sectionCatalogId: 'run' }]),
  job('guard', [{ departmentCatalogId: 'sec', sectionCatalogId: null }]),
  job('supervisor', [{ departmentCatalogId: 'sec', sectionCatalogId: null }]),
  job('treasurer', [{ departmentCatalogId: 'trs', sectionCatalogId: null }]),
  job('counter', [{ departmentCatalogId: 'trs', sectionCatalogId: 'cnt' }]),
  job('accountant'),
  job('specialist'),
];

// Placed nowhere, and held: Cairo's operations people are specialists, Alexandria's admin people
// accountants.
const holdings: StatusOfficerJobHoldingDto[] = [
  { branchId: CAIRO, departmentId: 'c-ops', sectionId: null, jobTitleId: 'specialist' },
  { branchId: ALEX, departmentId: 'a-adm', sectionId: null, jobTitleId: 'accountant' },
];

const names = (groups: readonly { name: { ar: string } }[]): string[] =>
  groups.map((g) => g.name.ar);

const jobsAt = (
  branchIds: string[],
  departmentKeys: string[] = [],
  sectionKeys: string[] = [],
  picked: string[] = [],
): string[] =>
  jobTitlesAt(
    jobs,
    { departments, sections },
    holdings,
    { branchIds, departmentKeys, sectionKeys },
    picked,
  ).map((j) => j.id);

describe('with no branch chosen', () => {
  it('offers the whole company, as before', () => {
    expect(names(departmentChoicesAt(departments, [], []))).toEqual([
      'إدارة العمليات',
      'الإدارية',
      'الأمن',
      'الحركة',
      'الخزينة',
    ]);
    expect(
      names(sectionChoicesAt(sections, departments, { branchIds: [], departmentKeys: [] }, [])),
    ).toEqual(['التشغيل', 'الصيانة', 'العد', 'الورش']);
    expect(jobsAt([])).toEqual(jobs.map((j) => j.id));
    // The jobs placed under a chosen department, wherever it is.
    expect(jobsAt([], ['catalog:mov'])).toEqual(['driver', 'mechanic', 'coordinator']);
  });
});

describe('with one branch chosen', () => {
  it('offers only what Maadi has: «الأمن», no section, and the security jobs', () => {
    expect(names(departmentChoicesAt(departments, [MAADI], []))).toEqual(['الأمن']);
    expect(
      sectionChoicesAt(sections, departments, { branchIds: [MAADI], departmentKeys: [] }, []),
    ).toEqual([]);
    expect(jobsAt([MAADI])).toEqual(['guard', 'supervisor']);
  });

  it('offers Cairo its own departments, sections and jobs — a job held there included', () => {
    expect(names(departmentChoicesAt(departments, [CAIRO], []))).toEqual([
      'إدارة العمليات',
      'الأمن',
      'الحركة',
    ]);
    expect(
      names(
        sectionChoicesAt(sections, departments, { branchIds: [CAIRO], departmentKeys: [] }, []),
      ),
    ).toEqual(['الصيانة']);
    // Not the coordinator: «التشغيل», where he is placed, is not in Cairo's «الحركة».
    expect(jobsAt([CAIRO])).toEqual(['driver', 'mechanic', 'guard', 'supervisor', 'specialist']);
  });

  it('narrows a chosen department to its sections and jobs in that branch', () => {
    expect(
      names(
        sectionChoicesAt(
          sections,
          departments,
          { branchIds: [CAIRO], departmentKeys: ['catalog:mov'] },
          [],
        ),
      ),
    ).toEqual(['الصيانة']);
    expect(jobsAt([CAIRO], ['catalog:mov'])).toEqual(['driver', 'mechanic']);
    expect(jobsAt([ALEX], ['catalog:mov'])).toEqual(['driver', 'mechanic', 'coordinator']);
    expect(jobsAt([ALEX], ['catalog:trs'], ['catalog:cnt'])).toEqual(['counter']);
  });

  it('reads a department nothing is placed in by who holds what there', () => {
    expect(jobsAt([CAIRO], ['catalog:ops'])).toEqual(['specialist']);
    expect(jobsAt([ALEX], ['name:الإدارية'])).toEqual(['accountant']);
  });

  it('lets the level above decide for a choice with no job there', () => {
    // «الورش»: nothing placed in it, nobody in it — «الحركة» in Alexandria decides.
    expect(jobsAt([ALEX], ['catalog:mov'], ['catalog:wrk'])).toEqual([
      'driver',
      'mechanic',
      'coordinator',
    ]);
    // «الخزينة» is not in Cairo — Cairo decides.
    expect(jobsAt([CAIRO], ['catalog:trs'])).toEqual(jobsAt([CAIRO]));
  });
});

describe('with several branches chosen', () => {
  it('offers what any of them has, and nothing from the others', () => {
    expect(names(departmentChoicesAt(departments, [CAIRO, MAADI], []))).toEqual([
      'إدارة العمليات',
      'الأمن',
      'الحركة',
    ]);
    expect(jobsAt([CAIRO, MAADI])).toEqual([
      'driver',
      'mechanic',
      'guard',
      'supervisor',
      'specialist',
    ]);
    expect(jobsAt([MAADI, ALEX], ['catalog:sec'])).toEqual(['guard', 'supervisor']);
  });
});

describe('a pick already made', () => {
  it('stays on its list, wherever it is, so it can be unticked', () => {
    expect(names(departmentChoicesAt(departments, [MAADI], ['catalog:trs']))).toEqual([
      'الأمن',
      'الخزينة',
    ]);
    expect(
      names(
        sectionChoicesAt(
          sections,
          departments,
          { branchIds: [CAIRO], departmentKeys: ['catalog:mov'] },
          ['catalog:run'],
        ),
      ),
    ).toEqual(['التشغيل', 'الصيانة']);
    expect(jobsAt([MAADI], [], [], ['treasurer'])).toEqual(['guard', 'supervisor', 'treasurer']);
  });
});

describe('a job list that cannot be read wrong', () => {
  it('is narrowed as with no branch until the holdings are read', () => {
    const unread = (departmentKeys: string[]): string[] =>
      jobTitlesAt(
        jobs,
        { departments, sections },
        null,
        { branchIds: [CAIRO], departmentKeys, sectionKeys: [] },
        [],
      ).map((j) => j.id);
    expect(unread([])).toEqual(jobs.map((j) => j.id));
    expect(unread(['catalog:mov'])).toEqual(['driver', 'mechanic', 'coordinator']);
  });

  it('looks for a chosen section under the chosen departments only', () => {
    // Two «الصيانة» never linked to the company list, in Cairo's «الحركة» and «الأمن»: one key.
    const moreSections = [
      ...sections,
      unit('c-mnt-u', 'الورشة', 'c-mov', null),
      unit('c-sec-mnt-u', 'الورشة', 'c-sec', null),
    ];
    const held: StatusOfficerJobHoldingDto[] = [
      {
        branchId: CAIRO,
        departmentId: 'c-sec',
        sectionId: 'c-sec-mnt-u',
        jobTitleId: 'accountant',
      },
    ];
    const picked = jobTitlesAt(
      jobs,
      { departments, sections: moreSections },
      held,
      { branchIds: [CAIRO], departmentKeys: ['catalog:mov'], sectionKeys: ['name:الورشة'] },
      [],
    ).map((j) => j.id);
    // Nobody in «الحركة»'s «الورشة» holds a job, nothing is placed there: «الحركة» decides.
    expect(picked).toEqual(['driver', 'mechanic']);
  });
});
