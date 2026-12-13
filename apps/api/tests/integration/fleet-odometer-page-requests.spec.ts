// «منع تكرار الطلب في الصفحة» (owner, 2026-12-13) — the alarm projection is computed ONCE per view
// of the odometer log, counted at the repository.
//
// The profiler had the projection's reads twice in the same second on every open of
// /fleet/odometer. The screen shows three answers — the page of rows, the total over its filters,
// and beside each row the car's maintenance figure from the whole fleet's alarm projection
// (`/fleet/odometer/alarms`) — and the projection is also what the LIST computes to order its rows
// by «فارق عداد الصيانة» or pick them by «الإنذار», and what the TOTAL computes under that filter.
// The order and the filter are remembered across visits, so a reader who once sorted by the column
// opened the screen that way every time: two projections for one view, three under the filter.
//
// Now the request that computes it anyway hands back what the screen needs of it
// (`FleetOdometerListMetaDto`), and the screen asks nothing more (`odometerRequests`, apps/web).
// Every projection reads each car's latest reading exactly once (`computeAlarms`), so the calls to
// `latestReadings` ARE the projections computed.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type Express } from 'express';
import {
  SettingKeys,
  platformPermissions,
  type FleetMaintenanceAlarmDto,
  type FleetOdometerListMetaDto,
  type FleetOdometerLogDto,
  type FleetOdometerSummaryDto,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { fleetPermissions } from '../../src/modules/fleet/fleet.module';
import { rbacService } from '../../src/platform/rbac';
import { authService } from '../../src/platform/auth';
import { userService } from '../../src/platform/users';
import { settingsService } from '../../src/platform/settings';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { type AuthContext } from '../../src/shared/types';
import { FleetOdometerLogModel } from '../../src/modules/fleet/odometer/odometer.model';
import { fleetOdometerRepository } from '../../src/modules/fleet/odometer/odometer.repository';
import { FleetVehicleModel } from '../../src/modules/fleet/vehicles/vehicle.model';
import { FleetVehicleTypeModel } from '../../src/modules/fleet/vehicle-types/vehicle-type.model';
import { FleetCatalogItemModel } from '../../src/modules/fleet/catalogs/catalog-item.model';
import { FleetMaintenanceVisitModel } from '../../src/modules/fleet/maintenance/maintenance.model';

const PASSWORD = 'Str0ng#Pass!';
let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let token: string;

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-fleet-odometer-page-requests-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

const get = (path: string, query: Record<string, string> = {}) =>
  request(app).get(`/api/v1${path}`).query(query).set('Authorization', `Bearer ${token}`);
const body = <T, M = undefined>(res: request.Response): { data: T; meta: M } => {
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body as { data: T; meta: M };
};

const DAY = 86_400_000;
const CARS = 12;
const FIRST = Date.UTC(2026, 10, 1);
const FROM = '2026-11-01';
const TO = '2026-11-30';

/** The three requests the screen can send, as it sends them for a view. */
const LIST = (view: Record<string, string>) =>
  get('/fleet/odometer', { from: FROM, to: TO, page: '1', pageSize: '25', ...view });
const SUMMARY = (view: Record<string, string>) => {
  const filters = Object.fromEntries(Object.entries(view).filter(([key]) => key !== 'sort'));
  return get('/fleet/odometer/summary', { from: FROM, to: TO, ...filters });
};
const ALARMS = () => get('/fleet/odometer/alarms');

/** The projections a set of requests computed — one `latestReadings` per projection. */
const projections = async (send: () => Promise<unknown>): Promise<number> => {
  const spy = vi.spyOn(fleetOdometerRepository, 'latestReadings');
  try {
    await send();
    return spy.mock.calls.length;
  } finally {
    spy.mockRestore();
  }
};

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();
  const role = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    [...platformPermissions, ...fleetPermissions].map((p) => p.key),
  );
  const { user } = await userService.create(
    {
      email: 'odometer-requests@ecms.local',
      firstName: { ar: 'م', en: 'T' },
      lastName: { ar: 'م', en: 'T' },
      locale: 'en',
      organization: { branchId: null, departmentId: null, sectionId: null, jobTitleId: null },
    },
    null,
  );
  const userId = String(user._id);
  await userService.setPassword(userId, PASSWORD, 'passwordReset');
  await userService.forceActivate(userId);
  await rbacService.ensureAssignment(userId, String(role._id), 'organization');
  const ctx: AuthContext = {
    userId,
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
  token = await authService.signAccessToken(userId, new Types.ObjectId().toString(), 0);

  // A make with a 10,000 km interval, a counting work type, and twelve cars a month into the cycle
  // at different distances — so «الإنذار» picks some and not others.
  const typeId = (
    await FleetVehicleTypeModel.create({
      name: { ar: 'نوع طلبات العدادات', en: 'Odometer requests type' },
      maintenanceIntervalKm: 10_000,
    })
  )._id;
  const workTypeId = (
    await FleetCatalogItemModel.create({
      kind: 'workType',
      name: { ar: 'صيانة طلبات العدادات', en: 'Odometer requests service' },
      countsForAlarm: true,
    })
  )._id;
  const workshopId = (
    await FleetCatalogItemModel.create({
      kind: 'workshop',
      name: { ar: 'ورشة طلبات العدادات', en: 'Odometer requests workshop' },
    })
  )._id;
  const cars = await FleetVehicleModel.insertMany(
    Array.from({ length: CARS }, (_, i) => ({
      code: `RQ-${i + 1}`,
      typeId,
      plateNumber: `TEST RQ ${i + 1}`,
      chassisNumber: `TEST-RQ-CH-${i + 1}`,
      motorNumber: `TEST-RQ-MO-${i + 1}`,
      joinedAt: new Date(Date.UTC(2025, 0, 1)),
      licenseExpiresAt: new Date(Date.UTC(2028, 0, 1)),
      branchId: new Types.ObjectId(),
      status: 'active',
    })),
  );
  const rows: Record<string, unknown>[] = [];
  for (const [i, car] of cars.entries()) {
    const perDay = 100 + 30 * i; // car 1 runs 100 km a day, car 12 runs 430
    for (let d = 0; d < 28; d += 1) {
      const out = 50_000 + d * perDay;
      rows.push({
        vehicleId: car._id,
        date: new Date(FIRST + d * DAY),
        outReading: out,
        inReading: d === 27 ? null : out + perDay,
        km: d === 27 ? null : perDay,
        vehicleCode: null,
        driver1EmployeeId: null,
        driver2EmployeeId: null,
        driver1Name: null,
        driver2Name: null,
        notes: null,
        isDeleted: false,
        deletedAt: null,
        deletedBy: null,
        createdBy: null,
        updatedBy: null,
        createdAt: new Date(FIRST + d * DAY),
        updatedAt: new Date(FIRST + d * DAY),
        schemaVersion: 1,
        __v: 0,
      });
    }
  }
  await FleetOdometerLogModel.collection.insertMany(rows);
  await FleetMaintenanceVisitModel.collection.insertMany(
    cars.map((car) => ({
      vehicleId: car._id,
      inDate: new Date(Date.UTC(2026, 9, 30)),
      outDate: new Date(Date.UTC(2026, 9, 31)),
      workshopId,
      workTypeId,
      odometerAtService: 49_000,
      exitOdometer: 49_000,
      isDeleted: false,
      schemaVersion: 1,
    })),
  );
}, 120_000);

