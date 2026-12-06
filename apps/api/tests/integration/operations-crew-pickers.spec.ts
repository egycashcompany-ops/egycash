// The three cash-transfer screens that pick a crew, per branch — docs/12-planning/atm-crew-board.md
// §17, over real HTTP, real RBAC and a real database.
//
// The owner, 2026-12-02, asked «تلات شاشات في نقل الأموال بتختار من الطواقم («تعيين طاقم التسليم»،
// شاشة الشحنة، «توزيع المحصنات»). النهارده أي حد معاه صلاحية الطواقم بيشوف فيهم طواقم كل الفروع.
// تحبهم يتقسموا بالفرع زي اللوحة؟», answered «يتقسموا بالفرع في نفس الشغل ده»:
//
//   · each screen reads ONE branch's crews and people — the branched board and pool, the branch
//     checked on the server (400 `OUT_OF_REACH`), as «لوحة التشغيلة» reads them;
//   · each save that takes a crew row from them, or a captain on one — the delivery leg's two doors
//     («تعيين طاقم التسليم», «توزيع المحصنات») and the shipment form's pickup — refuses a row whose
//     stored branch is outside the caller's crew reach (422 `OPERATIONS_CREW_ROW_OUT_OF_REACH`); the
//     captain is one of the row's, so the row is his check; a row with no branch, only an
//     organization-wide holder takes; «لا تعتمد على إدخال branchId من الـfrontend كحقيقة أمنية»;
//   · the board read that names no branch answers an organization-wide holder as before, and anyone
//     else only his branches' rows (G-4 closed); the pool and «حضور الطاقم» without a branch answer
//     as before (the owner was asked about the three screens only).
//
// Synthetic data only: invented branches, departments, people, vans, banks and plates. Every day is
// RELATIVE and in the future, and this file boots its own database.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import {
  ErrorCodes,
  SettingKeys,
  platformPermissions,
  type FleetVehicleDto,
  type FleetVehicleTypeDto,
  type OperationsBankBranchDto,
  type OperationsBankDto,
  type OperationsCrewAttendanceDayDto,
  type OperationsCrewBoardDto,
  type OperationsCrewBranchBoardDto,
  type OperationsCrewBranchDirectoryDto,
  type OperationsCrewContextDto,
  type OperationsCrewDirectoryDto,
  type OperationsCurrencyDto,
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
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { OperationsCrewAssignmentModel } from '../../src/modules/operations/crew/crew-assignment.model';
import { OperationsShipmentModel } from '../../src/modules/operations/shipments/shipment.model';
import { FleetDutyAssignmentModel } from '../../src/modules/fleet/roster/duty-assignment.model';
import { operationsDayService } from '../../src/modules/operations/days/day.service';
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
const DAY = shift(90); // the crews every case reads and saves onto
const COLLECT = shift(89); // the secured shipments' collection day

let A = '';
let B = '';
let cashCatalog = '';
let cashDeptA = '';
let cashDeptB = '';
let jobTitleId = '';
let typeId = '';
let cashOp = '';
let securedTypeId = '';

let vA1 = ''; // PK-A01 — A, cash, on the roster, crewed by A
let vA2 = ''; // PK-A02 — A, cash, on the roster, no crew
let vA3 = ''; // PK-A03 — A, cash, off the roster: the A row whose captain HR places in B
let vB1 = ''; // PK-B01 — B, cash, on the roster, crewed by B
let vB2 = ''; // PK-B02 — B, cash, on the roster, no crew

let capA1 = '';
let capA2 = '';
let capB1 = '';
let capB2 = '';
let capA3 = ''; // A's — captain of the row filed under no branch
let capB3 = ''; // B's — captain of an A row, kept from before
let capB4 = ''; // B's — rowB's second captain
let drvB2 = ''; // B's — the driver Fleet's roster puts on PK-B02 (no crew row holds it)

let rowA = ''; // A's van row, «محصنة», captain capA1
let rowB = ''; // B's van row, «محصنة», captain capB1
let looseA = ''; // A's row without a van, «محصنة», captain capA2
let looseB = ''; // B's row without a van, «محصنة», captain capB2
let rowNone = ''; // a van-less «محصنة» row filed under no branch, captain capA3
let rowMixed = ''; // an A row (van A3) whose captain capB3 HR places in B — kept from before

/** The personas (§17). */
const token = {
  org: '', // operationsCrew.view at organization, placed nowhere
  aDesk: '', // operationsCrew.view at branch, placed in A
  delegate: '', // department copies of «نقل الأموال» in A and B, by delegation
  noCrew: '', // the shipment and vault grants only — no crew grant at all (G-25)
  aNoVault: '', // operationsCrew.view at branch, placed in A, the shipment grants — no vault grant
};

