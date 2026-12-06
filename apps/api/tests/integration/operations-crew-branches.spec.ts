// «لوحة التشغيلة» per branch, cash only — docs/12-planning/atm-crew-board.md §7, §12.3 (cases 1–24),
// over real HTTP, real RBAC and a real database.
//
//   · Q-scope «نقل الاموال و ATM كل فرع لوحده»: one branch per board, chosen on the server's terms —
//     «لا تعتمد على إدخال branchId من الـfrontend كحقيقة أمنية»: a branch the browser sends only
//     selects inside the caller's reach (400 `OUT_OF_REACH` outside it, 403 where it reads but does
//     not plan).
//   · C1 «العربيات اللى ظاهره هناك نقل اموال بس والقادة والاخصائيين نقل اموال بس»: cash vans only
//     (Fleet's «التشغيل»: the setting when set, else Fleet's own rule), the branch's people only, and
//     never ATM's — since S8 (§16) by ATM's own list on every install, never an ATM van either
//     (`operations-crew-atm-separation.spec.ts` covers S8 screen by screen).
//   · D2: every row is filed under a branch (the boot back-fill for the rows before), while every
//     reader after the board — the unbranched board and pool, «توزيع المحصنات», the day board, the
//     captain's app, the legs — keeps reading the whole day.
//
// Synthetic data only: invented branches, departments, people, vans and plates. Every day is
// RELATIVE and in the future, one per case group, and this file boots its own database.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import {
  ErrorCodes,
  OperationsSettingKeys,
  SettingKeys,
  platformPermissions,
  type FleetVehicleDto,
  type FleetVehicleTypeDto,
  type OperationsBankBranchDto,
  type OperationsBankDto,
  type OperationsCrewBoardDto,
  type OperationsCrewBranchBoardDto,
  type OperationsCrewBranchDirectoryDto,
  type OperationsCrewContextDto,
  type OperationsCrewDirectoryDto,
  type OperationsCurrencyDto,
  type OperationsMobileDayDto,
  type OperationsSecuredDistributionDto,
  type OperationsShiftTypeDto,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { operationsPermissions } from '../../src/modules/operations/operations.module';
import { fleetPermissions } from '../../src/modules/fleet/fleet.module';
import { hrPermissions } from '../../src/modules/hr/hr.module';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { settingsService } from '../../src/platform/settings';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { OperationsCrewAssignmentModel } from '../../src/modules/operations/crew/crew-assignment.model';
import { OperationsCrewRequirementsModel } from '../../src/modules/operations/crew/crew-requirements.model';
import { migrateCrewRowBranches } from '../../src/modules/operations/operations.migration';
import { operationsDayService } from '../../src/modules/operations/days/day.service';
import { FleetVehicleModel } from '../../src/modules/fleet/vehicles/vehicle.model';
import { fleetVehicleRepository } from '../../src/modules/fleet/vehicles/vehicle.repository';
import { AttendanceDayModel } from '../../src/modules/hr/attendance';
import { LeaveRequestModel } from '../../src/modules/hr/leave-management/leave-requests/leave-request.model';
import { type AuthContext } from '../../src/shared/types';

const PASSWORD = 'Str0ng#Pass!';
let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminId = '';
let adminToken = '';

const shift = (days: number): string => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const at = (date: string) => new Date(`${date}T00:00:00.000Z`);
// One day per case group, so no group meets another's rows.
const D_BOARD = shift(70); // A–B reads: cases 1, 2, 5–8 (no crew row at first)
const D_SAVE = shift(71); // cases 3–5
const D_BACKFILL = shift(72); // case 9
const D_NOTCASH = shift(73); // case 10
const D_LOOSE = shift(74); // case 11
const D_RULES = shift(75); // cases 12–13
const D_TAKEN = shift(76); // case 14
const D_PEOPLE = shift(77); // cases 15–16
const D_UNATTR = shift(78); // case 17
const D_POOL = shift(79); // case 18
const D_DOWN = shift(81); // cases 19–22
const D_MIG = shift(82); // cases 23–24
const COLLECT = shift(80);
const ALL_DAYS = [
  D_BOARD,
  D_SAVE,
  D_BACKFILL,
  D_NOTCASH,
  D_LOOSE,
  D_RULES,
  D_TAKEN,
  D_PEOPLE,
  D_UNATTR,
  D_POOL,
  D_DOWN,
];

// The branches (invented): A and B each have cash, ATM and unclassified vans; C has one ATM van only.
let A = '';
let B = '';
let C = '';
let cashCatalog = '';
let cashDeptA = '';
let cashDeptB = '';
let atmDeptA = '';
let atmDeptB = '';
let jobTitleId = '';
let typeId = '';
let cashOp = ''; // «نقل أموال» — Fleet's rule reads it as cash
let atmOp = ''; // «ماكينات ATM» — Fleet's rule reads it as ATM

let vA1 = ''; // CIT-A01 — A, cash, on the roster
let vA2 = ''; // CIT-A02 — A, cash, off the roster
let vA3 = ''; // CIT-A03 — A, ATM, on the roster
let vA4 = ''; // CIT-A04 — A, no «التشغيل», on the roster
let vA5 = ''; // CIT-A05 — A, cash, off the roster (held by a B row in case 14)
let vB1 = ''; // CIT-B01 — B, cash, on the roster
let vB2 = ''; // CIT-B02 — B, cash, off the roster
let vB3 = ''; // CIT-B03 — B, ATM, on the roster
let vB4 = ''; // CIT-B04 — B, no «التشغيل», off the roster
let vC1 = ''; // CIT-C01 — C, ATM, on the roster

let capA1 = '';
let capA2 = '';
let specA1 = '';
let specA2 = '';
let capB1 = '';
let specB1 = '';
let atmEmpA = ''; // in A's «الصراف الآلي», holding a requirements row
let atmEmpB = ''; // in B's «الصراف الآلي», holding a requirements row
let securedTypeId = '';

