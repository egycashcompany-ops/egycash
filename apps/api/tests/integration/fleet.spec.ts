// Fleet integration suite (FL-2 + FL-3): vehicle types, catalogs, the vehicle registry and its
// lifecycle, driver profiles as HR-employee extensions (directory seam), and the availability
// overlay (التمامات) with its layered seam. Exercises §4.1 (disposed terminal, reasons required),
// FR-1 uniqueness, FR-11 (no HR duplication), RBAC + data scopes, version-aware updates, and the
// five promoted fleet.* events reaching the bus.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import {
  FleetEvents,
  FleetSettingKeys,
  MAX_PAGE_SIZE,
  SettingKeys,
  platformPermissions,
  type FleetCatalogItemDto,
  type FleetCustodyDashboardDto,
  type FleetCustodyMovementDto,
  type FleetCustodySummaryDto,
  type FleetDriverProfileDto,
  type FleetDriverRowDto,
  type FleetDriverUnavailabilityDto,
  type FleetMaintenanceVisitDto,
  type FleetOdometerLogDto,
  type FleetVehicleDto,
  type FleetVehicleTypeDto,
  type FleetViolationDto,
  type FleetViolationRollupDto,
  type FleetViolationsListMeta,
  type PageMeta,
  SaveFleetFixedRosterSchema,
} from '@ecms/contracts';
import mongoose, { Types } from 'mongoose';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import {
  resetNationalIdOcrProvider,
  setNationalIdOcrProvider,
  type NationalIdOcrProvider,
} from '../../src/modules/hr/recruitment/applicants/national-id-ocr';
import {
  migrateFixedCrewIndex,
  translateCatalogEnglishNames,
} from '../../src/modules/fleet/fleet.migration';
import { FleetCatalogItemModel } from '../../src/modules/fleet/catalogs/catalog-item.model';
import { FleetVehicleTypeModel } from '../../src/modules/fleet/vehicle-types/vehicle-type.model';
import {
  inspectLegacyWorkTypes,
  retireLegacyWorkTypes,
} from '../../src/modules/fleet/fixed-roster/legacy-work-type-retirement';
import { fleetRosterService } from '../../src/modules/fleet/roster/roster.service';
import {
  FIXED_CREW_REFUSAL,
  fleetFixedRosterService,
} from '../../src/modules/fleet/fixed-roster/fixed-roster.service';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { fleetPermissions } from '../../src/modules/fleet/fleet.module';
import {
  licenseExpirySweep,
  maintenanceAlarmSweep,
} from '../../src/modules/fleet/sweeps/fleet-sweeps';
import { FleetMaintenanceVisitModel } from '../../src/modules/fleet/maintenance/maintenance.model';
import { FleetOdometerLogModel } from '../../src/modules/fleet/odometer/odometer.model';
import { FleetDealershipInvoiceModel } from '../../src/modules/fleet/dealership/dealership.model';
import { FleetFuelCardMovementModel } from '../../src/modules/fleet/fuel-cards/fuel-card.model';
import { FleetViolationModel } from '../../src/modules/fleet/violations/violation.model';
import { EmployeeModel } from '../../src/modules/hr/employee-management/employees/employee.model';
import { hrPermissions } from '../../src/modules/hr/hr.module';
import { driverAvailabilityOn } from '../../src/modules/fleet/availability/driver-availability';
import { registerLeaveLookup } from '../../src/platform/directory';
import { emit, subscribe } from '../../src/platform/kernel/event-bus';
import { rbacService } from '../../src/platform/rbac';
import { authService } from '../../src/platform/auth';
import { userService } from '../../src/platform/users';
import { settingsService } from '../../src/platform/settings';
import { getCache } from '../../src/infrastructure/redis/cache';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { AppError } from '../../src/shared/errors';
import { type AuthContext, type ScopeSelector } from '../../src/shared/types';

const PASSWORD = 'Str0ng#Pass!';
let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminToken: string;
let adminUserId: string; // a REAL user id — settings writes stamp updatedBy as an ObjectId
let branchAToken: string; // fleetVehicle.* at BRANCH scope, placed in branch A
let branchAId: string;
let branchBId: string;
let departmentAId: string; // real org rows — direct registration validates the referents
let jobTitleAId: string;
let typeId: string;
const seenEvents: { name: string; payload: unknown }[] = [];
let vehicleCounter = 100;

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-fleet-test-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

const mkUser = async (email: string, branchId: string | null = null): Promise<string> => {
  const { user } = await userService.create(
    {
      email,
      firstName: { ar: 'م', en: 'T' },
      lastName: { ar: 'م', en: 'T' },
      locale: 'en',
      organization: { branchId, departmentId: null, sectionId: null, jobTitleId: null },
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

/**
 * An access token for a user WITHOUT spending a login.
 *
 * `POST /auth/login` is rate limited to 10 per five minutes per IP (auth.routes.ts), and every
 * request in this file comes from the same one — so logins are a shared, exhaustible budget, and
 * a fixture that burns one to assert a PERMISSION is spending it on the wrong thing. Signing
 * directly is equivalent for that purpose: `buildAuthContext` checks the session denylist and
 * then resolves permissions LIVE from the user's roles, so the token proves nothing by itself and
 * the authorization assertions are unchanged.
 */
const tokenFor = async (userId: string): Promise<string> =>
  authService.signAccessToken(userId, new Types.ObjectId().toString(), 0);

const data = <T>(res: request.Response): T => (res.body as { data: T }).data;

// In-process events fan out fire-and-forget (`dispatchInProcess`), so `await emit(...)` returns
// before the subscriber has touched the database — asserting immediately is a race that only
// loses under load. Poll instead, the same way files/audit/notifications specs do.
const waitFor = async (predicate: () => boolean | Promise<boolean>, ms = 2000): Promise<void> => {
  const deadline = Date.now() + ms;
  while (!(await predicate()) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};

let nidCounter = 0;
let phoneCounter = 40_000_000;
const nextNid = (): string => `290010101${String(30_000 + nidCounter++).padStart(5, '0')}`;
const nextPhone = (): string => `010${String(phoneCounter++).padStart(8, '0')}`;

/** HR employee via the real direct-registration endpoint — Fleet never fabricates one. */
const mkEmployee = async (
  over: {
    fullNameAr?: string;
    phone?: string;
    governorate?: string;
    jobTitleId?: string;
    /** Where they are PLACED — the fact «الفرع» filters the drivers registry on. */
    branchId?: string;
    departmentId?: string;
  } = {},
): Promise<string> => {
  const res = await request(app)
    .post('/api/v1/hr/employees/direct')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      personal: {
        identity: {
          fullNameAr: over.fullNameAr ?? 'سائق اختبار',
          nationalId: nextNid(),
          nationality: 'Egyptian',
        },
        contact: { primaryPhone: over.phone ?? nextPhone() },
        ...(over.governorate === undefined
          ? {}
          : {
              officialAddress: {
                line1: 'شارع الاختبار',
                city: 'مدينة الاختبار',
                governorate: over.governorate,
              },
            }),
        experience: [],
        drivingLicenses: [],
        certifications: [],
        references: [],
      },
      employment: {
        jobTitleId: over.jobTitleId ?? jobTitleAId,
        departmentId: over.departmentId ?? departmentAId,
        branchId: over.branchId ?? branchAId,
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
 * An employee in a NON-driving seat — the control case for every «must be a driver» rule.
 *
 * Fleet's definition of a driver is the org chart's: a job title carrying `requiresDrivingTest`.
 * `mkEmployee()` above puts people in exactly such a seat, so a test that wants somebody who is
 * NOT a driver has to make the seat too.
 */
const mkOfficeEmployee = async (fullNameAr = 'موظف مكتب'): Promise<string> => {
  const title = await request(app)
    .post('/api/v1/platform/job-titles')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      code: `NON-DRV-${vehicleCounter++}`,
      name: { ar: 'موظف مكتب', en: 'Office staff' },
      jobGrade: 'G1',
      requiresDrivingTest: false,
    });
  expect(title.status).toBe(201);
  return mkEmployee({ fullNameAr, jobTitleId: (title.body as { data: { id: string } }).data.id });
};

/**
 * One driver employee, made on first use and reused.
 *
 * Check-in and check-out both REQUIRE a driver now, so every maintenance call needs one. The
 * tests that are about something else take this; the tests that are about the driver make their
 * own so they can tell people apart.
 */
let sharedDriverId: string | null = null;
const someDriver = async (): Promise<string> => {
  if (sharedDriverId === null) sharedDriverId = await mkEmployee({ fullNameAr: 'سائق افتراضي' });
  return sharedDriverId;
};

/** Drops keys explicitly set to `undefined`, so a test can omit a field on purpose. */
const withoutUndefined = (body: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined));

const mkDriverProfile = async (
  employeeId: string,
  refs: { jobId?: string; specializationId?: string; licenseTypeId?: string } = {},
): Promise<FleetDriverProfileDto> => {
  const res = await request(app)
    .post('/api/v1/fleet/drivers')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      employeeId,
      licenseNumber: `LIC-${nidCounter}`,
      licenseExpiresAt: '2028-01-01T00:00:00.000Z',
      ...refs,
    });
  expect(res.status).toBe(201);
  return data<FleetDriverProfileDto>(res);
};

/** One catalog item of a kind, created through the real admin endpoint. */
const mkDriverCatalogItem = async (kind: string, ar: string): Promise<FleetCatalogItemDto> => {
  const res = await request(app)
    .post('/api/v1/fleet/catalog-items')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ kind, name: { ar, en: ar } });
  expect(res.status).toBe(201);
  return data<FleetCatalogItemDto>(res);
};

const createVehicle = async (
  token: string,
  overrides: Record<string, unknown> = {},
): Promise<request.Response> => {
  const n = vehicleCounter++;
  return request(app)
    .post('/api/v1/fleet/vehicles')
    .set('Authorization', `Bearer ${token}`)
    .send({
      code: `V${n}`,
      typeId,
      plateNumber: `س ص ${n}`,
      chassisNumber: `CH-${n}`,
      motorNumber: `MO-${n}`,
      joinedAt: '2024-01-01T00:00:00.000Z',
      licenseExpiresAt: '2027-01-01T00:00:00.000Z',
      radio: { issi: `ISSI-${n}` },
      branchId: branchAId,
      ...overrides,
    });
};

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();

  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    [...platformPermissions, ...hrPermissions, ...fleetPermissions].map((p) => p.key),
  );
  const adminId = await mkUser('admin@ecms.local');
  adminUserId = adminId;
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

  adminToken = await login('admin@ecms.local');
  const mkBranch = async (code: string, ar: string, en: string): Promise<string> => {
    const res = await request(app)
      .post('/api/v1/platform/branches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code, name: { ar, en } });
    expect(res.status).toBe(201);
    return (res.body as { data: { id: string } }).data.id;
  };
  branchAId = await mkBranch('90', 'فرع أ', 'Branch A');
  branchBId = await mkBranch('91', 'فرع ب', 'Branch B');
  // The branch operator below writes cars and drivers in branch A, so A is the full-edit branch
  // here: a branch user outside it may change no car (owner, 2026-12-22; fleet-home-branch-edit).
  await settingsService.set(ctx, {
    key: FleetSettingKeys.FullEditBranchName,
    scope: 'organization',
    value: 'فرع أ',
  });

  // Direct registration verifies the department belongs to the branch and the title is active,
  // so the drivers this suite hires need REAL org rows, not fabricated ids.
  const dept = await request(app)
    .post('/api/v1/platform/departments')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      code: 'FL-OPS',
      name: { ar: 'إدارة الحركة', en: 'Fleet Operations' },
      branchId: branchAId,
    });
  expect(dept.status).toBe(201);
  departmentAId = (dept.body as { data: { id: string } }).data.id;
  const title = await request(app)
    .post('/api/v1/platform/job-titles')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      code: 'FL-DRV',
      name: { ar: 'سائق', en: 'Driver' },
      jobGrade: 'G1',
      // WHO IS A DRIVER IS THE ORG CHART: the registry is every employed person whose job title
      // requires a driving test. This file's employees are drivers, so their seat carries the
      // flag — without it none of them is on the registry and every roster read below is empty.
      requiresDrivingTest: true,
    });
  expect(title.status).toBe(201);
  jobTitleAId = (title.body as { data: { id: string } }).data.id;

  // Branch-scoped fleet operator: full vehicle actions, scope = branch, placed in branch A.
  const branchRole = await rbacService.createRole(
    {
      name: { en: 'Fleet operator', ar: 'مشرف حركة' },
      permissionKeys: [
        'fleetVehicle.view',
        'fleetVehicle.create',
        'fleetVehicle.edit',
        'fleetVehicle.changeStatus',
        'fleetVehicle.delete',
      ],
    },
    adminId,
  );
  const branchUserId = await mkUser('fleet-a@ecms.local', branchAId);
  await rbacService.ensureAssignment(branchUserId, String(branchRole._id), 'branch');

  for (const name of [
    FleetEvents.VehicleCreated,
    FleetEvents.VehicleUpdated,
    FleetEvents.VehicleStatusChanged,
    FleetEvents.VehicleLicenseImageUploaded,
    FleetEvents.VehicleLicenseImageDeleted,
    FleetEvents.DriverLicenseImageUploaded,
    FleetEvents.DriverLicenseImageDeleted,
    FleetEvents.UnavailabilityRecorded,
    FleetEvents.UnavailabilityEnded,
    FleetEvents.OdometerRecorded,
    FleetEvents.OdometerCorrected,
    FleetEvents.MaintenanceCheckedIn,
    FleetEvents.MaintenanceCheckedOut,
    FleetEvents.MaintenanceReopened,
    FleetEvents.MaintenanceAlarmRaised,
    FleetEvents.VehicleLicenseExpiring,
    FleetEvents.DriverLicenseExpired,
    FleetEvents.RosterPlanned,
    FleetEvents.AssignmentChanged,
    FleetEvents.AccidentRecorded,
    FleetEvents.AccidentClosed,
    FleetEvents.AccidentReopened,
    FleetEvents.ViolationRecorded,
    FleetEvents.GrievanceApplied,
  ]) {
    subscribe(name, `fleet-test-${name}`, (envelope) => {
      seenEvents.push({ name: envelope.name, payload: envelope.payload });
    });
  }

  branchAToken = await login('fleet-a@ecms.local');

  const typeRes = await request(app)
    .post('/api/v1/fleet/vehicle-types')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ name: { ar: 'غزالة مصفحة', en: 'Armored Gazelle' }, maintenanceIntervalKm: 10_000 });
  expect(typeRes.status).toBe(201);
  typeId = data<FleetVehicleTypeDto>(typeRes).id;
}, 240_000);

afterAll(async () => {
  await getCache().close();
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

describe('vehicle types + catalogs', () => {
  it('rejects a duplicate type name and lists the seeded catalogs', async () => {
    const dup = await request(app)
      .post('/api/v1/fleet/vehicle-types')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: { ar: 'غزالة مصفحة', en: 'Duplicate' }, maintenanceIntervalKm: 5000 });
    expect(dup.status).toBe(409);

    const catalogs = await request(app)
      .get('/api/v1/fleet/catalog-items')
      .query({ kind: 'workType', pageSize: 50 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(catalogs.status).toBe(200);
    const items = data<FleetCatalogItemDto[]>(catalogs);
    const maint = items.find((i) => i.name.ar === 'صيانة');
    expect(maint?.countsForAlarm).toBe(true);
  });

  it('refuses countsForAlarm on anything but a workType', async () => {
    const res = await request(app)
      .post('/api/v1/fleet/catalog-items')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        kind: 'workshop',
        name: { ar: 'ورشة النصر', en: 'Nasr shop' },
        countsForAlarm: true,
      });
    expect(res.status).toBe(400);
  });

  it('catalog mutations need fleetCatalog.manage — the branch operator lacks it', async () => {
    const res = await request(app)
      .post('/api/v1/fleet/catalog-items')
      .set('Authorization', `Bearer ${branchAToken}`)
      .send({ kind: 'workshop', name: { ar: 'ورشة', en: 'Shop' } });
    expect(res.status).toBe(403);
  });

  it('a MAINTENANCE-only reader can list the vocabulary its own screens point at', async () => {
    // The catalogs are the module's vocabulary, not the vehicle registry's. Behind
    // `fleetVehicle.view` alone this reader opened a check-in dialog with three empty pickers and
    // a table that could not name the workshop it was showing — and nothing said so: the request
    // 403s and a select is simply empty.
    const role = await rbacService.createRole(
      {
        name: { en: 'Workshop clerk', ar: 'كاتب ورشة' },
        permissionKeys: ['fleetMaintenance.view', 'fleetMaintenance.checkIn'],
      },
      adminUserId,
    );
    const userId = await mkUser('fleet-workshop@ecms.local');
    await rbacService.ensureAssignment(userId, String(role._id), 'organization');
    const token = await tokenFor(userId);

    for (const kind of ['workshop', 'workType', 'sparePart']) {
      const res = await request(app)
        .get('/api/v1/fleet/catalog-items')
        .query({ kind, pageSize: 50 })
        .set('Authorization', `Bearer ${token}`);
      expect(res.status, kind).toBe(200);
    }

    // …and reading a vocabulary is not reading the records that use it. The visits themselves
    // still need their own permission, which this reader happens to have — the registry it does
    // NOT have stays closed.
    expect(
      (await request(app).get('/api/v1/fleet/vehicles').set('Authorization', `Bearer ${token}`))
        .status,
    ).toBe(403);
  });

  it('and a VIOLATIONS-only reader can list violation types', async () => {
    const role = await rbacService.createRole(
      {
        name: { en: 'Violations clerk', ar: 'كاتب مخالفات' },
        permissionKeys: ['fleetViolation.view', 'fleetViolation.record'],
      },
      adminUserId,
    );
    const userId = await mkUser('fleet-violations@ecms.local');
    await rbacService.ensureAssignment(userId, String(role._id), 'organization');
    const token = await tokenFor(userId);

    const res = await request(app)
      .get('/api/v1/fleet/catalog-items')
      .query({ kind: 'violationType', pageSize: 50 })
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);

    // Reading the vocabulary still grants no WRITE to it.
    expect(
      (
        await request(app)
          .post('/api/v1/fleet/catalog-items')
          .set('Authorization', `Bearer ${token}`)
          .send({ kind: 'violationType', name: { ar: 'نوع', en: 'Type' } })
      ).status,
    ).toBe(403);
  });

  it('a reader with NO fleet permission at all is still refused', async () => {
    // The widening is a list of audiences, not an opening. Somebody outside every one of them
    // must still be turned away, or `authorizeAny` would have become `authenticate`.
    const role = await rbacService.createRole(
      { name: { en: 'Outsider', ar: 'خارجي' }, permissionKeys: ['employee.view'] },
      adminUserId,
    );
    const userId = await mkUser('fleet-outsider@ecms.local');
    await rbacService.ensureAssignment(userId, String(role._id), 'organization');
    const token = await tokenFor(userId);

    const res = await request(app)
      .get('/api/v1/fleet/catalog-items')
      .query({ kind: 'workshop' })
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(403);
  });
});

describe('«إعدادات الحركة» saves with the screen’s own key', () => {
  // «انا عملت دور بالشاشات دى واديته ل اشخاص معينه الشاشات بتتفتح ومش بيعرفوا يعدلوا» — the
  // values were saved through the platform's generic route, behind `setting.edit`. The owner chose
  // that the screen's own key opens them («صلاحية الصفحة نفسها تكفي»), at whatever scope it is held.
  const savePrice = (token: string, body: Record<string, unknown>) =>
    request(app)
      .patch('/api/v1/fleet/settings/values')
      .set('Authorization', `Bearer ${token}`)
      .send(body);
  const diesel = (): Promise<number> =>
    settingsService.resolve<number>(FleetSettingKeys.FuelPriceDiesel, {
      userId: null,
      branchId: null,
    });

  it('a BRANCH-scoped holder of fleetMaintenanceRule.manage alone saves a Fleet value', async () => {
    const role = await rbacService.createRole(
      {
        name: { en: 'Fleet settings clerk', ar: 'إعدادات الحركة' },
        permissionKeys: ['fleetMaintenanceRule.manage'],
      },
      adminUserId,
    );
    const userId = await mkUser('fleet-settings@ecms.local', branchAId);
    await rbacService.ensureAssignment(userId, String(role._id), 'branch');
    const token = await tokenFor(userId);
    const before = await diesel();

    // The platform's own route stays closed to this holder: the key opens the Fleet values only.
    const generic = await request(app)
      .patch('/api/v1/platform/settings/values')
      .set('Authorization', `Bearer ${token}`)
      .send({ key: FleetSettingKeys.FuelPriceDiesel, scope: 'organization', value: before + 1 });
    expect(generic.status).toBe(403);

    const saved = await savePrice(token, {
      key: FleetSettingKeys.FuelPriceDiesel,
      scope: 'organization',
      value: before + 1,
    });
    expect(saved.status).toBe(204);
    expect(await diesel()).toBe(before + 1);

    // Only a Fleet key, and only company-wide — a platform setting is not this screen's.
    const notFleet = await savePrice(token, {
      key: SettingKeys.TotpEnforcedForPrivileged,
      scope: 'organization',
      value: true,
    });
    expect(notFleet.status).toBe(400);
    const branchScope = await savePrice(token, {
      key: FleetSettingKeys.FuelPriceDiesel,
      scope: 'branch',
      scopeRef: branchAId,
      value: 1,
    });
    expect(branchScope.status).toBe(400);

    // The value is still held to the setting's own declared schema.
    const negative = await savePrice(token, {
      key: FleetSettingKeys.FuelPriceDiesel,
      scope: 'organization',
      value: -5,
    });
    expect(negative.status).toBeGreaterThanOrEqual(400);
    expect(await diesel()).toBe(before + 1);

    // Put it back: an ORGANIZATION value, read by every later receipt test in this file.
    expect(
      (
        await savePrice(adminToken, {
          key: FleetSettingKeys.FuelPriceDiesel,
          scope: 'organization',
          value: before,
        })
      ).status,
    ).toBe(204);
  });

  it('a reader without the key is refused', async () => {
    const res = await savePrice(branchAToken, {
      key: FleetSettingKeys.FuelPriceDiesel,
      scope: 'organization',
      value: 10,
    });
    expect(res.status).toBe(403);
  });
});

describe('vehicle registry (FR-1, §4.1)', () => {
  it('creates a vehicle, derives inWorkshop=false, and publishes fleet.vehicle.created', async () => {
    const res = await createVehicle(adminToken);
    expect(res.status).toBe(201);
    const dto = data<FleetVehicleDto>(res);
    expect(dto.status).toBe('active');
    expect(dto.inWorkshop).toBe(false);
    expect(seenEvents.some((e) => e.name === FleetEvents.VehicleCreated)).toBe(true);
  });

  it('enforces the four unique identifiers among non-deleted vehicles', async () => {
    const first = data<FleetVehicleDto>(await createVehicle(adminToken));
    const dupCode = await createVehicle(adminToken, { code: first.code });
    expect(dupCode.status).toBe(409);
    const dupPlate = await createVehicle(adminToken, { plateNumber: first.plateNumber });
    expect(dupPlate.status).toBe(409);
  });

  it('updates are version-aware — a stale version is refused', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const ok1 = await request(app)
      .patch(`/api/v1/fleet/vehicles/${v.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      // The field is incidental — this test is about the VERSION. `licenseClassId` replaced the
      // free-text `licenseClass` in the catalogs slice, and clearing it is a valid, collision-free
      // edit (unlike the unique identifiers).
      .send({ licenseClassId: null, version: v.version });
    expect(ok1.status).toBe(200);
    const stale = await request(app)
      .patch(`/api/v1/fleet/vehicles/${v.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ licenseClassId: null, version: v.version });
    expect(stale.status).toBe(409);
  });

  it('walks the lifecycle: reason required, a disposed car RETURNS, reason cleared on return', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));

    const out = await request(app)
      .post(`/api/v1/fleet/vehicles/${v.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'outOfService', reason: 'عطل جسيم', version: v.version });
    expect(out.status).toBe(200);
    expect(data<FleetVehicleDto>(out).statusReason).toBe('عطل جسيم');
    expect(
      seenEvents.some(
        (e) =>
          e.name === FleetEvents.VehicleStatusChanged &&
          (e.payload as { to: string }).to === 'outOfService',
      ),
    ).toBe(true);

    const back = await request(app)
      .post(`/api/v1/fleet/vehicles/${v.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'active', version: data<FleetVehicleDto>(out).version });
    expect(back.status).toBe(200);
    expect(data<FleetVehicleDto>(back).statusReason).toBeNull();

    const disposed = await request(app)
      .post(`/api/v1/fleet/vehicles/${v.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'disposed', reason: 'تكهين', version: data<FleetVehicleDto>(back).version });
    expect(disposed.status).toBe(200);

    // WHILE DISPOSED, the record is frozen — disposal deletes nothing, but a car out of the fleet
    // does not drift while it is out.
    const edit = await request(app)
      .patch(`/api/v1/fleet/vehicles/${v.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ licenseClassId: null, version: data<FleetVehicleDto>(disposed).version });
    expect(edit.status, 'a disposed car is not edited in place').toBe(409);

    // AND IT COMES BACK. Disposal used to be terminal; the owner asked for it to be reversible
    // — «مكهنة لازم ترجع نشطة تاني» — so the way to correct a car keyed as disposed by mistake is
    // to return it, not to edit the database.
    const revive = await request(app)
      .post(`/api/v1/fleet/vehicles/${v.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'active', version: data<FleetVehicleDto>(disposed).version });
    expect(revive.status, 'a disposed car returns to service').toBe(200);
    const revived = data<FleetVehicleDto>(revive);
    expect(revived.status).toBe('active');
    expect(revived.statusReason, 'and «تكهين» is not a reason to still be carrying').toBeNull();

    // Back in service, it is editable again — which is the whole point of the return.
    const afterEdit = await request(app)
      .patch(`/api/v1/fleet/vehicles/${v.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ licenseClassId: null, version: revived.version });
    expect(afterEdit.status, 'a returned car edits like any other').toBe(200);

    // Into SERVICE only: a disposed car cannot be "returned" straight into another absence.
    const disposedAgain = await request(app)
      .post(`/api/v1/fleet/vehicles/${v.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        status: 'disposed',
        reason: 'تكهين',
        version: data<FleetVehicleDto>(afterEdit).version,
      });
    expect(disposedAgain.status).toBe(200);
    const sideways = await request(app)
      .post(`/api/v1/fleet/vehicles/${v.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        status: 'outOfService',
        reason: 'x',
        version: data<FleetVehicleDto>(disposedAgain).version,
      });
    expect(sideways.status, 'disposed → outOfService is not a return').toBe(409);
  });

  it('a missing reason on leaving active is a validation error', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const res = await request(app)
      .post(`/api/v1/fleet/vehicles/${v.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'outOfService', version: v.version });
    expect(res.status).toBe(400);
  });

  it('soft delete frees the code for a new vehicle (partial unique indexes)', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const del = await request(app)
      .delete(`/api/v1/fleet/vehicles/${v.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(del.status).toBe(204);
    const reuse = await createVehicle(adminToken, {
      code: v.code,
      plateNumber: v.plateNumber,
      chassisNumber: v.chassisNumber,
      motorNumber: v.motorNumber,
    });
    expect(reuse.status).toBe(201);
  });

  it('rejects an unknown or inactive vehicle type', async () => {
    const res = await createVehicle(adminToken, { typeId: '64b1f0aaaaaaaaaaaaaaaaaa' });
    expect(res.status).toBe(400);
  });
});

describe('data scopes (§7 — the roster branch hardcode became scope)', () => {
  it('a branch-scoped operator sees their branch only; the other branch 404s', async () => {
    const inA = data<FleetVehicleDto>(await createVehicle(adminToken, { branchId: branchAId }));
    const inB = data<FleetVehicleDto>(await createVehicle(adminToken, { branchId: branchBId }));

    const list = await request(app)
      .get('/api/v1/fleet/vehicles')
      .query({ pageSize: 100 })
      .set('Authorization', `Bearer ${branchAToken}`);
    expect(list.status).toBe(200);
    const ids = data<FleetVehicleDto[]>(list).map((x) => x.id);
    expect(ids).toContain(inA.id);
    expect(ids).not.toContain(inB.id);

    const cross = await request(app)
      .get(`/api/v1/fleet/vehicles/${inB.id}`)
      .set('Authorization', `Bearer ${branchAToken}`);
    expect(cross.status).toBe(404);
  });

  it('unauthenticated and unauthorized callers are refused', async () => {
    expect((await request(app).get('/api/v1/fleet/vehicles')).status).toBe(401);
    const aliceId = await mkUser('noperm@ecms.local');
    void aliceId;
    const token = await login('noperm@ecms.local');
    const res = await request(app)
      .get('/api/v1/fleet/vehicles')
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(403);
  });
});

describe('driver profiles (FL-3 — FR-11, the HR extension)', () => {
  it('refuses a profile for an unknown employee (directory seam, fail-closed)', async () => {
    const res = await request(app)
      .post('/api/v1/fleet/drivers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        employeeId: '64b1f0dddddddddddddddd01',
        licenseNumber: 'X-1',
        licenseExpiresAt: '2028-01-01T00:00:00.000Z',
      });
    expect(res.status).toBe(400);
  });

  it('creates one profile per employee and refuses a second', async () => {
    const employeeId = await mkEmployee();
    const profile = await mkDriverProfile(employeeId);
    expect(profile.employeeId).toBe(employeeId);
    expect(profile.isActive).toBe(true);

    const dup = await request(app)
      .post('/api/v1/fleet/drivers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        employeeId,
        licenseNumber: 'X-2',
        licenseExpiresAt: '2028-01-01T00:00:00.000Z',
      });
    expect(dup.status).toBe(409);
  });

  it('enrols a driver with NO licence number and NO expiry, and stores both as null', async () => {
    // «عاوز كل البيانات الموجوده دى اختيارى». A driver is on this registry because of their seat;
    // the paperwork follows. Requiring the licence to enrol them meant either leaving a working
    // driver off every board, or typing a placeholder — and a made-up number is indistinguishable
    // from a real one.
    const employeeId = await mkEmployee();
    const bare = await request(app)
      .post('/api/v1/fleet/drivers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ employeeId });
    expect(bare.status).toBe(201);
    const profile = data<FleetDriverProfileDto>(bare);
    expect(profile.licenseNumber).toBeNull();
    expect(profile.licenseExpiresAt).toBeNull();
    expect(profile.isActive, 'and it is a live profile like any other').toBe(true);
  });

  it('a profile with no expiry is neither «expiring» nor «valid» — it is out of the question', async () => {
    // The trap this exists for: `$lte` against a null date, or `.getTime()` on one. A driver whose
    // expiry nobody has given us is not the most urgent renewal in the fleet, and is not a safe
    // one either. Both filters leave them out; they are still in the unfiltered list.
    const withDate = await mkEmployee();
    await request(app)
      .post('/api/v1/fleet/drivers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ employeeId: withDate, licenseNumber: 'SOON-1', licenseExpiresAt: '2026-01-01' });
    const without = await mkEmployee();
    await request(app)
      .post('/api/v1/fleet/drivers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ employeeId: without });

    const expiring = data<{ employeeId: string }[]>(
      await request(app)
        .get('/api/v1/fleet/drivers')
        .query({ licenseExpiresBefore: '2027-01-01', pageSize: 100 })
        .set('Authorization', `Bearer ${adminToken}`),
    ).map((row) => row.employeeId);
    expect(expiring, 'the dated one is reported').toContain(withDate);
    expect(expiring, 'the undated one is not').not.toContain(without);

    const all = data<{ employeeId: string }[]>(
      await request(app)
        .get('/api/v1/fleet/drivers')
        .query({ pageSize: 100 })
        .set('Authorization', `Bearer ${adminToken}`),
    ).map((row) => row.employeeId);
    expect(all, 'but the driver is still on the registry').toContain(without);
  });

  it('profile mutations need fleetDriver.manage — the branch operator lacks it', async () => {
    const res = await request(app)
      .post('/api/v1/fleet/drivers')
      .set('Authorization', `Bearer ${branchAToken}`)
      .send({
        employeeId: '64b1f0dddddddddddddddd02',
        licenseNumber: 'X-3',
        licenseExpiresAt: '2028-01-01T00:00:00.000Z',
      });
    expect(res.status).toBe(403);
  });

  it('hr.employee.exited deactivates the profile (event-driven, no HR import)', async () => {
    const employeeId = await mkEmployee();
    const enrolled = await mkDriverProfile(employeeId);
    await emit('hr.employee.exited', { employeeId, code: '000999', exitType: 'resignation' });
    // Read the PROFILE by id, not the registry. The row is keyed on the person now and no longer
    // carries `isActive` — and this test EMITS the event rather than exiting anybody, so HR still
    // has them employed and still lists them, which is correct. Whether leaving the company takes
    // somebody off the registry is asserted where somebody actually leaves it, below.
    const readProfile = async (): Promise<FleetDriverProfileDto> => {
      const res = await request(app)
        .get(`/api/v1/fleet/drivers/${enrolled.id}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      return data<FleetDriverProfileDto>(res);
    };
    await waitFor(async () => (await readProfile()).isActive === false);
    expect((await readProfile()).isActive).toBe(false);
  });
});

describe('the drivers registry’s three catalogs (الوظيفة / التخصص / الرخصة)', () => {
  it('seeds the default values the brief names, as ordinary catalog rows', async () => {
    const listKind = async (kind: string): Promise<string[]> => {
      const res = await request(app)
        .get(`/api/v1/fleet/catalog-items?kind=${kind}&pageSize=100`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      return data<FleetCatalogItemDto[]>(res).map((item) => item.name.ar);
    };
    expect(await listKind('driverJob')).toEqual(
      expect.arrayContaining(['سائق أ', 'سائق ب', 'سائق ج', 'سائق صراف الى']),
    );
    expect(await listKind('driverSpecialization')).toEqual(
      expect.arrayContaining(['نقل اموال', 'ملاكى', 'ATM', 'سزوكى']),
    );
    expect(await listKind('driverLicenseType')).toEqual(expect.arrayContaining(['اولى', 'تانيه']));
  });

  it('lets the admin ADD a value, and the new one is immediately filterable', async () => {
    // The whole reason these are catalogs: extending the vocabulary is data, not a release.
    const added = await mkDriverCatalogItem('driverJob', 'سائق مدرّب');
    const employeeId = await mkEmployee({ fullNameAr: 'سائق الوظيفة الجديدة' });
    await mkDriverProfile(employeeId, { jobId: added.id });

    const res = await request(app)
      .get(`/api/v1/fleet/drivers?jobId=${added.id}&pageSize=100`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    const rows = data<FleetDriverRowDto[]>(res);
    expect(rows.map((r) => r.employeeId)).toEqual([employeeId]);
  });

  it('archiving a value keeps the profiles that point at it readable', async () => {
    const item = await mkDriverCatalogItem('driverSpecialization', 'تخصص مؤقت');
    const employeeId = await mkEmployee();
    const profile = await mkDriverProfile(employeeId, { specializationId: item.id });
    const archived = await request(app)
      .patch(`/api/v1/fleet/catalog-items/${item.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false, version: item.version });
    expect(archived.status).toBe(200);

    const read = await request(app)
      .get(`/api/v1/fleet/drivers/${profile.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(read.status).toBe(200);
    expect(data<FleetDriverProfileDto>(read).specializationId).toBe(item.id);
  });

  it('stores the three references and hands them back on the row', async () => {
    const job = await mkDriverCatalogItem('driverJob', 'وظيفة الاختبار');
    const spec = await mkDriverCatalogItem('driverSpecialization', 'تخصص الاختبار');
    const licence = await mkDriverCatalogItem('driverLicenseType', 'رخصة الاختبار');
    const employeeId = await mkEmployee();
    const profile = await mkDriverProfile(employeeId, {
      jobId: job.id,
      specializationId: spec.id,
      licenseTypeId: licence.id,
    });
    expect(profile.jobId).toBe(job.id);
    expect(profile.specializationId).toBe(spec.id);
    expect(profile.licenseTypeId).toBe(licence.id);
  });

  it('REFUSES a reference of the wrong kind — the dropdown is not the only guard', async () => {
    // The failure this prevents is silent: a `sparePart` id in `jobId` leaves a profile whose
    // grade column is a dash forever, with nothing anywhere saying why.
    // NOT «فلتر زيت»: it is one of the 132 house spare parts the boot seed now creates, and
    // this case only needs SOME item of the wrong kind — any name that is free will do.
    const sparePart = await mkDriverCatalogItem('sparePart', 'قطعة اختبار');
    const employeeId = await mkEmployee();
    const res = await request(app)
      .post('/api/v1/fleet/drivers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        employeeId,
        licenseNumber: 'WRONG-KIND',
        licenseExpiresAt: '2028-01-01T00:00:00.000Z',
        jobId: sparePart.id,
      });
    expect(res.status).toBe(400);
  });

  it('lets an edit CLEAR a grade that was set by mistake', async () => {
    const job = await mkDriverCatalogItem('driverJob', 'وظيفة تُمحى');
    const employeeId = await mkEmployee();
    const profile = await mkDriverProfile(employeeId, { jobId: job.id });
    const res = await request(app)
      .patch(`/api/v1/fleet/drivers/${profile.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ jobId: null, version: profile.version });
    expect(res.status).toBe(200);
    expect(data<FleetDriverProfileDto>(res).jobId).toBeNull();
  });

  it('records a profile with NO grade at all — the licence comes first', async () => {
    const employeeId = await mkEmployee();
    const profile = await mkDriverProfile(employeeId);
    expect(profile.jobId).toBeNull();
    expect(profile.specializationId).toBeNull();
    expect(profile.licenseTypeId).toBeNull();
  });
});

describe('the drivers registry filters on the BRANCH itself', () => {
  it('returns only the branch asked for, and switching branches switches the answer', async () => {
    // THE BUG THIS FIXES: «الفرع» used to go through the HR pre-query, which may carry one page
    // of employees. A branch's employees are its whole payroll, so any real branch overflowed it
    // and the screen refused to filter at all. Fleet's own roster carries the branch, so this is
    // one request with no page to overflow.
    const deptB = await request(app)
      .post('/api/v1/platform/departments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: `FL-OPS-B-${vehicleCounter++}`,
        name: { ar: 'إدارة الحركة ب', en: 'Fleet Operations B' },
        branchId: branchBId,
      });
    expect(deptB.status).toBe(201);
    const departmentBId = (deptB.body as { data: { id: string } }).data.id;

    const inA = await mkEmployee({ fullNameAr: 'سائق الفرع أ' });
    const inB = await mkEmployee({
      fullNameAr: 'سائق الفرع ب',
      branchId: branchBId,
      departmentId: departmentBId,
    });
    await mkDriverProfile(inA);
    await mkDriverProfile(inB);

    const ids = async (query: string): Promise<string[]> => {
      const res = await request(app)
        .get(`/api/v1/fleet/drivers?pageSize=${MAX_PAGE_SIZE}${query}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      return data<FleetDriverRowDto[]>(res).map((r) => r.employeeId);
    };

    const branchA = await ids(`&branchId=${branchAId}`);
    expect(branchA, 'branch A holds its own driver').toContain(inA);
    expect(branchA, 'and not the other branch’s').not.toContain(inB);

    const branchB = await ids(`&branchId=${branchBId}`);
    expect(branchB).toContain(inB);
    expect(branchB).not.toContain(inA);

    // CLEARED: both are back, so the filter narrowed rather than hid.
    const unfiltered = await ids('');
    expect(unfiltered).toEqual(expect.arrayContaining([inA, inB]));

    // Two branches at once, ORed.
    const both = await ids(`&branchId=${branchAId},${branchBId}`);
    expect(both).toEqual(expect.arrayContaining([inA, inB]));
  });

  it('counts what it filtered — the meta agrees with the rows', async () => {
    const res = await request(app)
      .get(`/api/v1/fleet/drivers?branchId=${branchBId}&pageSize=${MAX_PAGE_SIZE}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    const rows = data<FleetDriverRowDto[]>(res);
    const meta = (res.body as { meta: PageMeta }).meta;
    expect(meta.totalItems).toBe(rows.length);
  });

  it('refuses a branch that is not an id, rather than answering unfiltered', async () => {
    const res = await request(app)
      .get('/api/v1/fleet/drivers?branchId=not-an-id')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(400);
  });
});

describe('HR’s list answers about SEVERAL seats at once', () => {
  it('narrows to the driving titles, so a wide term stays a question about drivers', async () => {
    /**
     * THE DEFECT, in the shape that produced it. The drivers registry resolves «العنوان»،
     * «المحافظة» and «رقم الهاتف» through HR first and may carry ONE page of the answer. Asked
     * about everybody, an ordinary governorate matches the payroll — measured on a real database,
     * «الجيزة» matched 117 employees of whom 3 were drivers — so the step blew its cap and the
     * screen refused to filter at all.
     *
     * The registry is only people whose job title requires a driving test. Asking HR about THOSE
     * SEATS is the same question the screen is asking, and its answer is bounded by the driver
     * count. This proves the endpoint can be asked that way: several titles at once, ORed.
     */
    const nonDriving = await request(app)
      .post('/api/v1/platform/job-titles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: `NON-DRV-${vehicleCounter++}`,
        name: { ar: 'موظف مكتب', en: 'Office staff' },
        jobGrade: 'G1',
        requiresDrivingTest: false,
      });
    expect(nonDriving.status).toBe(201);
    const officeTitleId = (nonDriving.body as { data: { id: string } }).data.id;

    const governorate = 'محافظة السقف';
    const driverOne = await mkEmployee({ fullNameAr: 'سائق السقف الاول', governorate });
    const driverTwo = await mkEmployee({ fullNameAr: 'سائق السقف الثاني', governorate });
    // Office staff in the SAME governorate: the people who used to flood the answer.
    const office: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      office.push(
        await mkEmployee({
          fullNameAr: 'موظف مكتب بالسقف',
          governorate,
          jobTitleId: officeTitleId,
        }),
      );
    }

    const ask = async (query: string): Promise<string[]> => {
      const res = await request(app)
        .get(`/api/v1/hr/employees?pageSize=${MAX_PAGE_SIZE}&employed=true${query}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      return (res.body as { data: { id: string }[] }).data.map((e) => e.id);
    };

    const wide = await ask(`&governorate=${encodeURIComponent(governorate)}`);
    expect(wide, 'asked about everybody, the office staff are in the answer').toEqual(
      expect.arrayContaining([driverOne, driverTwo, ...office]),
    );

    const narrowed = await ask(
      `&governorate=${encodeURIComponent(governorate)}&jobTitleId=${jobTitleAId}`,
    );
    expect(narrowed, 'asked about the driving seat, only the drivers are').toEqual(
      expect.arrayContaining([driverOne, driverTwo]),
    );
    for (const id of office) expect(narrowed).not.toContain(id);
    expect(narrowed.length).toBeLessThan(wide.length);

    // Several seats at once, ORed — one title still parses, which is what keeps every existing
    // caller sending exactly what it always sent.
    const both = await ask(
      `&governorate=${encodeURIComponent(governorate)}&jobTitleId=${jobTitleAId},${officeTitleId}`,
    );
    expect(both).toEqual(expect.arrayContaining([driverOne, driverTwo, ...office]));
    const single = await ask(`&jobTitleId=${officeTitleId}`);
    expect(single, 'a single title is still a single title').toEqual(
      expect.arrayContaining(office),
    );
    expect(single).not.toContain(driverOne);
  });
});

describe('driver unavailability — التمامات (FL-3)', () => {
  it('requires a driving SEAT, records with an event, and answers coversDate', async () => {
    // An office seat is not a driver, and التمامات is about the driver pool.
    const clerk = await mkOfficeEmployee();
    const notADriver = await request(app)
      .post('/api/v1/fleet/availability')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ employeeId: clerk, from: '2026-09-01', to: '2026-09-03', reason: 'مأمورية' });
    expect(notADriver.status).toBe(400);

    // But a driver with NO fleet profile IS recordable — and has to be. The roster pools the whole
    // registry now, so if this still demanded a profile there would be no way to mark the newly
    // pooled drivers unavailable: they would read as available every day, for ever, and the
    // overlay the daily board is built on would be dead for most of the fleet.
    const employeeId = await mkEmployee();
    const created = await request(app)
      .post('/api/v1/fleet/availability')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ employeeId, from: '2026-09-01', to: '2026-09-03', reason: 'مأمورية' });
    expect(created.status).toBe(201);
    expect(seenEvents.some((e) => e.name === FleetEvents.UnavailabilityRecorded)).toBe(true);

    const covering = await request(app)
      .get('/api/v1/fleet/availability')
      .query({ coversDate: '2026-09-02', employeeId, pageSize: 10 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(data<FleetDriverUnavailabilityDto[]>(covering).length).toBe(1);
    const outside = await request(app)
      .get('/api/v1/fleet/availability')
      .query({ coversDate: '2026-09-10', employeeId, pageSize: 10 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(data<FleetDriverUnavailabilityDto[]>(outside).length).toBe(0);
  });

  it('cancellation soft-deletes and publishes .ended', async () => {
    const employeeId = await mkEmployee();
    await mkDriverProfile(employeeId);
    const created = await request(app)
      .post('/api/v1/fleet/availability')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ employeeId, from: '2026-10-01', to: '2026-10-05', reason: 'عهدة خارجية' });
    const id = data<FleetDriverUnavailabilityDto>(created).id;

    const del = await request(app)
      .delete(`/api/v1/fleet/availability/${id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(del.status).toBe(204);
    expect(seenEvents.some((e) => e.name === FleetEvents.UnavailabilityEnded)).toBe(true);
  });

  it('the availability seam layers the SEAT, the overlay, and HR leave (owner Q1)', async () => {
    // The first layer is the ORG CHART, not the fleet profile. Somebody in an office seat is not
    // a driver however the rest of the day looks…
    const clerk = await mkOfficeEmployee();
    expect(await driverAvailabilityOn(clerk, new Date('2026-09-02'))).toEqual({
      available: false,
      reason: 'notADriver',
      licence: 'noProfile',
    });

    // …and somebody in a DRIVING seat is available with nothing recorded about them at all. This
    // is the defect the change closes: a house that has hired drivers and enrolled none of them
    // saw an empty pool on a screen whose sibling listed every one of them.
    const employeeId = await mkEmployee();
    expect(await driverAvailabilityOn(employeeId, new Date('2026-09-02'))).toEqual({
      available: true,
      reason: null,
      licence: 'noProfile',
    });

    await mkDriverProfile(employeeId);
    await request(app)
      .post('/api/v1/fleet/availability')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ employeeId, from: '2026-09-01', to: '2026-09-03', reason: 'مأمورية' });

    expect((await driverAvailabilityOn(employeeId, new Date('2026-09-02'))).reason).toBe(
      'fleetUnavailability',
    );
    expect((await driverAvailabilityOn(employeeId, new Date('2026-09-10'))).available).toBe(true);

    // HR leave through the seam: the platform allows overriding the lookup (last wins), so the
    // fleet-side layering is tested without fabricating HR leave rows.
    registerLeaveLookup(async (id) => id === employeeId);
    expect((await driverAvailabilityOn(employeeId, new Date('2026-09-10'))).reason).toBe('hrLeave');
    registerLeaveLookup(async () => false);
  });
});

describe('odometer continuity (FR-2, §4.3 — FL-4)', () => {
  const record = (vehicleId: string, reading: number, date: string) =>
    request(app)
      .post('/api/v1/fleet/odometer')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ vehicleId, reading, date });

  it('one reading closes the previous period and opens the next, km server-derived', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    expect((await record(v.id, 1000, '2026-07-10')).status).toBe(201);
    expect((await record(v.id, 1500, '2026-07-11')).status).toBe(201);

    const logs = await request(app)
      .get('/api/v1/fleet/odometer')
      .query({ vehicleId: v.id, pageSize: 10, sortBy: 'outReading', sortDir: 'asc' })
      .set('Authorization', `Bearer ${adminToken}`);
    const rows = data<{ outReading: number; inReading: number | null; km: number | null }[]>(logs);
    expect(rows.length).toBe(2);
    expect(rows[0]).toMatchObject({ outReading: 1000, inReading: 1500, km: 500 });
    expect(rows[1]).toMatchObject({ outReading: 1500, inReading: null, km: null });
    expect(
      seenEvents.some(
        (e) =>
          e.name === FleetEvents.OdometerRecorded &&
          (e.payload as { closedKm: number | null }).closedKm === 500,
      ),
    ).toBe(true);

    const expected = await request(app)
      .get('/api/v1/fleet/odometer/expected')
      .query({ vehicleId: v.id })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(data<{ expectedReading: number }>(expected).expectedReading).toBe(1500);
  });

  it('dates the expected reading with the date of the READING THAT SET IT', async () => {
    // `asOf` exists so a client can tell "this counter is below the chain" apart from "this
    // visit is dated before the chain got there". That only works if the date belongs to the
    // very row the floor came from — a date from any other reading would misjudge exactly the
    // back-dated case it was added for.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    expect((await record(v.id, 1000, '2026-07-10')).status).toBe(201);
    expect((await record(v.id, 1500, '2026-07-11')).status).toBe(201);

    const ask = async () =>
      data<{ expectedReading: number | null; asOf: string | null }>(
        await request(app)
          .get('/api/v1/fleet/odometer/expected')
          .query({ vehicleId: v.id })
          .set('Authorization', `Bearer ${adminToken}`),
      );

    const first = await ask();
    expect(first.expectedReading).toBe(1500);
    // The floor is 1,500 — the reading recorded FOR 11 July, not the 1,000 of the 10th.
    expect(first.asOf?.slice(0, 10)).toBe('2026-07-11');

    // A further reading moves both together, still from one row.
    expect((await record(v.id, 2000, '2026-07-20')).status).toBe(201);
    const second = await ask();
    expect(second.expectedReading).toBe(2000);
    expect(second.asOf?.slice(0, 10)).toBe('2026-07-20');
  });

  it('and answers null for both when the vehicle has no readings at all', async () => {
    // Not a zero floor dated today: there is nothing on record, and the client must be able to
    // tell that apart so it draws no conclusion from it.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const res = await request(app)
      .get('/api/v1/fleet/odometer/expected')
      .query({ vehicleId: v.id })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(data<{ expectedReading: number | null; asOf: string | null }>(res)).toMatchObject({
      expectedReading: null,
      asOf: null,
    });
  });

  it('the odometer never runs backwards — a lower reading is refused (FR-2)', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    await record(v.id, 5000, '2026-07-10');
    expect((await record(v.id, 4900, '2026-07-11')).status).toBe(409);
  });

  it('correcting a shared reading rewrites BOTH rows and keeps the chain whole', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    await record(v.id, 1000, '2026-07-10');
    await record(v.id, 1500, '2026-07-11');
    await record(v.id, 2200, '2026-07-12');

    const logs = data<{ id: string; outReading: number; version: number }[]>(
      await request(app)
        .get('/api/v1/fleet/odometer')
        .query({ vehicleId: v.id, pageSize: 10, sortBy: 'outReading', sortDir: 'asc' })
        .set('Authorization', `Bearer ${adminToken}`),
    );
    const middle = logs.find((l) => l.outReading === 1500);

    const corrected = await request(app)
      .patch(`/api/v1/fleet/odometer/${middle?.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ outReading: 1400, version: middle?.version });
    expect(corrected.status).toBe(200);

    const after = data<
      {
        id: string;
        outReading: number;
        inReading: number | null;
        km: number | null;
        version: number;
      }[]
    >(
      await request(app)
        .get('/api/v1/fleet/odometer')
        .query({ vehicleId: v.id, pageSize: 10, sortBy: 'outReading', sortDir: 'asc' })
        .set('Authorization', `Bearer ${adminToken}`),
    );
    // The previous period's CLOSING reading moved with it — one physical fact, two rows.
    expect(after[0]).toMatchObject({ outReading: 1000, inReading: 1400, km: 400 });
    expect(after[1]).toMatchObject({ outReading: 1400, inReading: 2200, km: 800 });
    expect(seenEvents.some((e) => e.name === FleetEvents.OdometerCorrected)).toBe(true);

    // A correction that breaks the chain order is refused.
    const bad = await request(app)
      .patch(`/api/v1/fleet/odometer/${after[1]?.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ outReading: 900, version: after[1]?.version });
    expect([400, 409]).toContain(bad.status);
  });

  it('recording and correcting are separate grants — the branch operator holds neither', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const res = await request(app)
      .post('/api/v1/fleet/odometer')
      .set('Authorization', `Bearer ${branchAToken}`)
      .send({ vehicleId: v.id, reading: 10, date: '2026-07-10' });
    expect(res.status).toBe(403);
  });
});

describe('deleting a reading — «عاوز اقدر امسح قراءه»', () => {
  type Row = { id: string; outReading: number; inReading: number | null; km: number | null };
  const record = (vehicleId: string, reading: number, date: string) =>
    request(app)
      .post('/api/v1/fleet/odometer')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ vehicleId, reading, date });
  const chain = async (vehicleId: string): Promise<Row[]> =>
    data<Row[]>(
      await request(app)
        .get('/api/v1/fleet/odometer')
        .query({ vehicleId, pageSize: 10, sortBy: 'outReading', sortDir: 'asc' })
        .set('Authorization', `Bearer ${adminToken}`),
    );
  const remove = (id: string | undefined, token = adminToken) =>
    request(app).delete(`/api/v1/fleet/odometer/${id}`).set('Authorization', `Bearer ${token}`);

  it('a middle reading: the one before it now closes where it closed', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    await record(v.id, 100, '2026-07-10');
    await record(v.id, 150, '2026-07-11');
    await record(v.id, 200, '2026-07-12');
    const middle = (await chain(v.id)).find((row) => row.outReading === 150);
    expect((await remove(middle?.id)).status).toBe(204);

    const after = await chain(v.id);
    expect(after).toHaveLength(2);
    expect(after[0]).toMatchObject({ outReading: 100, inReading: 200, km: 100 });
    expect(after[1]).toMatchObject({ outReading: 200, inReading: null, km: null });
    // Gone from the screen, kept in the database.
    const kept = await FleetOdometerLogModel.findById(middle?.id).lean();
    expect(kept).toMatchObject({ isDeleted: true });
  });

  it('the open reading: the one before it is open again, and the next reading closes it', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    await record(v.id, 1000, '2026-07-10');
    await record(v.id, 1500, '2026-07-11');
    const open = (await chain(v.id)).find((row) => row.outReading === 1500);
    expect((await remove(open?.id)).status).toBe(204);
    expect(await chain(v.id)).toMatchObject([{ outReading: 1000, inReading: null, km: null }]);

    expect((await record(v.id, 1300, '2026-07-12')).status).toBe(201);
    expect(await chain(v.id)).toMatchObject([
      { outReading: 1000, inReading: 1300, km: 300 },
      { outReading: 1300, inReading: null },
    ]);
  });

  it('the first reading: removed, nothing else changes', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    await record(v.id, 10, '2026-07-10');
    await record(v.id, 40, '2026-07-11');
    const first = (await chain(v.id)).find((row) => row.outReading === 10);
    expect((await remove(first?.id)).status).toBe(204);
    expect(await chain(v.id)).toMatchObject([{ outReading: 40, inReading: null }]);
  });

  it('needs its own grant — the branch operator cannot delete', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    await record(v.id, 10, '2026-07-10');
    const [row] = await chain(v.id);
    expect((await remove(row?.id, branchAToken)).status).toBe(403);
    expect(await chain(v.id)).toHaveLength(1);
  });
});

/**
 * «تصحيح القراءة» and the delete pick their neighbours BY DATE, as `record()` splices (C3).
 *
 * The shapes are the old book's, written straight into the collection as the go-live import wrote
 * them: car 219's 118,722 of 29–30 July (85,482 → 85,543 was meant), closed by the import on the
 * next day's opening, and the car's open period of 29 September. By READING the September row was
 * the «previous» row of the July typo, so a correction could close today's open period on a July
 * figure and a delete re-linked nothing.
 */
describe('correcting and deleting a reading by DATE (C3)', () => {
  const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
  const patch = (id: string, body: Record<string, unknown>) =>
    request(app)
      .patch(`/api/v1/fleet/odometer/${id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send(body);
  const rowsOf = (vehicleId: string) =>
    FleetOdometerLogModel.find({ vehicleId: new Types.ObjectId(vehicleId), isDeleted: false })
      .sort({ date: 1, _id: 1 })
      .lean()
      .exec();

  /** Car 219's July, as the book has it, ending in the open period of 29 September. */
  const seed219 = async (vehicleId: string) => {
    const vid = new Types.ObjectId(vehicleId);
    const docs = await FleetOdometerLogModel.create([
      { vehicleId: vid, date: day('2026-07-28'), outReading: 85_400, inReading: 85_482, km: 82 },
      {
        vehicleId: vid,
        date: day('2026-07-29'),
        outReading: 85_482,
        inReading: 118_722,
        km: 33_240,
      },
      {
        vehicleId: vid,
        date: day('2026-07-30'),
        outReading: 118_722,
        inReading: 85_543,
        km: -33_179,
      },
      { vehicleId: vid, date: day('2026-07-31'), outReading: 85_543, inReading: 89_234, km: 3_691 },
      { vehicleId: vid, date: day('2026-09-29'), outReading: 89_234, inReading: null, km: null },
    ]);
    return {
      jul29: docs[1]!,
      jul30: docs[2]!,
      sep29: docs[4]!,
    };
  };

  it('correcting the typo rewrites the day BEFORE it, and the open period is untouched', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const { jul30 } = await seed219(v.id);

    const res = await patch(String(jul30._id), { outReading: 85_500, version: jul30.__v });
    expect(res.status).toBe(200);

    const rows = await rowsOf(v.id);
    const at = (iso: string) => rows.find((row) => row.date.toISOString().startsWith(iso));
    expect(at('2026-07-29')).toMatchObject({ outReading: 85_482, inReading: 85_500, km: 18 });
    expect(at('2026-07-30')).toMatchObject({ outReading: 85_500, inReading: 85_543, km: 43 });
    // The car's open period is still open on its own reading — the correction never reached it.
    expect(at('2026-09-29')).toMatchObject({ outReading: 89_234, inReading: null, km: null });
  });

  it('deleting the typo row re-links the day before it to the day after', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const { jul30 } = await seed219(v.id);

    const res = await request(app)
      .delete(`/api/v1/fleet/odometer/${String(jul30._id)}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(204);

    const rows = await rowsOf(v.id);
    const at = (iso: string) => rows.find((row) => row.date.toISOString().startsWith(iso));
    expect(at('2026-07-29')).toMatchObject({ outReading: 85_482, inReading: 85_543, km: 61 });
    expect(at('2026-07-30'), 'gone from every screen').toBeUndefined();
    expect(at('2026-09-29')).toMatchObject({ outReading: 89_234, inReading: null });
    // Kept in the database, marked deleted.
    expect(await FleetOdometerLogModel.findById(jul30._id).lean()).toMatchObject({
      isDeleted: true,
    });
  });

  it('a note on a row after a book rollback still saves — no reading was asked to change', async () => {
    // 5 March reads 79,180 and the 6th 79,146: the book's own figures, below each other. Under
    // by-date neighbours a check of every figure on every save would refuse the note.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const vid = new Types.ObjectId(v.id);
    const [, mar06] = await FleetOdometerLogModel.create([
      { vehicleId: vid, date: day('2026-03-05'), outReading: 79_180, inReading: 79_146, km: -34 },
      { vehicleId: vid, date: day('2026-03-06'), outReading: 79_146, inReading: 79_300, km: 154 },
      { vehicleId: vid, date: day('2026-03-07'), outReading: 79_300, inReading: null, km: null },
    ]);
    const res = await patch(String(mar06!._id), { notes: 'من الدفتر', version: mar06!.__v });
    expect(res.status).toBe(200);
    expect((await FleetOdometerLogModel.findById(mar06!._id).lean())?.notes).toBe('من الدفتر');
  });

  it('a date moved past the day before or after is refused — it would reorder the chain', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const { jul30 } = await seed219(v.id);
    const res = await patch(String(jul30._id), { date: '2026-08-15', version: jul30.__v });
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain('reorders the chain');
  });

  it('a book row for a car the registry does not have cannot be corrected at all', async () => {
    // Its neighbours would be every such row of every unknown car; refused before any look-up.
    const [row] = await FleetOdometerLogModel.create([
      {
        vehicleId: null,
        vehicleCode: 'كوستر تصحيح',
        date: day('2026-05-01'),
        outReading: 100,
        inReading: 200,
        km: 100,
      },
    ]);
    const res = await patch(String(row!._id), { notes: 'ملاحظة', version: row!.__v });
    expect(res.status).toBe(409);
    expect(await FleetOdometerLogModel.findById(row!._id).lean()).toMatchObject({
      notes: null,
      outReading: 100,
      inReading: 200,
    });
  });
});

describe('a vehicle records on as many days as it runs (legacy cars_log)', () => {
  const record = (vehicleId: string, reading: number, date: string) =>
    request(app)
      .post('/api/v1/fleet/odometer')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ vehicleId, reading, date });

  const logsFor = async (vehicleId: string) =>
    data<FleetOdometerLogDto[]>(
      await request(app)
        .get('/api/v1/fleet/odometer')
        // By DATE, not by reading: a standing day repeats the reading, and sorting on a tied
        // column leaves the order to the database — which would make these assertions flaky.
        .query({ vehicleId, pageSize: 50, sortBy: 'date', sortDir: 'asc' })
        .set('Authorization', `Bearer ${adminToken}`),
    );

  it('records the same vehicle on a later day, closing the first period and opening the second', async () => {
    // The behaviour the legacy had and the one an operator relies on daily: a previous reading is
    // not a reason to refuse the next one. `ux_open_period` bounds how many periods may be OPEN at
    // once (one), never how many readings a vehicle may have.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const other = data<FleetVehicleDto>(await createVehicle(adminToken));
    await record(other.id, 500, '2026-11-01');

    // 1. the first reading
    expect((await record(v.id, 10_000, '2026-11-18')).status).toBe(201);
    // 2. a second reading, same vehicle, a later day
    expect((await record(v.id, 10_250, '2026-11-19')).status).toBe(201);

    // 3. both are there
    const rows = await logsFor(v.id);
    expect(rows).toHaveLength(2);

    // 4. the first was closed BY the second, with km derived from the pair
    expect(rows[0]).toMatchObject({ outReading: 10_000, inReading: 10_250, km: 250 });

    // 5. the second is the open period
    expect(rows[1]).toMatchObject({ outReading: 10_250, inReading: null, km: null });

    // 6. the other vehicle is untouched — still its own single open period
    const otherRows = await logsFor(other.id);
    expect(otherRows).toHaveLength(1);
    expect(otherRows[0]).toMatchObject({ outReading: 500, inReading: null, km: null });
  });

  it('keeps going for a third and fourth day — the chain has no ceiling', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    for (const [reading, date] of [
      [1000, '2026-11-01'],
      [1200, '2026-11-02'],
      [1500, '2026-11-03'],
      [1500, '2026-11-04'],
    ] as const) {
      expect((await record(v.id, reading, date)).status, `${date} accepted`).toBe(201);
    }
    const rows = await logsFor(v.id);
    expect(rows).toHaveLength(4);
    // Each closed period's km is the step to the next reading; a standing day is a real 0.
    expect(rows.map((r) => r.km)).toEqual([200, 300, 0, null]);
    // Exactly ONE open period survives, and it is the last.
    expect(rows.filter((r) => r.inReading === null)).toHaveLength(1);
    expect(rows[3]?.inReading).toBeNull();
  });

  it('refuses only a reading that runs the odometer BACKWARDS, never a repeat visit', async () => {
    // The one refusal FR-2 makes, and the one an operator can mistake for "this car is already
    // recorded": a lower reading on a later day. The same day's second reading is fine as long as
    // the number does not go down.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    await record(v.id, 8000, '2026-12-01');
    const backwards = await record(v.id, 7900, '2026-12-02');
    expect(backwards.status).toBe(409);
    expect(JSON.stringify(backwards.body)).toContain('FR-2');
    // …and the forward reading right after it still lands, so the refusal blocked the number and
    // not the vehicle.
    expect((await record(v.id, 8100, '2026-12-02')).status).toBe(201);
    expect(await logsFor(v.id)).toHaveLength(2);
  });

  /*
   * A DAY THAT WAS MISSED, entered afterwards — «لو مدخلتش يوم وضيف اليوم اللى بعده».
   *
   * The rule these pin is the one the owner stated: the reading for a day must sit between the
   * reading before that day and the reading after it. Under the old append-only floor none of
   * this was reachable — every one of these would have been a 409 for running "backwards".
   */
  it('accepts Saturday AFTER Sunday, and splits Thursday’s period around it', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    await record(v.id, 1000, '2026-07-09'); // Thursday
    await record(v.id, 1600, '2026-07-12'); // Sunday — Thursday's period now runs 1000 → 1600
    // Saturday, entered last and legitimately BELOW Sunday.
    expect((await record(v.id, 1400, '2026-07-11')).status).toBe(201);

    const rows = await logsFor(v.id);
    expect(rows.map((r) => [r.outReading, r.inReading, r.km])).toEqual([
      [1000, 1400, 400], // Thursday, re-closed on Saturday's reading
      [1400, 1600, 200], // Saturday, taking over the rest of the old period
      [1600, null, null], // Sunday, still the open one
    ]);
    // The invariant the whole model rests on: each row hands its closing reading to the next.
    expect(
      rows.filter((r) => r.inReading === null),
      'exactly one open period',
    ).toHaveLength(1);
  });

  it('brackets a back-dated reading on BOTH sides — under the day before, over the day after', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    await record(v.id, 1000, '2026-07-09');
    await record(v.id, 1600, '2026-07-12');

    // Below Thursday's 1,000: the car would have had to run backwards to reach Saturday.
    const tooLow = await record(v.id, 900, '2026-07-11');
    expect(tooLow.status).toBe(409);
    expect(JSON.stringify(tooLow.body)).toContain('FR-2');
    // Above Sunday's 1,600: it would have to run backwards AFTER Saturday instead.
    const tooHigh = await record(v.id, 1700, '2026-07-11');
    expect(tooHigh.status).toBe(409);
    expect(JSON.stringify(tooHigh.body)).toContain('FR-2');
    // Neither refusal wrote anything.
    expect(await logsFor(v.id)).toHaveLength(2);
    // And a value inside the bracket lands.
    expect((await record(v.id, 1500, '2026-07-11')).status).toBe(201);
  });

  /*
   * A DAY WITH NO READING AT ALL — «لا اما يسيبو فاضى ويدله انذار ان العربيه دى المفروض تدخل
   * الرقم عشان احسب الصيانه، لو مش هيفرق فى الصيانه سيبوا فاضى».
   *
   * The day is worth recording — who drove it — and the counter nobody wrote down is not invented
   * for it. What these pin is that such a row changes NOTHING that is measured: the chain either
   * side of it is untouched, the car's open period is still its own, and the next real reading
   * still lands exactly where it would have.
   */
  const recordNoReading = (vehicleId: string, date: string) =>
    request(app)
      .post('/api/v1/fleet/odometer')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ vehicleId, date });

  it('records a missed day with NO reading, between two readings, and touches neither', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    await record(v.id, 1000, '2026-07-09'); // Thursday
    await record(v.id, 1600, '2026-07-12'); // Sunday

    expect((await recordNoReading(v.id, '2026-07-11')).status, 'Saturday, uncounted').toBe(201);

    const rows = await logsFor(v.id);
    expect(rows.map((r) => [r.outReading, r.inReading, r.km])).toEqual([
      [1000, 1600, 600], // Thursday still carries the WHOLE Thursday→Sunday distance
      [null, null, null], // Saturday: a day, and no measurement of any kind
      [1600, null, null], // Sunday, still the car's one open period
    ]);
    expect(
      rows.filter((r) => r.inReading === null),
      'the empty day is NOT a second open period',
    ).toHaveLength(2);
  });

  it('the car can still take its next real reading — the open-period index is not confused', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    await record(v.id, 1000, '2026-07-09');
    await record(v.id, 1600, '2026-07-12');
    await recordNoReading(v.id, '2026-07-11');

    // The row that genuinely opens a period. Under an index that counted the empty day as open,
    // this is the write that would have been refused.
    expect((await record(v.id, 2000, '2026-07-14')).status).toBe(201);
    const rows = await logsFor(v.id);
    expect(rows.map((r) => r.outReading)).toEqual([1000, null, 1600, 2000]);
    expect(rows.filter((r) => r.outReading !== null && r.inReading === null)).toHaveLength(1);
  });

  it('a missed day does not move the bracket, the expected reading, or the alarm’s distance', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    await record(v.id, 1000, '2026-07-09');
    await record(v.id, 1600, '2026-07-12');
    const expectedReading = async (): Promise<number | null> =>
      data<{ expectedReading: number | null }>(
        await request(app)
          .get('/api/v1/fleet/odometer/expected')
          .query({ vehicleId: v.id })
          .set('Authorization', `Bearer ${adminToken}`),
      ).expectedReading;
    const before = await expectedReading();

    await recordNoReading(v.id, '2026-07-11');

    expect(await expectedReading(), 'a day nobody measured moves no figure').toEqual(before);
    // …and the bracket for the very day it was recorded on still reads off the real readings.
    const bracket = data<{ lowerBound: number | null; upperBound: number | null }>(
      await request(app)
        .get('/api/v1/fleet/odometer/bracket')
        .query({ vehicleId: v.id, on: '2026-07-11' })
        .set('Authorization', `Bearer ${adminToken}`),
    );
    expect([bracket.lowerBound, bracket.upperBound]).toEqual([1000, 1600]);
  });

  it('ALLOWS a missing reading AFTER the last one — the row is on no chain, so it opens nothing', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    await record(v.id, 1000, '2026-07-09');

    // Nothing is recorded after this day, and that is not a reason to refuse it. The day passed;
    // the car went out and nobody wrote the counter down. The row is on NO chain, so it cannot be
    // the vehicle's open period — `ux_open_period` excludes it by name — and «بس اللى هى فاتت» is
    // the whole rule that is left.
    expect((await recordNoReading(v.id, '2026-07-11')).status).toBe(201);
    expect((await logsFor(v.id)).map((r) => [r.outReading, r.inReading, r.km])).toEqual([
      [1000, null, null], // still the car's one open period, still closing on nothing
      [null, null, null],
    ]);

    // …and the next real reading still lands exactly where it would have.
    expect((await record(v.id, 1600, '2026-07-14')).status).toBe(201);
    expect((await logsFor(v.id)).map((r) => r.outReading)).toEqual([1000, null, 1600]);
  });

  it('ALLOWS a missing reading on a car with no earlier reading either', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    await record(v.id, 1600, '2026-07-12');
    expect((await recordNoReading(v.id, '2026-07-09')).status).toBe(201);
    expect((await logsFor(v.id)).map((r) => r.outReading)).toEqual([null, 1600]);
  });

  it('REFUSES a day that has NOT passed — «بس اللى هى فاتت» is the whole rule', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const day = (offset: number): string => {
      const at = new Date();
      at.setUTCHours(0, 0, 0, 0);
      at.setUTCDate(at.getUTCDate() + offset);
      return at.toISOString().slice(0, 10);
    };

    // Today's reading is the one somebody is standing at the car to take, and tomorrow's has not
    // happened. Neither is a day that was missed.
    for (const offset of [0, 1]) {
      const refused = await recordNoReading(v.id, day(offset));
      expect(refused.status, day(offset)).toBe(409);
      expect(JSON.stringify(refused.body)).toContain('already passed');
    }
    expect(await logsFor(v.id), 'and it wrote nothing').toHaveLength(0);

    // Yesterday is a day that has passed, whatever the clock says.
    expect((await recordNoReading(v.id, day(-1))).status).toBe(201);
  });

  /*
   * THE NUMBER TURNS UP LATER — «سجّلت اليوم فاضى، وبعدين لقيت الرقم».
   *
   * The day is already on record without its counter; the reading for that same day is entered
   * afterwards. Written as a new row it would leave the register showing ONE day TWICE — once
   * with the reading, and once still saying «بدون قراءة» about a day that now has one. So the
   * reading FILLS the row that is already there, and is spliced into the chain from that row.
   */
  it('a reading found later FILLS that empty day instead of adding a second row for it', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    await record(v.id, 1000, '2026-07-09'); // Thursday
    await record(v.id, 1600, '2026-07-12'); // Sunday
    await recordNoReading(v.id, '2026-07-11'); // Saturday, uncounted
    const before = await logsFor(v.id);
    expect(before).toHaveLength(3);
    const saturday = before.find((r) => r.outReading === null) as FleetOdometerLogDto;

    expect((await record(v.id, 1400, '2026-07-11')).status).toBe(201);

    const rows = await logsFor(v.id);
    expect(rows, 'ONE Saturday, not two').toHaveLength(3);
    expect(rows.map((r) => [r.outReading, r.inReading, r.km])).toEqual([
      [1000, 1400, 400], // Thursday now closes on Saturday's number
      [1400, 1600, 200], // the row that was empty, spliced in exactly where the date says
      [1600, null, null], // Sunday, still the car's one open period
    ]);
    expect(rows[1]?.id, 'and it is the SAME row, not a replacement').toBe(saturday.id);
  });

  it('what the second form leaves blank keeps what the empty day was recorded with', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    await record(v.id, 1000, '2026-07-09');
    await record(v.id, 1600, '2026-07-12');
    await request(app)
      .post('/api/v1/fleet/odometer')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ vehicleId: v.id, date: '2026-07-11', notes: 'نقل عفش — العداد مش مكتوب' });

    // A blank field on the form that carries the number is not a retraction of what the day was
    // recorded with; the empty day may be the only record of what happened on it.
    expect((await record(v.id, 1400, '2026-07-11')).status).toBe(201);
    const filled = (await logsFor(v.id))[1] as FleetOdometerLogDto;
    expect(filled.outReading).toBe(1400);
    expect(filled.notes).toBe('نقل عفش — العداد مش مكتوب');

    // …and what the form DOES say wins.
    await request(app)
      .post('/api/v1/fleet/odometer')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ vehicleId: v.id, date: '2026-07-10', notes: 'الأصل' });
    await request(app)
      .post('/api/v1/fleet/odometer')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ vehicleId: v.id, date: '2026-07-10', reading: 1200, notes: 'المصحّح' });
    expect(((await logsFor(v.id))[1] as FleetOdometerLogDto).notes).toBe('المصحّح');
  });

  it('fills only the SAME day — an empty day elsewhere is left alone', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    await record(v.id, 1000, '2026-07-09');
    await record(v.id, 1600, '2026-07-12');
    await recordNoReading(v.id, '2026-07-10');

    expect((await record(v.id, 1400, '2026-07-11')).status).toBe(201);
    const rows = await logsFor(v.id);
    expect(
      rows.map((r) => r.outReading),
      'the 10th is still empty',
    ).toEqual([1000, null, 1400, 1600]);
  });

  it('REFUSES the same empty day twice — two of them say nothing a first does not', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    await record(v.id, 1000, '2026-07-09');
    await record(v.id, 1600, '2026-07-12');
    expect((await recordNoReading(v.id, '2026-07-11')).status).toBe(201);

    const again = await recordNoReading(v.id, '2026-07-11');
    expect(again.status).toBe(409);
    expect(JSON.stringify(again.body)).toContain('already recorded');
    expect(await logsFor(v.id)).toHaveLength(3);
  });

  it('the correction flow refuses to put a reading on it, and says where to put one', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    await record(v.id, 1000, '2026-07-09');
    await record(v.id, 1600, '2026-07-12');
    await recordNoReading(v.id, '2026-07-11');
    const empty = (await logsFor(v.id)).find((r) => r.outReading === null) as FleetOdometerLogDto;

    const refused = await request(app)
      .patch(`/api/v1/fleet/odometer/${empty.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ outReading: 1400, version: 0 });
    expect(refused.status).toBe(400);
    expect(JSON.stringify(refused.body)).toContain('record the reading for that date');
  });

  it('the owner’s own example: Thursday, Sunday, then Saturday, then Friday', async () => {
    // «لو مثلا اخر قراءه الخميس وجيت ضيفت الاحد بعدين هضيف السبت وبعدين [الجمعه]».
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    await record(v.id, 1000, '2026-07-09'); // Thursday
    await record(v.id, 1600, '2026-07-12'); // Sunday
    expect((await record(v.id, 1400, '2026-07-11')).status).toBe(201); // Saturday < Sunday
    expect((await record(v.id, 1200, '2026-07-10')).status).toBe(201); // Friday < Saturday

    const rows = await logsFor(v.id);
    expect(
      rows.map((r) => r.outReading),
      'in date order, the chain climbs',
    ).toEqual([1000, 1200, 1400, 1600]);
    expect(rows.map((r) => r.km)).toEqual([200, 200, 200, null]);
    expect(rows.filter((r) => r.inReading === null)).toHaveLength(1);
  });

  it('a reading dated BEFORE every other becomes the chain’s head', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    await record(v.id, 5000, '2026-08-10');
    await record(v.id, 5600, '2026-08-12');
    // Earlier than both, and below both: the chain grows a new first entry.
    expect((await record(v.id, 4800, '2026-08-01')).status).toBe(201);

    const rows = await logsFor(v.id);
    expect(rows.map((r) => [r.outReading, r.inReading, r.km])).toEqual([
      [4800, 5000, 200],
      [5000, 5600, 600],
      [5600, null, null],
    ]);
  });

  it('a back-dated reading EQUAL to a neighbour is accepted — the car stood still', async () => {
    // Equality was always accepted at the floor, and taking it away at the new ceiling would
    // refuse the ordinary fact of a car that did not move. The dialog warns; nothing refuses.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    await record(v.id, 3000, '2026-09-01');
    await record(v.id, 3000, '2026-09-05');
    expect((await record(v.id, 3000, '2026-09-03')).status).toBe(201);
    const rows = await logsFor(v.id);
    expect(rows.map((r) => r.km)).toEqual([0, 0, null]);
  });

  it('never stores two open periods for one vehicle, however many days it runs', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    for (let day = 1; day <= 5; day += 1) {
      await record(v.id, 2000 + day * 100, `2026-12-1${day}`);
    }
    const rows = await logsFor(v.id);
    expect(rows).toHaveLength(5);
    expect(rows.filter((r) => r.inReading === null)).toHaveLength(1);
  });
});

describe('the odometer registry filters SERVER-side', () => {
  const record = (vehicleId: string, reading: number, date: string, drivers = {}) =>
    request(app)
      .post('/api/v1/fleet/odometer')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ vehicleId, reading, date, ...drivers });

  const list = (query: Record<string, unknown>) =>
    request(app)
      .get('/api/v1/fleet/odometer')
      .query({ pageSize: 100, ...query })
      .set('Authorization', `Bearer ${adminToken}`);

  it('narrows to several vehicles at once, BY CODE', async () => {
    const a = data<FleetVehicleDto>(await createVehicle(adminToken));
    const b = data<FleetVehicleDto>(await createVehicle(adminToken));
    const c = data<FleetVehicleDto>(await createVehicle(adminToken));
    await record(a.id, 100, '2026-09-01');
    await record(b.id, 200, '2026-09-01');
    await record(c.id, 300, '2026-09-01');

    const res = await list({ vehicleCodes: `${a.code},${b.code}` });
    expect(res.status).toBe(200);
    const ids = new Set(data<{ vehicleId: string }[]>(res).map((r) => r.vehicleId));
    expect(ids.has(a.id)).toBe(true);
    expect(ids.has(b.id)).toBe(true);
    expect(ids.has(c.id), 'a vehicle outside the filter is excluded').toBe(false);
  });

  it('a code that matches no vehicle returns NOTHING, not everything', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    await record(v.id, 100, '2026-09-02');
    const res = await list({ vehicleCodes: 'NO-SUCH-CODE' });
    expect(res.status).toBe(200);
    expect(data<unknown[]>(res)).toHaveLength(0);
  });

  it('matches a driver in EITHER slot', async () => {
    const morning = await mkEmployee();
    const evening = await mkEmployee();
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    await record(v.id, 100, '2026-09-03', { driver1EmployeeId: morning });
    await record(v.id, 200, '2026-09-04', { driver2EmployeeId: evening });

    const asMorning = await list({ vehicleCodes: v.code, driverEmployeeIds: morning });
    expect(data<unknown[]>(asMorning)).toHaveLength(1);
    const asEvening = await list({ vehicleCodes: v.code, driverEmployeeIds: evening });
    expect(data<unknown[]>(asEvening)).toHaveLength(1);
    // Both at once is the union of the two slots, not their intersection.
    const both = await list({
      vehicleCodes: v.code,
      driverEmployeeIds: `${morning},${evening}`,
    });
    expect(data<unknown[]>(both)).toHaveLength(2);
  });

  it('a single day means the WHOLE day, however the reading was stamped', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    // Stamped mid-afternoon: `$lte` against a bare date would have stopped at midnight and
    // missed it, which is what made the single-day filter look broken.
    await record(v.id, 100, '2026-09-05T14:30:00.000Z');
    const sameDay = await list({ vehicleCodes: v.code, from: '2026-09-05', to: '2026-09-05' });
    expect(data<unknown[]>(sameDay)).toHaveLength(1);
    const dayBefore = await list({ vehicleCodes: v.code, from: '2026-09-04', to: '2026-09-04' });
    expect(data<unknown[]>(dayBefore)).toHaveLength(0);
  });

  it('a range spans its bounds inclusively', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    await record(v.id, 100, '2026-09-10');
    await record(v.id, 200, '2026-09-11');
    await record(v.id, 300, '2026-09-12');
    const res = await list({ vehicleCodes: v.code, from: '2026-09-10', to: '2026-09-12' });
    expect(data<unknown[]>(res)).toHaveLength(3);
  });

  it('filters on the DERIVED alarm level, and pages the filtered result', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    await record(v.id, 100, '2026-09-20');
    // A vehicle with no maintenance rule or baseline is 'none' — never a false alarm.
    const none = await list({ vehicleCodes: v.code, alerts: 'none' });
    expect(none.status).toBe(200);
    expect(data<unknown[]>(none).length).toBeGreaterThan(0);
    // …and asking only for the alarmed levels excludes it.
    const alarmed = await list({ vehicleCodes: v.code, alerts: 'yellow,red' });
    expect(alarmed.status).toBe(200);
    expect(data<unknown[]>(alarmed)).toHaveLength(0);
  });

  it('refuses a level that is not a level, rather than ignoring the filter', async () => {
    expect((await list({ alerts: 'purple' })).status).toBe(400);
  });

  it('page 2 is page 2 OF THE FILTERED result', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const other = data<FleetVehicleDto>(await createVehicle(adminToken));
    for (let i = 1; i <= 3; i += 1) await record(v.id, i * 100, `2026-10-0${i}`);
    for (let i = 1; i <= 3; i += 1) await record(other.id, i * 100, `2026-10-0${i}`);

    const first = await list({
      vehicleCodes: v.code,
      pageSize: 2,
      page: 1,
      sortBy: 'outReading',
      sortDir: 'asc',
    });
    const second = await list({
      vehicleCodes: v.code,
      pageSize: 2,
      page: 2,
      sortBy: 'outReading',
      sortDir: 'asc',
    });
    expect(data<unknown[]>(first)).toHaveLength(2);
    expect(data<unknown[]>(second)).toHaveLength(1);
    // Every row on both pages belongs to the filtered vehicle — the filter is not applied after
    // the page was cut.
    for (const row of [
      ...data<{ vehicleId: string }[]>(first),
      ...data<{ vehicleId: string }[]>(second),
    ]) {
      expect(row.vehicleId).toBe(v.id);
    }
  });

  it('counts the WHOLE filtered set, and returns only the page asked for', async () => {
    // The point of server-side paging: the total describes everything the filters match, while
    // the payload carries only one page of it. A client that computed the total from the rows in
    // hand would report 2 instead of 7, and one that were handed everything would defeat the
    // purpose on a log this size.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    for (let day = 1; day <= 7; day += 1) {
      await record(v.id, day * 100, `2026-12-0${day}`);
    }
    // One reading OUTSIDE the window, to prove the date bound is applied before the count.
    await record(v.id, 5000, '2027-01-15');

    const meta = (res: request.Response) => (res.body as { meta: PageMeta }).meta;

    const first = await list({
      vehicleCodes: v.code,
      from: '2026-12-01',
      to: '2026-12-07',
      pageSize: 2,
      page: 1,
    });
    expect(first.status).toBe(200);
    expect(data<unknown[]>(first), 'only the page asked for').toHaveLength(2);
    expect(meta(first).totalItems, 'every row the filters match, not the two returned').toBe(7);
    expect(meta(first).totalPages).toBe(4);
    expect(meta(first).page).toBe(1);
    expect(meta(first).pageSize).toBe(2);

    // The last page is short, and the totals do not move with it.
    const last = await list({
      vehicleCodes: v.code,
      from: '2026-12-01',
      to: '2026-12-07',
      pageSize: 2,
      page: 4,
    });
    expect(data<unknown[]>(last)).toHaveLength(1);
    expect(meta(last).totalItems).toBe(7);

    // Every page is a DIFFERENT slice — the same rows twice would mean the skip never applied.
    const second = await list({
      vehicleCodes: v.code,
      from: '2026-12-01',
      to: '2026-12-07',
      pageSize: 2,
      page: 2,
    });
    const ids = (res: request.Response) => data<{ id: string }[]>(res).map((r) => r.id);
    expect(
      ids(first).some((id) => ids(second).includes(id)),
      'pages do not overlap',
    ).toBe(false);

    // Narrowing the window narrows the TOTAL, not just the page.
    const narrowed = await list({
      vehicleCodes: v.code,
      from: '2026-12-01',
      to: '2026-12-03',
      pageSize: 2,
    });
    expect(meta(narrowed).totalItems, 'the count follows the filters').toBe(3);
  });

  it('reading the registry needs fleetOdometer.view', async () => {
    const token = await login('noperm@ecms.local');
    expect(
      (await request(app).get('/api/v1/fleet/odometer').set('Authorization', `Bearer ${token}`))
        .status,
    ).toBe(403);
  });
});

// A registry bigger than any one listing of it. The client used to read ONE page of vehicles and
// join the code onto each odometer row in the browser, which quietly bounded the answer at
// `MAX_PAGE_SIZE`: a car past that page had no code to show, could not be found in the code
// filter, and — worst — could not be picked to record a reading against at all.
//
// The codes here sort after every other code in the registry (`ZZ…` against the `V…` the rest of
// the file makes), so the last of them is provably past the first page however many vehicles the
// earlier tests left behind. Each is created WITHOUT readings, so no other test's counts move.
describe('a fleet larger than one page of the registry', () => {
  const BEYOND = MAX_PAGE_SIZE + 5;
  let farVehicle: FleetVehicleDto;

  beforeAll(async () => {
    let last: FleetVehicleDto | undefined;
    for (let i = 0; i < BEYOND; i += 1) {
      const code = `ZZ${String(i).padStart(4, '0')}`;
      const res = await createVehicle(adminToken, { code });
      expect(res.status, `vehicle ${code} created`).toBe(201);
      last = data<FleetVehicleDto>(res);
    }
    // The LAST of them: `ZZ…` sorts after every other code in the registry, so this one sits past
    // position `BEYOND` however many vehicles the earlier tests happened to leave behind.
    farVehicle = last as FleetVehicleDto;
  });

  /** The one full page of the registry the old client used to read. */
  const firstPage = async (): Promise<FleetVehicleDto[]> => {
    const res = await request(app)
      .get('/api/v1/fleet/vehicles')
      .query({ pageSize: MAX_PAGE_SIZE, sortBy: 'code', sortDir: 'asc' })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    return data<FleetVehicleDto[]>(res);
  };

  it('the far vehicle is genuinely OFF the first page — the premise of the rest', async () => {
    const page = await firstPage();
    expect(page, 'the page is full, so there is a beyond').toHaveLength(MAX_PAGE_SIZE);
    expect(
      page.map((v) => v.code),
      'the far vehicle is not on it',
    ).not.toContain(farVehicle.code);
  });

  it('a reading can be RECORDED for a vehicle past the first page', async () => {
    const res = await request(app)
      .post('/api/v1/fleet/odometer')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ vehicleId: farVehicle.id, reading: 500, date: '2026-11-01' });
    expect(res.status, 'recording is not bounded by the registry page').toBe(201);
    expect(data<FleetOdometerLogDto>(res).vehicleCode).toBe(farVehicle.code);
  });

  it('its odometer row carries its own CODE, not a blank', async () => {
    await request(app)
      .post('/api/v1/fleet/odometer')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ vehicleId: farVehicle.id, reading: 900, date: '2026-11-02' });

    const res = await request(app)
      .get('/api/v1/fleet/odometer')
      .query({ vehicleCodes: farVehicle.code, pageSize: 50 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    const rows = data<FleetOdometerLogDto[]>(res);
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.vehicleCode, 'every row names its vehicle').toBe(farVehicle.code);
      expect(row.vehicleId).toBe(farVehicle.id);
    }
  });

  it('a SEARCH by that code finds it, though a page of the registry does not', async () => {
    const res = await request(app)
      .get('/api/v1/fleet/vehicles')
      .query({ search: farVehicle.code, pageSize: 20 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    const found = data<FleetVehicleDto[]>(res);
    expect(
      found.map((v) => v.id),
      'the search answers with the right car',
    ).toContain(farVehicle.id);
  });

  it('filtering the odometer BY that code returns its rows and no others', async () => {
    const res = await request(app)
      .get('/api/v1/fleet/odometer')
      .query({ vehicleCodes: farVehicle.code, pageSize: 50 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    const rows = data<FleetOdometerLogDto[]>(res);
    expect(rows.length).toBeGreaterThan(0);
    expect(new Set(rows.map((r) => r.vehicleId))).toEqual(new Set([farVehicle.id]));
  });

  it('a vehicle ON the first page is unchanged — no regression', async () => {
    // Taken from the page itself, so this holds whatever the earlier tests left in the registry.
    const [onPage] = await firstPage();
    const near = onPage as FleetVehicleDto;
    const before = await request(app)
      .get('/api/v1/fleet/odometer/expected')
      .query({ vehicleId: near.id })
      .set('Authorization', `Bearer ${adminToken}`);
    const floor = data<{ expectedReading: number | null }>(before).expectedReading ?? 0;

    const recorded = await request(app)
      .post('/api/v1/fleet/odometer')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ vehicleId: near.id, reading: floor + 10, date: '2026-11-03' });
    expect(recorded.status).toBe(201);
    expect(data<FleetOdometerLogDto>(recorded).vehicleCode).toBe(near.code);

    const res = await request(app)
      .get('/api/v1/fleet/odometer')
      .query({ vehicleCodes: near.code, pageSize: 50 })
      .set('Authorization', `Bearer ${adminToken}`);
    const rows = data<FleetOdometerLogDto[]>(res);
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect(row.vehicleCode).toBe(near.code);
  });

  it('a CORRECTION answers with the code too, so the row never loses its name', async () => {
    const created = data<FleetOdometerLogDto>(
      await request(app)
        .post('/api/v1/fleet/odometer')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ vehicleId: farVehicle.id, reading: 1500, date: '2026-11-04' }),
    );
    const res = await request(app)
      .patch(`/api/v1/fleet/odometer/${created.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ outReading: 1600, version: created.version });
    expect(res.status).toBe(200);
    expect(data<FleetOdometerLogDto>(res).vehicleCode).toBe(farVehicle.code);
  });
});

describe('the alarm projection has two permission doors and one answer', () => {
  // The alarm is a maintenance fact derived from odometer readings, so both audiences have a
  // claim on it. Each gets its OWN door — and neither door lets a reader through the other one.
  let maintenanceOnly = '';
  let odometerOnly = '';
  let neither = '';

  const MAINTENANCE_URL = '/api/v1/fleet/maintenance/alarms';
  const ODOMETER_URL = '/api/v1/fleet/odometer/alarms';

  beforeAll(async () => {
    const roleFor = async (key: string, name: string) =>
      rbacService.createRole({ name: { en: name, ar: name }, permissionKeys: [key] }, adminUserId);
    const grant = async (email: string, key: string, name: string): Promise<string> => {
      const role = await roleFor(key, name);
      const userId = await mkUser(email);
      await rbacService.ensureAssignment(userId, String(role._id), 'organization');
      return login(email);
    };
    maintenanceOnly = await grant(
      'alarm-maint@ecms.local',
      'fleetMaintenance.view',
      'Workshop reader',
    );
    odometerOnly = await grant('alarm-odo@ecms.local', 'fleetOdometer.view', 'Odometer reader');
    await mkUser('alarm-none@ecms.local');
    neither = await login('alarm-none@ecms.local');
  });

  const getAlarms = (url: string, token: string) =>
    request(app).get(url).set('Authorization', `Bearer ${token}`);

  it('lets a MAINTENANCE reader through the maintenance door', async () => {
    expect((await getAlarms(MAINTENANCE_URL, maintenanceOnly)).status).toBe(200);
  });

  it('lets an ODOMETER reader through the odometer door', async () => {
    expect((await getAlarms(ODOMETER_URL, odometerOnly)).status).toBe(200);
  });

  it('and neither reader gets in through the OTHER door', async () => {
    // The second door exists to make a maintenance reader independent of the odometer log — not
    // to hand either of them the other's permission. A 200 here would be exactly that.
    expect((await getAlarms(ODOMETER_URL, maintenanceOnly)).status).toBe(403);
    expect((await getAlarms(MAINTENANCE_URL, odometerOnly)).status).toBe(403);
  });

  it('a reader with neither permission is refused at both, and so is an anonymous one', async () => {
    expect((await getAlarms(MAINTENANCE_URL, neither)).status).toBe(403);
    expect((await getAlarms(ODOMETER_URL, neither)).status).toBe(403);
    expect((await request(app).get(MAINTENANCE_URL)).status).toBe(401);
    expect((await request(app).get(ODOMETER_URL)).status).toBe(401);
  });

  it('and the two doors answer with the SAME projection, field for field', async () => {
    // One handler over one `computeAlarms()`. If these ever diverge, the alarm has stopped being
    // a single source of truth — which is the whole thing this design exists to prevent.
    const viaMaintenance = data<Record<string, unknown>[]>(
      await getAlarms(MAINTENANCE_URL, maintenanceOnly),
    );
    const viaOdometer = data<Record<string, unknown>[]>(
      await getAlarms(ODOMETER_URL, odometerOnly),
    );

    const byVehicle = (rows: Record<string, unknown>[]) =>
      Object.fromEntries(rows.map((row) => [String(row.vehicleId), row]));
    expect(byVehicle(viaMaintenance)).toEqual(byVehicle(viaOdometer));

    // …and it is a real projection being compared, not two empty lists agreeing about nothing.
    expect(viaMaintenance.length).toBeGreaterThan(0);
    for (const row of viaMaintenance) {
      expect(Object.keys(row).sort()).toEqual(
        [
          'code',
          // The car's «الفرع» today, read with the car in the projection's one read — the alarms
          // board names and filters it (owner 2026-12-08: «عاوز الفرع اللى العربيه متعينه عليه»).
          'branchId',
          // How many days of this cycle nobody measured — see the DTO. It rides the projection
          // rather than a second query so the two doors keep answering the same thing.
          'daysWithoutReading',
          'lastServiceAt',
          'lastServiceVisitId',
          // The reading `sinceServiceKm` was measured FROM, carried so the screens that show
          // «أعلى قراءة عدّاد» cannot disagree with the alarm about where a car is — with its day
          // and the log row it came from, so the odometer board marks that very row.
          'latestReading',
          'latestReadingAt',
          'latestReadingLogId',
          // The service as the alarm USED it — which counter, judged against which reading — and
          // a newer visit that does not count, so «—» can say why without a second query.
          'baseline',
          'newerUncountedVisit',
          // Batch 3: what the figure was judged by (the make, its interval, the two thresholds),
          // and the newest-dated reading beside the highest — the «كيف حُسب الفارق» card's facts.
          'rule',
          'newestReading',
          'level',
          'noAlarmReason',
          'remainingKm',
          'sinceServiceKm',
          'vehicleId',
        ].sort(),
      );
      // The invariants the DTO documents, over every car the suite has made so far.
      const baseline = row.baseline as {
        visitId: string;
        outDate: string;
        counter: number | null;
      } | null;
      expect(baseline === null).toBe(row.lastServiceVisitId === null);
      if (baseline !== null) {
        expect(baseline.visitId).toBe(row.lastServiceVisitId);
        expect(baseline.outDate).toBe(row.lastServiceAt);
      }
      expect(row.latestReadingAt === null).toBe(row.latestReading === null);
      expect(row.latestReadingLogId === null).toBe(row.latestReading === null);
      // Batch 3 — the card's facts, with their real values now (F0 only listed the keys): the rule
      // the figure was judged by, as resolved for this answer, and the newest reading beside the
      // highest, present exactly when there is a reading at all.
      const rule = row.rule as {
        vehicleType: { id: string; name: { ar: string; en: string } } | null;
        intervalKm: number;
        yellowKm: number;
        redKm: number;
      };
      expect(rule.yellowKm).toBe(1000);
      expect(rule.redKm).toBe(300);
      expect(rule.intervalKm).toBeGreaterThanOrEqual(0);
      if (rule.vehicleType === null) expect(rule.intervalKm).toBe(0);
      else expect(rule.vehicleType.name.ar.length).toBeGreaterThan(0);
      expect(row.newestReading === null).toBe(row.latestReading === null);
      if (row.noAlarmReason === null) {
        expect(row.remainingKm).toBe(rule.intervalKm - (row.sinceServiceKm as number));
      }
      if (rule.intervalKm === 0) expect(row.noAlarmReason).toBe('noInterval');
      // The reason travels with the figures, and agrees with them: a stated reason means the
      // calculation did not run, so there are no numbers — and vice versa.
      if (row.noAlarmReason === null) {
        expect(row.sinceServiceKm).not.toBeNull();
        expect(row.sinceServiceKm).toBe(
          (row.latestReading as number) - (baseline?.counter as number),
        );
      } else {
        expect(row.level).toBe('none');
        expect(row.sinceServiceKm).toBeNull();
        expect([
          'noInterval',
          'noReading',
          'noService',
          'readingOlderThanService',
          'baselineAboveReading',
          'baselineBelowChain',
        ]).toContain(row.noAlarmReason);
      }
    }
  });
});

describe('maintenance visits + derived alarm + idempotent sweeps (FL-4)', () => {
  const workTypeIdByName = async (name: string): Promise<string> => {
    const res = await request(app)
      .get('/api/v1/fleet/catalog-items')
      .query({ kind: 'workType', pageSize: 50 })
      .set('Authorization', `Bearer ${adminToken}`);
    const item = data<FleetCatalogItemDto[]>(res).find((i) => i.name.ar === name);
    if (item === undefined) throw new Error(`workType ${name} not found`);
    return item.id;
  };
  const mkWorkshop = async (): Promise<string> => {
    const res = await request(app)
      .post('/api/v1/fleet/catalog-items')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        kind: 'workshop',
        name: { ar: `ورشة ${vehicleCounter}`, en: `Shop ${vehicleCounter}` },
      });
    return data<FleetCatalogItemDto>(res).id;
  };

  it('walks check-in → derived inWorkshop → one-open-visit → check-out → reopen', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const workshopId = await mkWorkshop();
    const workTypeId = await workTypeIdByName('صيانة');

    const visit = await request(app)
      .post('/api/v1/fleet/maintenance')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        vehicleId: v.id,
        inDate: '2026-07-01',
        workshopId,
        workTypeId,
        odometerAtService: 90_000,
        driverInEmployeeId: await someDriver(),
      });
    expect(visit.status).toBe(201);
    expect(seenEvents.some((e) => e.name === FleetEvents.MaintenanceCheckedIn)).toBe(true);

    // FR-12 — inWorkshop is DERIVED, and now real.
    const during = await request(app)
      .get(`/api/v1/fleet/vehicles/${v.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(data<FleetVehicleDto>(during).inWorkshop).toBe(true);

    // FR-4 — one open visit per vehicle.
    const second = await request(app)
      .post('/api/v1/fleet/maintenance')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        vehicleId: v.id,
        inDate: '2026-07-02',
        workshopId,
        workTypeId,
        odometerAtService: 90_001,
        driverInEmployeeId: await someDriver(),
      });
    expect(second.status).toBe(409);

    const visitDto = data<{ id: string; version: number }>(visit);
    const out = await request(app)
      .post(`/api/v1/fleet/maintenance/${visitDto.id}/check-out`)
      .set('Authorization', `Bearer ${adminToken}`)
      // The exit reading is required now — it becomes the baseline the next service counts from.
      .send({
        outDate: '2026-07-03',
        exitOdometer: 90_200,
        driverOutEmployeeId: await someDriver(),
        version: visitDto.version,
      });
    expect(out.status).toBe(200);
    expect(seenEvents.some((e) => e.name === FleetEvents.MaintenanceCheckedOut)).toBe(true);

    const afterOut = await request(app)
      .get(`/api/v1/fleet/vehicles/${v.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(data<FleetVehicleDto>(afterOut).inWorkshop).toBe(false);

    const reopened = await request(app)
      .post(`/api/v1/fleet/maintenance/${visitDto.id}/reopen`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: data<{ version: number }>(out).version });
    expect(reopened.status).toBe(200);
    expect(seenEvents.some((e) => e.name === FleetEvents.MaintenanceReopened)).toBe(true);
  });

  it('derives the alarm from readings vs the counting-service baseline (FR-3, owner point 5)', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const workshopId = await mkWorkshop();
    const countingId = await workTypeIdByName('صيانة');

    // Baseline: closed COUNTING visit at 95,000 km, out 2026-07-02. Interval on the type: 10,000.
    const visit = data<{ id: string; version: number }>(
      await request(app)
        .post('/api/v1/fleet/maintenance')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          vehicleId: v.id,
          inDate: '2026-07-01',
          workshopId,
          workTypeId: countingId,
          odometerAtService: 95_000,
          driverInEmployeeId: await someDriver(),
        }),
    );
    await request(app)
      .post(`/api/v1/fleet/maintenance/${visit.id}/check-out`)
      .set('Authorization', `Bearer ${adminToken}`)
      // Out on the same reading it came in on, so this test's arithmetic is unchanged by the
      // baseline moving to the exit reading — what the baseline IS is proven separately below.
      .send({
        outDate: '2026-07-02',
        exitOdometer: 95_000,
        driverOutEmployeeId: await someDriver(),
        version: visit.version,
      });

    const record = (reading: number, date: string) =>
      request(app)
        .post('/api/v1/fleet/odometer')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ vehicleId: v.id, reading, date });
    await record(104_200, '2026-07-20'); // since 9,200 → remaining 800 → yellow (≤1000)

    const alarms = data<{ code: string; level: string; remainingKm: number | null }[]>(
      await request(app)
        .get('/api/v1/fleet/odometer/alarms')
        .set('Authorization', `Bearer ${adminToken}`),
    );
    expect(alarms.find((a) => a.code === v.code)).toMatchObject({
      level: 'yellow',
      remainingKm: 800,
    });

    await record(109_800, '2026-07-25'); // since 14,800 → overdue → red
    const alarms2 = data<{ code: string; level: string }[]>(
      await request(app)
        .get('/api/v1/fleet/odometer/alarms')
        .set('Authorization', `Bearer ${adminToken}`),
    );
    expect(alarms2.find((a) => a.code === v.code)?.level).toBe('red');

    // The sweep announces the crossing ONCE per (vehicle, level, baseline) — owner point 4.
    const countRaised = () =>
      seenEvents.filter(
        (e) =>
          e.name === FleetEvents.MaintenanceAlarmRaised &&
          (e.payload as { code: string }).code === v.code,
      ).length;
    await maintenanceAlarmSweep();
    const afterFirst = countRaised();
    expect(afterFirst).toBeGreaterThan(0);
    await maintenanceAlarmSweep();
    expect(countRaised()).toBe(afterFirst);
  });

  it('license sweep announces once per (subject, expiry date) — rerunnable (FR-14)', async () => {
    const soon = new Date(Date.now() + 10 * 86_400_000).toISOString();
    const v = data<FleetVehicleDto>(await createVehicle(adminToken, { licenseExpiresAt: soon }));

    const employeeId = await mkEmployee();
    await request(app)
      .post('/api/v1/fleet/drivers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        employeeId,
        licenseNumber: `EXP-${vehicleCounter}`,
        licenseExpiresAt: '2026-01-01T00:00:00.000Z',
      });

    const countFor = (name: string, subjectId: string) =>
      seenEvents.filter(
        (e) => e.name === name && (e.payload as { subjectId: string }).subjectId === subjectId,
      ).length;

    await licenseExpirySweep();
    expect(countFor(FleetEvents.VehicleLicenseExpiring, v.id)).toBe(1);
    expect(countFor(FleetEvents.DriverLicenseExpired, employeeId)).toBe(1);
    await licenseExpirySweep();
    expect(countFor(FleetEvents.VehicleLicenseExpiring, v.id)).toBe(1);
    expect(countFor(FleetEvents.DriverLicenseExpired, employeeId)).toBe(1);
  });
});

describe('workshop entry/exit — exit odometer, custody, catalog parts, filters', () => {
  // `ux_kind_name_ar` is UNIQUE per (kind, Arabic name), so every catalog item this block creates
  // needs its own name — a helper that reused one would 409 on its second call.
  let catalogCounter = 0;
  const mkCatalog = async (kind: string, ar: string): Promise<string> => {
    const n = (catalogCounter += 1);
    const res = await request(app)
      .post('/api/v1/fleet/catalog-items')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ kind, name: { ar: `${ar} ${n}`, en: `${kind}-${n}` } });
    expect(res.status).toBe(201);
    return data<FleetCatalogItemDto>(res).id;
  };
  const countingWorkTypeId = async (): Promise<string> => {
    const res = await request(app)
      .get('/api/v1/fleet/catalog-items')
      .query({ kind: 'workType', pageSize: 50 })
      .set('Authorization', `Bearer ${adminToken}`);
    const item = data<FleetCatalogItemDto[]>(res).find((i) => i.name.ar === 'صيانة');
    if (item === undefined) throw new Error('workType صيانة not found');
    return item.id;
  };
  /**
   * Check-in, with a driver filled in unless the caller names one — including naming it
   * `undefined`, which is how the "a driver is required" tests omit it deliberately.
   */
  const checkIn = async (body: Record<string, unknown>) =>
    request(app)
      .post('/api/v1/fleet/maintenance')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(
        'driverInEmployeeId' in body
          ? withoutUndefined(body)
          : { ...body, driverInEmployeeId: await someDriver() },
      );
  const checkOut = async (id: string, body: Record<string, unknown>) =>
    request(app)
      .post(`/api/v1/fleet/maintenance/${id}/check-out`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send(
        'driverOutEmployeeId' in body
          ? withoutUndefined(body)
          : { ...body, driverOutEmployeeId: await someDriver() },
      );
  /**
   * The list, over the WHOLE filtered set by default.
   *
   * The endpoint pages at 25, and these tests assert "is this visit among the matches" against a
   * filter that legitimately matches other tests' visits too — `open: true` matches every open
   * visit in the suite. Reading only the first page would turn "the filter dropped it" and "it sat
   * on page 2" into the same observation. A test that names a page passes its own `pageSize` and
   * overrides this.
   */
  const listVisits = (query: Record<string, unknown>) =>
    request(app)
      .get('/api/v1/fleet/maintenance')
      .query({ pageSize: MAX_PAGE_SIZE, ...query })
      .set('Authorization', `Bearer ${adminToken}`);
  const ids = (res: request.Response): string[] =>
    data<FleetMaintenanceVisitDto[]>(res).map((v) => v.id);

  /** A closed visit on a fresh vehicle, in one call — the fixture most of these tests want. */
  const closedVisit = async (
    over: {
      odometerAtService?: number;
      exitOdometer?: number;
      inDate?: string;
      outDate?: string;
      sparePartIds?: string[];
      notes?: string;
    } = {},
  ): Promise<{ vehicle: FleetVehicleDto; visit: FleetMaintenanceVisitDto }> => {
    const vehicle = data<FleetVehicleDto>(await createVehicle(adminToken));
    const opened = await checkIn({
      vehicleId: vehicle.id,
      inDate: over.inDate ?? '2026-09-01',
      workshopId: await mkCatalog('workshop', 'ورشة الخروج'),
      workTypeId: await countingWorkTypeId(),
      odometerAtService: over.odometerAtService ?? 120_000,
      ...(over.sparePartIds === undefined ? {} : { sparePartIds: over.sparePartIds }),
      ...(over.notes === undefined ? {} : { notes: over.notes }),
    });
    expect(opened.status).toBe(201);
    const open = data<FleetMaintenanceVisitDto>(opened);
    const out = await checkOut(open.id, {
      outDate: over.outDate ?? '2026-09-03',
      exitOdometer: over.exitOdometer ?? 120_850,
      version: open.version,
    });
    expect(out.status).toBe(200);
    return { vehicle, visit: data<FleetMaintenanceVisitDto>(out) };
  };

  it('a workshop counter is optional — and refused below the last reading before the visit', async () => {
    // «مش اجبارى … انه يكتب عداد بس لو كتب ميدخلش اقل من القيمة اللى قبلها».
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const readingRes = await request(app)
      .post('/api/v1/fleet/odometer')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ vehicleId: v.id, reading: 280_500, date: '2026-08-30' });
    expect(readingRes.status).toBe(201);
    const workshopId = await mkCatalog('workshop', 'ورشة التحذير');
    const workTypeId = await countingWorkTypeId();

    // A dropped digit — below the reading of the day before — is refused, and nothing is opened.
    const low = await checkIn({
      vehicleId: v.id,
      inDate: '2026-08-31',
      workshopId,
      workTypeId,
      odometerAtService: 28_000,
    });
    expect(low.status).toBe(400);

    // A BACK-dated visit is compared with the chain as it stood THEN: no reading before it.
    // And no counter at all is a visit too.
    const opened = await checkIn({ vehicleId: v.id, inDate: '2026-08-31', workshopId, workTypeId });
    expect(opened.status).toBe(201);
    const visit = data<FleetMaintenanceVisitDto>(opened);
    expect(visit.odometerAtService).toBeNull();

    // The check-out counter follows the same rule, and may be left out as well.
    const lowExit = await request(app)
      .post(`/api/v1/fleet/maintenance/${visit.id}/check-out`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        outDate: '2026-09-01',
        exitOdometer: 28_000,
        driverOutEmployeeId: await someDriver(),
        version: visit.version,
      });
    expect(lowExit.status).toBe(400);
    const closed = await request(app)
      .post(`/api/v1/fleet/maintenance/${visit.id}/check-out`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        outDate: '2026-09-01',
        driverOutEmployeeId: await someDriver(),
        version: visit.version,
      });
    expect(closed.status).toBe(200);
    expect(data<FleetMaintenanceVisitDto>(closed).exitOdometer).toBeNull();

    // The chain is untouched by it — a workshop visit writes no odometer reading of its own.
    const logs = data<{ outReading: number }[]>(
      await request(app)
        .get('/api/v1/fleet/odometer')
        .query({ vehicleId: v.id, pageSize: 50 })
        .set('Authorization', `Bearer ${adminToken}`),
    );
    expect(logs.map((l) => l.outReading)).toEqual([280_500]);
  });

  it('stores the exit reading and refuses one below the reading it came in on', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const opened = data<FleetMaintenanceVisitDto>(
      await checkIn({
        vehicleId: v.id,
        inDate: '2026-09-01',
        workshopId: await mkCatalog('workshop', 'ورشة القراءة'),
        workTypeId: await countingWorkTypeId(),
        odometerAtService: 120_000,
      }),
    );
    // Open: there is no exit reading yet, and the field says so rather than guessing one.
    expect(opened.exitOdometer).toBeNull();

    const tooLow = await checkOut(opened.id, {
      outDate: '2026-09-03',
      exitOdometer: 119_999,
      version: opened.version,
    });
    expect(tooLow.status).toBe(400);

    // Optional since «مش اجبارى» — a check-out without it is proved in the counter test above.

    const out = await checkOut(opened.id, {
      outDate: '2026-09-03',
      exitOdometer: 120_850,
      version: opened.version,
    });
    expect(out.status).toBe(200);
    expect(data<FleetMaintenanceVisitDto>(out).exitOdometer).toBe(120_850);

    // …and it is PERSISTED, not merely echoed by the write.
    const reread = await listVisits({ vehicleId: v.id });
    expect(data<FleetMaintenanceVisitDto[]>(reread)[0]?.exitOdometer).toBe(120_850);
  });

  it('a closed visit measures the next service from the EXIT reading, not the entry one', async () => {
    // In on 120,000 and out on 120,850: the 850 the workshop drove is not distance since the
    // service, and counting it would bring the next service forward by exactly that much.
    const { vehicle } = await closedVisit({ odometerAtService: 120_000, exitOdometer: 120_850 });
    await request(app)
      .post('/api/v1/fleet/odometer')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ vehicleId: vehicle.id, reading: 124_850, date: '2026-09-20' });

    const alarms = data<{ code: string; sinceServiceKm: number | null }[]>(
      await request(app)
        .get('/api/v1/fleet/odometer/alarms')
        .set('Authorization', `Bearer ${adminToken}`),
    );
    // 124,850 − 120,850 = 4,000. From the entry reading it would have read 4,850.
    expect(alarms.find((a) => a.code === vehicle.code)?.sinceServiceKm).toBe(4000);
  });

  it('a visit closed before the exit reading existed still reads, and still baselines', async () => {
    const { vehicle, visit } = await closedVisit({
      odometerAtService: 120_000,
      exitOdometer: 120_850,
    });
    // Exactly the shape of a row written before the field existed: the KEY is absent, not null —
    // a mongoose `default` applies on write and never reached the rows already there.
    await FleetMaintenanceVisitModel.collection.updateOne(
      { _id: new Types.ObjectId(visit.id) },
      { $unset: { exitOdometer: '' } },
    );

    const reread = data<FleetMaintenanceVisitDto[]>(await listVisits({ vehicleId: vehicle.id }));
    expect(reread[0]?.exitOdometer).toBeNull();

    await request(app)
      .post('/api/v1/fleet/odometer')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ vehicleId: vehicle.id, reading: 124_850, date: '2026-09-20' });
    const alarms = data<{ code: string; sinceServiceKm: number | null }[]>(
      await request(app)
        .get('/api/v1/fleet/odometer/alarms')
        .set('Authorization', `Bearer ${adminToken}`),
    );
    // Falls back to the entry reading: 124,850 − 120,000.
    expect(alarms.find((a) => a.code === vehicle.code)?.sinceServiceKm).toBe(4850);
  });

  it('names the VISIT the baseline came from, and moves the name when a newer one closes', async () => {
    // The screens draw «أساس الإنذار» from this id. It has to be the id of the row the counter
    // and the date were actually taken from, or the mark lands on a visit whose numbers are not
    // the ones printed beside it.
    const { vehicle, visit } = await closedVisit({
      odometerAtService: 120_000,
      exitOdometer: 120_850,
    });
    await request(app)
      .post('/api/v1/fleet/odometer')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ vehicleId: vehicle.id, reading: 124_850, date: '2026-09-20' });

    const read = async () =>
      data<{ code: string; lastServiceVisitId: string | null; sinceServiceKm: number | null }[]>(
        await request(app)
          .get('/api/v1/fleet/odometer/alarms')
          .set('Authorization', `Bearer ${adminToken}`),
      ).find((a) => a.code === vehicle.code);

    expect((await read())?.lastServiceVisitId).toBe(visit.id);

    // A second counting service closes LATER — the baseline is the new one, by the same `$sort`
    // that already decided the counter and the date.
    const second = data<FleetMaintenanceVisitDto>(
      await checkIn({
        vehicleId: vehicle.id,
        inDate: '2026-09-25',
        workshopId: await mkCatalog('workshop', 'ورشة الأساس'),
        workTypeId: await countingWorkTypeId(),
        odometerAtService: 124_900,
      }),
    );
    const out = await checkOut(second.id, {
      outDate: '2026-09-27',
      exitOdometer: 124_950,
      version: second.version,
    });
    expect(out.status).toBe(200);
    await request(app)
      .post('/api/v1/fleet/odometer')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ vehicleId: vehicle.id, reading: 126_000, date: '2026-09-30' });

    const after = await read();
    expect(after?.lastServiceVisitId).toBe(second.id);
    // …and the id belongs to the very row the distance was measured from: 126,000 − 124,950.
    expect(after?.sinceServiceKm).toBe(1050);
  });

  it('two services closed on the SAME DAY pick a stable, later baseline', async () => {
    // `outDate` is stored at midnight UTC by every write path, so two counting visits closed on
    // one day sort EQUAL — and mongo's sort is not stable, so the baseline (counter, date AND
    // visit id) was whichever row came back. The same request could answer differently twice.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const workshop = await mkCatalog('workshop', 'ورشة نفس اليوم');
    const workTypeId = await countingWorkTypeId();

    const closeOn = async (odometer: number, exit: number) => {
      const opened = data<FleetMaintenanceVisitDto>(
        await checkIn({
          vehicleId: v.id,
          inDate: '2026-09-10',
          workshopId: workshop,
          workTypeId,
          odometerAtService: odometer,
        }),
      );
      const out = await checkOut(opened.id, {
        outDate: '2026-09-11',
        exitOdometer: exit,
        version: opened.version,
      });
      expect(out.status).toBe(200);
      return data<FleetMaintenanceVisitDto>(out);
    };

    // Two counting visits, both closed on 11 September. FR-4 allows this: the first is closed
    // before the second is opened, so there is never more than one open visit.
    const first = await closeOn(300_000, 300_100);
    const second = await closeOn(300_100, 300_400);
    expect(
      (
        await request(app)
          .post('/api/v1/fleet/odometer')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ vehicleId: v.id, reading: 301_000, date: '2026-09-15' })
      ).status,
    ).toBe(201);

    const readAlarm = async () =>
      data<{ code: string; lastServiceVisitId: string | null; sinceServiceKm: number | null }[]>(
        await request(app)
          .get('/api/v1/fleet/odometer/alarms')
          .set('Authorization', `Bearer ${adminToken}`),
      ).find((a) => a.code === v.code);

    // The LATER-recorded of the two same-day services is the baseline, and 600 km have been
    // driven since it — not 900, which is what the earlier one would have measured.
    const answer = await readAlarm();
    expect(answer?.lastServiceVisitId).toBe(second.id);
    expect(answer?.lastServiceVisitId).not.toBe(first.id);
    expect(answer?.sinceServiceKm).toBe(600);

    // And it is STABLE: the same question, asked again, gets the same answer.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const again = await readAlarm();
      expect(again?.lastServiceVisitId, `attempt ${attempt}`).toBe(second.id);
      expect(again?.sinceServiceKm, `attempt ${attempt}`).toBe(600);
    }
  });

  it('ARCHIVING the counting work type does not erase the fleet\u2019s baselines', async () => {
    // Only one row is seeded with `countsForAlarm`, so archiving it was a single click away from
    // turning every vehicle to `noService` at once — with every visit still in the database and
    // nothing on any screen saying why. Archiving means "no longer offered", not "never counted".
    const { vehicle } = await closedVisit({ odometerAtService: 200_000, exitOdometer: 200_500 });
    await request(app)
      .post('/api/v1/fleet/odometer')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ vehicleId: vehicle.id, reading: 201_000, date: '2026-09-20' });

    const readAlarm = async () =>
      data<{ code: string; sinceServiceKm: number | null; noAlarmReason: string | null }[]>(
        await request(app)
          .get('/api/v1/fleet/odometer/alarms')
          .set('Authorization', `Bearer ${adminToken}`),
      ).find((a) => a.code === vehicle.code);

    const before = await readAlarm();
    expect(before?.sinceServiceKm, 'measured while the type is active').toBe(500);

    // Archive the ONE counting work type.
    const workTypeId = await countingWorkTypeId();
    const current = data<FleetCatalogItemDto[]>(
      await request(app)
        .get('/api/v1/fleet/catalog-items')
        .query({ kind: 'workType', pageSize: 100 })
        .set('Authorization', `Bearer ${adminToken}`),
    ).find((item) => item.id === workTypeId);
    const archived = await request(app)
      .patch(`/api/v1/fleet/catalog-items/${workTypeId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false, version: current?.version ?? 0 });
    expect(archived.status).toBe(200);

    try {
      // The baseline is a historical fact and survives the archive.
      const after = await readAlarm();
      expect(after?.sinceServiceKm, 'still measured after archiving').toBe(500);
      expect(after?.noAlarmReason).toBeNull();

      // …and the other half of the rule: an archived type may no longer be CHOSEN for a new visit.
      const v2 = data<FleetVehicleDto>(await createVehicle(adminToken));
      const refused = await checkIn({
        vehicleId: v2.id,
        inDate: '2026-09-21',
        workshopId: await mkCatalog('workshop', 'ورشة الأرشفة'),
        workTypeId,
        odometerAtService: 1000,
      });
      expect(refused.status, 'archived types are unchoosable').toBe(400);
    } finally {
      // Restore, so the rest of the run sees the seeded state.
      const reread = data<FleetCatalogItemDto[]>(
        await request(app)
          .get('/api/v1/fleet/catalog-items')
          .query({ kind: 'workType', pageSize: 100 })
          .set('Authorization', `Bearer ${adminToken}`),
      ).find((item) => item.id === workTypeId);
      await request(app)
        .patch(`/api/v1/fleet/catalog-items/${workTypeId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ isActive: true, version: reread?.version ?? 1 });
    }
  });

  it('says WHY there is no alarm — the guard that stopped it, not a bare «none»', async () => {
    // A vehicle with a counted service and a reading taken BEFORE it: the cycle cannot be
    // measured, and the reason has to say which of the five situations this is. Without it the
    // reader sees the same word as a healthy car and has nothing to act on.
    const { vehicle } = await closedVisit({ odometerAtService: 120_000, exitOdometer: 120_850 });

    const reasonFor = async (code: string) =>
      data<{ code: string; noAlarmReason: string | null; level: string }[]>(
        await request(app)
          .get('/api/v1/fleet/odometer/alarms')
          .set('Authorization', `Bearer ${adminToken}`),
      ).find((a) => a.code === code);

    // No reading at all yet ⇒ the SECOND guard, not "no service": the service exists.
    expect((await reasonFor(vehicle.code))?.noAlarmReason).toBe('noReading');

    // A reading dated BEFORE the service (which closed on 3 September) ⇒ the stale-reading guard.
    //
    // The reading is deliberately BELOW the exit counter. It has to be: a reading dated before
    // the service that sits ABOVE it is a bracket violation — the car had already driven further
    // than it supposedly left the workshop on — and that is answered by `baselineBelowChain`,
    // which is a different situation with its own test. This one is about a car whose numbers
    // agree and whose newest reading is simply too old to describe the new cycle.
    await request(app)
      .post('/api/v1/fleet/odometer')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ vehicleId: vehicle.id, reading: 119_500, date: '2026-09-01' });
    const stale = await reasonFor(vehicle.code);
    expect(stale?.noAlarmReason).toBe('readingOlderThanService');
    expect(stale?.level).toBe('none');
  });

  it('the odometer bracket answers through BOTH doors, identically', async () => {
    // The rule is only useful to the people who type a workshop counter, and they hold
    // maintenance permissions rather than odometer ones. One handler, two `authorize(...)`.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const record = async (reading: number, date: string) =>
      request(app)
        .post('/api/v1/fleet/odometer')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ vehicleId: v.id, reading, date });
    expect((await record(100_000, '2026-09-01')).status).toBe(201);
    expect((await record(140_000, '2026-09-10')).status).toBe(201);

    const ask = async (path: string) =>
      request(app)
        .get(path)
        .query({ vehicleId: v.id, on: '2026-09-05' })
        .set('Authorization', `Bearer ${adminToken}`);

    const viaOdometer = await ask('/api/v1/fleet/odometer/bracket');
    const viaMaintenance = await ask('/api/v1/fleet/maintenance/odometer-bracket');
    expect(viaOdometer.status).toBe(200);
    expect(viaMaintenance.status).toBe(200);
    expect(data(viaMaintenance)).toEqual(data(viaOdometer));

    const bracket = data<{
      lowerBound: number | null;
      upperBound: number | null;
      lowerBoundAt: string | null;
      upperBoundAt: string | null;
    }>(viaOdometer);
    // On 5 September the chain stood at 100,000, and the next reading — 140,000 — is still ahead.
    expect(bracket.lowerBound).toBe(100_000);
    expect(bracket.upperBound).toBe(140_000);
    expect(bracket.lowerBoundAt).toContain('2026-09-01');
    expect(bracket.upperBoundAt).toContain('2026-09-10');
  });

  it('the bracket is a property of the DATE, which is what makes back-dating legitimate', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    for (const [reading, date] of [
      [100_000, '2026-09-01'],
      [400_000, '2026-10-01'],
    ] as const) {
      expect(
        (
          await request(app)
            .post('/api/v1/fleet/odometer')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ vehicleId: v.id, reading, date })
        ).status,
      ).toBe(201);
    }
    const on = async (day: string) => {
      const dto = data<{ lowerBound: number | null; upperBound: number | null }>(
        await request(app)
          .get('/api/v1/fleet/odometer/bracket')
          .query({ vehicleId: v.id, on: day })
          .set('Authorization', `Bearer ${adminToken}`),
      );
      // Only the two numbers — the dates and the echoed `on` are asserted in the test above.
      return { lowerBound: dto.lowerBound, upperBound: dto.upperBound };
    };

    // A visit closed in September is bracketed by September's chain, not by where it has since run.
    expect(await on('2026-09-15')).toEqual({ lowerBound: 100_000, upperBound: 400_000 });
    // Before the first reading there is no lower bound at all; after the last, no upper one.
    expect((await on('2026-08-01')).lowerBound).toBeNull();
    expect((await on('2026-12-01')).upperBound).toBeNull();
    // The day a reading was taken belongs to the LOWER side — the boundary check-in/out and the
    // dialogs enforce. (The alarm judges a workshop counter against the days BEFORE its own, R4:
    // the register keeps no time of day. That is a projection rule and does not move this one.)
    expect((await on('2026-09-01')).lowerBound).toBe(100_000);
  });

  it('refuses a baseline the chain had already passed, end to end', async () => {
    // The car-200 shape, driven through the real HTTP surface: every write below is accepted by
    // the rules as they stand, and none of them is changed by this PR.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const record = async (reading: number, date: string) =>
      request(app)
        .post('/api/v1/fleet/odometer')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ vehicleId: v.id, reading, date });
    expect((await record(59_800, '2026-08-20')).status).toBe(201);

    // A counter below the chain is refused at the door now («ميدخلش اقل من القيمة اللى قبلها»),
    // so the shape is the OLD BOOK's: the visit is opened and closed without one, and the
    // imported counter written straight onto it, as the go-live import wrote such rows.
    const opened = await checkIn({
      vehicleId: v.id,
      inDate: '2026-08-30',
      workshopId: await mkCatalog('workshop', 'ورشة القوس'),
      workTypeId: await countingWorkTypeId(),
    });
    expect(opened.status).toBe(201);
    const open = data<FleetMaintenanceVisitDto>(opened);
    const out = await checkOut(open.id, { outDate: '2026-08-31', version: open.version });
    expect(out.status).toBe(200);
    await FleetMaintenanceVisitModel.collection.updateOne(
      { _id: new Types.ObjectId(open.id) },
      { $set: { odometerAtService: 50_000, exitOdometer: 50_000 } },
    );

    // A reading after the service — every earlier guard passes, so the arithmetic is reached.
    expect((await record(59_850, '2026-09-05')).status).toBe(201);

    const row = data<
      { code: string; noAlarmReason: string | null; level: string; sinceServiceKm: number | null }[]
    >(
      await request(app)
        .get('/api/v1/fleet/odometer/alarms')
        .set('Authorization', `Bearer ${adminToken}`),
    ).find((a) => a.code === v.code);

    expect(row?.noAlarmReason).toBe('baselineBelowChain');
    expect(row?.level).toBe('none');
    // 9,850 km that were not driven since the service never reaches the reader.
    expect(row?.sinceServiceKm).toBeNull();
  });

  it('and still measures a cycle whose baseline DOES sit on the chain', async () => {
    // The control for the test above: same shape, one number changed so the bracket holds.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const record = async (reading: number, date: string) =>
      request(app)
        .post('/api/v1/fleet/odometer')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ vehicleId: v.id, reading, date });
    expect((await record(59_800, '2026-08-20')).status).toBe(201);

    const opened = await checkIn({
      vehicleId: v.id,
      inDate: '2026-08-30',
      workshopId: await mkCatalog('workshop', 'ورشة القوس السليم'),
      workTypeId: await countingWorkTypeId(),
      odometerAtService: 59_800,
    });
    const open = data<FleetMaintenanceVisitDto>(opened);
    expect(
      (
        await checkOut(open.id, {
          outDate: '2026-08-31',
          exitOdometer: 59_900,
          version: open.version,
        })
      ).status,
    ).toBe(200);
    expect((await record(60_400, '2026-09-05')).status).toBe(201);

    const row = data<
      { code: string; noAlarmReason: string | null; sinceServiceKm: number | null }[]
    >(
      await request(app)
        .get('/api/v1/fleet/odometer/alarms')
        .set('Authorization', `Bearer ${adminToken}`),
    ).find((a) => a.code === v.code);
    expect(row?.noAlarmReason).toBeNull();
    expect(row?.sinceServiceKm).toBe(500);
  });

  it('judges an ENTRY counter on the day the car went IN, not the day it came out', async () => {
    // Car 219, as the owner reported it: in on 25 June at 84,080, out on the 28th with no exit
    // counter, and 90,246 on the board on 11 October — «فارق» 6,166. The chain stood at 84,037 on
    // the 24th and had reached 84,189 by the 27th, so asked on the check-out day the counter read
    // as «below the chain» and the alarm refused it. Asked on the day it was taken, it is true.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const record = async (reading: number, date: string) =>
      request(app)
        .post('/api/v1/fleet/odometer')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ vehicleId: v.id, reading, date });
    expect((await record(84_037, '2026-06-24')).status).toBe(201);

    const opened = await checkIn({
      vehicleId: v.id,
      inDate: '2026-06-25',
      workshopId: await mkCatalog('workshop', 'ورشة يوم الدخول'),
      workTypeId: await countingWorkTypeId(),
      odometerAtService: 84_080,
    });
    expect(opened.status).toBe(201);
    const open = data<FleetMaintenanceVisitDto>(opened);
    // Driven between the two days — the chain moves past the entry counter before check-out.
    expect((await record(84_189, '2026-06-27')).status).toBe(201);
    expect(
      (
        await checkOut(open.id, {
          outDate: '2026-06-28',
          exitOdometer: null,
          version: open.version,
        })
      ).status,
    ).toBe(200);
    expect((await record(90_246, '2026-10-11')).status).toBe(201);

    const row = data<
      { code: string; noAlarmReason: string | null; sinceServiceKm: number | null }[]
    >(
      await request(app)
        .get('/api/v1/fleet/odometer/alarms')
        .set('Authorization', `Bearer ${adminToken}`),
    ).find((a) => a.code === v.code);
    expect(row?.noAlarmReason).toBeNull();
    expect(row?.sinceServiceKm).toBe(90_246 - 84_080);
  });

  it('refuses to report a NEGATIVE distance since the service, end to end', async () => {
    // Nothing links the workshop counter to the odometer chain — different endpoints, different
    // collections, no shared transaction and no cross-check at write time — so a visit can close
    // on a counter far above every reading the car has. The subtraction then comes out negative,
    // which is not a small distance but proof that the two numbers are not the same instrument's.
    //
    // Reached through the real HTTP surface precisely because it is reachable there: every write
    // below is accepted by the rules as they stand, and none of them is changed by this PR.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const record = async (reading: number, date: string) =>
      request(app)
        .post('/api/v1/fleet/odometer')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ vehicleId: v.id, reading, date });

    expect((await record(90_000, '2026-09-01')).status).toBe(201);

    // A counter with an extra digit, accepted: check-out only requires exit >= entry.
    const opened = await checkIn({
      vehicleId: v.id,
      inDate: '2026-09-02',
      workshopId: await mkCatalog('workshop', 'ورشة العداد الأعلى'),
      workTypeId: await countingWorkTypeId(),
      odometerAtService: 900_000,
    });
    expect(opened.status).toBe(201);
    const open = data<FleetMaintenanceVisitDto>(opened);
    const out = await checkOut(open.id, {
      outDate: '2026-09-03',
      exitOdometer: 900_500,
      version: open.version,
    });
    expect(out.status, 'the visit is still recorded, not refused').toBe(200);

    // A reading AFTER the service — every earlier guard passes, so the arithmetic is reached.
    expect((await record(90_100, '2026-09-05')).status).toBe(201);

    const row = data<
      {
        code: string;
        noAlarmReason: string | null;
        level: string;
        sinceServiceKm: number | null;
        remainingKm: number | null;
      }[]
    >(
      await request(app)
        .get('/api/v1/fleet/odometer/alarms')
        .set('Authorization', `Bearer ${adminToken}`),
    ).find((a) => a.code === v.code);

    expect(row?.noAlarmReason).toBe('baselineAboveReading');
    expect(row?.level).toBe('none');
    // The figures are absent, not negative: −810,400 used to travel the wire as a measured answer.
    expect(row?.sinceServiceKm).toBeNull();
    expect(row?.remainingKm).toBeNull();
  });

  it('names no visit when nothing has counted yet', async () => {
    // A car whose only workshop history does not count for the alarm has no baseline at all —
    // and must not borrow the id of a visit that did not set one.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const opened = data<FleetMaintenanceVisitDto>(
      await checkIn({
        vehicleId: v.id,
        inDate: '2026-09-01',
        workshopId: await mkCatalog('workshop', 'ورشة غير محسوبة'),
        workTypeId: await mkCatalog('workType', 'غسيل'),
        odometerAtService: 120_000,
      }),
    );
    const out = await checkOut(opened.id, {
      outDate: '2026-09-02',
      exitOdometer: 120_100,
      version: opened.version,
    });
    expect(out.status).toBe(200);
    await request(app)
      .post('/api/v1/fleet/odometer')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ vehicleId: v.id, reading: 124_000, date: '2026-09-20' });

    const row = data<
      { code: string; lastServiceVisitId: string | null; lastServiceAt: string | null }[]
    >(
      await request(app)
        .get('/api/v1/fleet/odometer/alarms')
        .set('Authorization', `Bearer ${adminToken}`),
    ).find((a) => a.code === v.code);
    expect(row?.lastServiceVisitId).toBeNull();
    expect(row?.lastServiceAt).toBeNull();
  });

  it('an OPEN visit is never a baseline — the alarm waits for the car to come out', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const opened = await checkIn({
      vehicleId: v.id,
      inDate: '2026-09-01',
      workshopId: await mkCatalog('workshop', 'ورشة المفتوحة'),
      workTypeId: await countingWorkTypeId(),
      odometerAtService: 120_000,
    });
    expect(opened.status).toBe(201);
    await request(app)
      .post('/api/v1/fleet/odometer')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ vehicleId: v.id, reading: 124_000, date: '2026-09-20' });

    const alarms = data<
      {
        code: string;
        sinceServiceKm: number | null;
        level: string;
        lastServiceVisitId: string | null;
      }[]
    >(
      await request(app)
        .get('/api/v1/fleet/odometer/alarms')
        .set('Authorization', `Bearer ${adminToken}`),
    );
    // A car still in the workshop has not been serviced yet — there is no baseline to count from,
    // and inventing one from the arrival reading would start the next cycle early. Unchanged by
    // the exit reading landing on the row: the projection only ever reads CLOSED visits.
    const row = alarms.find((a) => a.code === v.code);
    expect(row?.sinceServiceKm).toBeNull();
    expect(row?.level).toBe('none');
    // …and it names no visit either: the mark on the maintenance screen follows the same rule the
    // numbers do, so a car still inside the workshop shows nothing marked as its baseline.
    expect(row?.lastServiceVisitId).toBeNull();
  });

  it('reads a visit written before the driver fields existed without breaking', async () => {
    // Exactly the shape of a legacy row: the KEYS are absent, not null — a mongoose `default`
    // applies on write and never reached the documents already in the collection.
    const { vehicle, visit } = await closedVisit();
    await FleetMaintenanceVisitModel.collection.updateOne(
      { _id: new Types.ObjectId(visit.id) },
      { $unset: { driverInEmployeeId: '', driverOutEmployeeId: '' } },
    );
    const reread = data<FleetMaintenanceVisitDto[]>(await listVisits({ vehicleId: vehicle.id }));
    expect(reread[0]?.driverInEmployeeId).toBeNull();
    expect(reread[0]?.driverOutEmployeeId).toBeNull();
    // …and the row is still listed, not dropped by the read.
    expect(reread).toHaveLength(1);
  });

  it('reopening a visit takes the exit reading back with it', async () => {
    const { visit } = await closedVisit();
    const reopened = await request(app)
      .post(`/api/v1/fleet/maintenance/${visit.id}/reopen`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: visit.version });
    expect(reopened.status).toBe(200);
    const dto = data<FleetMaintenanceVisitDto>(reopened);
    expect(dto.outDate).toBeNull();
    expect(dto.exitOdometer).toBeNull();
  });

  it('reopening the baseline visit takes the baseline back with it', async () => {
    // Reopening is how a premature check-out is undone. The car is back in the workshop, so its
    // last service has un-happened: the projection must forget the cycle rather than keep
    // measuring from a service that is no longer finished.
    const { vehicle, visit } = await closedVisit({
      odometerAtService: 120_000,
      exitOdometer: 120_850,
    });
    await request(app)
      .post('/api/v1/fleet/odometer')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ vehicleId: vehicle.id, reading: 124_850, date: '2026-09-20' });

    const read = async () =>
      data<
        {
          code: string;
          lastServiceVisitId: string | null;
          sinceServiceKm: number | null;
          level: string;
        }[]
      >(
        await request(app)
          .get('/api/v1/fleet/odometer/alarms')
          .set('Authorization', `Bearer ${adminToken}`),
      ).find((a) => a.code === vehicle.code);

    expect((await read())?.lastServiceVisitId).toBe(visit.id);

    const reopened = await request(app)
      .post(`/api/v1/fleet/maintenance/${visit.id}/reopen`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: visit.version });
    expect(reopened.status).toBe(200);

    const after = await read();
    expect(after?.lastServiceVisitId).toBeNull();
    expect(after?.sinceServiceKm).toBeNull();
    expect(after?.level).toBe('none');
  });

  it('records the custody from the LOGIN, and admits it is nobody when the login is not staff', async () => {
    // The seeded administrator is a platform account with no employee behind it — the seam
    // answers null, and the field says null rather than inventing somebody.
    const anonymous = await closedVisit();
    expect(anonymous.visit.takenInByEmployeeId).toBeNull();
    expect(anonymous.visit.takenOutByEmployeeId).toBeNull();

    // Now the same login IS an employee. Nothing about the request changes — no employee field is
    // sent — and both custody facts are recorded from the account that made the call.
    //
    // Direct registration provisions each employee its OWN login, so this repoints the seam at the
    // account the request is actually made with. The original back-reference is captured and put
    // back afterwards — nulling it would leave a real employee detached from its real login for
    // every test that follows.
    const employeeId = await mkEmployee({ fullNameAr: 'أمين العهدة' });
    const before = await EmployeeModel.findById(employeeId).lean<{ userId: unknown }>().exec();
    const originalUserId = before?.userId ?? null;
    await EmployeeModel.updateOne(
      { _id: new Types.ObjectId(employeeId) },
      { $set: { userId: new Types.ObjectId(adminUserId) } },
    );
    try {
      const { visit } = await closedVisit();
      expect(visit.takenInByEmployeeId).toBe(employeeId);
      expect(visit.takenOutByEmployeeId).toBe(employeeId);
    } finally {
      await EmployeeModel.updateOne(
        { _id: new Types.ObjectId(employeeId) },
        { $set: { userId: originalUserId } },
      );
    }
  });

  it('spare parts are catalog references, and an unknown one is refused', async () => {
    const partA = await mkCatalog('sparePart', 'فلتر زيت');
    const partB = await mkCatalog('sparePart', 'طقم فرامل');
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const body = {
      vehicleId: v.id,
      inDate: '2026-09-01',
      workshopId: await mkCatalog('workshop', 'ورشة القطع'),
      workTypeId: await countingWorkTypeId(),
      odometerAtService: 10_000,
    };

    const refused = await checkIn({ ...body, sparePartIds: [String(new Types.ObjectId())] });
    expect(refused.status).toBe(400);

    const accepted = await checkIn({ ...body, sparePartIds: [partA, partB] });
    expect(accepted.status).toBe(201);
    expect(data<FleetMaintenanceVisitDto>(accepted).sparePartIds).toEqual([partA, partB]);
    // The legacy free-text field is untouched by a catalog write — nothing migrated, nothing lost.
    expect(data<FleetMaintenanceVisitDto>(accepted).spareParts).toEqual([]);
  });

  it('still accepts the DEPRECATED free text, and never turns it into a catalog id', async () => {
    // A caller written before the catalog existed is not refused. Its words are stored verbatim in
    // the legacy field: matching them to a catalog item by name is the silent, lossy conversion
    // this whole change exists to avoid.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const res = await checkIn({
      vehicleId: v.id,
      inDate: '2026-09-01',
      workshopId: await mkCatalog('workshop', 'ورشة النص القديم'),
      workTypeId: await countingWorkTypeId(),
      odometerAtService: 10_000,
      spareParts: ['فلتر زيت', 'قطعة لا يعرفها الكتالوج'],
    });
    expect(res.status).toBe(201);
    const dto = data<FleetMaintenanceVisitDto>(res);
    expect(dto.spareParts).toEqual(['فلتر زيت', 'قطعة لا يعرفها الكتالوج']);
    expect(dto.sparePartIds, 'no string was silently resolved to an id').toEqual([]);
  });

  it('filters server-side on every axis the screen offers', async () => {
    const part = await mkCatalog('sparePart', 'مساحات');
    const workshopId = await mkCatalog('workshop', 'ورشة الفلاتر');
    const workTypeId = await countingWorkTypeId();
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const opened = data<FleetMaintenanceVisitDto>(
      await checkIn({
        vehicleId: v.id,
        inDate: '2026-10-05',
        workshopId,
        workTypeId,
        odometerAtService: 55_000,
        sparePartIds: [part],
        notes: 'تغيير المساحات',
      }),
    );
    // The vehicle CODE is a server fact on the row now, not a client join against one page.
    expect(opened.vehicleCode).toBe(v.code);

    const matches = async (query: Record<string, unknown>): Promise<boolean> =>
      ids(await listVisits(query)).includes(opened.id);

    expect(await matches({ vehicleCodes: v.code })).toBe(true);
    expect(await matches({ vehicleCodes: `${v.code}-nope` })).toBe(false);
    expect(await matches({ workshopIds: workshopId })).toBe(true);
    expect(await matches({ workshopIds: String(new Types.ObjectId()) })).toBe(false);
    expect(await matches({ workTypeIds: workTypeId })).toBe(true);
    expect(await matches({ sparePartIds: part })).toBe(true);
    expect(await matches({ sparePartIds: String(new Types.ObjectId()) })).toBe(false);
    expect(await matches({ notes: 'المساحات' })).toBe(true);
    expect(await matches({ notes: 'الفرامل' })).toBe(false);
    expect(await matches({ odometerFrom: 55_000, odometerTo: 55_000 })).toBe(true);
    expect(await matches({ odometerFrom: 55_001 })).toBe(false);
    // The single-day case: `to` covers the whole of the day it names, whatever time is stamped.
    expect(await matches({ from: '2026-10-05', to: '2026-10-05' })).toBe(true);
    expect(await matches({ from: '2026-10-06' })).toBe(false);
    // Still in the workshop — so it is in the open list and out of the closed one, and it has no
    // check-out date to fall inside an out-date window.
    expect(await matches({ open: true })).toBe(true);
    expect(await matches({ open: false })).toBe(false);
    expect(await matches({ outFrom: '2026-01-01', outTo: '2027-01-01' })).toBe(false);

    const out = await checkOut(opened.id, {
      outDate: '2026-10-09',
      exitOdometer: 55_400,
      version: opened.version,
    });
    expect(out.status).toBe(200);
    expect(await matches({ open: false })).toBe(true);
    expect(await matches({ open: true })).toBe(false);
    expect(await matches({ outFrom: '2026-10-09', outTo: '2026-10-09' })).toBe(true);
    expect(await matches({ outFrom: '2026-10-10' })).toBe(false);
  });

  it('stores the driver at each end, and filters on EITHER of them', async () => {
    const driverIn = await mkEmployee({ fullNameAr: 'سائق الدخول' });
    const driverOut = await mkEmployee({ fullNameAr: 'سائق الخروج' });
    const other = await mkEmployee({ fullNameAr: 'سائق آخر' });
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));

    const opened = data<FleetMaintenanceVisitDto>(
      await checkIn({
        vehicleId: v.id,
        inDate: '2026-10-12',
        workshopId: await mkCatalog('workshop', 'ورشة السائق'),
        workTypeId: await countingWorkTypeId(),
        odometerAtService: 70_000,
        driverInEmployeeId: driverIn,
      }),
    );
    // Stored on the visit, not derived from a roster that can be re-planned afterwards.
    expect(opened.driverInEmployeeId).toBe(driverIn);
    expect(opened.driverOutEmployeeId, 'nobody has driven it away yet').toBeNull();
    expect(ids(await listVisits({ driverEmployeeIds: driverIn }))).toContain(opened.id);
    expect(ids(await listVisits({ driverEmployeeIds: driverOut }))).not.toContain(opened.id);

    const out = await checkOut(opened.id, {
      outDate: '2026-10-14',
      exitOdometer: 70_400,
      driverOutEmployeeId: driverOut,
      version: opened.version,
    });
    expect(out.status).toBe(200);
    expect(data<FleetMaintenanceVisitDto>(out).driverOutEmployeeId).toBe(driverOut);
    // The one who drove it in is untouched by the check-out.
    expect(data<FleetMaintenanceVisitDto>(out).driverInEmployeeId).toBe(driverIn);

    // EITHER end matches now.
    expect(ids(await listVisits({ driverEmployeeIds: driverIn }))).toContain(opened.id);
    expect(ids(await listVisits({ driverEmployeeIds: driverOut }))).toContain(opened.id);
    expect(ids(await listVisits({ driverEmployeeIds: other }))).not.toContain(opened.id);
  });

  it('records the parts at CHECK-OUT, and leaves the check-in list alone when it says nothing', async () => {
    // «قطع الغيار دى بتكون لما باجى اخرجه من الورشه برضو» — a workshop finds out what a car needs
    // while it has it, so the list belongs to the door the car leaves by as well as the one it
    // arrives by. ABSENT and EMPTY are different answers and both have to be expressible.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const filter = await mkCatalog('sparePart', 'فلتر خروج');
    const brakes = await mkCatalog('sparePart', 'فرامل خروج');
    const open = async () =>
      data<FleetMaintenanceVisitDto>(
        await checkIn({
          vehicleId: v.id,
          inDate: '2026-10-18',
          workshopId: await mkCatalog('workshop', 'ورشة القطع'),
          workTypeId: await countingWorkTypeId(),
          odometerAtService: 90_000,
          sparePartIds: [filter],
        }),
      );

    // 1. Naming parts on the way out REPLACES the list.
    const first = await open();
    const out = data<FleetMaintenanceVisitDto>(
      await checkOut(first.id, {
        outDate: '2026-10-19',
        exitOdometer: 90_000,
        driverOutEmployeeId: await someDriver(),
        sparePartIds: [filter, brakes],
        version: first.version,
      }),
    );
    expect([...out.sparePartIds].sort()).toEqual([filter, brakes].sort());

    // 2. Saying NOTHING leaves what the check-in recorded — the case that must not erase a list.
    const second = data<FleetMaintenanceVisitDto>(
      await checkIn({
        vehicleId: v.id,
        inDate: '2026-10-20',
        workshopId: await mkCatalog('workshop', 'ورشة القطع'),
        workTypeId: await countingWorkTypeId(),
        odometerAtService: 90_100,
        sparePartIds: [filter],
      }),
    );
    const quiet = data<FleetMaintenanceVisitDto>(
      await checkOut(second.id, {
        outDate: '2026-10-21',
        exitOdometer: 90_200,
        driverOutEmployeeId: await someDriver(),
        version: second.version,
      }),
    );
    expect(quiet.sparePartIds, 'absent means «leave it», never «clear it»').toEqual([filter]);
  });

  it('refuses a spare part id at CHECK-OUT that it would have refused at check-in', async () => {
    // One catalog, one rule. A second door that skipped the check would store an id the first
    // door would never have accepted.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const visit = data<FleetMaintenanceVisitDto>(
      await checkIn({
        vehicleId: v.id,
        inDate: '2026-10-22',
        workshopId: await mkCatalog('workshop', 'ورشة الرفض'),
        workTypeId: await countingWorkTypeId(),
        odometerAtService: 95_000,
      }),
    );
    const bogus = await checkOut(visit.id, {
      outDate: '2026-10-23',
      exitOdometer: 95_100,
      driverOutEmployeeId: await someDriver(),
      sparePartIds: [await mkCatalog('workshop', 'مش قطعة غيار')],
      version: visit.version,
    });
    expect(bogus.status).toBe(400);
  });

  it('opens a visit with NO entry driver, and still refuses a check-out with no driver', async () => {
    // «سائق الدخول ميكونش اجبارى يكون اختيارى». The car is in the workshop whether or not anyone
    // can say who drove it there, and a visit nobody can open is a visit nobody records. The
    // check-OUT driver stays required: that write also sets the alarm's baseline.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const body = {
      vehicleId: v.id,
      inDate: '2026-10-18',
      workshopId: await mkCatalog('workshop', 'ورشة الإلزام'),
      workTypeId: await countingWorkTypeId(),
      odometerAtService: 80_000,
    };
    const opened = data<FleetMaintenanceVisitDto>(
      await checkIn({ ...body, driverInEmployeeId: undefined }),
    );
    expect(
      opened.driverInEmployeeId,
      'absent means absent — never the roster’s planned driver',
    ).toBeNull();

    const noExitDriver = await checkOut(opened.id, {
      outDate: '2026-10-19',
      exitOdometer: 80_100,
      driverOutEmployeeId: undefined,
      version: opened.version,
    });
    expect(noExitDriver.status).toBe(400);

    // …and the visit is still open: a refused check-out changes nothing.
    const reread = data<FleetMaintenanceVisitDto[]>(await listVisits({ vehicleId: v.id }));
    expect(reread[0]?.outDate).toBeNull();
    expect(reread[0]?.driverOutEmployeeId).toBeNull();
  });

  it('refuses a driver id that is not an employee, at every end that takes one', async () => {
    // Existence only — the directory seam answers "is this an employee", and nothing here asks
    // whether they hold a driver profile. A workshop visit records who brought the car in.
    const ghost = String(new Types.ObjectId());
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const body = {
      vehicleId: v.id,
      inDate: '2026-10-22',
      workshopId: await mkCatalog('workshop', 'ورشة التحقق'),
      workTypeId: await countingWorkTypeId(),
      odometerAtService: 90_000,
    };

    const badIn = await checkIn({ ...body, driverInEmployeeId: ghost });
    expect(badIn.status).toBe(400);

    const opened = data<FleetMaintenanceVisitDto>(await checkIn(body));

    // …the same check on the correction path.
    const badEdit = await request(app)
      .patch(`/api/v1/fleet/maintenance/${opened.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ driverInEmployeeId: ghost, version: opened.version });
    expect(badEdit.status).toBe(400);

    // …and on the way out.
    const badOut = await checkOut(opened.id, {
      outDate: '2026-10-23',
      exitOdometer: 90_100,
      driverOutEmployeeId: ghost,
      version: opened.version,
    });
    expect(badOut.status).toBe(400);

    // Nothing was written by any of the three refusals.
    const reread = data<FleetMaintenanceVisitDto[]>(await listVisits({ vehicleId: v.id }));
    expect(reread[0]?.outDate).toBeNull();
    expect(reread[0]?.driverInEmployeeId).toBe(await someDriver());
  });

  it('accepts a real employee as the corrected check-in driver', async () => {
    const replacement = await mkEmployee({ fullNameAr: 'سائق بديل' });
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const opened = data<FleetMaintenanceVisitDto>(
      await checkIn({
        vehicleId: v.id,
        inDate: '2026-10-24',
        workshopId: await mkCatalog('workshop', 'ورشة التصحيح'),
        workTypeId: await countingWorkTypeId(),
        odometerAtService: 91_000,
      }),
    );
    const edited = await request(app)
      .patch(`/api/v1/fleet/maintenance/${opened.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ driverInEmployeeId: replacement, version: opened.version });
    expect(edited.status).toBe(200);
    expect(data<FleetMaintenanceVisitDto>(edited).driverInEmployeeId).toBe(replacement);
  });

  it('a closed visit cannot be edited into leaving before it arrived (FR-4)', async () => {
    // The design states `outDate ≥ inDate` (FR-4) and check-out enforced it — once, when it sets
    // `outDate`. `outDate` is deliberately not editable, so the pair looked settled; `inDate` IS
    // editable, and nothing re-checked the pair. `outDate` is also the alarm's `baselineDate`, so
    // the impossible row does not stay in its own column.
    const { visit } = await closedVisit({ inDate: '2026-09-01', outDate: '2026-09-03' });

    const refused = await request(app)
      .patch(`/api/v1/fleet/maintenance/${visit.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ inDate: '2026-09-10', version: visit.version });
    expect(refused.status, 'a validation error, not a conflict').toBe(400);
    expect(JSON.stringify(refused.body)).toContain('inDate');

    // A refused edit writes nothing.
    const after = data<FleetMaintenanceVisitDto[]>(
      await listVisits({ vehicleId: visit.vehicleId }),
    );
    expect(after[0]?.inDate).toContain('2026-09-01');
    expect(after[0]?.outDate).toContain('2026-09-03');
  });

  it('but the boundary is inclusive — in and out on the SAME day is ordinary work', async () => {
    // `outDate ≥ inDate`, not `>`. A car in and out the same day is the commonest visit there is,
    // and refusing it would break real work in order to catch a typo.
    const { visit } = await closedVisit({ inDate: '2026-09-01', outDate: '2026-09-03' });
    const sameDay = await request(app)
      .patch(`/api/v1/fleet/maintenance/${visit.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ inDate: '2026-09-03', version: visit.version });
    expect(sameDay.status).toBe(200);
    expect(data<FleetMaintenanceVisitDto>(sameDay).inDate).toContain('2026-09-03');
  });

  it('an earlier inDate is still accepted, and an OPEN visit is unconstrained', async () => {
    const { visit } = await closedVisit({ inDate: '2026-09-01', outDate: '2026-09-03' });
    const earlier = await request(app)
      .patch(`/api/v1/fleet/maintenance/${visit.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ inDate: '2026-08-28', version: visit.version });
    expect(earlier.status).toBe(200);

    // No `outDate` yet means no pair to order — the guard must not invent a bound the design
    // does not place, or a routine correction on an open visit would start being refused.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const opened = data<FleetMaintenanceVisitDto>(
      await checkIn({
        vehicleId: v.id,
        inDate: '2026-09-01',
        workshopId: await mkCatalog('workshop', 'ورشة المفتوحة'),
        workTypeId: await countingWorkTypeId(),
        odometerAtService: 92_000,
      }),
    );
    const far = await request(app)
      .patch(`/api/v1/fleet/maintenance/${opened.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ inDate: '2027-01-01', version: opened.version });
    expect(far.status).toBe(200);
  });

  it('and an edit that never mentions inDate is untouched by the rule', async () => {
    // The check reads `before.inDate` when the request omits it. Reading `undefined` instead
    // would refuse every unrelated edit on a closed visit — the loudest possible regression.
    const { visit } = await closedVisit({ inDate: '2026-09-01', outDate: '2026-09-03' });
    const noted = await request(app)
      .patch(`/api/v1/fleet/maintenance/${visit.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ notes: 'تعديل لا يمس التواريخ', version: visit.version });
    expect(noted.status).toBe(200);
    expect(data<FleetMaintenanceVisitDto>(noted).notes).toBe('تعديل لا يمس التواريخ');
  });

  it('the edit takes the EXIT counter of a closed visit, held to the day it was read on (C4)', async () => {
    // The edit dialog offers the optional exit counter on a closed visit now; the endpoint already
    // took it. Below the entry counter, or below the last reading on the check-out day, is refused.
    const { vehicle, visit } = await closedVisit({
      inDate: '2026-09-01',
      outDate: '2026-09-03',
      odometerAtService: 120_000,
      exitOdometer: 120_850,
    });
    const send = (body: Record<string, unknown>) =>
      request(app)
        .patch(`/api/v1/fleet/maintenance/${visit.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send(body);

    expect((await send({ exitOdometer: 119_000, version: visit.version })).status).toBe(400);
    expect(
      (
        await request(app)
          .post('/api/v1/fleet/odometer')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ vehicleId: vehicle.id, reading: 120_500, date: '2026-09-02' })
      ).status,
    ).toBe(201);
    expect((await send({ exitOdometer: 120_400, version: visit.version })).status).toBe(400);

    const fixed = await send({ exitOdometer: 120_600, version: visit.version });
    expect(fixed.status).toBe(200);
    expect(data<FleetMaintenanceVisitDto>(fixed).exitOdometer).toBe(120_600);
    // «Optional»: emptied, it is cleared rather than refused.
    const cleared = await send({
      exitOdometer: null,
      version: data<FleetMaintenanceVisitDto>(fixed).version,
    });
    expect(cleared.status).toBe(200);
    expect(data<FleetMaintenanceVisitDto>(cleared).exitOdometer).toBeNull();
  });

  it('a visit kept from the old book for a car the registry lacks takes a counter edit', async () => {
    // It is on no chain, so there is nothing to hold the counter against — and the check used to
    // look the chain up by `String(null)`, which is no id at all, and answered with a 500.
    const { visit } = await closedVisit({ inDate: '2026-09-01', outDate: '2026-09-03' });
    await FleetMaintenanceVisitModel.collection.updateOne(
      { _id: new Types.ObjectId(visit.id) },
      { $set: { vehicleId: null, vehicleCode: 'كوستر الدفتر' } },
    );
    const res = await request(app)
      .patch(`/api/v1/fleet/maintenance/${visit.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ odometerAtService: 1_000, exitOdometer: 1_200, version: visit.version });
    expect(res.status).toBe(200);
    expect(data<FleetMaintenanceVisitDto>(res)).toMatchObject({
      odometerAtService: 1_000,
      exitOdometer: 1_200,
    });
  });

  it('reopening a visit takes the exit DRIVER back with the rest of the exit', async () => {
    const { visit } = await closedVisit();
    expect(visit.driverOutEmployeeId, 'a closed visit has one').not.toBeNull();
    const reopened = await request(app)
      .post(`/api/v1/fleet/maintenance/${visit.id}/reopen`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: visit.version });
    expect(reopened.status).toBe(200);
    const dto = data<FleetMaintenanceVisitDto>(reopened);
    expect(dto.driverOutEmployeeId).toBeNull();
    // The check-in driver survives — reopening undoes the exit, not the arrival.
    expect(dto.driverInEmployeeId).not.toBeNull();
  });

  it('refuses to re-crew a car that is already in the workshop (FR-5 is unchanged)', async () => {
    // The rule this slice must not bend: once a visit is open over a date, the roster will not
    // assign that vehicle for it. The maintenance screen no longer reads the roster at all, so
    // this is pinned precisely because nothing else here would notice if it were relaxed.
    const driver = await mkEmployee({ fullNameAr: 'سائق مرفوض' });
    await mkDriverProfile(driver);
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    // Today (UTC, the roster's own day), not a fixed date: the roster refuses a day already past
    // with PAST_DATE, so the fixed date this test was written with turned it red the day after.
    const inDate = new Date().toISOString().slice(0, 10);
    const opened = await checkIn({
      vehicleId: v.id,
      inDate,
      workshopId: await mkCatalog('workshop', 'ورشة الرفض'),
      workTypeId: await countingWorkTypeId(),
      odometerAtService: 71_000,
    });
    expect(opened.status).toBe(201);

    const refused = await request(app)
      .post('/api/v1/fleet/roster')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ date: inDate, rows: [{ vehicleId: v.id, driver1EmployeeId: driver }] });
    expect(refused.status).toBe(409);
  });

  it('pagination and sorting survive the filters', async () => {
    const workshopId = await mkCatalog('workshop', 'ورشة الصفحات');
    const workTypeId = await countingWorkTypeId();
    const dates = ['2026-11-01', '2026-11-02', '2026-11-03'];
    for (const inDate of dates) {
      const v = data<FleetVehicleDto>(await createVehicle(adminToken));
      const res = await checkIn({
        vehicleId: v.id,
        inDate,
        workshopId,
        workTypeId,
        odometerAtService: 1000,
      });
      expect(res.status).toBe(201);
    }

    const first = await listVisits({
      workshopIds: workshopId,
      pageSize: 2,
      sortBy: 'inDate',
      sortDir: 'asc',
    });
    const meta = (first.body as { meta: PageMeta }).meta;
    // The total describes the FILTERED set, and it is the server's count — never a page length.
    expect(meta.totalItems).toBe(3);
    expect(meta.totalPages).toBe(2);
    expect(data<FleetMaintenanceVisitDto[]>(first)).toHaveLength(2);
    expect(data<FleetMaintenanceVisitDto[]>(first)[0]?.inDate.slice(0, 10)).toBe('2026-11-01');

    const second = await listVisits({
      workshopIds: workshopId,
      pageSize: 2,
      page: 2,
      sortBy: 'inDate',
      sortDir: 'asc',
    });
    expect(data<FleetMaintenanceVisitDto[]>(second)).toHaveLength(1);
    expect(data<FleetMaintenanceVisitDto[]>(second)[0]?.inDate.slice(0, 10)).toBe('2026-11-03');
  });
});

/**
 * A day this far ahead of TODAY (the UTC day — the roster's own floor).
 *
 * Relative, never a literal: the plan endpoint refuses a date in the past (`PAST_DATE`), so a
 * hardcoded future date is a test with an expiry — `operations.spec.ts` had three and they took
 * the suite down when they went stale, and the roster block's own literals did the same on
 * 2026-11-02, when «2026-11-01» became yesterday. Every roster day the roster block and the
 * fixed-crew block below plan or read is one of these: `futureDay(61 + days after 2026-11-01)`,
 * the same order, gaps and shared days as the literals they replaced, and clear of the 40–60
 * offsets the inheritance tests use. Top level, because both blocks need it.
 */
const futureDay = (days: number): string => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

describe('daily duty roster (§4.5, FR-5/6/7 — FL-5)', () => {
  interface BoardDto {
    changedCount?: number;
    rows: {
      vehicleId: string;
      inMaintenance: boolean;
      /** Does a duty document exist for the pair — i.e. is this row stored or projected? */
      planned: boolean;
      missionTypeId: string | null;
      driver1EmployeeId: string | null;
      driver2EmployeeId: string | null;
    }[];
    availableDrivers: { employeeId: string; assignedVehicleId: string | null }[];
    unavailableDrivers: { employeeId: string; reason: string }[];
  }

  const missionTypeIdSeeded = async (): Promise<string> => {
    const res = await request(app)
      .get('/api/v1/fleet/catalog-items')
      .query({ kind: 'missionType', pageSize: 50 })
      .set('Authorization', `Bearer ${adminToken}`);
    const item = data<FleetCatalogItemDto[]>(res).find((i) => i.name.ar === 'نقل أموال (يومي)');
    if (item === undefined) throw new Error('seeded mission type not found');
    return item.id;
  };
  /** A mission type created for one test, so two tests cannot fight over the same catalog row. */
  const missionTypeId = async (nameAr: string): Promise<string> => {
    const res = await request(app)
      .post('/api/v1/fleet/catalog-items')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ kind: 'missionType', name: { ar: nameAr, en: nameAr } });
    return data<FleetCatalogItemDto>(res).id;
  };
  /**
   * The DUTY DOCUMENT itself, read straight from the collection.
   *
   * Asserted against the database rather than the board, because the board would answer from the
   * standing crew even when nothing was stored — which is precisely the failure these tests
   * exist to catch. `operations/crew-board` iterates these documents, so their existence IS the
   * thing that decides whether the operation reached Operations.
   */
  const dutyDoc = async (
    vehicleId: string,
    date: string,
  ): Promise<{ missionTypeId: unknown } | null> =>
    (await mongoose.connection.collection('fleet_duty_assignments').findOne({
      vehicleId: new mongoose.Types.ObjectId(vehicleId),
      date: new Date(`${date}T00:00:00.000Z`),
    })) as { missionTypeId: unknown } | null;
  const mkDriver = async (): Promise<string> => {
    const employeeId = await mkEmployee();
    await mkDriverProfile(employeeId);
    return employeeId;
  };
  const savePlan = (date: string, rows: unknown[]) =>
    request(app)
      .post('/api/v1/fleet/roster')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ date, rows });
  const getBoard = (date: string) =>
    request(app)
      .get('/api/v1/fleet/roster')
      .query({ date })
      .set('Authorization', `Bearer ${adminToken}`);

  const changedFor = (vehicleId: string): number =>
    seenEvents.filter(
      (e) =>
        e.name === FleetEvents.AssignmentChanged &&
        (e.payload as { vehicleId: string }).vehicleId === vehicleId,
    ).length;

  it('pools EVERY driver on the registry, recorded or not — and can plan one of them', async () => {
    // «لا يوجد سائقون متاحون في هذا التاريخ» on a screen whose sibling listed ten drivers. The pool
    // was `fleet_driver_profiles`; the registry is the ORG CHART, and a driver nobody has enrolled
    // in Fleet yet is still a driver the dispatcher can put on a car today.
    const unenrolled = await mkEmployee({ fullNameAr: 'سائق بلا ملف مركبات' });
    const date = futureDay(81);

    const board = data<BoardDto & { availableDrivers: { employeeId: string }[] }>(
      await getBoard(date),
    );
    expect(
      board.availableDrivers.map((d) => d.employeeId),
      'on the board with nothing recorded about them',
    ).toContain(unenrolled);

    // And OFFERED means SAVEABLE — a pool that hands out a name the save then refuses is worse
    // than the empty one it replaced.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const saved = await savePlan(date, [
      { vehicleId: v.id, driver1EmployeeId: unenrolled, driver2EmployeeId: null },
    ]);
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(dayRow(data<BoardDto>(await getBoard(date)), v.id)?.driver1EmployeeId).toBe(unenrolled);
  });

  it('the board’s batched verdicts agree with the seam, driver for driver', async () => {
    // The board asks about every driver in the fleet, so it resolves availability in ONE batched
    // pass instead of calling the seam once per driver — four serial round trips each, which is a
    // cost that grew the moment the pool became the whole registry.
    //
    // A second implementation of a rule is a second place for it to be wrong, so this pins the two
    // together: same drivers, same day, same verdict and same reason, whichever way it is asked.
    const date = futureDay(85);
    const day = new Date(`${date}T00:00:00.000Z`);

    const free = await mkEmployee({ fullNameAr: 'سائق متاح' });
    const unenrolled = await mkEmployee({ fullNameAr: 'سائق غير مسجل' });
    const onTamam = await mkEmployee({ fullNameAr: 'سائق فى تمام' });
    const switchedOff = await mkEmployee({ fullNameAr: 'سائق موقوف' });
    await mkDriverProfile(free);
    const off = await mkDriverProfile(switchedOff);
    await request(app)
      .patch(`/api/v1/fleet/drivers/${off.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false, version: off.version });
    await request(app)
      .post('/api/v1/fleet/availability')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ employeeId: onTamam, from: date, to: date, reason: 'مأمورية' });

    const board = data<
      BoardDto & {
        availableDrivers: { employeeId: string }[];
        unavailableDrivers: { employeeId: string; reason: string }[];
      }
    >(await getBoard(date));
    const fromBoard = new Map<string, { available: boolean; reason: string | null }>();
    for (const d of board.availableDrivers) {
      fromBoard.set(d.employeeId, { available: true, reason: null });
    }
    for (const d of board.unavailableDrivers) {
      fromBoard.set(d.employeeId, { available: false, reason: d.reason });
    }

    for (const employeeId of [free, unenrolled, onTamam, switchedOff]) {
      const seam = await driverAvailabilityOn(employeeId, day);
      expect(fromBoard.get(employeeId), `the board placed ${employeeId}`).toEqual({
        available: seam.available,
        reason: seam.reason,
      });
    }

    // And the verdicts are the ones the rules actually call for — an equivalence test alone would
    // pass if BOTH sides were wrong in the same way.
    expect(fromBoard.get(free)).toEqual({ available: true, reason: null });
    expect(fromBoard.get(unenrolled), 'nothing recorded is not a verdict').toEqual({
      available: true,
      reason: null,
    });
    expect(fromBoard.get(onTamam)).toEqual({ available: false, reason: 'fleetUnavailability' });
    expect(fromBoard.get(switchedOff)).toEqual({ available: false, reason: 'profileInactive' });
  });

  it('pools by the SEAT — the clerk beside the driver is left out, the driver is not', async () => {
    // The pool widened to the registry, NOT to the payroll. Two people made the same way, in the
    // same branch, the same minute — one in a driving seat and one in an office seat — and the
    // board must contain exactly one of them.
    //
    // Both halves are load-bearing. `not.toContain(clerk)` alone would pass against the old
    // profile-based pool too (the clerk has no profile either, so the old code excluded them for
    // an unrelated reason) AND against a pool that had broken entirely and returned nothing;
    // pairing it with the driver is what makes the assertion about the SEAT.
    const clerk = await mkOfficeEmployee('موظف مكتب بجوار سائق');
    const driver = await mkEmployee({ fullNameAr: 'سائق بجوار موظف مكتب' });
    const board = data<
      BoardDto & {
        availableDrivers: { employeeId: string }[];
        unavailableDrivers: { employeeId: string }[];
      }
    >(await getBoard(futureDay(82)));
    const pooled = [
      ...board.availableDrivers.map((d) => d.employeeId),
      ...board.unavailableDrivers.map((d) => d.employeeId),
    ];
    expect(pooled, 'the driving seat is pooled').toContain(driver);
    expect(pooled, 'the office seat is not — in neither column').not.toContain(clerk);
  });

  it('refuses to PLAN somebody who holds no driving seat', async () => {
    // The save's own seat check, which the board's batched pass does not exercise: `plan()` asks
    // the single-driver seam with the seat set it read for the payload. Without this, making that
    // check conditional would leave the whole suite green while the roster accepted a clerk.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const clerk = await mkOfficeEmployee('موظف مكتب لا يُخطط');
    const refused = await savePlan(futureDay(83), [
      { vehicleId: v.id, driver1EmployeeId: clerk, driver2EmployeeId: null },
    ]);
    expect(refused.status, 'an office seat cannot be put on a car').toBe(409);
    expect(JSON.stringify(refused.body)).toContain('notADriver');
  });

  it('plans a day (upsert per vehicle+date), publishes both events, and a re-save is a no-op', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const driver = await mkDriver();
    const missionTypeId = await missionTypeIdSeeded();
    const date = futureDay(61);

    const save = await savePlan(date, [
      { vehicleId: v.id, missionTypeId, driver1EmployeeId: driver },
    ]);
    expect(save.status).toBe(200);
    const board = data<BoardDto>(save);
    expect(board.changedCount).toBe(1);
    expect(board.rows.find((r) => r.vehicleId === v.id)).toMatchObject({
      missionTypeId,
      driver1EmployeeId: driver,
      inMaintenance: false,
    });
    expect(board.availableDrivers.find((d) => d.employeeId === driver)?.assignedVehicleId).toBe(
      v.id,
    );
    expect(changedFor(v.id)).toBe(1);
    expect(
      seenEvents.some(
        (e) =>
          e.name === FleetEvents.RosterPlanned &&
          (e.payload as { changedCount: number }).changedCount === 1,
      ),
    ).toBe(true);

    // Same payload again: nothing changed, nothing written, nothing emitted per-row.
    const again = await savePlan(date, [
      { vehicleId: v.id, missionTypeId, driver1EmployeeId: driver },
    ]);
    expect(data<BoardDto>(again).changedCount).toBe(0);
    expect(changedFor(v.id)).toBe(1);
  });

  it('FR-7 — one vehicle per driver per date; a move must carry the releasing row too', async () => {
    const vA = data<FleetVehicleDto>(await createVehicle(adminToken));
    const vB = data<FleetVehicleDto>(await createVehicle(adminToken));
    const driver = await mkDriver();
    const date = futureDay(62);

    expect((await savePlan(date, [{ vehicleId: vA.id, driver1EmployeeId: driver }])).status).toBe(
      200,
    );
    // Taking the driver on B while A still holds them is refused…
    const steal = await savePlan(date, [{ vehicleId: vB.id, driver1EmployeeId: driver }]);
    expect(steal.status).toBe(409);
    // …but the drag shape — both rows in one save — moves them atomically.
    const move = await savePlan(date, [
      { vehicleId: vA.id },
      { vehicleId: vB.id, driver1EmployeeId: driver },
    ]);
    expect(move.status).toBe(200);
    const rows = data<BoardDto>(move).rows;
    expect(rows.find((r) => r.vehicleId === vA.id)?.driver1EmployeeId).toBeNull();
    expect(rows.find((r) => r.vehicleId === vB.id)?.driver1EmployeeId).toBe(driver);
  });

  it('FR-5 — an in-workshop vehicle is flagged and unassignable; clearing it stays allowed', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const driver = await mkDriver();
    const date = futureDay(63);

    const workshop = await request(app)
      .post('/api/v1/fleet/catalog-items')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ kind: 'workshop', name: { ar: `ورشة التعيين`, en: `Roster shop` } });
    const workTypes = await request(app)
      .get('/api/v1/fleet/catalog-items')
      .query({ kind: 'workType', pageSize: 50 })
      .set('Authorization', `Bearer ${adminToken}`);
    const checkIn = await request(app)
      .post('/api/v1/fleet/maintenance')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        vehicleId: v.id,
        inDate: '2026-10-30',
        workshopId: data<FleetCatalogItemDto>(workshop).id,
        workTypeId: data<FleetCatalogItemDto[]>(workTypes).find((i) => i.name.ar === 'صيانة')?.id,
        odometerAtService: 50_000,
        driverInEmployeeId: await someDriver(),
      });
    expect(checkIn.status).toBe(201);

    const assign = await savePlan(date, [{ vehicleId: v.id, driver1EmployeeId: driver }]);
    expect(assign.status).toBe(409);

    const board = data<BoardDto>(await getBoard(date));
    expect(board.rows.find((r) => r.vehicleId === v.id)?.inMaintenance).toBe(true);

    // A row with nothing to assign is a clear, not an assignment — FR-5 does not block it.
    const clear = await savePlan(date, [{ vehicleId: v.id }]);
    expect(clear.status).toBe(200);
    expect(data<BoardDto>(clear).changedCount).toBe(0);
  });

  it('FR-6 — the availability seam is the only authority, and the pool names the reason', async () => {
    const driver = await mkDriver();
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const date = futureDay(64);

    await request(app)
      .post('/api/v1/fleet/availability')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ employeeId: driver, from: date, to: date, reason: 'مأمورية' });

    const refused = await savePlan(date, [{ vehicleId: v.id, driver1EmployeeId: driver }]);
    expect(refused.status).toBe(409);

    const board = data<BoardDto>(await getBoard(date));
    expect(board.unavailableDrivers.find((d) => d.employeeId === driver)?.reason).toBe(
      'fleetUnavailability',
    );
    expect(board.availableDrivers.some((d) => d.employeeId === driver)).toBe(false);
  });

  it('schema guards — the same person in both slots, or a vehicle twice, never reach the service', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const driver = await mkDriver();
    const twoSlots = await savePlan(futureDay(65), [
      { vehicleId: v.id, driver1EmployeeId: driver, driver2EmployeeId: driver },
    ]);
    expect(twoSlots.status).toBe(400);
    const twice = await savePlan(futureDay(65), [{ vehicleId: v.id }, { vehicleId: v.id }]);
    expect(twice.status).toBe(400);
  });

  // ── id SPELLING: one vehicle, however it is written ──────────────────────
  //
  // Every key the service builds from a document is `String(doc.field)`, which mongo renders
  // lowercase, while the payload's ids arrive as the caller typed them. An uppercase-hex id is
  // the SAME id to the database and a DIFFERENT string to a Map or a Set — so the existing-row
  // lookup, the FR-5 workshop guard and the FR-7 occupancy check all answer as though the row
  // were not there. These run against a real database, at the endpoint, in both spellings.

  it('SPELLING — an UPPERCASE vehicleId edits the existing row, it does not add a second', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const [d1, d2] = [await mkDriver(), await mkDriver()];
    const date = futureDay(80);
    expect((await savePlan(date, [{ vehicleId: v.id, driver1EmployeeId: d1 }])).status).toBe(200);

    // The same car, spelled the other way.
    const again = await savePlan(date, [{ vehicleId: v.id.toUpperCase(), driver1EmployeeId: d2 }]);
    expect(again.status, 'an ordinary edit, not a conflict').toBe(200);
    expect(data<BoardDto>(again).changedCount).toBe(1);

    const board = data<BoardDto>(await getBoard(date));
    expect(board.rows.filter((r) => r.vehicleId === v.id)).toHaveLength(1);
    expect(board.rows.find((r) => r.vehicleId === v.id)?.driver1EmployeeId).toBe(d2);
    // The driver it replaced is free again — the row was edited, not duplicated beside.
    expect(board.availableDrivers.find((d) => d.employeeId === d1)?.assignedVehicleId).toBeNull();
  });

  it('SPELLING — FR-5 still refuses an in-workshop vehicle written in UPPERCASE', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const driver = await mkDriver();
    const date = futureDay(81);
    const workshop = await request(app)
      .post('/api/v1/fleet/catalog-items')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ kind: 'workshop', name: { ar: `ورشة الهجاء`, en: `Spelling shop` } });
    const workTypes = await request(app)
      .get('/api/v1/fleet/catalog-items')
      .query({ kind: 'workType', pageSize: 50 })
      .set('Authorization', `Bearer ${adminToken}`);
    const checkIn = await request(app)
      .post('/api/v1/fleet/maintenance')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        vehicleId: v.id,
        inDate: date,
        workshopId: data<FleetCatalogItemDto>(workshop).id,
        workTypeId: data<FleetCatalogItemDto[]>(workTypes).find((i) => i.name.ar === 'صيانة')?.id,
        odometerAtService: 1000,
        driverInEmployeeId: await someDriver(),
      });
    expect(checkIn.status).toBe(201);

    // The workshop set is built from documents, so it holds the canonical spelling only.
    const refused = await savePlan(date, [
      { vehicleId: v.id.toUpperCase(), driver1EmployeeId: driver },
    ]);
    expect(refused.status, 'FR-5 must not be bypassed by a spelling').toBe(409);
    expect(
      data<BoardDto>(await getBoard(date)).rows.find((r) => r.vehicleId === v.id)
        ?.driver1EmployeeId,
    ).toBeNull();
  });

  it('SPELLING — FR-7 still catches a driver another vehicle holds, written in UPPERCASE', async () => {
    const [a, b] = [
      data<FleetVehicleDto>(await createVehicle(adminToken)),
      data<FleetVehicleDto>(await createVehicle(adminToken)),
    ];
    const driver = await mkDriver();
    const date = futureDay(82);
    expect((await savePlan(date, [{ vehicleId: a.id, driver1EmployeeId: driver }])).status).toBe(
      200,
    );

    // Only the receiving row, and the driver spelled the other way — the occupancy check reads
    // the holder's slot as `String(doc.driver1EmployeeId)`, so it must still match.
    const refused = await savePlan(date, [
      { vehicleId: b.id, driver1EmployeeId: driver.toUpperCase() },
    ]);
    expect(refused.status, 'one driver, one vehicle per date').toBe(409);

    const board = data<BoardDto>(await getBoard(date));
    expect(board.rows.find((r) => r.vehicleId === a.id)?.driver1EmployeeId).toBe(driver);
    expect(board.rows.find((r) => r.vehicleId === b.id)?.driver1EmployeeId).toBeNull();
  });

  it('SPELLING — a MOVE with both sides in UPPERCASE still moves, and releases', async () => {
    const [a, b] = [
      data<FleetVehicleDto>(await createVehicle(adminToken)),
      data<FleetVehicleDto>(await createVehicle(adminToken)),
    ];
    const driver = await mkDriver();
    const date = futureDay(83);
    expect((await savePlan(date, [{ vehicleId: a.id, driver1EmployeeId: driver }])).status).toBe(
      200,
    );

    const moved = await savePlan(date, [
      { vehicleId: a.id.toUpperCase(), driver1EmployeeId: null },
      { vehicleId: b.id.toUpperCase(), driver1EmployeeId: driver.toUpperCase() },
    ]);
    expect(moved.status, 'both sides travelled, so the move is legal').toBe(200);

    const board = data<BoardDto>(await getBoard(date));
    expect(board.rows.find((r) => r.vehicleId === a.id)?.driver1EmployeeId).toBeNull();
    expect(board.rows.find((r) => r.vehicleId === b.id)?.driver1EmployeeId).toBe(driver);
    expect(board.availableDrivers.find((d) => d.employeeId === driver)?.assignedVehicleId).toBe(
      b.id,
    );
  });

  it('SPELLING — ordinary lowercase planning is completely unchanged', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const driver = await mkDriver();
    const date = futureDay(84);
    const first = await savePlan(date, [{ vehicleId: v.id, driver1EmployeeId: driver }]);
    expect(first.status).toBe(200);
    expect(data<BoardDto>(first).changedCount).toBe(1);
    // A re-save of the same facts is still a no-op.
    expect(
      data<BoardDto>(await savePlan(date, [{ vehicleId: v.id, driver1EmployeeId: driver }]))
        .changedCount,
    ).toBe(0);
    expect(
      data<BoardDto>(await getBoard(date)).rows.find((r) => r.vehicleId === v.id)
        ?.driver1EmployeeId,
    ).toBe(driver);
  });

  it('SPELLING — the fix writes nothing outside fleet_duty_assignments', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const driver = await mkDriver();
    const date = futureDay(85);
    const counts = async () => ({
      drivers: await mongoose.connection.collection('fleet_driver_profiles').countDocuments({}),
      vehicles: await mongoose.connection.collection('fleet_vehicles').countDocuments({}),
      fixed: await mongoose.connection.collection('fleet_fixed_crews').countDocuments({}),
      visits: await mongoose.connection.collection('fleet_maintenance_visits').countDocuments({}),
    });
    const before = await counts();
    const driverDocBefore = await mongoose.connection
      .collection('fleet_driver_profiles')
      .findOne({ employeeId: new Types.ObjectId(driver) });

    expect(
      (await savePlan(date, [{ vehicleId: v.id.toUpperCase(), driver1EmployeeId: driver }])).status,
    ).toBe(200);

    expect(await counts(), 'no other collection gained or lost a document').toEqual(before);
    expect(
      await mongoose.connection
        .collection('fleet_driver_profiles')
        .findOne({ employeeId: new Types.ObjectId(driver) }),
      'and the driver profile is byte-identical',
    ).toEqual(driverDocBefore);
  });

  it('SPELLING — the SERVICE settles the spelling too, for a caller that skips the schema', async () => {
    // The schema normalizes at the HTTP boundary, so an endpoint test can never reach the
    // service with an uppercase id. Another service could. This calls `plan` directly.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const [d1, d2] = [await mkDriver(), await mkDriver()];
    const date = new Date(`${futureDay(86)}T00:00:00.000Z`);
    // The selector the HTTP path hands an admin, spelled out rather than cast: `scopeSelector`
    // builds this from the request context, and an `organization` grant makes `scopeFilter`
    // return `{}` — no narrowing — which is the condition this test means to reproduce.
    //
    // It is TYPED, not `as unknown as`. A cast here previously let a `{ branchIds: null }` shape
    // past the compiler; at runtime it had neither `scope` nor `userId`, so the repository fell
    // through to its `own` branch, built `new Types.ObjectId(undefined)` — a fresh random id —
    // and the vehicle lookup 404'd. The type is what stops that reaching CI again.
    const scope: ScopeSelector = {
      scope: 'organization',
      userId: adminUserId,
      branchId: null,
      departmentId: null,
      sectionId: null,
    };

    await fleetRosterService.plan(
      { date, rows: [{ vehicleId: v.id, driver1EmployeeId: d1 }] },
      adminUserId,
      scope,
    );
    // Same car, spelled the other way, straight at the service.
    const again = await fleetRosterService.plan(
      { date, rows: [{ vehicleId: v.id.toUpperCase(), driver1EmployeeId: d2 }] },
      adminUserId,
      scope,
    );
    expect(again.changedCount, 'an edit of the existing row').toBe(1);

    const rows = await mongoose.connection
      .collection('fleet_duty_assignments')
      .find({ vehicleId: new Types.ObjectId(v.id), isDeleted: false })
      .toArray();
    expect(rows, 'ONE row for the vehicle-day, not two').toHaveLength(1);
    expect(String(rows[0]?.driver1EmployeeId)).toBe(d2);
  });

  it('planning is its own grant — the branch operator can neither view nor plan', async () => {
    expect(
      (
        await request(app)
          .get('/api/v1/fleet/roster')
          .query({ date: futureDay(66) })
          .set('Authorization', `Bearer ${branchAToken}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .post('/api/v1/fleet/roster')
          .set('Authorization', `Bearer ${branchAToken}`)
          .send({ date: futureDay(66), rows: [{ vehicleId: '64b1f0cccccccccccccccc99' }] })
      ).status,
    ).toBe(403);
  });

  // ── the daily board's TWO sources of truth ───────────────────────────────
  //
  // A day is either PLANNED (a `fleet_duty_assignment` exists for the pair) or UNPLANNED (none
  // does). Planned days are the stored document, verbatim. Unplanned days start from the standing
  // crew, §2.7b. Which one speaks is decided by the DOCUMENT'S EXISTENCE, never by whether its
  // drivers happen to be null — that difference is what lets a dispatcher clear a crew for one
  // day and have it stay cleared.

  const saveFixedCrew = (rows: unknown[]) =>
    request(app)
      .post('/api/v1/fleet/fixed-roster')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ rows });
  const fixedBoard = () =>
    request(app).get('/api/v1/fleet/fixed-roster').set('Authorization', `Bearer ${adminToken}`);
  const dayRow = (board: BoardDto, vehicleId: string) =>
    board.rows.find((r) => r.vehicleId === vehicleId);
  const putInWorkshop = async (vehicleId: string, inDate: string): Promise<void> => {
    const workshop = await request(app)
      .post('/api/v1/fleet/catalog-items')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ kind: 'workshop', name: { ar: `ورشة ${inDate}`, en: `Shop ${inDate}` } });
    const workTypes = await request(app)
      .get('/api/v1/fleet/catalog-items')
      .query({ kind: 'workType', pageSize: 50 })
      .set('Authorization', `Bearer ${adminToken}`);
    const res = await request(app)
      .post('/api/v1/fleet/maintenance')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        vehicleId,
        inDate,
        workshopId: data<FleetCatalogItemDto>(workshop).id,
        workTypeId: data<FleetCatalogItemDto[]>(workTypes).find((i) => i.name.ar === 'صيانة')?.id,
        odometerAtService: 1000,
        driverInEmployeeId: await someDriver(),
      });
    expect(res.status, 'the vehicle is in the workshop').toBe(201);
  };

  it('the standing board pools the whole registry, and saves one nobody has enrolled', async () => {
    // Same defect as the daily board, same fix: the STANDING crew's pool was
    // `fleet_driver_profiles` too, so «الطقم الثابت» offered nobody in a house that had recorded
    // nobody. It asks no date, so nothing narrows it — every driving seat is offered.
    const unenrolled = await mkEmployee({ fullNameAr: 'سائق ثابت بلا ملف' });
    const board = data<{ drivers: { employeeId: string }[] }>(await fixedBoard());
    expect(board.drivers.map((d) => d.employeeId)).toContain(unenrolled);

    // And the save agrees with the offer — it used to demand an active profile, which is exactly
    // the thing the pool no longer requires.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const saved = await saveFixedCrew([
      { vehicleId: v.id, driver1EmployeeId: unenrolled, driver2EmployeeId: null },
    ]);
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    const after = data<BoardDto>(await fixedBoard());
    expect(after.rows.find((r) => r.vehicleId === v.id)?.driver1EmployeeId).toBe(unenrolled);
  });

  it('the standing board still refuses somebody who holds no driving seat', async () => {
    const clerk = await mkOfficeEmployee();
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const refused = await saveFixedCrew([
      { vehicleId: v.id, driver1EmployeeId: clerk, driver2EmployeeId: null },
    ]);
    expect(refused.status, 'widened to the registry, not to the payroll').toBe(400);
  });

  it('A — an UNPLANNED day starts from the standing crew', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const [a, b] = [await mkDriver(), await mkDriver()];
    const missionTypeId = await missionTypeIdSeeded();
    expect(
      (
        await saveFixedCrew([
          { vehicleId: v.id, missionTypeId, driver1EmployeeId: a, driver2EmployeeId: b },
        ])
      ).status,
    ).toBe(200);

    const row = dayRow(data<BoardDto>(await getBoard(futureDay(91))), v.id);
    expect(row?.driver1EmployeeId, 'the standing crew is where the day starts').toBe(a);
    expect(row?.driver2EmployeeId).toBe(b);
    expect(row?.missionTypeId, 'and its mission comes with it').toBe(missionTypeId);
    // …and the pool says so, rather than offering somebody already visibly seated.
    const board = data<BoardDto>(await getBoard(futureDay(91)));
    expect(board.availableDrivers.find((d) => d.employeeId === a)?.assignedVehicleId).toBe(v.id);
  });

  it('B — a PLANNED day that was deliberately emptied STAYS empty', async () => {
    // The trap this rule exists for: if the overlay keyed off "drivers are null" instead of "no
    // document", clearing a crew for one day would be impossible — every reload would put the
    // standing crew back, silently undoing the dispatcher.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const [a, b] = [await mkDriver(), await mkDriver()];
    await saveFixedCrew([{ vehicleId: v.id, driver1EmployeeId: a, driver2EmployeeId: b }]);
    const date = futureDay(92);

    // Plan the day with somebody, then clear it — that leaves a document with null drivers.
    expect((await savePlan(date, [{ vehicleId: v.id, driver1EmployeeId: a }])).status).toBe(200);
    expect(
      (
        await savePlan(date, [
          { vehicleId: v.id, driver1EmployeeId: null, driver2EmployeeId: null },
        ])
      ).status,
    ).toBe(200);

    const row = dayRow(data<BoardDto>(await getBoard(date)), v.id);
    expect(row?.driver1EmployeeId, 'cleared means cleared').toBeNull();
    expect(row?.driver2EmployeeId, 'the standing crew is NOT resurrected').toBeNull();
  });

  it('C — a PLANNED day keeps its own crew; the standing one does not substitute', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const [a, b, c] = [await mkDriver(), await mkDriver(), await mkDriver()];
    await saveFixedCrew([{ vehicleId: v.id, driver1EmployeeId: a, driver2EmployeeId: b }]);
    const date = futureDay(93);
    expect((await savePlan(date, [{ vehicleId: v.id, driver1EmployeeId: c }])).status).toBe(200);

    const row = dayRow(data<BoardDto>(await getBoard(date)), v.id);
    expect(row?.driver1EmployeeId, 'the day says C').toBe(c);
    expect(row?.driver2EmployeeId, 'and B is not quietly added beside them').toBeNull();
  });

  it('D — an UNPLANNED day drops the standing crew of a vehicle in the workshop', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const [a, b] = [await mkDriver(), await mkDriver()];
    await saveFixedCrew([{ vehicleId: v.id, driver1EmployeeId: a, driver2EmployeeId: b }]);
    const date = futureDay(94);
    await putInWorkshop(v.id, date);

    const board = data<BoardDto>(await getBoard(date));
    const row = dayRow(board, v.id);
    expect(row, 'the vehicle is still ON the board — visible, not hidden').toBeDefined();
    expect(row?.inMaintenance, 'and it reads as unassignable').toBe(true);
    expect(row?.driver1EmployeeId, 'nobody is on duty on a car in the workshop').toBeNull();
    expect(row?.driver2EmployeeId).toBeNull();
    // The crew is free that day, not stranded on a car that cannot move.
    expect(board.availableDrivers.find((d) => d.employeeId === a)?.assignedVehicleId).toBeNull();
    // …and the server still refuses to WRITE them onto it (FR-5, unchanged).
    expect((await savePlan(date, [{ vehicleId: v.id, driver1EmployeeId: a }])).status).toBe(409);
  });

  // ── the inheritance contract, stated as the sequence a dispatcher performs ──
  //
  // An unsaved day is a PROJECTION of the standing crew as it is right now; a saved day is a
  // FACT, and stops listening. Both halves matter, and the second is the one that is easy to
  // lose: a day that kept re-reading the fixed board would silently rewrite a plan somebody
  // already committed to.
  //
  // The existing model expresses this with nothing added: a `fleet_duty_assignments` document
  // keyed (vehicle, date) IS the override, and its existence IS `planned`.

  it('CONTRACT — an unsaved day follows Fixed; a saved day stops, and other days do not', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const [a, b, c] = [await mkDriver(), await mkDriver(), await mkDriver()];
    const day1 = futureDay(40);
    const day2 = futureDay(41);

    // 1–2. Fixed = A → the unsaved day shows A.
    expect((await saveFixedCrew([{ vehicleId: v.id, driver1EmployeeId: a }])).status).toBe(200);
    const first = dayRow(data<BoardDto>(await getBoard(day1)), v.id);
    expect(first?.driver1EmployeeId, 'day 1 inherits A').toBe(a);
    expect(first?.planned, 'and nothing is stored for it yet').toBe(false);

    // 3–4. Fixed becomes B → the STILL-unsaved day follows it.
    expect((await saveFixedCrew([{ vehicleId: v.id, driver1EmployeeId: b }])).status).toBe(200);
    expect(
      dayRow(data<BoardDto>(await getBoard(day1)), v.id)?.driver1EmployeeId,
      'an unsaved day tracks the CURRENT standing crew, not the one it first showed',
    ).toBe(b);

    // 5. Save day 1 — as the board does: the inherited row is materialised as it stands.
    expect((await savePlan(day1, [{ vehicleId: v.id, driver1EmployeeId: b }])).status).toBe(200);
    const saved = dayRow(data<BoardDto>(await getBoard(day1)), v.id);
    expect(saved?.planned, 'the day is now a stored fact').toBe(true);
    expect(saved?.driver1EmployeeId).toBe(b);

    // 6–7. Fixed becomes C → day 1 does NOT move. This is the whole point.
    expect((await saveFixedCrew([{ vehicleId: v.id, driver1EmployeeId: c }])).status).toBe(200);
    expect(
      dayRow(data<BoardDto>(await getBoard(day1)), v.id)?.driver1EmployeeId,
      'a saved day is independent of every later change to the standing crew',
    ).toBe(b);

    // 8. …while a day nobody saved still follows the latest Fixed.
    const other = dayRow(data<BoardDto>(await getBoard(day2)), v.id);
    expect(other?.driver1EmployeeId, 'day 2 inherits the CURRENT fixed crew').toBe(c);
    expect(other?.planned, 'and remains unstored').toBe(false);

    // …and reading day 2 did not plan it, nor disturb day 1.
    expect(dayRow(data<BoardDto>(await getBoard(day2)), v.id)?.planned).toBe(false);
    expect(dayRow(data<BoardDto>(await getBoard(day1)), v.id)?.driver1EmployeeId).toBe(b);
  });

  it('CONTRACT — saving one day writes NOTHING for any other date', async () => {
    // No cross-date leakage, asserted at the collection rather than through the board.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const [a, b] = [await mkDriver(), await mkDriver()];
    const day1 = futureDay(50);
    const day2 = futureDay(51);
    expect((await saveFixedCrew([{ vehicleId: v.id, driver1EmployeeId: a }])).status).toBe(200);
    expect((await savePlan(day1, [{ vehicleId: v.id, driver1EmployeeId: b }])).status).toBe(200);

    const stored = await mongoose.connection
      .collection('fleet_duty_assignments')
      .find({ vehicleId: new Types.ObjectId(v.id), isDeleted: false })
      .toArray();
    expect(stored, 'exactly one duty row — for the day that was saved').toHaveLength(1);
    expect((stored[0]?.date as Date).toISOString().slice(0, 10)).toBe(day1);
    expect(dayRow(data<BoardDto>(await getBoard(day2)), v.id)?.planned).toBe(false);
  });

  it('CONTRACT — merely READING an unsaved day never creates an override', async () => {
    // What a browser refresh does: GET the board, repeatedly. A read that planned the day would
    // freeze it against a Fixed Roster the dispatcher had not finished editing.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const a = await mkDriver();
    const day = futureDay(60);
    expect((await saveFixedCrew([{ vehicleId: v.id, driver1EmployeeId: a }])).status).toBe(200);

    for (let i = 0; i < 3; i += 1) {
      expect(dayRow(data<BoardDto>(await getBoard(day)), v.id)?.planned).toBe(false);
    }
    const stored = await mongoose.connection
      .collection('fleet_duty_assignments')
      .countDocuments({ vehicleId: new Types.ObjectId(v.id), isDeleted: false });
    expect(stored, 'three reads, no writes').toBe(0);
  });

  it('E — none of that touches the standing configuration', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const [a, b] = [await mkDriver(), await mkDriver()];
    const missionTypeId = await missionTypeIdSeeded();
    await saveFixedCrew([
      { vehicleId: v.id, missionTypeId, driver1EmployeeId: a, driver2EmployeeId: b },
    ]);
    const before = await mongoose.connection
      .collection('fleet_fixed_crews')
      .findOne({ vehicleId: new Types.ObjectId(v.id) });

    // Read a day, plan a day, put the car in the workshop, read the day again.
    await getBoard(futureDay(95));
    await savePlan(futureDay(95), [{ vehicleId: v.id, driver1EmployeeId: a }]);
    await putInWorkshop(v.id, futureDay(96));
    await getBoard(futureDay(96));

    expect(
      await mongoose.connection
        .collection('fleet_fixed_crews')
        .findOne({ vehicleId: new Types.ObjectId(v.id) }),
      'the standing crew row is byte-identical after all of it',
    ).toEqual(before);
    const fixed = data<{ rows: { vehicleId: string; driver1EmployeeId: string | null }[] }>(
      await fixedBoard(),
    ).rows.find((r) => r.vehicleId === v.id);
    expect(fixed?.driver1EmployeeId, 'and the fixed board still reads the same').toBe(a);
  });

  // ── a roster is a PLAN: the past is not plannable ────────────────────────

  const shift = (days: number): string => {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  };

  it('refuses to plan a date in the PAST, and accepts today and after', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const driver = await mkDriver();
    const row = [{ vehicleId: v.id, driver1EmployeeId: driver }];

    expect((await savePlan(shift(-1), row)).status, 'yesterday').toBe(400);
    expect((await savePlan(shift(-30), row)).status, 'last month').toBe(400);
    // The boundary: today is the floor, not the ceiling — the current day's plan is the one
    // operations is living in, and it is edited all morning.
    expect((await savePlan(shift(0), row)).status, 'today').toBe(200);
    expect((await savePlan(shift(1), row)).status, 'tomorrow').toBe(200);
    expect((await savePlan(shift(45), row)).status, 'well into the future').toBe(200);
  });

  it('names the past-date refusal so a client can act on it', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const res = await savePlan(shift(-2), [{ vehicleId: v.id }]);
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain('PAST_DATE');
  });

  // ── التشغيله reaches Operations whether or not it was touched ────────────
  //
  // `operations/crew-board` builds its day by iterating `fleet_duty_assignments`. A vehicle whose
  // operation was only ever PROJECTED from the standing crew has no such document, so it is not
  // on that board at all and its operation never arrives. `planned` is what lets the roster
  // screen tell the two apart and offer to materialise the projection.

  it('FLOW — a derived row says it is NOT planned; a stored one says it is', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const mission = await missionTypeId('تشغيلة يومية');
    await saveFixedCrew([{ vehicleId: v.id, missionTypeId: mission }]);
    const date = shift(9);

    const derived = dayRow(data<BoardDto>(await getBoard(date)), v.id);
    expect(derived?.planned, 'nothing is stored for this vehicle on this date').toBe(false);
    expect(derived?.missionTypeId, 'but the standing operation is projected onto it').toBe(mission);

    expect((await savePlan(date, [{ vehicleId: v.id, missionTypeId: mission }])).status).toBe(200);
    const stored = dayRow(data<BoardDto>(await getBoard(date)), v.id);
    expect(stored?.planned, 'now it is a real day').toBe(true);
    expect(stored?.missionTypeId).toBe(mission);
  });

  it('FLOW CASE 1 — an operation inherited and NOT changed is still written to the day', async () => {
    // The defect: saving only what the dispatcher edited meant an unchanged operation never
    // became a duty row, so Operations never saw the vehicle.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const mission = await missionTypeId('تشغيلة موروثة');
    await saveFixedCrew([{ vehicleId: v.id, missionTypeId: mission }]);
    const date = shift(10);

    // The board projects it; the client sends it back verbatim, which is what «حفظ» now does.
    const projected = dayRow(data<BoardDto>(await getBoard(date)), v.id);
    expect(
      (await savePlan(date, [{ vehicleId: v.id, missionTypeId: projected?.missionTypeId ?? null }]))
        .status,
    ).toBe(200);

    const duty = await dutyDoc(v.id, date);
    expect(duty, 'a duty row now exists for the pair').not.toBeNull();
    expect(String(duty?.missionTypeId), 'carrying the INHERITED operation').toBe(mission);
  });

  it('FLOW CASE 2 — an operation the dispatcher CHANGED is written as the new value', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const [standing, chosen] = [
      await missionTypeId('تشغيلة قياسية'),
      await missionTypeId('تشغيلة بديلة'),
    ];
    await saveFixedCrew([{ vehicleId: v.id, missionTypeId: standing }]);
    const date = shift(11);

    expect((await savePlan(date, [{ vehicleId: v.id, missionTypeId: chosen }])).status).toBe(200);

    const duty = await dutyDoc(v.id, date);
    expect(String(duty?.missionTypeId), 'the new value, not the standing one').toBe(chosen);
    expect(dayRow(data<BoardDto>(await getBoard(date)), v.id)?.missionTypeId).toBe(chosen);
    // …and the standing configuration is untouched by either case.
    const fixed = data<{ rows: { vehicleId: string; missionTypeId: string | null }[] }>(
      await fixedBoard(),
    ).rows.find((r) => r.vehicleId === v.id);
    expect(fixed?.missionTypeId, 'the fixed roster still says what it always said').toBe(standing);
  });

  // ── a second driver needs a first, on the DAY ────────────────────────────

  it('DRIVER ORDER — refuses a second driver with no first', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const d2 = await mkDriver();
    const res = await savePlan(shift(12), [{ vehicleId: v.id, driver2EmployeeId: d2 }]);
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain('driver2EmployeeId');
  });

  it('DRIVER ORDER — refuses it with driver 1 spelled as an explicit null', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const d2 = await mkDriver();
    expect(
      (
        await savePlan(shift(13), [
          { vehicleId: v.id, driver1EmployeeId: null, driver2EmployeeId: d2 },
        ])
      ).status,
    ).toBe(400);
  });

  it('DRIVER ORDER — accepts driver 1 alone', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const d1 = await mkDriver();
    expect((await savePlan(shift(14), [{ vehicleId: v.id, driver1EmployeeId: d1 }])).status).toBe(
      200,
    );
  });

  it('DRIVER ORDER — accepts driver 1 AND driver 2', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const [d1, d2] = [await mkDriver(), await mkDriver()];
    const date = shift(15);
    expect(
      (await savePlan(date, [{ vehicleId: v.id, driver1EmployeeId: d1, driver2EmployeeId: d2 }]))
        .status,
    ).toBe(200);
    expect(dayRow(data<BoardDto>(await getBoard(date)), v.id)).toMatchObject({
      driver1EmployeeId: d1,
      driver2EmployeeId: d2,
    });
  });

  // ── FR-5 governs MATERIALISATION, not only drops ─────────────────────────
  //
  // The regression these exist for. The board projects a standing mission onto a vehicle the
  // workshop holds (the mission is a fact about the vehicle; the CREW is what the day withdraws),
  // and `assigns()` counts a mission-only row as an ASSIGNMENT — so committing that projection
  // asked the server for exactly the write FR-5 refuses, and `plan()` throws before its
  // transaction, taking the whole day's save with it.

  it('FR-5 — refuses an EXPLICIT assignment to a vehicle the workshop holds, mission alone', async () => {
    // The rule itself, reachable and unchanged. A mission with no drivers is still an assignment.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const mission = await missionTypeId('تشغيلة أثناء الصيانة');
    const date = shift(17);
    await putInWorkshop(v.id, date);

    const res = await savePlan(date, [{ vehicleId: v.id, missionTypeId: mission }]);
    expect(res.status, 'a mission-only row is an assignment').toBe(409);
    expect(JSON.stringify(res.body)).toContain('FR-5');
    expect(await dutyDoc(v.id, date), 'and nothing was written').toBeNull();
  });

  it('FR-5 — the board still SHOWS the standing mission on an in-workshop vehicle', async () => {
    // Deliberately unchanged: the projection is worth reading. What must not happen is the save
    // proposing it. `inMaintenance` is what tells the client which rows those are.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const mission = await missionTypeId('تشغيلة معروضة');
    const date = shift(18);
    await saveFixedCrew([{ vehicleId: v.id, missionTypeId: mission }]);
    await putInWorkshop(v.id, date);

    const shown = dayRow(data<BoardDto>(await getBoard(date)), v.id);
    expect(shown?.inMaintenance, 'flagged for the client').toBe(true);
    expect(shown?.missionTypeId, 'and the standing mission is still readable').toBe(mission);
    expect(shown?.planned, 'while nothing is stored for it').toBe(false);
  });

  it('FR-5 — an in-workshop vehicle does not stop the REST of the day being saved', async () => {
    // The payload the fixed client now sends: the assignable vehicles, without the workshop one.
    // Proven end to end, because the failure was that the server rejected the whole batch.
    const [ok1, shopped, ok2] = [
      data<FleetVehicleDto>(await createVehicle(adminToken)),
      data<FleetVehicleDto>(await createVehicle(adminToken)),
      data<FleetVehicleDto>(await createVehicle(adminToken)),
    ];
    const mission = await missionTypeId('تشغيلة الأسطول');
    const date = shift(19);
    await putInWorkshop(shopped.id, date);

    const res = await savePlan(date, [
      { vehicleId: ok1.id, missionTypeId: mission },
      { vehicleId: ok2.id, missionTypeId: mission },
    ]);
    expect(res.status).toBe(200);
    expect(await dutyDoc(ok1.id, date), 'the assignable vehicles are planned').not.toBeNull();
    expect(await dutyDoc(ok2.id, date)).not.toBeNull();
    expect(await dutyDoc(shopped.id, date), 'the workshop one is simply absent').toBeNull();
  });

  it('FR-5 — sending the whole batch INCLUDING the workshop vehicle still fails it all', async () => {
    // The existing business rule, asserted so the fix cannot be mistaken for a server change:
    // `plan()` throws on the first offending row, before the transaction. That is exactly why
    // the client must not put such a row in the payload.
    const [ok1, shopped] = [
      data<FleetVehicleDto>(await createVehicle(adminToken)),
      data<FleetVehicleDto>(await createVehicle(adminToken)),
    ];
    const mission = await missionTypeId('تشغيلة مرفوضة');
    const date = shift(20);
    await putInWorkshop(shopped.id, date);

    const res = await savePlan(date, [
      { vehicleId: ok1.id, missionTypeId: mission },
      { vehicleId: shopped.id, missionTypeId: mission },
    ]);
    expect(res.status).toBe(409);
    expect(await dutyDoc(ok1.id, date), 'the good row did not land either').toBeNull();
  });

  it('FR-5 — CLEARING an in-workshop vehicle stays allowed', async () => {
    // A car can go into the workshop after its day was planned, and that day must be emptiable.
    // A row that only clears is not an assignment, so the rule lets it through.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const d1 = await mkDriver();
    const date = shift(21);
    expect((await savePlan(date, [{ vehicleId: v.id, driver1EmployeeId: d1 }])).status).toBe(200);
    await putInWorkshop(v.id, date);

    expect(
      (
        await savePlan(date, [
          {
            vehicleId: v.id,
            missionTypeId: null,
            driver1EmployeeId: null,
            driver2EmployeeId: null,
          },
        ])
      ).status,
      'emptying a workshop day is legal',
    ).toBe(200);
  });

  it('FR-5 — the same vehicle IS plannable on a date the visit does not cover', async () => {
    // An OPEN visit covers its `inDate` and every day after it — "a car that enters the workshop
    // AFTER day D was not in the workshop ON day D". So the free day is one BEFORE the visit
    // starts, not one after it. The exclusion is about the DAY, not about the vehicle.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const mission = await missionTypeId('تشغيلة قبل الصيانة');
    const before = shift(22);
    await putInWorkshop(v.id, shift(23));

    expect(dayRow(data<BoardDto>(await getBoard(before)), v.id)?.inMaintenance).toBe(false);
    expect((await savePlan(before, [{ vehicleId: v.id, missionTypeId: mission }])).status).toBe(
      200,
    );
    expect(await dutyDoc(v.id, before)).not.toBeNull();
  });

  it('DRIVER ORDER — clearing a day stays legal; the rule is about ORDER, not presence', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const d1 = await mkDriver();
    const date = shift(16);
    await savePlan(date, [{ vehicleId: v.id, driver1EmployeeId: d1 }]);
    expect(
      (
        await savePlan(date, [
          { vehicleId: v.id, driver1EmployeeId: null, driver2EmployeeId: null },
        ])
      ).status,
    ).toBe(200);
  });
});

// NOTE ON ORDER: this block sits AFTER the daily roster's, deliberately.
//
// `seenEvents` is one array for the whole file, and the roster's own test asserts that a
// `fleet.roster.planned` with `changedCount: 1` appears in it. Some tests below plan a real day
// to prove the two boards stay independent — which emits exactly that event. Declared FIRST,
// they would pre-satisfy the roster's assertion, and it would stay green even if the emit were
// deleted. Declared after, it still proves what it was written to prove.
describe('fixed crew (الطقم الثابت) — the standing crew, with no date in it', () => {
  interface FixedBoardDto {
    changedCount?: number;
    rows: {
      vehicleId: string;
      code: string;
      inMaintenance: boolean;
      missionTypeId: string | null;
      driver1EmployeeId: string | null;
      driver2EmployeeId: string | null;
      notes: string | null;
    }[];
    drivers: { employeeId: string; assignedVehicleId: string | null }[];
  }

  const mkDriver = async (): Promise<string> => {
    const employeeId = await mkEmployee();
    await mkDriverProfile(employeeId);
    return employeeId;
  };
  const saveCrews = (rows: unknown[], token = adminToken) =>
    request(app)
      .post('/api/v1/fleet/fixed-roster')
      .set('Authorization', `Bearer ${token}`)
      .send({ rows });
  const getCrews = (token = adminToken) =>
    request(app).get('/api/v1/fleet/fixed-roster').set('Authorization', `Bearer ${token}`);
  const rowFor = (board: FixedBoardDto, vehicleId: string) =>
    board.rows.find((r) => r.vehicleId === vehicleId);

  // ── the work type and the note: added after the collection shipped ───────
  //
  // Both are nullable, so the first claim is a compatibility one — a crew written before these
  // existed must still read and save. The rest is that a reference behaves like a reference:
  // stored by id, validated against the catalog it belongs to, and refused when it is neither.

  it('EDIT — stores work type, both drivers and a note together, and reads them back', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const [d1, d2] = [await mkDriver(), await mkDriver()];
    const missionType = data<FleetCatalogItemDto>(
      await request(app)
        .post('/api/v1/fleet/catalog-items')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ kind: 'missionType', name: { ar: 'نقل نقدية', en: 'Cash run' } }),
    );

    const save = await saveCrews([
      {
        vehicleId: v.id,
        missionTypeId: missionType.id,
        driver1EmployeeId: d1,
        driver2EmployeeId: d2,
        notes: 'يبدأ من المخزن',
      },
    ]);
    expect(save.status).toBe(200);
    expect(data<FixedBoardDto>(save).changedCount).toBe(1);

    // A fresh request — the four values survived the round trip, not just the response.
    expect(rowFor(data<FixedBoardDto>(await getCrews()), v.id)).toMatchObject({
      missionTypeId: missionType.id,
      driver1EmployeeId: d1,
      driver2EmployeeId: d2,
      notes: 'يبدأ من المخزن',
    });
  });

  it('EDIT — a row that carries neither still saves, and reads back as null', async () => {
    // The backward-compatibility claim: every crew written before these fields existed.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const d = await mkDriver();
    expect((await saveCrews([{ vehicleId: v.id, driver1EmployeeId: d }])).status).toBe(200);
    expect(rowFor(data<FixedBoardDto>(await getCrews()), v.id)).toMatchObject({
      missionTypeId: null,
      notes: null,
    });
  });

  // ── a row written before the field existed: the KEY IS ABSENT ────────────
  //
  // The test above saves through the API, so mongoose applies `default: null` and the key IS
  // there. That is why it passed while the board was broken: the real pre-existing row has no
  // such key at all, and `.lean()` applies no defaults, so it arrives as `undefined`.
  //
  // The mapper tested `=== null`, so `undefined` went to `String(undefined)` — the STRING
  // `"undefined"`. It reached the board, came back in the next save payload untouched, and the
  // contract refused the whole save of a row nobody had edited:
  //
  //   must be a 24-hex-char ObjectId (body.rows.1.missionTypeId)
  //
  // These write the document the way the database actually holds it — straight to the
  // collection, bypassing the schema — because that is the only way to have the field absent.

  /** A crew row as it was stored before `missionTypeId`/`notes` existed. No such keys. */
  const insertLegacyCrew = async (
    vehicleId: string,
    fields: Record<string, unknown> = {},
  ): Promise<void> => {
    await mongoose.connection.collection('fleet_fixed_crews').insertOne({
      vehicleId: new Types.ObjectId(vehicleId),
      driver1EmployeeId: null,
      driver2EmployeeId: null,
      isDeleted: false,
      createdAt: new Date(),
      updatedAt: new Date(),
      __v: 0,
      ...fields,
    });
  };

  it('LEGACY — an absent mission type reads as null, never the string "undefined"', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    await insertLegacyCrew(v.id);

    const row = rowFor(data<FixedBoardDto>(await getCrews()), v.id);
    expect(row, 'the vehicle is on the board').toBeDefined();
    expect(row?.missionTypeId, 'the defect, in one assertion').not.toBe('undefined');
    expect(row?.missionTypeId).toBeNull();
    expect(row?.notes).toBeNull();
  });

  it('LEGACY — an absent driver reads as null too', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    await insertLegacyCrew(v.id, { driver1EmployeeId: undefined, driver2EmployeeId: undefined });

    const row = rowFor(data<FixedBoardDto>(await getCrews()), v.id);
    expect(row?.driver1EmployeeId).toBeNull();
    expect(row?.driver2EmployeeId).toBeNull();
    expect(row?.driver1EmployeeId).not.toBe('undefined');
  });

  it('LEGACY — the board can be SAVED again with such a row on it', async () => {
    // The user-visible bug: «حفظ» refused the whole board because of an untouched legacy row.
    // The board is read and sent back exactly as a client does, legacy row included.
    const legacy = data<FleetVehicleDto>(await createVehicle(adminToken));
    const edited = data<FleetVehicleDto>(await createVehicle(adminToken));
    await insertLegacyCrew(legacy.id);
    const driver = await mkDriver();

    const board = data<FixedBoardDto>(await getCrews());
    const rows = [legacy.id, edited.id].map((vehicleId) => {
      const row = rowFor(board, vehicleId);
      return {
        vehicleId,
        missionTypeId: row?.missionTypeId ?? null,
        driver1EmployeeId: vehicleId === edited.id ? driver : (row?.driver1EmployeeId ?? null),
        driver2EmployeeId: row?.driver2EmployeeId ?? null,
        notes: row?.notes ?? null,
      };
    });

    const save = await saveCrews(rows);
    expect(save.status, JSON.stringify(save.body?.error ?? {})).toBe(200);
    expect(rowFor(data<FixedBoardDto>(await getCrews()), edited.id)?.driver1EmployeeId).toBe(
      driver,
    );
  });

  // ── and the contract is NOT relaxed by any of that ───────────────────────

  it('REFUSES the string "undefined" as a mission type — the fix is upstream, not here', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const res = await saveCrews([{ vehicleId: v.id, missionTypeId: 'undefined' }]);
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain('24-hex-char ObjectId');
  });

  it('REFUSES an empty string as a mission type', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    expect((await saveCrews([{ vehicleId: v.id, missionTypeId: '' }])).status).toBe(400);
  });

  it('REFUSES a non-hex id of the right length, and any other junk', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    for (const bad of ['zzzzzzzzzzzzzzzzzzzzzzzz', '123', 'null', '   ']) {
      expect((await saveCrews([{ vehicleId: v.id, missionTypeId: bad }])).status, bad).toBe(400);
    }
  });

  it('ACCEPTS an explicit null — "no mission" is still expressible', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    expect((await saveCrews([{ vehicleId: v.id, missionTypeId: null }])).status).toBe(200);
  });

  it('EDIT — a work type alone is a change; no driver need be involved', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const missionType = data<FleetCatalogItemDto>(
      await request(app)
        .post('/api/v1/fleet/catalog-items')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ kind: 'missionType', name: { ar: 'نقل أموال يومي', en: 'Daily cash run' } }),
    );
    const save = await saveCrews([{ vehicleId: v.id, missionTypeId: missionType.id }]);
    expect(save.status).toBe(200);
    expect(data<FixedBoardDto>(save).changedCount, 'a crewless row that says something').toBe(1);
    expect(rowFor(data<FixedBoardDto>(await getCrews()), v.id)?.missionTypeId).toBe(missionType.id);
  });

  it('EDIT — re-saving the same four values is a no-op, so nothing is rewritten', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const d = await mkDriver();
    const rows = [{ vehicleId: v.id, driver1EmployeeId: d, notes: 'ثابت' }];
    expect(data<FixedBoardDto>(await saveCrews(rows)).changedCount).toBe(1);
    expect(
      data<FixedBoardDto>(await saveCrews(rows)).changedCount,
      'change detection compares all four facts',
    ).toBe(0);
  });

  it('EDIT — clearing a note stores null, not an empty string', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    expect((await saveCrews([{ vehicleId: v.id, notes: 'مؤقتة' }])).status).toBe(200);
    expect((await saveCrews([{ vehicleId: v.id, notes: null }])).status).toBe(200);
    expect(rowFor(data<FixedBoardDto>(await getCrews()), v.id)?.notes).toBeNull();
    // The empty string is refused outright — "cleared" has one spelling.
    expect((await saveCrews([{ vehicleId: v.id, notes: '' }])).status).toBe(400);
  });

  it('EDIT — refuses a mission type that is not a missionType, workType included', async () => {
    // A `workshop` id is a real catalog item of the WRONG kind: well-formed, live, and still
    // somebody else's vocabulary. Storing it would render as another module's label.
    //
    // `workType` (أنواع الأعمال) gets its own assertion because it is not a hypothetical wrong
    // kind — it is the one this column actually pointed at for a release, so a regression would
    // look exactly like the bug that was fixed. The workshop's vocabulary is not a mission.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const kindId = async (kind: string, ar: string): Promise<string> =>
      data<FleetCatalogItemDto>(
        await request(app)
          .post('/api/v1/fleet/catalog-items')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ kind, name: { ar, en: ar } }),
      ).id;

    expect(
      (
        await saveCrews([
          { vehicleId: v.id, missionTypeId: await kindId('workshop', 'ورشة الطقم') },
        ])
      ).status,
      'a workshop is not a mission',
    ).toBe(400);
    expect(
      (
        await saveCrews([
          { vehicleId: v.id, missionTypeId: await kindId('workType', 'صيانة دورية') },
        ])
      ).status,
      'and neither is a WORK type — the very kind this column used to read',
    ).toBe(400);
    expect(
      (await saveCrews([{ vehicleId: v.id, missionTypeId: new Types.ObjectId().toString() }]))
        .status,
      'and a dangling reference too',
    ).toBe(400);
    expect(rowFor(data<FixedBoardDto>(await getCrews()), v.id)?.missionTypeId).toBeNull();
  });

  it('EDIT — an archived mission type is refused; only a LIVE one may be seated', async () => {
    // `findActiveOfKind` is the check, so archiving must actually close the door. Otherwise the
    // catalog's archive-not-delete rule would be advisory on this column.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const item = data<FleetCatalogItemDto>(
      await request(app)
        .post('/api/v1/fleet/catalog-items')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ kind: 'missionType', name: { ar: 'مهمة مؤرشفة', en: 'Archived mission' } }),
    );
    expect((await saveCrews([{ vehicleId: v.id, missionTypeId: item.id }])).status).toBe(200);
    await request(app)
      .patch(`/api/v1/fleet/catalog-items/${item.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false, version: 0 });
    expect(
      (await saveCrews([{ vehicleId: v.id, missionTypeId: item.id, notes: 'تغيير' }])).status,
      'archived is not seatable',
    ).toBe(400);
  });

  it('EDIT — the driver rules still hold when the edit comes as one row', async () => {
    // The dialog saves exactly this shape. It must not be a way around exclusivity.
    const [a, b] = [
      data<FleetVehicleDto>(await createVehicle(adminToken)),
      data<FleetVehicleDto>(await createVehicle(adminToken)),
    ];
    const d = await mkDriver();
    expect((await saveCrews([{ vehicleId: a.id, driver1EmployeeId: d }])).status).toBe(200);
    // Only the receiving row — the releasing row is missing, so the server refuses.
    expect(
      (await saveCrews([{ vehicleId: b.id, driver1EmployeeId: d, notes: 'من التعديل' }])).status,
      'one driver, one fixed crew',
    ).toBe(409);
    expect(rowFor(data<FixedBoardDto>(await getCrews()), a.id)?.driver1EmployeeId).toBe(d);
    expect(
      rowFor(data<FixedBoardDto>(await getCrews()), b.id)?.notes,
      'the refusal wrote nothing',
    ).toBeNull();
  });

  it('EDIT — writes nothing outside fleet_fixed_crews', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const d = await mkDriver();
    const missionType = data<FleetCatalogItemDto>(
      await request(app)
        .post('/api/v1/fleet/catalog-items')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ kind: 'missionType', name: { ar: 'مهمة', en: 'Task' } }),
    );
    const counts = async () => ({
      drivers: await mongoose.connection.collection('fleet_driver_profiles').countDocuments({}),
      vehicles: await mongoose.connection.collection('fleet_vehicles').countDocuments({}),
      duty: await mongoose.connection.collection('fleet_duty_assignments').countDocuments({}),
      visits: await mongoose.connection.collection('fleet_maintenance_visits').countDocuments({}),
      catalog: await mongoose.connection.collection('fleet_catalog_items').countDocuments({}),
    });
    const before = await counts();
    const vehicleBefore = await mongoose.connection
      .collection('fleet_vehicles')
      .findOne({ _id: new Types.ObjectId(v.id) });

    expect(
      (
        await saveCrews([
          { vehicleId: v.id, missionTypeId: missionType.id, driver1EmployeeId: d, notes: 'ملاحظة' },
        ])
      ).status,
    ).toBe(200);

    expect(await counts(), 'no other collection gained or lost a document').toEqual(before);
    expect(
      await mongoose.connection
        .collection('fleet_vehicles')
        .findOne({ _id: new Types.ObjectId(v.id) }),
      'the vehicle row is byte-identical',
    ).toEqual(vehicleBefore);
  });

  // ── persistence: the whole point of the screen ────────────────────────────

  it('stores a crew and answers with it on a FRESH read — not just in the save response', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const [d1, d2] = [await mkDriver(), await mkDriver()];

    const save = await saveCrews([
      { vehicleId: v.id, driver1EmployeeId: d1, driver2EmployeeId: d2 },
    ]);
    expect(save.status).toBe(200);
    expect(data<FixedBoardDto>(save).changedCount).toBe(1);

    // A second, independent request — this is what a page reload does.
    const reload = await getCrews();
    expect(reload.status).toBe(200);
    expect(rowFor(data<FixedBoardDto>(reload), v.id)).toMatchObject({
      driver1EmployeeId: d1,
      driver2EmployeeId: d2,
    });
  });

  it('carries no date anywhere — not in the query, not in the row', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const d1 = await mkDriver();
    await saveCrews([{ vehicleId: v.id, driver1EmployeeId: d1 }]);
    const board = data<FixedBoardDto>(await getCrews());
    expect(Object.keys(board)).toEqual(expect.arrayContaining(['rows', 'drivers']));
    expect(Object.keys(board)).not.toContain('date');
    expect(Object.keys(rowFor(board, v.id) as object)).not.toContain('date');
    // And a date sent anyway is refused rather than quietly stored.
    const withDate = await request(app)
      .post('/api/v1/fleet/fixed-roster')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ date: '2026-11-01', rows: [{ vehicleId: v.id }] });
    expect(withDate.status).toBe(400);
  });

  it('replaces the previous crew rather than appending to it', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const [d1, d2] = [await mkDriver(), await mkDriver()];
    await saveCrews([{ vehicleId: v.id, driver1EmployeeId: d1 }]);
    await saveCrews([{ vehicleId: v.id, driver1EmployeeId: d2 }]);

    const board = data<FixedBoardDto>(await getCrews());
    expect(rowFor(board, v.id)).toMatchObject({ driver1EmployeeId: d2, driver2EmployeeId: null });
    // The one replaced is free again, and says so.
    expect(board.drivers.find((d) => d.employeeId === d1)?.assignedVehicleId).toBeNull();
    expect(board.drivers.find((d) => d.employeeId === d2)?.assignedVehicleId).toBe(v.id);
  });

  it('clears a crew, and the cleared row survives as an empty one', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const d1 = await mkDriver();
    await saveCrews([{ vehicleId: v.id, driver1EmployeeId: d1 }]);
    const cleared = await saveCrews([
      { vehicleId: v.id, driver1EmployeeId: null, driver2EmployeeId: null },
    ]);
    expect(data<FixedBoardDto>(cleared).changedCount).toBe(1);
    expect(rowFor(data<FixedBoardDto>(await getCrews()), v.id)).toMatchObject({
      driver1EmployeeId: null,
      driver2EmployeeId: null,
    });
  });

  it('treats an unchanged save as a no-op', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const d1 = await mkDriver();
    await saveCrews([{ vehicleId: v.id, driver1EmployeeId: d1 }]);
    const again = await saveCrews([{ vehicleId: v.id, driver1EmployeeId: d1 }]);
    expect(data<FixedBoardDto>(again).changedCount).toBe(0);
  });

  it('never writes a row for a vehicle whose crew was empty to begin with', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const res = await saveCrews([{ vehicleId: v.id }]);
    expect(data<FixedBoardDto>(res).changedCount).toBe(0);
    expect(rowFor(data<FixedBoardDto>(await getCrews()), v.id)).toMatchObject({
      driver1EmployeeId: null,
    });
  });

  // ── integrity: the same two rules the daily plan enforces ─────────────────

  it('refuses the same person in BOTH slots of one vehicle', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const d1 = await mkDriver();
    const res = await saveCrews([
      { vehicleId: v.id, driver1EmployeeId: d1, driver2EmployeeId: d1 },
    ]);
    expect(res.status).toBe(400);
    expect(rowFor(data<FixedBoardDto>(await getCrews()), v.id)?.driver1EmployeeId).toBeNull();
  });

  it('refuses one driver in two crews within a single save', async () => {
    const [a, b] = [
      data<FleetVehicleDto>(await createVehicle(adminToken)),
      data<FleetVehicleDto>(await createVehicle(adminToken)),
    ];
    const d1 = await mkDriver();
    const res = await saveCrews([
      { vehicleId: a.id, driver1EmployeeId: d1 },
      { vehicleId: b.id, driver1EmployeeId: d1 },
    ]);
    expect(res.status).toBe(400);
  });

  it('refuses to seat a driver another vehicle still holds, naming the row to release', async () => {
    const [a, b] = [
      data<FleetVehicleDto>(await createVehicle(adminToken)),
      data<FleetVehicleDto>(await createVehicle(adminToken)),
    ];
    const d1 = await mkDriver();
    await saveCrews([{ vehicleId: a.id, driver1EmployeeId: d1 }]);
    // Only the receiving row — the releasing one was forgotten.
    const res = await saveCrews([{ vehicleId: b.id, driver1EmployeeId: d1 }]);
    expect(res.status).toBe(409);
    // Nothing moved.
    const board = data<FixedBoardDto>(await getCrews());
    expect(rowFor(board, a.id)?.driver1EmployeeId).toBe(d1);
    expect(rowFor(board, b.id)?.driver1EmployeeId).toBeNull();
  });

  it('MOVES a driver when both sides of the move travel together', async () => {
    const [a, b] = [
      data<FleetVehicleDto>(await createVehicle(adminToken)),
      data<FleetVehicleDto>(await createVehicle(adminToken)),
    ];
    const d1 = await mkDriver();
    await saveCrews([{ vehicleId: a.id, driver1EmployeeId: d1 }]);
    const moved = await saveCrews([
      { vehicleId: a.id, driver1EmployeeId: null },
      { vehicleId: b.id, driver1EmployeeId: d1 },
    ]);
    expect(moved.status).toBe(200);
    const board = data<FixedBoardDto>(await getCrews());
    expect(rowFor(board, a.id)?.driver1EmployeeId).toBeNull();
    expect(rowFor(board, b.id)?.driver1EmployeeId).toBe(d1);
    expect(board.drivers.find((d) => d.employeeId === d1)?.assignedVehicleId).toBe(b.id);
  });

  it('refuses a driver whose fleet profile has been switched OFF', async () => {
    // «not an active driver» used to mean «has no profile», and that is no longer true: the pool
    // is the drivers registry, so a driver nobody has enrolled is offered and saveable (see «the
    // standing board pools the whole registry»). What still refuses is a profile that EXISTS and
    // was deliberately deactivated — a decision somebody made, which the board must not undo.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const employeeId = await mkEmployee();
    const profile = await mkDriverProfile(employeeId);
    expect(
      (await saveCrews([{ vehicleId: v.id, driver1EmployeeId: employeeId }])).status,
      'seatable while the profile is live',
    ).toBe(200);

    const patched = await request(app)
      .patch(`/api/v1/fleet/drivers/${profile.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false, version: profile.version });
    expect(patched.status, 'the profile really was switched off').toBe(200);

    const second = await saveCrews([{ vehicleId: v.id, driver1EmployeeId: employeeId }]);
    expect(second.status, 'and refused once it is switched off').toBe(400);
    // For the RIGHT reason. This save re-seats the SAME driver on the SAME vehicle, so a 400
    // could just as easily be a version conflict or the exclusivity rule — and a refusal test
    // that only reads the status code passes just as well when the refusal has nothing to do
    // with what the test claims to be about.
    expect(JSON.stringify(second.body)).toContain('fleet profile is inactive');

    // AND the board stops OFFERING them. The pool and the gate are one question: a driver the
    // save refuses must not be in the list the board hands the dispatcher, or this is the
    // offers-what-it-refuses defect again, one screen over.
    const pool = data<{ drivers: { employeeId: string }[] }>(await getCrews());
    expect(
      pool.drivers.map((d) => d.employeeId),
      'a switched-off driver is not offered',
    ).not.toContain(employeeId);
  });

  // ── DESTRUCTIVE-BEHAVIOUR AUDIT: what a save actually mutates ─────────────
  //
  // Read against a REAL database, not inferred from the UI. A fixed crew is a REFERENCE to a
  // driver, and the fear these tests answer is that setting or moving that reference does
  // something to the driver themselves. Every one counts and identifies the driver population
  // before and after, so "the driver is gone" and "the driver is no longer in this slot" can
  // never be confused for each other.

  /** Every driver profile the fleet has, by employeeId — the population under audit. */
  const driverPopulation = async (): Promise<{ ids: string[]; active: string[] }> => {
    const res = await request(app)
      .get('/api/v1/fleet/drivers')
      .query({ pageSize: MAX_PAGE_SIZE })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    // Rows that HAVE a profile, only. The registry now lists every driver in the org chart, so
    // being ON it says nothing about whether a profile survived — which is precisely what this
    // audit exists to detect. The question is unchanged; it is read out of the row instead.
    const rows = data<FleetDriverRowDto[]>(res).filter((row) => row.profile !== null);
    return {
      ids: rows.map((row) => row.employeeId).sort(),
      active: rows
        .filter((row) => row.profile?.isActive === true)
        .map((row) => row.employeeId)
        .sort(),
    };
  };

  it('AUDIT — saving a fixed crew deletes no driver and deactivates none', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const [d1, d2] = [await mkDriver(), await mkDriver()];
    const before = await driverPopulation();

    const save = await saveCrews([
      { vehicleId: v.id, driver1EmployeeId: d1, driver2EmployeeId: d2 },
    ]);
    expect(save.status).toBe(200);

    const after = await driverPopulation();
    expect(after.ids, 'the exact same driver profiles exist').toEqual(before.ids);
    expect(after.active, 'and every one of them is still active').toEqual(before.active);
    expect(after.ids).toContain(d1);
    expect(after.ids).toContain(d2);
  });

  it('AUDIT — MOVING a driver between vehicles deletes nobody', async () => {
    const [a, b] = [
      data<FleetVehicleDto>(await createVehicle(adminToken)),
      data<FleetVehicleDto>(await createVehicle(adminToken)),
    ];
    const d1 = await mkDriver();
    await saveCrews([{ vehicleId: a.id, driver1EmployeeId: d1 }]);
    const before = await driverPopulation();

    const moved = await saveCrews([
      { vehicleId: a.id, driver1EmployeeId: null },
      { vehicleId: b.id, driver1EmployeeId: d1 },
    ]);
    expect(moved.status).toBe(200);

    const after = await driverPopulation();
    expect(after.ids).toEqual(before.ids);
    expect(after.active).toEqual(before.active);
    // The reference moved; that is the ONLY thing that moved.
    const board = data<FixedBoardDto>(await getCrews());
    expect(rowFor(board, a.id)?.driver1EmployeeId).toBeNull();
    expect(rowFor(board, b.id)?.driver1EmployeeId).toBe(d1);
  });

  it('AUDIT — moving between the two SLOTS of one vehicle deletes nobody', async () => {
    // A SWAP, because that is the only slot move a crew can make: a lone driver may not be sent
    // to seat two, since a second driver with no first is not a crew the record may hold.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const [d1, d2] = [await mkDriver(), await mkDriver()];
    await saveCrews([{ vehicleId: v.id, driver1EmployeeId: d1, driver2EmployeeId: d2 }]);
    const before = await driverPopulation();

    const moved = await saveCrews([
      { vehicleId: v.id, driver1EmployeeId: d2, driver2EmployeeId: d1 },
    ]);
    expect(moved.status).toBe(200);
    expect(await driverPopulation()).toEqual(before);
    expect(rowFor(data<FixedBoardDto>(await getCrews()), v.id)).toMatchObject({
      driver1EmployeeId: d2,
      driver2EmployeeId: d1,
    });
  });

  it('AUDIT — REMOVING a driver from a crew clears the reference and nothing else', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const d1 = await mkDriver();
    await saveCrews([{ vehicleId: v.id, driver1EmployeeId: d1 }]);
    const before = await driverPopulation();

    const cleared = await saveCrews([{ vehicleId: v.id, driver1EmployeeId: null }]);
    expect(cleared.status).toBe(200);

    // The population is untouched...
    expect(await driverPopulation()).toEqual(before);
    // ...and the profile itself is intact, field by field, not merely present.
    const listed = await request(app)
      .get('/api/v1/fleet/drivers')
      .query({ pageSize: MAX_PAGE_SIZE })
      .set('Authorization', `Bearer ${adminToken}`);
    const row = data<FleetDriverRowDto[]>(listed).find((r) => r.employeeId === d1);
    expect(row, 'the driver is still on the registry').toBeDefined();
    const profile = row?.profile;
    expect(profile, 'the driver profile still exists').not.toBeNull();
    expect(profile?.isActive, 'and is still active').toBe(true);
    expect(profile?.licenseNumber, 'with its licence untouched').toBeTruthy();
  });

  it('AUDIT — a driver removed from a fixed crew is still assignable on the DAILY roster', async () => {
    // The point of the whole audit in one test: leaving a fixed crew costs the driver nothing.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const d1 = await mkDriver();
    await saveCrews([{ vehicleId: v.id, driver1EmployeeId: d1 }]);
    await saveCrews([{ vehicleId: v.id, driver1EmployeeId: null }]);

    const date = futureDay(101);
    const dayBoard = await request(app)
      .get('/api/v1/fleet/roster')
      .query({ date })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(dayBoard.status).toBe(200);
    const day = data<{
      availableDrivers: { employeeId: string }[];
      unavailableDrivers: { employeeId: string; reason: string }[];
    }>(dayBoard);
    expect(
      day.availableDrivers.some((d) => d.employeeId === d1),
      'still in the AVAILABLE pool',
    ).toBe(true);
    expect(day.unavailableDrivers.some((d) => d.employeeId === d1)).toBe(false);

    // And can actually be planned for a day.
    const plan = await request(app)
      .post('/api/v1/fleet/roster')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ date, rows: [{ vehicleId: v.id, driver1EmployeeId: d1 }] });
    expect(plan.status).toBe(200);
  });

  it('AUDIT — the daily roster’s own rows are untouched by any fixed-crew save', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const [daily, fixed] = [await mkDriver(), await mkDriver()];
    const date = futureDay(102);

    const plan = await request(app)
      .post('/api/v1/fleet/roster')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ date, rows: [{ vehicleId: v.id, driver1EmployeeId: daily }] });
    expect(plan.status).toBe(200);

    const dayBefore = async () =>
      data<{ rows: { vehicleId: string; driver1EmployeeId: string | null }[] }>(
        await request(app)
          .get('/api/v1/fleet/roster')
          .query({ date })
          .set('Authorization', `Bearer ${adminToken}`),
      ).rows.find((r) => r.vehicleId === v.id);
    const before = await dayBefore();

    // Set, reseat and clear a fixed crew on the SAME vehicle. The middle step is a swap rather
    // than a slide into seat two: a crew may not hold a second driver with no first.
    const second = await mkDriver();
    await saveCrews([{ vehicleId: v.id, driver1EmployeeId: fixed, driver2EmployeeId: second }]);
    await saveCrews([{ vehicleId: v.id, driver1EmployeeId: second, driver2EmployeeId: fixed }]);
    await saveCrews([{ vehicleId: v.id, driver1EmployeeId: null, driver2EmployeeId: null }]);

    expect(await dayBefore(), 'the day row is byte-identical').toEqual(before);
  });

  it('AUDIT — an id spelled in UPPERCASE hex is the same vehicle, not a second one', () => {
    // An ObjectId is a number written in hex and `objectId()` accepts either case, but every
    // lookup keys off `String(doc.field)`, which mongo renders lowercase. Left unsettled, the
    // uppercase spelling misses the "does this vehicle already have a crew" map and takes the
    // INSERT branch — a second live row for one vehicle, the older one invisible thereafter
    // while still pinning its driver. The schema settles the spelling at the boundary.
    const v = '64b1f0abcdefabcdefabcdef';
    const d = '64b1f0abcdefabcdefabcd01';
    const parsed = SaveFleetFixedRosterSchema.parse({
      rows: [{ vehicleId: v.toUpperCase(), driver1EmployeeId: d.toUpperCase() }],
    });
    expect(parsed.rows[0]?.vehicleId).toBe(v);
    expect(parsed.rows[0]?.driver1EmployeeId).toBe(d);
    // And one vehicle spelled two ways is still one vehicle.
    expect(
      SaveFleetFixedRosterSchema.safeParse({
        rows: [{ vehicleId: v }, { vehicleId: v.toUpperCase() }],
      }).success,
    ).toBe(false);
  });

  it('AUDIT — an UPPERCASE vehicleId edits the existing crew row, it does not add a second', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const [d1, d2] = [await mkDriver(), await mkDriver()];
    await saveCrews([{ vehicleId: v.id, driver1EmployeeId: d1 }]);

    const upper = await saveCrews([{ vehicleId: v.id.toUpperCase(), driver1EmployeeId: d2 }]);
    expect(upper.status).toBe(200);

    const board = data<FixedBoardDto>(await getCrews());
    // ONE row for the vehicle, carrying the new driver — not two rows, and not a stranded one.
    expect(board.rows.filter((r) => r.vehicleId === v.id)).toHaveLength(1);
    expect(rowFor(board, v.id)?.driver1EmployeeId).toBe(d2);
    // And the driver it replaced is free again rather than pinned by an invisible row.
    expect(board.drivers.find((x) => x.employeeId === d1)?.assignedVehicleId).toBeNull();
  });

  // ── the pool: every active driver, undivided ─────────────────────────────

  it('lists every active driver in ONE pool, with no availability verdict attached', async () => {
    const d1 = await mkDriver();
    const board = data<FixedBoardDto>(await getCrews());
    const entry = board.drivers.find((d) => d.employeeId === d1);
    expect(entry, 'the driver is in the pool').toBeDefined();
    expect(Object.keys(entry as object).sort()).toEqual(['assignedVehicleId', 'employeeId']);
    expect(Object.keys(board)).not.toContain('availableDrivers');
    expect(Object.keys(board)).not.toContain('unavailableDrivers');
  });

  // ── the unique index: the rule as a DATABASE fact ────────────────────────
  //
  // The service checks exclusivity against the end state of the board, but that check runs in
  // application code: two concurrent saves can both read a board without the row and both decide
  // to insert. `ux_fixed_vehicle` is what makes the second one lose. `autoIndex` is off outside
  // development, so production builds it from `runFleetMigrations`; these run against a real
  // database and assert the built index, not the declared one.

  const fixedCrewIndexes = async (): Promise<Record<string, unknown>[]> =>
    (await mongoose.connection.collection('fleet_fixed_crews').indexes()) as unknown as Record<
      string,
      unknown
    >[];

  it('INDEX — ux_fixed_vehicle exists on the collection, unique and partial on live rows', async () => {
    // Make sure the collection exists before asking about its indexes.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    await saveCrews([{ vehicleId: v.id, driver1EmployeeId: await mkDriver() }]);
    await migrateFixedCrewIndex();

    const ix = (await fixedCrewIndexes()).find((i) => i.name === 'ux_fixed_vehicle');
    expect(ix, 'the index is built').toBeDefined();
    expect(ix?.key).toEqual({ vehicleId: 1 });
    expect(ix?.unique, 'unique').toBe(true);
    expect(ix?.partialFilterExpression).toEqual({ isDeleted: false });
  });

  it('INDEX — the MIGRATION is what builds it, and building twice is a no-op', async () => {
    // `autoIndex` is on in tests and off in production, so an "index exists" assertion would
    // pass here even with the migration deleted. Dropping it first is what makes this test about
    // the deploy step rather than about mongoose.
    const crews = mongoose.connection.collection('fleet_fixed_crews');
    await crews.dropIndex('ux_fixed_vehicle').catch(() => undefined);
    expect(
      (await fixedCrewIndexes()).some((i) => i.name === 'ux_fixed_vehicle'),
      'gone, as a production database would have it before the deploy step',
    ).toBe(false);

    const first = await migrateFixedCrewIndex();
    expect(first.created, 'the migration built it').toBe(true);
    expect((await fixedCrewIndexes()).some((i) => i.name === 'ux_fixed_vehicle')).toBe(true);

    const second = await migrateFixedCrewIndex();
    expect(second.created, 'idempotent — every boot after the first is a no-op').toBe(true);
    expect(second.duplicateVehicles).toBe(0);
    expect(
      (await fixedCrewIndexes()).filter((i) => i.name === 'ux_fixed_vehicle'),
      'and there is still exactly one of it',
    ).toHaveLength(1);
  });

  it('INDEX — the DATABASE refuses a second live crew row for one vehicle', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    await saveCrews([{ vehicleId: v.id, driver1EmployeeId: await mkDriver() }]);
    await migrateFixedCrewIndex();

    // Straight at the collection, bypassing every application-level check — the only way to ask
    // whether the DATABASE is the one holding the line.
    const insertSecond = mongoose.connection.collection('fleet_fixed_crews').insertOne({
      vehicleId: new Types.ObjectId(v.id),
      driver1EmployeeId: null,
      driver2EmployeeId: null,
      isDeleted: false,
      schemaVersion: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
      __v: 0,
    });
    await expect(insertSecond).rejects.toMatchObject({ code: 11000 });

    // Nothing was added.
    const rows = await mongoose.connection
      .collection('fleet_fixed_crews')
      .countDocuments({ vehicleId: new Types.ObjectId(v.id), isDeleted: false });
    expect(rows).toBe(1);
  });

  it('INDEX — a SOFT-DELETED row does not hold a live vehicle’s slot', async () => {
    // The partial filter is the reason: without it, an archived crew would block the car forever.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    await migrateFixedCrewIndex();
    const crews = mongoose.connection.collection('fleet_fixed_crews');
    await crews.insertOne({
      vehicleId: new Types.ObjectId(v.id),
      driver1EmployeeId: null,
      driver2EmployeeId: null,
      isDeleted: true,
      schemaVersion: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
      __v: 0,
    });
    const live = await saveCrews([{ vehicleId: v.id, driver1EmployeeId: await mkDriver() }]);
    expect(live.status, 'a live crew is still allowed beside the deleted row').toBe(200);
  });

  it('INDEX — ordinary create and update still work with it in place', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const [d1, d2] = [await mkDriver(), await mkDriver()];
    await migrateFixedCrewIndex();

    const created = await saveCrews([{ vehicleId: v.id, driver1EmployeeId: d1 }]);
    expect(created.status).toBe(200);
    const updated = await saveCrews([{ vehicleId: v.id, driver1EmployeeId: d2 }]);
    expect(updated.status).toBe(200);
    expect(rowFor(data<FixedBoardDto>(await getCrews()), v.id)?.driver1EmployeeId).toBe(d2);
    // One row throughout — the update edited it rather than adding beside it.
    expect(
      await mongoose.connection
        .collection('fleet_fixed_crews')
        .countDocuments({ vehicleId: new Types.ObjectId(v.id), isDeleted: false }),
    ).toBe(1);
  });

  it('INDEX — duplicates are REPORTED and the index withheld, never deleted or merged', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const crews = mongoose.connection.collection('fleet_fixed_crews');
    // Drop the index so the duplicate can exist at all — this is the shape of a database that
    // ran an older build.
    await crews.dropIndex('ux_fixed_vehicle').catch(() => undefined);
    const row = () => ({
      vehicleId: new Types.ObjectId(v.id),
      driver1EmployeeId: null,
      driver2EmployeeId: null,
      isDeleted: false,
      schemaVersion: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
      __v: 0,
    });
    await crews.insertMany([row(), row()]);

    const outcome = await migrateFixedCrewIndex();
    expect(outcome.created, 'the index is withheld').toBe(false);
    expect(outcome.duplicateVehicles).toBe(1);
    expect(
      (await fixedCrewIndexes()).some((i) => i.name === 'ux_fixed_vehicle'),
      'and really was not built',
    ).toBe(false);
    // BOTH rows survive — resolving them is an operator's decision, not a migration's.
    expect(
      await crews.countDocuments({ vehicleId: new Types.ObjectId(v.id), isDeleted: false }),
    ).toBe(2);

    // Clean up so the rest of the suite sees a healthy collection again.
    await crews.deleteMany({ vehicleId: new Types.ObjectId(v.id) });
    expect((await migrateFixedCrewIndex()).created).toBe(true);
  });

  it('INDEX — no other collection gains, loses or changes an index', async () => {
    const names = async (collection: string): Promise<string[]> =>
      (await mongoose.connection.collection(collection).indexes())
        .map((i) => String((i as { name?: string }).name))
        .sort();
    const before = {
      drivers: await names('fleet_driver_profiles'),
      duty: await names('fleet_duty_assignments'),
      vehicles: await names('fleet_vehicles'),
    };
    // And the driver population is untouched by an index build.
    const driversBefore = await mongoose.connection
      .collection('fleet_driver_profiles')
      .countDocuments({});

    await migrateFixedCrewIndex();

    expect(await names('fleet_driver_profiles')).toEqual(before.drivers);
    expect(await names('fleet_duty_assignments')).toEqual(before.duty);
    expect(await names('fleet_vehicles')).toEqual(before.vehicles);
    expect(await mongoose.connection.collection('fleet_driver_profiles').countDocuments({})).toBe(
      driversBefore,
    );
  });

  // ── permissions: the daily board's grants, not new ones ──────────────────

  it('rides the roster grants — the branch operator, who has neither, is refused both', async () => {
    // No new permission was declared for this board: §7 gives one view grant and one planning
    // grant for the whole assignment surface, and the branch operator holds neither, exactly as
    // on the daily roster.
    expect((await getCrews(branchAToken)).status).toBe(403);
    expect(
      (await saveCrews([{ vehicleId: '64b1f0cccccccccccccccc99' }], branchAToken)).status,
    ).toBe(403);
  });

  // ── and the DAILY roster is untouched by all of it ───────────────────────

  it('does not disturb the daily roster — the two boards are separate rows', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const [fixed, daily] = [await mkDriver(), await mkDriver()];
    await saveCrews([{ vehicleId: v.id, driver1EmployeeId: fixed }]);

    const date = futureDay(99);
    const plan = await request(app)
      .post('/api/v1/fleet/roster')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ date, rows: [{ vehicleId: v.id, driver1EmployeeId: daily }] });
    expect(plan.status).toBe(200);

    // The day says one thing, the standing crew still says the other.
    const day = await request(app)
      .get('/api/v1/fleet/roster')
      .query({ date })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(
      (
        data<{ rows: { vehicleId: string; driver1EmployeeId: string | null }[] }>(day).rows.find(
          (r) => r.vehicleId === v.id,
        ) ?? {}
      ).driver1EmployeeId,
    ).toBe(daily);
    expect(rowFor(data<FixedBoardDto>(await getCrews()), v.id)?.driver1EmployeeId).toBe(fixed);
  });

  // ── retiring the legacy `workTypeId` ─────────────────────────────────────
  //
  // The column stored `workTypeId` for one release, validated against the WORKSHOP's catalog.
  // These run against real MongoDB because the whole risk is in the write: a dry run that
  // quietly writes, a commit that invents a mission, or an `updateMany` whose filter is loose
  // enough to reach another collection. None of that is visible in source alone.

  const legacyRow = async (vehicleId: string, workTypeId: Types.ObjectId): Promise<void> => {
    // Written through the raw collection: `workTypeId` is no longer in the schema, so a strict
    // Mongoose model would silently drop it — which is exactly the state a real legacy row is in.
    await mongoose.connection
      .collection('fleet_fixed_crews')
      .updateOne(
        { vehicleId: new Types.ObjectId(vehicleId) },
        { $set: { workTypeId } },
        { upsert: false },
      );
  };

  it('MIGRATION dry run — reports the legacy rows and writes absolutely nothing', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    await saveCrews([{ vehicleId: v.id, driver1EmployeeId: await mkDriver() }]);
    const workType = data<FleetCatalogItemDto>(
      await request(app)
        .post('/api/v1/fleet/catalog-items')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ kind: 'workType', name: { ar: 'صيانة قديمة', en: 'Legacy maintenance' } }),
    );
    await legacyRow(v.id, new Types.ObjectId(workType.id));

    const before = await mongoose.connection
      .collection('fleet_fixed_crews')
      .findOne({ vehicleId: new Types.ObjectId(v.id) });

    const report = await inspectLegacyWorkTypes();
    expect(report.rowsWithLegacyValue, 'the row is seen').toBeGreaterThanOrEqual(1);
    const seen = report.distinct.find((d) => d.workTypeId === workType.id);
    expect(seen?.rows).toBe(1);
    // …and it reports WHAT the id actually is, which is the whole point of reading before writing.
    expect(seen?.catalog).toMatchObject({ kind: 'workType', nameAr: 'صيانة قديمة' });

    expect(
      await mongoose.connection
        .collection('fleet_fixed_crews')
        .findOne({ vehicleId: new Types.ObjectId(v.id) }),
      'the row is byte-identical after a dry run',
    ).toEqual(before);
  });

  it('MIGRATION commit — unsets the legacy field and invents no mission type', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const driver = await mkDriver();
    await saveCrews([{ vehicleId: v.id, driver1EmployeeId: driver, notes: 'ملاحظة قائمة' }]);
    const workType = data<FleetCatalogItemDto>(
      await request(app)
        .post('/api/v1/fleet/catalog-items')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ kind: 'workType', name: { ar: 'غسيل', en: 'Wash' } }),
    );
    await legacyRow(v.id, new Types.ObjectId(workType.id));

    await retireLegacyWorkTypes();

    const raw = await mongoose.connection
      .collection('fleet_fixed_crews')
      .findOne({ vehicleId: new Types.ObjectId(v.id) });
    expect(raw, 'the retired field is gone from the document').not.toHaveProperty('workTypeId');
    expect(raw?.missionTypeId ?? null, 'and NOTHING was put in its place').toBeNull();
    // The rest of the row is untouched — this retires a field, it does not rewrite crews.
    expect(String(raw?.driver1EmployeeId)).toBe(driver);
    expect(raw?.notes).toBe('ملاحظة قائمة');

    // The board reads cleanly afterwards: no mission type, and no crash on the missing field.
    const row = rowFor(data<FixedBoardDto>(await getCrews()), v.id);
    expect(row?.missionTypeId).toBeNull();
    expect(row?.driver1EmployeeId).toBe(driver);

    // Idempotent: running it twice is not an error and changes nothing further.
    const again = await retireLegacyWorkTypes();
    expect(again.modified).toBe(0);
  });

  it('MIGRATION never touches a maintenance document — they have a workTypeId too', async () => {
    // `fleet_maintenance_visits.workTypeId` is a DIFFERENT field on a DIFFERENT collection, and
    // it is correct. A migration filtered by field name rather than by collection would strip it.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const before = await FleetMaintenanceVisitModel.find({}).lean().exec();
    const withType = before.filter((visit) => visit.workTypeId != null).length;
    expect(withType, 'the fixture has maintenance visits to protect').toBeGreaterThan(0);

    await saveCrews([{ vehicleId: v.id, driver1EmployeeId: await mkDriver() }]);
    await retireLegacyWorkTypes();

    const after = await FleetMaintenanceVisitModel.find({}).lean().exec();
    expect(after.filter((visit) => visit.workTypeId != null).length).toBe(withType);
    expect(
      after.map((visit) => String(visit.workTypeId)).sort(),
      'every maintenance work type survives byte for byte',
    ).toEqual(before.map((visit) => String(visit.workTypeId)).sort());
  });

  it('MIGRATION leaves the audit trail alone — history is not rewritten', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    await saveCrews([{ vehicleId: v.id, driver1EmployeeId: await mkDriver() }]);
    const audits = mongoose.connection.collection('audit_logs');
    const before = await audits.countDocuments({});
    // Without this the whole test passes on an empty collection — 0 === 0 proves nothing, and a
    // wrong collection name would look exactly like a clean bill of health.
    expect(before, 'there IS history to protect').toBeGreaterThan(0);
    const sample = await audits.find({}).sort({ _id: -1 }).limit(5).toArray();
    expect(sample.length, 'and a sample to compare byte for byte').toBeGreaterThan(0);

    await retireLegacyWorkTypes();

    expect(await audits.countDocuments({}), 'no audit row added or removed').toBe(before);
    expect(
      await audits
        .find({ _id: { $in: sample.map((doc) => doc._id) } })
        .sort({ _id: -1 })
        .toArray(),
      'and the existing entries are byte-identical',
    ).toEqual(sample);
  });

  // ── a second driver needs a first ────────────────────────────────────────
  //
  // The slots are ORDERED: slot 1 is the crew's driver, slot 2 the second man beside them. A row
  // holding only a second driver reads as a crewless car on every screen that shows "the driver"
  // while a real person is committed to it. The board refuses to propose it; these prove the
  // SERVER refuses to store it, so the rule is not UI-only.

  it('DRIVER ORDER — refuses a second driver with no first', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const d2 = await mkDriver();
    const res = await saveCrews([{ vehicleId: v.id, driver2EmployeeId: d2 }]);
    expect(res.status, 'a crew whose only member sits in seat two').toBe(400);
    expect(
      rowFor(data<FixedBoardDto>(await getCrews()), v.id)?.driver2EmployeeId ?? null,
      'and nothing was written',
    ).toBeNull();
  });

  it('DRIVER ORDER — refuses it with driver 1 spelled as an explicit null', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const d2 = await mkDriver();
    expect(
      (await saveCrews([{ vehicleId: v.id, driver1EmployeeId: null, driver2EmployeeId: d2 }]))
        .status,
    ).toBe(400);
  });

  it('DRIVER ORDER — accepts the pair when the first driver is there', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const [d1, d2] = [await mkDriver(), await mkDriver()];
    const res = await saveCrews([
      { vehicleId: v.id, driver1EmployeeId: d1, driver2EmployeeId: d2 },
    ]);
    expect(res.status).toBe(200);
    expect(rowFor(data<FixedBoardDto>(await getCrews()), v.id)).toMatchObject({
      driver1EmployeeId: d1,
      driver2EmployeeId: d2,
    });
  });

  it('DRIVER ORDER — a lone FIRST driver is a crew, and clearing one stays legal', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const d1 = await mkDriver();
    expect((await saveCrews([{ vehicleId: v.id, driver1EmployeeId: d1 }])).status).toBe(200);
    // The rule is about ORDER, not presence — emptying a vehicle must remain expressible.
    expect(
      (await saveCrews([{ vehicleId: v.id, driver1EmployeeId: null, driver2EmployeeId: null }]))
        .status,
    ).toBe(200);
  });

  it('DRIVER ORDER — clearing driver 1 while driver 2 remains is REFUSED, not silently kept', async () => {
    // The board promotes the second driver into the vacated seat rather than sending this, so a
    // dispatcher never meets the refusal. A client that sends it anyway gets a 400 — and the
    // stored crew is left exactly as it was.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const [d1, d2] = [await mkDriver(), await mkDriver()];
    await saveCrews([{ vehicleId: v.id, driver1EmployeeId: d1, driver2EmployeeId: d2 }]);

    const res = await saveCrews([
      { vehicleId: v.id, driver1EmployeeId: null, driver2EmployeeId: d2 },
    ]);
    expect(res.status).toBe(400);
    expect(
      rowFor(data<FixedBoardDto>(await getCrews()), v.id),
      'the crew that was already there is untouched',
    ).toMatchObject({ driver1EmployeeId: d1, driver2EmployeeId: d2 });
  });

  it('DRIVER ORDER — the promotion the board sends IS accepted', async () => {
    // The other half of the previous test: what the UI actually produces when driver 1 is
    // cleared is a promotion, and that must go through.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const [d1, d2] = [await mkDriver(), await mkDriver()];
    await saveCrews([{ vehicleId: v.id, driver1EmployeeId: d1, driver2EmployeeId: d2 }]);

    const res = await saveCrews([
      { vehicleId: v.id, driver1EmployeeId: d2, driver2EmployeeId: null },
    ]);
    expect(res.status).toBe(200);
    expect(rowFor(data<FixedBoardDto>(await getCrews()), v.id)).toMatchObject({
      driver1EmployeeId: d2,
      driver2EmployeeId: null,
    });
  });

  it('DRIVER ORDER — refuses the bad row even when a GOOD row travels beside it', async () => {
    // Saves are batched: a move sends both sides. One invalid row must fail the whole payload
    // rather than being quietly dropped from it.
    const [a, b] = [
      data<FleetVehicleDto>(await createVehicle(adminToken)),
      data<FleetVehicleDto>(await createVehicle(adminToken)),
    ];
    const [d1, d2] = [await mkDriver(), await mkDriver()];
    const res = await saveCrews([
      { vehicleId: a.id, driver1EmployeeId: d1 },
      { vehicleId: b.id, driver2EmployeeId: d2 },
    ]);
    expect(res.status).toBe(400);
    const board = data<FixedBoardDto>(await getCrews());
    expect(rowFor(board, a.id)?.driver1EmployeeId ?? null, 'the good row did not land').toBeNull();
  });

  it('DRIVER ORDER — a crew stored before the rule still READS and re-saves', async () => {
    // Existing valid rows remain valid: nothing re-validates on read, and a legal crew written
    // yesterday can be saved again today unchanged.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const [d1, d2] = [await mkDriver(), await mkDriver()];
    await saveCrews([{ vehicleId: v.id, driver1EmployeeId: d1, driver2EmployeeId: d2 }]);
    expect((await getCrews()).status).toBe(200);
    expect(
      (await saveCrews([{ vehicleId: v.id, driver1EmployeeId: d1, driver2EmployeeId: d2 }])).status,
    ).toBe(200);
  });

  // ── the refusal says WHICH driver and WHICH car — as facts, never as words ──
  //
  // «الطقم الثابت» turns a refused save into one Arabic sentence naming the driver and the car that
  // holds them. The server cannot write that sentence (its English message is for the logs and is
  // never shown), so it hands the screen the FACTS in `details`: the employee id — the screen
  // already holds the names it is allowed to show — and the holding car's CODE, but only when that
  // car reads in the caller's own scope. Status, error code and message are exactly what they were;
  // no rule moved. The codes are literals pinned here AND in the web's refusal line
  // (apps/web/src/modules/fleet/lib/fixed-save-refusal.ts), so a rename on one side fails a spec.
  //
  // LAST in this describe on purpose: these cases make drivers, and the AUDIT tests above read
  // the drivers registry as ONE page (MAX_PAGE_SIZE) to compare the population — drivers made
  // before them would push their own drivers off that page.

  interface RefusalDetail {
    field?: string;
    code: string;
    message: string;
  }
  const refusalOf = (res: request.Response) =>
    (res.body as { error: { code: string; message: string; details?: RefusalDetail[] } }).error;
  /** The selector the HTTP path builds for a caller whose grant reaches the whole company. */
  const orgScope = (): ScopeSelector => ({
    scope: 'organization',
    userId: adminUserId,
    branchId: null,
    departmentId: null,
    sectionId: null,
  });
  /** The same caller narrowed to ONE branch — what a branch-scoped planner's request carries. */
  const branchScope = (branchId: string): ScopeSelector => ({
    scope: 'branch',
    userId: adminUserId,
    branchId,
    departmentId: null,
    sectionId: null,
  });
  /** Run the service and hand back what it threw (or fail the test if it did not throw). */
  const refusedBy = async (attempt: Promise<unknown>): Promise<AppError> => {
    const outcome = await attempt.then(
      () => null,
      (error: unknown) => error,
    );
    expect(outcome, 'the save was refused').toBeInstanceOf(AppError);
    return outcome as AppError;
  };

  it('REFUSAL DETAILS — the six codes are these literals (the web pins the same ones)', () => {
    expect(FIXED_CREW_REFUSAL).toEqual({
      held: 'FIXED_CREW_DRIVER_HELD',
      holder: 'FIXED_CREW_HOLDER',
      vehicleNotActive: 'FIXED_CREW_VEHICLE_NOT_ACTIVE',
      profileInactive: 'FIXED_CREW_PROFILE_INACTIVE',
      notADriver: 'FIXED_CREW_NOT_A_DRIVER',
      missionInactive: 'FIXED_CREW_MISSION_INACTIVE',
    });
  });

  it('REFUSAL DETAILS — a held driver: the 409 carries the driver’s id and the holding car’s code', async () => {
    const [holding, receiving] = [
      data<FleetVehicleDto>(await createVehicle(adminToken)),
      data<FleetVehicleDto>(await createVehicle(adminToken)),
    ];
    const held = await mkEmployee({ fullNameAr: 'سائق محتجز على سيارة' });
    await mkDriverProfile(held);
    expect((await saveCrews([{ vehicleId: holding.id, driver1EmployeeId: held }])).status).toBe(
      200,
    );

    // Only the receiving row — the releasing one was forgotten.
    const res = await saveCrews([{ vehicleId: receiving.id, driver1EmployeeId: held }]);
    expect(res.status, 'the same status').toBe(409);
    const error = refusalOf(res);
    expect(error.code, 'the same error code').toBe('DUPLICATE');
    expect(error.message, 'the same English message, for the logs').toBe(
      `driver ${held} already belongs to the fixed crew of vehicle ${holding.code}; include that vehicle's row to release them`,
    );
    expect(error.details, 'the facts the screen needs, in this order').toEqual([
      { field: 'driverEmployeeId', code: 'FIXED_CREW_DRIVER_HELD', message: held },
      { field: 'vehicleCode', code: 'FIXED_CREW_HOLDER', message: holding.code },
    ]);
    expect(JSON.stringify(error.details), 'no vehicle id').not.toContain(holding.id);
    expect(JSON.stringify(res.body), 'and no name — the screen resolves it').not.toContain(
      'سائق محتجز على سيارة',
    );

    // The refusal wrote nothing: the holding row still holds, the receiving row is still empty.
    const board = data<FixedBoardDto>(await getCrews());
    expect(rowFor(board, holding.id)?.driver1EmployeeId).toBe(held);
    expect(rowFor(board, receiving.id)?.driver1EmployeeId).toBeNull();
  });

  it('REFUSAL DETAILS — a driver held in SEAT TWO is named the same way', async () => {
    const [holding, receiving] = [
      data<FleetVehicleDto>(await createVehicle(adminToken)),
      data<FleetVehicleDto>(await createVehicle(adminToken)),
    ];
    const [first, second] = [await mkDriver(), await mkDriver()];
    await saveCrews([
      { vehicleId: holding.id, driver1EmployeeId: first, driver2EmployeeId: second },
    ]);
    const res = await saveCrews([{ vehicleId: receiving.id, driver1EmployeeId: second }]);
    expect(res.status).toBe(409);
    expect(refusalOf(res).details).toEqual([
      { field: 'driverEmployeeId', code: 'FIXED_CREW_DRIVER_HELD', message: second },
      { field: 'vehicleCode', code: 'FIXED_CREW_HOLDER', message: holding.code },
    ]);
  });

  it('REFUSAL DETAILS — a driver held by a car OUT OF SERVICE still names that car', async () => {
    // The board lists active cars only, so a crew left on a car that has since gone out of
    // service is invisible on it — the screen shows that driver as «سيارة أخرى». The car still
    // reads in the caller's scope, so its code travels and the refusal can say which one.
    const [holding, receiving] = [
      data<FleetVehicleDto>(await createVehicle(adminToken)),
      data<FleetVehicleDto>(await createVehicle(adminToken)),
    ];
    const d = await mkDriver();
    await saveCrews([{ vehicleId: holding.id, driver1EmployeeId: d }]);
    const out = await request(app)
      .post(`/api/v1/fleet/vehicles/${holding.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'outOfService', reason: 'عطل في المحرك', version: holding.version });
    expect(out.status).toBe(200);
    expect(
      rowFor(data<FixedBoardDto>(await getCrews()), holding.id),
      'the car has left the board',
    ).toBeUndefined();

    const res = await saveCrews([{ vehicleId: receiving.id, driver1EmployeeId: d }]);
    expect(res.status).toBe(409);
    expect(refusalOf(res).details).toEqual([
      { field: 'driverEmployeeId', code: 'FIXED_CREW_DRIVER_HELD', message: d },
      { field: 'vehicleCode', code: 'FIXED_CREW_HOLDER', message: holding.code },
    ]);
  });

  it('REFUSAL DETAILS — a holder OUTSIDE the caller’s scope is not named, by code or by id', async () => {
    // A car of another branch is not this caller's to read, so the refusal says only that the
    // driver is held — the screen then says «سيارة أخرى ليست في هذه الشاشة». The control call
    // with the company-wide selector proves it is the SCOPE that withholds the code.
    const theirs = data<FleetVehicleDto>(await createVehicle(adminToken, { branchId: branchBId }));
    const mine = data<FleetVehicleDto>(await createVehicle(adminToken));
    const d = await mkDriver();
    await saveCrews([{ vehicleId: theirs.id, driver1EmployeeId: d }]);
    const input = { rows: [{ vehicleId: mine.id, driver1EmployeeId: d }] };

    const scoped = await refusedBy(
      fleetFixedRosterService.save(input, adminUserId, branchScope(branchAId)),
    );
    expect(scoped.httpStatus).toBe(409);
    expect(scoped.code).toBe('DUPLICATE');
    expect(scoped.details, 'the driver only — no holder').toEqual([
      { field: 'driverEmployeeId', code: 'FIXED_CREW_DRIVER_HELD', message: d },
    ]);
    const said = JSON.stringify(scoped.details);
    expect(said, 'no vehicle id anywhere in the details').not.toContain(theirs.id);
    expect(said, 'and not the other branch’s code either').not.toContain(theirs.code);
    // The message travels in the same HTTP body (`error.message`): it names neither (review F2).
    expect(scoped.message).toBe(
      `driver ${d} already belongs to the fixed crew of a vehicle outside your scope; that vehicle's row must release them first`,
    );
    expect(scoped.message, 'no vehicle id in the message').not.toContain(theirs.id);
    expect(scoped.message, 'nor the other branch’s code').not.toContain(theirs.code);

    const company = await refusedBy(fleetFixedRosterService.save(input, adminUserId, orgScope()));
    expect(company.details, 'the same refusal, read company-wide, names the car').toEqual([
      { field: 'driverEmployeeId', code: 'FIXED_CREW_DRIVER_HELD', message: d },
      { field: 'vehicleCode', code: 'FIXED_CREW_HOLDER', message: theirs.code },
    ]);
    expect(company.message, 'and its message is word for word as it was').toBe(
      `driver ${d} already belongs to the fixed crew of vehicle ${theirs.code}; include that vehicle's row to release them`,
    );

    // Nothing moved on either branch.
    const board = data<FixedBoardDto>(await getCrews());
    expect(rowFor(board, theirs.id)?.driver1EmployeeId).toBe(d);
    expect(rowFor(board, mine.id)?.driver1EmployeeId).toBeNull();
  });

  it('REFUSAL DETAILS — a crewed car that is not active: the 409 carries its code', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const out = await request(app)
      .post(`/api/v1/fleet/vehicles/${v.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'outOfService', reason: 'حادث', version: v.version });
    expect(out.status).toBe(200);

    const res = await saveCrews([{ vehicleId: v.id, driver1EmployeeId: await mkDriver() }]);
    expect(res.status, 'the same status').toBe(409);
    const error = refusalOf(res);
    expect(error.code).toBe('DUPLICATE');
    expect(error.message).toBe(`vehicle ${v.code} is outOfService and cannot be crewed (§4.1)`);
    expect(error.details).toEqual([
      { field: 'vehicleCode', code: 'FIXED_CREW_VEHICLE_NOT_ACTIVE', message: v.code },
    ]);
    expect(JSON.stringify(error.details), 'no vehicle id').not.toContain(v.id);
  });

  it('REFUSAL DETAILS — a switched-off profile keeps its old detail first and adds the id', async () => {
    // The case told to the owner: editing a car whose crew holds a driver whose profile has since
    // been switched off — the save is refused for THAT driver, and the screen names them.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const employeeId = await mkEmployee({ fullNameAr: 'سائق موقوف الملف' });
    const profile = await mkDriverProfile(employeeId);
    expect((await saveCrews([{ vehicleId: v.id, driver1EmployeeId: employeeId }])).status).toBe(
      200,
    );
    const patched = await request(app)
      .patch(`/api/v1/fleet/drivers/${profile.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false, version: profile.version });
    expect(patched.status).toBe(200);

    const res = await saveCrews([
      { vehicleId: v.id, driver1EmployeeId: employeeId, notes: 'تعديل' },
    ]);
    expect(res.status).toBe(400);
    const error = refusalOf(res);
    expect(error.code).toBe('VALIDATION_FAILED');
    expect(error.details).toEqual([
      {
        field: 'body.rows.driverEmployeeId',
        code: 'UNKNOWN',
        message: 'this driver’s fleet profile is inactive',
      },
      { field: 'driverEmployeeId', code: 'FIXED_CREW_PROFILE_INACTIVE', message: employeeId },
    ]);
    expect(JSON.stringify(res.body), 'no name').not.toContain('سائق موقوف الملف');
    expect(
      rowFor(data<FixedBoardDto>(await getCrews()), v.id)?.notes,
      'nothing written',
    ).toBeNull();
  });

  it('REFUSAL DETAILS — somebody in no driving seat keeps the old detail and adds the id', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const clerk = await mkOfficeEmployee('موظف مكتب في طقم');
    const res = await saveCrews([{ vehicleId: v.id, driver1EmployeeId: clerk }]);
    expect(res.status).toBe(400);
    const error = refusalOf(res);
    expect(error.code).toBe('VALIDATION_FAILED');
    expect(error.details).toEqual([
      {
        field: 'body.rows.driverEmployeeId',
        code: 'UNKNOWN',
        message: 'this employee does not hold a driving seat',
      },
      { field: 'driverEmployeeId', code: 'FIXED_CREW_NOT_A_DRIVER', message: clerk },
    ]);
    expect(JSON.stringify(res.body), 'no name').not.toContain('موظف مكتب في طقم');
    expect(rowFor(data<FixedBoardDto>(await getCrews()), v.id)?.driver1EmployeeId).toBeNull();
  });

  it('REFUSAL DETAILS — an archived or wrong-kind mission type keeps the old detail and adds the id', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const archived = await mkDriverCatalogItem('missionType', 'مهمة أُرشفت');
    const off = await request(app)
      .patch(`/api/v1/fleet/catalog-items/${archived.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false, version: archived.version });
    expect(off.status).toBe(200);
    const workType = await mkDriverCatalogItem('workType', 'صيانة ليست مهمة');

    for (const missionTypeId of [archived.id, workType.id]) {
      const res = await saveCrews([{ vehicleId: v.id, missionTypeId }]);
      expect(res.status, missionTypeId).toBe(400);
      const error = refusalOf(res);
      expect(error.code).toBe('VALIDATION_FAILED');
      expect(error.details).toEqual([
        {
          field: 'body.rows.missionTypeId',
          code: 'UNKNOWN',
          message: 'mission type not found or inactive',
        },
        { field: 'missionTypeId', code: 'FIXED_CREW_MISSION_INACTIVE', message: missionTypeId },
      ]);
    }
    expect(rowFor(data<FixedBoardDto>(await getCrews()), v.id)?.missionTypeId).toBeNull();
  });

  it('REFUSAL DETAILS — seat two without seat one is unchanged, and the contract’s refusals carry no FIXED_CREW code', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const d = await mkDriver();

    // Straight at the service (the contract stops it first over HTTP): its one detail, as before.
    const direct = await refusedBy(
      fleetFixedRosterService.save(
        { rows: [{ vehicleId: v.id, driver1EmployeeId: null, driver2EmployeeId: d }] },
        adminUserId,
        orgScope(),
      ),
    );
    expect(direct.httpStatus).toBe(400);
    expect(direct.details).toEqual([
      {
        field: 'body.rows.driver2EmployeeId',
        code: 'DRIVER2_WITHOUT_DRIVER1',
        message: 'a second driver needs a first — assign driver 1 before driver 2',
      },
    ]);

    // Over HTTP the CONTRACT refuses it, and the other two contract rules, in its own words.
    for (const rows of [
      [{ vehicleId: v.id, driver2EmployeeId: d }],
      [{ vehicleId: v.id, driver1EmployeeId: d, driver2EmployeeId: d }],
    ]) {
      const res = await saveCrews(rows);
      expect(res.status).toBe(400);
      expect(refusalOf(res).code).toBe('VALIDATION_FAILED');
      expect(
        (refusalOf(res).details ?? []).some((x) => x.code.startsWith('FIXED_CREW_')),
        'the service never ran',
      ).toBe(false);
    }
  });
});

describe('accidents + violations + grievances (§4.6/§4.7, FR-9/FR-10 — FL-6)', () => {
  const violationTypeIdByName = async (name: string): Promise<string> => {
    const res = await request(app)
      .get('/api/v1/fleet/catalog-items')
      .query({ kind: 'violationType', pageSize: 50 })
      .set('Authorization', `Bearer ${adminToken}`);
    const item = data<FleetCatalogItemDto[]>(res).find((i) => i.name.ar === name);
    if (item === undefined) throw new Error(`violationType ${name} not found`);
    return item.id;
  };

  it('walks the accident lifecycle: record → close → reopen, no-ops refused, all published', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const createRes = await request(app)
      .post('/api/v1/fleet/accidents')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        vehicleId: v.id,
        occurredAt: '2026-06-15',
        culprit: 'طرف ثالث',
        statement: 'اصطدام أثناء الانتظار أمام الفرع',
        companyCost: 1500,
        amountCollected: 0,
        paidAmount: 0,
      });
    expect(createRes.status).toBe(201);
    const accident = data<{ id: string; status: string; version: number }>(createRes);
    expect(accident.status).toBe('open');
    expect(seenEvents.some((e) => e.name === FleetEvents.AccidentRecorded)).toBe(true);

    const close = await request(app)
      .post(`/api/v1/fleet/accidents/${accident.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'closed', version: accident.version });
    expect(close.status).toBe(200);
    expect(seenEvents.some((e) => e.name === FleetEvents.AccidentClosed)).toBe(true);

    // FR-10 refuses a no-op flip — every published event is a real change.
    const noop = await request(app)
      .post(`/api/v1/fleet/accidents/${accident.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'closed', version: data<{ version: number }>(close).version });
    expect(noop.status).toBe(409);

    const reopen = await request(app)
      .post(`/api/v1/fleet/accidents/${accident.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'open', version: data<{ version: number }>(close).version });
    expect(reopen.status).toBe(200);
    expect(seenEvents.some((e) => e.name === FleetEvents.AccidentReopened)).toBe(true);

    // Facts edit is version-aware and publishes nothing (§8 lists no accident.updated).
    const edit = await request(app)
      .patch(`/api/v1/fleet/accidents/${accident.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ amountCollected: 750, version: data<{ version: number }>(reopen).version });
    expect(edit.status).toBe(200);
    expect(data<{ amountCollected: number }>(edit).amountCollected).toBe(750);
  });

  /*
   * SEARCHING THE NOTE — «عاوز اقدر ابحث فى الملاحظات».
   *
   * The note is where everything the screen has no column for ends up, and past a few hundred
   * files it is the only way back to one of them. It is asked of the SERVER, over the whole
   * filtered set, and the totals are measured over the same narrowing — a figure that described
   * more files than the table shows would be worse than no figure.
   */
  describe('searching the accident note', () => {
    const fileWith = async (notes: string | null, statement: string): Promise<string> => {
      const v = data<FleetVehicleDto>(await createVehicle(adminToken));
      const res = await request(app)
        .post('/api/v1/fleet/accidents')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          vehicleId: v.id,
          occurredAt: '2026-06-15',
          culprit: 'طرف ثالث',
          statement,
          companyCost: 100,
          amountCollected: 0,
          paidAmount: 0,
          ...(notes === null ? {} : { notes }),
        });
      expect(res.status).toBe(201);
      return data<{ id: string }>(res).id;
    };

    const foundBy = async (notes: string): Promise<string[]> => {
      const res = await request(app)
        .get('/api/v1/fleet/accidents')
        .query({ pageSize: 100, notes })
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      return data<{ id: string }[]>(res).map((row) => row.id);
    };

    it('finds the file by PART of its note, whatever the case, and leaves the others', async () => {
      const garage = await fileWith('اتصلح فى ورشة الجيزة', 'اصطدام');
      const cheque = await fileWith('شيك مؤجل ٣ شهور', 'اصطدام');
      const silent = await fileWith(null, 'اصطدام');

      const hits = await foundBy('ورشة');
      expect(hits).toContain(garage);
      expect(hits, 'a different note is not a match').not.toContain(cheque);
      expect(hits, 'and a file with no note is not one either').not.toContain(silent);
    });

    it('is a search box, not a regex console — `.*` matches the characters typed', async () => {
      const literal = await fileWith('رقم a.*b في الدفتر', 'اصطدام');
      const other = await fileWith('axxxb', 'اصطدام');
      const hits = await foundBy('a.*b');
      expect(hits).toContain(literal);
      expect(hits, 'an unescaped wildcard would have matched this too').not.toContain(other);
    });

    it('the totals under the table are measured over the SAME narrowing', async () => {
      await fileWith('ورشة الجيزة', 'اصطدام');
      const res = await request(app)
        .get('/api/v1/fleet/accidents/summary')
        .query({ notes: 'ورشة' })
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      const totals = data<{ count: number }>(res);
      const rows = await foundBy('ورشة');
      expect(totals.count, 'the sum counts exactly the files the page shows').toBe(rows.length);
    });

    it('REFUSES to be paged — the summary answers about the whole set', async () => {
      const refused = await request(app)
        .get('/api/v1/fleet/accidents/summary')
        .query({ notes: 'ورشة', page: 1 })
        .set('Authorization', `Bearer ${adminToken}`);
      expect(refused.status).toBe(400);
    });
  });

  // ── The vehicle-code picker, on violations ─────────────────────────────────
  //
  // This screen had a single-car dropdown and no code filter at all. It now asks the same question
  // the other five ask, in the same words, and a violation stores its vehicle by id — so the codes
  // are resolved against the registry first, the two-step accidents and maintenance already take.

  describe('filtering violations by vehicle codes', () => {
    const listBy = async (query: Record<string, unknown>): Promise<string[]> => {
      const res = await request(app)
        .get('/api/v1/fleet/violations')
        .query({ pageSize: 100, ...query })
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      return data<{ vehicleId: string }[]>(res).map((r) => r.vehicleId);
    };

    let carA: FleetVehicleDto;
    let carB: FleetVehicleDto;

    beforeAll(async () => {
      const typeId = await violationTypeIdByName('الانتظار في الممنوع');
      carA = data<FleetVehicleDto>(await createVehicle(adminToken));
      carB = data<FleetVehicleDto>(await createVehicle(adminToken));
      for (const car of [carA, carB]) {
        const res = await request(app)
          .post('/api/v1/fleet/violations/vehicle')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            vehicleId: car.id,
            year: 2026,
            violationTypeId: typeId,
            count: 1,
            unitValue: 100,
          });
        expect(res.status).toBe(201);
      }
    });

    it('names one car, and several as an OR', async () => {
      expect(await listBy({ vehicleCodes: carA.code })).toEqual([carA.id]);
      const both = await listBy({ vehicleCodes: `${carA.code},${carB.code}` });
      expect(both.sort()).toEqual([carA.id, carB.id].sort());
    });

    it('reads the separators an operator types, and a repeat as one car', async () => {
      const pair = [carA.id, carB.id].sort();
      for (const written of [
        `${carA.code} - ${carB.code}`,
        `  ${carA.code} ,  ${carB.code} `,
        `${carA.code},${carB.code},${carA.code}`,
      ]) {
        expect((await listBy({ vehicleCodes: written })).sort(), written).toEqual(pair);
      }
    });

    it('narrows to NOTHING for a code no car carries — never the whole list', async () => {
      expect(await listBy({ vehicleCodes: 'NO-SUCH-CODE' })).toEqual([]);
      // And the unfiltered list really does have rows, so the empty answer above means something.
      expect((await listBy({})).length).toBeGreaterThan(0);
    });

    it('composes with the other filters, and pages the narrowed set', async () => {
      expect(await listBy({ vehicleCodes: carA.code, kind: 'vehicle' })).toEqual([carA.id]);
      expect(await listBy({ vehicleCodes: carA.code, year: 2026 })).toEqual([carA.id]);
      expect(await listBy({ vehicleCodes: carA.code, year: 2025 })).toEqual([]);

      const res = await request(app)
        .get('/api/v1/fleet/violations')
        .query({ vehicleCodes: `${carA.code},${carB.code}`, page: 1, pageSize: 1 })
        .set('Authorization', `Bearer ${adminToken}`);
      expect((res.body as { meta: PageMeta }).meta.totalItems).toBe(2);
      expect(data<unknown[]>(res).length).toBe(1);
    });

    it('still honours the deprecated `vehicleId`, for a link saved before the picker', async () => {
      expect(await listBy({ vehicleId: carA.id })).toEqual([carA.id]);
    });

    it('asks the drivers’ ledger about SEVERAL years at once — «عاوز فلتر السنه عند السواقيين كمان»', async () => {
      const typeId = await violationTypeIdByName('حزام'); // a DRIVER-side type
      const car = data<FleetVehicleDto>(await createVehicle(adminToken));
      const dates = ['2024-04-01', '2025-04-01', '2026-04-01'];
      const ids: Record<string, string> = {};
      for (const date of dates) {
        const res = await request(app)
          .post('/api/v1/fleet/violations/driver')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            vehicleId: car.id,
            date,
            driverEmployeeId: null,
            violationTypeId: typeId,
            amount: 50,
          });
        expect(res.status, JSON.stringify(res.body)).toBe(201);
        ids[date.slice(0, 4)] = data<{ id: string }>(res).id;
      }
      const finesIn = async (year: string): Promise<string[]> => {
        const res = await request(app)
          .get('/api/v1/fleet/violations')
          .query({ kind: 'driver', vehicleCodes: car.code, year, pageSize: 100 })
          .set('Authorization', `Bearer ${adminToken}`);
        expect(res.status, JSON.stringify(res.body)).toBe(200);
        return data<{ id: string }[]>(res)
          .map((r) => r.id)
          .sort();
      };
      // One year, as every saved link and every dashboard link still sends it…
      expect(await finesIn('2025')).toEqual([ids['2025']]);
      // …and two that are not adjacent: the year between them is NOT widened in.
      expect(await finesIn('2024,2026')).toEqual([ids['2024'], ids['2026']].sort());
    });

    it('sums EVERY fine of the filter in meta.totalAmount and the owed part in outstandingAmount — a fine carried onto the year included', async () => {
      // «ما انا عاوز كل حاجه تظهر على حسب الفلاتر اللى انا عاملها» (rev 1.35): the drivers' footer
      // «إجمالي السائقين» prints `totalAmount` — collected + owed under «الكل» — over the very
      // year clause the list uses, so a fine carried onto 2026's statement counts in 2026 and one
      // carried away from it does not.
      const typeId = await violationTypeIdByName('حزام'); // a DRIVER-side type
      const car = data<FleetVehicleDto>(await createVehicle(adminToken));
      const file = async (
        date: string,
        amount: number,
      ): Promise<{ id: string; version: number }> => {
        const res = await request(app)
          .post('/api/v1/fleet/violations/driver')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            vehicleId: car.id,
            date,
            driverEmployeeId: null,
            violationTypeId: typeId,
            amount,
          });
        expect(res.status, JSON.stringify(res.body)).toBe(201);
        return data<{ id: string; version: number }>(res);
      };
      const collect = async (fine: { id: string; version: number }): Promise<void> => {
        const res = await request(app)
          .patch(`/api/v1/fleet/violations/${fine.id}/collected`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ collected: true, version: fine.version });
        expect(res.status, JSON.stringify(res.body)).toBe(200);
      };
      const carry = async (fine: { id: string }, filedYear: number): Promise<void> => {
        const res = await request(app)
          .patch('/api/v1/fleet/violations/move')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ ids: [fine.id], vehicleId: car.id, filedYear });
        expect(res.status, JSON.stringify(res.body)).toBe(200);
      };
      // 2026 by its own day: one owed, one collected.
      await file('2026-03-01', 100);
      await collect(await file('2026-04-01', 250));
      // 2025 by its day, carried onto 2026's statement: one owed, one collected.
      await carry(await file('2025-11-20', 300), 2026);
      const carriedCollected = await file('2025-12-05', 80);
      await collect(carriedCollected);
      await carry(carriedCollected, 2026);
      // 2025 and staying there; 2026 by its day but carried AWAY onto 2027.
      await file('2025-06-01', 70);
      await carry(await file('2026-08-01', 40), 2027);

      const metaOf = async (query: Record<string, unknown>): Promise<FleetViolationsListMeta> => {
        const res = await request(app)
          .get('/api/v1/fleet/violations')
          // A page of ONE, so the sums are plainly the filter's and not the page's.
          .query({ kind: 'driver', vehicleCodes: car.code, pageSize: 1, ...query })
          .set('Authorization', `Bearer ${adminToken}`);
        expect(res.status, JSON.stringify(res.body)).toBe(200);
        return (res.body as { meta: FleetViolationsListMeta }).meta;
      };
      // «الحالة» = الكل: every fine of 2026 — 100 + 250 + the carried 300 + 80.
      expect(await metaOf({ year: '2026' })).toMatchObject({
        totalItems: 4,
        totalPages: 4,
        totalAmount: 730,
        outstandingAmount: 400,
      });
      // «غير محصّل» — the dashboard's owed link: the two figures are one.
      expect(await metaOf({ year: '2026', collected: 'false' })).toMatchObject({
        totalItems: 2,
        totalAmount: 400,
        outstandingAmount: 400,
      });
      // «محصّل»: what was collected, and nothing owed.
      expect(await metaOf({ year: '2026', collected: 'true' })).toMatchObject({
        totalItems: 2,
        totalAmount: 330,
        outstandingAmount: 0,
      });
      // The carried fines left 2025; the one carried away is 2027's.
      expect(await metaOf({ year: '2025' })).toMatchObject({
        totalAmount: 70,
        outstandingAmount: 70,
      });
      expect(await metaOf({ year: '2027' })).toMatchObject({
        totalAmount: 40,
        outstandingAmount: 40,
      });
      // Two years at once: the union, never the year between widened in.
      expect(await metaOf({ year: '2025,2027' })).toMatchObject({
        totalItems: 2,
        totalAmount: 110,
        outstandingAmount: 110,
      });
    });
  });

  it('FR-9 — a vehicle statement row derives its amount; the client cannot send one', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const typeId6 = await violationTypeIdByName('الانتظار في الممنوع');

    const smuggled = await request(app)
      .post('/api/v1/fleet/violations/vehicle')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        vehicleId: v.id,
        year: 2026,
        violationTypeId: typeId6,
        count: 4,
        unitValue: 200,
        amount: 1,
      });
    expect(smuggled.status).toBe(400); // strict schema — no amount field exists to send

    const res = await request(app)
      .post('/api/v1/fleet/violations/vehicle')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ vehicleId: v.id, year: 2026, violationTypeId: typeId6, count: 4, unitValue: 200 });
    expect(res.status).toBe(201);
    const row = data<{ id: string; amount: number; version: number }>(res);
    expect(row.amount).toBe(800);
    expect(
      seenEvents.some(
        (e) =>
          e.name === FleetEvents.ViolationRecorded &&
          (e.payload as { kind: string; amount: number }).amount === 800,
      ),
    ).toBe(true);

    // Editing a factor recomputes the amount; driver fields on a vehicle row are refused.
    const edited = await request(app)
      .patch(`/api/v1/fleet/violations/${row.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ count: 6, version: row.version });
    expect(data<{ amount: number }>(edited).amount).toBe(1200);
    const wrongShape = await request(app)
      .patch(`/api/v1/fleet/violations/${row.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ date: '2026-03-01', version: data<{ version: number }>(edited).version });
    expect(wrongShape.status).toBe(400);
  });

  it('a driver violation needs a driving SEAT, records as entered, and edits stay in shape', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const typeId6 = await violationTypeIdByName('حزام');

    // Not a driver: no seat, no fine.
    const clerk = await mkOfficeEmployee();
    const notADriver = await request(app)
      .post('/api/v1/fleet/violations/driver')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        vehicleId: v.id,
        date: '2026-05-10',
        driverEmployeeId: clerk,
        violationTypeId: typeId6,
        amount: 250,
      });
    expect(notADriver.status).toBe(400);

    // A driver the roster can put on a car all week can be fined for what they do in it, enrolled
    // or not. This used to demand a fleet profile, which made violations the one surface in the
    // module with its own idea of who a driver is — and forced its picker to offer a capped,
    // enrolled-only subset to avoid offering people the server would refuse.
    const employeeId = await mkEmployee();
    const res = await request(app)
      .post('/api/v1/fleet/violations/driver')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        vehicleId: v.id,
        date: '2026-05-10',
        driverEmployeeId: employeeId,
        violationTypeId: typeId6,
        amount: 250,
      });
    expect(res.status).toBe(201);
    const row = data<{ id: string; kind: string; amount: number; version: number }>(res);
    expect(row.kind).toBe('driver');
    expect(row.amount).toBe(250);

    // Statement fields on a driver row are refused (§2.9 — two shapes, one collection).
    const wrongShape = await request(app)
      .patch(`/api/v1/fleet/violations/${row.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ count: 2, version: row.version });
    expect(wrongShape.status).toBe(400);
  });

  it('a driver fine can name «مجهول», and the drivers filter finds it', async () => {
    // «يقدر يسجل اسم سواق مجهول تبقى فى الاختيارات و فى الفلتر بتاعها برضو يقدر يبحث على مجهول».
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const typeId = await violationTypeIdByName('حزام');
    const employeeId = await mkEmployee();
    const batch = await request(app)
      .post('/api/v1/fleet/violations/driver/batch')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        vehicleId: v.id,
        rows: [
          { date: '2026-05-10', driverEmployeeId: null, violationTypeId: typeId, amount: 100 },
          {
            date: '2026-05-11',
            driverEmployeeId: employeeId,
            violationTypeId: typeId,
            amount: 200,
          },
        ],
      });
    expect(batch.status).toBe(201);
    const [unknown, named] = data<
      {
        id: string;
        driverEmployeeId: string | null;
        driverName: string | null;
        version: number;
      }[]
    >(batch);
    expect(unknown?.driverEmployeeId).toBeNull();
    expect(unknown?.driverName).toBe('مجهول');

    const list = async (query: Record<string, string>): Promise<string[]> =>
      data<{ id: string }[]>(
        await request(app)
          .get('/api/v1/fleet/violations')
          .query({ kind: 'driver', vehicleCodes: v.code, ...query })
          .set('Authorization', `Bearer ${adminToken}`),
      ).map((row) => row.id);
    expect(await list({ unknownDriver: 'true' })).toEqual([unknown?.id]);
    // ORed with the named drivers — «مجهول» and one driver at once.
    expect((await list({ unknownDriver: 'true', driverEmployeeId: employeeId })).sort()).toEqual(
      [unknown?.id, named?.id].sort(),
    );

    // And an edit can set a named fine to «مجهول».
    const edited = await request(app)
      .patch(`/api/v1/fleet/violations/${named?.id ?? ''}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ driverEmployeeId: null, version: named?.version });
    expect(edited.status).toBe(200);
    expect(data<{ driverEmployeeId: string | null; driverName: string }>(edited)).toMatchObject({
      driverEmployeeId: null,
      driverName: 'مجهول',
    });
  });

  it('«من / إلى» — the fine’s day, whole days; a statement (a year, no day) never matches', async () => {
    // The fleet dashboard's «مخالفات السائقين في الفترة» opens the register with `from`/`to` (the
    // web's dfrom/dto): its count must be the list's.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const speed = await violationTypeIdByName('حزام');
    const fees = await violationTypeIdByName('رسوم خدمة');
    const statement = await request(app)
      .post('/api/v1/fleet/violations/vehicle')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ vehicleId: v.id, year: 2026, violationTypeId: fees, count: 1, unitValue: 90 });
    expect(statement.status, statement.text).toBe(201);
    const batch = await request(app)
      .post('/api/v1/fleet/violations/driver/batch')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        vehicleId: v.id,
        rows: ['2026-04-30', '2026-05-01', '2026-05-15', '2026-05-31', '2026-06-01'].map(
          (date) => ({ date, driverEmployeeId: null, violationTypeId: speed, amount: 10 }),
        ),
      });
    expect(batch.status, batch.text).toBe(201);
    const ids = data<{ id: string }[]>(batch).map((row) => row.id);
    // An old-book row stored off midnight on the LAST day — 21:00Z on 31 May — is still that day's.
    await FleetViolationModel.updateOne(
      { _id: new Types.ObjectId(ids[3]) },
      { date: new Date('2026-05-31T21:00:00.000Z') },
    ).exec();
    const list = async (query: Record<string, string>) => {
      const res = await request(app)
        .get('/api/v1/fleet/violations')
        .query({ vehicleCodes: v.code, ...query })
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status, res.text).toBe(200);
      return {
        ids: data<{ id: string }[]>(res).map((row) => row.id),
        total: (res.body as { meta: { totalItems: number } }).meta.totalItems,
      };
    };
    const may = await list({ kind: 'driver', from: '2026-05-01', to: '2026-05-31' });
    expect(may.ids.sort()).toEqual([ids[1], ids[2], ids[3]].sort());
    expect(may.total).toBe(3);
    // Without `kind` the bounded question still names the drivers' shape — never the statement.
    expect((await list({ from: '2026-05-01', to: '2026-05-31' })).total).toBe(3);
    // One end only; beside the other filters (owed, a type).
    expect((await list({ kind: 'driver', from: '2026-05-31' })).total).toBe(2);
    expect((await list({ kind: 'driver', to: '2026-04-30' })).ids).toEqual([ids[0]]);
    expect(
      (
        await list({
          kind: 'driver',
          from: '2026-05-01',
          to: '2026-05-31',
          collected: 'false',
          violationTypeId: speed,
        })
      ).total,
    ).toBe(3);
    // The register refuses a word it does not know (the web's own `dfrom` never reaches it).
    const refused = await request(app)
      .get('/api/v1/fleet/violations')
      .query({ dfrom: '2026-05-01' })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(refused.status).toBe(400);
  });

  it('the grievance is ONE figure per (vehicle, year), and the rollup merges everything', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const vehicleType = await violationTypeIdByName('رسوم خدمة');
    const driverType = await violationTypeIdByName('تليفون');
    const employeeId = await mkEmployee();
    await mkDriverProfile(employeeId);

    // Vehicle statement: 3 × 100 in 2027; driver event: 150 dated inside 2027.
    await request(app)
      .post('/api/v1/fleet/violations/vehicle')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        vehicleId: v.id,
        year: 2027,
        violationTypeId: vehicleType,
        count: 3,
        unitValue: 100,
      });
    await request(app)
      .post('/api/v1/fleet/violations/driver')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        vehicleId: v.id,
        date: '2027-04-01',
        driverEmployeeId: employeeId,
        violationTypeId: driverType,
        amount: 150,
      });

    // Set, then OVERWRITE the grievance — the second call updates the same single row.
    const first = await request(app)
      .put('/api/v1/fleet/violations/grievance')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ vehicleId: v.id, year: 2027, totalBeforeGrievance: 900 });
    expect(first.status).toBe(200);
    const second = await request(app)
      .put('/api/v1/fleet/violations/grievance')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ vehicleId: v.id, year: 2027, totalBeforeGrievance: 600 });
    expect(second.status).toBe(200);
    expect(data<{ id: string }>(second).id).toBe(data<{ id: string }>(first).id);
    expect(
      seenEvents.filter(
        (e) =>
          e.name === FleetEvents.GrievanceApplied &&
          (e.payload as { vehicleId: string }).vehicleId === v.id,
      ).length,
    ).toBe(2);

    const rollup = await request(app)
      .get('/api/v1/fleet/violations/rollup')
      .query({ year: 2027, vehicleId: v.id })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(rollup.status).toBe(200);
    expect(data<unknown[]>(rollup)).toEqual([
      {
        vehicleId: v.id,
        code: v.code,
        year: 2027,
        vehicleCount: 3,
        vehicleAmount: 300,
        driverCount: 1,
        driverAmount: 150,
        totalCount: 4,
        totalAmount: 450,
        // Nothing is ticked yet, so what is outstanding IS what the year came to. The two sets
        // part company the moment a row is settled: the line above holds still and these fall.
        outstandingVehicleAmount: 300,
        outstandingDriverAmount: 150,
        outstandingTotalAmount: 450,
        // …and the COUNTS of the same, which is what the PRINTED sheet's table reports. Nothing
        // is ticked, so they are the full counts too — «٣ من ٣» and «١ من ١».
        outstandingVehicleCount: 3,
        outstandingDriverCount: 1,
        outstandingTotalCount: 4,
        totalBeforeGrievance: 600,
        // TWO documents counted here — the statement row of «×3» and the driver event beside it.
        // These two are what the board's tick sets and is coloured from, and that tick settles the
        // whole block. `rowCount` counts DOCUMENTS, not the `count` on them, which is why a
        // statement of «×3» is one.
        rowCount: 2,
        collectedCount: 0,
      },
    ]);
  });

  /*
   * ONE TICK, THE WHOLE GROUP — «عاوز لما اعمل علامه صح على عربيه يعملى صح برضو على كل السواقيين
   * اللى موجودين على نفس العربيه».
   *
   * For one release the group tick set the company's statement rows alone, so the drivers' half
   * had to be settled one fine at a time on the board below. Nothing on the screen said so,
   * and the only way back was to find each fine and untick it one at a time.
   */
  describe('the company board’s tick and the drivers’ fines', () => {
    const rollupOf = async (query: Record<string, unknown>): Promise<Record<string, unknown>[]> => {
      const res = await request(app)
        .get('/api/v1/fleet/violations/rollup')
        .query(query)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      return data<Record<string, unknown>[]>(res);
    };

    const finesOf = async (vehicleId: string): Promise<Record<string, unknown>[]> => {
      const res = await request(app)
        .get('/api/v1/fleet/violations')
        .query({ vehicleId, kind: 'driver', pageSize: 100 })
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      return data<Record<string, unknown>[]>(res);
    };

    it('settles the whole 2026 block and leaves an OLDER year’s fine on the same car', async () => {
      const v = data<FleetVehicleDto>(await createVehicle(adminToken));
      const vehicleType = await violationTypeIdByName('رسوم خدمة');
      const driverType = await violationTypeIdByName('تليفون');
      const employeeId = await mkEmployee();
      await mkDriverProfile(employeeId);

      await request(app)
        .post('/api/v1/fleet/violations/vehicle')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          vehicleId: v.id,
          year: 2026,
          violationTypeId: vehicleType,
          count: 2,
          unitValue: 50,
        });
      // One driver fine INSIDE the year being ticked…
      await request(app)
        .post('/api/v1/fleet/violations/driver')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          vehicleId: v.id,
          date: '2026-03-01',
          driverEmployeeId: employeeId,
          violationTypeId: driverType,
          amount: 200,
        });
      // …and one from an EARLIER year on the same car, entered late. «وفى سواق كان عامل مخالفه وهو
      // سايق العربيه سنه ٢٥ بس مضفتش ساعتها».
      await request(app)
        .post('/api/v1/fleet/violations/driver')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          vehicleId: v.id,
          date: '2025-11-20',
          driverEmployeeId: employeeId,
          violationTypeId: driverType,
          amount: 300,
        });

      const ticked = await request(app)
        .patch('/api/v1/fleet/violations/collected')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ vehicleId: v.id, year: 2026, collected: true });
      expect(ticked.status).toBe(200);
      // THE YEAR IS THE LINE, not the shape. The statement row and the 2026 fine are settled
      // together — that is what «يعملى صح برضو على كل السواقيين» asks for — and the 2025 fine on
      // the same car is NOT, because it belongs to 2025's block and nobody carried it over.
      expect(data<{ changed: number }>(ticked).changed, 'the statement and the 2026 fine').toBe(2);

      const fines = await finesOf(v.id);
      expect(fines).toHaveLength(2);
      // BY DATE, not by position: the list's order is the board's and is not this rule's business,
      // and a test that reads it positionally fails on a sort change while saying nothing true.
      const collectedOn = (day: string): unknown =>
        fines.find((f) => String(f['date']).startsWith(day))?.['collected'];
      expect(collectedOn('2026-03-01'), 'the 2026 fine went with the tick').toBe(true);
      expect(collectedOn('2025-11-20'), 'and the 2025 one is another year’s business').toBe(false);

      // …and the board reads the car's 2026 block as settled, both halves of it.
      const [year2026] = await rollupOf({ year: 2026, vehicleId: v.id });
      expect(year2026?.['rowCount']).toBe(2);
      expect(year2026?.['collectedCount']).toBe(2);
      expect(year2026?.['driverAmount'], 'the 2026 line still says what it came to').toBe(200);
      expect(
        year2026?.['outstandingDriverAmount'],
        'and nothing outstanding on the drivers’ side',
      ).toBe(0);
      // And 2025 is untouched: its fine is still owed and still reported.
      const [year2025] = await rollupOf({ year: 2025, vehicleId: v.id });
      expect(year2025?.['driverAmount']).toBe(300);
      expect(year2025?.['collectedCount']).toBe(0);
    });

    it('a year whose only fines are the drivers’ is tickable too — they ARE the group', async () => {
      const v = data<FleetVehicleDto>(await createVehicle(adminToken));
      const driverType = await violationTypeIdByName('تليفون');
      const employeeId = await mkEmployee();
      await mkDriverProfile(employeeId);
      await request(app)
        .post('/api/v1/fleet/violations/driver')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          vehicleId: v.id,
          date: '2024-05-05',
          driverEmployeeId: employeeId,
          violationTypeId: driverType,
          amount: 120,
        });

      const [row] = await rollupOf({ year: 2024, vehicleId: v.id });
      // There is no statement row, and the group is still tickable: the fine is what the car owes
      // for that year, and the tick settles what the block holds rather than one shape of it.
      expect(row?.['rowCount']).toBe(1);
      expect(row?.['collectedCount']).toBe(0);
      expect(row?.['driverAmount']).toBe(120);

      const ticked = await request(app)
        .patch('/api/v1/fleet/violations/collected')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ vehicleId: v.id, year: 2024, collected: true });
      expect(ticked.status).toBe(200);
      expect(data<{ changed: number }>(ticked).changed).toBe(1);
      const [settled] = await rollupOf({ year: 2024, vehicleId: v.id });
      expect(settled?.['collectedCount'], 'and the group goes green').toBe(1);
      expect(settled?.['driverAmount'], 'the line still says what the year came to').toBe(120);
      expect(settled?.['outstandingDriverAmount'], 'and nothing is owed on it now').toBe(0);
    });

    it('carries a driver’s OLDER fine onto the car’s current statement, untouched', async () => {
      // «فى سواق كان عامل مخالفه وهو سايق العربيه سنه ٢٥ ... عاوز يبقوا تبع العربيه دى».
      const v = data<FleetVehicleDto>(await createVehicle(adminToken));
      const driverType = await violationTypeIdByName('تليفون');
      const employeeId = await mkEmployee();
      await mkDriverProfile(employeeId);
      const filed = await request(app)
        .post('/api/v1/fleet/violations/driver')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          vehicleId: v.id,
          date: '2025-11-20',
          driverEmployeeId: employeeId,
          violationTypeId: driverType,
          amount: 300,
        });
      expect(filed.status).toBe(201);
      const fine = data<{ id: string }>(filed);

      const moved = await request(app)
        .patch('/api/v1/fleet/violations/move')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ ids: [fine.id], vehicleId: v.id, filedYear: 2026 });
      expect(moved.status, JSON.stringify(moved.body)).toBe(200);
      expect(data<{ moved: number }>(moved).moved).toBe(1);

      // It is counted on the 2026 statement…
      const [y2026] = await rollupOf({ year: 2026, vehicleId: v.id });
      expect(y2026?.['driverAmount']).toBe(300);
      // …and has stopped being counted on 2025, or a two-year comparison would see it twice.
      expect(await rollupOf({ year: 2025, vehicleId: v.id })).toEqual([]);

      // THE FINE ITSELF IS UNTOUCHED — «يتنقلوا بس مش هيحصل عليهم حاجه».
      const [row] = await finesOf(v.id);
      expect(row?.['date'], 'it still happened when it happened').toContain('2025-11-20');
      expect(row?.['collected'], 'and nobody was paid because of a drag').toBe(false);
      expect(row?.['amount']).toBe(300);
      expect(row?.['filedYear'], 'the board reads this to say which statement it is on').toBe(2026);
    });

    it('puts them back — the gesture is undoable', async () => {
      const v = data<FleetVehicleDto>(await createVehicle(adminToken));
      const driverType = await violationTypeIdByName('تليفون');
      const employeeId = await mkEmployee();
      await mkDriverProfile(employeeId);
      const fine = data<{ id: string }>(
        await request(app)
          .post('/api/v1/fleet/violations/driver')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            vehicleId: v.id,
            date: '2025-03-03',
            driverEmployeeId: employeeId,
            violationTypeId: driverType,
            amount: 90,
          }),
      );
      await request(app)
        .patch('/api/v1/fleet/violations/move')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ ids: [fine.id], vehicleId: v.id, filedYear: 2026 });
      // NO CAR ON THE WAY BACK — the fine names its own, and the request is refused if it tries.
      const refused = await request(app)
        .patch('/api/v1/fleet/violations/move')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ ids: [fine.id], vehicleId: v.id, filedYear: null });
      expect(refused.status, 'a return takes no vehicle').toBe(400);

      const back = await request(app)
        .patch('/api/v1/fleet/violations/move')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ ids: [fine.id], filedYear: null });
      expect(back.status).toBe(200);
      expect(await rollupOf({ year: 2026, vehicleId: v.id })).toEqual([]);
      expect((await rollupOf({ year: 2025, vehicleId: v.id }))[0]?.['driverAmount']).toBe(90);
    });

    it('sends a carried fine back to the CAR it came from, not the one it was dropped on', async () => {
      // «لو انا جيت حطيتها على 151 ... لما برجعها المفروض تبقى العربية 150 لا بيخليها 151».
      // Carrying really does move the fine onto the other car — that is what the drop is for —
      // so the way back has to know where it started, or the undo undoes only half of it.
      const home = data<FleetVehicleDto>(await createVehicle(adminToken));
      const onto = data<FleetVehicleDto>(await createVehicle(adminToken));
      const driverType = await violationTypeIdByName('تليفون');
      const employeeId = await mkEmployee();
      await mkDriverProfile(employeeId);
      const fine = data<{ id: string }>(
        await request(app)
          .post('/api/v1/fleet/violations/driver')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            vehicleId: home.id,
            date: '2025-07-07',
            driverEmployeeId: employeeId,
            violationTypeId: driverType,
            amount: 200,
          }),
      );

      const carried = await request(app)
        .patch('/api/v1/fleet/violations/move')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ ids: [fine.id], vehicleId: onto.id, filedYear: 2026 });
      expect(carried.status, JSON.stringify(carried.body)).toBe(200);

      // It IS on the other car now — the board lists it there, which the owner asked for.
      const [away] = await finesOf(onto.id);
      expect(away?.['id']).toBe(fine.id);
      expect(away?.['filedYear']).toBe(2026);
      expect(away?.['homeVehicleId'], 'and it remembers where it came from').toBe(home.id);
      expect(await finesOf(home.id), 'and it has left the car it came from').toEqual([]);

      const back = await request(app)
        .patch('/api/v1/fleet/violations/move')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ ids: [fine.id], filedYear: null });
      expect(back.status, JSON.stringify(back.body)).toBe(200);

      // AND IT IS HOME. This is the whole defect: the badge went away and the fine did not.
      const [returned] = await finesOf(home.id);
      expect(returned?.['id'], 'back on the car it was committed on').toBe(fine.id);
      expect(returned?.['filedYear'], 'and under its own date again').toBeNull();
      expect(returned?.['homeVehicleId'], 'it is home, so it remembers nowhere else').toBeNull();
      expect(returned?.['date'], 'its own day never moved at all').toContain('2025-07-07');
      expect(await finesOf(onto.id), 'and nothing is left on the car it was dropped on').toEqual(
        [],
      );
    });

    it('carried twice, it still goes home to where it STARTED', async () => {
      // 150 → 151 → 152. Home is where it began, not the last stop; otherwise the way back
      // strands the fine on 151, which is the same bug one hop further along.
      const home = data<FleetVehicleDto>(await createVehicle(adminToken));
      const first = data<FleetVehicleDto>(await createVehicle(adminToken));
      const second = data<FleetVehicleDto>(await createVehicle(adminToken));
      const driverType = await violationTypeIdByName('تليفون');
      const employeeId = await mkEmployee();
      await mkDriverProfile(employeeId);
      const fine = data<{ id: string }>(
        await request(app)
          .post('/api/v1/fleet/violations/driver')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            vehicleId: home.id,
            date: '2025-08-08',
            driverEmployeeId: employeeId,
            violationTypeId: driverType,
            amount: 150,
          }),
      );
      for (const car of [first, second]) {
        const hop = await request(app)
          .patch('/api/v1/fleet/violations/move')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ ids: [fine.id], vehicleId: car.id, filedYear: 2026 });
        expect(hop.status, JSON.stringify(hop.body)).toBe(200);
      }
      expect((await finesOf(second.id))[0]?.['homeVehicleId'], 'still the first car').toBe(home.id);

      await request(app)
        .patch('/api/v1/fleet/violations/move')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ ids: [fine.id], filedYear: null });
      expect((await finesOf(home.id))[0]?.['id'], 'home, in one hop back').toBe(fine.id);
      expect(await finesOf(first.id)).toEqual([]);
      expect(await finesOf(second.id)).toEqual([]);
    });

    it('REFUSES a selection holding a company statement row — and moves none of it', async () => {
      const v = data<FleetVehicleDto>(await createVehicle(adminToken));
      const vehicleType = await violationTypeIdByName('رسوم خدمة');
      const driverType = await violationTypeIdByName('تليفون');
      const employeeId = await mkEmployee();
      await mkDriverProfile(employeeId);
      const statement = data<{ id: string }>(
        await request(app)
          .post('/api/v1/fleet/violations/vehicle')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            vehicleId: v.id,
            year: 2025,
            violationTypeId: vehicleType,
            count: 1,
            unitValue: 40,
          }),
      );
      const fine = data<{ id: string }>(
        await request(app)
          .post('/api/v1/fleet/violations/driver')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            vehicleId: v.id,
            date: '2025-06-06',
            driverEmployeeId: employeeId,
            violationTypeId: driverType,
            amount: 70,
          }),
      );

      const refused = await request(app)
        .patch('/api/v1/fleet/violations/move')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ ids: [fine.id, statement.id], vehicleId: v.id, filedYear: 2026 });
      expect(refused.status).toBe(400);
      expect(JSON.stringify(refused.body)).toContain('carries its own year');

      // ALL OF THEM OR NONE: the driver fine beside it must not have moved on its own.
      expect(await rollupOf({ year: 2026, vehicleId: v.id }), 'nothing landed in 2026').toEqual([]);
      expect((await rollupOf({ year: 2025, vehicleId: v.id }))[0]?.['driverAmount']).toBe(70);
    });

    it('narrows by SEVERAL car codes — the filter that used to answer for the whole fleet', async () => {
      const a = data<FleetVehicleDto>(await createVehicle(adminToken));
      const b = data<FleetVehicleDto>(await createVehicle(adminToken));
      const c = data<FleetVehicleDto>(await createVehicle(adminToken));
      const vehicleType = await violationTypeIdByName('رسوم خدمة');
      for (const car of [a, b, c]) {
        await request(app)
          .post('/api/v1/fleet/violations/vehicle')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            vehicleId: car.id,
            year: 2023,
            violationTypeId: vehicleType,
            count: 1,
            unitValue: 10,
          });
      }

      const two = await rollupOf({ year: 2023, vehicleCodes: [a.code, b.code].join(',') });
      expect(
        two.map((r) => r['code']).sort(),
        'two codes are two cars — not none, and not every car in the fleet',
      ).toEqual([a.code, b.code].sort());

      const one = await rollupOf({ year: 2023, vehicleCodes: a.code });
      expect(one.map((r) => r['code'])).toEqual([a.code]);

      // A code the registry does not carry narrows to NOTHING rather than dropping the filter.
      expect(await rollupOf({ year: 2023, vehicleCodes: 'NO-SUCH-CODE' })).toEqual([]);
    });
  });

  // ── The accident list's filters, and the figures under it ────────────────────
  //
  // Every rule here is a rule about what the SERVER returns, so every one of them is asserted over
  // HTTP against a real collection. The two that matter most cannot be checked any other way: that
  // a code search and a vehicle pick applied together INTERSECT, and that the totals describe the
  // whole filtered set rather than the page — which only means anything once there is more than
  // one page of it.
  describe('filtering and totals (§4.6 list)', () => {
    interface Filed {
      code: string;
      vehicleId: string;
    }
    const filed: Record<string, Filed> = {};
    const sum = { collected: 0, company: 0, paid: 0 };

    const file = async (
      code: string,
      culprit: string,
      money: { collected: number; company: number; paid: number },
      occurredAt: string,
    ): Promise<void> => {
      const v = data<FleetVehicleDto>(await createVehicle(adminToken, { code }));
      const res = await request(app)
        .post('/api/v1/fleet/accidents')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          vehicleId: v.id,
          occurredAt,
          culprit,
          statement: `بيان ${code}`,
          companyCost: money.company,
          amountCollected: money.collected,
          paidAmount: money.paid,
        });
      expect(res.status).toBe(201);
      filed[code] = { code, vehicleId: v.id };
      sum.collected += money.collected;
      sum.company += money.company;
      sum.paid += money.paid;
    };

    const list = async (query: Record<string, unknown>): Promise<request.Response> =>
      request(app)
        .get('/api/v1/fleet/accidents')
        .query(query)
        .set('Authorization', `Bearer ${adminToken}`);

    const summary = async (query: Record<string, unknown>): Promise<request.Response> =>
      request(app)
        .get('/api/v1/fleet/accidents/summary')
        .query(query)
        .set('Authorization', `Bearer ${adminToken}`);

    /** The vehicle codes behind one filtered page, in the order the server returned them. */
    const codesOn = async (query: Record<string, unknown>): Promise<string[]> => {
      const res = await list(query);
      expect(res.status).toBe(200);
      const byId = new Map(Object.values(filed).map((f) => [f.vehicleId, f.code]));
      return data<{ vehicleId: string }[]>(res).map((a) => byId.get(a.vehicleId) ?? a.vehicleId);
    };

    beforeAll(async () => {
      // Codes chosen so "FLT21" is a strict prefix of two of them and matches nothing else, and
      // so one code carries regex punctuation.
      await file(
        'FLT210',
        'اشرف الدمنهوري',
        { collected: 0, company: 350, paid: 350 },
        '2026-06-08',
      );
      await file('FLT211', 'مصطفى عثمان', { collected: 500, company: 0, paid: 0 }, '2026-03-03');
      await file(
        'FLT350',
        'اشرف الدمنهوري',
        { collected: 1500, company: 0, paid: 1500 },
        '2025-02-01',
      );
      await file('FLT.99', 'احمد السيد', { collected: 400, company: 500, paid: 900 }, '2026-05-10');
    });

    it('searches by part of a CODE, which the accident itself does not store', async () => {
      expect((await codesOn({ code: 'FLT21' })).sort()).toEqual(['FLT210', 'FLT211']);
      expect(await codesOn({ code: 'FLT350' })).toEqual(['FLT350']);
    });

    it('narrows to NOTHING for a code no vehicle carries — the filter is never dropped', async () => {
      const res = await list({ code: 'NO-SUCH-CODE' });
      expect(res.status).toBe(200);
      expect(data<unknown[]>(res)).toEqual([]);
      expect((res.body as { meta: PageMeta }).meta.totalItems).toBe(0);
    });

    it('treats regex characters as TEXT — `.` is a dot, not "any character"', async () => {
      // Unescaped, `FLT.99` would also match `FLT099`-shaped codes, and `.*` would match all.
      expect(await codesOn({ code: 'FLT.99' })).toEqual(['FLT.99']);
      expect(await codesOn({ code: '.*' })).toEqual([]);
      expect(await codesOn({ code: 'FLT2.0' })).toEqual([]);
    });

    it('applies the code search and the vehicle pick TOGETHER — an AND, not a choice', async () => {
      const pinned = filed['FLT210'] as Filed;
      // Inside the swept set: the pick survives the sweep.
      expect(await codesOn({ code: 'FLT21', vehicleId: pinned.vehicleId })).toEqual(['FLT210']);
      // Outside it: two filters that cannot both hold, and the honest answer is nothing.
      expect(await codesOn({ code: 'FLT350', vehicleId: pinned.vehicleId })).toEqual([]);
      // Neither of which is what either filter alone would have said.
      expect((await codesOn({ code: 'FLT21' })).length).toBe(2);
      expect(await codesOn({ vehicleId: pinned.vehicleId })).toEqual(['FLT210']);
    });

    // ── The vehicle-code picker: one control, exact, ORed ──────────────────
    //
    // This screen used to carry TWO vehicle filters that the server intersected — a substring
    // `code` box and a single-car dropdown — so picking one car while typing another produced an
    // empty page the filter bar itself had offered. `vehicleCodes` is the one question now; the
    // other two stay accepted for saved links and are covered above.

    it('names ONE car exactly', async () => {
      expect(await codesOn({ vehicleCodes: 'FLT210' })).toEqual(['FLT210']);
    });

    it('names SEVERAL, and means any of them — an OR, never an AND', async () => {
      expect((await codesOn({ vehicleCodes: 'FLT210,FLT211' })).sort()).toEqual([
        'FLT210',
        'FLT211',
      ]);
      expect((await codesOn({ vehicleCodes: 'FLT210,FLT211,FLT350' })).sort()).toEqual([
        'FLT210',
        'FLT211',
        'FLT350',
      ]);
    });

    it('reads the separators an operator actually types', async () => {
      const both = ['FLT210', 'FLT211'];
      expect((await codesOn({ vehicleCodes: 'FLT210,FLT211' })).sort()).toEqual(both);
      expect((await codesOn({ vehicleCodes: 'FLT210 - FLT211' })).sort()).toEqual(both);
      expect((await codesOn({ vehicleCodes: '  FLT210 ,  FLT211  ' })).sort()).toEqual(both);
      expect((await codesOn({ vehicleCodes: 'FLT210;FLT211' })).sort()).toEqual(both);
    });

    it('reads a code written twice as the one car it names', async () => {
      expect(await codesOn({ vehicleCodes: 'FLT210,FLT210,FLT210' })).toEqual(['FLT210']);
      expect((await codesOn({ vehicleCodes: 'FLT210 - FLT211 - FLT210' })).sort()).toEqual([
        'FLT210',
        'FLT211',
      ]);
    });

    it('is EXACT — a code that is only a prefix names no car', async () => {
      // `FLT21` is a strict prefix of two seeded codes, and the substring `code` filter above
      // returns both for it. The picker returns neither: a ticked checkbox names one car.
      expect(await codesOn({ vehicleCodes: 'FLT21' })).toEqual([]);
      expect((await codesOn({ code: 'FLT21' })).length).toBe(2);
    });

    it('narrows to NOTHING for a code no car carries — the filter is never dropped', async () => {
      const res = await list({ vehicleCodes: 'NO-SUCH-CODE' });
      expect(res.status).toBe(200);
      expect(data<unknown[]>(res)).toEqual([]);
      expect((res.body as { meta: PageMeta }).meta.totalItems).toBe(0);
    });

    it('keeps a hyphenated code whole, rather than reading it as two cars', async () => {
      // The URL is canonical: the picker already resolved the ambiguity and wrote the answer.
      // Splitting here would turn a code a reader successfully picked into two nobody has.
      expect(await codesOn({ vehicleCodes: 'FLT.99' })).toEqual(['FLT.99']);
    });

    it('still narrows with the other filters, each one still narrowing', async () => {
      expect(
        await codesOn({ vehicleCodes: 'FLT210,FLT350', culprit: 'اشرف', status: 'open' }),
      ).toEqual(expect.arrayContaining(['FLT210']));
      // The date bound still applies on top of the codes.
      expect(await codesOn({ vehicleCodes: 'FLT210,FLT350', to: '2025-12-31' })).toEqual([
        'FLT350',
      ]);
    });

    it('pages and sorts the NARROWED set, not the whole one', async () => {
      const all = await codesOn({
        vehicleCodes: 'FLT210,FLT211,FLT350',
        sortBy: 'date',
        sortDir: 'asc',
      });
      expect(all.length).toBe(3);
      const first = await list({
        vehicleCodes: 'FLT210,FLT211,FLT350',
        sortBy: 'date',
        sortDir: 'asc',
        page: 1,
        pageSize: 2,
      });
      expect((first.body as { meta: PageMeta }).meta.totalItems).toBe(3);
      expect(data<unknown[]>(first).length).toBe(2);
      const second = await list({
        vehicleCodes: 'FLT210,FLT211,FLT350',
        sortBy: 'date',
        sortDir: 'asc',
        page: 2,
        pageSize: 2,
      });
      expect(data<unknown[]>(second).length).toBe(1);
      // Descending is the same three cars, in the opposite order.
      const desc = await codesOn({
        vehicleCodes: 'FLT210,FLT211,FLT350',
        sortBy: 'date',
        sortDir: 'desc',
      });
      expect(desc).toEqual([...all].reverse());
    });

    it('is answered by the SUMMARY the same way it answers the table', async () => {
      const res = await summary({ vehicleCodes: 'FLT210,FLT211' });
      expect(res.status).toBe(200);
      const only = await summary({ vehicleCodes: 'FLT210' });
      expect(only.status).toBe(200);
      // The figures describe the filtered set, so a narrower filter cannot report a larger count.
      const countOf = (r: request.Response): number =>
        (r.body as { data: { count: number } }).data.count;
      expect(countOf(only)).toBeLessThanOrEqual(countOf(res));
    });

    it('searches by part of the culprit’s name', async () => {
      expect((await codesOn({ culprit: 'اشرف' })).sort()).toEqual(['FLT210', 'FLT350']);
      expect(await codesOn({ culprit: 'احمد' })).toEqual(['FLT.99']);
      expect(await codesOn({ culprit: 'لا أحد بهذا الاسم' })).toEqual([]);
    });

    it('narrows by status and by the date range', async () => {
      expect((await codesOn({ status: 'open' })).length).toBeGreaterThanOrEqual(4);
      expect(await codesOn({ status: 'closed', culprit: 'اشرف' })).toEqual([]);
      expect((await codesOn({ from: '2026-01-01', culprit: 'اشرف' })).sort()).toEqual(['FLT210']);
      expect((await codesOn({ to: '2025-12-31', culprit: 'اشرف' })).sort()).toEqual(['FLT350']);
    });

    it('combines every filter at once, each one still narrowing', async () => {
      expect(
        await codesOn({
          code: 'FLT21',
          vehicleId: (filed['FLT210'] as Filed).vehicleId,
          culprit: 'اشرف',
          status: 'open',
          from: '2026-01-01',
          to: '2026-12-31',
        }),
      ).toEqual(['FLT210']);
    });

    it('sums the WHOLE filtered set — and pagination cannot move the figures', async () => {
      // The claim the strip makes. Asked for three different pages of the same search, and the
      // third asks for a page that does not exist at all.
      const scope = { culprit: 'اشرف' };
      const totals = data<{
        count: number;
        amountCollected: number;
        companyCost: number;
        paidAmount: number;
        remaining: number;
      }>(await summary(scope));
      expect(totals.count).toBe(2);
      expect(totals.amountCollected).toBe(1500);
      expect(totals.companyCost).toBe(350);
      expect(totals.paidAmount).toBe(1850);
      expect(totals.remaining).toBe(0);

      // The page really is smaller than the set — otherwise this proves nothing.
      const firstPage = await list({ ...scope, page: 1, pageSize: 1 });
      expect(data<unknown[]>(firstPage)).toHaveLength(1);
      expect((firstPage.body as { meta: PageMeta }).meta.totalItems).toBe(2);

      for (const paging of [{ page: 1, pageSize: 1 }, { page: 2, pageSize: 1 }, { page: 9 }]) {
        await list({ ...scope, ...paging });
        expect(data<unknown>(await summary(scope)), JSON.stringify(paging)).toEqual(totals);
      }
    });

    it('moves the figures when the FILTERS move', async () => {
      const wide = data<{ count: number }>(await summary({}));
      const narrow = data<{ count: number }>(await summary({ culprit: 'اشرف' }));
      expect(wide.count).toBeGreaterThan(narrow.count);
      expect(narrow.count).toBe(2);
    });

    it('REFUSES a paged summary — the sums have nowhere to put a page number', async () => {
      expect((await summary({ page: 2 })).status).toBe(400);
      expect((await summary({ pageSize: 1 })).status).toBe(400);
    });

    it('computes remaining as collected + company − paid, over the whole set', async () => {
      const all = data<{
        amountCollected: number;
        companyCost: number;
        paidAmount: number;
        remaining: number;
      }>(await summary({}));
      expect(all.remaining).toBe(all.amountCollected + all.companyCost - all.paidAmount);
      expect(Object.is(all.remaining, -0)).toBe(false);
    });

    it('needs the same grant the list needs', async () => {
      expect((await request(app).get('/api/v1/fleet/accidents/summary')).status).toBe(401);
      expect(
        (
          await request(app)
            .get('/api/v1/fleet/accidents/summary')
            .set('Authorization', `Bearer ${branchAToken}`)
        ).status,
      ).toBe(403);
    });
  });

  it('accidents and violations are their own grants — the branch operator holds none', async () => {
    const res = await request(app)
      .get('/api/v1/fleet/accidents')
      .set('Authorization', `Bearer ${branchAToken}`);
    expect(res.status).toBe(403);
    const res2 = await request(app)
      .put('/api/v1/fleet/violations/grievance')
      .set('Authorization', `Bearer ${branchAToken}`)
      .send({ vehicleId: '64b1f0cccccccccccccccc99', year: 2026, totalBeforeGrievance: 1 });
    expect(res2.status).toBe(403);
  });
});

// ── Catalogs slice: the three new kinds, typed vehicle references, required branch,
//    the license image, and the server-side filters ─────────────────────────────────
//
// Everything below asserts the RULES, not the plumbing: that a reference must name a live item of
// the RIGHT KIND, that no path anywhere creates a branchless vehicle, that the license image obeys
// the vehicle's own grants and the file category's intake rules, and that each new filter narrows
// server-side (which is the only way a filter stays correct across pages).

/** A catalog item of one of the three new kinds, created through the real endpoint. */
const mkCatalogItem = async (
  kind: 'licenseClass' | 'operation' | 'insuranceCompany',
  ar: string,
  en: string,
): Promise<string> => {
  const res = await request(app)
    .post('/api/v1/fleet/catalog-items')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ kind, name: { ar, en } });
  expect(res.status).toBe(201);
  return data<FleetCatalogItemDto>(res).id;
};

/** A 1×1 PNG — a real image, so the category's mime check passes on its true bytes. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

describe('fleet catalogs — licence class, operation, insurance company', () => {
  it('accepts all three kinds and refuses a duplicate name within a kind', async () => {
    const created: string[] = [];
    for (const kind of ['licenseClass', 'operation', 'insuranceCompany'] as const) {
      created.push(await mkCatalogItem(kind, `${kind}-ar`, `${kind}-en`));
    }
    expect(new Set(created).size).toBe(3);

    const duplicate = await request(app)
      .post('/api/v1/fleet/catalog-items')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ kind: 'operation', name: { ar: 'operation-ar', en: 'other' } });
    expect(duplicate.status).toBe(409);
  });

  it('the same name in a DIFFERENT kind is not a duplicate — kinds are separate vocabularies', async () => {
    await mkCatalogItem('operation', 'مشترك', 'Shared');
    const res = await request(app)
      .post('/api/v1/fleet/catalog-items')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ kind: 'insuranceCompany', name: { ar: 'مشترك', en: 'Shared' } });
    expect(res.status).toBe(201);
  });

  it('lists each kind on its own, which is what the tabs and the selects read', async () => {
    const id = await mkCatalogItem('licenseClass', 'الثالثة', 'Third');
    const res = await request(app)
      .get('/api/v1/fleet/catalog-items')
      .query({ kind: 'licenseClass', pageSize: 100 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    const items = data<FleetCatalogItemDto[]>(res);
    expect(items.map((i) => i.id)).toContain(id);
    expect(items.every((i) => i.kind === 'licenseClass')).toBe(true);
  });

  it('archives instead of deleting — history keeps referencing the item', async () => {
    const id = await mkCatalogItem('operation', 'تشغيل قديم', 'Legacy operation');
    const res = await request(app)
      .patch(`/api/v1/fleet/catalog-items/${id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false, version: 0 });
    expect(res.status).toBe(200);
    expect(data<FleetCatalogItemDto>(res).isActive).toBe(false);
  });

  it('«ترجمهم انت» — an English half that holds Arabic is translated on the way in and at boot', async () => {
    // On the way in: an import knows one string per name and sends it as both halves.
    const res = await request(app)
      .post('/api/v1/fleet/catalog-items')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ kind: 'operation', name: { ar: 'ميكروباص', en: 'ميكروباص' } });
    expect(res.status).toBe(201);
    const id = data<FleetCatalogItemDto>(res).id;
    expect(data<FleetCatalogItemDto>(res).name).toEqual({ ar: 'ميكروباص', en: 'Microbus' });

    // At boot: rows written before this rule, Arabic in the English half, are translated once —
    // the house's own English first, a transliteration for a name nobody has translated yet.
    const typeRes = await request(app)
      .post('/api/v1/fleet/vehicle-types')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: { ar: 'سوزوكى', en: 'سوزوكى' }, maintenanceIntervalKm: 0 });
    expect(typeRes.status).toBe(201);
    const suzuki = data<FleetVehicleTypeDto>(typeRes).id;
    expect(data<FleetVehicleTypeDto>(typeRes).name.en, 'a vehicle type too').toBe('Suzuki');

    await FleetCatalogItemModel.updateOne({ _id: id }, { $set: { 'name.en': 'ميكروباص' } });
    await FleetVehicleTypeModel.updateOne({ _id: suzuki }, { $set: { 'name.en': 'سوزوكى' } });
    const typed = await mkCatalogItem('operation', 'تشغيل مكتوب', 'Typed by hand');
    // Halves saved the wrong way round: the only Arabic is in the English half, so it is left.
    const swapped = await mkCatalogItem('operation', 'Bosch swapped', 'Placeholder');
    await FleetCatalogItemModel.updateOne({ _id: swapped }, { $set: { 'name.en': 'بوش' } });
    const first = await translateCatalogEnglishNames();
    expect(first.catalog).toBeGreaterThanOrEqual(1);
    expect(first.types).toBeGreaterThanOrEqual(1);
    expect((await FleetCatalogItemModel.findById(id).lean())?.name).toEqual({
      ar: 'ميكروباص',
      en: 'Microbus',
    });
    expect((await FleetVehicleTypeModel.findById(suzuki).lean())?.name.en).toBe('Suzuki');
    // An English name somebody typed is never touched, and a second boot finds nothing to do.
    expect((await FleetCatalogItemModel.findById(typed).lean())?.name.en).toBe('Typed by hand');
    expect(first.swapped, 'the swapped row is named, not rewritten').toBeGreaterThanOrEqual(1);
    expect((await FleetCatalogItemModel.findById(swapped).lean())?.name).toEqual({
      ar: 'Bosch swapped',
      en: 'بوش',
    });
    const second = await translateCatalogEnglishNames();
    expect({ catalog: second.catalog, types: second.types }).toEqual({ catalog: 0, types: 0 });
  });

  it('only a workType may count for the alarm — the new kinds cannot claim it', async () => {
    const res = await request(app)
      .post('/api/v1/fleet/catalog-items')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ kind: 'licenseClass', name: { ar: 'خطأ', en: 'Wrong' }, countsForAlarm: true });
    expect(res.status).toBe(400);
  });

  it('creating one needs fleetCatalog.manage — the branch operator holds none of the three', async () => {
    for (const kind of ['licenseClass', 'operation', 'insuranceCompany'] as const) {
      const res = await request(app)
        .post('/api/v1/fleet/catalog-items')
        .set('Authorization', `Bearer ${branchAToken}`)
        .send({ kind, name: { ar: 'ممنوع', en: 'Denied' } });
      expect(res.status, kind).toBe(403);
    }
  });
});

describe('the vehicle registry references the catalogs and always has a branch', () => {
  let licenseClassId: string;
  let operationId: string;
  let insuranceCompanyId: string;

  beforeAll(async () => {
    licenseClassId = await mkCatalogItem('licenseClass', 'الأولى', 'First');
    operationId = await mkCatalogItem('operation', 'تشغيل القاهرة', 'Cairo');
    // NOT «مصر للتأمين»: that is one of the house's own insurers, seeded on boot since the
    // vocabulary moved into `fleet.seed.ts`, and the catalog's duplicate guard answers 409.
    insuranceCompanyId = await mkCatalogItem('insuranceCompany', 'تأمين الاختبار', 'Test insurer');
  });

  it('stores all three as references and returns them on the DTO', async () => {
    const res = await createVehicle(adminToken, {
      licenseClassId,
      operationId,
      insuranceCompanyId,
    });
    expect(res.status).toBe(201);
    const v = data<FleetVehicleDto>(res);
    expect(v.licenseClassId).toBe(licenseClassId);
    expect(v.operationId).toBe(operationId);
    expect(v.insuranceCompanyId).toBe(insuranceCompanyId);
    // The legacy free-text field is gone from the wire entirely.
    expect(v).not.toHaveProperty('licenseClass');
  });

  it('refuses a reference of the WRONG KIND, even though the id is a real catalog item', async () => {
    const res = await createVehicle(adminToken, { licenseClassId: operationId });
    expect(res.status).toBe(400);
  });

  it('refuses a reference to an ARCHIVED item', async () => {
    const archived = await mkCatalogItem('insuranceCompany', 'شركة منتهية', 'Closed insurer');
    await request(app)
      .patch(`/api/v1/fleet/catalog-items/${archived}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false, version: 0 });
    const res = await createVehicle(adminToken, { insuranceCompanyId: archived });
    expect(res.status).toBe(400);
  });

  it('refuses a reference to an id that names nothing', async () => {
    const res = await createVehicle(adminToken, {
      operationId: '64b1f0cccccccccccccccc01',
    });
    expect(res.status).toBe(400);
  });

  it('leaves all three null when they are not supplied — they are optional facts', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    expect(v.licenseClassId).toBeNull();
    expect(v.operationId).toBeNull();
    expect(v.insuranceCompanyId).toBeNull();
  });

  it('clears a reference when it is explicitly sent as null', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken, { operationId }));
    const res = await request(app)
      .patch(`/api/v1/fleet/vehicles/${v.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ operationId: null, version: v.version });
    expect(res.status).toBe(200);
    expect(data<FleetVehicleDto>(res).operationId).toBeNull();
  });

  it('REFUSES a vehicle with no branch — the API, not just the form', async () => {
    const n = vehicleCounter++;
    const res = await request(app)
      .post('/api/v1/fleet/vehicles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: `V${n}`,
        typeId,
        plateNumber: `س ص ${n}`,
        chassisNumber: `CH-${n}`,
        motorNumber: `MO-${n}`,
        joinedAt: '2024-01-01T00:00:00.000Z',
        licenseExpiresAt: '2027-01-01T00:00:00.000Z',
      });
    expect(res.status).toBe(400);
  });

  it('refuses an explicit null branch just as firmly', async () => {
    const res = await createVehicle(adminToken, { branchId: null });
    expect(res.status).toBe(400);
  });

  it('refuses a branch id that names no branch', async () => {
    const res = await createVehicle(adminToken, { branchId: '64b1f0cccccccccccccccc02' });
    expect(res.status).toBe(400);
  });

  it('refuses to null a branch on UPDATE — a vehicle cannot become branchless later', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const res = await request(app)
      .patch(`/api/v1/fleet/vehicles/${v.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ branchId: null, version: v.version });
    expect(res.status).toBe(400);
  });

  it('answers the create form with the default branch, resolved by NAME from live data', async () => {
    // The setting's default is «المهندسين»; this environment has no such branch, so the honest
    // answer is null plus the name that was looked for — never a guessed id.
    const res = await request(app)
      .get('/api/v1/fleet/vehicles/default-branch')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    const before = data<{ branchId: string | null; configuredName: string }>(res);
    expect(before.configuredName).toBe('المهندسين');
    expect(before.branchId).toBeNull();

    // Point the setting at a branch that DOES exist, and the same endpoint resolves it.
    // A REAL user id: the settings write stamps `updatedBy` as an ObjectId, so a placeholder
    // string fails inside BSON rather than in anything this test is about.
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
      key: FleetSettingKeys.DefaultBranchName,
      scope: 'organization',
      value: 'Branch A',
    });
    const after = await request(app)
      .get('/api/v1/fleet/vehicles/default-branch')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(data<{ branchId: string | null }>(after).branchId).toBe(branchAId);

    // Put it back: this is an ORGANIZATION setting, so leaving it pointed at Branch A would make
    // every later test in this file depend on the order this one happened to run in.
    await settingsService.set(ctx, {
      key: FleetSettingKeys.DefaultBranchName,
      scope: 'organization',
      value: 'المهندسين',
    });
  });

  it('a licence class moved between م and ت needs a new expiry date — and saves with one', async () => {
    // «لو غير فئة الترخيص من ت ل م او م ل ت يجيب انذار انه لازم يعدل تاريخ انتهاء الترخيص» —
    // «يمنع الحفظ».
    const m = await mkCatalogItem('licenseClass', 'وحدة الاختبار م', 'Test unit M');
    const t = await mkCatalogItem('licenseClass', 'وحدة الاختبار ت', 'Test unit T');
    const v = data<FleetVehicleDto>(await createVehicle(adminToken, { licenseClassId: m }));
    const patchVehicle = (body: Record<string, unknown>) =>
      request(app)
        .patch(`/api/v1/fleet/vehicles/${v.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ version: v.version, ...body });

    const oldDate = await patchVehicle({ licenseClassId: t, licenseExpiresAt: v.licenseExpiresAt });
    expect(oldDate.status).toBe(400);
    const noDate = await patchVehicle({ licenseClassId: t });
    expect(noDate.status).toBe(400);

    const renewed = await patchVehicle({
      licenseClassId: t,
      licenseExpiresAt: '2028-01-01T00:00:00.000Z',
    });
    expect(renewed.status).toBe(200);
    expect(data<FleetVehicleDto>(renewed).licenseClassId).toBe(t);
  });
});

describe('the vehicle license image', () => {
  const upload = (vehicleId: string, token: string, body: Buffer, name = 'license.png') =>
    request(app)
      .post(`/api/v1/fleet/vehicles/${vehicleId}/license-image`)
      .set('Authorization', `Bearer ${token}`)
      .attach('file', body, name);

  it('uploads, links the file to the vehicle, and publishes the fact', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const res = await upload(v.id, adminToken, PNG);
    expect(res.status).toBe(200);
    const updated = data<FleetVehicleDto>(res);
    expect(updated.licenseImage).not.toBeNull();
    expect(updated.licenseImage?.mime).toBe('image/png');
    await waitFor(() =>
      seenEvents.some(
        (e) =>
          e.name === FleetEvents.VehicleLicenseImageUploaded &&
          (e.payload as { vehicleId: string }).vehicleId === v.id,
      ),
    );
    expect(
      seenEvents.some(
        (e) =>
          e.name === FleetEvents.VehicleLicenseImageUploaded &&
          (e.payload as { vehicleId: string }).vehicleId === v.id,
      ),
    ).toBe(true);
  });

  it('serves the bytes with the stored content type', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    await upload(v.id, adminToken, PNG);
    const res = await request(app)
      .get(`/api/v1/fleet/vehicles/${v.id}/license-image`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('image/png');
    // Private document: no shared cache may keep it.
    expect(res.headers['cache-control']).toContain('no-store');
  });

  it('404s for a vehicle that has no image — absent is absent, not an empty body', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const res = await request(app)
      .get(`/api/v1/fleet/vehicles/${v.id}/license-image`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(404);
  });

  it('REJECTS a non-image: the file category is the authority, and it allows images only', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const res = await request(app)
      .post(`/api/v1/fleet/vehicles/${v.id}/license-image`)
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', Buffer.from('%PDF-1.4 not an image'), {
        filename: 'license.pdf',
        contentType: 'application/pdf',
      });
    expect(res.status).toBe(422);
    const after = await request(app)
      .get(`/api/v1/fleet/vehicles/${v.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(data<FleetVehicleDto>(after).licenseImage).toBeNull();
  });

  it('REJECTS an oversized image — the category caps it at 10 MB', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const res = await request(app)
      .post(`/api/v1/fleet/vehicles/${v.id}/license-image`)
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', Buffer.alloc(11 * 1024 * 1024, 1), {
        filename: 'huge.png',
        contentType: 'image/png',
      });
    expect(res.status).toBe(422);
  });

  it('refuses an upload with no file part instead of crashing on it', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const res = await request(app)
      .post(`/api/v1/fleet/vehicles/${v.id}/license-image`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(400);
  });

  it('a second upload REPLACES the scan — one current licence per vehicle', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const first = data<FleetVehicleDto>(await upload(v.id, adminToken, PNG));
    const second = data<FleetVehicleDto>(await upload(v.id, adminToken, PNG, 'newer.png'));
    expect(second.licenseImage).not.toBeNull();
    expect(second.licenseImage?.fileName).toBe('newer.png');
    // Same file GROUP (replace, not a new attachment), so the previous version is retrievable.
    expect(first.licenseImage?.fileId).toBeDefined();
  });

  it('deletes the image, keeps the VEHICLE, and publishes the removal', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    await upload(v.id, adminToken, PNG);
    const res = await request(app)
      .delete(`/api/v1/fleet/vehicles/${v.id}/license-image`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(data<FleetVehicleDto>(res).licenseImage).toBeNull();

    const still = await request(app)
      .get(`/api/v1/fleet/vehicles/${v.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(still.status).toBe(200);
    expect(data<FleetVehicleDto>(still).code).toBe(v.code);

    await waitFor(() =>
      seenEvents.some(
        (e) =>
          e.name === FleetEvents.VehicleLicenseImageDeleted &&
          (e.payload as { vehicleId: string }).vehicleId === v.id,
      ),
    );
    expect(
      seenEvents.some(
        (e) =>
          e.name === FleetEvents.VehicleLicenseImageDeleted &&
          (e.payload as { vehicleId: string }).vehicleId === v.id,
      ),
    ).toBe(true);
  });

  it('refuses to delete when there is nothing to delete', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const res = await request(app)
      .delete(`/api/v1/fleet/vehicles/${v.id}/license-image`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(409);
  });

  it('the FLEET grants alone are enough to read it — no platform file permission needed (§13)', async () => {
    // The branch operator holds the five fleetVehicle.* grants and NOTHING from the platform file
    // surface — no `file.view`, no `file.download`. That is the shape a real fleet role has, and
    // it must be able to see the image of a vehicle it owns; going through the generic download
    // path would 403 here for exactly the people the document belongs to.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken, { branchId: branchAId }));
    await upload(v.id, adminToken, PNG);
    const res = await request(app)
      .get(`/api/v1/fleet/vehicles/${v.id}/license-image`)
      .set('Authorization', `Bearer ${branchAToken}`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('image/png');
  });

  it('a reader may see the image but not change it — the vehicle grants govern (§13)', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken, { branchId: branchAId }));
    await upload(v.id, adminToken, PNG);
    // The branch operator holds fleetVehicle.view AND .edit, so it may do both here…
    expect((await upload(v.id, branchAToken, PNG)).status).toBe(200);
    // …but a vehicle OUTSIDE its branch scope is unreachable by either verb.
    const other = data<FleetVehicleDto>(await createVehicle(adminToken, { branchId: branchBId }));
    await upload(other.id, adminToken, PNG);
    expect(
      (
        await request(app)
          .get(`/api/v1/fleet/vehicles/${other.id}/license-image`)
          .set('Authorization', `Bearer ${branchAToken}`)
      ).status,
    ).toBe(404);
    expect((await upload(other.id, branchAToken, PNG)).status).toBe(404);
  });

  it('the platform file endpoints stay guarded — an out-of-scope caller cannot go around Fleet', async () => {
    // ADR-023 defence in depth: knowing the FILE id must be no better than knowing the vehicle id.
    const other = data<FleetVehicleDto>(await createVehicle(adminToken, { branchId: branchBId }));
    const withImage = data<FleetVehicleDto>(await upload(other.id, adminToken, PNG));
    const fileId = withImage.licenseImage?.fileId ?? '';
    expect(fileId).not.toBe('');
    for (const path of [
      `/api/v1/platform/files/${fileId}`,
      `/api/v1/platform/files/${fileId}/download`,
    ]) {
      const res = await request(app).get(path).set('Authorization', `Bearer ${branchAToken}`);
      expect([403, 404], path).toContain(res.status);
    }
  });

  it('is refused outright without a session', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    expect((await request(app).get(`/api/v1/fleet/vehicles/${v.id}/license-image`)).status).toBe(
      401,
    );
  });
});

describe('the vehicle license image fix (the wand)', () => {
  // A made-up «cut»: bytes that begin like a JPEG. The reader is a stand-in, as in the HR card tests.
  const CUT = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('made-up-cut')]);
  type Fix = { outcome: string; notWhole: boolean; vehicle: FleetVehicleDto };
  const reader = (
    answer: Awaited<ReturnType<NonNullable<NationalIdOcrProvider['cutVehicleLicence']>>>,
  ): NationalIdOcrProvider => ({
    id: 'test-reader',
    available: true,
    extract: () => Promise.resolve({}),
    cutVehicleLicence: () => Promise.resolve(answer),
  });
  const withPhoto = async (): Promise<FleetVehicleDto> => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    return data<FleetVehicleDto>(
      await request(app)
        .post(`/api/v1/fleet/vehicles/${v.id}/license-image`)
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('file', PNG, 'license.png'),
    );
  };
  const fix = (id: string) =>
    request(app)
      .post(`/api/v1/fleet/vehicles/${id}/license-image/fix`)
      .set('Authorization', `Bearer ${adminToken}`);

  afterAll(() => resetNationalIdOcrProvider());

  it('files the cut licence as the photo’s next version, and serves it at once', async () => {
    setNationalIdOcrProvider(reader({ status: 'found', image: CUT, turned: 90, notWhole: false }));
    const v = await withPhoto();
    const res = await fix(v.id);
    expect(res.status).toBe(200);
    const body = data<Fix>(res);
    expect(body.outcome).toBe('fixed');
    expect(body.vehicle.licenseImage?.mime).toBe('image/jpeg');
    expect(body.vehicle.licenseImage?.fileId).not.toBe(v.licenseImage?.fileId);
    const served = await request(app)
      .get(`/api/v1/fleet/vehicles/${v.id}/license-image`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(served.headers['content-type']).toContain('image/jpeg');
    expect(Buffer.from(served.body as Buffer).equals(CUT)).toBe(true);
  });

  it('says when part of the licence is outside the photo', async () => {
    setNationalIdOcrProvider(reader({ status: 'found', image: CUT, turned: 0, notWhole: true }));
    const v = await withPhoto();
    expect(data<Fix>(await fix(v.id))).toMatchObject({ outcome: 'fixed', notWhole: true });
  });

  it.each(['notFound', 'unavailable'] as const)(
    'changes nothing when the reader answers %s',
    async (status) => {
      setNationalIdOcrProvider(reader({ status }));
      const v = await withPhoto();
      const body = data<Fix>(await fix(v.id));
      expect(body.outcome).toBe(status);
      expect(body.vehicle.licenseImage?.fileId).toBe(v.licenseImage?.fileId);
    },
  );

  it('is unavailable when no reader is wired at all', async () => {
    resetNationalIdOcrProvider();
    const v = await withPhoto();
    expect(data<Fix>(await fix(v.id)).outcome).toBe('unavailable');
  });

  it('refuses a vehicle with no licence photo', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    expect((await fix(v.id)).status).toBe(409);
  });
});

describe('the driver license image', () => {
  const upload = (driverId: string, token: string, body: Buffer, name = 'license.png') =>
    request(app)
      .post(`/api/v1/fleet/drivers/${driverId}/license-image`)
      .set('Authorization', `Bearer ${token}`)
      .attach('file', body, name);

  const mkDriver = async (): Promise<FleetDriverProfileDto> => mkDriverProfile(await mkEmployee());

  it('uploads, links the file to the profile, and publishes the fact', async () => {
    const d = await mkDriver();
    const res = await upload(d.id, adminToken, PNG);
    expect(res.status).toBe(200);
    const updated = data<FleetDriverProfileDto>(res);
    expect(updated.licenseImage).not.toBeNull();
    expect(updated.licenseImage?.mime).toBe('image/png');
    await waitFor(() =>
      seenEvents.some(
        (e) =>
          e.name === FleetEvents.DriverLicenseImageUploaded &&
          (e.payload as { driverProfileId: string }).driverProfileId === d.id,
      ),
    );
    expect(
      seenEvents.some(
        (e) =>
          e.name === FleetEvents.DriverLicenseImageUploaded &&
          (e.payload as { employeeId: string }).employeeId === d.employeeId,
      ),
    ).toBe(true);
  });

  it('serves the bytes with the stored content type', async () => {
    const d = await mkDriver();
    await upload(d.id, adminToken, PNG);
    const res = await request(app)
      .get(`/api/v1/fleet/drivers/${d.id}/license-image`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('image/png');
    // Private document: no shared cache may keep it.
    expect(res.headers['cache-control']).toContain('no-store');
  });

  it('404s for a driver that has no image — absent is absent, not an empty body', async () => {
    const d = await mkDriver();
    const res = await request(app)
      .get(`/api/v1/fleet/drivers/${d.id}/license-image`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(404);
  });

  it('REJECTS a non-image: the file category is the authority, and it allows images only', async () => {
    const d = await mkDriver();
    const res = await request(app)
      .post(`/api/v1/fleet/drivers/${d.id}/license-image`)
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', Buffer.from('%PDF-1.4 not an image'), {
        filename: 'license.pdf',
        contentType: 'application/pdf',
      });
    expect(res.status).toBe(422);
    const after = await request(app)
      .get(`/api/v1/fleet/drivers/${d.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(data<FleetDriverProfileDto>(after).licenseImage).toBeNull();
  });

  it('refuses an upload with no file part instead of crashing on it', async () => {
    const d = await mkDriver();
    const res = await request(app)
      .post(`/api/v1/fleet/drivers/${d.id}/license-image`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(400);
  });

  it('REPLACES rather than accumulating — the profile points at ONE current scan', async () => {
    const d = await mkDriver();
    const first = data<FleetDriverProfileDto>(await upload(d.id, adminToken, PNG));
    const second = data<FleetDriverProfileDto>(await upload(d.id, adminToken, PNG));
    expect(second.licenseImage).not.toBeNull();
    // `fileService.replace` adds version n+1 to the SAME file group and hands back that new
    // version's id — so the link moves forward while the earlier scan survives as history. The
    // profile still holds exactly one reference, which is the invariant that matters here.
    expect(second.licenseImage?.fileId).not.toBe(first.licenseImage?.fileId);
    expect(
      (
        await request(app)
          .get(`/api/v1/fleet/drivers/${d.id}/license-image`)
          .set('Authorization', `Bearer ${adminToken}`)
      ).status,
    ).toBe(200);
  });

  it('deletes the link, publishes the fact, and then has nothing to serve', async () => {
    const d = await mkDriver();
    await upload(d.id, adminToken, PNG);
    const res = await request(app)
      .delete(`/api/v1/fleet/drivers/${d.id}/license-image`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(data<FleetDriverProfileDto>(res).licenseImage).toBeNull();
    expect(
      (
        await request(app)
          .get(`/api/v1/fleet/drivers/${d.id}/license-image`)
          .set('Authorization', `Bearer ${adminToken}`)
      ).status,
    ).toBe(404);
    await waitFor(() =>
      seenEvents.some(
        (e) =>
          e.name === FleetEvents.DriverLicenseImageDeleted &&
          (e.payload as { driverProfileId: string }).driverProfileId === d.id,
      ),
    );
    expect(
      seenEvents.some(
        (e) =>
          e.name === FleetEvents.DriverLicenseImageDeleted &&
          (e.payload as { fileId: string | null }).fileId === null,
      ),
    ).toBe(true);
  });

  it('refuses to delete when there is nothing to delete', async () => {
    const d = await mkDriver();
    const res = await request(app)
      .delete(`/api/v1/fleet/drivers/${d.id}/license-image`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(409);
  });

  it('leaves the licence FACTS alone when the scan goes', async () => {
    const d = await mkDriver();
    await upload(d.id, adminToken, PNG);
    const after = data<FleetDriverProfileDto>(
      await request(app)
        .delete(`/api/v1/fleet/drivers/${d.id}/license-image`)
        .set('Authorization', `Bearer ${adminToken}`),
    );
    expect(after.licenseNumber).toBe(d.licenseNumber);
    expect(after.licenseExpiresAt).toBe(d.licenseExpiresAt);
    expect(after.specializationId).toBe(d.specializationId);
  });

  it('managing the scan needs fleetDriver.manage — the vehicle grants do not carry over', async () => {
    // The branch operator holds the five fleetVehicle.* grants and nothing from the driver
    // surface. Being trusted with cars is not being trusted with a person's identity document.
    const d = await mkDriver();
    expect((await upload(d.id, branchAToken, PNG)).status).toBe(403);
    await upload(d.id, adminToken, PNG);
    expect(
      (
        await request(app)
          .delete(`/api/v1/fleet/drivers/${d.id}/license-image`)
          .set('Authorization', `Bearer ${branchAToken}`)
      ).status,
    ).toBe(403);
  });

  it('the platform file endpoints stay guarded — nobody goes around Fleet (ADR-023)', async () => {
    // Knowing the FILE id must be no better than knowing the driver id: the fleet authorizer is
    // asked again on the platform's own file routes, and a caller with no fleet grant is refused.
    const d = await mkDriver();
    const withImage = data<FleetDriverProfileDto>(await upload(d.id, adminToken, PNG));
    const fileId = withImage.licenseImage?.fileId ?? '';
    expect(fileId).not.toBe('');
    const noPermToken = await login('noperm@ecms.local');
    for (const path of [
      `/api/v1/platform/files/${fileId}`,
      `/api/v1/platform/files/${fileId}/download`,
    ]) {
      const res = await request(app).get(path).set('Authorization', `Bearer ${noPermToken}`);
      expect([403, 404], path).toContain(res.status);
    }
  });

  it('is refused outright without a session', async () => {
    const d = await mkDriver();
    expect((await request(app).get(`/api/v1/fleet/drivers/${d.id}/license-image`)).status).toBe(
      401,
    );
  });
});

describe('who is on the drivers registry — the org chart, not a list Fleet keeps', () => {
  // The failure this replaced: membership WAS the profile, and the only thing that could create
  // one was an endpoint no screen had called since PR #257. So «الحركة» showed nothing however
  // many drivers the company hired, and an empty registry looked exactly like an empty fleet.

  it('a driving seat puts you on it — with a profile, or with none recorded yet', async () => {
    const recorded = await mkEmployee();
    const enrolled = await mkDriverProfile(recorded);
    const notYetRecorded = await mkEmployee();

    // Narrowed by id rather than read off a page, so the assertion cannot turn on how many
    // employees the rest of this file happens to have created before it.
    const rows = data<FleetDriverRowDto[]>(
      await request(app)
        .get('/api/v1/fleet/drivers')
        .query({ employeeIds: [recorded, notYetRecorded].join(','), pageSize: MAX_PAGE_SIZE })
        .set('Authorization', `Bearer ${adminToken}`),
    );
    expect(rows.map((row) => row.employeeId).sort()).toEqual([recorded, notYetRecorded].sort());

    const withProfile = rows.find((row) => row.employeeId === recorded);
    expect(withProfile?.profile?.id, 'what Fleet has recorded is on the row').toBe(enrolled.id);

    // The whole point: a driver Fleet knows nothing about is still a driver, and null says
    // "nothing recorded yet" rather than inventing a licence nobody entered.
    const bare = rows.find((row) => row.employeeId === notYetRecorded);
    expect(
      bare,
      'an employed driver is on the registry before anyone records a licence',
    ).toBeDefined();
    expect(bare?.profile).toBeNull();
  });

  it('and somebody who has left the company is not on it', async () => {
    // Written against the employee record rather than an event, because that is what the roster
    // reads: the by-job-titles seam keeps only the employed statuses. Fleet's `hr.employee.exited`
    // subscriber deactivates its own profile and cannot touch HR's status — two separate effects
    // of one departure, and this is the HR half.
    const employeeId = await mkEmployee();
    await mkDriverProfile(employeeId);
    await EmployeeModel.updateOne(
      { _id: new Types.ObjectId(employeeId) },
      { $set: { status: 'exited' } },
    );

    const res = await request(app)
      .get('/api/v1/fleet/drivers')
      .query({ employeeIds: employeeId, pageSize: MAX_PAGE_SIZE })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(data<FleetDriverRowDto[]>(res)).toHaveLength(0);
  });

  it('and a seat that requires no driving test is not on it', async () => {
    const clerk = await request(app)
      .post('/api/v1/platform/job-titles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'FL-CLK', name: { ar: 'كاتب', en: 'Clerk' }, jobGrade: 'G1' });
    expect(clerk.status).toBe(201);
    const employeeId = await mkEmployee({
      jobTitleId: (clerk.body as { data: { id: string } }).data.id,
    });

    const res = await request(app)
      .get('/api/v1/fleet/drivers')
      .query({ employeeIds: employeeId, pageSize: MAX_PAGE_SIZE })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(data<FleetDriverRowDto[]>(res)).toHaveLength(0);
  });

  it('a driver with nothing recorded matches no fleet-owned filter', async () => {
    // Not an omission: "licences expiring before March" is not a question about a licence that was
    // never entered, and answering it with those rows would bury the ones that really do expire.
    const notYetRecorded = await mkEmployee();
    const filtered = await request(app)
      .get('/api/v1/fleet/drivers')
      .query({
        employeeIds: notYetRecorded,
        isActive: 'true',
        pageSize: MAX_PAGE_SIZE,
      })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(filtered.status).toBe(200);
    expect(data<FleetDriverRowDto[]>(filtered)).toHaveLength(0);
  });
});

describe('the drivers list filters narrow SERVER-side', () => {
  it('filters on the fleet-owned area, and on whether a scan is on file', async () => {
    const scanEmployee = await mkEmployee();
    const noScanEmployee = await mkEmployee();
    const withScan = await mkDriverProfile(scanEmployee);
    const withoutScan = await mkDriverProfile(noScanEmployee);
    /**
     * NARROWED TO THESE TWO PEOPLE, so the assertion is about the FILTER and not about which page
     * they land on.
     *
     * The registry opens on «كود الموظف» now, and this suite creates drivers throughout — so
     * asking for «every driver with no scan, first hundred» stopped being a question these two
     * were reliably in the answer to. Naming them keeps the test about `hasLicenseImage`.
     */
    const bothOf = { employeeIds: [scanEmployee, noScanEmployee].join(',') };
    const area = `AREA-${withScan.id.slice(-6)}`;
    await request(app)
      .patch(`/api/v1/fleet/drivers/${withScan.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ area, version: withScan.version });
    await request(app)
      .post(`/api/v1/fleet/drivers/${withScan.id}/license-image`)
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', PNG, 'license.png');

    const byArea = await request(app)
      .get('/api/v1/fleet/drivers')
      .query({ ...bothOf, area, pageSize: 100 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(byArea.status).toBe(200);
    const areaIds = data<FleetDriverRowDto[]>(byArea).map((row) => row.profile?.id);
    expect(areaIds).toContain(withScan.id);
    expect(areaIds).not.toContain(withoutScan.id);

    const withImage = await request(app)
      .get('/api/v1/fleet/drivers')
      .query({ ...bothOf, hasLicenseImage: 'true', pageSize: 100 })
      .set('Authorization', `Bearer ${adminToken}`);
    const withImageIds = data<FleetDriverRowDto[]>(withImage).map((row) => row.profile?.id);
    expect(withImageIds).toContain(withScan.id);
    expect(withImageIds).not.toContain(withoutScan.id);

    // `$ne: null` rather than `$exists`, so a profile stored before the field existed (no key at
    // all) lands in this bucket alongside one explicitly set to null, instead of vanishing from
    // both answers. Every row here is API-created, so this asserts the null half; the absent half
    // is covered by the mapper's unit test, where a keyless row can actually be constructed.
    const withoutImage = await request(app)
      .get('/api/v1/fleet/drivers')
      .query({ ...bothOf, hasLicenseImage: 'false', pageSize: 100 })
      .set('Authorization', `Bearer ${adminToken}`);
    const withoutImageIds = data<FleetDriverRowDto[]>(withoutImage).map((row) => row.profile?.id);
    expect(withoutImageIds).toContain(withoutScan.id);
    expect(withoutImageIds).not.toContain(withScan.id);
  });

  it('refuses a filter the list does not implement rather than ignoring it', async () => {
    // `governorate` is HR's fact. The fleet list says so with a 400 instead of accepting the
    // parameter and returning an unfiltered page — the browser is expected to ask HR and come
    // back with `employeeIds`, which is the test below.
    const res = await request(app)
      .get('/api/v1/fleet/drivers')
      .query({ governorate: 'الجيزة' })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(400);
  });
});

describe('the HR half of the drivers filter — two server-side queries, joined by id', () => {
  it('HR filters on governorate and phone, and Fleet narrows on the ids it returns', async () => {
    const marker = `G${Date.now().toString().slice(-6)}`;
    const phone = `0109${String(nidCounter).padStart(7, '0')}`;
    const targetEmployee = await mkEmployee({ governorate: marker, phone });
    const otherEmployee = await mkEmployee({ governorate: `${marker}-other` });
    const target = await mkDriverProfile(targetEmployee);
    const other = await mkDriverProfile(otherEmployee);

    // ① HR answers the HR question, on HR's own endpoint, with HR's own permission.
    const byGovernorate = await request(app)
      .get('/api/v1/hr/employees')
      .query({ governorate: marker, pageSize: 100 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(byGovernorate.status).toBe(200);
    const govIds = data<{ id: string }[]>(byGovernorate).map((e) => e.id);
    expect(govIds).toContain(targetEmployee);
    // The regex is a substring match, so the deliberately-similar `${marker}-other` is included —
    // what matters is that a governorate NOT matching the term is out.
    expect(govIds).not.toContain(await mkEmployee({ governorate: 'محافظة أخرى تماما' }));

    const byPhone = await request(app)
      .get('/api/v1/hr/employees')
      .query({ phone, pageSize: 100 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(byPhone.status).toBe(200);
    const phoneIds = data<{ id: string }[]>(byPhone).map((e) => e.id);
    expect(phoneIds).toEqual([targetEmployee]);

    // ② Fleet narrows on its OWN column using those ids — no query into HR anywhere.
    const drivers = await request(app)
      .get('/api/v1/fleet/drivers')
      .query({ employeeIds: targetEmployee, pageSize: 100 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(drivers.status).toBe(200);
    const ids = data<FleetDriverRowDto[]>(drivers).map((row) => row.profile?.id);
    expect(ids).toEqual([target.id]);
    expect(ids).not.toContain(other.id);
  });

  it('HR still filters on name, code, job title and branch — nothing was reinvented', async () => {
    // Arabic LETTERS only, with no counter spliced in: `fullNameAr` is validated by `arabicName`,
    // which rejects an ASCII digit and an Arabic-Indic one alike. Every other employee in this
    // file is 'سائق اختبار', so this name is distinctive without needing to be generated.
    const name = 'سائق فريد للبحث';
    const employeeId = await mkEmployee({ fullNameAr: name });
    const byName = await request(app)
      .get('/api/v1/hr/employees')
      .query({ search: name, pageSize: 100 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(data<{ id: string }[]>(byName).map((e) => e.id)).toContain(employeeId);

    const byBranchAndTitle = await request(app)
      .get('/api/v1/hr/employees')
      .query({ branchId: branchAId, jobTitleId: jobTitleAId, pageSize: 100 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(byBranchAndTitle.status).toBe(200);
    expect(data<{ id: string }[]>(byBranchAndTitle).map((e) => e.id)).toContain(employeeId);
  });

  it('REFUSES more ids than one HR page rather than silently keeping the first 100', async () => {
    const ids = (n: number): string =>
      Array.from({ length: n }, (_, i) => `64b1f0dddddddddddd${String(i).padStart(6, '0')}`).join(
        ',',
      );
    const ok = await request(app)
      .get('/api/v1/fleet/drivers')
      .query({ employeeIds: ids(100), pageSize: 25 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(ok.status).toBe(200);
    // 101 is a 400, not a truncated `$in`: a filter that quietly drops ids returns a short list
    // that looks complete, which is the one outcome worse than refusing.
    const tooMany = await request(app)
      .get('/api/v1/fleet/drivers')
      .query({ employeeIds: ids(101), pageSize: 25 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(tooMany.status).toBe(400);
  });

  it('an employeeIds filter matching nobody returns nothing, not everything', async () => {
    const res = await request(app)
      .get('/api/v1/fleet/drivers')
      .query({ employeeIds: '64b1f0dddddddddddddddd99', pageSize: 25 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(data<FleetDriverRowDto[]>(res)).toHaveLength(0);
  });
});

describe('the registry filters narrow SERVER-side', () => {
  let licenseClassId: string;
  let operationId: string;
  let insuranceCompanyId: string;
  let target: FleetVehicleDto;

  beforeAll(async () => {
    licenseClassId = await mkCatalogItem('licenseClass', 'فئة الفلترة', 'Filter class');
    operationId = await mkCatalogItem('operation', 'تشغيل الفلترة', 'Filter operation');
    insuranceCompanyId = await mkCatalogItem('insuranceCompany', 'تأمين الفلترة', 'Filter insurer');
    target = data<FleetVehicleDto>(
      await createVehicle(adminToken, {
        licenseClassId,
        operationId,
        insuranceCompanyId,
        branchId: branchBId,
      }),
    );
    // A decoy carrying none of them, so a filter that does nothing would fail below.
    await createVehicle(adminToken, { branchId: branchBId });
  });

  const list = async (query: Record<string, string>): Promise<FleetVehicleDto[]> => {
    const res = await request(app)
      .get('/api/v1/fleet/vehicles')
      .query({ pageSize: 100, ...query })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    return data<FleetVehicleDto[]>(res);
  };

  it('filters by each catalog reference', async () => {
    for (const [key, value] of [
      ['licenseClassId', licenseClassId],
      ['operationId', operationId],
      ['insuranceCompanyId', insuranceCompanyId],
    ] as const) {
      const items = await list({ [key]: value });
      expect(
        items.map((v) => v.id),
        key,
      ).toEqual([target.id]);
    }
  });

  it('filters by each identifier on its own', async () => {
    for (const [key, value] of [
      ['code', target.code],
      ['plateNumber', target.plateNumber],
      ['chassisNumber', target.chassisNumber],
      ['motorNumber', target.motorNumber],
    ] as const) {
      const items = await list({ [key]: value });
      expect(
        items.map((v) => v.id),
        key,
      ).toEqual([target.id]);
    }
  });

  // ── The vehicle-code picker, on the registry itself ────────────────────────
  //
  // `code` was this page's substring box; the picker that replaced it is EXACT and takes several.
  // `search` keeps substring — over code, plate, chassis and motor at once — so nothing lost a
  // capability, it moved to the control that already had it. Both are asserted together below,
  // because the pair is the point.

  it('names ONE car exactly, and several as an OR', async () => {
    const other = data<FleetVehicleDto>(await createVehicle(adminToken, { branchId: branchBId }));
    expect((await list({ vehicleCodes: target.code })).map((v) => v.id)).toEqual([target.id]);
    const both = (await list({ vehicleCodes: `${target.code},${other.code}` })).map((v) => v.id);
    expect(both.sort()).toEqual([target.id, other.id].sort());
  });

  it('reads the separators an operator types, and a repeat as one car', async () => {
    const other = data<FleetVehicleDto>(await createVehicle(adminToken, { branchId: branchBId }));
    const pair = [target.id, other.id].sort();
    for (const written of [
      `${target.code},${other.code}`,
      `${target.code} - ${other.code}`,
      `  ${target.code} ,  ${other.code}  `,
      `${target.code},${other.code},${target.code}`,
    ]) {
      expect((await list({ vehicleCodes: written })).map((v) => v.id).sort(), written).toEqual(
        pair,
      );
    }
  });

  it('is EXACT where `search` is substring — the two answer different questions', async () => {
    // A strict prefix of a real code: `search` finds the car, the picker finds nothing. This is
    // the whole reason the substring capability moved rather than being deleted.
    const prefix = target.code.slice(0, Math.max(1, target.code.length - 1));
    expect((await list({ search: prefix })).map((v) => v.id)).toContain(target.id);
    expect(await list({ vehicleCodes: prefix })).toEqual([]);
  });

  it('narrows to NOTHING for a code no car carries', async () => {
    expect(await list({ vehicleCodes: 'NO-SUCH-CODE' })).toEqual([]);
  });

  it('composes with the other filters, and does not disturb them', async () => {
    expect(
      (await list({ vehicleCodes: target.code, operationId, branchId: branchBId })).map(
        (v) => v.id,
      ),
    ).toEqual([target.id]);
    // A real code with someone else's operation matches nothing — still an AND across axes.
    const stranger = await mkCatalogItem('operation', 'تشغيل آخر', 'Other operation');
    expect(await list({ vehicleCodes: target.code, operationId: stranger })).toEqual([]);
  });

  it('pages and sorts the NARROWED set', async () => {
    const a = data<FleetVehicleDto>(await createVehicle(adminToken, { branchId: branchBId }));
    const b = data<FleetVehicleDto>(await createVehicle(adminToken, { branchId: branchBId }));
    const codes = `${a.code},${b.code}`;
    const asc = (await list({ vehicleCodes: codes, sortBy: 'code', sortDir: 'asc' })).map(
      (v) => v.code,
    );
    expect(asc.length).toBe(2);
    expect([...asc].sort()).toEqual(asc);
    const desc = (await list({ vehicleCodes: codes, sortBy: 'code', sortDir: 'desc' })).map(
      (v) => v.code,
    );
    expect(desc).toEqual([...asc].reverse());

    const page1 = await request(app)
      .get('/api/v1/fleet/vehicles')
      .query({ vehicleCodes: codes, sortBy: 'code', sortDir: 'asc', page: 1, pageSize: 1 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect((page1.body as { meta: PageMeta }).meta.totalItems).toBe(2);
    expect(data<FleetVehicleDto[]>(page1).map((v) => v.code)).toEqual([asc[0]]);
  });

  it('still honours the deprecated substring `code`, for a link saved before the picker', async () => {
    expect((await list({ code: target.code })).map((v) => v.id)).toEqual([target.id]);
  });

  it('ANDs the identifier filters — two conditions narrow further, they do not widen', async () => {
    expect(
      (await list({ code: target.code, chassisNumber: target.chassisNumber })).map((v) => v.id),
    ).toEqual([target.id]);
    // A real code with someone else's chassis matches nothing, which `search` could never express.
    expect(await list({ code: target.code, chassisNumber: 'CH-NOT-A-MATCH' })).toEqual([]);
  });

  it('combines a catalog filter with a branch filter', async () => {
    expect((await list({ operationId, branchId: branchBId })).map((v) => v.id)).toEqual([
      target.id,
    ]);
    expect(await list({ operationId, branchId: branchAId })).toEqual([]);
  });

  it('treats a filter term as TEXT, not as a pattern', async () => {
    // A regex metacharacter must match literally; escaping it is what stops `.*` listing the fleet.
    expect(await list({ code: '.*' })).toEqual([]);
  });
});

// ── the two ledgers, against a real database ───────────────────────────────
//
// The split between what the company pays and what a driver pays is now DATA — a side on the
// violation type — and the server is what enforces it. These prove the enforcement, the atomic
// batch the drivers' bar files, and that a collected tick is actually stored.
describe('violations: two sides, one batch, and a collected flag that persists', () => {
  const typeIdByName = async (name: string): Promise<string> => {
    const res = await request(app)
      .get('/api/v1/fleet/catalog-items')
      .query({ kind: 'violationType', pageSize: 50 })
      .set('Authorization', `Bearer ${adminToken}`);
    const item = data<FleetCatalogItemDto[]>(res).find((i) => i.name.ar === name);
    if (item === undefined) throw new Error(`violationType ${name} not found`);
    return item.id;
  };

  it('seeds four DRIVER types and five COMPANY ones, each narrowable on its own', async () => {
    const side = async (violationSide: string): Promise<string[]> => {
      const res = await request(app)
        .get('/api/v1/fleet/catalog-items')
        .query({ kind: 'violationType', violationSide, pageSize: 50 })
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      return data<FleetCatalogItemDto[]>(res).map((i) => i.name.ar);
    };
    const drivers = await side('driver');
    expect(drivers.sort()).toEqual(['تليفون', 'حزام', 'سرعة', 'عكس'].sort());
    const company = await side('company');
    expect(company, 'the company vocabulary').toContain('رسوم قضائية');
    expect(company, 'and never a driver fine').not.toContain('سرعة');
  });

  it('refuses a DRIVER type filed as a company statement, and the reverse', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const speeding = await typeIdByName('سرعة');
    const courtFees = await typeIdByName('رسوم قضائية');

    // The dropdown never offers this pair; the server is what makes that true of the DATA.
    const wrongWay = await request(app)
      .post('/api/v1/fleet/violations/vehicle')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ vehicleId: v.id, year: 2026, violationTypeId: speeding, count: 1, unitValue: 100 });
    // A ValidationError from the service — 400, the same shape every other business refusal has.
    expect(wrongWay.status, 'a driver fine is not the company statement').toBe(400);

    const alsoWrong = await request(app)
      .post('/api/v1/fleet/violations/driver')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        vehicleId: v.id,
        date: '2026-02-01',
        driverEmployeeId: await someDriver(),
        violationTypeId: courtFees,
        amount: 100,
      });
    expect(alsoWrong.status, 'nor the company fee a driver’s').toBe(400);
  });

  it('files a whole batch of driver fines in one request', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const driver = await someDriver();
    await mkDriverProfile(driver).catch(() => undefined);
    const res = await request(app)
      .post('/api/v1/fleet/violations/driver/batch')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        vehicleId: v.id,
        rows: [
          {
            date: '2026-02-01',
            driverEmployeeId: driver,
            violationTypeId: await typeIdByName('سرعة'),
            amount: 400,
          },
          {
            date: '2026-02-02',
            driverEmployeeId: driver,
            violationTypeId: await typeIdByName('حزام'),
            amount: 300,
          },
        ],
      });
    expect(res.status).toBe(201);
    expect(data<FleetViolationDto[]>(res)).toHaveLength(2);

    const listed = await request(app)
      .get('/api/v1/fleet/violations')
      .query({ kind: 'driver', vehicleId: v.id, pageSize: 50 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(data<FleetViolationDto[]>(listed)).toHaveLength(2);
  });

  it('stores NOTHING when one row of the batch is bad', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const driver = await someDriver();
    const res = await request(app)
      .post('/api/v1/fleet/violations/driver/batch')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        vehicleId: v.id,
        rows: [
          {
            date: '2026-02-01',
            driverEmployeeId: driver,
            violationTypeId: await typeIdByName('سرعة'),
            amount: 400,
          },
          // A company type in a driver batch — the whole stack must be refused, not trimmed.
          {
            date: '2026-02-02',
            driverEmployeeId: driver,
            violationTypeId: await typeIdByName('رسوم خدمة'),
            amount: 300,
          },
        ],
      });
    expect(res.status).toBe(400);

    const listed = await request(app)
      .get('/api/v1/fleet/violations')
      .query({ kind: 'driver', vehicleId: v.id, pageSize: 50 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(data<FleetViolationDto[]>(listed), 'not even the good row got through').toHaveLength(0);
  });

  it('persists a collected tick, and takes it back', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const created = await request(app)
      .post('/api/v1/fleet/violations/vehicle')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        vehicleId: v.id,
        year: 2026,
        violationTypeId: await typeIdByName('رسوم خدمة'),
        count: 1,
        unitValue: 500,
      });
    const row = data<FleetViolationDto>(created);
    expect(row.collected, 'a fine starts uncollected').toBe(false);

    const ticked = await request(app)
      .patch(`/api/v1/fleet/violations/${row.id}/collected`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ collected: true, version: row.version });
    expect(ticked.status).toBe(200);
    expect(data<FleetViolationDto>(ticked).collected).toBe(true);

    // Read it back from the LIST, not from the write's own answer.
    const listed = await request(app)
      .get('/api/v1/fleet/violations')
      .query({ vehicleId: v.id, pageSize: 50 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(data<FleetViolationDto[]>(listed).find((r) => r.id === row.id)?.collected).toBe(true);

    const back = await request(app)
      .patch(`/api/v1/fleet/violations/${row.id}/collected`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ collected: false, version: data<FleetViolationDto>(ticked).version });
    expect(data<FleetViolationDto>(back).collected).toBe(false);
  });

  it('a collected fine leaves the three totals, but not the collected TALLY', async () => {
    // «تخرج من إجمالى الشركة و إجمالى السائقين و إجمالى المخالفات». The board is read as the
    // outstanding balance, so a settled row stops counting toward what is owed — while
    // rowCount/collectedCount go on counting, because they are what the group's tick, its green
    // tint and the «الحالة» filter are computed from.
    //
    // They count the COMPANY's rows only, and that is the same sentence read twice: they describe
    // what the group tick SETS, and that tick settles the company's statement alone.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const driver = await someDriver();
    await mkDriverProfile(driver).catch(() => undefined);
    const statement = data<FleetViolationDto>(
      await request(app)
        .post('/api/v1/fleet/violations/vehicle')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          vehicleId: v.id,
          year: 2026,
          violationTypeId: await typeIdByName('رسوم خدمة'),
          count: 3,
          unitValue: 100,
        }),
    );
    const fine = data<FleetViolationDto>(
      await request(app)
        .post('/api/v1/fleet/violations/driver')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          vehicleId: v.id,
          date: '2026-05-06',
          driverEmployeeId: driver,
          violationTypeId: await typeIdByName('سرعة'),
          amount: 250,
        }),
    );

    const group = async (): Promise<FleetViolationRollupDto> => {
      const res = await request(app)
        .get('/api/v1/fleet/violations/rollup')
        .query({ year: 2026, vehicleId: v.id })
        .set('Authorization', `Bearer ${adminToken}`);
      const row = data<FleetViolationRollupDto[]>(res).find((r) => r.year === 2026);
      if (row === undefined) throw new Error('the group vanished from the rollup');
      return row;
    };

    const before = await group();
    expect(
      [before.vehicleCount, before.vehicleAmount, before.driverCount, before.driverAmount],
      'nothing is collected yet, so everything counts',
    ).toEqual([3, 300, 1, 250]);
    expect([before.totalCount, before.totalAmount]).toEqual([4, 550]);
    // BOTH rows in the tally: these two are what the board's group tick sets, and that tick
    // settles the whole block — the statement row and the driver's fine on the same car and year.
    expect([before.collectedCount, before.rowCount]).toEqual([0, 2]);

    // Tick the DRIVER fine only — a partly-settled group is the case a client cannot compute for
    // itself, because the DTO carries no collected money.
    await request(app)
      .patch(`/api/v1/fleet/violations/${fine.id}/collected`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ collected: true, version: fine.version });

    const half = await group();
    // THE LINE IS UNMOVED — «كل الارقام بتاعت العربيه تفضل موجوده متتحولش ل صفر». A tick is a
    // statement about payment, not a delete, so the row goes on saying what the year came to.
    expect(
      [half.vehicleCount, half.vehicleAmount, half.driverCount, half.driverAmount],
      'the figures on the row do not move when a fine is ticked',
    ).toEqual([3, 300, 1, 250]);
    expect([half.totalCount, half.totalAmount]).toEqual([4, 550]);
    // …and the OUTSTANDING half, which is what the board's footer adds up, drops by that fine
    // alone — per row, not per car, which is why a half-settled group still owes its other half.
    expect(
      [half.outstandingVehicleAmount, half.outstandingDriverAmount, half.outstandingTotalAmount],
      'only the settled fine leaves the running totals',
    ).toEqual([300, 0, 300]);
    expect(
      [half.collectedCount, half.rowCount],
      'one of the two is settled, which is what «بعضها» on the board means',
    ).toEqual([1, 2]);
    // THE COUNTS FALL WITH THE MONEY. «لما باجى اطبع ... انا عاوز الجدول يجيب اللى مخلصش بس يعنى
    // هيبقوا 3 كدا مش 8» — the printed sheet's table reports the outstanding fines, so the count
    // beside the outstanding money has to be the count OF it, or the document contradicts itself.
    expect(
      [half.outstandingVehicleCount, half.outstandingDriverCount, half.outstandingTotalCount],
      'the statement’s three fines are still owed; the driver’s one is not',
    ).toEqual([3, 0, 3]);

    // Now the statement row too: a fully-settled group owes nothing and says so.
    await request(app)
      .patch(`/api/v1/fleet/violations/${statement.id}/collected`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ collected: true, version: statement.version });

    const done = await group();
    expect(
      [done.vehicleCount, done.vehicleAmount, done.driverCount, done.driverAmount],
      'the car’s own figures are exactly what they always were',
    ).toEqual([3, 300, 1, 250]);
    expect([done.totalCount, done.totalAmount]).toEqual([4, 550]);
    expect(
      [done.outstandingVehicleAmount, done.outstandingDriverAmount, done.outstandingTotalAmount],
      'and NOW there is nothing left to chase — the footer loses the car entirely',
    ).toEqual([0, 0, 0]);
    expect(
      [done.collectedCount, done.rowCount],
      'NOW the group reports itself fully collected — the green tint depends on it',
    ).toEqual([2, 2]);
    expect(
      [done.outstandingVehicleCount, done.outstandingDriverCount, done.outstandingTotalCount],
      'and the printed sheet would list nothing at all for this car',
    ).toEqual([0, 0, 0]);

    // UNTICKING brings the money back. A tick is a statement about payment, not a delete.
    const ticked = data<FleetViolationDto[]>(
      await request(app)
        .get('/api/v1/fleet/violations')
        .query({ vehicleId: v.id, pageSize: 50 })
        .set('Authorization', `Bearer ${adminToken}`),
    );
    const again = ticked.find((r) => r.id === statement.id);
    await request(app)
      .patch(`/api/v1/fleet/violations/${statement.id}/collected`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ collected: false, version: again?.version ?? 1 });
    const back = await group();
    expect(
      [back.vehicleCount, back.vehicleAmount],
      'the row never changed, so there is nothing to bring back there',
    ).toEqual([3, 300]);
    expect(
      back.outstandingVehicleAmount,
      'and the statement is owed again — untick is what the footer answers to',
    ).toBe(300);
  });

  it('moves a filed statement row to another CAR and another YEAR', async () => {
    // The commonest correction on this screen is the car or the year: a statement arrives naming
    // one plate and is keyed against another, or lands in the wrong year. Both were once frozen
    // once filed, so the only way back was to delete the row and re-file it — which throws away
    // the row's history to fix a typo.
    const from = data<FleetVehicleDto>(await createVehicle(adminToken));
    const to = data<FleetVehicleDto>(await createVehicle(adminToken));
    const created = await request(app)
      .post('/api/v1/fleet/violations/vehicle')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        vehicleId: from.id,
        year: 2026,
        violationTypeId: await typeIdByName('رسوم خدمة'),
        count: 2,
        unitValue: 250,
      });
    const row = data<FleetViolationDto>(created);

    const moved = await request(app)
      .patch(`/api/v1/fleet/violations/${row.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: row.version, vehicleId: to.id, year: 2024 });
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);

    // Read it back from the LIST, and from the car it LEFT as well — a move that only added is
    // not a move.
    const there = await request(app)
      .get('/api/v1/fleet/violations')
      .query({ vehicleId: to.id, year: 2024, pageSize: 50 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(
      data<FleetViolationDto[]>(there).map((r) => r.id),
      'filed under the new car',
    ).toContain(row.id);
    const gone = await request(app)
      .get('/api/v1/fleet/violations')
      .query({ vehicleId: from.id, pageSize: 50 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(
      data<FleetViolationDto[]>(gone).map((r) => r.id),
      'and no longer under the old',
    ).not.toContain(row.id);
    // The amount is still the row's own arithmetic — moving a fine does not re-price it.
    expect(data<FleetViolationDto[]>(there).find((r) => r.id === row.id)?.amount).toBe(500);
  });

  it('refuses a year on a DRIVER row, and a car the registry does not have', async () => {
    // A driver fine's period is its DATE; its `year` is null and stays null, so accepting one
    // would store a second, competing answer to «which year is this in?».
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const driver = await someDriver();
    await mkDriverProfile(driver).catch(() => undefined);
    const created = await request(app)
      .post('/api/v1/fleet/violations/driver')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        vehicleId: v.id,
        date: '2026-03-04',
        driverEmployeeId: driver,
        violationTypeId: await typeIdByName('سرعة'),
        amount: 300,
      });
    const row = data<FleetViolationDto>(created);

    const withYear = await request(app)
      .patch(`/api/v1/fleet/violations/${row.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: row.version, year: 2024 });
    expect(withYear.status, 'a driver row has no year to correct').toBe(400);

    const bogusCar = await request(app)
      .patch(`/api/v1/fleet/violations/${row.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: row.version, vehicleId: '000000000000000000000000' });
    expect(bogusCar.status, 'the registry is asked before the write').toBe(404);

    // Neither refusal left anything behind.
    const after = await request(app)
      .get('/api/v1/fleet/violations')
      .query({ vehicleId: v.id, pageSize: 50 })
      .set('Authorization', `Bearer ${adminToken}`);
    const still = data<FleetViolationDto[]>(after).find((r) => r.id === row.id);
    expect(still?.year, 'still no year').toBeNull();
    expect(still?.vehicleId, 'still the car it was filed against').toBe(v.id);
  });

  it('rolls a car’s YEARS up separately, and narrows to one when asked', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const type = await typeIdByName('رسوم خدمة');
    for (const [year, count] of [
      [2025, 2],
      [2026, 3],
    ] as const) {
      await request(app)
        .post('/api/v1/fleet/violations/vehicle')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ vehicleId: v.id, year, violationTypeId: type, count, unitValue: 100 });
    }

    const all = await request(app)
      .get('/api/v1/fleet/violations/rollup')
      .query({ vehicleId: v.id })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(all.status).toBe(200);
    const years = data<{ year: number; vehicleAmount: number }[]>(all);
    expect(
      years.map((r) => r.year),
      'newest first, and NOT folded together',
    ).toEqual([2026, 2025]);
    expect(years[0]?.vehicleAmount).toBe(300);
    expect(years[1]?.vehicleAmount).toBe(200);

    const one = await request(app)
      .get('/api/v1/fleet/violations/rollup')
      .query({ vehicleId: v.id, year: 2025 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(data<{ year: number }[]>(one).map((r) => r.year)).toEqual([2025]);
  });

  it('takes its own grant to collect — reading and editing are not enough', async () => {
    const role = await rbacService.createRole(
      {
        name: { en: 'Violations clerk', ar: 'كاتب مخالفات' },
        permissionKeys: ['fleetViolation.view', 'fleetViolation.edit'],
      },
      adminUserId,
    );
    const userId = await mkUser('violations-clerk@ecms.local');
    await rbacService.ensureAssignment(userId, String(role._id), 'organization');
    const token = await tokenFor(userId);

    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const created = await request(app)
      .post('/api/v1/fleet/violations/vehicle')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        vehicleId: v.id,
        year: 2026,
        violationTypeId: await typeIdByName('رسوم خدمة'),
        count: 1,
        unitValue: 100,
      });
    const row = data<FleetViolationDto>(created);

    const refused = await request(app)
      .patch(`/api/v1/fleet/violations/${row.id}/collected`)
      .set('Authorization', `Bearer ${token}`)
      .send({ collected: true, version: row.version });
    expect(refused.status).toBe(403);
  });
});

describe('the driving seats are ASKED for, not filtered out of a page', () => {
  // The regression this closes, reproduced on a real stack: the drivers screen derived "who is a
  // driver" from one page of `/platform/job-titles`. A company with more job titles than that page
  // holds simply never saw the driving seat, so the screen narrowed its HR filters by NOTHING and
  // every text filter on the bar went back to overflowing HR's own cap — the filter looked set and
  // matched nobody. The flag is a query parameter now, so the answer is bounded by the number of
  // driving titles rather than by the size of the catalogue.

  it('returns only the seats that require a driving test', async () => {
    const res = await request(app)
      .get('/api/v1/platform/job-titles?status=active&pageSize=100&requiresDrivingTest=true')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    const rows = (res.body as { data: { id: string; requiresDrivingTest: boolean }[] }).data;
    expect(rows.length, 'this file created exactly one driving seat').toBeGreaterThan(0);
    expect(
      rows.every((row) => row.requiresDrivingTest),
      'every returned seat carries the flag',
    ).toBe(true);
    expect(
      rows.some((row) => row.id === jobTitleAId),
      'including the one the drivers here hold',
    ).toBe(true);
  });

  it('finds that seat even when the catalogue is longer than one page', async () => {
    // A hundred and ten more titles, none of them driving ones — enough that a single page of the
    // catalogue cannot contain the driving seat any more.
    for (let i = 0; i < 110; i += 1) {
      const pad = await request(app)
        .post('/api/v1/platform/job-titles')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          code: `PAGE-${String(i).padStart(3, '0')}`,
          name: { ar: `حشو ${i}`, en: `Pad ${i}` },
          jobGrade: 'G1',
        });
      expect(pad.status).toBe(201);
    }
    const unfiltered = await request(app)
      .get('/api/v1/platform/job-titles?status=active&pageSize=100')
      .set('Authorization', `Bearer ${adminToken}`);
    const page = (unfiltered.body as { data: { id: string }[] }).data;
    expect(page.length, 'one page is full').toBe(100);
    expect(
      page.some((row) => row.id === jobTitleAId),
      'and the driving seat has fallen off the end of it — the old derivation saw nothing',
    ).toBe(false);

    const asked = await request(app)
      .get('/api/v1/platform/job-titles?status=active&pageSize=100&requiresDrivingTest=true')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(asked.status).toBe(200);
    expect(
      (asked.body as { data: { id: string }[] }).data.some((row) => row.id === jobTitleAId),
      'asking for the flag still finds it',
    ).toBe(true);
  });

  it('rejects a value that is not a boolean rather than guessing', async () => {
    const res = await request(app)
      .get('/api/v1/platform/job-titles?requiresDrivingTest=perhaps')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(400);
  });

  it('still needs `jobTitle.view` — the filter opens no new door', async () => {
    // `branchAToken` holds fleet permissions only. The parameter is new; the gate on the route is
    // not, and a filter must never be a way around one.
    const res = await request(app)
      .get('/api/v1/platform/job-titles?requiresDrivingTest=true')
      .set('Authorization', `Bearer ${branchAToken}`);
    expect(res.status).toBe(403);
  });
});

describe('the violations board, as the screen actually asks it', () => {
  // Three server behaviours the screen depends on and could not have before: a driver filter that
  // takes MORE THAN ONE driver, an exact-amount filter, and a tick that settles a whole year.

  /** Its own copy rather than widening another block's scope — the same two lines, read here. */
  const typeIdByName = async (name: string): Promise<string> => {
    const res = await request(app)
      .get('/api/v1/fleet/catalog-items')
      .query({ kind: 'violationType', pageSize: 50 })
      .set('Authorization', `Bearer ${adminToken}`);
    const item = data<FleetCatalogItemDto[]>(res).find((i) => i.name.ar === name);
    if (item === undefined) throw new Error(`violationType ${name} not found`);
    return item.id;
  };

  it('filters by SEVERAL drivers at once — the shape the bar was already sending', async () => {
    // The defect this closes: the bar sent a list and the strict query schema had only a single
    // id, so every use of its driver filter answered 400 and emptied the board.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const driverType = await typeIdByName('تليفون');
    const a = await mkEmployee();
    const b = await mkEmployee();
    const c = await mkEmployee();
    for (const employeeId of [a, b, c]) {
      await mkDriverProfile(employeeId);
      const res = await request(app)
        .post('/api/v1/fleet/violations/driver')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          vehicleId: v.id,
          date: '2027-05-02',
          driverEmployeeId: employeeId,
          violationTypeId: driverType,
          amount: 250,
        });
      expect(res.status).toBe(201);
    }

    const two = await request(app)
      .get('/api/v1/fleet/violations')
      .query({ kind: 'driver', vehicleId: v.id, driverEmployeeId: `${a},${b}`, pageSize: 50 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(two.status, 'a list of drivers is a valid question now').toBe(200);
    const ids = data<{ driverEmployeeId: string }[]>(two).map((row) => row.driverEmployeeId);
    expect(ids.sort()).toEqual([a, b].sort());

    // And ONE id still parses, so every saved link keeps working.
    const one = await request(app)
      .get('/api/v1/fleet/violations')
      .query({ kind: 'driver', vehicleId: v.id, driverEmployeeId: c, pageSize: 50 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(one.status).toBe(200);
    expect(data<{ driverEmployeeId: string }[]>(one).map((r) => r.driverEmployeeId)).toEqual([c]);
  });

  it('filters by the EXACT amount a fine was filed for', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const driverType = await typeIdByName('تليفون');
    const employeeId = await mkEmployee();
    await mkDriverProfile(employeeId);
    for (const amount of [125, 375]) {
      await request(app)
        .post('/api/v1/fleet/violations/driver')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          vehicleId: v.id,
          date: '2027-06-03',
          driverEmployeeId: employeeId,
          violationTypeId: driverType,
          amount,
        });
    }
    const res = await request(app)
      .get('/api/v1/fleet/violations')
      .query({ kind: 'driver', vehicleId: v.id, amount: 375, pageSize: 50 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(data<{ amount: number }[]>(res).map((r) => r.amount)).toEqual([375]);
  });

  it('filters by ONE KIND of violation — the third question the bar asks', async () => {
    // The same defect as the driver list above, one filter over: the bar has offered a violation
    // type dropdown since the board was split in two, and the strict query schema never carried
    // the key — so choosing a type answered 400 and emptied the board it was meant to narrow.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const phone = await typeIdByName('تليفون');
    const speed = await typeIdByName('سرعة');
    const employeeId = await mkEmployee();
    await mkDriverProfile(employeeId);
    for (const violationTypeId of [phone, speed, speed]) {
      const res = await request(app)
        .post('/api/v1/fleet/violations/driver')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          vehicleId: v.id,
          date: '2027-07-04',
          driverEmployeeId: employeeId,
          violationTypeId,
          amount: 200,
        });
      expect(res.status).toBe(201);
    }

    const narrowed = await request(app)
      .get('/api/v1/fleet/violations')
      .query({ kind: 'driver', vehicleId: v.id, violationTypeId: speed, pageSize: 50 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(narrowed.status, 'a violation type is a valid question now').toBe(200);
    const kinds = data<{ violationTypeId: string }[]>(narrowed).map((r) => r.violationTypeId);
    expect(kinds).toEqual([speed, speed]);

    // And it NARROWS: the same car unfiltered still holds the phone row it left out.
    const all = await request(app)
      .get('/api/v1/fleet/violations')
      .query({ kind: 'driver', vehicleId: v.id, pageSize: 50 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(data<{ violationTypeId: string }[]>(all)).toHaveLength(3);
  });

  it('filters by SEVERAL violation types at once, and one still parses', async () => {
    // A clerk reconciling a stack asks «speeding AND seatbelt», not one kind at a time. The filter
    // took a single id, so that question had to be asked twice and the two answers added by hand.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const phone = await typeIdByName('تليفون');
    const speed = await typeIdByName('سرعة');
    const belt = await typeIdByName('حزام');
    const employeeId = await mkEmployee();
    for (const violationTypeId of [phone, speed, belt]) {
      const res = await request(app)
        .post('/api/v1/fleet/violations/driver')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          vehicleId: v.id,
          date: '2027-08-05',
          driverEmployeeId: employeeId,
          violationTypeId,
          amount: 300,
        });
      expect(res.status).toBe(201);
    }

    const two = await request(app)
      .get('/api/v1/fleet/violations')
      .query({ kind: 'driver', vehicleId: v.id, violationTypeId: `${speed},${belt}`, pageSize: 50 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(two.status, 'a list of types is a valid question now').toBe(200);
    const kinds = data<{ violationTypeId: string }[]>(two).map((r) => r.violationTypeId);
    expect(kinds.slice().sort()).toEqual([speed, belt].sort());

    // ONE id still parses, as a one-item list, so every saved link keeps working.
    const one = await request(app)
      .get('/api/v1/fleet/violations')
      .query({ kind: 'driver', vehicleId: v.id, violationTypeId: phone, pageSize: 50 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(one.status).toBe(200);
    expect(data<{ violationTypeId: string }[]>(one).map((r) => r.violationTypeId)).toEqual([phone]);
  });

  it('settles a WHOLE (vehicle, year) with one tick, and the rollup reports how much is settled', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const vehicleType = await typeIdByName('رسوم خدمة');
    const driverType = await typeIdByName('تليفون');
    const employeeId = await mkEmployee();
    await mkDriverProfile(employeeId);
    await request(app)
      .post('/api/v1/fleet/violations/vehicle')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ vehicleId: v.id, year: 2028, violationTypeId: vehicleType, count: 2, unitValue: 50 });
    await request(app)
      .post('/api/v1/fleet/violations/driver')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        vehicleId: v.id,
        date: '2028-03-09',
        driverEmployeeId: employeeId,
        violationTypeId: driverType,
        amount: 90,
      });

    const before = await request(app)
      .get('/api/v1/fleet/violations/rollup')
      .query({ year: 2028, vehicleId: v.id })
      .set('Authorization', `Bearer ${adminToken}`);
    // The tally counts every row the tick reaches: the statement row AND the driver's fine.
    expect(data<{ rowCount: number; collectedCount: number }[]>(before)[0]).toMatchObject({
      rowCount: 2,
      collectedCount: 0,
    });

    const tick = await request(app)
      .patch('/api/v1/fleet/violations/collected')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ vehicleId: v.id, year: 2028, collected: true });
    expect(tick.status).toBe(200);
    // «عاوز لما اعمل علامه صح على عربيه يعملى صح برضو على كل السواقيين اللى موجودين على نفس
    // العربيه». BOTH shapes, in one act: closing a car for a year closes what the car owes and
    // what its drivers owe on it, which is how the work is actually done.
    expect(data<{ changed: number }>(tick).changed, 'the statement row AND the fine').toBe(2);

    const after = await request(app)
      .get('/api/v1/fleet/violations/rollup')
      .query({ year: 2028, vehicleId: v.id })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(data<{ rowCount: number; collectedCount: number }[]>(after)[0]).toMatchObject({
      rowCount: 2,
      collectedCount: 2,
    });
    // …and the driver's fine is settled with it, which is the whole of the change.
    const fines = data<{ collected: boolean }[]>(
      await request(app)
        .get('/api/v1/fleet/violations')
        .query({ kind: 'driver', vehicleId: v.id, pageSize: 50 })
        .set('Authorization', `Bearer ${adminToken}`),
    );
    expect(
      fines.map((f) => f.collected),
      'the drivers’ half went green too',
    ).toEqual([true]);
    expect(
      data<{ driverAmount: number }[]>(after)[0]?.driverAmount,
      'the line still reports what the drivers were fined',
    ).toBe(90);
    expect(
      data<{ outstandingDriverAmount: number }[]>(after)[0]?.outstandingDriverAmount,
      'and the board has nothing outstanding on that side either',
    ).toBe(0);

    // And untick puts it all back — the tick is a toggle over the group, not a one-way door.
    await request(app)
      .patch('/api/v1/fleet/violations/collected')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ vehicleId: v.id, year: 2028, collected: false });
    const back = await request(app)
      .get('/api/v1/fleet/violations/rollup')
      .query({ year: 2028, vehicleId: v.id })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(data<{ collectedCount: number }[]>(back)[0]?.collectedCount).toBe(0);
  });

  it('the group tick needs `fleetViolation.collect`, like the row tick', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const res = await request(app)
      .patch('/api/v1/fleet/violations/collected')
      .set('Authorization', `Bearer ${branchAToken}`)
      .send({ vehicleId: v.id, year: 2028, collected: true });
    expect(res.status).toBe(403);
  });

  it('«collected» is read as the group route, never as a violation id', async () => {
    // The route is declared before `/:id/collected`; without that order this body would be
    // rejected as a malformed ObjectId instead of doing what it says.
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const res = await request(app)
      .patch('/api/v1/fleet/violations/collected')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ vehicleId: v.id, year: 2028, collected: true });
    expect(res.status, 'not a 400 about an id').toBe(200);
  });
});

// ── التوكيل — the dealership screen's rows, opened by the workshop ──────────────
describe('dealership invoices (التوكيل) — «العربيه اللى بتخرج من الصيانه بتظهر فى الشاشه دى»', () => {
  type Row = {
    id: string;
    visitId: string;
    vehicleId: string | null;
    vehicleCode: string | null;
    outDate: string;
    workKind: string;
    workTypeLabel: string;
    privateCar: boolean;
    insuranceCompanyId: string | null;
    insuranceCompanyName: string | null;
    vehicleInsuranceCompanyId: string | null;
    vehicleInsuranceCompanyName: { ar: string; en: string } | null;
    vehicleInsuranceCompanyActive: boolean;
    invoiceNumber: string | null;
    invoiceAmount: number | null;
    image: { fileId: string; fileName: string; mime: string } | null;
    side: string | null;
    pending: boolean;
    version: number;
  };
  /** The catalog items this screen reads off the car — found by name, made once. */
  const catalogId = async (kind: string, ar: string): Promise<string> => {
    const res = await request(app)
      .get('/api/v1/fleet/catalog-items')
      .query({ kind, pageSize: MAX_PAGE_SIZE })
      .set('Authorization', `Bearer ${adminToken}`);
    const found = data<FleetCatalogItemDto[]>(res).find((item) => item.name.ar === ar);
    return found === undefined ? (await mkDriverCatalogItem(kind, ar)).id : found.id;
  };
  const rowsOf = async (visitId: string): Promise<Row[]> =>
    data<Row[]>(
      await request(app)
        .get('/api/v1/fleet/dealership')
        .query({ pageSize: MAX_PAGE_SIZE })
        .set('Authorization', `Bearer ${adminToken}`),
    ).filter((row) => row.visitId === visitId);
  /** A closed visit with the given work type, on a car built from `vehicle` overrides. */
  const exit = async (
    workTypeAr: string,
    vehicle: Record<string, unknown> = {},
  ): Promise<{ vehicleId: string; visitId: string; visitVersion: number }> => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken, vehicle));
    const opened = await request(app)
      .post('/api/v1/fleet/maintenance')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        vehicleId: v.id,
        inDate: '2026-10-01',
        workshopId: await catalogId('workshop', 'ورشة التوكيل'),
        workTypeId: await catalogId('workType', workTypeAr),
        odometerAtService: 50_000,
        driverInEmployeeId: await someDriver(),
      });
    expect(opened.status).toBe(201);
    const open = data<FleetMaintenanceVisitDto>(opened);
    const out = await request(app)
      .post(`/api/v1/fleet/maintenance/${open.id}/check-out`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        outDate: '2026-10-03',
        exitOdometer: 50_100,
        version: open.version,
        driverOutEmployeeId: await someDriver(),
      });
    expect(out.status).toBe(200);
    const closed = data<FleetMaintenanceVisitDto>(out);
    return { vehicleId: v.id, visitId: closed.id, visitVersion: closed.version };
  };
  const record = (row: Row, body: Record<string, unknown>) =>
    request(app)
      .patch(`/api/v1/fleet/dealership/${row.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: row.version, ...body });

  it('a check-out opens one PENDING row, carrying the exit date and «ملاكي» off the car — the insurer is «لا يوجد»', async () => {
    const insurerId = await catalogId('insuranceCompany', 'مصر للتأمين');
    const privateOp = await catalogId('operation', 'ملاكى');
    const { visitId, vehicleId } = await exit('صيانة', {
      insuranceCompanyId: insurerId,
      operationId: privateOp,
    });
    const rows = await rowsOf(visitId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      vehicleId,
      workKind: 'maintenance',
      workTypeLabel: 'صيانة',
      privateCar: true,
      // «تبقى شركة التامين لا يوجد» — the car carries one, the bill does not copy it…
      insuranceCompanyId: null,
      insuranceCompanyName: null,
      // …but offers it under the arrow, as شاشة السيارات records it.
      vehicleInsuranceCompanyId: insurerId,
      vehicleInsuranceCompanyName: expect.objectContaining({ ar: 'مصر للتأمين' }),
      vehicleInsuranceCompanyActive: true,
      invoiceNumber: null,
      invoiceAmount: null,
      side: null,
      pending: true,
    });
    expect(rows[0]?.outDate.slice(0, 10)).toBe('2026-10-03');
  });

  it('saving the bill keeps «لا يوجد» unless the clerk picks the car’s insurer — a saved one stays', async () => {
    const insurerId = await catalogId('insuranceCompany', 'مصر للتأمين');
    const { visitId, vehicleId } = await exit('إصلاح', { insuranceCompanyId: insurerId });
    const [row] = await rowsOf(visitId);
    if (row === undefined) throw new Error('no row');
    // «الافتراضى … لا يوجد حتى لو العربيه فيها تامين»: nothing on the server fills it on save.
    const plain = await record(row, { invoiceNumber: '7001', invoiceAmount: 500 });
    expect(plain.status).toBe(200);
    expect(data<Row>(plain)).toMatchObject({
      insuranceCompanyId: null,
      insuranceCompanyName: null,
      vehicleInsuranceCompanyId: insurerId,
    });
    // «اقدر ادوس على السهم واختار»: the car's insurer, picked.
    const picked = await record(data<Row>(plain), { insuranceCompanyId: insurerId });
    expect(picked.status).toBe(200);
    expect(data<Row>(picked)).toMatchObject({
      insuranceCompanyId: insurerId,
      insuranceCompanyName: 'مصر للتأمين',
    });
    // The car loses its insurer on the vehicles screen: the stored bill keeps its own, and the
    // arrow no longer offers one.
    const car = data<FleetVehicleDto>(
      await request(app)
        .get(`/api/v1/fleet/vehicles/${vehicleId}`)
        .set('Authorization', `Bearer ${adminToken}`),
    );
    const cleared = await request(app)
      .patch(`/api/v1/fleet/vehicles/${vehicleId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ insuranceCompanyId: null, version: car.version });
    expect(cleared.status).toBe(200);
    const corrected = await record(data<Row>(picked), { invoiceAmount: 650 });
    expect(corrected.status).toBe(200);
    expect(data<Row>(corrected)).toMatchObject({
      invoiceAmount: 650,
      insuranceCompanyId: insurerId,
      vehicleInsuranceCompanyId: null,
      vehicleInsuranceCompanyName: null,
      vehicleInsuranceCompanyActive: false,
    });
  });

  it('the car’s insurer travels in both languages, and once archived in قوائم الحركة is named but not offered', async () => {
    const made = await request(app)
      .post('/api/v1/fleet/catalog-items')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ kind: 'insuranceCompany', name: { ar: 'تأمين يؤرشف', en: 'Archived Insurance' } });
    expect(made.status).toBe(201);
    const insurer = data<FleetCatalogItemDto>(made);
    const first = await exit('صيانة', { insuranceCompanyId: insurer.id });
    const second = await exit('إصلاح', { insuranceCompanyId: insurer.id });
    const [saved] = await rowsOf(first.visitId);
    if (saved === undefined) throw new Error('no row');
    // The English screen names it in English: both names come with the row.
    expect(saved).toMatchObject({
      vehicleInsuranceCompanyId: insurer.id,
      vehicleInsuranceCompanyName: { ar: 'تأمين يؤرشف', en: 'Archived Insurance' },
      vehicleInsuranceCompanyActive: true,
    });
    const picked = await record(saved, {
      invoiceNumber: '7003',
      invoiceAmount: 400,
      insuranceCompanyId: insurer.id,
    });
    expect(picked.status).toBe(200);

    const archived = await request(app)
      .patch(`/api/v1/fleet/catalog-items/${insurer.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false, version: insurer.version });
    expect(archived.status).toBe(200);

    // The car still names it — the form says it is archived, not that the car has none — but it
    // is no longer one a bill may be saved with, so the arrow does not offer it.
    const [pending] = await rowsOf(second.visitId);
    if (pending === undefined) throw new Error('no row');
    expect(pending).toMatchObject({
      insuranceCompanyId: null,
      vehicleInsuranceCompanyId: insurer.id,
      vehicleInsuranceCompanyName: { ar: 'تأمين يؤرشف', en: 'Archived Insurance' },
      vehicleInsuranceCompanyActive: false,
    });
    const refused = await record(pending, { invoiceAmount: 100, insuranceCompanyId: insurer.id });
    expect(refused.status, 'the server refuses what the arrow no longer offers').toBe(400);
    // A bill saved with it before keeps it, and still saves when the insurer is left alone.
    const [kept] = await rowsOf(first.visitId);
    expect(kept).toMatchObject({
      insuranceCompanyId: insurer.id,
      insuranceCompanyName: 'تأمين يؤرشف',
      vehicleInsuranceCompanyActive: false,
    });
    if (kept === undefined) throw new Error('no row');
    expect((await record(kept, { invoiceAmount: 450 })).status).toBe(200);
  });

  it('the bill’s photo goes up after the invoice saves — one image, replaced by the next pick', async () => {
    const { visitId } = await exit('صيانة');
    const [row] = await rowsOf(visitId);
    if (row === undefined) throw new Error('no row');
    const saved = await record(row, { invoiceNumber: '7002', invoiceAmount: 900 });
    expect(saved.status).toBe(200);
    const upload = (name: string) =>
      request(app)
        .post(`/api/v1/fleet/dealership/${row.id}/image`)
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('file', PNG, name);
    const first = await upload('bill.png');
    expect(first.status).toBe(200);
    expect(data<Row>(first).image).toMatchObject({ fileName: 'bill.png', mime: 'image/png' });
    // «تعديل الفاتورة» with a new photo: the same endpoint replaces it, the invoice stays.
    const second = await upload('bill-2.png');
    expect(second.status).toBe(200);
    expect(data<Row>(second)).toMatchObject({
      invoiceNumber: '7002',
      invoiceAmount: 900,
      image: { fileName: 'bill-2.png' },
    });
    const bytes = await request(app)
      .get(`/api/v1/fleet/dealership/${row.id}/image`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(bytes.status).toBe(200);
    expect(bytes.headers['content-type']).toContain('image/png');
    // Same limits as the table's own upload: an image the category refuses is refused here too.
    const pdf = await request(app)
      .post(`/api/v1/fleet/dealership/${row.id}/image`)
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', Buffer.from('%PDF-1.4 not an image'), {
        filename: 'bill.pdf',
        contentType: 'application/pdf',
      });
    expect(pdf.status).toBe(422);
  });

  it('«صيانة + إصلاح» opens TWO rows, and any other work is «إصلاح (…)»', async () => {
    const both = await exit('صيانة + إصلاح');
    expect((await rowsOf(both.visitId)).map((row) => row.workTypeLabel).sort()).toEqual([
      'إصلاح',
      'صيانة',
    ]);
    const other = await exit('كهرباء');
    expect((await rowsOf(other.visitId)).map((row) => row.workTypeLabel)).toEqual([
      'إصلاح (كهرباء)',
    ]);
  });

  it('a car that is not «ملاكي» needs an invoice number; a private one without it is saved as entered and moves nothing', async () => {
    // «ولا تنقص من الكروت ولا تنقص من العهدة وملهاش علاقة ب حاجة»: what the fund and the cards
    // hold before any invoice here is written.
    const custody = async (): Promise<FleetCustodySummaryDto> =>
      data<FleetCustodySummaryDto>(
        await request(app)
          .get('/api/v1/fleet/custody/summary')
          .set('Authorization', `Bearer ${adminToken}`),
      );
    const cardMovements = (): Promise<number> =>
      FleetFuelCardMovementModel.countDocuments({}).exec();
    const custodyBefore = await custody();
    const cardsBefore = await cardMovements();

    const { visitId } = await exit('إصلاح');
    const [row] = await rowsOf(visitId);
    if (row === undefined) throw new Error('no row');
    expect(row.privateCar).toBe(false);
    expect((await record(row, { invoiceAmount: 850 })).status).toBe(400);
    const recorded = await record(row, { invoiceNumber: '48213', invoiceAmount: 3250 });
    expect(recorded.status).toBe(200);
    expect(data<Row>(recorded)).toMatchObject({
      invoiceNumber: '48213',
      invoiceAmount: 3250,
      side: 'dealership',
      pending: false,
    });

    // The clerk may say the car IS private — then the number is optional. The invoice is kept
    // exactly as entered, «ملاكي» and all.
    const { visitId: privateVisit } = await exit('إصلاح');
    const [privateRow] = await rowsOf(privateVisit);
    if (privateRow === undefined) throw new Error('no row');
    const privateBill = await record(privateRow, { privateCar: true, invoiceAmount: 850 });
    expect(privateBill.status).toBe(200);
    expect(data<Row>(privateBill)).toMatchObject({
      privateCar: true,
      invoiceNumber: null,
      invoiceAmount: 850,
      pending: false,
    });
    const [kept] = await rowsOf(privateVisit);
    expect(kept).toMatchObject({ privateCar: true, invoiceNumber: null, invoiceAmount: 850 });

    // Neither invoice touched the custody fund — not a figure, not a line — nor any fuel card.
    expect(await custody()).toEqual(custodyBefore);
    expect(await cardMovements()).toBe(cardsBefore);
    const lines = await request(app)
      .get('/api/v1/fleet/custody/movements')
      .query({ pageSize: 100 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(lines.status).toBe(200);
    const lineIds = data<FleetCustodyMovementDto[]>(lines).map((line) => line.id);
    expect(lineIds).not.toContain(row.id);
    expect(lineIds).not.toContain(privateRow.id);
  });

  it('sums the whole filtered set between the filters and the table', async () => {
    const summary = await request(app)
      .get('/api/v1/fleet/dealership/summary')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(summary.status).toBe(200);
    const totals = data<{
      count: number;
      pending: number;
      dealershipTotal: number;
    }>(summary);
    // Every recorded invoice, the private car's with no number included — none is custody money.
    expect(totals.dealershipTotal).toBeGreaterThanOrEqual(3250 + 850);
    expect(totals).not.toHaveProperty('custodyTotal');
    expect(totals.pending).toBeGreaterThanOrEqual(1);
    expect(totals.count).toBeGreaterThanOrEqual(totals.pending);
    // There is no «الجهة» to filter by any more: the query refuses it rather than reading it.
    const bySide = await request(app)
      .get('/api/v1/fleet/dealership/summary')
      .query({ side: 'custody' })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(bySide.status).toBe(400);
  });

  it('a reopened visit takes its pending rows back — a recorded one stays', async () => {
    const { visitId, visitVersion } = await exit('صيانة + إصلاح');
    const rows = await rowsOf(visitId);
    const kept = rows.find((row) => row.workKind === 'repair');
    if (kept === undefined) throw new Error('no repair row');
    expect((await record(kept, { invoiceNumber: '1', invoiceAmount: 10 })).status).toBe(200);
    const reopened = await request(app)
      .post(`/api/v1/fleet/maintenance/${visitId}/reopen`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: visitVersion });
    expect(reopened.status).toBe(200);
    expect((await rowsOf(visitId)).map((row) => row.workKind)).toEqual(['repair']);
  });

  it('is its own grant — the branch operator sees nothing here', async () => {
    const res = await request(app)
      .get('/api/v1/fleet/dealership')
      .set('Authorization', `Bearer ${branchAToken}`);
    expect(res.status).toBe(403);
  });
});

// ── الفيز — fuel cards, their charging and transfers ───────────────────────────
describe('fuel cards (الفيز) — «لكل عربيه كارتين واحد شيل اوت و وواحد وطنيه»', () => {
  type Card = {
    id: string;
    vehicleId: string;
    vehicleCode: string | null;
    company: string;
    number: string;
    hasPassword: boolean;
    balance: number;
    requestedAmount: number | null;
    lastChargedAt: string | null;
    version: number;
  };
  let cardCounter = 7000;
  const mkCard = async (vehicleId: string, company: string, over: Record<string, unknown> = {}) =>
    request(app)
      .post('/api/v1/fleet/fuel-cards')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        vehicleId,
        company,
        name: `كارت ${company}`,
        number: `5522 8810 ${cardCounter++}`,
        expiresAt: '2027-03-31',
        password: '0000',
        ...over,
      });
  const read = async (id: string): Promise<Card> =>
    data<Card>(
      await request(app)
        .get(`/api/v1/fleet/fuel-cards/${id}`)
        .set('Authorization', `Bearer ${adminToken}`),
    );
  const requestCharge = (card: Card, amount: number | null) =>
    request(app)
      .patch(`/api/v1/fleet/fuel-cards/${card.id}/request`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ amount, version: card.version });
  const approve = (card: Card) =>
    request(app)
      .post(`/api/v1/fleet/fuel-cards/${card.id}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: card.version });

  it('keeps one card per company per car, by number, and never lists the password', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const wataniya = await mkCard(v.id, 'wataniya');
    expect(wataniya.status).toBe(201);
    expect(data<Card>(wataniya)).toMatchObject({
      vehicleCode: v.code,
      company: 'wataniya',
      hasPassword: true,
      balance: 0,
      requestedAmount: null,
    });
    expect(JSON.stringify(wataniya.body)).not.toContain('"password"');
    // A second Wataniya card on the same car is refused; a Chill Out one is the other slot.
    expect((await mkCard(v.id, 'wataniya')).status).toBe(409);
    expect((await mkCard(v.id, 'chillout')).status).toBe(201);

    const secret = await request(app)
      .get(`/api/v1/fleet/fuel-cards/${data<Card>(wataniya).id}/password`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(secret.status).toBe(200);
    expect(data<{ password: string | null }>(secret).password).toBe('0000');
  });

  it('a charge request waits on the row until ✓ adds it to the balance, or ✕ takes it back', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const card = data<Card>(await mkCard(v.id, 'chillout'));
    const requested = await requestCharge(card, 500);
    expect(requested.status).toBe(200);
    expect(data<Card>(requested)).toMatchObject({ requestedAmount: 500, balance: 0 });

    const charged = await approve(data<Card>(requested));
    expect(charged.status).toBe(200);
    expect(data<Card>(charged)).toMatchObject({ requestedAmount: null, balance: 500 });
    expect(data<Card>(charged).lastChargedAt).not.toBeNull();
    // Nothing waiting any more — a second ✓ has nothing to add.
    expect((await approve(data<Card>(charged))).status).toBe(409);

    const again = data<Card>(await requestCharge(await read(card.id), 200));
    const cancelled = await requestCharge(again, null);
    expect(data<Card>(cancelled)).toMatchObject({ requestedAmount: null, balance: 500 });

    const log = await request(app)
      .get('/api/v1/fleet/fuel-cards/movements')
      .query({ cardId: card.id })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(data<{ kind: string; amount: number; balanceAfter: number }[]>(log)).toEqual([
      expect.objectContaining({ kind: 'charge', amount: 500, balanceAfter: 500 }),
    ]);
  });

  it('a transfer takes from one card and gives to the other — and never more than the first holds', async () => {
    const a = data<FleetVehicleDto>(await createVehicle(adminToken));
    const b = data<FleetVehicleDto>(await createVehicle(adminToken));
    const from = data<Card>(await mkCard(a.id, 'chillout'));
    const to = data<Card>(await mkCard(b.id, 'chillout'));
    const otherCompany = data<Card>(await mkCard(b.id, 'wataniya'));
    await approve(data<Card>(await requestCharge(from, 1200)));
    await approve(data<Card>(await requestCharge(to, 300)));
    await approve(data<Card>(await requestCharge(otherCompany, 50)));

    // «وطنيه ل وطنيه ومينفعش وطنيه ل شيل اوت والعكس صحيح» — never across the two companies.
    const crossed = await request(app)
      .post('/api/v1/fleet/fuel-cards/transfer')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ fromCardId: from.id, toCardId: otherCompany.id, amount: 100 });
    expect(crossed.status).toBe(400);
    expect((await read(from.id)).balance, 'nothing left the first card').toBe(1200);
    expect((await read(otherCompany.id)).balance, 'nothing reached the other company').toBe(50);

    const tooMuch = await request(app)
      .post('/api/v1/fleet/fuel-cards/transfer')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ fromCardId: from.id, toCardId: to.id, amount: 1200.01 });
    expect(tooMuch.status).toBe(400);

    const moved = await request(app)
      .post('/api/v1/fleet/fuel-cards/transfer')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ fromCardId: from.id, toCardId: to.id, amount: 500 });
    expect(moved.status).toBe(200);
    expect(data<{ from: Card; to: Card; amount: number }>(moved)).toMatchObject({
      from: { balance: 700 },
      to: { balance: 800 },
      amount: 500,
    });
    expect((await read(from.id)).balance).toBe(700);
    expect((await read(to.id)).balance).toBe(800);
  });

  it('several transfers in one press — one card to several, each its own — all or nothing', async () => {
    const a = data<FleetVehicleDto>(await createVehicle(adminToken));
    const b = data<FleetVehicleDto>(await createVehicle(adminToken));
    const c = data<FleetVehicleDto>(await createVehicle(adminToken));
    const giver = data<Card>(await mkCard(a.id, 'wataniya'));
    const second = data<Card>(await mkCard(b.id, 'wataniya'));
    const third = data<Card>(await mkCard(c.id, 'wataniya'));
    const shellGiver = data<Card>(await mkCard(a.id, 'chillout'));
    const shellTaker = data<Card>(await mkCard(c.id, 'chillout'));
    await approve(data<Card>(await requestCharge(giver, 1000)));
    await approve(data<Card>(await requestCharge(shellGiver, 300)));
    const batch = (transfers: unknown) =>
      request(app)
        .post('/api/v1/fleet/fuel-cards/transfers')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ transfers });

    // The second step asks more than the first one left: nothing at all is written.
    const short = await batch([
      { fromCardId: giver.id, targets: [{ toCardId: second.id, amount: 700 }] },
      { fromCardId: giver.id, targets: [{ toCardId: third.id, amount: 400 }] },
    ]);
    expect(short.status).toBe(400);
    expect((await read(giver.id)).balance).toBe(1000);
    expect((await read(second.id)).balance).toBe(0);

    // A target of the other company refuses the whole press.
    const crossed = await batch([
      { fromCardId: giver.id, targets: [{ toCardId: shellTaker.id, amount: 10 }] },
    ]);
    expect(crossed.status).toBe(400);

    const moved = await batch([
      {
        fromCardId: giver.id,
        targets: [
          { toCardId: second.id, amount: 600 },
          { toCardId: third.id, amount: 150 },
        ],
      },
      { fromCardId: shellGiver.id, targets: [{ toCardId: shellTaker.id, amount: 300 }] },
    ]);
    expect(moved.status).toBe(200);
    expect(data<{ moves: number; total: number }>(moved)).toMatchObject({ moves: 3, total: 1050 });
    expect((await read(giver.id)).balance).toBe(250);
    expect((await read(second.id)).balance).toBe(600);
    expect((await read(third.id)).balance).toBe(150);
    expect((await read(shellGiver.id)).balance).toBe(0);
    expect((await read(shellTaker.id)).balance).toBe(300);
  });

  it('sums the balances by company and counts the requests waiting', async () => {
    const res = await request(app)
      .get('/api/v1/fleet/fuel-cards/summary')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    const totals = data<{ wataniyaBalance: number; chilloutBalance: number; cardCount: number }>(
      res,
    );
    // The transfer above moves money between two Chill Out cards (700 + 800 after it); the
    // Wataniya side holds the 50 charged on its refused cross-company target.
    expect(totals.wataniyaBalance).toBeGreaterThanOrEqual(50);
    expect(totals.chilloutBalance).toBeGreaterThanOrEqual(1500);
    expect(totals.cardCount).toBeGreaterThanOrEqual(4);
  });

  it('refuses to delete a card that still holds money, and keeps the registry behind its own grant', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const card = data<Card>(await mkCard(v.id, 'wataniya'));
    await approve(data<Card>(await requestCharge(card, 50)));
    const full = await request(app)
      .delete(`/api/v1/fleet/fuel-cards/${card.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(full.status).toBe(409);
    const denied = await request(app)
      .get('/api/v1/fleet/fuel-cards')
      .set('Authorization', `Bearer ${branchAToken}`);
    expect(denied.status).toBe(403);
  });

  // «لو اديت ل كارت او اخدت من كارت او زود كارت ك رصيد اقدر اعدل او امسح»
  describe('the card log: a charge or a transfer takes a new amount, or is removed', () => {
    type Line = { id: string; kind: string; amount: number; balanceAfter: number };
    const log = async (cardId: string): Promise<Line[]> =>
      data<Line[]>(
        await request(app)
          .get('/api/v1/fleet/fuel-cards/movements')
          .query({ cardId })
          .set('Authorization', `Bearer ${adminToken}`),
      );
    const change = (id: string, amount: number, token = adminToken) =>
      request(app)
        .patch(`/api/v1/fleet/fuel-cards/movements/${id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ amount });
    const remove = (id: string, token = adminToken) =>
      request(app)
        .delete(`/api/v1/fleet/fuel-cards/movements/${id}`)
        .set('Authorization', `Bearer ${token}`);
    const charged = async (vehicleId: string, company: string, amounts: number[]) => {
      const card = data<Card>(await mkCard(vehicleId, company));
      for (const amount of amounts) {
        await approve(data<Card>(await requestCharge(await read(card.id), amount)));
      }
      return read(card.id);
    };

    it('a charge takes a new amount — the balance and every later line move with it', async () => {
      const v = data<FleetVehicleDto>(await createVehicle(adminToken));
      const card = await charged(v.id, 'wataniya', [500, 200]);
      expect(card.balance).toBe(700);
      const [second, first] = await log(card.id);
      expect(first).toMatchObject({ kind: 'charge', amount: 500, balanceAfter: 500 });
      expect(second).toMatchObject({ kind: 'charge', amount: 200, balanceAfter: 700 });

      const res = await change(first!.id, 300);
      expect(res.status).toBe(200);
      expect(data<Line>(res)).toMatchObject({ amount: 300, balanceAfter: 300 });
      expect((await read(card.id)).balance).toBe(500);
      const after = await log(card.id);
      expect(after.map((line) => [line.amount, line.balanceAfter])).toEqual([
        [200, 500],
        [300, 300],
      ]);
    });

    it('a removed charge leaves the log and the balance, and stays on file', async () => {
      const v = data<FleetVehicleDto>(await createVehicle(adminToken));
      const card = await charged(v.id, 'chillout', [400, 150]);
      const [latest] = await log(card.id);
      const gone = await remove(latest!.id);
      expect(gone.status).toBe(204);
      expect((await read(card.id)).balance).toBe(400);
      expect((await log(card.id)).map((line) => line.amount)).toEqual([400]);
      const kept = await FleetFuelCardMovementModel.findById(latest!.id).lean().exec();
      expect(kept?.isDeleted, 'soft-deleted, not erased').toBe(true);
      // A second removal of the same line finds nothing.
      expect((await remove(latest!.id)).status).toBe(404);
    });

    it('a transfer moves both cards, from either side of it', async () => {
      const a = data<FleetVehicleDto>(await createVehicle(adminToken));
      const b = data<FleetVehicleDto>(await createVehicle(adminToken));
      const from = await charged(a.id, 'wataniya', [1000]);
      const to = data<Card>(await mkCard(b.id, 'wataniya'));
      const moved = await request(app)
        .post('/api/v1/fleet/fuel-cards/transfer')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ fromCardId: from.id, toCardId: to.id, amount: 400 });
      expect(moved.status).toBe(200);

      const [out] = await log(from.id);
      expect(out).toMatchObject({ kind: 'transferOut', amount: -400 });
      expect((await change(out!.id, 600)).status).toBe(200);
      expect((await read(from.id)).balance).toBe(400);
      expect((await read(to.id)).balance).toBe(600);
      expect((await log(to.id))[0]).toMatchObject({ kind: 'transferIn', amount: 600 });

      // Removed from the receiving side: the money goes back where it came from.
      const [inLine] = await log(to.id);
      expect((await remove(inLine!.id)).status).toBe(204);
      expect((await read(from.id)).balance).toBe(1000);
      expect((await read(to.id)).balance).toBe(0);
      expect(await log(to.id)).toEqual([]);
      expect((await log(from.id)).map((line) => line.kind)).toEqual(['charge']);
    });

    it('never leaves a card below zero, never touches a receipt line, and keeps its grants', async () => {
      const a = data<FleetVehicleDto>(await createVehicle(adminToken));
      const b = data<FleetVehicleDto>(await createVehicle(adminToken));
      const from = await charged(a.id, 'chillout', [100]);
      const to = data<Card>(await mkCard(b.id, 'chillout'));
      await request(app)
        .post('/api/v1/fleet/fuel-cards/transfer')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ fromCardId: from.id, toCardId: to.id, amount: 100 });
      const charge = (await log(from.id)).find((line) => line.kind === 'charge');
      // The 100 already left for the other card: removing the charge would leave −100.
      expect((await remove(charge!.id)).status).toBe(400);
      expect((await change(charge!.id, 50)).status).toBe(400);
      expect((await read(from.id)).balance).toBe(0);

      const receiptCar = data<FleetVehicleDto>(await createVehicle(adminToken));
      const paying = await charged(receiptCar.id, 'wataniya', [500]);
      const receipt = await request(app)
        .post('/api/v1/fleet/receipts')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          date: '2026-10-01',
          vehicleId: receiptCar.id,
          kind: 'fuel',
          cardId: paying.id,
          fuelType: 'petrol92',
          amount: 100,
          driverName: 'أيمن حسن',
        });
      expect(receipt.status).toBe(201);
      const receiptLine = (await log(paying.id)).find((line) => line.kind === 'receipt');
      expect((await change(receiptLine!.id, 50)).status).toBe(400);
      expect((await remove(receiptLine!.id)).status).toBe(400);
      expect((await read(paying.id)).balance).toBe(400);

      const [chargeLine] = (await log(paying.id)).filter((line) => line.kind === 'charge');
      expect((await remove(chargeLine!.id, branchAToken)).status).toBe(403);
    });
  });
});

// ── خصم الإيصالات and العهدة — receipts off a card or the fund, and the fund's ledger ─────────
describe('receipts (خصم الإيصالات) and the custody ledger (العهدة)', () => {
  type Card = { id: string; balance: number; version: number };
  type Receipt = {
    id: string;
    vehicleCode: string | null;
    driverEmployeeId: string | null;
    driverName: string | null;
    kind: string;
    source: string;
    cardId: string | null;
    cardCompany: string | null;
    cardVehicleId: string | null;
    cardVehicleCode: string | null;
    cardLabel: string | null;
    fuelType: string | null;
    pricePerLitre: number | null;
    litres: number | null;
    amount: number;
    odometer: number | null;
    company: string | null;
    version: number;
  };
  type Line = {
    kind: string;
    amount: number;
    balanceAfter: number;
    receiptVehicleId: string | null;
    receiptVehicleCode: string | null;
  };
  let receiptCardCounter = 9000;
  const readCard = async (id: string): Promise<Card> =>
    data<Card>(
      await request(app)
        .get(`/api/v1/fleet/fuel-cards/${id}`)
        .set('Authorization', `Bearer ${adminToken}`),
    );
  /** A card's log, newest first. */
  const cardLog = async (cardId: string): Promise<Line[]> =>
    data<Line[]>(
      await request(app)
        .get('/api/v1/fleet/fuel-cards/movements')
        .query({ cardId })
        .set('Authorization', `Bearer ${adminToken}`),
    );
  /** A card on the car — or, with `vehicleId` null, a card on no car named `label` — holding 0. */
  const emptyCard = async (vehicleId: string | null, label?: string): Promise<Card> => {
    const made = await request(app)
      .post('/api/v1/fleet/fuel-cards')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        vehicleId,
        ...(label === undefined ? {} : { label }),
        company: 'wataniya',
        name: 'كارت وطنية',
        number: `7045 1120 ${receiptCardCounter++}`,
        expiresAt: '2027-03-31',
        password: '0000',
      });
    expect(made.status).toBe(201);
    return data<Card>(made);
  };
  /** A card on the car (or on no car, named `label`), already holding `balance`. */
  const chargedCard = async (
    vehicleId: string | null,
    balance: number,
    label?: string,
  ): Promise<Card> => {
    const card = await emptyCard(vehicleId, label);
    const requested = data<Card>(
      await request(app)
        .patch(`/api/v1/fleet/fuel-cards/${card.id}/request`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ amount: balance, version: card.version }),
    );
    const approved = await request(app)
      .post(`/api/v1/fleet/fuel-cards/${card.id}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: requested.version });
    expect(approved.status).toBe(200);
    return data<Card>(approved);
  };
  const post = (body: Record<string, unknown>) =>
    request(app)
      .post('/api/v1/fleet/receipts')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ date: '2026-10-01', ...body });

  it('a fuel receipt off the card takes the money off it, prices the litres, and gives it back when deleted', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const card = await chargedCard(v.id, 1000);
    const res = await post({
      vehicleId: v.id,
      kind: 'fuel',
      cardId: card.id,
      fuelType: 'petrol92',
      amount: 345,
      driverName: 'أيمن حسن',
    });
    expect(res.status).toBe(201);
    const receipt = data<Receipt>(res);
    expect(receipt).toMatchObject({
      vehicleCode: v.code,
      kind: 'fuel',
      source: 'card',
      cardCompany: 'wataniya',
      fuelType: 'petrol92',
      pricePerLitre: 17.25,
      litres: 20,
      driverName: 'أيمن حسن',
    });
    expect((await readCard(card.id)).balance).toBe(655);
    const log = await request(app)
      .get('/api/v1/fleet/fuel-cards/movements')
      .query({ cardId: card.id })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(data<{ kind: string; amount: number }[]>(log)).toEqual(
      expect.arrayContaining([expect.objectContaining({ kind: 'receipt', amount: -345 })]),
    );

    const gone = await request(app)
      .delete(`/api/v1/fleet/receipts/${receipt.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(gone.status).toBe(204);
    expect((await readCard(card.id)).balance).toBe(1000);
  });

  it('refuses more than the card holds — any card’s — a deleted or unknown card, and a card on tyres', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const other = data<FleetVehicleDto>(await createVehicle(adminToken));
    const card = await chargedCard(v.id, 100);
    const tooMuch = await post({
      vehicleId: v.id,
      kind: 'fuel',
      cardId: card.id,
      fuelType: 'diesel',
      amount: 100.5,
    });
    expect(tooMuch.status).toBe(400);
    expect((await readCard(card.id)).balance).toBe(100);
    // Another car's card is held to its balance exactly as the car's own is.
    const tooMuchElsewhere = await post({
      vehicleId: other.id,
      kind: 'fuel',
      cardId: card.id,
      fuelType: 'diesel',
      amount: 100.5,
    });
    expect(tooMuchElsewhere.status).toBe(400);
    expect((await readCard(card.id)).balance).toBe(100);
    // A deleted card pays for nothing — it is out of the system, its number freed.
    const dropped = await emptyCard(other.id);
    expect(
      (
        await request(app)
          .delete(`/api/v1/fleet/fuel-cards/${dropped.id}`)
          .set('Authorization', `Bearer ${adminToken}`)
      ).status,
    ).toBe(204);
    const deletedCard = await post({
      vehicleId: v.id,
      kind: 'fuel',
      cardId: dropped.id,
      fuelType: 'diesel',
      amount: 0.5,
    });
    expect(deletedCard.status).toBe(400);
    const unknownCard = await post({
      vehicleId: v.id,
      kind: 'fuel',
      cardId: new Types.ObjectId().toHexString(),
      fuelType: 'diesel',
      amount: 1,
    });
    expect(unknownCard.status).toBe(400);
    const tyresOnCard = await post({ vehicleId: v.id, kind: 'tyres', cardId: card.id, amount: 10 });
    expect(tyresOnCard.status).toBe(400);
    // «صيانة» is paid from the fund exactly as tyres are — never off a card.
    const maintenanceOnCard = await post({
      vehicleId: v.id,
      kind: 'maintenance',
      cardId: card.id,
      amount: 10,
    });
    expect(maintenanceOnCard.status).toBe(400);
    const noFuelType = await post({ vehicleId: v.id, kind: 'fuel', amount: 10 });
    expect(noFuelType.status).toBe(400);
  });

  it('«هل تريد تسجيل كارت اخر»: another car’s card and a card on no car pay, name the car they paid for, and get it back', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const w = data<FleetVehicleDto>(await createVehicle(adminToken));
    const own = await chargedCard(v.id, 500);
    const wCard = await chargedCard(w.id, 300);
    const travel = await chargedCard(null, 200, 'سفر 1');

    // Car v has a card of its own — and still the clerk takes this one off car w's card.
    const offW = await post({
      vehicleId: v.id,
      kind: 'fuel',
      cardId: wCard.id,
      fuelType: 'diesel',
      amount: 100,
    });
    expect(offW.status).toBe(201);
    expect(data<Receipt>(offW)).toMatchObject({
      vehicleCode: v.code,
      source: 'card',
      cardId: wCard.id,
      cardVehicleId: w.id,
      cardVehicleCode: w.code,
      cardLabel: null,
    });
    expect((await readCard(wCard.id)).balance).toBe(200);
    expect((await readCard(own.id)).balance, 'the car’s own card is untouched').toBe(500);
    // Car w's card log says the money went into car v.
    const receiptLines = async (cardId: string): Promise<Line[]> =>
      (await cardLog(cardId)).filter((line) => line.kind === 'receipt');
    const [wLine] = await receiptLines(wCard.id);
    expect(wLine).toMatchObject({
      kind: 'receipt',
      amount: -100,
      balanceAfter: 200,
      receiptVehicleId: v.id,
      receiptVehicleCode: v.code,
    });

    // A card on no car — «سفر 1» — pays too, and is named by its label.
    const offTravel = await post({
      vehicleId: v.id,
      kind: 'fuel',
      cardId: travel.id,
      fuelType: 'diesel',
      amount: 50,
    });
    expect(offTravel.status).toBe(201);
    expect(data<Receipt>(offTravel)).toMatchObject({
      cardVehicleId: null,
      cardVehicleCode: null,
      cardLabel: 'سفر 1',
    });
    expect((await readCard(travel.id)).balance).toBe(150);
    expect(await receiptLines(travel.id)).toEqual([
      expect.objectContaining({ amount: -50, receiptVehicleCode: v.code }),
    ]);

    // The list reads the same, and the totals count them as card money.
    const listed = data<Receipt[]>(
      await request(app)
        .get('/api/v1/fleet/receipts')
        .query({ vehicleCodes: v.code })
        .set('Authorization', `Bearer ${adminToken}`),
    );
    expect(listed.map((row) => row.cardVehicleCode ?? row.cardLabel).sort()).toEqual(
      [w.code, 'سفر 1'].sort(),
    );
    const totals = data<Record<string, number>>(
      await request(app)
        .get('/api/v1/fleet/receipts/summary')
        .query({ vehicleCodes: v.code })
        .set('Authorization', `Bearer ${adminToken}`),
    );
    expect(totals).toMatchObject({ count: 2, cardTotal: 150, custodyTotal: 0 });

    // Deleting each gives the money back to the card that paid — not to the car's own.
    for (const gone of [offW, offTravel]) {
      expect(
        (
          await request(app)
            .delete(`/api/v1/fleet/receipts/${data<Receipt>(gone).id}`)
            .set('Authorization', `Bearer ${adminToken}`)
        ).status,
      ).toBe(204);
    }
    expect((await readCard(wCard.id)).balance).toBe(300);
    expect((await readCard(travel.id)).balance).toBe(200);
    expect((await readCard(own.id)).balance).toBe(500);
    expect(await receiptLines(wCard.id)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ amount: 100, balanceAfter: 300, receiptVehicleCode: v.code }),
      ]),
    );
  });

  it('an edit moves the money between the car’s card, another car’s and a card on no car', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const w = data<FleetVehicleDto>(await createVehicle(adminToken));
    const own = await chargedCard(v.id, 500);
    const wCard = await chargedCard(w.id, 300);
    const spare = await chargedCard(null, 200, 'اسبير');
    const balances = async (): Promise<number[]> =>
      Promise.all([own, wCard, spare].map(async (card) => (await readCard(card.id)).balance));
    let receipt = data<Receipt>(
      await post({
        vehicleId: v.id,
        kind: 'fuel',
        cardId: own.id,
        fuelType: 'diesel',
        amount: 100,
      }),
    );
    expect(await balances()).toEqual([400, 300, 200]);
    const edit = async (body: Record<string, unknown>): Promise<Receipt> => {
      const res = await request(app)
        .patch(`/api/v1/fleet/receipts/${receipt.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ kind: 'fuel', fuelType: 'diesel', ...body, version: receipt.version });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      receipt = data<Receipt>(res);
      return receipt;
    };

    // The card changed: the car's own is whole again, car w's pays.
    expect(await edit({ cardId: wCard.id })).toMatchObject({ cardVehicleCode: w.code });
    expect(await balances()).toEqual([500, 200, 200]);
    // The amount changed on the other card.
    await edit({ amount: 150 });
    expect(await balances()).toEqual([500, 150, 200]);
    // Onto the spare card.
    expect(await edit({ cardId: spare.id })).toMatchObject({ cardLabel: 'اسبير' });
    expect(await balances()).toEqual([500, 300, 50]);
    // The receipt moved to car w — the card is the same, so no money moves.
    expect(await edit({ vehicleId: w.id })).toMatchObject({ vehicleCode: w.code });
    expect(await balances()).toEqual([500, 300, 50]);
    // The kind changed: washing is the fund's — the spare card gets its money back.
    expect(await edit({ kind: 'wash', fuelType: null, cardId: null })).toMatchObject({
      source: 'custody',
      cardId: null,
    });
    expect(await balances()).toEqual([500, 300, 200]);
    // Fuel again, off car w's own card now that the receipt is car w's.
    await edit({ cardId: wCard.id, amount: 60 });
    expect(await balances()).toEqual([500, 240, 200]);
    // The source changed: the fund pays, the card is whole.
    expect(await edit({ cardId: null })).toMatchObject({ source: 'custody' });
    expect(await balances()).toEqual([500, 300, 200]);

    // Every move is on the log of the card it touched, with the car the receipt was for. (A take is
    // dated the receipt's day, a give-back the moment it happened — so compared as sets.)
    const amounts = async (cardId: string): Promise<number[]> =>
      (await cardLog(cardId))
        .filter((line) => line.kind === 'receipt')
        .map((line) => line.amount)
        .sort((a, b) => a - b);
    expect(await amounts(own.id)).toEqual([-100, 100]);
    expect(await amounts(wCard.id)).toEqual([-150, -100, -60, 60, 100, 150]);
    expect(await amounts(spare.id)).toEqual([-150, 150]);
    const spareCars = (await cardLog(spare.id))
      .filter((line) => line.kind === 'receipt')
      .map((line) => line.receiptVehicleCode);
    // The receipt is car w's now — the log names the car it is for today.
    expect(spareCars).toEqual([w.code, w.code]);

    // Deleting a receipt the fund paid moves no card.
    expect(
      (
        await request(app)
          .delete(`/api/v1/fleet/receipts/${receipt.id}`)
          .set('Authorization', `Bearer ${adminToken}`)
      ).status,
    ).toBe(204);
    expect(await balances()).toEqual([500, 300, 200]);
  });

  it('«كم» is kept on the fuel receipt alone — optional, cleared off any other kind, never an odometer reading', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const readings = async (): Promise<number> =>
      FleetOdometerLogModel.countDocuments({ vehicleId: new Types.ObjectId(v.id) }).exec();
    const before = await readings();
    const made = await post({
      vehicleId: v.id,
      kind: 'fuel',
      fuelType: 'diesel',
      amount: 155,
      odometer: 154320,
    });
    expect(made.status).toBe(201);
    let receipt = data<Receipt>(made);
    expect(receipt.odometer).toBe(154320);
    // Optional: a fuel receipt without it is whole, and reads null.
    const none = await post({ vehicleId: v.id, kind: 'fuel', fuelType: 'diesel', amount: 10 });
    expect(none.status).toBe(201);
    expect(data<Receipt>(none).odometer).toBeNull();
    // A whole number from zero up, and fuel only.
    for (const odometer of [-1, 12.5, '154320']) {
      expect(
        (await post({ vehicleId: v.id, kind: 'fuel', fuelType: 'diesel', amount: 1, odometer }))
          .status,
        String(odometer),
      ).toBe(400);
    }
    expect((await post({ vehicleId: v.id, kind: 'tyres', amount: 1, odometer: 100 })).status).toBe(
      400,
    );
    expect(
      (await post({ vehicleId: v.id, kind: 'maintenance', amount: 1, odometer: 100 })).status,
    ).toBe(400);

    const edit = async (body: Record<string, unknown>): Promise<Receipt> => {
      const res = await request(app)
        .patch(`/api/v1/fleet/receipts/${receipt.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ ...body, version: receipt.version });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      receipt = data<Receipt>(res);
      return receipt;
    };
    // An edit that does not mention it keeps it; null clears it; a number writes it.
    expect((await edit({ kind: 'fuel', fuelType: 'diesel', amount: 160 })).odometer).toBe(154320);
    expect((await edit({ kind: 'fuel', fuelType: 'diesel', odometer: null })).odometer).toBeNull();
    expect((await edit({ kind: 'fuel', fuelType: 'diesel', odometer: 154400 })).odometer).toBe(
      154400,
    );
    // The receipt stops being fuel: «كم» goes with it.
    expect((await edit({ kind: 'tyres', fuelType: null })).odometer).toBeNull();

    // On the list, and ordered by its arrow. Written 9000 first: the list's own order (newest
    // first) would put 5000 on top, so only a real «كم» sort reads 9000, 5000 — and the two empty
    // ones first going up.
    for (const odometer of [9000, 5000]) {
      expect(
        (await post({ vehicleId: v.id, kind: 'fuel', fuelType: 'diesel', amount: 1, odometer }))
          .status,
      ).toBe(201);
    }
    const byOdometer = async (sort: string): Promise<(number | null)[]> => {
      const res = await request(app)
        .get('/api/v1/fleet/receipts')
        .query({ vehicleCodes: v.code, sort })
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      return data<Receipt[]>(res).map((row) => row.odometer);
    };
    expect(await byOdometer('date:desc'), 'newest first when not sorted by «كم»').toEqual([
      5000,
      9000,
      null,
      null,
    ]);
    expect(await byOdometer('odometer:desc')).toEqual([9000, 5000, null, null]);
    expect(await byOdometer('odometer:asc')).toEqual([null, null, 5000, 9000]);
    // The odometer screen never heard of any of it.
    expect(await readings()).toBe(before);
  });

  it('fuel from the fund, tyres, washing and «صيانة» go to the custody ledger — a dealership bill never does', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const fuel = await post({
      vehicleId: v.id,
      kind: 'fuel',
      fuelType: 'petrol80',
      amount: 315,
      driverName: 'محمد الشبراوي',
    });
    expect(fuel.status).toBe(201);
    expect(data<Receipt>(fuel)).toMatchObject({ source: 'custody', cardId: null, litres: 20 });
    expect((await post({ vehicleId: v.id, kind: 'tyres', amount: 1400 })).status).toBe(201);
    expect(
      (await post({ vehicleId: v.id, kind: 'wash', amount: 120, date: '2026-10-02' })).status,
    ).toBe(201);
    // «صيانة تكون زى الكاوتش والغسيل وتخصم من العهده».
    const maintenance = await post({
      vehicleId: v.id,
      kind: 'maintenance',
      amount: 750,
      driverName: 'محمد الشبراوي',
      date: '2026-10-03',
    });
    expect(maintenance.status).toBe(201);
    expect(data<Receipt>(maintenance)).toMatchObject({
      kind: 'maintenance',
      source: 'custody',
      cardId: null,
      fuelType: null,
      litres: null,
      odometer: null,
      company: null,
      driverName: 'محمد الشبراوي',
    });
    // A private car's dealership bill on the same car, recorded with no invoice number: kept on
    // its own screen, never a movement of the fund.
    await FleetDealershipInvoiceModel.create({
      visitId: new Types.ObjectId(),
      vehicleId: new Types.ObjectId(v.id),
      outDate: new Date('2026-10-02T00:00:00.000Z'),
      workKind: 'repair',
      workTypeLabel: 'إصلاح',
      privateCar: true,
      invoiceAmount: 850,
      side: 'custody',
    });

    const totals = await request(app)
      .get('/api/v1/fleet/receipts/summary')
      .query({ vehicleCodes: v.code })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(data<Record<string, number>>(totals)).toMatchObject({
      count: 4,
      custodyTotal: 2585,
      cardTotal: 0,
      fuelTotal: 315,
      fuelLitres: 20,
      tyresTotal: 1400,
      washTotal: 120,
      maintenanceTotal: 750,
    });
    const onlyMaintenance = await request(app)
      .get('/api/v1/fleet/receipts')
      .query({ vehicleCodes: v.code, kind: 'maintenance' })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(data<Receipt[]>(onlyMaintenance).map((row) => row.amount)).toEqual([750]);

    const ledger = await request(app)
      .get('/api/v1/fleet/custody/summary')
      .query({ vehicleCodes: v.code })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(ledger.status).toBe(200);
    const figures = data<FleetCustodySummaryDto>(ledger);
    expect(figures).toMatchObject({
      count: 4,
      total: 2585,
      maintenance: 750,
      fuel: 315,
      tyres: 1400,
      wash: 120,
      vehicles: [
        {
          vehicleCode: v.code,
          maintenance: 750,
          fuel: 315,
          tyres: 1400,
          wash: 120,
          total: 2585,
        },
      ],
    });
    expect(figures).not.toHaveProperty('dealership');
    const ofMaintenance = await request(app)
      .get('/api/v1/fleet/custody/movements')
      .query({ vehicleCodes: v.code, source: 'maintenance' })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(data<FleetCustodyMovementDto[]>(ofMaintenance)).toEqual([
      expect.objectContaining({
        id: data<Receipt>(maintenance).id,
        ref: 'receipt',
        source: 'maintenance',
        driverName: 'محمد الشبراوي',
        amount: 750,
      }),
    ]);
    // «التوكيل» is no longer a custody kind: asking for it is refused, never read as «everything».
    const byDealership = await request(app)
      .get('/api/v1/fleet/custody/summary')
      .query({ vehicleCodes: v.code, source: 'dealership' })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(byDealership.status).toBe(400);
    const movements = await request(app)
      .get('/api/v1/fleet/custody/movements')
      .query({ vehicleCodes: v.code, source: 'fuel' })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(
      data<{ ref: string; source: string; driverName: string | null; fuelType: string | null }[]>(
        movements,
      ),
    ).toEqual(
      [
        {
          ref: 'receipt',
          source: 'fuel',
          driverName: 'محمد الشبراوي',
          fuelType: 'petrol80',
        } as never,
      ].map((row) => expect.objectContaining(row)),
    );
    // The driver filter finds the typed name — on the fuel and on the maintenance alike.
    const byDriver = await request(app)
      .get('/api/v1/fleet/custody/movements')
      .query({ vehicleCodes: v.code, driver: 'الشبراوي' })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(data<{ source: string }[]>(byDriver).map((row) => row.source)).toEqual([
      'maintenance',
      'fuel',
    ]);
  });

  it('orders «كل الحركات» by the arrows over the whole filtered set, several columns at once', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const fuel = await post({
      vehicleId: v.id,
      kind: 'fuel',
      fuelType: 'petrol80',
      amount: 315,
      driverName: 'محمد الشبراوي',
    });
    expect(fuel.status).toBe(201);
    expect((await post({ vehicleId: v.id, kind: 'tyres', amount: 1400 })).status).toBe(201);
    expect(
      (
        await post({
          vehicleId: v.id,
          kind: 'wash',
          amount: 120,
          driverName: 'أحمد',
          date: '2026-10-02',
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await post({
          vehicleId: v.id,
          kind: 'maintenance',
          amount: 50,
          driverName: 'زياد',
          date: '2026-09-30',
        })
      ).status,
    ).toBe(201);

    type Line = { amount: number; source: string; driverName: string | null };
    const read = async (query: Record<string, string | number>) => {
      const res = await request(app)
        .get('/api/v1/fleet/custody/movements')
        .query({ vehicleCodes: v.code, ...query })
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      return {
        rows: data<Line[]>(res),
        total: (res.body as { meta: PageMeta }).meta.totalItems,
      };
    };
    const amounts = async (query: Record<string, string | number>) =>
      (await read(query)).rows.map((row) => row.amount);

    // No order chosen: newest first, as the ledger always opened — on one day, the later entry first.
    expect(await amounts({})).toEqual([120, 1400, 315, 50]);
    // Turned round, the mirror of it — the day's two entries too, as `_id` closes a tie elsewhere.
    expect(await amounts({ sort: 'date:asc' })).toEqual([50, 315, 1400, 120]);
    expect(await amounts({ sort: 'amount:asc' })).toEqual([50, 120, 315, 1400]);
    expect(await amounts({ sort: 'amount:desc' })).toEqual([1400, 315, 120, 50]);
    // The tyres name nobody: last whichever way the arrow points.
    expect(await amounts({ sort: 'driverName:asc' })).toEqual([120, 50, 315, 1400]);
    expect(await amounts({ sort: 'driverName:desc' })).toEqual([315, 50, 120, 1400]);
    // The kind in the filter's order — «صيانة», fuel, tyres, wash — «صيانة» where «التوكيل» was,
    // and a second column breaking no tie.
    expect((await read({ sort: 'source:asc,amount:desc' })).rows.map((r) => r.source)).toEqual([
      'maintenance',
      'fuel',
      'tyres',
      'wash',
    ]);
    // Over the WHOLE set, then cut: the second page of two holds the dearest two.
    expect(await amounts({ sort: 'amount:asc', pageSize: 2, page: 2 })).toEqual([315, 1400]);
    // The platform's single column, from a client that sends no `sort`.
    expect(await amounts({ sortBy: 'amount', sortDir: 'asc' })).toEqual([50, 120, 315, 1400]);
    // A column the ledger does not know changes nothing — never a 400.
    expect(await amounts({ sort: 'nope:asc' })).toEqual([120, 1400, 315, 50]);
    // The order never changes what is counted.
    for (const sort of ['amount:asc', 'driverName:desc', 'nope:asc']) {
      expect((await read({ sort })).total, sort).toBe(4);
    }
    // The figures are never ordered: their query refuses the parameter.
    expect(
      (
        await request(app)
          .get('/api/v1/fleet/custody/summary')
          .query({ vehicleCodes: v.code, sort: 'amount:asc' })
          .set('Authorization', `Bearer ${adminToken}`)
      ).status,
    ).toBe(400);
  });

  it('«داش بورد» reads the board’s own set — its figures ARE the summary’s, every way it is filtered', async () => {
    const v1 = data<FleetVehicleDto>(await createVehicle(adminToken));
    const v2 = data<FleetVehicleDto>(await createVehicle(adminToken));
    const made = async (body: Record<string, unknown>): Promise<Receipt> => {
      const res = await post(body);
      expect(res.status).toBe(201);
      return data<Receipt>(res);
    };
    const petrol = await made({
      vehicleId: v1.id,
      kind: 'fuel',
      fuelType: 'petrol80',
      amount: 315,
      driverName: 'سائق اللوحة',
      date: '2026-08-10',
    });
    const diesel = await made({
      vehicleId: v2.id,
      kind: 'fuel',
      fuelType: 'diesel',
      amount: 500,
      driverName: 'محمد الشبراوي',
      date: '2026-10-03',
    });
    await made({
      vehicleId: v1.id,
      kind: 'tyres',
      amount: 1400,
      driverName: 'محمد الشبراوي',
      date: '2026-10-05',
    });
    await made({ vehicleId: v2.id, kind: 'wash', amount: 120, date: '2026-10-06' });
    // A receipt deleted on its own screen leaves the ledger and the dashboard alike.
    const gone = await made({ vehicleId: v1.id, kind: 'wash', amount: 80, date: '2026-10-07' });
    expect(
      (
        await request(app)
          .delete(`/api/v1/fleet/receipts/${gone.id}`)
          .set('Authorization', `Bearer ${adminToken}`)
      ).status,
    ).toBe(204);
    // «صيانة» from the fund on the 4th — where a private car's dealership bill used to sit.
    await made({
      vehicleId: v1.id,
      kind: 'maintenance',
      amount: 850,
      driverName: 'سائق اللوحة',
      date: '2026-10-04',
    });
    // The dealership's bills — a private car's with no invoice number among them — are no
    // movement of the fund: none is counted anywhere below.
    const bill = (over: Record<string, unknown>) => ({
      visitId: new Types.ObjectId(),
      vehicleId: new Types.ObjectId(v1.id),
      outDate: new Date('2026-10-04T00:00:00.000Z'),
      workKind: 'repair' as const,
      workTypeLabel: 'إصلاح',
      privateCar: true,
      invoiceAmount: 850,
      side: 'custody' as const,
      ...over,
    });
    await FleetDealershipInvoiceModel.create([
      bill({}),
      bill({ vehicleId: new Types.ObjectId(v2.id), invoiceAmount: 9999, isDeleted: true }),
      bill({ invoiceNumber: '48213', invoiceAmount: 3250, privateCar: false, side: 'dealership' }),
      bill({ invoiceAmount: null, side: null, outDate: new Date('2026-09-01T00:00:00.000Z') }),
    ]);

    const codes = `${v1.code},${v2.code}`;
    const read = async (path: string, query: Record<string, string>) => {
      const res = await request(app)
        .get(`/api/v1/fleet/custody/${path}`)
        .query(query)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status, `${path} ${JSON.stringify(query)}`).toBe(200);
      return res;
    };
    type Dashboard = FleetCustodySummaryDto & Record<string, unknown>;
    // The totals agree: for every filter the board offers, the dashboard's figures and per-car
    // lines are the summary's, and its count is the movements' count.
    for (const query of [
      { vehicleCodes: codes },
      { vehicleCodes: v1.code },
      { vehicleCodes: codes, source: 'fuel,wash' },
      { vehicleCodes: codes, source: 'maintenance' },
      { vehicleCodes: codes, driver: 'الشبراوي' },
      { vehicleCodes: codes, driver: 'اللوحة' },
      { vehicleCodes: codes, from: '2026-10-01', to: '2026-10-31' },
    ]) {
      const summary = data<FleetCustodySummaryDto>(await read('summary', query));
      const dashboard = data<Dashboard>(await read('dashboard', query));
      const {
        count,
        total,
        maintenance,
        fuel,
        tyres,
        wash,
        vehicles,
        fundTotal,
        fundCharged,
        fundSpent,
      } = dashboard;
      expect(
        {
          count,
          total,
          maintenance,
          fuel,
          tyres,
          wash,
          vehicles,
          fundTotal,
          fundCharged,
          fundSpent,
        },
        JSON.stringify(query),
      ).toEqual(summary);
      const movements = await read('movements', { ...query, pageSize: '1' });
      expect(count, JSON.stringify(query)).toBe(
        (movements.body as { meta: PageMeta }).meta.totalItems,
      );
    }

    const whole = data<FleetCustodyDashboardDto>(await read('dashboard', { vehicleCodes: codes }));
    const litres = (petrol.litres ?? 0) + (diesel.litres ?? 0);
    expect(whole).toMatchObject({
      count: 5,
      total: 3185,
      maintenance: 850,
      fuel: 815,
      tyres: 1400,
      wash: 120,
      vehicleCount: 2,
      counts: { maintenance: 1, fuel: 2, tyres: 1, wash: 1 },
      // «المصدر»: every movement is a receipt from the fund.
      bySource: [{ ref: 'receipt', count: 5, amount: 3185 }],
      noDriver: { count: 1, amount: 120 },
      litresMissing: 0,
    });
    expect(whole).not.toHaveProperty('dealership');
    expect(whole.alerts).not.toHaveProperty('pendingPrivateBills');
    // No memo in this suite: every receipt of the set is «خارج المذكرات», each under its kind.
    expect(whole.memoStates.outside).toEqual({
      count: 5,
      amount: 3185,
      byKind: {
        maintenance: { count: 1, amount: 850 },
        fuel: { count: 2, amount: 815 },
        tyres: { count: 1, amount: 1400 },
        wash: { count: 1, amount: 120 },
      },
    });
    expect(whole.memoStates.replenished).toMatchObject({ count: 0, amount: 0 });
    expect(whole.memoStates.pending).toMatchObject({ count: 0, amount: 0 });
    expect(whole.litres).toBeCloseTo(litres, 2);
    expect(whole.fuelTypes.map((line) => [line.fuelType, line.count, line.amount])).toEqual([
      ['petrol80', 1, 315],
      ['diesel', 1, 500],
    ]);
    expect(whole.drivers).toEqual([
      expect.objectContaining({
        driverName: 'محمد الشبراوي',
        maintenance: 0,
        fuel: 500,
        tyres: 1400,
        total: 1900,
      }),
      expect.objectContaining({
        driverName: 'سائق اللوحة',
        maintenance: 850,
        fuel: 315,
        total: 1165,
        count: 2,
      }),
    ]);
    // Month by month, September's nothing kept between August and October.
    expect(whole.timeline.granularity).toBe('month');
    expect(whole.timeline.buckets.map((b) => [b.key, b.total, b.count])).toEqual([
      ['2026-08', 315, 1],
      ['2026-09', 0, 0],
      ['2026-10', 2870, 4],
    ]);
    expect(whole.timeline.buckets[2]).toMatchObject({
      maintenance: 850,
      fuel: 500,
      tyres: 1400,
      wash: 120,
    });

    // Inside one month, day by day — every day of October, the maintenance on its own day.
    const october = data<FleetCustodyDashboardDto>(
      await read('dashboard', { vehicleCodes: codes, from: '2026-10-01', to: '2026-10-31' }),
    );
    expect(october.timeline.granularity).toBe('day');
    expect(october.timeline.buckets).toHaveLength(31);
    expect(october.timeline.buckets[0]?.key).toBe('2026-10-01');
    expect(october.timeline.buckets[30]?.key).toBe('2026-10-31');
    expect(october.timeline.buckets.find((b) => b.key === '2026-10-04')).toMatchObject({
      maintenance: 850,
      total: 850,
      count: 1,
    });
    expect(october.timeline.buckets.find((b) => b.key === '2026-10-07')).toMatchObject({
      total: 0,
    });

    // The figures' grant and the figures' parameters: never ordered, never paged.
    const refused = async (query: Record<string, string>, token: string) =>
      (
        await request(app)
          .get('/api/v1/fleet/custody/dashboard')
          .query(query)
          .set('Authorization', `Bearer ${token}`)
      ).status;
    expect(await refused({ vehicleCodes: codes, sort: 'amount:asc' }, adminToken)).toBe(400);
    expect(await refused({ vehicleCodes: codes, page: '2' }, adminToken)).toBe(400);
    expect(await refused({}, branchAToken)).toBe(403);
    expect((await request(app).get('/api/v1/fleet/custody/dashboard')).status).toBe(401);
  });

  it('a fuel receipt from the fund names its «الشركة» — optional, refused on a card, dropped when it leaves the fund or fuel', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const card = await chargedCard(v.id, 1000);
    const fund = { vehicleId: v.id, kind: 'fuel', fuelType: 'petrol92', amount: 345 };
    // «ومش عاوز اى داتا اجبارى»: none picked is a whole receipt, «بدون شركة».
    const plain = await post(fund);
    expect(plain.status).toBe(201);
    expect(data<Receipt>(plain)).toMatchObject({ source: 'custody', company: null });
    const named = await post({ ...fund, company: 'chillout' });
    expect(named.status).toBe(201);
    let receipt = data<Receipt>(named);
    expect(receipt).toMatchObject({ source: 'custody', cardId: null, company: 'chillout' });
    // A card has its own company; tyres and washing have none.
    expect((await post({ ...fund, cardId: card.id, company: 'wataniya' })).status).toBe(400);
    expect(
      (await post({ vehicleId: v.id, kind: 'tyres', amount: 900, company: 'wataniya' })).status,
    ).toBe(400);
    expect((await post({ ...fund, company: 'shell' })).status).toBe(400);

    const edit = async (body: Record<string, unknown>, status = 200): Promise<Receipt> => {
      const res = await request(app)
        .patch(`/api/v1/fleet/receipts/${receipt.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ kind: 'fuel', fuelType: 'petrol92', ...body, version: receipt.version });
      expect(res.status, JSON.stringify(res.body)).toBe(status);
      if (status === 200) receipt = data<Receipt>(res);
      return receipt;
    };
    // Left out of an edit, it is kept; `null` clears it; another company replaces it.
    expect(await edit({ amount: 300 })).toMatchObject({ amount: 300, company: 'chillout' });
    expect(await edit({ company: null })).toMatchObject({ company: null });
    expect(await edit({ company: 'wataniya' })).toMatchObject({ company: 'wataniya' });
    // Onto a card: the receipt's own company goes — the card names its company now.
    expect(await edit({ cardId: card.id })).toMatchObject({
      source: 'card',
      company: null,
      cardCompany: 'wataniya',
    });
    // A company named on a receipt that stays on its card is refused, the row untouched.
    await edit({ company: 'chillout' }, 400);
    expect(receipt).toMatchObject({ source: 'card', company: null });
    // Back to the fund: none until the clerk picks one again — never guessed from the card.
    expect(await edit({ cardId: null })).toMatchObject({ source: 'custody', company: null });
    expect(await edit({ company: 'chillout' })).toMatchObject({ company: 'chillout' });
    // Off fuel: washing has no company.
    expect(await edit({ kind: 'wash', fuelType: null })).toMatchObject({
      kind: 'wash',
      company: null,
    });

    // The list and «كل الحركات» carry it.
    const named2 = data<Receipt>(await post({ ...fund, amount: 200, company: 'wataniya' }));
    const listed = data<Receipt[]>(
      await request(app)
        .get('/api/v1/fleet/receipts')
        .query({ vehicleCodes: v.code, kind: 'fuel', source: 'custody' })
        .set('Authorization', `Bearer ${adminToken}`),
    );
    expect(listed.find((row) => row.id === named2.id)).toMatchObject({ company: 'wataniya' });
    expect(listed.find((row) => row.id === data<Receipt>(plain).id)).toMatchObject({
      company: null,
    });
    const movements = data<{ id: string; company: string | null }[]>(
      await request(app)
        .get('/api/v1/fleet/custody/movements')
        .query({ vehicleCodes: v.code, source: 'fuel,wash' })
        .set('Authorization', `Bearer ${adminToken}`),
    );
    expect(movements.find((row) => row.id === named2.id)?.company).toBe('wataniya');
    expect(movements.find((row) => row.id === receipt.id)?.company).toBeNull();
  });

  it('«لوحة تحكم» reads the owner’s design off the same set — the days, the fuel by company, the alerts', async () => {
    const v1 = data<FleetVehicleDto>(await createVehicle(adminToken));
    const v2 = data<FleetVehicleDto>(await createVehicle(adminToken));
    const made = async (body: Record<string, unknown>): Promise<Receipt> => {
      const res = await post(body);
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      return data<Receipt>(res);
    };
    // Car 1 fuelled twice from the fund on the 4th — once at «شل أوت», once at «وطنية».
    const chill = await made({
      vehicleId: v1.id,
      kind: 'fuel',
      fuelType: 'petrol92',
      amount: 345,
      company: 'chillout',
      date: '2026-10-04',
    });
    const wat = await made({
      vehicleId: v1.id,
      kind: 'fuel',
      fuelType: 'diesel',
      amount: 465,
      company: 'wataniya',
      date: '2026-10-04',
    });
    // A third fuelling that day, off a card: not the fund's, so neither an alert nor in the split.
    const card = await chargedCard(v1.id, 1000);
    await made({
      vehicleId: v1.id,
      kind: 'fuel',
      fuelType: 'petrol92',
      amount: 100,
      cardId: card.id,
      date: '2026-10-04',
    });
    // Car 2: fuel with no company («بدون شركة»), and the same wash written twice.
    const plain = await made({
      vehicleId: v2.id,
      kind: 'fuel',
      fuelType: 'petrol80',
      amount: 315,
      date: '2026-10-06',
    });
    const wash = await made({ vehicleId: v2.id, kind: 'wash', amount: 120, date: '2026-10-06' });
    await made({ vehicleId: v2.id, kind: 'wash', amount: 120, date: '2026-10-06' });
    // A deleted copy is no copy, and no receipt without a photo either; a deleted fuelling is in
    // no company and no fuel type.
    const gone = await made({ vehicleId: v2.id, kind: 'wash', amount: 120, date: '2026-10-06' });
    const goneFuel = await made({
      vehicleId: v2.id,
      kind: 'fuel',
      fuelType: 'petrol95',
      amount: 200,
      company: 'chillout',
      date: '2026-10-06',
    });
    for (const deleted of [gone, goneFuel]) {
      expect(
        (
          await request(app)
            .delete(`/api/v1/fleet/receipts/${deleted.id}`)
            .set('Authorization', `Bearer ${adminToken}`)
        ).status,
      ).toBe(204);
    }
    // One paper has its photo.
    expect(
      (
        await request(app)
          .post(`/api/v1/fleet/receipts/${wash.id}/image`)
          .set('Authorization', `Bearer ${adminToken}`)
          .attach('file', PNG, 'receipt.png')
      ).status,
    ).toBe(200);
    // «صيانة» from the fund on the 1st, with no photo.
    await made({ vehicleId: v1.id, kind: 'maintenance', amount: 850, date: '2026-10-01' });
    // The dealership: a private car's bill recorded with no number, private bills still waiting
    // for their invoice, and others besides — none of them the fund's, so none is counted or
    // raised.
    const bill = (over: Record<string, unknown>) => ({
      visitId: new Types.ObjectId(),
      vehicleId: new Types.ObjectId(v1.id),
      outDate: new Date('2026-10-01T00:00:00.000Z'),
      workKind: 'maintenance' as const,
      workTypeLabel: 'صيانة',
      privateCar: true,
      invoiceAmount: null,
      side: null,
      ...over,
    });
    await FleetDealershipInvoiceModel.create([
      bill({ invoiceAmount: 850, side: 'custody' }),
      bill({ outDate: new Date('2026-10-02T00:00:00.000Z') }),
      bill({ vehicleId: new Types.ObjectId(v2.id), outDate: new Date('2026-10-05T00:00:00.000Z') }),
      bill({ outDate: new Date('2026-09-01T00:00:00.000Z') }),
      bill({ outDate: new Date('2026-08-01T00:00:00.000Z'), isDeleted: true }),
      bill({ outDate: new Date('2026-08-02T00:00:00.000Z'), privateCar: false }),
    ]);

    const codes = `${v1.code},${v2.code}`;
    const read = async (query: Record<string, string>): Promise<FleetCustodyDashboardDto> => {
      const res = await request(app)
        .get('/api/v1/fleet/custody/dashboard')
        .query(query)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status, JSON.stringify(query)).toBe(200);
      return data<FleetCustodyDashboardDto>(res);
    };
    const whole = await read({ vehicleCodes: codes });
    // Six receipts from the fund, no bill; the maintenance on the 1st to the receipts on the 6th is
    // six days, both ends kept.
    expect(whole.count).toBe(6);
    expect(whole.periodDays).toBe(6);
    // «وطنيه لوخدها وشيل اوت لوحدها»: each company with its own fuel types under it.
    expect(whole.fuelByCompany).toEqual({
      companies: [
        {
          company: 'wataniya',
          amount: 465,
          count: 1,
          litres: wat.litres,
          types: [{ fuelType: 'diesel', amount: 465, count: 1, litres: wat.litres }],
        },
        {
          company: 'chillout',
          amount: 345,
          count: 1,
          litres: chill.litres,
          types: [{ fuelType: 'petrol92', amount: 345, count: 1, litres: chill.litres }],
        },
      ],
      none: {
        amount: 315,
        count: 1,
        litres: plain.litres,
        types: [{ fuelType: 'petrol80', amount: 315, count: 1, litres: plain.litres }],
      },
    });
    expect(
      whole.fuelByCompany.companies.reduce((total, line) => total + line.amount, 0) +
        whole.fuelByCompany.none.amount,
    ).toBe(whole.fuel);
    expect(whole.fuelTypes.map((line) => [line.fuelType, line.companies])).toEqual([
      ['petrol80', []],
      ['petrol92', ['chillout']],
      ['diesel', ['wataniya']],
    ]);
    // The receipts' alerts alone — no dealership bill, waiting or recorded, raises one.
    expect(whole.alerts).toEqual({
      doubleFuel: [{ vehicleId: v1.id, vehicleCode: v1.code, date: '2026-10-04', count: 2 }],
      // Six receipts from the fund, one with its photo.
      receiptsWithoutPhoto: 5,
      duplicateReceipts: 1,
    });

    // The board's dates: October's every day.
    const october = await read({ vehicleCodes: codes, from: '2026-10-01', to: '2026-10-31' });
    expect(october.periodDays).toBe(31);
    // The board's cars.
    const second = await read({ vehicleCodes: v2.code });
    expect(second.alerts).toEqual({
      doubleFuel: [],
      receiptsWithoutPhoto: 2,
      duplicateReceipts: 1,
    });
    // «صيانة» alone: the one receipt, on its one day.
    const maintenance = await read({ vehicleCodes: codes, source: 'maintenance' });
    expect(maintenance).toMatchObject({ count: 1, total: 850, maintenance: 850 });
    expect(maintenance.alerts).toEqual({
      doubleFuel: [],
      receiptsWithoutPhoto: 1,
      duplicateReceipts: 0,
    });
    expect(maintenance.periodDays).toBe(1);
    // Nothing matched: no period, no split, no alert.
    const empty = await read({ vehicleCodes: codes, from: '2027-01-01', to: '2026-12-31' });
    expect(empty).toMatchObject({
      count: 0,
      periodDays: 0,
      fuelByCompany: {
        companies: [{ types: [] }, { types: [] }],
        none: { amount: 0, count: 0, litres: 0, types: [] },
      },
      alerts: {
        doubleFuel: [],
        receiptsWithoutPhoto: 0,
        duplicateReceipts: 0,
      },
    });
  });

  it('«السجل» of one car is `/movements` over the board’s filters and that car — receipts only, never a dealership bill', async () => {
    const v1 = data<FleetVehicleDto>(await createVehicle(adminToken));
    const v2 = data<FleetVehicleDto>(await createVehicle(adminToken));
    const made = async (body: Record<string, unknown>): Promise<Receipt> => {
      const res = await post(body);
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      return data<Receipt>(res);
    };
    const fuel = await made({
      vehicleId: v1.id,
      kind: 'fuel',
      fuelType: 'diesel',
      amount: 465,
      company: 'wataniya',
      date: '2026-10-04',
    });
    const tyres = await made({ vehicleId: v1.id, kind: 'tyres', amount: 1400, date: '2026-10-06' });
    const wash = await made({ vehicleId: v1.id, kind: 'wash', amount: 120, date: '2026-09-20' });
    const maintenance = await made({
      vehicleId: v1.id,
      kind: 'maintenance',
      amount: 850,
      date: '2026-10-01',
    });
    // Another car, and a receipt off a card: in no log of car 1's.
    await made({
      vehicleId: v2.id,
      kind: 'fuel',
      fuelType: 'petrol92',
      amount: 345,
      date: '2026-10-05',
    });
    const card = await chargedCard(v1.id, 1000);
    await made({
      vehicleId: v1.id,
      kind: 'fuel',
      fuelType: 'petrol92',
      amount: 100,
      cardId: card.id,
      date: '2026-10-05',
    });
    // A deleted receipt is in no log.
    const gone = await made({ vehicleId: v1.id, kind: 'wash', amount: 99, date: '2026-10-07' });
    expect(
      (
        await request(app)
          .delete(`/api/v1/fleet/receipts/${gone.id}`)
          .set('Authorization', `Bearer ${adminToken}`)
      ).status,
    ).toBe(204);
    // The dealership's bills on car 1 — a private car's with no invoice number, one still
    // waiting, one with its number — and a line kept from the old book on a car the registry
    // never had, its code with a space in it: none of them is a movement of the fund.
    const BOOK = `كوستر ${v1.code}`;
    const bill = (over: Record<string, unknown>) => ({
      visitId: new Types.ObjectId(),
      vehicleId: new Types.ObjectId(v1.id),
      outDate: new Date('2026-10-01T00:00:00.000Z'),
      workKind: 'maintenance' as const,
      workTypeLabel: 'صيانة',
      privateCar: true,
      invoiceAmount: 850,
      side: 'custody' as const,
      ...over,
    });
    const bills = await FleetDealershipInvoiceModel.create([
      bill({}),
      bill({ invoiceAmount: null, side: null }),
      bill({ invoiceNumber: '48213', side: 'dealership' }),
      bill({
        vehicleId: null,
        vehicleCode: BOOK,
        invoiceAmount: 300,
        outDate: new Date('2026-10-03'),
      }),
    ]);
    const billIds = bills.map((doc) => String(doc._id));

    type Line = FleetCustodyMovementDto;
    const log = async (query: Record<string, string | number>) => {
      const res = await request(app)
        .get('/api/v1/fleet/custody/movements')
        .query(query)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status, JSON.stringify(query)).toBe(200);
      return { rows: data<Line[]>(res), total: (res.body as { meta: PageMeta }).meta.totalItems };
    };
    const ids = (rows: readonly Line[]) => rows.map((row) => row.id);

    // Everything car 1 drew on the fund, newest first — its receipts, «صيانة» among them.
    const car1 = await log({ vehicleId: v1.id });
    expect(ids(car1.rows)).toEqual([tyres.id, fuel.id, maintenance.id, wash.id]);
    expect(car1.total).toBe(4);
    expect(car1.rows.every((row) => row.ref === 'receipt')).toBe(true);
    for (const id of billIds) expect(ids(car1.rows)).not.toContain(id);
    expect(car1.rows.find((row) => row.id === fuel.id)).toMatchObject({
      source: 'fuel',
      fuelType: 'diesel',
      company: 'wataniya',
      vehicleCode: v1.code,
    });
    expect(car1.rows.find((row) => row.id === maintenance.id)).toMatchObject({
      source: 'maintenance',
      fuelType: null,
      company: null,
      detail: null,
      amount: 850,
    });
    // Its sum is car 1's line of «ملخص لكل سيارة», to the piastre — «صيانة» in its own column.
    const summary = data<FleetCustodySummaryDto>(
      await request(app)
        .get('/api/v1/fleet/custody/summary')
        .query({ vehicleCodes: `${v1.code},${v2.code}` })
        .set('Authorization', `Bearer ${adminToken}`),
    );
    const line = summary.vehicles.find((row) => row.vehicleId === v1.id);
    expect(car1.rows.reduce((total, row) => total + row.amount, 0)).toBe(line?.total);
    expect(line).toMatchObject({ maintenance: 850, fuel: 465, tyres: 1400, wash: 120 });
    // No line of the board is the old book's code: the bill on it is the dealership's alone.
    expect(summary.vehicles.map((row) => row.vehicleCode)).not.toContain(BOOK);

    // Over the board's filters, never instead of them: the dates, the kinds, the cars.
    expect(
      ids((await log({ vehicleId: v1.id, from: '2026-10-02', to: '2026-10-31' })).rows),
    ).toEqual([tyres.id, fuel.id]);
    expect(ids((await log({ vehicleId: v1.id, source: 'fuel,maintenance' })).rows)).toEqual([
      fuel.id,
      maintenance.id,
    ]);
    expect(
      ids((await log({ vehicleId: v1.id, vehicleCodes: `${v1.code},${v2.code}` })).rows),
    ).toHaveLength(4);
    // A car the board's cars leave out has nothing in its log.
    expect((await log({ vehicleId: v1.id, vehicleCodes: v2.code })).total).toBe(0);
    // Paged as a car's «السجل» on the board is (25 / 50 / 100).
    const second = await log({ vehicleId: v1.id, pageSize: 3, page: 2 });
    expect(ids(second.rows)).toEqual([wash.id]);
    expect(second.total).toBe(4);

    // The old book's code still reads — and finds nothing: its bill is no movement of the fund.
    expect((await log({ bookCode: BOOK })).total).toBe(0);
    // `vehicleCodes` cuts the same words into two codes — «كوستر» and car 1's — and finds car 1.
    const cut = await log({ vehicleCodes: BOOK });
    expect(ids(cut.rows)).toEqual(ids(car1.rows));
    expect((await log({ bookCode: v1.code })).total).toBe(0);
    // Both given, both must hold — and no line is both.
    expect((await log({ vehicleId: v1.id, bookCode: BOOK })).total).toBe(0);
    // Not a car, or «التوكيل» as a kind: refused, never read as «every car» or «every kind».
    for (const query of [{ vehicleId: '160' }, { bookCode: '' }, { source: 'dealership' }]) {
      const res = await request(app)
        .get('/api/v1/fleet/custody/movements')
        .query(query)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status, JSON.stringify(query)).toBe(400);
    }
  });

  it('editing a receipt moves the money between cards, and the screens are their own grants', async () => {
    const v = data<FleetVehicleDto>(await createVehicle(adminToken));
    const card = await chargedCard(v.id, 500);
    const receipt = data<Receipt>(
      await post({
        vehicleId: v.id,
        kind: 'fuel',
        cardId: card.id,
        fuelType: 'petrol95',
        amount: 190,
      }),
    );
    expect((await readCard(card.id)).balance).toBe(310);
    // Re-pointed to the fund: the card is whole again.
    const moved = await request(app)
      .patch(`/api/v1/fleet/receipts/${receipt.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        kind: 'fuel',
        cardId: null,
        fuelType: 'petrol95',
        amount: 190,
        version: receipt.version,
      });
    expect(moved.status).toBe(200);
    expect(data<Receipt>(moved)).toMatchObject({ source: 'custody', cardId: null, litres: 10 });
    expect((await readCard(card.id)).balance).toBe(500);
    // And back onto the card with another amount.
    const back = await request(app)
      .patch(`/api/v1/fleet/receipts/${receipt.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        kind: 'fuel',
        cardId: card.id,
        fuelType: 'petrol95',
        amount: 95,
        version: data<Receipt>(moved).version,
      });
    expect(back.status).toBe(200);
    expect((await readCard(card.id)).balance).toBe(405);

    expect(
      (
        await request(app)
          .get('/api/v1/fleet/receipts')
          .set('Authorization', `Bearer ${branchAToken}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .get('/api/v1/fleet/custody/summary')
          .set('Authorization', `Bearer ${branchAToken}`)
      ).status,
    ).toBe(403);
  });

  it('«إجمالي العهدة» — «عاوز ازود اجمالى العهده فى الاحصايات و تكون فى الداس بورد»: the fund on the figures and the dashboard — Σ شحن − Σ custody receipts + Σ استعاضة − Σ تسوية, whatever the filters', async () => {
    type Fund = {
      fundTotal: number;
      fundCharged: number;
      fundSpent: number;
      total: number;
      count: number;
    };
    const custodyViewer = await rbacService.createRole(
      { name: { en: 'Custody reader', ar: 'قارئ العهدة' }, permissionKeys: ['fleetCustody.view'] },
      adminUserId,
    );
    const viewerId = await mkUser('custody-fund-reader@ecms.local');
    await rbacService.ensureAssignment(viewerId, String(custodyViewer._id), 'organization');
    const viewerToken = await tokenFor(viewerId);
    const read = async (
      path: 'summary' | 'dashboard',
      token = adminToken,
      query: Record<string, string> = {},
    ): Promise<Fund> => {
      const res = await request(app)
        .get(`/api/v1/fleet/custody/${path}`)
        .query(query)
        .set('Authorization', `Bearer ${token}`);
      expect(res.status, `${path} ${JSON.stringify(query)}`).toBe(200);
      return data<Fund>(res);
    };
    const round = (value: number): number => Math.round(value * 100) / 100;

    // Nothing has been charged into the fund in this suite, and no memo replenished nor licensing
    // memo settled: the fund is everything the custody receipts paid, below zero — numbers, never
    // `null`. Unfiltered, the board's own total IS every custody receipt there is.
    const whole = await read('summary');
    expect(whole.fundCharged).toBe(0);
    expect(whole.fundSpent).toBeGreaterThan(0);
    expect(whole.fundSpent).toBe(whole.total);
    expect(whole.fundTotal).toBe(round(whole.fundCharged - whole.fundSpent));
    const fund = { fundTotal: whole.fundTotal, fundCharged: 0, fundSpent: whole.fundSpent };
    expect(await read('dashboard')).toMatchObject(fund);
    // It is the fund, not a sum of the movements: a filter that matches nothing leaves it as it is.
    const nothing = await read('summary', adminToken, { vehicleCodes: 'لا-سيارة-بهذا-الرقم' });
    expect(nothing).toMatchObject({ count: 0, total: 0, ...fund });
    expect(
      await read('dashboard', adminToken, { from: '2001-01-01', to: '2001-01-31' }),
    ).toMatchObject(fund);
    // A custody viewer reads it under the custody grant alone.
    expect(await read('summary', viewerToken)).toMatchObject(fund);
    expect(await read('dashboard', viewerToken)).toMatchObject(fund);
  });
});
