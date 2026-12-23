// The world of the branch-confinement matrix (fleet-module-design.md, «Every Fleet screen by the
// reader's branch»): two branches with the same records in each, and the readers of them.
//
//   ORG       every Fleet key at organization scope — sees both branches.
//   BRANCH    every Fleet key at BRANCH scope, placed in branch A — reaches A only.
//   DEPT      every Fleet key delegated over the «الحركة» copy of branch B, placed in no branch
//             (the one department-copy delegation production carries) — reaches the WHOLE of B
//             (A6), so its records are drawn on a B driver who sits in ANOTHER department of B.
//   DEPT_ROLE the same reach through a department-scope ROLE over the catalog in B.
//   MIXED     a branch role at home in A beside the same delegation in B — reaches A and B.
//
// The full-edit branch (`fleet.edit.fullEditBranchName`, owner 2026-12-22) is A: a writer below
// organization scope whose grant does not reach it may change no car and no driver in full, so a
// spec about B's writer on «السيارات» or «السائقين» moves it with `fullEditBranch('B')` first.
//
// Every side holds one record of every kind the Fleet screens list: cars, drivers, readings, visits,
// accidents (one with a transfer), statements and fines (one whose driver is «مجهول», the only row
// a reader below organization scope sees on «المخالفات»), notices, receipts, dealership invoices,
// fuel cards with a movement and a pending request, التمامات, extras, and the images of each. Plus
// what only an org-wide reader may see: a fuel card on no car, and a fine committed on B's car and
// carried onto A's statement (A1: it belongs to B).
//
// Invented values only — no real names, numbers or plates.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { expect } from 'vitest';
import { type Express } from 'express';
import mongoose, { Types } from 'mongoose';
import {
  FleetSettingKeys,
  SettingKeys,
  platformPermissions,
  type FleetCatalogItemDto,
} from '@ecms/contracts';
import { bootPlatform } from '../../../src/platform/kernel/bootstrap';
import { buildApp } from '../../../src/app';
import { moduleManifests } from '../../../src/modules';
import { fleetPermissions } from '../../../src/modules/fleet/fleet.module';
import { hrPermissions } from '../../../src/modules/hr/hr.module';
import { rbacService } from '../../../src/platform/rbac';
import { authService } from '../../../src/platform/auth';
import { userService } from '../../../src/platform/users';
import { settingsService } from '../../../src/platform/settings';
import { getCache } from '../../../src/infrastructure/redis/cache';
import { disconnectMongo } from '../../../src/infrastructure/database/mongo';
import { type AuthContext } from '../../../src/shared/types';
import { FleetAccidentModel } from '../../../src/modules/fleet/accidents/accident.model';
import { FleetDealershipInvoiceModel } from '../../../src/modules/fleet/dealership/dealership.model';
import { FleetFuelCardMovementModel } from '../../../src/modules/fleet/fuel-cards/fuel-card.model';
import { generatedJpeg } from './generated-jpeg';
import { nextNationalId } from './national-id';

export type Side = 'A' | 'B';

/** One branch's records. `MISSING` holds the same names with ids nothing has. */
export interface SideFixtures {
  branchId: string;
  /** The car every record of the side is on. */
  vehicleId: string;
  vehicleCode: string;
  /** A second car of the side: a target for moves and transfers, a car with no open visit. */
  spareVehicleId: string;
  /** A driver with a Fleet profile; `bareEmployeeId` is one without. */
  employeeId: string;
  bareEmployeeId: string;
  driverProfileId: string;
  odometerId: string;
  /** Open (checked in, not out). */
  maintenanceId: string;
  accidentId: string;
  /** The file on the spare car that took 100 from `accidentId`'s car. */
  transferAccidentId: string;
  transferId: string;
  vehicleViolationId: string;
  driverViolationId: string;
  /** A driver fine of 20 on the car whose driver is «مجهول»: the one a branch user may name (B1). */
  unknownViolationId: string;
  noticeId: string;
  receiptId: string;
  dealershipId: string;
  /** Charged 500 (`movementId`), with its photo; `pendingFuelCardId` waits for a 200 top-up. */
  fuelCardId: string;
  pendingFuelCardId: string;
  movementId: string;
  availabilityId: string;
  driverExtraId: string;
}

