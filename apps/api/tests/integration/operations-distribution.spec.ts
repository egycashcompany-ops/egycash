// Round 12 over real HTTP, real RBAC and a real database:
//
//   «توزيع المحصنات» — `GET`/`POST /operations/secured/distribution`: «المحصنة اللى يومها هتخرج هتظهر
//     تلقائى فى شاشة توزيع المحصنات هيكون فيها العربيه اللى اتحط عليها القادة والاخصائين والاتجاه …
//     وهشد المحصنة احطها على العربيه او المحصنة اللى نفس الاتجاه بتاع العربيه تتحط تلقائى ولما يحفظ».
//   «تسليم المحصنات» — the same read for the vault, then the existing dispatch per van: «بس لما يدوس
//     تسليم المحصنات هتتسلم ساعتها وخلاص مش هتبقى ف الخزنة».
//   «سجل الخزينة» — «سجل الشحنات» for the محصنات alone (`type=secured` on the history and the deleted
//     list), under «تقرير الخزينة»: what the vault holds NOW, per bank (`GET /reports/vault/held`).
//
// Every day here is RELATIVE and in the future (the boards refuse a past day, and the Fleet roster
// plans the future), far from every other suite's fixture days — each integration file boots its own
// database, so nothing here can collide with another file's rows anyway. The one exception is the
// OVERDUE fixtures: «متأخرة» means the delivery day has PASSED (before today), and nothing books or
// plans a past day, so they are booked and planned on EARLY and then the clock is played forward
// for them — their dates, and EARLY's operating day, moved to PAST in the database.
//
// The vault's «تسليم» is today's only (`OPERATIONS_DISPATCH_NOT_TODAY`, Round 17), so a van of DAY or
// SOON is handed over ON ITS DAY: `dispatchOn` sets the clock to that morning for the one call. The
// last suite plans van 4 on TODAY and TOMORROW (Cairo) — the real clock, both sides of the rule —
// and then moves the clock to 00:30 Cairo on TOMORROW, where UTC still says TODAY.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { type Types } from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type Express } from 'express';
import {
  ErrorCodes,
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
  type OperationsDeletedShipmentsDto,
  type OperationsMobileDayDto,
  type OperationsSecuredDispatchBoardDto,
  type OperationsSecuredDistributionDto,
  type OperationsSecuredDistributionRowDto,
  type OperationsSecuredDistributionSaveDto,
  type OperationsShipmentDto,
  type OperationsShipmentHistoryDto,
  type OperationsShipmentLogDto,
  type OperationsVaultHeldReportDto,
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
import { OperationsShipmentAssignmentModel } from '../../src/modules/operations/shipments/shipment-assignment.model';
import { operationsShipmentAssignmentRepository } from '../../src/modules/operations/shipments/shipment-assignment.repository';
import { OperationsShipmentModel } from '../../src/modules/operations/shipments/shipment.model';
import { OperationsVaultCustodyModel } from '../../src/modules/operations/vault/vault-custody.model';
import { type AuthContext } from '../../src/shared/types';

const PASSWORD = 'Str0ng#Pass!';
let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminId = '';
let adminToken = '';
let viewerToken = ''; // operationsShipment.view only — reads the screen, may not save it
let vaultToken = ''; // operationsVault.view + dispatch — «تسليم المحصنات», no crew plan, no save
const VAULT_EMAIL = 'ops-r12-vault@ecms.local';
let nobodyToken = ''; // an Operations grant that is neither of the screen's
const seenEvents: { name: string; payload: unknown }[] = [];

const shift = (days: number): string => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const COLLECT = shift(40);
/** Where the overdue ones are booked and planned before their dates are moved to PAST. */
const EARLY = shift(41);
/**
 * YESTERDAY on the Cairo calendar — the day the overdue ones were due: it has passed, so on every
 * screen from today on they are «متأخرة».
 */
const PAST = addDaysYmd(cairoYmd(new Date()), -1);
/**
 * A day AFTER today and BEFORE DAY, with a van of its own. A shipment in the vault due on it is
 * NOT late on DAY's screen — it is SOON's, on SOON's van — and is not listed there.
 */
const SOON = shift(42);
/** THE distribution day. */
const DAY = shift(43);
/** Another day with its own vans — a crew row of it is refused on DAY's save. */
const OTHER = shift(44);
/** A day with no vans planned at all. */
const EMPTY = shift(46);
const iso = (ymd: string): string => `${ymd}T00:00:00.000Z`;

let branchId = '';
/**
 * The fixture's «التشغيل» item «نقل أموال» — every van here runs it, so each is a cash van of the
 * fixture branch, the only vans the crew board per branch offers and saves
 * (docs/12-planning/atm-crew-board.md D3, App. C.1).
 */
let cashOperationId = '';
let departmentId = '';
let jobTitleId = '';
let typeId = '';
let bankA: OperationsBankDto;
let bankB: OperationsBankDto;
let branchA: OperationsBankBranchDto;
let branchB: OperationsBankBranchDto;
let egp: OperationsCurrencyDto;

let capA = '';
let capB = '';
let capC = '';
let spec1 = '';
let spec2 = '';
let van1 = ''; // OPS-D1 — two captains (A, B), «المعادي - حلوان»
let van2 = ''; // OPS-D2 — captain C, «الهرم»
let van3 = ''; // OPS-D3 — NO captain, «المعادي»: listed, never proposed, never placeable
let crew1 = '';
let crew2 = '';
let crew3 = '';
let earlyCrew = '';
let soonCrew = '';
let otherCrew = '';
/**
 * Round 25 — the seeded «محصنة» type: «توزيع المحصنات» lists only the crew rows of that type, so
 * every row this file plans is of it unless a case says otherwise (`planDay`, `crewBoard`).
 */
let securedTypeId = '';

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-ops-distribution-test-${Date.now()}`;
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

const waitFor = async (predicate: () => boolean, ms = 2000): Promise<void> => {
  const deadline = Date.now() + ms;
  while (!predicate() && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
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
  return data<{ accessToken: string }>(res).accessToken;
};

const tokenWith = async (email: string, permissionKeys: string[]): Promise<string> => {
  const role = await rbacService.createRole(
    { name: { en: `R12 ${email}`, ar: `دور ${email}` }, permissionKeys },
    adminId,
  );
  const userId = await mkUser(email);
  await rbacService.ensureAssignment(userId, String(role._id), 'organization');
  return login(email);
};

let nid = 0;
let phone = 61_000_000;
const mkEmployee = async (fullNameAr: string): Promise<string> => {
  nid += 1;
  phone += 1;
  const res = await request(app)
    .post('/api/v1/hr/employees/direct')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      personal: {
        identity: {
          fullNameAr,
          nationalId: `290010101${String(80_000 + nid).padStart(5, '0')}`,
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

/**
 * A CAPTAIN — ticked «قائد» on «متطلبات الطاقم», through that screen's own route. Round 23: «ممنوع
 * ان اعين قائد مكان اخصائى والعكس الا فى حالة انه قائد اخصائى» — the captain's slot takes a captain
 * only, and nobody ticked is a specialist; every captain this file seats is made one.
 */
const mkCaptain = async (fullNameAr: string): Promise<string> => {
  const employeeId = await mkEmployee(fullNameAr);
  const res = await request(app)
    .put(`/api/v1/operations/crew-board/requirements/${employeeId}`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ isCaptain: true });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return employeeId;
};

/**
 * A SPECIALIST — ticked «أخصائي» on «متطلبات الطاقم». §20 (docs/12-planning/atm-crew-board.md): the
 * role is only the one marked, and somebody marked neither takes no slot newly.
 */
const mkSpecialist = async (fullNameAr: string): Promise<string> => {
  const employeeId = await mkEmployee(fullNameAr);
  const res = await request(app)
    .put(`/api/v1/operations/crew-board/requirements/${employeeId}`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ isSpecialist: true });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return employeeId;
};

const mkVehicle = async (code: string): Promise<string> => {
  const res = await request(app)
    .post('/api/v1/fleet/vehicles')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      code,
      typeId,
      plateNumber: `ت ز ${code.slice(-1)}`,
      chassisNumber: `${code}-CH`,
      motorNumber: `${code}-MO`,
      joinedAt: '2024-01-01T00:00:00.000Z',
      licenseExpiresAt: '2027-01-01T00:00:00.000Z',
      branchId,
      operationId: cashOperationId,
    });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return data<FleetVehicleDto>(res).id;
};

/** Put vans on the Fleet roster for a day, then plan their cash crews; the crew row id per van. */
const planDay = async (
  date: string,
  rows: {
    vehicleId: string;
    captainEmployeeIds?: string[];
    specialist1EmployeeIds?: string[];
    specialist2EmployeeIds?: string[];
    direction?: string;
    plannedTime?: string;
    /** Round 25 — the row's «النوع»; the «محصنة» type unless given (null: no type). */
    shiftTypeId?: string | null;
  }[],
): Promise<Map<string, string>> => {
  const roster = await request(app)
    .post('/api/v1/fleet/roster')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ date, rows: rows.map((r) => ({ vehicleId: r.vehicleId, notes: 'round 12 seed' })) });
  expect(roster.status, JSON.stringify(roster.body)).toBe(200);
  const plan = await request(app)
    .post('/api/v1/operations/crew-board')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ date, branchId, rows: rows.map((r) => ({ shiftTypeId: securedTypeId, ...r })) });
  expect(plan.status, JSON.stringify(plan.body)).toBe(200);
  const ids = new Map<string, string>();
  for (const row of data<OperationsCrewBoardDto>(plan).rows) {
    if (row.crew !== null) ids.set(row.vehicleId, row.crew.id);
  }
  return ids;
};

let booked = 0;
/** A محصنة of bank A (or another), due out on `deliveryDate`, in the area given. */
const book = async (
  deliveryDate: string,
  areaName: string | null,
  over: Record<string, unknown> = {},
): Promise<OperationsShipmentDto> => {
  booked += 1;
  const res = await request(app)
    .post('/api/v1/operations/shipments')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      shipmentType: 'secured',
      mainBankId: bankA.id,
      originBranchId: branchA.id,
      destinationBranchId: branchA.id,
      areaName,
      lines: [{ currencyId: egp.id, amount: 1000 + booked }],
      collectionDate: COLLECT,
      deliveryDate,
      ...over,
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

/** The desk's pickup ✓ then the vault's ✓ — the shipment is IN THE VAULT. */
const intoVault = async (id: string, bags = 2): Promise<void> => {
  const picked = await request(app)
    .post(`/api/v1/operations/secured/${id}/pickup`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ version: (await read(id)).version });
  expect(picked.status, JSON.stringify(picked.body)).toBe(200);
  const received = await request(app)
    .post(`/api/v1/operations/secured/${id}/receive`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      receiptNumber: `R12-${id.slice(-6)}`,
      bagCount: bags,
      version: (await read(id)).version,
    });
  expect(received.status, JSON.stringify(received.body)).toBe(200);
};

const assignDelivery = async (id: string, crewAssignmentId: string, captainEmployeeId: string) => {
  const res = await request(app)
    .post(`/api/v1/operations/secured/${id}/assign-delivery`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ crewAssignmentId, captainEmployeeId, version: 0 });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
};

/** The vault's release — `POST /operations/secured/dispatch` — sent NOW, with the token given. */
const dispatch = (
  body: { crewAssignmentId: string; shipmentIds: string[] },
  token = adminToken,
): request.Test =>
  request(app)
    .post('/api/v1/operations/secured/dispatch')
    .set('Authorization', `Bearer ${token}`)
    .send(body);

/** `dispatchOn`'s sign-ins, one per person and moved clock, so the sign-in limit never bites. */
const tokensOnDay = new Map<string, string>();

/**
 * The same release sent ON THE VAN'S OWN DAY.
 *
 * The server releases a van of TODAY only (`OPERATIONS_DISPATCH_NOT_TODAY`), and DAY and SOON are
 * days still to come — they have to be: SOON sits between today and DAY, and the roster plans no
 * past day. So a case that sends one of their vans out does it the way the vault does: on that day.
 * The clock is set to 10:00 that morning in Cairo (or `minutesIn` past that day's Cairo midnight)
 * for this one call and put back after it, whatever the call answered.
 *
 * Two things do not survive the jump, and are handled here rather than in every case:
 *   · the suite's tokens expire long before that day, so the call carries a token signed at that
 *     hour (one per person and moved clock, kept for the next call at the same time);
 *   · Mongoose judges the connection by how long ago its last heartbeat was, read on the same moved
 *     clock, and would call a healthy connection dead and hold every query. The stamp is cleared
 *     going in and coming out; the next heartbeat writes it again.
 */
const dispatchOn = async (
  day: string,
  body: { crewAssignmentId: string; shipmentIds: string[] },
  email = 'ops-r12-admin@ecms.local',
  minutesIn = 10 * 60,
): Promise<request.Response> => {
  const connection = OperationsShipmentModel.db as unknown as { _lastHeartbeatAt: number | null };
  vi.useFakeTimers({
    toFake: ['Date'],
    now: new Date(cairoDayStart(day).getTime() + minutesIn * 60_000),
    shouldAdvanceTime: true,
  });
  connection._lastHeartbeatAt = null;
  try {
    // Keyed by the time too: a token signed at 10:00 is not one to show at 00:30 the same day.
    const key = `${email} ${day} ${minutesIn}`;
    let token = tokensOnDay.get(key);
    if (token === undefined) {
      token = await login(email);
      tokensOnDay.set(key, token);
    }
    return await dispatch(body, token);
  } finally {
    vi.useRealTimers();
    connection._lastHeartbeatAt = null;
  }
};

const distribution = (query = '', token = adminToken): Promise<request.Response> =>
  request(app)
    .get(`/api/v1/operations/secured/distribution${query}`)
    .set('Authorization', `Bearer ${token}`);
const viewOf = async (
  date = DAY,
  token = adminToken,
): Promise<OperationsSecuredDistributionDto> => {
  const res = await distribution(`?date=${date}`, token);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return data<OperationsSecuredDistributionDto>(res);
};
const rowOf = async (id: string): Promise<OperationsSecuredDistributionRowDto | undefined> =>
  (await viewOf()).shipments.find((s) => s.id === id);

interface Change {
  shipmentId: string;
  crewAssignmentId: string | null;
  captainEmployeeId: string | null;
  version: number | null;
}
const save = (changes: Change[], date = DAY, token = adminToken): Promise<request.Response> =>
  request(app)
    .post('/api/v1/operations/secured/distribution')
    .set('Authorization', `Bearer ${token}`)
    .send({ date, changes });
/** A change as the screen sends it: the row's own `deliveryLegVersion` read just now. */
const place = async (
  shipmentId: string,
  crewAssignmentId: string | null,
  captainEmployeeId: string | null,
): Promise<Change> => ({
  shipmentId,
  crewAssignmentId,
  captainEmployeeId,
  version: (await rowOf(shipmentId))?.deliveryLegVersion ?? null,
});

const logOf = async (id: string): Promise<OperationsShipmentLogDto> =>
  data<OperationsShipmentLogDto>(
    await request(app)
      .get(`/api/v1/operations/shipments/${id}/log`)
      .set('Authorization', `Bearer ${adminToken}`),
  );
const deliveryLegOf = (shipmentId: string) =>
  OperationsShipmentAssignmentModel.findOne({ shipmentId, leg: 'delivery', isDeleted: false })
    .lean()
    .exec();

// The shipments of DAY's screen and around it.
let dueDraft = ''; // draft, due on DAY, «المعادى» → proposed onto van 1 only (van 3 has no captain)
let dueVault = ''; // in the vault, due on DAY, «الهرم» → van 2
let dueVault2 = ''; // in the vault, due on DAY, «حلوان» → van 1
let dueNowhere = ''; // in the vault, due on DAY, «الدقي» → no van
let overdueWithLeg = ''; // in the vault, due on PAST, its leg on PAST's van — «متأخرة»
let overdueNoLeg = ''; // in the vault, due on PAST, no leg — «متأخرة»
let overdueDraft = ''; // draft due on PAST — not in the vault, so not DAY's: never listed, refused
let heldSoon = ''; // in the vault, due on SOON, on SOON's van — not late: SOON's, never DAY's
let otherDayDraft = ''; // draft due on OTHER — not DAY's
let alreadyOut = ''; // due on DAY, dispatched on van 2 — gone from the vault
let daily = ''; // a daily shipment — not a محصنة at all

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();
  for (const name of Object.values(OperationsEvents)) {
    subscribe(name, `test.r12.${name}`, (envelope) => {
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
  adminId = await mkUser('ops-r12-admin@ecms.local');
  await rbacService.ensureAssignment(adminId, String(superAdmin._id), 'organization');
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
  adminToken = await login('ops-r12-admin@ecms.local');
  viewerToken = await tokenWith('ops-r12-viewer@ecms.local', ['operationsShipment.view']);
  vaultToken = await tokenWith(VAULT_EMAIL, ['operationsVault.view', 'operationsVault.dispatch']);
  nobodyToken = await tokenWith('ops-r12-crew@ecms.local', ['operationsCrew.view']);

  const branchRes = await request(app)
    .post('/api/v1/platform/branches')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ code: '81', name: { ar: 'فرع التوزيع', en: 'Distribution Branch' } });
  expect(branchRes.status).toBe(201);
  branchId = data<{ id: string }>(branchRes).id;
  const dept = await request(app)
    .post('/api/v1/platform/departments')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ code: 'OPS-R12', name: { ar: 'نقل الأموال', en: 'Cash Transfer' }, branchId });
  expect(dept.status).toBe(201);
  departmentId = data<{ id: string }>(dept).id;
  const title = await request(app)
    .post('/api/v1/platform/job-titles')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ code: 'OPS-R12', name: { ar: 'أخصائي عمليات', en: 'Ops Specialist' }, jobGrade: 'G1' });
  expect(title.status).toBe(201);
  jobTitleId = data<{ id: string }>(title).id;
  const type = await request(app)
    .post('/api/v1/fleet/vehicle-types')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      name: { ar: 'مصفحة توزيع', en: 'Distribution Armored' },
      maintenanceIntervalKm: 10_000,
    });
  expect(type.status).toBe(201);
  typeId = data<FleetVehicleTypeDto>(type).id;
  const operation = await request(app)
    .post('/api/v1/fleet/catalog-items')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ kind: 'operation', name: { ar: 'نقل أموال', en: 'Cash transfer' } });
  expect(operation.status, JSON.stringify(operation.body)).toBe(201);
  cashOperationId = data<{ id: string }>(operation).id;

  // Round 25 — the seeded «محصنة» type (the boot seeds the legacy nine).
  const types = await request(app)
    .get('/api/v1/operations/shift-types?page=1&pageSize=100')
    .set('Authorization', `Bearer ${adminToken}`);
  expect(types.status, JSON.stringify(types.body)).toBe(200);
  securedTypeId =
    data<{ id: string; name: string }[]>(types).find((type) => type.name === 'محصنة')?.id ?? '';
  expect(securedTypeId).not.toBe('');

  // Created out of code order, so the screen's van-code order is the server's doing.
  van3 = await mkVehicle('OPS-D3');
  van1 = await mkVehicle('OPS-D1');
  van2 = await mkVehicle('OPS-D2');
  capA = await mkCaptain('قائد أول');
  capB = await mkCaptain('قائد ثان');
  capC = await mkCaptain('قائد ثالث');
  spec1 = await mkSpecialist('أخصائي أول');
  spec2 = await mkSpecialist('أخصائي ثان');

  // The areas the vans head for — since Round 20 a crew row's «الاتجاه» must name ACTIVE operations
  // areas («لازم اختار من الاتجاهات اللى موجوده بتاعت البنوك»); «المعادي - حلوان» names two.
  for (const name of ['المعادي', 'حلوان', 'الهرم']) {
    const areaRes = await request(app)
      .post('/api/v1/operations/areas')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name });
    expect(areaRes.status, JSON.stringify(areaRes.body)).toBe(201);
  }

  const dayCrews = await planDay(DAY, [
    {
      vehicleId: van1,
      captainEmployeeIds: [capA, capB],
      specialist1EmployeeIds: [spec1],
      direction: 'المعادي - حلوان',
      plannedTime: '08:00',
    },
    { vehicleId: van2, captainEmployeeIds: [capC], direction: 'الهرم' },
    { vehicleId: van3, specialist2EmployeeIds: [spec2], direction: 'المعادي' },
  ]);
  crew1 = dayCrews.get(van1) ?? '';
  crew2 = dayCrews.get(van2) ?? '';
  crew3 = dayCrews.get(van3) ?? '';
  expect([crew1, crew2, crew3].every((id) => id !== '')).toBe(true);
  earlyCrew =
    (await planDay(EARLY, [{ vehicleId: van1, captainEmployeeIds: [capA] }])).get(van1) ?? '';
  soonCrew =
    (
      await planDay(SOON, [{ vehicleId: van2, captainEmployeeIds: [capC], direction: 'الهرم' }])
    ).get(van2) ?? '';
  otherCrew =
    (await planDay(OTHER, [{ vehicleId: van2, captainEmployeeIds: [capC] }])).get(van2) ?? '';

  const bankRes = await request(app)
    .post('/api/v1/operations/banks')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ code: 1, name: { ar: 'البنك الأهلي', en: 'NBE' }, opsName: 'الأهلي' });
  bankA = data<OperationsBankDto>(bankRes);
  const bankBRes = await request(app)
    .post('/api/v1/operations/banks')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ code: 2, name: { ar: 'بنك مصر', en: 'Banque Misr' }, opsName: 'مصر' });
  bankB = data<OperationsBankDto>(bankBRes);
  branchA = data<OperationsBankBranchDto>(
    await request(app)
      .post('/api/v1/operations/bank-branches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ bankId: bankA.id, name: 'فرع المعادي', code: 'A-1', opsAreaName: 'المعادي' }),
  );
  branchB = data<OperationsBankBranchDto>(
    await request(app)
      .post('/api/v1/operations/bank-branches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ bankId: bankB.id, name: 'فرع الهرم', code: 'B-1', opsAreaName: 'الهرم' }),
  );
  egp = data<OperationsCurrencyDto>(
    await request(app)
      .post('/api/v1/operations/currencies')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'EGP', name: 'مصري', legacyAliases: ['مصري', 'جنيه', 'EGP'] }),
  );

  dueDraft = (await book(DAY, 'المعادى')).id;
  dueVault = (await book(DAY, 'الهرم')).id;
  await intoVault(dueVault);
  dueVault2 = (await book(DAY, 'حلوان')).id;
  await intoVault(dueVault2);
  dueNowhere = (await book(DAY, 'الدقي')).id;
  await intoVault(dueNowhere);
  overdueWithLeg = (await book(EARLY, 'المعادي')).id;
  await intoVault(overdueWithLeg);
  await assignDelivery(overdueWithLeg, earlyCrew, capA);
  overdueNoLeg = (await book(EARLY, 'الهرم')).id;
  await intoVault(overdueNoLeg);
  overdueDraft = (await book(EARLY, 'المعادي')).id;
  // …and their day passes: due on PAST (collected then too), EARLY's operating day — the van
  // overdueWithLeg was put on — becoming PAST's. The API books and plans no past day, so the clock
  // is played forward here, in the database.
  await OperationsShipmentModel.updateMany(
    { _id: { $in: [overdueWithLeg, overdueNoLeg, overdueDraft] } },
    { $set: { collectionDate: new Date(iso(PAST)), deliveryDate: new Date(iso(PAST)) } },
  ).exec();
  await OperationsShipmentModel.db
    .collection('operations_days')
    .updateOne({ date: new Date(iso(EARLY)) }, { $set: { date: new Date(iso(PAST)) } });
  heldSoon = (await book(SOON, 'الهرم')).id;
  await intoVault(heldSoon);
  await assignDelivery(heldSoon, soonCrew, capC);
  otherDayDraft = (await book(OTHER, 'الهرم')).id;
  alreadyOut = (await book(DAY, 'الهرم')).id;
  await intoVault(alreadyOut);
  await assignDelivery(alreadyOut, crew2, capC);
  const out = await dispatchOn(DAY, { crewAssignmentId: crew2, shipmentIds: [alreadyOut] });
  expect(out.status, JSON.stringify(out.body)).toBe(200);
  const dailyRes = await request(app)
    .post('/api/v1/operations/shipments')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      shipmentType: 'daily',
      mainBankId: bankA.id,
      originBranchId: branchA.id,
      destinationBranchId: branchA.id,
      lines: [{ currencyId: egp.id, amount: 500 }],
      collectionDate: DAY,
    });
  expect(dailyRes.status, JSON.stringify(dailyRes.body)).toBe(201);
  daily = data<OperationsShipmentDto>(dailyRes).id;
}, 300_000);

afterAll(async () => {
  await disconnectMongo();
  await replSet?.stop();
});

describe('«توزيع المحصنات» — GET /operations/secured/distribution', () => {
  // REWRITTEN in Round 30 — it was «opens on TODAY in Cairo, and refuses a day that has passed»
  // (422 `OPERATIONS_DISTRIBUTION_DAY_IN_PAST` on the read). The owner: «عاوز هنا يقدر يجيب اليوم
  // اللى قبله ك رؤيى بس ميقدرش يعدل عليه او يعمل حاجه ك سجل يعنى» — a past day now OPENS, as its
  // record (`past`); the save still refuses it (the «Round 30» suite at the end of this file).
  it('opens on TODAY in Cairo — and a day that has passed as its record, not a refusal', async () => {
    const today = cairoYmd(new Date());
    const res = await distribution();
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const view = data<OperationsSecuredDistributionDto>(res);
    expect(view.date).toBe(iso(today));
    expect(view.today).toBe(iso(today));
    expect(view.past).toBe(false);
    expect((await viewOf()).past).toBe(false);

    const past = await distribution(`?date=${addDaysYmd(today, -1)}`);
    expect(past.status, JSON.stringify(past.body)).toBe(200);
    const record = data<OperationsSecuredDistributionDto>(past);
    expect(record.date).toBe(iso(addDaysYmd(today, -1)));
    expect(record.today).toBe(iso(today));
    expect(record.past).toBe(true);
    for (const bad of ['?date=', '?date=not-a-day', '?from=2026-11-01']) {
      expect((await distribution(bad)).status, bad).toBe(400);
    }
  });

  it('lists EVERY van of the day, in van-code order, with its crew and direction', async () => {
    const view = await viewOf();
    expect(view.date).toBe(iso(DAY));
    expect(view.crewPlanVisible).toBe(true);
    expect(view.crews.map((c) => c.vehicleCode)).toEqual(['OPS-D1', 'OPS-D2', 'OPS-D3']);
    const first = view.crews[0];
    expect(first).toMatchObject({
      crewAssignmentId: crew1,
      vehicleId: van1,
      direction: 'المعادي - حلوان',
      plannedTime: '08:00',
    });
    expect(first?.captains.map((p) => [p.employeeId, p.fullNameAr])).toEqual([
      [capA, 'قائد أول'],
      [capB, 'قائد ثان'],
    ]);
    expect(first?.specialist1.map((p) => p.employeeId)).toEqual([spec1]);
    expect(view.crews[2]).toMatchObject({ crewAssignmentId: crew3, captains: [] });
    // A day nobody planned has no vans, and still answers.
    expect((await viewOf(EMPTY)).crews).toEqual([]);
  });

  it('lists the day’s محصنات at any stage before dispatch, and the OVERDUE ones still in the vault', async () => {
    const view = await viewOf();
    const ids = view.shipments.map((s) => s.id);
    expect(ids.sort()).toEqual(
      [dueDraft, dueVault, dueVault2, dueNowhere, overdueWithLeg, overdueNoLeg].sort(),
    );
    // Never: a draft due on another day (overdue or not), a dispatched one, a daily one — nor one
    // in the vault due between today and DAY: it is not late, it is its own day's.
    for (const out of [overdueDraft, otherDayDraft, alreadyOut, daily, heldSoon]) {
      expect(ids).not.toContain(out);
    }
    // The overdue lead.
    expect(
      view.shipments
        .slice(0, 2)
        .map((s) => s.id)
        .sort(),
    ).toEqual([overdueWithLeg, overdueNoLeg].sort());
    const draft = view.shipments.find((s) => s.id === dueDraft);
    expect(draft).toMatchObject({
      status: 'draft',
      securedStage: 'awaitingPickup',
      overdue: false,
      vaultReceivedAt: null,
      delivery: null,
      deliveryLegVersion: null,
      placedCrewAssignmentId: null,
      origin: expect.objectContaining({ bankName: 'الأهلي' }) as unknown,
    });
    const late = view.shipments.find((s) => s.id === overdueWithLeg);
    expect(late).toMatchObject({
      status: 'inVault',
      overdue: true,
      deliveryDate: iso(PAST),
      // Its leg rides its own (passed) day's van — not a van of this day, so it is unplaced here.
      delivery: {
        crewAssignmentId: earlyCrew,
        captainEmployeeId: capA,
        executionStatus: 'pending',
      },
      deliveryLegVersion: 0,
      placedCrewAssignmentId: null,
    });
    expect(late?.vaultReceivedAt).not.toBeNull();
  });

  it('calls «متأخرة» only a day that has PASSED — one due between today and the day is its own day’s', async () => {
    // heldSoon is in the vault, due on SOON (after today, before DAY) and on SOON's van. On DAY's
    // screen it is not late and not listed (above); were it, it would sit unplaced (its van is
    // SOON's), its area would propose it onto DAY's «الهرم» van, and one «حفظ» would pull it off
    // SOON's van and push its delivery to DAY.
    const onSoon = (await viewOf(SOON)).shipments;
    expect(onSoon.find((s) => s.id === heldSoon)).toMatchObject({
      status: 'inVault',
      overdue: false,
      deliveryDate: iso(SOON),
      placedCrewAssignmentId: soonCrew,
    });
    // The ones whose day has passed are late on every screen from today on — today's included.
    const late = (view: OperationsSecuredDistributionDto) =>
      view.shipments
        .filter((s) => s.overdue)
        .map((s) => s.id)
        .sort();
    const passed = [overdueWithLeg, overdueNoLeg].sort();
    expect(late(await viewOf(SOON))).toEqual(passed);
    expect(late(await viewOf(cairoYmd(new Date())))).toEqual(passed);
    expect(late(await viewOf())).toEqual(passed);

    // …and the save agrees with the read: DAY's van cannot take it.
    const res = await save([
      {
        shipmentId: heldSoon,
        crewAssignmentId: crew2,
        captainEmployeeId: capC,
        version: onSoon.find((s) => s.id === heldSoon)?.deliveryLegVersion ?? null,
      },
    ]);
    expect(res.status, JSON.stringify(res.body)).toBe(422);
    expect(errorOf(res).code).toBe(ErrorCodes.OPERATIONS_DISTRIBUTION_NOT_ON_DAY);
    expect(errorOf(res).details).toEqual([
      { field: 'shipmentId', code: 'SHIPMENT', message: heldSoon },
    ]);
    expect((await read(heldSoon)).deliveryDate).toBe(iso(SOON));
    expect(String((await deliveryLegOf(heldSoon))?.crewAssignmentId)).toBe(soonCrew);

    // It goes out on its own day's van, on that day — and so leaves the vault the reports below
    // count.
    const out = await dispatchOn(SOON, { crewAssignmentId: soonCrew, shipmentIds: [heldSoon] });
    expect(out.status, JSON.stringify(out.body)).toBe(200);
  });

  it('points each shipment at the vans its area’s direction names — a captainless van never', async () => {
    const view = await viewOf();
    const vansOf = (id: string) =>
      view.shipments.find((s) => s.id === id)?.directionCrewAssignmentIds;
    // «المعادى» folds to van 1's «المعادي»; van 3 says «المعادي» too but has no captain.
    expect(vansOf(dueDraft)).toEqual([crew1]);
    expect(vansOf(dueVault)).toEqual([crew2]);
    expect(vansOf(dueVault2)).toEqual([crew1]);
    expect(vansOf(dueNowhere)).toEqual([]);
  });

  it('opens for the vault too — vans and captains, the rest of the crew plan withheld', async () => {
    const view = await viewOf(DAY, vaultToken);
    expect(view.crewPlanVisible).toBe(false);
    expect(view.crews.map((c) => c.crewAssignmentId)).toEqual([crew1, crew2, crew3]);
    expect(view.crews[0]?.captains.map((p) => p.employeeId)).toEqual([capA, capB]);
    expect(view.crews[0]?.direction).toBe('المعادي - حلوان');
    for (const van of view.crews) {
      expect(van.specialist1).toEqual([]);
      expect(van.specialist2).toEqual([]);
      expect(van.drivers).toEqual([]);
    }
    expect(view.shipments).toHaveLength(6);
    // The shipment grant alone reads it too; a grant that is neither of the screen's does not.
    expect((await distribution(`?date=${DAY}`, viewerToken)).status).toBe(200);
    expect((await distribution(`?date=${DAY}`, nobodyToken)).status).toBe(403);
  });
});

describe('«حفظ» — POST /operations/secured/distribution', () => {
  it('is operationsShipment.edit’s — a reader of the screen, or the vault, may not save it', async () => {
    const change = await place(dueVault, crew2, capC);
    for (const token of [viewerToken, vaultToken, nobodyToken]) {
      expect((await save([change], DAY, token)).status).toBe(403);
    }
    expect(await deliveryLegOf(dueVault)).toBeNull();
  });

  it('places shipments on vans — a draft one too — in one request, each at the end of its captain’s route', async () => {
    const before = seenEvents.length;
    const res = await save([
      await place(dueVault, crew2, capC),
      await place(dueVault2, crew1, capA),
      // The van carries two captains; this one goes with the second.
      await place(dueDraft, crew1, capB),
    ]);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(data<OperationsSecuredDistributionSaveDto>(res)).toEqual({
      date: iso(DAY),
      changed: 3,
      rescheduled: 0,
    });

    const view = await viewOf();
    const row = (id: string) => view.shipments.find((s) => s.id === id);
    expect(row(dueVault)).toMatchObject({
      placedCrewAssignmentId: crew2,
      delivery: { crewAssignmentId: crew2, captainEmployeeId: capC, vehicleId: van2 },
      deliveryLegVersion: 0,
    });
    expect(row(dueVault2)?.delivery?.captainEmployeeId).toBe(capA);
    expect(row(dueDraft)).toMatchObject({
      status: 'draft',
      placedCrewAssignmentId: crew1,
      delivery: { captainEmployeeId: capB },
    });
    // The van a board row prints for an in-vault shipment is its delivery leg's.
    expect(row(dueVault)?.crew).toMatchObject({
      crewAssignmentId: crew2,
      captainName: 'قائد ثالث',
    });

    const legA = await deliveryLegOf(dueVault2);
    const legB = await deliveryLegOf(dueDraft);
    expect(legA?.sequence).toBe(1);
    expect(legB?.sequence).toBe(1); // capB's own list on the day

    await waitFor(
      () =>
        seenEvents.slice(before).filter((e) => e.name === OperationsEvents.SecuredLegAssigned)
          .length >= 3,
    );
    expect(
      seenEvents
        .slice(before)
        .filter((e) => e.name === OperationsEvents.SecuredLegAssigned)
        .map((e) => (e.payload as { shipmentId: string }).shipmentId)
        .sort(),
    ).toEqual([dueVault, dueVault2, dueDraft].sort());

    // «السجل» — the crew assigned on the delivery leg.
    const entry = (await logOf(dueVault2)).entries.find((e) => e.kind === 'crewAssigned');
    expect(entry).toMatchObject({
      leg: 'delivery',
      changes: expect.arrayContaining([
        { field: 'captain', old: null, new: 'قائد أول' },
      ]) as unknown,
    });
  });

  it('switches the captain on a two-captain van, and re-seats the stop in the new captain’s route', async () => {
    const res = await save([await place(dueDraft, crew1, capA)]);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(data<OperationsSecuredDistributionSaveDto>(res).changed).toBe(1);
    const leg = await deliveryLegOf(dueDraft);
    expect(String(leg?.captainEmployeeId)).toBe(capA);
    // capA already carries dueVault2 at 1 → this one lands at 2.
    expect(leg?.sequence).toBe(2);
    expect((await rowOf(dueDraft))?.deliveryLegVersion).toBe(1);
    const changed = (await logOf(dueDraft)).entries.filter((e) => e.kind === 'crewChanged');
    expect(changed.at(-1)?.changes).toEqual(
      expect.arrayContaining([{ field: 'captain', old: 'قائد ثان', new: 'قائد أول' }]),
    );
  });

  it('moves a shipment to another van, and writes nothing for a change that changes nothing', async () => {
    const moved = await save([await place(dueDraft, crew2, capC)]);
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
    expect((await rowOf(dueDraft))?.placedCrewAssignmentId).toBe(crew2);

    const version = (await rowOf(dueVault))?.deliveryLegVersion;
    const same = await save([await place(dueVault, crew2, capC)]);
    expect(same.status).toBe(200);
    expect(data<OperationsSecuredDistributionSaveDto>(same).changed).toBe(0);
    expect((await rowOf(dueVault))?.deliveryLegVersion).toBe(version);
  });

  it('refuses a stale version — and writes NOTHING of the save, the good changes included', async () => {
    const good = await place(dueNowhere, crew1, capA);
    const stale = { ...(await place(dueDraft, crew1, capA)), version: 0 };
    const res = await save([good, stale]);
    expect(res.status).toBe(409);
    expect(errorOf(res).code).toBe(ErrorCodes.STALE_DOCUMENT);
    expect(errorOf(res).details).toEqual([
      { field: 'shipmentId', code: 'SHIPMENT', message: dueDraft },
    ]);
    expect(await deliveryLegOf(dueNowhere)).toBeNull();
    expect((await rowOf(dueDraft))?.placedCrewAssignmentId).toBe(crew2);
    // A never-placed shipment sent with a version, or a placed one with null, is stale too.
    const ghost = await save([{ ...(await place(dueNowhere, crew1, capA)), version: 0 }]);
    expect(errorOf(ghost).code).toBe(ErrorCodes.STALE_DOCUMENT);
    const blind = await save([{ ...(await place(dueVault, crew1, capA)), version: null }]);
    expect(errorOf(blind).code).toBe(ErrorCodes.STALE_DOCUMENT);
  });

  it('refuses a van of another day, a captain not on the van, and a van with no captain', async () => {
    const otherDay = await save([await place(dueNowhere, otherCrew, capC)]);
    expect(otherDay.status).toBe(422);
    expect(errorOf(otherDay).code).toBe(ErrorCodes.OPERATIONS_CREW_DAY_MISMATCH);
    expect(errorOf(otherDay).details?.[0]).toMatchObject({
      field: 'shipmentId',
      message: dueNowhere,
    });

    const notHis = await save([await place(dueNowhere, crew1, capC)]);
    expect(notHis.status).toBe(422);
    expect(errorOf(notHis).code).toBe(ErrorCodes.OPERATIONS_CREW_CAPTAIN_MISMATCH);
    const noCaptain = await save([await place(dueNowhere, crew3, capA)]);
    expect(errorOf(noCaptain).code).toBe(ErrorCodes.OPERATIONS_CREW_CAPTAIN_MISMATCH);

    const noVan = await save([await place(dueNowhere, '0000000000000000000000ff', capA)]);
    expect(noVan.status).toBe(404);
    expect(errorOf(noVan).details?.[0]).toMatchObject({ message: dueNowhere });
    expect(await deliveryLegOf(dueNowhere)).toBeNull();
  });

  it('refuses a shipment that has left the vault, one that is not the day’s, and a daily one', async () => {
    const out = await save([
      { shipmentId: alreadyOut, crewAssignmentId: crew2, captainEmployeeId: capC, version: 0 },
    ]);
    expect(out.status).toBe(409);
    expect(errorOf(out).code).toBe(ErrorCodes.OPERATIONS_DISTRIBUTION_ALREADY_DISPATCHED);
    expect(errorOf(out).details).toEqual([
      { field: 'shipmentId', code: 'SHIPMENT', message: alreadyOut },
    ]);
    for (const notToday of [otherDayDraft, overdueDraft]) {
      const res = await save([
        { shipmentId: notToday, crewAssignmentId: crew1, captainEmployeeId: capA, version: null },
      ]);
      expect(res.status, notToday).toBe(422);
      expect(errorOf(res).code).toBe(ErrorCodes.OPERATIONS_DISTRIBUTION_NOT_ON_DAY);
    }
    const notSecured = await save([
      { shipmentId: daily, crewAssignmentId: crew1, captainEmployeeId: capA, version: null },
    ]);
    expect(notSecured.status).toBe(422);
    expect(errorOf(notSecured).code).toBe(ErrorCodes.OPERATIONS_NOT_A_SECURED_SHIPMENT);
    const missing = await save([
      {
        shipmentId: '0000000000000000000000aa',
        crewAssignmentId: crew1,
        captainEmployeeId: capA,
        version: null,
      },
    ]);
    expect(missing.status).toBe(404);
  });

  it('refuses a past day, a van without its captain, and a shipment twice', async () => {
    const yesterday = addDaysYmd(cairoYmd(new Date()), -1);
    const past = await save([await place(dueNowhere, crew1, capA)], yesterday);
    expect(past.status).toBe(422);
    expect(errorOf(past).code).toBe(ErrorCodes.OPERATIONS_DISTRIBUTION_DAY_IN_PAST);
    const half = await save([
      { shipmentId: dueNowhere, crewAssignmentId: crew1, captainEmployeeId: null, version: null },
    ]);
    expect(half.status).toBe(400);
    const twice = await save([
      await place(dueNowhere, crew1, capA),
      await place(dueNowhere, crew2, capC),
    ]);
    expect(twice.status).toBe(400);
    expect((await save([])).status).toBe(400);
  });

  it('places an OVERDUE shipment on a van of the day — and moves its delivery date there, logged as such', async () => {
    const before = seenEvents.length;
    const res = await save([
      await place(overdueWithLeg, crew1, capA),
      await place(overdueNoLeg, crew2, capC),
    ]);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(data<OperationsSecuredDistributionSaveDto>(res)).toEqual({
      date: iso(DAY),
      changed: 2,
      rescheduled: 2,
    });

    for (const [id, crew] of [
      [overdueWithLeg, crew1],
      [overdueNoLeg, crew2],
    ] as const) {
      const shipment = await read(id);
      expect(shipment).toMatchObject({ status: 'inVault', deliveryDate: iso(DAY) });
      const row = await rowOf(id);
      expect(row).toMatchObject({ overdue: false, placedCrewAssignmentId: crew });
    }
    // The leg left PAST's van for a van of DAY — on DAY's operating day.
    const leg = await deliveryLegOf(overdueWithLeg);
    expect(String(leg?.crewAssignmentId)).toBe(crew1);
    const dayCrew =
      leg === null
        ? null
        : await OperationsShipmentAssignmentModel.db
            .collection('operations_crew_assignments')
            .findOne({ _id: leg.crewAssignmentId });
    expect(dayCrew).not.toBeNull();
    expect(String(leg?.operationsDayId)).toBe(String(dayCrew?.operationsDayId));

    // «السجل»: the date moved on distribution — its own entry, not an edit — and the crew moved.
    const entries = (await logOf(overdueWithLeg)).entries;
    const moved = entries.find((e) => e.kind === 'deliveryRescheduled');
    expect(moved?.changes).toEqual([{ field: 'deliveryDate', old: PAST, new: DAY }]);
    expect(entries.some((e) => e.kind === 'edited')).toBe(false);
    expect(entries.filter((e) => e.kind === 'crewChanged').at(-1)?.leg).toBe('delivery');

    await waitFor(() =>
      seenEvents
        .slice(before)
        .some(
          (e) =>
            e.name === OperationsEvents.ShipmentUpdated &&
            (e.payload as { shipmentId: string }).shipmentId === overdueNoLeg,
        ),
    );

    // Still locked for everything else: the vault's ✓ stands.
    const edit = await request(app)
      .patch(`/api/v1/operations/shipments/${overdueWithLeg}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ notes: 'تعديل', version: (await read(overdueWithLeg)).version });
    expect(edit.status).toBe(409);
    expect(errorOf(edit).code).toBe(ErrorCodes.OPERATIONS_SECURED_LOCKED);
  });

  it('takes a shipment off its van — the leg retired, its story kept — and off nothing is no change', async () => {
    const before = seenEvents.length;
    const res = await save([await place(dueVault2, null, null)]);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(data<OperationsSecuredDistributionSaveDto>(res).changed).toBe(1);
    expect(await deliveryLegOf(dueVault2)).toBeNull();
    expect(await rowOf(dueVault2)).toMatchObject({
      delivery: null,
      deliveryLegVersion: null,
      placedCrewAssignmentId: null,
    });
    // Its delivery date did not move.
    expect((await read(dueVault2)).deliveryDate).toBe(iso(DAY));

    const kinds = (await logOf(dueVault2)).entries
      .filter((e) => e.leg === 'delivery')
      .map((e) => e.kind);
    expect(kinds).toEqual(['crewAssigned', 'crewRemoved']);
    const removed = (await logOf(dueVault2)).entries.find((e) => e.kind === 'crewRemoved');
    expect(removed?.changes).toEqual([
      { field: 'captain', old: 'قائد أول', new: null },
      { field: 'vehicle', old: 'OPS-D1', new: null },
    ]);
    await waitFor(() =>
      seenEvents.slice(before).some((e) => e.name === OperationsEvents.SecuredLegRemoved),
    );
    expect(
      seenEvents.slice(before).find((e) => e.name === OperationsEvents.SecuredLegRemoved)?.payload,
    ).toMatchObject({
      shipmentId: dueVault2,
      leg: 'delivery',
      captainEmployeeId: capA,
      vehicleId: van1,
    });

    const nothing = await save([await place(dueVault2, null, null)]);
    expect(nothing.status).toBe(200);
    expect(data<OperationsSecuredDistributionSaveDto>(nothing).changed).toBe(0);

    // …and it can be placed again, as a new leg.
    const again = await save([await place(dueVault2, crew1, capB)]);
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect((await rowOf(dueVault2))?.delivery?.captainEmployeeId).toBe(capB);
    expect(
      (await logOf(dueVault2)).entries.filter((e) => e.leg === 'delivery').map((e) => e.kind),
    ).toEqual(['crewAssigned', 'crewRemoved', 'crewAssigned']);
  });

  it('leaves a leg its captain has started alone', async () => {
    await OperationsShipmentAssignmentModel.updateOne(
      { shipmentId: dueVault2, leg: 'delivery', isDeleted: false },
      { $set: { executionStatus: 'active' } },
    ).exec();
    const row = await rowOf(dueVault2);
    expect(row?.delivery?.executionStatus).toBe('active');
    for (const target of [
      [crew2, capC],
      [null, null],
    ] as const) {
      const res = await save([await place(dueVault2, target[0], target[1])]);
      expect(res.status).toBe(409);
      expect(errorOf(res).code).toBe(ErrorCodes.OPERATIONS_DISTRIBUTION_LEG_STARTED);
    }
    await OperationsShipmentAssignmentModel.updateOne(
      { shipmentId: dueVault2, leg: 'delivery', isDeleted: false },
      { $set: { executionStatus: 'pending' } },
    ).exec();
  });
});

