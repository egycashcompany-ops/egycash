// «السيارات» and «السائقين» for a branch user — the owner, 2026-12-22: «عاوز ميعرفش يعدل على اى حاجه
// فى شاشة السيارات و يقدر يرفع صورة رخصه بس لسواق او يعدل تاريخ انتهاء الرخصه», for «اى حد مفتوحله
// فرع او اتنين بس مش مهندسين او الشركة كلها».
//
// Against a real mongo and real RBAC, with actors that hold ONLY the keys under test (never every
// Fleet key, which would hide the narrow path):
//   cars      a branch writer outside the full-edit branch is refused every car write (403, with
//             the denial row, nothing written); an organization-wide writer, a writer at the
//             full-edit branch, and one at the full-edit branch plus another (on the other one too,
//             top bar or not) are not; Part A still confines them (404 on another branch's car);
//   drivers   a restricted `manage` holder is refused the full writes and keeps the two narrow
//             ones; the date holder sets the date (400 for an empty or out-of-window one, 409 when
//             stale, 404 outside his branch, a bare file for a driver with none); the picture
//             holder uploads and replaces (409 when the screen read an older file) and never
//             deletes; a narrow key without the drivers' view reaches nobody, and `manage` held
//             at one branch does not lift that cut at another;
//   files     the platform's own file routes stay closed to them (D6), and open to a full writer;
//   setting   a name that matches no branch exempts nobody; a new name moves the exemption; only
//             a company-wide holder of «إعدادات الحركة»'s key renames it;
//   rights    `GET /fleet/edit-rights` answers each caller's own.
//
// Every name, number and account below is invented.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import mongoose, { Types } from 'mongoose';
import {
  FleetEvents,
  FleetSettingKeys,
  SettingKeys,
  addDaysYmd,
  licenceExpiryLastDay,
  platformPermissions,
  type DataScope,
  type FleetDriverProfileDto,
  type FleetEditRightsDto,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { fleetPermissions } from '../../src/modules/fleet/fleet.module';
import { hrPermissions } from '../../src/modules/hr/hr.module';
import { rbacService } from '../../src/platform/rbac';
import { authService } from '../../src/platform/auth';
import { userService } from '../../src/platform/users';
import { settingsService } from '../../src/platform/settings';
import { subscribe } from '../../src/platform/kernel/event-bus';
import { getCache } from '../../src/infrastructure/redis/cache';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { FleetDriverProfileModel } from '../../src/modules/fleet/driver-profiles/driver-profile.model';
import { resolveDriverDocsCategoryId } from '../../src/modules/fleet/driver-profiles/driver-files';
import { FleetVehicleModel } from '../../src/modules/fleet/vehicles/vehicle.model';
import { type AuthContext } from '../../src/shared/types';
import { generatedJpeg } from './helpers/generated-jpeg';
import { nextNationalId } from './helpers/national-id';

const HOME_AR = 'المهندسين';
const HOME_EN = 'Engineers trial';
const A_AR = 'فرع التجربة الأول';
const B_AR = 'فرع التجربة الثاني';
const JPEG = generatedJpeg(800, 500, 'home-branch-edit', 2_000);
const JPEG_2 = generatedJpeg(820, 510, 'home-branch-edit-2', 2_000);

const CAR_KEYS = [
  'fleetVehicle.view',
  'fleetVehicle.create',
  'fleetVehicle.edit',
  'fleetVehicle.changeStatus',
  'fleetVehicle.delete',
];
const FILE_KEYS = ['file.view', 'file.create', 'file.edit', 'file.delete', 'file.purge'];

let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminId: string;
let adminToken: string;
let seedCtx: AuthContext;
let H: string;
let A: string;
let B: string;
let typeId: string;
let counter = 0;

const cars: Record<'H' | 'A' | 'B', string> = { H: '', A: '', B: '' };
/** Driver files (profile ids) and the employees they are for. */
const files = {
  A: { profileId: '', employeeId: '' },
  B: { profileId: '', employeeId: '' },
  H: { profileId: '', employeeId: '' },
  /** A's driver whose file has no picture yet. */
  A2: { profileId: '', employeeId: '' },
};
/** Drivers of A with no file at all, and an employee of A in no driving seat. */
const bare = { date: '', image: '', refused: '', nonDriver: '' };
const tokens: Record<string, string> = {};
const seen: { name: string; payload: unknown }[] = [];

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-fleet-home-branch-edit-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

const data = <T>(res: request.Response): T => (res.body as { data: T }).data;

/** A number spelled in Arabic letters — an HR name takes Arabic letters only, never a digit. */
const lettersOf = (n: number): string =>
  [...String(n)].map((digit) => 'ابتثجحخدذر'.charAt(Number(digit))).join('');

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
  await userService.forceActivate(String(user._id));
  return String(user._id);
};

const tokenFor = (userId: string): string =>
  authService.signAccessToken(userId, new Types.ObjectId().toString(), 0);

const asAdmin = (method: 'get' | 'post' | 'patch' | 'delete', path: string, body?: object) => {
  const req = request(app)[method](`/api/v1${path}`).set('Authorization', `Bearer ${adminToken}`);
  return body === undefined ? req : req.send(body);
};

const made = async <T = { id: string }>(
  res: request.Response | Promise<request.Response>,
  status = 201,
): Promise<T> => {
  const done = await res;
  expect(done.status, JSON.stringify(done.body).slice(0, 400)).toBe(status);
  return data<T>(done);
};

