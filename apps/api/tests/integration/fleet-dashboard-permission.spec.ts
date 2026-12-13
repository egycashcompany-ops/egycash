// Fleet «الرئيسية» (/fleet) opens by its own key — over real HTTP and real RBAC.
//
// The owner, 2026-12-13: «انا عاوز كلمة الشاشة الرئيسيه دى اللى هى فى الحركة اللى هى الداش بورد اقدر
// افتحها لناس معينه وناس لا زى اى شاشة». His answers: «اللي يخص شاشاته بس» — the key opens the screen and
// each part inside still needs its own screen's key; «محدش لحد ما أديها» — nobody but the system
// administrator holds it until he grants it (no grant migration). Design:
// docs/12-planning/fleet-module-design.md §7, «`/fleet` «الرئيسية» opens by its own key».
//
// What this proves:
//   1. a reader holding EVERY part key but not `fleetDashboard.view` is refused both reads (403,
//      audited with the key); with the key the same reader reads both, the parts unchanged;
//   2. the key alone opens no read — the reads still need a part key (the web page shows its empty
//      state to such a holder and never asks);
//   3. the boot that ships the key gives it to the Super Admin role (the platform's rule: that role
//      tracks the whole catalog) and to NO other role, a pre-existing Fleet role included;
//   4. the navigation row «الرئيسية» is keyed to it: a live row still on `fleetVehicle.view` is
//      corrected, an administrator's own choice is not, and the sidebar offers /fleet to the Super
//      Admin and not to a holder of every other Fleet key;
//   5. the roles editor's catalog lists it under «الحركة», on the page «الرئيسية».
//
// Synthetic data only: no vehicle, no row — the doors are the subject, not the figures.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import {
  FLEET_DASHBOARD_KEY,
  FLEET_DASHBOARD_NOW_KEYS,
  FLEET_DASHBOARD_PERIOD_KEYS,
  SettingKeys,
  platformPermissions,
  type FleetDashboardNowDto,
  type FleetDashboardPeriodDto,
  type PermissionCatalogDto,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { rbacService } from '../../src/platform/rbac';
import { roleRepository } from '../../src/platform/rbac/rbac.repository';
import { authService } from '../../src/platform/auth';
import { userService } from '../../src/platform/users';
import { settingsService } from '../../src/platform/settings';
import { applicationRepository, applicationService } from '../../src/platform/applications';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { getCache } from '../../src/infrastructure/redis/cache';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { syncNavigationCatalog } from '../../src/seed-navigation';
import { type AuthContext } from '../../src/shared/types';

let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminId: string;
let adminToken: string;

/** Every key the two reads admit — every part of the page. */
const PART_KEYS = [...new Set([...FLEET_DASHBOARD_NOW_KEYS, ...FLEET_DASHBOARD_PERIOD_KEYS])];
/** The whole catalog this deployment declares, as the boot assembles it. */
const ALL_DEFS = [...platformPermissions, ...moduleManifests.flatMap((m) => m.permissions)];

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-fleet-dashboard-permission-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

const call = (path: string, token: string, query: Record<string, unknown> = {}) =>
  request(app).get(`/api/v1${path}`).query(query).set('Authorization', `Bearer ${token}`);

let mailbox = 0;
/** A user holding exactly these keys through a real role, organization-wide. */
const reader = async (keys: string[]): Promise<{ id: string; token: string; roleId: string }> => {
  mailbox += 1;
  const { user } = await userService.create(
    {
      email: `fleet-home-${mailbox}@ecms.local`,
      firstName: { ar: 'م', en: 'T' },
      lastName: { ar: 'م', en: 'T' },
      locale: 'en',
      organization: { branchId: null, departmentId: null, sectionId: null, jobTitleId: null },
    },
    null,
  );
  const id = String(user._id);
  await userService.forceActivate(id);
  const role = await rbacService.createRole(
    { name: { en: `Fleet home ${mailbox}`, ar: `الرئيسية ${mailbox}` }, permissionKeys: keys },
    adminId,
  );
  await rbacService.ensureAssignment(id, String(role._id), 'organization');
  const token = await authService.signAccessToken(id, new Types.ObjectId().toString(), 0);
  return { id, token, roleId: String(role._id) };
};

