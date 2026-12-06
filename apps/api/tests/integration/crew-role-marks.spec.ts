// The crew boards by the roles marked by hand (docs/12-planning/atm-crew-board.md §20), over real
// HTTP, real RBAC and a real database.
//
// The owner, 2026-12-06, replacing the job-title rule of §18: «احنا عاملين ان الاداره اللى يعلم عليها
// الناس اللى فيها تظهر فى التشغيله عمتا ايا كان الاداره ايه … انت بقى المفروض تروح تشوف القادة
// والاخصائيين وتعلم عليهم فى الشاشة عشان يظهر سواء اى ايا كان بقى المسمى»; for ATM: «الصراف الالى مش
// هيختار ادارات هيعلم على الناس بس اللى عنده ان يكون قائد او اخصائى». So:
//   · cash transfer — the pool is the ticked department's people of the branch, less ATM's staff,
//     WHATEVER their job title (none included), as before §18; the roles are «كشف الأطقم»'s «قائد» /
//     «أخصائي» marks, and a person marked neither fits no slot: the two saves refuse him newly placed
//     (`OPERATIONS_CREW_MEMBER_WRONG_SLOT`); somebody already on a row stays;
//   · ATM — the people are ATM's staff of the branch as before §18, whatever their job title; the role
//     is only the one recorded on «القادة والأخصائيون»; the save refuses somebody newly placed with
//     none (`ATM_CREW_PERSON_REFUSED` `NO_ROLE`), and B2 stands for the recorded;
//   · «القادة والأخصائيون» lists every ATM person of the branch.
//
// Synthetic data only: an invented branch, departments, people, vans, plates and job titles. Every day
// is RELATIVE and in the future, one per case group, and this file boots its own database.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import {
  AtmSettingKeys,
  ErrorCodes,
  OperationsSettingKeys,
  SettingKeys,
  addDaysYmd,
  cairoYmd,
  platformPermissions,
  type AtmCrewBoardDto,
  type AtmCrewRolesDto,
  type FleetVehicleDto,
  type FleetVehicleTypeDto,
  type OperationsCrewAttendanceDayDto,
  type OperationsCrewBranchDirectoryDto,
  type OperationsCrewDirectoryDto,
  type OperationsStandingCrewBoardDto,
  type SaveAtmCrewRow,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { atmPermissions } from '../../src/modules/atm/atm.module';
import { operationsPermissions } from '../../src/modules/operations/operations.module';
import { fleetPermissions } from '../../src/modules/fleet/fleet.module';
import { hrPermissions } from '../../src/modules/hr/hr.module';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { settingsService } from '../../src/platform/settings';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { EmployeeModel } from '../../src/modules/hr/employee-management/employees/employee.model';
import { OperationsCrewAssignmentModel } from '../../src/modules/operations/crew/crew-assignment.model';
import { OperationsStandingCrewModel } from '../../src/modules/operations/standing-crew/standing-crew.model';
import { operationsDayService } from '../../src/modules/operations/days/day.service';
import { AtmCrewAssignmentModel } from '../../src/modules/atm/crew/crew-assignment.model';
import { AtmCrewRoleModel } from '../../src/modules/atm/crew-roles/crew-role.model';
import { type AuthContext } from '../../src/shared/types';

const PASSWORD = 'Str0ng#Pass!';
let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminId = '';
let adminToken = '';

const shift = (days: number): string => addDaysYmd(cairoYmd(new Date()), days);
const at = (date: string) => new Date(`${date}T00:00:00.000Z`);
// One day per case group, so no group meets another's rows.
const D_POOL = shift(80); // the cash-transfer pool
const D_SAVE = shift(81); // the cash-transfer save
const D_KEPT = shift(82); // somebody already on a cash-transfer row
const D_ATM = shift(83); // the ATM board and its save
const D_CAPS = shift(84); // ids sent in capitals (code review of §20, finding 2)
const ROSTER_DAYS = [D_POOL, D_SAVE, D_KEPT, D_ATM, D_CAPS];

let A = '';
let cashDept = '';
let atmDept = '';
let typeId = '';
let vCash1 = ''; // RM-C01 — cash, on the roster
let vCash2 = ''; // RM-C02 — cash, off the roster
let vAtm1 = ''; // RM-T01 — ATM, on the roster
let vAtm2 = ''; // RM-T02 — ATM, off the roster