/** The personas (§12.3 fixture). */
const token = {
  org: '', // organization-wide planner, placed nowhere, Arabic
  aPlanner: '', // branch planner placed in A
  delegate: '', // department copies of «نقل الأموال» in A and B, by delegation
  deptPlanner: '', // department-scoped planner placed in A, no reach list
  aViewer: '', // branch viewer placed in A, no plan
  ownViewer: '', // own-scoped viewer placed in A
  orgPlacedB: '', // organization-wide reader placed in B (§19: the page opens on his own branch)
};

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-ops-crew-branches-test-${Date.now()}`;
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
const setSetting = (key: string, value: string[]) =>
  settingsService.set(orgCtx(), { key, scope: 'organization', value });

const mkUser = async (
  email: string,
  placement: { branchId?: string; departmentId?: string } = {},
  locale: 'ar' | 'en' = 'en',
): Promise<string> => {
  const { user } = await userService.create(
    {
      email,
      firstName: { ar: 'م', en: 'T' },
      lastName: { ar: 'م', en: 'T' },
      locale,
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
let phone = 63_000_000;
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
          nationalId: `290010101${String(50_000 + nid).padStart(5, '0')}`,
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
/** «متطلبات الطاقم» — a requirements row, which also puts the person on the unconfigured fallback. */
const flag = async (employeeId: string, flags: { isCaptain?: boolean; isSpecialist?: boolean }) => {
  const res = await request(app)
    .put(`/api/v1/operations/crew-board/requirements/${employeeId}`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send(flags);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
};

let plates = 0;
const mkVehicle = async (code: string, branchId: string, operationId: string | null) => {
  plates += 1;
  const res = await request(app)
    .post('/api/v1/fleet/vehicles')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      code,
      typeId,
      plateNumber: `ج ب ${plates}`,
      chassisNumber: `${code}-CH`,
      motorNumber: `${code}-MO`,
      joinedAt: '2024-01-01T00:00:00.000Z',
      licenseExpiresAt: '2027-01-01T00:00:00.000Z',
      branchId,
      ...(operationId === null ? {} : { operationId }),
    });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return data<FleetVehicleDto>(res).id;
};

const get = (path: string, as: string, activeBranch?: string): request.Test => {
  const req = request(app).get(`/api/v1${path}`).set('Authorization', `Bearer ${as}`);
  return activeBranch === undefined ? req : req.set('x-active-branch', activeBranch);
};
const context = async (as: string, activeBranch?: string): Promise<OperationsCrewContextDto> => {
  const res = await get('/operations/crew-board/context', as, activeBranch);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<OperationsCrewContextDto>(res);
};
const branchBoard = async (
  date: string,
  branchId: string,
  as = token.org,
): Promise<OperationsCrewBranchBoardDto> => {
  const res = await get(`/operations/crew-board?date=${date}&branchId=${branchId}`, as);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<OperationsCrewBranchBoardDto>(res);
};
const companyBoard = async (date: string, as = token.org): Promise<OperationsCrewBoardDto> => {
  const res = await get(`/operations/crew-board?date=${date}`, as);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<OperationsCrewBoardDto>(res);
};
const branchPool = async (
  date: string,
  branchId: string,
  as = token.org,
): Promise<OperationsCrewBranchDirectoryDto> => {
  const res = await get(`/operations/crew-board/directory?date=${date}&branchId=${branchId}`, as);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<OperationsCrewBranchDirectoryDto>(res);
};
const plan = (
  date: string,
  branchId: string | undefined,
  body: Record<string, unknown>,
  as = token.org,
): request.Test =>
  request(app)
    .post('/api/v1/operations/crew-board')
    .set('Authorization', `Bearer ${as}`)
    .send({ date, ...(branchId === undefined ? {} : { branchId }), ...body });
const planned = async (
  date: string,
  branchId: string | undefined,
  body: Record<string, unknown>,
  as = token.org,
) => {
  const res = await plan(date, branchId, body, as);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<OperationsCrewBranchBoardDto & { changedCount: number }>(res);
};

const vanRow = <T extends { vehicleId: string }>(dto: { rows: T[] }, vehicleId: string) =>
  dto.rows.find((row) => row.vehicleId === vehicleId);
const stored = (id: string) => OperationsCrewAssignmentModel.findById(id).lean().exec();
const dayIdOf = async (date: string): Promise<Types.ObjectId> =>
  (await operationsDayService.ensureForDate(at(date), adminId))._id;
const oid = (id: string) => new Types.ObjectId(id);

/** The audit entry of one crew row's act — the trail is written after the save's commit. */
const auditOf = async (entityId: string, action: 'create' | 'update') => {
  const deadline = Date.now() + 3000;
  for (;;) {
    const entry = await AuditLogModel.findOne({
      'entityRef.moduleId': 'operations',
      'entityRef.entityType': 'crewAssignment',
      'entityRef.entityId': entityId,
      action,
    })
      .lean()
      .exec();
    if (entry !== null || Date.now() > deadline) return entry;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};
const branchChange = (branchId: string) =>
  expect.arrayContaining([
    expect.objectContaining({ field: 'branchId', old: null, new: branchId }),
  ]);

/** A crew row written straight into the collection — a row saved before this work, or by another desk. */
const insertRow = async (
  date: string,
  row: {
    vehicleId?: string | null;
    branchId?: string | null;
    captains?: string[];
    specialists1?: string[];
    notes?: string | null;
    shiftTypeId?: string | null;
    isDeleted?: boolean;
  },
): Promise<string> => {
  const doc = await OperationsCrewAssignmentModel.create({
    operationsDayId: await dayIdOf(date),
    vehicleId: row.vehicleId == null ? null : oid(row.vehicleId),
    fleetDutyAssignmentId: null,
    branchId: row.branchId == null ? null : oid(row.branchId),
    captainEmployeeIds: (row.captains ?? []).map(oid),
    specialist1EmployeeIds: (row.specialists1 ?? []).map(oid),
    specialist2EmployeeIds: [],
    shiftTypeId: row.shiftTypeId == null ? null : oid(row.shiftTypeId),
    notes: row.notes ?? null,
    isDeleted: row.isDeleted ?? false,
    deletedAt: row.isDeleted === true ? new Date() : null,
  });
  return String(doc._id);
};
/** The field taken off, as a row written before this work holds it. */
const unfile = (ids: string[]) =>
  OperationsCrewAssignmentModel.collection.updateMany(
    { _id: { $in: ids.map(oid) } },
    { $unset: { branchId: '' } },
  );

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();

  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    [...platformPermissions, ...hrPermissions, ...fleetPermissions, ...operationsPermissions].map(
      (p) => p.key,
    ),
  );
  adminId = await mkUser('ops-cb-admin@ecms.local');
  await rbacService.ensureAssignment(adminId, String(superAdmin._id), 'organization');
  await settingsService.set(
    { ...orgCtx(), permissions: { 'setting.edit': 'organization' } },
    { key: SettingKeys.TotpEnforcedForPrivileged, scope: 'organization', value: false },
  );
  adminToken = await login('ops-cb-admin@ecms.local');

  // The branches first: the top bar's header is checked against the active branches, read once.
  A = await post('/platform/branches', { code: '93', name: { ar: 'فرع تجريبي أ', en: 'SYN A' } });
  B = await post('/platform/branches', { code: '94', name: { ar: 'فرع تجريبي ب', en: 'SYN B' } });
  C = await post('/platform/branches', { code: '95', name: { ar: 'فرع تجريبي ج', en: 'SYN C' } });
  cashCatalog = await post('/platform/department-catalog', {
    code: 'CB-CASH',
    name: { ar: 'نقل الأموال', en: 'Cash Transfer' },
  });
  cashDeptA = await post('/platform/departments', {
    code: 'CB-CASH-A',
    branchId: A,
    catalogId: cashCatalog,
  });
  cashDeptB = await post('/platform/departments', {
    code: 'CB-CASH-B',
    branchId: B,
    catalogId: cashCatalog,
  });
  atmDeptA = await post('/platform/departments', {
    code: 'CB-ATM-A',
    name: { ar: 'الصراف الآلي', en: 'ATM' },
    branchId: A,
  });
  atmDeptB = await post('/platform/departments', {
    code: 'CB-ATM-B',
    name: { ar: 'الصراف الآلي', en: 'ATM' },
    branchId: B,
  });
  // A cash-transfer crew title (the owner's «أخصائي نقل أموال», §18): the pool offers no other.
  jobTitleId = await post('/platform/job-titles', {
    code: 'CB-CREW',
    name: { ar: 'أخصائي نقل أموال', en: 'SYN Specialist' },
    jobGrade: 'G1',
  });

  // Fleet: one vehicle type, two «التشغيل» items and the vans.
  const type = await request(app)
    .post('/api/v1/fleet/vehicle-types')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ name: { ar: 'مصفحة تجريبية', en: 'SYN Armored' }, maintenanceIntervalKm: 10_000 });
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
  vA1 = await mkVehicle('CIT-A01', A, cashOp);
  vA2 = await mkVehicle('CIT-A02', A, cashOp);
  vA3 = await mkVehicle('CIT-A03', A, atmOp);
  vA4 = await mkVehicle('CIT-A04', A, null);
  vA5 = await mkVehicle('CIT-A05', A, cashOp);
  vB1 = await mkVehicle('CIT-B01', B, cashOp);
  vB2 = await mkVehicle('CIT-B02', B, cashOp);
  vB3 = await mkVehicle('CIT-B03', B, atmOp);
  vB4 = await mkVehicle('CIT-B04', B, null);
  vC1 = await mkVehicle('CIT-C01', C, atmOp);
  for (const date of ALL_DAYS) {
    const roster = await request(app)
      .post('/api/v1/fleet/roster')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        date,
        rows: [vA1, vA3, vA4, vB1, vB3, vC1].map((vehicleId) => ({ vehicleId, notes: 'cb' })),
      });
    expect(roster.status, JSON.stringify(roster.body)).toBe(200);
  }

  // People: the cash department in A and B, and one ATM employee in each branch's «الصراف الآلي».
  capA1 = await mkEmployee('قائد تجريبي أول', A, cashDeptA);
  capA2 = await mkEmployee('قائد تجريبي ثان', A, cashDeptA);
  specA1 = await mkEmployee('أخصائي تجريبي أول', A, cashDeptA);
  specA2 = await mkEmployee('أخصائي تجريبي ثان', A, cashDeptA);
  capB1 = await mkEmployee('قائد تجريبي بائي', B, cashDeptB);
  specB1 = await mkEmployee('أخصائي تجريبي بائي', B, cashDeptB);
  atmEmpA = await mkEmployee('موظف صراف تجريبي ألفي', A, atmDeptA);
  atmEmpB = await mkEmployee('موظف صراف تجريبي بائي', B, atmDeptB);
  for (const captain of [capA1, capA2, capB1]) await flag(captain, { isCaptain: true });
  for (const specialist of [specA1, specA2, specB1]) {
    await flag(specialist, { isSpecialist: true });
  }
  // «كشف الأطقم» writes nothing for ATM staff since S8 (§16): their rows as if written before, so
  // the unconfigured fallback would list them.
  for (const specialist of [atmEmpA, atmEmpB]) {
    await OperationsCrewRequirementsModel.create({
      employeeId: oid(specialist),
      isSpecialist: true,
    });
  }

  const types = await request(app)
    .get('/api/v1/operations/shift-types?page=1&pageSize=100')
    .set('Authorization', `Bearer ${adminToken}`);
  securedTypeId =
    data<OperationsShiftTypeDto[]>(types).find((type) => type.name === 'محصنة')?.id ?? '';
  expect(securedTypeId).not.toBe('');

  // The personas.
  const planKeys = ['operationsCrew.view', 'operationsCrew.plan'];
  const orgId = await mkUser('ops-cb-org@ecms.local', {}, 'ar');
  await rbacService.ensureAssignment(orgId, await role('CB org planner', planKeys), 'organization');
  token.org = await login('ops-cb-org@ecms.local');
  const orgBId = await mkUser('ops-cb-org-b@ecms.local', { branchId: B });
  await rbacService.ensureAssignment(
    orgBId,
    await role('CB org viewer', ['operationsCrew.view']),
    'organization',
  );
  token.orgPlacedB = await login('ops-cb-org-b@ecms.local');
  const aId = await mkUser('ops-cb-a@ecms.local', { branchId: A, departmentId: cashDeptA });
  await rbacService.ensureAssignment(aId, await role('CB A planner', planKeys), 'branch');
  token.aPlanner = await login('ops-cb-a@ecms.local');
  const delegateId = await mkUser('ops-cb-delegate@ecms.local', {
    branchId: A,
    departmentId: cashDeptA,
  });
  await rbacService.assignRole(
    {
      userId: delegateId,
      roleId: await role('CB delegate', planKeys),
      scope: 'department',
      departmentCatalogId: cashCatalog,
      branchIds: [B],
    },
    adminId,
  );
  token.delegate = await login('ops-cb-delegate@ecms.local');
  const deptId = await mkUser('ops-cb-dept@ecms.local', { branchId: A, departmentId: cashDeptA });
  await rbacService.ensureAssignment(deptId, await role('CB dept planner', planKeys), 'department');
  token.deptPlanner = await login('ops-cb-dept@ecms.local');
  const viewerId = await mkUser('ops-cb-viewer@ecms.local', { branchId: A });
  await rbacService.ensureAssignment(
    viewerId,
    await role('CB A viewer', ['operationsCrew.view']),
    'branch',
  );
  token.aViewer = await login('ops-cb-viewer@ecms.local');
  const ownId = await mkUser('ops-cb-own@ecms.local', { branchId: A });
  await rbacService.ensureAssignment(ownId, await role('CB own', ['operationsCrew.view']), 'own');
  token.ownViewer = await login('ops-cb-own@ecms.local');
}, 300_000);

afterAll(async () => {
  await disconnectMongo();
  await replSet?.stop();
});

describe('A — reach and validation', () => {
  const names = (ctx: OperationsCrewContextDto) =>
    ctx.branches.filter((b) => [A, B, C].includes(b.id)).map((b) => [b.id, b.canPlan]);

  it('1 — GET /context offers the branches each caller reads, with whether he plans there', async () => {
    const org = await context(token.org);
    expect(names(org)).toEqual([
      [A, true],
      [B, true],
      [C, true],
    ]);
    expect(org.branches.find((b) => b.id === A)?.name).toEqual({ ar: 'فرع تجريبي أ', en: 'SYN A' });
    // §19: placed nowhere and no top bar branch — the page opens on the FIRST branch «الفرع» lists
    // (the server's order, by code), never on none.
    expect(org.branches.map((b) => b.id)).toEqual([A, B, C]);
    expect(org.defaultBranchId).toBe(A);
    // The top bar narrows an organization-wide grant to its branch.
    const narrowed = await context(token.org, A);
    expect(narrowed.branches.map((b) => b.id)).toEqual([A]);
    expect(narrowed.defaultBranchId).toBe(A);
    // §19: an organization-wide reader placed in B opens on B — his own branch, not the first;
    // the top bar's branch still comes first.
    const placedB = await context(token.orgPlacedB);
    expect(names(placedB)).toEqual([
      [A, false],
      [B, false],
      [C, false],
    ]);
    expect(placedB.defaultBranchId).toBe(B);
    expect((await context(token.orgPlacedB, C)).defaultBranchId).toBe(C);

    const aPlanner = await context(token.aPlanner);
    expect(aPlanner.branches.map((b) => [b.id, b.canPlan])).toEqual([[A, true]]);
    expect(aPlanner.defaultBranchId).toBe(A);
    const delegate = await context(token.delegate);
    expect(delegate.branches.map((b) => [b.id, b.canPlan])).toEqual([
      [A, true],
      [B, true],
    ]);
    // §19: several branches, no top bar branch — his own HR branch (A).
    expect(delegate.defaultBranchId).toBe(A);
    expect((await context(token.aViewer)).branches.map((b) => [b.id, b.canPlan])).toEqual([
      [A, false],
    ]);
    expect((await context(token.ownViewer)).branches.map((b) => [b.id, b.canPlan])).toEqual([
      [A, false],
    ]);
  });

  it('2 — a branch outside the reader’s reach is refused 400 OUT_OF_REACH, never widened', async () => {
    for (const path of ['/operations/crew-board', '/operations/crew-board/directory']) {
      const res = await get(`${path}?date=${D_BOARD}&branchId=${B}`, token.aPlanner);
      expect(res.status, path).toBe(400);
      expect(errorOf(res).details).toEqual([
        expect.objectContaining({ field: 'query.branchId', code: 'OUT_OF_REACH' }),
      ]);
      const malformed = await get(`${path}?date=${D_BOARD}&branchId=not-an-id`, token.org);
      expect(malformed.status, path).toBe(400);
    }
  });

  it('3 — a save’s branch: filed under the one plannable branch when absent, refused outside reach', async () => {
    const filed = await planned(
      D_SAVE,
      undefined,
      { rows: [{ vehicleId: vA1, captainEmployeeIds: [capA1] }] },
      token.aPlanner,
    );
    expect(filed.branchId).toBe(A);
    const rowId = vanRow(filed, vA1)?.crew?.id as string;
    expect(String((await stored(rowId))?.branchId)).toBe(A);

    // An organization-wide planner plans several branches: he must name one — in his language.
    const several = await plan(D_SAVE, undefined, { rows: [{ vehicleId: vB1 }] }, token.org);
    expect(several.status).toBe(400);
    expect(errorOf(several)).toMatchObject({
      code: ErrorCodes.OPERATIONS_CREW_BRANCH_REQUIRED,
      message: 'حدّث الصفحة واختر الفرع، ثم احفظ مرة أخرى.',
    });
    expect(errorOf(several).details?.[0]).toMatchObject({ field: 'body.branchId' });

    const outside = await plan(D_SAVE, B, { rows: [{ vehicleId: vB1 }] }, token.aPlanner);
    expect(outside.status).toBe(400);
    expect(errorOf(outside).details).toEqual([
      expect.objectContaining({ field: 'body.branchId', code: 'OUT_OF_REACH' }),
    ]);
    expect((await plan(D_SAVE, A, { rows: [{ vehicleId: vA1 }] }, token.aViewer)).status).toBe(403);

    const dept = await planned(
      D_SAVE,
      A,
      { rows: [{ vehicleId: vA1, captainEmployeeIds: [capA1], notes: 'قسم' }] },
      token.deptPlanner,
    );
    expect(vanRow(dept, vA1)?.crew?.notes).toBe('قسم');
    expect((await plan(D_SAVE, B, { rows: [{ vehicleId: vB1 }] }, token.deptPlanner)).status).toBe(
      400,
    );
  });

  it('4 — the A+B delegate plans A and B', async () => {
    const onA = await planned(
      D_SAVE,
      A,
      { rows: [{ vehicleId: vA2, captainEmployeeIds: [capA2] }] },
      token.delegate,
    );
    expect(vanRow(onA, vA2)?.crew?.captainEmployeeIds).toEqual([capA2]);
    const onB = await planned(
      D_SAVE,
      B,
      { rows: [{ vehicleId: vB1, captainEmployeeIds: [capB1] }] },
      token.delegate,
    );
    expect(onB.branchId).toBe(B);
    expect(vanRow(onB, vB1)?.crew?.captainEmployeeIds).toEqual([capB1]);
  });

  it('5 — the unbranched board: the whole company to an organization-wide reader, a branch desk his own (§17); the pool the company’s to both', async () => {
    const org = await companyBoard(D_SAVE, token.org);
    // Every branch and every operation, as before: B's row, and A's and B's ATM roster vans.
    expect(org).not.toHaveProperty('branchId');
    expect(vanRow(org, vB1)?.crew?.captainEmployeeIds).toEqual([capB1]);
    for (const van of [vA3, vB3, vC1]) expect(vanRow(org, van), van).toBeDefined();
    expect(org.rows[0]).not.toHaveProperty('notCash');
    // The owner, 2026-12-02 («يتقسموا بالفرع»; G-4 closed): leaving `branchId` out reads only the
    // desk's own branch — A's rows and A's roster vans, never B's crew.
    const mine = await companyBoard(D_SAVE, token.aPlanner);
    expect(mine).not.toHaveProperty('branchId');
    expect(vanRow(mine, vB1)).toBeUndefined();
    expect(vanRow(mine, vA1)?.crew?.captainEmployeeIds).toEqual([capA1]);
    for (const van of [vA3, vA4]) expect(vanRow(mine, van), van).toBeDefined();
    for (const van of [vB3, vC1]) expect(vanRow(mine, van), van).toBeUndefined();

    const poolOf = async (as: string) => {
      const res = await get(`/operations/crew-board/directory?date=${D_SAVE}`, as);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      return data<OperationsCrewDirectoryDto>(res);
    };
    const pool = await poolOf(token.aPlanner);
    expect(pool).toEqual(await poolOf(token.org));
    expect(pool).not.toHaveProperty('seated');
    const ids = pool.members.map((m) => m.employeeId);
    // The unconfigured fallback: every branch's people, B's included — and never ATM's staff, a
    // requirements row or not (S8, every reader of the pool; code review 2026-12-02).
    for (const person of [capB1, specB1]) expect(ids).toContain(person);
    for (const person of [atmEmpA, atmEmpB]) expect(ids).not.toContain(person);
  });
});

describe('B — the branch board’s content', () => {
  it('6 — only the branch’s cash vans: its roster row, its free cars, its count', async () => {
    const board = await branchBoard(D_BOARD, A);
    expect(board.branchId).toBe(A);
    expect(board.rows.map((row) => [row.vehicleId, row.notCash])).toEqual([[vA1, false]]);
    expect(board.freeVehicles.map((car) => [car.vehicleCode, car.group])).toEqual([
      ['CIT-A01', 'roster'],
      ['CIT-A02', 'cashTransfer'],
      ['CIT-A05', 'cashTransfer'],
    ]);
    expect(board.cash).toEqual({ vehicles: 3 });
    expect(board.vehiclelessRows).toEqual([]);
    expect(board.unattributedRowIds).toEqual([]);
    expect(board.looseNumbers).toEqual({});
    expect(board.looseTotal).toBe(0);
    const text = JSON.stringify(board);
    for (const van of [vA3, vA4, vB1, vB2, vB3, vB4, vC1]) expect(text, van).not.toContain(van);
  });

  it('7 — the setting naming the cash operation answers the same; an empty one reads Fleet’s rule', async () => {
    const byRule = await branchBoard(D_BOARD, A);
    await setSetting(OperationsSettingKeys.CashTransferOperationIds, [cashOp]);
    try {
      expect(await branchBoard(D_BOARD, A)).toEqual(byRule);
      // S8 (§16): Fleet's ATM operation is never cash, even named by the setting — naming it beside
      // the cash item answers the same, and naming it alone leaves A no cash van at all.
      await setSetting(OperationsSettingKeys.CashTransferOperationIds, [cashOp, atmOp]);
      expect(await branchBoard(D_BOARD, A)).toEqual(byRule);
      await setSetting(OperationsSettingKeys.CashTransferOperationIds, [atmOp]);
      const byAtm = await branchBoard(D_BOARD, A);
      expect(byAtm.cash).toEqual({ vehicles: 0 });
      expect(byAtm.rows).toEqual([]);
    } finally {
      await setSetting(OperationsSettingKeys.CashTransferOperationIds, []);
    }
    expect(await branchBoard(D_BOARD, A)).toEqual(byRule);
  });

  it('8 — a branch with only ATM vans has no cash van, no row and no free car', async () => {
    const board = await branchBoard(D_BOARD, C);
    expect(board.cash).toEqual({ vehicles: 0 });
    expect(board.rows).toEqual([]);
    expect(board.freeVehicles).toEqual([]);
  });

  it('9 — after the back-fill each row is on its branch’s board; a row nobody can file, on HQ’s only', async () => {
    const onA = await planned(D_BACKFILL, A, {
      rows: [
        { vehicleId: vA2, captainEmployeeIds: [capA1] },
        { vehicleId: null, notes: 'بلا أحد' },
      ],
    });
    const vanRowId = vanRow(onA, vA2)?.crew?.id as string;
    const nobodyId = onA.vehiclelessRows[0]?.id as string;
    const onB = await planned(D_BACKFILL, B, {
      rows: [{ vehicleId: null, captainEmployeeIds: [capB1] }],
    });
    const bLooseId = onB.vehiclelessRows[0]?.id as string;
    // As rows saved before this work: no field at all, then the boot's back-fill.
    await unfile([vanRowId, nobodyId, bLooseId]);
    await migrateCrewRowBranches();
    expect(String((await stored(vanRowId))?.branchId)).toBe(A);
    expect(String((await stored(bLooseId))?.branchId)).toBe(B);
    expect((await stored(nobodyId))?.branchId).toBeNull();

    const aBoard = await branchBoard(D_BACKFILL, A);
    expect(vanRow(aBoard, vA2)?.crew?.id).toBe(vanRowId);
    expect(aBoard.vehiclelessRows.map((row) => row.id)).toEqual([nobodyId]);
    expect(aBoard.unattributedRowIds).toEqual([nobodyId]);
    const bBoard = await branchBoard(D_BACKFILL, B);
    expect(vanRow(bBoard, vA2)).toBeUndefined();
    expect(bBoard.vehiclelessRows.map((row) => row.id).sort()).toEqual([nobodyId, bLooseId].sort());
    expect(bBoard.unattributedRowIds).toEqual([nobodyId]);
    // A branch desk sees its own rows, never the row with no branch.
    const desk = await branchBoard(D_BACKFILL, A, token.aPlanner);
    expect(vanRow(desk, vA2)?.crew?.id).toBe(vanRowId);
    expect(desk.vehiclelessRows).toEqual([]);
    expect(desk.unattributedRowIds).toEqual([]);
  });

  it('10 — a row already saved on a non-cash van is listed, marked; emptied, it is not', async () => {
    const rowId = await insertRow(D_NOTCASH, { vehicleId: vA4, branchId: A, captains: [capA2] });
    // S8 (§16): one on an ATM van is never listed at all, whatever it holds.
    await insertRow(D_NOTCASH, { vehicleId: vA3, branchId: A, captains: [capA1] });
    const board = await branchBoard(D_NOTCASH, A);
    expect(vanRow(board, vA4)).toMatchObject({ notCash: true, crew: { id: rowId } });
    expect(vanRow(board, vA3)).toBeUndefined();
    // Its own edit saves: the van is not asked again.
    const edited = await planned(D_NOTCASH, A, {
      rows: [{ vehicleId: vA4, captainEmployeeIds: [capA2], direction: 'المعادي' }],
    });
    expect(vanRow(edited, vA4)).toMatchObject({ notCash: true, crew: { direction: 'المعادي' } });
    const emptied = await planned(D_NOTCASH, A, { rows: [{ vehicleId: vA4 }] });
    expect(vanRow(emptied, vA4)).toBeUndefined();
    expect(emptied.freeVehicles.map((car) => car.vehicleId)).not.toContain(vA4);
  });

  it('11 — «بدون سيارة (n)» numbers the whole day, as «توزيع المحصنات» does', async () => {
    const secured = { shiftTypeId: securedTypeId };
    await planned(D_LOOSE, B, {
      rows: [
        { vehicleId: null, captainEmployeeIds: [capB1], ...secured },
        { vehicleId: null, notes: 'ب2', ...secured },
      ],
    });
    const onA = await planned(D_LOOSE, A, {
      rows: [
        { vehicleId: null, captainEmployeeIds: [capA1], ...secured },
        { vehicleId: null, notes: 'أ2', ...secured },
      ],
    });
    const [first, second] = onA.vehiclelessRows.map((row) => row.id);
    expect(onA.looseNumbers).toEqual({ [first as string]: 3, [second as string]: 4 });
    expect(onA.looseTotal).toBe(4);
    const view = await request(app)
      .get(`/api/v1/operations/secured/distribution?date=${D_LOOSE}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(view.status, JSON.stringify(view.body)).toBe(200);
    const crews = data<OperationsSecuredDistributionDto>(view).crews;
    for (const id of [first, second] as string[]) {
      expect(crews.find((crew) => crew.crewAssignmentId === id)?.looseNumber).toBe(
        onA.looseNumbers[id],
      );
    }
  });
});

