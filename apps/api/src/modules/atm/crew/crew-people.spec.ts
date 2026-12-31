// Who the ATM crew board and «القادة والأخصائيون» offer (docs/12-planning/atm-crew-board.md §5.5,
// R-5, X-9, DA-14, DA-19):
//   · A4 «القادة والاخصائيين اللى متعينين من الhr انهم ATM» — the leader list's own departments
//     (`atmLeadersService.source()`): ticked ids RAW (only A's copy ticked → B has nobody), or none
//     ticked → every active department named for ATM, in every branch; none named → nobody;
//   · each in their branch — HR's branch, ATM's branch links never read (atm-crew-lists.md CL-1);
//   · nobody who has left; a person seated on the day who is no longer of the crew is named
//     (`inCrew: false`) and never offered;
//   · the role from «القادة والأخصائيون», no row = specialist (D7); leaders first, then the Arabic
//     name, then the code;
//   · «اسم الشهرة» (§27) beside the name on both reads, whoever the person is, and deciding nothing.
// The directory, the job titles, the leader source, the roles and the nicknames are mocked. Every id
// and name is invented.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { Types } from 'mongoose';
import { type DirectoryEmployee } from '../../../platform/directory';

const A = '64f300000000000000000001';
const B = '64f300000000000000000002';
const L = '64f300000000000000000003'; // linked to A on the machines' pages
const DEPT_A = '64f3000000000000000000d1'; // «الصراف الآلي» in A
const DEPT_B = '64f3000000000000000000d2'; // «الصراف الآلي» in B
const DEPT_L = '64f3000000000000000000d3'; // «الصراف الآلي» in L
const TITLE = '64f3000000000000000000e1';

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

// §21 (RT-4): the holders of a ticked ATM title, whatever their department.
const ATM_TITLE = '64f3000000000000000000e2';
const DEPT_CASH = '64f3000000000000000000d8'; // a cash-transfer department in A
const titled = [
  employee(E(21), 'حاتم تجريبي', A, DEPT_CASH, { jobTitleId: ATM_TITLE }),
  employee(E(22), 'رامي تجريبي', B, DEPT_B, { jobTitleId: ATM_TITLE }),
  employee(E(23), 'وائل تجريبي', A, DEPT_A, { jobTitleId: ATM_TITLE, status: 'exited' }),
];

const seams = vi.hoisted(() => ({
  source: vi.fn(),
  titles: vi.fn(),
  byDepartment: vi.fn(),
  byJobTitles: vi.fn(),
  employees: vi.fn(),
  roles: vi.fn(),
  nicknames: vi.fn(),
}));
vi.mock('../../../platform/directory', () => ({
  listDirectoryEmployeesByDepartment: seams.byDepartment,
  listDirectoryEmployeesByJobTitles: seams.byJobTitles,
  getDirectoryEmployees: seams.employees,
}));
vi.mock('../../../platform/organization', () => ({
  jobTitleRepository: {
    findByIdsSystem: vi.fn(async (ids: string[]) =>
      ids.includes(TITLE)
        ? [{ _id: new Types.ObjectId(TITLE), name: { ar: 'فني تجريبي', en: 'SYN Technician' } }]
        : [],
    ),
  },
}));
vi.mock('../leaders/leaders.service', () => ({ atmLeadersService: { source: seams.source } }));
vi.mock('../crew-roles/crew-job-titles.service', () => ({
  crewJobTitlesService: { configured: seams.titles },
}));
vi.mock('../crew-roles/crew-role.repository', () => ({
  atmCrewRoleRepository: { findByEmployees: seams.roles },
}));
vi.mock('../crew-roles/crew-nickname.repository', () => ({
  atmCrewNicknameRepository: { namesOf: seams.nicknames },
}));

const { atmCrewPeople, atmCrewRolePeople } = await import('./crew-people');

const source = (effectiveIds: string[], kind: 'configured' | 'byName' | 'none') => ({
  configuredIds: kind === 'configured' ? effectiveIds : [],
  departments: [],
  effectiveIds,
  source: kind,
});

beforeEach(() => {
  seams.source.mockReset();
  seams.source.mockResolvedValue(source([DEPT_A, DEPT_B, DEPT_L], 'byName'));
  seams.titles.mockReset();
  seams.titles.mockResolvedValue([]);
  seams.byJobTitles.mockReset();
  seams.byJobTitles.mockImplementation(async (ids: string[]) =>
    titled.filter((p) => p.jobTitleId != null && ids.includes(p.jobTitleId)),
  );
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
  seams.nicknames.mockReset();
  seams.nicknames.mockResolvedValue(new Map());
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

  it('a branch linked to another keeps its own people — «أكتوبر لوحده» (CL-1)', async () => {
    expect(ids((await atmCrewPeople(A, [])).people)).not.toContain(E(5));
    expect(ids((await atmCrewPeople(L, [])).people)).toEqual([E(5)]);
  });

  it('drops somebody who has left', async () => {
    expect(ids((await atmCrewPeople(A, [])).people)).not.toContain(E(3));
  });
});