/**
 * A request as `actor`, optionally narrowed by the top bar, optionally with a picture and the
 * multipart text fields sent beside it.
 */
const as = (
  actor: string,
  method: 'get' | 'post' | 'patch' | 'delete',
  path: string,
  body?: object,
  options: { active?: string; image?: Buffer; mime?: string; fields?: Record<string, string> } = {},
): Promise<request.Response> => {
  let req = request(app)[method](`/api/v1${path}`).set('Authorization', `Bearer ${tokens[actor]}`);
  if (options.active !== undefined) req = req.set('X-Active-Branch', options.active);
  if (options.image !== undefined) {
    for (const [name, value] of Object.entries(options.fields ?? {})) req = req.field(name, value);
    return req
      .attach('file', options.image, {
        filename: 'licence.jpg',
        contentType: options.mime ?? 'image/jpeg',
      })
      .then((res) => res);
  }
  return (body === undefined ? req : req.send(body)).then((res) => res);
};

/** A user placed in `branchId` holding exactly `keys` at `scope` (a role made for him alone). */
const actor = async (
  name: string,
  keys: string[],
  scope: DataScope,
  branchId: string | null,
  extraBranches: string[] = [],
): Promise<void> => {
  const id = await mkUser(`home-branch-${name}@ecms.local`, branchId);
  const role = await rbacService.createRole(
    {
      name: { en: `Trial ${name}`, ar: `دور تجربة ${lettersOf(counter++)}` },
      permissionKeys: keys,
    },
    adminId,
  );
  if (extraBranches.length > 0) {
    await rbacService.assignRole(
      { userId: id, roleId: String(role._id), scope, branchIds: extraBranches },
      adminId,
    );
  } else {
    await rbacService.ensureAssignment(id, String(role._id), scope);
  }
  tokens[name] = tokenFor(id);
};

/** A second role for an actor already made: `keys` at `scope`, beside what he holds. */
const alsoHolds = async (name: string, keys: string[], scope: DataScope): Promise<void> => {
  const role = await rbacService.createRole(
    {
      name: { en: `Also ${name} ${counter}`, ar: `دور إضافي ${lettersOf(counter++)}` },
      permissionKeys: keys,
    },
    adminId,
  );
  const user = await userService.findByEmail(`home-branch-${name}@ecms.local`);
  await rbacService.ensureAssignment(String(user?._id), String(role._id), scope);
};

/** The platform file keys, organization-wide — handed out for an unrelated reason (D6). */
const withFileKeys = (name: string): Promise<void> => alsoHolds(name, FILE_KEYS, 'organization');

const setHome = async (value: string): Promise<void> => {
  await settingsService.set(seedCtx, {
    key: FleetSettingKeys.FullEditBranchName,
    scope: 'organization',
    value,
  });
};

const versionOfCar = async (id: string): Promise<number> =>
  (await FleetVehicleModel.findById(id).lean().exec())?.__v ?? -1;
const profileOf = async (employeeId: string) =>
  FleetDriverProfileModel.findOne({
    employeeId: new Types.ObjectId(employeeId),
    isDeleted: false,
  })
    .lean()
    .exec();
const versionOfFile = async (profileId: string): Promise<number> =>
  (await FleetDriverProfileModel.findById(profileId).lean().exec())?.__v ?? -1;