describe('«تسليم المحصنات» — the vault hands each van its load with the existing dispatch', () => {
  it('sends out a van’s IN-VAULT shipments; a draft on the van stays (the vault does not hold it)', async () => {
    const view = await viewOf(DAY, vaultToken);
    const onVan2 = view.shipments.filter((s) => s.placedCrewAssignmentId === crew2);
    expect(onVan2.map((s) => s.id).sort()).toEqual([dueDraft, dueVault, overdueNoLeg].sort());
    const inVault = onVan2.filter((s) => s.status === 'inVault').map((s) => s.id);
    expect(inVault.sort()).toEqual([dueVault, overdueNoLeg].sort());

    // DAY's «تسليم» is pressed on DAY (`dispatchOn`): a van leaves on its own day.
    // The draft one is refused by the dispatch — the screen does not send it.
    const withDraft = await dispatchOn(
      DAY,
      { crewAssignmentId: crew2, shipmentIds: [...inVault, dueDraft] },
      VAULT_EMAIL,
    );
    expect(withDraft.status).toBe(422);
    expect(errorOf(withDraft).code).toBe(ErrorCodes.OPERATIONS_INVALID_SHIPMENT_TRANSITION);

    const out = await dispatchOn(
      DAY,
      { crewAssignmentId: crew2, shipmentIds: inVault },
      VAULT_EMAIL,
    );
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    expect(data<{ dispatched: number }>(out).dispatched).toBe(2);

    // «هتتسلم ساعتها وخلاص مش هتبقى ف الخزنة» — off the screen, out of the vault.
    const after = (await viewOf(DAY, vaultToken)).shipments.map((s) => s.id);
    expect(after).not.toContain(dueVault);
    expect(after).not.toContain(overdueNoLeg);
    expect(after).toContain(dueDraft);
    for (const id of inVault) expect((await read(id)).status).toBe('dispatched');
    // …and a dispatched shipment cannot be placed again.
    const late = await save([
      { shipmentId: dueVault, crewAssignmentId: crew1, captainEmployeeId: capA, version: 0 },
    ]);
    expect(errorOf(late).code).toBe(ErrorCodes.OPERATIONS_DISTRIBUTION_ALREADY_DISPATCHED);
  });
});