export interface ConfinementWorld {
  app: Express;
  tokens: {
    admin: string;
    org: string;
    branch: string;
    dept: string;
    deptRole: string;
    mixed: string;
  };
  A: SideFixtures;
  B: SideFixtures;
  MISSING: SideFixtures;
  /** A fuel card on no car (A2): org-wide readers only. */
  carlessFuelCardId: string;
  /** A driver fine committed on B's car, carried onto A's statement: B's (A1). */
  carriedFineId: string;
  /**
   * A notice on A's car naming B's driver (who has a licence scan on file): its «من السجل» driver
   * licence is the registry's only for a reader whose `fleetDriver.view` reaches B.
   */
  crossNoticeId: string;
  /** A request as the super administrator — to set up and to read back what a spec changed. */
  asAdmin: (
    method: 'get' | 'post' | 'patch' | 'put' | 'delete',
    path: string,
    body?: object,
  ) => request.Test;
  refs: {
    typeId: string;
    workshopId: string;
    workTypeId: string;
    companyViolationTypeId: string;
    driverViolationTypeId: string;
    dutyId: string;
  };
  /** The statement year every fixture is filed in. */
  year: number;
  /**
   * Name the full-edit branch: A (the default), B, or `null` for a name no branch has. A writer
   * whose grant does not reach it, below organization scope, is refused every full write on
   * «السيارات» and «السائقين» (403).
   */
  fullEditBranch: (side: Side | null) => Promise<void>;
}

/** The two branches' Arabic names, as the setting names them. */
export const BRANCH_NAMES: Record<Side, string> = { A: 'فرع الاختبار أ', B: 'فرع الاختبار ب' };

export const PASSWORD = 'Str0ng#Pass!';
export const JPEG = generatedJpeg(1600, 1000, 'confinement-photo', 4_000);
export const THUMB = generatedJpeg(160, 97, 'confinement-thumb');
const YEAR = 2026;

let replSet: MongoMemoryReplSet | null = null;
let counter = 0;

/** A number spelled in Arabic letters — an HR name takes Arabic letters only, never a digit. */
const lettersOf = (n: number): string =>
  [...String(n)].map((digit) => 'ابتثجحخدذر'.charAt(Number(digit))).join('');

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-fleet-confinement-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

export const data = <T>(res: request.Response): T => (res.body as { data: T }).data;

/** Every string anywhere in a JSON body — ids of rows, of cars, of drivers. */
export const stringsIn = (value: unknown, into = new Set<string>()): Set<string> => {
  if (typeof value === 'string') into.add(value);
  else if (Array.isArray(value)) for (const item of value) stringsIn(item, into);
  else if (value !== null && typeof value === 'object') {
    for (const item of Object.values(value)) stringsIn(item, into);
  }
  return into;
};

/** A failure's body without the request id, which differs per request by design. */
export const failureOf = (res: request.Response): unknown => {
  const body = res.body as { error?: Record<string, unknown> };
  if (body.error === undefined) return res.body;
  const error = { ...body.error };
  delete error.requestId;
  return { ...body, error };
};

/** The version a record carries now, read from its own row (0 for a record nothing has). */
export const versionOf = async (
  model: { collection: { name: string } },
  id: string,
): Promise<number> => {
  const doc = await mongoose.connection
    .collection<{ __v?: number }>(model.collection.name)
    .findOne({ _id: new Types.ObjectId(id) });
  return doc?.__v ?? 0;
};

/** Every row of a collection, as stored — to show a refused write changed nothing at all. */
export const rowsOf = async (model: { collection: { name: string } }): Promise<unknown[]> =>
  mongoose.connection.collection(model.collection.name).find({}).sort({ _id: 1 }).toArray();