/** The picture route's text field: the driver's file version as read now, `''` with no file. */
const seenVersion = async (employeeId: string): Promise<string> => {
  const doc = await profileOf(employeeId);
  return doc === null ? '' : String(doc.__v);
};

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();

  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    [...platformPermissions, ...hrPermissions, ...fleetPermissions].map((p) => p.key),
  );
  adminId = await mkUser('home-branch-admin@ecms.local');
  await rbacService.ensureAssignment(adminId, String(superAdmin._id), 'organization');
  seedCtx = {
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
  await settingsService.set(seedCtx, {
    key: SettingKeys.TotpEnforcedForPrivileged,
    scope: 'organization',
    value: false,
  });
  adminToken = tokenFor(adminId);

  const branch = async (code: string, ar: string, en: string) =>
    (await made(asAdmin('post', '/platform/branches', { code, name: { ar, en } }))).id;
  // H carries the setting's DEFAULT name: nothing below sets it until a case moves it.
  H = await branch('71', HOME_AR, HOME_EN);
  A = await branch('72', A_AR, 'Trial branch one');
  B = await branch('73', B_AR, 'Trial branch two');
  const department = async (code: string, branchId: string) =>
    (
      await made(
        asAdmin('post', '/platform/departments', {
          code,
          name: { ar: 'إدارة الحركة', en: 'Fleet' },
          branchId,
        }),
      )
    ).id;
  const depts = {
    H: await department('HB-H', H),
    A: await department('HB-A', A),
    B: await department('HB-B', B),
  };
  const title = async (code: string, requiresDrivingTest: boolean) =>
    (
      await made(
        asAdmin('post', '/platform/job-titles', {
          code,
          name: { ar: requiresDrivingTest ? 'سائق' : 'كاتب', en: code },
          jobGrade: 'G1',
          requiresDrivingTest,
        }),
      )
    ).id;
  const driverTitle = await title('HB-DRV', true);
  const clerkTitle = await title('HB-CLK', false);

  const employee = async (side: 'H' | 'A' | 'B', jobTitleId = driverTitle): Promise<string> => {
    counter += 1;
    return (
      await made(
        asAdmin('post', '/hr/employees/direct', {
          personal: {
            identity: {
              fullNameAr: `سائق تجربة ${lettersOf(counter)}`,
              nationalId: nextNationalId(),
              nationality: 'Egyptian',
            },
            contact: { primaryPhone: `0100000${String(counter).padStart(4, '0')}` },
            experience: [],
            drivingLicenses: [],
            certifications: [],
            references: [],
          },
          employment: {
            jobTitleId,
            departmentId: depts[side],
            branchId: { H, A, B }[side],
            employmentType: 'fullTime',
            probationMonths: 0,
            startDate: '2026-01-01T00:00:00.000Z',
          },
          entryStatus: 'active',
        }),
      )
    ).id;
  };

  typeId = (
    await made(
      asAdmin('post', '/fleet/vehicle-types', {
        name: { ar: 'نوع تجربة', en: 'Trial type' },
        maintenanceIntervalKm: 10_000,
      }),
    )
  ).id;
  for (const side of ['H', 'A', 'B'] as const) {
    cars[side] = (
      await made(asAdmin('post', '/fleet/vehicles', vehicleBody({ H, A, B }[side])))
    ).id;
    await made(
      request(app)
        .post(`/api/v1/fleet/vehicles/${cars[side]}/license-image`)
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('file', JPEG, { filename: 'car.jpg', contentType: 'image/jpeg' }),
      200,
    );
  }
  const file = async (side: 'H' | 'A' | 'B', withImage: boolean) => {
    const employeeId = await employee(side);
    const profile = await made(
      asAdmin('post', '/fleet/drivers', {
        employeeId,
        licenseNumber: `HB-LIC-${++counter}`,
        licenseExpiresAt: '2028-01-01',
      }),
    );
    if (withImage) {
      await made(
        request(app)
          .post(`/api/v1/fleet/drivers/${profile.id}/license-image`)
          .set('Authorization', `Bearer ${adminToken}`)
          .attach('file', JPEG, { filename: 'licence.jpg', contentType: 'image/jpeg' }),
        200,
      );
    }
    return { profileId: profile.id, employeeId };
  };
  files.A = await file('A', true);
  files.B = await file('B', true);
  files.H = await file('H', true);
  files.A2 = await file('A', false);
  bare.date = await employee('A');
  bare.image = await employee('A');
  bare.refused = await employee('A');
  bare.nonDriver = await employee('A', clerkTitle);

  // ── the actors, each with only the keys under test ────────────────────────────────────────
  await actor('orgCar', CAR_KEYS, 'organization', null);
  await actor('homeCar', CAR_KEYS, 'branch', H);
  await actor('homePlusA', CAR_KEYS, 'branch', H, [A]);
  await actor('carA', CAR_KEYS, 'branch', A);
  await actor('manageA', ['fleetDriver.view', 'fleetDriver.manage'], 'branch', A);
  await actor('manageH', ['fleetDriver.view', 'fleetDriver.manage'], 'branch', H);
  await actor('dateA', ['fleetDriver.view', 'fleetDriver.editLicenseExpiry'], 'branch', A);
  await actor('picA', ['fleetDriver.view', 'fleetDriver.uploadLicenseImage'], 'branch', A);
  await actor('dateNoView', ['fleetDriver.editLicenseExpiry'], 'branch', A);
  // `manage` and the view at A, the date key company-wide: each key keeps to its own reach.
  await actor('mixedA', ['fleetDriver.view', 'fleetDriver.manage'], 'branch', A);
  await alsoHolds('mixedA', ['fleetDriver.editLicenseExpiry'], 'organization');
  // «إعدادات الحركة»'s key at a branch outside the full-edit one, beside the car keys; and the
  // same key company-wide.
  await actor('rulesA', [...CAR_KEYS, 'fleetMaintenanceRule.manage'], 'branch', A);
  await actor('rulesOrg', ['fleetMaintenanceRule.manage'], 'organization', null);
  for (const name of ['carA', 'manageA', 'picA', 'homeCar', 'manageH']) await withFileKeys(name);

  subscribe(FleetEvents.DriverLicenseImageUploaded, 'home-branch-edit-test', (envelope) => {
    seen.push({ name: envelope.name, payload: envelope.payload });
  });
}, 300_000);

afterAll(async () => {
  await getCache().close();
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

beforeEach(async () => {
  await getCache().delByPrefix('rl:');
});

function vehicleBody(branchId: string) {
  counter += 1;
  return {
    code: `${600 + counter}`,
    typeId,
    plateNumber: `ه ب ${counter}`,
    chassisNumber: `HB-CH-${counter}`,
    motorNumber: `HB-MO-${counter}`,
    joinedAt: '2025-01-01T00:00:00.000Z',
    licenseExpiresAt: '2027-12-31T00:00:00.000Z',
    radio: { issi: `HB-ISSI-${counter}` },
    branchId,
  };
}

const freshCar = async (branchId: string): Promise<string> =>
  (await made(asAdmin('post', '/fleet/vehicles', vehicleBody(branchId)))).id;

/** Every car write, aimed at a car of `branchId` (made afresh where the write consumes it). */
const carWrites = (branchId: string, car: () => string) => [
  {
    what: 'POST /fleet/vehicles',
    send: (who: string) => as(who, 'post', '/fleet/vehicles', vehicleBody(branchId)),
  },
  {
    what: 'PATCH /fleet/vehicles/:id',
    send: async (who: string) =>
      as(who, 'patch', `/fleet/vehicles/${car()}`, {
        chassisNumber: `HB-CH-X-${++counter}`,
        version: await versionOfCar(car()),
      }),
  },
  {
    what: 'POST /fleet/vehicles/:id/status',
    send: async (who: string) => {
      const id = await freshCar(branchId);
      return as(who, 'post', `/fleet/vehicles/${id}/status`, {
        status: 'outOfService',
        reason: 'عطل',
        version: await versionOfCar(id),
      });
    },
  },
  {
    what: 'POST /fleet/vehicles/:id/license-image',
    send: (who: string) =>
      as(who, 'post', `/fleet/vehicles/${car()}/license-image`, undefined, { image: JPEG_2 }),
  },
  {
    what: 'DELETE /fleet/vehicles/:id/license-image',
    send: (who: string) => as(who, 'delete', `/fleet/vehicles/${car()}/license-image`),
  },
  {
    what: 'DELETE /fleet/vehicles/:id',
    send: async (who: string) => as(who, 'delete', `/fleet/vehicles/${await freshCar(branchId)}`),
  },
];

const denials = async (key: string): Promise<number> =>
  AuditLogModel.countDocuments({
    action: 'permissionDenied',
    'changes.new': `${key}@fullEdit`,
  }).exec();

/** The denial row is written after the answer (as `authorize` writes its own): wait for it. */
const denialsReach = async (key: string, atLeast: number): Promise<number> => {
  const deadline = Date.now() + 3000;
  let count = await denials(key);
  while (count < atLeast && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 25));
    count = await denials(key);
  }
  return count;
};

