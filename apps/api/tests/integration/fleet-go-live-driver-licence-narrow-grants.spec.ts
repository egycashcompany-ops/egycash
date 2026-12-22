// The driver licence keys given once to the branch role that reads the odometer, against a real
// mongo and real RBAC — the owner's decision of 22 December: «التحديث يديهم» (the branch users the
// owner named keep the licence date and picture after «السائقين» went full-writers-only).
//
// What a source-reading test cannot see: with no seeded admin nothing is written and nothing is
// claimed; with two branch roles the step holds and writes nothing; with one it gives that role
// `fleetDriver.editLicenseExpiry` and `fleetDriver.uploadLicenseImage` and nothing else, never an
// organization-wide role (even one also held at a branch), never a role nobody holds, never a
// delegated grant; the trail names the seeding admin; the holder sets his branch driver's licence
// date with the key; the run row carries counts only; none of it happens twice (a key removed
// since stays removed); and with no matching role a new mark writes nothing.
//
// Every role, account and name below is invented.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import { Types } from 'mongoose';
import { SettingKeys, platformPermissions } from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { fleetPermissions } from '../../src/modules/fleet/fleet.module';
import { hrPermissions } from '../../src/modules/hr/hr.module';
import { env } from '../../src/infrastructure/config/env';
import { getCache } from '../../src/infrastructure/redis/cache';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { rbacService } from '../../src/platform/rbac';
import { authService } from '../../src/platform/auth';
import { userService } from '../../src/platform/users';
import { settingsService } from '../../src/platform/settings';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { RoleModel, type RoleDoc } from '../../src/platform/rbac/role.model';
import { RoleAssignmentModel } from '../../src/platform/rbac/role-assignment.model';
import {
  DelegatedGrantModel,
  type DelegatedGrantDoc,
} from '../../src/platform/rbac/delegation.model';
import { FleetGoLiveRunModel } from '../../src/modules/fleet/go-live/go-live-run.model';
import {
  DRIVER_LICENCE_NARROW_GRANTS_MARK,
  LICENCE_NARROW_KEYS,
  runDriverLicenceNarrowGrantsGoLive,
} from '../../src/modules/fleet/go-live/driver-licence-narrow-grants';
import { nextNationalId } from './helpers/national-id';
import { type AuthContext } from '../../src/shared/types';

const ODOMETER = 'fleetOdometer.view';
const VEHICLES = 'fleetVehicle.view';
const DRIVERS = 'fleetDriver.view';