export const buildConfinementWorld = async (): Promise<ConfinementWorld> => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  const app = buildApp();

  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    [...platformPermissions, ...hrPermissions, ...fleetPermissions].map((p) => p.key),
  );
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
  // Signed directly: `buildAuthContext` resolves the grants LIVE from the roles, so the token
  // proves nothing by itself, and the login's rate limit is not spent on fixtures.
  const tokenFor = (userId: string): string =>
    authService.signAccessToken(userId, new Types.ObjectId().toString(), 0);

  const adminId = await mkUser('confinement-admin@ecms.local');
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
  const admin = tokenFor(adminId);

  const send = (method: 'post' | 'patch' | 'put' | 'delete', path: string, body: object = {}) =>
    request(app)[method](`/api/v1${path}`).set('Authorization', `Bearer ${admin}`).send(body);
  const made = async <T = { id: string; version: number }>(
    res: request.Response | Promise<request.Response>,
    status = 201,
  ): Promise<T> => {
    const done = await res;
    expect(done.status, JSON.stringify(done.body)).toBe(status);
    return data<T>(done);
  };

  // ── the organisation ──────────────────────────────────────────────────────────────────────
  const branchA = (
    await made(
      send('post', '/platform/branches', {
        code: '81',
        name: { ar: BRANCH_NAMES.A, en: 'Test branch A' },
      }),
    )
  ).id;
  const branchB = (
    await made(
      send('post', '/platform/branches', {
        code: '82',
        name: { ar: BRANCH_NAMES.B, en: 'Test branch B' },
      }),
    )
  ).id;
  const fullEditBranch = async (side: Side | null): Promise<void> => {
    await settingsService.set(ctx, {
      key: FleetSettingKeys.FullEditBranchName,
      scope: 'organization',
      value: side === null ? 'فرع لا وجود له' : BRANCH_NAMES[side],
    });
  };
  await fullEditBranch('A');
  const fleetCatalog = (
    await made(
      send('post', '/platform/department-catalog', {
        code: 'CNF-FLT',
        name: { ar: 'الحركة', en: 'Fleet' },
      }),
    )
  ).id;
  const fleetA = (
    await made(
      send('post', '/platform/departments', {
        code: 'CNF-FLT-A',
        branchId: branchA,
        catalogId: fleetCatalog,
      }),
    )
  ).id;
  const fleetB = (
    await made(
      send('post', '/platform/departments', {
        code: 'CNF-FLT-B',
        branchId: branchB,
        catalogId: fleetCatalog,
      }),
    )
  ).id;
  // B's drivers sit OUTSIDE «الحركة»: the department copy reaches the whole branch (A6).
  const opsB = (
    await made(
      send('post', '/platform/departments', {
        code: 'CNF-OPS-B',
        name: { ar: 'التشغيل', en: 'Operations' },
        branchId: branchB,
      }),
    )
  ).id;
  const jobTitleId = (
    await made(
      send('post', '/platform/job-titles', {
        code: 'CNF-DRV',
        name: { ar: 'سائق', en: 'Driver' },
        jobGrade: 'G1',
        requiresDrivingTest: true,
      }),
    )
  ).id;

  // ── the readers ───────────────────────────────────────────────────────────────────────────
  const fleetKeys = fleetPermissions.map((p) => p.key);
  const fleetRole = String(
    (
      await rbacService.createRole(
        { name: { en: 'Fleet everything', ar: 'الحركة كاملة' }, permissionKeys: fleetKeys },
        adminId,
      )
    )._id,
  );
  /** A per-unit grant (ADR-032) over B's «الحركة» copy — the shape production's one copy has. */
  const delegateFleetCopyOfB = async (userId: string): Promise<void> => {
    await made(
      request(app)
        .put(`/api/v1/platform/delegations/users/${userId}/grants`)
        .set('Authorization', `Bearer ${admin}`)
        .send({ branchId: branchB, departmentId: fleetB, permissionKeys: fleetKeys }),
      200,
    );
  };
  const orgId = await mkUser('confinement-org@ecms.local');
  await rbacService.ensureAssignment(orgId, fleetRole, 'organization');
  const branchUserId = await mkUser('confinement-branch@ecms.local', branchA);
  await rbacService.ensureAssignment(branchUserId, fleetRole, 'branch');
  // DEPT — the production shape: a delegated grant over B's «الحركة» copy, placed in no branch.
  const deptId = await mkUser('confinement-dept@ecms.local');
  await delegateFleetCopyOfB(deptId);
  // DEPT_ROLE — the same reach through a department-scope ROLE over the catalog in B.
  const deptRoleId = await mkUser('confinement-dept-role@ecms.local');
  await rbacService.assignRole(
    {
      userId: deptRoleId,
      roleId: fleetRole,
      scope: 'department',
      departmentCatalogId: fleetCatalog,
      branchIds: [branchB],
    },
    adminId,
  );
  // MIXED — a branch role at home in A AND the copy in B: the merged scope is `branch`, and the
  // copy's branch must not fall out with the merge (A6).
  const mixedId = await mkUser('confinement-mixed@ecms.local', branchA);
  await rbacService.ensureAssignment(mixedId, fleetRole, 'branch');
  await delegateFleetCopyOfB(mixedId);
  const tokens = {
    admin,
    org: tokenFor(orgId),
    branch: tokenFor(branchUserId),
    dept: tokenFor(deptId),
    deptRole: tokenFor(deptRoleId),
    mixed: tokenFor(mixedId),
  };

  // ── the catalogs ──────────────────────────────────────────────────────────────────────────
  const catalog = async (kind: string, ar: string, extra: Record<string, unknown> = {}) => {
    const list = await request(app)
      .get('/api/v1/fleet/catalog-items')
      .query({ kind, pageSize: 100 })
      .set('Authorization', `Bearer ${admin}`);
    const seeded = data<FleetCatalogItemDto[]>(list).find((item) => item.name.ar === ar);
    if (seeded !== undefined) return seeded.id;
    return (
      await made(send('post', '/fleet/catalog-items', { kind, name: { ar, en: ar }, ...extra }))
    ).id;
  };
  const typeId = (
    await made(
      send('post', '/fleet/vehicle-types', {
        name: { ar: 'مصفحة اختبار', en: 'Test armoured' },
        maintenanceIntervalKm: 10_000,
      }),
    )
  ).id;
  const refs = {
    typeId,
    workshopId: await catalog('workshop', 'ورشة الاختبار'),
    workTypeId: await catalog('workType', 'صيانة دورية اختبار'),
    companyViolationTypeId: await catalog('violationType', 'رسوم اختبار', {
      violationSide: 'company',
    }),
    driverViolationTypeId: await catalog('violationType', 'سرعة اختبار', {
      violationSide: 'driver',
    }),
    dutyId: await catalog('extraShiftDuty', 'احتياطي'),
  };

  // ── one side ──────────────────────────────────────────────────────────────────────────────
  const mkEmployee = async (branchId: string, departmentId: string): Promise<string> => {
    counter += 1;
    return (
      await made(
        send('post', '/hr/employees/direct', {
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
            departmentId,
            branchId,
            employmentType: 'fullTime',
            probationMonths: 0,
            startDate: '2026-01-01T00:00:00.000Z',
          },
          entryStatus: 'active',
        }),
      )
    ).id;
  };
  const mkVehicle = async (branchId: string) => {
    counter += 1;
    return made<{ id: string; code: string }>(
      send('post', '/fleet/vehicles', {
        code: `${700 + counter}`,
        typeId,
        plateNumber: `ت ج ${counter}`,
        chassisNumber: `CNF-CH-${counter}`,
        motorNumber: `CNF-MO-${counter}`,
        joinedAt: '2025-01-01T00:00:00.000Z',
        licenseExpiresAt: '2027-12-31T00:00:00.000Z',
        radio: { issi: `CNF-ISSI-${counter}` },
        branchId,
      }),
    );
  };
  const mkCard = async (vehicleId: string | null) => {
    counter += 1;
    return made(
      send('post', '/fleet/fuel-cards', {
        vehicleId,
        // A card on no car is named by its label (the travel cards, the spare).
        ...(vehicleId === null ? { label: 'اسبير' } : {}),
        company: 'wataniya',
        name: 'كارت اختبار',
        number: `9900 77${counter} ${2000 + counter}`,
        expiresAt: '2027-06-30',
        password: '0000',
      }),
    );
  };
  const attach = (path: string, field = 'file') =>
    request(app)
      .post(`/api/v1${path}`)
      .set('Authorization', `Bearer ${admin}`)
      .attach(field, JPEG, { filename: 'scan.jpg', contentType: 'image/jpeg' });

  const mkSide = async (branchId: string, departmentId: string): Promise<SideFixtures> => {
    const car = await mkVehicle(branchId);
    const spare = await mkVehicle(branchId);
    const employeeId = await mkEmployee(branchId, departmentId);
    const bareEmployeeId = await mkEmployee(branchId, departmentId);
    counter += 1;
    const profile = await made(
      send('post', '/fleet/drivers', {
        employeeId,
        licenseNumber: `CNF-LIC-${counter}`,
        licenseExpiresAt: '2028-01-01T00:00:00.000Z',
      }),
    );
    await made(attach(`/fleet/drivers/${profile.id}/license-image`), 200);

    const odometer = await made(
      send('post', '/fleet/odometer', { vehicleId: car.id, date: '2026-12-01', reading: 1000 }),
    );
    const visit = await made(
      send('post', '/fleet/maintenance', {
        vehicleId: car.id,
        inDate: '2026-12-05',
        workshopId: refs.workshopId,
        workTypeId: refs.workTypeId,
        driverInEmployeeId: employeeId,
      }),
    );
    const accidentBody = {
      occurredAt: '2026-12-03',
      culprit: 'طرف ثالث',
      statement: 'اصطدام خفيف',
      companyCost: 1000,
      amountCollected: 0,
      paidAmount: 300,
    };
    const accident = await made(
      send('post', '/fleet/accidents', { vehicleId: car.id, ...accidentBody }),
    );
    // The receiving file is in deficit (paid more than it cost): a take only ever fills a negative.
    const taking = await made(
      send('post', '/fleet/accidents', {
        vehicleId: spare.id,
        ...accidentBody,
        paidAmount: 1300,
        transfer: { fromVehicleIds: [car.id], amount: 100 },
      }),
    );
    const takingDoc = await FleetAccidentModel.findById(taking.id).lean().exec();
    const transferId = String(takingDoc?.transfersIn?.[0]?._id ?? '');
    expect(transferId).not.toBe('');

    const statement = await made(
      send('post', '/fleet/violations/vehicle', {
        vehicleId: car.id,
        year: YEAR,
        violationTypeId: refs.companyViolationTypeId,
        count: 1,
        unitValue: 200,
      }),
    );
    const fine = await made(
      send('post', '/fleet/violations/driver', {
        vehicleId: car.id,
        date: '2026-12-02',
        driverEmployeeId: employeeId,
        violationTypeId: refs.driverViolationTypeId,
        amount: 30,
      }),
    );
    const unknown = await made(
      send('post', '/fleet/violations/driver', {
        vehicleId: car.id,
        date: '2026-12-03',
        driverEmployeeId: null,
        violationTypeId: refs.driverViolationTypeId,
        amount: 20,
      }),
    );
    const notice = await made(
      send('post', '/fleet/notices', {
        template: 'deltaInsurance',
        values: { driverName: 'سائق' },
        vehicleId: car.id,
      }),
    );
    await made(attach(`/fleet/notices/${notice.id}/images/notice`), 200);
    const receipt = await made(
      send('post', '/fleet/receipts', {
        date: '2026-12-04',
        vehicleId: car.id,
        kind: 'wash',
        amount: 50,
        driverName: 'سائق',
      }),
    );
    await made(attach(`/fleet/receipts/${receipt.id}/image`), 200);
    const [invoice] = await FleetDealershipInvoiceModel.create([
      {
        visitId: new Types.ObjectId(visit.id),
        vehicleId: new Types.ObjectId(car.id),
        outDate: new Date('2026-12-06T00:00:00.000Z'),
        workKind: 'repair',
        workTypeLabel: 'إصلاح',
        privateCar: false,
      },
    ]);
    const dealershipId = String(invoice?._id);
    await made(attach(`/fleet/dealership/${dealershipId}/image`), 200);

    const card = await mkCard(car.id);
    const asked = await made(
      send('patch', `/fleet/fuel-cards/${card.id}/request`, { amount: 500, version: card.version }),
      200,
    );
    await made(
      send('post', `/fleet/fuel-cards/${card.id}/approve`, { version: asked.version }),
      200,
    );
    const movement = await FleetFuelCardMovementModel.findOne({
      cardId: new Types.ObjectId(card.id),
    })
      .lean()
      .exec();
    expect(movement).not.toBeNull();
    await made(
      request(app)
        .post(`/api/v1/fleet/fuel-cards/${card.id}/image`)
        .set('Authorization', `Bearer ${admin}`)
        .attach('file', JPEG, { filename: 'card.jpg', contentType: 'image/jpeg' })
        .attach('thumb', THUMB, { filename: 'thumb.jpg', contentType: 'image/jpeg' }),
      200,
    );
    const pending = await mkCard(spare.id);
    await made(
      send('patch', `/fleet/fuel-cards/${pending.id}/request`, {
        amount: 200,
        version: pending.version,
      }),
      200,
    );

    const away = await made(
      send('post', '/fleet/availability', {
        employeeId,
        from: '2026-12-08',
        to: '2026-12-08',
        reason: 'مأمورية',
      }),
    );
    const extra = await made(
      send('post', '/fleet/driver-extras', { employeeId, date: '2026-12-09', dutyId: refs.dutyId }),
    );

    return {
      branchId,
      vehicleId: car.id,
      vehicleCode: car.code,
      spareVehicleId: spare.id,
      employeeId,
      bareEmployeeId,
      driverProfileId: profile.id,
      odometerId: odometer.id,
      maintenanceId: visit.id,
      accidentId: accident.id,
      transferAccidentId: taking.id,
      transferId,
      vehicleViolationId: statement.id,
      driverViolationId: fine.id,
      unknownViolationId: unknown.id,
      noticeId: notice.id,
      receiptId: receipt.id,
      dealershipId,
      fuelCardId: card.id,
      pendingFuelCardId: pending.id,
      movementId: String(movement?._id),
      availabilityId: away.id,
      driverExtraId: extra.id,
    };
  };

  const A = await mkSide(branchA, fleetA);
  const B = await mkSide(branchB, opsB);

  const carlessFuelCardId = (await mkCard(null)).id;
  const carried = await made(
    send('post', '/fleet/violations/driver', {
      vehicleId: B.vehicleId,
      date: '2026-12-02',
      driverEmployeeId: B.employeeId,
      violationTypeId: refs.driverViolationTypeId,
      amount: 45,
    }),
  );
  await made(
    send('patch', '/fleet/violations/move', {
      ids: [carried.id],
      vehicleId: A.vehicleId,
      filedYear: YEAR,
    }),
    200,
  );

  const crossNotice = await made(
    send('post', '/fleet/notices', {
      template: 'deltaInsurance',
      values: { driverName: 'سائق' },
      vehicleId: A.vehicleId,
      driverEmployeeId: B.employeeId,
    }),
  );

  const fresh = (): string => new Types.ObjectId().toString();
  const MISSING: SideFixtures = {
    branchId: fresh(),
    vehicleId: fresh(),
    vehicleCode: 'CNF-NONE',
    spareVehicleId: fresh(),
    employeeId: fresh(),
    bareEmployeeId: fresh(),
    driverProfileId: fresh(),
    odometerId: fresh(),
    maintenanceId: fresh(),
    accidentId: fresh(),
    transferAccidentId: fresh(),
    transferId: fresh(),
    vehicleViolationId: fresh(),
    driverViolationId: fresh(),
    unknownViolationId: fresh(),
    noticeId: fresh(),
    receiptId: fresh(),
    dealershipId: fresh(),
    fuelCardId: fresh(),
    pendingFuelCardId: fresh(),
    movementId: fresh(),
    availabilityId: fresh(),
    driverExtraId: fresh(),
  };

  return {
    app,
    tokens,
    A,
    B,
    MISSING,
    carlessFuelCardId,
    carriedFineId: carried.id,
    crossNoticeId: crossNotice.id,
    asAdmin: (method, path, body) => {
      const req = request(app)[method](`/api/v1${path}`).set('Authorization', `Bearer ${admin}`);
      return body === undefined ? req : req.send(body);
    },
    refs,
    year: YEAR,
    fullEditBranch,
  };
};