describe('«سجل الخزينة» — the history and the deleted list of the محصنات alone', () => {
  const range = `from=${COLLECT}&to=${OTHER}`;
  const history = async (query: string): Promise<OperationsShipmentHistoryDto> => {
    const res = await request(app)
      .get(`/api/v1/operations/shipments/history?${query}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return data<OperationsShipmentHistoryDto>(res);
  };
  const deleted = async (query: string): Promise<OperationsDeletedShipmentsDto> => {
    const res = await request(app)
      .get(`/api/v1/operations/shipments/deleted?${query}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return data<OperationsDeletedShipmentsDto>(res);
  };

  it('keeps one type with `type`, both without it', async () => {
    const all = (await history(range)).shipments;
    expect(all.some((s) => s.shipmentType === 'daily')).toBe(true);
    expect(all.some((s) => s.shipmentType === 'secured')).toBe(true);

    const secured = (await history(`${range}&type=secured`)).shipments;
    expect(secured.every((s) => s.shipmentType === 'secured')).toBe(true);
    expect(secured.map((s) => s.id)).toEqual(
      expect.arrayContaining([dueDraft, otherDayDraft, alreadyOut]),
    );
    expect(secured.map((s) => s.id)).not.toContain(daily);
    // Collected OR delivered in the range, any stage — a dispatched one included.
    expect(secured).toHaveLength(all.filter((s) => s.shipmentType === 'secured').length);

    const dailies = (await history(`${range}&type=daily`)).shipments;
    expect(dailies.map((s) => s.id)).toEqual([daily]);
    expect(
      (
        await request(app)
          .get(`/api/v1/operations/shipments/history?${range}&type=vault`)
          .set('Authorization', `Bearer ${adminToken}`)
      ).status,
    ).toBe(400);
  });

  it('lists the deleted محصنات alone, and brings one back onto it', async () => {
    const gone = (await book(OTHER, 'الهرم')).id;
    for (const id of [gone, daily]) {
      const res = await request(app)
        .delete(`/api/v1/operations/shipments/${id}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status, JSON.stringify(res.body)).toBe(204);
    }
    expect((await deleted(range)).shipments.map((s) => s.id).sort()).toEqual([gone, daily].sort());
    expect((await deleted(`${range}&type=secured`)).shipments.map((s) => s.id)).toEqual([gone]);
    expect((await deleted(`${range}&type=daily`)).shipments.map((s) => s.id)).toEqual([daily]);

    const back = await request(app)
      .post(`/api/v1/operations/shipments/${gone}/restore`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(back.status).toBe(200);
    expect((await history(`${range}&type=secured`)).shipments.map((s) => s.id)).toContain(gone);
    expect((await deleted(`${range}&type=secured`)).shipments).toEqual([]);
  });

  it('counts the row cap AFTER the type — a range too large for the whole history may serve its محصنات', async () => {
    const HEAVY = shift(60);
    const MARK = 'r12-history-cap-fixture';
    const row = (over: Record<string, unknown> = {}) => ({
      shipmentType: 'daily',
      status: 'draft',
      mainBankId: bankA.id,
      secondaryBankId: null,
      originBranchId: branchA.id,
      destinationBranchId: branchA.id,
      areaName: null,
      lines: [{ currencyId: egp.id, amountMinor: 100 }],
      collectionDate: new Date(iso(HEAVY)),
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
        ...Array.from({ length: OPERATIONS_SHIPMENT_HISTORY_MAX_ROWS }, () => row()),
        row({ shipmentType: 'secured', deliveryDate: new Date(iso(HEAVY)) }),
      ]);
      const whole = await request(app)
        .get(`/api/v1/operations/shipments/history?from=${HEAVY}&to=${HEAVY}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(whole.status).toBe(422);
      expect(errorOf(whole).code).toBe(ErrorCodes.OPERATIONS_SHIPMENT_HISTORY_TOO_LARGE);
      const secured = await history(`from=${HEAVY}&to=${HEAVY}&type=secured`);
      expect(secured.shipments).toHaveLength(1);
      // Exactly the cap of dailies, the one محصنة filtered out: served whole.
      const dailies = await history(`from=${HEAVY}&to=${HEAVY}&type=daily`);
      expect(dailies.shipments).toHaveLength(OPERATIONS_SHIPMENT_HISTORY_MAX_ROWS);
    } finally {
      await OperationsShipmentModel.deleteMany({ notes: MARK }).exec();
    }
  });
});

describe('«تقرير الخزينة» — GET /operations/reports/vault/held, what the vault holds NOW', () => {
  const held = async (token = adminToken): Promise<OperationsVaultHeldReportDto> => {
    const res = await request(app)
      .get('/api/v1/operations/reports/vault/held')
      .set('Authorization', `Bearer ${token}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return data<OperationsVaultHeldReportDto>(res);
  };
  const inVaultNow = async (): Promise<string[]> =>
    data<OperationsSecuredDispatchBoardDto>(
      await request(app)
        .get('/api/v1/operations/secured/dispatch-board')
        .set('Authorization', `Bearer ${adminToken}`),
    ).shipments.map((s) => s.id);

  it('rolls up per bank exactly the set «محصنات الخزينة» lists — held only', async () => {
    // A bank B shipment held, and a bank A one whose receipt is then cancelled (back to draft).
    const misr = (
      await book(OTHER, 'الهرم', {
        mainBankId: bankB.id,
        originBranchId: branchB.id,
        destinationBranchId: branchB.id,
        lines: [{ currencyId: egp.id, amount: 250 }],
      })
    ).id;
    await intoVault(misr, 5);
    const cancelled = (await book(OTHER, 'الهرم')).id;
    await intoVault(cancelled, 7);
    const undone = await request(app)
      .post(`/api/v1/operations/secured/${cancelled}/cancel-receipt`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'استلام بالخطأ', version: (await read(cancelled)).version });
    expect(undone.status, JSON.stringify(undone.body)).toBe(200);

    const report = await held();
    expect(Number.isNaN(Date.parse(report.asOf))).toBe(false);
    const holding = await inVaultNow();
    expect(report.grandTotal.shipmentCount).toBe(holding.length);
    expect(holding).toContain(misr);
    expect(holding).not.toContain(cancelled);
    // The dispatched ones (van 2 above, and the one sent before the screen) are not held.
    for (const out of [dueVault, overdueNoLeg, alreadyOut]) expect(holding).not.toContain(out);

    const rowB = report.rows.find((r) => r.bankId === bankB.id);
    expect(rowB).toMatchObject({ bankName: 'مصر' });
    expect(rowB?.totals).toMatchObject({ shipmentCount: 1, bagCount: 5 });
    expect(rowB?.totals.currencies).toEqual([
      { currencyId: egp.id, currencyName: 'مصري', amount: 250 },
    ]);
    const rowA = report.rows.find((r) => r.bankId === bankA.id);
    // Bank A holds: dueVault2, dueNowhere and overdueWithLeg — 2 bags each.
    expect(rowA?.totals).toMatchObject({ shipmentCount: 3, bagCount: 6 });
    expect(report.rows.reduce((n, r) => n + r.totals.shipmentCount, 0)).toBe(
      report.grandTotal.shipmentCount,
    );
    expect(report.grandTotal.bagCount).toBe(11);
  });

  it('is the vault’s — and takes no period', async () => {
    expect((await held(vaultToken)).grandTotal.shipmentCount).toBeGreaterThan(0);
    const viewer = await request(app)
      .get('/api/v1/operations/reports/vault/held')
      .set('Authorization', `Bearer ${viewerToken}`);
    expect(viewer.status).toBe(403);
    const period = await request(app)
      .get(`/api/v1/operations/reports/vault/held?from=${COLLECT}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(period.status).toBe(400);
  });
});

describe('«إضافة محصنة» on «استلام الخزينة» — the form’s pickers answer the vault', () => {
  it('lists the branches and areas for the vault’s grant, as the banks and currencies already do', async () => {
    for (const url of [
      `/api/v1/operations/bank-branches?bankId=${bankA.id}&search=${encodeURIComponent('المعادي')}`,
      `/api/v1/operations/bank-branches/${branchA.id}`,
      '/api/v1/operations/areas?page=1&pageSize=100',
      '/api/v1/operations/banks?page=1&pageSize=100',
      '/api/v1/operations/currencies?page=1&pageSize=100',
    ]) {
      const res = await request(app).get(url).set('Authorization', `Bearer ${vaultToken}`);
      expect(res.status, url).toBe(200);
      // …and stay closed to an Operations grant that is neither — but for the areas, which the crew
      // board's «الاتجاه» picks from since Round 20, so `operationsCrew.view` reads them too.
      const closed = await request(app).get(url).set('Authorization', `Bearer ${nobodyToken}`);
      expect(closed.status, url).toBe(url.includes('/operations/areas') ? 200 : 403);
    }
    // Booking is still `operationsShipment.create`'s.
    const booked = await request(app)
      .post('/api/v1/operations/shipments')
      .set('Authorization', `Bearer ${vaultToken}`)
      .send({
        shipmentType: 'secured',
        mainBankId: bankA.id,
        originBranchId: branchA.id,
        destinationBranchId: branchA.id,
        lines: [{ currencyId: egp.id, amount: 1 }],
        collectionDate: COLLECT,
        deliveryDate: OTHER,
      });
    expect(booked.status).toBe(403);
  });
});

describe('the shipment’s own record is untouched by distribution', () => {
  it('a placed draft keeps its pickup state and its version — only the leg moved', async () => {
    const shipment = await OperationsShipmentModel.findById(dueDraft).lean().exec();
    expect(shipment?.status).toBe('draft');
    expect(shipment?.pickup ?? null).toBeNull();
    // Created at version 0; distributing it three times never wrote the shipment.
    expect(shipment?.__v).toBe(0);
  });
});

// The round-12 verifier's finding: a secured DRAFT placed on a van keeps a delivery leg on that day's
// van. Editing its delivery date (PATCH /operations/shipments/:id) used to leave the leg behind — the
// stop stayed on the captain's route for the old day, where the sequential lock could make it his
// current stop and hold back every stop after it. The edit now retires the leg, in the same
// transaction, through the distribution's own «إزالة» path.
describe('an edit that moves a placed محصنة’s delivery day takes it off its van', () => {
  /** The day the drafts are distributed on, and the day the edit moves one to — each with a van. */
  const MOVE_FROM = shift(50);
  const MOVE_TO = shift(51);
  let capD = '';
  let captainToken = '';
  let fromCrew = '';
  let moved = ''; // first on capD's route — its delivery day moves
  let behind = ''; // second on the same route — held back while `moved` is his current stop
  let cleared = ''; // its delivery date cleared
  let started = ''; // its leg started by the captain
  let kept = ''; // edited in everything but its delivery day

  const patch = (id: string, body: Record<string, unknown>): request.Test =>
    request(app)
      .patch(`/api/v1/operations/shipments/${id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send(body);
  /** The captain's own day in the app, read as him. */
  const myDay = async (date: string): Promise<OperationsMobileDayDto> => {
    const res = await request(app)
      .get(`/api/v1/operations/mobile/my-day?date=${date}`)
      .set('Authorization', `Bearer ${captainToken}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return data<OperationsMobileDayDto>(res);
  };
  const stopOf = (day: OperationsMobileDayDto, shipmentId: string) =>
    day.stops.find((stop) => stop.shipmentId === shipmentId);

  beforeAll(async () => {
    const { employeeRepository } =
      await import('../../src/modules/hr/employee-management/employees/employee.repository');
    capD = await mkCaptain('قائد رابع');
    // His own login, linked to his employee record — the route is read through the app, as him.
    const role = await rbacService.createRole(
      {
        name: { en: 'R12 captain', ar: 'قائد الجولة 12' },
        permissionKeys: ['operationsExecution.own'],
      },
      adminId,
    );
    const userId = await mkUser('ops-r12-captain@ecms.local');
    await rbacService.ensureAssignment(userId, String(role._id), 'organization');
    const employee = await employeeRepository.getById(capD);
    await employeeRepository.updateById(capD, { userId }, { by: null, version: employee.__v });
    captainToken = await login('ops-r12-captain@ecms.local');

    fromCrew =
      (await planDay(MOVE_FROM, [{ vehicleId: van2, captainEmployeeIds: [capD] }])).get(van2) ?? '';
    const toCrew =
      (await planDay(MOVE_TO, [{ vehicleId: van2, captainEmployeeIds: [capD] }])).get(van2) ?? '';
    expect([fromCrew, toCrew].every((id) => id !== '')).toBe(true);

    moved = (await book(MOVE_FROM, 'الهرم')).id;
    behind = (await book(MOVE_FROM, 'الهرم')).id;
    cleared = (await book(MOVE_FROM, 'الهرم')).id;
    started = (await book(MOVE_FROM, 'الهرم')).id;
    kept = (await book(MOVE_FROM, 'الهرم')).id;
    // All five drafts onto MOVE_FROM's van in one «حفظ» — at the end of capD's route, in this order.
    const res = await save(
      [moved, behind, cleared, started, kept].map((shipmentId) => ({
        shipmentId,
        crewAssignmentId: fromCrew,
        captainEmployeeId: capD,
        version: null,
      })),
      MOVE_FROM,
    );
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(data<OperationsSecuredDistributionSaveDto>(res).changed).toBe(5);
  });

  it('retires the leg — gone from the van and from the captain’s route, the stop after it now his current one', async () => {
    const before = await myDay(MOVE_FROM);
    expect(stopOf(before, moved)).toMatchObject({ leg: 'delivery', progress: 'current' });
    expect(stopOf(before, behind)?.progress).toBe('locked');
    const leg = await deliveryLegOf(moved);
    expect(leg).not.toBeNull();
    const seen = seenEvents.length;

    const res = await patch(moved, { deliveryDate: MOVE_TO, version: (await read(moved)).version });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(data<OperationsShipmentDto>(res).deliveryDate).toBe(iso(MOVE_TO));

    // Retired, not erased: the row keeps the van and captain it was on, for «السجل».
    expect(await deliveryLegOf(moved)).toBeNull();
    const retired = await OperationsShipmentAssignmentModel.findById(leg?._id).lean().exec();
    expect(retired?.isDeleted).toBe(true);
    expect(String(retired?.deletedBy)).toBe(adminId);
    expect(String(retired?.crewAssignmentId)).toBe(fromCrew);

    // The captain's app: off the old day's route, and the stop after it is the one he may start.
    const after = await myDay(MOVE_FROM);
    expect(stopOf(after, moved)).toBeUndefined();
    expect(stopOf(after, behind)?.progress).toBe('current');
    expect(after.currentAssignmentId).toBe(stopOf(after, behind)?.assignmentId);
    // …and it did not ride along to the new day: there it waits, on no van, to be distributed.
    expect(stopOf(await myDay(MOVE_TO), moved)).toBeUndefined();
    expect((await viewOf(MOVE_TO)).shipments.find((s) => s.id === moved)).toMatchObject({
      delivery: null,
      deliveryLegVersion: null,
      placedCrewAssignmentId: null,
    });
    // The old day's van carries the others, not it.
    const onVan = (await viewOf(MOVE_FROM)).shipments
      .filter((s) => s.placedCrewAssignmentId === fromCrew)
      .map((s) => s.id);
    expect(onVan).not.toContain(moved);
    expect(onVan.sort()).toEqual([behind, cleared, started, kept].sort());

    // «السجل»: the edit (the new day), then the van it left — `crewRemoved`, as on distribution.
    const entries = (await logOf(moved)).entries;
    const edited = entries.findIndex((e) => e.kind === 'edited');
    const removed = entries.findIndex((e) => e.kind === 'crewRemoved');
    expect(entries[edited]?.changes).toEqual(
      expect.arrayContaining([{ field: 'deliveryDate', old: MOVE_FROM, new: MOVE_TO }]),
    );
    expect(removed).toBeGreaterThan(edited);
    expect(entries[removed]).toMatchObject({
      leg: 'delivery',
      changes: [
        { field: 'captain', old: 'قائد رابع', new: null },
        { field: 'vehicle', old: 'OPS-D2', new: null },
      ],
    });
    expect(entries.filter((e) => e.leg === 'delivery').map((e) => e.kind)).toEqual([
      'crewAssigned',
      'crewRemoved',
    ]);

    await waitFor(() =>
      seenEvents.slice(seen).some((e) => e.name === OperationsEvents.SecuredLegRemoved),
    );
    expect(
      seenEvents.slice(seen).find((e) => e.name === OperationsEvents.SecuredLegRemoved)?.payload,
    ).toMatchObject({
      shipmentId: moved,
      leg: 'delivery',
      captainEmployeeId: capD,
      vehicleId: van2,
    });
  });

  it('retires it when the delivery date is cleared, too', async () => {
    const res = await patch(cleared, {
      deliveryDate: null,
      version: (await read(cleared)).version,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(data<OperationsShipmentDto>(res).deliveryDate).toBeNull();
    expect(await deliveryLegOf(cleared)).toBeNull();
    expect(stopOf(await myDay(MOVE_FROM), cleared)).toBeUndefined();
    expect(
      (await logOf(cleared)).entries.filter((e) => e.leg === 'delivery').map((e) => e.kind),
    ).toEqual(['crewAssigned', 'crewRemoved']);
  });

  it('refuses to move it while the captain has started the leg — and writes nothing', async () => {
    await OperationsShipmentAssignmentModel.updateOne(
      { shipmentId: started, leg: 'delivery', isDeleted: false },
      { $set: { executionStatus: 'active' } },
    ).exec();
    const legBefore = await deliveryLegOf(started);
    const shipmentBefore = await read(started);
    for (const deliveryDate of [MOVE_TO, null]) {
      const res = await patch(started, {
        deliveryDate,
        notes: 'نقل',
        version: shipmentBefore.version,
      });
      expect(res.status, String(deliveryDate)).toBe(409);
      expect(errorOf(res).code).toBe(ErrorCodes.OPERATIONS_DISTRIBUTION_LEG_STARTED);
      expect(errorOf(res).details).toEqual([
        { field: 'shipmentId', code: 'SHIPMENT', message: started },
      ]);
    }
    // Nothing written — neither the shipment nor its leg.
    expect(await read(started)).toMatchObject({
      version: shipmentBefore.version,
      deliveryDate: iso(MOVE_FROM),
      notes: shipmentBefore.notes,
    });
    const legAfter = await deliveryLegOf(started);
    expect(String(legAfter?._id)).toBe(String(legBefore?._id));
    expect(legAfter?.__v).toBe(legBefore?.__v);
    expect(
      (await logOf(started)).entries.some((e) => e.kind === 'edited' || e.kind === 'crewRemoved'),
    ).toBe(false);

    // A started leg holds the van's DAY only: an edit that keeps it is still the desk's to make.
    const notes = await patch(started, {
      notes: 'ملاحظة',
      deliveryDate: MOVE_FROM,
      version: shipmentBefore.version,
    });
    expect(notes.status, JSON.stringify(notes.body)).toBe(200);
    expect((await deliveryLegOf(started))?.__v).toBe(legBefore?.__v);

    await OperationsShipmentAssignmentModel.updateOne(
      { shipmentId: started, leg: 'delivery', isDeleted: false },
      { $set: { executionStatus: 'pending' } },
    ).exec();
  });

  it('keeps the van through every edit that leaves the delivery day where it is', async () => {
    const leg = await deliveryLegOf(kept);
    const res = await patch(kept, {
      // The form sends every field back: the same delivery day (another hour of it), a later
      // collection day, new notes and area.
      deliveryDate: `${MOVE_FROM}T13:45:00.000+02:00`,
      collectionDate: shift(45),
      notes: 'تعديل',
      areaName: 'الهرم',
      version: (await read(kept)).version,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(data<OperationsShipmentDto>(res).deliveryDate).toBe(iso(MOVE_FROM));
    const after = await deliveryLegOf(kept);
    expect(String(after?._id)).toBe(String(leg?._id));
    expect(after?.__v).toBe(leg?.__v);
    expect(String(after?.crewAssignmentId)).toBe(fromCrew);
    expect(stopOf(await myDay(MOVE_FROM), kept)).toBeDefined();
    expect((await logOf(kept)).entries.some((e) => e.kind === 'crewRemoved')).toBe(false);
  });

  // Round 18 — «تعدّلها عادي»: the vault corrects the shipment in its receive form, by the edit form's
  // own rules — this one included. Moving the delivery day off the van retires the leg INSIDE the
  // receive's transaction; a leg the captain has started refuses the whole receipt.
  it('the vault\'s receive that moves the delivery day takes it off its van in the same act — or, when the leg is started, writes nothing', async () => {
    const viaVault = (await book(MOVE_FROM, 'الهرم')).id;
    const startedViaVault = (await book(MOVE_FROM, 'الهرم')).id;
    const placed = await save(
      [viaVault, startedViaVault].map((shipmentId) => ({
        shipmentId,
        crewAssignmentId: fromCrew,
        captainEmployeeId: capD,
        version: null,
      })),
      MOVE_FROM,
    );
    expect(placed.status, JSON.stringify(placed.body)).toBe(200);
    const receiveMoving = async (id: string): Promise<request.Response> =>
      request(app)
        .post(`/api/v1/operations/secured/${id}/receive`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ shipment: { deliveryDate: MOVE_TO }, version: (await read(id)).version });

    const res = await receiveMoving(viaVault);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(data<OperationsShipmentDto>(res)).toMatchObject({
      status: 'inVault',
      deliveryDate: iso(MOVE_TO),
    });
    expect(await deliveryLegOf(viaVault)).toBeNull();
    expect(stopOf(await myDay(MOVE_FROM), viaVault)).toBeUndefined();
    // «السجل»: the correction, the van it left, then the receipt.
    const kinds = (await logOf(viaVault)).entries.map((e) => e.kind);
    expect(kinds.slice(-3)).toEqual(['edited', 'crewRemoved', 'vaultReceived']);

    await OperationsShipmentAssignmentModel.updateOne(
      { shipmentId: startedViaVault, leg: 'delivery', isDeleted: false },
      { $set: { executionStatus: 'active' } },
    ).exec();
    const legBefore = await deliveryLegOf(startedViaVault);
    const before = await read(startedViaVault);
    const refused = await receiveMoving(startedViaVault);
    expect(refused.status, JSON.stringify(refused.body)).toBe(409);
    expect(errorOf(refused).code).toBe(ErrorCodes.OPERATIONS_DISTRIBUTION_LEG_STARTED);
    expect(await read(startedViaVault)).toMatchObject({
      status: 'draft',
      version: before.version,
      deliveryDate: iso(MOVE_FROM),
    });
    expect(await OperationsVaultCustodyModel.countDocuments({ shipmentId: startedViaVault })).toBe(0);
    expect((await deliveryLegOf(startedViaVault))?.__v).toBe(legBefore?.__v);
    await OperationsShipmentAssignmentModel.updateOne(
      { shipmentId: startedViaVault, leg: 'delivery', isDeleted: false },
      { $set: { executionStatus: 'pending' } },
    ).exec();
  });
});

describe('«تسليم» on today’s vans only — a van of another day is refused, nothing written', () => {
  // Cairo's calendar, read as the cases run — the one the server judges «today» by.
  const TODAY = cairoYmd(new Date());
  const TOMORROW = addDaysYmd(TODAY, 1);
  let van4 = '';
  let todayCrew = '';
  let tomorrowCrew = '';

  /** A محصنة collected today and due out on `day`: in the vault, on van 4 of that day. */
  const loaded = async (day: string, crew: string): Promise<string> => {
    const id = (await book(day, 'المعادي', { collectionDate: TODAY })).id;
    await intoVault(id);
    await assignDelivery(id, crew, capA);
    return id;
  };
  const custodyOf = (shipmentId: string) =>
    OperationsVaultCustodyModel.findOne({ shipmentId }).sort({ receivedAt: -1 }).lean().exec();
  const dispatchedOf = (id: string, since: number) =>
    seenEvents
      .slice(since)
      .filter(
        (e) =>
          e.name === OperationsEvents.SecuredDispatched &&
          (e.payload as { shipmentId: string }).shipmentId === id,
      );

  beforeAll(async () => {
    // Its own van, planned on no other day of this file, so nothing above sees it.
    van4 = await mkVehicle('OPS-D4');
    todayCrew =
      (await planDay(TODAY, [{ vehicleId: van4, captainEmployeeIds: [capA] }])).get(van4) ?? '';
    tomorrowCrew =
      (await planDay(TOMORROW, [{ vehicleId: van4, captainEmployeeIds: [capA] }])).get(van4) ?? '';
    expect([todayCrew, tomorrowCrew].every((id) => id !== '')).toBe(true);
  });

  it('hands over a van of TODAY — out of the vault, its custody released', async () => {
    const id = await loaded(TODAY, todayCrew);
    const since = seenEvents.length;
    const res = await dispatch({ crewAssignmentId: todayCrew, shipmentIds: [id] }, vaultToken);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(data<{ dispatched: number }>(res).dispatched).toBe(1);
    expect((await read(id)).status).toBe('dispatched');
    expect((await custodyOf(id))?.state).toBe('released');
    await waitFor(() => dispatchedOf(id, since).length > 0);
    expect(dispatchedOf(id, since)).toHaveLength(1);
  });

  it('refuses a van of TOMORROW with OPERATIONS_DISPATCH_NOT_TODAY — and writes nothing', async () => {
    const id = await loaded(TOMORROW, tomorrowCrew);
    const shipmentBefore = await read(id);
    const legBefore = await deliveryLegOf(id);
    const custodyBefore = await custodyOf(id);
    expect(custodyBefore?.state).toBe('held');
    const since = seenEvents.length;

    // The vault's own grant and the widest one alike: a rule of the day, not of who asks.
    for (const token of [vaultToken, adminToken]) {
      const res = await dispatch({ crewAssignmentId: tomorrowCrew, shipmentIds: [id] }, token);
      expect(res.status, JSON.stringify(res.body)).toBe(422);
      expect(errorOf(res).code).toBe(ErrorCodes.OPERATIONS_DISPATCH_NOT_TODAY);
      expect(errorOf(res).details).toEqual([
        { field: 'crewAssignmentId', code: 'TODAY_ONLY', message: TODAY },
      ]);
    }

    // Nothing written: the shipment, its leg and its custody are exactly as they were.
    expect(await read(id)).toEqual(shipmentBefore);
    const legAfter = await deliveryLegOf(id);
    expect(String(legAfter?._id)).toBe(String(legBefore?._id));
    expect(legAfter?.__v).toBe(legBefore?.__v);
    expect(await custodyOf(id)).toEqual(custodyBefore);

    // On its own day it goes, like any van — and that release is the only one ever announced.
    const onItsDay = await dispatchOn(
      TOMORROW,
      { crewAssignmentId: tomorrowCrew, shipmentIds: [id] },
      VAULT_EMAIL,
    );
    expect(onItsDay.status, JSON.stringify(onItsDay.body)).toBe(200);
    expect((await read(id)).status).toBe('dispatched');
    await waitFor(() => dispatchedOf(id, since).length > 0);
    expect(dispatchedOf(id, since)).toHaveLength(1);
  });

  it('refuses a van of a PASSED day the same way — that van has left', async () => {
    // EARLY's van, its operating day played back to PAST at the top of the file.
    const before = await read(overdueWithLeg);
    const res = await dispatch(
      { crewAssignmentId: earlyCrew, shipmentIds: [overdueWithLeg] },
      vaultToken,
    );
    expect(res.status, JSON.stringify(res.body)).toBe(422);
    expect(errorOf(res).code).toBe(ErrorCodes.OPERATIONS_DISPATCH_NOT_TODAY);
    expect(await read(overdueWithLeg)).toEqual(before);
  });

  it('turns the day at midnight in Cairo, not in UTC', async () => {
    // 00:30 on TOMORROW in Cairo is still TODAY in UTC (Cairo is ahead of UTC all year). This is
    // the half hour where the two calendars disagree, so it is where a server reading UTC's date
    // would go wrong: it would still release today's van and refuse tomorrow's.
    const lateToday = await loaded(TODAY, todayCrew);
    const earlyTomorrow = await loaded(TOMORROW, tomorrowCrew);
    const halfPastMidnight = 30;

    const todays = await dispatchOn(
      TOMORROW,
      { crewAssignmentId: todayCrew, shipmentIds: [lateToday] },
      VAULT_EMAIL,
      halfPastMidnight,
    );
    expect(todays.status, JSON.stringify(todays.body)).toBe(422);
    expect(errorOf(todays).code).toBe(ErrorCodes.OPERATIONS_DISPATCH_NOT_TODAY);
    // The day it names as allowed is already Cairo's new one.
    expect(errorOf(todays).details).toEqual([
      { field: 'crewAssignmentId', code: 'TODAY_ONLY', message: TOMORROW },
    ]);
    expect((await read(lateToday)).status).toBe('inVault');

    const tomorrows = await dispatchOn(
      TOMORROW,
      { crewAssignmentId: tomorrowCrew, shipmentIds: [earlyTomorrow] },
      VAULT_EMAIL,
      halfPastMidnight,
    );
    expect(tomorrows.status, JSON.stringify(tomorrows.body)).toBe(200);
    expect((await read(earlyTomorrow)).status).toBe('dispatched');
  });
});

// ── Round 24 — «عاوز لو عربيه من غير كود عادى تظهر ان اوزع عليها محصنات» ───────────────────────
//
// A crew row WITHOUT A VAN («بدون سيارة» on «لوحة التشغيلة») takes محصنات exactly like a van: listed
// on the distribution after the vans, placed on, handed over, its captain's route in the app — each
// leg with no van. Given a van later on the board, it keeps its id and its legs take the van in the
// same save; and a row holding محصنات is never removed from the board.
describe('Round 24 — a row WITHOUT A VAN takes محصنات like a van', () => {
  /** Its own day: one roster van, and the row without one. */
  const LOOSE_DAY = shift(55);
  let capL = ''; // the row without a van's captain — signs in to the app as himself
  let capR = ''; // the roster van's captain
  let captainToken = '';
  let vanR = ''; // OPS-D5 — on the roster
  let vanG = ''; // OPS-D6 — not on the roster; given to the row later
  let vanCrew = '';
  let looseCrew = '';
  let first = ''; // in the vault, «الهرم» — proposed onto the row, placed, handed over
  let second = ''; // a draft, placed on the row
  let third = ''; // in the vault, onto the row through «صرف الخزينة»'s assign dialog

  // Every row of the «محصنة» type (Round 25) unless the case says otherwise — whole rows, so a
  // re-sent row keeps it.
  const crewBoard = (body: { rows: Record<string, unknown>[] } & Record<string, unknown>): request.Test =>
    request(app)
      .post('/api/v1/operations/crew-board')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        date: LOOSE_DAY,
        branchId,
        ...body,
        rows: body.rows.map((row) => ({ shiftTypeId: securedTypeId, ...row })),
      });
  const myDay = async (): Promise<OperationsMobileDayDto> => {
    const res = await request(app)
      .get(`/api/v1/operations/mobile/my-day?date=${LOOSE_DAY}`)
      .set('Authorization', `Bearer ${captainToken}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return data<OperationsMobileDayDto>(res);
  };
  const legAssigned = (shipmentId: string, since: number) =>
    seenEvents
      .slice(since)
      .filter(
        (e) =>
          e.name === OperationsEvents.SecuredLegAssigned &&
          (e.payload as { shipmentId: string }).shipmentId === shipmentId,
      );

  beforeAll(async () => {
    const { employeeRepository } =
      await import('../../src/modules/hr/employee-management/employees/employee.repository');
    capL = await mkCaptain('قائد بلا سيارة');
    capR = await mkCaptain('قائد الجولة الرابعة والعشرين');
    const role = await rbacService.createRole(
      {
        name: { en: 'R24 captain', ar: 'قائد الجولة 24' },
        permissionKeys: ['operationsExecution.own'],
      },
      adminId,
    );
    const userId = await mkUser('ops-r24-captain@ecms.local');
    await rbacService.ensureAssignment(userId, String(role._id), 'organization');
    const employee = await employeeRepository.getById(capL);
    await employeeRepository.updateById(capL, { userId }, { by: null, version: employee.__v });
    captainToken = await login('ops-r24-captain@ecms.local');

    vanR = await mkVehicle('OPS-D5');
    vanG = await mkVehicle('OPS-D6');
    vanCrew =
      (await planDay(LOOSE_DAY, [{ vehicleId: vanR, captainEmployeeIds: [capR], direction: 'المعادي' }])).get(
        vanR,
      ) ?? '';
    const loose = await crewBoard({
      rows: [{ vehicleId: null, captainEmployeeIds: [capL], direction: 'الهرم' }],
    });
    expect(loose.status, JSON.stringify(loose.body)).toBe(200);
    looseCrew = data<OperationsCrewBoardDto>(loose).vehiclelessRows[0]?.id ?? '';
    expect([vanCrew, looseCrew].every((id) => id !== '')).toBe(true);

    first = (await book(LOOSE_DAY, 'الهرم')).id;
    await intoVault(first);
    second = (await book(LOOSE_DAY, 'الهرم')).id;
    third = (await book(LOOSE_DAY, 'المعادي')).id;
    await intoVault(third);
  });

  it('lists the row after the vans, naming no van, and proposes onto it by its direction', async () => {
    const view = await viewOf(LOOSE_DAY);
    expect(view.crews.map((c) => c.crewAssignmentId)).toEqual([vanCrew, looseCrew]);
    expect(view.crews[1]).toMatchObject({
      crewAssignmentId: looseCrew,
      vehicleId: null,
      vehicleCode: null,
      drivers: [],
      direction: 'الهرم',
    });
    expect(view.crews[1]?.captains.map((p) => p.employeeId)).toEqual([capL]);
    const row = view.shipments.find((s) => s.id === first);
    expect(row?.directionCrewAssignmentIds).toEqual([looseCrew]);
    expect(row?.placedCrewAssignmentId).toBeNull();
    expect(JSON.stringify(view)).not.toContain('"null"');
  });

  it('places محصنات on it — each leg rides the row, with no van', async () => {
    const since = seenEvents.length;
    const res = await save(
      [first, second].map((shipmentId) => ({
        shipmentId,
        crewAssignmentId: looseCrew,
        captainEmployeeId: capL,
        version: null,
      })),
      LOOSE_DAY,
    );
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(data<OperationsSecuredDistributionSaveDto>(res).changed).toBe(2);
    const leg = await deliveryLegOf(first);
    expect(String(leg?.crewAssignmentId)).toBe(looseCrew);
    expect(leg?.vehicleId).toBeNull();

    // «صرف الخزينة»'s assign dialog writes the same leg, and takes the same row.
    await assignDelivery(third, looseCrew, capL);
    expect((await deliveryLegOf(third))?.vehicleId).toBeNull();

    const view = await viewOf(LOOSE_DAY);
    const row = view.shipments.find((s) => s.id === first);
    expect(row?.placedCrewAssignmentId).toBe(looseCrew);
    expect(row?.delivery).toMatchObject({ crewAssignmentId: looseCrew, vehicleId: null });
    await waitFor(() => legAssigned(first, since).length > 0);
    expect(legAssigned(first, since)[0]?.payload).toMatchObject({ vehicleId: null });
    // «السجل» names the captain and no van — never the text "null".
    const log = await logOf(first);
    expect(log.entries.at(-1)?.kind).toBe('crewAssigned');
    expect(JSON.stringify(log)).not.toContain('"null"');
  });

  it('gives its captain his route in the app, exactly like a van’s captain', async () => {
    const day = await myDay();
    expect(day.isCaptainOnDay).toBe(true);
    expect(day.assignments).toEqual([
      {
        crewAssignmentId: looseCrew,
        vehicleId: null,
        captainEmployeeIds: [capL],
        specialist1EmployeeIds: [],
        specialist2EmployeeIds: [],
        direction: 'الهرم',
        plannedTime: null,
      },
    ]);
    expect(day.stops.map((stop) => stop.shipmentId)).toEqual([first, second, third]);
    expect(day.stops.every((stop) => stop.vehicleId === null)).toBe(true);
    expect(day.stops[0]?.progress).toBe('current');

    // And he may act on it: the identity chain finds his row without a van.
    const since = seenEvents.length;
    const started = await request(app)
      .post(`/api/v1/operations/mobile/stops/${day.stops[2]?.assignmentId}/start`)
      .set('Authorization', `Bearer ${captainToken}`)
      .send({});
    // Not his CURRENT stop — refused by the sequence, not by who he is (that would be 403).
    expect(started.status, JSON.stringify(started.body)).toBe(422);
    const current = await request(app)
      .post(`/api/v1/operations/mobile/stops/${day.stops[0]?.assignmentId}/start`)
      .set('Authorization', `Bearer ${captainToken}`)
      .send({});
    expect(current.status, JSON.stringify(current.body)).toBe(200);
    await waitFor(() =>
      seenEvents.slice(since).some((e) => e.name === OperationsEvents.ExecutionStarted),
    );
    expect(
      seenEvents.slice(since).find((e) => e.name === OperationsEvents.ExecutionStarted)?.payload,
    ).toMatchObject({ vehicleId: null, captainEmployeeId: capL });
  });

  it('refuses to REMOVE the row while it holds محصنات — naming it — and writes nothing', async () => {
    const removed = await crewBoard({ rows: [], removeCrewAssignmentIds: [looseCrew] });
    expect(removed.status, JSON.stringify(removed.body)).toBe(409);
    expect(errorOf(removed)).toMatchObject({
      code: ErrorCodes.OPERATIONS_CREW_ROW_HAS_SHIPMENTS,
      details: [
        { field: 'crewAssignmentId', code: 'CREW_ROW', message: looseCrew },
        { field: 'shipments', code: 'COUNT', message: '3' },
        { field: 'removeCrewAssignmentIds', code: 'REMOVAL_INDEX', message: '0' },
      ],
    });
    // The Round-20 way of giving it a van (its crew onto the van's row, the row removed) strands
    // the legs the same way, and is refused the same way.
    const moved = await crewBoard({
      rows: [{ vehicleId: vanG, captainEmployeeIds: [capL] }],
      removeCrewAssignmentIds: [looseCrew],
    });
    expect(moved.status).toBe(409);
    expect(errorOf(moved).code).toBe(ErrorCodes.OPERATIONS_CREW_ROW_HAS_SHIPMENTS);
    const board = await request(app)
      .get(`/api/v1/operations/crew-board?date=${LOOSE_DAY}`)
      .set('Authorization', `Bearer ${adminToken}`);
    const dto = data<OperationsCrewBoardDto>(board);
    expect(dto.vehiclelessRows.map((row) => row.id)).toEqual([looseCrew]);
    expect(dto.rows.map((row) => row.vehicleId)).toEqual([vanR]);
    // Emptying it is not refused — van or none, as a van's row always was.
  });

  it('prints the row’s load with no van on «صرف الخزينة», and hands it over on its day', async () => {
    const dispatchBoard = await request(app)
      .get(`/api/v1/operations/secured/dispatch-board?date=${LOOSE_DAY}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(dispatchBoard.status, JSON.stringify(dispatchBoard.body)).toBe(200);
    const boardDto = data<OperationsSecuredDispatchBoardDto>(dispatchBoard);
    expect(boardDto.shipments.find((s) => s.id === third)?.crew).toMatchObject({
      crewAssignmentId: looseCrew,
      vehicleId: null,
      vehicleCode: null,
      captainEmployeeId: capL,
    });
    expect(boardDto.crews.find((c) => c.crewAssignmentId === looseCrew)).toMatchObject({
      vehicleId: null,
      vehicleCode: null,
    });

    const out = await dispatchOn(
      LOOSE_DAY,
      { crewAssignmentId: looseCrew, shipmentIds: [first] },
      VAULT_EMAIL,
    );
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    expect(data<{ dispatched: number }>(out).dispatched).toBe(1);
    expect((await read(first)).status).toBe('dispatched');
  });

  it('is GIVEN A VAN in place — the same row, and every leg it holds takes the van', async () => {
    const since = seenEvents.length;
    const given = await crewBoard({
      rows: [
        { vehicleId: vanG, crewAssignmentId: looseCrew, captainEmployeeIds: [capL], direction: 'الهرم' },
      ],
    });
    expect(given.status, JSON.stringify(given.body)).toBe(200);
    const dto = data<OperationsCrewBoardDto>(given);
    expect(dto.vehiclelessRows).toEqual([]);
    expect(dto.rows.find((row) => row.vehicleId === vanG)).toMatchObject({
      vehicleCode: 'OPS-D6',
      fleetDutyAssignmentId: null,
    });
    expect(dto.rows.find((row) => row.vehicleId === vanG)?.crew?.id).toBe(looseCrew);

    // Every live leg on it — dispatched, started, or not — now names the van.
    for (const id of [first, second, third]) {
      const leg = await deliveryLegOf(id);
      expect(String(leg?.crewAssignmentId), id).toBe(looseCrew);
      expect(String(leg?.vehicleId), id).toBe(vanG);
    }
    await waitFor(() => legAssigned(second, since).length > 0);
    expect(legAssigned(second, since)[0]?.payload).toMatchObject({ vehicleId: vanG });
    // «السجل» tells the van change like any other.
    const log = await logOf(second);
    const change = log.entries.at(-1);
    expect(change?.kind).toBe('crewChanged');
    expect(change?.changes).toContainEqual({ field: 'vehicle', old: null, new: 'OPS-D6' });

    // The distribution lists it among the vans now, by code; the captain's app names his van.
    const view = await viewOf(LOOSE_DAY);
    expect(view.crews.map((c) => [c.crewAssignmentId, c.vehicleCode])).toEqual([
      [vanCrew, 'OPS-D5'],
      [looseCrew, 'OPS-D6'],
    ]);
    expect(view.shipments.find((s) => s.id === second)?.delivery?.vehicleId).toBe(vanG);
    const day = await myDay();
    expect(day.assignments[0]?.vehicleId).toBe(vanG);
    expect(day.stops.every((stop) => stop.vehicleId === vanG)).toBe(true);

    // A van off the roster may be removed — but not while it holds محصنات.
    const removed = await crewBoard({ rows: [], removeCrewAssignmentIds: [looseCrew] });
    expect(removed.status).toBe(409);
    expect(errorOf(removed).code).toBe(ErrorCodes.OPERATIONS_CREW_ROW_HAS_SHIPMENTS);
  });

  it('numbers each crew without a van on every board as «لوحة التشغيلة» does — «بدون سيارة (n)», never two alike', async () => {
    // The day's rows without a van, now (the first one took a van above): A, then B — B alone
    // carries a محصنة. Its number is its place on the BOARD (2), not among the crews that carry
    // legs (it is the only one), so «صرف الخزينة», the day board and «توزيع المحصنات» agree.
    const capB = await mkCaptain('قائد الصف الثاني بلا سيارة');
    const added = await crewBoard({
      rows: [
        { vehicleId: null, notes: 'r24-A' },
        { vehicleId: null, captainEmployeeIds: [capB], notes: 'r24-B' },
      ],
    });
    expect(added.status, JSON.stringify(added.body)).toBe(200);
    const rows = data<OperationsCrewBoardDto>(added).vehiclelessRows;
    expect(rows.map((row) => row.notes)).toEqual(['r24-A', 'r24-B']);
    const crewB = rows[1]?.id as string;
    const fourth = (await book(LOOSE_DAY, 'الهرم')).id;
    await intoVault(fourth);
    const placed = await save(
      [{ shipmentId: fourth, crewAssignmentId: crewB, captainEmployeeId: capB, version: null }],
      LOOSE_DAY,
    );
    expect(placed.status, JSON.stringify(placed.body)).toBe(200);
    expect(
      (await viewOf(LOOSE_DAY)).crews
        .filter((c) => c.vehicleId === null)
        .map((c) => c.crewAssignmentId),
    ).toEqual([rows[0]?.id, crewB]);

    const dispatchBoard = await request(app)
      .get(`/api/v1/operations/secured/dispatch-board?date=${LOOSE_DAY}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(dispatchBoard.status, JSON.stringify(dispatchBoard.body)).toBe(200);
    const onDispatch = data<OperationsSecuredDispatchBoardDto>(dispatchBoard).shipments;
    expect(onDispatch.find((s) => s.id === fourth)?.crew).toMatchObject({
      crewAssignmentId: crewB,
      vehicleId: null,
      looseNumber: 2,
    });
    // A crew on a van has no number — the first row's legs ride its van now.
    expect(onDispatch.find((s) => s.id === third)?.crew).toMatchObject({
      vehicleId: vanG,
      looseNumber: null,
    });
    const dayBoard = await request(app)
      .get(`/api/v1/operations/shipments/day-board?date=${LOOSE_DAY}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(dayBoard.status, JSON.stringify(dayBoard.body)).toBe(200);
    expect(
      data<{ shipments: { id: string; crew: { looseNumber: number | null } | null }[] }>(
        dayBoard,
      ).shipments.find((s) => s.id === fourth)?.crew?.looseNumber,
    ).toBe(2);
  });
});

describe('Round 25 — «اللى نوعها محصنة بس ولازم اكون دايس حفظ»: only the saved «محصنة» rows', () => {
  /** Its own day: a row of each kind, all heading for «الهرم», so the direction would pick each. */
  const R25_DAY = shift(57);
  let dailyTypeId = '';
  let travelTypeId = '';
  let capS = ''; // the «محصنة» van's captain
  let capD = ''; // the «يومي» van's
  let capN = ''; // the van with no type's
  let capT = ''; // van T: «محصنة» when the shipment was put on it, «سفر» since — two captains
  let capT2 = '';
  let capL = ''; // the «محصنة» row without a van
  let capLD = ''; // the «يومي» row without a van
  let crewS = '';
  let crewD = '';
  let crewN = '';
  let crewT = '';
  let looseS = '';
  let looseD = '';
  let vanT = '';
  let legacy = ''; // in the vault, placed on T while T was «محصنة»
  let free = ''; // in the vault, on no van
  let freeDraft = ''; // a draft, on no van

  const board = (rows: Record<string, unknown>[]): request.Test =>
    request(app)
      .post('/api/v1/operations/crew-board')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ date: R25_DAY, branchId, rows });
  const typeNamed = async (name: string): Promise<{ id: string; version: number }> => {
    const res = await request(app)
      .get('/api/v1/operations/shift-types?page=1&pageSize=100')
      .set('Authorization', `Bearer ${adminToken}`);
    const found = data<{ id: string; name: string; version: number }[]>(res).find(
      (type) => type.name === name,
    );
    expect(found, name).toBeDefined();
    return found as { id: string; version: number };
  };
  const vanTRow = (shiftTypeId: string): Record<string, unknown> => ({
    vehicleId: vanT,
    captainEmployeeIds: [capT, capT2],
    direction: 'الهرم',
    shiftTypeId,
  });

  beforeAll(async () => {
    dailyTypeId = (await typeNamed('يومي')).id;
    travelTypeId = (await typeNamed('سفر')).id;
    capS = await mkCaptain('قائد المحصنة');
    capD = await mkCaptain('قائد اليومي');
    capN = await mkCaptain('قائد بلا نوع');
    capT = await mkCaptain('قائد السفر الأول');
    capT2 = await mkCaptain('قائد السفر الثاني');
    capL = await mkCaptain('قائد محصنة بلا سيارة');
    capLD = await mkCaptain('قائد يومي بلا سيارة');
    const vanS = await mkVehicle('OPS-R25-S');
    const vanD = await mkVehicle('OPS-R25-D');
    const vanN = await mkVehicle('OPS-R25-N');
    vanT = await mkVehicle('OPS-R25-T');
    const crews = await planDay(R25_DAY, [
      { vehicleId: vanS, captainEmployeeIds: [capS], direction: 'الهرم' },
      { vehicleId: vanD, captainEmployeeIds: [capD], direction: 'الهرم', shiftTypeId: dailyTypeId },
      { vehicleId: vanN, captainEmployeeIds: [capN], direction: 'الهرم', shiftTypeId: null },
      { vehicleId: vanT, captainEmployeeIds: [capT, capT2], direction: 'الهرم' },
    ]);
    crewS = crews.get(vanS) ?? '';
    crewD = crews.get(vanD) ?? '';
    crewN = crews.get(vanN) ?? '';
    crewT = crews.get(vanT) ?? '';
    // The «يومي» row without a van is added FIRST: on the board it is «بدون سيارة (1)», the
    // «محصنة» one «(2)» — and this screen, which lists the second only, still calls it «(2)».
    const loose = await board([
      { vehicleId: null, captainEmployeeIds: [capLD], direction: 'الهرم', shiftTypeId: dailyTypeId },
      { vehicleId: null, captainEmployeeIds: [capL], direction: 'الهرم', shiftTypeId: securedTypeId },
    ]);
    expect(loose.status, JSON.stringify(loose.body)).toBe(200);
    [looseD, looseS] = data<OperationsCrewBoardDto>(loose).vehiclelessRows.map((row) => row.id) as [
      string,
      string,
    ];
    expect([crewS, crewD, crewN, crewT, looseS, looseD].every((id) => id !== '')).toBe(true);

    legacy = (await book(R25_DAY, 'الهرم')).id;
    await intoVault(legacy);
    free = (await book(R25_DAY, 'الهرم')).id;
    await intoVault(free);
    freeDraft = (await book(R25_DAY, 'الهرم')).id;
    // The shipment rides T while T is «محصنة»…
    const placed = await save(
      [{ shipmentId: legacy, crewAssignmentId: crewT, captainEmployeeId: capT, version: null }],
      R25_DAY,
    );
    expect(placed.status, JSON.stringify(placed.body)).toBe(200);
    // …then the board makes T a «سفر» row (a whole row, saved through the board's own route).
    const retyped = await board([vanTRow(travelTypeId)]);
    expect(retyped.status, JSON.stringify(retyped.body)).toBe(200);
  });

  it('lists only the rows of the «محصنة» type — another type, or none, is not offered', async () => {
    const view = await viewOf(R25_DAY);
    const ids = view.crews.map((crew) => crew.crewAssignmentId);
    // The vans by code (S, then T — kept, see below), then the row without a van.
    expect(ids).toEqual([crewS, crewT, looseS]);
    for (const absent of [crewD, crewN, looseD]) expect(ids).not.toContain(absent);
    expect(view.crews[0]).toMatchObject({ securedType: true, shiftTypeName: 'محصنة', looseNumber: null });
    // The board's number among ALL the day's rows without a van — not «(1)» among those listed.
    expect(view.crews[2]).toMatchObject({ vehicleId: null, securedType: true, looseNumber: 2 });
  });

  it('keeps a row of another type that already carries one of the screen’s محصنات — marked, never proposed', async () => {
    const view = await viewOf(R25_DAY);
    expect(view.crews.find((crew) => crew.crewAssignmentId === crewT)).toMatchObject({
      vehicleCode: 'OPS-R25-T',
      securedType: false,
      shiftTypeName: 'سفر',
    });
    const row = view.shipments.find((s) => s.id === legacy);
    expect(row?.placedCrewAssignmentId).toBe(crewT);
    // Every row heads for «الهرم»; only the «محصنة» ones are proposed.
    for (const id of [free, freeDraft]) {
      expect(view.shipments.find((s) => s.id === id)?.directionCrewAssignmentIds).toEqual([
        crewS,
        looseS,
      ]);
    }
  });

  it('a row saved on the board as «محصنة» shows on the next read — and leaves when it stops being one', async () => {
    const retyped = await board([
      { vehicleId: null, crewAssignmentId: looseD, captainEmployeeIds: [capLD], direction: 'الهرم', shiftTypeId: securedTypeId },
    ]);
    expect(retyped.status, JSON.stringify(retyped.body)).toBe(200);
    // After the vans, the rows without one in the order the board added them: «يومي» first.
    expect((await viewOf(R25_DAY)).crews.map((crew) => crew.crewAssignmentId)).toEqual([
      crewS,
      crewT,
      looseD,
      looseS,
    ]);
    const back = await board([
      { vehicleId: null, crewAssignmentId: looseD, captainEmployeeIds: [capLD], direction: 'الهرم', shiftTypeId: dailyTypeId },
    ]);
    expect(back.status, JSON.stringify(back.body)).toBe(200);
    expect((await viewOf(R25_DAY)).crews.map((crew) => crew.crewAssignmentId)).not.toContain(
      looseD,
    );
  });

  it('refuses a محصنة on a row that is not «محصنة» — 422 naming the shipment and the row, nothing written', async () => {
    for (const [crew, captain] of [
      [crewD, capD],
      [crewN, capN],
      [crewT, capT],
      [looseD, capLD],
    ] as const) {
      const res = await save(
        [{ shipmentId: free, crewAssignmentId: crew, captainEmployeeId: captain, version: null }],
        R25_DAY,
      );
      expect(res.status, JSON.stringify(res.body)).toBe(422);
      expect(errorOf(res)).toMatchObject({
        code: ErrorCodes.OPERATIONS_DISTRIBUTION_ROW_NOT_SECURED,
        details: [
          { field: 'shipmentId', code: 'SHIPMENT', message: free },
          { field: 'crewAssignmentId', code: 'NOT_SECURED', message: crew },
        ],
      });
    }
    // All or nothing: a good change beside a refused one writes neither.
    const mixed = await save(
      [
        { shipmentId: freeDraft, crewAssignmentId: crewS, captainEmployeeId: capS, version: null },
        { shipmentId: free, crewAssignmentId: crewD, captainEmployeeId: capD, version: null },
      ],
      R25_DAY,
    );
    expect(mixed.status).toBe(422);
    expect(await deliveryLegOf(free)).toBeNull();
    expect(await deliveryLegOf(freeDraft)).toBeNull();
    // The «محصنة» rows take it.
    const ok = await save(
      [{ shipmentId: free, crewAssignmentId: looseS, captainEmployeeId: capL, version: null }],
      R25_DAY,
    );
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(String((await deliveryLegOf(free))?.crewAssignmentId)).toBe(looseS);
  });

  it('lets the shipment already on such a row stay — its captain switched, then taken off; the row then leaves the screen', async () => {
    const versionOf = async (): Promise<number | null> =>
      (await viewOf(R25_DAY)).shipments.find((s) => s.id === legacy)?.deliveryLegVersion ?? null;
    const switched = await save(
      [
        {
          shipmentId: legacy,
          crewAssignmentId: crewT,
          captainEmployeeId: capT2,
          version: await versionOf(),
        },
      ],
      R25_DAY,
    );
    expect(switched.status, JSON.stringify(switched.body)).toBe(200);
    expect(data<OperationsSecuredDistributionSaveDto>(switched).changed).toBe(1);
    expect(String((await deliveryLegOf(legacy))?.captainEmployeeId)).toBe(capT2);
    const off = await save(
      [
        {
          shipmentId: legacy,
          crewAssignmentId: null,
          captainEmployeeId: null,
          version: await versionOf(),
        },
      ],
      R25_DAY,
    );
    expect(off.status, JSON.stringify(off.body)).toBe(200);
    expect(await deliveryLegOf(legacy)).toBeNull();
    // Nothing of the screen on T any more: T is a «سفر» row like any other — not listed, and not
    // a place the shipment may go back to.
    expect((await viewOf(R25_DAY)).crews.map((crew) => crew.crewAssignmentId)).not.toContain(crewT);
    const back = await save(
      [{ shipmentId: legacy, crewAssignmentId: crewT, captainEmployeeId: capT, version: null }],
      R25_DAY,
    );
    expect(back.status).toBe(422);
    expect(errorOf(back).code).toBe(ErrorCodes.OPERATIONS_DISTRIBUTION_ROW_NOT_SECURED);
  });

  it('knows the «محصنة» type by its seed, not its name — a rename keeps every row', async () => {
    const before = await typeNamed('محصنة');
    const renamed = await request(app)
      .patch(`/api/v1/operations/shift-types/${before.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'محصنة مؤمنة', version: before.version });
    expect(renamed.status, JSON.stringify(renamed.body)).toBe(200);
    try {
      const view = await viewOf(R25_DAY);
      expect(view.crews.map((crew) => crew.crewAssignmentId)).toEqual([crewS, looseS]);
      expect(view.crews[0]).toMatchObject({ securedType: true, shiftTypeName: 'محصنة مؤمنة' });
      const placed = await save(
        [{ shipmentId: legacy, crewAssignmentId: crewS, captainEmployeeId: capS, version: null }],
        R25_DAY,
      );
      expect(placed.status, JSON.stringify(placed.body)).toBe(200);
    } finally {
      const now = await typeNamed('محصنة مؤمنة');
      const back = await request(app)
        .patch(`/api/v1/operations/shift-types/${now.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'محصنة', version: now.version });
      expect(back.status, JSON.stringify(back.body)).toBe(200);
    }
  });
});

// Critic — the screen's save refuses a محصنة on a row that is not «محصنة», but the single-shipment
// door (`POST /operations/secured/:id/assign-delivery`) took any live row of the day: a direct call
// put a محصنة on a «يومي» van, which then showed on «توزيع المحصنات» as a kept, marked row. Both
// doors now keep the same rule, checked in the same place (after the day, before the captain).
describe('Round 25 — `assign-delivery` keeps the «محصنة» rule too', () => {
  const R25B_DAY = shift(58);
  let capS = '';
  let capD = '';
  let capN = '';
  let capT = '';
  let capT2 = '';
  let crewS = '';
  let crewD = '';
  let crewN = '';
  let crewT = '';
  let vanT = '';

  const assign = (
    shipmentId: string,
    crewAssignmentId: string,
    captainEmployeeId: string,
    version = 0,
  ): request.Test =>
    request(app)
      .post(`/api/v1/operations/secured/${shipmentId}/assign-delivery`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ crewAssignmentId, captainEmployeeId, version });
  const legVersion = async (shipmentId: string): Promise<number> =>
    ((await deliveryLegOf(shipmentId)) as { __v: number } | null)?.__v ?? 0;
  const typeNamed = async (name: string): Promise<string> => {
    const res = await request(app)
      .get('/api/v1/operations/shift-types?page=1&pageSize=100')
      .set('Authorization', `Bearer ${adminToken}`);
    const found = data<{ id: string; name: string }[]>(res).find((type) => type.name === name);
    expect(found, name).toBeDefined();
    return found?.id ?? '';
  };

  beforeAll(async () => {
    capS = await mkCaptain('قائد محصنة الباب الثاني');
    capD = await mkCaptain('قائد يومي الباب الثاني');
    capN = await mkCaptain('قائد بلا نوع الباب الثاني');
    capT = await mkCaptain('قائد أول الباب الثاني');
    capT2 = await mkCaptain('قائد ثان الباب الثاني');
    const vanS = await mkVehicle('OPS-R25B-W');
    const vanD = await mkVehicle('OPS-R25B-X');
    const vanN = await mkVehicle('OPS-R25B-Y');
    vanT = await mkVehicle('OPS-R25B-Z');
    const crews = await planDay(R25B_DAY, [
      { vehicleId: vanS, captainEmployeeIds: [capS], direction: 'الهرم' },
      {
        vehicleId: vanD,
        captainEmployeeIds: [capD],
        direction: 'الهرم',
        shiftTypeId: await typeNamed('يومي'),
      },
      { vehicleId: vanN, captainEmployeeIds: [capN], direction: 'الهرم', shiftTypeId: null },
      { vehicleId: vanT, captainEmployeeIds: [capT, capT2], direction: 'الهرم' },
    ]);
    crewS = crews.get(vanS) ?? '';
    crewD = crews.get(vanD) ?? '';
    crewN = crews.get(vanN) ?? '';
    crewT = crews.get(vanT) ?? '';
    expect([crewS, crewD, crewN, crewT].every((id) => id !== '')).toBe(true);
  });

  it('refuses a row of another type, or of none — 422 naming the shipment and the row, nothing written', async () => {
    const shipment = (await book(R25B_DAY, 'الهرم')).id;
    await intoVault(shipment);
    for (const [crew, captain] of [
      [crewD, capD],
      [crewN, capN],
    ] as const) {
      const res = await assign(shipment, crew, captain);
      expect(res.status, JSON.stringify(res.body)).toBe(422);
      expect(errorOf(res)).toMatchObject({
        code: ErrorCodes.OPERATIONS_DISTRIBUTION_ROW_NOT_SECURED,
        details: [
          { field: 'shipmentId', code: 'SHIPMENT', message: shipment },
          { field: 'crewAssignmentId', code: 'NOT_SECURED', message: crew },
        ],
      });
      expect(await deliveryLegOf(shipment)).toBeNull();
    }
    // Checked before the captain: a wrong captain on such a row is still «not «محصنة»».
    const wrongCaptain = await assign(shipment, crewD, capS);
    expect(errorOf(wrongCaptain).code).toBe(ErrorCodes.OPERATIONS_DISTRIBUTION_ROW_NOT_SECURED);
    // A «محصنة» row takes it.
    const ok = await assign(shipment, crewS, capS);
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(String((await deliveryLegOf(shipment))?.crewAssignmentId)).toBe(crewS);
  });

  it('lets the shipment already on a row that has since changed type stay there — its captain switched — and takes no new one', async () => {
    const kept = (await book(R25B_DAY, 'الهرم')).id;
    await intoVault(kept);
    const placed = await assign(kept, crewT, capT);
    expect(placed.status, JSON.stringify(placed.body)).toBe(200);
    // The board makes T a «سفر» row (a whole row, through the board's own route).
    const retyped = await request(app)
      .post('/api/v1/operations/crew-board')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        date: R25B_DAY,
        branchId,
        rows: [
          {
            vehicleId: vanT,
            captainEmployeeIds: [capT, capT2],
            direction: 'الهرم',
            shiftTypeId: await typeNamed('سفر'),
          },
        ],
      });
    expect(retyped.status, JSON.stringify(retyped.body)).toBe(200);

    // Already on T: the other captain of T takes it.
    const switched = await assign(kept, crewT, capT2, await legVersion(kept));
    expect(switched.status, JSON.stringify(switched.body)).toBe(200);
    expect(String((await deliveryLegOf(kept))?.captainEmployeeId)).toBe(capT2);

    // A محصنة not on T is refused there.
    const fresh = (await book(R25B_DAY, 'الهرم')).id;
    await intoVault(fresh);
    const refused = await assign(fresh, crewT, capT);
    expect(refused.status, JSON.stringify(refused.body)).toBe(422);
    expect(errorOf(refused).code).toBe(ErrorCodes.OPERATIONS_DISTRIBUTION_ROW_NOT_SECURED);
    expect(await deliveryLegOf(fresh)).toBeNull();

    // Moved off T onto a «محصنة» row, it cannot go back: T is a «سفر» row like any other.
    const moved = await assign(kept, crewS, capS, await legVersion(kept));
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
    const back = await assign(kept, crewT, capT, await legVersion(kept));
    expect(back.status).toBe(422);
    expect(errorOf(back).code).toBe(ErrorCodes.OPERATIONS_DISTRIBUTION_ROW_NOT_SECURED);
    expect(String((await deliveryLegOf(kept))?.crewAssignmentId)).toBe(crewS);
  });
});