let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let branchAId: string;
let branchBId: string;
let branchRoleId: string; // the odometer view, held at BRANCH scope in A — the one to be found
let secondRoleId: string; // the same shape in B — makes the step hold until it is retired
let orgRoleId: string; // the odometer view at ORGANIZATION scope, and also at a branch
let idleRoleId: string; // the odometer view, held by nobody
let superAdminId: string;
let holderId: string;
let delegateId: string;
let delegatedGrantId: string;
let driverEmployeeId: string;

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-fleet-licence-narrow-grants-test-${Date.now()}`;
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
  await userService.forceActivate(String(user._id));
  return String(user._id);
};

/** Signed directly: the grants are resolved live from the roles at each request. */
const tokenFor = (userId: string): string =>
  authService.signAccessToken(userId, new Types.ObjectId().toString(), 0);

const roleDoc = async (id: string): Promise<RoleDoc> => {
  const doc = await RoleModel.findById(id).lean<RoleDoc>().exec();
  expect(doc).not.toBeNull();
  return doc as RoleDoc;
};

const grantDoc = async (id: string): Promise<DelegatedGrantDoc> => {
  const doc = await DelegatedGrantModel.findById(id).lean<DelegatedGrantDoc>().exec();
  expect(doc).not.toBeNull();
  return doc as DelegatedGrantDoc;
};

/** Every role's keys and version, by id — what "wrote nothing" is checked against. */
const snapshotRoles = async (): Promise<Map<string, { keys: string[]; version: number }>> => {
  const docs = await RoleModel.find().lean<RoleDoc[]>().exec();
  return new Map(
    docs.map((doc) => [String(doc._id), { keys: [...doc.permissionKeys], version: doc.__v }]),
  );
};

const run = async () =>
  FleetGoLiveRunModel.findOne({ key: DRIVER_LICENCE_NARROW_GRANTS_MARK })
    .lean<{ status: string; outcome: Record<string, unknown> | null } | null>()
    .exec();

let rolesBefore: Map<string, { keys: string[]; version: number }>;
let grantBefore: DelegatedGrantDoc;

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();

  // The set-up account is NOT the seeding admin: the step must find that one by its address.
  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    [...platformPermissions, ...hrPermissions, ...fleetPermissions].map((p) => p.key),
  );
  superAdminId = String(superAdmin._id);
  const setupId = await mkUser('licence-narrow-grants-setup@ecms.local');
  await rbacService.ensureAssignment(setupId, superAdminId, 'organization');
  const ctx: AuthContext = {
    userId: setupId,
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
  const setupToken = tokenFor(setupId);
  const branch = async (code: string, ar: string, en: string): Promise<string> => {
    const res = await request(app)
      .post('/api/v1/platform/branches')
      .set('Authorization', `Bearer ${setupToken}`)
      .send({ code, name: { ar, en } });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return (res.body as { data: { id: string } }).data.id;
  };
  branchAId = await branch('95', 'فرع التجربة أ', 'Trial branch A');
  branchBId = await branch('96', 'فرع التجربة ب', 'Trial branch B');

  // One driver in A: the holder's branch, so the date route has someone to reach.
  const made = async (path: string, body: object): Promise<string> => {
    const res = await request(app)
      .post(`/api/v1${path}`)
      .set('Authorization', `Bearer ${setupToken}`)
      .send(body);
    expect(res.status, JSON.stringify(res.body).slice(0, 300)).toBe(201);
    return (res.body as { data: { id: string } }).data.id;
  };
  const departmentId = await made('/platform/departments', {
    code: 'LN-OPS',
    name: { ar: 'إدارة الحركة', en: 'Fleet' },
    branchId: branchAId,
  });
  const jobTitleId = await made('/platform/job-titles', {
    code: 'LN-DRV',
    name: { ar: 'سائق', en: 'Driver' },
    jobGrade: 'G1',
    requiresDrivingTest: true,
  });
  driverEmployeeId = await made('/hr/employees/direct', {
    personal: {
      identity: {
        fullNameAr: 'سائق تجربة الرخصة',
        nationalId: nextNationalId(),
        nationality: 'Egyptian',
      },
      contact: { primaryPhone: '01000000001' },
      experience: [],
      drivingLicenses: [],
      certifications: [],
      references: [],
    },
    employment: {
      jobTitleId,
      departmentId,
      branchId: branchAId,
      employmentType: 'fullTime',
      probationMonths: 0,
      startDate: '2026-01-01T00:00:00.000Z',
    },
    entryStatus: 'active',
  });

  const role = async (en: string, ar: string, permissionKeys: string[]): Promise<string> =>
    String((await rbacService.createRole({ name: { en, ar }, permissionKeys }, setupId))._id);
  branchRoleId = await role('Branch fleet', 'حركة الفرع', [ODOMETER, VEHICLES, DRIVERS]);
  secondRoleId = await role('Second branch fleet', 'حركة فرع ثان', [ODOMETER]);
  orgRoleId = await role('Head office fleet', 'حركة الإدارة', [ODOMETER, VEHICLES]);
  idleRoleId = await role('Odometer reader', 'قارئ العداد', [ODOMETER]);

  holderId = await mkUser('licence-narrow-grants-holder@ecms.local', branchAId);
  await rbacService.ensureAssignment(holderId, branchRoleId, 'branch');
  const secondId = await mkUser('licence-narrow-grants-second@ecms.local', branchBId);
  await rbacService.ensureAssignment(secondId, secondRoleId, 'branch');
  const officeId = await mkUser('licence-narrow-grants-office@ecms.local');
  await rbacService.ensureAssignment(officeId, orgRoleId, 'organization');
  // The head-office role is also held at a branch: still organization-wide, still never touched.
  const officeBranchId = await mkUser('licence-narrow-grants-office-branch@ecms.local', branchAId);
  await rbacService.ensureAssignment(officeBranchId, orgRoleId, 'branch');

  // A deputy's shape (ADR-032): the odometer view DELEGATED over branch A, no role.
  delegateId = await mkUser('licence-narrow-grants-delegate@ecms.local', branchAId);
  const delegated = await request(app)
    .put(`/api/v1/platform/delegations/users/${delegateId}/grants`)
    .set('Authorization', `Bearer ${setupToken}`)
    .send({ branchId: branchAId, departmentId: null, permissionKeys: [ODOMETER] });
  expect(delegated.status, JSON.stringify(delegated.body)).toBe(200);
  const grant = await DelegatedGrantModel.findOne({
    userId: new Types.ObjectId(delegateId),
    isDeleted: false,
  })
    .lean<DelegatedGrantDoc>()
    .exec();
  expect(grant).not.toBeNull();
  delegatedGrantId = String((grant as DelegatedGrantDoc)._id);

  rolesBefore = await snapshotRoles();
  grantBefore = await grantDoc(delegatedGrantId);
}, 240_000);

afterAll(async () => {
  await getCache().close();
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

/** The holder sets his driver's licence date: no file yet, so `version: null` opens one. */
const setDate = (licenseExpiresAt: string) =>
  request(app)
    .patch(`/api/v1/fleet/drivers/employee/${driverEmployeeId}/license-expiry`)
    .set('Authorization', `Bearer ${tokenFor(holderId)}`)
    .send({ licenseExpiresAt, version: null });

describe('giving the driver licence keys to the branch role that reads the odometer', () => {
  it('before the step, the holder may not set a licence date', async () => {
    expect((await setDate('2030-01-01')).status).toBe(403);
  });

  it('with no seeded admin: writes nothing, records the reason, claims nothing', async () => {
    expect(await userService.findByEmail(env.SEED_ADMIN_EMAIL)).toBeNull();
    await runDriverLicenceNarrowGrantsGoLive();

    expect(await snapshotRoles()).toEqual(rolesBefore);
    const row = await run();
    expect(row?.status).toBe('running');
    expect(row?.outcome).toMatchObject({ reason: 'no-admin', refused: true });
    expect(JSON.stringify(row?.outcome)).not.toContain(env.SEED_ADMIN_EMAIL);
  });

  it('with two branch roles: holds — writes nothing, records the count, and is finished', async () => {
    await mkUser(env.SEED_ADMIN_EMAIL);
    await runDriverLicenceNarrowGrantsGoLive();

    expect(await snapshotRoles()).toEqual(rolesBefore);
    expect((await grantDoc(delegatedGrantId)).__v).toBe(grantBefore.__v);
    const row = await run();
    expect(row?.status).toBe('done');
    expect(row?.outcome).toEqual({ held: true, matchedRoles: 2, rolesChanged: 0 });
  });

  it('with one: gives that role the two keys and nothing else, under the seeding admin', async () => {
    // The owner retires the second role's assignment, and a NEW deploy runs the step: the test
    // removes the finished row to drive the same code (production would move the mark).
    await RoleAssignmentModel.updateMany(
      { roleId: new Types.ObjectId(secondRoleId) },
      { $set: { validTo: new Date(Date.now() - 60_000) } },
    ).exec();
    await FleetGoLiveRunModel.deleteOne({ key: DRIVER_LICENCE_NARROW_GRANTS_MARK }).exec();
    await runDriverLicenceNarrowGrantsGoLive();

    const branchRole = await roleDoc(branchRoleId);
    expect([...branchRole.permissionKeys].sort()).toEqual(
      [...LICENCE_NARROW_KEYS, ODOMETER, VEHICLES, DRIVERS].sort(),
    );
    expect(branchRole.__v).toBe((rolesBefore.get(branchRoleId)?.version as number) + 1);
    for (const id of [secondRoleId, orgRoleId, idleRoleId, superAdminId]) {
      const doc = await roleDoc(id);
      expect(doc.permissionKeys, id).toEqual(rolesBefore.get(id)?.keys);
      expect(doc.__v, id).toBe(rolesBefore.get(id)?.version);
    }
    const grant = await grantDoc(delegatedGrantId);
    expect(grant.permissionKeys).toEqual([ODOMETER]);
    expect(grant.__v).toBe(grantBefore.__v);

    const row = await run();
    expect(row?.status).toBe('done');
    expect(row?.outcome).toEqual({
      matchedRoles: 1,
      rolesChanged: 1,
      holders: 1,
      roleHoldsDriverView: true,
    });

    const admin = await userService.findByEmail(env.SEED_ADMIN_EMAIL);
    const audit = await AuditLogModel.find({
      'entityRef.moduleId': 'platform',
      'entityRef.entityType': 'role',
      'entityRef.entityId': branchRoleId,
      action: 'update',
    })
      .lean()
      .exec();
    expect(audit).toHaveLength(1);
    expect(String(audit[0]?.actor.userId)).toBe(String(admin?._id));
    expect(audit[0]?.changes.map((change) => change.field)).toEqual(['permissionKeys']);
  });

  it('the holder now sets his branch driver’s licence date — and still edits nothing else', async () => {
    const res = await setDate('2030-01-01');
    expect(res.status, JSON.stringify(res.body).slice(0, 300)).toBe(200);
    const full = await request(app)
      .post('/api/v1/fleet/drivers')
      .set('Authorization', `Bearer ${tokenFor(holderId)}`)
      .send({ employeeId: new Types.ObjectId().toString() });
    expect(full.status).toBe(403);
  });

  it('happens once: a later boot writes nothing, and a key removed since stays removed', async () => {
    await RoleModel.updateOne(
      { _id: new Types.ObjectId(branchRoleId) },
      { $pull: { permissionKeys: { $in: [...LICENCE_NARROW_KEYS] } } },
    ).exec();
    const roles = await snapshotRoles();

    await runDriverLicenceNarrowGrantsGoLive();

    expect(await snapshotRoles()).toEqual(roles);
    for (const key of LICENCE_NARROW_KEYS) {
      expect((await roleDoc(branchRoleId)).permissionKeys).not.toContain(key);
    }
    expect(
      await FleetGoLiveRunModel.countDocuments({ key: DRIVER_LICENCE_NARROW_GRANTS_MARK }).exec(),
    ).toBe(1);
  });

  it('with no branch role reading the odometer: records none and writes nothing', async () => {
    await RoleAssignmentModel.updateMany(
      { roleId: new Types.ObjectId(branchRoleId) },
      { $set: { validTo: new Date(Date.now() - 60_000) } },
    ).exec();
    await FleetGoLiveRunModel.deleteOne({ key: DRIVER_LICENCE_NARROW_GRANTS_MARK }).exec();
    const roles = await snapshotRoles();

    await runDriverLicenceNarrowGrantsGoLive();

    expect(await snapshotRoles()).toEqual(roles);
    const row = await run();
    expect(row?.status).toBe('done');
    expect(row?.outcome).toEqual({ matchedRoles: 0, rolesChanged: 0 });
  });
});