// Two job titles of no crew meaning (§20: the title decides nothing).
let titleClerk = '';
let titleDriver = '';

// The cash-transfer department's people, by their «كشف الأطقم» marks.
let citCaptain = ''; // «قائد»
let citSpecialist = ''; // «أخصائي», no job title
let citDual = ''; // «قائد» and «أخصائي»
let citUnmarked = ''; // a requirements row, neither mark
let citRowless = ''; // no requirements row at all
// The ATM department's people, by what «القادة والأخصائيون» records.
let atmLeader = ''; // recorded «قائد»
let atmSpecialist = ''; // recorded «أخصائي», no job title
let atmUnrecorded = ''; // nothing recorded
let atmUntitled = ''; // nothing recorded, no job title

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-crew-role-marks-test-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

const data = <T>(res: request.Response): T => (res.body as { data: T }).data;
const errorOf = (res: request.Response) =>
  (
    res.body as {
      error: { code: string; details?: { field?: string; code: string; message: string }[] };
    }
  ).error;

const orgCtx = (): AuthContext => ({
  userId: adminId,
  sessionId: 'seed',
  branchId: null,
  departmentId: null,
  sectionId: null,
  locale: 'en',
  permissions: { 'setting.edit': 'organization' },
  permissionVersion: 1,
  isPrivileged: true,
});
const setSetting = (key: string, value: string[]) =>
  settingsService.set(orgCtx(), { key, scope: 'organization', value });
afterEach(async () => {
  await setSetting(OperationsSettingKeys.CrewDepartmentIds, [cashDept]);
  await setSetting(AtmSettingKeys.MaintenanceLeaderDepartmentIds, []);
});

const mkUser = async (email: string): Promise<string> => {
  const { user } = await userService.create(
    {
      email,
      firstName: { ar: 'م', en: 'T' },
      lastName: { ar: 'م', en: 'T' },
      locale: 'en',
      organization: { branchId: null, departmentId: null, sectionId: null, jobTitleId: null },
    },
    null,
  );
  await userService.setPassword(String(user._id), PASSWORD, 'passwordReset');
  await userService.forceActivate(String(user._id));
  return String(user._id);
};

const login = async (email: string): Promise<string> => {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password: PASSWORD });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<{ accessToken: string }>(res).accessToken;
};

const call = (method: 'get' | 'post' | 'put', path: string, body?: object): request.Test => {
  const req = request(app)[method](`/api/v1${path}`).set('Authorization', `Bearer ${adminToken}`);
  return body === undefined ? req : req.send(body);
};
const post = async (path: string, body: object): Promise<string> => {
  const res = await call('post', path, body);
  expect(res.status, `${path} ${JSON.stringify(res.body)}`).toBe(201);
  return data<{ id: string }>(res).id;
};
const ok = async <T>(req: request.Test): Promise<T> => {
  const res = await req;
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<T>(res);
};

