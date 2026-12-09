// S8 — the hard separation between the cash-transfer («نقل الأموال») crew screens and ATM
// (docs/12-planning/atm-crew-board.md §16), over real HTTP, real RBAC and a real database.
//
// The owner, 2026-12-01: «كشف الطاقم والطاقم الثابت متغيروش ليه ؟ انا اصلا عاوز ميبقاش ف اوبشن ان نقل
// اموال تظهرلها اى حاجة منatm والعكس فهمت». On EVERY cash-transfer crew screen — «لوحة التشغيلة», «الطاقم
// الثابت», «كشف الأطقم» — an ATM van is never listed, offered or accepted, and an ATM person is never
// listed, offered or accepted:
//   · an ATM van is a Fleet vehicle whose «التشغيل» Fleet classifies as ATM — EVEN IF
//     `operations.cashTransferOperationIds` names that operation;
//   · an ATM person is somebody HR places in ATM's staff list — the list the ATM board offers
//     (`atm.maintenanceLeaderDepartmentIds` as saved, or none ticked, every active department named
//     for ATM) — EVEN IF «إدارات العمليات» ticks that department, on the configured path and the
//     unconfigured one alike;
//   · and the reverse («والعكس»): the ATM board offers only ATM vans and ATM-list people, so nothing
//     is offered on both sides — but, while ATM's crew job titles are ticked, a titled ATM person in
//     a cash-transfer department, whom cash transfer still offers (§21, G-35; the last block).
// Every read of the crew pool leaves ATM's staff out — the dialogs' and «توزيع المحصنات»'s unbranched
// pool and «حضور الطاقم» too (code review 2026-12-02: the owner's words cover every cash-transfer
// screen that offers crew people); the unbranched board keeps its answer. With ATM not loaded,
// `operations-crew-atm-separation-no-atm.spec.ts` shows the name rule answering alone.
//
// Synthetic data only: invented branch, departments, people, vans and plates. Every day is RELATIVE
// and in the future, one per case group, and this file boots its own database.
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
  type FleetVehicleDto,
  type FleetVehicleTypeDto,
  type OperationsCrewAttendanceDayDto,
  type OperationsCrewBoardDto,
  type OperationsCrewBranchBoardDto,
  type OperationsCrewBranchDirectoryDto,
  type OperationsCrewDirectoryDto,
  type OperationsStandingCrewBoardDto,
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
import { OperationsCrewAssignmentModel } from '../../src/modules/operations/crew/crew-assignment.model';
import { OperationsCrewRequirementsModel } from '../../src/modules/operations/crew/crew-requirements.model';
import { OperationsStandingCrewModel } from '../../src/modules/operations/standing-crew/standing-crew.model';
import { operationsDayService } from '../../src/modules/operations/days/day.service';
import { type AuthContext } from '../../src/shared/types';

const PASSWORD = 'Str0ng#Pass!';
let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminId = '';
let adminToken = '';

const shift = (days: number): string => addDaysYmd(cairoYmd(new Date()), days);
const at = (date: string) => new Date(`${date}T00:00:00.000Z`);
// One day per case group, so no group meets another's rows.
const D_BOARD = shift(90); // the board's lists
const D_SAVE = shift(91); // the board's save
const D_REVERSE = shift(92); // the reverse
const D_DOWN = shift(93); // the downstream reads
const D_TITLES = shift(94); // §21 — the ATM crew's job titles
const ROSTER_DAYS = [D_BOARD, D_SAVE, D_REVERSE, D_DOWN, D_TITLES];

// The branch (invented) and its departments: the cash department, the ATM-named one, and a
// technicians' department no name test reads as ATM (ATM's card may tick it).
let A = '';
let cashDeptA = '';
let atmDeptA = '';
let techDeptA = '';
let jobTitleId = '';
let typeId = '';
let cashOp = ''; // «نقل أموال» — Fleet's rule reads it as cash
let atmOp = ''; // «ماكينات ATM» — Fleet's rule reads it as ATM
let otherOp = ''; // «ملاكى» — neither

let vCash1 = ''; // SEP-C01 — cash, on the roster
let vCash2 = ''; // SEP-C02 — cash, off the roster
let vAtm1 = ''; // SEP-T01 — ATM, on the roster
let vAtm2 = ''; // SEP-T02 — ATM, off the roster
let vOther = ''; // SEP-O01 — «ملاكى», off the roster