afterAll(async () => {
  await disconnectMongo();
  await replSet?.stop();
});

describe('what the screen used to send — the duplicate, counted', () => {
  it('ordered by «فارق عداد الصيانة»: the list AND /alarms each computed the projection', async () => {
    const view = { sort: 'alarmSinceService:desc' };
    expect(
      await projections(async () => {
        for (const res of await Promise.all([LIST(view), SUMMARY(view), ALARMS()])) body(res);
      }),
    ).toBe(2);
  });

  it('filtered by «الإنذار»: the list, the total AND /alarms — three', async () => {
    const view = { alerts: 'red,yellow' };
    expect(
      await projections(async () => {
        for (const res of await Promise.all([LIST(view), SUMMARY(view), ALARMS()])) body(res);
      }),
    ).toBe(3);
  });
});

describe('what it sends now — ONE projection per view', () => {
  it('a plain view: the list and the total compute nothing of it; /alarms computes it once', async () => {
    const view = { sort: 'date:desc' };
    let meta: FleetOdometerListMetaDto | undefined;
    expect(
      await projections(async () => {
        const [list] = await Promise.all([LIST(view), SUMMARY(view), ALARMS()]);
        meta = body<FleetOdometerLogDto[], FleetOdometerListMetaDto>(list).meta;
      }),
    ).toBe(1);
    // …and the list hands nothing back it did not compute: its meta is the page's.
    expect(meta).toEqual({ page: 1, pageSize: 25, totalItems: CARS * 28, totalPages: 14 });
  });

  it('ordered by the alarm: the list computes it and hands back its cars’ rows — no /alarms', async () => {
    const view = { sort: 'alarmSinceService:desc' };
    let page: { data: FleetOdometerLogDto[]; meta: FleetOdometerListMetaDto } | undefined;
    expect(
      await projections(async () => {
        const [list] = await Promise.all([LIST(view), SUMMARY(view)]);
        page = body(list);
      }),
    ).toBe(1);
    // Exactly the projection's rows for the cars on the page — what /alarms says about them.
    const everyCar = body<FleetMaintenanceAlarmDto[]>(await ALARMS()).data;
    const onPage = new Set(page?.data.map((row) => row.vehicleId));
    expect(onPage.size).toBeGreaterThan(0);
    expect(
      [...(page?.meta.alarms ?? [])].sort((a, b) => a.vehicleId.localeCompare(b.vehicleId)),
    ).toEqual(
      everyCar
        .filter((alarm) => onPage.has(alarm.vehicleId))
        .sort((a, b) => a.vehicleId.localeCompare(b.vehicleId)),
    );
    // The total is not filtered by the alarm here, so the screen still asks for it, as before.
    expect(page?.meta.summary).toBeUndefined();
  });

  it('filtered by «الإنذار»: the list computes it and hands back the rows AND the total — one request', async () => {
    const view = { alerts: 'red,yellow' };
    let page: { data: FleetOdometerLogDto[]; meta: FleetOdometerListMetaDto } | undefined;
    expect(
      await projections(async () => {
        // The screen asks for the total while it holds none for these filters (`withSummary`).
        page = body(await LIST({ ...view, withSummary: 'true' }));
      }),
    ).toBe(1);
    // The same total `/summary` answers for the same filter…
    const total = body<FleetOdometerSummaryDto>(await SUMMARY(view)).data;
    expect(page?.meta.summary).toEqual(total);
    expect(total.validRows).toBeGreaterThan(0);
    // …and the same rows the projection gives the cars on the page.
    const everyCar = body<FleetMaintenanceAlarmDto[]>(await ALARMS()).data;
    const onPage = new Set(page?.data.map((row) => row.vehicleId));
    expect(new Set(page?.meta.alarms?.map((alarm) => alarm.vehicleId))).toEqual(onPage);
    for (const alarm of page?.meta.alarms ?? []) {
      expect(alarm).toEqual(everyCar.find((row) => row.vehicleId === alarm.vehicleId));
      expect(['red', 'yellow']).toContain(alarm.level);
    }
  });

  it('every page of an export in an alarm view carries its own cars — the file needs no /alarms', async () => {
    const view = { sort: 'alarmSinceService:desc' };
    const seen = new Set<string>();
    for (const pageNo of ['1', '2', '3', '4']) {
      const page = body<FleetOdometerLogDto[], FleetOdometerListMetaDto>(
        await get('/fleet/odometer', {
          from: FROM,
          to: TO,
          page: pageNo,
          pageSize: '100',
          ...view,
        }),
      );
      const cars = new Set(page.data.map((row) => row.vehicleId));
      expect(new Set(page.meta.alarms?.map((alarm) => alarm.vehicleId))).toEqual(cars);
      for (const car of cars) if (car !== null) seen.add(car);
    }
    expect(seen.size).toBe(CARS);
  });
});

