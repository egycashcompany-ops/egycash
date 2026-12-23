// «لوحة تشغيلة الصراف الآلي» — docs/12-planning/atm-crew-board.md §8, §12.4 (cases 1–19), over real
// HTTP, real RBAC, a real database and real transactions:
//   · Q-scope «نقل الاموال و ATM كل فرع لوحده» and «لا تعتمد على إدخال branchId من الـfrontend كحقيقة
//     أمنية» — one branch per board, chosen on the server's terms: a branch the browser sends only
//     selects inside the caller's reach (400 `OUT_OF_REACH` outside it, 403 where it reads but does
//     not plan); a branch ATM links to another still has a board of its own — «أكتوبر لوحده»
//     (atm-crew-lists.md CL-1);
//   · A4 «العربيات اللى تظهر اللى هى متعينه ATM فقط والقادة والاخصائيين اللى متعينين من الhr انهم
//     ATM» — the branch's ATM vans only (Fleet's «التشغيل»), the leader list's people only;
//   · A3 / Q-shifts / D6 — morning and evening rows of one van, «صباحي ومسائي», the same person
//     morning and evening, never twice in one shift; B1 / B2 — one person per slot, a specialist may
//     lead and a leader never takes a specialist's slot; A2 — no notes;
//   · the whole day of one branch per save, guarded by the day head's version.
//
// Synthetic data only: invented branches, departments, people, vans, plates and codes (ATM-T01 …).
// Every day is RELATIVE, one per case group, and this file boots its own database.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import {
  ErrorCodes,
  SettingKeys,
  addDaysYmd,
  cairoYmd,
  platformPermissions,
  type AtmCrewBoardDto,
  type AtmCrewContextDto,
  type AtmCrewPlanResultDto,
  type AtmLeaderOptionDto,
  type FleetVehicleDto,
  type FleetVehicleTypeDto,
  type OperationsShiftTypeDto,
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
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { getCache } from '../../src/infrastructure/redis/cache';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { AtmCrewAssignmentModel } from '../../src/modules/atm/crew/crew-assignment.model';
import { atmCrewAssignmentRepository } from '../../src/modules/atm/crew/crew-assignment.repository';
import { AtmCrewDayModel } from '../../src/modules/atm/crew/crew-day.model';
import { FleetVehicleModel } from '../../src/modules/fleet/vehicles/vehicle.model';
import { FleetMaintenanceVisitModel } from '../../src/modules/fleet/maintenance/maintenance.model';
import { EmployeeModel } from '../../src/modules/hr/employee-management/employees/employee.model';
import { AttendanceDayModel } from '../../src/modules/hr/attendance';
import { LeaveRequestModel } from '../../src/modules/hr/leave-management/leave-requests/leave-request.model';
import { type AuthContext } from '../../src/shared/types';

const PASSWORD = 'Str0ng#Pass!';
let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminId = '';
let adminToken = '';

const shift = (days: number): string => addDaysYmd(cairoYmd(new Date()), days);
const at = (date: string) => new Date(`${date}T00:00:00.000Z`);
// One day per case group, so no group meets another's rows.
const D_LINK = shift(40); // case 4 (rows seeded under L)
const D_READ = shift(41); // cases 2, 3, 5, 7, 8, 9
const D_REACH = shift(42); // case 6
const D_RULES = shift(43); // case 11
const D_TAKEN = shift(44); // case 12
const D_WHOLE = shift(45); // case 13
const D_STALE = shift(46); // case 14
const D_PEOPLE = shift(47); // cases 15, 16
const D_VANS = shift(48); // case 17
const D_CATALOG = shift(49); // case 18
const D_RACE = shift(50); // case 14b
const D_COLOUR = shift(51); // case 11c
const D_PAIR = shift(52); // case 11d
const D_PAIR_SHIFT = shift(53); // case 11d, a tab from before switching a pair's shift
const D_RESERVE = shift(54); // case 15b (§21)
const D_SLOTS = shift(55); // case 13b
const ROSTER_DAYS = [D_LINK, D_READ, D_REACH, D_RULES, D_TAKEN, D_WHOLE, D_STALE, D_PEOPLE, D_VANS];
const PAST = shift(-2);

// The branches (invented): A and B; L is linked to A on the rest of /atm, as October to Mohandessin.
let A = '';
let B = '';
let L = '';
let atmCatalog = '';
let atmDeptA = '';
let atmDeptB = '';
let atmDeptL = '';
let cashDeptA = '';
let jobTitleId = '';
let typeId = '';
let atmOp = '';
let cashOp = '';

let t01 = ''; // ATM-T01 — A, on the roster
let t02 = ''; // ATM-T02 — A, on the roster, in the workshop
let t03 = ''; // ATM-T03 — A, off the roster
let t04 = ''; // ATM-T04 — A, off the roster, in the workshop
let t05 = ''; // ATM-T05 — B
let t06 = ''; // ATM-T06 — L
let t09 = ''; // ATM-T09 — A, out of service
let cit = ''; // CIT-T01 — A, cash

let leaderA = ''; // set as «قائد» in case 9
let specA1 = '';
let specA2 = '';
let specA3 = '';
let absentA = ''; // absent on D_READ and D_PEOPLE
let leaveA = ''; // on leave on D_PEOPLE
let exitedA = ''; // has left HR
let specB = '';
let specL = '';
let cashA = ''; // in A's «نقل الأموال», not ATM
let sectorOn = '';
let sectorArchived = '';
let typeOn = '';
let typeArchived = '';
let rowKeepL = ''; // seeded under L on D_LINK
let rowDropL = ''; // seeded under L on D_LINK