let capA = ''; // the cash department, captain
let specA = ''; // the cash department, specialist
let atmEmp = ''; // «الصراف الآلي», a requirements row from before (written straight in)
let techEmp = ''; // the technicians, a requirements row (set while nobody called them ATM)
let atmTitleId = ''; // §21 — a job title ticked as ATM crew in some cases
let titledEmp = ''; // §21 — the cash department, holding that title, a requirements row

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-ops-crew-atm-separation-test-${Date.now()}`;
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
/** Every setting this file moves, back to none after each case. */
afterEach(async () => {
  await setSetting(OperationsSettingKeys.CashTransferOperationIds, []);
  await setSetting(OperationsSettingKeys.CrewDepartmentIds, []);
  await setSetting(AtmSettingKeys.MaintenanceLeaderDepartmentIds, []);
  await setSetting(AtmSettingKeys.CrewJobTitleIds, []);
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
let phone = 64_000_000;
const mkEmployee = async (
  fullNameAr: string,
  departmentId: string,
  titleId: string = jobTitleId,
) => {
  nid += 1;
  phone += 1;
  const res = await call('post', '/hr/employees/direct', {
    personal: {
      identity: {
        fullNameAr,
        nationalId: `290010101${String(60_000 + nid).padStart(5, '0')}`,
        nationality: 'Egyptian',
      },
      contact: { primaryPhone: `011${String(phone).padStart(8, '0')}` },
      experience: [],
      drivingLicenses: [],
      certifications: [],
      references: [],
    },
    employment: {
      jobTitleId: titleId,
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

let plates = 0;
const mkVehicle = async (code: string, operationId: string) => {
  plates += 1;
  const res = await call('post', '/fleet/vehicles', {
    code,
    typeId,
    plateNumber: `س ف ${plates}`,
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
const dayIdOf = async (date: string): Promise<Types.ObjectId> =>
  (await operationsDayService.ensureForDate(at(date), adminId))._id;

// The reads every screen makes.
const branchBoard = (date: string) =>
  ok<OperationsCrewBranchBoardDto>(
    call('get', `/operations/crew-board?date=${date}&branchId=${A}`),
  );
const branchPool = (date: string) =>
  ok<OperationsCrewBranchDirectoryDto>(
    call('get', `/operations/crew-board/directory?date=${date}&branchId=${A}`),
  );
/**
 * «كشف الأطقم», «الطاقم الثابت»'s people and «إدارات العمليات»: the company's crew list — the
 * unbranched pool, never with ATM's staff (no opt-in: every reader of the pool leaves them out).
 */
const crewList = () =>
  ok<OperationsCrewDirectoryDto>(call('get', '/operations/crew-board/directory'));
const standing = () => ok<OperationsStandingCrewBoardDto>(call('get', '/operations/standing-crew'));
const atmBoard = (date: string) =>
  ok<AtmCrewBoardDto>(call('get', `/atm/crew-board?date=${date}&branchId=${A}`));
const plan = (date: string, rows: object[]) =>
  call('post', '/operations/crew-board', { date, branchId: A, rows });

const boardVans = (board: OperationsCrewBranchBoardDto): string[] => [
  ...board.rows.map((row) => row.vehicleId),
  ...board.freeVehicles.map((van) => van.vehicleId),
];
const memberIds = (pool: { members: { employeeId: string }[] }): string[] =>
  pool.members.map((member) => member.employeeId);
const atmVanIds = (board: AtmCrewBoardDto): string[] => [
  ...board.vans.map((van) => van.vehicleId),
  ...board.freeVans.map((van) => van.vehicleId),
];
const atmPeople = (board: AtmCrewBoardDto): string[] =>
  board.people.filter((person) => person.inCrew).map((person) => person.employeeId);

/** The refusal of one save — its code and its details, in order. */
const refusal = async (req: request.Test) => {
  const res = await req;
  expect(res.status, JSON.stringify(res.body)).toBe(422);
  return { code: errorOf(res).code, details: errorOf(res).details };
};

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
  adminId = await mkUser('ops-sep-admin@ecms.local');
  await rbacService.ensureAssignment(adminId, String(superAdmin._id), 'organization');
  await settingsService.set(orgCtx(), {
    key: SettingKeys.TotpEnforcedForPrivileged,
    scope: 'organization',
    value: false,
  });
  adminToken = await login('ops-sep-admin@ecms.local');

  A = await post('/platform/branches', { code: '96', name: { ar: 'فرع فصل أ', en: 'SYN SEP A' } });
  cashDeptA = await post('/platform/departments', {
    code: 'SEP-CASH-A',
    name: { ar: 'نقل الأموال', en: 'Cash Transfer' },
    branchId: A,
  });
  atmDeptA = await post('/platform/departments', {
    code: 'SEP-ATM-A',
    name: { ar: 'الصراف الآلي', en: 'ATM' },
    branchId: A,
  });
  techDeptA = await post('/platform/departments', {
    code: 'SEP-TECH-A',
    name: { ar: 'فنيو الصيانة', en: 'Maintenance technicians' },
    branchId: A,
  });
  jobTitleId = await post('/platform/job-titles', {
    code: 'SEP-CREW',
    name: { ar: 'أخصائي فصل تجريبي', en: 'SYN Separation Specialist' },
    jobGrade: 'G1',
  });

  const type = await call('post', '/fleet/vehicle-types', {
    name: { ar: 'مصفحة فصل تجريبية', en: 'SYN Separation Armored' },
    maintenanceIntervalKm: 10_000,
  });
  expect(type.status).toBe(201);
  typeId = data<FleetVehicleTypeDto>(type).id;
  cashOp = await post('/fleet/catalog-items', {
    kind: 'operation',
    name: { ar: 'نقل أموال', en: 'Cash transfer' },
  });
  atmOp = await post('/fleet/catalog-items', {
    kind: 'operation',
    name: { ar: 'ماكينات ATM', en: 'ATM machines' },
  });
  otherOp = await post('/fleet/catalog-items', {
    kind: 'operation',
    name: { ar: 'ملاكى', en: 'Private' },
  });
  vCash1 = await mkVehicle('SEP-C01', cashOp);
  vCash2 = await mkVehicle('SEP-C02', cashOp);
  vAtm1 = await mkVehicle('SEP-T01', atmOp);
  vAtm2 = await mkVehicle('SEP-T02', atmOp);
  vOther = await mkVehicle('SEP-O01', otherOp);
  for (const date of ROSTER_DAYS) {
    const roster = await call('post', '/fleet/roster', {
      date,
      rows: [vCash1, vAtm1].map((vehicleId) => ({ vehicleId, notes: 'sep' })),
    });
    expect(roster.status, JSON.stringify(roster.body)).toBe(200);
  }

  capA = await mkEmployee('قائد فصل تجريبي', cashDeptA);
  specA = await mkEmployee('أخصائي فصل تجريبي', cashDeptA);
  atmEmp = await mkEmployee('موظف صراف فصل تجريبي', atmDeptA);
  techEmp = await mkEmployee('فني فصل تجريبي', techDeptA);
  atmTitleId = await post('/platform/job-titles', {
    code: 'SEP-ATM-TITLE',
    name: { ar: 'وظيفة صراف فصل تجريبية', en: 'SYN Separation ATM title' },
    jobGrade: 'G1',
  });
  titledEmp = await mkEmployee('حامل وظيفة فصل تجريبي', cashDeptA, atmTitleId);
  const flag = async (employeeId: string, flags: object) => {
    const res = await call('put', `/operations/crew-board/requirements/${employeeId}`, flags);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  };
  await flag(capA, { isCaptain: true });
  await flag(specA, { isSpecialist: true });
  await flag(techEmp, { isCaptain: true, isSpecialist: true });
  // Flagged while no title is ticked: a cash captain until his title is ticked as ATM's (§21).
  await flag(titledEmp, { isCaptain: true });
  // A row «كشف الأطقم» can no longer write for ATM staff — as if written before (the fallback lists
  // whoever holds one).
  await OperationsCrewRequirementsModel.create({
    employeeId: oid(atmEmp),
    isCaptain: true,
    isSpecialist: true,
  });
}, 300_000);

afterAll(async () => {
  await disconnectMongo();
  await replSet?.stop();
});

describe('«لوحة التشغيلة» — no ATM van and no ATM person, listed or offered', () => {
  it('the roster rows and «بدون سيارة» hold no ATM van; the cash count counts none', async () => {
    const board = await branchBoard(D_BOARD);
    expect(board.rows.map((row) => row.vehicleId)).toEqual([vCash1]);
    // The roster's cash van with no crew yet, and the cash van off the roster.
    expect(new Set(board.freeVehicles.map((van) => van.vehicleId))).toEqual(
      new Set([vCash1, vCash2]),
    );
    expect(board.cash.vehicles).toBe(2);
  });

  it('the cash setting naming the ATM operation offers no ATM van either (Fleet’s ATM wins)', async () => {
    await setSetting(OperationsSettingKeys.CashTransferOperationIds, [cashOp, atmOp]);
    const board = await branchBoard(D_BOARD);
    expect(boardVans(board)).not.toContain(vAtm1);
    expect(boardVans(board)).not.toContain(vAtm2);
    expect(board.rows.map((row) => row.vehicleId)).toEqual([vCash1]);
    expect(board.cash.vehicles).toBe(2);
    // …and naming ONLY the ATM operation leaves the branch no cash van at all.
    await setSetting(OperationsSettingKeys.CashTransferOperationIds, [atmOp]);
    const none = await branchBoard(D_BOARD);
    expect(none.cash.vehicles).toBe(0);
    expect(boardVans(none)).toEqual([]);
  });

  it('a held off-roster ATM van is never listed; another non-cash van stays, marked (DC-13)', async () => {
    const dayId = await dayIdOf(D_BOARD);
    for (const vehicleId of [vAtm2, vOther]) {
      await OperationsCrewAssignmentModel.create({
        operationsDayId: dayId,
        vehicleId: oid(vehicleId),
        fleetDutyAssignmentId: null,
        branchId: oid(A),
        captainEmployeeIds: [oid(capA)].filter(() => vehicleId === vOther),
        specialist1EmployeeIds: [],
        specialist2EmployeeIds: [],
        notes: 'محفوظ',
      });
    }
    const board = await branchBoard(D_BOARD);
    expect(board.rows.map((row) => row.vehicleId)).not.toContain(vAtm2);
    expect(board.rows.find((row) => row.vehicleId === vOther)).toMatchObject({ notCash: true });
    await OperationsCrewAssignmentModel.deleteMany({ operationsDayId: dayId }).exec();
  });

  it('the standing crew it loads holds no ATM van', async () => {
    const atmStanding = await OperationsStandingCrewModel.create({ vehicleId: oid(vAtm2) });
    const cashStanding = await OperationsStandingCrewModel.create({ vehicleId: oid(vCash2) });
    try {
      const board = await branchBoard(D_BOARD);
      expect(board.standingVehicleIds).toContain(vCash2);
      expect(board.standingVehicleIds).not.toContain(vAtm2);
    } finally {
      await OperationsStandingCrewModel.deleteMany({
        _id: { $in: [atmStanding._id, cashStanding._id] },
      }).exec();
    }
  });

  it('the pool offers no ATM person — unconfigured, and with the ATM department ticked on «إدارات العمليات»', async () => {
    const fallback = memberIds(await branchPool(D_BOARD));
    expect(fallback).toEqual(expect.arrayContaining([capA, specA, techEmp]));
    expect(fallback).not.toContain(atmEmp);

    await setSetting(OperationsSettingKeys.CrewDepartmentIds, [cashDeptA, atmDeptA]);
    const configured = memberIds(await branchPool(D_BOARD));
    expect(configured).toEqual(expect.arrayContaining([capA, specA]));
    expect(configured).not.toContain(atmEmp);
  });

  it('ATM’s card ticked: its units decide on both sides — the technicians are ATM’s, «الصراف الآلي» is not', async () => {
    await setSetting(AtmSettingKeys.MaintenanceLeaderDepartmentIds, [techDeptA]);
    const pool = memberIds(await branchPool(D_BOARD));
    expect(pool).not.toContain(techEmp);
    expect(pool).toContain(atmEmp);
    const atm = atmPeople(await atmBoard(D_BOARD));
    expect(atm).toContain(techEmp);
    expect(atm).not.toContain(atmEmp);
  });
});

describe('«لوحة التشغيلة»’s save — an ATM van or person is refused, with its own code', () => {
  const vanRefused = (vehicleId: string) => ({
    code: ErrorCodes.OPERATIONS_CREW_VEHICLE_ATM,
    details: [
      { field: 'vehicleId', code: 'ATM_VEHICLE', message: vehicleId },
      { field: 'rows', code: 'ROW_INDEX', message: '0' },
    ],
  });
  const personRefused = (employeeId: string) => ({
    code: ErrorCodes.OPERATIONS_CREW_MEMBER_ATM,
    details: [
      { field: 'employeeId', code: 'ATM_CREW', message: employeeId },
      { field: 'rows', code: 'ROW_INDEX', message: '0' },
    ],
  });

  it('an ATM van — on the roster or off it — is refused, the cash setting naming it or not', async () => {
    for (const vehicleId of [vAtm1, vAtm2]) {
      expect(await refusal(plan(D_SAVE, [{ vehicleId, captainEmployeeIds: [capA] }]))).toEqual(
        vanRefused(vehicleId),
      );
    }
    await setSetting(OperationsSettingKeys.CashTransferOperationIds, [cashOp, atmOp]);
    expect(await refusal(plan(D_SAVE, [{ vehicleId: vAtm2 }]))).toEqual(vanRefused(vAtm2));
    // A van that is not cash and not ATM keeps its own refusal.
    expect((await refusal(plan(D_SAVE, [{ vehicleId: vOther }]))).code).toBe(
      ErrorCodes.OPERATIONS_CREW_VEHICLE_NOT_CASH,
    );
  });

  it('an ATM person is refused — unconfigured, and with his department ticked on «إدارات العمليات»', async () => {
    const row = { vehicleId: vCash1, specialist1EmployeeIds: [atmEmp] };
    expect(await refusal(plan(D_SAVE, [row]))).toEqual(personRefused(atmEmp));
    await setSetting(OperationsSettingKeys.CrewDepartmentIds, [cashDeptA, atmDeptA]);
    expect(await refusal(plan(D_SAVE, [row]))).toEqual(personRefused(atmEmp));
    // ATM's card ticking the technicians makes them ATM's on the save too.
    await setSetting(AtmSettingKeys.MaintenanceLeaderDepartmentIds, [techDeptA]);
    expect(
      await refusal(plan(D_SAVE, [{ vehicleId: vCash1, captainEmployeeIds: [techEmp] }])),
    ).toEqual(personRefused(techEmp));
  });

  it('a cash van and cash people still save', async () => {
    const saved = await ok<OperationsCrewBranchBoardDto>(
      plan(D_SAVE, [
        { vehicleId: vCash1, captainEmployeeIds: [capA], specialist1EmployeeIds: [specA] },
      ]),
    );
    expect(saved.rows.find((row) => row.vehicleId === vCash1)?.crew).toMatchObject({
      captainEmployeeIds: [capA],
      specialist1EmployeeIds: [specA],
    });
  });
});

describe('«الطاقم الثابت» — its rows, «إضافة سيارة», its people and its save', () => {
  it('«إضافة سيارة» offers every vehicle but ATM vans — not only cash ones', async () => {
    const offered = (await standing()).available.map((van) => van.vehicleId);
    expect(offered).toEqual(expect.arrayContaining([vCash1, vCash2, vOther]));
    expect(offered).not.toContain(vAtm1);
    expect(offered).not.toContain(vAtm2);
  });

  it('with the cash setting naming the ATM operation: the setting’s vans, ATM vans still out', async () => {
    await setSetting(OperationsSettingKeys.CashTransferOperationIds, [cashOp, atmOp]);
    const board = await standing();
    expect(board.availableIsFiltered).toBe(true);
    expect(new Set(board.available.map((van) => van.vehicleId))).toEqual(new Set([vCash1, vCash2]));
  });

  it('a standing row on an ATM van is never listed', async () => {
    const row = await OperationsStandingCrewModel.create({ vehicleId: oid(vAtm1) });
    try {
      expect((await standing()).rows.map((each) => each.vehicleId)).not.toContain(vAtm1);
    } finally {
      await OperationsStandingCrewModel.deleteOne({ _id: row._id }).exec();
    }
  });

  it('its people picker — the crew list without ATM — offers no ATM person', async () => {
    expect(memberIds(await crewList())).not.toContain(atmEmp);
  });

  it('its save refuses an ATM van added and an ATM person seated, and takes the rest', async () => {
    expect(
      await refusal(call('put', '/operations/standing-crew', { rows: [{ vehicleId: vAtm2 }] })),
    ).toEqual({
      code: ErrorCodes.OPERATIONS_CREW_VEHICLE_ATM,
      details: [
        { field: 'vehicleId', code: 'ATM_VEHICLE', message: vAtm2 },
        { field: 'rows', code: 'ROW_INDEX', message: '0' },
      ],
    });
    await setSetting(OperationsSettingKeys.CrewDepartmentIds, [cashDeptA, atmDeptA]);
    expect(
      await refusal(
        call('put', '/operations/standing-crew', {
          rows: [{ vehicleId: vOther, specialist1EmployeeIds: [atmEmp] }],
        }),
      ),
    ).toEqual({
      code: ErrorCodes.OPERATIONS_CREW_MEMBER_ATM,
      details: [
        { field: 'employeeId', code: 'ATM_CREW', message: atmEmp },
        { field: 'rows', code: 'ROW_INDEX', message: '0' },
      ],
    });
    const saved = await ok<OperationsStandingCrewBoardDto>(
      call('put', '/operations/standing-crew', {
        rows: [{ vehicleId: vOther, captainEmployeeIds: [capA] }],
      }),
    );
    expect(saved.rows.map((row) => row.vehicleId)).toContain(vOther);
  });
});

describe('«كشف الأطقم» — its roster and its flag write', () => {
  it('its roster lists no ATM person — unconfigured, and with the ATM department ticked', async () => {
    const fallback = memberIds(await crewList());
    expect(fallback).toEqual(expect.arrayContaining([capA, specA, techEmp]));
    expect(fallback).not.toContain(atmEmp);
    await setSetting(OperationsSettingKeys.CrewDepartmentIds, [cashDeptA, atmDeptA]);
    const configured = await crewList();
    expect(configured.rosterIsDerived).toBe(true);
    expect(memberIds(configured)).toEqual(expect.arrayContaining([capA, specA]));
    expect(memberIds(configured)).not.toContain(atmEmp);
  });

  it('its flag write refuses an ATM person, ticked on «إدارات العمليات» or not, and takes the rest', async () => {
    const refused = {
      code: ErrorCodes.OPERATIONS_CREW_MEMBER_ATM,
      details: [{ field: 'params.employeeId', code: 'ATM_CREW', message: atmEmp }],
    };
    const write = (employeeId: string) =>
      call('put', `/operations/crew-board/requirements/${employeeId}`, { isCaptain: true });
    expect(await refusal(write(atmEmp))).toEqual(refused);
    await setSetting(OperationsSettingKeys.CrewDepartmentIds, [cashDeptA, atmDeptA]);
    expect(await refusal(write(atmEmp))).toEqual(refused);
    expect((await write(capA)).status).toBe(200);
    // ATM's card ticking the technicians makes them ATM's here too.
    await setSetting(AtmSettingKeys.MaintenanceLeaderDepartmentIds, [techDeptA]);
    expect((await refusal(write(techEmp))).code).toBe(ErrorCodes.OPERATIONS_CREW_MEMBER_ATM);
  });
});

describe('«حضور الطاقم» — the crew list beside the day’s attendance', () => {
  const attendance = () =>
    ok<OperationsCrewAttendanceDayDto>(
      call('get', `/operations/crew-board/attendance?date=${D_DOWN}`),
    );

  it('lists and counts no ATM person — unconfigured, and with the ATM department ticked', async () => {
    const fallback = await attendance();
    expect(memberIds(fallback)).toEqual(expect.arrayContaining([capA, specA, techEmp]));
    expect(memberIds(fallback)).not.toContain(atmEmp);
    expect(fallback.summary.total).toBe(fallback.members.length);
    await setSetting(OperationsSettingKeys.CrewDepartmentIds, [cashDeptA, atmDeptA]);
    const configured = await attendance();
    expect(memberIds(configured)).toEqual(expect.arrayContaining([capA, specA]));
    expect(memberIds(configured)).not.toContain(atmEmp);
    // Its roster is «كشف الأطقم»'s: the crew list without ATM, counted once.
    expect(memberIds(configured).sort()).toEqual(memberIds(await crewList()).sort());
    expect(configured.summary.total).toBe(configured.members.length);
  });
});

describe('«والعكس» — nothing is offered on both sides', () => {
  it('a department ticked in BOTH settings: its people are offered on the ATM board only', async () => {
    await setSetting(AtmSettingKeys.MaintenanceLeaderDepartmentIds, [atmDeptA]);
    await setSetting(OperationsSettingKeys.CrewDepartmentIds, [cashDeptA, atmDeptA]);
    expect(atmPeople(await atmBoard(D_REVERSE))).toContain(atmEmp);
    expect(memberIds(await branchPool(D_REVERSE))).not.toContain(atmEmp);
    expect(memberIds(await crewList())).not.toContain(atmEmp);
    // And no cash person is on the ATM board.
    const atm = atmPeople(await atmBoard(D_REVERSE));
    for (const person of [capA, specA]) expect(atm).not.toContain(person);
  });

  it('an ATM operation named in the cash setting: its vans are offered on the ATM board only', async () => {
    await setSetting(OperationsSettingKeys.CashTransferOperationIds, [cashOp, atmOp]);
    const atm = atmVanIds(await atmBoard(D_REVERSE));
    expect(atm).toEqual(expect.arrayContaining([vAtm1, vAtm2]));
    for (const van of [vCash1, vCash2, vOther]) expect(atm).not.toContain(van);
    const cit = boardVans(await branchBoard(D_REVERSE));
    expect(cit).not.toContain(vAtm1);
    expect(cit).not.toContain(vAtm2);
    const offered = (await standing()).available.map((van) => van.vehicleId);
    expect(offered).not.toContain(vAtm1);
    expect(offered).not.toContain(vAtm2);
  });
});

describe('downstream — the unbranched reads', () => {
  it('the unbranched board lists every roster van, the ATM one included, as before', async () => {
    const board = await ok<OperationsCrewBoardDto>(
      call('get', `/operations/crew-board?date=${D_DOWN}`),
    );
    expect(board.rows.map((row) => row.vehicleId)).toEqual(expect.arrayContaining([vCash1, vAtm1]));
  });

  it('the dialogs’ and «توزيع المحصنات»’s pool lists no ATM person — unconfigured, and with the ATM department ticked', async () => {
    // «تعيين طاقم التسليم» and «توزيع المحصنات» ask it for a day; the shipment form for its
    // collection day, or for none.
    const dialogs = () =>
      Promise.all([
        ok<OperationsCrewDirectoryDto>(
          call('get', `/operations/crew-board/directory?date=${D_DOWN}`),
        ),
        ok<OperationsCrewDirectoryDto>(call('get', '/operations/crew-board/directory')),
      ]);
    for (const pool of await dialogs()) {
      expect(memberIds(pool)).toEqual(expect.arrayContaining([capA, specA, techEmp]));
      expect(memberIds(pool)).not.toContain(atmEmp);
    }
    await setSetting(OperationsSettingKeys.CrewDepartmentIds, [cashDeptA, atmDeptA]);
    for (const pool of await dialogs()) {
      expect(pool.rosterIsDerived).toBe(true);
      expect(memberIds(pool)).toEqual(expect.arrayContaining([capA, specA]));
      expect(memberIds(pool)).not.toContain(atmEmp);
    }
    // ATM's card ticking the technicians makes them ATM's in the dialogs too.
    await setSetting(AtmSettingKeys.MaintenanceLeaderDepartmentIds, [techDeptA]);
    await setSetting(OperationsSettingKeys.CrewDepartmentIds, []);
    const [ticked] = await dialogs();
    expect(memberIds(ticked)).not.toContain(techEmp);
  });

  it('the pool takes no `withoutAtm` any more: there is no pool with ATM’s staff to opt out of', async () => {
    const res = await call(
      'get',
      `/operations/crew-board/directory?date=${D_DOWN}&withoutAtm=true`,
    );
    expect(res.status, JSON.stringify(res.body)).toBe(400);
    expect((res.body as { error: { code: string } }).error.code).toBe(ErrorCodes.VALIDATION_FAILED);
  });
});

// §21 — cash transfer as on main (the code review of §21, 2026-12-08; G-35). The ATM crew is
// whoever holds a ticked ATM job title, whatever his department (RT-4), but the owner, 2026-12-08:
// «الصراف الالى له قادة واخصائيين لوحدهم اللى انا بعتهم / نقل الاموال ليه قادة واخصائيين تانيين ملكش
// دعوة به دلوقتى هبقى ابعتهملك» — cash transfer is not changed now. So a ticked ATM title takes
// nobody off a cash-transfer crew screen: S8 asks his department only (S8-2), and a titled ATM
// person in a cash-transfer department is offered on both crews until the owner sends cash
// transfer's titles (G-35).
describe('§21 — a titled ATM employee in a cash-transfer department: cash transfer unchanged (G-35)', () => {
  const attendance = () =>
    ok<OperationsCrewAttendanceDayDto>(
      call('get', `/operations/crew-board/attendance?date=${D_TITLES}`),
    );
  const datedPool = () =>
    ok<OperationsCrewDirectoryDto>(
      call('get', `/operations/crew-board/directory?date=${D_TITLES}`),
    );

  it('titles `[]`: a cash person like any other — S8’s cases unchanged', async () => {
    expect(memberIds(await branchPool(D_TITLES))).toContain(titledEmp);
    expect(memberIds(await crewList())).toContain(titledEmp);
    expect(atmPeople(await atmBoard(D_TITLES))).not.toContain(titledEmp);
  });

  it('ticked: still on every list — the pool, «كشف الأطقم», «حضور الطاقم», the dialogs’ pool — ticked on «إدارات العمليات» or not', async () => {
    await setSetting(AtmSettingKeys.CrewJobTitleIds, [atmTitleId.toUpperCase()]);
    for (const configured of [false, true]) {
      if (configured) await setSetting(OperationsSettingKeys.CrewDepartmentIds, [cashDeptA]);
      expect(memberIds(await branchPool(D_TITLES))).toContain(titledEmp);
      expect(memberIds(await crewList())).toContain(titledEmp);
      expect(memberIds(await attendance())).toContain(titledEmp);
      expect(memberIds(await datedPool())).toContain(titledEmp);
    }
    // G-35: the ATM board lists him too — on both crews until the owner sends cash transfer's titles.
    expect(atmPeople(await atmBoard(D_TITLES))).toContain(titledEmp);
  });

  it('ticked: an ATM-department person without the title is still left out (S8 by department)', async () => {
    await setSetting(AtmSettingKeys.CrewJobTitleIds, [atmTitleId]);
    await setSetting(OperationsSettingKeys.CrewDepartmentIds, [cashDeptA, atmDeptA]);
    expect(memberIds(await branchPool(D_TITLES))).not.toContain(atmEmp);
    expect(memberIds(await crewList())).not.toContain(atmEmp);
    // And he is on neither crew: the ATM board lists the titled only (G-31).
    expect(atmPeople(await atmBoard(D_TITLES))).not.toContain(atmEmp);
  });

  it('ticked: taken by the flag write, the board’s save and the standing crew’s save, as before', async () => {
    await setSetting(AtmSettingKeys.CrewJobTitleIds, [atmTitleId]);
    const write = await call('put', `/operations/crew-board/requirements/${titledEmp}`, {
      isCaptain: true,
    });
    expect(write.status, JSON.stringify(write.body)).toBe(200);
    const saved = await ok<OperationsCrewBranchBoardDto>(
      plan(D_TITLES, [{ vehicleId: vCash1, captainEmployeeIds: [titledEmp] }]),
    );
    expect(saved.rows.find((row) => row.vehicleId === vCash1)?.crew).toMatchObject({
      captainEmployeeIds: [titledEmp],
    });
    const standingSaved = await ok<OperationsStandingCrewBoardDto>(
      call('put', '/operations/standing-crew', {
        rows: [{ vehicleId: vOther, captainEmployeeIds: [titledEmp] }],
      }),
    );
    expect(
      standingSaved.rows.find((row) => row.vehicleId === vOther)?.captainEmployeeIds,
    ).toEqual([titledEmp]);
  });
});