// ── Round 30 — «عاوز هنا يقدر يجيب اليوم اللى قبله ك رؤيى بس ميقدرش يعدل عليه او يعمل حاجه ك سجل يعنى» ──
//
// A PAST day opens on «توزيع المحصنات» as its RECORD — the day's saved vans and what rides them,
// whatever became of each shipment since — and nothing of it can be written: the save refuses the
// day before it looks at any shipment, whatever a client sends. The API plans and books no past day,
// so the day is planned, booked and distributed as a day to come (PLAN) and then played back to
// RECORD in the database, as the overdue fixtures at the top of the file are.
describe('Round 30 — a PAST day opens as its record: read only, every write refused', () => {
  const PLAN = shift(62);
  /** Three days ago on the Cairo calendar — a day that has passed. */
  const RECORD = addDaysYmd(cairoYmd(new Date()), -3);
  /** The day before it — where `stray`'s delivery date is moved, its leg left on RECORD's van. */
  const BEFORE = addDaysYmd(RECORD, -1);
  let crew5 = ''; // OPS-R30-A — captain A, «المعادي»
  let crew6 = ''; // OPS-R30-B — captain C, «الهرم»
  let outOnVan = ''; // on van 5, handed over on its day — gone from the vault
  let doneOnVan = ''; // R30 critic — on van 5, handed over with it and since DELIVERED (`completed`)
  let heldOnVan = ''; // on van 6, never handed over — still in the vault, now «متأخرة»
  let draftOnVan = ''; // a draft (never received) on van 5
  let neverPlaced = ''; // in the vault, due on the day, on no van
  let takenOff = ''; // placed on van 6, then taken off — on no van; «الهرم» names van 6
  let stray = ''; // its leg on van 6, its delivery date since moved to BEFORE (the leg left there)
  let strayVersion = -1;

  beforeAll(async () => {
    const van5 = await mkVehicle('OPS-R30-A');
    const van6 = await mkVehicle('OPS-R30-B');
    const crews = await planDay(PLAN, [
      { vehicleId: van5, captainEmployeeIds: [capA], direction: 'المعادي' },
      { vehicleId: van6, captainEmployeeIds: [capC], direction: 'الهرم' },
    ]);
    crew5 = crews.get(van5) ?? '';
    crew6 = crews.get(van6) ?? '';
    expect([crew5, crew6].every((id) => id !== '')).toBe(true);

    outOnVan = (await book(PLAN, 'الدقي')).id;
    await intoVault(outOnVan);
    doneOnVan = (await book(PLAN, 'الدقي')).id;
    await intoVault(doneOnVan, 3);
    heldOnVan = (await book(PLAN, 'الدقي')).id;
    await intoVault(heldOnVan);
    draftOnVan = (await book(PLAN, 'الدقي')).id;
    neverPlaced = (await book(PLAN, 'الدقي')).id;
    await intoVault(neverPlaced);
    takenOff = (await book(PLAN, 'الهرم')).id;
    await intoVault(takenOff);
    stray = (await book(PLAN, 'الدقي')).id;
    await intoVault(stray);

    const placed = await save(
      [
        { shipmentId: outOnVan, crewAssignmentId: crew5, captainEmployeeId: capA, version: null },
        { shipmentId: doneOnVan, crewAssignmentId: crew5, captainEmployeeId: capA, version: null },
        { shipmentId: heldOnVan, crewAssignmentId: crew6, captainEmployeeId: capC, version: null },
        { shipmentId: draftOnVan, crewAssignmentId: crew5, captainEmployeeId: capA, version: null },
        { shipmentId: takenOff, crewAssignmentId: crew6, captainEmployeeId: capC, version: null },
        { shipmentId: stray, crewAssignmentId: crew6, captainEmployeeId: capC, version: null },
      ],
      PLAN,
    );
    expect(placed.status, JSON.stringify(placed.body)).toBe(200);
    const off = await save(
      [
        {
          shipmentId: takenOff,
          crewAssignmentId: null,
          captainEmployeeId: null,
          version: (await deliveryLegOf(takenOff))?.__v ?? null,
        },
      ],
      PLAN,
    );
    expect(off.status, JSON.stringify(off.body)).toBe(200);
    // On a day to come, «الهرم» proposes it onto van 6 — the record below proposes nothing.
    const planned = await viewOf(PLAN);
    expect(planned.past).toBe(false);
    expect(planned.shipments.find((s) => s.id === takenOff)?.directionCrewAssignmentIds).toEqual([
      crew6,
    ]);
    const out = await dispatchOn(PLAN, {
      crewAssignmentId: crew5,
      shipmentIds: [outOnVan, doneOnVan],
    });
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    // R30 critic — and one of them DELIVERED since: the shipment's own «تم الاستلام», as the desk
    // records it (`POST /operations/shipments/:id/complete`).
    const done = await request(app)
      .post(`/api/v1/operations/shipments/${doneOnVan}/complete`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: (await read(doneOnVan)).version });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(data<OperationsShipmentDto>(done).status).toBe('completed');

    // …and the day passes: PLAN's shipments due on RECORD, PLAN's operating day RECORD's.
    await OperationsShipmentModel.updateMany(
      {
        _id: {
          $in: [outOnVan, doneOnVan, heldOnVan, draftOnVan, neverPlaced, takenOff, stray],
        },
      },
      { $set: { collectionDate: new Date(iso(RECORD)), deliveryDate: new Date(iso(RECORD)) } },
    ).exec();
    await OperationsShipmentModel.db
      .collection('operations_days')
      .updateOne({ date: new Date(iso(PLAN)) }, { $set: { date: new Date(iso(RECORD)) } });
    // A leg left on RECORD's van under a delivery date moved elsewhere — what an old or imported
    // row can hold: the record still shows what rides its vans.
    await OperationsShipmentModel.updateOne(
      { _id: stray },
      { $set: { collectionDate: new Date(iso(BEFORE)), deliveryDate: new Date(iso(BEFORE)) } },
    ).exec();
    strayVersion = (await deliveryLegOf(stray))?.__v ?? -1;
    expect(strayVersion).toBeGreaterThanOrEqual(0);
  });

  it('opens the day as its record — its vans, and what rode them whatever became of it since', async () => {
    const today = cairoYmd(new Date());
    const view = await viewOf(RECORD);
    expect(view).toMatchObject({ date: iso(RECORD), today: iso(today), past: true });
    expect(view.crewPlanVisible).toBe(true);
    // The day's saved «محصنة» rows, in van-code order, with their crews and directions.
    expect(view.crews.map((c) => [c.crewAssignmentId, c.vehicleCode, c.direction])).toEqual([
      [crew5, 'OPS-R30-A', 'المعادي'],
      [crew6, 'OPS-R30-B', 'الهرم'],
    ]);
    expect(view.crews.map((c) => c.captains.map((p) => p.employeeId))).toEqual([[capA], [capC]]);

    const byId = new Map(view.shipments.map((s) => [s.id, s]));
    expect([...byId.keys()].sort()).toEqual(
      [outOnVan, doneOnVan, heldOnVan, draftOnVan, neverPlaced, takenOff, stray].sort(),
    );
    // Handed over on its day: listed, on its van, at its stage now.
    expect(byId.get(outOnVan)).toMatchObject({
      status: 'dispatched',
      securedStage: 'dispatched',
      placedCrewAssignmentId: crew5,
      overdue: false,
    });
    // R30 critic — handed over and DELIVERED since: listed, on the van that took it, at its stage.
    expect(byId.get(doneOnVan)).toMatchObject({
      status: 'completed',
      securedStage: 'completed',
      placedCrewAssignmentId: crew5,
      delivery: { crewAssignmentId: crew5, captainEmployeeId: capA },
      overdue: false,
    });
    // Never handed over: on its van, and «متأخرة» — it is still in the vault, its day passed.
    expect(byId.get(heldOnVan)).toMatchObject({
      status: 'inVault',
      placedCrewAssignmentId: crew6,
      overdue: true,
    });
    expect(byId.get(draftOnVan)).toMatchObject({ status: 'draft', placedCrewAssignmentId: crew5 });
    // On no van — never placed, and taken off (its leg retired, its story in «السجل»).
    expect(byId.get(neverPlaced)).toMatchObject({ placedCrewAssignmentId: null, delivery: null });
    expect(byId.get(takenOff)).toMatchObject({ placedCrewAssignmentId: null, delivery: null });
    // Due another day, its live leg on this day's van: the record shows what rides its vans.
    expect(byId.get(stray)).toMatchObject({
      deliveryDate: iso(BEFORE),
      placedCrewAssignmentId: crew6,
      deliveryLegVersion: strayVersion,
    });
    // A record proposes nothing — «الهرم» named van 6 for `takenOff` on the day to come.
    for (const row of view.shipments) expect(row.directionCrewAssignmentIds, row.id).toEqual([]);
    // Its packages as the vault counted them — the one handed over too, which the vault's holdings
    // no longer carry; the draft it never took in is absent.
    const counted = new Map((view.recordPackages ?? []).map((p) => [p.shipmentId, p]));
    expect([...counted.keys()].sort()).toEqual(
      [outOnVan, doneOnVan, heldOnVan, neverPlaced, takenOff, stray].sort(),
    );
    expect(counted.get(outOnVan)).toEqual({ shipmentId: outOnVan, bags: 2, cartons: 0, boxes: 0 });
    // …and the one delivered since, as the vault counted it at its receipt.
    expect(counted.get(doneOnVan)).toEqual({
      shipmentId: doneOnVan,
      bags: 3,
      cartons: 0,
      boxes: 0,
    });
    // On today's read the packages are the vault's holdings, read apart, as before.
    expect((await viewOf(today)).recordPackages).toBeNull();
  });

  it('is the same read for every reader of the screen — the vault’s too, the crew plan withheld', async () => {
    const viewer = await viewOf(RECORD, viewerToken);
    expect(viewer.past).toBe(true);
    expect(viewer.shipments).toHaveLength(7);
    // The vault's packages are the vault's: a reader without its grant gets none.
    expect(viewer.recordPackages).toBeNull();
    const vault = await viewOf(RECORD, vaultToken);
    expect(vault).toMatchObject({ past: true, crewPlanVisible: false });
    expect(vault.crews.map((c) => c.crewAssignmentId)).toEqual([crew5, crew6]);
    expect(vault.recordPackages).toHaveLength(6);
    expect((await distribution(`?date=${RECORD}`, nobodyToken)).status).toBe(403);
  });

  it('refuses EVERY save of the day — 422 before any shipment is looked at — and writes nothing', async () => {
    const today = cairoYmd(new Date());
    const legBefore = await deliveryLegOf(heldOnVan);
    const shipmentBefore = await read(heldOnVan);
    const since = seenEvents.length;
    const attempts: Change[][] = [
      // Moved to the other van, with the version the record handed out — the screen's own change.
      [
        {
          shipmentId: heldOnVan,
          crewAssignmentId: crew5,
          captainEmployeeId: capA,
          version: legBefore?.__v ?? null,
        },
      ],
      // Taken off its van.
      [
        {
          shipmentId: heldOnVan,
          crewAssignmentId: null,
          captainEmployeeId: null,
          version: legBefore?.__v ?? null,
        },
      ],
      // A shipment on no van placed — the proposal the record does not make.
      [{ shipmentId: takenOff, crewAssignmentId: crew6, captainEmployeeId: capC, version: null }],
      // No such shipment: still the day's refusal, not a 404 — the day is checked first.
      [
        {
          shipmentId: '0000000000000000000000ab',
          crewAssignmentId: crew5,
          captainEmployeeId: capA,
          version: null,
        },
      ],
    ];
    for (const changes of attempts) {
      const res = await save(changes, RECORD);
      expect(res.status, JSON.stringify(res.body)).toBe(422);
      expect(errorOf(res).code).toBe(ErrorCodes.OPERATIONS_DISTRIBUTION_DAY_IN_PAST);
      expect(errorOf(res).details).toEqual([{ field: 'date', code: 'MIN_DATE', message: today }]);
    }
    // Without the grant it never reaches the day.
    const viewer = await save(attempts[0] ?? [], RECORD, viewerToken);
    expect(viewer.status).toBe(403);

    // Nothing written: the leg, the shipment, the one on no van — exactly as they were.
    const legAfter = await deliveryLegOf(heldOnVan);
    expect(String(legAfter?._id)).toBe(String(legBefore?._id));
    expect(legAfter?.__v).toBe(legBefore?.__v);
    expect(String(legAfter?.crewAssignmentId)).toBe(crew6);
    expect(await read(heldOnVan)).toEqual(shipmentBefore);
    expect(await deliveryLegOf(takenOff)).toBeNull();
    expect(
      seenEvents
        .slice(since)
        .filter((e) => [heldOnVan, takenOff].some((id) => JSON.stringify(e.payload).includes(id))),
    ).toEqual([]);
    // …and the record reads as before.
    const again = await viewOf(RECORD);
    expect(again.shipments.find((s) => s.id === heldOnVan)?.placedCrewAssignmentId).toBe(crew6);
    expect(again.shipments.find((s) => s.id === takenOff)?.placedCrewAssignmentId).toBeNull();
  });

  it('keeps «تسليم» off the record’s vans too — they have left', async () => {
    const before = await read(heldOnVan);
    const res = await dispatch({ crewAssignmentId: crew6, shipmentIds: [heldOnVan] }, vaultToken);
    expect(res.status, JSON.stringify(res.body)).toBe(422);
    expect(errorOf(res).code).toBe(ErrorCodes.OPERATIONS_DISPATCH_NOT_TODAY);
    expect(await read(heldOnVan)).toEqual(before);
  });

  it('leaves the live day as it was: the one still in the vault is today’s «متأخرة», on no van of today', async () => {
    const live = await viewOf(cairoYmd(new Date()));
    expect(live.past).toBe(false);
    const held = live.shipments.find((s) => s.id === heldOnVan);
    expect(held).toMatchObject({ overdue: true, placedCrewAssignmentId: null });
    // Its leg is where the record shows it — on the record's van, not on one of today's.
    expect(held?.delivery?.crewAssignmentId).toBe(crew6);
    // The record's own — handed over, a draft due on a past day — are not today's.
    for (const gone of [outOnVan, doneOnVan, draftOnVan]) {
      expect(live.shipments.some((s) => s.id === gone)).toBe(false);
    }
  });

  it('answers a past day nobody planned as an empty record', async () => {
    const view = await viewOf(addDaysYmd(cairoYmd(new Date()), -30));
    expect(view).toMatchObject({ past: true, crews: [], shipments: [] });
  });

  // R30 verifier — a save dated TODAY reached the record all the same: `heldOnVan` (in the vault,
  // due on RECORD, so «متأخرة» today) is listed on today's screen, its leg on RECORD's van 6, and a
  // take-off of it (which today's screen never sends — the shipment is on none of TODAY's vans
  // there) retired that leg: RECORD's van 6 lost it. A take-off now reaches only a van of the day
  // saved. (Placing it on one of today's vans still moves it, re-dated — the overdue flow.)
  it('refuses a TODAY-dated take-off of a leg on the record’s van — the record keeps it', async () => {
    const today = cairoYmd(new Date());
    const legBefore = await deliveryLegOf(heldOnVan);
    expect(String(legBefore?.crewAssignmentId)).toBe(crew6);
    const live = await viewOf(today);
    const row = live.shipments.find((s) => s.id === heldOnVan);
    expect(row).toMatchObject({ overdue: true, placedCrewAssignmentId: null });
    const res = await save(
      [
        {
          shipmentId: heldOnVan,
          crewAssignmentId: null,
          captainEmployeeId: null,
          version: row?.deliveryLegVersion ?? null,
        },
      ],
      today,
    );
    expect(res.status, JSON.stringify(res.body)).toBe(422);
    expect(errorOf(res).code).toBe(ErrorCodes.OPERATIONS_CREW_DAY_MISMATCH);
    expect(errorOf(res).details).toEqual([
      { field: 'shipmentId', code: 'SHIPMENT', message: heldOnVan },
    ]);
    const legAfter = await deliveryLegOf(heldOnVan);
    expect(String(legAfter?._id)).toBe(String(legBefore?._id));
    expect(legAfter?.__v).toBe(legBefore?.__v);
    const record = await viewOf(RECORD);
    expect(record.shipments.find((s) => s.id === heldOnVan)?.placedCrewAssignmentId).toBe(crew6);
  });

  // R30 critic — `assign-delivery` writes the very leg the record shows («صرف الخزينة»'s old door;
  // `distributing is that act, for many at once`), and it only asked that the crew row be of the
  // shipment's delivery day: `heldOnVan` (due on RECORD, still in the vault) moved from RECORD's van
  // 6 to its van 5 with a 200, and the record changed. It refuses a past day as the save does.
  it('refuses `assign-delivery` onto a van of the record — 422 DAY_IN_PAST, the leg untouched', async () => {
    const today = cairoYmd(new Date());
    const legBefore = await deliveryLegOf(heldOnVan);
    expect(String(legBefore?.crewAssignmentId)).toBe(crew6);
    const since = seenEvents.length;
    for (const [crewAssignmentId, captainEmployeeId] of [
      [crew5, capA], // the record's other van
      [crew6, capC], // the van it is on — not even the same place again
    ] as const) {
      const res = await request(app)
        .post(`/api/v1/operations/secured/${heldOnVan}/assign-delivery`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ crewAssignmentId, captainEmployeeId, version: legBefore?.__v ?? 0 });
      expect(res.status, JSON.stringify(res.body)).toBe(422);
      expect(errorOf(res).code).toBe(ErrorCodes.OPERATIONS_DISTRIBUTION_DAY_IN_PAST);
      expect(errorOf(res).details).toEqual([{ field: 'date', code: 'MIN_DATE', message: today }]);
    }
    const legAfter = await deliveryLegOf(heldOnVan);
    expect(String(legAfter?._id)).toBe(String(legBefore?._id));
    expect(legAfter?.__v).toBe(legBefore?.__v);
    expect(String(legAfter?.crewAssignmentId)).toBe(crew6);
    expect(String(legAfter?.captainEmployeeId)).toBe(capC);
    expect(
      seenEvents
        .slice(since)
        .filter(
          (e) =>
            e.name === OperationsEvents.SecuredLegAssigned &&
            JSON.stringify(e.payload).includes(heldOnVan),
        ),
    ).toEqual([]);
    const record = await viewOf(RECORD);
    expect(record.shipments.find((s) => s.id === heldOnVan)?.placedCrewAssignmentId).toBe(crew6);
  });

  // R30 critic — the record's riders were found by loading EVERY live leg of the day (pickup and
  // delivery, daily and secured) and sending their ids back in two `$in`s. They are the day's
  // delivery legs of SECURED shipments, ids only, joined on the server.
  it('finds what rides the record’s vans without loading the day’s legs — secured delivery legs only', async () => {
    const recordDay = await OperationsShipmentModel.db
      .collection('operations_days')
      .findOne({ date: new Date(iso(RECORD)) });
    expect(recordDay).not.toBeNull();
    const dayId = recordDay?._id as Types.ObjectId;
    const riders = async (): Promise<string[]> =>
      (await operationsShipmentAssignmentRepository.securedDeliveryShipmentIdsOfDay(dayId)).sort();
    // Every live delivery leg on RECORD's vans — `stray` (due another day) among them.
    expect(await riders()).toEqual([outOnVan, doneOnVan, heldOnVan, draftOnVan, stray].sort());
    // A shipment that is not secured is never among them (its legs are the day board's).
    await OperationsShipmentModel.updateOne({ _id: stray }, { $set: { shipmentType: 'daily' } });
    try {
      expect(await riders()).not.toContain(stray);
    } finally {
      await OperationsShipmentModel.updateOne(
        { _id: stray },
        { $set: { shipmentType: 'secured' } },
      );
    }
    // The record's read asks for them — and never for the whole day's legs.
    const whole = vi.spyOn(operationsShipmentAssignmentRepository, 'findForDay');
    const ids = vi.spyOn(operationsShipmentAssignmentRepository, 'securedDeliveryShipmentIdsOfDay');
    try {
      const view = await viewOf(RECORD);
      expect(view.shipments.find((s) => s.id === stray)?.placedCrewAssignmentId).toBe(crew6);
      expect(whole).not.toHaveBeenCalled();
      expect(ids).toHaveBeenCalledTimes(1);
    } finally {
      whole.mockRestore();
      ids.mockRestore();
    }
  });
});