describe('the ticked job titles (§21, RT-4)', () => {
  it('titles ticked: the job-title lookup, not the department one — a cash holder listed', async () => {
    seams.titles.mockResolvedValue([ATM_TITLE]);
    const a = await atmCrewPeople(A, []);
    expect(a.source).toBe('jobTitles');
    expect(seams.byJobTitles).toHaveBeenCalledWith([ATM_TITLE]);
    expect(seams.byDepartment).not.toHaveBeenCalled();
    // E(21) holds the title in a cash-transfer department; E(1), E(2), E(6) of the ATM department
    // hold none of the ticked titles and are not listed.
    expect(ids(a.people)).toEqual([E(21)]);
    expect(a.people[0]).toMatchObject({ inCrew: true, branchId: A });
  });

  it('titles ticked: another branch’s holder and one who has left are not listed', async () => {
    seams.titles.mockResolvedValue([ATM_TITLE]);
    const a = await atmCrewPeople(A, []);
    expect(ids(a.people)).not.toContain(E(22));
    expect(ids(a.people)).not.toContain(E(23));
    expect(ids((await atmCrewPeople(B, [])).people)).toEqual([E(22)]);
  });

  it('titles ticked: a seated person without one is named `inCrew: false`', async () => {
    seams.titles.mockResolvedValue([ATM_TITLE]);
    const a = await atmCrewPeople(A, [E(1)]);
    expect(a.people.find((p) => p.employeeId === E(1))).toMatchObject({ inCrew: false });
    expect(a.people.find((p) => p.employeeId === E(21))).toMatchObject({ inCrew: true });
  });

  it('titles ticked in capitals: asked lower-cased', async () => {
    seams.titles.mockResolvedValue([ATM_TITLE.toUpperCase()]);
    expect(ids((await atmCrewPeople(A, [])).people)).toEqual([E(21)]);
    expect(seams.byJobTitles).toHaveBeenCalledWith([ATM_TITLE]);
  });

  it('no title: the department path, unchanged', async () => {
    const a = await atmCrewPeople(A, []);
    expect(a.source).toBe('byName');
    expect(seams.byJobTitles).not.toHaveBeenCalled();
    expect(ids(a.people).sort()).toEqual([E(1), E(2), E(6)].sort());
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

  it('reads each role from «القادة والأخصائيون», no row a specialist not yet set (D7)', async () => {
    const named = new Map((await atmCrewPeople(A, [])).people.map((p) => [p.employeeId, p]));
    expect(named.get(E(1))).toMatchObject({ role: 'leader', roleRecorded: true });
    expect(named.get(E(2))).toMatchObject({ role: 'specialist', roleRecorded: true });
    expect(named.get(E(6))).toMatchObject({ role: 'specialist', roleRecorded: false });
    expect(named.get(E(1))?.jobTitle).toEqual({
      id: TITLE,
      name: { ar: 'فني تجريبي', en: 'SYN Technician' },
    });
  });

  it('lists leaders first, then by Arabic name, then by code', async () => {
    expect(ids((await atmCrewPeople(A, [])).people)).toEqual([E(1), E(2), E(6)]);
  });

  // §27 — «عاوز اضيف بعد الاسم nice name اقدر اعمل سيرش به … فى الatm كله».
  it('gives each person their nickname, the seated outsider too, and orders nobody by it', async () => {
    seams.nicknames.mockResolvedValue(
      new Map([
        [E(2), 'أبو تجربة'],
        [E(9), 'ندا'],
      ]),
    );
    const a = await atmCrewPeople(A, [E(9)]);
    const named = new Map(a.people.map((p) => [p.employeeId, p.nickname]));
    expect(named.get(E(2))).toBe('أبو تجربة');
    expect(named.get(E(9))).toBe('ندا');
    expect(named.get(E(1))).toBeNull();
    expect(ids(a.people.filter((p) => p.inCrew))).toEqual([E(1), E(2), E(6)]);
    // One read for the whole board.
    expect(seams.nicknames).toHaveBeenCalledTimes(1);
  });

  it('gives the roles page the nicknames, of whoever is «ليس ضمن التشغيلة» too', async () => {
    seams.roles.mockResolvedValue([{ employeeId: new Types.ObjectId(E(2)), role: 'notInCrew' }]);
    seams.nicknames.mockResolvedValue(new Map([[E(2), 'أبو تجربة']]));
    const { people: listed } = await atmCrewRolePeople(A);
    expect(listed.find((p) => p.employeeId === E(2))).toMatchObject({
      role: 'notInCrew',
      nickname: 'أبو تجربة',
    });
    // A nickname is no role: whoever is not set yet stays so.
    expect(listed.find((p) => p.employeeId === E(6))).toMatchObject({
      roleRecorded: false,
      nickname: null,
    });
  });
});

// Code review of §20, finding 5: the heads of the two ATM people files no longer say the board
// offers whom «القادة والأخصائيون» lists, nor that a person with no role recorded is a specialist —
// since §20 the board offers only the recorded (RM-5), and D7's specialist is for a seat held.
describe('the heads say who the board offers since §20', () => {
  /** A head's prose as one line — its `//` marks and line ends gone. */
  const headOf = (rel: string): string =>
    readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
      .split('\nimport ')[0]
      ?.replace(/\n\/\/ ?/gu, ' ')
      .replace(/\s+/gu, ' ') ?? '';

  it('crew-people.ts: the people of the branch; the board offers the recorded only', () => {
    const head = headOf('./crew-people.ts');
    expect(head).not.toContain('So the board offers the people the leader pickers offer');
    expect(head).not.toContain('Who the ATM crew board and «القادة والأخصائيون» offer');
    expect(head).toContain('only those whose role is recorded');
    expect(head).toContain('`NO_ROLE`');
  });

  it('crew-roles.service.ts: every ATM person of the branch; D7 only for a seat already held', () => {
    const head = headOf('../crew-roles/crew-roles.service.ts');
    expect(head).not.toContain('the people the board offers');
    expect(head).not.toContain('A person with no role recorded is a specialist (D7).');
    expect(head).toContain('only those whose role is recorded');
    expect(head).toContain('a seat he already holds');
  });
});