describe('the total rides with the list only when asked — never on every page (review, 2026-12-13)', () => {
  // `summaryOf` reads every row the filter matches (`km` is in no index), so a total carried on
  // every list request would be paid again on each page of the same view and on each page of the
  // Excel walk, which throws it away. The screen asks for it (`withSummary`) while it holds no total
  // for the filters; the export never does.
  const totals = async (send: () => Promise<unknown>): Promise<number> => {
    const spy = vi.spyOn(fleetOdometerRepository, 'summaryOf');
    try {
      await send();
      return spy.mock.calls.length;
    } finally {
      spy.mockRestore();
    }
  };
  const view = { alerts: 'red,yellow' };
  const pageOf = (pageNo: number, extra: Record<string, string> = {}) =>
    get('/fleet/odometer', {
      from: FROM,
      to: TO,
      page: String(pageNo),
      pageSize: '25',
      ...view,
      ...extra,
    });

  it('a four-page walk under «الإنذار»: the total once, with the first page', async () => {
    const carried: (FleetOdometerSummaryDto | undefined)[] = [];
    expect(
      await totals(async () => {
        for (const pageNo of [1, 2, 3, 4]) {
          const res = await pageOf(pageNo, pageNo === 1 ? { withSummary: 'true' } : {});
          carried.push(body<FleetOdometerLogDto[], FleetOdometerListMetaDto>(res).meta.summary);
        }
      }),
    ).toBe(1);
    expect(carried[0]).toEqual(body<FleetOdometerSummaryDto>(await SUMMARY(view)).data);
    expect(carried.slice(1)).toEqual([undefined, undefined, undefined]);
  });

  it('the Excel walk — every page at 100 rows, no flag — computes no total at all', async () => {
    expect(
      await totals(async () => {
        for (const pageNo of [1, 2, 3, 4]) {
          const res = await get('/fleet/odometer', {
            from: FROM,
            to: TO,
            page: String(pageNo),
            pageSize: '100',
            ...view,
          });
          expect(body<FleetOdometerLogDto[], FleetOdometerListMetaDto>(res).meta.summary).toBe(
            undefined,
          );
        }
      }),
    ).toBe(0);
  });

  it('asked without an alarm filter, the list carries no total — `/summary` answers that view', async () => {
    expect(
      await totals(async () => {
        const res = await LIST({ sort: 'alarmSinceService:desc', withSummary: 'true' });
        expect(body<FleetOdometerLogDto[], FleetOdometerListMetaDto>(res).meta.summary).toBe(
          undefined,
        );
      }),
    ).toBe(0);
  });
});
