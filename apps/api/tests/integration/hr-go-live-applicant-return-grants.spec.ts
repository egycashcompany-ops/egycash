// «إرجاع إلى مرحلة سابقة» handed to everyone who already edits a candidate, against a real mongo
// and real RBAC — the owner's ruling of 6 December: "give `applicantReturn.execute` to every HR role
// that holds `applicant.edit`, including the «(الموارد البشرية فقط)» roles."
//
// What a source-reading test cannot see: a role holding `applicant.edit` ends up holding
// `applicantReturn.execute` and nothing else; a role that only READS candidates is not written, nor
// is a deleted role, nor super-admin, nor platform-admin; the two return endpoints actually answer
// the holder with a fresh token, having refused the same person minutes before; an account confined
// by `HR_ONLY_USER_IDENTIFIERS` gets the key in the derivative it actually holds — the case that
// decided `includeDerivedHrRoles`, because the confinement never derives that role again — and a
// later reconciliation of the source role does not take it back; the run row says what changed; and
// none of it happens twice: a key an administrator removes after the run stays removed.
//
// Every role and account below is invented.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import { SettingKeys, platformPermissions } from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { hrPermissions } from '../../src/modules/hr/hr.module';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { settingsService } from '../../src/platform/settings';
import { RoleModel, type RoleDoc } from '../../src/platform/rbac/role.model';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { HrGoLiveRunModel } from '../../src/modules/hr/go-live/go-live-run.model';
import {
  HR_APPLICANT_RETURN_GRANTS_MARK,
  copyHrApplicantReturnGrants,
} from '../../src/modules/hr/go-live/applicant-return-grants';
import { envelope, mutated } from './helpers/workflow-envelope';
import { reconcileHrOnlyUser } from '../../src/hr-only-access';
import { derivedHrRoleKey } from '../../src/hr-only-policy';
import { type AuthContext } from '../../src/shared/types';

const PASSWORD = 'Str0ng#Pass!';
const EDIT = 'applicant.edit';
const RETURN = 'applicantReturn.execute';