let nid = 0;
let phone = 67_000_000;
const mkEmployee = async (fullNameAr: string, departmentId: string, jobTitleId: string) => {
  nid += 1;
  phone += 1;
  const res = await call('post', '/hr/employees/direct', {
    personal: {
      identity: {
        fullNameAr,
        nationalId: `290010102${String(80_000 + nid).padStart(5, '0')}`,
        nationality: 'Egyptian',
      },
      contact: { primaryPhone: `011${String(phone).padStart(8, '0')}` },
      experience: [],
      drivingLicenses: [],
      certifications: [],
      references: [],
    },
    employment: {
      jobTitleId,
      departmentId,
      branchId: A,
      employmentType: 'fullTime',
      probationMonths: 0,
      startDate: '2026-07-01T00:00:00.000Z',
    },
    entryStatus: 'active',
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return data<{ id: string }>(res).id;
};
/** HR asks for a job title on hire; a person with none is written straight in (synthetic). */
const mkUntitled = async (fullNameAr: string, departmentId: string): Promise<string> => {
  const id = await mkEmployee(fullNameAr, departmentId, titleDriver);
  await EmployeeModel.updateOne(
    { _id: new Types.ObjectId(id) },
    { $set: { 'employment.jobTitleId': null } },
  ).exec();
  return id;
};

let plates = 0;
const mkVehicle = async (code: string, operationId: string) => {
  plates += 1;
  const res = await call('post', '/fleet/vehicles', {
    code,
    typeId,
    plateNumber: `و ظ ${plates}`,
    chassisNumber: `${code}-CH`,
    motorNumber: `${code}-MO`,
    joinedAt: '2024-01-01T00:00:00.000Z',
    licenseExpiresAt: '2027-01-01T00:00:00.000Z',
    branchId: A,
    operationId,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return data<FleetVehicleDto>(res).id;
};

const oid = (id: string) => new Types.ObjectId(id);
const memberIds = (pool: { members: { employeeId: string }[] }): string[] =>
  pool.members.map((member) => member.employeeId);
const refusal = async (req: request.Test | Promise<request.Response>) => {
  const res = await req;
  expect(res.status, JSON.stringify(res.body)).toBe(422);
  return { code: errorOf(res).code, details: errorOf(res).details };
};
const slotRefused = (
  employeeId: string,
  code: 'NOT_A_CAPTAIN' | 'NOT_A_SPECIALIST',
  index = 0,
) => ({
  code: ErrorCodes.OPERATIONS_CREW_MEMBER_WRONG_SLOT,
  details: [
    { field: 'employeeId', code, message: employeeId },
    { field: 'rows', code: 'ROW_INDEX', message: String(index) },
  ],
});

// The cash-transfer reads and saves.
const branchPool = (date: string) =>
  ok<OperationsCrewBranchDirectoryDto>(
    call('get', `/operations/crew-board/directory?date=${date}&branchId=${A}`),
  );
const crewList = () =>
  ok<OperationsCrewDirectoryDto>(call('get', '/operations/crew-board/directory'));
const dayPool = (date: string) =>
  ok<OperationsCrewDirectoryDto>(call('get', `/operations/crew-board/directory?date=${date}`));
const attendance = (date: string) =>
  ok<OperationsCrewAttendanceDayDto>(call('get', `/operations/crew-board/attendance?date=${date}`));
const plan = (date: string, rows: object[]) =>
  call('post', '/operations/crew-board', { date, branchId: A, rows });
const standingSave = (rows: object[]) => call('put', '/operations/standing-crew', { rows });

// The ATM reads and saves.
const atmBoard = (date: string) =>
  ok<AtmCrewBoardDto>(call('get', `/atm/crew-board?date=${date}&branchId=${A}`));
const atmRoles = () => ok<AtmCrewRolesDto>(call('get', `/atm/crew-roles?branchId=${A}`));
const atmRow = (over: Partial<SaveAtmCrewRow> = {}): SaveAtmCrewRow => ({
  vehicleId: null,
  shift: 'morning',
  sectorId: null,
  direction: null,
  plannedTime: null,
  shiftTypeId: null,
  rowColour: null,
  leaderEmployeeId: null,
  specialist1EmployeeId: null,
  specialist2EmployeeId: null,
  ...over,
});
const atmSave = async (date: string, rows: SaveAtmCrewRow[]) => {
  const read = await atmBoard(date);
  return call('post', '/atm/crew-board', {
    branchId: A,
    date,
    version: read.version,
    filedAs: read.filedAs,
    rows,
  });
};
const atmPerson = (board: AtmCrewBoardDto, employeeId: string) =>
  board.people.find((person) => person.employeeId === employeeId);
const atmRefused = (field: string, employeeId: string, code: string) => ({
  code: ErrorCodes.ATM_CREW_PERSON_REFUSED,
  details: [{ field, code, message: employeeId }],
});

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();

  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    [
      ...platformPermissions,
      ...hrPermissions,
      ...fleetPermissions,
      ...operationsPermissions,
      ...atmPermissions,
    ].map((p) => p.key),
  );
  adminId = await mkUser('crew-rm-admin@ecms.local');
  await rbacService.ensureAssignment(adminId, String(superAdmin._id), 'organization');
  await settingsService.set(orgCtx(), {
    key: SettingKeys.TotpEnforcedForPrivileged,
    scope: 'organization',
    value: false,
  });
  adminToken = await login('crew-rm-admin@ecms.local');

  A = await post('/platform/branches', {
    code: '95',
    name: { ar: 'فرع علامات أ', en: 'SYN RM A' },
  });
  cashDept = await post('/platform/departments', {
    code: 'RM-CASH-A',
    name: { ar: 'نقل الأموال', en: 'Cash Transfer' },
    branchId: A,
  });
  atmDept = await post('/platform/departments', {
    code: 'RM-ATM-A',
    name: { ar: 'الصراف الآلي', en: 'ATM' },
    branchId: A,
  });
  const mkTitle = (code: string, ar: string, en: string) =>
    post('/platform/job-titles', { code, name: { ar, en }, jobGrade: 'G1' });
  titleClerk = await mkTitle('RM-01', 'موظف تجريبي', 'SYN Clerk');
  titleDriver = await mkTitle('RM-02', 'سائق تجريبي', 'SYN Driver');

  const type = await call('post', '/fleet/vehicle-types', {
    name: { ar: 'مصفحة علامات تجريبية', en: 'SYN RM Armored' },
    maintenanceIntervalKm: 10_000,
  });
  expect(type.status).toBe(201);
  typeId = data<FleetVehicleTypeDto>(type).id;
  const cashOp = await post('/fleet/catalog-items', {
    kind: 'operation',
    name: { ar: 'نقل أموال', en: 'Cash transfer' },
  });
  const atmOp = await post('/fleet/catalog-items', {
    kind: 'operation',
    name: { ar: 'ماكينات ATM', en: 'ATM machines' },
  });
  vCash1 = await mkVehicle('RM-C01', cashOp);
  vCash2 = await mkVehicle('RM-C02', cashOp);
  vAtm1 = await mkVehicle('RM-T01', atmOp);
  vAtm2 = await mkVehicle('RM-T02', atmOp);
  for (const date of ROSTER_DAYS) {
    const roster = await call('post', '/fleet/roster', {
      date,
      rows: [vCash1, vAtm1].map((vehicleId) => ({ vehicleId, notes: 'rm' })),
    });
    expect(roster.status, JSON.stringify(roster.body)).toBe(200);
  }

  citCaptain = await mkEmployee('قائد علامة تجريبي', cashDept, titleClerk);
  citSpecialist = await mkUntitled('أخصائي علامة تجريبي', cashDept);
  citDual = await mkEmployee('قائد أخصائي علامة تجريبي', cashDept, titleDriver);
  citUnmarked = await mkEmployee('بلا علامة نقل تجريبي', cashDept, titleClerk);
  citRowless = await mkEmployee('بلا كشف نقل تجريبي', cashDept, titleDriver);
  atmLeader = await mkEmployee('قائد صراف علامة تجريبي', atmDept, titleClerk);
  atmSpecialist = await mkUntitled('أخصائي صراف علامة تجريبي', atmDept);
  atmUnrecorded = await mkEmployee('بلا دور صراف تجريبي', atmDept, titleDriver);
  atmUntitled = await mkUntitled('بلا وظيفة صراف علامة تجريبي', atmDept);

  // The cash-transfer crew: the cash department, ticked on «إدارات العمليات»; the marks, as «كشف
  // الأطقم» records them — `citUnmarked` holds a row with neither (only «توقيع»), `citRowless` none.
  await setSetting(OperationsSettingKeys.CrewDepartmentIds, [cashDept]);
  for (const [employeeId, marks] of [
    [citCaptain, { isCaptain: true }],
    [citSpecialist, { isSpecialist: true }],
    [citDual, { isCaptain: true, isSpecialist: true }],
    [citUnmarked, { hasSignature: true }],
  ] as const) {
    const flagged = await call('put', `/operations/crew-board/requirements/${employeeId}`, marks);
    expect(flagged.status, JSON.stringify(flagged.body)).toBe(200);
  }
  // The ATM roles, as «القادة والأخصائيون» records them.
  for (const [employeeId, role] of [
    [atmLeader, 'leader'],
    [atmSpecialist, 'specialist'],
  ] as const) {
    const recorded = await call('put', `/atm/crew-roles/${employeeId}`, { branchId: A, role });
    expect(recorded.status, JSON.stringify(recorded.body)).toBe(200);
  }
}, 300_000);

afterAll(async () => {
  await disconnectMongo();
  await replSet?.stop();
});

describe('the cash-transfer pool — the ticked department’s people, whatever their job title', () => {
  // Read when a case runs: the people are made in `beforeAll`.
  const cash = () => [citCaptain, citSpecialist, citDual, citUnmarked, citRowless].sort();
  const atm = () => [atmLeader, atmSpecialist, atmUnrecorded, atmUntitled];

  it('the branch’s pool: every one of them, marked or not, titled or not — never ATM’s staff', async () => {
    const pool = memberIds(await branchPool(D_POOL));
    expect([...pool].sort()).toEqual(cash());
    for (const id of atm()) expect(pool, id).not.toContain(id);
  });

  it('«كشف الأطقم», the pickers’ pool for a day and «حضور الطاقم» read the same pool', async () => {
    for (const pool of [await crewList(), await dayPool(D_POOL), await attendance(D_POOL)]) {
      expect([...memberIds(pool)].sort()).toEqual(cash());
    }
    // «كشف الأطقم» shows each one's marks as recorded, and none for the person with no row.
    const marks = new Map(
      (await crewList()).members.map((member) => [
        member.employeeId,
        member.requirements === null
          ? null
          : [member.requirements.isCaptain, member.requirements.isSpecialist],
      ]),
    );
    expect(marks.get(citCaptain)).toEqual([true, false]);
    expect(marks.get(citSpecialist)).toEqual([false, true]);
    expect(marks.get(citDual)).toEqual([true, true]);
    expect(marks.get(citUnmarked)).toEqual([false, false]);
    expect(marks.get(citRowless)).toBeNull();
  });
});

describe('the cash-transfer saves — somebody marked neither fits no slot', () => {
  it('the board: refused newly placed in the captain’s slot and in each specialist’s', async () => {
    for (const employeeId of [citUnmarked, citRowless]) {
      expect(
        await refusal(plan(D_SAVE, [{ vehicleId: vCash1, captainEmployeeIds: [employeeId] }])),
      ).toEqual(slotRefused(employeeId, 'NOT_A_CAPTAIN'));
      for (const slot of ['specialist1EmployeeIds', 'specialist2EmployeeIds']) {
        expect(
          await refusal(plan(D_SAVE, [{ vehicleId: vCash1, [slot]: [employeeId] }])),
          `${employeeId} ${slot}`,
        ).toEqual(slotRefused(employeeId, 'NOT_A_SPECIALIST'));
      }
    }
    // The row that placed him is named.
    expect(
      await refusal(
        plan(D_SAVE, [
          { vehicleId: vCash1, captainEmployeeIds: [citCaptain] },
          { vehicleId: vCash2, specialist2EmployeeIds: [citUnmarked] },
        ]),
      ),
    ).toEqual(slotRefused(citUnmarked, 'NOT_A_SPECIALIST', 1));
  });

  it('the board: the marked take their slots by Round 23 — a job title, or none, decides nothing', async () => {
    const res = await plan(D_SAVE, [
      {
        vehicleId: vCash1,
        captainEmployeeIds: [citCaptain],
        specialist1EmployeeIds: [citSpecialist],
        specialist2EmployeeIds: [citDual],
      },
    ]);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  });

  it('the standing crew: refused for somebody marked neither, taken for the marked', async () => {
    expect(
      await refusal(standingSave([{ vehicleId: vCash2, specialist1EmployeeIds: [citUnmarked] }])),
    ).toEqual(slotRefused(citUnmarked, 'NOT_A_SPECIALIST'));
    expect(
      await refusal(standingSave([{ vehicleId: vCash2, captainEmployeeIds: [citRowless] }])),
    ).toEqual(slotRefused(citRowless, 'NOT_A_CAPTAIN'));
    const saved = await ok<OperationsStandingCrewBoardDto>(
      standingSave([{ vehicleId: vCash2, specialist1EmployeeIds: [citSpecialist] }]),
    );
    expect(saved.rows.find((row) => row.vehicleId === vCash2)).toMatchObject({
      specialist1EmployeeIds: [citSpecialist],
    });
  });
});

describe('the cash-transfer saves — somebody marked neither already on a row stays', () => {
  it('the board keeps him on his row; moved to another row he is a new seat, refused', async () => {
    const dayId = (await operationsDayService.ensureForDate(at(D_KEPT), adminId))._id;
    const kept = await OperationsCrewAssignmentModel.create({
      operationsDayId: dayId,
      vehicleId: oid(vCash2),
      fleetDutyAssignmentId: null,
      branchId: oid(A),
      captainEmployeeIds: [],
      specialist1EmployeeIds: [oid(citUnmarked)],
      specialist2EmployeeIds: [],
      notes: null,
    });
    // He is still of the pool: «كشف الأطقم» lists him, and his seat names him.
    expect(memberIds(await branchPool(D_KEPT))).toContain(citUnmarked);
    const crewAssignmentId = String(kept._id);
    const res = await plan(D_KEPT, [
      {
        vehicleId: vCash2,
        crewAssignmentId,
        specialist1EmployeeIds: [citUnmarked],
        specialist2EmployeeIds: [citSpecialist],
      },
    ]);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(
      await refusal(
        plan(D_KEPT, [
          { vehicleId: vCash2, crewAssignmentId, specialist2EmployeeIds: [citSpecialist] },
          { vehicleId: vCash1, specialist1EmployeeIds: [citUnmarked] },
        ]),
      ),
    ).toEqual(slotRefused(citUnmarked, 'NOT_A_SPECIALIST', 1));
  });

  it('the standing crew keeps him on his vehicle’s row', async () => {
    const row = await OperationsStandingCrewModel.create({
      vehicleId: oid(vCash1),
      specialist1EmployeeIds: [oid(citRowless)],
    });
    try {
      const res = await standingSave([
        {
          vehicleId: vCash1,
          captainEmployeeIds: [citCaptain],
          specialist1EmployeeIds: [citRowless],
        },
      ]);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
    } finally {
      await OperationsStandingCrewModel.deleteOne({ _id: row._id }).exec();
    }
  });
});

// Code review of §20, finding 2: `objectId()` takes A–F, and the marks are read by the stored
// (lower-case) id, so a person sent in capitals must still be found — marked, he takes his slot;
// already seated, he stays; marked neither, he is still refused.
describe('the cash-transfer saves — an id sent in capitals is the same person', () => {
  const caps = (id: string) => id.toUpperCase();

  it('the board: the marked take their slots, somebody already seated stays, the unmarked is refused', async () => {
    const dayId = (await operationsDayService.ensureForDate(at(D_CAPS), adminId))._id;
    const kept = await OperationsCrewAssignmentModel.create({
      operationsDayId: dayId,
      vehicleId: oid(vCash2),
      fleetDutyAssignmentId: null,
      branchId: oid(A),
      captainEmployeeIds: [],
      specialist1EmployeeIds: [oid(citUnmarked)],
      specialist2EmployeeIds: [],
      notes: null,
    });
    expect(
      await refusal(
        plan(D_CAPS, [{ vehicleId: vCash1, specialist1EmployeeIds: [caps(citRowless)] }]),
      ),
    ).toEqual(slotRefused(caps(citRowless), 'NOT_A_SPECIALIST'));
    const res = await plan(D_CAPS, [
      {
        vehicleId: vCash1,
        captainEmployeeIds: [caps(citCaptain)],
        specialist1EmployeeIds: [caps(citSpecialist)],
        specialist2EmployeeIds: [caps(citDual)],
      },
      {
        vehicleId: vCash2,
        crewAssignmentId: String(kept._id),
        specialist1EmployeeIds: [caps(citUnmarked)],
      },
    ]);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  });

  it('the standing crew: the marked take their slots, somebody already seated stays, the unmarked is refused', async () => {
    const row = await OperationsStandingCrewModel.create({
      vehicleId: oid(vCash1),
      specialist1EmployeeIds: [oid(citRowless)],
    });
    try {
      // Second review of §20's fixes, finding 3: the Review log said this case refuses him too.
      expect(
        await refusal(
          standingSave([{ vehicleId: vCash2, specialist1EmployeeIds: [caps(citUnmarked)] }]),
        ),
      ).toEqual(slotRefused(caps(citUnmarked), 'NOT_A_SPECIALIST'));
      const res = await standingSave([
        {
          vehicleId: vCash1,
          captainEmployeeIds: [caps(citCaptain)],
          specialist1EmployeeIds: [caps(citRowless)],
          specialist2EmployeeIds: [caps(citDual)],
        },
      ]);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
    } finally {
      await OperationsStandingCrewModel.deleteOne({ _id: row._id }).exec();
    }
  });
});

describe('the ATM board — ATM’s staff of the branch, the role only as recorded', () => {
  it('lists every one of them, whatever their job title, with what is recorded', async () => {
    const board = await atmBoard(D_ATM);
    const crew = board.people.filter((person) => person.inCrew).map((p) => p.employeeId);
    expect([...crew].sort()).toEqual([atmLeader, atmSpecialist, atmUnrecorded, atmUntitled].sort());
    for (const id of [citCaptain, citSpecialist, citUnmarked]) expect(crew, id).not.toContain(id);
    expect(atmPerson(board, atmLeader)).toMatchObject({ role: 'leader', roleRecorded: true });
    expect(atmPerson(board, atmSpecialist)).toMatchObject({
      role: 'specialist',
      roleRecorded: true,
      jobTitle: null,
    });
    for (const id of [atmUnrecorded, atmUntitled]) {
      expect(atmPerson(board, id), id).toMatchObject({ roleRecorded: false });
    }
  });

  it('the save refuses somebody with no role recorded, newly placed in any slot', async () => {
    for (const employeeId of [atmUnrecorded, atmUntitled]) {
      for (const slot of [
        'leaderEmployeeId',
        'specialist1EmployeeId',
        'specialist2EmployeeId',
      ] as const) {
        expect(
          await refusal(atmSave(D_ATM, [atmRow({ vehicleId: vAtm1, [slot]: employeeId })])),
          `${employeeId} ${slot}`,
        ).toEqual(atmRefused(`body.rows.0.${slot}`, employeeId, 'NO_ROLE'));
      }
    }
  });

  it('B2 for the recorded: a leader leads, never a specialist’s slot; a specialist anywhere', async () => {
    expect(
      await refusal(
        atmSave(D_ATM, [atmRow({ vehicleId: vAtm1, specialist1EmployeeId: atmLeader })]),
      ),
    ).toEqual(atmRefused('body.rows.0.specialist1EmployeeId', atmLeader, 'WRONG_SLOT'));
    // A specialist may lead (B2).
    const led = await atmSave(D_ATM, [
      atmRow({ vehicleId: vAtm1, leaderEmployeeId: atmSpecialist }),
    ]);
    expect(led.status, JSON.stringify(led.body)).toBe(200);
    const mine = (await atmBoard(D_ATM)).vans.find((van) => van.vehicleId === vAtm1)?.main;
    const res = await atmSave(D_ATM, [
      atmRow({
        id: mine?.id,
        vehicleId: vAtm1,
        leaderEmployeeId: atmLeader,
        specialist1EmployeeId: atmSpecialist,
      }),
    ]);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  });

  it('somebody with no role recorded already on a row stays', async () => {
    const kept = await AtmCrewAssignmentModel.create({
      branchId: oid(A),
      date: D_ATM,
      vehicleId: oid(vAtm2),
      shift: 'morning',
      vanSlot: 'main',
      specialist1EmployeeId: oid(atmUnrecorded),
    });
    const board = await atmBoard(D_ATM);
    expect(atmPerson(board, atmUnrecorded)).toMatchObject({ inCrew: true, roleRecorded: false });
    const mine = board.vans.find((van) => van.vehicleId === vAtm1)?.main;
    const res = await atmSave(D_ATM, [
      atmRow({
        id: mine?.id,
        vehicleId: vAtm1,
        leaderEmployeeId: atmLeader,
        specialist1EmployeeId: atmSpecialist,
      }),
      atmRow({ id: String(kept._id), vehicleId: vAtm2, specialist1EmployeeId: atmUnrecorded }),
    ]);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  });
});

describe('«القادة والأخصائيون» — every ATM person of the branch', () => {
  it('lists every one, the recorded with their role and the others not set yet', async () => {
    const roles = await atmRoles();
    expect(new Map(roles.people.map((p) => [p.employeeId, p.roleRecorded]))).toEqual(
      new Map([
        [atmLeader, true],
        [atmSpecialist, true],
        [atmUnrecorded, false],
        [atmUntitled, false],
      ]),
    );
    expect(roles.people.find((p) => p.employeeId === atmLeader)?.role).toBe('leader');
  });

  it('records a role for somebody with no job title, and the board then offers him', async () => {
    try {
      const res = await call('put', `/atm/crew-roles/${atmUntitled}`, {
        branchId: A,
        role: 'specialist',
      });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(atmPerson(await atmBoard(D_ATM), atmUntitled)).toMatchObject({
        role: 'specialist',
        roleRecorded: true,
      });
    } finally {
      await AtmCrewRoleModel.deleteOne({ employeeId: oid(atmUntitled) }).exec();
    }
  });
});
