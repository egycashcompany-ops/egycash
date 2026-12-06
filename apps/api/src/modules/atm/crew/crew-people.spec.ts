// Who the ATM crew board and «القادة والأخصائيون» offer (docs/12-planning/atm-crew-board.md §5.5,
// R-5, X-9, DA-14, DA-19):
//   · A4 «القادة والاخصائيين اللى متعينين من الhr انهم ATM» — the leader list's own departments
//     (`atmLeadersService.source()`): ticked ids RAW (only A's copy ticked → B has nobody), or none
//     ticked → every active department named for ATM, in every branch; none named → nobody;
//   · each in their branch — HR's branch filed as the board's (`branchesFiledAs`: a linked source's
//     people are its target's);
//   · nobody who has left; a person seated on the day who is no longer of the crew is named
//     (`inCrew: false`) and never offered;
//   · §18 (2026-12-06) — only an ATM crew job title: «قائد طاقم صراف آلي» or one of the owner's
//     three «اخصائى صراف الى» titles; another title or none is not crew (seated, he is named,
//     `inCrew: false`);
//   · the role from «القادة والأخصائيون», else the title's (§18), else a specialist (D7); leaders
//     first, then the Arabic name, then the code.
// The directory, the job titles, the leader source, the roles and the links are mocked. Every id
// and person is invented; the titles carry the owner's names (§18) and one invented other.
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { Types } from 'mongoose';
import { type DirectoryEmployee } from '../../../platform/directory';

const A = '64f300000000000000000001';
const B = '64f300000000000000000002';
const L = '64f300000000000000000003'; // works as A
const DEPT_A = '64f3000000000000000000d1'; // «الصراف الآلي» in A
const DEPT_B = '64f3000000000000000000d2'; // «الصراف الآلي» in B
const DEPT_L = '64f3000000000000000000d3'; // «الصراف الآلي» in L
const TITLE = '64f3000000000000000000e1'; // «اخصائى صراف الى»
const LEADER_TITLE = '64f3000000000000000000e2'; // «قائد طاقم صراف الى»
const OTHER_TITLE = '64f3000000000000000000e3'; // «فني تجريبي»

const employee = (
  id: string,
  fullNameAr: string,
  branchId: string,
  departmentId: string,
  over: Partial<DirectoryEmployee> = {},
): DirectoryEmployee => ({
  employeeId: id,
  code: `E-${id.slice(-2)}`,
  fullNameAr,
  status: 'active',
  branchId,
  departmentId,
  phone: '01000000000',
  governorate: null,
  hiredAt: null,
  address: null,
  jobTitleId: TITLE,
  ...over,
});

const E = (n: number) => `64f30000000000000000${String(n).padStart(4, '0')}`;
const people = [
  employee(E(1), 'سامي تجريبي', A, DEPT_A),
  employee(E(2), 'باسم تجريبي', A, DEPT_A),
  employee(E(3), 'أنور تجريبي', A, DEPT_A, { status: 'exited' }),
  employee(E(4), 'كمال تجريبي', B, DEPT_B),
  employee(E(5), 'لطفي تجريبي', L, DEPT_L),
  employee(E(6), 'باسم تجريبي', A, DEPT_A),
];
const outsider = employee(E(9), 'نادر تجريبي', B, '64f3000000000000000000d9');

const seams = vi.hoisted(() => ({
  source: vi.fn(),
  byDepartment: vi.fn(),
  employees: vi.fn(),
  roles: vi.fn(),
  links: new Map<string, string>(),
}));
vi.mock('../../../platform/directory', () => ({
  listDirectoryEmployeesByDepartment: seams.byDepartment,
  getDirectoryEmployees: seams.employees,
}));
const TITLES = [
  { _id: TITLE, name: { ar: 'اخصائى صراف الى', en: 'SYN ATM specialist' } },
  { _id: LEADER_TITLE, name: { ar: 'قائد طاقم صراف الى', en: 'SYN ATM leader' } },
  { _id: OTHER_TITLE, name: { ar: 'فني تجريبي', en: 'SYN Technician' } },
];
const titleReads = vi.hoisted(() => vi.fn());
vi.mock('../../../platform/organization', () => ({
  jobTitleRepository: { findByIdsSystem: titleReads },
}));
vi.mock('../leaders/leaders.service', () => ({ atmLeadersService: { source: seams.source } }));
vi.mock('../crew-roles/crew-role.repository', () => ({
  atmCrewRoleRepository: { findByEmployees: seams.roles },
}));
vi.mock('../shared/atm-context', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  loadAtmBranchLinks: vi.fn(async () => seams.links),
}));

