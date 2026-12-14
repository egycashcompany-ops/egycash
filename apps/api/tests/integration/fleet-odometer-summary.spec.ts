// The odometer's period figures (fleet dashboard P1-04), against a real database.
//
//   1. `GET /fleet/odometer/summary` = Σ the valid km of every row `GET /fleet/odometer` lists for
//      the same filters — with the vehicle set «النوع / التشغيل / الفرع» on a fixture WITH A DELETED
//      CAR, a negative row («قراءة تحتاج مراجعة»), an open row, a day without a counter and a row
//      kept from the old book;
//   2. `kmBreakdown`: Σ confirmed + Σ span = the summary's km = Σ by branch + the rows without a car,
//      a car out of service since the 5th does not keep the 5th pending on the 9th (N = 3), and
//      «في الورشة طوال الفترة» is asked of the period — an older visit that covered October still
//      counts when a newer, shorter one followed it;
//   3. `noReadingDigest` (R-07): on 2026-11-01 with N = 3 a last chain date of 2026-10-28 fires and
//      2026-10-29 does not, a workshop car never fires, a never-read car has its own line — and the
//      workshop is asked of the Cairo day (D07): a check-in dated tomorrow is not in it yet;
//   4. `explain()`: neither period read nor either no-reading step scans the collection.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type Express } from 'express';
import {
  SettingKeys,
  compareFleetVehicleCodes,
  platformPermissions,
  FLEET_ALARM_LEVELS,
  type FleetCatalogItemDto,
  type FleetMaintenanceAlarmDto,
  type FleetOdometerListMetaDto,
  type FleetOdometerLogDto,
  type FleetOdometerSummaryDto,
  type FleetVehicleDto,
  type FleetVehicleTypeDto,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { fleetPermissions } from '../../src/modules/fleet/fleet.module';
import { hrPermissions } from '../../src/modules/hr/hr.module';
import { rbacService } from '../../src/platform/rbac';
import { authService } from '../../src/platform/auth';
import { userService } from '../../src/platform/users';
import { settingsService } from '../../src/platform/settings';
import { getCache } from '../../src/infrastructure/redis/cache';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { type AuthContext } from '../../src/shared/types';
import { FleetOdometerLogModel } from '../../src/modules/fleet/odometer/odometer.model';
import { FleetVehicleModel } from '../../src/modules/fleet/vehicles/vehicle.model';
import { FleetMaintenanceVisitModel } from '../../src/modules/fleet/maintenance/maintenance.model';
import { fleetMaintenanceRepository } from '../../src/modules/fleet/maintenance/maintenance.repository';
import { fleetOdometerRepository } from '../../src/modules/fleet/odometer/odometer.repository';
import { fleetOdometerService } from '../../src/modules/fleet/odometer/odometer.service';
import { fleetVehicleRepository } from '../../src/modules/fleet/vehicles/vehicle.repository';

const PASSWORD = 'Str0ng#Pass!';
let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminToken: string;
let strangerToken: string;

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-fleet-odometer-summary-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

const data = <T>(res: request.Response): T => (res.body as { data: T }).data;
const get = (path: string, query: Record<string, unknown> = {}, token = adminToken) =>
  request(app).get(`/api/v1${path}`).query(query).set('Authorization', `Bearer ${token}`);
const post = (path: string, body: Record<string, unknown>) =>
  request(app).post(`/api/v1${path}`).set('Authorization', `Bearer ${adminToken}`).send(body);
const ok = <T>(res: request.Response, status = 200): T => {
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  return data<T>(res);
};
/** What a query looks like in a URL: lists comma-joined, as the browser sends them. */
const wire = (query: Record<string, unknown>): Record<string, string> =>
  Object.fromEntries(
    Object.entries(query).map(([key, value]) => [
      key,
      Array.isArray(value) ? value.join(',') : String(value),
    ]),
  );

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

/** Every row the register lists for a filter, all pages. */
const listed = async (query: Record<string, unknown>): Promise<FleetOdometerLogDto[]> => {
  const out: FleetOdometerLogDto[] = [];
  for (let page = 1; ; page += 1) {
    const res = await get('/fleet/odometer', wire({ ...query, page, pageSize: 100 }));
    const items = ok<FleetOdometerLogDto[]>(res);
    out.push(...items);
    if (items.length < 100) return out;
  }
};
/** The register's km column over its valid rows (R-14) — what the total must equal. */
const validKm = (rows: readonly FleetOdometerLogDto[]) =>
  rows
    .filter((r) => r.outReading !== null && r.km !== null && r.km >= 0)
    .reduce((sum, r) => sum + (r.km ?? 0), 0);

// ── the world ─────────────────────────────────────────────────────────────────────────────────

let B1: string;
let B2: string;
let T1: string;
let T2: string;
let O1: string;
let O2: string;

let counter = 0;
const mkVehicle = async (over: Record<string, unknown>): Promise<FleetVehicleDto> => {
  counter += 1;
  return ok<FleetVehicleDto>(
    await post('/fleet/vehicles', {
      code: `${400 + counter}`,
      typeId: T1,
      plateNumber: `ع د ${counter}`,
      chassisNumber: `OCH-${counter}`,
      motorNumber: `OMO-${counter}`,
      joinedAt: '2025-01-01T00:00:00.000Z',
      licenseExpiresAt: '2028-01-01T00:00:00.000Z',
      radio: { issi: `OISSI-${counter}` },
      branchId: B1,
      ...over,
    }),
    201,
  );
};

/** Readings recorded through the register, oldest first — each one closes the one before it. */
const read = async (
  car: FleetVehicleDto,
  readings: readonly (readonly [string, number | null])[],
) => {
  for (const [date, reading] of readings) {
    ok(await post('/fleet/odometer', { vehicleId: car.id, date, reading }), 201);
  }
};

let a1: FleetVehicleDto; // T1 · B1 · O1 — read every day, 1–9 October
let a2: FleetVehicleDto; // T2 · B2 · O2 — read on the 1st, 3rd (a day without a counter between), 4th, 9th
let oos: FleetVehicleDto; // T1 · B1 · O2 — read on the 4th and 5th, then out of service
let gone: FleetVehicleDto; // T2 · B1 · O1 — read on the 2nd and 3rd, then DELETED
let neg: FleetVehicleDto; // T1 · B2 · O2 — a book row with negative km on the 6th
let shop: FleetVehicleDto; // in the workshop since the 20th, last read that day
let stale28: FleetVehicleDto; // last read 2026-10-28
let fresh29: FleetVehicleDto; // last read 2026-10-29
let never: FleetVehicleDto; // never read
let twice: FleetVehicleDto; // never read; in the workshop 20 Sep → 1 Nov, then again since 2 Nov

const legacy = { isDeleted: false, schemaVersion: 1, createdBy: null, updatedBy: null };
const day = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);
const bookRow = (over: Record<string, unknown>) => ({
  ...legacy,
  vehicleId: null,
  vehicleCode: null,
  driver1EmployeeId: null,
  driver2EmployeeId: null,
  driver1Name: null,
  driver2Name: null,
  notes: null,
  ...over,
});

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();
  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    [...platformPermissions, ...hrPermissions, ...fleetPermissions].map((p) => p.key),
  );
  const adminUserId = await mkUser('odometer-summary@ecms.local');
  await rbacService.ensureAssignment(adminUserId, String(superAdmin._id), 'organization');
  const ctx: AuthContext = {
    userId: adminUserId,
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
  adminToken = await authService.signAccessToken(adminUserId, new Types.ObjectId().toString(), 0);
  const strangerId = await mkUser('odometer-stranger@ecms.local');
  strangerToken = await authService.signAccessToken(strangerId, new Types.ObjectId().toString(), 0);

  const mkBranch = async (code: string, ar: string): Promise<string> =>
    ok<{ id: string }>(await post('/platform/branches', { code, name: { ar, en: ar } }), 201).id;
  B1 = await mkBranch('91', 'فرع العداد الأول');
  B2 = await mkBranch('92', 'فرع العداد الثاني');
  const mkType = async (ar: string): Promise<string> =>
    ok<FleetVehicleTypeDto>(
      await post('/fleet/vehicle-types', { name: { ar, en: ar }, maintenanceIntervalKm: 10_000 }),
      201,
    ).id;
  T1 = await mkType('مصفحة العداد');
  T2 = await mkType('ميكروباص العداد');
  const mkCatalog = async (kind: string, ar: string): Promise<string> => {
    const seeded = ok<FleetCatalogItemDto[]>(
      await get('/fleet/catalog-items', { kind, pageSize: 100 }),
    ).find((item) => item.name.ar === ar);
    if (seeded !== undefined) return seeded.id;
    return ok<FleetCatalogItemDto>(
      await post('/fleet/catalog-items', { kind, name: { ar, en: ar } }),
      201,
    ).id;
  };
  O1 = await mkCatalog('operation', 'نقل أموال');
  O2 = await mkCatalog('operation', 'ATM');
  const workshopId = await mkCatalog('workshop', 'ورشة العداد');
  const workTypeId = await mkCatalog('workType', 'صيانة العداد');

  a1 = await mkVehicle({ typeId: T1, branchId: B1, operationId: O1 });
  a2 = await mkVehicle({ typeId: T2, branchId: B2, operationId: O2 });
  oos = await mkVehicle({ typeId: T1, branchId: B1, operationId: O2 });
  gone = await mkVehicle({ typeId: T2, branchId: B1, operationId: O1 });
  neg = await mkVehicle({ typeId: T1, branchId: B2, operationId: O2 });
  shop = await mkVehicle({ typeId: T1, branchId: B2, operationId: O1 });
  stale28 = await mkVehicle({ typeId: T1, branchId: B1, operationId: O1 });
  fresh29 = await mkVehicle({ typeId: T1, branchId: B1, operationId: O1 });
  never = await mkVehicle({ typeId: T2, branchId: B2, operationId: O2 });
  twice = await mkVehicle({ typeId: T1, branchId: B1, operationId: O1 });

  await read(
    a1,
    ['01', '02', '03', '04', '05', '06', '07', '08', '09'].map(
      (d, i) => [`2026-10-${d}`, 10_000 + 100 * i] as const,
    ),
  );
  await read(a2, [
    ['2026-10-01', 20_000],
    ['2026-10-03', 20_500],
    ['2026-10-04', 20_600],
    ['2026-10-09', 21_100],
  ]);
  // A day recorded WITHOUT a counter inside a2's span: it splits nothing.
  await read(a2, [['2026-10-02', null]]);
  await read(oos, [
    ['2026-10-04', 30_000],
    ['2026-10-05', 30_150],
  ]);
  await read(gone, [
    ['2026-10-02', 40_000],
    ['2026-10-03', 40_080],
  ]);
  await read(shop, [['2026-10-20', 50_000]]);
  await read(stale28, [
    ['2026-10-27', 60_000],
    ['2026-10-28', 60_100],
  ]);
  // A day recorded WITHOUT a counter after the last reading: who drove, not a reading.
  await read(stale28, [['2026-10-30', null]]);
  await read(fresh29, [['2026-10-29', 70_000]]);

  // Out of service since the 5th: its last row, dated the 5th, stays open for ever.
  ok(
    await post(`/fleet/vehicles/${oos.id}/status`, {
      status: 'outOfService',
      reason: 'حادث',
      version: oos.version,
    }),
  );
  // In the workshop since the 20th.
  ok(
    await post('/fleet/maintenance', {
      vehicleId: shop.id,
      inDate: '2026-10-20',
      workshopId,
      workTypeId,
    }),
    201,
  );
  // Two visits the API would not back-date: one that held the car all October (20 September →
  // 1 November), then a newer, shorter one still open since 2 November — the car's NEWEST visit.
  const visit = (inDate: string, outDate: string | null) => ({
    ...legacy,
    vehicleId: new Types.ObjectId(twice.id),
    vehicleCode: null,
    inDate: day(inDate),
    outDate: outDate === null ? null : day(outDate),
    workshopId: new Types.ObjectId(workshopId),
    workTypeId: new Types.ObjectId(workTypeId),
  });
  await FleetMaintenanceVisitModel.create([
    visit('2026-09-20', '2026-11-01'),
    visit('2026-11-02', null),
  ]);
  // Rows the API cannot write: a book's negative period on a registry car, and two readings kept
  // from the old book for a car the registry never had.
  await FleetOdometerLogModel.create([
    bookRow({
      vehicleId: new Types.ObjectId(neg.id),
      date: day('2026-10-06'),
      outReading: 9_000,
      inReading: 8_950,
      km: -50,
    }),
    bookRow({
      vehicleId: new Types.ObjectId(neg.id),
      date: day('2026-10-09'),
      outReading: 8_950,
      inReading: null,
      km: null,
    }),
    bookRow({
      vehicleCode: 'كوستر',
      date: day('2026-10-07'),
      outReading: 500,
      inReading: 540,
      km: 40,
    }),
    bookRow({
      vehicleCode: 'كوستر',
      date: day('2026-10-08'),
      outReading: 540,
      inReading: 570,
      km: 30,
    }),
  ]);

  // The deleted car: its readings were taken while it was live, then it left the registry.
  const del = await request(app)
    .delete(`/api/v1/fleet/vehicles/${gone.id}`)
    .set('Authorization', `Bearer ${adminToken}`);
  expect([200, 204]).toContain(del.status);

  await FleetOdometerLogModel.createIndexes();
}, 300_000);