/** The routes the sidebar offers this caller. */
const sidebarRoutes = async (token: string): Promise<string[]> => {
  const res = await call('/platform/me/applications', token);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  const groups = (
    res.body as {
      data: {
        applications: { route: string }[];
        sections: { applications: { route: string }[] }[];
      }[];
    }
  ).data;
  return groups.flatMap((g) =>
    [...g.applications, ...g.sections.flatMap((s) => s.applications)].map((a) => a.route),
  );
};

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();
  // An installation BEFORE this change: its Super Admin role carries the old catalog, without
  // «الرئيسية»'s key — the deploy's boot (below) is what brings it.
  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    ALL_DEFS.map((p) => p.key).filter((key) => key !== FLEET_DASHBOARD_KEY),
  );
  const { user } = await userService.create(
    {
      email: 'fleet-home-admin@ecms.local',
      firstName: { ar: 'م', en: 'T' },
      lastName: { ar: 'م', en: 'T' },
      locale: 'en',
      organization: { branchId: null, departmentId: null, sectionId: null, jobTitleId: null },
    },
    null,
  );
  adminId = String(user._id);
  await userService.forceActivate(adminId);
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
  adminToken = await authService.signAccessToken(adminId, new Types.ObjectId().toString(), 0);
}, 240_000);

