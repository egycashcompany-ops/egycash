// «الطاقم الثابت للصراف الآلي» — docs/12-planning/atm-crew-board.md §22.7, §22.12 S14.2 (cases 1–15;
// 16 from the code review of §22, 2026-12-09; 17 and 18 from its second code review, 2026-12-13),
// over real HTTP, real RBAC, a real database and real transactions:
//   · ST-req «/atm/crew-board عاوز اعمل منها الطاقم الثابت برضو», ST-shape «لا عاوزها زى الحركه كدا» —
//     a page of its own, one branch, no date, every active ATM van of the branch a row (SC-1, SC-4);
//   · ST-shifts «صباحي ومسائي», ST-fields «كل حاجة في الصف», ST-colour «يحفظ اللون كمان» — a van's
//     main and evening rows, every field of the board's row kept, the colour included (SC-2, SC-3);
//   · «لا تعتمد على إدخال branchId من الـfrontend كحقيقة أمنية» — the board's reach and write rule
//     exactly (SC-5); the whole page under a version (SC-6); the board's newly-placed checks with the
//     day's taken out: no workshop, no absence (SC-7, SC-27).
//
// Synthetic data only: invented branches, departments, people, vans, plates and codes (ATM-T01 …).
// This file boots its own database.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import {
  ErrorCodes,
  SettingKeys,
  addDaysYmd,
  branchTopicRoom,
  cairoYmd,
  platformPermissions,
  topicRoom,
  type AtmStandingCrewDto,
  type AtmStandingCrewResultDto,
  type AtmStandingOrdinal,
  type AtmStandingRowDto,
  type FleetVehicleDto,
  type FleetVehicleTypeDto,
  type OperationsShiftTypeDto,
  type SaveAtmStandingRow,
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
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { getCache } from '../../src/infrastructure/redis/cache';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { emitToRoom } from '../../src/infrastructure/realtime/socket-server';
import type * as SocketServer from '../../src/infrastructure/realtime/socket-server';
import { migrateAtmIndexes } from '../../src/modules/atm/atm-indexes';
import { AtmStandingCrewModel } from '../../src/modules/atm/standing-crew/standing-crew.model';
import { AtmStandingCrewHeadModel } from '../../src/modules/atm/standing-crew/standing-crew-head.model';
import { atmStandingCrewRepository } from '../../src/modules/atm/standing-crew/standing-crew.repository';
import { FleetVehicleModel } from '../../src/modules/fleet/vehicles/vehicle.model';
import { FleetMaintenanceVisitModel } from '../../src/modules/fleet/maintenance/maintenance.model';
import { EmployeeModel } from '../../src/modules/hr/employee-management/employees/employee.model';
import { AttendanceDayModel } from '../../src/modules/hr/attendance';
import { type AuthContext } from '../../src/shared/types';

// The publisher's ONE output seam is watched; everything still reaches the real emitter.
vi.mock('../../src/infrastructure/realtime/socket-server', async (importOriginal) => {
  const actual = await importOriginal<typeof SocketServer>();
  return { ...actual, emitToRoom: vi.fn(actual.emitToRoom) };
});

const PASSWORD = 'Str0ng#Pass!';
let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminId = '';
let adminToken = '';

const TODAY = cairoYmd(new Date());
const at = (date: string) => new Date(`${date}T00:00:00.000Z`);

// The branches (invented): A and B; L is linked to A on the rest of /atm (atm-crew-lists.md CL-1).
let A = '';
let B = '';
let L = '';
let jobTitleId = '';
let typeId = '';
let atmOp = '';
let cashOp = '';

let t01 = ''; // ATM-T01 — A
let t02 = ''; // ATM-T02 — A, in the workshop today
let t03 = ''; // ATM-T03 — A
let t05 = ''; // ATM-T05 — B
let t06 = ''; // ATM-T06 — L
let t07 = ''; // ATM-T07 — A; Fleet moves it to B in cases 6 and 11
let t08 = ''; // ATM-T08 — A; stops being an ATM van in case 12
let t09 = ''; // ATM-T09 — A, out of service
let u1 = ''; // A, no code and no plate, never held
let u2 = ''; // A, no code and no plate, held by a standing row in case 3
let cit = ''; // CIT-T01 — A, cash

let leaderA = '';
let specA1 = '';
let specA2 = '';
let specA3 = '';
let reserveA = '';
let absentA = ''; // absent today — the standing crew asks no date
let exitedA = '';
let unrecordedA = ''; // of A's crew, no role recorded
let specB = '';
let specL = '';
let cashA = ''; // in A's «نقل الأموال», not ATM
let sectorOn = '';
let sectorArchived = '';
let typeOn = '';
let typeArchived = '';