// ── «السيارات» ──────────────────────────────────────────────────────────────────────────────────

describe('«السيارات» — a branch writer outside the full-edit branch changes nothing', () => {
  it('every car write answers 403, with the denial row, and writes nothing', async () => {
    const before = await FleetVehicleModel.find().sort({ _id: 1 }).lean().exec();
    const refusedBefore = await denials('fleetVehicle.edit');
    for (const write of carWrites(A, () => cars.A)) {
      if (write.what.endsWith('/status') || write.what === 'DELETE /fleet/vehicles/:id') continue;
      const res = await write.send('carA');
      expect(res.status, `${write.what}: ${JSON.stringify(res.body).slice(0, 200)}`).toBe(403);
    }
    expect(
      await FleetVehicleModel.find().sort({ _id: 1 }).lean().exec(),
      'nothing written',
    ).toEqual(before);
    // The two writes that need a fresh car: the car is made first, then refused.
    for (const write of carWrites(A, () => cars.A)) {
      if (!(write.what.endsWith('/status') || write.what === 'DELETE /fleet/vehicles/:id'))
        continue;
      const res = await write.send('carA');
      expect(res.status, write.what).toBe(403);
    }
    expect(await denialsReach('fleetVehicle.edit', refusedBefore + 3)).toBe(refusedBefore + 3);
    expect(await denialsReach('fleetVehicle.create', 1)).toBe(1);
    expect(await denialsReach('fleetVehicle.changeStatus', 1)).toBe(1);
    expect(await denialsReach('fleetVehicle.delete', 1)).toBe(1);
  });

  it('the licence wand answers 403 too, with the denial row', async () => {
    const refusedBefore = await denials('fleetVehicle.edit');
    const res = await as('carA', 'post', `/fleet/vehicles/${cars.A}/license-image/fix`);
    expect(res.status, JSON.stringify(res.body).slice(0, 200)).toBe(403);
    expect(await denialsReach('fleetVehicle.edit', refusedBefore + 1)).toBe(refusedBefore + 1);
  });

  it('he still reads his cars', async () => {
    expect((await as('carA', 'get', `/fleet/vehicles/${cars.A}`)).status).toBe(200);
    expect((await as('carA', 'get', `/fleet/vehicles/${cars.A}/license-image`)).status).toBe(200);
  });
});

describe('«السيارات» — the writers the owner exempted keep today’s answers', () => {
  const allLand = async (who: string, branchId: string, car: string) => {
    for (const write of carWrites(branchId, () => car)) {
      const res = await write.send(who);
      expect(
        res.status,
        `${who} ${write.what}: ${JSON.stringify(res.body).slice(0, 200)}`,
      ).toBeLessThan(300);
      // The deleted picture comes back for the next writer.
      if (write.what === 'DELETE /fleet/vehicles/:id/license-image') {
        await made(
          request(app)
            .post(`/api/v1/fleet/vehicles/${car}/license-image`)
            .set('Authorization', `Bearer ${adminToken}`)
            .attach('file', JPEG, { filename: 'car.jpg', contentType: 'image/jpeg' }),
          200,
        );
      }
    }
  };

  it('organization-wide: every car write on any branch’s car', async () => {
    await allLand('orgCar', A, cars.A);
  });

  it('the full-edit branch: every car write on its cars', async () => {
    await allLand('homeCar', H, cars.H);
  });

  it('the full-edit branch beside another: on the other branch’s cars too («كل فروعه»)', async () => {
    await allLand('homePlusA', A, cars.A);
    // …and with the top bar on the other branch.
    const res = await as(
      'homePlusA',
      'patch',
      `/fleet/vehicles/${cars.A}`,
      { chassisNumber: `HB-CH-T-${++counter}`, version: await versionOfCar(cars.A) },
      { active: A },
    );
    expect(res.status, JSON.stringify(res.body).slice(0, 200)).toBe(200);
  });

  it('Part A still confines them: another branch’s car is a 404', async () => {
    const res = await as('homeCar', 'patch', `/fleet/vehicles/${cars.B}`, {
      chassisNumber: `HB-CH-B-${++counter}`,
      version: await versionOfCar(cars.B),
    });
    expect(res.status).toBe(404);
  });
});