afterAll(async () => {
  await getCache().close();
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

const OCTOBER = { from: '2026-10-01', to: '2026-10-31' };

describe('GET /fleet/odometer/summary — the register’s total (R-14)', () => {
  it('= Σ the valid km of every row the list shows, the negative row counted apart', async () => {
    const rows = await listed(OCTOBER);
    const summary = ok<FleetOdometerSummaryDto>(await get('/fleet/odometer/summary', OCTOBER));
    expect(summary.km).toBe(validKm(rows));
    expect(summary.validRows).toBe(
      rows.filter((r) => r.outReading !== null && (r.km ?? -1) >= 0).length,
    );
    expect(summary.invalidRows).toBe(1);
    expect(summary.openRows).toBe(
      rows.filter((r) => r.outReading !== null && r.km === null).length,
    );
    // a1 800 + a2 1100 + oos 150 + gone 80 + stale28 100 + the book's 70.
    expect(summary.km).toBe(2_300);
  });

  for (const [name, filter] of [
    ['a type', () => ({ typeIds: [T2] })],
    [
      'an operation and a branch (the deleted car included)',
      () => ({ operationIds: [O1], branchIds: [B1] }),
    ],
    ['codes and a type', () => ({ vehicleCodes: [a1.code, a2.code], typeIds: [T1] })],
    ['the old book’s code alone', () => ({ vehicleCodes: ['كوستر'] })],
  ] as const) {
    it(`with ${name}: the total = the list’s valid km, over the same rows`, async () => {
      const query = { ...OCTOBER, ...filter() };
      const rows = await listed(query);
      const summary = ok<FleetOdometerSummaryDto>(
        await get('/fleet/odometer/summary', wire(query)),
      );
      expect(summary.km).toBe(validKm(rows));
      expect(rows.length).toBeGreaterThan(0);
    });
  }

  it('the vehicle set reaches a deleted car’s history and stops the book’s codes standing alone', async () => {
    const byType = await listed({ ...OCTOBER, typeIds: [T2], operationIds: [O1] });
    expect(new Set(byType.map((r) => r.vehicleId))).toEqual(new Set([gone.id]));
    const codesAndType = await listed({
      ...OCTOBER,
      vehicleCodes: ['كوستر', a1.code],
      typeIds: [T1],
    });
    expect(new Set(codesAndType.map((r) => r.vehicleCode))).toEqual(new Set([a1.code]));
    const bookAlone = await listed({ ...OCTOBER, vehicleCodes: ['كوستر'] });
    expect(bookAlone.map((r) => r.km)).toEqual(expect.arrayContaining([40, 30]));
  });

  it('refuses paging (it is not a page) and a reader without `fleetOdometer.view`', async () => {
    expect((await get('/fleet/odometer/summary', { page: 1 })).status).toBe(400);
    expect((await get('/fleet/odometer/summary', OCTOBER, strangerToken)).status).toBe(403);
  });
});

describe('kmBreakdown — tabs 6–8 over the same rows (R-15, R-16)', () => {
  const RANGE = { from: '2026-10-01', to: '2026-10-09' };

  it('Σ confirmed + Σ span = the summary’s km = Σ by branch + the rows without a car', async () => {
    const km = await fleetOdometerService.kmBreakdown(RANGE, {
      today: '2026-10-09',
      staleDays: 3,
      byType: false,
      setNarrows: false,
    });
    const summary = ok<FleetOdometerSummaryDto>(await get('/fleet/odometer/summary', RANGE));
    const drawn = km.buckets.reduce((sum, b) => sum + b.confirmedKm + b.spanKm, 0);
    const branches = km.byBranch.reduce((sum, b) => sum + b.km, 0);
    expect(km.total).toBe(summary.km);
    expect(drawn).toBe(summary.km);
    expect(branches + (km.unregistered ?? 0)).toBe(summary.km);
    expect(km.unregistered).toBe(70);
    expect(km.invalidRows).toBe(summary.invalidRows);
    // a2's 1st → 3rd and 4th → 9th, and the book's 8th (its next reading never came).
    expect(km.spans).toEqual({ km: 500 + 500 + 30, count: 3 });
  });

  it('a car out of service since the 5th does not keep the 5th pending on the 9th: confirmed through the 8th', async () => {
    const km = await fleetOdometerService.kmBreakdown(RANGE, {
      today: '2026-10-09',
      staleDays: 3,
      byType: false,
      setNarrows: false,
    });
    expect(km.buckets.find((b) => b.key === '2026-10-05')).toMatchObject({
      confirmed: true,
      stale: 1,
      pending: 0,
    });
    expect(km.confirmedThrough).toBe('2026-10-08');
    expect(km.closedDays).toBe(8);
    expect(km.buckets.find((b) => b.key === '2026-10-09')).toMatchObject({ confirmed: false });
    expect(km.withoutReadings).toEqual(
      expect.arrayContaining([
        { vehicleId: never.id, code: never.code, reason: 'noRow' },
        { vehicleId: shop.id, code: shop.code, reason: 'noRow' },
      ]),
    );
    // The deleted car's km stays in the total, but it is never ranked.
    expect(km.top5.map((r) => r.vehicleId)).not.toContain(gone.id);
    expect(km.bottom5.map((r) => r.vehicleId)).not.toContain(oos.id);
  });

  it('«في الورشة طوال الفترة» is asked of the period: an older visit covering it counts though a newer one followed', async () => {
    const ctx = { today: '2026-11-03', staleDays: 3, byType: false, setNarrows: false };
    const km = await fleetOdometerService.kmBreakdown(OCTOBER, ctx);
    const reasons = new Map(km.withoutReadings.map((r) => [r.vehicleId, r.reason]));
    expect(reasons.get(twice.id)).toBe('inWorkshop');
    // Y = the set's active cars less (d) and (f): `twice` is not one of them.
    const set = [a1.code, never.code, twice.code];
    const narrowed = await fleetOdometerService.kmBreakdown(
      { ...OCTOBER, vehicleCodes: set },
      { ...ctx, setNarrows: true },
    );
    expect(narrowed.coverage).toEqual({
      withReadings: 1,
      of: 2,
      active: 3,
      inWorkshop: 1,
      joinedAfter: 0,
    });
    expect(new Map(narrowed.withoutReadings.map((r) => [r.vehicleId, r.reason]))).toEqual(
      new Map([
        [never.id, 'noRow'],
        [twice.id, 'inWorkshop'],
      ]),
    );
    // A period the older visit did not cover from its first day: not (d).
    const late = await fleetOdometerService.kmBreakdown(
      { from: '2026-09-15', to: '2026-10-31', vehicleCodes: set },
      { ...ctx, setNarrows: true },
    );
    expect(late.coverage).toEqual({
      withReadings: 1,
      of: 3,
      active: 3,
      inWorkshop: 0,
      joinedAfter: 0,
    });
    expect(late.withoutReadings.find((r) => r.vehicleId === twice.id)?.reason).toBe('noRow');
  });

  it('with a set and ONE branch in scope: the km by type, and no «غير مسجّلة» line', async () => {
    const km = await fleetOdometerService.kmBreakdown(
      { ...RANGE, branchIds: [B1] },
      { today: '2026-10-09', staleDays: 3, byType: true, setNarrows: true },
    );
    const summary = ok<FleetOdometerSummaryDto>(
      await get('/fleet/odometer/summary', wire({ ...RANGE, branchIds: [B1] })),
    );
    expect(km.total).toBe(summary.km);
    expect(km.unregistered).toBeNull();
    expect(km.byBranch.map((b) => b.branchId)).toEqual([B1]);
    expect((km.byType ?? []).reduce((sum, t) => sum + t.km, 0)).toBe(summary.km);
  });

  it('«كل فروعي» (two branches in scope): the km by branch, never by type (D10)', async () => {
    const km = await fleetOdometerService.kmBreakdown(
      { ...RANGE, branchIds: [B1, B2] },
      { today: '2026-10-09', staleDays: 3, byType: false, setNarrows: true },
    );
    const summary = ok<FleetOdometerSummaryDto>(
      await get('/fleet/odometer/summary', wire({ ...RANGE, branchIds: [B1, B2] })),
    );
    expect(km.total).toBe(summary.km);
    expect(km.byType).toBeNull();
    expect(new Set(km.byBranch.map((b) => b.branchId))).toEqual(new Set([B1, B2]));
    expect(km.byBranch.reduce((sum, b) => sum + b.km, 0)).toBe(summary.km);
  });
});

describe('kmBreakdown — «العدادات والكيلومترات»: no distance, never read, readings to review, makes', () => {
  const ctx = { today: '2026-11-03', staleDays: 3, byType: false, setNarrows: false };

  it('the cars with no distance in October, and of them the one never read at ANY date', async () => {
    const km = await fleetOdometerService.kmBreakdown(OCTOBER, ctx);
    // Y: the active cars (twice is in the workshop all October; oos is out of service; gone is
    // deleted) — a1, a2 and stale28 drove; neg (a row to review and an open one), shop and fresh29
    // (an open row each) and never (no row at all) did not.
    expect(km.coverage).toEqual({
      withReadings: 3,
      of: 7,
      active: 8,
      inWorkshop: 1,
      joinedAfter: 0,
    });
    expect(km.noDistance.cars).toBe(4);
    expect(new Set(km.noDistance.codes)).toEqual(
      new Set([neg.code, shop.code, fresh29.code, never.code]),
    );
    expect(km.noDistance.codes).toEqual([...km.noDistance.codes].sort(compareFleetVehicleCodes));
    // neg, shop and fresh29 have chain rows; never has none at any date.
    expect(km.noDistance.neverRead).toBe(1);
    expect(km.noDistance.neverReadCodes).toEqual([never.code]);
  });

  it('the readings to review: the register’s negative row, from its out reading down by its km', async () => {
    const km = await fleetOdometerService.kmBreakdown(OCTOBER, ctx);
    const summary = ok<FleetOdometerSummaryDto>(await get('/fleet/odometer/summary', OCTOBER));
    expect(km.invalidRows).toBe(summary.invalidRows);
    expect(km.invalidList).toEqual([
      {
        vehicleId: neg.id,
        code: neg.code,
        deleted: false,
        typeName: expect.objectContaining({ ar: 'مصفحة العداد' }) as unknown,
        date: '2026-10-06',
        from: 9_000,
        to: 8_950,
        km: -50,
      },
    ]);
  });

  it('names the ranked cars by their make without a branch (the km by type stays the branch’s)', async () => {
    const km = await fleetOdometerService.kmBreakdown(OCTOBER, ctx);
    expect(km.byType).toBeNull();
    const makes = new Map([
      [a1.id, 'مصفحة العداد'],
      [a2.id, 'ميكروباص العداد'],
      [stale28.id, 'مصفحة العداد'],
      [gone.id, 'ميكروباص العداد'],
      [oos.id, 'مصفحة العداد'],
    ]);
    expect(km.top5.length).toBeGreaterThan(0);
    for (const row of [...km.top5, ...km.bottom5]) {
      expect(row.typeName?.ar, row.code).toBe(makes.get(row.vehicleId));
    }
  });
});

describe('noReadingDigest — «بلا قراءة عداد منذ N أيام» (R-07)', () => {
  it('on 2026-11-01 with N = 3: the 28th fires, the 29th does not, the workshop car never does', async () => {
    const digest = await fleetOdometerService.noReadingDigest({ today: '2026-11-01', days: 3 });
    const stale = new Map(digest.stale.map((s) => [s.vehicleId, s.lastDate]));
    expect(stale.get(stale28.id)).toBe('2026-10-28');
    expect(stale.has(fresh29.id)).toBe(false);
    expect(stale.has(shop.id)).toBe(false);
    expect(stale.has(oos.id)).toBe(false); // not active
    expect(stale.has(gone.id)).toBe(false); // deleted
    expect(stale.get(a1.id)).toBe('2026-10-09');
    // D07: `twice` left its first visit on the 1st and its next one is dated the 2nd — on the 1st it
    // is outside the workshop (as «في الورشة الآن» says), so it is never-read too.
    expect(digest.neverRead).toEqual(
      [never, twice]
        .sort((x, y) => compareFleetVehicleCodes(x.code, y.code))
        .map((car) => ({ vehicleId: car.id, code: car.code })),
    );
    expect(stale.has(never.id)).toBe(false);
  });

  it('on 2026-11-02 the visit dated that day holds `twice`: it leaves the never-read list (D07)', async () => {
    const digest = await fleetOdometerService.noReadingDigest({ today: '2026-11-02', days: 3 });
    expect(digest.neverRead).toEqual([{ vehicleId: never.id, code: never.code }]);
    expect(digest.stale.map((s) => s.vehicleId)).not.toContain(shop.id);
  });

  it('narrowed to some cars, it answers for those cars only', async () => {
    const digest = await fleetOdometerService.noReadingDigest({
      today: '2026-11-01',
      days: 3,
      vehicleIds: [stale28.id, fresh29.id, never.id],
    });
    expect(digest.stale).toEqual([
      { vehicleId: stale28.id, code: stale28.code, lastDate: '2026-10-28' },
    ]);
    expect(digest.neverRead.map((n) => n.vehicleId)).toEqual([never.id]);
  });

  it('counts and lists: the longest gap first (then the code), at most three, with makes and days', async () => {
    const digest = await fleetOdometerService.noReadingDigest({ today: '2026-11-01', days: 3 });
    expect(digest.staleCount).toBe(digest.stale.length);
    expect(digest.neverReadCount).toBe(digest.neverRead.length);
    // a1, a2 and neg were last read on the 9th, stale28 on the 28th: the three of the 9th, by code.
    const ninth = [a1, a2, neg].sort((x, y) => compareFleetVehicleCodes(x.code, y.code));
    expect(digest.staleRows).toEqual(
      ninth.map((car) => ({
        vehicleId: car.id,
        code: car.code,
        typeName: expect.objectContaining({
          ar: car.id === a2.id ? 'ميكروباص العداد' : 'مصفحة العداد',
        }) as unknown,
        lastDate: '2026-10-09',
        days: 23,
      })),
    );
    expect(digest.staleRows.map((r) => r.vehicleId)).not.toContain(stale28.id);
    // `never` (T2) and `twice` (T1, outside the workshop on the 1st — D07), by code.
    expect(digest.neverReadRows).toEqual(
      [never, twice]
        .sort((x, y) => compareFleetVehicleCodes(x.code, y.code))
        .map((car) => ({
          vehicleId: car.id,
          code: car.code,
          typeName: expect.objectContaining({
            ar: car.id === never.id ? 'ميكروباص العداد' : 'مصفحة العداد',
          }) as unknown,
        })),
    );
  });

  it('a day recorded without a counter is not a reading: the 28th stays the latest', async () => {
    const latest = await fleetOdometerRepository.latestChainDates([stale28.id]);
    expect(latest.get(stale28.id)).toBe('2026-10-28');
    const since = await fleetOdometerRepository.vehiclesReadSince([stale28.id], '2026-10-29');
    expect(since.has(stale28.id)).toBe(false);
  });
});

describe('explain() — the period reads never scan the collection', () => {
  // An index scan — or a distinct scan, one key per car (`ix_live_vehicle_date` lets the cars read
  // since the cutoff be found that way) — and no collection scan anywhere in the plan.
  const noCollscan = (plan: unknown) => {
    const text = JSON.stringify(plan);
    expect(text).toMatch(/IXSCAN|DISTINCT_SCAN/);
    expect(text).not.toContain('COLLSCAN');
  };

  it('the km window, unfiltered and with a vehicle set', async () => {
    for (const query of [
      { from: '2026-10-01', to: '2026-10-31' },
      { from: '2026-10-01', to: '2026-10-31', typeIds: [T1], branchIds: [B1] },
    ]) {
      const filter = await fleetOdometerService.kmWindowFilter(query);
      noCollscan(await FleetOdometerLogModel.find(filter).explain('queryPlanner'));
    }
  });

  it('«في الورشة طوال الفترة»: the visits of the asked cars, through ix_vehicle_in', async () => {
    const filter = fleetMaintenanceRepository.workshopThroughoutFilter(
      [a1.id, shop.id, twice.id],
      OCTOBER,
    );
    const plan = JSON.stringify(
      await FleetMaintenanceVisitModel.find(filter).explain('queryPlanner'),
    );
    expect(plan).toContain('ix_vehicle_in');
    expect(plan).not.toContain('COLLSCAN');
  });

  it('both no-reading steps', async () => {
    const ids = [a1.id, a2.id, stale28.id, never.id];
    noCollscan(
      await FleetOdometerLogModel.aggregate(
        fleetOdometerRepository.readSincePipeline(ids, '2026-10-29'),
      ).explain('queryPlanner'),
    );
    // Step 2 runs over the registry, one document per car, and seeks each car's newest chain row
    // with `$limit: 1` — never the car's whole history — through ix_live_vehicle_date: the live
    // rows by day, «on the chain» answered by the key (it was ix_vehicle_date until 2026-12-13).
    const plan = JSON.stringify(
      await FleetVehicleModel.aggregate(
        fleetOdometerRepository.latestChainDatesPipeline(ids),
      ).explain('executionStats'),
    );
    expect(plan).not.toContain('COLLSCAN');
    const lookup = (JSON.parse(plan) as { stages?: Record<string, unknown>[] }).stages?.find(
      (stage) => '$lookup' in stage,
    );
    expect(lookup?.['collectionScans']).toBe(0);
    expect(lookup?.['indexesUsed']).toEqual(['ix_live_vehicle_date']);
    expect(Number(lookup?.['totalDocsExamined'])).toBeLessThanOrEqual(ids.length * 2);
  });
});

describe('GET /fleet/odometer/latest-readings — the car card’s «آخر قراءة عداد», every car', () => {
  // «تمام وزود اخر عداد». The card read the alarms list, which covers ACTIVE cars only, so a car
  // out of service after an accident showed «—» («none on file») although its log has readings.
  // D25: beside the highest reading (the alarm's figure) it carries the NEWEST row on the chain —
  // what the dashboard's «آخر قراءة» dates and the register lists first.
  type Point = { reading: number; date: string };
  type Latest = {
    vehicleId: string;
    latestReading: number;
    latestReadingAt: string;
    newest: Point;
  };
  const URL = '/fleet/odometer/latest-readings';
  const byCar = (rows: readonly Latest[]) => new Map(rows.map((row) => [row.vehicleId, row]));
  let odometerOnly = '';
  let maintenanceOnly = '';

  beforeAll(async () => {
    const reader = async (email: string, key: string): Promise<string> => {
      const role = await rbacService.createRole(
        { name: { en: key, ar: key }, permissionKeys: [key] },
        new Types.ObjectId().toString(),
      );
      const userId = await mkUser(email);
      await rbacService.ensureAssignment(userId, String(role._id), 'organization');
      return authService.signAccessToken(userId, new Types.ObjectId().toString(), 0);
    };
    odometerOnly = await reader('latest-odo@ecms.local', 'fleetOdometer.view');
    maintenanceOnly = await reader('latest-maint@ecms.local', 'fleetMaintenance.view');
  });

  it('lists an OUT-OF-SERVICE car’s last reading — the alarms leave it out', async () => {
    const latest = byCar(ok<Latest[]>(await get(URL)));
    expect(latest.get(oos.id)).toEqual({
      vehicleId: oos.id,
      latestReading: 30_150,
      latestReadingAt: '2026-10-05T00:00:00.000Z',
      newest: { reading: 30_150, date: '2026-10-05T00:00:00.000Z' },
    });
    const alarms = ok<{ vehicleId: string }[]>(await get('/fleet/odometer/alarms'));
    expect(alarms.map((row) => row.vehicleId)).not.toContain(oos.id);
  });

  it('is the alarm’s own figure for an active car, and leaves out a deleted or never-read car', async () => {
    const latest = byCar(ok<Latest[]>(await get(URL)));
    const alarms = ok<
      {
        vehicleId: string;
        latestReading: number | null;
        latestReadingAt: string | null;
        newestReading: Point | null;
      }[]
    >(await get('/fleet/odometer/alarms'));
    for (const alarm of alarms.filter((row) => row.latestReading !== null)) {
      expect(latest.get(alarm.vehicleId), alarm.vehicleId).toEqual({
        vehicleId: alarm.vehicleId,
        latestReading: alarm.latestReading,
        latestReadingAt: alarm.latestReadingAt,
        newest: alarm.newestReading,
      });
    }
    expect(latest.get(a1.id)?.latestReading).toBe(10_800);
    expect(latest.has(gone.id), 'a deleted car gets no card').toBe(false);
    expect(latest.has(never.id), 'no reading on file → no row; the card says «—»').toBe(false);
  });

  it('D25: the newest chain row beside the highest — apart only where the readings went backwards', async () => {
    const latest = byCar(ok<Latest[]>(await get(URL)));
    // «neg»: 9,000 → 8,950 on the 6th (−50, a reading to review), opened again at 8,950 on the 9th.
    // The highest reading is the 6th's 9,000; the card's «آخر قراءة عداد» is the 9th's 8,950 —
    // the day the register lists first for the car and the dashboard's «آخر قراءة» names.
    expect(latest.get(neg.id)).toEqual({
      vehicleId: neg.id,
      latestReading: 9_000,
      latestReadingAt: '2026-10-06T00:00:00.000Z',
      newest: { reading: 8_950, date: '2026-10-09T00:00:00.000Z' },
    });
    const register = ok<FleetOdometerLogDto[]>(
      await get('/fleet/odometer', { vehicleCodes: neg.code, sort: 'date:desc', pageSize: 1 }),
    );
    expect(register.map((row) => [row.date, row.outReading])).toEqual([
      ['2026-10-09T00:00:00.000Z', 8_950],
    ]);
    // A healthy chain: the two are one row.
    expect(latest.get(a1.id)?.newest).toEqual({
      reading: 10_800,
      date: '2026-10-09T00:00:00.000Z',
    });
    expect(latest.get(a1.id)?.latestReadingAt).toBe('2026-10-09T00:00:00.000Z');
  });

  it('answers either audience the alarms serve, and no one else', async () => {
    expect((await get(URL, {}, odometerOnly)).status).toBe(200);
    expect((await get(URL, {}, maintenanceOnly)).status).toBe(200);
    expect((await get(URL, {}, strangerToken)).status).toBe(403);
    expect((await request(app).get(`/api/v1${URL}`)).status).toBe(401);
  });
});

describe('kmBreakdown — a car deleted after its row to review (no dead link)', () => {
  // Last in the file and in August, so the October world above is untouched.
  const AUGUST = { from: '2026-08-01', to: '2026-08-31' };
  const ctx = { today: '2026-11-03', staleDays: 3, byType: false, setNarrows: false };

  it('keeps the row, flags the car deleted (its file is 404); its day lists it, its code does not', async () => {
    const late = await mkVehicle({ typeId: T1, branchId: B1, operationId: O1 });
    await FleetOdometerLogModel.create([
      bookRow({
        vehicleId: new Types.ObjectId(late.id),
        date: day('2026-08-12'),
        outReading: 5_000,
        inReading: 4_960,
        km: -40,
      }),
    ]);
    const del = await request(app)
      .delete(`/api/v1/fleet/vehicles/${late.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect([200, 204]).toContain(del.status);

    const km = await fleetOdometerService.kmBreakdown(AUGUST, ctx);
    expect(km.invalidList).toEqual([
      {
        vehicleId: late.id,
        code: late.code,
        deleted: true,
        typeName: expect.objectContaining({ ar: 'مصفحة العداد' }) as unknown,
        date: '2026-08-12',
        from: 5_000,
        to: 4_960,
        km: -40,
      },
    ]);
    // The web gives this row no car link: the car's file is no longer served.
    expect((await get(`/fleet/vehicles/${late.id}`)).status).toBe(404);
    // The register's code filter finds live cars only — so the web's «فتح» for this row opens
    // that ONE day without the code (`kmDay`), under the set's types, which reach deleted cars.
    const byCode = await listed({ vehicleCodes: late.code, from: '2026-08-12', to: '2026-08-12' });
    expect(byCode).toEqual([]);
    const theDay = await listed({ typeIds: [T1], from: '2026-08-12', to: '2026-08-12' });
    expect(theDay.filter((r) => r.vehicleId === late.id).map((r) => [r.outReading, r.km])).toEqual([
      [5_000, -40],
    ]);
  });
});

/**
 * «إضافة بيان الفرع فى شاشة العدادات + الفلتر» (owner 2026-12-08) — every row of the register
 * carries the CAR's «الفرع» today, joined for the page in one lookup at most (`branchesOnPage`): no
 * stored field, no migration. And the alarms the board reads carry the same branch.
 */
describe('«الفرع» on every odometer row — the CAR’s branch today', () => {
  // Last in the file, and in July, so the October and August worlds above are untouched.
  const JULY = { from: '2026-07-01', to: '2026-07-31' };
  const patch = (path: string, body: Record<string, unknown>) =>
    request(app).patch(`/api/v1${path}`).set('Authorization', `Bearer ${adminToken}`).send(body);

  it('the list names each car’s branch; a deleted car keeps its; an old-book row has none', async () => {
    const rows = await listed(OCTOBER);
    const branchOf = (carId: string) =>
      new Set(rows.filter((r) => r.vehicleId === carId).map((r) => r.branchId));
    expect(branchOf(a1.id)).toEqual(new Set([B1]));
    expect(branchOf(a2.id)).toEqual(new Set([B2]));
    expect(branchOf(gone.id), 'a deleted car keeps its branch').toEqual(new Set([B1]));
    const book = rows.filter((r) => r.vehicleId === null);
    expect(book.length).toBeGreaterThan(0);
    expect(new Set(book.map((r) => r.branchId))).toEqual(new Set([null]));
  });

  it('`branchIds` narrows the list to the branch’s cars, and the old book drops out', async () => {
    const b1 = await listed({ ...OCTOBER, branchIds: [B1] });
    expect(b1.length).toBeGreaterThan(0);
    expect(new Set(b1.map((r) => r.branchId))).toEqual(new Set([B1]));
    expect(b1.some((r) => r.vehicleId === null)).toBe(false);
    const both = await listed({ ...OCTOBER, branchIds: [B1, B2] });
    expect(new Set(both.map((r) => r.branchId))).toEqual(new Set([B1, B2]));
    const all = await listed(OCTOBER);
    expect(both).toHaveLength(all.filter((r) => r.vehicleId !== null).length);
  });

  it('a car that moved shows — and filters — its old readings under its NEW branch', async () => {
    const moved = await mkVehicle({ typeId: T1, branchId: B1, operationId: O1 });
    const first = ok<FleetOdometerLogDto>(
      await post('/fleet/odometer', { vehicleId: moved.id, date: '2026-07-01', reading: 1_000 }),
      201,
    );
    expect(first.branchId, 'the recorded reading answers with the car’s branch').toBe(B1);
    ok(
      await post('/fleet/odometer', { vehicleId: moved.id, date: '2026-07-02', reading: 1_100 }),
      201,
    );

    await FleetVehicleModel.updateOne(
      { _id: new Types.ObjectId(moved.id) },
      { $set: { branchId: new Types.ObjectId(B2) } },
    );

    const mine = (rows: readonly FleetOdometerLogDto[]) =>
      rows.filter((r) => r.vehicleId === moved.id);
    const now = mine(await listed(JULY));
    expect(now.map((r) => r.branchId)).toEqual([B2, B2]);
    expect(mine(await listed({ ...JULY, branchIds: [B2] }))).toHaveLength(2);
    expect(mine(await listed({ ...JULY, branchIds: [B1] }))).toEqual([]);

    // A correction answers with the car's branch today too.
    const row = now.find((r) => r.date.startsWith('2026-07-02'))!;
    const corrected = ok<FleetOdometerLogDto>(
      await patch(`/fleet/odometer/${row.id}`, { notes: 'ملاحظة', version: row.version }),
    );
    expect(corrected.branchId).toBe(B2);

    // …and so do the alarms the board reads: the car's branch, read with the car.
    const alarms = ok<{ vehicleId: string; branchId: string | null }[]>(
      await get('/fleet/odometer/alarms'),
    );
    expect(alarms.find((a) => a.vehicleId === moved.id)?.branchId).toBe(B2);
    expect(alarms.find((a) => a.vehicleId === a1.id)?.branchId).toBe(B1);
    expect(alarms.find((a) => a.vehicleId === a2.id)?.branchId).toBe(B2);
  });

  // #894 hands the screen the alarm projection the list computed anyway; it also already holds
  // every ACTIVE car's branch, read with the car. So a list ordered by the alarm asks the registry
  // only for the cars the projection does not cover — and every row names the same branch either way.
  it('ordered by the alarm, the active cars’ branches come from the projection; the registry is asked only for the rest', async () => {
    const plain = await listed(OCTOBER);
    const spy = vi.spyOn(fleetVehicleRepository, 'branchIdsByIds');
    let sorted: FleetOdometerLogDto[];
    let calls: (readonly string[])[];
    try {
      sorted = await listed({ ...OCTOBER, sort: 'alarmRemaining:asc' });
      // Read before the restore, which clears them.
      calls = spy.mock.calls.map(([ids]) => ids);
    } finally {
      spy.mockRestore();
    }
    const branchById = (rows: readonly FleetOdometerLogDto[]) =>
      new Map(rows.map((r) => [r.id, r.branchId]));
    expect(sorted).toHaveLength(plain.length);
    expect(branchById(sorted)).toEqual(branchById(plain));

    const projected = new Set(
      ok<FleetMaintenanceAlarmDto[]>(await get('/fleet/odometer/alarms')).map((a) => a.vehicleId),
    );
    const cars = new Set(sorted.flatMap((r) => (r.vehicleId === null ? [] : [r.vehicleId])));
    const asked = new Set(calls.flat());
    expect(asked).toEqual(new Set([...cars].filter((id) => !projected.has(id))));
    // The out-of-service and the deleted car are not projected: the registry names their branch.
    expect(asked.has(oos.id) && asked.has(gone.id)).toBe(true);
    expect(asked.has(a1.id) || asked.has(a2.id), 'an active car is not asked again').toBe(false);
    expect(sorted.find((r) => r.vehicleId === gone.id)?.branchId).toBe(B1);
    expect(sorted.find((r) => r.vehicleId === a2.id)?.branchId).toBe(B2);
  });

  it('under the alarm filter, `branchIds` narrows the rows AND the total the list carries', async () => {
    const view = { ...OCTOBER, alerts: [...FLEET_ALARM_LEVELS] };
    const res = await get(
      '/fleet/odometer',
      wire({ ...view, branchIds: [B1], page: 1, pageSize: 100, withSummary: true }),
    );
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const { data: rows, meta } = res.body as {
      data: FleetOdometerLogDto[];
      meta: FleetOdometerListMetaDto;
    };
    expect(rows.length).toBeGreaterThan(0);
    expect(new Set(rows.map((r) => r.branchId))).toEqual(new Set([B1]));
    expect(meta.alarms?.length).toBeGreaterThan(0);
    expect(new Set(meta.alarms?.map((a) => a.branchId))).toEqual(new Set([B1]));

    const narrowed = ok<FleetOdometerSummaryDto>(
      await get('/fleet/odometer/summary', wire({ ...view, branchIds: [B1] })),
    );
    const whole = ok<FleetOdometerSummaryDto>(await get('/fleet/odometer/summary', wire(view)));
    expect(meta.summary).toEqual(narrowed);
    expect(narrowed).not.toEqual(whole);
    expect(narrowed.km).toBe(validKm(await listed({ ...view, branchIds: [B1] })));
  });
});