describe('C — the save’s rules', () => {
  it('12 — A places A’s cash van and A’s people; the row is filed under A, and audited so', async () => {
    const res = await planned(D_RULES, A, {
      rows: [{ vehicleId: vA2, captainEmployeeIds: [capA1], specialist1EmployeeIds: [specA1] }],
    });
    const rowId = vanRow(res, vA2)?.crew?.id as string;
    expect(String((await stored(rowId))?.branchId)).toBe(A);
    expect((await auditOf(rowId, 'create'))?.changes).toEqual(branchChange(A));
  });

  it('13 — a van newly placed must be the branch’s and cash, never ATM; a van Fleet does not know answers as before', async () => {
    const refusal = async (vehicleId: string, code: string, detail: string) => {
      const res = await plan(D_RULES, A, {
        rows: [{ vehicleId, captainEmployeeIds: [capA2] }],
      });
      expect(res.status, JSON.stringify(res.body)).toBe(422);
      expect(errorOf(res)).toMatchObject({
        code,
        details: [
          { field: 'vehicleId', code: detail, message: vehicleId },
          { field: 'rows', code: 'ROW_INDEX', message: '0' },
        ],
      });
    };
    await refusal(vB2, ErrorCodes.OPERATIONS_CREW_VEHICLE_OTHER_BRANCH, 'OTHER_BRANCH');
    await refusal(vB1, ErrorCodes.OPERATIONS_CREW_VEHICLE_OTHER_BRANCH, 'OTHER_BRANCH');
    // S8 (§16): an ATM van answers its own code — first, so B's ATM van too.
    await refusal(vA3, ErrorCodes.OPERATIONS_CREW_VEHICLE_ATM, 'ATM_VEHICLE');
    await refusal(vB3, ErrorCodes.OPERATIONS_CREW_VEHICLE_ATM, 'ATM_VEHICLE');
    await refusal(vA4, ErrorCodes.OPERATIONS_CREW_VEHICLE_NOT_CASH, 'NOT_CASH');
    // An id Fleet holds no car for skips the new check: today's NOT_ACTIVE (re-run R3).
    await refusal(
      new Types.ObjectId().toString(),
      ErrorCodes.OPERATIONS_CREW_VEHICLE_NOT_ACTIVE,
      'NOT_ACTIVE',
    );
    // A row already saved on a non-cash van is edited like any other, and stays marked.
    await insertRow(D_RULES, { vehicleId: vA4, branchId: A, captains: [capA2] });
    const edited = await planned(D_RULES, A, {
      rows: [{ vehicleId: vA4, captainEmployeeIds: [capA2], direction: 'حلوان' }],
    });
    expect(vanRow(edited, vA4)).toMatchObject({ notCash: true, crew: { direction: 'حلوان' } });
  });

  it('14 — another branch’s row is never released, edited nor removed by this branch', async () => {
    const heldId = await insertRow(D_TAKEN, { vehicleId: vA5, branchId: B, notes: 'ب' });
    const blankId = await insertRow(D_TAKEN, { vehicleId: vA1, branchId: B });
    const bLooseId = await insertRow(D_TAKEN, { vehicleId: null, branchId: B, notes: 'ب' });
    for (const [vehicleId, holder] of [
      [vA5, heldId],
      [vA1, blankId],
    ] as const) {
      const res = await plan(D_TAKEN, A, { rows: [{ vehicleId, captainEmployeeIds: [capA1] }] });
      expect(res.status, JSON.stringify(res.body)).toBe(409);
      expect(errorOf(res)).toMatchObject({
        code: ErrorCodes.OPERATIONS_CREW_VEHICLE_TAKEN,
        details: [
          { field: 'vehicleId', code: 'TAKEN', message: vehicleId },
          { field: 'crewAssignmentId', code: 'CREW_ROW', message: holder },
          { field: 'rows', code: 'ROW_INDEX', message: '0' },
        ],
      });
    }
    const edit = await plan(D_TAKEN, A, {
      rows: [{ vehicleId: null, crewAssignmentId: bLooseId, notes: 'أ' }],
    });
    expect(edit.status).toBe(404);
    const removal = await plan(D_TAKEN, A, { rows: [], removeCrewAssignmentIds: [bLooseId] });
    expect(removal.status).toBe(404);
    for (const id of [heldId, blankId, bLooseId]) {
      const row = await stored(id);
      expect(row?.isDeleted, id).toBe(false);
      expect(String(row?.branchId), id).toBe(B);
    }
    expect((await stored(bLooseId))?.notes).toBe('ب');
  });

  it('15 — a person newly placed must be the branch’s and never ATM staff, ticked or not', async () => {
    const refused = async (
      branchId: string,
      vehicleId: string,
      slot: string,
      person: string,
      code: string = ErrorCodes.OPERATIONS_CREW_MEMBER_NOT_OFFERED,
    ) => {
      const res = await plan(D_PEOPLE, branchId, { rows: [{ vehicleId, [slot]: [person] }] });
      expect(res.status, JSON.stringify(res.body)).toBe(422);
      expect(errorOf(res).code).toBe(code);
      return errorOf(res).details;
    };
    expect(await refused(A, vA1, 'captainEmployeeIds', capB1)).toEqual([
      { field: 'employeeId', code: 'OTHER_BRANCH', message: capB1 },
      { field: 'rows', code: 'ROW_INDEX', message: '0' },
    ]);
    // S8 (§16): ATM's staff answer their own code, by ATM's list (here the name rule).
    const atm = ErrorCodes.OPERATIONS_CREW_MEMBER_ATM;
    expect(await refused(A, vA1, 'specialist1EmployeeIds', atmEmpA, atm)).toEqual([
      { field: 'employeeId', code: 'ATM_CREW', message: atmEmpA },
      { field: 'rows', code: 'ROW_INDEX', message: '0' },
    ]);
    expect((await refused(B, vB1, 'specialist1EmployeeIds', atmEmpB, atm))?.[0]?.code).toBe(
      'ATM_CREW',
    );

    // A's «الصراف الآلي» ticked on «إدارات العمليات»: still ATM's — the tick no longer rules (S8).
    await setSetting(OperationsSettingKeys.CrewDepartmentIds, [cashDeptA, atmDeptA]);
    try {
      expect(await refused(A, vA1, 'specialist1EmployeeIds', atmEmpA, atm)).toEqual([
        { field: 'employeeId', code: 'ATM_CREW', message: atmEmpA },
        { field: 'rows', code: 'ROW_INDEX', message: '0' },
      ]);
    } finally {
      await setSetting(OperationsSettingKeys.CrewDepartmentIds, []);
    }

    // Already on the row — the ATM employee, and B's captain, written there before — they stay.
    const rowId = await insertRow(D_PEOPLE, {
      vehicleId: vA1,
      branchId: A,
      captains: [capB1],
      specialists1: [atmEmpA],
    });
    const kept = await planned(D_PEOPLE, A, {
      rows: [
        {
          vehicleId: vA1,
          captainEmployeeIds: [capB1],
          specialist1EmployeeIds: [atmEmpA],
          notes: 'كما هم',
        },
      ],
    });
    expect(vanRow(kept, vA1)?.crew).toMatchObject({
      id: rowId,
      captainEmployeeIds: [capB1],
      specialist1EmployeeIds: [atmEmpA],
      notes: 'كما هم',
    });
  });

  it('16 — Q11, absence, leave and the slot rule answer as before on a branched save', async () => {
    // capB1 holds A's van-1 row (case 15): placed on another A row, Q11 refuses him first.
    const q11 = await plan(D_PEOPLE, A, {
      rows: [{ vehicleId: vA2, captainEmployeeIds: [capB1] }],
    });
    expect(q11.status, JSON.stringify(q11.body)).toBe(409);

    await AttendanceDayModel.create({
      employeeId: oid(capA2),
      workDate: at(D_PEOPLE),
      status: 'absent',
      branchId: oid(A),
      computedAt: new Date(),
    });
    const absent = await plan(D_PEOPLE, A, {
      rows: [{ vehicleId: vA2, captainEmployeeIds: [capA2] }],
    });
    expect(absent.status).toBe(422);
    expect(errorOf(absent).code).toBe(ErrorCodes.OPERATIONS_CREW_MEMBER_ABSENT);
    await LeaveRequestModel.create({
      employeeId: oid(specA2),
      employeeCode: 'CB-LEAVE',
      employeeName: 'أخصائي تجريبي ثان',
      typeId: new Types.ObjectId(),
      typeCode: 'ANNUAL',
      status: 'approved',
      startDate: at(D_PEOPLE),
      endDate: at(D_PEOPLE),
      days: 1,
    });
    const onLeave = await plan(D_PEOPLE, A, {
      rows: [{ vehicleId: vA2, specialist1EmployeeIds: [specA2] }],
    });
    expect(onLeave.status).toBe(422);
    expect(errorOf(onLeave).details?.[0]).toMatchObject({ code: 'ON_LEAVE', message: specA2 });
    const wrongSlot = await plan(D_PEOPLE, A, {
      rows: [{ vehicleId: vA2, captainEmployeeIds: [specA1] }],
    });
    expect(wrongSlot.status).toBe(422);
    expect(errorOf(wrongSlot).code).toBe(ErrorCodes.OPERATIONS_CREW_MEMBER_WRONG_SLOT);
  });

  it('17 — a row with no branch is filed under the board’s by its first real edit; a no-op writes nothing', async () => {
    const edited = await insertRow(D_UNATTR, { vehicleId: null, notes: 'قديم' });
    const untouched = await insertRow(D_UNATTR, { vehicleId: null, notes: 'كما هو' });
    const before = await stored(untouched);
    const res = await planned(D_UNATTR, A, {
      rows: [
        { vehicleId: null, crewAssignmentId: edited, notes: 'معدل' },
        { vehicleId: null, crewAssignmentId: untouched, notes: 'كما هو' },
      ],
    });
    expect(res.changedCount).toBe(1);
    expect(String((await stored(edited))?.branchId)).toBe(A);
    expect((await auditOf(edited, 'update'))?.changes).toEqual(branchChange(A));
    const after = await stored(untouched);
    expect(after?.branchId).toBeNull();
    expect(after?.updatedAt.getTime()).toBe(before?.updatedAt.getTime());
  });

  it('17b — a branch desk never edits, removes nor releases a row with no branch (DC-6)', async () => {
    // Only an organization-wide holder addresses a row with no branch: a branch desk never sees it.
    const looseId = await insertRow(D_UNATTR, { vehicleId: null, notes: 'بلا فرع' });
    const blankId = await insertRow(D_UNATTR, { vehicleId: vA1 });
    const before = await stored(looseId);
    const edit = await plan(
      D_UNATTR,
      A,
      { rows: [{ vehicleId: null, crewAssignmentId: looseId, notes: 'x' }] },
      token.aPlanner,
    );
    expect(edit.status, JSON.stringify(edit.body)).toBe(404);
    const removal = await plan(
      D_UNATTR,
      A,
      { rows: [], removeCrewAssignmentIds: [looseId] },
      token.aPlanner,
    );
    expect(removal.status, JSON.stringify(removal.body)).toBe(404);
    // A's roster van held by a blank row with no branch: taken, never released to A's new row.
    const taken = await plan(
      D_UNATTR,
      A,
      { rows: [{ vehicleId: vA1, captainEmployeeIds: [capA1] }] },
      token.aPlanner,
    );
    expect(taken.status, JSON.stringify(taken.body)).toBe(409);
    expect(errorOf(taken)).toMatchObject({
      code: ErrorCodes.OPERATIONS_CREW_VEHICLE_TAKEN,
      details: [
        { field: 'vehicleId', code: 'TAKEN', message: vA1 },
        { field: 'crewAssignmentId', code: 'CREW_ROW', message: blankId },
        { field: 'rows', code: 'ROW_INDEX', message: '0' },
      ],
    });
    for (const id of [looseId, blankId]) {
      const row = await stored(id);
      expect(row?.isDeleted, id).toBe(false);
      expect(row?.branchId, id).toBeNull();
    }
    const after = await stored(looseId);
    expect(after?.notes).toBe('بلا فرع');
    expect(after?.updatedAt.getTime()).toBe(before?.updatedAt.getTime());
  });

  it('18 — the branch pool: its people only, less anyone on another branch’s row; the seated outsiders named', async () => {
    // specA2 on a B row (written there before); capB1 on an A row.
    await insertRow(D_POOL, { vehicleId: null, branchId: B, specialists1: [specA2] });
    await insertRow(D_POOL, { vehicleId: null, branchId: A, captains: [capB1] });

    await setSetting(OperationsSettingKeys.CrewDepartmentIds, [cashDeptA]);
    try {
      const configured = await branchPool(D_POOL, A);
      expect(configured.branchId).toBe(A);
      expect(configured.rosterIsDerived).toBe(true);
      expect(new Set(configured.members.map((m) => m.employeeId))).toEqual(
        new Set([capA1, capA2, specA1]),
      );
      expect(configured.seated.map((m) => m.employeeId)).toEqual([capB1]);
      expect(configured.seated[0]).toMatchObject({ fullNameAr: 'قائد تجريبي بائي', branchId: B });
    } finally {
      await setSetting(OperationsSettingKeys.CrewDepartmentIds, []);
    }
    const fallback = await branchPool(D_POOL, A);
    expect(fallback.rosterIsDerived).toBe(false);
    expect(new Set(fallback.members.map((m) => m.employeeId))).toEqual(
      new Set([capA1, capA2, specA1]),
    );
    expect(fallback.members.map((m) => m.employeeId)).not.toContain(atmEmpA);
    expect(fallback.seated.map((m) => m.employeeId)).toEqual([capB1]);
    // B's pool: B's people less its captain, who holds an A row today; A's specialist seated on
    // its row is named, not offered.
    const onB = await branchPool(D_POOL, B);
    expect(onB.members.map((m) => m.employeeId)).toEqual([specB1]);
    expect(onB.seated.map((m) => m.employeeId)).toEqual([specA2]);
  });
});