// ── «السائقين» — a restricted `manage` holder ─────────────────────────────────────────────────

describe('«السائقين» — a restricted `manage` holder keeps only the licence date and picture', () => {
  it('the four full writes answer 403', async () => {
    const writes = [
      () => as('manageA', 'post', '/fleet/drivers', { employeeId: bare.refused }),
      async () =>
        as('manageA', 'patch', `/fleet/drivers/${files.A.profileId}`, {
          area: 'منطقة',
          version: await versionOfFile(files.A.profileId),
        }),
      () =>
        as('manageA', 'post', `/fleet/drivers/${files.A.profileId}/license-image`, undefined, {
          image: JPEG_2,
        }),
      () => as('manageA', 'delete', `/fleet/drivers/${files.A.profileId}/license-image`),
    ];
    for (const write of writes) expect((await write()).status).toBe(403);
    expect(await profileOf(bare.refused)).toBeNull();
    expect(await denialsReach('fleetDriver.manage', 4)).toBe(4);
  });

  it('the two narrow writes land on his branch’s driver', async () => {
    const date = await as(
      'manageA',
      'patch',
      `/fleet/drivers/employee/${files.A.employeeId}/license-expiry`,
      {
        licenseExpiresAt: '2029-03-05',
        version: await versionOfFile(files.A.profileId),
      },
    );
    expect(date.status, JSON.stringify(date.body).slice(0, 200)).toBe(200);
    expect(data<FleetDriverProfileDto>(date).licenseExpiresAt).toBe('2029-03-05T00:00:00.000Z');
    const picture = await as(
      'manageA',
      'post',
      `/fleet/drivers/employee/${files.A.employeeId}/license-image`,
      undefined,
      { image: JPEG_2, fields: { version: await seenVersion(files.A.employeeId) } },
    );
    expect(picture.status, JSON.stringify(picture.body).slice(0, 200)).toBe(200);
  });

  it('a full `manage` holder at the full-edit branch is not restricted', async () => {
    const res = await as('manageH', 'patch', `/fleet/drivers/${files.H.profileId}`, {
      area: 'منطقة',
      version: await versionOfFile(files.H.profileId),
    });
    expect(res.status, JSON.stringify(res.body).slice(0, 200)).toBe(200);
  });
});

// ── «السائقين» — the date holder ───────────────────────────────────────────────────────────────

const expiry = (who: string, employeeId: string, body: object) =>
  as(who, 'patch', `/fleet/drivers/employee/${employeeId}/license-expiry`, body);