const token = {
  org: '', // organization-wide planner, placed nowhere
  orgPlacedA: '', // organization-wide planner placed in A
  aPlanner: '', // branch planner placed in A
  aViewer: '', // branch viewer placed in A
  noKey: '', // holds no ATM crew key
  lPlanner: '', // branch planner placed in L
  viewOrgPlanB: '', // view at organization, plan at branch, placed in B
  deptPlanner: '', // department-scoped planner placed in A, no reach list
  delegate: '', // department copies of «الصراف الآلي» in A and B, by delegation
  ownViewer: '', // own-scoped viewer placed in A
};

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-atm-crew-board-test-${Date.now()}`;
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
let phone = 64_000_000;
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
      plateNumber: `ص ت ${plates}`,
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
  activeBranch?: string,
): request.Test => {
  let req = request(app)[method](`/api/v1${path}`);
  if (as !== null) req = req.set('Authorization', `Bearer ${as}`);
  if (activeBranch !== undefined) req = req.set('x-active-branch', activeBranch);
  return body === undefined ? req : req.send(body);
};
const context = async (as: string, activeBranch?: string): Promise<AtmCrewContextDto> => {
  const res = await call('get', '/atm/crew-board/context', as, undefined, activeBranch);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<AtmCrewContextDto>(res);
};
const board = async (date: string, branchId: string, as = token.org): Promise<AtmCrewBoardDto> => {
  const res = await call('get', `/atm/crew-board?date=${date}&branchId=${branchId}`, as);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<AtmCrewBoardDto>(res);
};

/** A row of the plan, every field given (the wire is strict and whole). */
const row = (over: Partial<SaveAtmCrewRow> = {}): SaveAtmCrewRow => ({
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
/** A saved row sent back as it stands, with changes. */
const kept = (
  saved: AtmCrewBoardDto['vehiclelessRows'][number],
  over: Partial<SaveAtmCrewRow> = {},
): SaveAtmCrewRow => ({
  id: saved.id,
  vehicleId: saved.vehicleId,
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

/** POST the board's day: `version` and `filedAs` as a fresh read answers them, unless given. */
const save = async (
  date: string,
  branchId: string,
  rows: SaveAtmCrewRow[],
  as = token.org,
  over: { version?: number; filedAs?: string[] } = {},
): Promise<request.Response> => {
  const read =
    over.version === undefined || over.filedAs === undefined
      ? await board(date, branchId, token.org)
      : null;
  return call('post', '/atm/crew-board', as, {
    branchId,
    date,
    version: over.version ?? read?.version ?? 0,
    filedAs: over.filedAs ?? read?.filedAs ?? [branchId],
    rows,
  });
};
const saved = async (
  date: string,
  branchId: string,
  rows: SaveAtmCrewRow[],
  as = token.org,
): Promise<AtmCrewPlanResultDto> => {
  const res = await save(date, branchId, rows, as);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<AtmCrewPlanResultDto>(res);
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
const putLeaderDepartments = async (departmentIds: string[]) => {
  const res = await call('put', '/atm/leaders/departments', adminToken, { departmentIds });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
};

const oid = (id: string) => new Types.ObjectId(id);
const liveRows = (branchId: string, date: string) =>
  AtmCrewAssignmentModel.find({ branchId: oid(branchId), date, isDeleted: false })
    .lean()
    .exec();
const headOf = async (branchId: string, date: string) =>
  (
    await AtmCrewDayModel.findOne({ branchId: oid(branchId), date })
      .lean()
      .exec()
  )?.version ?? 0;
const insertRow = async (fields: Record<string, unknown>): Promise<string> =>
  String((await AtmCrewAssignmentModel.create({ shift: 'morning', ...fields }))._id);

/** The audit entries of one crew row — the trail is written after the save's commit. */
const auditsOf = async (entityId: string, count = 1) => {
  const deadline = Date.now() + 3000;
  for (;;) {
    const entries = await AuditLogModel.find({
      'entityRef.moduleId': 'atm',
      'entityRef.entityType': 'crewAssignment',
      'entityRef.entityId': entityId,
    })
      .lean()
      .exec();
    if (entries.length >= count || Date.now() > deadline) return entries;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};

const inCrewIds = (dto: AtmCrewBoardDto) =>
  dto.people.filter((p) => p.inCrew).map((p) => p.employeeId);
const vanCodes = (dto: AtmCrewBoardDto) => dto.vans.map((v) => v.vehicleCode);
const freeCodes = (dto: AtmCrewBoardDto) => dto.freeVans.map((v) => v.vehicleCode);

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
  adminId = await mkUser('atm-cb-admin@ecms.local');
  await rbacService.ensureAssignment(adminId, String(superAdmin._id), 'organization');
  await settingsService.set(orgCtx(), {
    key: SettingKeys.TotpEnforcedForPrivileged,
    scope: 'organization',
    value: false,
  });
  adminToken = await login('atm-cb-admin@ecms.local');

  A = await post('/platform/branches', { code: '83', name: { ar: 'فرع صراف أ', en: 'SYN ATM A' } });
  B = await post('/platform/branches', { code: '84', name: { ar: 'فرع صراف ب', en: 'SYN ATM B' } });
  L = await post('/platform/branches', { code: '85', name: { ar: 'فرع صراف ل', en: 'SYN ATM L' } });
  atmCatalog = await post('/platform/department-catalog', {
    code: 'CB-ATM',
    name: { ar: 'الصراف الآلي', en: 'ATM' },
  });
  atmDeptA = await post('/platform/departments', {
    code: 'CB-ATM-A',
    branchId: A,
    catalogId: atmCatalog,
  });
  atmDeptB = await post('/platform/departments', {
    code: 'CB-ATM-B',
    branchId: B,
    catalogId: atmCatalog,
  });
  atmDeptL = await post('/platform/departments', {
    code: 'CB-ATM-L',
    branchId: L,
    catalogId: atmCatalog,
  });
  cashDeptA = await post('/platform/departments', {
    code: 'CB-CASH-A',
    name: { ar: 'نقل الأموال', en: 'Cash Transfer' },
    branchId: A,
  });
  jobTitleId = await post('/platform/job-titles', {
    code: 'CB-ATM-TECH',
    name: { ar: 'فني صراف تجريبي', en: 'SYN ATM Technician' },
    jobGrade: 'G1',
  });

  // Fleet: one type, «ATM» and «نقل أموال», the vans.
  const type = await call('post', '/fleet/vehicle-types', adminToken, {
    name: { ar: 'فان تجريبي', en: 'SYN Van' },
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
  t04 = await mkVehicle('ATM-T04', A, atmOp);
  t05 = await mkVehicle('ATM-T05', B, atmOp);
  t06 = await mkVehicle('ATM-T06', L, atmOp);
  t09 = await mkVehicle('ATM-T09', A, atmOp);
  cit = await mkVehicle('CIT-T01', A, cashOp);
  await FleetVehicleModel.collection.updateOne(
    { _id: oid(t09) },
    { $set: { status: 'outOfService' } },
  );
  for (const date of ROSTER_DAYS) {
    const roster = await call('post', '/fleet/roster', adminToken, {
      date,
      rows: [t01, t02].map((vehicleId) => ({ vehicleId, notes: 'cb' })),
    });
    expect(roster.status, JSON.stringify(roster.body)).toBe(200);
  }
  // The workshop: T02 (on the roster) and T04 (off it), checked in before every case's day.
  const visit = (vehicleId: string) => ({
    vehicleId: oid(vehicleId),
    inDate: new Date(`${shift(1)}T08:00:00.000Z`),
    outDate: null,
    workshopId: new Types.ObjectId(),
    workTypeId: new Types.ObjectId(),
  });
  await FleetMaintenanceVisitModel.create([visit(t02), visit(t04)]);

  // People: «الصراف الآلي» in A, B and L; one cash employee in A.
  leaderA = await mkEmployee('قائد صراف تجريبي', A, atmDeptA);
  specA1 = await mkEmployee('أخصائي صراف أول', A, atmDeptA);
  specA2 = await mkEmployee('أخصائي صراف ثان', A, atmDeptA);
  specA3 = await mkEmployee('أخصائي صراف ثالث', A, atmDeptA);
  absentA = await mkEmployee('أخصائي صراف غائب', A, atmDeptA);
  leaveA = await mkEmployee('أخصائي صراف مجاز', A, atmDeptA);
  exitedA = await mkEmployee('أخصائي صراف سابق', A, atmDeptA);
  specB = await mkEmployee('أخصائي صراف بائي', B, atmDeptB);
  specL = await mkEmployee('أخصائي صراف لامي', L, atmDeptL);
  cashA = await mkEmployee('موظف نقل أموال تجريبي', A, cashDeptA);
  await EmployeeModel.collection.updateOne({ _id: oid(exitedA) }, { $set: { status: 'exited' } });
  for (const date of [D_READ, D_PEOPLE]) {
    await AttendanceDayModel.create({
      employeeId: oid(absentA),
      workDate: at(date),
      status: 'absent',
      branchId: oid(A),
      computedAt: new Date(),
    });
  }
  await LeaveRequestModel.create({
    employeeId: oid(leaveA),
    employeeCode: 'CB-LEAVE',
    employeeName: 'أخصائي صراف مجاز',
    typeId: new Types.ObjectId(),
    typeCode: 'ANNUAL',
    status: 'approved',
    startDate: at(D_PEOPLE),
    endDate: at(D_PEOPLE),
    days: 1,
  });

  // «القطاعات», «أنواع التشغيل» and «المناطق» — one of each archived.
  sectorOn = await post('/atm/crew-lists/sectors', { branchId: A, name: 'قطاع تجريبي شمال' });
  sectorArchived = await post('/atm/crew-lists/sectors', {
    branchId: A,
    name: 'قطاع تجريبي جنوب',
  });
  const types = await call('get', '/operations/shift-types?page=1&pageSize=100', adminToken);
  const typeList = data<OperationsShiftTypeDto[]>(types).filter((t) => t.isActive);
  typeOn = typeList[0]?.id ?? '';
  typeArchived = typeList[1]?.id ?? '';
  expect(typeOn).not.toBe('');
  expect(typeArchived).not.toBe('');
  await post('/operations/areas', { name: 'المعادي' });

  // L's own rows and day head for D_LINK.
  rowKeepL = await insertRow({
    branchId: oid(L),
    date: D_LINK,
    plannedTime: '07:00',
    specialist1EmployeeId: oid(specL),
  });
  rowDropL = await insertRow({ branchId: oid(L), date: D_LINK, plannedTime: '08:00' });
  await AtmCrewDayModel.create({ branchId: oid(L), date: D_LINK, version: 3 });
  await putLinks([{ branchId: L, actsAsBranchId: A }]);

  // The personas.
  const both = ['atmCrew.view', 'atmCrew.plan'];
  const orgId = await mkUser('atm-cb-org@ecms.local');
  await rbacService.ensureAssignment(orgId, await role('CB org planner', both), 'organization');
  token.org = await login('atm-cb-org@ecms.local');
  const orgAId = await mkUser('atm-cb-org-a@ecms.local', { branchId: A });
  await rbacService.ensureAssignment(orgAId, await role('CB org planner A', both), 'organization');
  token.orgPlacedA = await login('atm-cb-org-a@ecms.local');
  const aId = await mkUser('atm-cb-a@ecms.local', { branchId: A, departmentId: atmDeptA });
  await rbacService.ensureAssignment(aId, await role('CB A planner', both), 'branch');
  token.aPlanner = await login('atm-cb-a@ecms.local');
  const viewerId = await mkUser('atm-cb-viewer@ecms.local', { branchId: A });
  await rbacService.ensureAssignment(
    viewerId,
    await role('CB A viewer', ['atmCrew.view']),
    'branch',
  );
  token.aViewer = await login('atm-cb-viewer@ecms.local');
  await mkUser('atm-cb-nokey@ecms.local', { branchId: A });
  token.noKey = await login('atm-cb-nokey@ecms.local');
  const lId = await mkUser('atm-cb-l@ecms.local', { branchId: L, departmentId: atmDeptL });
  await rbacService.ensureAssignment(lId, await role('CB L planner', both), 'branch');
  token.lPlanner = await login('atm-cb-l@ecms.local');
  const mixedId = await mkUser('atm-cb-mixed@ecms.local', { branchId: B });
  await rbacService.ensureAssignment(
    mixedId,
    await role('CB org viewer', ['atmCrew.view']),
    'organization',
  );
  await rbacService.ensureAssignment(
    mixedId,
    await role('CB B planner', ['atmCrew.plan']),
    'branch',
  );
  token.viewOrgPlanB = await login('atm-cb-mixed@ecms.local');
  const deptId = await mkUser('atm-cb-dept@ecms.local', { branchId: A, departmentId: atmDeptA });
  await rbacService.ensureAssignment(deptId, await role('CB dept planner', both), 'department');
  token.deptPlanner = await login('atm-cb-dept@ecms.local');
  const delegateId = await mkUser('atm-cb-delegate@ecms.local', {
    branchId: A,
    departmentId: atmDeptA,
  });
  await rbacService.assignRole(
    {
      userId: delegateId,
      roleId: await role('CB delegate', both),
      scope: 'department',
      departmentCatalogId: atmCatalog,
      branchIds: [B],
    },
    adminId,
  );
  token.delegate = await login('atm-cb-delegate@ecms.local');
  const ownId = await mkUser('atm-cb-own@ecms.local', { branchId: A });
  await rbacService.ensureAssignment(ownId, await role('CB own', ['atmCrew.view']), 'own');
  token.ownViewer = await login('atm-cb-own@ecms.local');

  // §20 (the owner, 2026-12-06: «هيعلم على الناس بس اللى عنده ان يكون قائد او اخصائى»): the save
  // newly seats nobody whose role is not recorded on «القادة والأخصائيون». The specialists these
  // cases seat are recorded so; the others (the absent, the one on leave …) are left unrecorded.
  for (const employeeId of [specA1, specA2, specA3]) await setRole(employeeId, 'specialist');
}, 300_000);

beforeEach(async () => {
  // The save's per-user limit (30 a minute) is the route's, not what these cases are about.
  await getCache().delByPrefix('rl:atm-crew-board-save:');
});

afterAll(async () => {
  await disconnectMongo();
  await replSet?.stop();
});

describe('AuthZ per branch (R-1, R-2)', () => {
  it('1 — 401 without a session, 403 without a key; a viewer reads and plans nothing', async () => {
    const reads = [
      `/atm/crew-board?branchId=${A}`,
      '/atm/crew-board/context',
      `/atm/crew-roles?branchId=${A}`,
    ];
    const body = { branchId: A, date: D_READ, version: 0, filedAs: [A], rows: [] };
    for (const path of reads) {
      expect((await call('get', path, null)).status, path).toBe(401);
      expect((await call('get', path, token.noKey)).status, path).toBe(403);
      expect((await call('get', path, token.aViewer)).status, path).toBe(200);
    }
    expect((await call('post', '/atm/crew-board', null, body)).status).toBe(401);
    expect((await call('post', '/atm/crew-board', token.noKey, body)).status).toBe(403);
    expect((await call('post', '/atm/crew-board', token.aViewer, body)).status).toBe(403);
    const rolePut = `/atm/crew-roles/${specA1}`;
    expect((await call('put', rolePut, null, { branchId: A, role: 'leader' })).status).toBe(401);
    expect((await call('put', rolePut, token.noKey, { branchId: A, role: 'leader' })).status).toBe(
      403,
    );
    expect(
      (await call('put', rolePut, token.aViewer, { branchId: A, role: 'leader' })).status,
    ).toBe(403);
  });

  it('2 — a branch-scoped reader sees his branch only; another is 400 OUT_OF_REACH', async () => {
    const ctx = await context(token.aPlanner);
    expect(ctx.branches.map((b) => [b.id, b.canPlan])).toEqual([[A, true]]);
    expect(ctx.defaultBranchId).toBe(A);
    for (const path of [
      `/atm/crew-board?date=${D_READ}&branchId=${B}`,
      `/atm/crew-roles?branchId=${B}`,
    ]) {
      const res = await call('get', path, token.aPlanner);
      expect(res.status, path).toBe(400);
      expect(errorOf(res).details).toEqual([
        expect.objectContaining({ field: 'query.branchId', code: 'OUT_OF_REACH' }),
      ]);
    }
    const post = await save(D_READ, B, [], token.aPlanner, { version: 0, filedAs: [B] });
    expect(post.status).toBe(400);
    expect(errorOf(post).details).toEqual([
      expect.objectContaining({ field: 'body.branchId', code: 'OUT_OF_REACH' }),
    ]);
    const mine = await board(D_READ, A, token.aPlanner);
    expect([...vanCodes(mine), ...freeCodes(mine)]).not.toContain('ATM-T05');
    expect(mine.people.map((p) => p.employeeId)).not.toContain(specB);
  });

  it('2b — the standing crew of a day is read within the same reach as the board', async () => {
    const standing = (branchId: string, as: string | null) =>
      call('get', `/atm/crew-board/standing?date=${D_READ}&branchId=${branchId}`, as);
    expect((await standing(A, null)).status).toBe(401);
    expect((await standing(A, token.noKey)).status).toBe(403);
    expect((await standing(A, token.aViewer)).status).toBe(200);
    const out = await standing(B, token.aViewer);
    expect(out.status).toBe(400);
    expect(errorOf(out).details?.[0]).toMatchObject({
      field: 'query.branchId',
      code: 'OUT_OF_REACH',
    });
    expect((await standing(A, token.ownViewer)).status).toBe(400);
  });

  it('3 — an organization-wide reader opens on his branch, else the first; the top bar narrows; a read names its branch', async () => {
    for (const as of [token.org, token.orgPlacedA, token.viewOrgPlanB]) {
      const ctx = await context(as);
      // L is offered as itself, though linked to A (CL-1).
      expect(ctx.branches.map((b) => b.id).sort()).toEqual([A, B, L].sort());
    }
    // §19 (supersedes re-run Z3): with no top bar branch the page opens on the caller's own HR
    // branch when it is offered, else on the FIRST «الفرع» lists (by code) — never on none.
    expect((await context(token.org)).defaultBranchId).toBe(A);
    expect((await context(token.orgPlacedA)).defaultBranchId).toBe(A);
    expect((await context(token.viewOrgPlanB)).defaultBranchId).toBe(B);
    // The A+B delegate, placed in A: A; the top bar's branch, when offered, still comes first.
    const delegate = await context(token.delegate);
    expect(delegate.branches.map((b) => b.id)).toEqual([A, B]);
    expect(delegate.defaultBranchId).toBe(A);
    expect((await context(token.delegate, B)).defaultBranchId).toBe(B);
    const narrowed = await context(token.org, A);
    expect(narrowed.branches.map((b) => b.id)).toEqual([A]);
    expect(narrowed.defaultBranchId).toBe(A);
    for (const path of [`/atm/crew-board?date=${D_READ}`, '/atm/crew-roles']) {
      for (const header of [undefined, A]) {
        const res = await call('get', path, token.org, undefined, header);
        expect(res.status, path).toBe(400);
        expect(errorOf(res).code).toBe(ErrorCodes.VALIDATION_FAILED);
        expect(errorOf(res).details).toEqual([
          expect.objectContaining({ field: 'query.branchId', code: 'INVALID_TYPE' }),
        ]);
      }
    }
    const read = await board(D_READ, A);
    expect(read.branch).toEqual({ id: A, name: { ar: 'فرع صراف أ', en: 'SYN ATM A' } });
  });

  it('4 — «أكتوبر لوحده»: a branch linked to A has its own board, and A’s holds nothing of it', async () => {
    // A user placed in L is offered L, and opens on it; A is not his.
    const ctx = await context(token.lPlanner);
    expect(ctx.branches.map((b) => [b.id, b.canPlan])).toEqual([[L, true]]);
    expect(ctx.defaultBranchId).toBe(L);
    const res = await call('get', `/atm/crew-board?date=${D_LINK}&branchId=${A}`, token.lPlanner);
    expect(res.status).toBe(400);
    expect(errorOf(res).details?.[0]).toMatchObject({ code: 'OUT_OF_REACH' });

    // His board: L's rows, head, people and van — the same for an organization-wide reader.
    for (const as of [token.lPlanner, token.org]) {
      const read = await board(D_LINK, L, as);
      expect(read.branch.id).toBe(L);
      expect(read.filedAs).toEqual([L]);
      expect(read.version).toBe(3);
      expect(read.vehiclelessRows.map((r) => r.id).sort()).toEqual([rowKeepL, rowDropL].sort());
      expect(inCrewIds(read)).toEqual([specL]);
      expect(freeCodes(read)).toEqual(['ATM-T06']);
    }
    // A's board: none of them.
    const onA = await board(D_LINK, A);
    expect(onA.filedAs).toEqual([A]);
    expect(onA.version).toBe(0);
    expect(onA.vehiclelessRows).toEqual([]);
    expect(onA.people.map((person) => person.employeeId)).not.toContain(specL);
    expect(freeCodes(onA)).not.toContain('ATM-T06');

    // A page read while the two were one board sends both branches: refused, nothing written — on
    // A's version and on L's.
    for (const [branchId, version] of [
      [A, 0],
      [L, 3],
    ] as const) {
      const old = await save(D_LINK, branchId, [], token.org, { version, filedAs: [A, L] });
      expect(old.status, JSON.stringify(old.body)).toBe(409);
      expect(errorOf(old).code).toBe(ErrorCodes.ATM_CREW_PLAN_STALE);
    }
    expect(await liveRows(L, D_LINK)).toHaveLength(2);
    expect(await headOf(L, D_LINK)).toBe(3);

    // His save writes L's day: the named row kept, the unnamed one deleted, the new one L's.
    const own = await board(D_LINK, L, token.lPlanner);
    const keep = own.vehiclelessRows.find((r) => r.id === rowKeepL);
    if (keep === undefined) throw new Error('the row is on L’s board');
    const done = await saved(
      D_LINK,
      L,
      [kept(keep), row({ vehicleId: t06, plannedTime: '09:00' })],
      token.lPlanner,
    );
    expect(done.changedCount).toBe(2);
    expect((await liveRows(L, D_LINK)).map((r) => r.plannedTime).sort()).toEqual([
      '07:00',
      '09:00',
    ]);
    expect((await AtmCrewAssignmentModel.findById(rowDropL).lean().exec())?.isDeleted).toBe(true);
    expect(await liveRows(A, D_LINK)).toEqual([]);
    expect(await headOf(L, D_LINK)).toBe(4);
    expect(await headOf(A, D_LINK)).toBe(0);
  });

  it('5 — viewing at organization and planning B only plans nothing of A', async () => {
    const ctx = await context(token.viewOrgPlanB);
    const offered = new Map(ctx.branches.map((b) => [b.id, b.canPlan]));
    expect(offered.get(A)).toBe(false);
    expect(offered.get(B)).toBe(true);
    expect((await board(D_READ, A, token.viewOrgPlanB)).canPlan).toBe(false);
    const res = await save(D_READ, A, [], token.viewOrgPlanB);
    expect(res.status).toBe(403);
  });

  it('6 — plan = the whole branch: a finer grant plans no branch; own reads nothing', async () => {
    expect((await save(D_REACH, A, [], token.aPlanner)).status).toBe(200);
    const other = await save(D_REACH, B, [], token.aPlanner, { version: 0, filedAs: [B] });
    expect(other.status).toBe(400);
    expect(errorOf(other).details?.[0]).toMatchObject({ code: 'OUT_OF_REACH' });
    expect((await save(D_REACH, A, [], token.deptPlanner)).status).toBe(403);
    expect((await save(D_REACH, A, [], token.delegate)).status).toBe(403);
    expect((await save(D_REACH, B, [], token.delegate)).status).toBe(403);
    // Nothing offered: the page opens on nothing, as before (§19).
    expect(await context(token.ownViewer)).toEqual({ branches: [], defaultBranchId: null });
  });
});

describe('Board contents (A4, D8)', () => {
  it('7 — only the branch’s active ATM vans; the workshop marked', async () => {
    const read = await board(D_READ, A);
    expect(vanCodes(read)).toEqual(['ATM-T01', 'ATM-T02']);
    expect(read.vans.every((v) => v.onRoster && v.isAtmVan && v.main === null)).toBe(true);
    // Never the cash van, never B's or L's, never the out-of-service one.
    expect(freeCodes(read).sort()).toEqual(['ATM-T03', 'ATM-T04']);
    expect(read.freeVans.find((v) => v.vehicleCode === 'ATM-T04')?.inWorkshop).toBe(true);
    expect(read.freeVans.find((v) => v.vehicleCode === 'ATM-T03')?.inWorkshop).toBe(false);
    expect(read.workshopVehicleIds.sort()).toEqual([t02, t04].sort());
    expect(read.directions).toContain('المعادي');
    expect(read.sectors.map((s) => s.id)).toEqual(
      expect.arrayContaining([sectorOn, sectorArchived]),
    );
    expect(read.shiftTypes.map((t) => t.id)).toContain(typeOn);
  });

  it('8 — people of the leader list’s departments, each in his branch; the card decides', async () => {
    const read = await board(D_READ, A);
    expect(read.peopleSource).toBe('byName');
    expect(inCrewIds(read).sort()).toEqual(
      [leaderA, specA1, specA2, specA3, absentA, leaveA].sort(),
    );
    expect(read.people.map((p) => p.employeeId)).not.toContain(cashA);
    expect(read.people.map((p) => p.employeeId)).not.toContain(exitedA);
    const bRead = await board(D_READ, B);
    expect(inCrewIds(bRead)).toEqual([specB]);
    const lRead = await board(D_READ, L);
    expect(inCrewIds(lRead)).toEqual([specL]);

    // The leader pickers offer exactly the people the boards offer across the company.
    const options = await call('get', '/atm/leaders/options', adminToken);
    expect(
      data<AtmLeaderOptionDto[]>(options)
        .map((o) => o.employeeId)
        .sort(),
    ).toEqual([...inCrewIds(read), ...inCrewIds(bRead), ...inCrewIds(lRead)].sort());

    // Ticked: the ids as ticked. Only B's copy ticked leaves A with nobody.
    await putLeaderDepartments([atmDeptB]);
    const onlyB = await board(D_READ, A);
    expect(onlyB.peopleSource).toBe('configured');
    expect(inCrewIds(onlyB)).toEqual([]);
    expect(inCrewIds(await board(D_READ, B))).toEqual([specB]);
    await putLeaderDepartments([atmDeptA]);
    expect(inCrewIds(await board(D_READ, L))).toEqual([]);
    await putLeaderDepartments([]);
    expect((await board(D_READ, A)).peopleSource).toBe('byName');
  });

  it('9 — each person’s role and whether it is set; who is away that day', async () => {
    await setRole(leaderA, 'leader');
    const people = new Map((await board(D_READ, A)).people.map((p) => [p.employeeId, p]));
    expect(people.get(leaderA)).toMatchObject({ role: 'leader', roleRecorded: true });
    expect(people.get(specA1)).toMatchObject({ role: 'specialist', roleRecorded: true });
    // Nothing recorded: read as a specialist (D7) — and offered by neither pool until set (§20).
    expect(people.get(absentA)).toMatchObject({ role: 'specialist', roleRecorded: false });
    expect(people.get(absentA)?.availability).toBe('absent');
    expect(people.get(specA1)?.availability).toBeNull();
    // Leaders first.
    expect((await board(D_READ, A)).people[0]?.employeeId).toBe(leaderA);
  });

  it('10 — a past day is its record; with no date the board opens on Cairo tomorrow', async () => {
    const past = await board(PAST, A);
    expect(past).toMatchObject({ past: true, canPlan: false, date: PAST });
    const res = await call('get', `/atm/crew-board?branchId=${A}`, token.org);
    expect(res.status).toBe(200);
    const next = data<AtmCrewBoardDto>(res);
    expect(next.date).toBe(addDaysYmd(cairoYmd(new Date()), 1));
    expect(next.today).toBe(`${cairoYmd(new Date())}T00:00:00.000Z`);
    expect(next).toMatchObject({ past: false, canPlan: true });
  });
});

describe('D6 rules (POST)', () => {
  const issue = async (rows: SaveAtmCrewRow[], code: string, field: string) => {
    const res = await save(D_RULES, A, rows);
    expect(res.status, JSON.stringify(res.body)).toBe(400);
    expect(errorOf(res).details).toEqual([{ field, code: 'CUSTOM', message: code }]);
  };

  it('11 — one main and one evening row a van; one shift a person', async () => {
    const both = await saved(D_RULES, A, [
      row({ vehicleId: t01, specialist1EmployeeId: specA1 }),
      row({ vehicleId: t01, shift: 'evening', specialist1EmployeeId: specA1 }),
    ]);
    const van = both.vans.find((v) => v.vehicleId === t01);
    expect(van?.main?.shift).toBe('morning');
    expect(van?.evening?.specialist1EmployeeId).toBe(specA1);

    await issue(
      [row({ vehicleId: t02 }), row({ vehicleId: t02, plannedTime: '07:00' })],
      'VAN_SHIFT_TAKEN',
      'body.rows.1.shift',
    );
    await issue(
      [row({ vehicleId: t02, shift: 'both' }), row({ vehicleId: t02, shift: 'evening' })],
      'VAN_SHIFT_TAKEN',
      'body.rows.1.shift',
    );
    await issue(
      [
        row({ vehicleId: t01, specialist1EmployeeId: specA2 }),
        row({ vehicleId: t02, shift: 'both', specialist2EmployeeId: specA2 }),
      ],
      'PERSON_SHIFT_TAKEN',
      'body.rows.1.specialist2EmployeeId',
    );
    await issue(
      [row({ specialist1EmployeeId: specA2, specialist2EmployeeId: specA2 })],
      'SAME_PERSON_IN_ROW',
      'body.rows.0.specialist2EmployeeId',
    );
    // No notes anywhere (A2).
    const notes = await save(D_RULES, A, [{ ...row(), notes: 'x' } as SaveAtmCrewRow]);
    expect(notes.status).toBe(400);
  });

  it('11c — every row takes the colour picked on it, an evening row’s too, or «بدون لون» (2026-12-08)', async () => {
    const day = await saved(D_COLOUR, A, [
      row({ vehicleId: t01, rowColour: 'gold', specialist1EmployeeId: specA1 }),
      row({ vehicleId: t01, shift: 'evening', rowColour: 'sky', specialist1EmployeeId: specA2 }),
      row({ shift: 'evening', rowColour: 'none', plannedTime: '19:00' }),
      row({ shift: 'both', rowColour: 'rose', plannedTime: '08:00' }),
    ]);
    const van = day.vans.find((v) => v.vehicleId === t01);
    expect(van?.main?.rowColour).toBe('gold');
    expect(van?.evening?.rowColour).toBe('sky');
    expect(day.vehiclelessRows.map((r) => [r.shift, r.rowColour]).sort()).toEqual([
      ['both', 'rose'],
      ['evening', 'none'],
    ]);
  });

  // Rev 5 — the owner, 2026-12-08: «لما بتكون صف من غير عربيه مبيكونش فيه + لا خليه عادى يبقى فيه
  // ولما احط العربيه تتحطلهم فيهم الاتنين».
  it('11d — a pair without a van is saved and read back tied; a tab from before keeps it; a van ties it after', async () => {
    const PAIR = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
    // A blank pair: its «مسائي» row is something to save — it holds the pair.
    const first = await saved(D_PAIR, A, [
      row({ pairToken: PAIR, specialist1EmployeeId: specA1 }),
      row({ shift: 'evening', pairToken: PAIR }),
    ]);
    const pairOf = (dto: AtmCrewBoardDto) =>
      dto.vehiclelessRows.filter((r) => r.pairToken === PAIR);
    expect(pairOf(first).map((r) => r.shift)).toEqual(['morning', 'evening']);
    const [morning, evening] = pairOf(first);
    if (morning === undefined || evening === undefined) throw new Error('the pair was not saved');
    // A row saved before rev 5 has no `pairToken` field at all; untouched, it is not written.
    const oldId = await insertRow({ branchId: oid(A), date: D_PAIR, plannedTime: '09:00' });
    await AtmCrewAssignmentModel.collection.updateOne(
      { _id: oid(oldId) },
      { $unset: { pairToken: '' } },
    );
    const before = await AtmCrewAssignmentModel.findById(oldId).lean().exec();
    const old = (await board(D_PAIR, A)).vehiclelessRows.find((r) => r.id === oldId);
    if (old === undefined) throw new Error('the old row is not on the board');
    expect(old.pairToken).toBeNull();
    // A tab from before rev 5 sends no `pairToken`: the saved rows keep theirs.
    const stale = await saved(D_PAIR, A, [
      kept(morning, { plannedTime: '07:30' }),
      kept(evening),
      kept(old),
    ]);
    expect(pairOf(stale).map((r) => [r.shift, r.plannedTime])).toEqual([
      ['morning', '07:30'],
      ['evening', null],
    ]);
    const after = await AtmCrewAssignmentModel.findById(oldId).lean().exec();
    expect(after?.__v).toBe(before?.__v);
    expect(after?.updatedAt).toEqual(before?.updatedAt);
    // A token on a row with a van, or on two rows of one shift, is refused on the later row.
    await issue([row({ vehicleId: t01, pairToken: PAIR })], 'PAIR_TAKEN', 'body.rows.0.pairToken');
    await issue(
      [row({ pairToken: PAIR }), row({ pairToken: PAIR, plannedTime: '08:00' })],
      'PAIR_TAKEN',
      'body.rows.1.pairToken',
    );
    // A van given to both rows: they are its main and evening rows, tied by it, the token gone —
    // the browser's null, and a tab from before's absent token alike.
    const onVan = await saved(D_PAIR, A, [
      kept(morning, { vehicleId: t01, pairToken: null }),
      kept(evening, { vehicleId: t01 }),
      kept(old),
    ]);
    const van = onVan.vans.find((v) => v.vehicleId === t01);
    expect(van?.main).toMatchObject({ id: morning.id, pairToken: null, shift: 'morning' });
    expect(van?.evening).toMatchObject({ id: evening.id, pairToken: null, shift: 'evening' });
    expect(pairOf(onVan)).toEqual([]);

    // A tab from before rev 5 switching a pair's «صباحي» row to «صباحي ومسائي» (its chip offers all
    // three on a row without a van): that row loses the token, so the stored rows never make the
    // pair the contract refuses (two rows of one token that clash), and the next save is not blocked.
    const pair = await saved(D_PAIR_SHIFT, A, [
      row({ pairToken: PAIR }),
      row({ shift: 'evening', pairToken: PAIR, specialist1EmployeeId: specA1 }),
    ]);
    const [pairMorning, pairEvening] = pairOf(pair);
    if (pairMorning === undefined || pairEvening === undefined) throw new Error('no pair');
    const switched = await saved(D_PAIR_SHIFT, A, [
      kept(pairMorning, { shift: 'both' }),
      kept(pairEvening),
    ]);
    const byId = new Map(switched.vehiclelessRows.map((r) => [r.id, r]));
    expect(byId.get(pairMorning.id)).toMatchObject({ shift: 'both', pairToken: null });
    expect(byId.get(pairEvening.id)).toMatchObject({ shift: 'evening', pairToken: PAIR });
    // What an up-to-date tab then sends — the lone token as none — is saved.
    const next = await saved(D_PAIR_SHIFT, A, [
      kept(pairMorning, { shift: 'both', pairToken: null }),
      kept(pairEvening, { pairToken: null }),
    ]);
    expect(next.vehiclelessRows.map((r) => r.pairToken)).toEqual([null, null]);
  });

  it('11b — an id spelled in two cases is one id: the D6 rules refuse it, and nothing is written', async () => {
    // Case 11 saved T01's morning and evening rows, specA1 on both.
    const read = await board(D_RULES, A);
    const van = read.vans.find((v) => v.vehicleId === t01);
    if (van?.main == null || van.evening === null) throw new Error('case 11 saved both rows');
    const day = [kept(van.main), kept(van.evening)];
    const before = (await liveRows(A, D_RULES)).map((r) => [String(r._id), r.__v]);
    const head = await headOf(A, D_RULES);
    const up = (id: string): string => id.toUpperCase();
    const refused = async (rows: SaveAtmCrewRow[]) => {
      const res = await save(D_RULES, A, rows);
      expect(res.status, JSON.stringify(res.body)).toBe(400);
      expect(errorOf(res).code).toBe(ErrorCodes.VALIDATION_FAILED);
      return errorOf(res).details;
    };

    // One person on two rows of one shift (D6), and in two slots of one row (B1).
    expect(await refused([...day, row({ vehicleId: t02, leaderEmployeeId: up(specA1) })])).toEqual([
      { field: 'body.rows.2.leaderEmployeeId', code: 'CUSTOM', message: 'PERSON_SHIFT_TAKEN' },
    ]);
    expect(
      await refused([
        ...day,
        row({ vehicleId: t02, leaderEmployeeId: specA2, specialist1EmployeeId: up(specA2) }),
      ]),
    ).toEqual([
      { field: 'body.rows.2.specialist1EmployeeId', code: 'CUSTOM', message: 'SAME_PERSON_IN_ROW' },
    ]);
    // One van «صباحي ومسائي» and «مسائي» (D6): the two van slots never meet in the index.
    expect(
      await refused([
        ...day,
        row({ vehicleId: t02, shift: 'both' }),
        row({ vehicleId: up(t02), shift: 'evening' }),
      ]),
    ).toEqual([{ field: 'body.rows.3.shift', code: 'CUSTOM', message: 'VAN_SHIFT_TAKEN' }]);
    // One saved row named twice.
    const twice = await refused([
      day[0] as SaveAtmCrewRow,
      kept(van.main, {
        id: up(van.main.id),
        vehicleId: up(t01),
        specialist1EmployeeId: up(specA1),
      }),
      day[1] as SaveAtmCrewRow,
    ]);
    expect(twice).toEqual([
      { field: 'body.rows.1.id', code: 'CUSTOM', message: 'DUPLICATE_ROW_ID' },
      { field: 'body.rows.1.shift', code: 'CUSTOM', message: 'VAN_SHIFT_TAKEN' },
      { field: 'body.rows.1.specialist1EmployeeId', code: 'CUSTOM', message: 'PERSON_SHIFT_TAKEN' },
    ]);

    expect((await liveRows(A, D_RULES)).map((r) => [String(r._id), r.__v])).toEqual(before);
    expect(await headOf(A, D_RULES)).toBe(head);
  });

  it('12 — another branch’s row holding the van in that slot, or the person in that shift, is 409', async () => {
    // Rows of B written as another desk would have — a van moved between branches in Fleet since.
    const bVan = await insertRow({
      branchId: oid(B),
      date: D_TAKEN,
      vehicleId: oid(t03),
      vanSlot: 'main',
    });
    const bSeat = await insertRow({
      branchId: oid(B),
      date: D_TAKEN,
      shift: 'both',
      specialist1EmployeeId: oid(specA2),
    });
    const bBefore = new Map((await liveRows(B, D_TAKEN)).map((r) => [String(r._id), r.__v]));
    const van = await save(D_TAKEN, A, [row({ vehicleId: t03 })]);
    expect(van.status, JSON.stringify(van.body)).toBe(409);
    expect(errorOf(van).code).toBe(ErrorCodes.ATM_CREW_VEHICLE_TAKEN);
    expect(errorOf(van).details?.[0]).toMatchObject({
      field: 'body.rows.0.vehicleId',
      message: 'ATM-T03',
    });
    const person = await save(D_TAKEN, A, [
      row({ shift: 'evening', specialist1EmployeeId: specA2 }),
    ]);
    expect(person.status).toBe(409);
    expect(errorOf(person).code).toBe(ErrorCodes.ATM_CREW_PERSON_TAKEN);
    expect(errorOf(person).details?.[0]).toMatchObject({
      field: 'body.rows.0.specialist1EmployeeId',
      message: specA2,
    });
    expect(await liveRows(A, D_TAKEN)).toEqual([]);
    expect(await headOf(A, D_TAKEN)).toBe(0);
    // B's row is not A's to name: its id is unknown on A's board (DC-7).
    const foreign = await save(D_TAKEN, A, [
      row({ id: bSeat, shift: 'both', specialist1EmployeeId: specA2 }),
    ]);
    expect(foreign.status, JSON.stringify(foreign.body)).toBe(400);
    expect(errorOf(foreign).details?.[0]).toMatchObject({
      field: 'body.rows.0.id',
      code: 'UNKNOWN_ROW',
    });
    // The van's evening slot is free, and another person is not B's that shift.
    await saved(D_TAKEN, A, [
      row({ vehicleId: t03, shift: 'evening', specialist2EmployeeId: specA1 }),
    ]);
    // A's whole-day save names none of B's rows, and deletes none of them: B's day is B's.
    const bAfter = await liveRows(B, D_TAKEN);
    expect(bAfter.map((r) => String(r._id)).sort()).toEqual([bVan, bSeat].sort());
    for (const r of bAfter) expect(r.__v, String(r._id)).toBe(bBefore.get(String(r._id)));
    expect(await auditsOf(bVan, 0)).toEqual([]);
    expect(await auditsOf(bSeat, 0)).toEqual([]);
  });

  it('13 — the whole day: unnamed rows go, blank rows are skipped, every write audited', async () => {
    const first = await saved(D_WHOLE, A, [
      row({ plannedTime: '06:30', specialist1EmployeeId: specA1 }),
      row({ vehicleId: t01, specialist2EmployeeId: specA2 }),
      row(),
    ]);
    expect(first.changedCount).toBe(2);
    expect(first.version).toBe(1);
    const loose = first.vehiclelessRows[0];
    const vanRow = first.vans.find((v) => v.vehicleId === t01)?.main;
    if (loose === undefined || vanRow == null) throw new Error('both rows are saved');
    expect(first.vehiclelessRows).toHaveLength(1);
    expect((await auditsOf(loose.id))[0]).toMatchObject({ action: 'create' });

    const second = await saved(D_WHOLE, A, [kept(vanRow, { plannedTime: '07:15' })]);
    expect(second.changedCount).toBe(2);
    expect(second.version).toBe(2);
    expect(second.vehiclelessRows).toEqual([]);
    expect((await auditsOf(loose.id, 2)).map((a) => a.action).sort()).toEqual(['create', 'delete']);
    const vanAudits = await auditsOf(vanRow.id, 2);
    expect(vanAudits.map((a) => a.action).sort()).toEqual(['create', 'update']);
    expect(vanAudits.find((a) => a.action === 'update')?.changes).toEqual([
      { field: 'plannedTime', old: null, new: '07:15' },
    ]);

    // Unchanged: nothing written; the head still moves — every save does (§8.2).
    const same = await saved(D_WHOLE, A, [kept({ ...vanRow, plannedTime: '07:15' })]);
    expect(same.changedCount).toBe(0);
    expect(same.version).toBe(3);
    expect(await auditsOf(vanRow.id, 3)).toHaveLength(2);

    const unknown = await save(D_WHOLE, A, [row({ id: new Types.ObjectId().toString() })]);
    expect(unknown.status).toBe(400);
    expect(errorOf(unknown).details?.[0]).toMatchObject({
      field: 'body.rows.0.id',
      code: 'UNKNOWN_ROW',
    });
  });

  // The owner, 2026-12-23: «عاوز اجيب ال3 توقيتات عادى» — a van's row takes any of the three shifts.
  it('13b — a van’s row changes its shift under its own id; two saved rows may exchange the van’s two shifts', async () => {
    const first = await saved(D_SLOTS, A, [
      row({ vehicleId: t01, specialist1EmployeeId: specA1 }),
      row({ specialist1EmployeeId: specA2 }),
    ]);
    const day = first.vans.find((v) => v.vehicleId === t01)?.main;
    const loose = first.vehiclelessRows[0];
    if (day == null || loose === undefined) throw new Error('both rows are saved');

    // «مسائي» alone: the same row, and the van has no main row.
    const night = await saved(D_SLOTS, A, [kept(day, { shift: 'evening' }), kept(loose)]);
    expect(night.changedCount).toBe(1);
    expect(night.vans.find((v) => v.vehicleId === t01)).toMatchObject({
      main: null,
      evening: { id: day.id, specialist1EmployeeId: specA1 },
    });
    expect((await auditsOf(day.id, 2)).find((a) => a.action === 'update')?.changes).toEqual([
      { field: 'shift', old: 'morning', new: 'evening' },
    ]);
    // Back to «صباحي ومسائي», then in ONE save it leaves the main slot and a saved row without a van
    // takes it — sent first, as the board draws a main row above its evening row.
    await saved(D_SLOTS, A, [kept(day, { shift: 'both' }), kept(loose)]);
    const beside = await saved(D_SLOTS, A, [
      kept(loose, { vehicleId: t01 }),
      kept(day, { shift: 'evening' }),
    ]);
    expect(beside.vans.find((v) => v.vehicleId === t01)).toMatchObject({
      main: { id: loose.id, specialist1EmployeeId: specA2 },
      evening: { id: day.id, specialist1EmployeeId: specA1 },
    });
    // The two exchange their shifts.
    const swapped = await saved(D_SLOTS, A, [
      kept(day, { vehicleId: t01, shift: 'morning' }),
      kept(loose, { vehicleId: t01, shift: 'evening' }),
    ]);
    expect(swapped.changedCount).toBe(2);
    expect(swapped.vans.find((v) => v.vehicleId === t01)).toMatchObject({
      main: { id: day.id, specialist1EmployeeId: specA1 },
      evening: { id: loose.id, specialist1EmployeeId: specA2 },
    });
    // The evening row alone stays, and a new morning row joins it.
    const again = await saved(D_SLOTS, A, [
      kept(loose, { vehicleId: t01, shift: 'evening' }),
      row({ vehicleId: t01, specialist2EmployeeId: specA1 }),
    ]);
    expect(again.vans.find((v) => v.vehicleId === t01)).toMatchObject({
      main: { specialist2EmployeeId: specA1 },
      evening: { id: loose.id },
    });
    expect(again.vans.find((v) => v.vehicleId === t01)?.main?.id).not.toBe(day.id);
  });

  it('14 — two saves from one version: the second is 409 stale, and writes nothing', async () => {
    const opened = await board(D_STALE, A);
    expect(opened.version).toBe(0);
    const first = await save(D_STALE, A, [row({ plannedTime: '05:00' })], token.org, {
      version: 0,
      filedAs: [A],
    });
    expect(first.status).toBe(200);
    const again = await save(D_STALE, A, [row({ plannedTime: '05:30' })], token.org, {
      version: 0,
      filedAs: [A],
    });
    expect(again.status).toBe(409);
    expect(errorOf(again).code).toBe(ErrorCodes.ATM_CREW_PLAN_STALE);
    const two = [
      save(D_STALE, A, [row({ plannedTime: '06:00' })], token.org, { version: 1, filedAs: [A] }),
      save(D_STALE, A, [row({ plannedTime: '06:30' })], token.org, { version: 1, filedAs: [A] }),
    ];
    const settled = await Promise.all(two);
    expect(settled.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await liveRows(A, D_STALE)).map((r) => r.plannedTime)).toHaveLength(1);
    expect(await headOf(A, D_STALE)).toBe(2);
  });

  it('14b — the board reads its version before its rows: a save between the two never lets that draft undo it', async () => {
    const first = await saved(D_RACE, A, [
      row({ plannedTime: '05:00', specialist1EmployeeId: specA1 }),
    ]);
    const r0 = first.vehiclelessRows[0];
    if (r0 === undefined) throw new Error('the row is saved');
    // Another desk's save of the same board: R0 changed, one row added — its rows, as it saved them.
    let times = 0;
    const otherDesk = async (): Promise<string[]> => {
      times += 1;
      const now = await board(D_RACE, A);
      const res = await saved(D_RACE, A, [
        ...now.vehiclelessRows.map((r) =>
          r.id === r0.id ? kept(r, { specialist1EmployeeId: specA2 }) : kept(r),
        ),
        row({ plannedTime: `0${String(5 + times)}:30` }),
      ]);
      return res.vehiclelessRows.map((r) => r.id).sort();
    };
    const original = atmCrewAssignmentRepository.dayVersion.bind(atmCrewAssignmentRepository);
    const head = vi.spyOn(atmCrewAssignmentRepository, 'dayVersion');
    try {
      // (1) The other desk commits while this board is read, BEFORE its head is: the rows the board
      // answers must be at least as new as its version — never older rows under the newer version.
      let theirs: string[] = [];
      head.mockImplementationOnce(async (branchId: string, date: string) => {
        theirs = await otherDesk();
        return original(branchId, date);
      });
      const read = await board(D_RACE, A);
      expect(read.version).toBe(await headOf(A, D_RACE));
      expect(read.vehiclelessRows.map((r) => r.id).sort()).toEqual(theirs);
      expect(read.vehiclelessRows.find((r) => r.id === r0.id)?.specialist1EmployeeId).toBe(specA2);
      // A's edit of that board keeps the other desk's work.
      const mine = await save(
        D_RACE,
        A,
        [...read.vehiclelessRows.map((r) => kept(r)), row({ plannedTime: '09:00' })],
        token.org,
        { version: read.version, filedAs: read.filedAs },
      );
      expect(mine.status, JSON.stringify(mine.body)).toBe(200);
      const live = (await liveRows(A, D_RACE)).map((r) => String(r._id));
      for (const id of theirs) expect(live).toContain(id);
      expect(
        String((await AtmCrewAssignmentModel.findById(r0.id).lean().exec())?.specialist1EmployeeId),
      ).toBe(specA2);

      // (2) The other desk commits after the head is read, before the board answers: newer rows
      // under the older version — that draft's save is 409, and the other desk's rows stay.
      head.mockImplementationOnce(async (branchId: string, date: string) => {
        const version = await original(branchId, date);
        theirs = await otherDesk();
        return version;
      });
      const older = await board(D_RACE, A);
      expect(older.version).toBeLessThan(await headOf(A, D_RACE));
      const stale = await save(
        D_RACE,
        A,
        older.vehiclelessRows.map((r) => kept(r, { plannedTime: '10:00' })),
        token.org,
        { version: older.version, filedAs: older.filedAs },
      );
      expect(stale.status, JSON.stringify(stale.body)).toBe(409);
      expect(errorOf(stale).code).toBe(ErrorCodes.ATM_CREW_PLAN_STALE);
      expect((await liveRows(A, D_RACE)).map((r) => String(r._id)).sort()).toEqual(theirs);
    } finally {
      head.mockRestore();
    }
  });
});

describe('D7 / D10 / refusals', () => {
  const refused = async (rows: SaveAtmCrewRow[], code: string) => {
    const res = await save(D_PEOPLE, A, rows);
    expect(res.status, JSON.stringify(res.body)).toBe(422);
    expect(errorOf(res).code).toBe(code);
    return errorOf(res).details ?? [];
  };

  it('15 — a leader never newly takes a specialist’s slot; a specialist may lead', async () => {
    await setRole(leaderA, 'leader');
    expect(
      await refused([row({ specialist1EmployeeId: leaderA })], ErrorCodes.ATM_CREW_PERSON_REFUSED),
    ).toEqual([
      { field: 'body.rows.0.specialist1EmployeeId', code: 'WRONG_SLOT', message: leaderA },
    ]);
    const ok = await saved(D_PEOPLE, A, [
      row({ vehicleId: t01, leaderEmployeeId: specA1, specialist2EmployeeId: specA3 }),
    ]);
    const main = ok.vans.find((v) => v.vehicleId === t01)?.main;
    if (main == null) throw new Error('the row is saved');
    // specA3 becomes a leader: his seat in «أخصائي 2» stays, as kept.
    await setRole(specA3, 'leader');
    const kept2 = await saved(D_PEOPLE, A, [kept(main, { plannedTime: '10:00' })]);
    expect(kept2.vans.find((v) => v.vehicleId === t01)?.main?.specialist2EmployeeId).toBe(specA3);
    await setRole(specA3, 'specialist');
  });

  // §21 (RT-7–RT-9) — the owner, 2026-12-08: a reserve sits «خانة القائد بس». Newly placed in a
  // specialist's slot he is refused in his own words (`RESERVE_SLOT`); in «القائد» he is taken; a
  // specialist re-set «احتياطي» while seated in «أخصائي 1» keeps that seat (§10.10), and is refused
  // when moved to «أخصائي 2».
  it('15b — a reserve takes the leader’s slot only; a seat held from before stays', async () => {
    const refusedOn = async (rows: SaveAtmCrewRow[]) => {
      const res = await save(D_RESERVE, A, rows);
      expect(res.status, JSON.stringify(res.body)).toBe(422);
      expect(errorOf(res).code).toBe(ErrorCodes.ATM_CREW_PERSON_REFUSED);
      return errorOf(res).details ?? [];
    };
    await setRole(specA2, 'reserve');
    try {
      expect(await refusedOn([row({ specialist1EmployeeId: specA2 })])).toEqual([
        { field: 'body.rows.0.specialist1EmployeeId', code: 'RESERVE_SLOT', message: specA2 },
      ]);
      expect(
        await refusedOn([
          row({ leaderEmployeeId: specA3 }),
          row({ specialist2EmployeeId: specA2 }),
        ]),
      ).toEqual([
        { field: 'body.rows.1.specialist2EmployeeId', code: 'RESERVE_SLOT', message: specA2 },
      ]);
      // «القائد» takes him; the board answers his role.
      const led = await saved(D_RESERVE, A, [row({ leaderEmployeeId: specA2 })]);
      expect(led.vehiclelessRows.map((r) => r.leaderEmployeeId)).toEqual([specA2]);
      expect(led.people.find((p) => p.employeeId === specA2)).toMatchObject({
        role: 'reserve',
        roleRecorded: true,
      });

      // specA1 seated in «أخصائي 1», then re-set «احتياطي»: kept on a save that keeps him.
      const first = led.vehiclelessRows[0];
      if (first === undefined) throw new Error('the row is saved');
      const seated = await saved(D_RESERVE, A, [
        kept(first),
        row({ shift: 'evening', specialist1EmployeeId: specA1 }),
      ]);
      const seat = seated.vehiclelessRows.find((r) => r.specialist1EmployeeId === specA1);
      const lead = seated.vehiclelessRows.find((r) => r.leaderEmployeeId === specA2);
      if (seat === undefined || lead === undefined) throw new Error('both rows are saved');
      await setRole(specA1, 'reserve');
      const keptSeat = await saved(D_RESERVE, A, [
        kept(lead),
        kept(seat, { plannedTime: '18:00' }),
      ]);
      expect(keptSeat.vehiclelessRows.find((r) => r.id === seat.id)?.specialist1EmployeeId).toBe(
        specA1,
      );
      // Moved to «أخصائي 2»: a new seat, refused.
      expect(
        await refusedOn([
          kept(lead),
          kept(seat, { specialist1EmployeeId: null, specialist2EmployeeId: specA1 }),
        ]),
      ).toEqual([
        { field: 'body.rows.1.specialist2EmployeeId', code: 'RESERVE_SLOT', message: specA1 },
      ]);
      // A leader in a specialist's slot keeps B2's own code.
      await setRole(leaderA, 'leader');
      expect(await refusedOn([row({ specialist1EmployeeId: leaderA })])).toEqual([
        { field: 'body.rows.0.specialist1EmployeeId', code: 'WRONG_SLOT', message: leaderA },
      ]);
    } finally {
      await setRole(specA1, 'specialist');
      await setRole(specA2, 'specialist');
    }
  });

  it('16 — the person newly placed must be of the crew, here, and at work', async () => {
    const nobody = await refused(
      [
        row({ specialist1EmployeeId: specB }),
        row({ shift: 'evening', specialist1EmployeeId: cashA }),
      ],
      ErrorCodes.ATM_CREW_PERSON_REFUSED,
    );
    expect(nobody.map((d) => d.code)).toEqual(['NOT_CREW', 'NOT_CREW']);
    expect(
      (
        await refused([row({ specialist1EmployeeId: exitedA })], ErrorCodes.ATM_CREW_PERSON_REFUSED)
      )[0],
    ).toMatchObject({ code: 'EXITED', message: exitedA });
    expect(
      (
        await refused([row({ specialist1EmployeeId: absentA })], ErrorCodes.ATM_CREW_PERSON_REFUSED)
      )[0],
    ).toMatchObject({ code: 'ABSENT' });
    expect(
      (
        await refused([row({ specialist1EmployeeId: leaveA })], ErrorCodes.ATM_CREW_PERSON_REFUSED)
      )[0],
    ).toMatchObject({ code: 'ON_LEAVE' });
    // Seated before the absence: kept.
    const before = await insertRow({
      branchId: oid(A),
      date: D_PEOPLE,
      shift: 'evening',
      specialist2EmployeeId: oid(absentA),
    });
    const read = await board(D_PEOPLE, A);
    const seat = read.vehiclelessRows.find((r) => r.id === before);
    const main = read.vans.find((v) => v.vehicleId === t01)?.main;
    if (seat === undefined || main == null) throw new Error('both rows are on the board');
    await saved(D_PEOPLE, A, [kept(main), kept(seat, { plannedTime: '18:00' })]);
  });

  it('17 — the van newly placed must be an active ATM van of the branch, out of the workshop', async () => {
    const day = D_VANS;
    const refusedOn = async (vehicleId: string) => {
      const res = await save(day, A, [row({ vehicleId })]);
      expect(res.status, JSON.stringify(res.body)).toBe(422);
      expect(errorOf(res).code).toBe(ErrorCodes.ATM_CREW_VEHICLE_REFUSED);
      return errorOf(res).details?.[0];
    };
    expect(await refusedOn(cit)).toEqual({
      field: 'body.rows.0.vehicleId',
      code: 'NOT_ATM',
      message: 'CIT-T01',
    });
    expect(await refusedOn(t05)).toMatchObject({ code: 'OTHER_BRANCH', message: 'ATM-T05' });
    expect(await refusedOn(t09)).toMatchObject({ code: 'NOT_ACTIVE', message: 'ATM-T09' });
    const unknownCar = new Types.ObjectId().toString();
    expect(await refusedOn(unknownCar)).toMatchObject({ code: 'NOT_ACTIVE', message: unknownCar });
    expect(await refusedOn(t04)).toMatchObject({ code: 'IN_WORKSHOP', message: 'ATM-T04' });
    expect(await refusedOn(t06)).toMatchObject({ code: 'OTHER_BRANCH', message: 'ATM-T06' });
    // On the roster, the workshop does not refuse (the CIT rule).
    const placed = await saved(day, A, [
      row({ vehicleId: t02 }),
      row({ vehicleId: t03, plannedTime: '09:00' }),
    ]);
    expect(vanCodes(placed)).toEqual(['ATM-T01', 'ATM-T02', 'ATM-T03']);

    // A saved van no longer ATM stays on its row on a save that does not move it.
    await FleetVehicleModel.collection.updateOne(
      { _id: oid(t03) },
      { $set: { operationId: oid(cashOp) } },
    );
    const marked = await board(day, A);
    const t03Van = marked.vans.find((v) => v.vehicleId === t03);
    expect(t03Van?.isAtmVan).toBe(false);
    const rows = marked.vans.flatMap((v) => (v.main === null ? [] : [kept(v.main)]));
    const again = await saved(
      day,
      A,
      rows.map((r) => (r.vehicleId === t03 ? { ...r, plannedTime: '09:30' } : r)),
    );
    expect(again.vans.find((v) => v.vehicleId === t03)?.main?.plannedTime).toBe('09:30');
    await FleetVehicleModel.collection.updateOne(
      { _id: oid(t03) },
      { $set: { operationId: oid(atmOp) } },
    );
  });

  it('18 — a sector or type newly chosen must be active; «الاتجاه» by the CIT rule while no line decides', async () => {
    const day = D_CATALOG;
    const first = await saved(day, A, [
      row({ sectorId: sectorArchived, shiftTypeId: typeArchived, plannedTime: '11:00' }),
    ]);
    const loose = first.vehiclelessRows[0];
    if (loose === undefined) throw new Error('the row is saved');
    // Archived since: kept on its row; newly chosen, refused.
    for (const path of [`sectors/${sectorArchived}`, `types/${typeArchived}`]) {
      const res = await call('patch', `/atm/crew-lists/${path}`, adminToken, {
        isActive: false,
        version: 0,
      });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
    }
    await saved(day, A, [kept(loose, { plannedTime: '11:30' })]);
    const newSector = await save(day, A, [kept(loose), row({ sectorId: sectorArchived })]);
    expect(newSector.status).toBe(422);
    expect(errorOf(newSector).code).toBe(ErrorCodes.ATM_CREW_UNKNOWN_SECTOR);
    expect(errorOf(newSector).details?.[0]).toMatchObject({ field: 'body.rows.1.sectorId' });
    const newType = await save(day, A, [kept(loose), row({ shiftTypeId: typeArchived })]);
    expect(newType.status).toBe(422);
    expect(errorOf(newType).code).toBe(ErrorCodes.ATM_CREW_UNKNOWN_SHIFT_TYPE);
    await saved(day, A, [
      kept(loose),
      row({ sectorId: sectorOn, shiftTypeId: typeOn, plannedTime: '12:00' }),
    ]);

    // «الاتجاه»: an area's name in its own spelling; a hand-typed one up to 80; never one naming nothing.
    const area = await saved(day, A, [row({ direction: 'المعادى', plannedTime: '13:00' })]);
    expect(area.vehiclelessRows[0]?.direction).toBe('المعادي');
    const long = await save(day, A, [row({ direction: 'ش'.repeat(81) })]);
    expect(long.status).toBe(400);
    expect(errorOf(long).details).toEqual([
      expect.objectContaining({ field: 'body.rows.0.direction', code: 'TOO_BIG' }),
    ]);
    const blank = await save(day, A, [row({ direction: '---' })]);
    expect(blank.status).toBe(400);
    expect(errorOf(blank).details).toEqual([
      expect.objectContaining({ field: 'body.rows.0.direction', code: 'TOO_SMALL' }),
    ]);
  });

  it('19 — a past day is refused 422 ATM_CREW_DAY_IN_PAST, whatever is sent', async () => {
    const res = await save(PAST, A, [row({ plannedTime: '08:00' })]);
    expect(res.status).toBe(422);
    expect(errorOf(res).code).toBe(ErrorCodes.ATM_CREW_DAY_IN_PAST);
    expect(errorOf(res).details).toEqual([
      { field: 'body.date', code: 'MIN_DATE', message: cairoYmd(new Date()) },
    ]);
    expect(await liveRows(A, PAST)).toEqual([]);
  });
});