afterAll(async () => {
  await getCache().close();
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

describe('the deploy — «محدش لحد ما أديها»', () => {
  it('the boot gives the key to the Super Admin role and to no other role', async () => {
    // A Fleet role that existed before the deploy: every other Fleet key, never this one.
    const before = await reader(
      ALL_DEFS.filter((p) => p.moduleId === 'fleet' && p.key !== FLEET_DASHBOARD_KEY).map(
        (p) => p.key,
      ),
    );
    expect((await roleRepository.findByKey('super-admin'))?.permissionKeys).not.toContain(
      FLEET_DASHBOARD_KEY,
    );

    // The deploy's boot: the registry sync, exactly as `bootPlatform` runs it.
    await rbacService.syncPermissionRegistry(ALL_DEFS);

    const superAdmin = await roleRepository.findByKey('super-admin');
    expect(superAdmin?.permissionKeys).toContain(FLEET_DASHBOARD_KEY);
    const fleetRole = await rbacService.getRole(before.roleId);
    expect(fleetRole.permissionKeys).not.toContain(FLEET_DASHBOARD_KEY);
    expect(fleetRole.permissionKeys).toContain('fleetVehicle.view');
    // …so that role's holder is refused the reads, and the Super Admin reads both.
    expect((await call('/fleet/dashboard/now', before.token)).status).toBe(403);
    expect((await call('/fleet/dashboard/period', before.token)).status).toBe(403);
    expect((await call('/fleet/dashboard/now', adminToken)).status).toBe(200);
    expect((await call('/fleet/dashboard/period', adminToken)).status).toBe(200);
  });
});

describe('the reads — the screen’s data needs the screen’s key', () => {
  it('a reader with every part key but not «الرئيسية»’s is refused both reads, audited with the key', async () => {
    const parts = await reader(PART_KEYS);
    expect((await call('/fleet/dashboard/now', parts.token)).status).toBe(403);
    expect((await call('/fleet/dashboard/period', parts.token)).status).toBe(403);
    let denied: string[] = [];
    for (let attempt = 0; attempt < 20 && denied.length < 2; attempt += 1) {
      const rows = await AuditLogModel.find({
        'entityRef.entityId': parts.id,
        action: 'permissionDenied',
      })
        .lean<{ changes: { new: unknown }[] }[]>()
        .exec();
      denied = rows.flatMap((row) => row.changes.map((change) => String(change.new)));
      if (denied.length < 2) await new Promise((resolve) => setTimeout(resolve, 100));
    }
    expect(denied).toEqual([FLEET_DASHBOARD_KEY, FLEET_DASHBOARD_KEY]);
  });

  it('with the key, the same reader reads both — every part as its own keys open it', async () => {
    const holder = await reader([FLEET_DASHBOARD_KEY, ...PART_KEYS]);
    const now = await call('/fleet/dashboard/now', holder.token);
    expect(now.status, JSON.stringify(now.body)).toBe(200);
    const period = await call('/fleet/dashboard/period', holder.token);
    expect(period.status, JSON.stringify(period.body)).toBe(200);
    // The parts are the ones their own keys open, exactly as the Super Admin's.
    const nonNull = (dto: object): string[] =>
      Object.entries(dto)
        .filter(([, value]) => value !== null)
        .map(([key]) => key)
        .sort();
    const admin = (await call('/fleet/dashboard/now', adminToken)).body as {
      data: FleetDashboardNowDto;
    };
    expect(nonNull((now.body as { data: FleetDashboardNowDto }).data)).toEqual(nonNull(admin.data));
    const adminPeriod = (await call('/fleet/dashboard/period', adminToken)).body as {
      data: FleetDashboardPeriodDto;
    };
    expect(nonNull((period.body as { data: FleetDashboardPeriodDto }).data)).toEqual(
      nonNull(adminPeriod.data),
    );
  });

  it('a part inside still needs its own key: one part key opens that part alone', async () => {
    const clerk = await reader([FLEET_DASHBOARD_KEY, 'fleetMaintenance.view']);
    const now = (await call('/fleet/dashboard/now', clerk.token)).body as {
      data: FleetDashboardNowDto;
    };
    expect(now.data.workshop).not.toBeNull();
    expect(now.data.vehicles).toBeNull();
    expect(now.data.roster).toBeNull();
    expect(now.data.accidentsOpen).toBeNull();
  });

  it('the key alone opens no read — no part key, nothing to read', async () => {
    const bare = await reader([FLEET_DASHBOARD_KEY]);
    expect((await call('/fleet/dashboard/now', bare.token)).status).toBe(403);
    expect((await call('/fleet/dashboard/period', bare.token)).status).toBe(403);
  });
});

describe('navigation — «الرئيسية» on its own key', () => {
  it('a row still on fleetVehicle.view is corrected; an administrator’s own choice is not', async () => {
    await syncNavigationCatalog();
    const seeded = await applicationRepository.findOne({ route: '/fleet' });
    expect(seeded?.permissionKey).toBe(FLEET_DASHBOARD_KEY);

    // An installation that shipped the row on the vehicles' key: corrected on the next boot.
    await applicationService.update(
      String(seeded?._id),
      { permissionKey: 'fleetVehicle.view', version: seeded?.__v ?? 0 },
      adminId,
    );
    await syncNavigationCatalog();
    const corrected = await applicationRepository.findOne({ route: '/fleet' });
    expect(corrected?.permissionKey).toBe(FLEET_DASHBOARD_KEY);

    // An administrator chose another key: left exactly as chosen, then put back for the next case.
    await applicationService.update(
      String(corrected?._id),
      { permissionKey: 'fleetRoster.view', version: corrected?.__v ?? 0 },
      adminId,
    );
    await syncNavigationCatalog();
    const chosen = await applicationRepository.findOne({ route: '/fleet' });
    expect(chosen?.permissionKey).toBe('fleetRoster.view');
    await applicationService.update(
      String(chosen?._id),
      { permissionKey: FLEET_DASHBOARD_KEY, version: chosen?.__v ?? 0 },
      adminId,
    );
  });

  it('the sidebar offers /fleet to the Super Admin, not to a holder of every other Fleet key', async () => {
    await syncNavigationCatalog();
    expect(await sidebarRoutes(adminToken)).toContain('/fleet');
    const others = await reader(
      ALL_DEFS.filter((p) => p.moduleId === 'fleet' && p.key !== FLEET_DASHBOARD_KEY).map(
        (p) => p.key,
      ),
    );
    const routes = await sidebarRoutes(others.token);
    expect(routes).not.toContain('/fleet');
    expect(routes).toContain('/fleet/vehicles');
    const granted = await reader([FLEET_DASHBOARD_KEY]);
    expect(await sidebarRoutes(granted.token)).toContain('/fleet');
  });
});

describe('the roles editor’s catalog', () => {
  it('lists the key under «الحركة», on the page «الرئيسية», named in both languages', async () => {
    const res = await call('/platform/permissions', adminToken);
    expect(res.status).toBe(200);
    const catalog = (res.body as { data: PermissionCatalogDto }).data;
    expect(catalog.permissions.find((p) => p.key === FLEET_DASHBOARD_KEY)).toMatchObject({
      moduleId: 'fleet',
      pageId: 'fleet.dashboard',
      name: { en: 'View fleet home', ar: 'عرض الرئيسية' },
      breakGlass: false,
    });
    const fleetPages = catalog.pages.filter((p) => p.moduleId === 'fleet');
    expect(fleetPages[0]).toEqual({
      id: 'fleet.dashboard',
      moduleId: 'fleet',
      name: { en: 'Home', ar: 'الرئيسية' },
      route: '/fleet',
      sortOrder: 5,
    });
  });
});
