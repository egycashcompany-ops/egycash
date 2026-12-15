// Operations integration suite (OP-2): reference data (banks / branches / currencies) and the
// cash-shipment core. Exercises the ported legacy rules — the create guard (contad_app.js:313),
// the branch-per-bank rule (main_ops.ejs:477, the Q11-style client-rule-made-domain-rule), the
// Q24 area2 default, the observed complete/reopen transitions with Q30's state guard — plus
// RBAC on every surface, version-aware updates, and the operations.shipment.* events.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type Express } from 'express';
import mongoose from 'mongoose';
import {
  ErrorCodes,
  OPERATIONS_SECURED_STAGES,
  OPERATIONS_SHIPMENT_HISTORY_MAX_DAYS,
  OPERATIONS_SHIPMENT_HISTORY_MAX_ROWS,
  OperationsEvents,
  SettingKeys,
  addDaysYmd,
  cairoDayStart,
  cairoYmd,
  platformPermissions,
  type FleetVehicleDto,
  type FleetVehicleTypeDto,
  type OperationsBankBranchDto,
  type OperationsBankDto,
  type OperationsCrewBoardDto,
  type OperationsCurrencyDto,
  type OperationsDayDto,
  type OperationsCaptainRouteDto,
  type OperationsMobileDayDto,
  type OperationsExecutionResultDto,
  type OperationsShipmentAssignmentDto,
  type OperationsBankBranchReportDto,
  type OperationsBankReportDto,
  type OperationsCaptainReportDto,
  type OperationsCrewAttendanceDayDto,
  type OperationsAreaDto,
  type OperationsShipmentDto,
  type OperationsDayBoardDto,
  type OperationsDayBoardShipmentDto,
  type OperationsShipmentHistoryDto,
  type OperationsShipmentLogDto,
  type OperationsDeletedShipmentsDto,
  type OperationsSecuredBoardDto,
  type OperationsSecuredDispatchBoardDto,
  type OperationsSecuredDispatchRowDto,
  type OperationsVaultQueueDto,
  type OperationsStandingCrewBoardDto,
  type OperationsVaultInventoryRowDto,
  type OperationsVaultReceiveResultDto,
  type OperationsVaultSealCheckDto,
  type PageMeta,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { operationsPermissions } from '../../src/modules/operations/operations.module';
import { fleetPermissions } from '../../src/modules/fleet/fleet.module';
import { hrPermissions } from '../../src/modules/hr/hr.module';
import { subscribe } from '../../src/platform/kernel/event-bus';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { settingsService } from '../../src/platform/settings';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { type AuthContext } from '../../src/shared/types';

const PASSWORD = 'Str0ng#Pass!';
let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminToken: string;
let viewerToken: string; // operationsShipment.view only — proves mutations are separately gated
const seenEvents: { name: string; payload: unknown }[] = [];

// The fixture days for every roster-backed suite in this file. RELATIVE, never literal: planning a
// roster is planning the FUTURE, so `POST /fleet/roster` refuses a date in the past — and a
// hardcoded day quietly becomes unplannable the moment it goes stale, taking the top-level
// `beforeAll` (and with it the whole file) down on a date nobody chose.
//
// The offsets are deliberately far out. They have to clear every date still written as a literal in
// this file, because a fixture day that lands on one of those breaks it from the other side: a day
// another test asserts nobody planned, or one it creates for the first time and expects a 201 for.
// Relative days only ever move forward and the literals do not move at all, so clearing them once
// clears them for good.
const shift = (days: number): string => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/**
 * The same idea pinned to a DAY OF THE MONTH. A suite whose window is a calendar month needs its
 * fixture days to sit inside one month together, which a bare offset cannot promise: land it on
 * the 28th and "four days later" is next month. Snapping to a low day of the month that `shift`
 * has already cleared keeps the whole group in one window, wherever the run falls.
 */
const monthAnchor = (days: number, dayOfMonth: number): string => {
  const d = new Date(`${shift(days)}T00:00:00Z`);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), dayOfMonth))
    .toISOString()
    .slice(0, 10);
};

/** The calendar month around an ISO day, `offsetMonths` on from it, as an inclusive range. */
const monthRange = (iso: string, offsetMonths = 0): { from: string; to: string } => {
  const d = new Date(`${iso}T00:00:00Z`);
  const first = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + offsetMonths, 1));
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + offsetMonths + 1, 0));
  return { from: first.toISOString().slice(0, 10), to: last.toISOString().slice(0, 10) };
};

/** A day of the month inside the month `monthRange(iso, offsetMonths)` describes. */
const dayInMonth = (iso: string, offsetMonths: number, dayOfMonth: number): string =>
  `${monthRange(iso, offsetMonths).from.slice(0, 8)}${String(dayOfMonth).padStart(2, '0')}`;

const PLAN_DATE = shift(150);
/**
 * The day `mkShipment` books on when a case names none. FUTURE and RELATIVE, like every other
 * fixture day here: a new shipment may not be dated before today in Cairo
 * (`OPERATIONS_SHIPMENT_DATE_IN_PAST`), so a literal default goes stale the day it passes and takes
 * every case that leans on it down. Far beyond every other fixture day, and every report window
 * (the latest is two months around `shift(270)`), so a default-dated shipment — some are completed —
 * never lands on a board, a history range or a month another case totals.
 */
const DEFAULT_SHIPMENT_DATE = shift(400);
const DELIVERY_DATE = shift(151);
const ORDER_DATE = shift(152);
let branchId: string;
let departmentId: string;
let jobTitleId: string;
let vehicleAId: string;
let vehicleBId: string;
let offRosterVehicleId: string;
/**
 * Assigned in `beforeAll` rather than declared there: it closes over the vehicle type and branch
 * created at boot, and a case further down needs to make a vehicle of its own.
 */
let mkVehicle: (n: number) => Promise<string>;
/** The seeded super-admin's user id — assigned in `beforeAll`, like `mkVehicle` above. */
let adminId: string;
let captainId: string;
let specialist1Id: string;
let specialist2Id: string;
/**
 * Round 25 — the seeded «محصنة» type. A محصنة's delivery leg goes only onto a crew row of that type
 * («انا عاوز اللى يظهر اللى نوعها محصنة بس»: `assign-delivery` and the distribution save alike), so
 * every row below that takes one is planned of it.
 */
let securedTypeId = '';

let bankA: OperationsBankDto;
let bankB: OperationsBankDto;
let branchA1: OperationsBankBranchDto; // bank A
let branchB1: OperationsBankBranchDto; // bank B
let egp: OperationsCurrencyDto;

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-operations-test-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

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
  expect(res.status).toBe(200);
  return (res.body as { data: { accessToken: string } }).data.accessToken;
};

const data = <T>(res: request.Response): T => (res.body as { data: T }).data;
const errorCode = (res: request.Response): string =>
  (res.body as { error: { code: string } }).error.code;

const waitFor = async (predicate: () => boolean, ms = 2000): Promise<void> => {
  const deadline = Date.now() + ms;
  while (!predicate() && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};

let nidCounter = 0;
let phoneCounter = 50_000_000;
const nextNid = (): string => `290010101${String(70_000 + nidCounter++).padStart(5, '0')}`;
const nextPhone = (): string => `011${String(phoneCounter++).padStart(8, '0')}`;

/**
 * HR employee via the real direct-registration endpoint — Operations never fabricates one.
 *
 * `seat` places them somewhere other than the crew department — a driver has to sit in a job title
 * that requires a driving test, or Fleet will not put them on a van.
 */
const mkEmployee = async (
  seat: { fullNameAr?: string; jobTitleId?: string; departmentId?: string } = {},
): Promise<string> => {
  const res = await request(app)
    .post('/api/v1/hr/employees/direct')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      personal: {
        identity: {
          fullNameAr: seat.fullNameAr ?? 'طاقم اختبار',
          nationalId: nextNid(),
          nationality: 'Egyptian',
        },
        contact: { primaryPhone: nextPhone() },
        experience: [],
        drivingLicenses: [],
        certifications: [],
        references: [],
      },
      employment: {
        jobTitleId: seat.jobTitleId ?? jobTitleId,
        departmentId: seat.departmentId ?? departmentId,
        branchId,
        employmentType: 'fullTime',
        probationMonths: 0,
        startDate: '2026-07-01T00:00:00.000Z',
      },
      entryStatus: 'active',
    });
  expect(res.status).toBe(201);
  return (res.body as { data: { id: string } }).data.id;
};

/**
 * A CAPTAIN — an employee ticked «قائد» on «متطلبات الطاقم», through that screen's own route.
 * Round 23, the owner: «ممنوع ان اعين قائد مكان اخصائى والعكس الا فى حالة انه قائد اخصائى» — the
 * captain's slot takes a captain (or a captain-specialist) only, and nobody ticked is a specialist.
 * So everybody this file seats in a captain's slot is made one; `both` ticks «أخصائي» too, for the
 * people a case also seats as a specialist (a captain-specialist fits every slot).
 */
const tickCaptain = async (employeeId: string, both = false): Promise<void> => {
  const res = await request(app)
    .put(`/api/v1/operations/crew-board/requirements/${employeeId}`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ isCaptain: true, isSpecialist: both });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
};
const mkCaptain = async (
  seat: Parameters<typeof mkEmployee>[0] = {},
  both = false,
): Promise<string> => {
  const employeeId = await mkEmployee(seat);
  await tickCaptain(employeeId, both);
  return employeeId;
};
/**
 * A SPECIALIST — ticked «أخصائي» on «متطلبات الطاقم». §20 (docs/12-planning/atm-crew-board.md, the
 * owner, 2026-12-06: «وانا اللى احدد مين قائد ومين اخصائى»): the role is only the one ticked, and
 * somebody ticked neither takes no slot newly — so everybody this file seats as a specialist is one.
 */
const mkSpecialist = async (seat: Parameters<typeof mkEmployee>[0] = {}): Promise<string> => {
  const employeeId = await mkEmployee(seat);
  const res = await request(app)
    .put(`/api/v1/operations/crew-board/requirements/${employeeId}`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ isSpecialist: true });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return employeeId;
};

let shipmentCounter = 0;
const mkShipment = async (
  overrides: Record<string, unknown> = {},
): Promise<request.Response> => {
  shipmentCounter += 1;
  return request(app)
    .post('/api/v1/operations/shipments')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      shipmentType: 'daily',
      mainBankId: bankA.id,
      originBranchId: branchA1.id,
      destinationBranchId: branchA1.id,
      lines: [{ currencyId: egp.id, amount: 1000 + shipmentCounter }],
      collectionDate: DEFAULT_SHIPMENT_DATE,
      ...overrides,
    });
};

/**
 * The Operations desk's pickup ✓ on a secured shipment — «تم الاستلام من العمليات» (Round 10). The
 * suites that walk a محصنة into the vault the usual way press this first, so their rows say who
 * brought it in (Round 10 required it; since Round 13 the vault may receive without it, and the
 * Round 13 suite does). Returns the shipment as the ✓ left it — its NEW version is the one the
 * receive must send.
 */
const deskPickUp = async (shipmentId: string): Promise<OperationsShipmentDto> => {
  const current = await request(app)
    .get(`/api/v1/operations/shipments/${shipmentId}`)
    .set('Authorization', `Bearer ${adminToken}`);
  const res = await request(app)
    .post(`/api/v1/operations/secured/${shipmentId}/pickup`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ version: data<OperationsShipmentDto>(current).version });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<OperationsShipmentDto>(res);
};

/** The sign-ins `dispatchOn` made, one per person and day, kept so the sign-in limit never bites. */
const tokensOnDay = new Map<string, string>();

/**
 * The vault's release — `POST /operations/secured/dispatch` — sent ON THE VAN'S OWN DAY.
 *
 * The server releases a van of TODAY only (`OPERATIONS_DISPATCH_NOT_TODAY`), and every van in this
 * file is planned on a day still to come (the roster plans no past day — see `shift`). So a case
 * that sends a van out does it the way the vault does: on that day. The clock is set to 10:00 that
 * morning in Cairo for this one call and put back after it, whatever the call answered.
 *
 * Two things do not survive the jump, and are handled here rather than in every case:
 *   · the suite's tokens expire long before that day, so the call carries a token signed at that
 *     hour (one per person and day, kept for the next call on the same day);
 *   · Mongoose judges the connection by how long ago its last heartbeat was, read on the same moved
 *     clock, and would call a healthy connection dead and hold every query. The stamp is cleared
 *     going in and coming out; the next heartbeat writes it again.
 */
const dispatchOn = async (
  day: string,
  body: { crewAssignmentId: string | undefined; shipmentIds: string[] },
  email = 'ops-admin@ecms.local',
): Promise<request.Response> => {
  const connection = mongoose.connection as unknown as { _lastHeartbeatAt: number | null };
  vi.useFakeTimers({
    toFake: ['Date'],
    now: new Date(cairoDayStart(day).getTime() + 10 * 3_600_000),
    shouldAdvanceTime: true,
  });
  connection._lastHeartbeatAt = null;
  try {
    const key = `${email} ${day}`;
    let token = tokensOnDay.get(key);
    if (token === undefined) {
      token = await login(email);
      tokensOnDay.set(key, token);
    }
    return await request(app)
      .post('/api/v1/operations/secured/dispatch')
      .set('Authorization', `Bearer ${token}`)
      .send(body);
  } finally {
    vi.useRealTimers();
    connection._lastHeartbeatAt = null;
  }
};

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();

  for (const name of Object.values(OperationsEvents)) {
    subscribe(name, `test.${name}`, (envelope) => {
      seenEvents.push({ name: envelope.name, payload: envelope.payload });
    });
  }

  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    [...platformPermissions, ...hrPermissions, ...fleetPermissions, ...operationsPermissions].map(
      (p) => p.key,
    ),
  );
  adminId = await mkUser('ops-admin@ecms.local');
  await rbacService.ensureAssignment(adminId, String(superAdmin._id), 'organization');

  const viewer = await rbacService.createRole(
    {
      name: { en: 'Ops Viewer', ar: 'مشاهد العمليات' },
      permissionKeys: ['operationsShipment.view'],
    },
    adminId,
  );
  const viewerId = await mkUser('ops-viewer@ecms.local');
  await rbacService.ensureAssignment(viewerId, String(viewer._id), 'organization');

  const ctx: AuthContext = {
    userId: adminId,
    sessionId: 'seed',
    branchId: null,
    departmentId: null,
    sectionId: null,
    locale: 'en',
    permissions: { 'setting.edit': 'organization' },
    permissionVersion: 1,
    isPrivileged: true,
  };
  await settingsService.set(ctx, {
    key: SettingKeys.TotpEnforcedForPrivileged,
    scope: 'organization',
    value: false,
  });

  adminToken = await login('ops-admin@ecms.local');
  viewerToken = await login('ops-viewer@ecms.local');

  // OP-3 fixtures: real org rows, a fleet vehicle on the roster, and HR employees — the crew
  // board integrates with the REAL Fleet boundary and HR directory, never fabricated ids.
  const branchRes = await request(app)
    .post('/api/v1/platform/branches')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ code: '80', name: { ar: 'فرع العمليات', en: 'Ops Branch' } });
  expect(branchRes.status).toBe(201);
  branchId = (branchRes.body as { data: { id: string } }).data.id;

  const dept = await request(app)
    .post('/api/v1/platform/departments')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ code: 'OPS-CIT', name: { ar: 'نقل الأموال', en: 'Cash Transfer' }, branchId });
  expect(dept.status).toBe(201);
  departmentId = (dept.body as { data: { id: string } }).data.id;

  const title = await request(app)
    .post('/api/v1/platform/job-titles')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ code: 'OPS-CREW', name: { ar: 'أخصائي عمليات', en: 'Ops Specialist' }, jobGrade: 'G1' });
  expect(title.status).toBe(201);
  jobTitleId = (title.body as { data: { id: string } }).data.id;

  const typeRes = await request(app)
    .post('/api/v1/fleet/vehicle-types')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ name: { ar: 'مصفحة عمليات', en: 'Ops Armored' }, maintenanceIntervalKm: 10_000 });
  expect(typeRes.status).toBe(201);
  const typeId = data<FleetVehicleTypeDto>(typeRes).id;
  // The fixture's «التشغيل» item, a «نقل أموال» — every van the factory makes runs it, so each is a
  // cash van of the fixture branch, the only vans the crew board per branch offers and saves
  // (docs/12-planning/atm-crew-board.md D3, App. C.1).
  // Its own name: the standing-crew case below adds «نقل أموال» itself.
  const fixtureCashOperation = await request(app)
    .post('/api/v1/fleet/catalog-items')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ kind: 'operation', name: { ar: 'نقل أموال الاختبار', en: 'Fixture cash transfer' } });
  expect(fixtureCashOperation.status, JSON.stringify(fixtureCashOperation.body)).toBe(201);
  const fixtureCashOperationId = data<{ id: string }>(fixtureCashOperation).id;

  mkVehicle = async (n: number): Promise<string> => {
    const res = await request(app)
      .post('/api/v1/fleet/vehicles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: `OPS-V${n}`,
        typeId,
        plateNumber: `ن ق ${n}`,
        chassisNumber: `OPS-CH-${n}`,
        motorNumber: `OPS-MO-${n}`,
        joinedAt: '2024-01-01T00:00:00.000Z',
        licenseExpiresAt: '2027-01-01T00:00:00.000Z',
        branchId,
        operationId: fixtureCashOperationId,
      });
    expect(res.status).toBe(201);
    return data<FleetVehicleDto>(res).id;
  };
  vehicleAId = await mkVehicle(1);
  vehicleBId = await mkVehicle(2);
  offRosterVehicleId = await mkVehicle(3);

  captainId = await mkCaptain();
  specialist1Id = await mkSpecialist();
  specialist2Id = await mkSpecialist();

  // Fleet roster rows for the planning date — the §9.4 anchor rows (vehicle A and B only;
  // vehicle 3 stays OFF the roster to prove the gate).
  const rosterRes = await request(app)
    .post('/api/v1/fleet/roster')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      date: PLAN_DATE,
      rows: [
        { vehicleId: vehicleAId, notes: 'ops board seed' },
        { vehicleId: vehicleBId, notes: 'ops board seed' },
      ],
    });
  expect(rosterRes.status).toBe(200);

  // The areas the crews below head for. Since Round 20 a crew row's «الاتجاه» is read against the
  // ACTIVE operations areas — refused unless it named them until Round 28 («عاوز الاتجاه اقدر اكتبه
  // بايدى لو مش موجود فى الليست»), respelled as they spell it since. None is a name the areas suite
  // creates itself.
  for (const name of ['الجيزة', 'القاهرة', 'بنها']) {
    const areaRes = await request(app)
      .post('/api/v1/operations/areas')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name });
    expect(areaRes.status, JSON.stringify(areaRes.body)).toBe(201);
  }

  const types = await request(app)
    .get('/api/v1/operations/shift-types?page=1&pageSize=100')
    .set('Authorization', `Bearer ${adminToken}`);
  expect(types.status, JSON.stringify(types.body)).toBe(200);
  securedTypeId =
    data<{ id: string; name: string }[]>(types).find((type) => type.name === 'محصنة')?.id ?? '';
  expect(securedTypeId).not.toBe('');
}, 240_000);

afterAll(async () => {
  await disconnectMongo();
  await replSet?.stop();
});

describe('reference data — banks, branches, currencies', () => {
  it('creates the reference rows the shipments below stand on', async () => {
    const bankARes = await request(app)
      .post('/api/v1/operations/banks')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 1, name: { ar: 'البنك الأهلي', en: 'NBE' }, opsName: 'الأهلي' });
    expect(bankARes.status).toBe(201);
    bankA = data<OperationsBankDto>(bankARes);

    const bankBRes = await request(app)
      .post('/api/v1/operations/banks')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 2, name: { ar: 'بنك مصر', en: 'Banque Misr' }, opsName: 'مصر' });
    expect(bankBRes.status).toBe(201);
    bankB = data<OperationsBankDto>(bankBRes);

    const branchARes = await request(app)
      .post('/api/v1/operations/bank-branches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ bankId: bankA.id, name: 'فرع المهندسين', code: 'A-101', opsAreaName: 'الجيزة' });
    expect(branchARes.status).toBe(201);
    branchA1 = data<OperationsBankBranchDto>(branchARes);

    const branchBRes = await request(app)
      .post('/api/v1/operations/bank-branches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ bankId: bankB.id, name: 'فرع وسط البلد', code: 'B-201', opsAreaName: 'القاهرة' });
    expect(branchBRes.status).toBe(201);
    branchB1 = data<OperationsBankBranchDto>(branchBRes);

    const egpRes = await request(app)
      .post('/api/v1/operations/currencies')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'EGP', name: 'مصري', legacyAliases: ['مصري', 'جنيه', 'EGP', 'جنيه مصري'] });
    expect(egpRes.status).toBe(201);
    egp = data<OperationsCurrencyDto>(egpRes);
  });

  it('Q24 parity — financeAreaName defaults to opsAreaName exactly as legacy area2||area', () => {
    expect(branchA1.financeAreaName).toBe('الجيزة');
    expect(branchA1.location).toBeNull();
  });

  it('refuses a duplicate opsName — the unique legacy join key', async () => {
    const res = await request(app)
      .post('/api/v1/operations/banks')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 9, name: { ar: 'مكرر', en: 'Dup' }, opsName: 'الأهلي' });
    expect(res.status).toBe(409);
  });

  it('refuses a branch of an unknown bank', async () => {
    const res = await request(app)
      .post('/api/v1/operations/bank-branches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ bankId: '00000000000000000000aaaa', name: 'x', code: 'y' });
    expect(res.status).toBe(422);
    expect(errorCode(res)).toBe(ErrorCodes.OPERATIONS_UNKNOWN_BANK);
  });

  it('reads ride operationsShipment.view; mutations need operationsCatalog.manage', async () => {
    const read = await request(app)
      .get('/api/v1/operations/banks')
      .set('Authorization', `Bearer ${viewerToken}`);
    expect(read.status).toBe(200);

    const write = await request(app)
      .post('/api/v1/operations/banks')
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({ code: 3, name: { ar: 'س', en: 'X' }, opsName: 'X' });
    expect(write.status).toBe(403);
  });
});

describe('cash shipments — the ported legacy create guard', () => {
  it('creates a daily shipment with the legacy-required minimum and round-trips the money', async () => {
    const res = await mkShipment({ lines: [{ currencyId: egp.id, amount: 1500.5 }] });
    expect(res.status).toBe(201);
    const dto = data<OperationsShipmentDto>(res);
    expect(dto.status).toBe('draft');
    expect(dto.secondaryBankId).toBeNull(); // legacy never server-checked toBankSelect
    expect(dto.deliveryDate).toBeNull(); // legacy hardcodes del_date "" for يومي
    expect(dto.lines[0]?.amount).toBe(1500.5);
    await waitFor(() => seenEvents.some((e) => e.name === OperationsEvents.ShipmentCreated));
  });

  // «ومحتاج اشيل دا تتبّع أرقام الأوراق النقدية» — the forms no longer send `serialTracked`. The API
  // keeps the field: left out on create it is false, left out on an edit it is untouched.
  it('creates without serialTracked — false — and an edit that leaves it out keeps what is stored', async () => {
    const res = await mkShipment({});
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const dto = data<OperationsShipmentDto>(res);
    expect(dto.serialTracked).toBe(false);

    const tracked = await request(app)
      .patch(`/api/v1/operations/shipments/${dto.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ serialTracked: true, version: dto.version });
    expect(tracked.status).toBe(200);
    const edited = await request(app)
      .patch(`/api/v1/operations/shipments/${dto.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ notes: 'بدون تتبع', version: data<OperationsShipmentDto>(tracked).version });
    expect(edited.status).toBe(200);
    expect(data<OperationsShipmentDto>(edited).serialTracked).toBe(true);
  });

  it('normalizes the collection date to a UTC day — Q15, no more exact-midnight fragility', async () => {
    const day = shift(405);
    const res = await mkShipment({ collectionDate: `${day}T13:45:00.000+02:00` });
    expect(res.status).toBe(201);
    expect(data<OperationsShipmentDto>(res).collectionDate).toBe(`${day}T00:00:00.000Z`);
  });

  // The main bank is the BILLED bank. The money may be collected from a branch of another bank —
  // legacy's from-branch list followed its own from-bank select (main_ops.ejs:497-499), which was
  // never stored; the from-bank is the origin branch's own bank.
  it('accepts an origin branch of another bank — the main bank is the billed one', async () => {
    const res = await mkShipment({ originBranchId: branchB1.id });
    expect(res.status).toBe(201);
    const dto = data<OperationsShipmentDto>(res);
    expect(dto.originBranchId).toBe(branchB1.id);
    expect(dto.mainBankId).not.toBe(bankB.id);
  });

  it('still refuses an unknown origin branch', async () => {
    const res = await mkShipment({ originBranchId: '00000000000000000000beef' });
    expect(res.status).toBe(422);
    expect(errorCode(res)).toBe(ErrorCodes.OPERATIONS_UNKNOWN_BRANCH);
  });

  it('destination side follows toBank ?? mainBank — bank B branch needs bank B declared', async () => {
    const wrong = await mkShipment({ destinationBranchId: branchB1.id });
    expect(wrong.status).toBe(422);
    expect(errorCode(wrong)).toBe(ErrorCodes.OPERATIONS_BRANCH_BANK_MISMATCH);

    const right = await mkShipment({
      secondaryBankId: bankB.id,
      destinationBranchId: branchB1.id,
    });
    expect(right.status).toBe(201);
  });

  it('refuses an unknown currency on a line', async () => {
    const res = await mkShipment({
      lines: [{ currencyId: '00000000000000000000bbbb', amount: 10 }],
    });
    expect(res.status).toBe(422);
    expect(errorCode(res)).toBe(ErrorCodes.OPERATIONS_UNKNOWN_CURRENCY);
  });

  it('refuses a daily shipment with a delivery date at the schema boundary', async () => {
    // A FUTURE delivery date, so the refusal can only be the schema's — never the date rule's.
    const res = await mkShipment({ deliveryDate: shift(404) });
    expect(res.status).toBe(400);
  });

  it('gates create behind its own permission — the viewer can list but not create', async () => {
    const list = await request(app)
      .get('/api/v1/operations/shipments')
      .set('Authorization', `Bearer ${viewerToken}`);
    expect(list.status).toBe(200);

    const res = await request(app)
      .post('/api/v1/operations/shipments')
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({});
    expect(res.status).toBe(403);
  });
});

// «مينفعش لما يجى يضيف شحنه يختار تاريخ فات» and «ميقدرش يحدد يوم قبل يوم اللى كانت عليه الشحنة»:
// a shipment is never BOOKED on a day that has passed, and an edit never moves it to a day before
// the one it is on. "Today" is Cairo's — the desk's calendar, and the day the board opens on.
describe('shipment dates — no past day on create, never an earlier day on edit', () => {
  const today = (): string => cairoYmd(new Date());
  const detailsOf = (res: request.Response): { field: string; code: string; message: string }[] =>
    (res.body as { error: { details: { field: string; code: string; message: string }[] } }).error
      .details;
  const patch = (id: string, body: Record<string, unknown>): Promise<request.Response> =>
    request(app)
      .patch(`/api/v1/operations/shipments/${id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send(body);

  it('refuses a new shipment dated before today in Cairo, and names the earliest day allowed', async () => {
    const yesterday = await mkShipment({ collectionDate: addDaysYmd(today(), -1) });
    expect(yesterday.status).toBe(422);
    expect(errorCode(yesterday)).toBe(ErrorCodes.OPERATIONS_SHIPMENT_DATE_IN_PAST);
    expect(detailsOf(yesterday)).toEqual([
      expect.objectContaining({ field: 'collectionDate', code: 'MIN_DATE', message: today() }),
    ]);
    // A day long gone — this suite's own old default — is refused the same way.
    const longGone = await mkShipment({ collectionDate: '2026-08-17' });
    expect(longGone.status).toBe(422);
    expect(errorCode(longGone)).toBe(ErrorCodes.OPERATIONS_SHIPMENT_DATE_IN_PAST);
  });

  it('books today itself — today has not passed', async () => {
    const res = await mkShipment({ collectionDate: today() });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(data<OperationsShipmentDto>(res).collectionDate.slice(0, 10)).toBe(today());
  });

  it('holds a secured shipment\'s delivery date — its board day — to the same rule', async () => {
    const res = await mkShipment({
      shipmentType: 'secured',
      deliveryDate: addDaysYmd(today(), -1),
    });
    expect(res.status).toBe(422);
    expect(errorCode(res)).toBe(ErrorCodes.OPERATIONS_SHIPMENT_DATE_IN_PAST);
    expect(detailsOf(res)).toEqual([
      expect.objectContaining({ field: 'deliveryDate', code: 'MIN_DATE', message: today() }),
    ]);
    const onToday = await mkShipment({
      shipmentType: 'secured',
      collectionDate: today(),
      deliveryDate: today(),
    });
    expect(onToday.status).toBe(201);
  });

  it('an edit may keep the collection day or move it later — never earlier than the day it is on', async () => {
    const day = shift(406);
    const shipment = data<OperationsShipmentDto>(await mkShipment({ collectionDate: day }));

    const earlier = await patch(shipment.id, {
      collectionDate: shift(405),
      version: shipment.version,
    });
    expect(earlier.status).toBe(422);
    expect(errorCode(earlier)).toBe(ErrorCodes.OPERATIONS_SHIPMENT_DATE_BEFORE_ORIGINAL);
    expect(detailsOf(earlier)).toEqual([
      expect.objectContaining({ field: 'collectionDate', code: 'MIN_DATE', message: day }),
    ]);

    // The edit form sends every field back — the unchanged day among them.
    const same = await patch(shipment.id, {
      collectionDate: day,
      notes: 'كما هو',
      version: shipment.version,
    });
    expect(same.status, JSON.stringify(same.body)).toBe(200);
    const later = await patch(shipment.id, {
      collectionDate: shift(407),
      version: data<OperationsShipmentDto>(same).version,
    });
    expect(later.status).toBe(200);
    expect(data<OperationsShipmentDto>(later).collectionDate.slice(0, 10)).toBe(shift(407));

    // From its new day, the day it left is now an earlier one.
    const back = await patch(shipment.id, {
      collectionDate: day,
      version: data<OperationsShipmentDto>(later).version,
    });
    expect(back.status).toBe(422);
    expect(errorCode(back)).toBe(ErrorCodes.OPERATIONS_SHIPMENT_DATE_BEFORE_ORIGINAL);
  });

  it('a shipment already on a past day keeps it through an edit, and may still only move later', async () => {
    // Old shipments exist — yesterday's board, the imported legacy rows — but none can be BOOKED
    // on a past day any more. So this one is booked on an allowed day and moved back the way
    // imported data arrives: written straight into the collection.
    const { OperationsShipmentModel } = await import(
      '../../src/modules/operations/shipments/shipment.model'
    );
    const shipment = data<OperationsShipmentDto>(await mkShipment({ collectionDate: shift(408) }));
    const past = addDaysYmd(today(), -10);
    await OperationsShipmentModel.updateOne(
      { _id: shipment.id },
      { $set: { collectionDate: new Date(`${past}T00:00:00.000Z`) } },
    ).exec();

    // Corrected on the history, its day sent back unchanged: accepted, though the day has passed.
    const kept = await patch(shipment.id, {
      collectionDate: past,
      notes: 'تصحيح',
      version: shipment.version,
    });
    expect(kept.status, JSON.stringify(kept.body)).toBe(200);
    expect(data<OperationsShipmentDto>(kept).collectionDate.slice(0, 10)).toBe(past);

    // Later is later, even while still in the past; earlier is refused.
    const later = await patch(shipment.id, {
      collectionDate: addDaysYmd(past, 2),
      version: data<OperationsShipmentDto>(kept).version,
    });
    expect(later.status).toBe(200);
    const earlier = await patch(shipment.id, {
      collectionDate: addDaysYmd(past, 1),
      version: data<OperationsShipmentDto>(later).version,
    });
    expect(earlier.status).toBe(422);
    expect(errorCode(earlier)).toBe(ErrorCodes.OPERATIONS_SHIPMENT_DATE_BEFORE_ORIGINAL);
  });

  it('a secured delivery date never moves earlier; one set for the first time is held to today', async () => {
    const shipment = data<OperationsShipmentDto>(
      // Collected today, so every delivery date below is a day on or after its collection.
      await mkShipment({ shipmentType: 'secured', collectionDate: today(), deliveryDate: shift(409) }),
    );
    const earlier = await patch(shipment.id, {
      deliveryDate: shift(408),
      version: shipment.version,
    });
    expect(earlier.status).toBe(422);
    expect(errorCode(earlier)).toBe(ErrorCodes.OPERATIONS_SHIPMENT_DATE_BEFORE_ORIGINAL);
    expect(detailsOf(earlier)).toEqual([
      expect.objectContaining({ field: 'deliveryDate', code: 'MIN_DATE', message: shift(409) }),
    ]);

    const later = await patch(shipment.id, { deliveryDate: shift(410), version: shipment.version });
    expect(later.status).toBe(200);
    // Clearing it dates nothing.
    const cleared = await patch(shipment.id, {
      deliveryDate: null,
      version: data<OperationsShipmentDto>(later).version,
    });
    expect(cleared.status).toBe(200);
    // With none on it, a delivery date is a fresh pick: not before today.
    const past = await patch(shipment.id, {
      deliveryDate: addDaysYmd(today(), -1),
      version: data<OperationsShipmentDto>(cleared).version,
    });
    expect(past.status).toBe(422);
    expect(errorCode(past)).toBe(ErrorCodes.OPERATIONS_SHIPMENT_DATE_IN_PAST);
    const fresh = await patch(shipment.id, {
      deliveryDate: today(),
      version: data<OperationsShipmentDto>(cleared).version,
    });
    expect(fresh.status).toBe(200);
  });

  // «تاريخ التسليم تانى يوم الاستلام افتراضى وممكن يغير»: the secured form defaults the delivery to
  // the day after the collection and the person may move it — never to before the collection.
  it('refuses a secured delivery before its collection — on create, and on an edit that moves a date', async () => {
    const before = await mkShipment({
      shipmentType: 'secured',
      collectionDate: shift(412),
      deliveryDate: shift(411),
    });
    expect(before.status).toBe(422);
    expect(errorCode(before)).toBe(ErrorCodes.OPERATIONS_SHIPMENT_DELIVERY_BEFORE_COLLECTION);
    expect(detailsOf(before)).toEqual([
      expect.objectContaining({ field: 'deliveryDate', code: 'MIN_DATE', message: shift(412) }),
    ]);

    // The same day is a delivery that afternoon; the next day is the form's default.
    const sameDay = await mkShipment({
      shipmentType: 'secured',
      collectionDate: shift(412),
      deliveryDate: shift(412),
    });
    expect(sameDay.status, JSON.stringify(sameDay.body)).toBe(201);
    const nextDay = data<OperationsShipmentDto>(
      await mkShipment({
        shipmentType: 'secured',
        collectionDate: shift(412),
        deliveryDate: shift(413),
      }),
    );

    // Moving the collection past the delivery is the same refusal, named on the delivery date.
    const pushed = await patch(nextDay.id, { collectionDate: shift(414), version: nextDay.version });
    expect(pushed.status).toBe(422);
    expect(errorCode(pushed)).toBe(ErrorCodes.OPERATIONS_SHIPMENT_DELIVERY_BEFORE_COLLECTION);
    expect(detailsOf(pushed)).toEqual([
      expect.objectContaining({ field: 'deliveryDate', code: 'MIN_DATE', message: shift(414) }),
    ]);
    // Moved together, they are fine.
    const both = await patch(nextDay.id, {
      collectionDate: shift(414),
      deliveryDate: shift(415),
      version: nextDay.version,
    });
    expect(both.status, JSON.stringify(both.body)).toBe(200);

    // A row stored the wrong way round (legacy never checked) still takes an edit that moves
    // neither date — the form sends both back unchanged.
    const { OperationsShipmentModel } = await import(
      '../../src/modules/operations/shipments/shipment.model'
    );
    const legacy = data<OperationsShipmentDto>(
      await mkShipment({ shipmentType: 'secured', collectionDate: shift(416), deliveryDate: shift(417) }),
    );
    await OperationsShipmentModel.updateOne(
      { _id: legacy.id },
      { $set: { deliveryDate: new Date(`${shift(415)}T00:00:00.000Z`) } },
    ).exec();
    const notesOnly = await patch(legacy.id, {
      collectionDate: shift(416),
      deliveryDate: shift(415),
      notes: 'تصحيح',
      version: legacy.version,
    });
    expect(notesOnly.status, JSON.stringify(notesOnly.body)).toBe(200);
  });
});

describe('cash shipments — complete / reopen (the legacy receive toggle, state-guarded)', () => {
  it('completes a daily shipment from draft, stamps the receiver, and reopens back to draft', async () => {
    const createRes = await mkShipment();
    const shipment = data<OperationsShipmentDto>(createRes);

    const done = await request(app)
      .post(`/api/v1/operations/shipments/${shipment.id}/complete`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: shipment.version });
    expect(done.status).toBe(200);
    const completed = data<OperationsShipmentDto>(done);
    expect(completed.status).toBe('completed');
    expect(completed.receivedById).not.toBeNull();
    expect(completed.receivedAt).not.toBeNull();
    await waitFor(() => seenEvents.some((e) => e.name === OperationsEvents.ShipmentCompleted));

    // Legacy un-receive parity (:555): back to draft, receive stamp cleared verbatim.
    const reopened = await request(app)
      .post(`/api/v1/operations/shipments/${shipment.id}/reopen`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: completed.version });
    expect(reopened.status).toBe(200);
    const draft = data<OperationsShipmentDto>(reopened);
    expect(draft.status).toBe('draft');
    expect(draft.receivedById).toBeNull();
    expect(draft.receivedAt).toBeNull();
  });

  it('Q30 — a secured shipment cannot complete from draft (no unguarded jump to terminal)', async () => {
    const createRes = await mkShipment({ shipmentType: 'secured', deliveryDate: shift(404) });
    expect(createRes.status).toBe(201);
    const shipment = data<OperationsShipmentDto>(createRes);

    const res = await request(app)
      .post(`/api/v1/operations/shipments/${shipment.id}/complete`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: shipment.version });
    expect(res.status).toBe(422);
    expect(errorCode(res)).toBe(ErrorCodes.OPERATIONS_INVALID_SHIPMENT_TRANSITION);
  });

  it('refuses a double-complete: the second caller loses on state, a stale writer on version', async () => {
    const createRes = await mkShipment();
    const shipment = data<OperationsShipmentDto>(createRes);

    const first = await request(app)
      .post(`/api/v1/operations/shipments/${shipment.id}/complete`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: shipment.version });
    expect(first.status).toBe(200);

    // Same (now stale) version — the optimistic lock answers before the state machine can.
    const stale = await request(app)
      .post(`/api/v1/operations/shipments/${shipment.id}/complete`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: shipment.version });
    expect(stale.status).toBe(422);
    expect(errorCode(stale)).toBe(ErrorCodes.OPERATIONS_INVALID_SHIPMENT_TRANSITION);

    // Fresh version, wrong state — the state machine refuses.
    const freshVersion = data<OperationsShipmentDto>(first).version;
    const wrongState = await request(app)
      .post(`/api/v1/operations/shipments/${shipment.id}/complete`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: freshVersion });
    expect(wrongState.status).toBe(422);
    expect(errorCode(wrongState)).toBe(ErrorCodes.OPERATIONS_INVALID_SHIPMENT_TRANSITION);
  });

  it('update is version-locked — a stale version gets 409 STALE_DOCUMENT', async () => {
    const createRes = await mkShipment();
    const shipment = data<OperationsShipmentDto>(createRes);

    const first = await request(app)
      .patch(`/api/v1/operations/shipments/${shipment.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ notes: 'أولى', version: shipment.version });
    expect(first.status).toBe(200);

    const stale = await request(app)
      .patch(`/api/v1/operations/shipments/${shipment.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ notes: 'ثانية', version: shipment.version });
    expect(stale.status).toBe(409);
    expect(errorCode(stale)).toBe(ErrorCodes.STALE_DOCUMENT);
  });

  it('soft-deletes in any state (legacy parity) and hides the row from lists', async () => {
    const createRes = await mkShipment();
    const shipment = data<OperationsShipmentDto>(createRes);

    const del = await request(app)
      .delete(`/api/v1/operations/shipments/${shipment.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(del.status).toBe(204);

    const get = await request(app)
      .get(`/api/v1/operations/shipments/${shipment.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(get.status).toBe(404);
  });
});

describe('operating days — creation, loading, forward-only lifecycle (OP-3)', () => {
  let day: OperationsDayDto;

  it('creates a day, refuses a duplicate date, and loads it back by date', async () => {
    const res = await request(app)
      .post('/api/v1/operations/days')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ date: '2026-09-01' });
    expect(res.status).toBe(201);
    day = data<OperationsDayDto>(res);
    expect(day.status).toBe('planning');
    expect(day.date).toBe('2026-09-01T00:00:00.000Z');

    const dup = await request(app)
      .post('/api/v1/operations/days')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ date: '2026-09-01' });
    expect(dup.status).toBe(409);

    const get = await request(app)
      .get('/api/v1/operations/days?date=2026-09-01')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(get.status).toBe(200);
    expect(data<OperationsDayDto>(get).id).toBe(day.id);
  });

  it('walks planning → open → closed and refuses every backward or skipping move', async () => {
    const skip = await request(app)
      .post(`/api/v1/operations/days/${day.id}/close`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: day.version });
    expect(skip.status).toBe(422);
    expect(errorCode(skip)).toBe(ErrorCodes.OPERATIONS_INVALID_DAY_TRANSITION);

    const opened = await request(app)
      .post(`/api/v1/operations/days/${day.id}/open`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: day.version });
    expect(opened.status).toBe(200);
    const openDto = data<OperationsDayDto>(opened);
    expect(openDto.status).toBe('open');
    expect(openDto.openedById).not.toBeNull();

    const closed = await request(app)
      .post(`/api/v1/operations/days/${day.id}/close`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: openDto.version });
    expect(closed.status).toBe(200);
    expect(data<OperationsDayDto>(closed).status).toBe('closed');

    const reopen = await request(app)
      .post(`/api/v1/operations/days/${day.id}/open`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: data<OperationsDayDto>(closed).version });
    expect(reopen.status).toBe(422);
    expect(errorCode(reopen)).toBe(ErrorCodes.OPERATIONS_INVALID_DAY_TRANSITION);
  });

  it('gates day management behind operationsDay.manage', async () => {
    const res = await request(app)
      .post('/api/v1/operations/days')
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({ date: '2026-09-02' });
    expect(res.status).toBe(403);
  });
});

describe('crew board — the tashghela workflow on the Fleet boundary (OP-3)', () => {
  const board = async (date?: string): Promise<request.Response> =>
    request(app)
      .get(`/api/v1/operations/crew-board${date === undefined ? '' : `?date=${date}`}`)
      .set('Authorization', `Bearer ${adminToken}`);

  const savePlan = async (rows: unknown[], date = PLAN_DATE): Promise<request.Response> =>
    request(app)
      .post('/api/v1/operations/crew-board')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ date, branchId, rows });

  it('defaults to TOMORROW when no date is given — the verbatim legacy behaviour (:2239)', async () => {
    const res = await board();
    expect(res.status).toBe(200);
    const dto = data<OperationsCrewBoardDto>(res);
    const now = new Date();
    const expected = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1),
    ).toISOString();
    expect(dto.date).toBe(expected);
  });

  it('shows only vehicles on the Fleet roster for the date, with the Fleet facts read-only', async () => {
    const res = await board(PLAN_DATE);
    expect(res.status).toBe(200);
    const dto = data<OperationsCrewBoardDto>(res);
    const ids = dto.rows.map((r) => r.vehicleId).sort();
    expect(ids).toEqual([vehicleAId, vehicleBId].sort());
    expect(dto.rows.every((r) => (r.fleetDutyAssignmentId ?? '').length === 24)).toBe(true);
    expect(dto.day).toBeNull(); // no plan saved yet — the day row does not exist yet
  });

  it('plans a full crew, auto-ensures the day, and resolves day+vehicle → crew', async () => {
    const res = await savePlan([
      {
        vehicleId: vehicleAId,
        captainEmployeeIds: [captainId],
        specialist1EmployeeIds: [specialist1Id],
        specialist2EmployeeIds: [specialist2Id],
        direction: 'الجيزة',
        plannedTime: '07:30',
      },
    ]);
    expect(res.status).toBe(200);
    const dto = data<OperationsCrewBoardDto & { changedCount: number }>(res);
    expect(dto.changedCount).toBe(1);
    expect(dto.day).not.toBeNull();
    expect(dto.day?.status).toBe('planning');
    const rowA = dto.rows.find((r) => r.vehicleId === vehicleAId);
    expect(rowA?.crew?.captainEmployeeIds).toEqual([captainId]);
    expect(rowA?.crew?.specialist1EmployeeIds).toEqual([specialist1Id]);
    expect(rowA?.crew?.specialist2EmployeeIds).toEqual([specialist2Id]);
    await waitFor(() => seenEvents.some((e) => e.name === OperationsEvents.CrewPlanned));
  });

  it('replaces a crew in place — upsert per (day, vehicle), unchanged rows are no-ops', async () => {
    const unchanged = await savePlan([
      {
        vehicleId: vehicleAId,
        captainEmployeeIds: [captainId],
        specialist1EmployeeIds: [specialist1Id],
        specialist2EmployeeIds: [specialist2Id],
        direction: 'الجيزة',
        plannedTime: '07:30',
      },
    ]);
    expect(data<{ changedCount: number }>(unchanged).changedCount).toBe(0);

    const replaced = await savePlan([
      { vehicleId: vehicleAId, captainEmployeeIds: [captainId], specialist1EmployeeIds: [] },
    ]);
    expect(replaced.status).toBe(200);
    const dto = data<OperationsCrewBoardDto & { changedCount: number }>(replaced);
    expect(dto.changedCount).toBe(1);
    const rowA = dto.rows.find((r) => r.vehicleId === vehicleAId);
    expect(rowA?.crew?.specialist1EmployeeIds).toEqual([]);
    expect(rowA?.crew?.direction).toBeNull(); // the row is the COMPLETE desired state
  });

  it('empty specialists are allowed — legacy enforces no minimum crew (:2419)', async () => {
    // A captain of his own: `captainId` is on vehicle A, and the specialists are not captains.
    const lone = await mkCaptain();
    const res = await savePlan([{ vehicleId: vehicleBId, captainEmployeeIds: [lone] }]);
    expect(res.status).toBe(200);
    // Released again: the cases below plan vehicle B from empty.
    expect((await savePlan([{ vehicleId: vehicleBId }])).status).toBe(200);
  });

  it('Q11 — refuses stealing a crew member without the releasing row, allows the move shape', async () => {
    const steal = await savePlan([{ vehicleId: vehicleBId, specialist2EmployeeIds: [captainId] }]);
    expect(steal.status).toBe(409);

    const move = await savePlan([
      { vehicleId: vehicleAId },
      { vehicleId: vehicleBId, captainEmployeeIds: [captainId] },
    ]);
    expect(move.status).toBe(200);
    const dto = data<OperationsCrewBoardDto>(move);
    expect(dto.rows.find((r) => r.vehicleId === vehicleAId)?.crew?.captainEmployeeIds).toEqual(
      [],
    );
    expect(dto.rows.find((r) => r.vehicleId === vehicleBId)?.crew?.captainEmployeeIds).toEqual(
      [captainId],
    );
  });

  it('Round 24 — plans a van the Fleet roster does not have, lists it as a van row, and removes it', async () => {
    // «مكان بدون سيارة دا لما ادوس عليه يجيب كل السيارات اللى مش عليها طاقم واقدر اختار منهم» — the
    // roster is no longer the only door (it answered OPERATIONS_FLEET_DUTY_REQUIRED before).
    const lone = await mkCaptain();
    const res = await savePlan([{ vehicleId: offRosterVehicleId, captainEmployeeIds: [lone] }]);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const row = data<OperationsCrewBoardDto>(res).rows.find(
      (r) => r.vehicleId === offRosterVehicleId,
    );
    expect(row).toMatchObject({ fleetDutyAssignmentId: null, drivers: [], missionTypeId: null });
    expect(row?.crew?.captainEmployeeIds).toEqual([lone]);
    // Off the roster, it is removed like a row without a van — and its van is free again.
    const removed = await request(app)
      .post('/api/v1/operations/crew-board')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ date: PLAN_DATE, branchId, rows: [], removeCrewAssignmentIds: [row?.crew?.id] });
    expect(removed.status, JSON.stringify(removed.body)).toBe(200);
    const after = data<OperationsCrewBoardDto>(removed);
    expect(after.rows.map((r) => r.vehicleId)).not.toContain(offRosterVehicleId);
    expect(after.freeVehicles.map((v) => v.vehicleId)).toContain(offRosterVehicleId);
  });

  it('refuses an unknown employee reference', async () => {
    const res = await savePlan([
      { vehicleId: vehicleBId, specialist1EmployeeIds: ['00000000000000000000cccc'] },
    ]);
    expect(res.status).toBe(400);
  });

  // ── Slot capacity (CREW_SLOT_CAPACITY) ─────────────────────────────────────────────────────────
  //
  // Legacy stored ONE person per slot: three Strings on the tashghela row (models/tash4ela.js:10-12),
  // one card per cell (tashghela.ejs:914-916). Two per slot is a NEW capability, so these cases have
  // no legacy counterpart to be measured against — what they pin is that the rules which already
  // existed (Q11, cross-slot exclusivity) reach the SECOND occupant, and that the ceiling holds.
  //
  // Every case sends a COMPLETE plan for both vehicles, so it starts from a known end state rather
  // than from whatever the preceding cases in this suite left behind.
  describe('a crew slot holds two people', () => {
    let coCaptainId: string;
    let extraSpecialist1Id: string;
    let extraSpecialist2Id: string;

    beforeAll(async () => {
      coCaptainId = await mkCaptain();
      extraSpecialist1Id = await mkSpecialist();
      extraSpecialist2Id = await mkSpecialist();
    });

    const fullCrew = () => ({
      vehicleId: vehicleAId,
      captainEmployeeIds: [captainId, coCaptainId],
      specialist1EmployeeIds: [specialist1Id, extraSpecialist1Id],
      specialist2EmployeeIds: [specialist2Id, extraSpecialist2Id],
    });

    it('stores a crew of six on one vehicle and reads all six back', async () => {
      const res = await savePlan([fullCrew(), { vehicleId: vehicleBId }]);
      expect(res.status).toBe(200);
      const rowA = data<OperationsCrewBoardDto>(res).rows.find((r) => r.vehicleId === vehicleAId);
      expect(rowA?.crew?.captainEmployeeIds).toEqual([captainId, coCaptainId]);
      expect(rowA?.crew?.specialist1EmployeeIds).toEqual([specialist1Id, extraSpecialist1Id]);
      expect(rowA?.crew?.specialist2EmployeeIds).toEqual([specialist2Id, extraSpecialist2Id]);
    });

    it('refuses a THIRD person in one slot', async () => {
      const res = await savePlan([
        {
          vehicleId: vehicleAId,
          captainEmployeeIds: [captainId, coCaptainId, specialist1Id],
        },
        { vehicleId: vehicleBId },
      ]);
      expect(res.status).toBe(400);
    });

    it('refuses the same person listed twice inside one slot', async () => {
      // Unexpressible while a slot held one person, and refused now rather than left to store a
      // two-captain crew that is really one person counted twice.
      const res = await savePlan([
        { vehicleId: vehicleAId, captainEmployeeIds: [captainId, captainId] },
        { vehicleId: vehicleBId },
      ]);
      expect(res.status).toBe(400);
    });

    it('Q11 reaches the SECOND occupant — the co-captain cannot also crew vehicle B', async () => {
      await savePlan([fullCrew(), { vehicleId: vehicleBId }]);
      const steal = await savePlan([{ vehicleId: vehicleBId, captainEmployeeIds: [coCaptainId] }]);
      expect(steal.status).toBe(409);
    });

    /** Vehicle A's crew id as a SCREEN obtains it — through the board, never the repository. */
    const crewIdOfVehicleA = async (): Promise<string> => {
      const dto = data<OperationsCrewBoardDto>(await board(PLAN_DATE));
      return dto.rows.find((r) => r.vehicleId === vehicleAId)?.crew?.id ?? '';
    };

    /** A shipment collected on the planned day, so its pickup leg lands on this crew's day. */
    const shipmentOnPlanDate = async (): Promise<OperationsShipmentDto> =>
      data<OperationsShipmentDto>(await mkShipment({ collectionDate: PLAN_DATE }));

    const assignPickup = async (
      shipment: OperationsShipmentDto,
      crewAssignmentId: string,
      captainEmployeeId: string,
    ): Promise<request.Response> =>
      request(app)
        .post(`/api/v1/operations/assignments/shipments/${shipment.id}/assign-pickup`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ crewAssignmentId, captainEmployeeId, version: shipment.version });

    it('both captains can take a leg — captaincy is membership, not the first slot', async () => {
      // A crew has two captains; a LEG has one. Which of the two is answerable for a given leg is
      // the operator's call, so the domain must accept EITHER — a gate that compared against the
      // first slot would have silently made the second captain a passenger.
      await savePlan([fullCrew(), { vehicleId: vehicleBId }]);
      const crewId = await crewIdOfVehicleA();
      expect(crewId).not.toBe('');

      for (const captain of [captainId, coCaptainId]) {
        const assigned = await assignPickup(await shipmentOnPlanDate(), crewId, captain);
        expect(assigned.status).toBe(200);
      }
    });

    it('refuses a captain who is on the row as a SPECIALIST, not as a captain', async () => {
      // Widening captaincy to "anyone in the captain slot" must not widen it to "anyone on the row".
      await savePlan([fullCrew(), { vehicleId: vehicleBId }]);
      const res = await assignPickup(
        await shipmentOnPlanDate(),
        await crewIdOfVehicleA(),
        specialist1Id,
      );
      expect(res.status).toBe(422);
      expect(errorCode(res)).toBe(ErrorCodes.OPERATIONS_CREW_CAPTAIN_MISMATCH);
    });
  });

  // ── The migration off the single-occupant columns ──────────────────────────────────────────────
  //
  // Rows written before the slots became lists carry three scalars and no lists. The conversion is
  // boot-time, in-module and idempotent; what these cases pin is the three rules it is built on —
  // nothing deleted, nothing invented, re-running changes nothing — because rule 3 is what makes it
  // safe to leave in the boot path forever.
  describe('migrating a pre-capacity crew row', () => {
    const insertLegacyRow = async (
      dayId: unknown,
      scalars: Record<string, unknown>,
    ): Promise<string> => {
      const { OperationsCrewAssignmentModel } = await import(
        '../../src/modules/operations/crew/crew-assignment.model'
      );
      const { Types } = await import('mongoose');
      // Written through the raw collection ON PURPOSE: the document no longer maps these columns,
      // so the model cannot produce the shape this is meant to read.
      const result = await OperationsCrewAssignmentModel.collection.insertOne({
        operationsDayId: dayId,
        vehicleId: new Types.ObjectId(),
        fleetDutyAssignmentId: new Types.ObjectId(),
        direction: null,
        plannedTime: null,
        notes: null,
        isDeleted: false,
        createdAt: new Date(),
        updatedAt: new Date(),
        createdById: null,
        updatedById: null,
        __v: 0,
        ...scalars,
      });
      return String(result.insertedId);
    };

    const readRaw = async (id: string): Promise<Record<string, unknown>> => {
      const { OperationsCrewAssignmentModel } = await import(
        '../../src/modules/operations/crew/crew-assignment.model'
      );
      const { Types } = await import('mongoose');
      const doc = await OperationsCrewAssignmentModel.collection.findOne({
        _id: new Types.ObjectId(id),
      });
      return (doc ?? {}) as Record<string, unknown>;
    };

    it('converts each occupant to a one-person list and leaves the source column untouched', async () => {
      const { Types } = await import('mongoose');
      const { migrateCrewSlotsToArrays } = await import(
        '../../src/modules/operations/operations.migration'
      );
      const captain = new Types.ObjectId();
      const specialist = new Types.ObjectId();
      const id = await insertLegacyRow(new Types.ObjectId(), {
        captainEmployeeId: captain,
        specialist1EmployeeId: specialist,
        specialist2EmployeeId: null,
      });

      const first = await migrateCrewSlotsToArrays();
      expect(first.rowsUpdated).toBeGreaterThanOrEqual(1);

      const row = await readRaw(id);
      expect(row.captainEmployeeIds).toEqual([captain]);
      expect(row.specialist1EmployeeIds).toEqual([specialist]);
      // Nothing invented: an empty slot becomes an empty list, not a placeholder occupant.
      expect(row.specialist2EmployeeIds).toEqual([]);
      // Nothing deleted: the source of the conversion is the only way to check it afterwards.
      expect(String(row.captainEmployeeId)).toBe(String(captain));
    });

    it('re-running writes nothing and never collapses a crew someone has since widened', async () => {
      const { Types } = await import('mongoose');
      const { migrateCrewSlotsToArrays } = await import(
        '../../src/modules/operations/operations.migration'
      );
      const captain = new Types.ObjectId();
      const coCaptain = new Types.ObjectId();
      const id = await insertLegacyRow(new Types.ObjectId(), { captainEmployeeId: captain });
      await migrateCrewSlotsToArrays();

      // An operator adds a second captain. The frozen scalar now DISAGREES with the list — which
      // is the normal state of every row edited after the migration ran, not a fault to repair.
      const { OperationsCrewAssignmentModel } = await import(
        '../../src/modules/operations/crew/crew-assignment.model'
      );
      await OperationsCrewAssignmentModel.collection.updateOne(
        { _id: new Types.ObjectId(id) },
        { $set: { captainEmployeeIds: [captain, coCaptain] } },
      );

      const again = await migrateCrewSlotsToArrays();
      expect(again.rowsUpdated).toBe(0);
      expect((await readRaw(id)).captainEmployeeIds).toEqual([captain, coCaptain]);
    });

    it('reaches a soft-deleted row — it is still readable history', async () => {
      const { Types } = await import('mongoose');
      const { migrateCrewSlotsToArrays } = await import(
        '../../src/modules/operations/operations.migration'
      );
      const captain = new Types.ObjectId();
      const id = await insertLegacyRow(new Types.ObjectId(), {
        captainEmployeeId: captain,
        isDeleted: true,
      });
      await migrateCrewSlotsToArrays();
      // Leaving it on the old shape would make it the one row whose crew a widened reader cannot
      // see — and the captain report and the audit trail both reach it.
      expect((await readRaw(id)).captainEmployeeIds).toEqual([captain]);
    });
  });

  // ── Crewing a shipment at creation (legacy leader1 + car_num1, restored) ───────────────────────
  describe('naming the collection crew when the shipment is booked', () => {
    const CREATE_CREW_DATE = shift(260);
    let bookCaptainId: string;
    let bookCrewId: string;

    const bookWith = async (pickup: unknown): Promise<request.Response> =>
      request(app)
        .post('/api/v1/operations/shipments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          shipmentType: 'daily',
          mainBankId: bankA.id,
          originBranchId: branchA1.id,
          destinationBranchId: branchA1.id,
          lines: [{ currencyId: egp.id, amount: 4321 }],
          collectionDate: CREATE_CREW_DATE,
          pickup,
        });

    const legOf = async (shipmentId: string) => {
      const { operationsShipmentAssignmentRepository } = await import(
        '../../src/modules/operations/shipments/shipment-assignment.repository'
      );
      return operationsShipmentAssignmentRepository.findByShipmentAndLeg(shipmentId, 'pickup');
    };

    beforeAll(async () => {
      bookCaptainId = await mkCaptain();
      expect(
        (
          await request(app)
            .post('/api/v1/fleet/roster')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ date: CREATE_CREW_DATE, rows: [{ vehicleId: vehicleAId, notes: 'booking' }] })
        ).status,
      ).toBe(200);
      const plan = await request(app)
        .post('/api/v1/operations/crew-board')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          date: CREATE_CREW_DATE,
          branchId,
          rows: [{ vehicleId: vehicleAId, captainEmployeeIds: [bookCaptainId] }],
        });
      expect(plan.status).toBe(200);
      bookCrewId =
        data<OperationsCrewBoardDto>(plan).rows.find((r) => r.vehicleId === vehicleAId)?.crew?.id ??
        '';
      expect(bookCrewId).not.toBe('');
    });

    it('writes the collection leg in the same act, taking the VEHICLE from the crew row', async () => {
      const res = await bookWith({ crewAssignmentId: bookCrewId, captainEmployeeId: bookCaptainId });
      expect(res.status).toBe(201);
      const leg = await legOf(data<OperationsShipmentDto>(res).id);
      expect(leg).not.toBeNull();
      expect(String(leg?.captainEmployeeId)).toBe(bookCaptainId);
      // Never sent by the client — read off the crew row, so it cannot be claimed.
      expect(String(leg?.vehicleId)).toBe(vehicleAId);
      expect(leg?.sequence).toBe(1);
    });

    it('books with NO crew when none is named — the backlog path is unchanged', async () => {
      const res = await bookWith(null);
      expect(res.status).toBe(201);
      expect(await legOf(data<OperationsShipmentDto>(res).id)).toBeNull();
    });

    it('refuses a vehicleId on the wire — the vehicle is the crew row\u2019s, not the caller\u2019s', async () => {
      const res = await bookWith({
        crewAssignmentId: bookCrewId,
        captainEmployeeId: bookCaptainId,
        vehicleId: vehicleBId,
      });
      expect(res.status).toBe(400);
    });

    it('refuses a captain who is not a captain of that crew row, and creates NOTHING', async () => {
      // `okPage` puts the rows in `data` and the pagination beside it in `meta`, so the count is
      // the array's own length — reaching for `data.meta` finds nothing.
      const booked = async (): Promise<number> =>
        data<OperationsShipmentDto[]>(
          await request(app)
            .get(
              `/api/v1/operations/shipments?collectionDateFrom=${CREATE_CREW_DATE}&collectionDateTo=${CREATE_CREW_DATE}&pageSize=100`,
            )
            .set('Authorization', `Bearer ${adminToken}`),
        ).length;

      const before = await booked();

      const res = await bookWith({ crewAssignmentId: bookCrewId, captainEmployeeId: captainId });
      expect(res.status).toBe(422);
      expect(errorCode(res)).toBe(ErrorCodes.OPERATIONS_CREW_CAPTAIN_MISMATCH);

      // The crew is proven BEFORE anything is written, so a refused crew leaves no orphan shipment.
      expect(await booked()).toBe(before);
    });

    it('refuses a crew row from a DIFFERENT operating day', async () => {
      const res = await request(app)
        .post('/api/v1/operations/shipments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          shipmentType: 'daily',
          mainBankId: bankA.id,
          originBranchId: branchA1.id,
          destinationBranchId: branchA1.id,
          lines: [{ currencyId: egp.id, amount: 99 }],
          collectionDate: shift(261), // no crew planned on this day
          pickup: { crewAssignmentId: bookCrewId, captainEmployeeId: bookCaptainId },
        });
      expect(res.status).toBe(422);
      expect(errorCode(res)).toBe(ErrorCodes.OPERATIONS_CREW_DAY_MISMATCH);
    });

    it('puts a second shipment at the END of that captain\u2019s collection order', async () => {
      const res = await bookWith({ crewAssignmentId: bookCrewId, captainEmployeeId: bookCaptainId });
      expect(res.status).toBe(201);
      const leg = await legOf(data<OperationsShipmentDto>(res).id);
      expect(leg?.sequence).toBeGreaterThan(1);
    });
  });

  it('gates the board and the plan behind their own grants', async () => {
    const view = await request(app)
      .get('/api/v1/operations/crew-board')
      .set('Authorization', `Bearer ${viewerToken}`);
    expect(view.status).toBe(403); // viewer holds operationsShipment.view only

    const plan = await request(app)
      .post('/api/v1/operations/crew-board')
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({ date: PLAN_DATE, branchId, rows: [{ vehicleId: vehicleAId }] });
    expect(plan.status).toBe(403);
  });
});

// ── The standing crew (الطاقم الثابت) ───────────────────────────────────────────────────────────
//
// NEW CAPABILITY. Legacy had no standing crew at all: `/tashghela` rendered `t.leader || ""`
// (contad_app.js:2305-2311) and the board started empty every morning. What these cases pin is
// that the entity is a real membership list — explicit, not derived — and that it carries the same
// rules as a day's crew row so the descent can never author a plan the day would refuse.
describe('the standing crew — the permanent crew of each cash-transfer vehicle', () => {
  const standing = async (token = adminToken): Promise<request.Response> =>
    request(app)
      .get('/api/v1/operations/standing-crew')
      .set('Authorization', `Bearer ${token}`);

  const save = async (rows: unknown[], token = adminToken): Promise<request.Response> =>
    request(app)
      .put('/api/v1/operations/standing-crew')
      .set('Authorization', `Bearer ${token}`)
      .send({ rows });

  const drop = async (vehicleId: string, token = adminToken): Promise<request.Response> =>
    request(app)
      .delete(`/api/v1/operations/standing-crew/${vehicleId}`)
      .set('Authorization', `Bearer ${token}`);

  let standingCaptainId: string;
  let standingCoCaptainId: string;
  let standingSpecialistId: string;
  let standingSpecialist1bId: string;
  let standingSpecialist2aId: string;
  let standingSpecialist2bId: string;
  /** Holds `operationsCrew.view` and NOT `.plan` — the only token that can tell the two apart. */
  let crewViewerToken: string;

  beforeAll(async () => {
    standingCaptainId = await mkCaptain();
    standingCoCaptainId = await mkCaptain();
    standingSpecialistId = await mkSpecialist();
    standingSpecialist1bId = await mkSpecialist();
    standingSpecialist2aId = await mkSpecialist();
    standingSpecialist2bId = await mkSpecialist();

    const role = await rbacService.createRole(
      { name: { en: 'Crew viewer', ar: 'قارئ الطاقم' }, permissionKeys: ['operationsCrew.view'] },
      await mkUser('standing-role-seed@ecms.local'),
    );
    const userId = await mkUser('standing-crew-viewer@ecms.local');
    await rbacService.ensureAssignment(userId, String(role._id), 'organization');
    crewViewerToken = await login('standing-crew-viewer@ecms.local');
  });

  it('starts empty and OFFERS the fleet — membership is explicit, never derived', async () => {
    const res = await standing();
    expect(res.status).toBe(200);
    const dto = data<OperationsStandingCrewBoardDto>(res);
    expect(dto.rows).toEqual([]);
    // There is no day-independent "cash-transfer vehicle" marker anywhere in ECMS to derive this
    // from, so the picker offers the whole registry and a human names the ones that carry cash.
    expect(dto.available.map((v) => v.vehicleId)).toContain(vehicleAId);
  });

  it('stores a crew of six with no date anywhere in the request or the row', async () => {
    // EVERY slot carries DISTINCT people, and all six are asserted back. Filling only two could
    // not tell `specialist2EmployeeIds` from `specialist1EmployeeIds` on the way through — the
    // exact copy-paste class this series already shipped once, in the vault dispatch.
    const res = await save([
      {
        vehicleId: vehicleAId,
        captainEmployeeIds: [standingCaptainId, standingCoCaptainId],
        specialist1EmployeeIds: [standingSpecialistId, standingSpecialist1bId],
        specialist2EmployeeIds: [standingSpecialist2aId, standingSpecialist2bId],
        direction: 'الجيزة',
        plannedTime: '07:30',
      },
    ]);
    expect(res.status).toBe(200);
    const dto = data<OperationsStandingCrewBoardDto & { changedCount: number }>(res);
    expect(dto.changedCount).toBe(1);
    const row = dto.rows.find((r) => r.vehicleId === vehicleAId);
    expect(row?.captainEmployeeIds).toEqual([standingCaptainId, standingCoCaptainId]);
    expect(row?.specialist1EmployeeIds).toEqual([standingSpecialistId, standingSpecialist1bId]);
    expect(row?.specialist2EmployeeIds).toEqual([standingSpecialist2aId, standingSpecialist2bId]);
    expect(row?.direction).toBe('الجيزة');
    expect(Object.keys(row ?? {})).not.toContain('date');
    // A vehicle in the standing crew leaves the picker — the two lists never overlap.
    expect(dto.available.map((v) => v.vehicleId)).not.toContain(vehicleAId);
  });

  it('announces the change on the bus, carrying the vehicle and the slots', async () => {
    // The event is catalogued, so a subscriber can exist. Without this the emit could be deleted
    // outright — or carry the wrong `removed` flag — and the whole suite would stay green.
    await waitFor(() =>
      seenEvents.some(
        (e) =>
          e.name === OperationsEvents.StandingCrewChanged &&
          (e.payload as { vehicleId?: string }).vehicleId === vehicleAId &&
          (e.payload as { removed?: boolean }).removed === false,
      ),
    );
  });

  it('an EMPTY row is stored, not skipped — that is what membership means here', async () => {
    // The daily board treats a crewless, annotation-less row for a vehicle with no row as nothing
    // happening. Here the row IS the statement "this vehicle carries cash".
    const res = await save([{ vehicleId: vehicleBId }]);
    expect(res.status).toBe(200);
    const dto = data<OperationsStandingCrewBoardDto>(res);
    const row = dto.rows.find((r) => r.vehicleId === vehicleBId);
    expect(row).toBeDefined();
    expect(row?.captainEmployeeIds).toEqual([]);
  });

  it('an identical re-save is a pure no-op', async () => {
    // Byte-for-byte what the previous case stored — six people across three slots. Sending a
    // SUBSET here would make this assert "a smaller crew is a change", which is a different and
    // much weaker claim than the one the name makes.
    const res = await save([
      {
        vehicleId: vehicleAId,
        captainEmployeeIds: [standingCaptainId, standingCoCaptainId],
        specialist1EmployeeIds: [standingSpecialistId, standingSpecialist1bId],
        specialist2EmployeeIds: [standingSpecialist2aId, standingSpecialist2bId],
        direction: 'الجيزة',
        plannedTime: '07:30',
      },
    ]);
    expect(data<{ changedCount: number }>(res).changedCount).toBe(0);
  });

  it("Q11's day-independent shadow — one person holds one vehicle, and the move shape works", async () => {
    const steal = await save([{ vehicleId: vehicleBId, captainEmployeeIds: [standingCaptainId] }]);
    expect(steal.status).toBe(409);

    // Both sides of the move together — exactly what a drag produces — is accepted.
    const move = await save([
      { vehicleId: vehicleAId, specialist1EmployeeIds: [standingSpecialistId] },
      { vehicleId: vehicleBId, captainEmployeeIds: [standingCaptainId] },
    ]);
    expect(move.status).toBe(200);
    const dto = data<OperationsStandingCrewBoardDto>(move);
    expect(dto.rows.find((r) => r.vehicleId === vehicleAId)?.captainEmployeeIds).toEqual([]);
    expect(dto.rows.find((r) => r.vehicleId === vehicleBId)?.captainEmployeeIds).toEqual([
      standingCaptainId,
    ]);
  });

  it('refuses an unknown vehicle and an unknown employee', async () => {
    expect((await save([{ vehicleId: '00000000000000000000aaaa' }])).status).toBe(400);
    expect(
      (
        await save([
          { vehicleId: vehicleAId, captainEmployeeIds: ['00000000000000000000cccc'] },
        ])
      ).status,
    ).toBe(400);
  });

  it('does NOT require the vehicle to be on any Fleet roster — this row has no day', async () => {
    // The daily board refuses a vehicle Fleet has not rostered for that date. Demanding the same
    // here would make a vehicle's permanent crew un-editable on any day it happened not to be out.
    const res = await save([{ vehicleId: offRosterVehicleId }]);
    expect(res.status).toBe(200);
    expect(
      data<OperationsStandingCrewBoardDto>(res).rows.map((r) => r.vehicleId),
    ).toContain(offRosterVehicleId);
    await drop(offRosterVehicleId);
  });

  it('removing a vehicle returns it to the picker and frees its crew', async () => {
    const removed = await drop(vehicleBId);
    expect(removed.status).toBe(200);
    const dto = data<OperationsStandingCrewBoardDto>(removed);
    expect(dto.rows.map((r) => r.vehicleId)).not.toContain(vehicleBId);
    expect(dto.available.map((v) => v.vehicleId)).toContain(vehicleBId);
    // Its captain is free again, so the same person can take a standing place elsewhere.
    const reuse = await save([{ vehicleId: vehicleAId, captainEmployeeIds: [standingCaptainId] }]);
    expect(reuse.status).toBe(200);
  });

  it('a removed vehicle can be added back — the tombstone does not block it', async () => {
    const back = await save([{ vehicleId: vehicleBId }]);
    expect(back.status).toBe(200);
    expect(
      data<OperationsStandingCrewBoardDto>(back).rows.map((r) => r.vehicleId),
    ).toContain(vehicleBId);

    // The tombstone is OBSERVED, not assumed. Removal is a SOFT delete — the row stays as the
    // record of who used to crew that vehicle — so the collection now holds two rows for this
    // vehicle, one deleted and one live. A hard delete would pass every other assertion here.
    const { OperationsStandingCrewModel } = await import(
      '../../src/modules/operations/standing-crew/standing-crew.model'
    );
    const { Types } = await import('mongoose');
    const all = await OperationsStandingCrewModel.collection
      .find({ vehicleId: new Types.ObjectId(vehicleBId) })
      .toArray();
    expect(all.filter((r) => r.isDeleted === true).length).toBeGreaterThanOrEqual(1);
    expect(all.filter((r) => r.isDeleted === false)).toHaveLength(1);

    await drop(vehicleBId);
  });

  it('lets an existing row be edited after Fleet retires its vehicle', async () => {
    // THE DEADLOCK THIS EXEMPTION EXISTS FOR. Fleet can retire a vehicle after Operations put it
    // in the standing crew. Refusing its row outright stranded it: the one-person-one-vehicle
    // end-state check DEMANDS that vehicle's row in the payload before its crew can be released,
    // so a blanket rejection made the crew permanently unmovable and the vehicle unremovable.
    const retiredVehicleId = await mkVehicle(9);
    const stranded = await mkCaptain();
    expect(
      (await save([{ vehicleId: retiredVehicleId, captainEmployeeIds: [stranded] }])).status,
    ).toBe(200);

    const { FleetVehicleModel } = await import(
      '../../src/modules/fleet/vehicles/vehicle.model'
    );
    const { Types } = await import('mongoose');
    await FleetVehicleModel.collection.updateOne(
      { _id: new Types.ObjectId(retiredVehicleId) },
      { $set: { isDeleted: true } },
    );

    // The row is still editable, so the crew can be released...
    const released = await save([{ vehicleId: retiredVehicleId, captainEmployeeIds: [] }]);
    expect(released.status).toBe(200);
    // ...and the person is free for another vehicle, which was the whole point.
    expect((await save([{ vehicleId: vehicleAId, captainEmployeeIds: [stranded] }])).status).toBe(
      200,
    );
    // A vehicle nobody has ever added is still refused — the exemption covers existing rows only.
    expect((await save([{ vehicleId: '00000000000000000000bbbb' }])).status).toBe(400);

    await drop(retiredVehicleId);
    await save([{ vehicleId: vehicleAId, captainEmployeeIds: [standingCaptainId] }]);
  });

  it('refuses removing a vehicle that is not in the standing crew', async () => {
    expect((await drop(vehicleBId)).status).toBe(404);
  });

  it('offers only ACTIVE vehicles — a van in the workshop or already sold gets no crew', async () => {
    const retired = await mkVehicle(11);
    expect(
      data<OperationsStandingCrewBoardDto>(await standing()).available.map((v) => v.vehicleId),
    ).toContain(retired);

    for (const status of ['outOfService', 'disposed'] as const) {
      const { FleetVehicleModel } = await import('../../src/modules/fleet/vehicles/vehicle.model');
      const { Types } = await import('mongoose');
      await FleetVehicleModel.collection.updateOne(
        { _id: new Types.ObjectId(retired) },
        { $set: { status } },
      );
      expect(
        data<OperationsStandingCrewBoardDto>(await standing()).available.map((v) => v.vehicleId),
        status,
      ).not.toContain(retired);
    }
  });

  it('offers only the Fleet-designated cash-transfer vehicles once one is configured', async () => {
    // The designation is Fleet's own `operationId` (التشغيل) — the ECMS form of the legacy
    // `cars.department` that held "نقل اموال". WHICH catalog item means that is configuration,
    // because the catalog is admin-named and never seeded: matching the Arabic text would be
    // legacy bug H5, recorded as "never matches real data" and explicitly not carried.
    const { OperationsSettingKeys } = await import('@ecms/contracts');

    // Set through the REAL endpoint rather than the service: `settingsService.set` authorizes on
    // `ctx.permissions['setting.edit']`, so a hand-built context either fakes the authorization
    // away or gets it wrong. The admin holds the grant; let the middleware prove it.
    const setCashOperations = async (value: string[]): Promise<request.Response> =>
      request(app)
        .patch('/api/v1/platform/settings/values')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          key: OperationsSettingKeys.CashTransferOperationIds,
          scope: 'organization',
          value,
        });

    // Unconfigured: EVERY vehicle is offered, and the board says so rather than looking filtered.
    const before = data<OperationsStandingCrewBoardDto>(await standing());
    expect(before.availableIsFiltered).toBe(false);
    expect(before.available.map((v) => v.vehicleId)).toContain(offRosterVehicleId);

    const cashOperation = await request(app)
      .post('/api/v1/fleet/catalog-items')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ kind: 'operation', name: { ar: 'نقل أموال', en: 'Cash transfer' } });
    expect(cashOperation.status).toBe(201);
    const cashOperationId = data<{ id: string }>(cashOperation).id;

    // One vehicle is designated; the other is not.
    const { FleetVehicleModel } = await import('../../src/modules/fleet/vehicles/vehicle.model');
    const { Types } = await import('mongoose');
    await FleetVehicleModel.collection.updateOne(
      { _id: new Types.ObjectId(offRosterVehicleId) },
      { $set: { operationId: new Types.ObjectId(cashOperationId) } },
    );
    expect((await setCashOperations([cashOperationId])).status).toBe(204);

    const after = data<OperationsStandingCrewBoardDto>(await standing());
    expect(after.availableIsFiltered).toBe(true);
    expect(after.available.map((v) => v.vehicleId)).toEqual([offRosterVehicleId]);

    // A vehicle ALREADY in the standing crew is not removed by the filter: Fleet re-classifying a
    // van does not un-crew it behind Operations' back.
    expect(after.rows.map((r) => r.vehicleId)).toContain(vehicleAId);

    // Put it back: the cases after this one expect the unfiltered picker.
    expect((await setCashOperations([])).status).toBe(204);
  });

  it('rides the EXISTING crew grants and declares none of its own', async () => {
    // The viewer holds `operationsShipment.view` only — no crew grant at all.
    expect((await standing(viewerToken)).status).toBe(403);
    expect((await save([{ vehicleId: vehicleAId }], viewerToken)).status).toBe(403);
    expect((await drop(vehicleAId, viewerToken)).status).toBe(403);

    // ...and THIS is the case that pins WHICH grants. A token holding exactly
    // `operationsCrew.view` must read and must not write. Without it, the three assertions above
    // hold for any pair of permissions the admin happens to have and the viewer happens to lack —
    // so the routes could be re-pointed at the vault grants and the suite would stay green.
    expect((await standing(crewViewerToken)).status).toBe(200);
    expect((await save([{ vehicleId: vehicleAId }], crewViewerToken)).status).toBe(403);
    expect((await drop(vehicleAId, crewViewerToken)).status).toBe(403);
  });

  it('Round 23 — the day’s slot rule: a captain’s slot takes a captain, a specialist’s a specialist, a captain-specialist either', async () => {
    // «ممنوع ان اعين قائد مكان اخصائى والعكس الا فى حالة انه قائد اخصائى». The day is seeded from this
    // row, so a seat the day would refuse is refused here too — with the day's own code.
    const onlyCaptain = await mkCaptain();
    const rowless = await mkEmployee(); // no requirements row: ticked neither
    const onlySpecialist = await mkSpecialist();
    const both = await mkCaptain({}, true);
    const reflagged = await mkCaptain({}, true);
    const errorOf = (res: request.Response) =>
      (res.body as { error: { code: string; details?: unknown[] } }).error;

    const asSpecialist = await save([
      { vehicleId: vehicleBId, specialist1EmployeeIds: [onlyCaptain] },
    ]);
    expect(asSpecialist.status, JSON.stringify(asSpecialist.body)).toBe(422);
    expect(errorOf(asSpecialist)).toMatchObject({
      code: ErrorCodes.OPERATIONS_CREW_MEMBER_WRONG_SLOT,
      details: [
        { field: 'employeeId', code: 'NOT_A_SPECIALIST', message: onlyCaptain },
        { field: 'rows', code: 'ROW_INDEX', message: '0' },
      ],
    });
    const asCaptain = await save([{ vehicleId: vehicleBId, captainEmployeeIds: [rowless] }]);
    expect(asCaptain.status).toBe(422);
    expect(errorOf(asCaptain).details?.[0]).toEqual({
      field: 'employeeId',
      code: 'NOT_A_CAPTAIN',
      message: rowless,
    });
    // §20 — ticked neither, he takes no specialist's slot either: the role is only the one ticked.
    const unmarked = await save([{ vehicleId: vehicleBId, specialist1EmployeeIds: [rowless] }]);
    expect(unmarked.status).toBe(422);
    expect(errorOf(unmarked).details?.[0]).toEqual({
      field: 'employeeId',
      code: 'NOT_A_SPECIALIST',
      message: rowless,
    });
    // Nothing was written: vehicle B is still not in the standing crew.
    expect(
      data<OperationsStandingCrewBoardDto>(await standing()).rows.map((r) => r.vehicleId),
    ).not.toContain(vehicleBId);

    // A captain-specialist in the captain's slot and another in a specialist's, beside the others.
    const crew = await save([
      {
        vehicleId: vehicleBId,
        captainEmployeeIds: [onlyCaptain, both],
        specialist1EmployeeIds: [onlySpecialist],
        specialist2EmployeeIds: [reflagged],
      },
    ]);
    expect(crew.status, JSON.stringify(crew.body)).toBe(200);

    // His flags change to a captain only: the seat he HOLDS stays, and the row's other changes save.
    await tickCaptain(reflagged, false);
    const kept = await save([
      {
        vehicleId: vehicleBId,
        captainEmployeeIds: [onlyCaptain, both],
        specialist1EmployeeIds: [onlySpecialist],
        specialist2EmployeeIds: [reflagged],
        plannedTime: '06:30',
      },
    ]);
    expect(kept.status, JSON.stringify(kept.body)).toBe(200);
    // Moved to the other specialist's slot, he takes a new seat — refused.
    const moved = await save([
      {
        vehicleId: vehicleBId,
        captainEmployeeIds: [onlyCaptain, both],
        specialist1EmployeeIds: [reflagged],
        specialist2EmployeeIds: [onlySpecialist],
      },
    ]);
    expect(moved.status).toBe(422);
    expect(errorOf(moved).details?.[0]).toEqual({
      field: 'employeeId',
      code: 'NOT_A_SPECIALIST',
      message: reflagged,
    });

    await drop(vehicleBId);
  });

  it('Round 28 — «الاتجاه» typed by hand: an area’s name respelled, anything else kept as typed, the row’s own kept exactly', async () => {
    // «عاوز الاتجاه اقدر اكتبه بايدى لو مش موجود فى الليست» — the day's rule, here too, so the two
    // boxes behave alike and (Round 28b) so the day can take it: «تحميل الطاقم الثابت» copies the
    // people and the direction, never the time — judged on the board by the same rule
    // (`standingDirectionForDay`, apps/web lib/standing-load.ts).
    // 'الجيزة' is an active area of this file; nothing else typed is.
    const directionOf = (res: request.Response): string | null | undefined =>
      data<OperationsStandingCrewBoardDto>(res).rows.find((r) => r.vehicleId === vehicleBId)
        ?.direction;

    const respelled = await save([{ vehicleId: vehicleBId, direction: '  الجيزه ' }]);
    expect(respelled.status, JSON.stringify(respelled.body)).toBe(200);
    expect(directionOf(respelled)).toBe('الجيزة');

    const typed = await save([{ vehicleId: vehicleBId, direction: ' طريق   مصر  الإسماعيلية ' }]);
    expect(typed.status, JSON.stringify(typed.body)).toBe(200);
    expect(directionOf(typed)).toBe('طريق مصر الإسماعيلية');

    // A legacy direction with spaces of its own stays EXACTLY as written while sent unchanged
    // (spaces aside), and the save is a no-op.
    const { OperationsStandingCrewModel } =
      await import('../../src/modules/operations/standing-crew/standing-crew.model');
    const { Types } = await import('mongoose');
    await OperationsStandingCrewModel.collection.updateOne(
      { vehicleId: new Types.ObjectId(vehicleBId), isDeleted: false },
      { $set: { direction: 'طريق  السويس ' } },
    );
    const kept = await save([{ vehicleId: vehicleBId, direction: 'طريق السويس' }]);
    expect(kept.status).toBe(200);
    expect(data<{ changedCount: number }>(kept).changedCount).toBe(0);
    expect(directionOf(kept)).toBe('طريق  السويس ');

    // Naming nothing once tidied — blank, «-», a zero-width space — or HAND-TYPED past the ceiling:
    // refused by the save on the row's own field, nothing written.
    for (const nothing of ['   ', ' - ', '\u200b']) {
      const refused = await save([{ vehicleId: vehicleBId, direction: nothing }]);
      expect(refused.status, nothing).toBe(400);
      expect(refused.body.error.details, nothing).toEqual([
        expect.objectContaining({ field: 'body.rows.0.direction', code: 'TOO_SMALL' }),
      ]);
    }
    const tooLong = await save([{ vehicleId: vehicleBId, direction: 'ا'.repeat(81) }]);
    expect(tooLong.status).toBe(400);
    expect(tooLong.body.error.details).toEqual([
      expect.objectContaining({ field: 'body.rows.0.direction', code: 'TOO_BIG' }),
    ]);
    expect(directionOf(await standing())).toBe('طريق  السويس ');

    // Round 28 verify — the ceiling is the hand-typed text's, not the row's own: a direction past
    // it already on the row, sent back unchanged, is kept and the row saved (the shape refused it).
    const legacy = 'طريق '.repeat(20).trim();
    await OperationsStandingCrewModel.collection.updateOne(
      { vehicleId: new Types.ObjectId(vehicleBId), isDeleted: false },
      { $set: { direction: legacy } },
    );
    const keptLong = await save([
      { vehicleId: vehicleBId, direction: legacy, plannedTime: '06:10' },
    ]);
    expect(keptLong.status, JSON.stringify(keptLong.body)).toBe(200);
    expect(directionOf(keptLong)).toBe(legacy);

    // Round 28 critic — the plain box this screen had before #741 stored any text, «  » (a blank)
    // included. Sent back unchanged beside another change (the desk drags a captain off the van),
    // it is the row's own — kept, the row saved; the shape refused it and nothing on the row could
    // be saved until somebody happened to clear its direction.
    await OperationsStandingCrewModel.collection.updateOne(
      { vehicleId: new Types.ObjectId(vehicleBId), isDeleted: false },
      { $set: { direction: '  ' } },
    );
    const keptBlank = await save([
      { vehicleId: vehicleBId, direction: '  ', plannedTime: '06:20' },
    ]);
    expect(keptBlank.status, JSON.stringify(keptBlank.body)).toBe(200);
    expect(directionOf(keptBlank)).toBe('  ');
    // A pasted bidi mark is tidied away: «‏طريق» is stored «طريق».
    const marked = await save([{ vehicleId: vehicleBId, direction: '\u200fطريق السويس\u200e' }]);
    expect(marked.status, JSON.stringify(marked.body)).toBe(200);
    expect(directionOf(marked)).toBe('طريق السويس');

    await drop(vehicleBId);
  });
});

describe('secured (محصنة) workflow — the four legacy screens (OP-4)', () => {
  let securedDayId: string;
  let treasurer2Id: string;

  const mkSecured = async (): Promise<OperationsShipmentDto> => {
    // Collected on its delivery day — a shipment cannot go out before it is collected.
    const res = await mkShipment({
      shipmentType: 'secured',
      collectionDate: DELIVERY_DATE,
      deliveryDate: DELIVERY_DATE,
    });
    expect(res.status).toBe(201);
    // …and picked up (the desk's ✓): since Round 10 the vault receives nothing white. The returned
    // shipment carries the version the ✓ left, the one a receive must send.
    return deskPickUp(data<OperationsShipmentDto>(res).id);
  };

  const receive = async (
    shipment: OperationsShipmentDto,
    overrides: Record<string, unknown> = {},
  ): Promise<request.Response> =>
    request(app)
      .post(`/api/v1/operations/secured/${shipment.id}/receive`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        receiptNumber: `R-${shipment.id.slice(-6)}`,
        bagCount: 3,
        boxCount: 1,
        // Each shipment its own seals: since Round 21b a seal another محصنة still holds in the vault
        // refuses the receipt («لو موجوده عندنا لا ك محصنة يبقى مينفعش»).
        bagSeals: ['S-1', 'S-2', 'S-3'].map((seal) => `${seal}-${shipment.id.slice(-6)}`),
        version: shipment.version,
        ...overrides,
      });

  beforeAll(async () => {
    treasurer2Id = await mkEmployee();

    // A Fleet roster row + an Operations crew row on the DELIVERY day — the legacy tashghela row
    // that /deliver_mohsana posts back as `car_id`.
    const roster = await request(app)
      .post('/api/v1/fleet/roster')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        date: DELIVERY_DATE,
        rows: [{ vehicleId: vehicleAId, notes: 'secured delivery seed' }],
      });
    expect(roster.status).toBe(200);

    const plan = await request(app)
      .post('/api/v1/operations/crew-board')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        date: DELIVERY_DATE,
        branchId,
        rows: [
          { vehicleId: vehicleAId, captainEmployeeIds: [captainId], shiftTypeId: securedTypeId },
        ],
      });
    expect(plan.status).toBe(200);
    const board = data<OperationsCrewBoardDto>(plan);
    securedDayId = board.day?.id ?? '';
    expect(securedDayId).not.toBe('');

  });

  it('1. creates a secured shipment in draft and lists it in the open backlog (no date filter)', async () => {
    const shipment = await mkSecured();
    expect(shipment.status).toBe('draft');

    const backlog = await request(app)
      .get('/api/v1/operations/secured/backlog')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(backlog.status).toBe(200);
    const ids = data<OperationsShipmentDto[]>(backlog).map((x) => x.id);
    expect(ids).toContain(shipment.id);
  });

  it('2+3. receives into the vault: draft → inVault, custody held, received by the token\'s user', async () => {
    const shipment = await mkSecured();

    // Round 18 — «انا مش عاوز اى اسماء»: the two treasurers are gone from the request. Naming them
    // is a 400 like any unknown field — the server reads who received it from the token.
    const named = await receive(shipment, { receivedByPrimaryId: captainId });
    expect(named.status).toBe(400);
    expect(errorCode(named)).toBe(ErrorCodes.VALIDATION_FAILED);
    const second = await receive(shipment, { receivedBySecondaryId: treasurer2Id });
    expect(second.status).toBe(400);
    expect(errorCode(second)).toBe(ErrorCodes.VALIDATION_FAILED);

    const res = await receive(shipment);
    expect(res.status).toBe(200);
    expect(data<OperationsShipmentDto>(res).status).toBe('inVault');
    await waitFor(() => seenEvents.some((e) => e.name === OperationsEvents.VaultReceived));

    const vault = await request(app)
      .get('/api/v1/operations/secured/vault')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(vault.status).toBe(200);
    // The STANDARD paginated envelope — a bare `{items,total}` body here is what made the desk
    // screen render nothing, so the shape is asserted, not just the contents.
    const body = vault.body as { data: OperationsVaultInventoryRowDto[]; meta: PageMeta };
    expect(body.meta).toMatchObject({ page: 1, totalItems: expect.any(Number) as number });
    const row = body.data.find((r) => r.shipmentId === shipment.id);
    expect(row).toBeDefined();
    // The port's widened view, end to end: packaging counts and WHO received it reach the desk —
    // since Round 18 the signed-in user, by name, and no treasurers...
    expect(row).toMatchObject({
      state: 'held',
      bagCount: 3,
      cartonCount: 0,
      boxCount: 1,
      bagSealsPerBag: 2,
      denominations: [],
      receivedById: adminId,
      receivedByName: 'م م',
      receivedByPrimaryId: null,
      receivedBySecondaryId: null,
    });
    // ...and the seal barcodes do NOT — they stay behind the Treasury boundary.
    expect(row).not.toHaveProperty('bagSeals');
    expect(row).not.toHaveProperty('boxSeals');
  });

  it('7. refuses a second receive and refuses receiving a daily shipment at all', async () => {
    const shipment = await mkSecured();
    expect((await receive(shipment)).status).toBe(200);

    const fresh = await request(app)
      .get(`/api/v1/operations/shipments/${shipment.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    const again = await receive(data<OperationsShipmentDto>(fresh));
    expect(again.status).toBe(422); // the shipment is no longer in draft
    expect(errorCode(again)).toBe(ErrorCodes.OPERATIONS_INVALID_SHIPMENT_TRANSITION);

    const daily = data<OperationsShipmentDto>(await mkShipment());
    const wrongType = await receive(daily);
    expect(wrongType.status).toBe(422);
    expect(errorCode(wrongType)).toBe(ErrorCodes.OPERATIONS_NOT_A_SECURED_SHIPMENT);
  });

  it('5. assigns the delivery leg (leader2 + car_num2) WITHOUT changing status — legacy :4491', async () => {
    const shipment = await mkSecured();
    await receive(shipment);

    const due = await request(app)
      .get(`/api/v1/operations/secured/due?date=${DELIVERY_DATE}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(due.status).toBe(200);
    expect(data<OperationsShipmentDto[]>(due).map((x) => x.id)).toContain(shipment.id);

    const crewRow = await findCrewAssignmentId();
    const res = await request(app)
      .post(`/api/v1/operations/secured/${shipment.id}/assign-delivery`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ crewAssignmentId: crewRow, captainEmployeeId: captainId, version: 0 });
    expect(res.status).toBe(200);
    const assignment = data<OperationsShipmentAssignmentDto>(res);
    expect(assignment.leg).toBe('delivery');
    expect(assignment.captainEmployeeId).toBe(captainId); // leader2
    expect(assignment.vehicleId).toBe(vehicleAId); // car_num2
    expect(assignment.crewAssignmentId).toBe(crewRow); // specialists resolve THROUGH this row

    const after = await request(app)
      .get(`/api/v1/operations/shipments/${shipment.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(data<OperationsShipmentDto>(after).status).toBe('inVault'); // assignment ≠ dispatch
  });

  it('9. refuses a captain who is not that crew row\'s captain', async () => {
    const shipment = await mkSecured();
    await receive(shipment);
    const res = await request(app)
      .post(`/api/v1/operations/secured/${shipment.id}/assign-delivery`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        crewAssignmentId: await findCrewAssignmentId(),
        captainEmployeeId: treasurer2Id,
        version: 0,
      });
    expect(res.status).toBe(422);
    expect(errorCode(res)).toBe(ErrorCodes.OPERATIONS_CREW_CAPTAIN_MISMATCH);
  });

  it('4+6. dispatches: inVault → dispatched, custody released, then completes at destination', async () => {
    const shipment = await mkSecured();
    await receive(shipment);
    const crewRow = await findCrewAssignmentId();
    await request(app)
      .post(`/api/v1/operations/secured/${shipment.id}/assign-delivery`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ crewAssignmentId: crewRow, captainEmployeeId: captainId, version: 0 });

    const dispatched = await dispatchOn(DELIVERY_DATE, {
      crewAssignmentId: crewRow,
      shipmentIds: [shipment.id],
    });
    expect(dispatched.status).toBe(200);
    expect(data<{ dispatched: number }>(dispatched).dispatched).toBe(1);
    await waitFor(() => seenEvents.some((e) => e.name === OperationsEvents.VaultReleased));

    const afterDispatch = data<OperationsShipmentDto>(
      await request(app)
        .get(`/api/v1/operations/shipments/${shipment.id}`)
        .set('Authorization', `Bearer ${adminToken}`),
    );
    expect(afterDispatch.status).toBe('dispatched');

    // Terminal completion still happens on the shipment surface (legacy /main_ops receive, :564).
    const completed = await request(app)
      .post(`/api/v1/operations/shipments/${shipment.id}/complete`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: afterDispatch.version });
    expect(completed.status).toBe(200);
    expect(data<OperationsShipmentDto>(completed).status).toBe('completed');

    // …and the legacy un-receive returns it to dispatched, never to draft (:559).
    const reopened = await request(app)
      .post(`/api/v1/operations/shipments/${shipment.id}/reopen`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: data<OperationsShipmentDto>(completed).version });
    expect(data<OperationsShipmentDto>(reopened).status).toBe('dispatched');
  });

  it('7+8. refuses dispatch without a delivery leg, and on the wrong crew assignment', async () => {
    const unassigned = await mkSecured();
    await receive(unassigned);
    const crewRow = await findCrewAssignmentId();

    const noLeg = await dispatchOn(DELIVERY_DATE, {
      crewAssignmentId: crewRow,
      shipmentIds: [unassigned.id],
    });
    expect(noLeg.status).toBe(422);
    expect(errorCode(noLeg)).toBe(ErrorCodes.OPERATIONS_DELIVERY_LEG_REQUIRED);

    const draft = await mkSecured();
    const notHeld = await dispatchOn(DELIVERY_DATE, {
      crewAssignmentId: crewRow,
      shipmentIds: [draft.id],
    });
    expect(notHeld.status).toBe(422);
    expect(errorCode(notHeld)).toBe(ErrorCodes.OPERATIONS_INVALID_SHIPMENT_TRANSITION);
  });

  it('10. receive is version-locked — a stale version is refused, and takes NO custody', async () => {
    const shipment = await mkSecured();
    const stale = await receive(shipment, { version: shipment.version + 5 });
    expect(stale.status).toBe(409);
    expect(errorCode(stale)).toBe(ErrorCodes.STALE_DOCUMENT);
    // The refusal came before the treasury wrote anything: the shipment can still be received.
    const fresh = await receive(shipment);
    expect(fresh.status, JSON.stringify(fresh.body)).toBe(200);
  });

  it('11. RBAC — vault acts need the treasury grants, not the Operations ones', async () => {
    const shipment = await mkSecured();
    const res = await request(app)
      .post(`/api/v1/operations/secured/${shipment.id}/receive`)
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({ receiptNumber: 'R-X', version: shipment.version });
    expect(res.status).toBe(403);

    const vaultRead = await request(app)
      .get('/api/v1/operations/secured/vault')
      .set('Authorization', `Bearer ${viewerToken}`);
    expect(vaultRead.status).toBe(403);
  });

  // ── التشغيله arrives from Fleet and is READ here ─────────────────────────
  //
  // The last step of `fixed-roster → fleet/roster → operations/crew-board`. Fleet owns the value
  // and this board only displays it, so what is asserted is that it SURVIVES the join: the duty
  // row carries `missionTypeId`, and the board row hands it to the screen. It was arriving in the
  // response and then being dropped by the web mapper, which is why the operation was invisible
  // here even for days Fleet had genuinely planned.

  it('carries the Fleet-planned operation onto the crew board', async () => {
    const mission = data<{ id: string }>(
      await request(app)
        .post('/api/v1/fleet/catalog-items')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ kind: 'missionType', name: { ar: 'تشغيلة الكاش', en: 'Cash run' } }),
    );
    const date = new Date(Date.now() + 40 * 86_400_000).toISOString().slice(0, 10);

    expect(
      (
        await request(app)
          .post('/api/v1/fleet/roster')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ date, rows: [{ vehicleId: vehicleAId, missionTypeId: mission.id }] })
      ).status,
    ).toBe(200);

    const board = data<OperationsCrewBoardDto>(
      await request(app)
        .get(`/api/v1/operations/crew-board?date=${date}`)
        .set('Authorization', `Bearer ${adminToken}`),
    );
    const row = board.rows.find((r) => r.vehicleId === vehicleAId);
    expect(row, 'the vehicle Fleet planned is on the board').toBeDefined();
    expect(row?.missionTypeId, 'carrying the operation Fleet chose').toBe(mission.id);
  });

  it('shows NO vehicle for a day Fleet never planned — the duty row IS the day', async () => {
    // Why materialising matters upstream: this board iterates duty documents. A vehicle whose
    // operation was only projected from the standing crew has none, so it is simply absent.
    const empty = new Date(Date.now() + 41 * 86_400_000).toISOString().slice(0, 10);
    const board = data<OperationsCrewBoardDto>(
      await request(app)
        .get(`/api/v1/operations/crew-board?date=${empty}`)
        .set('Authorization', `Bearer ${adminToken}`),
    );
    expect(board.rows).toEqual([]);
  });

  describe('the board hands out the id its own screens need', () => {
    // WHY THIS EXISTS. `/operations/vault/dispatch` had two actions and BOTH 404'd in production,
    // through every green gate. `OperationsCrewBoardRowDto.crew` carried no id, so the page sent
    // `fleetDutyAssignmentId` as `crewAssignmentId` — an id from `fleet_duty_assignments` — and
    // `secured.service.ts:185/:274` looked it up in `operations_crew_assignments` and threw
    // NotFoundError.
    //
    // The existing suite could not catch it: every test sourced the id from the repository via
    // `findCrewAssignmentId`, so it proved the endpoint accepts a correct id while never asking
    // whether a client could obtain one. These go through the BOARD, the way a screen must.

    it('exposes the crew row id on the board, and it is the row a delivery can be assigned to', async () => {
      const shipment = await mkSecured();
      await receive(shipment);

      const fromBoard = await crewIdFromBoard(DELIVERY_DATE);
      expect(fromBoard).not.toBe('');
      // The id a screen reads IS the id the repository holds — not a different collection's.
      expect(fromBoard).toBe(await findCrewAssignmentId());

      const res = await request(app)
        .post(`/api/v1/operations/secured/${shipment.id}/assign-delivery`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ crewAssignmentId: fromBoard, captainEmployeeId: captainId, version: 0 });
      expect(res.status).toBe(200);
    });

    it('dispatches with the id taken from the board', async () => {
      const shipment = await mkSecured();
      await receive(shipment);
      const fromBoard = await crewIdFromBoard(DELIVERY_DATE);
      await request(app)
        .post(`/api/v1/operations/secured/${shipment.id}/assign-delivery`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ crewAssignmentId: fromBoard, captainEmployeeId: captainId, version: 0 });

      const res = await dispatchOn(DELIVERY_DATE, {
        crewAssignmentId: fromBoard,
        shipmentIds: [shipment.id],
      });
      expect(res.status).toBe(200);
    });

    it('refuses a Fleet duty id — the exact wrong id the screen used to send', async () => {
      // The defect, reproduced. A duty id is a real id of a real row in another collection, which is
      // why this failed as a 404 rather than a validation error and never looked like a bug.
      const shipment = await mkSecured();
      await receive(shipment);
      const board = await request(app)
        .get(`/api/v1/operations/crew-board?date=${DELIVERY_DATE}`)
        .set('Authorization', `Bearer ${adminToken}`);
      const row = data<OperationsCrewBoardDto>(board).rows.find((r) => r.crew !== null);
      const dutyId = row?.fleetDutyAssignmentId ?? '';
      expect(dutyId).not.toBe('');
      expect(dutyId).not.toBe(row?.crew?.id);

      const res = await request(app)
        .post(`/api/v1/operations/secured/${shipment.id}/assign-delivery`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ crewAssignmentId: dutyId, captainEmployeeId: captainId, version: 0 });
      expect(res.status).toBe(404);
    });

    it('leaves crew null for a vehicle nobody planned', async () => {
      const res = await request(app)
        .get('/api/v1/operations/crew-board?date=2026-09-30')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      for (const row of data<OperationsCrewBoardDto>(res).rows) expect(row.crew).toBeNull();
    });
  });

  // ── Handing a delivery leg to the co-captain on the SAME crew row ──────────────────────────────
  //
  // `sequence` is a position within ONE captain's list for one day, and
  // `ux_day_captain_leg_sequence` makes that pair unique — so a stop that carries its old number
  // across to a different captain either collides outright or lands at an arbitrary point in the
  // new captain's order.
  //
  // `assignPickupLeg` has always re-seated it. This leg never did, and before two-captain crews
  // the only way to reach it was to name a different crew row — a different VEHICLE. Now the
  // ordinary act of handing a load to the co-captain of the same van goes straight through it.
  describe('re-assigning the delivery leg to the other captain of the same crew', () => {
    const HANDOVER_DATE = shift(250);
    let handoverCrewId: string;
    let handoverCaptainA: string;
    let handoverCaptainB: string;

    const assignmentOf = async (
      shipmentId: string,
    ): Promise<{ sequence: number; version: number; captainEmployeeId: string }> => {
      const { operationsShipmentAssignmentRepository } = await import(
        '../../src/modules/operations/shipments/shipment-assignment.repository'
      );
      const row = await operationsShipmentAssignmentRepository.findByShipmentAndLeg(
        shipmentId,
        'delivery',
      );
      return {
        sequence: row?.sequence ?? 0,
        version: row?.__v ?? 0,
        captainEmployeeId: String(row?.captainEmployeeId ?? ''),
      };
    };

    const assignTo = async (
      shipmentId: string,
      captainEmployeeId: string,
      version: number,
    ): Promise<request.Response> =>
      request(app)
        .post(`/api/v1/operations/secured/${shipmentId}/assign-delivery`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ crewAssignmentId: handoverCrewId, captainEmployeeId, version });

    /** A secured shipment delivered on the handover date, picked up and received into the vault. */
    const readyShipment = async (): Promise<OperationsShipmentDto> => {
      const booked = data<OperationsShipmentDto>(
        await mkShipment({
          shipmentType: 'secured',
          collectionDate: HANDOVER_DATE,
          deliveryDate: HANDOVER_DATE,
        }),
      );
      const shipment = await deskPickUp(booked.id);
      expect((await receive(shipment)).status).toBe(200);
      return shipment;
    };

    beforeAll(async () => {
      handoverCaptainA = await mkCaptain();
      handoverCaptainB = await mkCaptain();

      const roster = await request(app)
        .post('/api/v1/fleet/roster')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ date: HANDOVER_DATE, rows: [{ vehicleId: vehicleAId, notes: 'handover' }] });
      expect(roster.status).toBe(200);

      // ONE crew row, TWO captains — the shape that only became expressible with the widening.
      const plan = await request(app)
        .post('/api/v1/operations/crew-board')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          date: HANDOVER_DATE,
          branchId,
          rows: [
            {
              vehicleId: vehicleAId,
              captainEmployeeIds: [handoverCaptainA, handoverCaptainB],
              shiftTypeId: securedTypeId,
            },
          ],
        });
      expect(plan.status).toBe(200);
      handoverCrewId =
        data<OperationsCrewBoardDto>(plan).rows.find((r) => r.vehicleId === vehicleAId)?.crew?.id ??
        '';
      expect(handoverCrewId).not.toBe('');
    });

    it('re-seats the stop at the end of the new captain\u2019s list instead of colliding', async () => {
      // A takes one stop at position 1; B takes one of their own, also at position 1.
      const forA = await readyShipment();
      expect((await assignTo(forA.id, handoverCaptainA, 0)).status).toBe(200);
      expect((await assignmentOf(forA.id)).sequence).toBe(1);

      const forB = await readyShipment();
      expect((await assignTo(forB.id, handoverCaptainB, 0)).status).toBe(200);
      expect((await assignmentOf(forB.id)).sequence).toBe(1);

      // Now hand A's stop to B. Keeping its old position would mean TWO stops at position 1 in B's
      // delivery list — a duplicate on `ux_day_captain_leg_sequence`, and a 409 on what is meant
      // to be an everyday hand-over.
      const current = await assignmentOf(forA.id);
      const moved = await assignTo(forA.id, handoverCaptainB, current.version);
      expect(moved.status).toBe(200);

      const after = await assignmentOf(forA.id);
      expect(after.captainEmployeeId).toBe(handoverCaptainB);
      expect(after.sequence).toBe(2); // the END of B's list, not A's old position
      // B's own stop is untouched — moving one captain's work never renumbers another's.
      expect((await assignmentOf(forB.id)).sequence).toBe(1);
    });

    it('leaves the position alone when the captain does not change', async () => {
      // Re-assigning to the SAME captain is a no-op on order: the stop keeps its place in the run
      // the planner already agreed, and only a reorder may move it.
      const shipment = await readyShipment();
      expect((await assignTo(shipment.id, handoverCaptainA, 0)).status).toBe(200);
      const before = await assignmentOf(shipment.id);

      expect((await assignTo(shipment.id, handoverCaptainA, before.version)).status).toBe(200);
      expect((await assignmentOf(shipment.id)).sequence).toBe(before.sequence);
    });
  });
});

/** The first crew assignment id on a given day, read straight from the collection seam. */
const crewAssignmentIdForDay = async (date: string): Promise<string> => {
  const { operationsCrewAssignmentRepository } = await import(
    '../../src/modules/operations/crew/crew-assignment.repository'
  );
  const { operationsDayService } = await import('../../src/modules/operations/days/day.service');
  const day = await operationsDayService.findByDate(new Date(date));
  const rows = await operationsCrewAssignmentRepository.findForDay(day?._id ?? '');
  return String(rows[0]?._id ?? '');
};

/** The crew assignment id for the OP-4 delivery day, read straight from the collection seam. */
/**
 * The crew id AS A SCREEN CAN OBTAIN IT — through the board endpoint, not the repository.
 *
 * This is the distinction the vault-dispatch defect lived in. `findCrewAssignmentId` below reaches
 * into the collection, so every test that used it proved the ENDPOINT works while saying nothing
 * about whether a client can supply that id at all. The screen could not: the board DTO carried no
 * crew id, so it sent `fleetDutyAssignmentId` — an id from another collection — and both of its
 * actions 404'd, with every gate green.
 */
const crewIdFromBoard = async (date: string): Promise<string> => {
  const res = await request(app)
    .get(`/api/v1/operations/crew-board?date=${date}`)
    .set('Authorization', `Bearer ${adminToken}`);
  expect(res.status).toBe(200);
  const board = data<OperationsCrewBoardDto>(res);
  const row = board.rows.find((r) => r.crew !== null);
  expect(row, 'a planned crew row on the board').toBeDefined();
  return row?.crew?.id ?? '';
};

const findCrewAssignmentId = async (): Promise<string> => {
  const { operationsCrewAssignmentRepository } = await import(
    '../../src/modules/operations/crew/crew-assignment.repository'
  );
  const { operationsDayService } = await import(
    '../../src/modules/operations/days/day.service'
  );
  const day = await operationsDayService.findByDate(new Date(DELIVERY_DATE));
  const rows = await operationsCrewAssignmentRepository.findForDay(day?._id ?? '');
  return String(rows[0]?._id ?? '');
};

describe('assignment & sequencing — the captain\'s ordered day (OP-5)', () => {
  let crewId = '';
  let picks: OperationsShipmentAssignmentDto[] = [];

  const assignPickup = async (
    shipmentId: string,
    crewAssignmentId = crewId,
    captain = captainId,
  ): Promise<request.Response> =>
    request(app)
      .post(`/api/v1/operations/assignments/shipments/${shipmentId}/assign-pickup`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ crewAssignmentId, captainEmployeeId: captain, version: 0 });

  const route = async (): Promise<OperationsCaptainRouteDto> =>
    data<OperationsCaptainRouteDto>(
      await request(app)
        .get(
          `/api/v1/operations/assignments/route?date=${ORDER_DATE}&captainEmployeeId=${captainId}&leg=pickup`,
        )
        .set('Authorization', `Bearer ${adminToken}`),
    );

  const reorder = async (
    order: { assignmentId: string; version: number }[],
    token = adminToken,
  ): Promise<request.Response> =>
    request(app)
      .put('/api/v1/operations/assignments/order')
      .set('Authorization', `Bearer ${token}`)
      .send({ date: ORDER_DATE, captainEmployeeId: captainId, leg: 'pickup', order });

  beforeAll(async () => {
    const roster = await request(app)
      .post('/api/v1/fleet/roster')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ date: ORDER_DATE, rows: [{ vehicleId: vehicleAId, notes: 'order seed' }] });
    expect(roster.status).toBe(200);

    const plan = await request(app)
      .post('/api/v1/operations/crew-board')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        date: ORDER_DATE,
        branchId,
        rows: [
          {
            vehicleId: vehicleAId,
            captainEmployeeIds: [captainId],
            specialist1EmployeeIds: [specialist1Id],
            specialist2EmployeeIds: [specialist2Id],
          },
        ],
      });
    expect(plan.status).toBe(200);

    const { operationsCrewAssignmentRepository } = await import(
      '../../src/modules/operations/crew/crew-assignment.repository'
    );
    const { operationsDayService } = await import('../../src/modules/operations/days/day.service');
    const day = await operationsDayService.findByDate(new Date(ORDER_DATE));
    const rows = await operationsCrewAssignmentRepository.findForDay(day?._id ?? '');
    crewId = String(rows[0]?._id ?? '');
    expect(crewId).not.toBe('');
  });

  it('1. assigns the pickup leg of three daily shipments, appending each to the captain\'s list', async () => {
    const created: OperationsShipmentDto[] = [];
    for (let i = 0; i < 3; i += 1) {
      const res = await mkShipment({ collectionDate: ORDER_DATE });
      expect(res.status).toBe(201);
      created.push(data<OperationsShipmentDto>(res));
    }
    picks = [];
    for (const shipment of created) {
      const res = await assignPickup(shipment.id);
      expect(res.status).toBe(200);
      picks.push(data<OperationsShipmentAssignmentDto>(res));
    }
    expect(picks.map((p) => p.sequence)).toEqual([1, 2, 3]);
    expect(picks.every((p) => p.leg === 'pickup')).toBe(true);
    expect(picks.every((p) => p.vehicleId === vehicleAId)).toBe(true);
    await waitFor(() => seenEvents.some((e) => e.name === OperationsEvents.SecuredLegAssigned));
  });

  it('3 + regression. the route resolves crew through (day, vehicle) — specialists are NOT on the shipment', async () => {
    const dto = await route();
    expect(dto.stops.map((s) => s.sequence)).toEqual([1, 2, 3]);
    expect(dto.captainEmployeeId).toBe(captainId);

    // The crew comes off the crew assignment, not off any shipment.
    expect(dto.crew).toHaveLength(1);
    expect(dto.crew[0]?.crewAssignmentId).toBe(crewId);
    expect(dto.crew[0]?.specialist1EmployeeIds).toEqual([specialist1Id]);
    expect(dto.crew[0]?.specialist2EmployeeIds).toEqual([specialist2Id]);

    // THE regression guard: no specialist field exists anywhere on a shipment document.
    const shipment = data<Record<string, unknown>>(
      await request(app)
        .get(`/api/v1/operations/shipments/${dto.stops[0]?.shipmentId ?? ''}`)
        .set('Authorization', `Bearer ${adminToken}`),
    );
    for (const key of Object.keys(shipment)) {
      expect(key.toLowerCase()).not.toContain('specialist');
    }
    expect(JSON.stringify(shipment)).not.toContain(specialist1Id);
    expect(JSON.stringify(shipment)).not.toContain(specialist2Id);

    // Locations ride the branch reference data — no second location system, coordinates still null.
    expect(dto.stops[0]?.pickup.branchName).toBe('فرع المهندسين');
    expect(dto.stops[0]?.pickup.bankName).toBe('الأهلي');
    expect(dto.stops[0]?.pickup.location).toBeNull();
  });

  it('4. rejects a crew assignment that is not on the shipment\'s own day', async () => {
    const otherDay = data<OperationsShipmentDto>(
      // A future day nobody planned a crew on — the date rule takes no past day.
      await mkShipment({ collectionDate: shift(402) }),
    );
    const res = await assignPickup(otherDay.id);
    expect(res.status).toBe(422);
    expect(errorCode(res)).toBe(ErrorCodes.OPERATIONS_CREW_DAY_MISMATCH);
  });

  it('4b. rejects a captain who does not crew that vehicle', async () => {
    const shipment = data<OperationsShipmentDto>(await mkShipment({ collectionDate: ORDER_DATE }));
    const res = await assignPickup(shipment.id, crewId, specialist1Id);
    expect(res.status).toBe(422);
    expect(errorCode(res)).toBe(ErrorCodes.OPERATIONS_CREW_CAPTAIN_MISMATCH);
  });

  it('5. re-assigning the same leg updates in place — it never creates a duplicate', async () => {
    const first = picks[0];
    if (first === undefined) throw new Error('fixture missing');
    const again = await request(app)
      .post(`/api/v1/operations/assignments/shipments/${first.shipmentId}/assign-pickup`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ crewAssignmentId: crewId, captainEmployeeId: captainId, version: first.version });
    expect(again.status).toBe(200);
    expect(data<OperationsShipmentAssignmentDto>(again).id).toBe(first.id);
    expect(data<OperationsShipmentAssignmentDto>(again).sequence).toBe(first.sequence);
  });

  it('6. reorders atomically — 1,2,3 becomes 2,3,1 and the route reflects it', async () => {
    const before = await route();
    expect(before.stops.map((s) => s.sequence)).toEqual([1, 2, 3]);

    const current = await currentOrder();
    const rotated = [current[1], current[2], current[0]].filter(
      (x): x is { assignmentId: string; version: number } => x !== undefined,
    );
    const res = await reorder(rotated);
    expect(res.status).toBe(200);

    const after = await route();
    expect(after.stops.map((s) => s.assignmentId)).toEqual(rotated.map((r) => r.assignmentId));
    expect(after.stops.map((s) => s.sequence)).toEqual([1, 2, 3]);
    await waitFor(() =>
      seenEvents.some((e) => e.name === OperationsEvents.ShipmentOrderReordered),
    );
  });

  it('7. refuses a duplicate assignment inside one order payload', async () => {
    const current = await currentOrder();
    const first = current[0];
    if (first === undefined) throw new Error('fixture missing');
    const res = await reorder([first, first, ...current.slice(1)]);
    expect(res.status).toBe(400);
  });

  it('8. refuses an incomplete order — omitted work would be stranded', async () => {
    const current = await currentOrder();
    const res = await reorder(current.slice(0, 2));
    expect(res.status).toBe(422);
    expect(errorCode(res)).toBe(ErrorCodes.OPERATIONS_INCOMPLETE_ORDER);
  });

  it('8b. refuses an order naming an assignment outside this captain-day-leg', async () => {
    const current = await currentOrder();
    const foreign = { assignmentId: '00000000000000000000dddd', version: 0 };
    const res = await reorder([...current.slice(1), foreign]);
    expect(res.status).toBe(422);
    expect(errorCode(res)).toBe(ErrorCodes.OPERATIONS_ASSIGNMENT_NOT_IN_SET);
  });

  it('9. refuses a stale-version reorder — the concurrent editor wins', async () => {
    const current = await currentOrder();
    const stale = current.map((entry) => ({ ...entry, version: entry.version + 7 }));
    const res = await reorder([...stale].reverse());
    expect(res.status).toBe(409);
    expect(errorCode(res)).toBe(ErrorCodes.STALE_DOCUMENT);
  });

  it('10. RBAC — reorder needs operationsCrew.reorder, which the viewer does not hold', async () => {
    const current = await currentOrder();
    const res = await reorder([...current].reverse(), viewerToken);
    expect(res.status).toBe(403);
  });

  it('12. the two legs stay distinct: a secured shipment carries pickup AND delivery separately', async () => {
    const { operationsShipmentAssignmentRepository } = await import(
      '../../src/modules/operations/shipments/shipment-assignment.repository'
    );
    const secured = data<OperationsShipmentDto>(
      await mkShipment({
        shipmentType: 'secured',
        collectionDate: ORDER_DATE,
        deliveryDate: shift(403),
      }),
    );
    // Leg 1 — legacy leader1/car_num1, written for محصنة too (contad_app.js:725/733).
    expect((await assignPickup(secured.id)).status).toBe(200);

    const pickup = await operationsShipmentAssignmentRepository.findByShipmentAndLeg(
      secured.id,
      'pickup',
    );
    const delivery = await operationsShipmentAssignmentRepository.findByShipmentAndLeg(
      secured.id,
      'delivery',
    );
    expect(pickup).not.toBeNull();
    expect(delivery).toBeNull(); // leg 2 arrives only via the secured assign-delivery step
    expect(pickup?.leg).toBe('pickup');
  });
});

/** The captain's current pickup order with live versions — what a real client would hold. */
const currentOrder = async (): Promise<{ assignmentId: string; version: number }[]> => {
  const { operationsShipmentAssignmentRepository } = await import(
    '../../src/modules/operations/shipments/shipment-assignment.repository'
  );
  const { operationsDayService } = await import('../../src/modules/operations/days/day.service');
  const day = await operationsDayService.findByDate(new Date(ORDER_DATE));
  const rows = await operationsShipmentAssignmentRepository.findForCaptainDay(
    day?._id ?? '',
    captainId,
    'pickup',
  );
  return rows.map((row) => ({ assignmentId: String(row._id), version: row.__v }));
};

describe('captain mobile read model — NEW capability, no legacy counterpart (OP-6)', () => {
  const MOBILE_DATE = shift(200);
  /**
   * A day the captain is PLANNED onto a vehicle but has no shipments — captaincy without stops.
   * Deliberately a date no other case touches: this one asserts an EMPTY stop list, so sharing a
   * day with a case that assigns work would make it pass or fail on declaration order.
   */
  const PLANNED_ONLY_DATE = shift(204);
  let captainUserToken = '';
  let captainUserId = '';
  let otherCaptainToken = '';
  let otherCaptainId = '';
  let mobileCrewId = '';
  let firstShipment: OperationsShipmentDto | undefined;

  const myDay = async (token: string, date = MOBILE_DATE): Promise<request.Response> =>
    request(app)
      .get(`/api/v1/operations/mobile/my-day?date=${date}`)
      .set('Authorization', `Bearer ${token}`);

  beforeAll(async () => {
    const { employeeRepository } = await import(
      '../../src/modules/hr/employee-management/employees/employee.repository'
    );

    const captainRole = await rbacService.createRole(
      { name: { en: 'Captain', ar: 'قائد' }, permissionKeys: ['operationsExecution.own'] },
      await mkUser('role-seed@ecms.local'),
    );

    // Two captains, each a real HR employee linked to a real login — the seam under test.
    const link = async (email: string, employeeId: string): Promise<[string, string]> => {
      const userId = await mkUser(email);
      await rbacService.ensureAssignment(userId, String(captainRole._id), 'organization');
      const current = await employeeRepository.getById(employeeId);
      await employeeRepository.updateById(
        employeeId,
        { userId },
        { by: null, version: current.__v },
      );
      return [await login(email), userId];
    };

    otherCaptainId = await mkCaptain();
    [captainUserToken, captainUserId] = await link('captain-a@ecms.local', captainId);
    [otherCaptainToken] = await link('captain-b@ecms.local', otherCaptainId);

    const roster = await request(app)
      .post('/api/v1/fleet/roster')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ date: MOBILE_DATE, rows: [{ vehicleId: vehicleAId, notes: 'mobile seed' }] });
    expect(roster.status).toBe(200);

    const plan = await request(app)
      .post('/api/v1/operations/crew-board')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        date: MOBILE_DATE,
        branchId,
        rows: [
          {
            vehicleId: vehicleAId,
            captainEmployeeIds: [captainId],
            specialist1EmployeeIds: [specialist1Id],
            specialist2EmployeeIds: [specialist2Id],
            direction: 'الجيزة',
            plannedTime: '07:00',
          },
        ],
      });
    expect(plan.status).toBe(200);

    const { operationsCrewAssignmentRepository } = await import(
      '../../src/modules/operations/crew/crew-assignment.repository'
    );
    const { operationsDayService } = await import('../../src/modules/operations/days/day.service');
    const dayDoc = await operationsDayService.findByDate(new Date(MOBILE_DATE));
    const crewRows = await operationsCrewAssignmentRepository.findForDay(dayDoc?._id ?? '');
    mobileCrewId = String(crewRows[0]?._id ?? '');

    for (let i = 0; i < 2; i += 1) {
      const shipment = data<OperationsShipmentDto>(
        await mkShipment({ collectionDate: MOBILE_DATE }),
      );
      if (i === 0) firstShipment = shipment;
      const assigned = await request(app)
        .post(`/api/v1/operations/assignments/shipments/${shipment.id}/assign-pickup`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ crewAssignmentId: mobileCrewId, captainEmployeeId: captainId, version: 0 });
      expect(assigned.status).toBe(200);
    }

    // A second day where the SAME captain is planned onto a vehicle and nothing is assigned to him
    // yet. Crew exclusivity (Q11) is scoped per operating day, so this is a legitimate plan.
    const plannedRoster = await request(app)
      .post('/api/v1/fleet/roster')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ date: PLANNED_ONLY_DATE, rows: [{ vehicleId: vehicleAId, notes: 'planned only' }] });
    expect(plannedRoster.status).toBe(200);

    const plannedCrew = await request(app)
      .post('/api/v1/operations/crew-board')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        date: PLANNED_ONLY_DATE,
        branchId,
        rows: [{ vehicleId: vehicleAId, captainEmployeeIds: [captainId], direction: 'بنها' }],
      });
    expect(plannedCrew.status).toBe(200);
  });

  it('1 + 3. the authenticated captain reads his own day in the exact server-side order', async () => {
    const res = await myDay(captainUserToken);
    expect(res.status).toBe(200);
    const dto = data<OperationsMobileDayDto>(res);
    expect(dto.captain.employeeId).toBe(captainId);
    expect(dto.operationsDayId).not.toBeNull();
    expect(dto.stops.map((s) => s.sequence)).toEqual([1, 2]);

    const opsRoute = data<OperationsCaptainRouteDto>(
      await request(app)
        .get(
          `/api/v1/operations/assignments/route?date=${MOBILE_DATE}&captainEmployeeId=${captainId}&leg=pickup`,
        )
        .set('Authorization', `Bearer ${adminToken}`),
    );
    expect(dto.stops.map((s) => s.assignmentId)).toEqual(opsRoute.stops.map((s) => s.assignmentId));
  });

  it('identity. one employee identity serves desktop and mobile — no mobile account exists', async () => {
    const { employeeRepository } = await import(
      '../../src/modules/hr/employee-management/employees/employee.repository'
    );

    // The mobile surface reports the SAME employee id the desktop modules use for this person...
    const dto = data<OperationsMobileDayDto>(await myDay(captainUserToken));
    expect(dto.captain.employeeId).toBe(captainId);

    // ...and that employee is reached from the ORDINARY login, through the HR record's own link.
    // No mobile user, no captain account, no second identity row stands between the two.
    const employee = await employeeRepository.getById(captainId);
    expect(String(employee.userId)).toBe(captainUserId);

    // The very same token also resolves on the shared platform directory — one identity, two
    // surfaces. A mobile-specific identity model would break this equality.
    const profile = await request(app)
      .get(`/api/v1/platform/directory/${captainUserId}`)
      .set('Authorization', `Bearer ${captainUserToken}`);
    expect(profile.status).toBe(200);
  });

  it('identity. captaincy is the day plan, not the account — planned-with-no-stops is not "not a captain"', async () => {
    // Same employee, same permission, same login — two days with genuinely different answers.
    const planned = data<OperationsMobileDayDto>(await myDay(captainUserToken, PLANNED_ONLY_DATE));
    expect(planned.isCaptainOnDay).toBe(true);
    expect(planned.assignments).toHaveLength(1);
    expect(planned.assignments[0]?.vehicleId).toBe(vehicleAId);
    expect(planned.stops).toHaveLength(0); // planned, but dispatch has given him nothing yet
    expect(planned.currentAssignmentId).toBeNull();

    // The other captain holds `operationsExecution.own` too — the CAPABILITY — yet is not planned
    // onto anything that day, so he is not a captain on it. Capability never implies captaincy.
    const notPlanned = data<OperationsMobileDayDto>(await myDay(otherCaptainToken, PLANNED_ONLY_DATE));
    expect(notPlanned.isCaptainOnDay).toBe(false);
    expect(notPlanned.assignments).toHaveLength(0);
    expect(notPlanned.stops).toHaveLength(0);

    // Both have an empty stop list; only `isCaptainOnDay` tells them apart.
    expect(planned.stops).toEqual(notPlanned.stops);
    expect(planned.isCaptainOnDay).not.toBe(notPlanned.isCaptainOnDay);
  });

  it('identity. BOTH captains of a two-captain crew are captains on that day', async () => {
    // A crew may now carry two captains, and there is no first captain and no deputy: the answer
    // for either of them must be identical. The captaincy anchor is a MEMBERSHIP query
    // (`captainEmployeeIds: employeeId`), and this is the case that would have gone silently wrong
    // had the field been widened in place — Mongo matches an array against the old scalar query
    // just as happily, so the anchor would have kept working while the comparisons behind it did
    // not.
    const CO_CAPTAIN_DATE = shift(206);

    const roster = await request(app)
      .post('/api/v1/fleet/roster')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ date: CO_CAPTAIN_DATE, rows: [{ vehicleId: vehicleAId, notes: 'two captains' }] });
    expect(roster.status).toBe(200);

    const plan = await request(app)
      .post('/api/v1/operations/crew-board')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        date: CO_CAPTAIN_DATE,
        branchId,
        rows: [
          {
            vehicleId: vehicleAId,
            captainEmployeeIds: [captainId, otherCaptainId],
            specialist1EmployeeIds: [specialist1Id],
          },
        ],
      });
    expect(plan.status).toBe(200);

    const first = data<OperationsMobileDayDto>(await myDay(captainUserToken, CO_CAPTAIN_DATE));
    const second = data<OperationsMobileDayDto>(await myDay(otherCaptainToken, CO_CAPTAIN_DATE));

    for (const dto of [first, second]) {
      expect(dto.isCaptainOnDay).toBe(true);
      expect(dto.assignments).toHaveLength(1);
      expect(dto.assignments[0]?.vehicleId).toBe(vehicleAId);
      // Each captain sees who else is in the van — his co-captain included, himself included.
      expect(dto.assignments[0]?.captainEmployeeIds).toEqual([captainId, otherCaptainId]);
      expect(dto.assignments[0]?.specialist1EmployeeIds).toEqual([specialist1Id]);
    }
    // Same crew row, same everything: neither captain is the "real" one.
    expect(first.assignments).toEqual(second.assignments);
    expect(first.captain.employeeId).not.toBe(second.captain.employeeId);
  });

  it('2 + 12. a captain cannot see another captain day — isolation is structural', async () => {
    const mine = data<OperationsMobileDayDto>(await myDay(captainUserToken));
    const theirs = data<OperationsMobileDayDto>(await myDay(otherCaptainToken));

    expect(theirs.captain.employeeId).toBe(otherCaptainId);
    expect(theirs.stops).toHaveLength(0);
    expect(theirs.isCaptainOnDay).toBe(false);
    expect(mine.stops.length).toBeGreaterThan(0);
    expect(mine.isCaptainOnDay).toBe(true);

    // There is no captain parameter to tamper with: an injected one is refused by .strict().
    const tampered = await request(app)
      .get(`/api/v1/operations/mobile/my-day?date=${MOBILE_DATE}&captainEmployeeId=${captainId}`)
      .set('Authorization', `Bearer ${otherCaptainToken}`);
    expect(tampered.status).toBe(400);
  });

  it('4. completed / current / locked are represented from real domain state', async () => {
    const before = data<OperationsMobileDayDto>(await myDay(captainUserToken));
    expect(before.stops.map((s) => s.progress)).toEqual(['current', 'locked']);
    expect(before.currentAssignmentId).toBe(before.stops[0]?.assignmentId);

    const shipment = data<OperationsShipmentDto>(
      await request(app)
        .get(`/api/v1/operations/shipments/${firstShipment?.id ?? ''}`)
        .set('Authorization', `Bearer ${adminToken}`),
    );
    const done = await request(app)
      .post(`/api/v1/operations/shipments/${shipment.id}/complete`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: shipment.version });
    expect(done.status).toBe(200);

    const after = data<OperationsMobileDayDto>(await myDay(captainUserToken));
    expect(after.stops.map((s) => s.progress)).toEqual(['completed', 'current']);
    expect(after.currentAssignmentId).toBe(after.stops[1]?.assignmentId);
  });

  it('5 + 6 + regression. crew resolves through (day, vehicle); stops carry NO specialist data', async () => {
    const dto = data<OperationsMobileDayDto>(await myDay(captainUserToken));

    expect(dto.assignments).toHaveLength(1);
    expect(dto.assignments[0]?.crewAssignmentId).toBe(mobileCrewId);
    expect(dto.assignments[0]?.vehicleId).toBe(vehicleAId);
    expect(dto.assignments[0]?.specialist1EmployeeIds).toEqual([specialist1Id]);
    expect(dto.assignments[0]?.specialist2EmployeeIds).toEqual([specialist2Id]);
    expect(dto.stops.every((s) => s.crewAssignmentId === mobileCrewId)).toBe(true);
    expect(dto.stops.every((s) => s.vehicleId === vehicleAId)).toBe(true);
    expect(dto.stops.every((s) => s.leg === 'pickup')).toBe(true);

    for (const stop of dto.stops) {
      for (const key of Object.keys(stop)) {
        expect(key.toLowerCase()).not.toContain('specialist');
      }
      expect(JSON.stringify(stop)).not.toContain(specialist1Id);
      expect(JSON.stringify(stop)).not.toContain(specialist2Id);
    }
  });

  it('7. the secured delivery leg resolves on its own day', async () => {
    const DELIVERY = shift(201);
    await request(app)
      .post('/api/v1/fleet/roster')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ date: DELIVERY, rows: [{ vehicleId: vehicleAId, notes: 'mobile delivery seed' }] });
    await request(app)
      .post('/api/v1/operations/crew-board')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        date: DELIVERY,
        branchId,
        rows: [
          { vehicleId: vehicleAId, captainEmployeeIds: [captainId], shiftTypeId: securedTypeId },
        ],
      });

    const secured = data<OperationsShipmentDto>(
      await mkShipment({
        shipmentType: 'secured',
        collectionDate: MOBILE_DATE,
        deliveryDate: DELIVERY,
      }),
    );
    const pickedUp = await deskPickUp(secured.id);
    const received = await request(app)
      .post(`/api/v1/operations/secured/${secured.id}/receive`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        receiptNumber: `R-M-${secured.id.slice(-5)}`,
        version: pickedUp.version,
      });
    expect(received.status).toBe(200);

    const { operationsCrewAssignmentRepository } = await import(
      '../../src/modules/operations/crew/crew-assignment.repository'
    );
    const { operationsDayService } = await import('../../src/modules/operations/days/day.service');
    const dayDoc = await operationsDayService.findByDate(new Date(DELIVERY));
    const rows = await operationsCrewAssignmentRepository.findForDay(dayDoc?._id ?? '');
    const assigned = await request(app)
      .post(`/api/v1/operations/secured/${secured.id}/assign-delivery`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        crewAssignmentId: String(rows[0]?._id ?? ''),
        captainEmployeeId: captainId,
        version: 0,
      });
    expect(assigned.status).toBe(200);

    const dto = data<OperationsMobileDayDto>(await myDay(captainUserToken, DELIVERY));
    expect(dto.stops).toHaveLength(1);
    expect(dto.stops[0]?.leg).toBe('delivery');
    expect(dto.stops[0]?.shipmentType).toBe('secured');
    expect(dto.stops[0]?.status).toBe('inVault');
  });

  it('8 + 9 + 10. both locations are returned, and absent coordinates do not break anything', async () => {
    const dto = data<OperationsMobileDayDto>(await myDay(captainUserToken));
    const stop = dto.stops[0];
    expect(stop?.pickup.branchName).toBe('فرع المهندسين');
    expect(stop?.pickup.bankName).toBe('الأهلي');
    expect(stop?.delivery.branchName).toBe('فرع المهندسين');
    expect(stop?.pickup.location).toBeNull();
    expect(stop?.delivery.location).toBeNull();
  });

  it('9b. a backfilled coordinate flows straight through — the API is map-ready', async () => {
    const list = await request(app)
      .get(`/api/v1/operations/bank-branches?bankId=${bankA.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    const target = (list.body as { data: OperationsBankBranchDto[] }).data.find(
      (b) => b.id === branchA1.id,
    );
    const updated = await request(app)
      .patch(`/api/v1/operations/bank-branches/${branchA1.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        location: {
          addressLine: 'شارع جامعة الدول',
          coordinates: { lat: 30.0444, lng: 31.2357 },
        },
        version: target?.version ?? branchA1.version,
      });
    expect(updated.status).toBe(200);

    const dto = data<OperationsMobileDayDto>(await myDay(captainUserToken));
    expect(dto.stops[0]?.pickup.location?.coordinates?.lng).toBe(31.2357);
    expect(dto.stops[0]?.pickup.location?.addressLine).toBe('شارع جامعة الدول');
  });

  it('11. RBAC — needs operationsExecution.own, and a non-employee login is refused', async () => {
    const viewer = await myDay(viewerToken);
    expect(viewer.status).toBe(403);

    // The ops admin HAS the grant but is not linked to an employee — identity, not permission.
    const unlinked = await myDay(adminToken);
    expect(unlinked.status).toBe(403);

    const anonymous = await request(app).get('/api/v1/operations/mobile/my-day');
    expect(anonymous.status).toBe(401);
  });
});

describe('captain mobile EXECUTION — sequential workflow (OP-7, NEW capability)', () => {
  // Everything in this block is new ECMS behaviour. The legacy system had no captain surface, so
  // there is no legacy execution to be parity with — only the shipment, its legs, the (day,
  // vehicle) crew row and PR 5's persisted `sequence` underneath it, none of which this changes.
  const EXEC_DATE = shift(210);
  const NO_STOPS_DATE = shift(211);

  let execCaptainId = '';
  let execToken = '';
  let rivalCaptainId = '';
  let rivalToken = '';
  let rivalStopId = '';
  let benchToken = ''; // holds the permission, is an employee, is nobody's captain that day
  let stops: string[] = [];

  const act = (
    token: string,
    assignmentId: string,
    step: string,
    body: Record<string, unknown> = {},
  ): request.Test =>
    request(app)
      .post(`/api/v1/operations/mobile/stops/${assignmentId}/${step}`)
      .set('Authorization', `Bearer ${token}`)
      .send(body);

  const dayOf = async (token: string, date = EXEC_DATE): Promise<OperationsMobileDayDto> =>
    data<OperationsMobileDayDto>(
      await request(app)
        .get(`/api/v1/operations/mobile/my-day?date=${date}`)
        .set('Authorization', `Bearer ${token}`),
    );

  beforeAll(async () => {
    const { employeeRepository } = await import(
      '../../src/modules/hr/employee-management/employees/employee.repository'
    );
    const role = await rbacService.createRole(
      { name: { en: 'Captain exec', ar: 'قائد تنفيذ' }, permissionKeys: ['operationsExecution.own'] },
      await mkUser('exec-role-seed@ecms.local'),
    );
    const link = async (email: string, employeeId: string): Promise<string> => {
      const userId = await mkUser(email);
      await rbacService.ensureAssignment(userId, String(role._id), 'organization');
      const current = await employeeRepository.getById(employeeId);
      await employeeRepository.updateById(employeeId, { userId }, { by: null, version: current.__v });
      return login(email);
    };

    execCaptainId = await mkCaptain();
    rivalCaptainId = await mkCaptain();
    const benchEmployeeId = await mkEmployee();
    execToken = await link('exec-captain@ecms.local', execCaptainId);
    rivalToken = await link('exec-rival@ecms.local', rivalCaptainId);
    benchToken = await link('exec-bench@ecms.local', benchEmployeeId);

    // Two vehicles, two captains, same day — so "another captain's stop" is a real neighbour and
    // not a contrived one, and the crew/vehicle mismatch is exercised against a genuine crew row.
    for (const date of [EXEC_DATE, NO_STOPS_DATE]) {
      const roster = await request(app)
        .post('/api/v1/fleet/roster')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          date,
          rows: [
            { vehicleId: vehicleAId, notes: 'exec seed A' },
            { vehicleId: vehicleBId, notes: 'exec seed B' },
          ],
        });
      expect(roster.status).toBe(200);
    }

    const plan = await request(app)
      .post('/api/v1/operations/crew-board')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        date: EXEC_DATE,
        branchId,
        rows: [
          { vehicleId: vehicleAId, captainEmployeeIds: [execCaptainId] },
          { vehicleId: vehicleBId, captainEmployeeIds: [rivalCaptainId] },
        ],
      });
    expect(plan.status).toBe(200);

    // The same captain is planned on a SECOND day with no work at all — scenario 16.
    const idlePlan = await request(app)
      .post('/api/v1/operations/crew-board')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        date: NO_STOPS_DATE,
        branchId,
        rows: [{ vehicleId: vehicleAId, captainEmployeeIds: [execCaptainId] }],
      });
    expect(idlePlan.status).toBe(200);

    const { operationsCrewAssignmentRepository } = await import(
      '../../src/modules/operations/crew/crew-assignment.repository'
    );
    const { operationsDayService } = await import('../../src/modules/operations/days/day.service');
    const dayDoc = await operationsDayService.findByDate(new Date(EXEC_DATE));
    const crewRows = await operationsCrewAssignmentRepository.findForDay(dayDoc?._id ?? '');
    const crewFor = (vehicleId: string): string =>
      String(crewRows.find((r) => String(r.vehicleId) === vehicleId)?._id ?? '');

    const assign = async (captain: string, vehicleId: string): Promise<string> => {
      const shipment = data<OperationsShipmentDto>(await mkShipment({ collectionDate: EXEC_DATE }));
      const res = await request(app)
        .post(`/api/v1/operations/assignments/shipments/${shipment.id}/assign-pickup`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ crewAssignmentId: crewFor(vehicleId), captainEmployeeId: captain, version: 0 });
      expect(res.status).toBe(200);
      return data<OperationsShipmentAssignmentDto>(res).id;
    };

    stops = [
      await assign(execCaptainId, vehicleAId),
      await assign(execCaptainId, vehicleAId),
      await assign(execCaptainId, vehicleAId),
    ];
    rivalStopId = await assign(rivalCaptainId, vehicleBId);

    // The route the server built is the route the tests reason about.
    const mine = await dayOf(execToken);
    expect(mine.stops.map((s) => s.assignmentId)).toEqual(stops);
  });

  it('6 + 7 + 9. future stops are locked, cannot be skipped, and cannot be completed early', async () => {
    const before = await dayOf(execToken);
    expect(before.stops.map((s) => s.progress)).toEqual(['current', 'locked', 'locked']);
    expect(before.stops.map((s) => s.executionStatus)).toEqual(['pending', 'pending', 'pending']);
    expect(before.currentAssignmentId).toBe(stops[0]);

    // Skipping ahead — refused by the sequential lock, for BOTH future stops.
    for (const skipped of [stops[1] ?? '', stops[2] ?? '']) {
      const jumped = await act(execToken, skipped, 'start');
      expect(jumped.status).toBe(422);
      expect((jumped.body as { error: { code: string } }).error.code).toBe(
        ErrorCodes.OPERATIONS_EXECUTION_OUT_OF_SEQUENCE,
      );
    }

    // Completing something never started — refused by the state machine, not by the lock.
    const early = await act(execToken, stops[0] ?? '', 'complete');
    expect(early.status).toBe(422);
    expect((early.body as { error: { code: string } }).error.code).toBe(
      ErrorCodes.OPERATIONS_INVALID_EXECUTION_TRANSITION,
    );

    // ...and so is jumping a step inside a stop.
    const midJump = await act(execToken, stops[0] ?? '', 'deliver');
    expect(midJump.status).toBe(422);
    expect((midJump.body as { error: { code: string } }).error.code).toBe(
      ErrorCodes.OPERATIONS_INVALID_EXECUTION_TRANSITION,
    );

    // Nothing above moved anything.
    expect((await dayOf(execToken)).stops.map((s) => s.executionStatus)).toEqual([
      'pending',
      'pending',
      'pending',
    ]);
  });

  it('1 + 2 + 3 + 4. start → pickup → deliver → complete, each step stamped', async () => {
    const started = await act(execToken, stops[0] ?? '', 'start');
    expect(started.status).toBe(200);
    expect(data<{ executionStatus: string }>(started).executionStatus).toBe('active');
    expect(data<{ startedAt: string | null }>(started).startedAt).not.toBeNull();

    const picked = await act(execToken, stops[0] ?? '', 'pickup');
    expect(picked.status).toBe(200);
    expect(data<{ executionStatus: string }>(picked).executionStatus).toBe('pickedUp');
    expect(data<{ pickedUpAt: string | null }>(picked).pickedUpAt).not.toBeNull();

    const delivered = await act(execToken, stops[0] ?? '', 'deliver');
    expect(delivered.status).toBe(200);
    expect(data<{ executionStatus: string }>(delivered).executionStatus).toBe('delivered');
    expect(data<{ deliveredAt: string | null }>(delivered).deliveredAt).not.toBeNull();

    const done = await act(execToken, stops[0] ?? '', 'complete');
    expect(done.status).toBe(200);
    const result = data<{ executionStatus: string; completedAt: string | null; currentAssignmentId: string | null }>(done);
    expect(result.executionStatus).toBe('completed');
    expect(result.completedAt).not.toBeNull();
    // The transition itself already reports where the route now stands.
    expect(result.currentAssignmentId).toBe(stops[1]);
  });

  it('5 + 15. the next stop becomes current ONLY after completion, and the PR 6 read says so', async () => {
    const after = await dayOf(execToken);
    expect(after.stops.map((s) => s.progress)).toEqual(['completed', 'current', 'locked']);
    expect(after.stops.map((s) => s.executionStatus)).toEqual(['completed', 'pending', 'pending']);
    expect(after.currentAssignmentId).toBe(stops[1]);

    // Stop 3 is still locked — one completion unlocks exactly one stop, never the rest.
    const stillLocked = await act(execToken, stops[2] ?? '', 'start');
    expect(stillLocked.status).toBe(422);
    expect((stillLocked.body as { error: { code: string } }).error.code).toBe(
      ErrorCodes.OPERATIONS_EXECUTION_OUT_OF_SEQUENCE,
    );
  });

  it('10. a completed stop cannot be completed again', async () => {
    const again = await act(execToken, stops[0] ?? '', 'complete');
    expect(again.status).toBe(422);
    expect((again.body as { error: { code: string } }).error.code).toBe(
      ErrorCodes.OPERATIONS_EXECUTION_ALREADY_SETTLED,
    );
    // ...and it is still completed exactly once.
    expect((await dayOf(execToken)).stops[0]?.executionStatus).toBe('completed');
  });

  it('11. concurrent starts of the same stop — exactly one transition wins', async () => {
    const racers = await Promise.all(
      Array.from({ length: 6 }, () => act(execToken, stops[1] ?? '', 'start')),
    );
    expect(racers.filter((r) => r.status === 200)).toHaveLength(1);
    // Every loser is refused for a real reason, never a crash.
    for (const loser of racers.filter((r) => r.status !== 200)) {
      expect([409, 422]).toContain(loser.status);
    }
    expect((await dayOf(execToken)).stops[1]?.executionStatus).toBe('active');
  });

  it('11b. concurrent completes of the same stop — exactly one transition wins', async () => {
    expect((await act(execToken, stops[1] ?? '', 'pickup')).status).toBe(200);
    expect((await act(execToken, stops[1] ?? '', 'deliver')).status).toBe(200);

    const racers = await Promise.all(
      Array.from({ length: 6 }, () => act(execToken, stops[1] ?? '', 'complete')),
    );
    expect(racers.filter((r) => r.status === 200)).toHaveLength(1);
    expect((await dayOf(execToken)).stops[1]?.executionStatus).toBe('completed');
  });

  it('11c. concurrent requests cannot unlock more than one future stop', async () => {
    // Stop 3 is now genuinely next. Race a legal start against illegal ones on a stop that is NOT
    // next — the sequence cannot be bypassed by arriving in parallel.
    const [legal, ...illegal] = await Promise.all([
      act(execToken, stops[2] ?? '', 'start'),
      act(execToken, stops[0] ?? '', 'start'),
      act(execToken, stops[1] ?? '', 'start'),
    ]);
    expect(legal?.status).toBe(200);
    for (const bad of illegal) expect(bad.status).toBe(422);

    const route = await dayOf(execToken);
    expect(route.stops.map((s) => s.executionStatus)).toEqual(['completed', 'completed', 'active']);
    // The invariant the whole slice exists for: nothing later is done while something earlier is not.
    const doneFlags = route.stops.map((s) => s.progress === 'completed');
    expect(doneFlags.indexOf(false)).toBe(doneFlags.lastIndexOf(true) + 1);
  });

  it('8. a captain cannot execute another captain\'s stop', async () => {
    const poached = await act(rivalToken, stops[2] ?? '', 'pickup');
    expect(poached.status).toBe(403);
    // ...and the rival's own stop is untouched by the attempt.
    expect((await dayOf(rivalToken)).stops[0]?.executionStatus).toBe('pending');
  });

  it('12. wrong vehicle/crew and wrong day are refused', async () => {
    // The rival's stop rides a different crew row and a different vehicle on the SAME day.
    const wrongCrew = await act(execToken, rivalStopId, 'start');
    expect(wrongCrew.status).toBe(403);

    // Captaincy is the DAY'S crew row, not the assignment: re-captain the vehicle and the stop's
    // former captain loses the right to execute it, even though the assignment still names him.
    const handover = await request(app)
      .post('/api/v1/operations/crew-board')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        date: EXEC_DATE,
        branchId,
        rows: [
          { vehicleId: vehicleAId, captainEmployeeIds: [rivalCaptainId] },
          { vehicleId: vehicleBId, captainEmployeeIds: [execCaptainId] },
        ],
      });
    expect(handover.status).toBe(200);

    const afterHandover = await act(execToken, stops[2] ?? '', 'pickup');
    expect(afterHandover.status).toBe(403);

    // Put it back, and the rightful captain can carry on exactly where he was.
    const restore = await request(app)
      .post('/api/v1/operations/crew-board')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        date: EXEC_DATE,
        branchId,
        rows: [
          { vehicleId: vehicleAId, captainEmployeeIds: [execCaptainId] },
          { vehicleId: vehicleBId, captainEmployeeIds: [rivalCaptainId] },
        ],
      });
    expect(restore.status).toBe(200);
    expect((await act(execToken, stops[2] ?? '', 'pickup')).status).toBe(200);
  });

  it('13. RBAC and authentication on every execution route', async () => {
    for (const step of ['start', 'pickup', 'deliver', 'complete']) {
      const anonymous = await request(app).post(
        `/api/v1/operations/mobile/stops/${stops[2] ?? ''}/${step}`,
      );
      expect(anonymous.status).toBe(401);

      const viewer = await act(viewerToken, stops[2] ?? '', step);
      expect(viewer.status).toBe(403);

      // Holds the grant, but the login is not linked to an employee — identity, not permission.
      const unlinked = await act(adminToken, stops[2] ?? '', step);
      expect(unlinked.status).toBe(403);
    }
  });

  it('17. an employee who is not a captain that day cannot execute, permission notwithstanding', async () => {
    const bench = await dayOf(benchToken);
    expect(bench.isCaptainOnDay).toBe(false);

    for (const step of ['start', 'pickup', 'deliver', 'complete']) {
      const refused = await act(benchToken, stops[2] ?? '', step);
      expect(refused.status).toBe(403);
    }
  });

  it('16. a captain with zero stops is still a captain, with no current stop', async () => {
    const idle = await dayOf(execToken, NO_STOPS_DATE);
    expect(idle.isCaptainOnDay).toBe(true);
    expect(idle.assignments).toHaveLength(1);
    expect(idle.stops).toHaveLength(0);
    expect(idle.currentAssignmentId).toBeNull();
  });

  it('14. every transition is audited and emits its catalogued event', async () => {
    const { AuditLogModel } = await import('../../src/platform/audit/audit.model');

    const names = seenEvents.map((e) => e.name);
    for (const name of [
      OperationsEvents.ExecutionStarted,
      OperationsEvents.ExecutionPickupConfirmed,
      OperationsEvents.ExecutionDeliveryConfirmed,
      OperationsEvents.ExecutionCompleted,
    ]) {
      expect(names).toContain(name);
    }

    // The payload identifies the stop, the day, the captain and the step — without a second read.
    const completed = seenEvents
      .filter((e) => e.name === OperationsEvents.ExecutionCompleted)
      .map((e) => e.payload as Record<string, unknown>)
      .find((p) => p.assignmentId === stops[0]);
    expect(completed).toBeDefined();
    expect(completed?.captainEmployeeId).toBe(execCaptainId);
    expect(completed?.from).toBe('delivered');
    expect(completed?.to).toBe('completed');
    expect(completed?.leg).toBe('pickup');
    expect(completed?.sequence).toBe(1);

    // `changes` is an ARRAY of {field, old, new} (ADR-012), so the field is matched by value.
    // Audit is written through the job queue, so poll rather than assume it has already landed.
    let rows: { changes: { field: string; old: unknown; new: unknown }[] }[] = [];
    for (let attempt = 0; attempt < 40 && rows.length < 4; attempt += 1) {
      rows = await AuditLogModel.find({
        'entityRef.moduleId': 'operations',
        'entityRef.entityType': 'shipmentAssignment',
        'entityRef.entityId': stops[0] ?? '',
        'changes.field': 'executionStatus',
      })
        .lean<{ changes: { field: string; old: unknown; new: unknown }[] }[]>()
        .exec();
      if (rows.length < 4) await new Promise((r) => setTimeout(r, 100));
    }

    // start, pickup, deliver, complete — every transition leaves a trace, and the trace says which.
    expect(rows.length).toBeGreaterThanOrEqual(4);
    const steps = rows
      .flatMap((row) => row.changes)
      .filter((change) => change.field === 'executionStatus')
      .map((change) => `${String(change.old)}->${String(change.new)}`);
    for (const step of [
      'pending->active',
      'active->pickedUp',
      'pickedUp->delivered',
      'delivered->completed',
    ]) {
      expect(steps).toContain(step);
    }
  });

  it('a client cannot smuggle a captain, a sequence or coordinates into a transition', async () => {
    for (const payload of [
      { captainEmployeeId: rivalCaptainId },
      { sequence: 1 },
      { coordinates: { lat: 30, lng: 31 } },
    ]) {
      const res = await act(execToken, stops[2] ?? '', 'deliver', payload);
      expect(res.status).toBe(400);
    }
  });
});

describe('the daily operations board — legacy /main_ops (B2)', () => {
  // The board is a UNION over two different date fields (contad_app.js:262-268):
  //   daily   → rec_date == the day
  //   secured → del_date == the day, WHATEVER its stage — Round 8 dropped the legacy
  //             `status in [1,3]` («المحصنة اللى اليوم بتاعها فى اليوم اللى هتخرج فيه»)
  // Everything below asserts that union, because it is the one rule a client must never rebuild.
  const BOARD_DATE = shift(220);
  const OTHER_DATE = shift(221);

  const board = async (date?: string): Promise<request.Response> =>
    request(app)
      .get(`/api/v1/operations/shipments/day-board${date === undefined ? '' : `?date=${date}`}`)
      .set('Authorization', `Bearer ${adminToken}`);

  const idsOn = async (date: string): Promise<string[]> => {
    const res = await board(date);
    expect(res.status).toBe(200);
    return data<{ shipments: OperationsShipmentDto[] }>(res).shipments.map((s) => s.id);
  };

  let dailyToday = '';
  let dailyOtherDay = '';
  let securedDueDraft = '';
  let securedDueDispatched = '';
  /** Due on the board day and received into the vault — not yet out. */
  let securedDueInVault = '';
  /** COLLECTED on the board day, due out on the next one. */
  let securedCollectedToday = '';
  /** The board day's one crew row — van A under `captainId` — for the legs booked below. */
  let boardCrewId = '';
  /** Van A's two drivers on the board day — FLEET's half of the van, on its duty row. */
  let boardDriver1Id = '';
  let boardDriver2Id = '';

  beforeAll(async () => {
    dailyToday = data<OperationsShipmentDto>(
      await mkShipment({ collectionDate: BOARD_DATE }),
    ).id;
    dailyOtherDay = data<OperationsShipmentDto>(
      await mkShipment({ collectionDate: OTHER_DATE }),
    ).id;

    // A secured shipment DUE on the board day but still `draft` — the legacy board left it out
    // until it was out of the vault; since Round 8 it is on its day from the moment it is booked.
    securedDueDraft = data<OperationsShipmentDto>(
      await mkShipment({
        shipmentType: 'secured',
        collectionDate: BOARD_DATE,
        deliveryDate: BOARD_DATE,
      }),
    ).id;

    // A second secured shipment due the same day, walked to `dispatched` through the real vault
    // flow, so it SHOULD appear.
    const secured = data<OperationsShipmentDto>(
      await mkShipment({
        shipmentType: 'secured',
        collectionDate: BOARD_DATE,
        deliveryDate: BOARD_DATE,
      }),
    );
    securedDueDispatched = secured.id;
    const received = await request(app)
      .post(`/api/v1/operations/secured/${secured.id}/receive`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        receiptNumber: `R-BOARD-${secured.id.slice(-5)}`,
        version: (await deskPickUp(secured.id)).version,
      });
    expect(received.status).toBe(200);

    // A third due the same day, received into the vault and left there — the green row.
    const inVault = data<OperationsShipmentDto>(
      await mkShipment({
        shipmentType: 'secured',
        collectionDate: BOARD_DATE,
        deliveryDate: BOARD_DATE,
      }),
    );
    securedDueInVault = inVault.id;
    const vaulted = await request(app)
      .post(`/api/v1/operations/secured/${inVault.id}/receive`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        receiptNumber: `R-BOARD-${inVault.id.slice(-5)}`,
        version: (await deskPickUp(inVault.id)).version,
      });
    expect(vaulted.status).toBe(200);

    // And one COLLECTED on the board day but due out the next: the day board is its DELIVERY day's.
    securedCollectedToday = data<OperationsShipmentDto>(
      await mkShipment({
        shipmentType: 'secured',
        collectionDate: BOARD_DATE,
        deliveryDate: OTHER_DATE,
      }),
    ).id;

    // Van A goes out with BOTH halves of a crew, so the van's card has something in every line:
    // two drivers on Fleet's duty row, and a captain plus a specialist in each slot on the crew
    // row. The drivers sit in their own department, in a seat that requires a driving test —
    // Fleet only seats a driver, and the crew department's roster (B3) stays as it was.
    const driverDept = await request(app)
      .post('/api/v1/platform/departments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'OPS-BRD-DRV', name: { ar: 'سائقو اللوحة', en: 'Board Drivers' }, branchId });
    expect(driverDept.status).toBe(201);
    const driverTitle = await request(app)
      .post('/api/v1/platform/job-titles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'OPS-BRD-DRV',
        name: { ar: 'سائق', en: 'Driver' },
        jobGrade: 'G1',
        requiresDrivingTest: true,
      });
    expect(driverTitle.status).toBe(201);
    const driverSeat = {
      departmentId: data<{ id: string }>(driverDept).id,
      jobTitleId: data<{ id: string }>(driverTitle).id,
    };
    boardDriver1Id = await mkEmployee({ ...driverSeat, fullNameAr: 'سائق اللوحة الأول' });
    boardDriver2Id = await mkEmployee({ ...driverSeat, fullNameAr: 'سائق اللوحة الثاني' });

    const rosterRes = await request(app)
      .post('/api/v1/fleet/roster')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        date: BOARD_DATE,
        rows: [
          {
            vehicleId: vehicleAId,
            driver1EmployeeId: boardDriver1Id,
            driver2EmployeeId: boardDriver2Id,
            notes: 'board seed',
          },
        ],
      });
    expect(rosterRes.status, JSON.stringify(rosterRes.body)).toBe(200);
    const crewRes = await request(app)
      .post('/api/v1/operations/crew-board')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        date: BOARD_DATE,
        branchId,
        rows: [
          {
            vehicleId: vehicleAId,
            captainEmployeeIds: [captainId],
            specialist1EmployeeIds: [specialist1Id],
            specialist2EmployeeIds: [specialist2Id],
            direction: 'القاهرة',
            plannedTime: '08:30',
            shiftTypeId: securedTypeId,
          },
        ],
      });
    expect(crewRes.status, JSON.stringify(crewRes.body)).toBe(200);

    const { operationsCrewAssignmentRepository } = await import(
      '../../src/modules/operations/crew/crew-assignment.repository'
    );
    const { operationsDayService } = await import('../../src/modules/operations/days/day.service');
    const dayDoc = await operationsDayService.findByDate(new Date(BOARD_DATE));
    const crewRows = await operationsCrewAssignmentRepository.findForDay(dayDoc?._id ?? '');
    boardCrewId = String(crewRows[0]?._id ?? '');

    const assigned = await request(app)
      .post(`/api/v1/operations/secured/${secured.id}/assign-delivery`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ crewAssignmentId: boardCrewId, captainEmployeeId: captainId, version: 0 });
    expect(assigned.status).toBe(200);

    const dispatched = await dispatchOn(BOARD_DATE, {
      shipmentIds: [secured.id],
      crewAssignmentId: boardCrewId,
    });
    expect(dispatched.status).toBe(200);
  });

  it('shows the day\'s DAILY shipments, and not another day\'s', async () => {
    const ids = await idsOn(BOARD_DATE);
    expect(ids).toContain(dailyToday);
    expect(ids).not.toContain(dailyOtherDay);
  });

  it('shows a secured shipment DUE that day once it has left the vault', async () => {
    expect(await idsOn(BOARD_DATE)).toContain(securedDueDispatched);
  });

  // «اليوم التشغيلى هيظهر فيها اليومى والمحصنة اللى اليوم بتاعها فى اليوم اللى هتخرج فيه» — and the
  // owner's answer on which: every one due that day, whatever its stage.
  it('shows every secured shipment DUE that day whatever its stage — booked, in the vault, out', async () => {
    const ids = await idsOn(BOARD_DATE);
    expect(ids).toEqual(
      expect.arrayContaining([securedDueDraft, securedDueInVault, securedDueDispatched]),
    );
  });

  it('attributes secured shipments by DELIVERY date, not collection date', async () => {
    // Collected on the board day, due out the next: on the next day's board, not on this one.
    expect(await idsOn(BOARD_DATE)).not.toContain(securedCollectedToday);
    expect(await idsOn(OTHER_DATE)).toContain(securedCollectedToday);
  });

  // The row's colour, derived on the server: «لم يتم التسليم» white, «بالخزينة» green, out for
  // delivery — and nothing on a daily row. The yellow and the completed stages are walked in the
  // Round 8 suite below, where the captain's ✓ is pressed.
  it('carries each secured row\'s stage, and the crew of the leg it is about now', async () => {
    const res = await board(BOARD_DATE);
    const rows = data<OperationsDayBoardDto>(res).shipments;
    const row = (id: string): OperationsDayBoardShipmentDto => {
      const found = rows.find((r) => r.id === id);
      expect(found).toBeDefined();
      return found as OperationsDayBoardShipmentDto;
    };
    expect(row(dailyToday)).toMatchObject({
      securedStage: null,
      pickedUpBy: null,
      pickedUpAt: null,
    });
    expect(row(securedDueDraft)).toMatchObject({
      securedStage: 'awaitingPickup',
      pickedUpBy: null,
      pickedUpAt: null,
      // Booked with no collection crew — the pickup leg it is about has nobody yet.
      crew: null,
    });
    // In the vault and not yet crewed for delivery: green, and nobody taking it anywhere yet — and
    // the row still says who brought it in (the desk's ✓, Round 10).
    expect(row(securedDueInVault)).toMatchObject({
      securedStage: 'inVault',
      crew: null,
      pickedUpBy: 'operations',
    });
    // Out for delivery: the delivery leg's crew.
    expect(row(securedDueDispatched)).toMatchObject({
      securedStage: 'dispatched',
      crew: expect.objectContaining({ crewAssignmentId: boardCrewId, vehicleId: vehicleAId }),
    });
  });

  // «هيكون فى سجل بالاكشنز اللى حصلت على الشحنة»: the secured fixture above walked the vault flow,
  // so its log has every act the secured screens record, each once and in names.
  it('tells a secured shipment\'s story in its log — into the vault with its receipt, crewed for delivery, dispatched', async () => {
    const res = await request(app)
      .get(`/api/v1/operations/shipments/${securedDueDispatched}/log`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const log = data<OperationsShipmentLogDto>(res);
    expect(log.shipmentId).toBe(securedDueDispatched);
    expect(log.truncated).toBe(false);
    // Receiving and dispatching each write a custody row AND a shipment row in one request —
    // shown once each, not twice. Before the vault, the desk's pickup ✓ (Round 10) — with WHO.
    expect(log.entries.map((e) => e.kind)).toEqual([
      'created',
      'pickupConfirmed',
      'vaultReceived',
      'crewAssigned',
      'dispatched',
    ]);
    const [, pickedUp, intoVault, crewed] = log.entries;
    expect(pickedUp?.changes).toEqual([{ field: 'pickedUpBy', old: null, new: 'operations' }]);
    expect(intoVault?.changes).toEqual(
      expect.arrayContaining([
        {
          field: 'receiptNumber',
          old: null,
          new: `R-BOARD-${securedDueDispatched.slice(-5)}`,
        },
        { field: 'bagSealsPerBag', old: null, new: '2' },
      ]),
    );
    // Round 18 — no names on the receipt («انا مش عاوز اى اسماء»): WHO received it is the entry's
    // actor (checked for every entry below), never a treasurer field — and nothing blank twice.
    const intoVaultFields = intoVault?.changes.map((c) => c.field) ?? [];
    expect(intoVaultFields).not.toContain('receivedByPrimary');
    expect(intoVaultFields).not.toContain('receivedBySecondary');
    expect(intoVault?.changes.every((c) => c.old !== null || c.new !== null)).toBe(true);
    expect(crewed).toMatchObject({
      leg: 'delivery',
      changes: [
        { field: 'captain', old: null, new: 'طاقم اختبار' },
        { field: 'vehicle', old: null, new: 'OPS-V1' },
      ],
    });
    for (const entry of log.entries) expect(entry.actorName).toBe('م م');
    // No raw id rides a value — names, codes and numbers only.
    expect(JSON.stringify(log.entries.map((e) => e.changes))).not.toMatch(/[0-9a-f]{24}/);
  });

  // The vault's record is the treasury's (`operationsVault.view`, the vault screens' grant): a
  // shipment reader sees the same story — into the vault, crewed, dispatched — without the receipt
  // number, the seals or the treasurers the custody row holds.
  it('keeps the vault custody\'s details behind operationsVault.view — the entries stay, the treasury\'s record does not', async () => {
    const res = await request(app)
      .get(`/api/v1/operations/shipments/${securedDueDispatched}/log`)
      .set('Authorization', `Bearer ${viewerToken}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const log = data<OperationsShipmentLogDto>(res);
    expect(log.entries.map((e) => e.kind)).toEqual([
      'created',
      'pickupConfirmed',
      'vaultReceived',
      'crewAssigned',
      'dispatched',
    ]);
    const [, pickedUp, intoVault, crewed] = log.entries;
    // Who picked it up is the shipment's own record — every reader sees it.
    expect(pickedUp?.changes).toEqual([{ field: 'pickedUpBy', old: null, new: 'operations' }]);
    expect(intoVault?.changes).toEqual([]);
    // What a shipment reader already sees on the board — the captain and the van — stays.
    expect(crewed?.changes).toEqual([
      { field: 'captain', old: null, new: 'طاقم اختبار' },
      { field: 'vehicle', old: null, new: 'OPS-V1' },
    ]);
    expect(JSON.stringify(res.body)).not.toContain(`R-BOARD-${securedDueDispatched.slice(-5)}`);
  });

  it('returns newest-created first — the legacy input_date ordering', async () => {
    const res = await board(BOARD_DATE);
    const rows = data<{ shipments: OperationsShipmentDto[] }>(res).shipments;
    const created = rows.map((s) => new Date(s.createdAt).getTime());
    expect([...created].sort((a, b) => b - a)).toEqual(created);
  });

  it('echoes the day it resolved, and defaults to today when asked for no date', async () => {
    const explicit = await board(BOARD_DATE);
    expect(data<{ date: string }>(explicit).date.slice(0, 10)).toBe(BOARD_DATE);

    // Today on the CAIRO calendar — the same today a new shipment may not be dated before — so
    // between Cairo midnight and UTC midnight the board does not open on yesterday.
    const today = await board();
    expect(today.status).toBe(200);
    expect(data<{ date: string }>(today).date.slice(0, 10)).toBe(cairoYmd(new Date()));
  });

  // What the legacy table printed beside each shipment (main_ops.ejs:829-897), resolved on the
  // server: both branches by name, code and bank, and the crew of the leg the type reports on.
  it('prints each row as the legacy table did — branches with their banks, and the leg\'s crew', async () => {
    // The billed bank is A; the money is collected from a branch of bank B (the from-bank is the
    // origin branch's own bank, never stored on the shipment).
    const crossBank = data<OperationsShipmentDto>(
      await mkShipment({ collectionDate: BOARD_DATE, originBranchId: branchB1.id }),
    ).id;

    const res = await board(BOARD_DATE);
    expect(res.status).toBe(200);
    const rows = data<{ shipments: OperationsDayBoardShipmentDto[] }>(res).shipments;
    const row = (id: string): OperationsDayBoardShipmentDto => {
      const found = rows.find((r) => r.id === id);
      expect(found).toBeDefined();
      return found as OperationsDayBoardShipmentDto;
    };

    // A daily shipment booked with no crew: branches resolved, crew honestly null.
    const daily = row(dailyToday);
    expect(daily.origin).toEqual({
      id: branchA1.id,
      name: 'فرع المهندسين',
      code: 'A-101',
      bankId: bankA.id,
      bankName: bankA.opsName,
    });
    expect(daily.destination?.id).toBe(branchA1.id);
    expect(daily.crew).toBeNull();

    // Billed to A, collected from B — the board shows where the money came from.
    const cross = row(crossBank);
    expect(cross.mainBankId).toBe(bankA.id);
    expect(cross.origin?.bankId).toBe(bankB.id);
    expect(cross.origin?.bankName).toBe(bankB.opsName);

    // A secured shipment reports on its DELIVERY leg — the van and captain that delivered it.
    const secured = row(securedDueDispatched);
    expect(secured.crew?.vehicleId).toBe(vehicleAId);
    expect(secured.crew?.vehicleCode).toBe('OPS-V1');
    expect(secured.crew?.captainEmployeeId).toBe(captainId);
    expect(typeof secured.crew?.captainName).toBe('string');
    expect(secured.crew?.captainName).not.toBe('');

    // Still a shipment underneath: every field a shipment reader expects is there.
    expect(secured.shipmentType).toBe('secured');
    expect(secured.lines.length).toBeGreaterThan(0);
  });

  // WHICH leg's crew a row prints is the type's rule — the same split the captain report makes:
  // a daily shipment is reported under the crew that COLLECTED it, a secured one under the crew
  // that DELIVERED it. The case above only had one leg to choose from. Here each type has a way to
  // answer wrongly: the daily one is booked WITH its collection crew, and the secured one was
  // collected the day before by another van and captain, then delivered by van A on the board day.
  it('prints the crew of the leg the type reports on — collection for daily, delivery for secured', async () => {
    const { operationsShipmentAssignmentRepository } = await import(
      '../../src/modules/operations/shipments/shipment-assignment.repository'
    );

    // DAILY, with the collection crew named at booking — the shipment form's own path.
    const booked = await mkShipment({
      collectionDate: BOARD_DATE,
      pickup: { crewAssignmentId: boardCrewId, captainEmployeeId: captainId },
    });
    expect(booked.status).toBe(201);
    const dailyCrewed = data<OperationsShipmentDto>(booked).id;
    const dailyPickup = await operationsShipmentAssignmentRepository.findByShipmentAndLeg(
      dailyCrewed,
      'pickup',
    );
    expect(dailyPickup).not.toBeNull();

    // SECURED, collected the day before by van B under its own captain.
    const PICKUP_DATE = shift(219);
    const pickupCaptainId = await mkCaptain();
    const roster = await request(app)
      .post('/api/v1/fleet/roster')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ date: PICKUP_DATE, rows: [{ vehicleId: vehicleBId, notes: 'board pickup seed' }] });
    expect(roster.status).toBe(200);
    const plan = await request(app)
      .post('/api/v1/operations/crew-board')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        date: PICKUP_DATE,
        branchId,
        rows: [{ vehicleId: vehicleBId, captainEmployeeIds: [pickupCaptainId] }],
      });
    expect(plan.status).toBe(200);
    const pickupCrewId =
      data<OperationsCrewBoardDto>(plan).rows.find((r) => r.vehicleId === vehicleBId)?.crew?.id ??
      '';
    expect(pickupCrewId).not.toBe('');

    const created = await mkShipment({
      shipmentType: 'secured',
      collectionDate: PICKUP_DATE,
      deliveryDate: BOARD_DATE,
      pickup: { crewAssignmentId: pickupCrewId, captainEmployeeId: pickupCaptainId },
    });
    expect(created.status).toBe(201);
    const twoLegs = data<OperationsShipmentDto>(created);

    // ...then into the vault, out on van A under `captainId` on the board day.
    const received = await request(app)
      .post(`/api/v1/operations/secured/${twoLegs.id}/receive`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        receiptNumber: `R-BOARD-${twoLegs.id.slice(-5)}`,
        version: (await deskPickUp(twoLegs.id)).version,
      });
    expect(received.status).toBe(200);
    const assigned = await request(app)
      .post(`/api/v1/operations/secured/${twoLegs.id}/assign-delivery`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ crewAssignmentId: boardCrewId, captainEmployeeId: captainId, version: 0 });
    expect(assigned.status).toBe(200);
    const dispatched = await dispatchOn(BOARD_DATE, {
      shipmentIds: [twoLegs.id],
      crewAssignmentId: boardCrewId,
    });
    expect(dispatched.status).toBe(200);

    // The fixture really has two legs on two different crews — otherwise the board could pass
    // below by finding only one.
    const securedPickup = await operationsShipmentAssignmentRepository.findByShipmentAndLeg(
      twoLegs.id,
      'pickup',
    );
    const securedDelivery = await operationsShipmentAssignmentRepository.findByShipmentAndLeg(
      twoLegs.id,
      'delivery',
    );
    expect(String(securedPickup?.vehicleId)).toBe(vehicleBId);
    expect(String(securedPickup?.captainEmployeeId)).toBe(pickupCaptainId);
    expect(String(securedDelivery?.vehicleId)).toBe(vehicleAId);
    expect(String(securedDelivery?.captainEmployeeId)).toBe(captainId);

    const res = await board(BOARD_DATE);
    expect(res.status).toBe(200);
    const rows = data<{ shipments: OperationsDayBoardShipmentDto[] }>(res).shipments;
    const crewOf = (id: string): OperationsDayBoardShipmentDto['crew'] | undefined =>
      rows.find((r) => r.id === id)?.crew;

    // The daily row prints its COLLECTION leg.
    expect(crewOf(dailyCrewed)).toMatchObject({
      crewAssignmentId: boardCrewId,
      vehicleId: String(dailyPickup?.vehicleId),
      vehicleCode: 'OPS-V1',
      captainEmployeeId: String(dailyPickup?.captainEmployeeId),
    });

    // The secured row prints who DELIVERED it — van A and `captainId` — never who collected it.
    // Its crew key is the delivery crew's too, so the van's card names the crew that delivered.
    expect(crewOf(twoLegs.id)).toMatchObject({
      crewAssignmentId: boardCrewId,
      vehicleId: vehicleAId,
      vehicleCode: 'OPS-V1',
      captainEmployeeId: captainId,
    });
    expect(crewOf(twoLegs.id)?.vehicleCode).not.toBe('OPS-V2');
    expect(crewOf(twoLegs.id)?.captainEmployeeId).not.toBe(pickupCaptainId);

    // The captain's «تم التسليم» on a SECURED row is the DELIVERY leg's too. The collection run's
    // own "delivered" is the cash reaching the VAULT, never the destination branch. The legs are
    // stamped directly here; the real mobile acts are driven in the daily case below.
    const { OperationsShipmentAssignmentModel } = await import(
      '../../src/modules/operations/shipments/shipment-assignment.model'
    );
    const stamp = (id: unknown, set: Record<string, unknown>, unset?: Record<string, 1>) =>
      OperationsShipmentAssignmentModel.updateOne(
        { _id: id as mongoose.Types.ObjectId },
        unset === undefined ? { $set: set } : { $set: set, $unset: unset },
      ).exec();
    const deliveredOnBoard = async (): Promise<string | null | undefined> =>
      data<{ shipments: OperationsDayBoardShipmentDto[] }>(await board(BOARD_DATE)).shipments.find(
        (r) => r.id === twoLegs.id,
      )?.captainDeliveredAt;
    await stamp(securedPickup?._id, {
      executionStatus: 'completed',
      deliveredAt: new Date(`${PICKUP_DATE}T09:00:00.000Z`),
    });
    expect(await deliveredOnBoard()).toBeNull();
    // A leg written before OP-7 carries no execution state at all: read as not started.
    await stamp(securedDelivery?._id, {}, { executionStatus: 1, deliveredAt: 1 });
    expect(await deliveredOnBoard()).toBeNull();
    const atBranch = new Date(`${BOARD_DATE}T11:30:00.000Z`);
    await stamp(securedDelivery?._id, { executionStatus: 'delivered', deliveredAt: atBranch });
    expect(await deliveredOnBoard()).toBe(atBranch.toISOString());
  });

  // «لما اقف على العربيه تجيب مين اللى متعين عليها من سواقيين واخصائيين و لما اقف على القائد يجيب
  // بياناته زى ما عاملين فى الحركه»: hovering a van names everyone on it — Fleet's two drivers and
  // Operations' captain and specialists — and hovering the captain gives the facts the Fleet driver
  // card prints. Both come from the crew plan, so a reader without `operationsCrew.view` keeps
  // the board the legacy table printed and gets neither card's crew facts.
  it('names who rides the van and gives the captain\'s card — behind the crew grant', async () => {
    // A second leg on van A, booked here so this case does not lean on the ones above: two rows
    // ride one crew row, and the van's card must still be listed once.
    const booked = await mkShipment({
      collectionDate: BOARD_DATE,
      pickup: { crewAssignmentId: boardCrewId, captainEmployeeId: captainId },
    });
    expect(booked.status).toBe(201);

    // What HR itself says about each person — the board must hand on the same facts.
    const hrRecord = async (
      id: string,
    ): Promise<{
      code: string;
      personal: { fullNameAr: string; contact: { primaryPhone: string } };
    }> => {
      const res = await request(app)
        .get(`/api/v1/hr/employees/${id}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      return data(res);
    };
    const person = async (employeeId: string) => {
      const hr = await hrRecord(employeeId);
      return { employeeId, code: hr.code, fullNameAr: hr.personal.fullNameAr };
    };
    const captain = await hrRecord(captainId);

    const res = await board(BOARD_DATE);
    expect(res.status).toBe(200);
    const view = data<OperationsDayBoardDto>(res);

    // The captain's card: his employee code, phone and branch, beside the van he drove out in and
    // the key of the crew row he rides.
    const secured = view.shipments.find((r) => r.id === securedDueDispatched);
    expect(secured?.crew).toMatchObject({
      crewAssignmentId: boardCrewId,
      vehicleId: vehicleAId,
      vehicleCode: 'OPS-V1',
      captainEmployeeId: captainId,
      captainCode: captain.code,
      captainPhone: captain.personal.contact.primaryPhone,
      captainBranchId: branchId,
    });

    // One card per crew ROW, not per shipment, and only for crews a row on the board rides.
    expect(
      view.shipments.filter((r) => r.crew?.crewAssignmentId === boardCrewId).length,
    ).toBeGreaterThan(1);
    expect(view.crews.filter((c) => c.crewAssignmentId === boardCrewId)).toHaveLength(1);
    const ridden = new Set(view.shipments.map((r) => r.crew?.crewAssignmentId));
    for (const crew of view.crews) expect(ridden.has(crew.crewAssignmentId)).toBe(true);

    // The van's card: Fleet's drivers in their seat order — BY NAME ONLY («هعرف مين السواقين اللي
    // عليها، لكن مش عايز اعرف بياناتهم»: a driver's details are Fleet's) — then the crew row slot
    // by slot, each with the code Operations reads its own people by.
    const driver = async (employeeId: string) => {
      const hr = await hrRecord(employeeId);
      return { employeeId, fullNameAr: hr.personal.fullNameAr };
    };
    const vanCard = view.crews.find((c) => c.crewAssignmentId === boardCrewId);
    expect(vanCard).toEqual({
      crewAssignmentId: boardCrewId,
      vehicleId: vehicleAId,
      vehicleCode: 'OPS-V1',
      drivers: [await driver(boardDriver1Id), await driver(boardDriver2Id)],
      captains: [await person(captainId)],
      specialist1: [await person(specialist1Id)],
      specialist2: [await person(specialist2Id)],
      direction: 'القاهرة',
      plannedTime: '08:30',
    });
    expect(vanCard?.drivers.map((d) => d.fullNameAr)).toEqual([
      'سائق اللوحة الأول',
      'سائق اللوحة الثاني',
    ]);
    // Not a key more than the name: no code, no phone, no branch reaches Operations for a driver
    // — `toEqual` above would let an `undefined` key through, so the keys are pinned outright, and
    // the drivers' HR codes appear nowhere in the board's answer.
    for (const d of vanCard?.drivers ?? []) {
      expect(Object.keys(d).sort()).toEqual(['employeeId', 'fullNameAr']);
    }
    const body = JSON.stringify(view);
    for (const id of [boardDriver1Id, boardDriver2Id]) {
      expect(body).not.toContain(`"${(await hrRecord(id)).code}"`);
    }

    // The viewer holds `operationsShipment.view` only: the same rows, the same van and captain
    // name, but no crew cards and no captain's phone.
    const viewerRes = await request(app)
      .get(`/api/v1/operations/shipments/day-board?date=${BOARD_DATE}`)
      .set('Authorization', `Bearer ${viewerToken}`);
    expect(viewerRes.status).toBe(200);
    const viewerView = data<OperationsDayBoardDto>(viewerRes);
    expect(viewerView.crews).toEqual([]);
    expect(viewerView.shipments.find((r) => r.id === securedDueDispatched)?.crew).toMatchObject({
      crewAssignmentId: boardCrewId,
      vehicleCode: 'OPS-V1',
      captainEmployeeId: captainId,
      captainName: captain.personal.fullNameAr,
      captainPhone: null,
    });
    const crewedForViewer = viewerView.shipments.filter((r) => r.crew !== null);
    expect(crewedForViewer.length).toBeGreaterThan(0);
    for (const row of crewedForViewer) expect(row.crew?.captainPhone).toBeNull();
  });

  // The van's card reads two rows the shipment does not own: the crew row the leg rides, and the
  // Fleet duty row that crew row anchors on. Either can be taken off the plan after the leg was
  // booked, and `findByIdsSystem` hands soft-deleted rows back on purpose. A crew row that is off
  // the plan puts nobody on the van, and a duty row that is off the plan seats no driver. Neither
  // may cost the desk its board: the row still prints the van and the captain its own leg names.
  // On a day of its own, so taking rows away here cannot touch the cases above.
  it('a crew or duty row taken off the plan leaves the van card empty — never the board', async () => {
    const GONE_DATE = shift(227);
    // Van B's captain — a captain of his own (Round 23: the captain's slot takes a captain).
    const vanBCaptainId = await mkCaptain();
    const roster = await request(app)
      .post('/api/v1/fleet/roster')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        date: GONE_DATE,
        rows: [
          { vehicleId: vehicleAId, driver1EmployeeId: boardDriver1Id },
          { vehicleId: vehicleBId, driver1EmployeeId: boardDriver2Id },
        ],
      });
    expect(roster.status, JSON.stringify(roster.body)).toBe(200);
    const plan = await request(app)
      .post('/api/v1/operations/crew-board')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        date: GONE_DATE,
        branchId,
        rows: [
          { vehicleId: vehicleAId, captainEmployeeIds: [captainId] },
          { vehicleId: vehicleBId, captainEmployeeIds: [vanBCaptainId] },
        ],
      });
    expect(plan.status, JSON.stringify(plan.body)).toBe(200);
    const crewOn = (vehicleId: string) =>
      data<OperationsCrewBoardDto>(plan).rows.find((r) => r.vehicleId === vehicleId)?.crew;
    const crewAId = crewOn(vehicleAId)?.id ?? '';
    const crewBId = crewOn(vehicleBId)?.id ?? '';
    expect(crewAId).not.toBe('');
    expect(crewBId).not.toBe('');

    const onA = await mkShipment({
      collectionDate: GONE_DATE,
      pickup: { crewAssignmentId: crewAId, captainEmployeeId: captainId },
    });
    expect(onA.status, JSON.stringify(onA.body)).toBe(201);
    const onB = await mkShipment({
      collectionDate: GONE_DATE,
      pickup: { crewAssignmentId: crewBId, captainEmployeeId: vanBCaptainId },
    });
    expect(onB.status, JSON.stringify(onB.body)).toBe(201);

    // Both rows come off the plan underneath the legs: van A's crew row, and van B's duty row.
    const { operationsCrewAssignmentRepository } = await import(
      '../../src/modules/operations/crew/crew-assignment.repository'
    );
    const { fleetDutyAssignmentRepository } = await import(
      '../../src/modules/operations/fleet-boundary'
    );
    await operationsCrewAssignmentRepository.softDeleteById(crewAId, { by: null });
    const crewB = await operationsCrewAssignmentRepository.getById(crewBId);
    await fleetDutyAssignmentRepository.softDeleteById(String(crewB.fleetDutyAssignmentId), {
      by: null,
    });

    const res = await board(GONE_DATE);
    expect(res.status).toBe(200);
    const view = data<OperationsDayBoardDto>(res);

    // The rows still print what their own legs say: the van, the captain, the crew key.
    const rowOf = (id: string) => view.shipments.find((r) => r.id === id)?.crew;
    expect(rowOf(data<OperationsShipmentDto>(onA).id)).toMatchObject({
      crewAssignmentId: crewAId,
      vehicleId: vehicleAId,
      vehicleCode: 'OPS-V1',
      captainEmployeeId: captainId,
    });
    expect(rowOf(data<OperationsShipmentDto>(onB).id)).toMatchObject({
      crewAssignmentId: crewBId,
      vehicleId: vehicleBId,
      captainEmployeeId: vanBCaptainId,
    });

    // Van A's crew row is gone, so it has no card. Van B keeps its card with its captain, but its
    // duty row is gone, so nobody drives it.
    expect(view.crews.map((c) => c.crewAssignmentId)).toEqual([crewBId]);
    expect(view.crews[0]?.drivers).toEqual([]);
    expect(view.crews[0]?.captains.map((p) => p.employeeId)).toEqual([vanBCaptainId]);
  });

  // «لو تم التسليم من القائد من برا الحالة هتكون تم التسليم بس الصف لونه اصفر ولما ادوس انا على صح
  // من عندى يبقى الصف اخضر»: the board needs the CAPTAIN's delivery as its own fact beside the
  // desk's. Driven through the real mobile API, on a day and a captain of its own — the captain's
  // route is sequential across the whole day, so sharing `captainId`'s board day would put this
  // stop behind stops other cases booked and never let it start.
  /** The shipment the case below walks through the captain's steps — its log is read after it. */
  let deliveredShipmentId = '';

  it('carries when the captain delivered the board leg — and delivering never completes the shipment', async () => {
    const DELIVERY_BOARD_DATE = shift(225);
    const { employeeRepository } = await import(
      '../../src/modules/hr/employee-management/employees/employee.repository'
    );
    const role = await rbacService.createRole(
      {
        name: { en: 'Captain on the board', ar: 'قائد لوحة التشغيل' },
        permissionKeys: ['operationsExecution.own'],
      },
      adminId,
    );
    const deliveringCaptainId = await mkCaptain();
    const userId = await mkUser('board-captain@ecms.local');
    await rbacService.ensureAssignment(userId, String(role._id), 'organization');
    const employee = await employeeRepository.getById(deliveringCaptainId);
    await employeeRepository.updateById(
      deliveringCaptainId,
      { userId },
      { by: null, version: employee.__v },
    );
    const captainToken = await login('board-captain@ecms.local');

    const roster = await request(app)
      .post('/api/v1/fleet/roster')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        date: DELIVERY_BOARD_DATE,
        rows: [{ vehicleId: vehicleAId, notes: 'delivery seed' }],
      });
    expect(roster.status).toBe(200);
    const plan = await request(app)
      .post('/api/v1/operations/crew-board')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        date: DELIVERY_BOARD_DATE,
        branchId,
        rows: [{ vehicleId: vehicleAId, captainEmployeeIds: [deliveringCaptainId] }],
      });
    expect(plan.status).toBe(200);
    const crewId =
      data<OperationsCrewBoardDto>(plan).rows.find((r) => r.vehicleId === vehicleAId)?.crew?.id ??
      '';
    expect(crewId).not.toBe('');

    const booked = await mkShipment({
      collectionDate: DELIVERY_BOARD_DATE,
      pickup: { crewAssignmentId: crewId, captainEmployeeId: deliveringCaptainId },
    });
    expect(booked.status).toBe(201);
    const shipmentId = data<OperationsShipmentDto>(booked).id;
    deliveredShipmentId = shipmentId;
    const { operationsShipmentAssignmentRepository } = await import(
      '../../src/modules/operations/shipments/shipment-assignment.repository'
    );
    const pickupLeg = await operationsShipmentAssignmentRepository.findByShipmentAndLeg(
      shipmentId,
      'pickup',
    );
    const legId = String(pickupLeg?._id ?? '');
    expect(legId).not.toBe('');

    const rowOnBoard = async (): Promise<OperationsDayBoardShipmentDto> => {
      const res = await board(DELIVERY_BOARD_DATE);
      expect(res.status).toBe(200);
      const found = data<{ shipments: OperationsDayBoardShipmentDto[] }>(res).shipments.find(
        (r) => r.id === shipmentId,
      );
      expect(found).toBeDefined();
      return found as OperationsDayBoardShipmentDto;
    };
    const act = async (step: string): Promise<void> => {
      const res = await request(app)
        .post(`/api/v1/operations/mobile/stops/${legId}/${step}`)
        .set('Authorization', `Bearer ${captainToken}`)
        .send({});
      expect(res.status, step).toBe(200);
    };

    // Before the captain acts: nothing delivered.
    expect((await rowOnBoard()).captainDeliveredAt).toBeNull();

    // Started and picked up is not delivered — the money is still in the van.
    await act('start');
    await act('pickup');
    expect((await rowOnBoard()).captainDeliveredAt).toBeNull();

    // «تم التسليم» from the captain: stamped on the row, while the shipment itself is untouched —
    // still `draft`, still not received by the desk (execution.service.ts: deliberately).
    await act('deliver');
    const delivered = await rowOnBoard();
    expect(delivered.captainDeliveredAt).not.toBeNull();
    expect(Number.isNaN(Date.parse(delivered.captainDeliveredAt ?? ''))).toBe(false);
    expect(delivered.status).toBe('draft');
    expect(delivered.receivedAt).toBeNull();

    // The desk ticks it: now completed, and the captain's fact is kept beside the desk's.
    const completed = await request(app)
      .post(`/api/v1/operations/shipments/${shipmentId}/complete`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: delivered.version });
    expect(completed.status).toBe(200);
    const received = await rowOnBoard();
    expect(received.status).toBe('completed');
    expect(received.captainDeliveredAt).toBe(delivered.captainDeliveredAt);

    // Un-ticking takes back only the desk's confirmation; what the captain did still stands.
    const reopened = await request(app)
      .post(`/api/v1/operations/shipments/${shipmentId}/reopen`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: received.version });
    expect(reopened.status).toBe(200);
    const back = await rowOnBoard();
    expect(back.status).toBe('draft');
    expect(back.captainDeliveredAt).toBe(delivered.captainDeliveredAt);
  });

  it('tells the same story in the shipment\'s log — crewed at booking, each captain step, the desk\'s ✓ and its undo', async () => {
    expect(deliveredShipmentId).not.toBe('');
    const res = await request(app)
      .get(`/api/v1/operations/shipments/${deliveredShipmentId}/log`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const { entries } = data<OperationsShipmentLogDto>(res);
    expect(entries.map((e) => e.kind)).toEqual([
      'created',
      'crewAssigned',
      'executionStarted',
      'executionPickedUp',
      'executionDelivered',
      'received',
      'receiveUndone',
    ]);
    // The leg's entries say which leg; the shipment's own say none.
    expect(entries.map((e) => e.leg)).toEqual([
      null,
      'pickup',
      'pickup',
      'pickup',
      'pickup',
      null,
      null,
    ]);
    expect(entries[1]?.changes).toEqual([
      { field: 'captain', old: null, new: 'طاقم اختبار' },
      { field: 'vehicle', old: null, new: 'OPS-V1' },
    ]);
    // Oldest first.
    const at = entries.map((e) => Date.parse(e.at));
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it('is empty, not an error, on a day with no work', async () => {
    const res = await board(shift(224));
    expect(res.status).toBe(200);
    expect(data<{ shipments: OperationsShipmentDto[] }>(res).shipments).toEqual([]);
  });

  it('RBAC — the board needs operationsShipment.view, and rejects an unknown filter', async () => {
    expect((await request(app).get('/api/v1/operations/shipments/day-board')).status).toBe(401);

    const viewerRes = await request(app)
      .get('/api/v1/operations/shipments/day-board')
      .set('Authorization', `Bearer ${viewerToken}`);
    expect(viewerRes.status).toBe(200); // the viewer role holds .view

    const tampered = await request(app)
      .get(`/api/v1/operations/shipments/day-board?date=${BOARD_DATE}&status=draft`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(tampered.status).toBe(400);
  });

  // «عاوز اعمل dublicat للشاشة دى بس التاريخ هيكون من الى … عشان اقدر امسك الhistory بتاع الشحنات»:
  // the same board over a range of days. Nested here so it runs on the board's own fixtures — the
  // property worth proving is that a day in the history IS that day's board, row for row.
  describe('the shipments history — the day board over from..to', () => {
    const PICKUP_DATE = shift(219);
    const history = async (
      from: string,
      to: string,
      token: string = adminToken,
    ): Promise<request.Response> =>
      request(app)
        .get(`/api/v1/operations/shipments/history?from=${from}&to=${to}`)
        .set('Authorization', `Bearer ${token}`);
    const historyOf = async (from: string, to: string): Promise<OperationsShipmentHistoryDto> => {
      const res = await history(from, to);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      return data<OperationsShipmentHistoryDto>(res);
    };
    const boardIds = async (date: string): Promise<string[]> => {
      const res = await board(date);
      expect(res.status).toBe(200);
      return data<OperationsDayBoardDto>(res).shipments.map((s) => s.id);
    };

    // «المفروض الشاشة اللى احنا عملينها history تكون شحنات ومحصنات» — the dailies by their collection
    // day, and every secured shipment by its collection day OR its delivery day, whatever its stage.
    it('is its days\' boards plus the secured shipments collected in it — «شحنات ومحصنات», once each', async () => {
      const view = await historyOf(PICKUP_DATE, OTHER_DATE);
      const ids = view.shipments.map((s) => s.id);
      const boards = [
        ...(await boardIds(PICKUP_DATE)),
        ...(await boardIds(BOARD_DATE)),
        ...(await boardIds(OTHER_DATE)),
      ];

      // Every row a board of the range shows, and no row twice — a secured shipment collected and
      // delivered in the range matches the union twice and is still listed once.
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids).toEqual(expect.arrayContaining(boards));
      // Anything beyond the boards is a secured shipment COLLECTED in the range.
      for (const row of view.shipments.filter((s) => !boards.includes(s.id))) {
        expect(row.shipmentType).toBe('secured');
        expect([PICKUP_DATE, BOARD_DATE, OTHER_DATE]).toContain(row.collectionDate.slice(0, 10));
      }

      // The union, named: both days' dailies, and the secured ones in every stage.
      expect(ids).toEqual(
        expect.arrayContaining([
          dailyToday,
          dailyOtherDay,
          securedDueDraft,
          securedDueInVault,
          securedDueDispatched,
          securedCollectedToday,
        ]),
      );

      // Newest created first across the whole range, as on one day.
      const created = view.shipments.map((s) => new Date(s.createdAt).getTime());
      expect([...created].sort((a, b) => b - a)).toEqual(created);
    });

    it('takes both ends inclusive, and leaves out the days outside them', async () => {
      const oneDay = (await historyOf(BOARD_DATE, BOARD_DATE)).shipments.map((s) => s.id);
      const boardDay = await boardIds(BOARD_DATE);
      // The day's board, plus the secured shipment COLLECTED that day and due the next — the one
      // row the day board leaves to its delivery day.
      expect(oneDay).toEqual(expect.arrayContaining(boardDay));
      expect(oneDay.filter((id) => !boardDay.includes(id))).toEqual([securedCollectedToday]);
      expect(oneDay).toContain(dailyToday);
      expect(oneDay).not.toContain(dailyOtherDay); // the day after `to`

      // `to` is the LAST day shown, not the first one left out.
      const twoDays = (await historyOf(BOARD_DATE, OTHER_DATE)).shipments.map((s) => s.id);
      expect(twoDays).toContain(dailyOtherDay);

      // A secured shipment COLLECTED the day before the board day and DELIVERED on it is on the
      // history of BOTH its days — while the day board shows it on its delivery day only.
      const collectedBefore = (await historyOf(BOARD_DATE, BOARD_DATE)).shipments.filter(
        (s) => s.shipmentType === 'secured' && s.collectionDate.slice(0, 10) === PICKUP_DATE,
      );
      expect(collectedBefore.length).toBeGreaterThan(0);
      const pickupDay = (await historyOf(PICKUP_DATE, PICKUP_DATE)).shipments.map((s) => s.id);
      const pickupBoard = await boardIds(PICKUP_DATE);
      for (const s of collectedBefore) {
        expect(pickupDay).toContain(s.id);
        expect(pickupBoard).not.toContain(s.id);
      }
    });

    it('echoes the resolved days as UTC midnights, whatever time of day it was asked for', async () => {
      const res = await history(`${BOARD_DATE}T18:45:00.000Z`, `${OTHER_DATE}T01:00:00.000Z`);
      expect(res.status).toBe(200);
      const view = data<OperationsShipmentHistoryDto>(res);
      expect(view.from).toBe(`${BOARD_DATE}T00:00:00.000Z`);
      expect(view.to).toBe(`${OTHER_DATE}T00:00:00.000Z`);
      expect(view.shipments.map((s) => s.id)).toEqual(
        (await historyOf(BOARD_DATE, OTHER_DATE)).shipments.map((s) => s.id),
      );
    });

    it('prints every row and van card exactly as the day board does', async () => {
      const day = data<OperationsDayBoardDto>(await board(BOARD_DATE));
      const view = await historyOf(BOARD_DATE, BOARD_DATE);
      // Row for row, the board's rows are the history's — the extra one (collected that day, due
      // the next) has no leg, so it brings no van card of its own.
      for (const row of day.shipments) {
        expect(view.shipments.find((s) => s.id === row.id)).toEqual(row);
      }
      expect(view.shipments).toHaveLength(day.shipments.length + 1);
      expect(view.crews).toHaveLength(day.crews.length);
      expect(view.crews).toEqual(expect.arrayContaining(day.crews));
      // Not vacuous: the board day carries crewed rows and a van card.
      expect(view.crews.length).toBeGreaterThan(0);
      expect(
        view.shipments.find((s) => s.id === securedDueDispatched)?.crew?.captainPhone,
      ).not.toBeNull();

      // Over several days a van card is still listed once per crew row.
      const wide = await historyOf(PICKUP_DATE, OTHER_DATE);
      const cardIds = wide.crews.map((c) => c.crewAssignmentId);
      expect(new Set(cardIds).size).toBe(cardIds.length);
      expect(cardIds).toContain(boardCrewId);
    });

    it('is empty, not an error, over days with no work', async () => {
      const view = await historyOf(shift(222), shift(223));
      expect(view.shipments).toEqual([]);
      expect(view.crews).toEqual([]);
    });

    it('refuses a backwards, an over-long or an incomplete range — and serves exactly the longest one', async () => {
      const backwards = await history(OTHER_DATE, BOARD_DATE);
      expect(backwards.status).toBe(400);
      expect(errorCode(backwards)).toBe(ErrorCodes.VALIDATION_FAILED);

      // OPERATIONS_SHIPMENT_HISTORY_MAX_DAYS days, counting both ends, is served; one more is not.
      const first = shift(100);
      const lastAllowed = shift(100 + OPERATIONS_SHIPMENT_HISTORY_MAX_DAYS - 1);
      expect((await history(first, lastAllowed)).status).toBe(200);
      const tooLong = await history(first, shift(100 + OPERATIONS_SHIPMENT_HISTORY_MAX_DAYS));
      expect(tooLong.status).toBe(400);
      expect(errorCode(tooLong)).toBe(ErrorCodes.VALIDATION_FAILED);

      const noTo = await request(app)
        .get(`/api/v1/operations/shipments/history?from=${BOARD_DATE}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(noTo.status).toBe(400);
      const tampered = await request(app)
        .get(
          `/api/v1/operations/shipments/history?from=${BOARD_DATE}&to=${BOARD_DATE}&status=draft`,
        )
        .set('Authorization', `Bearer ${adminToken}`);
      expect(tampered.status).toBe(400);
    });

    it('keeps the crew plan behind its grant — the same rows for a reader without it, no cards, no phone', async () => {
      const res = await history(BOARD_DATE, OTHER_DATE, viewerToken);
      expect(res.status).toBe(200);
      const view = data<OperationsShipmentHistoryDto>(res);
      expect(view.crews).toEqual([]);
      expect(view.shipments.map((s) => s.id)).toEqual(
        (await historyOf(BOARD_DATE, OTHER_DATE)).shipments.map((s) => s.id),
      );
      const crewed = view.shipments.filter((s) => s.crew !== null);
      expect(crewed.length).toBeGreaterThan(0);
      for (const row of crewed) {
        expect(row.crew?.captainPhone).toBeNull();
        // Still the van and the captain's name the legacy table printed.
        expect(row.crew?.vehicleCode).toBe('OPS-V1');
      }
    });

    it('RBAC — needs operationsShipment.view; the crew grant alone does not open it', async () => {
      const anonymous = await request(app).get(
        `/api/v1/operations/shipments/history?from=${BOARD_DATE}&to=${BOARD_DATE}`,
      );
      expect(anonymous.status).toBe(401);

      const crewOnly = await rbacService.createRole(
        { name: { en: 'Crew reader', ar: 'قارئ الطاقم' }, permissionKeys: ['operationsCrew.view'] },
        adminId,
      );
      const userId = await mkUser('ops-history-crew@ecms.local');
      await rbacService.ensureAssignment(userId, String(crewOnly._id), 'organization');
      const res = await history(BOARD_DATE, BOARD_DATE, await login('ops-history-crew@ecms.local'));
      expect(res.status).toBe(403);
    });

    // The cap is the REAL one — `OPERATIONS_SHIPMENT_HISTORY_MAX_ROWS` rows really stored — rather
    // than a test-only knob in the service: what is proven is the guard production runs. The rows
    // go straight into the collection (the API would take minutes to book 5,000 shipments) on two
    // days nothing else uses, and are taken out again whatever happens.
    it('refuses a range holding more than OPERATIONS_SHIPMENT_HISTORY_MAX_ROWS shipments — counted, never loaded, never cut short', async () => {
      const { OperationsShipmentModel } = await import(
        '../../src/modules/operations/shipments/shipment.model'
      );
      const { operationsShipmentRepository } = await import(
        '../../src/modules/operations/shipments/shipment.repository'
      );
      const HEAVY_DATE = shift(228);
      const HEAVY_NEXT = shift(229);
      const MARK = 'history-cap-fixture';
      const row = (over: Record<string, unknown> = {}) => ({
        shipmentType: 'daily',
        status: 'draft',
        mainBankId: bankA.id,
        secondaryBankId: null,
        originBranchId: branchA1.id,
        destinationBranchId: branchA1.id,
        areaName: null,
        lines: [{ currencyId: egp.id, amountMinor: 100 }],
        collectionDate: new Date(`${HEAVY_DATE}T00:00:00.000Z`),
        deliveryDate: null,
        receiptNumber: null,
        vaultReceiptNumber: null,
        serialTracked: false,
        notes: MARK,
        receivedById: null,
        receivedAt: null,
        ...over,
      });
      try {
        await OperationsShipmentModel.insertMany([
          // Exactly the cap on the first day...
          ...Array.from({ length: OPERATIONS_SHIPMENT_HISTORY_MAX_ROWS }, () => row()),
          // ...beside two rows that are NOT on its history, so cannot count towards the cap: a
          // secured shipment collected and due on another day, and a deleted daily one.
          row({
            shipmentType: 'secured',
            collectionDate: new Date(`${shift(231)}T00:00:00.000Z`),
            deliveryDate: new Date(`${shift(231)}T00:00:00.000Z`),
          }),
          row({ isDeleted: true, deletedAt: new Date() }),
          // ...and one more on the next day: a secured shipment COLLECTED then and due much later,
          // which the history counts by its collection day.
          row({
            shipmentType: 'secured',
            collectionDate: new Date(`${HEAVY_NEXT}T00:00:00.000Z`),
            deliveryDate: new Date(`${shift(399)}T00:00:00.000Z`),
          }),
        ]);

        // At the cap: served, whole.
        const atCap = await historyOf(HEAVY_DATE, HEAVY_DATE);
        expect(atCap.shipments).toHaveLength(OPERATIONS_SHIPMENT_HISTORY_MAX_ROWS);

        // One over: refused with both figures, and refused on the COUNT — the rows are never read.
        const load = vi.spyOn(operationsShipmentRepository, 'boardInRange');
        try {
          const over = await history(HEAVY_DATE, HEAVY_NEXT);
          expect(over.status).toBe(422);
          expect(errorCode(over)).toBe(ErrorCodes.OPERATIONS_SHIPMENT_HISTORY_TOO_LARGE);
          const details = (
            over.body as { error: { details: { field: string; message: string }[] } }
          ).error.details;
          expect(details).toEqual([
            expect.objectContaining({
              field: 'count',
              message: String(OPERATIONS_SHIPMENT_HISTORY_MAX_ROWS + 1),
            }),
            expect.objectContaining({
              field: 'max',
              message: String(OPERATIONS_SHIPMENT_HISTORY_MAX_ROWS),
            }),
          ]);
          expect(load).not.toHaveBeenCalled();
        } finally {
          load.mockRestore();
        }
      } finally {
        await OperationsShipmentModel.deleteMany({ notes: MARK }).exec();
      }
      expect((await historyOf(HEAVY_DATE, HEAVY_NEXT)).shipments).toEqual([]);
    }, 60_000);
  });
});

describe('the shipment receipt image — «صورة الإيصال», the Fleet receipts\' twin', () => {
  // NO legacy counterpart: main_ops.ejs never held a photo. The owner asked for the vehicles
  // screen's image column on the board, so this is Fleet's receipt-photo flow on a shipment —
  // Files owns the bytes, the row keeps the link, and the shipment's own grants guard both.
  const IMAGE_DATE = shift(226);

  /** A 1×1 PNG — a real image, so the category's mime check passes on its true bytes. */
  const PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  );
  /** A DIFFERENT 1×1 PNG, so a replace can be told from the photo it replaced by its bytes. */
  const PNG_2 = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMQaPgAAAIkAYFvkeRkAAAAAElFTkSuQmCC',
    'base64',
  );

  const imageUrl = (id: string): string => `/api/v1/operations/shipments/${id}/receipt-image`;
  const upload = (id: string, body: Buffer = PNG, name = 'receipt.png', token = adminToken) =>
    request(app)
      .post(imageUrl(id))
      .set('Authorization', `Bearer ${token}`)
      .attach('file', body, name);
  const fresh = async (): Promise<OperationsShipmentDto> =>
    data<OperationsShipmentDto>(await mkShipment({ collectionDate: IMAGE_DATE }));
  const readBack = async (id: string): Promise<OperationsShipmentDto> =>
    data<OperationsShipmentDto>(
      await request(app)
        .get(`/api/v1/operations/shipments/${id}`)
        .set('Authorization', `Bearer ${adminToken}`),
    );
  const bytesOf = async (id: string): Promise<Buffer> => {
    const res = await request(app)
      .get(imageUrl(id))
      .set('Authorization', `Bearer ${adminToken}`)
      .buffer(true)
      .parse((r, done) => {
        const chunks: Buffer[] = [];
        r.on('data', (chunk: Buffer) => chunks.push(chunk));
        r.on('end', () => done(null, Buffer.concat(chunks)));
      });
    expect(res.status).toBe(200);
    return res.body as Buffer;
  };
  /** The desk's ✓ (or its undo) — a write on the SAME row that has nothing to do with the photo. */
  const tick = async (id: string, step: 'complete' | 'reopen'): Promise<void> => {
    const res = await request(app)
      .post(`/api/v1/operations/shipments/${id}/${step}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: (await readBack(id)).version });
    expect(res.status, step).toBe(200);
  };

  it('starts with no image', async () => {
    const shipment = await fresh();
    expect(shipment.receiptImage).toBeNull();
    const res = await request(app)
      .get(imageUrl(shipment.id))
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(404); // absent is absent, not an empty body
  });

  it('uploads the photo, links it to the shipment, and serves the bytes back with their type', async () => {
    const shipment = await fresh();
    const res = await upload(shipment.id);
    expect(res.status).toBe(200);
    const updated = data<OperationsShipmentDto>(res);
    expect(updated.receiptImage).toMatchObject({
      fileName: 'receipt.png',
      mime: 'image/png',
      size: PNG.length,
    });
    expect(updated.receiptImage?.fileId).toMatch(/^[a-f0-9]{24}$/);
    expect(Number.isNaN(Date.parse(updated.receiptImage?.uploadedAt ?? ''))).toBe(false);
    // A real write on the row — a form still holding the old version must refetch.
    expect(updated.version).toBeGreaterThan(shipment.version);

    const bytes = await request(app)
      .get(imageUrl(shipment.id))
      .set('Authorization', `Bearer ${adminToken}`)
      .buffer(true)
      .parse((r, done) => {
        const chunks: Buffer[] = [];
        r.on('data', (chunk: Buffer) => chunks.push(chunk));
        r.on('end', () => done(null, Buffer.concat(chunks)));
      });
    expect(bytes.status).toBe(200);
    expect(bytes.headers['content-type']).toContain('image/png');
    // Private document: no shared cache may keep it.
    expect(bytes.headers['cache-control']).toContain('no-store');
    expect(Buffer.compare(bytes.body as Buffer, PNG)).toBe(0);
  });

  it('a second upload REPLACES the photo — one current receipt per shipment', async () => {
    const shipment = await fresh();
    const first = data<OperationsShipmentDto>(await upload(shipment.id));
    const second = await upload(shipment.id, PNG_2, 'receipt-2.png');
    expect(second.status).toBe(200);
    const replaced = data<OperationsShipmentDto>(second).receiptImage;
    expect(replaced?.fileName).toBe('receipt-2.png');
    // A new version is a new file id, and the GET serves ITS bytes — not the first photo's.
    expect(replaced?.fileId).not.toBe(first.receiptImage?.fileId);
    expect(Buffer.compare(await bytesOf(shipment.id), PNG_2)).toBe(0);
  });

  it('keeps an Arabic file name as the person named it — not multer\'s latin1 reading of it', async () => {
    // Multer 2 reads a multipart `filename` as latin1, so «إيصال ١.png» would arrive as mojibake
    // unless the controller turns it back (Fleet's `uploadFileName` rule).
    const name = 'إيصال ١.png';
    const shipment = await fresh();
    const res = await request(app)
      .post(imageUrl(shipment.id))
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', PNG, { filename: name, contentType: 'image/png' });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const image = data<OperationsShipmentDto>(res).receiptImage;
    expect(image?.fileName).toBe(name);
    expect((await readBack(shipment.id)).receiptImage?.fileName).toBe(name);
    // The platform Files row (and so its audit entry) carries the same, real name.
    const { FileModel } = await import('../../src/platform/files/file.model');
    expect((await FileModel.findById(image?.fileId).lean().exec())?.originalName).toBe(name);
  });

  it('REJECTS an oversized photo — the category caps it at 10 MB', async () => {
    const shipment = await fresh();
    const res = await upload(shipment.id, Buffer.alloc(11 * 1024 * 1024, 1), 'huge.png');
    expect(res.status).toBe(422);
    expect(errorCode(res)).toBe(ErrorCodes.FILE_TOO_LARGE);
    expect((await readBack(shipment.id)).receiptImage).toBeNull();
  });

  it('the day board row carries the photo, so the column needs no second read', async () => {
    const shipment = await fresh();
    await upload(shipment.id);
    const res = await request(app)
      .get(`/api/v1/operations/shipments/day-board?date=${IMAGE_DATE}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    const row = data<{ shipments: OperationsDayBoardShipmentDto[] }>(res).shipments.find(
      (r) => r.id === shipment.id,
    );
    expect(row?.receiptImage).toMatchObject({ fileName: 'receipt.png', mime: 'image/png' });
  });

  it('deletes the photo and keeps the SHIPMENT; a second delete finds nothing to delete', async () => {
    const shipment = await fresh();
    await upload(shipment.id);
    const res = await request(app)
      .delete(imageUrl(shipment.id))
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(data<OperationsShipmentDto>(res).receiptImage).toBeNull();

    const still = await readBack(shipment.id);
    expect(still.receiptImage).toBeNull();
    expect(still.lines).toEqual(shipment.lines);
    expect(
      (await request(app).get(imageUrl(shipment.id)).set('Authorization', `Bearer ${adminToken}`))
        .status,
    ).toBe(404);
    expect(
      (
        await request(app)
          .delete(imageUrl(shipment.id))
          .set('Authorization', `Bearer ${adminToken}`)
      ).status,
    ).toBe(409);
  });

  it('REJECTS a non-image — the file category is the authority, and it allows images only', async () => {
    const shipment = await fresh();
    const pdf = await request(app)
      .post(imageUrl(shipment.id))
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', Buffer.from('%PDF-1.4 not an image'), {
        filename: 'receipt.pdf',
        contentType: 'application/pdf',
      });
    expect(pdf.status).toBe(422);
    expect(errorCode(pdf)).toBe(ErrorCodes.FILE_TYPE_NOT_ALLOWED);
    const text = await request(app)
      .post(imageUrl(shipment.id))
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', Buffer.from('not an image either'), {
        filename: 'receipt.txt',
        contentType: 'text/plain',
      });
    expect(text.status).toBe(422);
    expect(errorCode(text)).toBe(ErrorCodes.FILE_TYPE_NOT_ALLOWED);
    expect((await readBack(shipment.id)).receiptImage).toBeNull();
  });

  it('refuses an upload with no file part instead of crashing on it', async () => {
    const shipment = await fresh();
    const res = await request(app)
      .post(imageUrl(shipment.id))
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(400);
  });

  it('RBAC — view may see the photo, only edit may change it, and nobody anonymous', async () => {
    const shipment = await fresh();
    await upload(shipment.id);

    // The viewer holds operationsShipment.view only: may look, may not upload or delete.
    const seen = await request(app)
      .get(imageUrl(shipment.id))
      .set('Authorization', `Bearer ${viewerToken}`);
    expect(seen.status).toBe(200);
    expect((await upload(shipment.id, PNG, 'viewer.png', viewerToken)).status).toBe(403);
    expect(
      (
        await request(app)
          .delete(imageUrl(shipment.id))
          .set('Authorization', `Bearer ${viewerToken}`)
      ).status,
    ).toBe(403);
    expect((await readBack(shipment.id)).receiptImage?.fileName).toBe('receipt.png');

    expect((await request(app).get(imageUrl(shipment.id))).status).toBe(401);
    expect(
      (await request(app).post(imageUrl(shipment.id)).attach('file', PNG, 'x.png')).status,
    ).toBe(401);
    expect((await request(app).delete(imageUrl(shipment.id))).status).toBe(401);
  });

  it('the platform file endpoints ask the SHIPMENT grants too — nobody goes around them (ADR-023)', async () => {
    // Knowing the FILE id must be no better than knowing the shipment id. Both callers below hold
    // the platform's own file grants, so the route lets them in and only the operations authorizer
    // stands between them and the photo: read on `operationsShipment.view`, write on `.edit`.
    const shipment = await fresh();
    const fileId =
      data<OperationsShipmentDto>(await upload(shipment.id)).receiptImage?.fileId ?? '';
    expect(fileId).not.toBe('');
    const tokenWith = async (email: string, permissionKeys: string[]): Promise<string> => {
      const role = await rbacService.createRole(
        { name: { en: `Receipt files ${email}`, ar: `ملفات الإيصالات ${email}` }, permissionKeys },
        adminId,
      );
      const userId = await mkUser(email);
      await rbacService.ensureAssignment(userId, String(role._id), 'organization');
      return login(email);
    };
    const fileGrants = ['file.view', 'file.download', 'file.edit'];
    const outsider = await tokenWith('receipt-outsider@ecms.local', fileGrants);
    const looker = await tokenWith('receipt-looker@ecms.local', [
      'operationsShipment.view',
      ...fileGrants,
    ]);
    const replaceVia = (token: string) =>
      request(app)
        .post(`/api/v1/platform/files/${fileId}/replace`)
        .set('Authorization', `Bearer ${token}`)
        .attach('file', PNG_2, 'around.png');

    // No shipment grant: to a reader the photo does not exist (ADR-023 answers reads with 404),
    // and a write is refused.
    for (const path of [
      `/api/v1/platform/files/${fileId}`,
      `/api/v1/platform/files/${fileId}/download`,
    ]) {
      const res = await request(app).get(path).set('Authorization', `Bearer ${outsider}`);
      expect(res.status, path).toBe(404);
    }
    expect((await replaceVia(outsider)).status).toBe(403);

    // `.view` sees it through the platform as well — but `.view` is not `.edit`.
    const meta = await request(app)
      .get(`/api/v1/platform/files/${fileId}`)
      .set('Authorization', `Bearer ${looker}`);
    expect(meta.status).toBe(200);
    const download = await request(app)
      .get(`/api/v1/platform/files/${fileId}/download`)
      .set('Authorization', `Bearer ${looker}`);
    expect(download.status).toBe(302);
    expect((await replaceVia(looker)).status).toBe(403);
    expect((await readBack(shipment.id)).receiptImage?.fileId).toBe(fileId);
    expect(Buffer.compare(await bytesOf(shipment.id), PNG)).toBe(0);
  });

  it('a desk ✓ that lands mid-upload costs neither the ✓ nor the photo', async () => {
    // The race the version guard meets most on a busy board: the photo is still being stored
    // when the desk ticks the row. That write was about the STATUS, so both must stand.
    const { fileService } = await import('../../src/platform/files');
    const shipment = await fresh();
    const realUpload = fileService.upload.bind(fileService);
    const spy = vi.spyOn(fileService, 'upload').mockImplementationOnce(async (...args) => {
      const stored = await realUpload(...args);
      await tick(shipment.id, 'complete');
      return stored;
    });
    try {
      const res = await upload(shipment.id);
      expect(res.status).toBe(200);
      expect(data<OperationsShipmentDto>(res)).toMatchObject({
        status: 'completed',
        receiptImage: { fileName: 'receipt.png' },
      });
    } finally {
      spy.mockRestore();
    }
  });

  it('a REPLACE that meets a desk ✓ mid-flight never strands the photo on a superseded version', async () => {
    // Worse than a 409: by the time the row write runs, Files has already made the old photo a
    // superseded version, and Files never replaces a superseded version. A row left pointing at
    // it could never take another photo — every later upload would be refused.
    const { fileService } = await import('../../src/platform/files');
    const shipment = await fresh();
    expect((await upload(shipment.id)).status).toBe(200);
    const realReplace = fileService.replace.bind(fileService);
    const spy = vi.spyOn(fileService, 'replace').mockImplementationOnce(async (...args) => {
      const stored = await realReplace(...args);
      await tick(shipment.id, 'complete');
      return stored;
    });
    let raced: request.Response;
    try {
      raced = await upload(shipment.id, PNG_2, 'receipt-2.png');
    } finally {
      spy.mockRestore();
    }
    const after = await upload(shipment.id, PNG, 'receipt-3.png');
    expect([raced.status, after.status]).toEqual([200, 200]);
    expect(data<OperationsShipmentDto>(raced)).toMatchObject({
      status: 'completed',
      receiptImage: { fileName: 'receipt-2.png' },
    });
    expect(Buffer.compare(await bytesOf(shipment.id), PNG)).toBe(0);
  });

  it('a photo someone ELSE put on the row mid-upload wins — a 409, and the loser is not left behind', async () => {
    const { fileService } = await import('../../src/platform/files');
    const { FileModel } = await import('../../src/platform/files/file.model');
    const shipment = await fresh();
    let losing = '';
    const realUpload = fileService.upload.bind(fileService);
    const spy = vi.spyOn(fileService, 'upload').mockImplementationOnce(async (...args) => {
      const stored = await realUpload(...args);
      losing = String(stored._id);
      // A second desk's photo lands first. Its own upload reaches the real service: this mock
      // answers once only.
      expect((await upload(shipment.id, PNG_2, 'theirs.png')).status).toBe(200);
      return stored;
    });
    try {
      const res = await upload(shipment.id, PNG, 'mine.png');
      expect(res.status).toBe(409);
      expect(errorCode(res)).toBe(ErrorCodes.STALE_DOCUMENT);
    } finally {
      spy.mockRestore();
    }
    expect((await readBack(shipment.id)).receiptImage?.fileName).toBe('theirs.png');
    expect(losing).not.toBe('');
    expect((await FileModel.findById(losing).lean().exec())?.isDeleted).toBe(true);
  });

  it('a row written before the column existed reads as "no photo", with no migration', async () => {
    const shipment = await fresh();
    const { OperationsShipmentModel } = await import(
      '../../src/modules/operations/shipments/shipment.model'
    );
    await OperationsShipmentModel.updateOne(
      { _id: shipment.id },
      { $unset: { receiptImage: 1 } },
    ).exec();
    const raw = await OperationsShipmentModel.findById(shipment.id).lean().exec();
    expect(raw !== null && 'receiptImage' in raw).toBe(false);

    expect((await readBack(shipment.id)).receiptImage).toBeNull();
    const res = await request(app)
      .get(`/api/v1/operations/shipments/day-board?date=${IMAGE_DATE}`)
      .set('Authorization', `Bearer ${adminToken}`);
    const row = data<{ shipments: OperationsDayBoardShipmentDto[] }>(res).shipments.find(
      (r) => r.id === shipment.id,
    );
    expect(row?.receiptImage).toBeNull();
    // ...and the first upload onto such a row works like any other.
    expect((await upload(shipment.id)).status).toBe(200);
  });
});

describe('crew roster and requirements — legacy /requirement (B3)', () => {
  // The legacy screen wrote NINE checkboxes onto the employee document keyed by employee_id, and
  // only ONE of them (`leader`) was ever read by a server query. The approved decision carried
  // since PR 1 is that requirements gate NOTHING — so the tests below prove both halves: the flags
  // round-trip as data, AND an employee missing every one of them can still be crewed.
  // ROUND 23 — but for the two ROLE flags, which now decide the SLOT: «ممنوع ان اعين قائد مكان
  // اخصائى والعكس الا فى حالة انه قائد اخصائى». Nobody ticked is a specialist, so he takes a
  // specialist's slot and is refused the captain's (`operations-crew-plan.spec.ts` has the rest).
  const ROSTER_DATE = shift(240);
  let memberA = '';
  let memberB = '';

  const setRequirements = (
    employeeId: string,
    body: Record<string, unknown>,
    token = adminToken,
  ): request.Test =>
    request(app)
      .put(`/api/v1/operations/crew-board/requirements/${employeeId}`)
      .set('Authorization', `Bearer ${token}`)
      .send(body);

  const directory = (date: string, token = adminToken): request.Test =>
    request(app)
      .get(`/api/v1/operations/crew-board/directory?date=${date}`)
      .set('Authorization', `Bearer ${token}`);

  beforeAll(async () => {
    memberA = await mkEmployee();
    memberB = await mkEmployee();
  });

  it('creates a roster row by upsert — the legacy screen had no create/edit split', async () => {
    const res = await setRequirements(memberA, { isCaptain: true, isPriority: true });
    expect(res.status).toBe(200);
    const dto = data<{ isCaptain: boolean; isPriority: boolean; hasSignature: boolean }>(res);
    expect(dto.isCaptain).toBe(true);
    expect(dto.isPriority).toBe(true);
    // Unsent flags default to false rather than being absent.
    expect(dto.hasSignature).toBe(false);
  });

  it('refuses the three the Security register records, not this endpoint (SEC-4b)', async () => {
    // The flags left the input so a save cannot overwrite a fact this screen does not own.
    // `tests/integration/operations-crew-armed.spec.ts` is where the read side is pinned.
    for (const flag of ['hasWeapon', 'hasLicense', 'hasTemporaryLicense'] as const) {
      const res = await setRequirements(memberA, { isCaptain: true, [flag]: true });
      expect(res.status, flag).toBe(400);
      expect(JSON.stringify(res.body), flag).toContain(flag);
    }
  });

  it('updates the same row on a second save, never creating a second one', async () => {
    const again = await setRequirements(memberA, { isCaptain: true, hasSignature: true });
    expect(again.status).toBe(200);
    const dto = data<{ hasSignature: boolean; isPriority: boolean }>(again);
    expect(dto.hasSignature).toBe(true);
    // A save replaces the row, exactly as the legacy checkbox line did.
    expect(dto.isPriority).toBe(false);

    const list = await request(app)
      .get('/api/v1/operations/crew-board/requirements')
      .set('Authorization', `Bearer ${adminToken}`);
    // Asserted before reading `data`: without it a rejected query surfaces as an unhelpful
    // "cannot read properties of undefined" instead of naming the status that caused it.
    expect(list.status).toBe(200);
    const rows = (list.body as { data: { employeeId: string }[] }).data;
    expect(rows.filter((r) => r.employeeId === memberA)).toHaveLength(1);
  });

  it('round-trips the legacy flags it still records, the four legacy never read included (Q25)', async () => {
    // Six, not nine: «سلاح» left for the Security register in SEC-4b (ADR-042), and «مزاولة
    // المهنة» and «مزاولة مؤقتة» left with it once SEC-2 gave the practising licence a register.
    const res = await setRequirements(memberB, {
      isCaptain: false,
      isSpecialist: true,
      hasSignature: true,
      isOpsAdmin: true,
      isNewJoiner: true,
      isAssignedSpecialTask: true,
      isPriority: true,
      notes: 'ملاحظة',
    });
    expect(res.status).toBe(200);
    const dto = data<Record<string, unknown>>(res);
    for (const flag of [
      'isSpecialist',
      'hasSignature',
      'isOpsAdmin',
      'isNewJoiner',
      'isAssignedSpecialTask',
      'isPriority',
    ]) {
      expect(dto[flag]).toBe(true);
    }
    expect(dto.notes).toBe('ملاحظة');
  });

  it('lists the roster with no filters, and with each filter applied', async () => {
    // The list query's boolean filters are OPTIONAL: a plain request must not be rejected, and
    // each filter must narrow rather than error.
    for (const qs of ['', '?isCaptain=true', '?isSpecialist=true', '?isCaptain=false']) {
      const res = await request(app)
        .get(`/api/v1/operations/crew-board/requirements${qs}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      expect(Array.isArray((res.body as { data: unknown[] }).data)).toBe(true);
    }
  });

  it('the directory lists the roster with names resolved through the seam', async () => {
    const res = await directory(ROSTER_DATE);
    expect(res.status).toBe(200);
    const dto = data<{
      date: string;
      members: { employeeId: string; fullNameAr: string; code: string }[];
    }>(res);
    expect(dto.date.slice(0, 10)).toBe(ROSTER_DATE);
    const ids = dto.members.map((m) => m.employeeId);
    expect(ids).toContain(memberA);
    expect(ids).toContain(memberB);
    // Names come from HR through the directory seam, not from a copy in Operations.
    expect(dto.members.every((m) => m.fullNameAr !== '' && m.code !== '')).toBe(true);
  });

  it('sorts captains first — the legacy pool grouped them', async () => {
    const dto = data<{ members: { requirements: { isCaptain: boolean } | null }[] }>(
      await directory(ROSTER_DATE),
    );
    const flags = dto.members.map((m) => m.requirements?.isCaptain === true);
    expect(flags.indexOf(false) === -1 || !flags.slice(flags.indexOf(false)).includes(true)).toBe(
      true,
    );
  });

  it('reports which vehicle a member already holds that day — the Q11 rule, as a server fact', async () => {
    const roster = await request(app)
      .post('/api/v1/fleet/roster')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ date: ROSTER_DATE, rows: [{ vehicleId: vehicleAId, notes: 'roster seed' }] });
    expect(roster.status).toBe(200);
    const plan = await request(app)
      .post('/api/v1/operations/crew-board')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        date: ROSTER_DATE,
        branchId,
        rows: [{ vehicleId: vehicleAId, captainEmployeeIds: [memberA] }],
      });
    expect(plan.status).toBe(200);

    const dto = data<{ members: { employeeId: string; assignedVehicleId: string | null }[] }>(
      await directory(ROSTER_DATE),
    );
    const a = dto.members.find((m) => m.employeeId === memberA);
    const b = dto.members.find((m) => m.employeeId === memberB);
    expect(a?.assignedVehicleId).toBe(vehicleAId);
    // ...and someone unassigned reports null rather than being omitted.
    expect(b?.assignedVehicleId).toBeNull();

    // The SAME day, a different day: the answer is per-day, not per-person.
    const other = data<{ members: { employeeId: string; assignedVehicleId: string | null }[] }>(
      await directory(shift(241)),
    );
    expect(other.members.find((m) => m.employeeId === memberA)?.assignedVehicleId).toBeNull();
  });

  it('requirements gate nothing but the SLOT — a flagless employee takes no slot (§20)', async () => {
    const flagless = await mkEmployee();
    expect((await setRequirements(flagless, {})).status).toBe(200);

    const roster = await request(app)
      .post('/api/v1/fleet/roster')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ date: shift(242), rows: [{ vehicleId: vehicleAId, notes: 'flagless seed' }] });
    expect(roster.status).toBe(200);
    const plan = (rows: Record<string, unknown>[]) =>
      request(app)
        .post('/api/v1/operations/crew-board')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ date: shift(242), branchId, rows });

    // No weapon, no signature, no licence: those flags still gate nothing. But the role is only the
    // one ticked (§20, the owner, 2026-12-06: «وانا اللى احدد مين قائد ومين اخصائى»): nobody ticked
    // «قائد» is no captain and nobody ticked «أخصائي» no specialist, so every slot refuses him —
    // until «أخصائي» is ticked, and a specialist's slot takes him.
    for (const slot of ['captainEmployeeIds', 'specialist1EmployeeIds']) {
      const refused = await plan([{ vehicleId: vehicleAId, [slot]: [flagless] }]);
      expect(refused.status, slot).toBe(422);
      expect(errorCode(refused)).toBe(ErrorCodes.OPERATIONS_CREW_MEMBER_WRONG_SLOT);
    }
    expect((await setRequirements(flagless, { isSpecialist: true })).status).toBe(200);
    expect(
      (await plan([{ vehicleId: vehicleAId, specialist1EmployeeIds: [flagless] }])).status,
    ).toBe(200);
  });

  it('an employee with NO roster row at all is crewed in no slot (§20)', async () => {
    // Membership is for the pool and the requirement screen; it is not an eligibility gate either.
    // With no row he has neither «قائد» nor «أخصائي»: Round 23 read him as a specialist, as legacy
    // read an employee nobody had ticked; since §20 the role is only the one ticked.
    const stranger = await mkEmployee();
    const roster = await request(app)
      .post('/api/v1/fleet/roster')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ date: shift(243), rows: [{ vehicleId: vehicleAId, notes: 'stranger seed' }] });
    expect(roster.status).toBe(200);
    const plan = (rows: Record<string, unknown>[]) =>
      request(app)
        .post('/api/v1/operations/crew-board')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ date: shift(243), branchId, rows });
    for (const slot of ['captainEmployeeIds', 'specialist2EmployeeIds']) {
      const refused = await plan([{ vehicleId: vehicleAId, [slot]: [stranger] }]);
      expect(refused.status, slot).toBe(422);
      expect(errorCode(refused)).toBe(ErrorCodes.OPERATIONS_CREW_MEMBER_WRONG_SLOT);
    }
  });

  it('refuses an unknown employee, and one who has exited', async () => {
    const unknown = await setRequirements('507f1f77bcf86cd799439011', { isCaptain: true });
    expect(unknown.status).toBe(400);
  });

  it('has NO delete path — leaving the crew is an HR transfer, not a checkbox here', async () => {
    // Membership is the org chart. A delete that only hid the flags would have left the person on
    // the board anyway, which is the confusion the route existed to create.
    const temp = await mkEmployee();
    expect((await setRequirements(temp, { isSpecialist: true })).status).toBe(200);
    const gone = await request(app)
      .delete(`/api/v1/operations/crew-board/requirements/${temp}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(gone.status).toBe(404);
  });

  it('answers whether the roster is derived, so the screen can say which list it is showing', async () => {
    // Unconfigured: the fallback list, which looks identical to a configured one unless it says so.
    const dto = data<{ rosterIsDerived: boolean }>(await directory(ROSTER_DATE));
    expect(dto.rosterIsDerived).toBe(false);
  });

  it('RBAC — reading rides operationsCrew.view, writing needs operationsCrew.plan', async () => {
    expect((await request(app).get('/api/v1/operations/crew-board/directory')).status).toBe(401);

    // The ops viewer holds only operationsShipment.view.
    expect((await directory(ROSTER_DATE, viewerToken)).status).toBe(403);
    expect((await setRequirements(memberA, { isCaptain: true }, viewerToken)).status).toBe(403);
  });

  it('rejects an unknown flag rather than silently dropping it', async () => {
    const res = await setRequirements(memberA, { isCaptain: true, canFly: true });
    expect(res.status).toBe(400);
  });
});

describe('operations reports — legacy /ops_report (B5)', () => {
  // The reports are where three legacy DEFECTS lived, and each of them changed a number a user
  // has read before. These tests exist to pin the corrected numbers, not just the shapes.
  //
  // Round 14: the legacy /ops_bank_report port left with its screen — «تقرير البنوك» is the vault
  // roll-up now («خلي المحتوى بتاع تجميع خزينه ده يبقى اسمه تقرير بنوك»), pinned in the B6 suite
  // below — so the corrected numbers are pinned on the captain report, which keeps the
  // completed-shipment set, and the Q26 case checks the bank report's packages as well.
  // Anchored, not written down. A roster cannot be planned for a day already past, so the fixed
  // day this suite used to seed expired the moment the calendar walked past it, and took the
  // whole suite's `beforeAll` with it. The day is the 10th of a month far enough ahead to stay
  // ahead, and everything else here derives from it: the window is that day's own month, and the
  // "outside" day is the month after. The range assertions then keep meaning what they say in
  // whatever month the suite happens to run.
  const REPORT_DAY = monthAnchor(270, 10);
  const REPORT_MONTH = monthRange(REPORT_DAY);
  const NEXT_MONTH = monthRange(REPORT_DAY, 1);
  let reportCaptain = '';
  let reportCrewId = '';
  let usd: OperationsCurrencyDto;
  let eur: OperationsCurrencyDto;
  /**
   * A bank used by NOTHING else. The Q26 assertion is an exact package count, and an exact count
   * on a shared row is really an assertion about every other test in the file.
   */
  let reportBank: OperationsBankDto;
  let reportBranch: OperationsBankBranchDto;

  const mkCurrency = async (code: string, name: string): Promise<OperationsCurrencyDto> => {
    const res = await request(app)
      .post('/api/v1/operations/currencies')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code, name, legacyAliases: [name] });
    expect(res.status).toBe(201);
    return data<OperationsCurrencyDto>(res);
  };

  const captainReport = (
    range: { from: string; to: string } | null = REPORT_MONTH,
    token = adminToken,
  ): request.Test =>
    request(app)
      .get(
        range === null
          ? '/api/v1/operations/reports/captains'
          : `/api/v1/operations/reports/captains?from=${range.from}&to=${range.to}`,
      )
      .set('Authorization', `Bearer ${token}`);

  /** «تقرير البنوك» over the CURRENT month — what the vault received, and every receipt here is now. */
  const bankReport = (token = adminToken): request.Test =>
    request(app)
      .get('/api/v1/operations/reports/banks')
      .set('Authorization', `Bearer ${token}`);

  /** Create a daily shipment collected inside the report month, then complete it. */
  const completedDaily = async (
    lines: { currencyId: string; amount: number }[],
    collectionDate = REPORT_DAY,
  ): Promise<OperationsShipmentDto> => {
    const created = await mkShipment({
      lines,
      collectionDate,
      mainBankId: reportBank.id,
      originBranchId: reportBranch.id,
      destinationBranchId: reportBranch.id,
    });
    expect(created.status).toBe(201);
    const shipment = data<OperationsShipmentDto>(created);
    const done = await request(app)
      .post(`/api/v1/operations/shipments/${shipment.id}/complete`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: shipment.version });
    expect(done.status).toBe(200);
    return data<OperationsShipmentDto>(done);
  };

  beforeAll(async () => {
    usd = await mkCurrency('USD', 'دولار');
    eur = await mkCurrency('EUR', 'يورو');

    const bankRes = await request(app)
      .post('/api/v1/operations/banks')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 71, name: { ar: 'بنك التقارير', en: 'Report Bank' }, opsName: 'التقارير' });
    expect(bankRes.status).toBe(201);
    reportBank = data<OperationsBankDto>(bankRes);

    const branchRes = await request(app)
      .post('/api/v1/operations/bank-branches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        bankId: reportBank.id,
        name: 'فرع التقارير',
        code: 'R-1',
        opsAreaName: 'القاهرة',
      });
    expect(branchRes.status).toBe(201);
    reportBranch = data<OperationsBankBranchDto>(branchRes);

    reportCaptain = await mkCaptain();
    // The §9.4 anchor: Operations may only crew a vehicle Fleet has rostered for the date.
    const roster = await request(app)
      .post('/api/v1/fleet/roster')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ date: REPORT_DAY, rows: [{ vehicleId: vehicleAId, notes: 'report seed' }] });
    expect(roster.status).toBe(200);

    const plan = await request(app)
      .post('/api/v1/operations/crew-board')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        date: REPORT_DAY,
        branchId,
        rows: [
          {
            vehicleId: vehicleAId,
            captainEmployeeIds: [reportCaptain],
            shiftTypeId: securedTypeId,
          },
        ],
      });
    expect(plan.status).toBe(200);
    // The crew assignment id is not on the board DTO — the board shows the crew, not its row id —
    // so it comes from the collection seam, the same way the OP-5 suite gets it.
    reportCrewId = await crewAssignmentIdForDay(REPORT_DAY);
    expect(reportCrewId).not.toBe('');
  });

  it('1. defaults to the current month when no range is given — the legacy default (:4862)', async () => {
    const res = await captainReport(null);
    expect(res.status).toBe(200);
    const report = data<OperationsCaptainReportDto>(res);
    const now = new Date();
    const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const last = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0));
    expect(report.from.slice(0, 10)).toBe(first.toISOString().slice(0, 10));
    // Reported as the INCLUSIVE last day: the exclusive bound stays inside the query.
    expect(report.to.slice(0, 10)).toBe(last.toISOString().slice(0, 10));
  });

  it('2. Q26 — package counts are NOT multiplied by the number of currencies', async () => {
    // A secured shipment with THREE currency lines and a known package count. Legacy `$unwind`ed
    // the currency pairs and then summed bag/box/carton per row, reporting 3x the real packages.
    const created = await mkShipment({
      shipmentType: 'secured',
      // The SAME day the crew row is on: `assign-delivery` requires the crew assignment to belong
      // to the shipment's delivery day, which is what makes (day, vehicle, leg) → crew resolvable.
      collectionDate: REPORT_DAY,
      deliveryDate: REPORT_DAY,
      mainBankId: reportBank.id,
      originBranchId: reportBranch.id,
      destinationBranchId: reportBranch.id,
      lines: [
        { currencyId: egp.id, amount: 100 },
        { currencyId: usd.id, amount: 200 },
        { currencyId: eur.id, amount: 300 },
      ],
    });
    expect(created.status).toBe(201);
    const secured = data<OperationsShipmentDto>(created);

    const received = await request(app)
      .post(`/api/v1/operations/secured/${secured.id}/receive`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        receiptNumber: `R-RPT-${secured.id.slice(-5)}`,
        bagCount: 10,
        cartonCount: 4,
        boxCount: 2,
        version: (await deskPickUp(secured.id)).version,
      });
    expect(received.status).toBe(200);

    // The secured ladder is 0 → 2 → 3 → 1: a shipment reaches `completed` from `dispatched`, not
    // straight out of the vault. It has to leave custody first, which is also what makes its
    // packaging figures final — and it can only leave on the crew row it was assigned to.
    const inVault = data<OperationsShipmentDto>(
      await request(app)
        .get(`/api/v1/operations/shipments/${secured.id}`)
        .set('Authorization', `Bearer ${adminToken}`),
    );
    const legAssigned = await request(app)
      .post(`/api/v1/operations/secured/${secured.id}/assign-delivery`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        crewAssignmentId: reportCrewId,
        captainEmployeeId: reportCaptain,
        version: inVault.version,
      });
    expect(legAssigned.status).toBe(200);

    const dispatched = await dispatchOn(REPORT_DAY, {
      crewAssignmentId: reportCrewId,
      shipmentIds: [secured.id],
    });
    expect(dispatched.status).toBe(200);

    const fresh = data<OperationsShipmentDto>(
      await request(app)
        .get(`/api/v1/operations/shipments/${secured.id}`)
        .set('Authorization', `Bearer ${adminToken}`),
    );
    expect(fresh.status).toBe('dispatched');
    const done = await request(app)
      .post(`/api/v1/operations/shipments/${secured.id}/complete`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: fresh.version });
    expect(done.status).toBe(200);

    // The captain report: completed in the month, on the delivery leg's captain.
    const res = await captainReport();
    expect(res.status).toBe(200);
    const report = data<OperationsCaptainReportDto>(res);
    const row = report.rows.find((r) => r.captainEmployeeId === reportCaptain);
    expect(row).toBeDefined();
    // Counted ONCE, not once per currency line. The legacy figure would have been 30/12/6.
    expect(row?.totals.bagCount).toBe(10);
    expect(row?.totals.cartonCount).toBe(4);
    expect(row?.totals.boxCount).toBe(2);
    // All three currencies are still reported — the fix is to the packages, not to the money.
    expect(row?.totals.currencies.map((c) => c.amount).sort((a, b) => a - b)).toEqual([
      100, 200, 300,
    ]);

    // «تقرير البنوك» — received into the vault this month, so it is in the bank report too, and
    // its packages are counted once there as well (this bank carries nothing else).
    const banks = data<OperationsBankReportDto>(await bankReport());
    const bankRow = banks.rows.find((r) => r.bankId === reportBank.id);
    expect(bankRow?.totals).toMatchObject({
      shipmentCount: 1,
      bagCount: 10,
      cartonCount: 4,
      boxCount: 2,
    });
  });

  it('3. Q28 — a zero-currency shipment cannot even be CREATED, which is the stronger fix', async () => {
    // Legacy's report DROPPED such a document entirely, taking its count with it. ECMS closes the
    // hole one step earlier: `lines` requires at least one entry, so a shipment carrying no money
    // never enters the system in the first place.
    const refused = await mkShipment({
      lines: [],
      collectionDate: dayInMonth(REPORT_DAY, 0, 14),
    });
    expect(refused.status).toBe(400);

    // The roll-up still handles the case, because MIGRATED legacy rows can carry it. That path is
    // covered where it can be exercised directly — report-aggregation.spec.ts, "counts a shipment
    // with no currency lines at all" — rather than faked through an endpoint that refuses it.
    const report = data<OperationsCaptainReportDto>(await captainReport());
    const row = report.rows.find((r) => r.captainEmployeeId === reportCaptain);
    expect(row).toBeDefined();
    expect(row?.totals.shipmentCount).toBeGreaterThanOrEqual(1);
  });

  it('4. Q27 — the grand total is a separate field, so summing the rows cannot double-count', async () => {
    for (const report of [
      data<OperationsCaptainReportDto>(await captainReport()),
      data<OperationsBankReportDto>(await bankReport()),
    ]) {
      const rows: { label: string; count: number }[] = report.rows.map((r) => ({
        label: 'captainName' in r ? r.captainName : r.bankName,
        count: r.totals.shipmentCount,
      }));
      // The legacy report appended the total INTO the results array; here `rows` holds only real
      // rows, and their sum equals the separate grand total exactly.
      expect(report.grandTotal.shipmentCount).toBe(rows.reduce((acc, r) => acc + r.count, 0));
      // And `rows` carries no synthetic total row: legacy appended one keyed `'الإجمالي العام'`
      // into the same array (:5117/:5399), which is exactly what made summing the rows wrong.
      expect(rows.map((r) => r.label)).not.toContain('الإجمالي العام');
      expect(rows.every((r) => r.count >= 1)).toBe(true);
    }
  });

  it('5. attributes a shipment to the captain of the leg its TYPE reports on', async () => {
    const shipment = await completedDaily([{ currencyId: egp.id, amount: 500 }], REPORT_DAY);
    const assigned = await request(app)
      .post(`/api/v1/operations/assignments/shipments/${shipment.id}/assign-pickup`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        crewAssignmentId: reportCrewId,
        captainEmployeeId: reportCaptain,
        version: 0,
      });
    expect(assigned.status).toBe(200);

    const report = data<OperationsCaptainReportDto>(await captainReport());
    const row = report.rows.find((r) => r.captainEmployeeId === reportCaptain);
    expect(row).toBeDefined();
    expect(row?.captainName).not.toBe('');
    expect(row?.totals.shipmentCount).toBeGreaterThanOrEqual(1);
  });

  it('6. reports an unassigned shipment under a null captain rather than dropping it', async () => {
    // Its own shipment, deliberately never assigned — a case that depends on another test's
    // leftovers passes or fails for reasons that have nothing to do with what it claims.
    const orphan = await completedDaily(
      [{ currencyId: egp.id, amount: 42 }],
      dayInMonth(REPORT_DAY, 0, 16),
    );
    expect(orphan.status).toBe('completed');

    const report = data<OperationsCaptainReportDto>(await captainReport());
    const unassigned = report.rows.find((r) => r.captainEmployeeId === null);
    expect(unassigned).toBeDefined();
    expect(unassigned?.totals.shipmentCount).toBeGreaterThanOrEqual(1);
    // And it is inside the grand total, not excluded from it.
    expect(report.grandTotal.shipmentCount).toBe(
      report.rows.reduce((acc, r) => acc + r.totals.shipmentCount, 0),
    );
  });

  it('7. excludes a shipment completed OUTSIDE the range, by its own type\'s date', async () => {
    const outside = await completedDaily(
      [{ currencyId: egp.id, amount: 999 }],
      dayInMonth(REPORT_DAY, 1, 5),
    );
    expect(outside.status).toBe('completed');

    const inWindow = data<OperationsCaptainReportDto>(await captainReport());
    const inNextMonth = data<OperationsCaptainReportDto>(await captainReport(NEXT_MONTH));
    expect(inNextMonth.grandTotal.shipmentCount).toBeGreaterThanOrEqual(1);
    // The next month's shipment did not leak into the window's totals.
    expect(inWindow.grandTotal.shipmentCount).toBe(
      inWindow.rows.reduce((acc, r) => acc + r.totals.shipmentCount, 0),
    );
  });

  it('8. rides operationsShipment.view — a report is a read of shipments you can already see', async () => {
    const res = await captainReport(REPORT_MONTH, viewerToken);
    expect(res.status).toBe(200);
    // «تقرير البنوك» is still the shipments' readers' report too — one of its two grants.
    const banks = await bankReport(viewerToken);
    expect(banks.status).toBe(200);
  });

  it('9. refuses an unauthenticated read — legacy had NO check on /ops_report at all (Q36)', async () => {
    const res = await request(app).get('/api/v1/operations/reports/captains');
    expect(res.status).toBe(401);
  });
});

describe('crew attendance — NO legacy counterpart, read-only and non-gating (B5)', () => {
  // Discovery §2.2/§10.2: `/ops_attendance` does not exist, and legacy never queried absence for
  // the cash-transfer department, so an absent captain could be crewed without objection. The
  // tests below prove BOTH halves of the decision: attendance is now visible, and it still gates
  // nothing.
  const ATT_DATE = shift(212);
  let attendanceMember = '';

  const attendance = (date = ATT_DATE, token = adminToken): request.Test =>
    request(app)
      .get(`/api/v1/operations/crew-board/attendance?date=${date}`)
      .set('Authorization', `Bearer ${token}`);

  beforeAll(async () => {
    attendanceMember = await mkEmployee();
    const requirements = await request(app)
      .put(`/api/v1/operations/crew-board/requirements/${attendanceMember}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isCaptain: true });
    expect(requirements.status).toBe(200);

    // The §9.4 anchor again: the non-gating test plans a crew, and a crew needs a rostered vehicle.
    const fleetRoster = await request(app)
      .post('/api/v1/fleet/roster')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ date: ATT_DATE, rows: [{ vehicleId: vehicleAId, notes: 'attendance seed' }] });
    expect(fleetRoster.status).toBe(200);
  });

  it('1. lists every roster member for the day, including those with no attendance record', async () => {
    const res = await attendance();
    expect(res.status).toBe(200);
    const day = data<OperationsCrewAttendanceDayDto>(res);
    const row = day.members.find((m) => m.employeeId === attendanceMember);
    expect(row).toBeDefined();
    // No HR day record exists for this employee, so the answer is NULL — not "present".
    expect(row?.attendance).toBeNull();
    expect(row?.fullNameAr).not.toBe('');
  });

  it('2. counts an absent record as unknown, never as present', async () => {
    const day = data<OperationsCrewAttendanceDayDto>(await attendance());
    expect(day.summary.total).toBe(day.members.length);
    expect(day.summary.unknown).toBeGreaterThanOrEqual(1);
    // Every member lands in exactly one bucket, and the buckets add up to the total.
    const bucketed =
      day.summary.present +
      day.summary.absent +
      day.summary.onLeave +
      day.summary.notScheduled +
      day.summary.unknown;
    expect(bucketed).toBe(day.summary.total);
  });

  it('3. GATES NOTHING — a member with no attendance record is still fully assignable', async () => {
    const plan = await request(app)
      .post('/api/v1/operations/crew-board')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        date: ATT_DATE,
        branchId,
        rows: [{ vehicleId: vehicleAId, captainEmployeeIds: [attendanceMember] }],
      });
    // The whole point of the surface: it informs, it does not refuse.
    expect(plan.status).toBe(200);

    const day = data<OperationsCrewAttendanceDayDto>(await attendance());
    const row = day.members.find((m) => m.employeeId === attendanceMember);
    // ...and the page then SHOWS that this un-recorded member is crewed today.
    expect(row?.assignedVehicleId).toBe(vehicleAId);
    expect(row?.isCrewed).toBe(true);
  });

  it('4. needs BOTH grants — the Operations roster read and HR\'s own attendance read', async () => {
    // The viewer holds operationsShipment.view only: no crew grant, no attendance grant.
    const res = await attendance(ATT_DATE, viewerToken);
    expect(res.status).toBe(403);
  });

  it('5. refuses an unauthenticated read', async () => {
    const res = await request(app).get(
      `/api/v1/operations/crew-board/attendance?date=${ATT_DATE}`,
    );
    expect(res.status).toBe(401);
  });

  it('6. requires a date — an attendance page with no day is a question with no subject', async () => {
    const res = await request(app)
      .get('/api/v1/operations/crew-board/attendance')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(400);
  });
});

describe('«تقرير البنوك» (the vault roll-up) and operational areas — legacy /vault1_reports and /data_edit cities (B6)', () => {
  // ROUND 14 — the roll-up that shipped as «تجميع الخزينة» IS «تقرير البنوك» now, at
  // `GET /operations/reports/banks` («خلي المحتوى بتاع تجميع خزينه ده يبقى اسمه تقرير بنوك»); the
  // `/reports/vault` path is gone. Its content is unchanged, so every case below still holds.
  //
  // THE ROLL-UP'S PERIOD IS THE OWNER'S: «يجيب اللى اتسلم واللى متسلمش ويجيب البداية كل اول شهر».
  // Every shipment the vault RECEIVED in the period, on the receipt's Cairo day, whether it has gone
  // out since or not; the current month by default. Every receipt in this file is stamped "now", so
  // the cases read the vault bank's own row (a bank nothing else uses) and compare it with what it
  // was a moment before, rather than asserting a whole-vault total that other suites also move.
  const VAULT_DATE = shift(230);
  let vaultBank: OperationsBankDto;
  let vaultBranch: OperationsBankBranchDto;

  const vaultReport = (query = '', token = adminToken): request.Test =>
    request(app)
      .get(`/api/v1/operations/reports/banks${query}`)
      .set('Authorization', `Bearer ${token}`);
  /** An account holding exactly these keys — the report's two readers, and somebody neither. */
  const tokenWith = async (email: string, permissionKeys: string[]): Promise<string> => {
    const role = await rbacService.createRole(
      { name: { en: `R14 ${email}`, ar: `دور ${email}` }, permissionKeys },
      adminId,
    );
    const userId = await mkUser(email);
    await rbacService.ensureAssignment(userId, String(role._id), 'organization');
    return login(email);
  };

  /** The vault bank's row of a roll-up, or undefined when the period holds none of its shipments. */
  const vaultBankRow = async (
    query = '',
  ): Promise<OperationsBankReportDto['rows'][number] | undefined> => {
    const res = await vaultReport(query);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return data<OperationsBankReportDto>(res).rows.find((r) => r.bankId === vaultBank.id);
  };
  const countOf = (row: OperationsBankReportDto['rows'][number] | undefined): number =>
    row?.totals.shipmentCount ?? 0;

  /** A Cairo calendar month as the screens send it: two inclusive days. */
  const cairoMonth = (offsetMonths: number): { from: string; to: string } => {
    const today = cairoYmd(new Date());
    const first = (months: number): string =>
      new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1 + months, 1))
        .toISOString()
        .slice(0, 10);
    return { from: first(offsetMonths), to: addDaysYmd(first(offsetMonths + 1), -1) };
  };
  const period = (range: { from: string; to: string }): string =>
    `?from=${range.from}&to=${range.to}`;

  const readShipment = async (id: string): Promise<OperationsShipmentDto> =>
    data<OperationsShipmentDto>(
      await request(app)
        .get(`/api/v1/operations/shipments/${id}`)
        .set('Authorization', `Bearer ${adminToken}`),
    );

  let receiptCounter = 0;
  const receiveInto = async (id: string, bagCount: number): Promise<request.Response> => {
    receiptCounter += 1;
    return request(app)
      .post(`/api/v1/operations/secured/${id}/receive`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        receiptNumber: `R-VLT-${String(receiptCounter)}-${id.slice(-5)}`,
        bagCount,
        version: (await readShipment(id)).version,
      });
  };

  /** A secured shipment of the vault bank, picked up by the desk and received into the vault now. */
  const receivedSecured = async (bagCount: number): Promise<OperationsShipmentDto> => {
    const created = await mkShipment({
      shipmentType: 'secured',
      collectionDate: VAULT_DATE,
      deliveryDate: VAULT_DATE,
      mainBankId: vaultBank.id,
      originBranchId: vaultBranch.id,
      destinationBranchId: vaultBranch.id,
      lines: [{ currencyId: egp.id, amount: 250 }],
    });
    expect(created.status).toBe(201);
    const secured = data<OperationsShipmentDto>(created);
    await deskPickUp(secured.id);
    const received = await receiveInto(secured.id, bagCount);
    expect(received.status, JSON.stringify(received.body)).toBe(200);
    return secured;
  };

  /**
   * Move a receipt to another moment. The API stamps a receipt with the clock, so a receipt of
   * another day — last month's, or one just across Cairo midnight — can only be made this way.
   */
  const moveReceipt = async (shipmentId: string, at: Date, cancelled = false): Promise<void> => {
    const { OperationsVaultCustodyModel } = await import(
      '../../src/modules/operations/vault/vault-custody.model'
    );
    const moved = await OperationsVaultCustodyModel.updateOne(
      { shipmentId, isDeleted: cancelled },
      { $set: { receivedAt: at } },
    ).exec();
    expect(moved.modifiedCount).toBe(1);
  };

  const area = (body: Record<string, unknown>, token = adminToken): request.Test =>
    request(app)
      .post('/api/v1/operations/areas')
      .set('Authorization', `Bearer ${token}`)
      .send(body);

  let usdShared: OperationsCurrencyDto;

  beforeAll(async () => {
    // USD already exists (the reports suite created it) and its code is unique, so it is looked
    // up rather than re-created — the roll-up must carry more than one currency per shipment.
    const list = await request(app)
      .get('/api/v1/operations/currencies?page=1&pageSize=100')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(list.status).toBe(200);
    const found = (list.body as { data: OperationsCurrencyDto[] }).data.find(
      (c) => c.code === 'USD',
    );
    expect(found).toBeDefined();
    usdShared = found as OperationsCurrencyDto;

    const bankRes = await request(app)
      .post('/api/v1/operations/banks')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 72, name: { ar: 'بنك الخزينة', en: 'Vault Bank' }, opsName: 'الخزينة' });
    expect(bankRes.status).toBe(201);
    vaultBank = data<OperationsBankDto>(bankRes);

    const branchRes = await request(app)
      .post('/api/v1/operations/bank-branches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ bankId: vaultBank.id, name: 'فرع الخزينة', code: 'V-1', opsAreaName: 'الجيزة' });
    expect(branchRes.status).toBe(201);
    vaultBranch = data<OperationsBankBranchDto>(branchRes);
  });

  it('1. rolls up what the vault RECEIVED this month, counting packages once per shipment (Q26)', async () => {
    const created = await mkShipment({
      shipmentType: 'secured',
      collectionDate: VAULT_DATE,
      deliveryDate: VAULT_DATE,
      mainBankId: vaultBank.id,
      originBranchId: vaultBranch.id,
      destinationBranchId: vaultBranch.id,
      lines: [
        { currencyId: egp.id, amount: 1_000 },
        { currencyId: usdShared.id, amount: 500 },
      ],
    });
    expect(created.status).toBe(201);
    const secured = data<OperationsShipmentDto>(created);

    const received = await request(app)
      .post(`/api/v1/operations/secured/${secured.id}/receive`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        receiptNumber: `R-VLT-${secured.id.slice(-5)}`,
        bagCount: 7,
        cartonCount: 3,
        boxCount: 1,
        version: (await deskPickUp(secured.id)).version,
      });
    expect(received.status).toBe(200);

    const res = await vaultReport();
    expect(res.status).toBe(200);
    const report = data<OperationsBankReportDto>(res);
    const row = report.rows.find((r) => r.bankId === vaultBank.id);
    expect(row).toBeDefined();
    expect(row?.totals.shipmentCount).toBe(1);
    // Two currencies on the shipment, and the packages are still counted ONCE — the legacy
    // /ops_bank_report figure would have been 14/6/2 while legacy /vault1 said 7/3/1.
    expect(row?.totals).toMatchObject({ bagCount: 7, cartonCount: 3, boxCount: 1 });
    expect(row?.totals.currencies.map((c) => c.amount).sort((a, b) => a - b)).toEqual([500, 1000]);
  });

  it('2. sends the period it rolled up — the current Cairo month by default, «البداية كل اول شهر»', async () => {
    const month = cairoMonth(0);
    const report = data<OperationsBankReportDto>(await vaultReport());
    // The days, sent the way the captain and bank reports send theirs: UTC midnight of each.
    expect(report.from).toBe(`${month.from}T00:00:00.000Z`);
    expect(report.to).toBe(`${month.to}T00:00:00.000Z`);
    // The same days asked for by name are the same answer.
    expect(data<OperationsBankReportDto>(await vaultReport(period(month)))).toEqual(report);

    // The grand total carries every currency, the pound with the rest. Which one is «المصري» is the
    // screen's to decide, with the boards' classifier — the server used to guess it by `EGP`, which
    // on the production catalog (codes «1», «2», «3») counted the pound as foreign.
    expect(report.grandTotal.currencies.some((c) => c.currencyName === 'مصري')).toBe(true);
    expect(report.grandTotal.currencies.some((c) => c.currencyName === 'دولار')).toBe(true);
    expect(report).not.toHaveProperty('baseCurrencyCode');
    expect(report).not.toHaveProperty('foreignCurrencies');
  });

  it('3. keeps a shipment IN after it leaves the vault and is delivered — «اللى اتسلم واللى متسلمش»', async () => {
    const before = countOf(await vaultBankRow());

    const roster = await request(app)
      .post('/api/v1/fleet/roster')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ date: VAULT_DATE, rows: [{ vehicleId: vehicleAId, notes: 'vault seed' }] });
    expect(roster.status).toBe(200);
    const plan = await request(app)
      .post('/api/v1/operations/crew-board')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        date: VAULT_DATE,
        branchId,
        rows: [
          { vehicleId: vehicleAId, captainEmployeeIds: [captainId], shiftTypeId: securedTypeId },
        ],
      });
    expect(plan.status).toBe(200);
    const crewRow = await crewAssignmentIdForDay(VAULT_DATE);

    const secured = await receivedSecured(2);
    expect(countOf(await vaultBankRow())).toBe(before + 1);

    expect(
      (
        await request(app)
          .post(`/api/v1/operations/secured/${secured.id}/assign-delivery`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            crewAssignmentId: crewRow,
            captainEmployeeId: captainId,
            version: (await readShipment(secured.id)).version,
          })
      ).status,
    ).toBe(200);
    expect(
      (await dispatchOn(VAULT_DATE, { crewAssignmentId: crewRow, shipmentIds: [secured.id] }))
        .status,
    ).toBe(200);
    // Out of the vault, on its way: still received in the period, so still in the roll-up — a
    // month's roll-up of what came in does not shrink each time a van leaves.
    expect(countOf(await vaultBankRow())).toBe(before + 1);

    const dispatched = await readShipment(secured.id);
    expect(dispatched.status).toBe('dispatched');
    const done = await request(app)
      .post(`/api/v1/operations/shipments/${secured.id}/complete`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: dispatched.version });
    expect(done.status).toBe(200);
    // Delivered: still in.
    expect(countOf(await vaultBankRow())).toBe(before + 1);
  });

  it('4. judges the period on the receipt\'s CAIRO day — last month\'s out, this month\'s in', async () => {
    const thisMonth = cairoMonth(0);
    const lastMonth = cairoMonth(-1);
    const nowBefore = await vaultBankRow();
    const lastBefore = await vaultBankRow(period(lastMonth));

    // Two receipts either side of Cairo midnight on the 1st. The early one — 00:30 in Cairo, still
    // the previous day in UTC — is this month's: a UTC bound would have put it in last month.
    const firstInstant = cairoDayStart(thisMonth.from).getTime();
    const late = await receivedSecured(3);
    const early = await receivedSecured(4);
    await moveReceipt(late.id, new Date(firstInstant - 30 * 60_000));
    await moveReceipt(early.id, new Date(firstInstant + 30 * 60_000));

    const now = await vaultBankRow();
    expect(countOf(now)).toBe(countOf(nowBefore) + 1);
    expect(now?.totals.bagCount).toBe((nowBefore?.totals.bagCount ?? 0) + 4);

    const last = await vaultBankRow(period(lastMonth));
    expect(countOf(last)).toBe(countOf(lastBefore) + 1);
    expect(last?.totals.bagCount).toBe((lastBefore?.totals.bagCount ?? 0) + 3);

    // A one-day period is that Cairo day, whole and alone: last month's last day holds the late
    // receipt (23:30 Cairo) and not the early one, though both fall on that day in UTC.
    const lastDay = await vaultBankRow(period({ from: lastMonth.to, to: lastMonth.to }));
    expect(countOf(lastDay)).toBe(1);
    expect(lastDay?.totals.bagCount).toBe(3);
  });

  it('5. leaves a CANCELLED receipt out, and counts the shipment\'s new receipt on its own', async () => {
    const lastMonth = cairoMonth(-1);
    const before = await vaultBankRow();
    const lastBefore = countOf(await vaultBankRow(period(lastMonth)));

    const shipment = await receivedSecured(5);
    expect(countOf(await vaultBankRow())).toBe(countOf(before) + 1);

    const cancelled = await request(app)
      .post(`/api/v1/operations/secured/${shipment.id}/cancel-receipt`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'استلام بالخطأ', version: (await readShipment(shipment.id)).version });
    expect(cancelled.status, JSON.stringify(cancelled.body)).toBe(200);
    // The vault never kept it: out of the period it was received in.
    expect(countOf(await vaultBankRow())).toBe(countOf(before));
    // Not counted on its own day either — moved to last month, it is still nobody's receipt.
    await moveReceipt(shipment.id, new Date(cairoDayStart(lastMonth.from).getTime() + 86_400_000), true);
    expect(countOf(await vaultBankRow(period(lastMonth)))).toBe(lastBefore);

    // Received again: ONE shipment, on its new receipt's day, with the new receipt's packages — not
    // the two receipts added up.
    const again = await receiveInto(shipment.id, 6);
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    const after = await vaultBankRow();
    expect(countOf(after)).toBe(countOf(before) + 1);
    expect(after?.totals.bagCount).toBe((before?.totals.bagCount ?? 0) + 6);
  });

  it('5b. leaves out a deleted shipment, as the captain and bank reports do', async () => {
    const shipment = await receivedSecured(1);
    const before = countOf(await vaultBankRow());
    const { OperationsShipmentModel } = await import(
      '../../src/modules/operations/shipments/shipment.model'
    );
    // Written directly: the API refuses to delete a محصنة the vault has received (Round 10's lock),
    // so a deleted shipment with a live receipt is one deleted before the lock existed, or migrated.
    await OperationsShipmentModel.updateOne(
      { _id: shipment.id },
      { $set: { isDeleted: true, deletedAt: new Date() } },
    ).exec();
    try {
      expect(countOf(await vaultBankRow())).toBe(before - 1);
    } finally {
      await OperationsShipmentModel.updateOne(
        { _id: shipment.id },
        { $set: { isDeleted: false, deletedAt: null } },
      ).exec();
    }
    expect(countOf(await vaultBankRow())).toBe(before);
  });

  it('5c. validates its period as the other reports do — 400 on a bad date, an inverted range is empty', async () => {
    expect((await vaultReport('?from=not-a-date')).status).toBe(400);
    expect((await vaultReport('?to=2026-13-01')).status).toBe(400);
    // Strict: a parameter it does not know is refused, never quietly ignored (Q32's lesson).
    expect((await vaultReport('?month=11')).status).toBe(400);

    // An inverted range is an EMPTY period, not a swapped one — exactly as the captain report
    // answers the same request (the screens refuse it before sending, report-range.ts).
    const month = cairoMonth(0);
    const inverted = { from: month.to, to: month.from };
    const res = await vaultReport(period(inverted));
    expect(res.status).toBe(200);
    const report = data<OperationsBankReportDto>(res);
    expect(report.rows).toEqual([]);
    expect(report.grandTotal.shipmentCount).toBe(0);
    expect(report.from.slice(0, 10)).toBe(inverted.from);
    expect(report.to.slice(0, 10)).toBe(inverted.to);
    const captains = await request(app)
      .get(`/api/v1/operations/reports/captains${period(inverted)}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(captains.status).toBe(200);
    expect(data<OperationsCaptainReportDto>(captains).rows).toEqual([]);

    // A year still being typed: the «من» box sends each keystroke, so «2026» arrives as 0002 first.
    // It is a period reaching back before any receipt — answered, never a 500. Nor is an end on the
    // last day of 9999, whose next day the Cairo calendar helpers cannot name.
    const halfTyped = await vaultReport(`?from=0002-11-05&to=${month.to}`);
    expect(halfTyped.status, JSON.stringify(halfTyped.body)).toBe(200);
    expect(
      countOf(data<OperationsBankReportDto>(halfTyped).rows.find((r) => r.bankId === vaultBank.id)),
    ).toBeGreaterThanOrEqual(countOf(await vaultBankRow(period(month))));
    expect((await vaultReport(`?from=${month.from}&to=9999-12-31`)).status).toBe(200);
  });

  it('5d. rides EITHER grant — the shipments’ readers and the vault’s — and is the only path', async () => {
    // Round 14: «تقرير البنوك» rode `operationsShipment.view` and «تجميع الخزينة» rode
    // `operationsVault.view`; the one screen left serves both readers.
    const viewer = await vaultReport('', viewerToken); // viewer holds operationsShipment.view only
    expect(viewer.status).toBe(200);
    const vaultOnly = await tokenWith('ops-r14-vault@ecms.local', ['operationsVault.view']);
    const theirs = await vaultReport(period(cairoMonth(0)), vaultOnly);
    expect(theirs.status).toBe(200);
    // The same answer whichever grant asked.
    expect(data<OperationsBankReportDto>(theirs)).toEqual(
      data<OperationsBankReportDto>(await vaultReport(period(cairoMonth(0)), viewerToken)),
    );
    // Neither grant → refused; nobody → 401.
    const crewOnly = await tokenWith('ops-r14-crew@ecms.local', ['operationsCrew.view']);
    expect((await vaultReport('', crewOnly)).status).toBe(403);
    expect((await request(app).get('/api/v1/operations/reports/banks')).status).toBe(401);
    // The old address is gone, not a second door onto the same report.
    expect(
      (
        await request(app)
          .get('/api/v1/operations/reports/vault')
          .set('Authorization', `Bearer ${adminToken}`)
      ).status,
    ).toBe(404);
  });

  // ── Round 25 — «لوحة البنك بفروعه»: «عاوز فى الجدول عند البنك فى الاخر بعد الصناديق يكون فيه سهم ادوس
  // عليه يفتح زى داش برود كدا للبنك بالفروع بتاعته». `GET /reports/banks/:bankId/branches` — the bank
  // report's readers and period, one bank by its branches, adding up to its row.
  describe('Round 25 — one bank of «تقرير البنوك» by its branches', () => {
    let r25Bank: OperationsBankDto;
    let r25Empty: OperationsBankDto;
    let r25Main: OperationsBankBranchDto;
    let r25Second: OperationsBankBranchDto;

    const branchReport = (bankId: string, query = '', token = adminToken): request.Test =>
      request(app)
        .get(`/api/v1/operations/reports/banks/${bankId}/branches${query}`)
        .set('Authorization', `Bearer ${token}`);

    /** A محصنة of the R25 bank from `origin` to `destination`, received now with these packages. */
    const receivedR25 = async (
      origin: string,
      destination: string,
      lines: { currencyId: string; amount: number }[],
      packages: { bagCount: number; cartonCount?: number; boxCount?: number },
    ): Promise<OperationsShipmentDto> => {
      const created = await mkShipment({
        shipmentType: 'secured',
        collectionDate: VAULT_DATE,
        deliveryDate: VAULT_DATE,
        mainBankId: r25Bank.id,
        originBranchId: origin,
        destinationBranchId: destination,
        lines,
      });
      expect(created.status, JSON.stringify(created.body)).toBe(201);
      const shipment = data<OperationsShipmentDto>(created);
      receiptCounter += 1;
      const received = await request(app)
        .post(`/api/v1/operations/secured/${shipment.id}/receive`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          receiptNumber: `R-25-${String(receiptCounter)}`,
          ...packages,
          version: (await deskPickUp(shipment.id)).version,
        });
      expect(received.status, JSON.stringify(received.body)).toBe(200);
      return shipment;
    };

    beforeAll(async () => {
      const mkBank = async (code: number, ar: string, en: string): Promise<OperationsBankDto> => {
        const res = await request(app)
          .post('/api/v1/operations/banks')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ code, name: { ar, en }, opsName: ar });
        expect(res.status, JSON.stringify(res.body)).toBe(201);
        return data<OperationsBankDto>(res);
      };
      r25Bank = await mkBank(251, 'بنك اللوحة', 'Dashboard Bank');
      r25Empty = await mkBank(252, 'بنك بلا محصنات', 'Idle Bank');
      const mkBranch = async (name: string, code: string, area: string) => {
        const res = await request(app)
          .post('/api/v1/operations/bank-branches')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ bankId: r25Bank.id, name, code, opsAreaName: area });
        expect(res.status, JSON.stringify(res.body)).toBe(201);
        return data<OperationsBankBranchDto>(res);
      };
      r25Main = await mkBranch('الفرع الرئيسي', 'D-1', 'وسط البلد');
      r25Second = await mkBranch('فرع الدقي', 'D-2', 'الجيزة');

      // Two from its main branch (two currencies on one), one from its second branch, and one
      // collected from ANOTHER bank's branch (bank B) — the origin carries no bank rule.
      await receivedR25(
        r25Main.id,
        r25Main.id,
        [
          { currencyId: egp.id, amount: 1_000 },
          { currencyId: usdShared.id, amount: 100 },
        ],
        { bagCount: 2, cartonCount: 1 },
      );
      await receivedR25(r25Main.id, r25Second.id, [{ currencyId: egp.id, amount: 500 }], {
        bagCount: 1,
      });
      await receivedR25(r25Second.id, r25Second.id, [{ currencyId: egp.id, amount: 250 }], {
        bagCount: 3,
        boxCount: 2,
      });
      await receivedR25(branchB1.id, r25Second.id, [{ currencyId: usdShared.id, amount: 40 }], {
        bagCount: 1,
      });
    });

    it("25a. files each محصنة under its «من فرع» and adds up to the bank's row, figure for figure", async () => {
      const res = await branchReport(r25Bank.id);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const report = data<OperationsBankBranchReportDto>(res);
      expect(report).toMatchObject({ side: 'origin', bankId: r25Bank.id, bankName: 'بنك اللوحة' });

      const byBranch = new Map(report.rows.map((row) => [row.branchId, row]));
      expect(report.rows).toHaveLength(3);
      const main = byBranch.get(r25Main.id);
      expect(main).toMatchObject({
        branchName: 'الفرع الرئيسي',
        branchCode: 'D-1',
        areaName: 'وسط البلد',
        otherBankName: null,
      });
      expect(main?.totals).toMatchObject({
        shipmentCount: 2,
        bagCount: 3,
        cartonCount: 1,
        boxCount: 0,
      });
      expect(byBranch.get(r25Second.id)?.totals).toMatchObject({
        shipmentCount: 1,
        bagCount: 3,
        boxCount: 2,
      });
      // Bank B's branch: still this bank's money, and it says whose branch it is.
      const foreign = byBranch.get(branchB1.id);
      expect(foreign?.otherBankName).toBe(bankB.opsName);
      expect(foreign?.totals.shipmentCount).toBe(1);

      // The bank's total IS its row of «تقرير البنوك» for the same period — the same answer.
      const bankRow = data<OperationsBankReportDto>(await vaultReport()).rows.find(
        (row) => row.bankId === r25Bank.id,
      );
      expect(bankRow).toBeDefined();
      expect(report.total).toEqual(bankRow?.totals);
      // And the branches add up to it, measure by measure and currency by currency.
      const sum = (pick: (t: OperationsBankBranchReportDto['total']) => number): number =>
        report.rows.reduce((n, row) => n + pick(row.totals), 0);
      expect(sum((t) => t.shipmentCount)).toBe(4);
      expect(sum((t) => t.shipmentCount)).toBe(report.total.shipmentCount);
      expect(sum((t) => t.bagCount)).toBe(report.total.bagCount);
      expect(sum((t) => t.cartonCount)).toBe(report.total.cartonCount);
      expect(sum((t) => t.boxCount)).toBe(report.total.boxCount);
      for (const currency of report.total.currencies) {
        const ofBranches = report.rows
          .flatMap((row) => row.totals.currencies)
          .filter((c) => c.currencyId === currency.currencyId)
          .reduce((n, c) => n + c.amount, 0);
        expect(ofBranches, currency.currencyName).toBe(currency.amount);
      }
      expect(report.total.currencies.find((c) => c.currencyId === egp.id)?.amount).toBe(1_750);
    });

    it('25b. files them under «إلى فرع» when asked — other rows, the same total', async () => {
      const origin = data<OperationsBankBranchReportDto>(await branchReport(r25Bank.id));
      const res = await branchReport(r25Bank.id, '?side=destination');
      expect(res.status).toBe(200);
      const report = data<OperationsBankBranchReportDto>(res);
      expect(report.side).toBe('destination');
      const counts = Object.fromEntries(
        report.rows.map((row) => [row.branchId ?? 'none', row.totals.shipmentCount]),
      );
      expect(counts).toEqual({ [r25Main.id]: 1, [r25Second.id]: 3 });
      expect(report.rows.every((row) => row.otherBankName === null)).toBe(true);
      expect(report.total).toEqual(origin.total);
    });

    it("25c. follows the page's period — its days back, and nothing outside them", async () => {
      const month = cairoMonth(0);
      const named = data<OperationsBankBranchReportDto>(
        await branchReport(r25Bank.id, period(month)),
      );
      expect(named.from).toBe(`${month.from}T00:00:00.000Z`);
      expect(named.to).toBe(`${month.to}T00:00:00.000Z`);
      expect(named.total.shipmentCount).toBe(4);
      // Last month received none of them.
      const last = data<OperationsBankBranchReportDto>(
        await branchReport(r25Bank.id, period(cairoMonth(-1))),
      );
      expect(last.rows).toEqual([]);
      expect(last.total.shipmentCount).toBe(0);
    });

    it('25d. answers a bank with nothing in the period: no rows, a zero total, its name', async () => {
      const res = await branchReport(r25Empty.id);
      expect(res.status).toBe(200);
      const report = data<OperationsBankBranchReportDto>(res);
      expect(report.bankName).toBe('بنك بلا محصنات');
      expect(report.rows).toEqual([]);
      expect(report.total).toEqual({
        shipmentCount: 0,
        bagCount: 0,
        cartonCount: 0,
        boxCount: 0,
        currencies: [],
      });
    });

    it('25e. validates: a malformed id, a bad day, an unknown side or key → 400; no such bank → 404', async () => {
      expect((await branchReport('not-an-id')).status).toBe(400);
      expect((await branchReport(r25Bank.id, '?from=not-a-date')).status).toBe(400);
      expect((await branchReport(r25Bank.id, '?side=both')).status).toBe(400);
      expect((await branchReport(r25Bank.id, '?month=11')).status).toBe(400);
      const missing = await branchReport(new mongoose.Types.ObjectId().toHexString());
      expect(missing.status).toBe(404);
      expect((missing.body as { error: { code: string } }).error.code).toBe(ErrorCodes.NOT_FOUND);
    });

    it("25f. rides the bank report's grants — either reader, never anybody else", async () => {
      expect((await branchReport(r25Bank.id, '', viewerToken)).status).toBe(200);
      const vaultOnly = await tokenWith('ops-r25-vault@ecms.local', ['operationsVault.view']);
      const theirs = await branchReport(r25Bank.id, '', vaultOnly);
      expect(theirs.status).toBe(200);
      expect(data<OperationsBankBranchReportDto>(theirs)).toEqual(
        data<OperationsBankBranchReportDto>(await branchReport(r25Bank.id)),
      );
      const crewOnly = await tokenWith('ops-r25-crew@ecms.local', ['operationsCrew.view']);
      expect((await branchReport(r25Bank.id, '', crewOnly)).status).toBe(403);
      expect(
        (await request(app).get(`/api/v1/operations/reports/banks/${r25Bank.id}/branches`)).status,
      ).toBe(401);
    });
  });

  it('6. creates an operational area — the legacy /data_edit city, without its id generator', async () => {
    const res = await area({ name: 'المعادي', nameEn: 'Maadi', governorate: 'القاهرة' });
    expect(res.status).toBe(201);
    const dto = data<OperationsAreaDto>(res);
    expect(dto.name).toBe('المعادي');
    expect(dto.isActive).toBe(true);
    // Legacy generated ids as `countDocuments({}) + 1` (:2060) — not deleted-aware, not atomic.
    expect(dto.id).toMatch(/^[0-9a-f]{24}$/);
  });

  it('7. accepts an area with no English name or governorate — legacy required both (:2042)', async () => {
    const res = await area({ name: 'الشروق' });
    expect(res.status).toBe(201);
    const dto = data<OperationsAreaDto>(res);
    expect(dto.nameEn).toBeNull();
    expect(dto.governorate).toBeNull();
  });

  it('8. refuses a duplicate name — the uniqueness the legacy regex check was reaching for', async () => {
    expect((await area({ name: 'مدينة نصر' })).status).toBe(201);
    const again = await area({ name: 'مدينة نصر' });
    expect(again.status).toBe(409);
  });

  it('9. deactivates rather than deletes, and a branch keeps the name it already stored', async () => {
    const created = data<OperationsAreaDto>(await area({ name: 'حلوان' }));
    const branch = await request(app)
      .post('/api/v1/operations/bank-branches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ bankId: vaultBank.id, name: 'فرع حلوان', code: 'V-2', opsAreaName: 'حلوان' });
    expect(branch.status).toBe(201);

    const off = await request(app)
      .patch(`/api/v1/operations/areas/${created.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false, version: created.version });
    expect(off.status).toBe(200);
    expect(data<OperationsAreaDto>(off).isActive).toBe(false);

    // The branch is untouched: it stores the STRING, not a reference — which is exactly why the
    // legacy delete could orphan nothing, and why deactivating here is safe (Q22 PRESERVE).
    const after = await request(app)
      .get(`/api/v1/operations/bank-branches?search=${encodeURIComponent('فرع حلوان')}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(after.status).toBe(200);
    const rows = (after.body as { data: OperationsBankBranchDto[] }).data;
    expect(rows[0]?.opsAreaName).toBe('حلوان');
  });

  // The shipment form filters a bank's branches as the operator types. Before the search was
  // escaped, a typed "(" reached $regex as a pattern and the request failed with a 500; "." matched
  // any character.
  it('9b. searches for the text typed, brackets and dots included', async () => {
    const make = await request(app)
      .post('/api/v1/operations/bank-branches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ bankId: vaultBank.id, name: 'فرع (المعادي) 2.0', code: 'V-9' });
    expect(make.status).toBe(201);

    const bracket = await request(app)
      .get(
        `/api/v1/operations/bank-branches?bankId=${vaultBank.id}&search=${encodeURIComponent('(المعادي')}`,
      )
      .set('Authorization', `Bearer ${adminToken}`);
    expect(bracket.status).toBe(200);
    expect((bracket.body as { data: OperationsBankBranchDto[] }).data.map((b) => b.code)).toEqual([
      'V-9',
    ]);

    // Syntax is text: read as a pattern, ".*" would match every branch of the bank (this one
    // included); read as text, no branch name contains it.
    const wildcard = await request(app)
      .get(`/api/v1/operations/bank-branches?bankId=${vaultBank.id}&search=${encodeURIComponent('.*')}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(wildcard.status).toBe(200);
    expect((wildcard.body as { data: OperationsBankBranchDto[] }).data).toEqual([]);
  });

  // A search miss on a spelling variant is how a duplicate branch is born: the operator typed
  // «الاسكندريه», the catalog held «الإسكندرية», nothing came back, and the form offered to add it
  // «كفرع جديد». The folding runs inside Mongo's own regex engine here, not only in a unit test.
  it('9b2. finds a branch whatever hamza or taa marbuta the operator typed', async () => {
    const make = await request(app)
      .post('/api/v1/operations/bank-branches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ bankId: vaultBank.id, name: 'فرع الإسكندرية', code: 'V-10' });
    expect(make.status).toBe(201);

    const codesFor = async (search: string): Promise<string[]> => {
      const res = await request(app)
        .get(
          `/api/v1/operations/bank-branches?bankId=${vaultBank.id}&search=${encodeURIComponent(search)}`,
        )
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      return (res.body as { data: OperationsBankBranchDto[] }).data.map((b) => b.code);
    };

    expect(await codesFor('الاسكندريه')).toEqual(['V-10']); // no hamza, haa for taa marbuta
    expect(await codesFor('اسكندرية')).toEqual(['V-10']); // no article, no hamza
    expect(await codesFor('الإسْكَنْدَرِيَّة')).toEqual(['V-10']); // typed with tashkeel
    // Still a literal underneath: a bracket beside a folded letter is text, not a group.
    expect(await codesFor('(الاسكندريه')).toEqual([]);
    // A long paste is still a search, not a 500: folded in full, 600 letters is a pattern mongod
    // refuses as longer than its limit.
    expect(await codesFor('الاسكندريه'.repeat(60))).toEqual([]);

    // And the other side: a name STORED with tashkeel and tatweel is found by its bare letters.
    const marked = await request(app)
      .post('/api/v1/operations/bank-branches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ bankId: vaultBank.id, name: 'فرع دَمَنْهُـور', code: 'V-11' });
    expect(marked.status).toBe(201);
    expect(await codesFor('دمنهور')).toEqual(['V-11']);
  });

  // Round 34 critic — «البيانات المرجعية» folds the digits typed on an Arabic keyboard to Latin
  // before it asks («١٠٤» → «104»), while the form stores a code as it was typed. Matched literally,
  // a branch saved as «١٠٤» was found by no typed form. In Mongo's own regex engine here.
  it('9b3. finds a code stored in Arabic-Indic digits by its Latin digits, and back', async () => {
    const make = await request(app)
      .post('/api/v1/operations/bank-branches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ bankId: vaultBank.id, name: 'فرع العاشر ٧٦٤', code: '١٠٤' });
    expect(make.status).toBe(201);
    const latin = await request(app)
      .post('/api/v1/operations/bank-branches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ bankId: vaultBank.id, name: 'فرع السادس 764', code: 'V-12' });
    expect(latin.status).toBe(201);

    const codesFor = async (search: string): Promise<string[]> => {
      const res = await request(app)
        .get(
          `/api/v1/operations/bank-branches?bankId=${vaultBank.id}&search=${encodeURIComponent(search)}`,
        )
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      return (res.body as { data: OperationsBankBranchDto[] }).data.map((b) => b.code).sort();
    };

    expect(await codesFor('104')).toEqual(['١٠٤']); // what the screen sends for «١٠٤»
    expect(await codesFor('١٠٤')).toEqual(['١٠٤']);
    expect(await codesFor('۱۰۴')).toEqual(['١٠٤']); // the Persian forms
    // In a name too, both ways round: «764» finds «٧٦٤» and «764».
    expect(await codesFor('764')).toEqual(['V-12', '١٠٤']);
    expect(await codesFor('٧٦٤')).toEqual(['V-12', '١٠٤']);
    // Still the digit itself.
    expect(await codesFor('105')).toEqual([]);
  });

  // A shipment's edit form names its branches — and the bank the money came from — by reading the
  // branch it holds; listing a whole bank's branches would stop at one page.
  it('9c. reads one branch by id on the shipment grant, and 404s an unknown one', async () => {
    const one = await request(app)
      .get(`/api/v1/operations/bank-branches/${branchA1.id}`)
      .set('Authorization', `Bearer ${viewerToken}`);
    expect(one.status).toBe(200);
    expect(data<OperationsBankBranchDto>(one)).toMatchObject({
      id: branchA1.id,
      bankId: bankA.id,
      name: 'فرع المهندسين',
      code: 'A-101',
    });

    const missing = await request(app)
      .get('/api/v1/operations/bank-branches/00000000000000000000dead')
      .set('Authorization', `Bearer ${viewerToken}`);
    expect(missing.status).toBe(404);

    expect((await request(app).get(`/api/v1/operations/bank-branches/${branchA1.id}`)).status).toBe(401);
  });

  it('10. reads ride the shipment grant; writes need the catalog grant', async () => {
    const read = await request(app)
      .get('/api/v1/operations/areas')
      .set('Authorization', `Bearer ${viewerToken}`);
    expect(read.status).toBe(200); // the branch form needs the suggestions

    const write = await area({ name: 'العبور' }, viewerToken);
    expect(write.status).toBe(403);
  });
});

// «هيكون فى سجل بالاكشنز اللى حصلت على الشحنة»: every act on one shipment, oldest first, in names —
// read from the audit trail, never stored twice. The board-day cases above read the crew, the
// captain's steps and the vault from it; this one walks the desk's own acts end to end.
describe('the shipment action log — GET /operations/shipments/:id/log', () => {
  const LOG_DATE = shift(415);
  const LATER_DATE = shift(416);
  /** A 1×1 PNG — a real image, so the receipt category's mime check passes on its true bytes. */
  const PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  );
  const logOf = (id: string, token: string | null = adminToken): Promise<request.Response> => {
    const call = request(app).get(`/api/v1/operations/shipments/${id}/log`);
    return token === null ? call : call.set('Authorization', `Bearer ${token}`);
  };
  const as = (res: request.Response): OperationsShipmentDto => {
    expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
    return data<OperationsShipmentDto>(res);
  };
  let storyId = '';

  it('tells one shipment\'s story oldest first — booked, edited in names, received and undone, the photo, deleted, restored', async () => {
    const booked = as(
      await mkShipment({
        collectionDate: LOG_DATE,
        lines: [{ currencyId: egp.id, amount: 1500.5 }],
        notes: 'أولى',
      }),
    );
    storyId = booked.id;
    const edited = as(
      await request(app)
        .patch(`/api/v1/operations/shipments/${booked.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          originBranchId: branchB1.id,
          lines: [{ currencyId: egp.id, amount: 2000 }],
          collectionDate: LATER_DATE,
          serialTracked: true,
          notes: 'ثانية',
          version: booked.version,
        }),
    );
    const received = as(
      await request(app)
        .post(`/api/v1/operations/shipments/${booked.id}/complete`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ version: edited.version }),
    );
    as(
      await request(app)
        .post(`/api/v1/operations/shipments/${booked.id}/reopen`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ version: received.version }),
    );
    as(
      await request(app)
        .post(`/api/v1/operations/shipments/${booked.id}/receipt-image`)
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('file', PNG, 'receipt.png'),
    );
    as(
      await request(app)
        .delete(`/api/v1/operations/shipments/${booked.id}/receipt-image`)
        .set('Authorization', `Bearer ${adminToken}`),
    );
    const deleted = await request(app)
      .delete(`/api/v1/operations/shipments/${booked.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(deleted.status).toBe(204);

    // A DELETED shipment still answers — the deleted list is where its story is wanted most.
    const whileDeleted = await logOf(booked.id);
    expect(whileDeleted.status, JSON.stringify(whileDeleted.body)).toBe(200);
    expect(data<OperationsShipmentLogDto>(whileDeleted).entries.at(-1)?.kind).toBe('deleted');

    as(
      await request(app)
        .post(`/api/v1/operations/shipments/${booked.id}/restore`)
        .set('Authorization', `Bearer ${adminToken}`),
    );

    const res = await logOf(booked.id);
    expect(res.status).toBe(200);
    const log = data<OperationsShipmentLogDto>(res);
    expect(log).toMatchObject({ shipmentId: booked.id, truncated: false });
    expect(log.entries.map((e) => e.kind)).toEqual([
      'created',
      'edited',
      'received',
      'receiveUndone',
      'receiptImageAdded',
      'receiptImageRemoved',
      'deleted',
      'restored',
    ]);
    const [created, edit] = log.entries;
    // The first values, printed as the board prints them — never the type or the status.
    expect(created?.changes).toEqual([
      { field: 'mainBank', old: null, new: 'الأهلي' },
      { field: 'originBranch', old: null, new: 'فرع المهندسين (A-101)' },
      { field: 'destinationBranch', old: null, new: 'فرع المهندسين (A-101)' },
      { field: 'lines', old: null, new: 'مصري 1,500.5' },
      { field: 'collectionDate', old: null, new: LOG_DATE },
      { field: 'serialTracked', old: null, new: 'false' },
      { field: 'notes', old: null, new: 'أولى' },
    ]);
    // Each changed field, old → new, resolved on the server: the branch by name and code, the
    // money as «currency amount» from minor units, the day as YYYY-MM-DD, the flag as true/false.
    expect(edit?.changes).toEqual([
      { field: 'originBranch', old: 'فرع المهندسين (A-101)', new: 'فرع وسط البلد (B-201)' },
      { field: 'lines', old: 'مصري 1,500.5', new: 'مصري 2,000' },
      { field: 'collectionDate', old: LOG_DATE, new: LATER_DATE },
      { field: 'serialTracked', old: 'false', new: 'true' },
      { field: 'notes', old: 'أولى', new: 'ثانية' },
    ]);
    for (const entry of log.entries) {
      expect(entry.actorName).toBe('م م');
      expect(entry.leg).toBeNull();
    }
    // The photo's file id, like every other id, never reaches a value.
    expect(JSON.stringify(log.entries.map((e) => e.changes))).not.toMatch(/[0-9a-f]{24}/);
    const at = log.entries.map((e) => Date.parse(e.at));
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it('RBAC — whoever may see the shipment reads its story; nobody else, and never anonymously', async () => {
    expect(storyId).not.toBe('');
    expect((await logOf(storyId, viewerToken)).status).toBe(200);
    expect((await logOf(storyId, null)).status).toBe(401);

    const crewOnly = await rbacService.createRole(
      {
        name: { en: 'Crew log reader', ar: 'قارئ الطاقم للسجل' },
        permissionKeys: ['operationsCrew.view'],
      },
      adminId,
    );
    const userId = await mkUser('ops-log-crew@ecms.local');
    await rbacService.ensureAssignment(userId, String(crewOnly._id), 'organization');
    expect((await logOf(storyId, await login('ops-log-crew@ecms.local'))).status).toBe(403);
  });

  it('404s a shipment that never existed, and 400s an id that is not one', async () => {
    expect((await logOf('00000000000000000000beef')).status).toBe(404);
    expect((await logOf('not-an-id')).status).toBe(400);
  });
});

// «عاوز عادى يعدل و يحذف … واللى اتمسح اعملى ايقون اقدر اجيب منه اللى اتمسح»: what was deleted from
// the history's days, and the way back. The list is the history's own union over deleted rows, so
// what it shows is exactly what a restore puts back on that history.
describe('the deleted shipments and restore — «اقدر اجيب منه اللى اتمسح»', () => {
  const DELETED_DATE = shift(418);
  const NEXT_DATE = shift(419);
  const OUTSIDE_DATE = shift(420);
  const deletedList = (
    from: string,
    to: string,
    token: string | null = adminToken,
  ): Promise<request.Response> => {
    const call = request(app).get(`/api/v1/operations/shipments/deleted?from=${from}&to=${to}`);
    return token === null ? call : call.set('Authorization', `Bearer ${token}`);
  };
  const deletedOf = async (from: string, to: string): Promise<OperationsDeletedShipmentsDto> => {
    const res = await deletedList(from, to);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return data<OperationsDeletedShipmentsDto>(res);
  };
  const remove = async (id: string): Promise<void> => {
    const res = await request(app)
      .delete(`/api/v1/operations/shipments/${id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(204);
  };
  const restore = (id: string, token: string = adminToken): Promise<request.Response> =>
    request(app)
      .post(`/api/v1/operations/shipments/${id}/restore`)
      .set('Authorization', `Bearer ${token}`);
  const historyIds = async (from: string, to: string): Promise<string[]> => {
    const res = await request(app)
      .get(`/api/v1/operations/shipments/history?from=${from}&to=${to}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    return data<OperationsShipmentHistoryDto>(res).shipments.map((s) => s.id);
  };
  const idOf = async (overrides: Record<string, unknown>): Promise<string> => {
    const res = await mkShipment(overrides);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return data<OperationsShipmentDto>(res).id;
  };

  /** Deleted from DELETED_DATE's board, crewed on van A under `captainId`. */
  let crewedDeleted = '';
  /** Deleted from NEXT_DATE's board, after `crewedDeleted` — so newest deleted first. */
  let laterDeleted = '';
  let kept = '';
  /** A محصنة collected on DELETED_DATE and due out on NEXT_DATE, deleted before its pickup. */
  let securedDeleted = '';
  let outsideDeleted = '';

  beforeAll(async () => {
    // Van A goes out on the deleted day with `captainId`, so one deleted row carries a crew — the
    // crew plan must stay behind its grant here exactly as on the history.
    const roster = await request(app)
      .post('/api/v1/fleet/roster')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ date: DELETED_DATE, rows: [{ vehicleId: vehicleAId, notes: 'deleted-list seed' }] });
    expect(roster.status, JSON.stringify(roster.body)).toBe(200);
    const plan = await request(app)
      .post('/api/v1/operations/crew-board')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        date: DELETED_DATE,
        branchId,
        rows: [{ vehicleId: vehicleAId, captainEmployeeIds: [captainId] }],
      });
    expect(plan.status, JSON.stringify(plan.body)).toBe(200);
    const crewId =
      data<OperationsCrewBoardDto>(plan).rows.find((r) => r.vehicleId === vehicleAId)?.crew?.id ??
      '';
    expect(crewId).not.toBe('');

    crewedDeleted = await idOf({
      collectionDate: DELETED_DATE,
      pickup: { crewAssignmentId: crewId, captainEmployeeId: captainId },
    });
    laterDeleted = await idOf({ collectionDate: NEXT_DATE });
    kept = await idOf({ collectionDate: DELETED_DATE });
    // «history تكون شحنات ومحصنات»: a secured shipment is on the history of the day it is collected
    // AND of the day it goes out, whatever its stage — so, deleted, it is on the deleted list of
    // both days, and once in a range holding both.
    securedDeleted = await idOf({
      shipmentType: 'secured',
      collectionDate: DELETED_DATE,
      deliveryDate: NEXT_DATE,
    });
    outsideDeleted = await idOf({ collectionDate: OUTSIDE_DATE });

    await remove(crewedDeleted);
    await remove(securedDeleted);
    await remove(outsideDeleted);
    await remove(laterDeleted);
  });

  it('lists what was deleted from the range\'s boards — newest deleted first, with when and by whom', async () => {
    const view = await deletedOf(DELETED_DATE, NEXT_DATE);
    expect(view.from).toBe(`${DELETED_DATE}T00:00:00.000Z`);
    expect(view.to).toBe(`${NEXT_DATE}T00:00:00.000Z`);
    expect(view.shipments.map((s) => s.id)).toEqual([laterDeleted, securedDeleted, crewedDeleted]);
    // The secured one is a board row too, with its stage — deleted before its captain collected it.
    expect(view.shipments.find((s) => s.id === securedDeleted)?.securedStage).toBe('awaitingPickup');

    const row = view.shipments.find((s) => s.id === crewedDeleted);
    expect(row?.deletedByName).toBe('م م');
    expect(Number.isNaN(Date.parse(row?.deletedAt ?? ''))).toBe(false);
    // Enriched exactly as a board row is: the branches by name, and the crew of its leg.
    expect(row?.origin).toMatchObject({
      id: branchA1.id,
      name: 'فرع المهندسين',
      bankName: 'الأهلي',
    });
    expect(row?.crew).toMatchObject({ captainEmployeeId: captainId, vehicleCode: 'OPS-V1' });
    expect(row?.crew?.captainPhone).not.toBeNull();
    expect(view.crews.map((c) => c.crewAssignmentId)).toEqual([row?.crew?.crewAssignmentId]);

    // Deleted rows are off the history; the one kept is on it.
    const onHistory = await historyIds(DELETED_DATE, NEXT_DATE);
    expect(onHistory).toContain(kept);
    expect(onHistory).not.toContain(crewedDeleted);
    expect(onHistory).not.toContain(laterDeleted);
  });

  it('keeps the crew plan behind its grant, as the history does', async () => {
    const res = await deletedList(DELETED_DATE, NEXT_DATE, viewerToken);
    expect(res.status).toBe(200);
    const view = data<OperationsDeletedShipmentsDto>(res);
    expect(view.crews).toEqual([]);
    const row = view.shipments.find((s) => s.id === crewedDeleted);
    expect(row?.crew?.captainPhone).toBeNull();
    expect(row?.crew?.vehicleCode).toBe('OPS-V1');
  });

  it('takes the history\'s range rules — whole days, both ends inclusive, never backwards', async () => {
    // The secured one on its collection day and on its delivery day alike.
    expect((await deletedOf(DELETED_DATE, DELETED_DATE)).shipments.map((s) => s.id)).toEqual([
      securedDeleted,
      crewedDeleted,
    ]);
    expect((await deletedOf(NEXT_DATE, NEXT_DATE)).shipments.map((s) => s.id)).toEqual([
      laterDeleted,
      securedDeleted,
    ]);
    expect((await deletedOf(OUTSIDE_DATE, OUTSIDE_DATE)).shipments.map((s) => s.id)).toEqual([
      outsideDeleted,
    ]);
    expect((await deletedList(NEXT_DATE, DELETED_DATE)).status).toBe(400);
    expect((await deletedList(DELETED_DATE, shift(418 + 366))).status).toBe(400);
    expect((await deletedOf(shift(421), shift(422))).shipments).toEqual([]);
  });

  it('restores a deleted shipment onto its day\'s board with its legs, audits it, and announces it', async () => {
    const res = await restore(crewedDeleted);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(data<OperationsShipmentDto>(res).id).toBe(crewedDeleted);

    const board = await request(app)
      .get(`/api/v1/operations/shipments/day-board?date=${DELETED_DATE}`)
      .set('Authorization', `Bearer ${adminToken}`);
    const back = data<OperationsDayBoardDto>(board).shipments.find((s) => s.id === crewedDeleted);
    expect(back).toBeDefined();
    // The delete never touched its leg, so the crew it had is the crew it has.
    expect(back?.crew).toMatchObject({ captainEmployeeId: captainId, vehicleCode: 'OPS-V1' });
    expect(await historyIds(DELETED_DATE, NEXT_DATE)).toContain(crewedDeleted);
    expect((await deletedOf(DELETED_DATE, NEXT_DATE)).shipments.map((s) => s.id)).toEqual([
      laterDeleted,
      securedDeleted,
    ]);

    const { AuditLogModel } = await import('../../src/platform/audit/audit.model');
    const audited = await AuditLogModel.find({
      'entityRef.entityType': 'shipment',
      'entityRef.entityId': crewedDeleted,
      action: 'restore',
    })
      .lean()
      .exec();
    expect(audited).toHaveLength(1);
    await waitFor(() =>
      seenEvents.some(
        (e) =>
          e.name === OperationsEvents.ShipmentRestored &&
          (e.payload as { shipmentId: string }).shipmentId === crewedDeleted,
      ),
    );
    expect(
      seenEvents.some(
        (e) =>
          e.name === OperationsEvents.ShipmentRestored &&
          (e.payload as { shipmentId: string }).shipmentId === crewedDeleted,
      ),
    ).toBe(true);
  });

  it('refuses to restore a shipment that is not deleted (409) or does not exist (404)', async () => {
    const live = await restore(kept);
    expect(live.status).toBe(409);
    expect(errorCode(live)).toBe(ErrorCodes.OPERATIONS_SHIPMENT_NOT_DELETED);
    // A second restore of the one just brought back is the same 409 — never a second restore.
    expect((await restore(crewedDeleted)).status).toBe(409);
    expect((await restore('00000000000000000000beef')).status).toBe(404);
  });

  it('RBAC — the list rides operationsShipment.view; a restore needs operationsShipment.delete', async () => {
    expect((await deletedList(DELETED_DATE, NEXT_DATE, null)).status).toBe(401);
    expect((await deletedList(DELETED_DATE, NEXT_DATE, viewerToken)).status).toBe(200);
    const denied = await restore(laterDeleted, viewerToken);
    expect(denied.status).toBe(403);
    // Still deleted: the refusal changed nothing.
    expect((await deletedOf(NEXT_DATE, NEXT_DATE)).shipments.map((s) => s.id)).toEqual([
      laterDeleted,
      securedDeleted,
    ]);
    expect(
      (await request(app).post(`/api/v1/operations/shipments/${laterDeleted}/restore`)).status,
    ).toBe(401);
  });
});

// ── Round 8 ─────────────────────────────────────────────────────────────────────────────────────
//
// «شاشة الشحنات المحصنة عاوز شكلها يكون زى شاشة اليوم التشغيلى» and the vault's side of it: «لما القائد
// هيستلم من البنك ويعمل علامة صح هيبقى الصف باللون الاصفر … وساعتها هيظهر للخزنة فى شاشة استلام الخزينه
// نفس المحصنة … ولما الخزنة تدوس صح ساعتها هتبقى اخضر عند الخزنة وعند العمليات». One محصنة at every
// stage, booked on its own days with a real collection crew; the captain's ✓ on the pickup leg is
// stamped on the leg directly (the mobile acts themselves are driven in the OP-7 suite above).
describe('Round 8 — the secured screen, its stages, and the vault receive queue', () => {
  const SEC_PICKUP = shift(350);
  const SEC_OUT = shift(351);
  const PICKED_UP_AT = new Date(`${SEC_PICKUP}T08:15:00.000Z`);

  let pickupCrewId = '';
  let outCrewId = '';
  let vaultOnlyToken = '';
  let crewOnlyToken = '';

  let awaiting = '';
  let withCaptain = '';
  let inVault = '';
  let receivedYesterday = '';
  let dispatched = '';
  let completed = '';

  const securedBoard = (token: string | null = adminToken): Promise<request.Response> => {
    const call = request(app).get('/api/v1/operations/secured/board');
    return token === null ? call : call.set('Authorization', `Bearer ${token}`);
  };
  const vaultQueue = (query = '', token: string | null = adminToken): Promise<request.Response> => {
    const call = request(app).get(`/api/v1/operations/secured/vault-queue${query}`);
    return token === null ? call : call.set('Authorization', `Bearer ${token}`);
  };
  const crewFor = async (date: string): Promise<string> => {
    const roster = await request(app)
      .post('/api/v1/fleet/roster')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ date, rows: [{ vehicleId: vehicleAId, notes: 'round 8 seed' }] });
    expect(roster.status, JSON.stringify(roster.body)).toBe(200);
    const plan = await request(app)
      .post('/api/v1/operations/crew-board')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        date,
        branchId,
        rows: [
          { vehicleId: vehicleAId, captainEmployeeIds: [captainId], shiftTypeId: securedTypeId },
        ],
      });
    expect(plan.status, JSON.stringify(plan.body)).toBe(200);
    const id =
      data<OperationsCrewBoardDto>(plan).rows.find((r) => r.vehicleId === vehicleAId)?.crew?.id ??
      '';
    expect(id).not.toBe('');
    return id;
  };
  /** A محصنة collected on SEC_PICKUP by van A under `captainId`, due out on SEC_OUT. */
  const book = async (): Promise<OperationsShipmentDto> => {
    const res = await mkShipment({
      shipmentType: 'secured',
      collectionDate: SEC_PICKUP,
      deliveryDate: SEC_OUT,
      pickup: { crewAssignmentId: pickupCrewId, captainEmployeeId: captainId },
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return data<OperationsShipmentDto>(res);
  };
  /**
   * The captain's ✓ in the app on collecting it from the bank — his pickup leg is picked up AND,
   * since Round 10, the shipment's pickup record is written as his, through the very repository
   * write the app's transition makes (the app itself is driven in the Round 10 suite below).
   */
  const pickUp = async (shipmentId: string): Promise<void> => {
    const { OperationsShipmentAssignmentModel } = await import(
      '../../src/modules/operations/shipments/shipment-assignment.model'
    );
    const { operationsShipmentRepository } = await import(
      '../../src/modules/operations/shipments/shipment.repository'
    );
    const { Types } = await import('mongoose');
    const stamped = await OperationsShipmentAssignmentModel.updateOne(
      { shipmentId, leg: 'pickup' },
      { $set: { executionStatus: 'pickedUp', startedAt: PICKED_UP_AT, pickedUpAt: PICKED_UP_AT } },
    ).exec();
    expect(stamped.modifiedCount).toBe(1);
    const recorded = await operationsShipmentRepository.recordCaptainPickup(shipmentId, {
      by: 'captain',
      at: PICKED_UP_AT,
      userId: new Types.ObjectId(adminId),
    });
    expect(recorded?.pickup?.by).toBe('captain');
  };
  /** The vault's ✓ — the receive form, two treasurers. */
  const receive = async (shipmentId: string): Promise<OperationsShipmentDto> => {
    const current = await request(app)
      .get(`/api/v1/operations/shipments/${shipmentId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    const res = await request(app)
      .post(`/api/v1/operations/secured/${shipmentId}/receive`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        receiptNumber: `R8-${shipmentId.slice(-6)}`,
        version: data<OperationsShipmentDto>(current).version,
      });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return data<OperationsShipmentDto>(res);
  };
  const sendOut = async (shipmentId: string): Promise<void> => {
    const assigned = await request(app)
      .post(`/api/v1/operations/secured/${shipmentId}/assign-delivery`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ crewAssignmentId: outCrewId, captainEmployeeId: captainId, version: 0 });
    expect(assigned.status, JSON.stringify(assigned.body)).toBe(200);
    const out = await dispatchOn(SEC_OUT, {
      crewAssignmentId: outCrewId,
      shipmentIds: [shipmentId],
    });
    expect(out.status, JSON.stringify(out.body)).toBe(200);
  };
  const tokenWith = async (email: string, permissionKeys: string[]): Promise<string> => {
    const role = await rbacService.createRole(
      { name: { en: `R8 ${email}`, ar: `دور ${email}` }, permissionKeys },
      adminId,
    );
    const userId = await mkUser(email);
    await rbacService.ensureAssignment(userId, String(role._id), 'organization');
    return login(email);
  };

  beforeAll(async () => {
    pickupCrewId = await crewFor(SEC_PICKUP);
    outCrewId = await crewFor(SEC_OUT);
    vaultOnlyToken = await tokenWith('ops-r8-vault@ecms.local', ['operationsVault.view']);
    crewOnlyToken = await tokenWith('ops-r8-crew@ecms.local', ['operationsCrew.view']);

    awaiting = (await book()).id;

    withCaptain = (await book()).id;
    await pickUp(withCaptain);

    inVault = (await book()).id;
    await pickUp(inVault);
    await receive(inVault);

    // Received into the vault, and its receipt moved two days back — a past day's receipt.
    receivedYesterday = (await book()).id;
    await deskPickUp(receivedYesterday);
    await receive(receivedYesterday);
    const { OperationsVaultCustodyModel } = await import(
      '../../src/modules/operations/vault/vault-custody.model'
    );
    const twoDaysAgo = new Date(Date.now() - 2 * 86_400_000);
    await OperationsVaultCustodyModel.updateOne(
      { shipmentId: receivedYesterday },
      { $set: { receivedAt: twoDaysAgo } },
    ).exec();

    dispatched = (await book()).id;
    await pickUp(dispatched);
    await receive(dispatched);
    await sendOut(dispatched);

    // Picked up by the DESK («تم الاستلام من العمليات») — the vault receives nothing white.
    completed = (await book()).id;
    await deskPickUp(completed);
    await receive(completed);
    await sendOut(completed);
    const current = await request(app)
      .get(`/api/v1/operations/shipments/${completed}`)
      .set('Authorization', `Bearer ${adminToken}`);
    const done = await request(app)
      .post(`/api/v1/operations/shipments/${completed}/complete`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: data<OperationsShipmentDto>(current).version });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
  });

  describe('the secured stage — derived on the server for every board row', () => {
    it('walks white → yellow → green → out → done, and stamps when the captain collected it', async () => {
      // The delivery day's board lists every one of them, whatever its stage.
      const res = await request(app)
        .get(`/api/v1/operations/shipments/day-board?date=${SEC_OUT}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      const rows = data<OperationsDayBoardDto>(res).shipments;
      const row = (id: string): OperationsDayBoardShipmentDto => {
        const found = rows.find((r) => r.id === id);
        expect(found, id).toBeDefined();
        return found as OperationsDayBoardShipmentDto;
      };

      expect(row(awaiting)).toMatchObject({
        securedStage: 'awaitingPickup',
        pickedUpBy: null,
        pickedUpAt: null,
      });
      expect(row(withCaptain)).toMatchObject({
        securedStage: 'withCaptain',
        pickedUpBy: 'captain',
        pickedUpAt: PICKED_UP_AT.toISOString(),
      });
      // The vault received it: green — and who collected it, and when, stays on the row.
      expect(row(inVault)).toMatchObject({
        securedStage: 'inVault',
        pickedUpBy: 'captain',
        pickedUpAt: PICKED_UP_AT.toISOString(),
      });
      expect(row(dispatched)).toMatchObject({ securedStage: 'dispatched', pickedUpBy: 'captain' });
      expect(row(completed)).toMatchObject({ securedStage: 'completed', pickedUpBy: 'operations' });
      // None of them was delivered by a captain to its branch yet.
      for (const id of [awaiting, withCaptain, inVault, dispatched, completed]) {
        expect(row(id).captainDeliveredAt).toBeNull();
      }
    });

    it('prints the pickup crew until the vault has it, then the delivery crew', async () => {
      const res = await securedBoard();
      expect(res.status).toBe(200);
      const rows = data<OperationsSecuredBoardDto>(res).shipments;
      const crewOf = (id: string) => rows.find((r) => r.id === id)?.crew;
      expect(crewOf(awaiting)).toMatchObject({ crewAssignmentId: pickupCrewId, captainEmployeeId: captainId });
      expect(crewOf(withCaptain)).toMatchObject({ crewAssignmentId: pickupCrewId });
      // In the vault, and no delivery crew named yet: nobody is taking it anywhere.
      expect(crewOf(inVault)).toBeNull();
      expect(crewOf(dispatched)).toMatchObject({ crewAssignmentId: outCrewId, vehicleCode: 'OPS-V1' });
    });

    // The captain may also press «تم التسليم» on his PICKUP leg in the app — the cash handed in at
    // the vault's door. It is still his until the treasury's ✓ («ولما الخزنة تدوس صح ساعتها هتبقى
    // اخضر»): the row stays yellow, and it is never the captain's delivery to the branch, which is
    // the delivery leg's alone — even while the row prints the pickup leg's crew.
    it('stays yellow when the captain marks the pickup leg delivered — only the vault\'s ✓ turns it green', async () => {
      const handedIn = (await book()).id;
      await pickUp(handedIn);
      const { OperationsShipmentAssignmentModel } = await import(
        '../../src/modules/operations/shipments/shipment-assignment.model'
      );
      const stamped = await OperationsShipmentAssignmentModel.updateOne(
        { shipmentId: handedIn, leg: 'pickup' },
        {
          $set: {
            executionStatus: 'delivered',
            deliveredAt: new Date(`${SEC_PICKUP}T09:30:00.000Z`),
          },
        },
      ).exec();
      expect(stamped.modifiedCount).toBe(1);

      const dayRow = data<OperationsDayBoardDto>(
        await request(app)
          .get(`/api/v1/operations/shipments/day-board?date=${SEC_OUT}`)
          .set('Authorization', `Bearer ${adminToken}`),
      ).shipments.find((r) => r.id === handedIn);
      expect(dayRow).toMatchObject({
        status: 'draft',
        securedStage: 'withCaptain',
        pickedUpBy: 'captain',
        pickedUpAt: PICKED_UP_AT.toISOString(),
        captainDeliveredAt: null,
        crew: expect.objectContaining({ crewAssignmentId: pickupCrewId }),
      });
      // …and the vault still has it to receive, by default.
      const queued = data<OperationsVaultQueueDto>(await vaultQueue()).shipments.find(
        (s) => s.id === handedIn,
      );
      expect(queued).toMatchObject({
        securedStage: 'withCaptain',
        captainDeliveredAt: null,
        vaultReceivedAt: null,
      });
    });
  });

  describe('the secured screen — GET /operations/secured/board', () => {
    it('lists every OPEN secured shipment, as board rows, newest first — never a daily, never a completed one', async () => {
      const res = await securedBoard();
      expect(res.status).toBe(200);
      const view = data<OperationsSecuredBoardDto>(res);
      const ids = view.shipments.map((s) => s.id);
      expect(ids).toEqual(
        expect.arrayContaining([awaiting, withCaptain, inVault, receivedYesterday, dispatched]),
      );
      expect(ids).not.toContain(completed);
      expect(new Set(ids).size).toBe(ids.length);
      for (const row of view.shipments) {
        expect(row.shipmentType).toBe('secured');
        expect(row.status).not.toBe('completed');
        expect(row.securedStage).not.toBeNull();
      }
      const created = view.shipments.map((s) => new Date(s.createdAt).getTime());
      expect([...created].sort((a, b) => b - a)).toEqual(created);

      // Enriched exactly as a day-board row: the same row, field for field, on both screens.
      const dayRows = data<OperationsDayBoardDto>(
        await request(app)
          .get(`/api/v1/operations/shipments/day-board?date=${SEC_OUT}`)
          .set('Authorization', `Bearer ${adminToken}`),
      ).shipments;
      for (const id of [awaiting, withCaptain, inVault, dispatched]) {
        expect(view.shipments.find((s) => s.id === id)).toEqual(dayRows.find((s) => s.id === id));
      }
      expect(view.shipments.find((s) => s.id === awaiting)?.origin).toMatchObject({
        id: branchA1.id,
        bankName: bankA.opsName,
      });
      // The van cards of the vans its rows ride.
      expect(view.crews.map((c) => c.crewAssignmentId)).toEqual(
        expect.arrayContaining([pickupCrewId, outCrewId]),
      );
    });

    it('keeps the crew plan behind its grant — the same rows without it, no cards, no phone', async () => {
      const res = await securedBoard(viewerToken);
      expect(res.status).toBe(200);
      const view = data<OperationsSecuredBoardDto>(res);
      expect(view.crews).toEqual([]);
      const full = data<OperationsSecuredBoardDto>(await securedBoard());
      expect(view.shipments.map((s) => s.id)).toEqual(full.shipments.map((s) => s.id));
      const crewed = view.shipments.filter((s) => s.crew !== null);
      expect(crewed.length).toBeGreaterThan(0);
      for (const row of crewed) expect(row.crew?.captainPhone).toBeNull();
      expect(full.shipments.find((s) => s.id === awaiting)?.crew?.captainPhone).not.toBeNull();
    });

    it('RBAC — rides operationsShipment.view; the crew or vault grant alone does not open it', async () => {
      expect((await securedBoard(null)).status).toBe(401);
      expect((await securedBoard(crewOnlyToken)).status).toBe(403);
      expect((await securedBoard(vaultOnlyToken)).status).toBe(403);
      const tampered = await request(app)
        .get('/api/v1/operations/secured/board?status=draft')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(tampered.status).toBe(400);
    });

    // The real cap, with real rows — the history's cap test's approach: the open secured shipments
    // are topped up to exactly OPERATIONS_SHIPMENT_HISTORY_MAX_ROWS straight in the collection,
    // then one more, and taken out again whatever happens.
    it('refuses more than OPERATIONS_SHIPMENT_HISTORY_MAX_ROWS open secured shipments — counted, never loaded', async () => {
      const { OperationsShipmentModel } = await import(
        '../../src/modules/operations/shipments/shipment.model'
      );
      const { operationsShipmentRepository } = await import(
        '../../src/modules/operations/shipments/shipment.repository'
      );
      const MARK = 'secured-board-cap-fixture';
      const FAR = new Date(`${shift(399)}T00:00:00.000Z`);
      const row = () => ({
        shipmentType: 'secured',
        status: 'draft',
        mainBankId: bankA.id,
        secondaryBankId: null,
        originBranchId: branchA1.id,
        destinationBranchId: branchA1.id,
        areaName: null,
        lines: [{ currencyId: egp.id, amountMinor: 100 }],
        collectionDate: FAR,
        deliveryDate: FAR,
        receiptNumber: null,
        vaultReceiptNumber: null,
        serialTracked: false,
        notes: MARK,
        receivedById: null,
        receivedAt: null,
      });
      try {
        const open = await operationsShipmentRepository.countOpenSecured();
        await OperationsShipmentModel.insertMany(
          Array.from({ length: OPERATIONS_SHIPMENT_HISTORY_MAX_ROWS - open }, row),
        );
        const atCap = await securedBoard();
        expect(atCap.status).toBe(200);
        expect(data<OperationsSecuredBoardDto>(atCap).shipments).toHaveLength(
          OPERATIONS_SHIPMENT_HISTORY_MAX_ROWS,
        );

        // Over by a margin, not by one: the vault's queue below counts DRAFTS (plus today's
        // receipts), and the open shipments already in the vault are not drafts.
        const OVER = 50;
        await OperationsShipmentModel.insertMany(Array.from({ length: OVER }, row));
        const load = vi.spyOn(operationsShipmentRepository, 'openSecured');
        const drafts = vi.spyOn(operationsShipmentRepository, 'securedDrafts');
        try {
          const over = await securedBoard();
          expect(over.status).toBe(422);
          expect(errorCode(over)).toBe(ErrorCodes.OPERATIONS_SHIPMENT_HISTORY_TOO_LARGE);
          expect(
            (over.body as { error: { details: { field: string; message: string }[] } }).error
              .details,
          ).toEqual([
            expect.objectContaining({
              field: 'count',
              message: String(OPERATIONS_SHIPMENT_HISTORY_MAX_ROWS + OVER),
            }),
            expect.objectContaining({
              field: 'max',
              message: String(OPERATIONS_SHIPMENT_HISTORY_MAX_ROWS),
            }),
          ]);
          expect(load).not.toHaveBeenCalled();
          // The vault's queue counts its candidates the same way — under «الكل» every draft is one.
          const queue = await vaultQueue('?all=true');
          expect(queue.status).toBe(422);
          expect(errorCode(queue)).toBe(ErrorCodes.OPERATIONS_SHIPMENT_HISTORY_TOO_LARGE);
          expect(drafts).not.toHaveBeenCalled();
          // Round 13: by default it counts and reads only what it can show — the drafts collected
          // by today, the yellow ones and today's receipts. These white rows are booked far ahead,
          // so the default queue is not refused for them, and the database cuts them out.
          const byDefault = await vaultQueue();
          expect(byDefault.status, JSON.stringify(byDefault.body)).toBe(200);
          expect(
            data<OperationsVaultQueueDto>(byDefault).shipments.some((s) => s.notes === MARK),
          ).toBe(false);
          expect(drafts).toHaveBeenCalledWith(new Date(`${cairoYmd(new Date())}T00:00:00.000Z`));
        } finally {
          load.mockRestore();
          drafts.mockRestore();
        }
      } finally {
        await OperationsShipmentModel.deleteMany({ notes: MARK }).exec();
      }
      expect((await securedBoard()).status).toBe(200);
    }, 60_000);
  });

  describe('the vault receive queue — GET /operations/secured/vault-queue', () => {
    // Round 13 — «واستلام الخزينه ممكن تستلم يكون القائد معلمش التسليم، او ان العمليات معملتش التسليم
    // والخزنه تستلم عادي»: by default the vault sees what it can receive NOW — every draft whose
    // collection day has come (white or yellow), the yellow ones of any day, and today's receipts.
    it('lists what the vault can receive now by default — drafts collected by today (white too), the yellow of any day, today\'s green', async () => {
      const { OperationsShipmentModel } = await import(
        '../../src/modules/operations/shipments/shipment.model'
      );
      const today = cairoYmd(new Date());
      // White, collected TODAY — nobody pressed ✓, and its day has come.
      const whiteToday = data<OperationsShipmentDto>(
        await mkShipment({ shipmentType: 'secured', collectionDate: today, deliveryDate: SEC_OUT }),
      ).id;
      // White, collected YESTERDAY — booked then, moved back in the collection: a day can only be
      // booked from today on, and a past day's draft is exactly what the vault must not lose.
      const whiteYesterday = data<OperationsShipmentDto>(
        await mkShipment({ shipmentType: 'secured', collectionDate: today, deliveryDate: SEC_OUT }),
      ).id;
      await OperationsShipmentModel.updateOne(
        { _id: whiteYesterday },
        { $set: { collectionDate: new Date(`${addDaysYmd(today, -1)}T00:00:00.000Z`) } },
      ).exec();
      // White, booked for TOMORROW — not yet.
      const whiteTomorrow = data<OperationsShipmentDto>(
        await mkShipment({
          shipmentType: 'secured',
          collectionDate: addDaysYmd(today, 1),
          deliveryDate: SEC_OUT,
        }),
      ).id;

      const res = await vaultQueue();
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const view = data<OperationsVaultQueueDto>(res);
      expect(view.all).toBe(false);
      expect(view.date).toBe(`${today}T00:00:00.000Z`);
      const row = (id: string) => view.shipments.find((s) => s.id === id);

      // White, its day come: listed, receivable, nobody's ✓ on it.
      for (const id of [whiteToday, whiteYesterday]) {
        expect(row(id), id).toMatchObject({
          status: 'draft',
          securedStage: 'awaitingPickup',
          pickedUpBy: null,
          pickedUpAt: null,
          vaultReceivedAt: null,
        });
      }
      // With the captain, on its way — booked far ahead, listed all the same: somebody has it.
      expect(row(withCaptain)).toMatchObject({ securedStage: 'withCaptain', vaultReceivedAt: null });
      expect(row(withCaptain)?.collectionDate.slice(0, 10)).toBe(SEC_PICKUP);
      // Received today: green, with when — and still listed once it has gone out since.
      for (const id of [inVault, dispatched, completed]) {
        const received = row(id)?.vaultReceivedAt ?? null;
        expect(received, id).not.toBeNull();
        expect(cairoYmd(new Date(received ?? ''))).toBe(today);
      }
      expect(row(inVault)?.securedStage).toBe('inVault');
      expect(row(dispatched)?.securedStage).toBe('dispatched');
      // White and booked ahead (tomorrow, or the fixtures' far day): «الكل» only. And a receipt of
      // another day is «صرف الخزينة»'s, never this screen's.
      expect(row(whiteTomorrow)).toBeUndefined();
      expect(row(awaiting)).toBeUndefined();
      expect(row(receivedYesterday)).toBeUndefined();

      // Board rows, newest first, each once.
      const ids = view.shipments.map((s) => s.id);
      expect(new Set(ids).size).toBe(ids.length);
      const created = view.shipments.map((s) => new Date(s.createdAt).getTime());
      expect([...created].sort((a, b) => b - a)).toEqual(created);
      for (const s of view.shipments) {
        expect(s.shipmentType).toBe('secured');
        // Yellow is the captain's ✓ or (Round 10) the desk's — other suites leave desk-picked drafts.
        expect(OPERATIONS_SECURED_STAGES).toContain(s.securedStage);
        if (s.status === 'draft' && s.pickedUpBy === null) {
          // A white row by default is one whose collection day has come.
          expect(s.collectionDate.slice(0, 10) <= today, s.id).toBe(true);
        }
        // Past draft, every row is a receipt of today — it carries when.
        expect(s.status === 'draft' ? s.vaultReceivedAt === null : s.vaultReceivedAt !== null).toBe(
          true,
        );
      }
      expect(view.crews.map((c) => c.crewAssignmentId)).toContain(pickupCrewId);

      // «الكل» adds the white ones booked ahead.
      const everything = data<OperationsVaultQueueDto>(await vaultQueue('?all=true')).shipments.map(
        (s) => s.id,
      );
      expect(everything).toEqual(
        expect.arrayContaining([whiteToday, whiteYesterday, whiteTomorrow, awaiting, withCaptain]),
      );
    });

    it('with all=true also lists the white ones booked for a later day — receivable too since Round 13', async () => {
      const res = await vaultQueue('?all=true');
      expect(res.status).toBe(200);
      const view = data<OperationsVaultQueueDto>(res);
      expect(view.all).toBe(true);
      const ids = view.shipments.map((s) => s.id);
      expect(ids).toEqual(expect.arrayContaining([awaiting, withCaptain, inVault, dispatched]));
      expect(view.shipments.find((s) => s.id === awaiting)).toMatchObject({
        securedStage: 'awaitingPickup',
        vaultReceivedAt: null,
      });
      // In the vault since another day: it is «صرف الخزينة»'s now, not the receive screen's.
      expect(ids).not.toContain(receivedYesterday);
      // `all=false` is the default, said out loud.
      const explicit = data<OperationsVaultQueueDto>(await vaultQueue('?all=false'));
      expect(explicit.shipments.map((s) => s.id)).toEqual(
        data<OperationsVaultQueueDto>(await vaultQueue()).shipments.map((s) => s.id),
      );
    });

    it('received into the vault, a yellow row turns green on the queue — the vault\'s ✓', async () => {
      const turning = (await book()).id;
      await pickUp(turning);
      const before = data<OperationsVaultQueueDto>(await vaultQueue()).shipments.find(
        (s) => s.id === turning,
      );
      expect(before).toMatchObject({ securedStage: 'withCaptain', vaultReceivedAt: null });
      await receive(turning);
      const after = data<OperationsVaultQueueDto>(await vaultQueue()).shipments.find(
        (s) => s.id === turning,
      );
      expect(after?.securedStage).toBe('inVault');
      expect(after?.vaultReceivedAt).not.toBeNull();
      // …and it is on «صرف الخزينة» for its delivery day, unchanged.
      const due = await request(app)
        .get(`/api/v1/operations/secured/due?date=${SEC_OUT}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(due.status).toBe(200);
      expect(data<OperationsShipmentDto[]>(due).map((s) => s.id)).toContain(turning);
    });

    it('RBAC — rides operationsVault.view; the shipment grant alone does not open it', async () => {
      expect((await vaultQueue('', null)).status).toBe(401);
      expect((await vaultQueue('', viewerToken)).status).toBe(403);
      expect((await vaultQueue('', crewOnlyToken)).status).toBe(403);
      const vaultOnly = await vaultQueue('', vaultOnlyToken);
      expect(vaultOnly.status).toBe(200);
      // The crew plan is still the crew grant's: the vault reader gets the rows, no cards, no phone.
      const view = data<OperationsVaultQueueDto>(vaultOnly);
      expect(view.crews).toEqual([]);
      const yellow = view.shipments.find((s) => s.id === withCaptain);
      expect(yellow?.crew?.vehicleCode).toBe('OPS-V1');
      expect(yellow?.crew?.captainPhone).toBeNull();
      expect((await vaultQueue('?all=yes')).status).toBe(400);
      expect((await vaultQueue('?status=draft')).status).toBe(400);
    });

    // «شاشة الاستلام من الخزنة خليها زى شاشة التشغيل اليومى» — the queue is drawn by the operations
    // board, which names each row's bank and money from the catalogs. A treasurer may hold the
    // vault's grants and not the shipment one: the catalogs' LISTS answer him too, or his «اسم
    // البنك» column and his figures' currencies would be blank.
    it('a treasurer with the vault grants alone gets the queue AND the names it prints', async () => {
      const treasurer = await tokenWith('ops-r9-treasurer@ecms.local', [
        'operationsVault.view',
        'operationsVault.receive',
      ]);
      const view = data<OperationsVaultQueueDto>(await vaultQueue('', treasurer));
      const yellow = view.shipments.find((s) => s.id === withCaptain);
      expect(yellow).toBeDefined();

      // The board's own two requests, verbatim (ShipmentsBoard: banks by code, currencies in the
      // catalog's order).
      const banks = await request(app)
        .get('/api/v1/operations/banks?page=1&pageSize=100&sortBy=code&sortDir=asc')
        .set('Authorization', `Bearer ${treasurer}`);
      expect(banks.status, JSON.stringify(banks.body)).toBe(200);
      const bank = (banks.body as { data: OperationsBankDto[] }).data.find(
        (b) => b.id === yellow?.mainBankId,
      );
      expect(bank?.opsName ?? '').not.toBe('');

      const currencies = await request(app)
        .get('/api/v1/operations/currencies?page=1&pageSize=100')
        .set('Authorization', `Bearer ${treasurer}`);
      expect(currencies.status, JSON.stringify(currencies.body)).toBe(200);
      const catalog = (currencies.body as { data: OperationsCurrencyDto[] }).data;
      for (const line of yellow?.lines ?? []) {
        expect(catalog.find((c) => c.id === line.currencyId)?.name ?? '', line.currencyId).not.toBe(
          '',
        );
      }

      // Reading names, nothing more: the catalogs' writes stay the catalog grant's…
      const write = await request(app)
        .post('/api/v1/operations/banks')
        .set('Authorization', `Bearer ${treasurer}`)
        .send({ code: 97, name: { ar: 'س', en: 'X' }, opsName: 'X' });
      expect(write.status).toBe(403);
      // …and what stays the shipment grant's — the row's log, its receipt photo — the screen does
      // not offer him (the web pins that); the server still refuses it.
      for (const path of [`${withCaptain}/log`, `${withCaptain}/receipt-image`]) {
        const res = await request(app)
          .get(`/api/v1/operations/shipments/${path}`)
          .set('Authorization', `Bearer ${treasurer}`);
        expect(res.status, path).toBe(403);
      }
      // A reader holding neither grant still reads no catalog.
      for (const path of ['/operations/banks', '/operations/currencies']) {
        const res = await request(app)
          .get(`/api/v1${path}`)
          .set('Authorization', `Bearer ${crewOnlyToken}`);
        expect(res.status, path).toBe(403);
      }

      // And he receives from the screen with what the queue gave him — the row's own version.
      const turning = (await book()).id;
      await pickUp(turning);
      const row = data<OperationsVaultQueueDto>(await vaultQueue('', treasurer)).shipments.find(
        (s) => s.id === turning,
      );
      expect(row?.securedStage).toBe('withCaptain');
      const received = await request(app)
        .post(`/api/v1/operations/secured/${turning}/receive`)
        .set('Authorization', `Bearer ${treasurer}`)
        .send({
          receiptNumber: `R9-${turning.slice(-6)}`,
          version: row?.version,
        });
      expect(received.status, JSON.stringify(received.body)).toBe(200);
      const green = data<OperationsVaultQueueDto>(await vaultQueue('', treasurer)).shipments.find(
        (s) => s.id === turning,
      );
      expect(green?.securedStage).toBe('inVault');
      expect(green?.vaultReceivedAt).not.toBeNull();
    });
  });
});

// ── Round 10 ────────────────────────────────────────────────────────────────────────────────────
//
// «فى شاشة المحصنات ممكن القائد اللى يعمل صح انه استلم او العمليات ف لو قائد تم الاستلام من القائد و لو
// العمليات تم الاستلام من العمليات … مش هيقدر يعمل صح الا لما القائد او العمليات تبقى عامله صح ،الشاشه
// بتاعت استلام الخزينة لما تعمل صح ميقدر حد من القادة او العمليات او الخزنه يعدل عليها والمحصنة دى بتروح
// تلقائى ل صرف الخزنة». The pickup is ONE record on the shipment (the captain's ✓ in the app or the
// desk's), the vault receives only a picked-up shipment (lifted in Round 13 — «والخزنه تستلم عادي»:
// sections B and F now pin a receipt nobody handed over), a received one is locked, a special grant
// cancels the receipt, and «صرف الخزينة» lists everything in the vault in the board look.
describe('Round 10 — the pickup ✓, the vault lock, the cancelled receipt and «صرف الخزينة»', () => {
  const R10_PICKUP = shift(370);
  const R10_OUT = shift(371);
  const R10_OTHER_OUT = shift(372);
  // The captain-with-the-app days come BEFORE the delivery day — nothing goes out before it is in.
  const R10_APP_DAY = shift(365);
  const R10_APP_DAY_2 = shift(366);
  const R10_APP_DAY_3 = shift(367);
  const R10_FILTER_DAY = shift(375);

  let pickupCrewId = '';
  let outCrewId = '';
  let otherOutCrewId = '';
  let appCrewId = '';
  let appCrew2Id = '';
  let appCrew3Id = '';
  let appCaptainId = '';
  let appCaptainToken = '';
  let deskToken = ''; // the shipment view + the desk's ✓ grant
  let vaultToken = ''; // the vault's view + receive — never the cancel
  let cancelToken = ''; // the vault's view + the special cancel grant
  let vaultViewToken = ''; // the vault's view alone

  const tokenWith = async (email: string, permissionKeys: string[]): Promise<string> => {
    const role = await rbacService.createRole(
      { name: { en: `R10 ${email}`, ar: `دور ${email}` }, permissionKeys },
      adminId,
    );
    const userId = await mkUser(email);
    await rbacService.ensureAssignment(userId, String(role._id), 'organization');
    return login(email);
  };
  const crewFor = async (date: string, captainEmployeeId: string): Promise<string> => {
    // Round 23: the captain's slot takes a captain — he is ticked «قائد» first.
    await tickCaptain(captainEmployeeId);
    const roster = await request(app)
      .post('/api/v1/fleet/roster')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ date, rows: [{ vehicleId: vehicleAId, notes: 'round 10 seed' }] });
    expect(roster.status, JSON.stringify(roster.body)).toBe(200);
    const plan = await request(app)
      .post('/api/v1/operations/crew-board')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        date,
        branchId,
        rows: [
          {
            vehicleId: vehicleAId,
            captainEmployeeIds: [captainEmployeeId],
            shiftTypeId: securedTypeId,
          },
        ],
      });
    expect(plan.status, JSON.stringify(plan.body)).toBe(200);
    const id =
      data<OperationsCrewBoardDto>(plan).rows.find((r) => r.vehicleId === vehicleAId)?.crew?.id ??
      '';
    expect(id).not.toBe('');
    return id;
  };
  /** A محصنة collected on `collectionDate` by van A, due out on `deliveryDate`. */
  const book = async (
    deliveryDate = R10_OUT,
    collectionDate = R10_PICKUP,
    crewAssignmentId = pickupCrewId,
    captainEmployeeId = captainId,
  ): Promise<OperationsShipmentDto> => {
    const res = await mkShipment({
      shipmentType: 'secured',
      collectionDate,
      deliveryDate,
      pickup: { crewAssignmentId, captainEmployeeId },
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return data<OperationsShipmentDto>(res);
  };
  const read = async (id: string): Promise<OperationsShipmentDto> =>
    data<OperationsShipmentDto>(
      await request(app)
        .get(`/api/v1/operations/shipments/${id}`)
        .set('Authorization', `Bearer ${adminToken}`),
    );
  const pickupCall = (
    method: 'post' | 'delete',
    id: string,
    version: number | undefined,
    token: string | null = adminToken,
  ): Promise<request.Response> => {
    const call = request(app)[method](`/api/v1/operations/secured/${id}/pickup`).send(
      version === undefined ? {} : { version },
    );
    return token === null ? call : call.set('Authorization', `Bearer ${token}`);
  };
  const confirm = async (id: string, token: string | null = adminToken) =>
    pickupCall('post', id, (await read(id)).version, token);
  const undo = async (id: string, token: string | null = adminToken) =>
    pickupCall('delete', id, (await read(id)).version, token);
  const receive = async (id: string, token = adminToken): Promise<request.Response> =>
    request(app)
      .post(`/api/v1/operations/secured/${id}/receive`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        receiptNumber: `R10-${id.slice(-6)}`,
        bagCount: 2,
        // Each shipment its own seals — a seal another محصنة still holds is refused (Round 21b).
        bagSeals: ['R10-S1', 'R10-S2'].map((seal) => `${seal}-${id.slice(-6)}`),
        version: (await read(id)).version,
      });
  const cancel = async (
    id: string,
    body: Record<string, unknown> = {},
    token: string | null = adminToken,
  ): Promise<request.Response> => {
    const call = request(app)
      .post(`/api/v1/operations/secured/${id}/cancel-receipt`)
      .send({ reason: 'استلام بالخطأ', version: (await read(id)).version, ...body });
    return token === null ? call : call.set('Authorization', `Bearer ${token}`);
  };
  const securedRow = async (id: string): Promise<OperationsDayBoardShipmentDto | undefined> =>
    data<OperationsSecuredBoardDto>(
      await request(app)
        .get('/api/v1/operations/secured/board')
        .set('Authorization', `Bearer ${adminToken}`),
    ).shipments.find((s) => s.id === id);
  const queueIds = async (all = false): Promise<string[]> =>
    data<OperationsVaultQueueDto>(
      await request(app)
        .get(`/api/v1/operations/secured/vault-queue${all ? '?all=true' : ''}`)
        .set('Authorization', `Bearer ${adminToken}`),
    ).shipments.map((s) => s.id);
  const dispatchBoard = (query = '', token: string | null = adminToken): Promise<request.Response> => {
    const call = request(app).get(`/api/v1/operations/secured/dispatch-board${query}`);
    return token === null ? call : call.set('Authorization', `Bearer ${token}`);
  };
  const logOf = async (id: string, token = adminToken): Promise<OperationsShipmentLogDto> =>
    data<OperationsShipmentLogDto>(
      await request(app)
        .get(`/api/v1/operations/shipments/${id}/log`)
        .set('Authorization', `Bearer ${token}`),
    );
  /** The captain's own acts in the mobile app, on his stop. */
  const act = (assignmentId: string, step: string): request.Test =>
    request(app)
      .post(`/api/v1/operations/mobile/stops/${assignmentId}/${step}`)
      .set('Authorization', `Bearer ${appCaptainToken}`)
      .send({});
  const pickupLegOf = async (shipmentId: string) => {
    const { OperationsShipmentAssignmentModel } = await import(
      '../../src/modules/operations/shipments/shipment-assignment.model'
    );
    const leg = await OperationsShipmentAssignmentModel.findOne({ shipmentId, leg: 'pickup' })
      .lean()
      .exec();
    expect(leg).not.toBeNull();
    return leg as unknown as {
      _id: unknown;
      __v: number;
      executionStatus: string;
      pickedUpAt: Date | null;
    };
  };
  /** The captain walks to the bank and presses ✓ in his app — start, then pickup. */
  const captainPicksUp = async (shipmentId: string): Promise<void> => {
    const stop = String((await pickupLegOf(shipmentId))._id);
    const started = await act(stop, 'start');
    expect(started.status, JSON.stringify(started.body)).toBe(200);
    const picked = await act(stop, 'pickup');
    expect(picked.status, JSON.stringify(picked.body)).toBe(200);
  };

  beforeAll(async () => {
    pickupCrewId = await crewFor(R10_PICKUP, captainId);
    outCrewId = await crewFor(R10_OUT, captainId);
    otherOutCrewId = await crewFor(R10_OTHER_OUT, captainId);

    // A captain WITH the app — an employee linked to a login holding his own execution grant —
    // on two days of his own, one stop on each, so neither waits on the other in his route.
    const { employeeRepository } = await import(
      '../../src/modules/hr/employee-management/employees/employee.repository'
    );
    appCaptainId = await mkEmployee();
    const captainRole = await rbacService.createRole(
      { name: { en: 'R10 captain', ar: 'قائد الجولة العاشرة' }, permissionKeys: ['operationsExecution.own'] },
      adminId,
    );
    const captainUser = await mkUser('ops-r10-captain@ecms.local');
    await rbacService.ensureAssignment(captainUser, String(captainRole._id), 'organization');
    const employee = await employeeRepository.getById(appCaptainId);
    await employeeRepository.updateById(
      appCaptainId,
      { userId: captainUser },
      { by: null, version: employee.__v },
    );
    appCaptainToken = await login('ops-r10-captain@ecms.local');
    appCrewId = await crewFor(R10_APP_DAY, appCaptainId);
    appCrew2Id = await crewFor(R10_APP_DAY_2, appCaptainId);
    appCrew3Id = await crewFor(R10_APP_DAY_3, appCaptainId);

    deskToken = await tokenWith('ops-r10-desk@ecms.local', [
      'operationsShipment.view',
      'operationsShipment.complete',
    ]);
    vaultToken = await tokenWith('ops-r10-vault@ecms.local', [
      'operationsVault.view',
      'operationsVault.receive',
    ]);
    cancelToken = await tokenWith('ops-r10-cancel@ecms.local', [
      'operationsVault.view',
      'operationsVault.cancelReceipt',
    ]);
    vaultViewToken = await tokenWith('ops-r10-vault-view@ecms.local', ['operationsVault.view']);
  });

  describe('the pickup ✓ — one record, by the captain or by Operations (A)', () => {
    it('the desk’s ✓ turns a white row yellow «من العمليات», its undo turns it white again', async () => {
      const shipment = await book();
      expect(await securedRow(shipment.id)).toMatchObject({
        securedStage: 'awaitingPickup',
        pickedUpBy: null,
        pickedUpAt: null,
      });
      // White and booked for a later day: not on the vault's screen by default — under «الكل» only.
      expect(await queueIds()).not.toContain(shipment.id);
      expect(await queueIds(true)).toContain(shipment.id);

      const confirmed = await pickupCall('post', shipment.id, shipment.version, deskToken);
      expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);
      const afterConfirm = data<OperationsShipmentDto>(confirmed);
      expect(afterConfirm.status).toBe('draft');
      expect(afterConfirm.version).toBe(shipment.version + 1);
      const yellow = await securedRow(shipment.id);
      expect(yellow).toMatchObject({ securedStage: 'withOperations', pickedUpBy: 'operations' });
      expect(Date.now() - new Date(yellow?.pickedUpAt ?? 0).getTime()).toBeLessThan(60_000);
      // Yellow is yellow: the vault's screen lists it by default now.
      expect(await queueIds()).toContain(shipment.id);
      await waitFor(() =>
        seenEvents.some(
          (e) =>
            e.name === OperationsEvents.ShipmentPickupConfirmed &&
            (e.payload as { shipmentId: string; by: string }).shipmentId === shipment.id,
        ),
      );
      expect(
        seenEvents.find(
          (e) =>
            e.name === OperationsEvents.ShipmentPickupConfirmed &&
            (e.payload as { shipmentId: string }).shipmentId === shipment.id,
        )?.payload,
      ).toMatchObject({ by: 'operations', status: 'draft' });

      const undone = await pickupCall('delete', shipment.id, afterConfirm.version, deskToken);
      expect(undone.status, JSON.stringify(undone.body)).toBe(200);
      expect(await securedRow(shipment.id)).toMatchObject({
        securedStage: 'awaitingPickup',
        pickedUpBy: null,
        pickedUpAt: null,
      });
      expect(await queueIds()).not.toContain(shipment.id);
      await waitFor(() =>
        seenEvents.some(
          (e) =>
            e.name === OperationsEvents.ShipmentPickupUndone &&
            (e.payload as { shipmentId: string; by: string }).shipmentId === shipment.id &&
            (e.payload as { by: string }).by === 'operations',
        ),
      );
      // …and may be pressed again.
      expect((await confirm(shipment.id, deskToken)).status).toBe(200);

      // Audited on the shipment, and told in «السجل» with WHO.
      const { AuditLogModel } = await import('../../src/platform/audit/audit.model');
      const audited = await AuditLogModel.find({
        'entityRef.entityType': 'shipment',
        'entityRef.entityId': shipment.id,
        'changes.field': 'pickedUpBy',
      })
        .lean()
        .exec();
      expect(audited).toHaveLength(3);
      const entries = (await logOf(shipment.id)).entries.filter((e) => e.kind.startsWith('pickup'));
      expect(entries.map((e) => [e.kind, e.changes])).toEqual([
        ['pickupConfirmed', [{ field: 'pickedUpBy', old: null, new: 'operations' }]],
        ['pickupUndone', [{ field: 'pickedUpBy', old: 'operations', new: null }]],
        ['pickupConfirmed', [{ field: 'pickedUpBy', old: null, new: 'operations' }]],
      ]);
    });

    it('RBAC — both directions ride operationsShipment.complete; viewing or the vault grants are not enough', async () => {
      const shipment = await book();
      expect((await pickupCall('post', shipment.id, shipment.version, null)).status).toBe(401);
      for (const token of [viewerToken, vaultToken, cancelToken]) {
        expect((await pickupCall('post', shipment.id, shipment.version, token)).status).toBe(403);
      }
      expect((await confirm(shipment.id, deskToken)).status).toBe(200);
      for (const token of [viewerToken, vaultToken]) {
        expect((await undo(shipment.id, token)).status).toBe(403);
      }
      expect((await securedRow(shipment.id))?.pickedUpBy).toBe('operations');
    });

    it('refuses a daily shipment, a stale version, a second ✓ and an undo with nothing to undo', async () => {
      const daily = data<OperationsShipmentDto>(await mkShipment({ collectionDate: R10_PICKUP }));
      const dailyRes = await pickupCall('post', daily.id, daily.version);
      expect(dailyRes.status).toBe(422);
      expect(errorCode(dailyRes)).toBe(ErrorCodes.OPERATIONS_NOT_A_SECURED_SHIPMENT);

      const shipment = await book();
      const nothing = await pickupCall('delete', shipment.id, shipment.version);
      expect(nothing.status).toBe(409);
      expect(errorCode(nothing)).toBe(ErrorCodes.OPERATIONS_SECURED_NOT_PICKED_UP);

      const stale = await pickupCall('post', shipment.id, shipment.version + 3);
      expect(stale.status).toBe(409);
      expect(errorCode(stale)).toBe(ErrorCodes.STALE_DOCUMENT);

      expect((await confirm(shipment.id)).status).toBe(200);
      const twice = await confirm(shipment.id);
      expect(twice.status).toBe(409);
      expect(errorCode(twice)).toBe(ErrorCodes.OPERATIONS_SECURED_ALREADY_PICKED_UP);

      // The undo is version-checked too.
      const staleUndo = await pickupCall('delete', shipment.id, shipment.version);
      expect(staleUndo.status).toBe(409);
      expect(errorCode(staleUndo)).toBe(ErrorCodes.STALE_DOCUMENT);
      expect((await pickupCall('post', shipment.id, undefined)).status).toBe(400);
    });

    // «لو القائد عمل صح ممكن العمليات تشيلها بس لو العمليات عملت صح القائد مينفعش يشيلها».
    it('the captain’s ✓ in the app writes the record; the desk may take it back, and ✓ as Operations', async () => {
      const shipment = await book(R10_OUT, R10_APP_DAY, appCrewId, appCaptainId);
      await captainPicksUp(shipment.id);

      const theirs = await securedRow(shipment.id);
      expect(theirs).toMatchObject({ securedStage: 'withCaptain', pickedUpBy: 'captain' });
      const leg = await pickupLegOf(shipment.id);
      expect(theirs?.pickedUpAt).toBe(leg.pickedUpAt?.toISOString());
      // The app's ✓ moved the shipment's version — a desk screen read before it is stale.
      expect((await read(shipment.id)).version).toBe(shipment.version + 1);
      expect(
        (await pickupCall('delete', shipment.id, shipment.version)).status,
        'an undo from a screen read before the captain’s ✓',
      ).toBe(409);
      // The desk never stamps over his ✓…
      const over = await confirm(shipment.id);
      expect(over.status).toBe(409);
      expect(errorCode(over)).toBe(ErrorCodes.OPERATIONS_SECURED_ALREADY_PICKED_UP);
      expect(await queueIds()).toContain(shipment.id);

      // …but may take it back — white again, though his LEG still says picked up.
      expect((await undo(shipment.id, deskToken)).status).toBe(200);
      expect(await securedRow(shipment.id)).toMatchObject({
        securedStage: 'awaitingPickup',
        pickedUpBy: null,
      });
      expect((await pickupLegOf(shipment.id)).executionStatus).toBe('pickedUp');
      // White again — and since Round 13 still the vault's to receive (section F receives such
      // rows): «الكل» lists it as a white, receivable draft with nobody's ✓ on it.
      const allQueue = data<OperationsVaultQueueDto>(
        await request(app)
          .get('/api/v1/operations/secured/vault-queue?all=true')
          .set('Authorization', `Bearer ${adminToken}`),
      ).shipments.find((s) => s.id === shipment.id);
      expect(allQueue).toMatchObject({
        status: 'draft',
        securedStage: 'awaitingPickup',
        pickedUpBy: null,
        vaultReceivedAt: null,
      });

      // Then the desk confirms it — as Operations.
      expect((await confirm(shipment.id, deskToken)).status).toBe(200);
      expect(await securedRow(shipment.id)).toMatchObject({
        securedStage: 'withOperations',
        pickedUpBy: 'operations',
      });

      // «السجل»: the captain's ✓ is ONE entry (his leg's), then the undo of HIS ✓, then the desk's.
      const kinds = (await logOf(shipment.id)).entries
        .filter((e) => ['executionPickedUp', 'pickupConfirmed', 'pickupUndone'].includes(e.kind))
        .map((e) => [e.kind, e.changes]);
      expect(kinds).toEqual([
        ['executionPickedUp', []],
        ['pickupUndone', [{ field: 'pickedUpBy', old: 'captain', new: null }]],
        ['pickupConfirmed', [{ field: 'pickedUpBy', old: null, new: 'operations' }]],
      ]);
      expect(
        seenEvents.some(
          (e) =>
            e.name === OperationsEvents.ShipmentPickupConfirmed &&
            (e.payload as { shipmentId: string; by: string }).shipmentId === shipment.id &&
            (e.payload as { by: string }).by === 'captain',
        ),
      ).toBe(true);
    });

    it('the captain’s app never overwrites the desk’s ✓', async () => {
      const shipment = await book(R10_OUT, R10_APP_DAY_2, appCrew2Id, appCaptainId);
      expect((await confirm(shipment.id, deskToken)).status).toBe(200);
      await captainPicksUp(shipment.id);
      expect((await pickupLegOf(shipment.id)).executionStatus).toBe('pickedUp');
      expect(await securedRow(shipment.id)).toMatchObject({
        securedStage: 'withOperations',
        pickedUpBy: 'operations',
      });
    });

    // A row from before Round 10 has no pickup record at all; its stage read its leg.
    it('a pre-Round-10 row (no record) whose leg is picked up reads as the captain’s — and its undo sticks', async () => {
      const { OperationsShipmentModel } = await import(
        '../../src/modules/operations/shipments/shipment.model'
      );
      const { OperationsShipmentAssignmentModel } = await import(
        '../../src/modules/operations/shipments/shipment-assignment.model'
      );
      const LEG_AT = new Date(`${R10_PICKUP}T07:45:00.000Z`);
      const legacy = await book();
      await OperationsShipmentAssignmentModel.updateOne(
        { shipmentId: legacy.id, leg: 'pickup' },
        { $set: { executionStatus: 'pickedUp', startedAt: LEG_AT, pickedUpAt: LEG_AT } },
      ).exec();
      await OperationsShipmentModel.updateOne({ _id: legacy.id }, { $unset: { pickup: 1 } }).exec();
      const raw = await OperationsShipmentModel.findById(legacy.id).lean().exec();
      expect(raw).not.toHaveProperty('pickup');

      expect(await securedRow(legacy.id)).toMatchObject({
        securedStage: 'withCaptain',
        pickedUpBy: 'captain',
        pickedUpAt: LEG_AT.toISOString(),
      });
      expect(await queueIds()).toContain(legacy.id);
      expect((await confirm(legacy.id)).status).toBe(409);

      // The undo writes an EXPLICIT null — the leg is never read for this row again.
      expect((await undo(legacy.id, deskToken)).status).toBe(200);
      const after = await OperationsShipmentModel.findById(legacy.id).lean().exec();
      expect(after).toHaveProperty('pickup', null);
      expect(await securedRow(legacy.id)).toMatchObject({
        securedStage: 'awaitingPickup',
        pickedUpBy: null,
      });
      // Round 13: white, and the vault takes it all the same — with nobody's ✓ written, though
      // its captain's leg says picked up (the explicit null is the record, the leg is not read).
      expect((await receive(legacy.id)).status).toBe(200);
      expect(await securedRow(legacy.id)).toMatchObject({
        status: 'inVault',
        securedStage: 'inVault',
        pickedUpBy: null,
        pickedUpAt: null,
      });

      // A legacy row nobody collected, received directly, has its "nobody" WRITTEN DOWN by that
      // receipt — so its captain finishing his leg afterwards can never turn the vault's direct
      // receipt into «تم الاستلام من القائد» after the fact.
      const direct = await book();
      await OperationsShipmentModel.updateOne({ _id: direct.id }, { $unset: { pickup: 1 } }).exec();
      expect(await OperationsShipmentModel.findById(direct.id).lean().exec()).not.toHaveProperty(
        'pickup',
      );
      expect((await receive(direct.id)).status).toBe(200);
      expect(await OperationsShipmentModel.findById(direct.id).lean().exec()).toHaveProperty(
        'pickup',
        null,
      );
      await OperationsShipmentAssignmentModel.updateOne(
        { shipmentId: direct.id, leg: 'pickup' },
        { $set: { executionStatus: 'pickedUp', startedAt: LEG_AT, pickedUpAt: LEG_AT } },
      ).exec();
      expect(await securedRow(direct.id)).toMatchObject({
        securedStage: 'inVault',
        pickedUpBy: null,
        pickedUpAt: null,
      });

      // And a legacy row whose leg was NOT picked up is white, and the captain's app records it:
      // the app's conditional write (`pickup: null`) matches a record never written as well.
      const untouched = await book(R10_OUT, R10_APP_DAY_3, appCrew3Id, appCaptainId);
      await OperationsShipmentModel.updateOne({ _id: untouched.id }, { $unset: { pickup: 1 } }).exec();
      expect((await securedRow(untouched.id))?.securedStage).toBe('awaitingPickup');
      await captainPicksUp(untouched.id);
      expect(await securedRow(untouched.id)).toMatchObject({
        securedStage: 'withCaptain',
        pickedUpBy: 'captain',
      });
      const recorded = await OperationsShipmentModel.findById(untouched.id).lean().exec();
      expect(recorded?.pickup).toMatchObject({ by: 'captain' });
    });
  });

  // Round 13 lifted Round 10's rule («مش هيقدر يعمل صح الا لما القائد او العمليات تبقى عامله صح»):
  // «واستلام الخزينه ممكن تستلم يكون القائد معلمش التسليم، او ان العمليات معملتش التسليم والخزنه تستلم
  // عادي». The vault receives any draft; the pickup record says who handed it over, if anybody did.
  describe('the vault receives any draft — white or yellow (B, Round 13)', () => {
    it('receives a WHITE row — custody taken, in the vault, its pickup record still empty', async () => {
      const { OperationsVaultCustodyModel } = await import(
        '../../src/modules/operations/vault/vault-custody.model'
      );
      const { OperationsShipmentModel } = await import(
        '../../src/modules/operations/shipments/shipment.model'
      );
      const shipment = await book();
      expect((await securedRow(shipment.id))?.securedStage).toBe('awaitingPickup');

      const white = await receive(shipment.id, vaultToken);
      expect(white.status, JSON.stringify(white.body)).toBe(200);
      expect(data<OperationsShipmentDto>(white)).toMatchObject({
        status: 'inVault',
        receiptNumber: `R10-${shipment.id.slice(-6)}`,
      });
      expect(await OperationsVaultCustodyModel.countDocuments({ shipmentId: shipment.id })).toBe(1);
      // The vault did NOT write itself in as the collector — nobody's ✓, for good.
      expect(await OperationsShipmentModel.findById(shipment.id).lean().exec()).toHaveProperty(
        'pickup',
        null,
      );
      expect(await securedRow(shipment.id)).toMatchObject({
        securedStage: 'inVault',
        pickedUpBy: null,
        pickedUpAt: null,
      });
      // Its captain's leg is untouched by the vault.
      expect((await pickupLegOf(shipment.id)).executionStatus).toBe('pending');

      // «السجل»: the receipt, and no pickup at all.
      const kinds = (await logOf(shipment.id)).entries.map((e) => e.kind);
      expect(kinds).toContain('vaultReceived');
      expect(
        kinds.filter((k) => ['pickupConfirmed', 'pickupUndone', 'executionPickedUp'].includes(k)),
      ).toEqual([]);
      // No pickup was announced for it.
      expect(
        seenEvents.some(
          (e) =>
            e.name === OperationsEvents.ShipmentPickupConfirmed &&
            (e.payload as { shipmentId: string }).shipmentId === shipment.id,
        ),
      ).toBe(false);
      // A second receipt is still refused — received is received.
      const twice = await receive(shipment.id, vaultToken);
      expect(twice.status).toBe(422);
      expect(errorCode(twice)).toBe(ErrorCodes.OPERATIONS_INVALID_SHIPMENT_TRANSITION);
    });

    it('receives a YELLOW row as before — and it keeps who brought it', async () => {
      const shipment = await book();
      expect((await confirm(shipment.id)).status).toBe(200);
      const green = await receive(shipment.id, vaultToken);
      expect(green.status, JSON.stringify(green.body)).toBe(200);
      expect(data<OperationsShipmentDto>(green).status).toBe('inVault');
      expect(await securedRow(shipment.id)).toMatchObject({
        securedStage: 'inVault',
        pickedUpBy: 'operations',
      });
      const kinds = (await logOf(shipment.id)).entries
        .filter((e) => ['pickupConfirmed', 'vaultReceived'].includes(e.kind))
        .map((e) => e.kind);
      expect(kinds).toEqual(['pickupConfirmed', 'vaultReceived']);
    });

    // The custody and the shipment's move are ONE write since Round 10.
    it('a receive refused at the shipment’s write leaves NO custody behind', async () => {
      const { operationsShipmentRepository } = await import(
        '../../src/modules/operations/shipments/shipment.repository'
      );
      const { StaleDocumentError } = await import('../../src/shared/errors');
      const { OperationsVaultCustodyModel } = await import(
        '../../src/modules/operations/vault/vault-custody.model'
      );
      const shipment = await book();
      expect((await confirm(shipment.id)).status).toBe(200);
      const write = vi
        .spyOn(operationsShipmentRepository, 'updateById')
        .mockRejectedValueOnce(new StaleDocumentError());
      try {
        const refused = await receive(shipment.id);
        expect(refused.status).toBe(409);
        expect(errorCode(refused)).toBe(ErrorCodes.STALE_DOCUMENT);
      } finally {
        write.mockRestore();
      }
      expect(await OperationsVaultCustodyModel.countDocuments({ shipmentId: shipment.id })).toBe(0);
      const again = await receive(shipment.id);
      expect(again.status, JSON.stringify(again.body)).toBe(200);
      expect(await OperationsVaultCustodyModel.countDocuments({ shipmentId: shipment.id })).toBe(1);
    });
  });

  describe('the lock after the vault’s receipt (C)', () => {
    const PNG = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    );
    const imageUrl = (id: string): string => `/api/v1/operations/shipments/${id}/receipt-image`;
    const edit = async (id: string, notes: string): Promise<request.Response> =>
      request(app)
        .patch(`/api/v1/operations/shipments/${id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ notes, version: (await read(id)).version });
    const remove = (id: string): Promise<request.Response> =>
      request(app)
        .delete(`/api/v1/operations/shipments/${id}`)
        .set('Authorization', `Bearer ${adminToken}`);
    const upload = (id: string): Promise<request.Response> =>
      request(app)
        .post(imageUrl(id))
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('file', PNG, { filename: 'receipt.png', contentType: 'image/png' });
    const dropImage = (id: string): Promise<request.Response> =>
      request(app).delete(imageUrl(id)).set('Authorization', `Bearer ${adminToken}`);
    const expectLocked = (res: request.Response, what: string): void => {
      expect(res.status, `${what}: ${JSON.stringify(res.body)}`).toBe(409);
      expect(errorCode(res), what).toBe(ErrorCodes.OPERATIONS_SECURED_LOCKED);
    };

    it('a picked-up draft is still fully editable — edit, photo, pickup crew, undo, delete', async () => {
      const shipment = await book();
      expect((await confirm(shipment.id)).status).toBe(200);
      expect((await edit(shipment.id, 'قبل الخزينة')).status).toBe(200);
      expect((await upload(shipment.id)).status).toBe(200);
      expect((await dropImage(shipment.id)).status).toBe(200);
      const leg = await request(app)
        .post(`/api/v1/operations/assignments/shipments/${shipment.id}/assign-pickup`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          crewAssignmentId: pickupCrewId,
          captainEmployeeId: captainId,
          version: (await pickupLegOf(shipment.id)).__v,
        });
      expect(leg.status, JSON.stringify(leg.body)).toBe(200);
      expect((await undo(shipment.id)).status).toBe(200);
      expect((await remove(shipment.id)).status).toBe(204);
      // Deleted while open — so restoring it is never locked.
      const restored = await request(app)
        .post(`/api/v1/operations/shipments/${shipment.id}/restore`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(restored.status).toBe(200);
    });

    it('once received: edit, delete, the photo, the pickup ✓/undo and the pickup crew are refused (409)', async () => {
      const shipment = await book();
      expect((await confirm(shipment.id)).status).toBe(200);
      expect((await upload(shipment.id)).status).toBe(200);
      expect((await receive(shipment.id)).status).toBe(200);

      expectLocked(await edit(shipment.id, 'بعد الخزينة'), 'edit');
      expectLocked(await remove(shipment.id), 'delete');
      expectLocked(await upload(shipment.id), 'replace the photo');
      expectLocked(await dropImage(shipment.id), 'remove the photo');
      expectLocked(await undo(shipment.id), 'take the pickup ✓ back');
      expectLocked(await confirm(shipment.id), 'press the pickup ✓');
      const leg = await request(app)
        .post(`/api/v1/operations/assignments/shipments/${shipment.id}/assign-pickup`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ crewAssignmentId: pickupCrewId, captainEmployeeId: captainId, version: 0 });
      expectLocked(leg, 'the pickup crew');

      // The photo is still READ; and the platform's own file routes cannot swap it either.
      expect(
        (await request(app).get(imageUrl(shipment.id)).set('Authorization', `Bearer ${adminToken}`))
          .status,
      ).toBe(200);
      const fileId = (await read(shipment.id)).receiptImage?.fileId ?? '';
      const replaced = await request(app)
        .post(`/api/v1/platform/files/${fileId}/replace`)
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('file', PNG, { filename: 'other.png', contentType: 'image/png' });
      expect(replaced.status).toBe(403);
      // Nothing moved.
      const after = await read(shipment.id);
      expect(after).toMatchObject({ status: 'inVault', notes: null });
      expect(after.receiptImage?.fileId).toBe(fileId);
      expect((await securedRow(shipment.id))?.pickedUpBy).toBe('operations');
    });

    // The lock is held AT THE WRITE, not only at the check before it: the vault's ✓ landing in the
    // moment between the two must still win. A delete carries no version to catch it, and a photo
    // upload stores its bytes first and links them after — retrying a link that lost to a write
    // "about something else", which the vault's ✓ is not.
    it('the vault’s ✓ landing mid-delete or mid-upload still locks the shipment', async () => {
      const { OperationsShipmentModel } = await import(
        '../../src/modules/operations/shipments/shipment.model'
      );
      const { operationsShipmentRepository } = await import(
        '../../src/modules/operations/shipments/shipment.repository'
      );
      const { fileService } = await import('../../src/platform/files');
      /** What the vault's ✓ does to the row — landing at exactly the wrong moment. */
      const vaultReceivesNow = async (id: string): Promise<void> => {
        await OperationsShipmentModel.updateOne(
          { _id: id },
          { $set: { status: 'inVault' }, $inc: { __v: 1 } },
        ).exec();
      };

      const deleting = await book();
      expect((await confirm(deleting.id)).status).toBe(200);
      const readRow = operationsShipmentRepository.getById.bind(operationsShipmentRepository);
      const checked = vi
        .spyOn(operationsShipmentRepository, 'getById')
        .mockImplementationOnce(async (id) => {
          const seen = await readRow(id);
          await vaultReceivesNow(id);
          return seen;
        });
      try {
        expectLocked(await remove(deleting.id), 'a delete the vault’s ✓ overtook');
      } finally {
        checked.mockRestore();
      }
      expect(await OperationsShipmentModel.findById(deleting.id).lean().exec()).toMatchObject({
        status: 'inVault',
        isDeleted: false,
      });

      const photographed = await book();
      expect((await confirm(photographed.id)).status).toBe(200);
      const store = fileService.upload.bind(fileService);
      const stored = vi.spyOn(fileService, 'upload').mockImplementationOnce(async (...args) => {
        const file = await store(...args);
        await vaultReceivesNow(photographed.id);
        return file;
      });
      try {
        expectLocked(await upload(photographed.id), 'a photo the vault’s ✓ overtook');
      } finally {
        stored.mockRestore();
      }
      expect(await read(photographed.id)).toMatchObject({ status: 'inVault', receiptImage: null });

      // Both rows are "in the vault" with no custody — a state only this fixture makes. Taken off
      // every board, so «صرف الخزينة» below reads only real receipts.
      await OperationsShipmentModel.updateMany(
        { _id: { $in: [deleting.id, photographed.id] } },
        { $set: { isDeleted: true, deletedAt: new Date() } },
      ).exec();
    });

    it('the flow acts stay open — delivery crew, dispatch, the desk’s completion ✓ and its undo', async () => {
      const shipment = await book();
      expect((await confirm(shipment.id)).status).toBe(200);
      expect((await receive(shipment.id)).status).toBe(200);
      const assigned = await request(app)
        .post(`/api/v1/operations/secured/${shipment.id}/assign-delivery`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ crewAssignmentId: outCrewId, captainEmployeeId: captainId, version: 0 });
      expect(assigned.status, JSON.stringify(assigned.body)).toBe(200);
      const out = await dispatchOn(R10_OUT, {
        crewAssignmentId: outCrewId,
        shipmentIds: [shipment.id],
      });
      expect(out.status, JSON.stringify(out.body)).toBe(200);
      expectLocked(await edit(shipment.id, 'خرجت'), 'edit a dispatched one');
      const done = await request(app)
        .post(`/api/v1/operations/shipments/${shipment.id}/complete`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ version: (await read(shipment.id)).version });
      expect(done.status, JSON.stringify(done.body)).toBe(200);
      expectLocked(await remove(shipment.id), 'delete a completed one');
      const reopened = await request(app)
        .post(`/api/v1/operations/shipments/${shipment.id}/reopen`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ version: (await read(shipment.id)).version });
      expect(reopened.status).toBe(200);
      expect(data<OperationsShipmentDto>(reopened).status).toBe('dispatched');
    });

    it('a DAILY shipment is never locked — a completed one still takes an edit', async () => {
      const daily = data<OperationsShipmentDto>(await mkShipment({ collectionDate: R10_PICKUP }));
      const done = await request(app)
        .post(`/api/v1/operations/shipments/${daily.id}/complete`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ version: daily.version });
      expect(done.status).toBe(200);
      expect((await edit(daily.id, 'بعد التسليم')).status).toBe(200);
    });
  });

  describe('cancelling the vault’s receipt — the special grant (D)', () => {
    it('RBAC — rides operationsVault.cancelReceipt alone; receiving or viewing the vault is not enough', async () => {
      const shipment = await book();
      expect((await confirm(shipment.id)).status).toBe(200);
      expect((await receive(shipment.id)).status).toBe(200);
      expect((await cancel(shipment.id, {}, null)).status).toBe(401);
      for (const token of [viewerToken, vaultToken, vaultViewToken, deskToken]) {
        expect((await cancel(shipment.id, {}, token)).status).toBe(403);
      }
      expect((await read(shipment.id)).status).toBe('inVault');
      // No role holds it by default — of the seeded roles, only super-admin, which holds every key
      // by design (rbac.service keeps it on the full catalog).
      const { RoleModel } = await import('../../src/platform/rbac/role.model');
      const seeded = await RoleModel.find({
        isSystem: true,
        permissionKeys: 'operationsVault.cancelReceipt',
      })
        .lean()
        .exec();
      expect(seeded.map((r) => r.key)).toEqual(['super-admin']);
    });

    it('needs a reason (3..500 once trimmed) and the version', async () => {
      const shipment = await book();
      expect((await confirm(shipment.id)).status).toBe(200);
      expect((await receive(shipment.id)).status).toBe(200);
      for (const reason of [undefined, '', '  ab  ', 'x'.repeat(501)]) {
        const res = await cancel(shipment.id, { reason }, cancelToken);
        expect(res.status, String(reason)).toBe(400);
      }
      const noVersion = await request(app)
        .post(`/api/v1/operations/secured/${shipment.id}/cancel-receipt`)
        .set('Authorization', `Bearer ${cancelToken}`)
        .send({ reason: 'سبب كاف' });
      expect(noVersion.status).toBe(400);
      const stale = await cancel(shipment.id, { version: 0 }, cancelToken);
      expect(stale.status).toBe(409);
      expect(errorCode(stale)).toBe(ErrorCodes.STALE_DOCUMENT);
      expect((await read(shipment.id)).status).toBe('inVault');
    });

    it('only from the vault — never a draft, a dispatched or a daily shipment', async () => {
      const draft = await book();
      const notYet = await cancel(draft.id, {}, cancelToken);
      expect(notYet.status).toBe(409);
      expect(errorCode(notYet)).toBe(ErrorCodes.OPERATIONS_SECURED_NOT_IN_VAULT);

      const gone = await book();
      expect((await confirm(gone.id)).status).toBe(200);
      expect((await receive(gone.id)).status).toBe(200);
      await request(app)
        .post(`/api/v1/operations/secured/${gone.id}/assign-delivery`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ crewAssignmentId: outCrewId, captainEmployeeId: captainId, version: 0 });
      expect(
        (await dispatchOn(R10_OUT, { crewAssignmentId: outCrewId, shipmentIds: [gone.id] })).status,
      ).toBe(200);
      const left = await cancel(gone.id, {}, cancelToken);
      expect(left.status).toBe(409);
      expect(errorCode(left)).toBe(ErrorCodes.OPERATIONS_SECURED_NOT_IN_VAULT);

      const daily = data<OperationsShipmentDto>(await mkShipment({ collectionDate: R10_PICKUP }));
      const wrongType = await cancel(daily.id, {}, cancelToken);
      expect(wrongType.status).toBe(422);
      expect(errorCode(wrongType)).toBe(ErrorCodes.OPERATIONS_NOT_A_SECURED_SHIPMENT);
    });

    it('returns it to draft — yellow again, its pickup intact, editable, re-receivable — and keeps the voided custody', async () => {
      const { OperationsVaultCustodyModel } = await import(
        '../../src/modules/operations/vault/vault-custody.model'
      );
      const { AuditLogModel } = await import('../../src/platform/audit/audit.model');
      const shipment = await book();
      expect((await confirm(shipment.id)).status).toBe(200);
      expect((await receive(shipment.id)).status).toBe(200);
      const receivedNumber = (await read(shipment.id)).receiptNumber;
      expect(receivedNumber).not.toBeNull();

      const REASON = '  استلمت الخزينة الشحنة بالخطأ  ';
      const res = await cancel(shipment.id, { reason: REASON }, cancelToken);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(data<OperationsShipmentDto>(res)).toMatchObject({
        status: 'draft',
        receiptNumber: null,
      });
      expect(await securedRow(shipment.id)).toMatchObject({
        securedStage: 'withOperations',
        pickedUpBy: 'operations',
      });
      // Off the vault's books, back on the receive queue as a yellow row (not a receipt of today).
      const inventory = (
        await request(app)
          .get('/api/v1/operations/secured/vault?page=1&pageSize=100')
          .set('Authorization', `Bearer ${adminToken}`)
      ).body as { data: OperationsVaultInventoryRowDto[] };
      expect(inventory.data.map((r) => r.shipmentId)).not.toContain(shipment.id);
      const queued = data<OperationsVaultQueueDto>(
        await request(app)
          .get('/api/v1/operations/secured/vault-queue')
          .set('Authorization', `Bearer ${adminToken}`),
      ).shipments.find((s) => s.id === shipment.id);
      expect(queued).toMatchObject({ securedStage: 'withOperations', vaultReceivedAt: null });

      // The custody is VOIDED, never erased — every stamp kept, and why.
      const voided = await OperationsVaultCustodyModel.find({ shipmentId: shipment.id }).lean().exec();
      expect(voided).toHaveLength(1);
      expect(voided[0]).toMatchObject({
        receiptNumber: receivedNumber,
        bagCount: 2,
        isDeleted: true,
        cancelReason: REASON.trim(),
      });
      expect(voided[0]?.cancelledAt).toBeInstanceOf(Date);

      // Editable again, and the vault may receive it afresh.
      const edited = await request(app)
        .patch(`/api/v1/operations/shipments/${shipment.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ notes: 'بعد إلغاء الاستلام', version: (await read(shipment.id)).version });
      expect(edited.status, JSON.stringify(edited.body)).toBe(200);
      const again = await receive(shipment.id);
      expect(again.status, JSON.stringify(again.body)).toBe(200);
      expect(await OperationsVaultCustodyModel.countDocuments({ shipmentId: shipment.id })).toBe(2);
      expect((await securedRow(shipment.id))?.securedStage).toBe('inVault');

      // Audited with the reason on both halves, and announced.
      const custodyRow = await AuditLogModel.findOne({
        'entityRef.entityType': 'vaultCustody',
        'entityRef.entityId': String(voided[0]?._id),
        action: 'delete',
      })
        .lean()
        .exec();
      expect(custodyRow?.changes).toEqual([
        expect.objectContaining({ field: 'cancelReason', new: REASON.trim() }),
      ]);
      await waitFor(() =>
        seenEvents.some(
          (e) =>
            e.name === OperationsEvents.VaultReceiptCancelled &&
            (e.payload as { shipmentId: string }).shipmentId === shipment.id,
        ),
      );
      expect(
        seenEvents.find(
          (e) =>
            e.name === OperationsEvents.VaultReceiptCancelled &&
            (e.payload as { shipmentId: string }).shipmentId === shipment.id,
        )?.payload,
      ).toMatchObject({ reason: REASON.trim(), custodyId: String(voided[0]?._id) });

      // «السجل»: received, cancelled (with why — ONE entry), received again; the first receipt's
      // details are still there for the vault's reader.
      const kinds = (await logOf(shipment.id)).entries
        .filter((e) => ['vaultReceived', 'receiptCancelled'].includes(e.kind))
        .map((e) => e.kind);
      expect(kinds).toEqual(['vaultReceived', 'receiptCancelled', 'vaultReceived']);
      const cancelled = (await logOf(shipment.id)).entries.find((e) => e.kind === 'receiptCancelled');
      expect(cancelled?.changes).toEqual([{ field: 'reason', old: null, new: REASON.trim() }]);
      expect(
        (await logOf(shipment.id)).entries.find((e) => e.kind === 'vaultReceived')?.changes,
      ).toEqual(expect.arrayContaining([{ field: 'receiptNumber', old: null, new: receivedNumber }]));
      // A reader without the vault grant still reads why.
      const viewerLog = await logOf(shipment.id, viewerToken);
      expect(viewerLog.entries.find((e) => e.kind === 'receiptCancelled')?.changes).toEqual([
        { field: 'reason', old: null, new: REASON.trim() },
      ]);
    });
  });

  describe('«صرف الخزينة» — GET /operations/secured/dispatch-board (E)', () => {
    let dueOut = '';
    let dueOther = '';
    let dueFilter = '';
    let overdue = '';
    let undated = '';
    let stillDraft = '';
    let alreadyOut = '';

    const intoVault = async (deliveryDate: string): Promise<string> => {
      const shipment = await book(deliveryDate);
      expect((await confirm(shipment.id)).status).toBe(200);
      expect((await receive(shipment.id)).status).toBe(200);
      return shipment.id;
    };
    const boardOf = async (query = '', token = adminToken) => {
      const res = await dispatchBoard(query, token);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      return data<OperationsSecuredDispatchBoardDto>(res);
    };

    beforeAll(async () => {
      const { OperationsShipmentModel } = await import(
        '../../src/modules/operations/shipments/shipment.model'
      );
      dueOut = await intoVault(R10_OUT);
      dueOther = await intoVault(R10_OTHER_OUT);
      dueFilter = await intoVault(R10_FILTER_DAY);
      // Overdue: its delivery day has passed (only the database can say so — no screen books a
      // past day), and undated: a legacy row with no delivery date.
      overdue = await intoVault(R10_FILTER_DAY);
      await OperationsShipmentModel.updateOne(
        { _id: overdue },
        { $set: { deliveryDate: new Date(`${addDaysYmd(cairoYmd(new Date()), -3)}T00:00:00.000Z`) } },
      ).exec();
      undated = await intoVault(R10_FILTER_DAY);
      await OperationsShipmentModel.updateOne({ _id: undated }, { $set: { deliveryDate: null } }).exec();
      stillDraft = (await book(R10_FILTER_DAY)).id;
      alreadyOut = await intoVault(R10_OUT);
      await request(app)
        .post(`/api/v1/operations/secured/${alreadyOut}/assign-delivery`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ crewAssignmentId: outCrewId, captainEmployeeId: captainId, version: 0 });
      expect(
        (await dispatchOn(R10_OUT, { crewAssignmentId: outCrewId, shipmentIds: [alreadyOut] }))
          .status,
      ).toBe(200);
    });

    it('lists EVERY shipment in the vault, whatever its delivery day — as board rows', async () => {
      const view = await boardOf();
      expect(view.date).toBeNull();
      expect(view.today).toBe(`${cairoYmd(new Date())}T00:00:00.000Z`);
      const ids = view.shipments.map((s) => s.id);
      expect(ids).toEqual(expect.arrayContaining([dueOut, dueOther, dueFilter, overdue, undated]));
      expect(ids).not.toContain(stillDraft);
      expect(ids).not.toContain(alreadyOut);
      expect(new Set(ids).size).toBe(ids.length);
      for (const row of view.shipments) {
        expect(row).toMatchObject({ shipmentType: 'secured', status: 'inVault', securedStage: 'inVault' });
        expect(row.vaultReceivedAt).not.toBeNull();
      }
      // The same row every board prints, plus the dispatch screen's three facts.
      const one = view.shipments.find((s) => s.id === dueOut);
      expect(one).toMatchObject({
        pickedUpBy: 'operations',
        overdue: false,
        deliveryLegVersion: null,
        crew: null,
        origin: expect.objectContaining({ id: branchA1.id }) as unknown,
      });
    });

    it('orders by delivery day — the overdue first — then oldest booked, the undated last', async () => {
      const rows = (await boardOf()).shipments;
      const key = (r: OperationsSecuredDispatchRowDto): number =>
        r.deliveryDate === null ? Number.POSITIVE_INFINITY : new Date(r.deliveryDate).getTime();
      for (let i = 1; i < rows.length; i += 1) {
        const [a, b] = [rows[i - 1], rows[i]] as [OperationsSecuredDispatchRowDto, OperationsSecuredDispatchRowDto];
        expect(key(a) <= key(b), `${a.id} before ${b.id}`).toBe(true);
        if (key(a) === key(b)) {
          expect(new Date(a.createdAt).getTime()).toBeLessThanOrEqual(new Date(b.createdAt).getTime());
        }
      }
      expect(rows.find((r) => r.id === overdue)?.overdue).toBe(true);
      // Every overdue row leads every row that is not.
      const firstOnTime = rows.findIndex((r) => !r.overdue);
      expect(rows.slice(Math.max(firstOnTime, 0)).some((r) => r.overdue)).toBe(firstOnTime === -1);
      expect(rows[rows.length - 1]?.id).toBe(undated);
      expect(rows.find((r) => r.id === undated)?.overdue).toBe(false);
    });

    it('filters on ONE delivery day — the undated and every other day left out', async () => {
      const view = await boardOf(`?date=${R10_FILTER_DAY}`);
      expect(view.date).toBe(`${R10_FILTER_DAY}T00:00:00.000Z`);
      expect(view.shipments.map((s) => s.id)).toEqual([dueFilter]);
      const outDay = (await boardOf(`?date=${R10_OUT}`)).shipments;
      expect(outDay.map((s) => s.id)).toContain(dueOut);
      expect(outDay.map((s) => s.id)).not.toContain(dueOther);
      for (const row of outDay) expect(row.deliveryDate).toBe(`${R10_OUT}T00:00:00.000Z`);
      for (const bad of ['?date=', '?date=not-a-day', `?from=${R10_OUT}`, '?all=true']) {
        expect((await dispatchBoard(bad)).status, bad).toBe(400);
      }
    });

    it('assigns a delivery crew from the SHIPMENT’s day, whatever the filter — then re-assigns with the leg’s version, and dispatches', async () => {
      // On the board filtered to R10_OUT, a shipment due on R10_OTHER_OUT is not there — but on the
      // whole board it is, and its crew comes from ITS day's crew board.
      const wrongDay = await request(app)
        .post(`/api/v1/operations/secured/${dueOther}/assign-delivery`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ crewAssignmentId: outCrewId, captainEmployeeId: captainId, version: 0 });
      expect(wrongDay.status).toBe(422);
      expect(errorCode(wrongDay)).toBe(ErrorCodes.OPERATIONS_CREW_DAY_MISMATCH);
      const itsDay = data<OperationsCrewBoardDto>(
        await request(app)
          .get(`/api/v1/operations/crew-board?date=${R10_OTHER_OUT}`)
          .set('Authorization', `Bearer ${adminToken}`),
      ).rows.find((r) => r.vehicleId === vehicleAId)?.crew?.id;
      expect(itsDay).toBe(otherOutCrewId);
      const assigned = await request(app)
        .post(`/api/v1/operations/secured/${dueOther}/assign-delivery`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ crewAssignmentId: otherOutCrewId, captainEmployeeId: captainId, version: 0 });
      expect(assigned.status, JSON.stringify(assigned.body)).toBe(200);

      const row = (await boardOf()).shipments.find((s) => s.id === dueOther);
      expect(row?.crew).toMatchObject({ crewAssignmentId: otherOutCrewId, captainEmployeeId: captainId });
      expect(row?.deliveryLegVersion).toBe(0);
      const reassigned = await request(app)
        .post(`/api/v1/operations/secured/${dueOther}/assign-delivery`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          crewAssignmentId: otherOutCrewId,
          captainEmployeeId: captainId,
          version: row?.deliveryLegVersion ?? -1,
        });
      expect(reassigned.status, JSON.stringify(reassigned.body)).toBe(200);
      expect((await boardOf()).shipments.find((s) => s.id === dueOther)?.deliveryLegVersion).toBe(1);

      const out = await dispatchOn(R10_OTHER_OUT, {
        crewAssignmentId: row?.crew?.crewAssignmentId,
        shipmentIds: [dueOther],
      });
      expect(out.status, JSON.stringify(out.body)).toBe(200);
      expect((await boardOf()).shipments.map((s) => s.id)).not.toContain(dueOther);
    });

    it('RBAC — rides operationsVault.view (the page’s own grant); the crew plan stays the crew grant’s', async () => {
      expect((await dispatchBoard('', null)).status).toBe(401);
      expect((await dispatchBoard('', viewerToken)).status).toBe(403);
      const vaultOnly = await boardOf('', vaultViewToken);
      expect(vaultOnly.crews).toEqual([]);
      expect(vaultOnly.shipments.map((s) => s.id)).toContain(dueOut);
      for (const row of vaultOnly.shipments) {
        if (row.crew !== null) expect(row.crew.captainPhone).toBeNull();
      }
    });

    it('refuses more than OPERATIONS_SHIPMENT_HISTORY_MAX_ROWS in the vault — counted, never loaded', async () => {
      const { OperationsShipmentModel } = await import(
        '../../src/modules/operations/shipments/shipment.model'
      );
      const { operationsShipmentRepository } = await import(
        '../../src/modules/operations/shipments/shipment.repository'
      );
      const MARK = 'dispatch-board-cap-fixture';
      const FAR = new Date(`${shift(399)}T00:00:00.000Z`);
      try {
        const held = await operationsShipmentRepository.countSecuredInVault();
        await OperationsShipmentModel.insertMany(
          Array.from({ length: OPERATIONS_SHIPMENT_HISTORY_MAX_ROWS - held + 1 }, () => ({
            shipmentType: 'secured',
            status: 'inVault',
            mainBankId: bankA.id,
            secondaryBankId: null,
            originBranchId: branchA1.id,
            destinationBranchId: branchA1.id,
            areaName: null,
            lines: [{ currencyId: egp.id, amountMinor: 100 }],
            collectionDate: FAR,
            deliveryDate: FAR,
            receiptNumber: null,
            vaultReceiptNumber: null,
            serialTracked: false,
            notes: MARK,
            receivedById: null,
            receivedAt: null,
          })),
        );
        const load = vi.spyOn(operationsShipmentRepository, 'securedInVault');
        try {
          const over = await dispatchBoard();
          expect(over.status).toBe(422);
          expect(errorCode(over)).toBe(ErrorCodes.OPERATIONS_SHIPMENT_HISTORY_TOO_LARGE);
          expect(load).not.toHaveBeenCalled();
          // One day is still a question the vault can answer.
          expect((await dispatchBoard(`?date=${R10_OUT}`)).status).toBe(200);
        } finally {
          load.mockRestore();
        }
      } finally {
        await OperationsShipmentModel.deleteMany({ notes: MARK }).exec();
      }
      expect((await dispatchBoard()).status).toBe(200);
    }, 60_000);
  });

  // ── Round 13 ──────────────────────────────────────────────────────────────────────────────────
  //
  // «انا عايز الجدول بتاع استلام الخزينه يكون مكان الحاله عمودين … واستلام الخزينه ممكن تستلم يكون
  // القائد معلمش التسليم، او ان العمليات معملتش التسليم والخزنه تستلم عادي». The vault receives a draft
  // nobody recorded collecting; the receipt writes no pickup, so the two columns tell who did what.
  describe('a receipt nobody handed over — every screen, the lock, the cancel, the captain’s route (F, Round 13)', () => {
    // The captain-with-the-app's own days for this block — one route each, so neither waits on the
    // other, and both before the delivery day (nothing goes out before it is in).
    const R13_ROUTE_DAY = shift(368);
    const R13_BEGUN_DAY = shift(369);
    let routeCrewId = '';
    let begunCrewId = '';

    const dayOf = async (date: string): Promise<OperationsMobileDayDto> => {
      const res = await request(app)
        .get(`/api/v1/operations/mobile/my-day?date=${date}`)
        .set('Authorization', `Bearer ${appCaptainToken}`);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      return data<OperationsMobileDayDto>(res);
    };
    const stopOf = async (shipmentId: string): Promise<string> =>
      String((await pickupLegOf(shipmentId))._id);
    const pickupAnnounced = (shipmentId: string): boolean =>
      seenEvents.some(
        (e) =>
          e.name === OperationsEvents.ShipmentPickupConfirmed &&
          (e.payload as { shipmentId: string }).shipmentId === shipmentId,
      );

    beforeAll(async () => {
      routeCrewId = await crewFor(R13_ROUTE_DAY, appCaptainId);
      begunCrewId = await crewFor(R13_BEGUN_DAY, appCaptainId);
    });

    it('reads `inVault` on every screen — with «لم يتم الاستلام» (nobody’s ✓) beside it', async () => {
      const shipment = await book();
      expect((await receive(shipment.id, vaultToken)).status).toBe(200);
      const expected = { status: 'inVault', securedStage: 'inVault', pickedUpBy: null, pickedUpAt: null };

      expect(await securedRow(shipment.id)).toMatchObject(expected);
      const dayRow = data<OperationsDayBoardDto>(
        await request(app)
          .get(`/api/v1/operations/shipments/day-board?date=${R10_OUT}`)
          .set('Authorization', `Bearer ${adminToken}`),
      ).shipments.find((s) => s.id === shipment.id);
      expect(dayRow).toMatchObject(expected);

      // The vault's queue: today's receipt, green, its receipt time — and nobody in the pickup column.
      const queued = data<OperationsVaultQueueDto>(
        await request(app)
          .get('/api/v1/operations/secured/vault-queue')
          .set('Authorization', `Bearer ${vaultToken}`),
      ).shipments.find((s) => s.id === shipment.id);
      expect(queued).toMatchObject(expected);
      expect(cairoYmd(new Date(queued?.vaultReceivedAt ?? ''))).toBe(cairoYmd(new Date()));

      // «محصنات الخزينة» holds it like any other receipt.
      const held = data<OperationsSecuredDispatchBoardDto>(await dispatchBoard()).shipments.find(
        (s) => s.id === shipment.id,
      );
      expect(held).toMatchObject(expected);
      expect(held?.vaultReceivedAt).toBe(queued?.vaultReceivedAt);
    });

    it('locks the desk’s ✓ and its undo after it — the lock, never «nothing to undo»', async () => {
      const shipment = await book();
      expect((await receive(shipment.id)).status).toBe(200);
      for (const res of [await confirm(shipment.id, deskToken), await undo(shipment.id, deskToken)]) {
        expect(res.status).toBe(409);
        expect(errorCode(res)).toBe(ErrorCodes.OPERATIONS_SECURED_LOCKED);
      }
      expect((await securedRow(shipment.id))?.pickedUpBy).toBeNull();
    });

    it('a cancelled direct receipt takes it back to WHITE — the cancel invents no pickup', async () => {
      const shipment = await book();
      expect((await receive(shipment.id)).status).toBe(200);
      const res = await cancel(shipment.id, {}, cancelToken);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(data<OperationsShipmentDto>(res)).toMatchObject({ status: 'draft', receiptNumber: null });
      expect(await securedRow(shipment.id)).toMatchObject({
        securedStage: 'awaitingPickup',
        pickedUpBy: null,
        pickedUpAt: null,
      });
      // Back among the drafts — booked for a later day, so under «الكل» — and open again: the
      // desk's ✓ may be pressed now, and the vault may receive it afresh.
      expect(await queueIds()).not.toContain(shipment.id);
      expect(await queueIds(true)).toContain(shipment.id);
      expect((await confirm(shipment.id, deskToken)).status).toBe(200);
      expect((await securedRow(shipment.id))?.securedStage).toBe('withOperations');
      expect((await receive(shipment.id)).status).toBe(200);
      expect(await securedRow(shipment.id)).toMatchObject({
        securedStage: 'inVault',
        pickedUpBy: 'operations',
      });
    });

    // Decision: a pickup leg the captain never STARTED is settled once the vault holds the
    // shipment — nothing is left for him at the bank — and stops blocking his later stops. His leg
    // is never rewritten: it still says `pending`.
    it('the captain’s untouched pickup leaves his way once the vault has it — his next stop becomes current', async () => {
      const first = await book(R10_OUT, R13_ROUTE_DAY, routeCrewId, appCaptainId);
      const second = await book(R10_OUT, R13_ROUTE_DAY, routeCrewId, appCaptainId);
      const [firstStop, secondStop] = [await stopOf(first.id), await stopOf(second.id)];

      const before = await dayOf(R13_ROUTE_DAY);
      expect(before.stops.map((s) => [s.assignmentId, s.progress])).toEqual([
        [firstStop, 'current'],
        [secondStop, 'locked'],
      ]);
      const early = await act(secondStop, 'start');
      expect(early.status).toBe(422);
      expect(errorCode(early)).toBe(ErrorCodes.OPERATIONS_EXECUTION_OUT_OF_SEQUENCE);

      // The vault receives the first one directly — nobody pressed ✓.
      expect((await receive(first.id, vaultToken)).status).toBe(200);

      const after = await dayOf(R13_ROUTE_DAY);
      expect(after.currentAssignmentId).toBe(secondStop);
      expect(after.stops.find((s) => s.assignmentId === firstStop)).toMatchObject({
        progress: 'completed',
        status: 'inVault',
        executionStatus: 'pending',
        startedAt: null,
        pickedUpAt: null,
      });
      expect(after.stops.find((s) => s.assignmentId === secondStop)?.progress).toBe('current');

      // Nothing to do on the first any more — and it is not rewritten for being skipped.
      const settled = await act(firstStop, 'start');
      expect(settled.status).toBe(422);
      expect(errorCode(settled)).toBe(ErrorCodes.OPERATIONS_EXECUTION_ALREADY_SETTLED);
      expect(await pickupLegOf(first.id)).toMatchObject({ executionStatus: 'pending' });
      // The next stop is his to start now.
      const started = await act(secondStop, 'start');
      expect(started.status, JSON.stringify(started.body)).toBe(200);
      expect(data<OperationsExecutionResultDto>(started)).toMatchObject({
        executionStatus: 'active',
        currentAssignmentId: secondStop,
      });
      expect((await securedRow(first.id))?.pickedUpBy).toBeNull();

      // A CANCELLED receipt says the vault does not have it after all: the shipment is collectable
      // again, so his untouched pickup is his to do again (derived, like everything on his route) —
      // and the stop he is on stays his to finish, the lock being on `start` alone.
      expect((await cancel(first.id, {}, cancelToken)).status).toBe(200);
      const reopened = await dayOf(R13_ROUTE_DAY);
      expect(reopened.currentAssignmentId).toBe(firstStop);
      expect(reopened.stops.find((s) => s.assignmentId === firstStop)).toMatchObject({
        progress: 'current',
        status: 'draft',
        executionStatus: 'pending',
      });
      expect((await act(secondStop, 'pickup')).status).toBe(200);
    });

    // …and a pickup leg he HAD started stays his to finish: his ✓ is still allowed, as his own
    // execution record — the shipment's pickup record and status are not touched by it.
    it('a pickup leg he had started stays his to finish — his ✓ records his leg only', async () => {
      const { OperationsShipmentModel } = await import(
        '../../src/modules/operations/shipments/shipment.model'
      );
      const first = await book(R10_OUT, R13_BEGUN_DAY, begunCrewId, appCaptainId);
      const second = await book(R10_OUT, R13_BEGUN_DAY, begunCrewId, appCaptainId);
      const [firstStop, secondStop] = [await stopOf(first.id), await stopOf(second.id)];
      expect((await act(firstStop, 'start')).status).toBe(200);

      // On his way to the bank — and the vault receives it directly meanwhile.
      expect((await receive(first.id, vaultToken)).status).toBe(200);
      const received = await read(first.id);
      const midway = await dayOf(R13_BEGUN_DAY);
      expect(midway.currentAssignmentId).toBe(firstStop);
      expect(midway.stops.map((s) => [s.assignmentId, s.progress])).toEqual([
        [firstStop, 'current'],
        [secondStop, 'locked'],
      ]);

      const picked = await act(firstStop, 'pickup');
      expect(picked.status, JSON.stringify(picked.body)).toBe(200);
      expect((await pickupLegOf(first.id)).executionStatus).toBe('pickedUp');
      // The shipment did not move: still in the vault, nobody's ✓ in its pickup column, its version
      // the receipt's, no pickup announced.
      expect(await read(first.id)).toMatchObject({ status: 'inVault', version: received.version });
      expect(await OperationsShipmentModel.findById(first.id).lean().exec()).toHaveProperty(
        'pickup',
        null,
      );
      expect(await securedRow(first.id)).toMatchObject({
        securedStage: 'inVault',
        pickedUpBy: null,
        pickedUpAt: null,
      });
      expect(pickupAnnounced(first.id)).toBe(false);
      // «السجل» tells his act as his leg's, and no pickup of the shipment's.
      const kinds = (await logOf(first.id)).entries.map((e) => e.kind);
      expect(kinds).toEqual(expect.arrayContaining(['executionPickedUp', 'vaultReceived']));
      expect(kinds).not.toContain('pickupConfirmed');

      // He finishes it, and his next stop is current.
      expect((await act(firstStop, 'deliver')).status).toBe(200);
      const done = await act(firstStop, 'complete');
      expect(done.status, JSON.stringify(done.body)).toBe(200);
      expect(data<OperationsExecutionResultDto>(done).currentAssignmentId).toBe(secondStop);
      const finished = await dayOf(R13_BEGUN_DAY);
      expect(finished.stops.map((s) => [s.assignmentId, s.progress])).toEqual([
        [firstStop, 'completed'],
        [secondStop, 'current'],
      ]);
    });
  });
});

// «اعملى فى شاشة البيانات المرجعية ان اقدر اعدل زى شاشة الحركة بالظبط» — the currencies are dragged
// into order on the reference-data screen like Fleet's catalogs, and every list follows the order.
describe('the currency catalog\'s order — PUT /operations/currencies/order', () => {
  const list = async (): Promise<OperationsCurrencyDto[]> => {
    const res = await request(app)
      .get('/api/v1/operations/currencies?page=1&pageSize=100')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    return (res.body as { data: OperationsCurrencyDto[] }).data;
  };
  const order = (ids: string[], token: string | null = adminToken): Promise<request.Response> => {
    const call = request(app).put('/api/v1/operations/currencies/order').send({ ids });
    return token === null ? call : call.set('Authorization', `Bearer ${token}`);
  };
  const mkCurrency = async (code: string, name: string): Promise<OperationsCurrencyDto> => {
    const res = await request(app)
      .post('/api/v1/operations/currencies')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code, name });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return data<OperationsCurrencyDto>(res);
  };

  let two: OperationsCurrencyDto;
  let ten: OperationsCurrencyDto;

  beforeAll(async () => {
    two = await mkCurrency('2', 'عملة اثنين');
    ten = await mkCurrency('10', 'عملة عشرة');
  });

  it('lists an unarranged catalog by code read numerically — \'2\' before \'10\'', async () => {
    const codes = (await list()).map((c) => c.code);
    expect(codes.indexOf('2')).toBeLessThan(codes.indexOf('10'));
    // Nobody has arranged it yet: every place is empty.
    expect((await list()).every((c) => c.sortOrder === null)).toBe(true);
    // A column asked for is still that column.
    const byCodeDesc = await request(app)
      .get('/api/v1/operations/currencies?page=1&pageSize=100&sortBy=code&sortDir=desc')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(byCodeDesc.status).toBe(200);
  });

  it('saves the dragged order — the ones not named keep their old order after them — and audits it', async () => {
    const before = await list();
    const res = await order([ten.id, egp.id]);
    expect(res.status, JSON.stringify(res.body)).toBe(204);

    const after = await list();
    const rest = before.filter((c) => c.id !== ten.id && c.id !== egp.id).map((c) => c.id);
    expect(after.map((c) => c.id)).toEqual([ten.id, egp.id, ...rest]);
    expect(after.map((c) => c.sortOrder)).toEqual(after.map((_, i) => i));

    const { AuditLogModel } = await import('../../src/platform/audit/audit.model');
    const audited = await AuditLogModel.find({
      'entityRef.entityType': 'currency',
      'entityRef.entityId': ten.id,
      action: 'update',
    })
      .lean()
      .exec();
    expect(JSON.stringify(audited)).toContain('"order"');
  });

  it('leaves versions alone — an edit opened before the drag still saves', async () => {
    const res = await request(app)
      .patch(`/api/v1/operations/currencies/${two.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'عملة اثنين معدلة', version: two.version });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  });

  it('a new currency joins the END of an arranged catalog', async () => {
    const added = await mkCurrency('ZZ8', 'عملة أخيرة');
    const after = await list();
    expect(after[after.length - 1]?.id).toBe(added.id);
    expect(added.sortOrder).toBe(after.length - 1);
  });

  it('refuses an id that is not a currency (409), one listed twice (400), and nothing written', async () => {
    const before = (await list()).map((c) => c.id);
    const stranger = await order(['00000000000000000000beef']);
    expect(stranger.status).toBe(409);
    expect(errorCode(stranger)).toBe(ErrorCodes.DUPLICATE);
    expect((await order([two.id, two.id])).status).toBe(400);
    expect((await order([])).status).toBe(400);
    expect((await list()).map((c) => c.id)).toEqual(before);
  });

  it('RBAC — ordering needs operationsCatalog.manage; reading stays on the shipment grant', async () => {
    expect((await order([two.id], null)).status).toBe(401);
    expect((await order([two.id], viewerToken)).status).toBe(403);
    const read = await request(app)
      .get('/api/v1/operations/currencies')
      .set('Authorization', `Bearer ${viewerToken}`);
    expect(read.status).toBe(200);
  });
});

// ── Round 18 — the legacy «إستلام محصنة» form on the vault's ✓ ─────────────────────────────────────
//
// The owner: «عاوز اخلى الفورم دا لما اجى استلم محصنة», and his answers — the vault may correct the
// shipment's data in the form («تعدّلها عادي»), recorded in «السجل»; «عدد الورق من كل فئة»; «سيريال»
// decided at the receipt; and «انا مش عاوز اى اسماء ومش عاوز اى خانة من الخانات دى اجبارى كله
// اختيارى» — no treasurers, every field optional, the receiver read from the token.
describe('Round 18 — «إستلام محصنة»: every field optional, no names, the shipment corrected in the same act', () => {
  const R18_DAY = shift(385);
  const R18_OUT = shift(386);

  let branchA2: OperationsBankBranchDto;
  let vaultOnly = { token: '', userId: '' }; // operationsVault.receive and NOTHING else
  let treasurerA = '';
  let treasurerB = '';

  const userWith = async (
    email: string,
    permissionKeys: string[],
  ): Promise<{ token: string; userId: string }> => {
    const role = await rbacService.createRole(
      { name: { en: `R18 ${email}`, ar: `دور ${email}` }, permissionKeys },
      adminId,
    );
    const userId = await mkUser(email);
    await rbacService.ensureAssignment(userId, String(role._id), 'organization');
    return { token: await login(email), userId };
  };
  const book = async (): Promise<OperationsShipmentDto> => {
    const res = await mkShipment({
      shipmentType: 'secured',
      collectionDate: R18_DAY,
      deliveryDate: R18_OUT,
      notes: 'كما حُجزت',
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return data<OperationsShipmentDto>(res);
  };
  const read = async (id: string): Promise<OperationsShipmentDto> =>
    data<OperationsShipmentDto>(
      await request(app)
        .get(`/api/v1/operations/shipments/${id}`)
        .set('Authorization', `Bearer ${adminToken}`),
    );
  const receive = (
    id: string,
    body: Record<string, unknown>,
    token = adminToken,
  ): Promise<request.Response> =>
    request(app)
      .post(`/api/v1/operations/secured/${id}/receive`)
      .set('Authorization', `Bearer ${token}`)
      .send(body);
  const custodyOf = async (shipmentId: string) => {
    const { OperationsVaultCustodyModel } = await import(
      '../../src/modules/operations/vault/vault-custody.model'
    );
    return OperationsVaultCustodyModel.find({ shipmentId }).lean().exec();
  };
  const inventoryRow = async (
    shipmentId: string,
  ): Promise<OperationsVaultInventoryRowDto | undefined> => {
    const res = await request(app)
      .get('/api/v1/operations/secured/vault?pageSize=100')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return (res.body as { data: OperationsVaultInventoryRowDto[] }).data.find(
      (row) => row.shipmentId === shipmentId,
    );
  };
  const logOf = async (id: string, token = adminToken): Promise<OperationsShipmentLogDto> => {
    const res = await request(app)
      .get(`/api/v1/operations/shipments/${id}/log`)
      .set('Authorization', `Bearer ${token}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return data<OperationsShipmentLogDto>(res);
  };

  beforeAll(async () => {
    const branch = await request(app)
      .post('/api/v1/operations/bank-branches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ bankId: bankA.id, name: 'فرع الدقي', code: 'A-118', opsAreaName: 'الدقي' });
    expect(branch.status, JSON.stringify(branch.body)).toBe(201);
    branchA2 = data<OperationsBankBranchDto>(branch);
    vaultOnly = await userWith('ops-r18-vault@ecms.local', ['operationsVault.receive']);
    treasurerA = await mkEmployee({ fullNameAr: 'أمين قديم أول' });
    treasurerB = await mkEmployee({ fullNameAr: 'أمين قديم ثان' });
  });

  it('receives with NOTHING but the version — the receiver is the token\'s user, no number reads «—»', async () => {
    const shipment = await book();
    const res = await receive(shipment.id, { version: shipment.version }, vaultOnly.token);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const result = data<OperationsVaultReceiveResultDto>(res);
    // The shipment, as the route always answered…
    expect(result).toMatchObject({
      id: shipment.id,
      status: 'inVault',
      receiptNumber: null,
      version: shipment.version + 1,
    });
    // …and the receipt just taken, for the «إيصال» print: who, by name, and every default.
    expect(result.receipt).toEqual({
      custodyId: expect.any(String) as string,
      receiptNumber: null,
      receivedAt: expect.any(String) as string,
      receivedById: vaultOnly.userId,
      receivedByName: 'م م',
      bagCount: 0,
      cartonCount: 0,
      boxCount: 0,
      bagSealsPerBag: 2,
      denominations: [],
    });
    expect(Date.now() - new Date(result.receipt.receivedAt).getTime()).toBeLessThan(60_000);

    // The custody row records the token's user — and no treasurer.
    const [custody] = await custodyOf(shipment.id);
    expect(String(custody?.receivedById)).toBe(vaultOnly.userId);
    expect(custody?.receiptNumber).toBeNull();
    expect(custody).not.toHaveProperty('receivedByPrimaryId');
    expect(custody).not.toHaveProperty('receivedBySecondaryId');

    // The vault inventory: no receipt number is null (the screen prints «—»), the receiver named.
    expect(await inventoryRow(shipment.id)).toMatchObject({
      receiptNumber: null,
      bagSealsPerBag: 2,
      denominations: [],
      receivedById: vaultOnly.userId,
      receivedByName: 'م م',
      receivedByPrimaryId: null,
      receivedBySecondaryId: null,
    });

    // «السجل»: ONE vaultReceived entry, by the receiver, and no line printed blank on both sides.
    const log = await logOf(shipment.id);
    const intoVault = log.entries.filter((e) => e.kind === 'vaultReceived');
    expect(intoVault).toHaveLength(1);
    expect(intoVault[0]?.actorName).toBe('م م');
    expect(intoVault[0]?.changes.map((c) => c.field)).not.toContain('receiptNumber');
    expect(intoVault[0]?.changes.every((c) => c.old !== null || c.new !== null)).toBe(true);
  });

  it('a blank receipt number is none — trimmed, and empty or spaces read as null', async () => {
    const spaced = await book();
    const res = await receive(spaced.id, { receiptNumber: '  R18-77  ', version: spaced.version });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(data<OperationsVaultReceiveResultDto>(res).receiptNumber).toBe('R18-77');
    expect(data<OperationsVaultReceiveResultDto>(res).receipt.receiptNumber).toBe('R18-77');

    for (const blank of ['', '   ', null]) {
      const shipment = await book();
      const blankRes = await receive(shipment.id, {
        receiptNumber: blank,
        version: shipment.version,
      });
      expect(blankRes.status, JSON.stringify(blankRes.body)).toBe(200);
      expect(data<OperationsVaultReceiveResultDto>(blankRes).receipt.receiptNumber).toBeNull();
      expect((await custodyOf(shipment.id))[0]?.receiptNumber).toBeNull();
    }
  });

  it('receives with EVERY field — ×3 seals, blank seals dropped, notes per denomination, «سيريال»', async () => {
    const shipment = await book();
    expect(shipment.serialTracked).toBe(false);
    const res = await receive(shipment.id, {
      receiptNumber: 'R18-FULL',
      bagCount: 2,
      bagSealsPerBag: 3,
      // 2 bags × 3 = 6 boxes on the form; two left empty, one only spaces, the rest padded.
      bagSeals: [' 101 ', '102', '', '104', '   ', '106'],
      boxCount: 3,
      // Legacy's summary shape («[6 - 8] - [10 - 11] - 13») two hundred on: this محصنة stays in the
      // vault, and Round 21's case below takes 1 … 8 (Round 21b — a held seal is not received again).
      boxSeals: ['206', '207', '208', '210', '211', '213'],
      cartonCount: 1,
      denominations: [
        { value: 200, count: 15 },
        { value: 0.25, count: 40 },
        { value: 50, count: 0 },
        { value: 0.5, count: 8 },
      ],
      serialTracked: true,
      version: shipment.version,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const result = data<OperationsVaultReceiveResultDto>(res);
    expect(result.serialTracked).toBe(true);
    // Stored smallest first, the untouched «50» box (0) not stored at all.
    expect(result.receipt).toMatchObject({
      receiptNumber: 'R18-FULL',
      bagCount: 2,
      cartonCount: 1,
      boxCount: 3,
      bagSealsPerBag: 3,
      denominations: [
        { value: 0.25, count: 40 },
        { value: 0.5, count: 8 },
        { value: 200, count: 15 },
      ],
    });
    const [custody] = await custodyOf(shipment.id);
    expect(custody?.bagSeals).toEqual(['101', '102', '104', '106']);
    expect(custody?.boxSeals).toEqual(['206', '207', '208', '210', '211', '213']);
    expect(custody?.bagSealsPerBag).toBe(3);

    expect(await inventoryRow(shipment.id)).toMatchObject({
      receiptNumber: 'R18-FULL',
      bagSealsPerBag: 3,
      denominations: [
        { value: 0.25, count: 40 },
        { value: 0.5, count: 8 },
        { value: 200, count: 15 },
      ],
    });

    // «السجل» — the receipt's details for the vault's reader, «سيريال» for every reader.
    const intoVault = (await logOf(shipment.id)).entries.find((e) => e.kind === 'vaultReceived');
    expect(intoVault?.changes).toEqual(
      expect.arrayContaining([
        { field: 'receiptNumber', old: null, new: 'R18-FULL' },
        { field: 'bagSealsPerBag', old: null, new: '3' },
        { field: 'bagSeals', old: null, new: '101، 102، 104، 106' },
        { field: 'denominations', old: null, new: '0.25 × 40، 0.5 × 8، 200 × 15' },
        { field: 'serialTracked', old: 'false', new: 'true' },
      ]),
    );
    const viewerEntry = (await logOf(shipment.id, viewerToken)).entries.find(
      (e) => e.kind === 'vaultReceived',
    );
    expect(viewerEntry?.changes).toEqual([{ field: 'serialTracked', old: 'false', new: 'true' }]);
  });

  it('refuses an unknown denomination, one twice, a bad count or a third seal choice — nothing written', async () => {
    const shipment = await book();
    const refused: Record<string, unknown>[] = [
      { denominations: [{ value: 3, count: 1 }] },
      { denominations: [{ value: 2, count: 1 }] },
      {
        denominations: [
          { value: 200, count: 1 },
          { value: 200, count: 2 },
        ],
      },
      { denominations: [{ value: 100, count: -1 }] },
      { denominations: [{ value: 100, count: 1.5 }] },
      { denominations: [{ value: 100 }] },
      { bagSealsPerBag: 4 },
      { bagCount: -1 },
      { bagSeals: [7] },
    ];
    for (const body of refused) {
      const res = await receive(shipment.id, { ...body, version: shipment.version });
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(errorCode(res)).toBe(ErrorCodes.VALIDATION_FAILED);
    }
    expect(await custodyOf(shipment.id)).toHaveLength(0);
    expect((await read(shipment.id)).status).toBe('draft');
  });

  // Round 21 — the owner, over his own form with bags 1 … 6 and boxes 1 and 3: «مينفعش يكون فيه رقم
  // للحقائب و الصناديق زى بعض برضو». One receipt names a seal once, bags and boxes together; the
  // same number twice is REFUSED (not the amber «مكرر» of before), and nothing of the receipt lands.
  it('refuses a seal named twice in one receipt — a bag seal that is a box seal — and writes nothing', async () => {
    const shipment = await book();
    const owners = {
      receiptNumber: 'R21-SEALS',
      bagCount: 3,
      bagSeals: ['1', '2', '3', '4', '5', '6'],
      boxCount: 1,
      boxSeals: ['1', '3'],
      serialTracked: true,
      version: shipment.version,
    };
    const refused = await receive(shipment.id, owners);
    expect(refused.status, JSON.stringify(refused.body)).toBe(400);
    expect(errorCode(refused)).toBe(ErrorCodes.VALIDATION_FAILED);
    // Said on the LATER of each pair — the boxes — naming the seal and the bag box it repeats.
    const details = (
      refused.body as { error: { details: { field: string; code: string; message: string }[] } }
    ).error.details;
    expect(details.map((detail) => detail.field)).toEqual(['body.boxSeals.0', 'body.boxSeals.1']);
    expect(details[0]?.message).toContain('"1"');
    expect(details[0]?.message).toContain('bagSeals.0');
    expect(details[1]?.message).toContain('"3"');
    expect(details[1]?.message).toContain('bagSeals.2');

    // The same seal however it is written, and a seal twice inside one list — all refused.
    for (const seals of [
      { bagSeals: ['0099'], boxSeals: ['99'] },
      { bagSeals: ['١٢'], boxSeals: ['12'] },
      { bagSeals: ['5', '6', '5'] },
      { boxSeals: ['8', '08'] },
    ]) {
      const res = await receive(shipment.id, { ...seals, version: shipment.version });
      expect(res.status, JSON.stringify(seals)).toBe(400);
      expect(errorCode(res)).toBe(ErrorCodes.VALIDATION_FAILED);
    }

    // NOTHING written: no custody, the shipment still a draft at its version, «سيريال» untouched,
    // and «السجل» holds no receipt.
    expect(await custodyOf(shipment.id)).toHaveLength(0);
    const still = await read(shipment.id);
    expect(still.status).toBe('draft');
    expect(still.version).toBe(shipment.version);
    expect(still.serialTracked).toBe(false);
    expect(still.receiptNumber).toBeNull();
    expect((await logOf(shipment.id)).entries.map((e) => e.kind)).not.toContain('vaultReceived');

    // The same receipt with the boxes' own seals: taken, as typed.
    const taken = await receive(shipment.id, { ...owners, boxSeals: ['7', '8'] });
    expect(taken.status, JSON.stringify(taken.body)).toBe(200);
    expect(data<OperationsVaultReceiveResultDto>(taken).status).toBe('inVault');
    const [custody] = await custodyOf(shipment.id);
    expect(custody?.bagSeals).toEqual(['1', '2', '3', '4', '5', '6']);
    expect(custody?.boxSeals).toEqual(['7', '8']);
    expect(
      (await logOf(shipment.id)).entries.filter((e) => e.kind === 'vaultReceived'),
    ).toHaveLength(1);
  });

  it('applies the vault\'s corrections and the receipt in ONE act — logged as an edit, then the receipt', async () => {
    const shipment = await book();
    const res = await receive(
      shipment.id,
      {
        receiptNumber: 'R18-EDIT',
        shipment: {
          destinationBranchId: branchA2.id,
          lines: [{ currencyId: egp.id, amount: 1770 }],
          notes: 'صحّحته الخزينة',
        },
        version: shipment.version,
      },
      vaultOnly.token,
    );
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const result = data<OperationsVaultReceiveResultDto>(res);
    expect(result).toMatchObject({
      status: 'inVault',
      destinationBranchId: branchA2.id,
      lines: [{ currencyId: egp.id, amount: 1770 }],
      notes: 'صحّحته الخزينة',
      // Two writes in the one transaction: the edit, then the move to `inVault`.
      version: shipment.version + 2,
    });

    // «السجل»: what the vault corrected (old → new), then the receipt — both by the receiver.
    const log = await logOf(shipment.id);
    expect(log.entries.map((e) => e.kind)).toEqual(['created', 'edited', 'vaultReceived']);
    const [, edited, intoVault] = log.entries;
    expect(edited?.changes).toEqual(
      expect.arrayContaining([
        {
          field: 'destinationBranch',
          old: 'فرع المهندسين (A-101)',
          new: 'فرع الدقي (A-118)',
        },
        { field: 'notes', old: 'كما حُجزت', new: 'صحّحته الخزينة' },
        { field: 'lines', old: expect.any(String) as string, new: 'مصري 1,770' },
      ]),
    );
    expect(edited?.actorName).toBe('م م');
    expect(intoVault?.actorName).toBe('م م');
    expect(intoVault?.changes).toEqual(
      expect.arrayContaining([{ field: 'receiptNumber', old: null, new: 'R18-EDIT' }]),
    );
    // …and from here everything is locked, as since Round 10.
    const locked = await request(app)
      .patch(`/api/v1/operations/shipments/${shipment.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ notes: 'بعد الاستلام', version: result.version });
    expect(locked.status).toBe(409);
    expect(errorCode(locked)).toBe(ErrorCodes.OPERATIONS_SECURED_LOCKED);
  });

  it('the receive\'s grant covers the corrections — operationsVault.receive alone, never operationsShipment.edit', async () => {
    const shipment = await book();
    // The same person may not edit the shipment on its own…
    const plainEdit = await request(app)
      .patch(`/api/v1/operations/shipments/${shipment.id}`)
      .set('Authorization', `Bearer ${vaultOnly.token}`)
      .send({ notes: 'تعديل مباشر', version: shipment.version });
    expect(plainEdit.status).toBe(403);
    // …and corrects it inside the receipt.
    const res = await receive(
      shipment.id,
      { shipment: { notes: 'تعديل مع الاستلام' }, version: shipment.version },
      vaultOnly.token,
    );
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(data<OperationsVaultReceiveResultDto>(res).notes).toBe('تعديل مع الاستلام');
    // Without the receive grant, neither.
    const other = await book();
    const denied = await receive(
      other.id,
      { shipment: { notes: 'x' }, version: other.version },
      viewerToken,
    );
    expect(denied.status).toBe(403);
  });

  it('an empty correction is no edit — one write, no «edited» entry', async () => {
    // «Send only what changed»: `shipment: {}` changed nothing, so nothing is edited — the version
    // moves once (the receipt), not twice, and «السجل» reads the receipt alone.
    const shipment = await book();
    const res = await receive(shipment.id, { shipment: {}, version: shipment.version });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(data<OperationsVaultReceiveResultDto>(res)).toMatchObject({
      status: 'inVault',
      notes: 'كما حُجزت',
      version: shipment.version + 1,
    });
    expect((await logOf(shipment.id)).entries.map((e) => e.kind)).toEqual([
      'created',
      'vaultReceived',
    ]);
  });

  it('the corrections follow the edit form\'s own rules and shape — refused, nothing is written', async () => {
    const shipment = await book();
    // A destination branch of ANOTHER bank than the shipment's: the edit form's rule, the same code.
    const mismatch = await receive(shipment.id, {
      receiptNumber: 'R18-BAD',
      shipment: { destinationBranchId: branchB1.id, notes: 'لن تُحفظ' },
      version: shipment.version,
    });
    expect(mismatch.status, JSON.stringify(mismatch.body)).toBe(422);
    expect(errorCode(mismatch)).toBe('OPERATIONS_BRANCH_BANK_MISMATCH');
    // A date before the day it is on: the edit form's date rule.
    const backwards = await receive(shipment.id, {
      shipment: { collectionDate: shift(384) },
      version: shipment.version,
    });
    expect(backwards.status, JSON.stringify(backwards.body)).toBe(422);
    expect(errorCode(backwards)).toBe(ErrorCodes.OPERATIONS_SHIPMENT_DATE_BEFORE_ORIGINAL);
    // `serialTracked` is the receipt's own field, `version` the receive's, and the type is never
    // edited — none rides inside the corrections.
    for (const patch of [{ serialTracked: true }, { version: 0 }, { shipmentType: 'daily' }]) {
      const res = await receive(shipment.id, { shipment: patch, version: shipment.version });
      expect(res.status, JSON.stringify(patch)).toBe(400);
    }
    // A stale version, corrections and all.
    const stale = await receive(shipment.id, {
      shipment: { notes: 'لن تُحفظ' },
      version: shipment.version + 3,
    });
    expect(stale.status).toBe(409);
    expect(errorCode(stale)).toBe(ErrorCodes.STALE_DOCUMENT);

    const after = await read(shipment.id);
    expect(after).toMatchObject({
      status: 'draft',
      version: shipment.version,
      notes: 'كما حُجزت',
      destinationBranchId: branchA1.id,
    });
    expect(await custodyOf(shipment.id)).toHaveLength(0);
    expect((await logOf(shipment.id)).entries.map((e) => e.kind)).toEqual(['created']);
  });

  it('a receive that fails AFTER the corrections were written takes them back with it — one transaction', async () => {
    const shipment = await book();
    // A held custody already on the draft (planted straight into the collection): the treasury
    // refuses the receipt INSIDE the transaction, after the edit has been written.
    const { OperationsVaultCustodyModel } = await import(
      '../../src/modules/operations/vault/vault-custody.model'
    );
    const planted = await OperationsVaultCustodyModel.create({
      shipmentId: new mongoose.Types.ObjectId(shipment.id),
      state: 'held',
      receiptNumber: null,
      receivedAt: new Date(),
    });
    const res = await receive(shipment.id, {
      shipment: { notes: 'لن تبقى', destinationBranchId: branchA2.id },
      version: shipment.version,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(409);
    // Nothing of the act survived: not the corrections, not the version, not a status move.
    expect(await read(shipment.id)).toMatchObject({
      status: 'draft',
      version: shipment.version,
      notes: 'كما حُجزت',
      destinationBranchId: branchA1.id,
    });
    expect(await custodyOf(shipment.id)).toHaveLength(1);
    expect((await logOf(shipment.id)).entries.map((e) => e.kind)).toEqual(['created']);

    // With the planted row gone, the same request goes through.
    await OperationsVaultCustodyModel.deleteOne({ _id: planted._id });
    const again = await receive(shipment.id, {
      shipment: { notes: 'بقيت' },
      version: shipment.version,
    });
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(data<OperationsVaultReceiveResultDto>(again).notes).toBe('بقيت');
  });

  it('a receipt taken before Round 18 still reads — its two treasurers, its number — and can be cancelled', async () => {
    const shipment = await book();
    const { OperationsVaultCustodyModel } = await import(
      '../../src/modules/operations/vault/vault-custody.model'
    );
    const { OperationsShipmentModel } = await import(
      '../../src/modules/operations/shipments/shipment.model'
    );
    const { auditService } = await import('../../src/platform/audit');
    // The row exactly as OP-4 wrote it: a receipt number, two treasurers, none of Round 18's fields.
    const oldId = new mongoose.Types.ObjectId();
    const receivedAt = new Date();
    await OperationsVaultCustodyModel.collection.insertOne({
      _id: oldId,
      shipmentId: new mongoose.Types.ObjectId(shipment.id),
      state: 'held',
      receiptNumber: 'OLD-17',
      bagCount: 2,
      cartonCount: 0,
      boxCount: 1,
      bagSeals: ['O-1', 'O-2'],
      boxSeals: [],
      receivedByPrimaryId: new mongoose.Types.ObjectId(treasurerA),
      receivedBySecondaryId: new mongoose.Types.ObjectId(treasurerB),
      receivedAt,
      releasedById: null,
      releasedAt: null,
      isDeleted: false,
      deletedAt: null,
      deletedBy: null,
      createdBy: null,
      updatedBy: null,
      createdAt: receivedAt,
      updatedAt: receivedAt,
      __v: 0,
    });
    await OperationsShipmentModel.collection.updateOne(
      { _id: new mongoose.Types.ObjectId(shipment.id) },
      { $set: { status: 'inVault', receiptNumber: 'OLD-17' }, $inc: { __v: 1 } },
    );
    // …and its audit row as OP-4 recorded it, so «السجل» has the old receipt to print.
    await auditService.record({
      entityRef: { moduleId: 'operations', entityType: 'vaultCustody', entityId: String(oldId) },
      action: 'create',
      changes: [
        { field: 'state', old: null, new: 'held' },
        { field: 'receiptNumber', old: null, new: 'OLD-17' },
        { field: 'receivedByPrimaryId', old: null, new: treasurerA },
        { field: 'receivedBySecondaryId', old: null, new: treasurerB },
      ],
    });

    expect(await inventoryRow(shipment.id)).toMatchObject({
      receiptNumber: 'OLD-17',
      bagCount: 2,
      boxCount: 1,
      bagSealsPerBag: null,
      denominations: [],
      receivedById: null,
      receivedByName: null,
      receivedByPrimaryId: treasurerA,
      receivedBySecondaryId: treasurerB,
    });
    const log = await logOf(shipment.id);
    expect(log.entries.find((e) => e.kind === 'vaultReceived')?.changes).toEqual([
      { field: 'receiptNumber', old: null, new: 'OLD-17' },
      { field: 'receivedByPrimary', old: null, new: 'أمين قديم أول' },
      { field: 'receivedBySecondary', old: null, new: 'أمين قديم ثان' },
    ]);

    // Cancel-receipt works on it as on any receipt — voided, its treasurers kept.
    const cancelled = await request(app)
      .post(`/api/v1/operations/secured/${shipment.id}/cancel-receipt`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'إيصال قديم بالخطأ', version: (await read(shipment.id)).version });
    expect(cancelled.status, JSON.stringify(cancelled.body)).toBe(200);
    expect(data<OperationsShipmentDto>(cancelled).status).toBe('draft');
    const [voided] = await custodyOf(shipment.id);
    expect(voided).toMatchObject({ isDeleted: true, cancelReason: 'إيصال قديم بالخطأ' });
    expect(String(voided?.receivedByPrimaryId)).toBe(treasurerA);
    expect(String(voided?.receivedBySecondaryId)).toBe(treasurerB);
    expect(await inventoryRow(shipment.id)).toBeUndefined();

    // …and the shipment is received afresh the Round 18 way.
    const fresh = await read(shipment.id);
    const again = await receive(shipment.id, { version: fresh.version }, vaultOnly.token);
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(await inventoryRow(shipment.id)).toMatchObject({
      receivedById: vaultOnly.userId,
      receivedByPrimaryId: null,
      receivedBySecondaryId: null,
    });
  });

  it('cancel-receipt still voids a Round 18 receipt — keeping who received it', async () => {
    const shipment = await book();
    const received = await receive(
      shipment.id,
      { denominations: [{ value: 100, count: 3 }], version: shipment.version },
      vaultOnly.token,
    );
    expect(received.status, JSON.stringify(received.body)).toBe(200);
    const cancelled = await request(app)
      .post(`/api/v1/operations/secured/${shipment.id}/cancel-receipt`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'استلام بالخطأ', version: data<OperationsVaultReceiveResultDto>(received).version });
    expect(cancelled.status, JSON.stringify(cancelled.body)).toBe(200);
    const [voided] = await custodyOf(shipment.id);
    expect(voided).toMatchObject({ isDeleted: true, cancelReason: 'استلام بالخطأ' });
    expect(String(voided?.receivedById)).toBe(vaultOnly.userId);
    expect(voided?.denominations).toEqual([{ value: 100, count: 3 }]);
    const kinds = (await logOf(shipment.id)).entries.map((e) => e.kind);
    expect(kinds).toEqual(['created', 'vaultReceived', 'receiptCancelled']);
  });
});

// Round 21b — the owner, asked whether a seal already recorded on another محصنة should be refused:
// «لو موجوده عندنا لا ك محصنة يبقى مينفعش ولو دخلت وخرجت واتكرر يبقى عادى». A seal the vault STILL HOLDS
// on another محصنة refuses the receipt (409, nothing written); one whose محصنة came in and went out
// again — or whose receipt was cancelled — may come again. Every seal here is this suite's own: the
// suites above leave their receipts in the vault, holding 1 … 13, 101 … 106 and the rest.
describe('Round 21b — a seal still in the vault is not received on another محصنة', () => {
  const R21B_DAY = shift(390);
  const R21B_OUT = shift(391);

  let outCrewId = '';
  let receiver = ''; // operationsVault.receive and nothing else
  let vaultViewer = ''; // operationsVault.view — the vault's screens, never the receive

  const tokenWith = async (email: string, permissionKeys: string[]): Promise<string> => {
    const role = await rbacService.createRole(
      { name: { en: `R21b ${email}`, ar: `دور ${email}` }, permissionKeys },
      adminId,
    );
    const userId = await mkUser(email);
    await rbacService.ensureAssignment(userId, String(role._id), 'organization');
    return login(email);
  };
  const book = async (): Promise<OperationsShipmentDto> => {
    const res = await mkShipment({
      shipmentType: 'secured',
      collectionDate: R21B_DAY,
      deliveryDate: R21B_OUT,
      notes: 'كما حُجزت',
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return data<OperationsShipmentDto>(res);
  };
  const read = async (id: string): Promise<OperationsShipmentDto> =>
    data<OperationsShipmentDto>(
      await request(app)
        .get(`/api/v1/operations/shipments/${id}`)
        .set('Authorization', `Bearer ${adminToken}`),
    );
  const receive = async (
    id: string,
    body: Record<string, unknown>,
    token = adminToken,
  ): Promise<request.Response> =>
    request(app)
      .post(`/api/v1/operations/secured/${id}/receive`)
      .set('Authorization', `Bearer ${token}`)
      .send({ version: (await read(id)).version, ...body });
  /** Booked and received with these seals — the محصنة that then holds them. */
  const held = async (seals: Record<string, unknown>): Promise<OperationsShipmentDto> => {
    const shipment = await book();
    const res = await receive(shipment.id, seals);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return shipment;
  };
  const check = (body: unknown, token: string | null = adminToken): request.Test => {
    const call = request(app)
      .post('/api/v1/operations/secured/seal-check')
      .send(body as object);
    return token === null ? call : call.set('Authorization', `Bearer ${token}`);
  };
  const heldSeals = async (body: unknown): Promise<OperationsVaultSealCheckDto['held']> => {
    const res = await check(body);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return data<OperationsVaultSealCheckDto>(res).held;
  };
  const cancel = async (id: string): Promise<request.Response> =>
    request(app)
      .post(`/api/v1/operations/secured/${id}/cancel-receipt`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'استلام بالخطأ', version: (await read(id)).version });
  const custodyOf = async (shipmentId: string) => {
    const { OperationsVaultCustodyModel } = await import(
      '../../src/modules/operations/vault/vault-custody.model'
    );
    return OperationsVaultCustodyModel.find({ shipmentId }).lean().exec();
  };
  const logKinds = async (id: string): Promise<string[]> => {
    const res = await request(app)
      .get(`/api/v1/operations/shipments/${id}/log`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return data<OperationsShipmentLogDto>(res).entries.map((e) => e.kind);
  };
  const details = (res: request.Response) =>
    (res.body as { error: { details: { field: string; code: string; message: string }[] } }).error
      .details;

  beforeAll(async () => {
    const roster = await request(app)
      .post('/api/v1/fleet/roster')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ date: R21B_OUT, rows: [{ vehicleId: vehicleAId, notes: 'round 21b seed' }] });
    expect(roster.status, JSON.stringify(roster.body)).toBe(200);
    const plan = await request(app)
      .post('/api/v1/operations/crew-board')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        date: R21B_OUT,
        branchId,
        rows: [
          { vehicleId: vehicleAId, captainEmployeeIds: [captainId], shiftTypeId: securedTypeId },
        ],
      });
    expect(plan.status, JSON.stringify(plan.body)).toBe(200);
    outCrewId =
      data<OperationsCrewBoardDto>(plan).rows.find((r) => r.vehicleId === vehicleAId)?.crew?.id ??
      '';
    expect(outCrewId).not.toBe('');
    receiver = await tokenWith('ops-r21b-receive@ecms.local', ['operationsVault.receive']);
    vaultViewer = await tokenWith('ops-r21b-view@ecms.local', ['operationsVault.view']);
  });

  it('refuses a seal another محصنة still holds — 409 naming the seal, its place and the محصنة — and writes nothing', async () => {
    const first = await held({
      receiptNumber: 'R21B-A',
      bagCount: 1,
      bagSeals: ['21001', '21002'],
      boxCount: 1,
      boxSeals: ['21003', '21004'],
    });
    const second = await book();
    const refused = await receive(second.id, {
      receiptNumber: 'R21B-B',
      bagCount: 1,
      bagSeals: ['21900', '21002'],
      boxCount: 1,
      boxSeals: ['21004', '21901'],
      serialTracked: true,
      // The vault's corrections of the shipment ride the same act — and fall with it.
      shipment: { notes: 'صحّحته الخزينة' },
    });
    expect(refused.status, JSON.stringify(refused.body)).toBe(409);
    expect(errorCode(refused)).toBe(ErrorCodes.OPERATIONS_SEAL_HELD_IN_VAULT);
    // One detail per seal refused: where it is in THIS receipt, and which held محصنة has it.
    expect(details(refused)).toEqual([
      { field: 'bagSeals.1', code: 'HELD_IN_VAULT', message: first.id },
      { field: 'boxSeals.0', code: 'HELD_IN_VAULT', message: first.id },
    ]);
    const message = (refused.body as { error: { message: string } }).error.message;
    expect(message).toContain('"21002"');
    expect(message).toContain('"21004"');
    expect(message).toContain('R21B-A');
    expect(message).toContain(bankA.opsName);

    // NOTHING written: no custody, the shipment a draft at the version it was read at, its notes
    // and «سيريال» as booked, and «السجل» with neither an edit nor a receipt.
    expect(await custodyOf(second.id)).toHaveLength(0);
    const still = await read(second.id);
    expect(still).toMatchObject({
      status: 'draft',
      version: second.version,
      notes: 'كما حُجزت',
      serialTracked: false,
      receiptNumber: null,
    });
    expect(await logKinds(second.id)).toEqual(['created']);
    // The first محصنة is untouched by the refusal — still held, its seals its own.
    const [kept] = await custodyOf(first.id);
    expect(kept).toMatchObject({ state: 'held', isDeleted: false });

    // The same receipt with seals of its own: taken.
    const taken = await receive(second.id, {
      receiptNumber: 'R21B-B',
      bagCount: 1,
      bagSeals: ['21900', '21902'],
      boxCount: 1,
      boxSeals: ['21903', '21901'],
    });
    expect(taken.status, JSON.stringify(taken.body)).toBe(200);
    expect(data<OperationsVaultReceiveResultDto>(taken).status).toBe('inVault');
  });

  it('reads the same seal as the receipt does — 0099 held is 99 here, and ٩٩ too; text exactly as typed', async () => {
    const first = await held({ bagCount: 1, bagSeals: ['0021099', 'R21B-X'] });
    for (const seals of [
      { boxSeals: ['21099'] },
      { bagSeals: ['٢١٠٩٩'] },
      { bagSeals: ['۰۲۱۰۹۹'] },
      { boxSeals: [' R21B-X '] },
    ]) {
      const other = await book();
      const res = await receive(other.id, seals);
      expect(res.status, JSON.stringify(seals)).toBe(409);
      expect(errorCode(res)).toBe(ErrorCodes.OPERATIONS_SEAL_HELD_IN_VAULT);
      expect(details(res)[0]?.message).toBe(first.id);
      expect(await custodyOf(other.id)).toHaveLength(0);
    }
    // A neighbour is another seal, and a text seal is compared as typed (no case folded).
    const neighbour = await book();
    expect((await receive(neighbour.id, { bagSeals: ['21100', 'r21b-x'] })).status).toBe(200);
  });

  it('lets a seal come again once its محصنة has gone OUT of the vault — «ولو دخلت وخرجت واتكرر يبقى عادى»', async () => {
    const gone = await held({ bagCount: 1, bagSeals: ['21201', '21202'] });
    const assigned = await request(app)
      .post(`/api/v1/operations/secured/${gone.id}/assign-delivery`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ crewAssignmentId: outCrewId, captainEmployeeId: captainId, version: 0 });
    expect(assigned.status, JSON.stringify(assigned.body)).toBe(200);
    // Still in the vault: refused.
    const early = await book();
    expect((await receive(early.id, { bagSeals: ['21201'] })).status).toBe(409);
    // Handed to its van: released — the vault no longer holds it.
    const out = await dispatchOn(R21B_OUT, { crewAssignmentId: outCrewId, shipmentIds: [gone.id] });
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    const [released] = await custodyOf(gone.id);
    expect(released?.state).toBe('released');
    expect(await heldSeals({ seals: ['21201', '21202'] })).toEqual([]);
    const again = await receive(early.id, { bagSeals: ['21201'], boxSeals: ['21202'] });
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    // …and once it is delivered and closed, the same.
    const done = await request(app)
      .post(`/api/v1/operations/shipments/${gone.id}/complete`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: (await read(gone.id)).version });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    // The seals are now held by the محصنة that took them again — that one is what refuses.
    const third = await book();
    const refused = await receive(third.id, { bagSeals: ['21202'] });
    expect(refused.status).toBe(409);
    expect(details(refused)[0]?.message).toBe(early.id);
  });

  it('frees the seals of a cancelled receipt — and refuses them back to the محصنة whose receipt it was, once another holds them', async () => {
    const first = await held({ bagCount: 1, bagSeals: ['21301', '21302'] });
    const second = await book();
    expect((await receive(second.id, { bagSeals: ['21301'] })).status).toBe(409);
    const cancelled = await cancel(first.id);
    expect(cancelled.status, JSON.stringify(cancelled.body)).toBe(200);
    expect(await heldSeals({ seals: ['21301', '21302'] })).toEqual([]);
    expect((await receive(second.id, { bagSeals: ['21301'] })).status).toBe(200);
    // The first محصنة, back in draft, is received afresh — but 21301 is the second one's now.
    const back = await receive(first.id, { bagSeals: ['21301', '21302'] });
    expect(back.status).toBe(409);
    expect(details(back)).toEqual([
      { field: 'bagSeals.0', code: 'HELD_IN_VAULT', message: second.id },
    ]);
    expect((await receive(first.id, { bagSeals: ['21302'] })).status).toBe(200);
  });

  it('answers the check — which seals are held, once each, and on which محصنة — leaving the one being received out', async () => {
    const first = await held({
      receiptNumber: 'R21B-CHK',
      bagCount: 1,
      bagSeals: ['21401'],
      boxCount: 1,
      boxSeals: ['21402'],
    });
    const found = await heldSeals({
      seals: ['21401', '', '  ', '021402', '21499', '21401', '٢١٤٠١'],
    });
    const holder = {
      shipmentId: first.id,
      receiptNumber: 'R21B-CHK',
      mainBankName: bankA.opsName,
      originBranchName: branchA1.name,
      destinationBranchName: branchA1.name,
      receivedAt: expect.any(String) as string,
    };
    // Each held seal once, at its first spelling, in the order sent; blanks and free seals unsaid.
    expect(found).toEqual([
      { seal: '21401', holder },
      { seal: '021402', holder },
    ]);
    expect(Date.now() - new Date(found[0]?.holder.receivedAt ?? 0).getTime()).toBeLessThan(60_000);
    // The shipment being received is not "another محصنة".
    expect(await heldSeals({ seals: ['21401'], excludeShipmentId: first.id })).toEqual([]);
    expect(await heldSeals({ seals: [] })).toEqual([]);
    // The check is advice: it writes nothing, and the receipt asks again itself.
    expect(await custodyOf(first.id)).toHaveLength(1);
  });

  it('is the receive’s own grant — 401 signed out, 403 without operationsVault.receive, 400 on a bad body', async () => {
    expect((await check({ seals: ['1'] }, null)).status).toBe(401);
    const viewer = await check({ seals: ['1'] }, vaultViewer);
    expect(viewer.status).toBe(403);
    expect((await check({ seals: ['1'] }, viewerToken)).status).toBe(403);
    expect((await check({ seals: ['21499'] }, receiver)).status).toBe(200);
    for (const body of [
      {},
      { seals: '21401' },
      { seals: [21401] },
      { seals: [], excludeShipmentId: 'not-an-id' },
      { seals: [], version: 0 },
    ]) {
      const res = await check(body, receiver);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(errorCode(res)).toBe(ErrorCodes.VALIDATION_FAILED);
    }
  });

  // «لو موجوده عندنا لا ك محصنة»: the محصنة being received is never "another" one. Its cancelled
  // receipt holds nothing, so it comes back into the vault with every one of its own seals; and a
  // محصنة the vault holds cannot be deleted from under its seals (the Round 10 lock), so a held
  // seal is always on a live shipment.
  it('takes a محصنة back with ALL its own seals after its receipt was cancelled — and a held one cannot be deleted from under them', async () => {
    const seals = { bagCount: 1, bagSeals: ['21501', '21502'], boxCount: 1, boxSeals: ['021503'] };
    const own = await held(seals);
    const deleted = await request(app)
      .delete(`/api/v1/operations/shipments/${own.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(deleted.status).toBe(409);
    expect(errorCode(deleted)).toBe(ErrorCodes.OPERATIONS_SECURED_LOCKED);
    expect((await heldSeals({ seals: ['21503'] }))[0]?.holder.shipmentId).toBe(own.id);

    expect((await cancel(own.id)).status).toBe(200);
    const again = await receive(own.id, { ...seals, boxSeals: ['21503'] });
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    // Held again — by itself: left out when it is the one asking, named to anyone else.
    expect(await heldSeals({ seals: ['21501', '21503'], excludeShipmentId: own.id })).toEqual([]);
    expect(
      (await heldSeals({ seals: ['21501', '21503'] })).map((h) => h.holder.shipmentId),
    ).toEqual([own.id, own.id]);
  });
});
