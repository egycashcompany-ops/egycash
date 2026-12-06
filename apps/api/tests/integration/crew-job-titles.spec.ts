// The crew boards by the owner's seven job titles (docs/12-planning/atm-crew-board.md §18), over real
// HTTP, real RBAC and a real database.
//
// The owner, 2026-12-06: «دى انواع القادة وانواع الاخصائيين اللى انا عاوزخم يظهر فى نقل الاموال و
// الصراف الالى انت مدخل عدد اكبر من اللى المفروض يكون موجود ف عدل الجزائيه» — with HR's «الوظيفة»
// filter listing «قائد طاقم», «قائد طاقم صراف الى», «أخصائي نقل أموال», «اخصائى نقل اموال مندوب خ…»,
// «اخصائى صراف الى», «اخصائى صراف الى ( تحميل )» and «اخصائى صراف الى ( موتوسيـ…». So:
//   · the cash-transfer pool (the board, «كشف الأطقم», «حضور الطاقم», the pickers) keeps its
//     department, branch and ATM rules and offers only a cash-transfer leader or specialist title;
//     its two saves refuse anybody else NEWLY placed (`OPERATIONS_CREW_MEMBER_JOB_TITLE`), and
//     somebody already on a row stays;
//   · the ATM board and «القادة والأخصائيون» keep ATM's department rule and offer only an ATM
//     leader or specialist title; the ATM save refuses anybody else newly placed (`NOT_CREW`);
//   · the ATM role: the one recorded on «القادة والأخصائيون», else the title's — so the leaders'
//     pool is no longer empty until roles are set.
// No job title, no crew.
//
// Synthetic data only: an invented branch, departments, people, vans and plates. The job titles carry
// the owner's seven NAMES (the two cut off on his screen are cut where it cut them) and one other,
// «سائق»; their codes are invented. Every day is RELATIVE and in the future, one per case group, and
// this file boots its own database.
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
const D_POOL = shift(70); // the cash-transfer pool
const D_SAVE = shift(71); // the cash-transfer save
const D_KEPT = shift(72); // somebody already on a cash-transfer row
const D_ATM = shift(73); // the ATM board and its save
const ROSTER_DAYS = [D_POOL, D_SAVE, D_KEPT, D_ATM];

let A = '';
let cashDept = '';
let atmDept = '';
let typeId = '';
let vCash1 = ''; // JT-C01 — cash, on the roster
let vCash2 = ''; // JT-C02 — cash, off the roster
let vAtm1 = ''; // JT-T01 — ATM, on the roster
let vAtm2 = ''; // JT-T02 — ATM, off the roster

// The job titles, by the owner's names.
const title = {
  citLeader: '',
  citSpecialist: '',
  citSpecialistCut: '',
  atmLeader: '',
  atmSpecialist: '',
  atmLoading: '',
  atmMotorcycleCut: '',
  driver: '',
};