describe('«تعديل تاريخ انتهاء رخصة السائق» — the date alone', () => {
  it('sets the date: 200, audited as an update of the date and nothing else', async () => {
    const res = await expiry('dateA', files.A.employeeId, {
      licenseExpiresAt: '2030-06-15',
      version: await versionOfFile(files.A.profileId),
    });
    expect(res.status, JSON.stringify(res.body).slice(0, 200)).toBe(200);
    expect(data<FleetDriverProfileDto>(res).licenseExpiresAt).toBe('2030-06-15T00:00:00.000Z');
    const [row] = await AuditLogModel.find({
      'entityRef.entityType': 'driverProfile',
      'entityRef.entityId': files.A.profileId,
      action: 'update',
    })
      .sort({ _id: -1 })
      .limit(1)
      .lean()
      .exec();
    expect(row?.changes.map((change) => change.field)).toEqual(['licenseExpiresAt']);
  });

  it('a stale version is 409', async () => {
    const res = await expiry('dateA', files.A.employeeId, {
      licenseExpiresAt: '2030-07-01',
      version: (await versionOfFile(files.A.profileId)) - 1,
    });
    expect(res.status).toBe(409);
  });

  it('an empty, missing or out-of-window date is 400 — never the 1970 a null would coerce to', async () => {
    const version = await versionOfFile(files.A.profileId);
    const last = licenceExpiryLastDay(new Date());
    for (const licenseExpiresAt of [null, '', '1999-12-31', addDaysYmd(last, 1), 0, true]) {
      const res = await expiry('dateA', files.A.employeeId, { licenseExpiresAt, version });
      expect(res.status, JSON.stringify(licenseExpiresAt)).toBe(400);
    }
    expect((await expiry('dateA', files.A.employeeId, { version })).status).toBe(400);
    // Any other field is refused (strict).
    const extra = await expiry('dateA', files.A.employeeId, {
      licenseExpiresAt: '2030-07-01',
      licenseNumber: 'X',
      version,
    });
    expect(extra.status).toBe(400);
    expect((await profileOf(files.A.employeeId))?.licenseExpiresAt?.toISOString()).toBe(
      '2030-06-15T00:00:00.000Z',
    );
    // The window's two ends are taken.
    const first = await expiry('dateA', files.A.employeeId, {
      licenseExpiresAt: '2000-01-01',
      version,
    });
    expect(first.status).toBe(200);
    const end = await expiry('dateA', files.A.employeeId, {
      licenseExpiresAt: last,
      version: version + 1,
    });
    expect(end.status).toBe(200);
  });

  it('another branch’s driver is a 404, as a missing one', async () => {
    const res = await expiry('dateA', files.B.employeeId, {
      licenseExpiresAt: '2030-07-01',
      version: await versionOfFile(files.B.profileId),
    });
    expect(res.status).toBe(404);
    const missing = await expiry('dateA', new Types.ObjectId().toString(), {
      licenseExpiresAt: '2030-07-01',
      version: 0,
    });
    expect(missing.status).toBe(404);
  });

  it('a driver with no file: one is opened carrying the date alone; a second «no file» is 409', async () => {
    const res = await expiry('dateA', bare.date, { licenseExpiresAt: '2031-02-01', version: null });
    expect(res.status, JSON.stringify(res.body).slice(0, 200)).toBe(200);
    const doc = await profileOf(bare.date);
    expect(doc).toMatchObject({
      licenseNumber: null,
      jobId: null,
      specializationId: null,
      licenseTypeId: null,
      area: null,
      isActive: true,
      licenseImage: null,
    });
    expect(doc?.licenseExpiresAt?.toISOString()).toBe('2031-02-01T00:00:00.000Z');
    const created = await AuditLogModel.countDocuments({
      'entityRef.entityType': 'driverProfile',
      'entityRef.entityId': String(doc?._id),
      action: 'create',
    }).exec();
    expect(created).toBe(1);
    const again = await expiry('dateA', bare.date, {
      licenseExpiresAt: '2031-02-02',
      version: null,
    });
    expect(again.status).toBe(409);
  });

  it('an employee in no driving seat is not on «السائقين»: 404, and no file', async () => {
    const res = await expiry('dateA', bare.nonDriver, {
      licenseExpiresAt: '2031-02-01',
      version: null,
    });
    expect(res.status).toBe(404);
    expect(await profileOf(bare.nonDriver)).toBeNull();
  });

  it('the date key opens neither the picture route nor the full edit', async () => {
    const picture = await as(
      'dateA',
      'post',
      `/fleet/drivers/employee/${files.A.employeeId}/license-image`,
      undefined,
      { image: JPEG_2, fields: { version: await seenVersion(files.A.employeeId) } },
    );
    expect(picture.status).toBe(403);
    const full = await as('dateA', 'patch', `/fleet/drivers/${files.A.profileId}`, {
      area: 'منطقة',
      version: await versionOfFile(files.A.profileId),
    });
    expect(full.status).toBe(403);
  });

  it('without the drivers’ view the key reaches nobody (M8)', async () => {
    const res = await expiry('dateNoView', files.A.employeeId, {
      licenseExpiresAt: '2030-08-01',
      version: await versionOfFile(files.A.profileId),
    });
    expect(res.status).toBe(404);
  });

  it('`manage` held at one branch does not lift the date key’s view cut at another', async () => {
    // `manage` and the view at A, the date key company-wide: B's driver is one he cannot read.
    const other = await expiry('mixedA', files.B.employeeId, {
      licenseExpiresAt: '2030-08-02',
      version: await versionOfFile(files.B.profileId),
    });
    expect(other.status).toBe(404);
    expect((await profileOf(files.B.employeeId))?.licenseExpiresAt?.toISOString()).toBe(
      '2028-01-01T00:00:00.000Z',
    );
    const own = await expiry('mixedA', files.A.employeeId, {
      licenseExpiresAt: '2030-08-02',
      version: await versionOfFile(files.A.profileId),
    });
    expect(own.status, JSON.stringify(own.body).slice(0, 200)).toBe(200);
  });
});

// ── «السائقين» — the picture holder ────────────────────────────────────────────────────────────

/** The picture route, with the version the screen read — the current one unless `version` says. */
const picture = async (
  who: string,
  employeeId: string,
  image: Buffer = JPEG_2,
  mime?: string,
  version?: string,
) =>
  as(who, 'post', `/fleet/drivers/employee/${employeeId}/license-image`, undefined, {
    image,
    ...(mime === undefined ? {} : { mime }),
    fields: { version: version ?? (await seenVersion(employeeId)) },
  });