const { atmCrewPeople } = await import('./crew-people');

const source = (effectiveIds: string[], kind: 'configured' | 'byName' | 'none') => ({
  configuredIds: kind === 'configured' ? effectiveIds : [],
  departments: [],
  effectiveIds,
  source: kind,
});

beforeEach(() => {
  titleReads.mockReset();
  titleReads.mockImplementation(async (ids: string[]) =>
    TITLES.filter((title) => ids.includes(title._id)).map((title) => ({
      ...title,
      _id: new Types.ObjectId(title._id),
    })),
  );
  seams.links = new Map();
  seams.source.mockReset();
  seams.source.mockResolvedValue(source([DEPT_A, DEPT_B, DEPT_L], 'byName'));
  seams.byDepartment.mockReset();
  seams.byDepartment.mockImplementation(async (ids: string[]) =>
    people.filter((p) => p.departmentId !== null && ids.includes(p.departmentId)),
  );
  seams.employees.mockReset();
  seams.employees.mockImplementation(
    async (ids: string[]) =>
      new Map(
        [...people, outsider]
          .filter((p) => ids.includes(p.employeeId))
          .map((p) => [p.employeeId, p]),
      ),
  );
  seams.roles.mockReset();
  seams.roles.mockResolvedValue([
    { employeeId: new Types.ObjectId(E(1)), role: 'leader' },
    { employeeId: new Types.ObjectId(E(2)), role: 'specialist' },
  ]);
});

const ids = (list: { employeeId: string }[]) => list.map((p) => p.employeeId);

describe('the leader list’s departments, per branch', () => {
  it('none ticked: every department named for ATM, each person in his own branch', async () => {
    const a = await atmCrewPeople(A, []);
    expect(a.source).toBe('byName');
    expect(ids(a.people).sort()).toEqual([E(1), E(2), E(6)].sort());
    expect(a.people.every((p) => p.inCrew && p.branchId === A)).toBe(true);
    expect(ids((await atmCrewPeople(B, [])).people)).toEqual([E(4)]);
  });

  it('ticked: the ids RAW — only A’s copy ticked leaves B with nobody (DA-19)', async () => {
    seams.source.mockResolvedValue(source([DEPT_A], 'configured'));
    const b = await atmCrewPeople(B, []);
    expect(b.source).toBe('configured');
    expect(b.people).toEqual([]);
    expect(seams.byDepartment).toHaveBeenCalledWith([DEPT_A]);
    expect(ids((await atmCrewPeople(A, [])).people).sort()).toEqual([E(1), E(2), E(6)].sort());
  });

  it('none named: nobody, and says so', async () => {
    seams.source.mockResolvedValue(source([], 'none'));
    const a = await atmCrewPeople(A, []);
    expect(a.source).toBe('none');
    expect(a.people).toEqual([]);
  });

  it('a linked source’s people are its target’s (X-9)', async () => {
    seams.links = new Map([[L, A]]);
    expect(ids((await atmCrewPeople(A, [])).people).sort()).toEqual(
      [E(1), E(2), E(5), E(6)].sort(),
    );
    // The links given by the caller are the ones read.
    const given = await atmCrewPeople(A, [], new Map());
    expect(ids(given.people)).not.toContain(E(5));
  });

  it('drops somebody who has left', async () => {
    expect(ids((await atmCrewPeople(A, [])).people)).not.toContain(E(3));
  });
});