export const closeConfinementWorld = async (): Promise<void> => {
  await getCache().close();
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
  replSet = null;
};

/**
 * Every route the branch rule confines that main did not (the plan's table, «new» rows): the two
 * matrix specs between them must cover exactly these — reads the GET rows, writes the rest.
 */
export const NEWLY_CONFINED_ROUTES: readonly string[] = [
  'POST /fleet/accidents',
  'GET /fleet/accidents',
  'DELETE /fleet/accidents/:id',
  'PATCH /fleet/accidents/:id',
  'POST /fleet/accidents/:id/status',
  'DELETE /fleet/accidents/:id/transfers/:transferId',
  'GET /fleet/accidents/car-balances',
  'GET /fleet/accidents/summary',
  'GET /fleet/accidents/transfers',
  'POST /fleet/availability',
  'GET /fleet/availability',
  'DELETE /fleet/availability/:id',
  'PATCH /fleet/availability/:id',
  'GET /fleet/dealership',
  'DELETE /fleet/dealership/:id',
  'PATCH /fleet/dealership/:id',
  'GET /fleet/dealership/:id',
  'DELETE /fleet/dealership/:id/image',
  'POST /fleet/dealership/:id/image',
  'GET /fleet/dealership/:id/image',
  'GET /fleet/dealership/summary',
  'POST /fleet/driver-extras',
  'GET /fleet/driver-extras',
  'DELETE /fleet/driver-extras/:id',
  'PATCH /fleet/driver-extras/:id',
  'GET /fleet/driver-extras/summary',
  'POST /fleet/drivers',
  'GET /fleet/drivers',
  'PATCH /fleet/drivers/:id',
  'GET /fleet/drivers/:id',
  'DELETE /fleet/drivers/:id/license-image',
  'POST /fleet/drivers/:id/license-image',
  'GET /fleet/drivers/:id/license-image',
  'POST /fleet/fuel-cards',
  'GET /fleet/fuel-cards',
  'DELETE /fleet/fuel-cards/:id',
  'PATCH /fleet/fuel-cards/:id',
  'GET /fleet/fuel-cards/:id',
  'POST /fleet/fuel-cards/:id/approve',
  'DELETE /fleet/fuel-cards/:id/image',
  'POST /fleet/fuel-cards/:id/image',
  'GET /fleet/fuel-cards/:id/image',
  'POST /fleet/fuel-cards/:id/image/thumb',
  'GET /fleet/fuel-cards/:id/image/thumb',
  'GET /fleet/fuel-cards/:id/password',
  'PATCH /fleet/fuel-cards/:id/request',
  'GET /fleet/fuel-cards/movements',
  'DELETE /fleet/fuel-cards/movements/:id',
  'PATCH /fleet/fuel-cards/movements/:id',
  'GET /fleet/fuel-cards/summary',
  'POST /fleet/fuel-cards/transfer',
  'POST /fleet/fuel-cards/transfers',
  'POST /fleet/maintenance',
  'GET /fleet/maintenance',
  'DELETE /fleet/maintenance/:id',
  'PATCH /fleet/maintenance/:id',
  'POST /fleet/maintenance/:id/check-out',
  'POST /fleet/maintenance/:id/reopen',
  'GET /fleet/maintenance/alarms',
  'GET /fleet/maintenance/odometer-bracket',
  'POST /fleet/notices',
  'GET /fleet/notices',
  'DELETE /fleet/notices/:id',
  'PATCH /fleet/notices/:id',
  'GET /fleet/notices/:id',
  'POST /fleet/notices/:id/done',
  'DELETE /fleet/notices/:id/images/:kind',
  'POST /fleet/notices/:id/images/:kind',
  'GET /fleet/notices/:id/images/:kind',
  'GET /fleet/notices/summary',
  'POST /fleet/odometer',
  'GET /fleet/odometer',
  'PATCH /fleet/odometer/:id',
  'DELETE /fleet/odometer/:id',
  'GET /fleet/odometer/alarms',
  'GET /fleet/odometer/bracket',
  'GET /fleet/odometer/expected',
  'GET /fleet/odometer/latest-readings',
  'GET /fleet/odometer/summary',
  'GET /fleet/people',
  'POST /fleet/receipts',
  'GET /fleet/receipts',
  'DELETE /fleet/receipts/:id',
  'PATCH /fleet/receipts/:id',
  'GET /fleet/receipts/:id',
  'DELETE /fleet/receipts/:id/image',
  'POST /fleet/receipts/:id/image',
  'GET /fleet/receipts/:id/image',
  'GET /fleet/receipts/summary',
  // «المخالفات» (R4, 2026-12-21): the list, and a branch user's one act — naming a driver. The
  // statement board and every other write on the ledger are company-wide (the census's ORG_ONLY).
  'GET /fleet/violations',
  'PATCH /fleet/violations/:id/driver',
  'GET /fleet/violations/:id/driver-choices',
];