describe('D — every reader after the board still reads the whole day', () => {
  let rowA = '';
  let rowB = '';
  let looseA = '';
  let looseB = '';
  let s1 = '';
  let s2 = '';
  let bank: OperationsBankDto;
  let bankBranch: OperationsBankBranchDto;
  let egp: OperationsCurrencyDto;
  let captainToken = '';

  const book = async (body: Record<string, unknown>) => {
    const res = await request(app)
      .post('/api/v1/operations/shipments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        mainBankId: bank.id,
        originBranchId: bankBranch.id,
        destinationBranchId: bankBranch.id,
        lines: [{ currencyId: egp.id, amount: 1000 }],
        ...body,
      });
    return res;
  };

  beforeAll(async () => {
    const { employeeRepository } =
      await import('../../src/modules/hr/employee-management/employees/employee.repository');
    const secured = { shiftTypeId: securedTypeId };
    looseB = (
      await planned(D_DOWN, B, {
        rows: [
          { vehicleId: vB1, captainEmployeeIds: [capB1], direction: 'الهرم', ...secured },
          { vehicleId: null, notes: 'ب', ...secured },
        ],
      })
    ).vehiclelessRows[0]?.id as string;
    const onA = await planned(D_DOWN, A, {
      rows: [
        { vehicleId: vA1, captainEmployeeIds: [capA1], direction: 'المعادي', ...secured },
        { vehicleId: null, notes: 'أ', ...secured },
      ],
    });
    rowA = vanRow(onA, vA1)?.crew?.id as string;
    looseA = onA.vehiclelessRows[0]?.id as string;
    rowB = vanRow(await branchBoard(D_DOWN, B), vB1)?.crew?.id as string;
    expect([rowA, rowB, looseA, looseB].every((id) => id !== undefined && id !== '')).toBe(true);

    bank = data<OperationsBankDto>(
      await request(app)
        .post('/api/v1/operations/banks')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ code: 31, name: { ar: 'بنك تجريبي', en: 'SYN Bank' }, opsName: 'تجريبي' }),
    );
    bankBranch = data<OperationsBankBranchDto>(
      await request(app)
        .post('/api/v1/operations/bank-branches')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ bankId: bank.id, name: 'فرع تجريبي', code: 'SYN-1', opsAreaName: 'المعادي' }),
    );
    egp = data<OperationsCurrencyDto>(
      await request(app)
        .post('/api/v1/operations/currencies')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ code: 'EGP', name: 'مصري', legacyAliases: ['مصري'] }),
    );
    for (const area of ['المعادي', 'الهرم']) {
      const res = await book({
        shipmentType: 'secured',
        areaName: area,
        collectionDate: COLLECT,
        deliveryDate: D_DOWN,
      });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      if (area === 'المعادي') s1 = data<{ id: string }>(res).id;
      else s2 = data<{ id: string }>(res).id;
    }
    // Into the vault — the desk's pickup ✓, then the vault's ✓ — so the day board shows the
    // delivery leg each will ride (a draft shows its pickup leg).
    for (const id of [s1, s2]) {
      for (const [step, body] of [
        ['pickup', {}],
        ['receive', { receiptNumber: `CB-${id.slice(-6)}`, bagCount: 1 }],
      ] as const) {
        const current = await request(app)
          .get(`/api/v1/operations/shipments/${id}`)
          .set('Authorization', `Bearer ${adminToken}`);
        const res = await request(app)
          .post(`/api/v1/operations/secured/${id}/${step}`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ ...body, version: data<{ version: number }>(current).version });
        expect(res.status, JSON.stringify(res.body)).toBe(200);
      }
    }

    // B's captain signs in to the app as himself.
    const captainRole = await role('CB captain', ['operationsExecution.own']);
    const userId = await mkUser('ops-cb-captain@ecms.local');
    await rbacService.ensureAssignment(userId, captainRole, 'organization');
    const employee = await employeeRepository.getById(capB1);
    await employeeRepository.updateById(capB1, { userId }, { by: null, version: employee.__v });
    captainToken = await login('ops-cb-captain@ecms.local');
  });

  it('19 — «توزيع المحصنات» lists A’s and B’s rows, and places on both', async () => {
    const read = async () => {
      const res = await request(app)
        .get(`/api/v1/operations/secured/distribution?date=${D_DOWN}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      return data<OperationsSecuredDistributionDto>(res);
    };
    const crews = (await read()).crews.map((crew) => crew.crewAssignmentId);
    for (const id of [rowA, rowB, looseA, looseB]) expect(crews).toContain(id);
    const saved = await request(app)
      .post('/api/v1/operations/secured/distribution')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        date: D_DOWN,
        changes: [
          { shipmentId: s1, crewAssignmentId: rowA, captainEmployeeId: capA1, version: null },
          { shipmentId: s2, crewAssignmentId: rowB, captainEmployeeId: capB1, version: null },
        ],
      });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    const after = await read();
    expect(after.shipments.find((s) => s.id === s1)?.placedCrewAssignmentId).toBe(rowA);
    expect(after.shipments.find((s) => s.id === s2)?.placedCrewAssignmentId).toBe(rowB);
  });

  it('20 — the day board’s van cards show both branches’ crews', async () => {
    const res = await request(app)
      .get(`/api/v1/operations/shipments/day-board?date=${D_DOWN}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const crews = data<{
      crews: { crewAssignmentId: string; captains: { employeeId: string }[] }[];
    }>(res).crews;
    expect(
      crews.find((c) => c.crewAssignmentId === rowA)?.captains.map((p) => p.employeeId),
    ).toEqual([capA1]);
    expect(
      crews.find((c) => c.crewAssignmentId === rowB)?.captains.map((p) => p.employeeId),
    ).toEqual([capB1]);
  });

  it('21 — the captain of a B row reads his day in the app as before', async () => {
    const res = await request(app)
      .get(`/api/v1/operations/mobile/my-day?date=${D_DOWN}`)
      .set('Authorization', `Bearer ${captainToken}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const day = data<OperationsMobileDayDto>(res);
    expect(day.isCaptainOnDay).toBe(true);
    expect(day.assignments.map((a) => a.crewAssignmentId)).toEqual([rowB]);
    expect(day.stops.map((stop) => stop.shipmentId)).toEqual([s2]);
  });

  it('22 — the daily pickup takes an A row and a B row; the dialogs’ board lists both, numbered alike', async () => {
    for (const [crewAssignmentId, captainEmployeeId] of [
      [rowA, capA1],
      [rowB, capB1],
    ] as const) {
      const res = await book({
        shipmentType: 'daily',
        collectionDate: D_DOWN,
        pickup: { crewAssignmentId, captainEmployeeId },
      });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
    }
    const company = await companyBoard(D_DOWN);
    expect(vanRow(company, vA1)?.crew?.id).toBe(rowA);
    expect(vanRow(company, vB1)?.crew?.id).toBe(rowB);
    // «تعيين طاقم التسليم» numbers the unbranched rows without a van by their place (index + 1):
    // the numbers each branch board answers.
    const dialogNumber = new Map(company.vehiclelessRows.map((row, index) => [row.id, index + 1]));
    const aBoard = await branchBoard(D_DOWN, A);
    const bBoard = await branchBoard(D_DOWN, B);
    expect(aBoard.looseNumbers[looseA]).toBe(dialogNumber.get(looseA));
    expect(bBoard.looseNumbers[looseB]).toBe(dialogNumber.get(looseB));
    expect(aBoard.looseTotal).toBe(company.vehiclelessRows.length);
  });
});

describe('E — the boot back-fill (`migrateCrewRowBranches`)', () => {
  let retired = ''; // CIT-A06 — A's, out of service since
  let gone = ''; // CIT-A07 — A's, deleted since
  let unplaced = ''; // CIT-A08 — Fleet holds no branch for it
  const rows: Record<string, string> = {};

  beforeAll(async () => {
    retired = await mkVehicle('CIT-A06', A, cashOp);
    gone = await mkVehicle('CIT-A07', A, cashOp);
    unplaced = await mkVehicle('CIT-A08', A, cashOp);
    await FleetVehicleModel.collection.updateOne(
      { _id: oid(retired) },
      { $set: { status: 'outOfService' } },
    );
    await FleetVehicleModel.collection.updateOne(
      { _id: oid(gone) },
      { $set: { isDeleted: true, deletedAt: new Date() } },
    );
    await FleetVehicleModel.collection.updateOne(
      { _id: oid(unplaced) },
      { $set: { branchId: null } },
    );
    rows.retired = await insertRow(D_MIG, { vehicleId: retired, captains: [capB1] });
    rows.gone = await insertRow(D_MIG, { vehicleId: gone });
    rows.unplaced = await insertRow(D_MIG, { vehicleId: unplaced, captains: [capB1] });
    rows.unknownVan = await insertRow(D_MIG, {
      vehicleId: new Types.ObjectId().toString(),
      specialists1: [specA1],
    });
    rows.captains = await insertRow(D_MIG, { vehicleId: null, captains: [capB1, capA1] });
    rows.specialist = await insertRow(D_MIG, { vehicleId: null, specialists1: [specA1] });
    rows.nobody = await insertRow(D_MIG, { vehicleId: null, notes: 'لا أحد' });
    rows.deleted = await insertRow(D_MIG, { vehicleId: vA2, captains: [capB1], isDeleted: true });
    await unfile(Object.values(rows));
  });

  it('23 — the van’s Fleet branch, else the first crew member’s HR branch, else none; deleted rows too', async () => {
    const result = await migrateCrewRowBranches();
    expect(result).toEqual({ rowsFiled: 7, rowsUnattributed: 1 });
    const branchOf = async (id: string) => {
      const row = await stored(id);
      return row?.branchId == null ? row?.branchId : String(row.branchId);
    };
    expect(await branchOf(rows.retired as string)).toBe(A); // an inactive van keeps its branch
    expect(await branchOf(rows.gone as string)).toBe(A); // so does a deleted one
    expect(await branchOf(rows.unplaced as string)).toBe(B); // no Fleet branch: its first member
    expect(await branchOf(rows.unknownVan as string)).toBe(A); // unknown to Fleet: likewise
    expect(await branchOf(rows.captains as string)).toBe(B); // captain 1 before captain 2
    expect(await branchOf(rows.specialist as string)).toBe(A); // no captain: specialist 1
    expect(await branchOf(rows.nobody as string)).toBeNull(); // unattributed
    expect(await branchOf(rows.deleted as string)).toBe(A); // soft-deleted, filled too
  });

  it('24 — a second run writes nothing; a save’s stamp between the read and the write wins', async () => {
    const before = await stored(rows.retired as string);
    expect(await migrateCrewRowBranches()).toEqual({ rowsFiled: 0, rowsUnattributed: 0 });
    const after = await stored(rows.retired as string);
    expect(after?.updatedAt.getTime()).toBe(before?.updatedAt.getTime());
    // An unattributed row is never read again.
    expect((await stored(rows.nobody as string))?.branchId).toBeNull();

    // A row the back-fill reads while a save stamps it: the save's branch stays.
    const raced = await insertRow(D_MIG, { vehicleId: vA2 });
    await unfile([raced]);
    const original = fleetVehicleRepository.findByIdsSystem.bind(fleetVehicleRepository);
    const spy = vi
      .spyOn(fleetVehicleRepository, 'findByIdsSystem')
      .mockImplementationOnce(async (ids) => {
        await OperationsCrewAssignmentModel.collection.updateOne(
          { _id: oid(raced) },
          { $set: { branchId: oid(B) } },
        );
        return original(ids);
      });
    try {
      expect(await migrateCrewRowBranches()).toEqual({ rowsFiled: 0, rowsUnattributed: 0 });
    } finally {
      spy.mockRestore();
    }
    expect(String((await stored(raced))?.branchId)).toBe(B);
  });
});