let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminToken: string;
let superAdminId: string;
let platformAdminId: string;
let recruiterRoleId: string; // applicant.edit + applicant.view — HR's role today
let readerRoleId: string; // applicant.view alone — reads candidates, decides nothing
let alreadyRoleId: string; // the edit key, and already the return key
let deletedRoleId: string; // the edit key, deleted before the deploy
let confinedRoleId: string; // the source role of an HR-only account: HR keys AND a platform key
let confinedDerivedId: string; // the `hr-only:*` role that account actually holds
let confinedUserId: string;
let confinedEmail: string;
let holderEmail: string;
let applicantId: string;

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-hr-applicant-return-grants-test-${Date.now()}`;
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

const get = (path: string, token: string): request.Test =>
  request(app).get(`/api/v1${path}`).set('Authorization', `Bearer ${token}`);

const roleDoc = async (id: string): Promise<RoleDoc> => {
  const doc = await RoleModel.findById(id).lean<RoleDoc>().exec();
  expect(doc).not.toBeNull();
  return doc as RoleDoc;
};

const roleByKey = async (key: string): Promise<RoleDoc> => {
  const doc = await RoleModel.findOne({ key }).lean<RoleDoc>().exec();
  expect(doc, key).not.toBeNull();
  return doc as RoleDoc;
};

const sorted = (keys: readonly string[]): string[] => [...keys].sort();

/**
 * A real candidate, screened and accepted, so «الفرز المبدئي» is genuinely BEHIND where it stands.
 * Each test that exercises the return endpoints takes its OWN — a return moves the candidate, so a
 * shared one would leave the second test with no earlier stage to aim at and the suite would depend
 * on the order it happened to run in.
 */
let applicantSeq = 0;
const screenedApplicant = async (): Promise<string> => {
  applicantSeq += 1;
  const created = await request(app)
    .post('/api/v1/hr/applicants')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      identity: {
        nationalId: `2950411010${String(7770 + applicantSeq)}`,
        fullNameAr: 'مرشح الاختبار',
        nationality: 'Egyptian',
      },
      contact: { primaryPhone: `0100000${String(7770 + applicantSeq)}` },
    });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const id = mutated<{ id: string }>(created).id;

  const screening = mutated<{ id: string; version: number }>(
    await request(app)
      .post('/api/v1/hr/screenings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ applicantId: id }),
  );
  const decided = await request(app)
    .post(`/api/v1/hr/screenings/${screening.id}/decide`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ outcome: 'accepted', version: screening.version });
  expect(decided.status, JSON.stringify(decided.body)).toBe(200);
  return id;
};

/** Every role's keys and version, by id — what "wrote nothing" is checked against. */
const snapshotRoles = async (): Promise<Map<string, { keys: string[]; version: number }>> => {
  const docs = await RoleModel.find().lean<RoleDoc[]>().exec();
  return new Map(
    docs.map((doc) => [String(doc._id), { keys: [...doc.permissionKeys], version: doc.__v }]),
  );
};

let rolesBefore: Map<string, { keys: string[]; version: number }>;

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();

  // Super-admin WITHOUT the return key, so that leaving it alone is something the copy decides
  // rather than something it finds already done. (On a live database the registry sync widens it;
  // this proves the COPY never writes it either way.)
  const adminKeys = [...platformPermissions, ...hrPermissions]
    .map((permission) => permission.key)
    .filter((key) => key !== RETURN);
  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    adminKeys,
  );
  superAdminId = String(superAdmin._id);
  await RoleModel.updateOne(
    { _id: superAdmin._id },
    { $set: { permissionKeys: adminKeys } },
  ).exec();
  // Platform-admin holds the platform's keys only, by definition. The edit key is planted in it
  // here, artificially, so that the copy leaving it alone is proved rather than assumed.
  const platformKeys = platformPermissions.map((permission) => permission.key);
  const platformAdmin = await rbacService.ensureSystemRole(
    'platform-admin',
    { en: 'Platform Admin', ar: 'مدير المنصة' },
    platformKeys,
  );
  platformAdminId = String(platformAdmin._id);
  await RoleModel.updateOne(
    { _id: platformAdmin._id },
    { $set: { permissionKeys: [...platformKeys, EDIT] } },
  ).exec();

  const adminId = await mkUser('return-grants-admin@ecms.local');
  await rbacService.ensureAssignment(adminId, superAdminId, 'organization');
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
  adminToken = await login('return-grants-admin@ecms.local');

  const role = async (en: string, ar: string, permissionKeys: string[]): Promise<string> =>
    String((await rbacService.createRole({ name: { en, ar }, permissionKeys }, adminId))._id);
  recruiterRoleId = await role('Recruitment', 'التوظيف', [EDIT, 'applicant.view']);
  readerRoleId = await role('Candidate reader', 'قارئ المتقدمين', ['applicant.view']);
  alreadyRoleId = await role('Recruitment lead', 'مسؤول التوظيف', [EDIT, RETURN]);
  deletedRoleId = await role('Old recruiter', 'موظف التوظيف القديم', [EDIT]);
  await rbacService.deleteRole(deletedRoleId, adminId);

  // HR's member: the recruitment role, organization scope.
  holderEmail = 'return-grants-holder@ecms.local';
  const holderId = await mkUser(holderEmail);
  await rbacService.ensureAssignment(holderId, recruiterRoleId, 'organization');

  // An account confined by `HR_ONLY_USER_IDENTIFIERS`. Its source role is MIXED — HR keys plus a
  // platform one — which is what makes the confinement replace it with a derivative instead of
  // leaving it alone. This is the case the flag exists for, so it is built the real way: through
  // `reconcileHrOnlyUser`, not by writing an `hr-only:*` role by hand.
  confinedRoleId = await role('Recruitment (branch)', 'التوظيف (الفرع)', [
    EDIT,
    'applicant.view',
    'user.view',
  ]);
  confinedEmail = 'return-grants-confined@ecms.local';
  confinedUserId = await mkUser(confinedEmail);
  await rbacService.ensureAssignment(confinedUserId, confinedRoleId, 'organization');
  await reconcileHrOnlyUser(confinedUserId, { actorId: adminId });
  confinedDerivedId = String((await roleByKey(derivedHrRoleKey(confinedRoleId)))._id);

  applicantId = await screenedApplicant();

  rolesBefore = await snapshotRoles();
}, 240_000);

afterAll(async () => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

describe('copying the return-to-stage grant', () => {
  it('before the copy, editing a candidate does not open the return endpoints', async () => {
    const token = await login(holderEmail);
    expect((await get(`/hr/applicants/${applicantId}`, token)).status).toBe(200);
    expect(
      (
        await get(`/hr/applicants/${applicantId}/return-to-stage/preview`, token).query({
          kind: 'screening',
        })
      ).status,
    ).toBe(403);
    const post = await request(app)
      .post(`/api/v1/hr/applicants/${applicantId}/return-to-stage`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        target: { kind: 'screening', refId: null },
        reason: 'لا ينبغي أن ينجح هذا الطلب',
        version: 0,
      });
    expect(post.status).toBe(403);
  });

  it('the confined account is in the same position, through the derivative it holds', async () => {
    const derived = await roleDoc(confinedDerivedId);
    // The confinement kept the HR keys and dropped the platform one — that is why it was replaced.
    expect(sorted(derived.permissionKeys)).toEqual([EDIT, 'applicant.view'].sort());
    expect(derived.permissionKeys).not.toContain(RETURN);
    const token = await login(confinedEmail);
    expect((await get(`/hr/applicants/${applicantId}`, token)).status).toBe(200);
    expect(
      (
        await get(`/hr/applicants/${applicantId}/return-to-stage/preview`, token).query({
          kind: 'screening',
        })
      ).status,
    ).toBe(403);
  });

  it('gives every holder of the edit grant the return grant — and nothing else', async () => {
    const outcome = await copyHrApplicantReturnGrants();
    expect(outcome.status).toBe('done');

    // THE RULING: a role holding `applicant.edit` now holds `applicantReturn.execute`. Its other
    // keys are untouched.
    const recruiter = await roleDoc(recruiterRoleId);
    expect(recruiter.permissionKeys).toContain(RETURN);
    expect(sorted(recruiter.permissionKeys)).toEqual([EDIT, RETURN, 'applicant.view'].sort());

    // A key already held is not added twice.
    const already = await roleDoc(alreadyRoleId);
    expect(already.permissionKeys).toHaveLength(2);
    expect(sorted(already.permissionKeys)).toEqual([EDIT, RETURN].sort());
  });

  it('writes nothing into a role that only reads, a deleted role, super-admin or platform-admin', async () => {
    for (const id of [readerRoleId, deletedRoleId, superAdminId, platformAdminId]) {
      const doc = await roleDoc(id);
      expect(doc.permissionKeys, id).toEqual(rolesBefore.get(id)?.keys);
      expect(doc.__v, id).toBe(rolesBefore.get(id)?.version);
      expect(doc.permissionKeys, id).not.toContain(RETURN);
    }
  });

  it('opens both return endpoints to the holder, with a fresh token', async () => {
    const token = await login(holderEmail);
    const mine = await screenedApplicant();
    const preview = await get(`/hr/applicants/${mine}/return-to-stage/preview`, token).query({
      kind: 'screening',
    });
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);

    // The act itself, not only the screen that precedes it.
    const applicant = await get(`/hr/applicants/${mine}`, token);
    expect(applicant.status).toBe(200);
    const post = await request(app)
      .post(`/api/v1/hr/applicants/${mine}/return-to-stage`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        target: { kind: 'screening', refId: null },
        reason: 'التحقق من أن الصلاحية صارت مُمنوحة',
        version: (applicant.body as { data: { version: number } }).data.version,
      });
    expect(post.status, JSON.stringify(post.body)).toBe(200);
    // And it really happened: the candidate stands at «الفرز المبدئي» again, on a fresh attempt.
    const { workflow } = envelope<unknown>(post);
    expect(workflow.stage?.kind).toBe('screening');
    expect(workflow.attempt).toBeGreaterThan(1);
  });

  it('reaches the «الموارد البشرية فقط» derivative the confined account actually holds', async () => {
    // The case `includeDerivedHrRoles` exists for. The confinement does not derive this role again
    // for a user who already holds it, so granting only the source role would never have arrived.
    const derived = await roleDoc(confinedDerivedId);
    expect(derived.permissionKeys).toContain(RETURN);
    expect(sorted(derived.permissionKeys)).toEqual([EDIT, RETURN, 'applicant.view'].sort());

    const token = await login(confinedEmail);
    const preview = await get(
      `/hr/applicants/${await screenedApplicant()}/return-to-stage/preview`,
      token,
    ).query({ kind: 'screening' });
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
  });

  it('and the source role too, so a later reconciliation does not take it back', async () => {
    // Both halves of the owner's instruction. The source role carries the key as well, so if this
    // account is ever re-assigned that role and confined afresh, `ensureManagedRole` re-derives a
    // derivative that still holds the return key instead of dropping it.
    const source = await roleDoc(confinedRoleId);
    expect(source.permissionKeys).toContain(RETURN);

    await reconcileHrOnlyUser(confinedUserId, { actorId: superAdminId });
    expect((await roleDoc(confinedDerivedId)).permissionKeys).toContain(RETURN);
  });

  it('records the run — counts and role names, no person', async () => {
    const run = await HrGoLiveRunModel.findOne({ key: HR_APPLICANT_RETURN_GRANTS_MARK })
      .lean()
      .exec();
    expect(run?.outcome).toMatchObject({ rolesChanged: 3, delegatedGrantsChanged: 0 });
    const roles = (
      run?.outcome as { roles: { id: string; name: { en: string }; added: string[] }[] }
    ).roles;
    expect(roles.map((r) => r.name.en).sort()).toEqual(
      ['Recruitment', 'Recruitment (branch)', 'Recruitment (branch) (HR Only)'].sort(),
    );
    for (const changed of roles) expect(changed.added).toEqual([RETURN]);
    expect(JSON.stringify(run?.outcome)).not.toContain(confinedUserId);
  });

  it('happens once: a later boot writes nothing, and a key removed since stays removed', async () => {
    // An administrator takes the return key away from the recruitment role after the deploy.
    const current = await roleDoc(recruiterRoleId);
    const narrowed = await request(app)
      .patch(`/api/v1/platform/roles/${recruiterRoleId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        permissionKeys: current.permissionKeys.filter((key) => key !== RETURN),
        version: current.__v,
      });
    expect(narrowed.status, JSON.stringify(narrowed.body)).toBe(200);

    const roles = await snapshotRoles();

    expect((await copyHrApplicantReturnGrants()).status).toBe('alreadyDone');

    expect(await snapshotRoles()).toEqual(roles);
    expect((await roleDoc(recruiterRoleId)).permissionKeys).not.toContain(RETURN);
    expect(
      await HrGoLiveRunModel.countDocuments({ key: HR_APPLICANT_RETURN_GRANTS_MARK }).exec(),
    ).toBe(1);
  });
});