const token = {
  org: '', // organization-wide planner, placed nowhere
  aPlanner: '', // branch planner placed in A
  aViewer: '', // branch viewer placed in A
  noKey: '', // holds no ATM crew key
  viewOrgPlanB: '', // view at organization, plan at branch, placed in B
  ownViewer: '', // own-scoped viewer placed in A
  rate: '', // organization-wide planner, for the rate limit only
};

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-atm-standing-crew-test-${Date.now()}`;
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
      error: {
        code: string;
        message: string;
        details?: { field?: string; code: string; message: string }[];
      };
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

const mkUser = async (
  email: string,
  placement: { branchId?: string; departmentId?: string } = {},
): Promise<string> => {
  const { user } = await userService.create(
    {
      email,
      firstName: { ar: 'م', en: 'T' },
      lastName: { ar: 'م', en: 'T' },
      locale: 'en',
      organization: {
        branchId: placement.branchId ?? null,
        departmentId: placement.departmentId ?? null,
        sectionId: null,
        jobTitleId: null,
      },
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

const role = async (name: string, permissionKeys: string[]): Promise<string> =>
  String(
    (await rbacService.createRole({ name: { en: name, ar: name }, permissionKeys }, adminId))._id,
  );

const post = async (path: string, body: object): Promise<string> => {
  const res = await request(app)
    .post(`/api/v1${path}`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send(body);
  expect(res.status, `${path} ${JSON.stringify(res.body)}`).toBe(201);
  return data<{ id: string }>(res).id;
};

let nid = 0;
let phone = 65_000_000;
const mkEmployee = async (fullNameAr: string, branchId: string, departmentId: string) => {
  nid += 1;
  phone += 1;
  const res = await request(app)
    .post('/api/v1/hr/employees/direct')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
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
        branchId,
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
const mkVehicle = async (code: string, branchId: string, operationId: string) => {
  plates += 1;
  const res = await request(app)
    .post('/api/v1/fleet/vehicles')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      code,
      typeId,
      plateNumber: `ص ث ${plates}`,
      chassisNumber: `${code}-CH`,
      motorNumber: `${code}-MO`,
      joinedAt: '2024-01-01T00:00:00.000Z',
      licenseExpiresAt: '2027-01-01T00:00:00.000Z',
      branchId,
      operationId,
    });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return data<FleetVehicleDto>(res).id;
};

const call = (
  method: 'get' | 'post' | 'put' | 'patch',
  path: string,
  as: string | null,
  body?: object,
): request.Test => {
  let req = request(app)[method](`/api/v1${path}`);
  if (as !== null) req = req.set('Authorization', `Bearer ${as}`);
  return body === undefined ? req : req.send(body);
};

const pageOf = async (
  branchId: string,
  as = token.org,
  ordinal: AtmStandingOrdinal = 'first',
): Promise<AtmStandingCrewDto> => {
  // The first is asked without its name: what a tab opened before there were two sends (§26).
  const which = ordinal === 'first' ? '' : `&ordinal=${ordinal}`;
  const res = await call('get', `/atm/standing-crew?branchId=${branchId}${which}`, as);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<AtmStandingCrewDto>(res);
};

/** A standing row, every field given (the wire is strict and whole). */
const sRow = (vehicleId: string, over: Partial<SaveAtmStandingRow> = {}): SaveAtmStandingRow => ({
  vehicleId,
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
/** A saved standing row sent back as it stands, with changes. */
const kept = (saved: AtmStandingRowDto, over: Partial<SaveAtmStandingRow> = {}) =>
  sRow(saved.vehicleId, {
    id: saved.id,
    shift: saved.shift,
    sectorId: saved.sectorId,
    direction: saved.direction,
    plannedTime: saved.plannedTime,
    shiftTypeId: saved.shiftTypeId,
    rowColour: saved.rowColour,
    leaderEmployeeId: saved.leaderEmployeeId,
    specialist1EmployeeId: saved.specialist1EmployeeId,
    specialist2EmployeeId: saved.specialist2EmployeeId,
    ...over,
  });

/** The vans a page drew, as «حفظ» sends them back (`vehicleIds`). */
const vansOf = (page: AtmStandingCrewDto): string[] => page.vans.map((van) => van.vehicleId);

/**
 * POST the page: `version`, `filedAs`, the vans drawn and the stamp of their rows as a read answers
 * them — `from`, else a fresh one.
 */
const savePage = async (
  branchId: string,
  rows: SaveAtmStandingRow[],
  as = token.org,
  over: {
    version?: number;
    filedAs?: string[];
    from?: AtmStandingCrewDto;
    ordinal?: AtmStandingOrdinal;
  } = {},
): Promise<request.Response> => {
  const ordinal = over.ordinal ?? 'first';
  const read = over.from ?? (await pageOf(branchId, token.org, ordinal));
  return call('post', '/atm/standing-crew', as, {
    branchId,
    ...(ordinal === 'first' ? {} : { ordinal }),
    version: over.version ?? read.version,
    filedAs: over.filedAs ?? read.filedAs,
    vehicleIds: vansOf(read),
    rowsStamp: read.rowsStamp,
    rows,
  });
};
const savedPage = async (
  branchId: string,
  rows: SaveAtmStandingRow[],
  as = token.org,
  ordinal: AtmStandingOrdinal = 'first',
): Promise<AtmStandingCrewResultDto> => {
  const res = await savePage(branchId, rows, as, { ordinal });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<AtmStandingCrewResultDto>(res);
};
const setRole = async (
  employeeId: string,
  roleName: 'leader' | 'specialist' | 'reserve',
  branchId = A,
) => {
  const res = await call('put', `/atm/crew-roles/${employeeId}`, token.org, {
    branchId,
    role: roleName,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
};
const putLinks = async (links: { branchId: string; actsAsBranchId: string }[]) => {
  const res = await call('put', '/atm/branch-links', adminToken, { links });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
};

const oid = (id: string) => new Types.ObjectId(id);
const vanOf = (page: AtmStandingCrewDto, vehicleId: string) =>
  page.vans.find((van) => van.vehicleId === vehicleId);
const liveOf = (vehicleId: string) =>
  AtmStandingCrewModel.find({ vehicleId: oid(vehicleId), isDeleted: false })
    .lean()
    .exec();
const headOf = async (branchId: string) =>
  (
    await AtmStandingCrewHeadModel.findOne({ branchId: oid(branchId) })
      .lean()
      .exec()
  )?.version ?? 0;
const moveVan = (vehicleId: string, set: Record<string, unknown>) =>
  FleetVehicleModel.collection.updateOne({ _id: oid(vehicleId) }, { $set: set });

/** The audit entries of one standing row — the trail is written after the save's commit. */
const auditsOf = async (entityId: string, count = 1) => {
  const deadline = Date.now() + 3000;
  for (;;) {
    const entries = await AuditLogModel.find({
      'entityRef.moduleId': 'atm',
      'entityRef.entityType': 'standingCrew',
      'entityRef.entityId': entityId,
    })
      .lean()
      .exec();
    if (entries.length >= count || Date.now() > deadline) return entries;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};
const rooms = (): string[] => vi.mocked(emitToRoom).mock.calls.map(([room]) => room);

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
  adminId = await mkUser('atm-sc-admin@ecms.local');
  await rbacService.ensureAssignment(adminId, String(superAdmin._id), 'organization');
  await settingsService.set(orgCtx(), {
    key: SettingKeys.TotpEnforcedForPrivileged,
    scope: 'organization',
    value: false,
  });
  adminToken = await login('atm-sc-admin@ecms.local');

  A = await post('/platform/branches', { code: '83', name: { ar: 'فرع ثابت أ', en: 'SYN SC A' } });
  B = await post('/platform/branches', { code: '84', name: { ar: 'فرع ثابت ب', en: 'SYN SC B' } });
  L = await post('/platform/branches', { code: '85', name: { ar: 'فرع ثابت ل', en: 'SYN SC L' } });
  const atmCatalog = await post('/platform/department-catalog', {
    code: 'SC-ATM',
    name: { ar: 'الصراف الآلي', en: 'ATM' },
  });
  const atmDeptA = await post('/platform/departments', {
    code: 'SC-ATM-A',
    branchId: A,
    catalogId: atmCatalog,
  });
  const atmDeptB = await post('/platform/departments', {
    code: 'SC-ATM-B',
    branchId: B,
    catalogId: atmCatalog,
  });
  const atmDeptL = await post('/platform/departments', {
    code: 'SC-ATM-L',
    branchId: L,
    catalogId: atmCatalog,
  });
  const cashDeptA = await post('/platform/departments', {
    code: 'SC-CASH-A',
    name: { ar: 'نقل الأموال', en: 'Cash Transfer' },
    branchId: A,
  });
  jobTitleId = await post('/platform/job-titles', {
    code: 'SC-ATM-TECH',
    name: { ar: 'فني صراف ثابت', en: 'SYN SC Technician' },
    jobGrade: 'G1',
  });

  // Fleet: one type, «ATM» and «نقل أموال», the vans.
  const type = await call('post', '/fleet/vehicle-types', adminToken, {
    name: { ar: 'فان ثابت', en: 'SYN SC Van' },
    maintenanceIntervalKm: 10_000,
  });
  expect(type.status).toBe(201);
  typeId = data<FleetVehicleTypeDto>(type).id;
  atmOp = await post('/fleet/catalog-items', { kind: 'operation', name: { ar: 'ATM', en: 'ATM' } });
  cashOp = await post('/fleet/catalog-items', {
    kind: 'operation',
    name: { ar: 'نقل أموال', en: 'Cash transfer' },
  });
  t01 = await mkVehicle('ATM-T01', A, atmOp);
  t02 = await mkVehicle('ATM-T02', A, atmOp);
  t03 = await mkVehicle('ATM-T03', A, atmOp);
  t05 = await mkVehicle('ATM-T05', B, atmOp);
  t06 = await mkVehicle('ATM-T06', L, atmOp);
  t07 = await mkVehicle('ATM-T07', A, atmOp);
  t08 = await mkVehicle('ATM-T08', A, atmOp);
  t09 = await mkVehicle('ATM-T09', A, atmOp);
  u1 = await mkVehicle('ATM-U01', A, atmOp);
  u2 = await mkVehicle('ATM-U02', A, atmOp);
  cit = await mkVehicle('CIT-T01', A, cashOp);
  await moveVan(t09, { status: 'outOfService' });
  // Round 32: a van whose code and plate both name nothing.
  await moveVan(u1, { code: '0', plateNumber: '-' });
  await moveVan(u2, { code: '00', plateNumber: '--' });
  // The workshop holds T02 today — context only on this page (SC-20).
  await FleetMaintenanceVisitModel.create({
    vehicleId: oid(t02),
    inDate: new Date(`${addDaysYmd(TODAY, -1)}T08:00:00.000Z`),
    outDate: null,
    workshopId: new Types.ObjectId(),
    workTypeId: new Types.ObjectId(),
  });

  // People: «الصراف الآلي» in A, B and L; one cash employee in A.
  leaderA = await mkEmployee('قائد ثابت تجريبي', A, atmDeptA);
  specA1 = await mkEmployee('أخصائي ثابت أول', A, atmDeptA);
  specA2 = await mkEmployee('أخصائي ثابت ثان', A, atmDeptA);
  specA3 = await mkEmployee('أخصائي ثابت ثالث', A, atmDeptA);
  reserveA = await mkEmployee('احتياطي ثابت تجريبي', A, atmDeptA);
  absentA = await mkEmployee('أخصائي ثابت غائب', A, atmDeptA);
  exitedA = await mkEmployee('أخصائي ثابت سابق', A, atmDeptA);
  unrecordedA = await mkEmployee('موظف صراف ثابت بلا دور', A, atmDeptA);
  specB = await mkEmployee('أخصائي ثابت بائي', B, atmDeptB);
  specL = await mkEmployee('أخصائي ثابت لامي', L, atmDeptL);
  cashA = await mkEmployee('موظف نقل أموال ثابت', A, cashDeptA);
  await AttendanceDayModel.create({
    employeeId: oid(absentA),
    workDate: at(TODAY),
    status: 'absent',
    branchId: oid(A),
    computedAt: new Date(),
  });

  // «القطاعات», «أنواع التشغيل» and «المناطق» — one of each archived.
  sectorOn = await post('/atm/crew-lists/sectors', { branchId: A, name: 'قطاع ثابت شمال' });
  sectorArchived = await post('/atm/crew-lists/sectors', { branchId: A, name: 'قطاع ثابت جنوب' });
  const types = await call('get', '/operations/shift-types?page=1&pageSize=100', adminToken);
  const typeList = data<OperationsShiftTypeDto[]>(types).filter((t) => t.isActive);
  typeOn = typeList[0]?.id ?? '';
  typeArchived = typeList[1]?.id ?? '';
  expect(typeOn).not.toBe('');
  expect(typeArchived).not.toBe('');
  await post('/operations/areas', { name: 'المعادي' });
  const stop = async (path: string) => {
    const res = await call('patch', `/atm/crew-lists/${path}`, adminToken, {
      isActive: false,
      version: 0,
    });
    expect(res.status, `${path} ${JSON.stringify(res.body)}`).toBe(200);
  };
  await stop(`sectors/${sectorArchived}`);
  await stop(`types/${typeArchived}`);

  await putLinks([{ branchId: L, actsAsBranchId: A }]);

  // The personas.
  const both = ['atmCrew.view', 'atmCrew.plan'];
  const orgId = await mkUser('atm-sc-org@ecms.local');
  await rbacService.ensureAssignment(orgId, await role('SC org planner', both), 'organization');
  token.org = await login('atm-sc-org@ecms.local');
  const aId = await mkUser('atm-sc-a@ecms.local', { branchId: A, departmentId: atmDeptA });
  await rbacService.ensureAssignment(aId, await role('SC A planner', both), 'branch');
  token.aPlanner = await login('atm-sc-a@ecms.local');
  const viewerId = await mkUser('atm-sc-viewer@ecms.local', { branchId: A });
  await rbacService.ensureAssignment(
    viewerId,
    await role('SC A viewer', ['atmCrew.view']),
    'branch',
  );
  token.aViewer = await login('atm-sc-viewer@ecms.local');
  await mkUser('atm-sc-nokey@ecms.local', { branchId: A });
  token.noKey = await login('atm-sc-nokey@ecms.local');
  const mixedId = await mkUser('atm-sc-mixed@ecms.local', { branchId: B });
  await rbacService.ensureAssignment(
    mixedId,
    await role('SC org viewer', ['atmCrew.view']),
    'organization',
  );
  await rbacService.ensureAssignment(
    mixedId,
    await role('SC B planner', ['atmCrew.plan']),
    'branch',
  );
  token.viewOrgPlanB = await login('atm-sc-mixed@ecms.local');
  const ownId = await mkUser('atm-sc-own@ecms.local', { branchId: A });
  await rbacService.ensureAssignment(ownId, await role('SC own', ['atmCrew.view']), 'own');
  token.ownViewer = await login('atm-sc-own@ecms.local');
  const rateId = await mkUser('atm-sc-rate@ecms.local');
  await rbacService.ensureAssignment(rateId, await role('SC rate planner', both), 'organization');
  token.rate = await login('atm-sc-rate@ecms.local');

  // §20: the save newly seats nobody whose role is not recorded on «القادة والأخصائيون».
  for (const employeeId of [specA1, specA2, specA3, absentA]) {
    await setRole(employeeId, 'specialist');
  }
  await setRole(specL, 'specialist', L);
  await setRole(leaderA, 'leader');
  await setRole(reserveA, 'reserve');
  await setRole(exitedA, 'specialist');
  await EmployeeModel.collection.updateOne({ _id: oid(exitedA) }, { $set: { status: 'exited' } });
  const resB = await call('put', `/atm/crew-roles/${specB}`, token.org, {
    branchId: B,
    role: 'specialist',
  });
  expect(resB.status, JSON.stringify(resB.body)).toBe(200);
}, 300_000);

beforeEach(async () => {
  // The save's per-user limit (30 a minute) is the route's, not what most cases are about.
  await getCache().delByPrefix('rl:atm-standing-crew-save:');
});

afterAll(async () => {
  await disconnectMongo();
  await replSet?.stop();
});

describe('AuthZ per branch (SC-5)', () => {
  it('1 — 401 without a session, 403 without the key; a branch reader reads his branch; `own` reads none', async () => {
    const path = `/atm/standing-crew?branchId=${A}`;
    expect((await call('get', path, null)).status).toBe(401);
    expect((await call('get', path, token.noKey)).status).toBe(403);
    expect((await call('get', path, token.aViewer)).status).toBe(200);
    expect((await call('get', '/atm/standing-crew', token.org)).status).toBe(400);

    const other = await call('get', `/atm/standing-crew?branchId=${B}`, token.aPlanner);
    expect(other.status).toBe(400);
    expect(errorOf(other).details).toEqual([
      expect.objectContaining({ field: 'query.branchId', code: 'OUT_OF_REACH' }),
    ]);
    for (const branchId of [A, B]) {
      const own = await call('get', `/atm/standing-crew?branchId=${branchId}`, token.ownViewer);
      expect(own.status, branchId).toBe(400);
      expect(errorOf(own).details).toEqual([
        expect.objectContaining({ field: 'query.branchId', code: 'OUT_OF_REACH' }),
      ]);
    }

    const body = {
      branchId: A,
      version: 0,
      filedAs: [A],
      vehicleIds: [],
      rowsStamp: 'stamp',
      rows: [],
    };
    expect((await call('post', '/atm/standing-crew', null, body)).status).toBe(401);
    expect((await call('post', '/atm/standing-crew', token.noKey, body)).status).toBe(403);
    expect((await call('post', '/atm/standing-crew', token.aViewer, body)).status).toBe(403);
    const outside = await call('post', '/atm/standing-crew', token.aPlanner, {
      ...body,
      branchId: B,
      filedAs: [B],
    });
    expect(outside.status).toBe(400);
    expect(errorOf(outside).details).toEqual([
      expect.objectContaining({ field: 'body.branchId', code: 'OUT_OF_REACH' }),
    ]);
  });

  it('2 — a viewer at organization who plans B only: canPlan false on A and true on B; a save on A is 403', async () => {
    expect((await pageOf(A, token.viewOrgPlanB)).canPlan).toBe(false);
    expect((await pageOf(B, token.viewOrgPlanB)).canPlan).toBe(true);
    const res = await call('post', '/atm/standing-crew', token.viewOrgPlanB, {
      branchId: A,
      version: 0,
      filedAs: [A],
      vehicleIds: [],
      rowsStamp: 'stamp',
      rows: [],
    });
    expect(res.status).toBe(403);
  });
});

describe('the page (SC-4, SC-27, SC-28)', () => {
  it('3 — every active ATM van of the branch in Fleet’s order, no cash van; an unidentified van counted unless held; a linked branch keeps its own page', async () => {
    const page = await pageOf(A);
    expect(page.branch.id).toBe(A);
    expect(page.filedAs).toEqual([A]);
    expect(page.version).toBe(0);
    const codes = page.vans.map((van) => van.vehicleCode);
    expect(codes).toEqual(['ATM-T01', 'ATM-T02', 'ATM-T03', 'ATM-T07', 'ATM-T08']);
    expect(page.vans.every((van) => van.main === null && van.evening === null)).toBe(true);
    expect(page.unidentifiedVehicles).toBe(2);
    expect(page.workshopVehicleIds).toEqual([t02]);
    for (const id of [t05, t09, cit, u1, u2]) expect(vanOf(page, id), id).toBeUndefined();

    // «أكتوبر لوحده»: L's page is L's — its van and its person, and A refuses the van.
    const ofL = await savedPage(L, [sRow(t06, { specialist1EmployeeId: specL })]);
    expect(ofL.branch.id).toBe(L);
    expect(ofL.vans.map((van) => van.vehicleCode)).toEqual(['ATM-T06']);
    const strange = await savePage(A, [sRow(t06, { plannedTime: '06:00' })]);
    expect(strange.status).toBe(422);
    expect(errorOf(strange).details?.[0]).toMatchObject({ code: 'OTHER_BRANCH' });

    // A standing row holds U2: U2 is listed, U1 still counted.
    const after = await savedPage(A, [sRow(u2, { plannedTime: '06:30' })]);
    expect(after.changedCount).toBe(1);
    expect(after.unidentifiedVehicles).toBe(1);
    expect(vanOf(after, u2)?.main?.plannedTime).toBe('06:30');
    expect(vanOf(after, u2)?.uncoded).not.toBeNull();
    expect(vanOf(after, u1)).toBeUndefined();
    expect(vanOf(await pageOf(L), t06)?.main?.specialist1EmployeeId).toBe(specL);
    expect(vanOf(after, t05)).toBeUndefined();
    expect((await pageOf(B)).vans.map((van) => van.vehicleCode)).toEqual(['ATM-T05']);

    // Cleared by the next save of the whole page — A's save touches nothing of L's.
    await savedPage(A, []);
    expect(await liveOf(u2)).toEqual([]);
    expect(await liveOf(t06)).toHaveLength(1);
    await savedPage(L, []);
  });

  it('4 — people: the branch’s ATM crew, roles as recorded, reserves included, nobody away', async () => {
    const page = await pageOf(A);
    const crew = page.people.filter((p) => p.inCrew).map((p) => p.employeeId);
    for (const id of [leaderA, specA1, specA2, specA3, reserveA, absentA, unrecordedA]) {
      expect(crew, id).toContain(id);
    }
    for (const id of [specB, specL, cashA, exitedA]) expect(crew, id).not.toContain(id);
    expect(page.people.every((p) => p.availability === null)).toBe(true);
    const of = (id: string) => page.people.find((p) => p.employeeId === id);
    expect(of(leaderA)).toMatchObject({ role: 'leader', roleRecorded: true });
    expect(of(reserveA)).toMatchObject({ role: 'reserve', roleRecorded: true });
    expect(of(unrecordedA)).toMatchObject({ role: 'specialist', roleRecorded: false });
    expect(page.peopleSource).toBe('byName');
  });
});

describe('the whole page (SC-6, §22.7.3)', () => {
  it('5 — saved whole: created, kept, deleted, audited, signalled; a blank main row is nothing; the colour as sent', async () => {
    const emitted = vi.mocked(emitToRoom);
    emitted.mockClear();
    const startedAt = (await pageOf(A)).version;
    const first = await savedPage(A, [
      sRow(t01, {
        sectorId: sectorOn,
        plannedTime: '07:00',
        shiftTypeId: typeOn,
        rowColour: 'sky',
        leaderEmployeeId: leaderA,
        specialist1EmployeeId: specA1,
      }),
      sRow(t01, { shift: 'evening' }),
      sRow(t02),
      sRow(t03, { shift: 'both', specialist2EmployeeId: specA2, rowColour: 'none' }),
    ]);
    // T02's blank «صباحي» row is nothing to keep: not created.
    expect(first.changedCount).toBe(3);
    expect(await liveOf(t02)).toEqual([]);
    const t01Van = vanOf(first, t01);
    expect(t01Van?.main).toMatchObject({
      shift: 'morning',
      sectorId: sectorOn,
      plannedTime: '07:00',
      shiftTypeId: typeOn,
      rowColour: 'sky',
      leaderEmployeeId: leaderA,
      specialist1EmployeeId: specA1,
    });
    expect(t01Van?.main).not.toHaveProperty('pairToken');
    expect(t01Van?.evening).toMatchObject({ shift: 'evening', leaderEmployeeId: null });
    expect(vanOf(first, t03)?.main).toMatchObject({ shift: 'both', rowColour: 'none' });
    expect(vanOf(first, t03)?.evening).toBeNull();
    expect((await liveOf(t01)).find((r) => r.vanSlot === 'main')?.rowColour).toBe('sky');
    expect(first.version).toBe(startedAt + 1);
    expect(await headOf(A)).toBe(startedAt + 1);

    const mainId = t01Van?.main?.id ?? '';
    const audits = await auditsOf(mainId);
    expect(audits).toHaveLength(1);
    expect(audits[0]?.action).toBe('create');
    expect(JSON.stringify(audits[0]?.changes)).toContain('"rowColour"');
    expect(JSON.stringify(audits[0]?.changes)).toContain(t01);
    expect(rooms()).toEqual(
      expect.arrayContaining([topicRoom('atm.standingCrew'), branchTopicRoom('atm.crewBoard', A)]),
    );

    // Unchanged: nothing written, nothing audited.
    const before = await liveOf(t01);
    const same = await savedPage(A, [
      kept(t01Van!.main!),
      kept(t01Van!.evening!),
      kept(vanOf(first, t03)!.main!),
    ]);
    expect(same.changedCount).toBe(0);
    expect(same.version).toBe(startedAt + 2);
    expect((await liveOf(t01)).map((r) => r.__v)).toEqual(before.map((r) => r.__v));

    // A saved main row sent with nothing but its van is deleted; a row not named is deleted.
    const t03Main = vanOf(same, t03)!.main!;
    const third = await savedPage(A, [
      kept(vanOf(same, t01)!.main!),
      sRow(t03, { id: t03Main.id }),
    ]);
    expect(third.changedCount).toBe(2);
    expect(vanOf(third, t01)?.evening).toBeNull();
    expect(vanOf(third, t03)?.main).toBeNull();
    expect(await liveOf(t03)).toEqual([]);
    const deleted = await AtmStandingCrewModel.findById(t03Main.id).lean().exec();
    expect(deleted?.isDeleted).toBe(true);
    expect((await auditsOf(t03Main.id, 2)).map((a) => a.action).sort()).toEqual([
      'create',
      'delete',
    ]);

    // One van slot's row deleted and another created for it in one save: the delete runs first.
    const fourth = await savedPage(A, [sRow(t01, { plannedTime: '08:15' })]);
    expect(fourth.changedCount).toBe(2);
    expect(vanOf(fourth, t01)?.main?.plannedTime).toBe('08:15');
    expect(vanOf(fourth, t01)?.main?.id).not.toBe(mainId);
    await savedPage(A, []);
  });

  it('5b — a van’s row changes its shift under its own id; its two rows may exchange theirs (2026-12-23)', async () => {
    const others = (page: AtmStandingCrewDto) =>
      page.vans
        .filter((van) => van.vehicleId !== t03)
        .flatMap((van) => [van.main, van.evening].flatMap((one) => (one === null ? [] : [one])))
        .map((one) => kept(one));
    const of = (page: AtmStandingCrewDto) => page.vans.find((van) => van.vehicleId === t03);
    const start = others(await pageOf(A));
    const day = of(await savedPage(A, [...start, sRow(t03, { plannedTime: '06:30' })]))?.main;
    if (day == null) throw new Error('the row is saved');
    // «مسائي» alone: the same row, and no main row.
    const night = await savedPage(A, [...start, kept(day, { shift: 'evening' })]);
    expect(of(night)).toMatchObject({ main: null, evening: { id: day.id, plannedTime: '06:30' } });
    const both = await savedPage(A, [
      ...start,
      sRow(t03, { plannedTime: '07:45' }),
      kept(day, { shift: 'evening' }),
    ]);
    const main = of(both)?.main;
    if (main == null) throw new Error('the morning row is saved');
    const swapped = await savedPage(A, [
      ...start,
      kept(day, { shift: 'morning' }),
      kept(main, { shift: 'evening' }),
    ]);
    expect(of(swapped)).toMatchObject({
      main: { id: day.id, plannedTime: '06:30' },
      evening: { id: main.id, plannedTime: '07:45' },
    });
    // Two vans exchange both their rows: two of one van's stand aside at once.
    const four = await savedPage(A, [
      ...start.filter((row) => row.vehicleId !== t01),
      sRow(t01, { plannedTime: '01:01' }),
      sRow(t01, { shift: 'evening', plannedTime: '01:02' }),
      sRow(t03, { plannedTime: '03:01' }),
      sRow(t03, { shift: 'evening', plannedTime: '03:02' }),
    ]);
    const rowsOf = (vehicleId: string) => {
      const van = four.vans.find((one) => one.vehicleId === vehicleId);
      if (van?.main == null || van.evening == null) throw new Error('both rows are saved');
      return [van.main, van.evening];
    };
    const exchanged = await savedPage(A, [
      ...start.filter((row) => row.vehicleId !== t01),
      ...rowsOf(t01).map((one) => kept(one, { vehicleId: t03 })),
      ...rowsOf(t03).map((one) => kept(one, { vehicleId: t01 })),
    ]);
    expect(
      [t01, t03].map((vehicleId) => {
        const van = exchanged.vans.find((one) => one.vehicleId === vehicleId);
        return [van?.main?.plannedTime, van?.evening?.plannedTime];
      }),
    ).toEqual([
      ['03:01', '03:02'],
      ['01:01', '01:02'],
    ]);
    await savedPage(A, start);
  });

  it('6 — stale: two saves from one version, a page that held two branches, a van Fleet moved, an unknown id, a duplicate key', async () => {
    const read = await pageOf(A);
    const one = await savePage(A, [sRow(t01, { plannedTime: '09:00' })], token.org, {
      from: read,
    });
    expect(one.status, JSON.stringify(one.body)).toBe(200);
    const two = await savePage(A, [sRow(t03, { plannedTime: '09:30' })], token.org, {
      from: read,
    });
    expect(two.status).toBe(409);
    expect(errorOf(two).code).toBe(ErrorCodes.ATM_STANDING_CREW_STALE);
    expect(await liveOf(t03)).toEqual([]);
    expect((await liveOf(t01))[0]?.plannedTime).toBe('09:00');

    // A page read while a linked branch's vans were still on it sends both branches.
    const fresh = await pageOf(A);
    const link = await savePage(A, [], token.org, { from: fresh, filedAs: [A, L] });
    expect(link.status).toBe(409);
    expect(errorOf(link).code).toBe(ErrorCodes.ATM_STANDING_CREW_STALE);

    // An id whose row's van Fleet moved to another branch since the read.
    const withT07 = await savedPage(A, [sRow(t07, { plannedTime: '10:00' })]);
    const t07Main = vanOf(withT07, t07)!.main!;
    await moveVan(t07, { branchId: oid(B) });
    try {
      const moved = await savePage(A, [kept(t07Main)], token.org, { from: withT07 });
      expect(moved.status).toBe(409);
      expect(errorOf(moved).code).toBe(ErrorCodes.ATM_STANDING_CREW_STALE);
    } finally {
      await moveVan(t07, { branchId: oid(A) });
    }

    // An id naming no live standing row.
    const unknownId = new Types.ObjectId().toHexString();
    const unknown = await savePage(A, [sRow(t01, { id: unknownId })]);
    expect(unknown.status).toBe(400);
    expect(errorOf(unknown).details).toEqual([
      { field: 'body.rows.0.id', code: 'UNKNOWN_ROW', message: unknownId },
    ]);

    // An E11000 on `ux_vehicle_slot` at the write → stale, nothing written.
    const headBefore = await headOf(A);
    const insert = vi.spyOn(atmStandingCrewRepository, 'insertRow');
    insert.mockRejectedValueOnce(Object.assign(new Error('E11000 duplicate key'), { code: 11000 }));
    try {
      const dup = await savePage(A, [sRow(t03, { plannedTime: '11:00' })]);
      expect(dup.status).toBe(409);
      expect(errorOf(dup).code).toBe(ErrorCodes.ATM_STANDING_CREW_STALE);
    } finally {
      insert.mockRestore();
    }
    expect(await headOf(A)).toBe(headBefore);
    expect(await liveOf(t03)).toEqual([]);
    expect(await liveOf(t07)).toHaveLength(1);
    await savedPage(A, []);
  });

  it('7 — the plan rules by the board’s refinement; a pair token is refused; morning and evening may repeat a person', async () => {
    const van = await savePage(A, [sRow(t01), sRow(t01, { shift: 'both', plannedTime: '07:00' })]);
    expect(van.status).toBe(400);
    expect(errorOf(van).details).toEqual([
      { field: 'body.rows.1.shift', code: 'CUSTOM', message: 'VAN_SHIFT_TAKEN' },
    ]);
    const person = await savePage(A, [
      sRow(t01, { specialist1EmployeeId: specA1 }),
      sRow(t03, { specialist2EmployeeId: specA1 }),
    ]);
    expect(person.status).toBe(400);
    expect(errorOf(person).details).toEqual([
      { field: 'body.rows.1.specialist2EmployeeId', code: 'CUSTOM', message: 'PERSON_SHIFT_TAKEN' },
    ]);
    const token32 = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
    for (const pairToken of [token32, null]) {
      const pair = await savePage(A, [{ ...sRow(t01), pairToken } as SaveAtmStandingRow]);
      expect(pair.status, String(pairToken)).toBe(400);
      expect(errorOf(pair).code).toBe(ErrorCodes.VALIDATION_FAILED);
    }
    const twice = await savedPage(A, [
      sRow(t01, { specialist1EmployeeId: specA1 }),
      sRow(t03, { shift: 'evening', specialist1EmployeeId: specA1 }),
    ]);
    expect(twice.changedCount).toBe(2);
    await savedPage(A, []);
  });
});

describe('the standing save’s checks (SC-7)', () => {
  it('8 — a cash van, an inactive van, another branch’s van are refused; a van in the workshop today is saved', async () => {
    const cases: [string, string, string][] = [
      [cit, 'NOT_ATM', 'CIT-T01'],
      [t09, 'NOT_ACTIVE', 'ATM-T09'],
      [t05, 'OTHER_BRANCH', 'ATM-T05'],
    ];
    for (const [vehicleId, code, vehicleCode] of cases) {
      const res = await savePage(A, [sRow(vehicleId, { plannedTime: '07:00' })]);
      expect(res.status, code).toBe(422);
      expect(errorOf(res).code).toBe(ErrorCodes.ATM_CREW_VEHICLE_REFUSED);
      expect(errorOf(res).details).toEqual([
        { field: 'body.rows.0.vehicleId', code, message: vehicleCode },
      ]);
    }
    const workshop = await savedPage(A, [sRow(t02, { leaderEmployeeId: leaderA })]);
    expect(vanOf(workshop, t02)?.main?.leaderEmployeeId).toBe(leaderA);
    expect(workshop.workshopVehicleIds).toEqual([t02]);
    await savedPage(A, []);
  });

  it('9 — people: not of the crew, exited, unrecorded, a leader and a reserve in a specialist’s slot refused; absent today saved; a held seat stays', async () => {
    const cases: [Partial<SaveAtmStandingRow>, string, string][] = [
      [{ leaderEmployeeId: cashA }, 'leaderEmployeeId', 'NOT_CREW'],
      [{ specialist1EmployeeId: exitedA }, 'specialist1EmployeeId', 'EXITED'],
      [{ leaderEmployeeId: unrecordedA }, 'leaderEmployeeId', 'NO_ROLE'],
      [{ specialist1EmployeeId: leaderA }, 'specialist1EmployeeId', 'WRONG_SLOT'],
      [{ specialist2EmployeeId: reserveA }, 'specialist2EmployeeId', 'RESERVE_SLOT'],
      [{ leaderEmployeeId: specB }, 'leaderEmployeeId', 'NOT_CREW'],
    ];
    for (const [over, field, code] of cases) {
      const res = await savePage(A, [sRow(t01, over)]);
      expect(res.status, code).toBe(422);
      expect(errorOf(res).code).toBe(ErrorCodes.ATM_CREW_PERSON_REFUSED);
      expect(errorOf(res).details).toEqual([
        expect.objectContaining({ field: `body.rows.0.${field}`, code }),
      ]);
    }
    const absent = await savedPage(A, [
      sRow(t01, { specialist1EmployeeId: absentA, leaderEmployeeId: reserveA }),
    ]);
    expect(vanOf(absent, t01)?.main).toMatchObject({
      specialist1EmployeeId: absentA,
      leaderEmployeeId: reserveA,
    });

    // A held seat: saved in «أخصائي 1» as a specialist, then made a leader — kept on the next save.
    const held = await savedPage(A, [sRow(t03, { specialist1EmployeeId: specA3 })]);
    await setRole(specA3, 'leader');
    try {
      const again = await savePage(A, [kept(vanOf(held, t03)!.main!, { plannedTime: '12:00' })]);
      expect(again.status, JSON.stringify(again.body)).toBe(200);
      expect(vanOf(data<AtmStandingCrewDto>(again), t03)?.main?.specialist1EmployeeId).toBe(specA3);
    } finally {
      await setRole(specA3, 'specialist');
    }
    await savedPage(A, []);
  });

  it('10 — an archived sector or type newly chosen is refused, a kept one stays; «الاتجاه» by the day rows’ rule', async () => {
    const sector = await savePage(A, [sRow(t01, { sectorId: sectorArchived })]);
    expect(sector.status).toBe(422);
    expect(errorOf(sector).code).toBe(ErrorCodes.ATM_CREW_UNKNOWN_SECTOR);
    expect(errorOf(sector).details).toEqual([
      { field: 'body.rows.0.sectorId', code: 'NOT_ACTIVE', message: sectorArchived },
    ]);
    const type = await savePage(A, [sRow(t01, { shiftTypeId: typeArchived })]);
    expect(type.status).toBe(422);
    expect(errorOf(type).code).toBe(ErrorCodes.ATM_CREW_UNKNOWN_SHIFT_TYPE);

    // A row stored with them before they were archived keeps them.
    const stored = await AtmStandingCrewModel.create({
      vehicleId: oid(t03),
      shift: 'morning',
      vanSlot: 'main',
      sectorId: oid(sectorArchived),
      shiftTypeId: oid(typeArchived),
    });
    const keptPage = await pageOf(A);
    const keep = await savePage(A, [kept(vanOf(keptPage, t03)!.main!, { plannedTime: '06:00' })]);
    expect(keep.status, JSON.stringify(keep.body)).toBe(200);
    expect(vanOf(data<AtmStandingCrewDto>(keep), t03)?.main).toMatchObject({
      id: String(stored._id),
      sectorId: sectorArchived,
      shiftTypeId: typeArchived,
    });

    // «الاتجاه»: an area respelled, a hand-typed text as typed, 81 typed characters refused.
    const directions = await savedPage(A, [
      sRow(t01, { direction: 'المعادى' }),
      sRow(t02, { direction: 'طريق تجريبي' }),
    ]);
    expect(vanOf(directions, t01)?.main?.direction).toBe('المعادي');
    expect(vanOf(directions, t02)?.main?.direction).toBe('طريق تجريبي');
    const long = await savePage(A, [sRow(t01, { direction: 'س'.repeat(81) })]);
    expect(long.status).toBe(400);
    expect(errorOf(long).details).toEqual([
      expect.objectContaining({ field: 'body.rows.0.direction', code: 'TOO_BIG' }),
    ]);
    await savedPage(A, []);
  });
});

describe('vans Fleet moves (SC-4)', () => {
  it('11 — a van Fleet moves to another branch takes its rows there; a person of the old crew is named not of the crew', async () => {
    await savedPage(A, [sRow(t07, { specialist1EmployeeId: specA1, plannedTime: '07:45' })]);
    await moveVan(t07, { branchId: oid(B) });
    try {
      expect(vanOf(await pageOf(A), t07)).toBeUndefined();
      const onB = await pageOf(B);
      expect(vanOf(onB, t07)?.main).toMatchObject({
        specialist1EmployeeId: specA1,
        plannedTime: '07:45',
      });
      expect(onB.people.find((p) => p.employeeId === specA1)).toMatchObject({ inCrew: false });
      // A's save no longer reaches it.
      await savedPage(A, []);
      expect(await liveOf(t07)).toHaveLength(1);
    } finally {
      await moveVan(t07, { branchId: oid(A) });
    }
    await savedPage(A, []);
    expect(await liveOf(t07)).toEqual([]);
  });

  it('12 — a van no longer an ATM van: its rows not listed, not deleted by a save, listed again when it is one again', async () => {
    await savedPage(A, [sRow(t08, { plannedTime: '05:30' })]);
    await moveVan(t08, { operationId: oid(cashOp) });
    try {
      expect(vanOf(await pageOf(A), t08)).toBeUndefined();
      await savedPage(A, []);
      expect(await liveOf(t08)).toHaveLength(1);
    } finally {
      await moveVan(t08, { operationId: oid(atmOp) });
    }
    expect(vanOf(await pageOf(A), t08)?.main?.plannedTime).toBe('05:30');
    await savedPage(A, []);
  });

  it('16 — a van that joined the page since the read with its standing rows (moved in, or an ATM van again): 409 stale, its rows kept; one that joined with none is no conflict', async () => {
    // Code review of §22 (2026-12-09): Fleet never moves the head, so the save tells such a van by
    // the vans the page drew. B's van ATM-T05 is given a standing row on B's page.
    const onB = await savedPage(B, [sRow(t05, { plannedTime: '06:15', rowColour: 'teal' })]);
    const t05Main = vanOf(onB, t05)!.main!;
    const read = await pageOf(A);
    expect(vanOf(read, t05)).toBeUndefined();
    await moveVan(t05, { branchId: oid(A) });
    try {
      const moved = await savePage(A, [sRow(t01, { plannedTime: '08:20' })], token.org, {
        from: read,
      });
      expect(moved.status, JSON.stringify(moved.body)).toBe(409);
      expect(errorOf(moved).code).toBe(ErrorCodes.ATM_STANDING_CREW_STALE);
      expect((await liveOf(t05)).map((row) => String(row._id))).toEqual([t05Main.id]);
      expect(await liveOf(t01)).toEqual([]);
      expect(await headOf(A)).toBe(read.version);
      // Read again, it arrives with its rows (SC-4); a save that names them keeps them.
      const again = await pageOf(A);
      expect(vanOf(again, t05)?.main).toMatchObject({ plannedTime: '06:15', rowColour: 'teal' });
      const saved = await savedPage(A, [kept(t05Main), sRow(t01, { plannedTime: '08:20' })]);
      expect(vanOf(saved, t05)?.main?.id).toBe(t05Main.id);
    } finally {
      await moveVan(t05, { branchId: oid(B) });
    }
    await savedPage(A, []);
    await savedPage(B, []);
    expect(await liveOf(t05)).toEqual([]);

    // A van an ATM van again since the read, holding its row.
    await savedPage(A, [sRow(t08, { plannedTime: '05:40' })]);
    await moveVan(t08, { operationId: oid(cashOp) });
    const away = await (async () => {
      try {
        return await pageOf(A);
      } finally {
        await moveVan(t08, { operationId: oid(atmOp) });
      }
    })();
    expect(vanOf(away, t08)).toBeUndefined();
    const back = await savePage(A, [], token.org, { from: away });
    expect(back.status, JSON.stringify(back.body)).toBe(409);
    expect(errorOf(back).code).toBe(ErrorCodes.ATM_STANDING_CREW_STALE);
    expect(await liveOf(t08)).toHaveLength(1);
    await savedPage(A, []);
    expect(await liveOf(t08)).toEqual([]);

    // A van that joined with no standing row: nothing of it to lose, so no conflict.
    const before = await pageOf(A);
    await moveVan(t05, { branchId: oid(A) });
    try {
      const plain = await savePage(A, [sRow(t01, { plannedTime: '08:25' })], token.org, {
        from: before,
      });
      expect(plain.status, JSON.stringify(plain.body)).toBe(200);
    } finally {
      await moveVan(t05, { branchId: oid(B) });
    }
    await savedPage(A, []);
  });

  it('17 — a van the page drew, moved away, its rows changed on the other branch, moved back: 409 stale, the other branch’s rows kept', async () => {
    // Second code review of §22 (2026-12-13): the van is in the body's `vehicleIds` and A's head
    // never moved, so neither the head nor the vans tell the save that B wrote its rows meanwhile.
    const withT07 = await savedPage(A, [sRow(t07, { plannedTime: '07:00' })]);
    const t07Main = vanOf(withT07, t07)!.main!;
    const stale = await pageOf(A);
    await moveVan(t07, { branchId: oid(B) });
    let t07Evening = '';
    try {
      const onB = await savedPage(B, [
        kept(t07Main, { plannedTime: '07:45' }),
        sRow(t07, { shift: 'evening', plannedTime: '18:00' }),
      ]);
      t07Evening = vanOf(onB, t07)!.evening!.id;
    } finally {
      await moveVan(t07, { branchId: oid(A) });
    }
    expect(await headOf(A)).toBe(stale.version);

    const sent = [kept(t07Main), sRow(t01, { plannedTime: '08:10' })];
    const back = await savePage(A, sent, token.org, { from: stale });
    expect(back.status, JSON.stringify(back.body)).toBe(409);
    expect(errorOf(back).code).toBe(ErrorCodes.ATM_STANDING_CREW_STALE);
    const live = await liveOf(t07);
    expect(live.map((row) => String(row._id)).sort()).toEqual([t07Main.id, t07Evening].sort());
    expect(live.find((row) => String(row._id) === t07Main.id)?.plannedTime).toBe('07:45');
    expect(await liveOf(t01)).toEqual([]);
    expect(await headOf(A)).toBe(stale.version);

    // Read again, it arrives with B's rows (SC-4); a save that names them keeps them.
    const again = await pageOf(A);
    expect(vanOf(again, t07)?.main?.plannedTime).toBe('07:45');
    expect(vanOf(again, t07)?.evening?.id).toBe(t07Evening);
    const saved = await savedPage(A, [
      kept(vanOf(again, t07)!.main!),
      kept(vanOf(again, t07)!.evening!),
      sRow(t01, { plannedTime: '08:10' }),
    ]);
    expect(vanOf(saved, t07)?.evening?.id).toBe(t07Evening);
    await savedPage(A, []);
    expect(await liveOf(t07)).toEqual([]);
  });
});

// The owner, 2026-12-24: «يبقى فى اتنين طقم ثابت مش واحد» (§26).
describe('two standing crews', () => {
  it('18 — each is a page of its own: rows, version, stamp, audit; one saved never touches the other', async () => {
    const first = await savedPage(A, [
      sRow(t01, { plannedTime: '07:00', leaderEmployeeId: leaderA }),
      sRow(t03, { plannedTime: '07:30' }),
    ]);
    expect(first.ordinal).toBe('first');
    const untouched = await pageOf(A, token.org, 'second');
    expect(untouched).toMatchObject({ ordinal: 'second', version: 0 });
    expect(untouched.vans.every((van) => van.main === null && van.evening === null)).toBe(true);
    // Every van of the branch is on both pages.
    expect(vansOf(untouched)).toEqual(vansOf(first));

    // The same van and the same person in the other crew: another plan, not a clash (D6 is a day's).
    const second = await savedPage(
      A,
      [
        sRow(t01, { plannedTime: '09:00', leaderEmployeeId: leaderA }),
        sRow(t01, { shift: 'evening', specialist1EmployeeId: specA2 }),
      ],
      token.org,
      'second',
    );
    expect(second).toMatchObject({ ordinal: 'second', version: 1, changedCount: 2 });
    expect(vanOf(second, t01)?.main?.plannedTime).toBe('09:00');
    expect(vanOf(second, t03)?.main).toBeNull();
    const audits = await auditsOf(vanOf(second, t01)?.main?.id ?? '');
    expect(JSON.stringify(audits[0]?.changes)).toContain('"second"');

    // The first, read again and saved from the read taken before the second's save: not stale.
    expect(await pageOf(A)).toEqual({ ...first, changedCount: undefined });
    const again = await savePage(
      A,
      [kept(vanOf(first, t01)!.main!, { plannedTime: '07:05' })],
      token.org,
      { from: first },
    );
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    // It deleted its own T03 row and nothing of the second's.
    expect(data<AtmStandingCrewResultDto>(again).changedCount).toBe(2);
    expect(await pageOf(A, token.org, 'second')).toEqual({ ...second, changedCount: undefined });

    // Another crew's row, named: not this page's. A word that is no crew: refused.
    const foreign = await savePage(A, [kept(vanOf(second, t01)!.main!)]);
    expect([foreign.status, errorOf(foreign).code]).toEqual([409, 'ATM_STANDING_CREW_STALE']);
    expect(
      (await call('get', `/atm/standing-crew?branchId=${A}&ordinal=third`, token.org)).status,
    ).toBe(400);
    // The second's own version stands: its first save taken twice is 409.
    const twice = await savePage(A, [], token.org, { ordinal: 'second', version: 0, from: second });
    expect([twice.status, errorOf(twice).code]).toEqual([409, 'ATM_STANDING_CREW_STALE']);

    await savedPage(A, []);
    expect(vanOf(await pageOf(A, token.org, 'second'), t01)?.main?.plannedTime).toBe('09:00');
    await savedPage(A, [], token.org, 'second');
  });

  it('19 — what was saved before there were two is the first crew, as stored; the boot gives up the one-crew indexes', async () => {
    const rows = AtmStandingCrewModel.collection;
    const heads = AtmStandingCrewHeadModel.collection;
    const saved = await savedPage(A, [sRow(t01, { plannedTime: '07:00' })]);
    // As an older server left them: no crew named, under the one-crew indexes.
    await rows.updateMany({}, { $unset: { ordinal: 1 } });
    await heads.updateMany({ branchId: oid(A), ordinal: null }, { $unset: { ordinal: 1 } });
    await heads.deleteMany({ ordinal: 'second' });
    await rows.createIndex(
      { vehicleId: 1, vanSlot: 1 },
      { unique: true, name: 'ux_vehicle_slot', partialFilterExpression: { isDeleted: false } },
    );
    await heads.createIndex({ branchId: 1 }, { unique: true, name: 'ux_branch' });

    const migrated = await migrateAtmIndexes();
    expect(migrated.dropped).toEqual(
      expect.arrayContaining([
        { collection: 'atm_standing_crews', index: 'ux_vehicle_slot' },
        { collection: 'atm_standing_crew_heads', index: 'ux_branch' },
      ]),
    );
    expect(migrated.skippedDuplicates).toEqual([]);

    const page = await pageOf(A);
    expect(page.version).toBe(saved.version);
    expect(vanOf(page, t01)?.main?.plannedTime).toBe('07:00');
    expect(vanOf(await pageOf(A, token.org, 'second'), t01)?.main).toBeNull();
    // A second first-crew row of the van, whether it names the crew or not, is the same key.
    await expect(
      AtmStandingCrewModel.create({ vehicleId: oid(t01), shift: 'morning', vanSlot: 'main' }),
    ).rejects.toMatchObject({ code: 11000 });
    // And both crews save beside each other.
    await savedPage(A, [sRow(t01, { plannedTime: '09:00' })], token.org, 'second');
    await savedPage(A, []);
    expect(vanOf(await pageOf(A, token.org, 'second'), t01)?.main?.plannedTime).toBe('09:00');
    await savedPage(A, [], token.org, 'second');
  });

  it('20 — a van Fleet moves takes its rows of both crews, each to the same crew there', async () => {
    await savedPage(A, [sRow(t07, { plannedTime: '07:00' })]);
    await savedPage(A, [sRow(t07, { plannedTime: '09:00' })], token.org, 'second');
    await moveVan(t07, { branchId: oid(B) });
    try {
      expect(vanOf(await pageOf(B), t07)?.main?.plannedTime).toBe('07:00');
      expect(vanOf(await pageOf(B, token.org, 'second'), t07)?.main?.plannedTime).toBe('09:00');
      expect(vanOf(await pageOf(A, token.org, 'second'), t07)).toBeUndefined();
    } finally {
      await moveVan(t07, { branchId: oid(A) });
    }
    await savedPage(A, []);
    await savedPage(A, [], token.org, 'second');
  });
});

describe('ids, roles and the rate limit', () => {
  it('13 — ids written in upper case are one id', async () => {
    const first = await savedPage(A, [
      sRow(t01.toUpperCase(), { leaderEmployeeId: leaderA.toUpperCase() }),
    ]);
    const main = vanOf(first, t01)?.main;
    expect(main?.leaderEmployeeId).toBe(leaderA);
    const again = await savedPage(A, [
      sRow(t01, { id: main!.id.toUpperCase(), leaderEmployeeId: leaderA, plannedTime: '07:10' }),
    ]);
    expect(again.changedCount).toBe(1);
    expect(vanOf(again, t01)?.main?.id).toBe(main?.id);
    await savedPage(A, []);
  });

  it('14 — a role PUT sends the board’s branch signal, and the next read answers the new role', async () => {
    const emitted = vi.mocked(emitToRoom);
    emitted.mockClear();
    await setRole(specA2, 'reserve');
    try {
      expect(rooms()).toContain(branchTopicRoom('atm.crewBoard', A));
      expect((await pageOf(A)).people.find((p) => p.employeeId === specA2)?.role).toBe('reserve');
    } finally {
      await setRole(specA2, 'specialist');
    }
  });

  it('15 — the 31st save in a minute by one user is 429', async () => {
    for (let i = 0; i < 30; i += 1) {
      expect((await call('post', '/atm/standing-crew', token.rate, {})).status).toBe(400);
    }
    expect((await call('post', '/atm/standing-crew', token.rate, {})).status).toBe(429);
  });
});