// The secured shipments the saves place (each `describe` below books its own).
let s1 = '';
let s2 = '';
let s3 = '';
let d1 = '';
let d2 = '';

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-ops-crew-pickers-test-${Date.now()}`;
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
          nationalId: `290010102${String(60_000 + nid).padStart(5, '0')}`,
          nationality: 'Egyptian',
        },
        contact: { primaryPhone: `012${String(phone).padStart(8, '0')}` },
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
const flagCaptain = async (employeeId: string) => {
  const res = await request(app)
    .put(`/api/v1/operations/crew-board/requirements/${employeeId}`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ isCaptain: true });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
};

let plates = 0;
const mkVehicle = async (code: string, branchId: string) => {
  plates += 1;
  const res = await request(app)
    .post('/api/v1/fleet/vehicles')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      code,
      typeId,
      plateNumber: `ق ط ${plates}`,
      chassisNumber: `${code}-CH`,
      motorNumber: `${code}-MO`,
      joinedAt: '2024-01-01T00:00:00.000Z',
      licenseExpiresAt: '2027-01-01T00:00:00.000Z',
      branchId,
      operationId: cashOp,
    });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return data<FleetVehicleDto>(res).id;
};

const get = (path: string, as: string, activeBranch?: string): request.Test => {
  const req = request(app).get(`/api/v1${path}`).set('Authorization', `Bearer ${as}`);
  return activeBranch === undefined ? req : req.set('x-active-branch', activeBranch);
};
const ok = async <T>(res: request.Test | Promise<request.Response>): Promise<T> => {
  const answered = await res;
  expect(answered.status, JSON.stringify(answered.body)).toBe(200);
  return data<T>(answered);
};
const oid = (id: string) => new Types.ObjectId(id);
const dayIdOf = async (date: string): Promise<Types.ObjectId> =>
  (await operationsDayService.ensureForDate(at(date), adminId))._id;

/** A crew row written straight into the collection — saved before this work, or by another desk. */
const insertRow = async (row: {
  vehicleId: string | null;
  branchId: string | null;
  captains: string[];
}): Promise<string> => {
  const doc = await OperationsCrewAssignmentModel.create({
    operationsDayId: await dayIdOf(DAY),
    vehicleId: row.vehicleId === null ? null : oid(row.vehicleId),
    fleetDutyAssignmentId: null,
    branchId: row.branchId === null ? null : oid(row.branchId),
    captainEmployeeIds: row.captains.map(oid),
    specialist1EmployeeIds: [],
    specialist2EmployeeIds: [],
    shiftTypeId: oid(securedTypeId),
    notes: null,
  });
  return String(doc._id);
};

// ── The shipments ───────────────────────────────────────────────────────────────────────────────
let bank: OperationsBankDto;
let bankBranch: OperationsBankBranchDto;
let egp: OperationsCurrencyDto;

const book = (body: Record<string, unknown>, as = adminToken): request.Test =>
  request(app)
    .post('/api/v1/operations/shipments')
    .set('Authorization', `Bearer ${as}`)
    .send({
      mainBankId: bank.id,
      originBranchId: bankBranch.id,
      destinationBranchId: bankBranch.id,
      lines: [{ currencyId: egp.id, amount: 1000 }],
      ...body,
    });

/** A secured shipment due on DAY, taken into the vault (the pickup ✓, then the vault's ✓). */
const inVault = async (areaName: string): Promise<string> => {
  const res = await book({
    shipmentType: 'secured',
    areaName,
    collectionDate: COLLECT,
    deliveryDate: DAY,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  const id = data<{ id: string }>(res).id;
  for (const [step, body] of [
    ['pickup', {}],
    ['receive', { receiptNumber: `PK-${id.slice(-6)}`, bagCount: 1 }],
  ] as const) {
    const current = await request(app)
      .get(`/api/v1/operations/shipments/${id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    const moved = await request(app)
      .post(`/api/v1/operations/secured/${id}/${step}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ ...body, version: data<{ version: number }>(current).version });
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
  }
  return id;
};

const distribution = (as = adminToken) =>
  ok<OperationsSecuredDistributionDto>(get(`/operations/secured/distribution?date=${DAY}`, as));
const legVersion = async (shipmentId: string): Promise<number | null> =>
  (await distribution()).shipments.find((row) => row.id === shipmentId)?.deliveryLegVersion ?? null;

const assign = async (
  shipmentId: string,
  crewAssignmentId: string,
  captainEmployeeId: string,
  as: string,
  activeBranch?: string,
): Promise<request.Response> => {
  const req = request(app)
    .post(`/api/v1/operations/secured/${shipmentId}/assign-delivery`)
    .set('Authorization', `Bearer ${as}`);
  return (activeBranch === undefined ? req : req.set('x-active-branch', activeBranch)).send({
    crewAssignmentId,
    captainEmployeeId,
    version: (await legVersion(shipmentId)) ?? 0,
  });
};

const distribute = async (
  change: { shipmentId: string; crewAssignmentId: string | null; captainEmployeeId: string | null },
  as: string,
): Promise<request.Response> =>
  request(app)
    .post('/api/v1/operations/secured/distribution')
    .set('Authorization', `Bearer ${as}`)
    .send({ date: DAY, changes: [{ ...change, version: await legVersion(change.shipmentId) }] });

/** The refusal of a row or a captain out of reach, with what it names. */
const expectOutOfReach = (
  res: request.Response,
  code: 'OPERATIONS_CREW_ROW_OUT_OF_REACH',
  detail: { field: string; code: 'OTHER_BRANCH' | 'NO_BRANCH'; message: string },
  shipmentId?: string,
): void => {
  expect(res.status, JSON.stringify(res.body)).toBe(422);
  expect(errorOf(res).code).toBe(ErrorCodes[code]);
  expect(errorOf(res).details).toEqual([
    ...(shipmentId === undefined
      ? []
      : [{ field: 'shipmentId', code: 'SHIPMENT', message: shipmentId }]),
    detail,
  ]);
};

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
  adminId = await mkUser('ops-pk-admin@ecms.local');
  await rbacService.ensureAssignment(adminId, String(superAdmin._id), 'organization');
  await settingsService.set(orgCtx(), {
    key: SettingKeys.TotpEnforcedForPrivileged,
    scope: 'organization',
    value: false,
  });
  adminToken = await login('ops-pk-admin@ecms.local');

  A = await post('/platform/branches', { code: '83', name: { ar: 'فرع اختبار أ', en: 'PK A' } });
  B = await post('/platform/branches', { code: '84', name: { ar: 'فرع اختبار ب', en: 'PK B' } });
  cashCatalog = await post('/platform/department-catalog', {
    code: 'PK-CASH',
    name: { ar: 'نقل الأموال', en: 'Cash Transfer' },
  });
  cashDeptA = await post('/platform/departments', {
    code: 'PK-CASH-A',
    branchId: A,
    catalogId: cashCatalog,
  });
  cashDeptB = await post('/platform/departments', {
    code: 'PK-CASH-B',
    branchId: B,
    catalogId: cashCatalog,
  });
  // A cash-transfer crew title (the owner's «قائد طاقم», §18): the pool offers no other.
  jobTitleId = await post('/platform/job-titles', {
    code: 'PK-CREW',
    name: { ar: 'قائد طاقم', en: 'PK Captain' },
    jobGrade: 'G1',
  });

  const type = await request(app)
    .post('/api/v1/fleet/vehicle-types')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ name: { ar: 'مصفحة اختبارية', en: 'PK Armored' }, maintenanceIntervalKm: 10_000 });
  expect(type.status).toBe(201);
  typeId = data<FleetVehicleTypeDto>(type).id;
  cashOp = await post('/fleet/catalog-items', {
    kind: 'operation',
    name: { ar: 'نقل أموال', en: 'Cash transfer' },
  });
  vA1 = await mkVehicle('PK-A01', A);
  vA2 = await mkVehicle('PK-A02', A);
  vA3 = await mkVehicle('PK-A03', A);
  vB1 = await mkVehicle('PK-B01', B);
  vB2 = await mkVehicle('PK-B02', B);
  const roster = await request(app)
    .post('/api/v1/fleet/roster')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      date: DAY,
      rows: [vA1, vA2, vB1, vB2].map((vehicleId) => ({ vehicleId, notes: 'pk' })),
    });
  expect(roster.status, JSON.stringify(roster.body)).toBe(200);

  capA1 = await mkEmployee('قائد اختباري ألفي', A, cashDeptA);
  capA2 = await mkEmployee('قائد اختباري ألفي ثان', A, cashDeptA);
  capB1 = await mkEmployee('قائد اختباري بائي', B, cashDeptB);
  capB2 = await mkEmployee('قائد اختباري بائي ثان', B, cashDeptB);
  capA3 = await mkEmployee('قائد اختباري ألفي ثالث', A, cashDeptA);
  capB3 = await mkEmployee('قائد اختباري بائي ثالث', B, cashDeptB);
  capB4 = await mkEmployee('قائد اختباري بائي رابع', B, cashDeptB);
  for (const captain of [capA1, capA2, capA3, capB1, capB2, capB3, capB4]) {
    await flagCaptain(captain);
  }
  // B's roster van with no crew row carries a driver (written straight onto Fleet's row: the
  // roster's own save asks Fleet's driver registry, which this file does not build).
  drvB2 = await mkEmployee('سائق اختباري بائي', B, cashDeptB);
  const onRoster = await FleetDutyAssignmentModel.updateOne(
    { vehicleId: oid(vB2), date: at(DAY) },
    { $set: { driver1EmployeeId: oid(drvB2) } },
  );
  expect(onRoster.modifiedCount).toBe(1);

  const types = await request(app)
    .get('/api/v1/operations/shift-types?page=1&pageSize=100')
    .set('Authorization', `Bearer ${adminToken}`);
  securedTypeId =
    data<OperationsShiftTypeDto[]>(types).find((one) => one.name === 'محصنة')?.id ?? '';
  expect(securedTypeId).not.toBe('');

  // The day's crews, each branch's planned on its own board; then two rows saved before this work.
  const planOn = async (branchId: string, rows: Record<string, unknown>[]) =>
    ok<OperationsCrewBranchBoardDto>(
      request(app)
        .post('/api/v1/operations/crew-board')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ date: DAY, branchId, rows }),
    );
  const secured = { shiftTypeId: securedTypeId };
  const onA = await planOn(A, [
    { vehicleId: vA1, captainEmployeeIds: [capA1], direction: 'المعادي', ...secured },
    { vehicleId: null, captainEmployeeIds: [capA2], notes: 'أ', ...secured },
  ]);
  rowA = onA.rows.find((row) => row.vehicleId === vA1)?.crew?.id ?? '';
  looseA = onA.vehiclelessRows[0]?.id ?? '';
  const onB = await planOn(B, [
    { vehicleId: vB1, captainEmployeeIds: [capB1, capB4], direction: 'الهرم', ...secured },
    { vehicleId: null, captainEmployeeIds: [capB2], notes: 'ب', ...secured },
  ]);
  rowB = onB.rows.find((row) => row.vehicleId === vB1)?.crew?.id ?? '';
  looseB = onB.vehiclelessRows[0]?.id ?? '';
  rowNone = await insertRow({ vehicleId: null, branchId: null, captains: [capA3] });
  rowMixed = await insertRow({ vehicleId: vA3, branchId: A, captains: [capB3] });
  expect([rowA, rowB, looseA, looseB].every((id) => id !== '')).toBe(true);

  bank = data<OperationsBankDto>(
    await request(app)
      .post('/api/v1/operations/banks')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 41, name: { ar: 'بنك اختباري', en: 'PK Bank' }, opsName: 'اختباري' }),
  );
  bankBranch = data<OperationsBankBranchDto>(
    await request(app)
      .post('/api/v1/operations/bank-branches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ bankId: bank.id, name: 'فرع اختباري', code: 'PK-1', opsAreaName: 'المعادي' }),
  );
  egp = data<OperationsCurrencyDto>(
    await request(app)
      .post('/api/v1/operations/currencies')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'EGP', name: 'مصري', legacyAliases: ['مصري'] }),
  );

  // The personas: the crew grant at their scope, and the shipment and vault grants beside it.
  const crewKeys = ['operationsCrew.view', 'operationsCrew.plan'];
  const desk = await role('PK desk', [
    'operationsShipment.view',
    'operationsShipment.create',
    'operationsShipment.edit',
    'operationsVault.view',
    'attendance.view',
  ]);
  const orgId = await mkUser('ops-pk-org@ecms.local');
  await rbacService.ensureAssignment(orgId, await role('PK org crew', crewKeys), 'organization');
  await rbacService.ensureAssignment(orgId, desk, 'organization');
  token.org = await login('ops-pk-org@ecms.local');
  const aId = await mkUser('ops-pk-a@ecms.local', { branchId: A, departmentId: cashDeptA });
  await rbacService.ensureAssignment(aId, await role('PK A crew', crewKeys), 'branch');
  await rbacService.ensureAssignment(aId, desk, 'organization');
  token.aDesk = await login('ops-pk-a@ecms.local');
  const delegateId = await mkUser('ops-pk-delegate@ecms.local', {
    branchId: A,
    departmentId: cashDeptA,
  });
  await rbacService.assignRole(
    {
      userId: delegateId,
      roleId: await role('PK delegate crew', crewKeys),
      scope: 'department',
      departmentCatalogId: cashCatalog,
      branchIds: [B],
    },
    adminId,
  );
  await rbacService.ensureAssignment(delegateId, desk, 'organization');
  token.delegate = await login('ops-pk-delegate@ecms.local');
  const noCrewId = await mkUser('ops-pk-nocrew@ecms.local', { branchId: A });
  await rbacService.ensureAssignment(noCrewId, desk, 'organization');
  token.noCrew = await login('ops-pk-nocrew@ecms.local');
  const aNoVaultId = await mkUser('ops-pk-a-novault@ecms.local', {
    branchId: A,
    departmentId: cashDeptA,
  });
  await rbacService.ensureAssignment(aNoVaultId, await role('PK A crew only', crewKeys), 'branch');
  await rbacService.ensureAssignment(
    aNoVaultId,
    await role('PK desk no vault', [
      'operationsShipment.view',
      'operationsShipment.create',
      'operationsShipment.edit',
    ]),
    'organization',
  );
  token.aNoVault = await login('ops-pk-a-novault@ecms.local');
}, 300_000);

afterAll(async () => {
  await disconnectMongo();
  await replSet?.stop();
});

const crewIdsOf = (board: OperationsCrewBoardDto): string[] => [
  ...board.rows.flatMap((row) => (row.crew === null ? [] : [row.crew.id])),
  ...board.vehiclelessRows.map((row) => row.id),
];

describe('the screens’ reads — one branch’s crews and people, checked on the server', () => {
  it('0 — the screens open on a branch at once (§19): the context’s default for a caller of several branches', async () => {
    const context = (as: string, activeBranch?: string) =>
      ok<OperationsCrewContextDto>(get('/operations/crew-board/context', as, activeBranch));
    // The A+B delegate, placed in A, no top bar branch: his own branch, A — and its crews read at once.
    const delegate = await context(token.delegate);
    expect(delegate.branches.map((b) => b.id)).toEqual([A, B]);
    expect(delegate.defaultBranchId).toBe(A);
    const opened = await ok<OperationsCrewBranchBoardDto>(
      get(
        `/operations/crew-board?date=${DAY}&branchId=${delegate.defaultBranchId}`,
        token.delegate,
      ),
    );
    expect(crewIdsOf(opened).sort()).toEqual([rowA, looseA, rowMixed].sort());
    // The top bar's branch, when offered, comes first.
    expect((await context(token.delegate, B)).defaultBranchId).toBe(B);
    // Organization-wide and placed nowhere: the first branch «الفرع» lists (by code), never none.
    const org = await context(token.org);
    expect(org.branches.map((b) => b.id)).toEqual([A, B]);
    expect(org.defaultBranchId).toBe(A);
  });

  it('1 — a branch desk reads its own branch’s board and pool; another branch is 400 OUT_OF_REACH', async () => {
    const board = await ok<OperationsCrewBranchBoardDto>(
      get(`/operations/crew-board?date=${DAY}&branchId=${A}`, token.aDesk),
    );
    expect(crewIdsOf(board).sort()).toEqual([rowA, looseA, rowMixed].sort());
    const pool = await ok<OperationsCrewBranchDirectoryDto>(
      get(`/operations/crew-board/directory?date=${DAY}&branchId=${A}`, token.aDesk),
    );
    expect(pool.members.map((m) => m.employeeId)).toEqual(expect.arrayContaining([capA1, capA2]));
    expect(pool.members.map((m) => m.employeeId)).not.toContain(capB1);
    // capB3 captains an A row kept from before: named on the board, never offered.
    expect(pool.seated.map((m) => m.employeeId)).toContain(capB3);
    for (const path of ['/operations/crew-board', '/operations/crew-board/directory']) {
      const res = await get(`${path}?date=${DAY}&branchId=${B}`, token.aDesk);
      expect(res.status, path).toBe(400);
      expect(errorOf(res).details).toEqual([
        expect.objectContaining({ field: 'query.branchId', code: 'OUT_OF_REACH' }),
      ]);
    }
  });

  it('2 — the A+B delegate reads both branches; the organization-wide holder sees the row with no branch', async () => {
    const onB = await ok<OperationsCrewBranchBoardDto>(
      get(`/operations/crew-board?date=${DAY}&branchId=${B}`, token.delegate),
    );
    expect(crewIdsOf(onB).sort()).toEqual([rowB, looseB].sort());
    const orgOnA = await ok<OperationsCrewBranchBoardDto>(
      get(`/operations/crew-board?date=${DAY}&branchId=${A}`, token.org),
    );
    expect(crewIdsOf(orgOnA)).toContain(rowNone);
    expect(orgOnA.unattributedRowIds).toContain(rowNone);
  });

  it('3 — «توزيع المحصنات»’s read without a branch still lists every branch’s vans to a reader of the vault (the handover reads it)', async () => {
    const crews = (await distribution(token.aDesk)).crews;
    for (const id of [rowA, rowB, looseA, looseB, rowNone, rowMixed]) {
      expect(crews.map((crew) => crew.crewAssignmentId)).toContain(id);
    }
    expect(crews.some((crew) => crew.otherBranch === true)).toBe(false);
  });

  it('3b — «توزيع المحصنات»’s read for a branch answers that branch’s vans only, the reach checked on the server', async () => {
    const onA = await ok<OperationsSecuredDistributionDto>(
      get(`/operations/secured/distribution?date=${DAY}&branchId=${A}`, token.aDesk),
    );
    expect(onA.crews.map((crew) => crew.crewAssignmentId).sort()).toEqual(
      [rowA, looseA, rowMixed].sort(),
    );
    expect(onA.crews.some((crew) => crew.otherBranch === true)).toBe(false);
    const onB = await get(
      `/operations/secured/distribution?date=${DAY}&branchId=${B}`,
      token.aDesk,
    );
    expect(onB.status).toBe(400);
    expect(errorOf(onB).details).toEqual([
      expect.objectContaining({ field: 'query.branchId', code: 'OUT_OF_REACH' }),
    ]);
    // A reader without the crew grant names no branch (G-25): refused, never widened.
    const noCrew = await get(
      `/operations/secured/distribution?date=${DAY}&branchId=${A}`,
      token.noCrew,
    );
    expect(noCrew.status).toBe(400);
    // Leaving the branch out cannot widen it: a crew desk who does not read the vault gets his own
    // branches' vans, never a row filed under none.
    const unbranched = await distribution(token.aNoVault);
    expect(unbranched.crews.map((crew) => crew.crewAssignmentId).sort()).toEqual(
      [rowA, looseA, rowMixed].sort(),
    );
    // The organization-wide holder on A sees the row filed under no branch, as on the board.
    const orgOnA = await ok<OperationsSecuredDistributionDto>(
      get(`/operations/secured/distribution?date=${DAY}&branchId=${A}`, token.org),
    );
    expect(orgOnA.crews.map((crew) => crew.crewAssignmentId)).toContain(rowNone);
    expect(orgOnA.crews.map((crew) => crew.crewAssignmentId)).not.toContain(rowB);
  });
});

describe('«تعيين طاقم التسليم» — the delivery leg’s save checks the row it newly takes', () => {
  beforeAll(async () => {
    s1 = await inVault('المعادي');
    s2 = await inVault('الهرم');
    s3 = await inVault('الدقي');
  });

  it('4 — a branch desk assigns its own branch’s crew', async () => {
    const res = await assign(s1, rowA, capA1, token.aDesk);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  });

  it('5 — another branch’s crew is refused, the row named; nothing written', async () => {
    const res = await assign(s2, rowB, capB1, token.aDesk);
    expectOutOfReach(
      res,
      'OPERATIONS_CREW_ROW_OUT_OF_REACH',
      { field: 'crewAssignmentId', code: 'OTHER_BRANCH', message: rowB },
      s2,
    );
    expect(await legVersion(s2)).toBeNull();
  });

  it('6 — a row with no branch: refused to a branch desk, taken by an organization-wide holder', async () => {
    expectOutOfReach(
      await assign(s2, rowNone, capA3, token.aDesk),
      'OPERATIONS_CREW_ROW_OUT_OF_REACH',
      { field: 'crewAssignmentId', code: 'NO_BRANCH', message: rowNone },
      s2,
    );
    const res = await assign(s2, rowNone, capA3, token.org);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  });

  it('7 — a captain HR places in another branch, seated on a row of the desk’s own, is taken: the row is the check', async () => {
    // The board lists capB3 as rowMixed's crew (case 1) and the screens offer him; the save asks the
    // row's own branch, the captain being one of its captains (code review 2026-12-02).
    const res = await assign(s3, rowMixed, capB3, token.aDesk);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  });

  it('8 — the delegate assigns on A and on B; the organization-wide holder narrowed by the top bar to A cannot take B', async () => {
    const onB = await assign(s1, rowB, capB1, token.delegate);
    expect(onB.status, JSON.stringify(onB.body)).toBe(200);
    expectOutOfReach(
      await assign(s1, looseB, capB2, token.org, A),
      'OPERATIONS_CREW_ROW_OUT_OF_REACH',
      { field: 'crewAssignmentId', code: 'OTHER_BRANCH', message: looseB },
      s1,
    );
    const back = await assign(s1, rowA, capA1, token.org, A);
    expect(back.status, JSON.stringify(back.body)).toBe(200);
  });

  it('9 — a leg already on another branch’s crew is not asked again when nothing new is taken', async () => {
    // The delegate puts s3 on B's rowB with capB1; the desk sends the same crew and captain again.
    const seeded = await assign(s3, rowB, capB1, token.delegate);
    expect(seeded.status, JSON.stringify(seeded.body)).toBe(200);
    const same = await assign(s3, rowB, capB1, token.aDesk);
    expect(same.status, JSON.stringify(same.body)).toBe(200);
  });

  it('9b — a captain switch on another branch’s row the leg already rides is refused, the row named; nothing written', async () => {
    const before = await legVersion(s3);
    expectOutOfReach(
      await assign(s3, rowB, capB4, token.aDesk),
      'OPERATIONS_CREW_ROW_OUT_OF_REACH',
      { field: 'crewAssignmentId', code: 'OTHER_BRANCH', message: rowB },
      s3,
    );
    expect(await legVersion(s3)).toBe(before);
  });

  it('10 — a caller with no crew grant is not asked (G-25): his save takes any branch’s crew, as before', async () => {
    const res = await assign(s2, rowB, capB1, token.noCrew);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  });
});

describe('the shipment form — its pickup crew', () => {
  const pickup = (crewAssignmentId: string, captainEmployeeId: string, as: string) =>
    book(
      {
        shipmentType: 'daily',
        collectionDate: DAY,
        pickup: { crewAssignmentId, captainEmployeeId },
      },
      as,
    );

  it('11 — a branch desk books on its own branch’s crew; on another branch’s, refused before anything is written', async () => {
    const mine = await pickup(rowA, capA1, token.aDesk);
    expect(mine.status, JSON.stringify(mine.body)).toBe(201);
    const before = await OperationsShipmentModel.countDocuments({});
    const theirs = await pickup(rowB, capB1, token.aDesk);
    expectOutOfReach(theirs, 'OPERATIONS_CREW_ROW_OUT_OF_REACH', {
      field: 'pickup.crewAssignmentId',
      code: 'OTHER_BRANCH',
      message: rowB,
    });
    expect(await OperationsShipmentModel.countDocuments({})).toBe(before);
    // capB3, whom HR places in B, seated on the desk's own rowMixed: the row is the check.
    const seated = await pickup(rowMixed, capB3, token.aDesk);
    expect(seated.status, JSON.stringify(seated.body)).toBe(201);
  });

  it('12 — the delegate books on B; a booking without a crew takes none and is not asked', async () => {
    expect((await pickup(rowB, capB1, token.delegate)).status).toBe(201);
    const none = await book({ shipmentType: 'daily', collectionDate: DAY }, token.aDesk);
    expect(none.status, JSON.stringify(none.body)).toBe(201);
  });
});

describe('«توزيع المحصنات» — each placement checks the van it newly takes', () => {
  beforeAll(async () => {
    d1 = await inVault('مدينة نصر');
    d2 = await inVault('شبرا');
  });

  it('13 — a branch desk places on its own branch’s van; another branch’s is refused, the shipment named first', async () => {
    const mine = await distribute(
      { shipmentId: d1, crewAssignmentId: looseA, captainEmployeeId: capA2 },
      token.aDesk,
    );
    expect(mine.status, JSON.stringify(mine.body)).toBe(200);
    expectOutOfReach(
      await distribute(
        { shipmentId: d2, crewAssignmentId: rowB, captainEmployeeId: capB1 },
        token.aDesk,
      ),
      'OPERATIONS_CREW_ROW_OUT_OF_REACH',
      { field: 'crewAssignmentId', code: 'OTHER_BRANCH', message: rowB },
      d2,
    );
    expectOutOfReach(
      await distribute(
        { shipmentId: d2, crewAssignmentId: rowNone, captainEmployeeId: capA3 },
        token.aDesk,
      ),
      'OPERATIONS_CREW_ROW_OUT_OF_REACH',
      { field: 'crewAssignmentId', code: 'NO_BRANCH', message: rowNone },
      d2,
    );
  });

  it('14 — the organization-wide holder places on B; the desk may still take it off (a removal names no crew)', async () => {
    const onB = await distribute(
      { shipmentId: d2, crewAssignmentId: rowB, captainEmployeeId: capB1 },
      token.org,
    );
    expect(onB.status, JSON.stringify(onB.body)).toBe(200);
    const off = await distribute(
      { shipmentId: d2, crewAssignmentId: null, captainEmployeeId: null },
      token.aDesk,
    );
    expect(off.status, JSON.stringify(off.body)).toBe(200);
    expect(
      (await distribution()).shipments.find((row) => row.id === d2)?.placedCrewAssignmentId,
    ).toBeNull();
  });

  it('15 — the delegate places on B', async () => {
    const res = await distribute(
      { shipmentId: d2, crewAssignmentId: looseB, captainEmployeeId: capB2 },
      token.delegate,
    );
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  });
});

describe('the reads that name no branch (G-4 closed)', () => {
  it('16 — the organization-wide holder reads the whole company as before, the top bar or not', async () => {
    const company = await ok<OperationsCrewBoardDto>(
      get(`/operations/crew-board?date=${DAY}`, token.org),
    );
    for (const id of [rowA, rowB, looseA, looseB, rowNone, rowMixed]) {
      expect(crewIdsOf(company)).toContain(id);
    }
    expect(company).not.toHaveProperty('branchId');
    // B's roster van no row holds is a free car, named with its roster driver.
    expect(company.freeVehicles.find((car) => car.vehicleId === vB2)?.drivers).toEqual([
      { employeeId: drvB2, fullNameAr: 'سائق اختباري بائي' },
    ]);
    expect(await ok(get(`/operations/crew-board?date=${DAY}`, token.org, A))).toEqual(company);
    const pool = await ok<OperationsCrewDirectoryDto>(
      get(`/operations/crew-board/directory?date=${DAY}`, token.org),
    );
    for (const person of [capA1, capB1]) {
      expect(pool.members.map((m) => m.employeeId)).toContain(person);
    }
  });

  it('17 — a branch desk’s unbranched board holds only his branch’s rows, nothing filed under none; the pool is not narrowed', async () => {
    const board = await ok<OperationsCrewBoardDto>(
      get(`/operations/crew-board?date=${DAY}`, token.aDesk),
    );
    expect(crewIdsOf(board).sort()).toEqual([rowA, looseA, rowMixed].sort());
    const vans = board.rows.map((row) => row.vehicleId);
    // A's roster van with no crew stays; B's two roster vans are B's.
    expect(vans).toEqual(expect.arrayContaining([vA1, vA2, vA3]));
    for (const van of [vB1, vB2]) expect(vans).not.toContain(van);
    // The free cars stay the company's, but B's roster van — absent from his rows — is not named
    // with its driver: the rows and the free list agree on whose drivers he reads.
    const freeB2 = board.freeVehicles.find((car) => car.vehicleId === vB2);
    expect(freeB2).toBeDefined();
    expect(freeB2?.drivers).toEqual([]);
    // The pool and the crew list (no day) — «كشف الأطقم», «الطاقم الثابت»'s people, «إدارات
    // العمليات»'s count — answer as before, the whole company's (the owner was asked about the three
    // crew-picking screens only, §17.1; code review 2026-12-02).
    const pool = await ok<OperationsCrewDirectoryDto>(
      get(`/operations/crew-board/directory?date=${DAY}`, token.aDesk),
    );
    const people = pool.members.map((m) => m.employeeId);
    expect(people).toEqual(expect.arrayContaining([capA1, capA2, capB1, capB2]));
    expect(pool).toEqual(
      await ok<OperationsCrewDirectoryDto>(
        get(`/operations/crew-board/directory?date=${DAY}`, token.org),
      ),
    );
    const list = await ok<OperationsCrewDirectoryDto>(
      get('/operations/crew-board/directory', token.aDesk),
    );
    expect(list.members.map((m) => m.employeeId)).toEqual(
      expect.arrayContaining([capA1, capB1, capB2]),
    );
    expect(list).toEqual(
      await ok<OperationsCrewDirectoryDto>(get('/operations/crew-board/directory', token.org)),
    );
  });

  it('18 — the delegate’s board holds A and B; «حضور الطاقم» answers as before', async () => {
    const pool = await ok<OperationsCrewDirectoryDto>(
      get(`/operations/crew-board/directory?date=${DAY}`, token.delegate),
    );
    for (const person of [capA1, capB1]) {
      expect(pool.members.map((m) => m.employeeId)).toContain(person);
    }
    const board = await ok<OperationsCrewBoardDto>(
      get(`/operations/crew-board?date=${DAY}`, token.delegate),
    );
    expect(crewIdsOf(board)).not.toContain(rowNone);
    const mine = await ok<OperationsCrewAttendanceDayDto>(
      get(`/operations/crew-board/attendance?date=${DAY}`, token.aDesk),
    );
    expect(mine.members.map((m) => m.employeeId)).toEqual(expect.arrayContaining([capA1, capB1]));
    expect(mine.summary.total).toBe(mine.members.length);
    const all = await ok<OperationsCrewAttendanceDayDto>(
      get(`/operations/crew-board/attendance?date=${DAY}`, token.org),
    );
    expect(mine).toEqual(all);
  });
});

describe('«توزيع المحصنات»’s read per branch — another branch’s van a listed محصنة rides', () => {
  it('19 — the branch’s vans first, then another branch’s carrying vans marked; a van carrying nothing is not named', async () => {
    // s2 and s3 ride rowB (cases 9–10), d2 looseB (case 15): take s2 and s3 off, so rowB carries
    // nothing — its direction «الهرم» still names it for s2 in the company's read.
    for (const shipmentId of [s2, s3]) {
      const off = await distribute(
        { shipmentId, crewAssignmentId: null, captainEmployeeId: null },
        token.org,
      );
      expect(off.status, JSON.stringify(off.body)).toBe(200);
    }
    const company = await distribution(token.org);
    expect(company.shipments.find((row) => row.id === s2)?.directionCrewAssignmentIds).toEqual([
      rowB,
    ]);
    for (const read of [
      await ok<OperationsSecuredDistributionDto>(
        get(`/operations/secured/distribution?date=${DAY}&branchId=${A}`, token.aDesk),
      ),
      await distribution(token.aNoVault),
    ]) {
      const ids = read.crews.map((crew) => crew.crewAssignmentId);
      const own = read.crews.filter((crew) => crew.otherBranch !== true);
      expect(own.map((crew) => crew.crewAssignmentId).sort()).toEqual(
        [rowA, looseA, rowMixed].sort(),
      );
      // looseB carries d2: listed after the branch's own, marked, with its names.
      expect(ids.slice(own.length)).toEqual([looseB]);
      const carrying = read.crews.find((crew) => crew.crewAssignmentId === looseB);
      expect(carrying?.otherBranch).toBe(true);
      expect(carrying?.captains.map((captain) => captain.employeeId)).toEqual([capB2]);
      for (const id of [rowB, rowNone]) expect(ids).not.toContain(id);
      // No shipment points at a van the read does not list.
      expect(read.shipments.find((row) => row.id === s2)?.directionCrewAssignmentIds).toEqual([]);
      expect(read.shipments.find((row) => row.id === d2)?.placedCrewAssignmentId).toBe(looseB);
    }
  });
});