describe('«رفع صورة رخصة السائق أو تغييرها» — upload or replace, never delete', () => {
  it('uploads on a file with no picture, with the upload event', async () => {
    const res = await picture('picA', files.A2.employeeId);
    expect(res.status, JSON.stringify(res.body).slice(0, 200)).toBe(200);
    expect(data<FleetDriverProfileDto>(res).licenseImage).not.toBeNull();
    expect(
      seen.some(
        (e) => (e.payload as { driverProfileId?: string }).driverProfileId === files.A2.profileId,
      ),
    ).toBe(true);
  });

  it('replaces one: the file gains a version, the old one kept', async () => {
    const before = await profileOf(files.A2.employeeId);
    const fileId = String(before?.licenseImage?.fileId);
    const res = await picture('picA', files.A2.employeeId, JPEG);
    expect(res.status, JSON.stringify(res.body).slice(0, 200)).toBe(200);
    const after = await profileOf(files.A2.employeeId);
    const group = await mongoose.connection
      .collection('files')
      .findOne({ _id: new Types.ObjectId(fileId) });
    const versions = await mongoose.connection
      .collection('files')
      .countDocuments({ groupId: group?.groupId });
    expect(versions).toBe(2);
    expect(String(after?.licenseImage?.fileId)).not.toBe(fileId);
  });

  it('a stale read is 409 and changes nothing: an older version, «no file» on a file, a version on none', async () => {
    const before = await profileOf(files.A2.employeeId);
    const version = String((before?.__v ?? 0) - 1);
    expect((await picture('picA', files.A2.employeeId, JPEG_2, undefined, version)).status).toBe(
      409,
    );
    // The screen showed no picture and no file, and a file with a picture is there now.
    expect((await picture('picA', files.A2.employeeId, JPEG_2, undefined, '')).status).toBe(409);
    const after = await profileOf(files.A2.employeeId);
    expect(String(after?.licenseImage?.fileId)).toBe(String(before?.licenseImage?.fileId));
    expect(after?.__v).toBe(before?.__v);
    // A version for a driver with no file: someone withdrew it, or it never was.
    expect((await picture('picA', bare.refused, JPEG_2, undefined, '0')).status).toBe(409);
    expect(await profileOf(bare.refused)).toBeNull();
  });

  it('the version field is required and must be a version', async () => {
    const res = await as(
      'picA',
      'post',
      `/fleet/drivers/employee/${files.A2.employeeId}/license-image`,
      undefined,
      { image: JPEG_2 },
    );
    expect(res.status).toBe(400);
    expect((await picture('picA', files.A2.employeeId, JPEG_2, undefined, 'x')).status).toBe(400);
  });

  it('never deletes: the delete route is 403, and the picture stays', async () => {
    const res = await as('picA', 'delete', `/fleet/drivers/${files.A2.profileId}/license-image`);
    expect(res.status).toBe(403);
    expect((await profileOf(files.A2.employeeId))?.licenseImage).not.toBeNull();
  });

  it('a driver with no file: one is opened carrying the picture alone', async () => {
    const res = await picture('picA', bare.image);
    expect(res.status, JSON.stringify(res.body).slice(0, 200)).toBe(200);
    const doc = await profileOf(bare.image);
    expect(doc).toMatchObject({
      licenseNumber: null,
      licenseExpiresAt: null,
      jobId: null,
      area: null,
      isActive: true,
    });
    expect(doc?.licenseImage).not.toBeNull();
  });

  it('a wrong type or a picture over the limit is refused as the full route refuses it, and opens no file', async () => {
    const text = await picture('picA', bare.refused, Buffer.from('not a picture'), 'text/plain');
    expect(text.status).toBe(422);
    expect(JSON.stringify(text.body)).toContain('FILE_TYPE_NOT_ALLOWED');
    const big = await picture('picA', bare.refused, Buffer.alloc(11 * 1024 * 1024, 1));
    expect(big.status).toBe(422);
    expect(JSON.stringify(big.body)).toContain('FILE_TOO_LARGE');
    expect(await profileOf(bare.refused)).toBeNull();
    expect(
      await FleetDriverProfileModel.countDocuments({
        employeeId: new Types.ObjectId(bare.refused),
      }).exec(),
    ).toBe(0);
  });

  it('another branch’s driver is a 404; an employee in no driving seat too', async () => {
    expect((await picture('picA', files.B.employeeId)).status).toBe(404);
    expect((await picture('picA', bare.nonDriver)).status).toBe(404);
    expect(await profileOf(bare.nonDriver)).toBeNull();
  });

  it('the picture key opens neither the date route nor the full upload', async () => {
    const date = await expiry('picA', files.A.employeeId, {
      licenseExpiresAt: '2030-07-01',
      version: await versionOfFile(files.A.profileId),
    });
    expect(date.status).toBe(403);
    const full = await as(
      'picA',
      'post',
      `/fleet/drivers/${files.A.profileId}/license-image`,
      undefined,
      { image: JPEG_2 },
    );
    expect(full.status).toBe(403);
  });
});

// ── D6 — the platform's own file routes ────────────────────────────────────────────────────────

describe('the platform file routes stay closed to them, whatever file keys they hold (D6)', () => {
  const fileOfDriver = async (employeeId: string): Promise<string> =>
    String((await profileOf(employeeId))?.licenseImage?.fileId);
  const fileOfCar = async (id: string): Promise<string> =>
    String((await FleetVehicleModel.findById(id).lean().exec())?.licenseImage?.fileId);
  const fileVersion = async (id: string): Promise<number> =>
    ((await mongoose.connection.collection('files').findOne({ _id: new Types.ObjectId(id) }))
      ?.__v as number | undefined) ?? 0;

  const everyWrite = (who: string, fileId: string) => [
    async () =>
      as(who, 'patch', `/platform/files/${fileId}`, {
        visibility: 'public',
        version: await fileVersion(fileId),
      }),
    () => as(who, 'post', `/platform/files/${fileId}/archive`),
    () => as(who, 'post', `/platform/files/${fileId}/restore`),
    () => as(who, 'post', `/platform/files/${fileId}/replace`, undefined, { image: JPEG_2 }),
    () => as(who, 'delete', `/platform/files/${fileId}`),
    () => as(who, 'delete', `/platform/files/${fileId}/permanent`),
  ];

  it('the picture holder and the restricted `manage` holder, on a driver’s file', async () => {
    const fileId = await fileOfDriver(files.A.employeeId);
    const categoryId = await resolveDriverDocsCategoryId();
    for (const who of ['picA', 'manageA']) {
      for (const write of everyWrite(who, fileId)) {
        const res = await write();
        expect(res.status, `${who}: ${JSON.stringify(res.body).slice(0, 200)}`).toBe(403);
      }
      const upload = await request(app)
        .post('/api/v1/platform/files')
        .set('Authorization', `Bearer ${tokens[who]}`)
        .field('moduleId', 'fleet')
        .field('entityType', 'driverProfile')
        .field('entityId', files.A.profileId)
        .field('categoryId', categoryId)
        .attach('file', JPEG_2, { filename: 'x.jpg', contentType: 'image/jpeg' });
      expect(upload.status, `${who} upload`).toBe(403);
    }
    expect(await fileOfDriver(files.A.employeeId)).toBe(fileId);
  });

  it('the restricted car writer, on a car’s file', async () => {
    const fileId = await fileOfCar(cars.A);
    for (const write of everyWrite('carA', fileId)) {
      expect((await write()).status).toBe(403);
    }
  });

  it('not over-closed: a full writer with the same file keys still edits there', async () => {
    const driverFile = await fileOfDriver(files.H.employeeId);
    const driver = await as('manageH', 'patch', `/platform/files/${driverFile}`, {
      displayName: 'رخصة تجربة',
      version: await fileVersion(driverFile),
    });
    expect(driver.status, JSON.stringify(driver.body).slice(0, 200)).toBe(200);
    const carFile = await fileOfCar(cars.H);
    const car = await as('homeCar', 'patch', `/platform/files/${carFile}`, {
      displayName: 'رخصة سيارة تجربة',
      version: await fileVersion(carFile),
    });
    expect(car.status, JSON.stringify(car.body).slice(0, 200)).toBe(200);
  });
});