describe('the seated, the roles and the order', () => {
  it('names a seated person who is no longer of the crew — `inCrew: false` — once', async () => {
    const a = await atmCrewPeople(A, [E(9), E(1), E(3)]);
    const named = new Map(a.people.map((p) => [p.employeeId, p]));
    expect(named.get(E(9))).toMatchObject({
      inCrew: false,
      branchId: B,
      fullNameAr: 'نادر تجريبي',
    });
    // Somebody who has left and is still seated is named too, with HR's status.
    expect(named.get(E(3))).toMatchObject({ inCrew: false, status: 'exited' });
    expect(named.get(E(1))?.inCrew).toBe(true);
    expect(a.people.filter((p) => p.employeeId === E(1))).toHaveLength(1);
    // Only the outsiders are read one by one.
    expect(seams.employees).toHaveBeenCalledWith([E(9), E(3)]);
  });

  it('reads each role from «القادة والأخصائيون», no row the title’s — a specialist title here (§18)', async () => {
    const named = new Map((await atmCrewPeople(A, [])).people.map((p) => [p.employeeId, p]));
    expect(named.get(E(1))).toMatchObject({ role: 'leader', roleRecorded: true });
    expect(named.get(E(2))).toMatchObject({ role: 'specialist', roleRecorded: true });
    expect(named.get(E(6))).toMatchObject({ role: 'specialist', roleRecorded: false });
    expect(named.get(E(1))?.jobTitle).toEqual({
      id: TITLE,
      name: { ar: 'اخصائى صراف الى', en: 'SYN ATM specialist' },
    });
  });

  it('lists leaders first, then by Arabic name, then by code', async () => {
    expect(ids((await atmCrewPeople(A, [])).people)).toEqual([E(1), E(2), E(6)]);
  });
});

describe('§18 — only an ATM crew job title, and the title’s role', () => {
  const titled = [
    employee(E(11), 'هادي تجريبي', A, DEPT_A, { jobTitleId: LEADER_TITLE }),
    employee(E(12), 'وائل تجريبي', A, DEPT_A, { jobTitleId: OTHER_TITLE }),
    employee(E(13), 'رامي تجريبي', A, DEPT_A, { jobTitleId: null }),
    employee(E(14), 'زكي تجريبي', A, DEPT_A, { jobTitleId: '64f3000000000000000000e9' }),
  ];
  beforeEach(() => {
    seams.byDepartment.mockImplementation(async () => [...people, ...titled]);
    seams.employees.mockImplementation(
      async (ids: string[]) =>
        new Map(
          [...people, ...titled, outsider]
            .filter((p) => ids.includes(p.employeeId))
            .map((p) => [p.employeeId, p]),
        ),
    );
  });

  it('another title, no title, or a title the catalogue no longer has: not crew', async () => {
    const crew = (await atmCrewPeople(A, [])).people;
    expect(ids(crew)).toContain(E(11));
    for (const id of [E(12), E(13), E(14)]) expect(ids(crew), id).not.toContain(id);
  });

  it('seated without an ATM title: named, `inCrew: false`, read from the list he is on', async () => {
    const a = await atmCrewPeople(A, [E(12), E(13)]);
    const named = new Map(a.people.map((p) => [p.employeeId, p]));
    expect(named.get(E(12))).toMatchObject({ inCrew: false, fullNameAr: 'وائل تجريبي' });
    expect(named.get(E(13))).toMatchObject({ inCrew: false, jobTitle: null, role: 'specialist' });
    // They are of the department list: nobody is read one by one.
    expect(seams.employees).not.toHaveBeenCalled();
  });

  it('no role recorded: the title’s — the ATM leader title leads, first in the list', async () => {
    seams.roles.mockResolvedValue([]);
    const crew = (await atmCrewPeople(A, [])).people;
    expect(crew[0]).toMatchObject({ employeeId: E(11), role: 'leader', roleRecorded: false });
    expect(crew.find((p) => p.employeeId === E(1))).toMatchObject({
      role: 'specialist',
      roleRecorded: false,
    });
  });

  it('a role recorded overrides the title’s, either way', async () => {
    seams.roles.mockResolvedValue([
      { employeeId: new Types.ObjectId(E(11)), role: 'specialist' },
      { employeeId: new Types.ObjectId(E(2)), role: 'leader' },
    ]);
    const named = new Map((await atmCrewPeople(A, [])).people.map((p) => [p.employeeId, p]));
    expect(named.get(E(11))).toMatchObject({ role: 'specialist', roleRecorded: true });
    expect(named.get(E(2))).toMatchObject({ role: 'leader', roleRecorded: true });
  });

  it('reads the job titles once, for the list and the seated together', async () => {
    await atmCrewPeople(A, [E(9), E(12)]);
    expect(titleReads).toHaveBeenCalledTimes(1);
  });
});