// The cash-transfer department's people.
let citLead = ''; // «قائد طاقم»
let citSpec = ''; // «أخصائي نقل أموال»
let citSpecCut = ''; // «اخصائى نقل اموال مندوب خ»
let cashDriver = ''; // «سائق» — another title
let cashUntitled = ''; // no job title
let cashAtmTitled = ''; // «اخصائى صراف الى» in the cash department
// The ATM department's people.
let atmLead = ''; // «قائد طاقم صراف الى»
let atmSpec = ''; // «اخصائى صراف الى»
let atmLoading = ''; // «اخصائى صراف الى ( تحميل )»
let atmMoto = ''; // «اخصائى صراف الى ( موتوسيـ»
let atmDriver = ''; // «سائق»
let atmUntitled = ''; // no job title
let atmCitTitled = ''; // «قائد طاقم» in the ATM department

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-crew-job-titles-test-${Date.now()}`;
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
let phone = 66_000_000;
const mkEmployee = async (fullNameAr: string, departmentId: string, jobTitleId: string) => {
  nid += 1;
  phone += 1;
  const res = await call('post', '/hr/employees/direct', {
    personal: {
      identity: {
        fullNameAr,
        nationalId: `290010101${String(70_000 + nid).padStart(5, '0')}`,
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
  const id = await mkEmployee(fullNameAr, departmentId, title.driver);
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
const titleRefused = (employeeId: string, index = 0) => ({
  code: ErrorCodes.OPERATIONS_CREW_MEMBER_JOB_TITLE,
  details: [
    { field: 'employeeId', code: 'JOB_TITLE', message: employeeId },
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
  adminId = await mkUser('crew-jt-admin@ecms.local');
  await rbacService.ensureAssignment(adminId, String(superAdmin._id), 'organization');
  await settingsService.set(orgCtx(), {
    key: SettingKeys.TotpEnforcedForPrivileged,
    scope: 'organization',
    value: false,
  });
  adminToken = await login('crew-jt-admin@ecms.local');

  A = await post('/platform/branches', { code: '94', name: { ar: 'فرع وظائف أ', en: 'SYN JT A' } });
  cashDept = await post('/platform/departments', {
    code: 'JT-CASH-A',
    name: { ar: 'نقل الأموال', en: 'Cash Transfer' },
    branchId: A,
  });
  atmDept = await post('/platform/departments', {
    code: 'JT-ATM-A',
    name: { ar: 'الصراف الآلي', en: 'ATM' },
    branchId: A,
  });
  const mkTitle = (code: string, ar: string, en: string) =>
    post('/platform/job-titles', { code, name: { ar, en }, jobGrade: 'G1' });
  title.citLeader = await mkTitle('JT-01', 'قائد طاقم', 'SYN Crew leader');
  title.atmLeader = await mkTitle('JT-02', 'قائد طاقم صراف الى', 'SYN ATM crew leader');
  title.citSpecialist = await mkTitle('JT-03', 'أخصائي نقل أموال', 'SYN Cash specialist');
  title.citSpecialistCut = await mkTitle(
    'JT-04',
    'اخصائى نقل اموال مندوب خ',
    'SYN Cash specialist (cut)',
  );
  title.atmSpecialist = await mkTitle('JT-05', 'اخصائى صراف الى', 'SYN ATM specialist');
  title.atmLoading = await mkTitle('JT-06', 'اخصائى صراف الى ( تحميل )', 'SYN ATM loading');
  title.atmMotorcycleCut = await mkTitle('JT-07', 'اخصائى صراف الى ( موتوسيـ', 'SYN ATM (cut)');
  title.driver = await mkTitle('JT-08', 'سائق', 'SYN Driver');

  const type = await call('post', '/fleet/vehicle-types', {
    name: { ar: 'مصفحة وظائف تجريبية', en: 'SYN JT Armored' },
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
  vCash1 = await mkVehicle('JT-C01', cashOp);
  vCash2 = await mkVehicle('JT-C02', cashOp);
  vAtm1 = await mkVehicle('JT-T01', atmOp);
  vAtm2 = await mkVehicle('JT-T02', atmOp);
  for (const date of ROSTER_DAYS) {
    const roster = await call('post', '/fleet/roster', {
      date,
      rows: [vCash1, vAtm1].map((vehicleId) => ({ vehicleId, notes: 'jt' })),
    });
    expect(roster.status, JSON.stringify(roster.body)).toBe(200);
  }

  citLead = await mkEmployee('قائد وظيفة تجريبي', cashDept, title.citLeader);
  citSpec = await mkEmployee('أخصائي وظيفة تجريبي', cashDept, title.citSpecialist);
  citSpecCut = await mkEmployee('مندوب وظيفة تجريبي', cashDept, title.citSpecialistCut);
  cashDriver = await mkEmployee('سائق نقل تجريبي', cashDept, title.driver);
  cashUntitled = await mkUntitled('بلا وظيفة نقل تجريبي', cashDept);
  cashAtmTitled = await mkEmployee('صراف في النقل تجريبي', cashDept, title.atmSpecialist);
  atmLead = await mkEmployee('قائد صراف تجريبي', atmDept, title.atmLeader);
  atmSpec = await mkEmployee('أخصائي صراف تجريبي', atmDept, title.atmSpecialist);
  atmLoading = await mkEmployee('تحميل صراف تجريبي', atmDept, title.atmLoading);
  atmMoto = await mkEmployee('دراجة صراف تجريبي', atmDept, title.atmMotorcycleCut);
  atmDriver = await mkEmployee('سائق صراف تجريبي', atmDept, title.driver);
  atmUntitled = await mkUntitled('بلا وظيفة صراف تجريبي', atmDept);
  atmCitTitled = await mkEmployee('قائد نقل في الصراف تجريبي', atmDept, title.citLeader);

  // The cash-transfer crew: the cash department, ticked on «إدارات العمليات»; the leader's flag, as
  // «كشف الأطقم» records it (the slot rule still reads the flags, Round 23).
  await setSetting(OperationsSettingKeys.CrewDepartmentIds, [cashDept]);
  const flagged = await call('put', `/operations/crew-board/requirements/${citLead}`, {
    isCaptain: true,
  });
  expect(flagged.status, JSON.stringify(flagged.body)).toBe(200);
}, 300_000);

afterAll(async () => {
  await disconnectMongo();
  await replSet?.stop();
});

describe('the cash-transfer pool — only «قائد طاقم» and the «أخصائي نقل أموال…» titles', () => {
  // Read when a case runs: the people are made in `beforeAll`.
  const offered = () => [citLead, citSpec, citSpecCut].sort();
  const notOffered = () => [cashDriver, cashUntitled, cashAtmTitled, atmLead, atmCitTitled];

  it('the branch’s pool: the titled, never another title, no title, or an ATM title', async () => {
    const pool = memberIds(await branchPool(D_POOL));
    expect([...pool].sort()).toEqual(offered());
    for (const id of notOffered()) expect(pool, id).not.toContain(id);
  });

  it('«كشف الأطقم», the pickers’ pool for a day, and «حضور الطاقم» read the same pool', async () => {
    for (const pool of [await crewList(), await dayPool(D_POOL), await attendance(D_POOL)]) {
      expect([...memberIds(pool)].sort()).toEqual(offered());
    }
    // Its «الوظيفة» still names each one’s title.
    const lead = (await crewList()).members.find((member) => member.employeeId === citLead);
    expect(lead?.jobTitle).toEqual({
      id: title.citLeader,
      name: { ar: 'قائد طاقم', en: 'SYN Crew leader' },
    });
  });

  it('the fallback (no department ticked) asks the title too', async () => {
    await setSetting(OperationsSettingKeys.CrewDepartmentIds, []);
    // Whoever holds a requirements row: the leader — and the driver, written straight in.
    const flagged = await call('put', `/operations/crew-board/requirements/${cashDriver}`, {
      isSpecialist: true,
    });
    expect(flagged.status, JSON.stringify(flagged.body)).toBe(200);
    expect(memberIds(await crewList())).toEqual([citLead]);
  });
});

describe('the cash-transfer saves — a newly placed person needs a crew title', () => {
  it('the board: another title, no title and an ATM title are refused, each on its row', async () => {
    for (const employeeId of [cashDriver, cashUntitled, cashAtmTitled]) {
      expect(
        await refusal(plan(D_SAVE, [{ vehicleId: vCash1, specialist1EmployeeIds: [employeeId] }])),
      ).toEqual(titleRefused(employeeId));
    }
    // The second row names him: the row is the one that placed him.
    expect(
      await refusal(
        plan(D_SAVE, [
          { vehicleId: vCash1, captainEmployeeIds: [citLead] },
          { vehicleId: vCash2, specialist2EmployeeIds: [cashDriver] },
        ]),
      ),
    ).toEqual(titleRefused(cashDriver, 1));
  });

  it('the board: ATM’s staff keep their own refusal, asked first', async () => {
    expect(
      (await refusal(plan(D_SAVE, [{ vehicleId: vCash1, specialist1EmployeeIds: [atmLead] }])))
        .code,
    ).toBe(ErrorCodes.OPERATIONS_CREW_MEMBER_ATM);
  });

  it('the board: the titled save', async () => {
    const res = await plan(D_SAVE, [
      {
        vehicleId: vCash1,
        captainEmployeeIds: [citLead],
        specialist1EmployeeIds: [citSpec],
        specialist2EmployeeIds: [citSpecCut],
      },
    ]);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  });

  it('the standing crew: refused for another title or none, taken for the titled', async () => {
    expect(
      await refusal(standingSave([{ vehicleId: vCash2, specialist1EmployeeIds: [cashDriver] }])),
    ).toEqual(titleRefused(cashDriver));
    expect(
      await refusal(standingSave([{ vehicleId: vCash2, specialist1EmployeeIds: [cashUntitled] }])),
    ).toEqual(titleRefused(cashUntitled));
    const saved = await ok<OperationsStandingCrewBoardDto>(
      standingSave([{ vehicleId: vCash2, specialist1EmployeeIds: [citSpec] }]),
    );
    expect(saved.rows.find((row) => row.vehicleId === vCash2)).toMatchObject({
      specialist1EmployeeIds: [citSpec],
    });
  });
});

describe('the cash-transfer saves — somebody already on a row stays', () => {
  it('the board keeps him on his row and names him among the seated; a new seat is refused', async () => {
    const dayId = (await operationsDayService.ensureForDate(at(D_KEPT), adminId))._id;
    const kept = await OperationsCrewAssignmentModel.create({
      operationsDayId: dayId,
      vehicleId: oid(vCash2),
      fleetDutyAssignmentId: null,
      branchId: oid(A),
      captainEmployeeIds: [],
      specialist1EmployeeIds: [oid(cashDriver)],
      specialist2EmployeeIds: [],
      notes: null,
    });
    const pool = await branchPool(D_KEPT);
    expect(memberIds(pool)).not.toContain(cashDriver);
    expect(pool.seated.map((member) => member.employeeId)).toEqual([cashDriver]);
    // His row saves with him on it, and with a titled specialist added.
    const crewAssignmentId = String(kept._id);
    const res = await plan(D_KEPT, [
      {
        vehicleId: vCash2,
        crewAssignmentId,
        specialist1EmployeeIds: [cashDriver],
        specialist2EmployeeIds: [citSpec],
      },
    ]);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    // Moved to another row, he is a new seat.
    expect(
      await refusal(
        plan(D_KEPT, [
          { vehicleId: vCash2, crewAssignmentId, specialist2EmployeeIds: [citSpec] },
          { vehicleId: vCash1, specialist1EmployeeIds: [cashDriver] },
        ]),
      ),
    ).toEqual(titleRefused(cashDriver, 1));
  });

  it('the standing crew keeps him on his vehicle’s row', async () => {
    const row = await OperationsStandingCrewModel.create({
      vehicleId: oid(vCash1),
      specialist1EmployeeIds: [oid(cashUntitled)],
    });
    try {
      const res = await standingSave([
        {
          vehicleId: vCash1,
          captainEmployeeIds: [citLead],
          specialist1EmployeeIds: [cashUntitled],
        },
      ]);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
    } finally {
      await OperationsStandingCrewModel.deleteOne({ _id: row._id }).exec();
    }
  });
});

describe('the ATM board — only «قائد طاقم صراف آلي» and the «أخصائي صراف آلي…» titles', () => {
  it('offers the ATM-titled of ATM’s department, never another title, no title or a cash title', async () => {
    const board = await atmBoard(D_ATM);
    const crew = board.people.filter((person) => person.inCrew).map((p) => p.employeeId);
    expect([...crew].sort()).toEqual([atmLead, atmSpec, atmLoading, atmMoto].sort());
    for (const id of [atmDriver, atmUntitled, atmCitTitled, cashAtmTitled, citLead]) {
      expect(crew, id).not.toContain(id);
    }
  });

  it('reads the role from the title while none is recorded — the leaders’ pool is not empty', async () => {
    const board = await atmBoard(D_ATM);
    expect(atmPerson(board, atmLead)).toMatchObject({ role: 'leader', roleRecorded: false });
    for (const id of [atmSpec, atmLoading, atmMoto]) {
      expect(atmPerson(board, id), id).toMatchObject({ role: 'specialist', roleRecorded: false });
    }
  });

  it('the save refuses another title or none newly placed, and takes the titled', async () => {
    for (const employeeId of [atmDriver, atmUntitled, atmCitTitled]) {
      expect(
        await refusal(
          atmSave(D_ATM, [atmRow({ vehicleId: vAtm1, specialist1EmployeeId: employeeId })]),
        ),
      ).toEqual(atmRefused('body.rows.0.specialist1EmployeeId', employeeId, 'NOT_CREW'));
    }
    // The title's leader is a leader: never in a specialist's slot (B2).
    expect(
      await refusal(atmSave(D_ATM, [atmRow({ vehicleId: vAtm1, specialist1EmployeeId: atmLead })])),
    ).toEqual(atmRefused('body.rows.0.specialist1EmployeeId', atmLead, 'WRONG_SLOT'));
    const res = await atmSave(D_ATM, [
      atmRow({
        vehicleId: vAtm1,
        leaderEmployeeId: atmLead,
        specialist1EmployeeId: atmSpec,
        specialist2EmployeeId: atmLoading,
      }),
    ]);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  });

  it('somebody already on a row stays, named «not of the crew»', async () => {
    const kept = await AtmCrewAssignmentModel.create({
      branchId: oid(A),
      date: D_ATM,
      vehicleId: oid(vAtm2),
      shift: 'morning',
      vanSlot: 'main',
      specialist1EmployeeId: oid(atmDriver),
    });
    const board = await atmBoard(D_ATM);
    expect(atmPerson(board, atmDriver)).toMatchObject({ inCrew: false });
    const mine = board.vans.find((van) => van.vehicleId === vAtm1)?.main;
    const res = await atmSave(D_ATM, [
      atmRow({
        id: mine?.id,
        vehicleId: vAtm1,
        leaderEmployeeId: atmLead,
        specialist1EmployeeId: atmSpec,
        specialist2EmployeeId: atmLoading,
      }),
      atmRow({ id: String(kept._id), vehicleId: vAtm2, specialist1EmployeeId: atmDriver }),
    ]);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  });
});

describe('«القادة والأخصائيون» — the title’s role by default, the recorded one over it', () => {
  it('lists the ATM-titled only, each with his title’s role, none recorded', async () => {
    const roles = await atmRoles();
    expect(new Map(roles.people.map((p) => [p.employeeId, [p.role, p.roleRecorded]]))).toEqual(
      new Map([
        [atmLead, ['leader', false]],
        [atmSpec, ['specialist', false]],
        [atmLoading, ['specialist', false]],
        [atmMoto, ['specialist', false]],
      ]),
    );
  });

  it('a role recorded overrides the title’s — on the screen and on the board', async () => {
    try {
      for (const [employeeId, role] of [
        [atmLead, 'specialist'],
        [atmMoto, 'leader'],
      ] as const) {
        const res = await call('put', `/atm/crew-roles/${employeeId}`, { branchId: A, role });
        expect(res.status, JSON.stringify(res.body)).toBe(200);
      }
      const roles = new Map((await atmRoles()).people.map((p) => [p.employeeId, p]));
      expect(roles.get(atmLead)).toMatchObject({ role: 'specialist', roleRecorded: true });
      expect(roles.get(atmMoto)).toMatchObject({ role: 'leader', roleRecorded: true });
      const board = await atmBoard(D_ATM);
      expect(atmPerson(board, atmLead)).toMatchObject({ role: 'specialist', roleRecorded: true });
      expect(atmPerson(board, atmMoto)).toMatchObject({ role: 'leader', roleRecorded: true });
    } finally {
      await AtmCrewRoleModel.deleteMany({}).exec();
    }
  });

  it('refuses a role for somebody without an ATM crew title', async () => {
    for (const employeeId of [atmDriver, atmUntitled]) {
      expect(
        await refusal(
          call('put', `/atm/crew-roles/${employeeId}`, { branchId: A, role: 'leader' }),
        ),
      ).toEqual(atmRefused('params.employeeId', employeeId, 'NOT_CREW'));
    }
  });
});