// ── The setting ────────────────────────────────────────────────────────────────────────────────

describe('the full-edit branch is the setting’s, read on every request', () => {
  const editH = async (who: string) =>
    as(who, 'patch', `/fleet/vehicles/${cars.H}`, {
      chassisNumber: `HB-CH-S-${++counter}`,
      version: await versionOfCar(cars.H),
    });
  const editA = async (who: string) =>
    as(who, 'patch', `/fleet/vehicles/${cars.A}`, {
      chassisNumber: `HB-CH-S-${++counter}`,
      version: await versionOfCar(cars.A),
    });

  it('the English name matches too', async () => {
    await setHome(HOME_EN);
    expect((await editH('homeCar')).status).toBe(200);
  });

  it('a name no branch has exempts nobody: only an organization-wide writer edits', async () => {
    await setHome('فرع لا وجود له');
    expect((await editH('homeCar')).status).toBe(403);
    expect((await editH('orgCar')).status).toBe(200);
  });

  it('a new name, saved on «إعدادات الحركة», moves the exemption at the next request', async () => {
    const saved = await asAdmin('patch', '/fleet/settings/values', {
      key: FleetSettingKeys.FullEditBranchName,
      scope: 'organization',
      value: A_AR,
    });
    expect(saved.status, JSON.stringify(saved.body).slice(0, 200)).toBe(204);
    expect((await editA('carA')).status).toBe(200);
    expect((await editH('homeCar')).status).toBe(403);
    await setHome(HOME_AR);
    expect((await editA('carA')).status).toBe(403);
    expect((await editH('homeCar')).status).toBe(200);
  });

  it('only a company-wide holder of the screen’s key renames it: a branch holder cannot lift his own restriction', async () => {
    const save = (who: string, key: string, value: string) =>
      as(who, 'patch', '/fleet/settings/values', { key, scope: 'organization', value });
    const stored = () =>
      settingsService.resolve<string>(FleetSettingKeys.FullEditBranchName, {
        userId: null,
        branchId: null,
      });
    const denied = await save('rulesA', FleetSettingKeys.FullEditBranchName, A_AR);
    expect(denied.status).toBe(403);
    expect(await stored()).toBe(HOME_AR);
    expect((await editA('rulesA')).status).toBe(403);
    // The denial row `authorize` writes, written after the answer: wait for it.
    const deadline = Date.now() + 3000;
    const row = () =>
      AuditLogModel.countDocuments({
        action: 'permissionDenied',
        'changes.new': 'fleetMaintenanceRule.manage@organization',
      }).exec();
    while ((await row()) === 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    expect(await row()).toBeGreaterThan(0);
    // Every other value of the screen keeps its key at any scope.
    const other = await save('rulesA', FleetSettingKeys.ReportPreparedByName, 'اسم تجربة');
    expect(other.status, JSON.stringify(other.body).slice(0, 200)).toBe(204);
    // A company-wide holder of the key renames it.
    const wide = await save('rulesOrg', FleetSettingKeys.FullEditBranchName, HOME_EN);
    expect(wide.status, JSON.stringify(wide.body).slice(0, 200)).toBe(204);
    expect(await stored()).toBe(HOME_EN);
    await setHome(HOME_AR);
  });
});

// ── GET /fleet/edit-rights ─────────────────────────────────────────────────────────────────────

describe('GET /fleet/edit-rights — each caller’s own answer', () => {
  const rights = async (who: string) => {
    const res = await as(who, 'get', '/fleet/edit-rights');
    expect(res.status, JSON.stringify(res.body).slice(0, 200)).toBe(200);
    return data<FleetEditRightsDto>(res).full;
  };
  const cars4 = (value: boolean) => ({
    'fleetVehicle.create': value,
    'fleetVehicle.edit': value,
    'fleetVehicle.changeStatus': value,
    'fleetVehicle.delete': value,
  });

  it('answers per key, the full-edit branch resolved by the server', async () => {
    expect(await rights('orgCar')).toEqual({ ...cars4(true), 'fleetDriver.manage': false });
    expect(await rights('homeCar')).toEqual({ ...cars4(true), 'fleetDriver.manage': false });
    expect(await rights('homePlusA')).toEqual({ ...cars4(true), 'fleetDriver.manage': false });
    expect(await rights('carA')).toEqual({ ...cars4(false), 'fleetDriver.manage': false });
    expect(await rights('manageA')).toEqual({ ...cars4(false), 'fleetDriver.manage': false });
    expect(await rights('manageH')).toEqual({ ...cars4(false), 'fleetDriver.manage': true });
  });

  it('a caller who holds no full-edit key is refused', async () => {
    expect((await as('dateA', 'get', '/fleet/edit-rights')).status).toBe(403);
  });
});