// ── Round 33 — «انا عاوزك تفتحلى الايام اللى فاتت فى تسليم المحصنات ك روية فقط زى ما عملنا فى شاشة
// توزيع المحصنات» ─────────────────────────────────────────────────────────────────────────────────
//
// «تسليم المحصنات» reads the day through the same `GET /operations/secured/distribution` as «توزيع
// المحصنات», on the vault's own grant (`operationsVault.view`). A past day answers as its record
// (Round 30) and now says, to a reader of the vault, what was handed over, when and by whom
// (`recordHandovers` — the custody's release, its user the one whose token pressed «تسليم»). Its
// «تسليم» stays today's: `POST /operations/secured/dispatch` refuses a past day's van (Round 17).
describe('Round 33 — «تسليم المحصنات» on a PAST day: its record — what was handed over, when and by whom', () => {
  const PLAN = shift(63);
  /**
   * Six days ago on the Cairo calendar — a day that has passed, and no other suite's: Round 30's
   * record is three days ago, and its `stray` is due the day before that.
   */
  const RECORD = addDaysYmd(cairoYmd(new Date()), -6);
  /** The treasurer who pressed «تسليم» — named apart from every other user of this file. */
  const TREASURER = 'ops-r33-treasurer@ecms.local';
  /** When the release is set to have happened: 10:15 Cairo on RECORD's morning. */
  const HANDED_AT = new Date(cairoDayStart(RECORD).getTime() + (10 * 60 + 15) * 60_000);
  let treasurerToken = '';
  let crew7 = '';
  let outFirst = ''; // on van 7, handed over by the treasurer
  let outSecond = ''; // on van 7, handed over with it
  let keptInVault = ''; // on van 7, never handed over — still in the vault
  let neverReceived = ''; // on van 7, a draft the vault never took in
  let onNoVan = ''; // in the vault, due on the day, on no van

  beforeAll(async () => {
    const role = await rbacService.createRole(
      {
        name: { en: 'R33 treasurer', ar: 'أمين الخزينة R33' },
        permissionKeys: ['operationsVault.view', 'operationsVault.dispatch'],
      },
      adminId,
    );
    const { user } = await userService.create(
      {
        email: TREASURER,
        firstName: { ar: 'سامح', en: 'Sameh' },
        lastName: { ar: 'الخزين', en: 'Vault' },
        locale: 'ar',
        organization: { branchId: null, departmentId: null, sectionId: null, jobTitleId: null },
      },
      null,
    );
    await userService.setPassword(String(user._id), PASSWORD, 'passwordReset');
    await userService.forceActivate(String(user._id));
    await rbacService.ensureAssignment(String(user._id), String(role._id), 'organization');
    treasurerToken = await login(TREASURER);

    const van7 = await mkVehicle('OPS-R33-H');
    crew7 =
      (
        await planDay(PLAN, [{ vehicleId: van7, captainEmployeeIds: [capA], direction: 'المعادي' }])
      ).get(van7) ?? '';
    expect(crew7).not.toBe('');

    outFirst = (await book(PLAN, 'المعادي')).id;
    await intoVault(outFirst, 4);
    outSecond = (await book(PLAN, 'المعادي')).id;
    await intoVault(outSecond, 1);
    keptInVault = (await book(PLAN, 'المعادي')).id;
    await intoVault(keptInVault);
    neverReceived = (await book(PLAN, 'المعادي')).id;
    onNoVan = (await book(PLAN, 'الدقي')).id;
    await intoVault(onNoVan);
    const placed = await save(
      [outFirst, outSecond, keptInVault, neverReceived].map((shipmentId) => ({
        shipmentId,
        crewAssignmentId: crew7,
        captainEmployeeId: capA,
        version: null,
      })),
      PLAN,
    );
    expect(placed.status, JSON.stringify(placed.body)).toBe(200);
    // «تسليم» on the van's own day, by the treasurer — the only user who ever releases them.
    const out = await dispatchOn(
      PLAN,
      { crewAssignmentId: crew7, shipmentIds: [outFirst, outSecond] },
      TREASURER,
    );
    expect(out.status, JSON.stringify(out.body)).toBe(200);

    // …and the day passes: PLAN's shipments due on RECORD, its operating day RECORD's, the release
    // on RECORD's morning.
    const ids = [outFirst, outSecond, keptInVault, neverReceived, onNoVan];
    await OperationsShipmentModel.updateMany(
      { _id: { $in: ids } },
      { $set: { collectionDate: new Date(iso(RECORD)), deliveryDate: new Date(iso(RECORD)) } },
    ).exec();
    await OperationsShipmentModel.db
      .collection('operations_days')
      .updateOne({ date: new Date(iso(PLAN)) }, { $set: { date: new Date(iso(RECORD)) } });
    await OperationsVaultCustodyModel.updateMany(
      { shipmentId: { $in: [outFirst, outSecond] } },
      { $set: { releasedAt: HANDED_AT } },
    ).exec();
  });

  it('opens on the vault’s own grant as the record — the van, what rode it, and who handed what over and when', async () => {
    const view = await viewOf(RECORD, treasurerToken);
    expect(view).toMatchObject({ date: iso(RECORD), past: true, crewPlanVisible: false });
    expect(view.crews.map((c) => [c.crewAssignmentId, c.vehicleCode])).toEqual([
      [crew7, 'OPS-R33-H'],
    ]);
    const byId = new Map(view.shipments.map((s) => [s.id, s]));
    expect([...byId.keys()].sort()).toEqual(
      [outFirst, outSecond, keptInVault, neverReceived, onNoVan].sort(),
    );
    for (const id of [outFirst, outSecond]) {
      expect(byId.get(id), id).toMatchObject({
        status: 'dispatched',
        securedStage: 'dispatched',
        placedCrewAssignmentId: crew7,
      });
    }
    expect(byId.get(keptInVault)).toMatchObject({
      status: 'inVault',
      placedCrewAssignmentId: crew7,
      overdue: true,
    });
    expect(byId.get(neverReceived)).toMatchObject({
      status: 'draft',
      placedCrewAssignmentId: crew7,
    });
    expect(byId.get(onNoVan)).toMatchObject({ status: 'inVault', placedCrewAssignmentId: null });

    // Who handed over and when: the two that left, in the record's order, named by the directory
    // as the treasurer whose token pressed «تسليم» — never the admin who booked and placed them.
    expect(view.recordHandovers).toEqual([
      {
        shipmentId: outFirst,
        handedOverAt: HANDED_AT.toISOString(),
        handedOverByName: 'سامح الخزين',
      },
      {
        shipmentId: outSecond,
        handedOverAt: HANDED_AT.toISOString(),
        handedOverByName: 'سامح الخزين',
      },
    ]);
    // …and the counts the vault took them in with, the handed-over ones too.
    const counted = new Map((view.recordPackages ?? []).map((p) => [p.shipmentId, p.bags]));
    expect(counted.get(outFirst)).toBe(4);
    expect(counted.get(outSecond)).toBe(1);
    expect(counted.has(neverReceived)).toBe(false);
  });

  it('says who handed over to a reader of the vault only — and on no day but a past one', async () => {
    // The desk's reader sees the record, not the vault's release.
    const viewer = await viewOf(RECORD, viewerToken);
    expect(viewer.past).toBe(true);
    expect(viewer.recordHandovers).toBeNull();
    expect(viewer.recordPackages).toBeNull();
    // The admin holds the vault's grant among the rest: the same two.
    const admin = await viewOf(RECORD);
    expect(admin.recordHandovers?.map((h) => h.shipmentId)).toEqual([outFirst, outSecond]);
    // Today and a day to come list nothing that has left: no handovers to read.
    expect((await viewOf(cairoYmd(new Date()), treasurerToken)).recordHandovers).toBeNull();
    expect((await viewOf(DAY, treasurerToken)).recordHandovers).toBeNull();
    expect((await distribution(`?date=${RECORD}`, nobodyToken)).status).toBe(403);
  });

  it('keeps «تسليم» refused on the record’s van — 422 TODAY_ONLY, nothing released, the record as it was', async () => {
    const today = cairoYmd(new Date());
    const before = await read(keptInVault);
    const custodyBefore = await OperationsVaultCustodyModel.findOne({ shipmentId: keptInVault })
      .lean()
      .exec();
    expect(custodyBefore?.state).toBe('held');
    for (const token of [treasurerToken, adminToken]) {
      const res = await dispatch({ crewAssignmentId: crew7, shipmentIds: [keptInVault] }, token);
      expect(res.status, JSON.stringify(res.body)).toBe(422);
      expect(errorOf(res).code).toBe(ErrorCodes.OPERATIONS_DISPATCH_NOT_TODAY);
      expect(errorOf(res).details).toEqual([
        { field: 'crewAssignmentId', code: 'TODAY_ONLY', message: today },
      ]);
    }
    expect(await read(keptInVault)).toEqual(before);
    expect(
      await OperationsVaultCustodyModel.findOne({ shipmentId: keptInVault }).lean().exec(),
    ).toEqual(custodyBefore);
    const after = await viewOf(RECORD, treasurerToken);
    expect(after.recordHandovers?.map((h) => h.shipmentId)).toEqual([outFirst, outSecond]);
  });
});
