// Phase 2.1 golden path (Architecture Review 01, R2):
//   login → permission → scoped data → audit trail
// plus refresh rotation with reuse detection (ADR-006), lockout, TOTP enforcement
// for privileged accounts (R13), time-bound assignments (R14) and settings-driven
// password policy. Runs against a real in-memory Mongo REPLICA SET (transactions).
import { createHash } from 'node:crypto';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { authenticator } from 'otplib';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { platformPermissions, SettingKeys, type JobTitleDto, type MeDto } from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { settingsService } from '../../src/platform/settings';
import { getCache } from '../../src/infrastructure/redis/cache';
import { SessionModel } from '../../src/platform/auth/session.model';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { SettingValueModel } from '../../src/platform/settings/setting-value.model';
import { FAILED_SIGN_IN_WINDOW_SECONDS } from '../../src/platform/auth/failed-sign-ins';
import { SESSION_IDLE_MINUTES } from '../../src/platform/auth/auth.settings';
import { env } from '../../src/infrastructure/config/env';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { type AuthContext } from '../../src/shared/types';
import { type Express } from 'express';
import { freshCode } from './helpers/totp-codes';

const PASSWORD = 'Str0ng#Pass!';
let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminId: string;

/**
 * Default: in-memory Mongo replica set (downloads a binary — works in CI).
 * Set MONGO_TEST_URI (e.g. mongodb://localhost:27017?replicaSet=rs0&directConnection=true,
 * from docker-compose) to run against an external server; a unique database name is
 * generated per run so repeated runs stay independent.
 */
const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-test-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

const adminCtx = (): AuthContext => ({
  userId: adminId,
  sessionId: 'test-session',
  branchId: null,
  departmentId: null,
  sectionId: null,
  locale: 'en',
  permissions: { 'setting.edit': 'organization', 'setting.view': 'organization' },
  permissionVersion: 1,
  isPrivileged: true,
});

const seedAdmin = async (): Promise<void> => {
  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    platformPermissions.map((p) => p.key),
  );
  const { user } = await userService.create(
    {
      email: 'admin@ecms.local',
      firstName: { ar: 'مدير', en: 'System' },
      lastName: { ar: 'النظام', en: 'Admin' },
      locale: 'en',
      organization: { branchId: null, departmentId: null, sectionId: null, jobTitleId: null },
    },
    null,
  );
  adminId = String(user._id);
  await userService.setPassword(adminId, PASSWORD, 'passwordReset');
  await userService.forceActivate(adminId);
  await rbacService.ensureAssignment(adminId, String(superAdmin._id), 'organization');
};

const setTotpEnforcement = async (enabled: boolean): Promise<void> => {
  await settingsService.set(adminCtx(), {
    key: SettingKeys.TotpEnforcedForPrivileged,
    scope: 'organization',
    value: enabled,
  });
};

interface LoginResult {
  status: number;
  body: {
    success: boolean;
    data?: {
      totpRequired: boolean;
      accessToken?: string;
      me?: MeDto;
      challengeToken?: string;
      enrollmentRequired?: boolean;
    };
    error?: { code: string };
  };
  cookie: string | null;
}

const doLogin = async (email: string, password: string): Promise<LoginResult> => {
  const response = await request(app).post('/api/v1/auth/login').send({ email, password });
  const setCookie = response.headers['set-cookie'];
  const cookie =
    setCookie === undefined
      ? null
      : ([setCookie].flat().find((c: string) => c.startsWith('ecms_refresh=')) ?? null);
  return { status: response.status, body: response.body as LoginResult['body'], cookie };
};

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri() });
  app = buildApp();
  await seedAdmin();
  await setTotpEnforcement(false);
}, 180_000);

afterAll(async () => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

beforeEach(async () => {
  // Keep the strict auth rate limits out of the way between tests.
  await getCache().delByPrefix('rl:');
});

describe('login → permission → scoped data → audit trail', () => {
  let adminToken: string;

  it('logs in with valid credentials and returns the identity + effective permissions', async () => {
    const result = await doLogin('admin@ecms.local', PASSWORD);
    expect(result.status).toBe(200);
    expect(result.body.data?.totpRequired).toBe(false);
    expect(result.body.data?.accessToken).toBeTruthy();
    expect(result.body.data?.me?.permissions['user.view']).toBe('organization');
    // The super-admin identity carries the privileged flag (used by the UI to gate super-admin-only actions).
    expect(result.body.data?.me?.isPrivileged).toBe(true);
    expect(result.cookie).toContain('HttpOnly');
    adminToken = result.body.data?.accessToken ?? '';
  });

  it('rejects invalid credentials with a stable error code', async () => {
    const result = await doLogin('admin@ecms.local', 'Wrong#Pass1x');
    expect(result.status).toBe(401);
    expect(result.body.error?.code).toBe('AUTH_INVALID_CREDENTIALS');
  });

  it('rejects unauthenticated access to protected routes', async () => {
    const response = await request(app).get('/api/v1/platform/users');
    expect(response.status).toBe(401);
  });

  let branchAId: string;
  let branchBId: string;
  let bobId: string;
  let bobToken: string;

  it('creates org structure and users (admin, organization scope)', async () => {
    const branchA = await request(app)
      .post('/api/v1/platform/branches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'BR-CAI-1', name: { ar: 'فرع القاهرة ١', en: 'Cairo Branch 1' } });
    expect(branchA.status).toBe(201);
    branchAId = (branchA.body as { data: { id: string } }).data.id;

    const branchB = await request(app)
      .post('/api/v1/platform/branches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'BR-ALX-1', name: { ar: 'فرع الإسكندرية', en: 'Alexandria Branch' } });
    expect(branchB.status).toBe(201);
    branchBId = (branchB.body as { data: { id: string } }).data.id;

    // duplicate code → 409 DUPLICATE
    const dup = await request(app)
      .post('/api/v1/platform/branches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'BR-CAI-1', name: { ar: 'مكرر', en: 'Duplicate' } });
    expect(dup.status).toBe(409);

    // duplicate NAME (case-insensitive, different code) → also 409
    const dupName = await request(app)
      .post('/api/v1/platform/branches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'BR-CAI-2', name: { ar: 'فرع القاهرة ١', en: 'cairo branch 1' } });
    expect(dupName.status).toBe(409);

    const createUser = (email: string, branchId: string) =>
      request(app)
        .post('/api/v1/platform/users')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          email,
          firstName: { ar: 'مستخدم', en: 'User' },
          lastName: { ar: 'اختبار', en: 'Test' },
          organization: { branchId, departmentId: null, sectionId: null, jobTitleId: null },
        });

    const bob = await createUser('bob@ecms.local', branchAId);
    expect(bob.status).toBe(201);
    const bobBody = (bob.body as { data: { id: string; activationToken: string } }).data;
    bobId = bobBody.id;

    const carol = await createUser('carol@ecms.local', branchBId);
    expect(carol.status).toBe(201);

    // Bob activates his invited account (password policy enforced).
    const weak = await request(app)
      .post('/api/v1/auth/activate')
      .send({ token: bobBody.activationToken, password: 'weakpass' });
    expect(weak.status).toBe(422);
    expect((weak.body as { error: { code: string } }).error.code).toBe('AUTH_PASSWORD_POLICY');

    const activated = await request(app)
      .post('/api/v1/auth/activate')
      .send({ token: bobBody.activationToken, password: PASSWORD });
    expect(activated.status).toBe(204);
  });

  it('grants Bob user.view @ branch and enforces the scope in queries (ADR-015)', async () => {
    const role = await request(app)
      .post('/api/v1/platform/roles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: { ar: 'مشاهد المستخدمين', en: 'User Viewer' },
        permissionKeys: ['user.view'],
      });
    expect(role.status).toBe(201);
    const roleId = (role.body as { data: { id: string } }).data.id;

    const assignment = await request(app)
      .post('/api/v1/platform/role-assignments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ userId: bobId, roleId, scope: 'branch' });
    expect(assignment.status).toBe(201);

    const login = await doLogin('bob@ecms.local', PASSWORD);
    expect(login.status).toBe(200);
    bobToken = login.body.data?.accessToken ?? '';
    expect(login.body.data?.me?.permissions['user.view']).toBe('branch');

    // Branch scope: Bob sees only branch-A users.
    const list = await request(app)
      .get('/api/v1/platform/users')
      .set('Authorization', `Bearer ${bobToken}`);
    expect(list.status).toBe(200);
    const emails = (
      list.body as { data: { email: string; organization: { branchId: string | null } }[] }
    ).data;
    expect(emails.some((u) => u.email === 'bob@ecms.local')).toBe(true);
    expect(emails.every((u) => u.organization.branchId === branchAId)).toBe(true);
    expect(emails.some((u) => u.email === 'carol@ecms.local')).toBe(false);
    expect(emails.some((u) => u.email === 'admin@ecms.local')).toBe(false);
  });

  it('denies actions without the permission and audits the denial', async () => {
    const denied = await request(app)
      .post('/api/v1/platform/users')
      .set('Authorization', `Bearer ${bobToken}`)
      .send({
        email: 'mallory@ecms.local',
        firstName: { ar: 'م', en: 'M' },
        lastName: { ar: 'م', en: 'M' },
      });
    expect(denied.status).toBe(403);

    // `authorize` records the denial without awaiting it (`void auditService.record(...)`), so the
    // 403 can reach the client before the row lands; under load the read below can win that race.
    // Wait for the row — the claim is unchanged: the denial IS audited. As fleet-dashboard.spec's
    // denial check does.
    let rows: { action: string }[] = [];
    for (let attempt = 0; attempt < 20 && rows.length === 0; attempt += 1) {
      const audit = await request(app)
        .get('/api/v1/platform/audit-logs')
        .query({ action: 'permissionDenied', entityType: 'user', entityId: bobId })
        .set('Authorization', `Bearer ${adminToken}`);
      expect(audit.status).toBe(200);
      rows = (audit.body as { data: { action: string }[] }).data;
      if (rows.length === 0) await new Promise((resolve) => setTimeout(resolve, 100));
    }
    expect(rows.length).toBeGreaterThan(0);
  });

  it('exposes the full audit trail of the flow (ADR-012)', async () => {
    const audit = await request(app)
      .get('/api/v1/platform/audit-logs')
      .query({ entityType: 'branch', entityId: branchAId })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(audit.status).toBe(200);
    const rows = (
      audit.body as {
        data: {
          action: string;
          changes: { field: string; new: unknown }[];
          actor: { userId: string | null };
        }[];
      }
    ).data;
    expect(rows.some((r) => r.action === 'create' && r.actor.userId === adminId)).toBe(true);
    const create = rows.find((r) => r.action === 'create');
    expect(create?.changes.some((c) => c.field === 'code' && c.new === 'BR-CAI-1')).toBe(true);

    // Bob (audit-log permission missing) cannot read audit logs.
    const forbidden = await request(app)
      .get('/api/v1/platform/audit-logs')
      .set('Authorization', `Bearer ${bobToken}`);
    expect(forbidden.status).toBe(403);
  });

  it('supports optimistic concurrency on updates (STALE_DOCUMENT)', async () => {
    const branch = await request(app)
      .get(`/api/v1/platform/branches/${branchAId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    const version = (branch.body as { data: { version: number } }).data.version;

    const ok1 = await request(app)
      .patch(`/api/v1/platform/branches/${branchAId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version, name: { ar: 'فرع القاهرة الأول', en: 'Cairo First Branch' } });
    expect(ok1.status).toBe(200);

    const stale = await request(app)
      .patch(`/api/v1/platform/branches/${branchAId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version, name: { ar: 'قديم', en: 'Stale' } });
    expect(stale.status).toBe(409);
    expect((stale.body as { error: { code: string } }).error.code).toBe('STALE_DOCUMENT');
  });

  it('enforces the fixed hierarchy: department needs an active branch; delete guards children', async () => {
    const department = await request(app)
      .post('/api/v1/platform/departments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'DEP-OPS', name: { ar: 'العمليات', en: 'Operations' }, branchId: branchAId });
    expect(department.status).toBe(201);
    expect((department.body as { data: { path: string } }).data.path).toContain(branchAId);

    const blocked = await request(app)
      .delete(`/api/v1/platform/branches/${branchAId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(blocked.status).toBe(422);
    expect((blocked.body as { error: { code: string } }).error.code).toBe('ORG_UNIT_HAS_CHILDREN');

    const orphanDept = await request(app)
      .post('/api/v1/platform/departments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'DEP-X', name: { ar: 'س', en: 'X' }, branchId: '000000000000000000000001' });
    expect(orphanDept.status).toBe(422);
  });

  it('persists the department description on create and update, and clears it (Phase 3.2)', async () => {
    const created = await request(app)
      .post('/api/v1/platform/departments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'DEP-DESC',
        name: { ar: 'الموارد البشرية', en: 'Human Resources' },
        branchId: branchAId,
        description: { ar: 'إدارة شؤون الموظفين', en: 'Manages employee affairs' },
      });
    expect(created.status).toBe(201);
    const dept = (created.body as { data: { id: string; version: number; description: unknown } })
      .data;
    expect(dept.description).toEqual({ ar: 'إدارة شؤون الموظفين', en: 'Manages employee affairs' });

    // Update the description (the generic update seam must persist a per-unit column).
    const updated = await request(app)
      .patch(`/api/v1/platform/departments/${dept.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        description: { ar: 'إدارة الموارد البشرية', en: 'HR management' },
        version: dept.version,
      });
    expect(updated.status).toBe(200);
    const afterUpdate = (updated.body as { data: { version: number; description: unknown } }).data;
    expect(afterUpdate.description).toEqual({ ar: 'إدارة الموارد البشرية', en: 'HR management' });

    // Clear the description back to null.
    const cleared = await request(app)
      .patch(`/api/v1/platform/departments/${dept.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ description: null, version: afterUpdate.version });
    expect(cleared.status).toBe(200);
    expect((cleared.body as { data: { description: unknown } }).data.description).toBeNull();
  });

  it('persists a branch address on update via the generic per-unit seam', async () => {
    const created = await request(app)
      .post('/api/v1/platform/branches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'BR-ADDR', name: { ar: 'فرع العنوان', en: 'Address Branch' } });
    expect(created.status).toBe(201);
    const branch = (created.body as { data: { id: string; version: number } }).data;

    const updated = await request(app)
      .patch(`/api/v1/platform/branches/${branch.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        address: { line1: '1 Nile St', city: 'Cairo', governorate: 'Cairo' },
        version: branch.version,
      });
    expect(updated.status).toBe(200);
    expect(
      (updated.body as { data: { address: { city: string } | null } }).data.address?.city,
    ).toBe('Cairo');
  });

  it('creates a section under a department with a description, and updates it (Phase 3.3)', async () => {
    const dept = await request(app)
      .post('/api/v1/platform/departments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'DEP-SEC', name: { ar: 'قسم الأم', en: 'Parent Dept' }, branchId: branchAId });
    expect(dept.status).toBe(201);
    const deptId = (dept.body as { data: { id: string } }).data.id;

    const created = await request(app)
      .post('/api/v1/platform/sections')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'SEC-A',
        name: { ar: 'قسم أ', en: 'Section A' },
        departmentId: deptId,
        description: { ar: 'وصف القسم', en: 'Section description' },
      });
    expect(created.status).toBe(201);
    const section = (
      created.body as { data: { id: string; version: number; path: string; description: unknown } }
    ).data;
    expect(section.path).toContain(deptId);
    expect(section.description).toEqual({ ar: 'وصف القسم', en: 'Section description' });

    const updated = await request(app)
      .patch(`/api/v1/platform/sections/${section.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        description: { ar: 'وصف مُحدّث', en: 'Updated description' },
        version: section.version,
      });
    expect(updated.status).toBe(200);
    expect((updated.body as { data: { description: unknown } }).data.description).toEqual({
      ar: 'وصف مُحدّث',
      en: 'Updated description',
    });
  });

  it('manages Application Categories + Applications: categoryId link, filter, delete-guard (PR #61)', async () => {
    // Two categories to group applications and to exercise the categoryId filter.
    const catHr = await request(app)
      .post('/api/v1/platform/application-categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: { ar: 'الموارد البشرية', en: 'HR' }, icon: 'users', sortOrder: 1 });
    expect(catHr.status).toBe(201);
    const hrId = (catHr.body as { data: { id: string; icon: string | null } }).data.id;
    expect((catHr.body as { data: { icon: string | null } }).data.icon).toBe('users');

    const catTreasury = await request(app)
      .post('/api/v1/platform/application-categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: { ar: 'الخزينة', en: 'Treasury' } });
    const treasuryId = (catTreasury.body as { data: { id: string } }).data.id;

    // An application must reference an existing active category.
    const created = await request(app)
      .post('/api/v1/platform/applications')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: { ar: 'التوظيف', en: 'Recruitment' },
        icon: 'users',
        route: '/hr/recruitment',
        categoryId: hrId,
        sortOrder: 10,
        permissionKey: 'branch.view',
      });
    expect(created.status).toBe(201);
    const appDoc = (
      created.body as {
        data: { id: string; version: number; sortOrder: number; categoryId: string };
      }
    ).data;
    expect(appDoc.sortOrder).toBe(10);
    expect(appDoc.categoryId).toBe(hrId);

    // A second application in the Treasury category, for the filter check.
    await request(app)
      .post('/api/v1/platform/applications')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: { ar: 'الخزينة', en: 'Treasury' },
        icon: 'building',
        route: '/treasury',
        categoryId: treasuryId,
        permissionKey: 'branch.view',
      });

    // An unknown / inactive category is a business-rule violation (422).
    const badCategory = await request(app)
      .post('/api/v1/platform/applications')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: { ar: 'س', en: 'X' },
        icon: 'x',
        route: '/x',
        categoryId: '000000000000000000000009',
        permissionKey: 'branch.view',
      });
    expect(badCategory.status).toBe(422);

    // Filter by categoryId returns only the HR application.
    const listed = await request(app)
      .get(`/api/v1/platform/applications?categoryId=${hrId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(listed.status).toBe(200);
    const items = (listed.body as { data: { categoryId: string }[] }).data;
    expect(items.length).toBe(1);
    expect(items[0]?.categoryId).toBe(hrId);

    // A category still referenced by an application cannot be deleted (422, specific code).
    const blocked = await request(app)
      .delete(`/api/v1/platform/application-categories/${hrId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(blocked.status).toBe(422);
    expect((blocked.body as { error: { code: string } }).error.code).toBe(
      'APPLICATION_CATEGORY_IN_USE',
    );

    // Once the application is removed, the category can be deleted.
    const removed = await request(app)
      .delete(`/api/v1/platform/applications/${appDoc.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(removed.status).toBe(204);
    const catRemoved = await request(app)
      .delete(`/api/v1/platform/application-categories/${hrId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(catRemoved.status).toBe(204);
  });

  it('assigns and removes Department ↔ Application links (PR #62)', async () => {
    const dept = await request(app)
      .post('/api/v1/platform/departments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'DEP-DA',
        name: { ar: 'إدارة التطبيقات', en: 'Apps Dept' },
        branchId: branchAId,
      });
    const deptId = (dept.body as { data: { id: string } }).data.id;

    const cat = await request(app)
      .post('/api/v1/platform/application-categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: { ar: 'فئة', en: 'Cat' } });
    const catId = (cat.body as { data: { id: string } }).data.id;
    const appRes = await request(app)
      .post('/api/v1/platform/applications')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: { ar: 'تطبيق', en: 'App' },
        icon: 'x',
        route: '/app',
        categoryId: catId,
        permissionKey: 'branch.view',
      });
    const appId = (appRes.body as { data: { id: string } }).data.id;

    // Assign → 201 and returns the assigned application.
    const assigned = await request(app)
      .post(`/api/v1/platform/departments/${deptId}/applications`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ applicationId: appId });
    expect(assigned.status).toBe(201);
    expect((assigned.body as { data: { id: string } }).data.id).toBe(appId);

    // Duplicate assignment → 409.
    const dup = await request(app)
      .post(`/api/v1/platform/departments/${deptId}/applications`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ applicationId: appId });
    expect(dup.status).toBe(409);

    // Listing the department's applications shows the assigned one.
    const listed = await request(app)
      .get(`/api/v1/platform/departments/${deptId}/applications`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(listed.status).toBe(200);
    const items = (listed.body as { data: { id: string }[] }).data;
    expect(items.length).toBe(1);
    expect(items[0]?.id).toBe(appId);

    // Remove → 204; the department and application still exist afterwards.
    const removed = await request(app)
      .delete(`/api/v1/platform/departments/${deptId}/applications/${appId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(removed.status).toBe(204);

    const afterList = await request(app)
      .get(`/api/v1/platform/departments/${deptId}/applications`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect((afterList.body as { data: unknown[] }).data.length).toBe(0);
    expect(
      (
        await request(app)
          .get(`/api/v1/platform/departments/${deptId}`)
          .set('Authorization', `Bearer ${adminToken}`)
      ).status,
    ).toBe(200);
    expect(
      (
        await request(app)
          .get(`/api/v1/platform/applications/${appId}`)
          .set('Authorization', `Bearer ${adminToken}`)
      ).status,
    ).toBe(200);

    // Removing an assignment that does not exist → 404.
    const missing = await request(app)
      .delete(`/api/v1/platform/departments/${deptId}/applications/${appId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(missing.status).toBe(404);

    // Assigning an inactive application → 422.
    await request(app)
      .patch(`/api/v1/platform/applications/${appId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'inactive', version: 0 });
    const inactive = await request(app)
      .post(`/api/v1/platform/departments/${deptId}/applications`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ applicationId: appId });
    expect(inactive.status).toBe(422);
  });

  it('assigns and removes User ↔ Application links (PR #63)', async () => {
    const cat = await request(app)
      .post('/api/v1/platform/application-categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: { ar: 'فئة م', en: 'UA Cat' } });
    const catId = (cat.body as { data: { id: string } }).data.id;
    const appRes = await request(app)
      .post('/api/v1/platform/applications')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: { ar: 'تطبيق م', en: 'UA App' },
        icon: 'x',
        route: '/ua',
        categoryId: catId,
        permissionKey: 'branch.view',
      });
    const appId = (appRes.body as { data: { id: string } }).data.id;

    // Assign the application directly to the (active) admin user → 201 with the application.
    const assigned = await request(app)
      .post(`/api/v1/platform/users/${adminId}/applications`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ applicationId: appId });
    expect(assigned.status).toBe(201);
    expect((assigned.body as { data: { id: string } }).data.id).toBe(appId);

    // Duplicate → 409.
    const dup = await request(app)
      .post(`/api/v1/platform/users/${adminId}/applications`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ applicationId: appId });
    expect(dup.status).toBe(409);

    // List shows the assigned application.
    const listed = await request(app)
      .get(`/api/v1/platform/users/${adminId}/applications`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(listed.status).toBe(200);
    const items = (listed.body as { data: { id: string }[] }).data;
    expect(items.length).toBe(1);
    expect(items[0]?.id).toBe(appId);

    // Remove → 204; the user and application still exist afterwards.
    const removed = await request(app)
      .delete(`/api/v1/platform/users/${adminId}/applications/${appId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(removed.status).toBe(204);
    const afterList = await request(app)
      .get(`/api/v1/platform/users/${adminId}/applications`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect((afterList.body as { data: unknown[] }).data.length).toBe(0);
    expect(
      (
        await request(app)
          .get(`/api/v1/platform/users/${adminId}`)
          .set('Authorization', `Bearer ${adminToken}`)
      ).status,
    ).toBe(200);
    expect(
      (
        await request(app)
          .get(`/api/v1/platform/applications/${appId}`)
          .set('Authorization', `Bearer ${adminToken}`)
      ).status,
    ).toBe(200);

    // Removing an assignment that does not exist → 404.
    const missing = await request(app)
      .delete(`/api/v1/platform/users/${adminId}/applications/${appId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(missing.status).toBe(404);

    // Assigning an inactive application → 422.
    await request(app)
      .patch(`/api/v1/platform/applications/${appId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'inactive', version: 0 });
    const inactiveApp = await request(app)
      .post(`/api/v1/platform/users/${adminId}/applications`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ applicationId: appId });
    expect(inactiveApp.status).toBe(422);
  });

  it("resolves the caller's effective applications: derived from permissions, active-only, grouped, ordered (PR #64)", async () => {
    // Rewritten with the FIX-1 redesign. This case used to assign applications to a department and
    // to the user and assert the union of the two; navigation is now the set of applications whose
    // `permissionKey` the caller holds, so the grants are gone from it. What it still owns — and
    // what `navigation-derivation.spec.ts` deliberately does not repeat — is the SHAPE of the
    // answer: category and application ordering, inactive rows dropped, and the exact DTO fields.
    const dept = await request(app)
      .post('/api/v1/platform/departments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'DEP-ME', name: { ar: 'قسمي', en: 'Me Dept' }, branchId: branchAId });
    const deptId = (dept.body as { data: { id: string } }).data.id;

    const created = await request(app)
      .post('/api/v1/platform/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        email: 'dave@ecms.local',
        firstName: { ar: 'ديف', en: 'Dave' },
        lastName: { ar: 'اختبار', en: 'Test' },
        organization: {
          branchId: branchAId,
          departmentId: deptId,
          sectionId: null,
          jobTitleId: null,
        },
      });
    expect(created.status).toBe(201);
    const daveBody = (created.body as { data: { id: string; activationToken: string } }).data;
    const daveId = daveBody.id;
    await request(app)
      .post('/api/v1/auth/activate')
      .send({ token: daveBody.activationToken, password: PASSWORD });
    let daveToken = (await doLogin('dave@ecms.local', PASSWORD)).body.data?.accessToken ?? '';

    // Holding no permission, the caller's navigation is empty — not everything.
    const empty = await request(app)
      .get('/api/v1/platform/me/applications')
      .set('Authorization', `Bearer ${daveToken}`);
    expect(empty.status).toBe(200);
    expect((empty.body as { data: unknown[] }).data).toEqual([]);

    // Two categories (HR sorts before Ops) and five applications, each declaring its permission.
    const mkCat = async (en: string, ar: string, sortOrder: number): Promise<string> => {
      const res = await request(app)
        .post('/api/v1/platform/application-categories')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: { ar, en }, sortOrder });
      return (res.body as { data: { id: string } }).data.id;
    };
    const hrCat = await mkCat('ME HR', 'م أفراد', 1);
    const opsCat = await mkCat('ME Ops', 'م عمليات', 10);

    const mkApp = async (
      code: string,
      categoryId: string,
      sortOrder: number,
      permissionKey: string,
    ): Promise<string> => {
      const res = await request(app)
        .post('/api/v1/platform/applications')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: { ar: code, en: code },
          icon: 'x',
          route: `/${code}`,
          categoryId,
          sortOrder,
          permissionKey,
        });
      expect(res.status, `creating ${code}`).toBe(201);
      return (res.body as { data: { id: string } }).data.id;
    };
    // NOT `branch.view`. This suite shares one database across its cases, and the application CRUD
    // cases above catalogue rows carrying that key — which, now that navigation is derived, would
    // appear in this caller's sidebar too and make the ordering assertions below about the whole
    // file rather than about this case. Under the old model their absence came from Dave holding
    // no grant for them; the permission set has to do that work now, so these five sit behind
    // permissions nothing else in the file uses.
    const hr1 = await mkApp('ME-HR-1', hrCat, 2, 'department.view');
    const hr2 = await mkApp('ME-HR-2', hrCat, 1, 'jobTitle.view');
    const ops1 = await mkApp('ME-OPS-1', opsCat, 0, 'section.view');
    // Two applications behind ONE permission — the case that used to arrive as a duplicate through
    // both grant tables, and now arrives as two distinct rows entitled by the same key.
    const opsShared = await mkApp('ME-OPS-2', opsCat, 5, 'section.view');
    const willDeactivate = await mkApp('ME-OFF', hrCat, 0, 'costCenter.view');

    const role = await request(app)
      .post('/api/v1/platform/roles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: { ar: 'دور التنقل', en: 'Nav Role' },
        permissionKeys: ['department.view', 'jobTitle.view', 'section.view', 'costCenter.view'],
      });
    expect(role.status).toBe(201);
    const assignment = await request(app)
      .post('/api/v1/platform/role-assignments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        userId: daveId,
        roleId: (role.body as { data: { id: string } }).data.id,
        scope: 'organization',
      });
    expect(assignment.status).toBe(201);

    // Deactivate one application the caller IS entitled to — the resolver must still drop it.
    await request(app)
      .patch(`/api/v1/platform/applications/${willDeactivate}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'inactive', version: 0 });

    daveToken = (await doLogin('dave@ecms.local', PASSWORD)).body.data?.accessToken ?? '';
    const nav = await request(app)
      .get('/api/v1/platform/me/applications')
      .set('Authorization', `Bearer ${daveToken}`);
    expect(nav.status).toBe(200);
    const groups = (
      nav.body as {
        data: {
          id: string;
          applications: { id: string; name: unknown; icon: string; route: string }[];
        }[];
      }
    ).data;

    // Exactly these two categories: the role carries no permission any other application in this
    // file declares, so nothing else can appear. Categories ordered by sortOrder (HR then Ops),
    // applications ordered by sortOrder within each.
    expect(groups.map((g) => g.id)).toEqual([hrCat, opsCat]);
    expect(groups[0]?.applications.map((a) => a.id)).toEqual([hr2, hr1]);
    expect(groups[1]?.applications.map((a) => a.id)).toEqual([ops1, opsShared]);

    // Each application appears exactly once, and the deactivated one is gone despite the permission.
    const allIds = groups.flatMap((g) => g.applications.map((a) => a.id));
    expect(allIds.length).toBe(new Set(allIds).size);
    expect(allIds).not.toContain(willDeactivate);

    // Only the fields the navigation renderer needs are returned.
    // `personal` says whether this row shows the reader only his own data — the landing rule skips
    // those, so an employee holding «الإجازات» over himself stops being sent to an HR screen.
    expect(Object.keys(groups[0]?.applications[0] ?? {}).sort()).toEqual([
      'icon',
      'id',
      'name',
      'personal',
      'route',
    ]);
    // `sections` joined the payload with the grouping feature; `applications` still carries the
    // rows that belong to no section, which is what a pre-sections client reads.
    expect(Object.keys(groups[0] ?? {}).sort()).toEqual([
      'applications',
      'icon',
      'id',
      'name',
      'sections',
    ]);
  });

  it('enforces DEPARTMENT scope: a department-scoped user sees only same-department users (ADR-017)', async () => {
    const dept = await request(app)
      .post('/api/v1/platform/departments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'DEP-FIN', name: { ar: 'المالية', en: 'Finance' }, branchId: branchAId });
    expect(dept.status).toBe(201);
    const deptId = (dept.body as { data: { id: string } }).data.id;

    const mkScopedUser = async (
      email: string,
      departmentId: string | null,
    ): Promise<{ id: string; activationToken: string }> => {
      const res = await request(app)
        .post('/api/v1/platform/users')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          email,
          firstName: { ar: 'م', en: 'U' },
          lastName: { ar: 'م', en: 'U' },
          organization: { branchId: branchAId, departmentId, sectionId: null, jobTitleId: null },
        });
      expect(res.status).toBe(201);
      return (res.body as { data: { id: string; activationToken: string } }).data;
    };
    const dan = await mkScopedUser('dan@ecms.local', deptId);
    await mkScopedUser('dina@ecms.local', deptId);
    await mkScopedUser('evan@ecms.local', null); // same branch, no department

    const role = await request(app)
      .post('/api/v1/platform/roles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: { ar: 'مشاهد الإدارة', en: 'Dept Viewer' }, permissionKeys: ['user.view'] });
    const roleId = (role.body as { data: { id: string } }).data.id;
    const assignment = await request(app)
      .post('/api/v1/platform/role-assignments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ userId: dan.id, roleId, scope: 'department' });
    expect(assignment.status).toBe(201);
    // The hierarchical scope resolved to Dan's home department.
    expect((assignment.body as { data: { departmentId: string | null } }).data.departmentId).toBe(
      deptId,
    );

    await request(app)
      .post('/api/v1/auth/activate')
      .send({ token: dan.activationToken, password: PASSWORD });
    const login = await doLogin('dan@ecms.local', PASSWORD);
    expect(login.status).toBe(200);
    expect(login.body.data?.me?.permissions['user.view']).toBe('department');
    const danToken = login.body.data?.accessToken ?? '';

    const list = await request(app)
      .get('/api/v1/platform/users')
      .set('Authorization', `Bearer ${danToken}`);
    expect(list.status).toBe(200);
    const emails = (list.body as { data: { email: string }[] }).data.map((u) => u.email);
    expect(emails).toContain('dan@ecms.local');
    expect(emails).toContain('dina@ecms.local');
    expect(emails).not.toContain('evan@ecms.local'); // same branch, different (no) department
    expect(emails).not.toContain('carol@ecms.local'); // branch B
    expect(emails).not.toContain('admin@ecms.local'); // no department
  });

  it('job titles are an enriched org-wide catalog (grade required; salary band coherent)', async () => {
    // Full create with every enriched field — the title carries the role definition, not a location.
    const created = await request(app)
      .post('/api/v1/platform/job-titles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'JT-CASH-OFFICER',
        name: { ar: 'أمين خزينة', en: 'Cash Officer' },
        jobGrade: 'G5',
        description: { ar: 'مسؤول عن العهدة النقدية', en: 'Responsible for cash custody' },
        salaryMin: 6000,
        salaryMax: 9000,
        requiredQualifications: { ar: 'بكالوريوس تجارة', en: 'B.Sc. Commerce' },
        requiredExperienceYears: 2,
      });
    expect(created.status).toBe(201);
    const jt = (created.body as { data: JobTitleDto }).data;
    expect(jt.jobGrade).toBe('G5');
    expect(jt.salaryMin).toBe(6000);
    expect(jt.salaryMax).toBe(9000);
    expect(jt.requiredExperienceYears).toBe(2);
    expect(jt.description?.en).toBe('Responsible for cash custody');
    const jobTitleId = jt.id;

    // jobGrade is the only required rich field (schema validation → 400).
    const noGrade = await request(app)
      .post('/api/v1/platform/job-titles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'JT-NOGRADE', name: { ar: 'س', en: 'X' } });
    expect(noGrade.status).toBe(400);

    // Salary band must be coherent on create (schema refine → 400).
    const badBand = await request(app)
      .post('/api/v1/platform/job-titles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'JT-BADBAND',
        name: { ar: 'س', en: 'X' },
        jobGrade: 'G1',
        salaryMin: 9000,
        salaryMax: 6000,
      });
    expect(badBand.status).toBe(400);

    // Minimal create (grade only) is allowed — everything else is optional (Talent-Pool friendly).
    const minimal = await request(app)
      .post('/api/v1/platform/job-titles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'JT-MIN', name: { ar: 'بسيط', en: 'Minimal' }, jobGrade: 'G1' });
    expect(minimal.status).toBe(201);
    const min = (minimal.body as { data: JobTitleDto }).data;
    expect(min.salaryMin).toBeNull();
    expect(min.description).toBeNull();
    expect(min.requiredExperienceYears).toBeNull();

    // Merged-state salary check: lowering max below the *stored* min is rejected as a business rule.
    const incoherent = await request(app)
      .patch(`/api/v1/platform/job-titles/${jobTitleId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: jt.version, salaryMax: 5000 });
    expect(incoherent.status).toBe(422);
    expect((incoherent.body as { error: { code: string } }).error.code).toBe(
      'BUSINESS_RULE_VIOLATION',
    );

    // A coherent enrich-update succeeds and bumps the version.
    const updated = await request(app)
      .patch(`/api/v1/platform/job-titles/${jobTitleId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: jt.version, jobGrade: 'G6', salaryMin: 6500, requiredExperienceYears: 3 });
    expect(updated.status).toBe(200);
    const after = (updated.body as { data: JobTitleDto }).data;
    expect(after.jobGrade).toBe('G6');
    expect(after.salaryMin).toBe(6500);
    expect(after.requiredExperienceYears).toBe(3);
    expect(after.version).toBe(jt.version + 1);

    // Free-text search still hits the code/name.
    const search = await request(app)
      .get('/api/v1/platform/job-titles')
      .query({ search: 'Cash' })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(search.status).toBe(200);
    const rows = (search.body as { data: JobTitleDto[] }).data;
    expect(rows.some((r) => r.code === 'JT-CASH-OFFICER')).toBe(true);
  });

  /**
   * What the employees placement filters cascade on.
   *
   * The three lists are fetched once each and narrowed in the browser — a Department to its Branch,
   * a Section to its Department — so the parent id has to be ON the option. Without it, narrowing
   * means a `department.view`-gated request per selection, which is the permission the options
   * endpoint exists to avoid needing.
   */
  it('carries the parent unit on each dropdown option, so a picker can cascade off another', async () => {
    const dept = await request(app)
      .post('/api/v1/platform/departments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'DEP-OPT',
        name: { ar: 'إدارة الخيارات', en: 'Options Dept' },
        branchId: branchAId,
      });
    expect(dept.status).toBe(201);
    const deptId = (dept.body as { data: { id: string } }).data.id;

    const section = await request(app)
      .post('/api/v1/platform/sections')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'SEC-OPT',
        name: { ar: 'قسم الخيارات', en: 'Options Section' },
        departmentId: deptId,
      });
    expect(section.status).toBe(201);

    type Opt = { id: string; code: string; parentId: string | null };
    const read = async (path: string): Promise<Opt[]> => {
      const res = await request(app)
        .get(`/api/v1/platform/${path}/options`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      return (res.body as { data: Opt[] }).data;
    };

    expect((await read('departments')).find((o) => o.code === 'DEP-OPT')?.parentId).toBe(branchAId);
    expect((await read('sections')).find((o) => o.code === 'SEC-OPT')?.parentId).toBe(deptId);
    // A Branch hangs under nothing, and says so rather than inventing a parent.
    expect((await read('branches')).find((o) => o.id === branchAId)?.parentId).toBeNull();
  });

  /**
   * «الفرع اللى العربيه متعينه عليه»: a car keeps the branch it was given after that branch closes,
   * and the Fleet car card and the maintenance board still NAME it. A picker must not offer it.
   */
  it('names inactive branches on `?includeInactive=true` only — a picker still sees active ones', async () => {
    const made = await request(app)
      .post('/api/v1/platform/branches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'BR-CLOSED', name: { ar: 'فرع مغلق', en: 'Closed Branch' } });
    expect(made.status).toBe(201);
    const closed = (made.body as { data: { id: string; version: number } }).data;
    const patched = await request(app)
      .patch(`/api/v1/platform/branches/${closed.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'inactive', version: closed.version });
    expect(patched.status).toBe(200);

    type Opt = { id: string; code: string; name: { ar: string; en: string } };
    const read = async (query: string): Promise<Opt[]> => {
      const res = await request(app)
        .get(`/api/v1/platform/branches/options${query}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      return (res.body as { data: Opt[] }).data;
    };

    expect(
      (await read('')).some((o) => o.id === closed.id),
      'a picker: active only',
    ).toBe(false);
    expect((await read('?includeInactive=false')).some((o) => o.id === closed.id)).toBe(false);
    const named = await read('?includeInactive=true');
    expect(named.find((o) => o.id === closed.id)?.name.ar).toBe('فرع مغلق');
    expect(
      named.some((o) => o.id === branchAId),
      'the active ones as well',
    ).toBe(true);

    // Anything else in the query is refused rather than silently ignored.
    const odd = await request(app)
      .get('/api/v1/platform/branches/options?includeInactive=yes')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(odd.status).toBe(400);
  });

  it('serves job-title dropdown options to any authenticated caller, without `jobTitle.view`', async () => {
    // THE DEFECT THIS CLOSES. Branches, departments and sections get `/options` from
    // `makeOrgUnitRouter`; job titles have a hand-written router and never gained it. The
    // notification-rule editor and the announcement composer both call it, and both were reading
    // a 404 as «this company has no job titles» — a routing mistake stating a fact about data.
    const active = await request(app)
      .post('/api/v1/platform/job-titles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'JT-OPT-A', name: { ar: 'سائق', en: 'Driver' }, jobGrade: 'G2' });
    expect(active.status).toBe(201);
    const inactive = await request(app)
      .post('/api/v1/platform/job-titles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'JT-OPT-Z', name: { ar: 'ملغى', en: 'Retired' }, jobGrade: 'G2' });
    const retiredId = (inactive.body as { data: JobTitleDto }).data.id;
    await request(app)
      .patch(`/api/v1/platform/job-titles/${retiredId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'inactive', version: 0 });

    type Option = {
      id: string;
      code: string;
      name: { ar: string; en: string };
      parentId: string | null;
      catalogId: string | null;
    };
    const asAdmin = await request(app)
      .get('/api/v1/platform/job-titles/options')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(asAdmin.status).toBe(200);
    const options = (asAdmin.body as { data: Option[] }).data;
    expect(options.some((o) => o.code === 'JT-OPT-A')).toBe(true);
    // Active only — a dropdown that offers a retired title invites somebody to pick it.
    expect(options.some((o) => o.code === 'JT-OPT-Z')).toBe(false);
    // These six fields and no seventh: no grade, no salary band, no shift defaults. The point is
    // what a dropdown option must NOT carry, and it still holds — `parentId` and `catalogId` are
    // ids of other units, the same non-sensitive kind of identifier as `id` itself.
    const one = options.find((o) => o.code === 'JT-OPT-A') as Option;
    // `places` too: where the job hangs in the structure (ADR-038), by catalog id — not its
    // `parentId`, which stays null — so a job filter can follow the department filter beside it.
    // Empty: placed nowhere.
    expect(Object.keys(one).sort()).toEqual(['catalogId', 'code', 'id', 'name', 'parentId', 'places']);
    expect((one as Option & { places: unknown[] }).places).toEqual([]);
    expect(one.name.ar).toBe('سائق');
    // Null for a job title specifically: the catalog is flat, with no hierarchy to hang from
    // (ADR-015). A Department's would be its Branch, a Section's its Department.
    expect(one.parentId).toBeNull();

    // The decoupling `org-unit.http.ts` states for the other three units, stated the same way
    // here: somebody who may write a notification rule must be able to NAME a job title without
    // being able to read the catalogue.
    const user = await request(app)
      .post('/api/v1/platform/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        email: 'opts@ecms.local',
        firstName: { ar: 'ر', en: 'R' },
        lastName: { ar: 'ر', en: 'R' },
        organization: { branchId: null, departmentId: null, sectionId: null, jobTitleId: null },
      });
    const created = (user.body as { data: { id: string; activationToken: string } }).data;
    await request(app)
      .post('/api/v1/auth/activate')
      .send({ token: created.activationToken, password: PASSWORD });
    const token = (await doLogin('opts@ecms.local', PASSWORD)).body.data?.accessToken ?? '';

    const forbidden = await request(app)
      .get('/api/v1/platform/job-titles')
      .set('Authorization', `Bearer ${token}`);
    expect(forbidden.status).toBe(403);

    const allowed = await request(app)
      .get('/api/v1/platform/job-titles/options')
      .set('Authorization', `Bearer ${token}`);
    expect(allowed.status).toBe(200);
    expect((allowed.body as { data: Option[] }).data.some((o) => o.code === 'JT-OPT-A')).toBe(true);

    // Unauthenticated is still refused — «not gated by view» is not «open».
    expect((await request(app).get('/api/v1/platform/job-titles/options')).status).toBe(401);
  });

  it('expires time-bound role assignments at computation time (Review R14)', async () => {
    const role = await rbacService.createRole(
      { name: { ar: 'مؤقت', en: 'Temporary' }, permissionKeys: ['auditLog.view'] },
      adminId,
    );
    // Grant valid only in the PAST.
    const { user } = await userService.create(
      {
        email: 'temp@ecms.local',
        firstName: { ar: 'م', en: 'T' },
        lastName: { ar: 'م', en: 'T' },
        locale: 'en',
        organization: { branchId: null, departmentId: null, sectionId: null, jobTitleId: null },
      },
      adminId,
    );
    const tempId = String(user._id);
    await rbacService.assignRole(
      {
        userId: tempId,
        roleId: String(role._id),
        scope: 'organization',
        validFrom: new Date(Date.now() - 2 * 86_400_000),
        validTo: new Date(Date.now() - 86_400_000),
      },
      adminId,
    );
    const expired = await rbacService.getEffectivePermissions(tempId, 99);
    expect(expired.permissions['auditLog.view']).toBeUndefined();

    // A future-window grant is also not yet effective.
    await rbacService
      .assignRole(
        {
          userId: tempId,
          roleId: String(role._id),
          scope: 'branch' as const,
          validFrom: new Date(Date.now() + 86_400_000),
        },
        adminId,
      )
      .catch(() => undefined); // branch scope requires home branch — expected rejection
    const future = await rbacService.getEffectivePermissions(tempId, 100);
    expect(Object.keys(future.permissions)).toHaveLength(0);
  });
});

// ── Application Sections: organization only, never entitlement ───────────────
describe('application sections group the sidebar without touching RBAC', () => {
  let token = '';
  let categoryId = '';
  const appIds: string[] = [];

  const post = (path: string, body: object) =>
    request(app).post(`/api/v1${path}`).set('Authorization', `Bearer ${token}`).send(body);
  const patch = (path: string, body: object) =>
    request(app).patch(`/api/v1${path}`).set('Authorization', `Bearer ${token}`).send(body);
  const get = (path: string) =>
    request(app).get(`/api/v1${path}`).set('Authorization', `Bearer ${token}`);

  /** `sortDir` defaults to `desc` platform-wide, so reading an ORDER means asking for asc. */
  const ORDERED = 'pageSize=100&sortBy=sortOrder&sortDir=asc';

  const sectionsOf = async (): Promise<{ id: string; sortOrder: number }[]> => {
    const res = await get(`/platform/application-sections?categoryId=${categoryId}&${ORDERED}`);
    expect(res.status).toBe(200);
    return (res.body as { data: { id: string; sortOrder: number }[] }).data;
  };

  const appsOf = async (): Promise<
    { id: string; sectionId: string | null; sortOrder: number }[]
  > => {
    const res = await get(`/platform/applications?categoryId=${categoryId}&${ORDERED}`);
    return (res.body as { data: { id: string; sectionId: string | null; sortOrder: number }[] })
      .data;
  };

  it('sets up a category with three applications', async () => {
    const login = await doLogin('admin@ecms.local', PASSWORD);
    token = login.body.data?.accessToken ?? '';

    const category = await post('/platform/application-categories', {
      name: { ar: 'قسم الاختبار', en: 'Sections Test' },
      icon: 'grid',
      sortOrder: 900,
    });
    expect(category.status).toBe(201);
    categoryId = (category.body as { data: { id: string } }).data.id;

    for (const suffix of ['one', 'two', 'three']) {
      const created = await post('/platform/applications', {
        name: { ar: `تطبيق-${suffix}`, en: `App ${suffix}` },
        icon: 'grid',
        route: `/sections-test/${suffix}`,
        categoryId,
        permissionKey: 'branch.view',
      });
      expect(created.status).toBe(201);
      const doc = (created.body as { data: { id: string; sectionId: string | null } }).data;
      // Nothing is grouped until somebody groups it — the pre-sections shape.
      expect(doc.sectionId).toBeNull();
      appIds.push(doc.id);
    }
  });

  it('creates sections, renames one, and orders them by position', async () => {
    const first = await post('/platform/application-sections', {
      name: { ar: 'الأول', en: 'First' },
      categoryId,
    });
    expect(first.status).toBe(201);
    const second = await post('/platform/application-sections', {
      name: { ar: 'الثاني', en: 'Second' },
      categoryId,
    });
    const firstId = (first.body as { data: { id: string; version: number } }).data.id;
    const secondId = (second.body as { data: { id: string } }).data.id;

    // A rename is an ordinary edit, and both locales are carried.
    const renamed = await patch(`/platform/application-sections/${firstId}`, {
      name: { ar: 'المجموعة الأولى', en: 'Group One' },
      version: (first.body as { data: { version: number } }).data.version,
    });
    expect(renamed.status).toBe(200);
    const name = (renamed.body as { data: { name: { ar: string; en: string } } }).data.name;
    expect(name).toEqual({ ar: 'المجموعة الأولى', en: 'Group One' });

    // Reorder by POSITION — no number is ever typed.
    const reordered = await patch('/platform/application-sections/reorder', {
      categoryId,
      sectionIds: [secondId, firstId],
    });
    expect(reordered.status).toBe(200);
    expect((await sectionsOf()).map((s) => s.id)).toEqual([secondId, firstId]);

    // Idempotent: the same list again is the same answer, not a drift.
    await patch('/platform/application-sections/reorder', {
      categoryId,
      sectionIds: [secondId, firstId],
    });
    const twice = await sectionsOf();
    expect(twice.map((s) => s.id)).toEqual([secondId, firstId]);
    expect(twice.map((s) => s.sortOrder)).toEqual([0, 10]);
  });

  it('assigns applications to a section, reorders them, and moves one across', async () => {
    const [target, other] = await sectionsOf();
    const targetId = target?.id ?? '';
    const otherId = other?.id ?? '';

    // Three rows into one bucket, in a deliberate order.
    const assigned = await patch('/platform/applications/reorder', {
      categoryId,
      sectionId: targetId,
      applicationIds: [appIds[2], appIds[0], appIds[1]],
    });
    expect(assigned.status).toBe(200);
    let rows = await appsOf();
    expect(rows.filter((r) => r.sectionId === targetId).map((r) => r.id)).toEqual([
      appIds[2],
      appIds[0],
      appIds[1],
    ]);

    // Running the identical reorder twice must not renumber or reshuffle anything.
    await patch('/platform/applications/reorder', {
      categoryId,
      sectionId: targetId,
      applicationIds: [appIds[2], appIds[0], appIds[1]],
    });
    rows = await appsOf();
    expect(rows.filter((r) => r.sectionId === targetId).map((r) => r.sortOrder)).toEqual([
      0, 10, 20,
    ]);

    // Move one row into the sibling section: it leaves the first bucket and joins the second.
    await patch('/platform/applications/reorder', {
      categoryId,
      sectionId: otherId,
      applicationIds: [appIds[0]],
    });
    rows = await appsOf();
    expect(rows.find((r) => r.id === appIds[0])?.sectionId).toBe(otherId);
    expect(rows.filter((r) => r.sectionId === targetId).map((r) => r.id)).toEqual([
      appIds[2],
      appIds[1],
    ]);

    // And back OUT of every section — unsectioned is a real destination, not an error state.
    await patch('/platform/applications/reorder', {
      categoryId,
      sectionId: null,
      applicationIds: [appIds[0]],
    });
    rows = await appsOf();
    expect(rows.find((r) => r.id === appIds[0])?.sectionId).toBeNull();
  });

  it('refuses to delete a section that still holds applications', async () => {
    const occupied = (await appsOf()).find((row) => row.sectionId !== null);
    const holdingId = occupied?.sectionId ?? '';
    expect(holdingId, 'the previous test should have left a section holding rows').not.toBe('');
    const blocked = await request(app)
      .delete(`/api/v1/platform/application-sections/${holdingId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(blocked.status).toBe(422);
    expect((blocked.body as { error: { code: string } }).error.code).toBe(
      'APPLICATION_SECTION_IN_USE',
    );

    // Emptied first, it deletes — and its applications are still there, just ungrouped.
    await patch('/platform/applications/reorder', {
      categoryId,
      sectionId: null,
      applicationIds: appIds,
    });
    const removed = await request(app)
      .delete(`/api/v1/platform/application-sections/${holdingId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(removed.status).toBe(204);
    const rows = await appsOf();
    expect(rows).toHaveLength(3);
    expect(rows.every((r) => r.sectionId === null)).toBe(true);
  });

  it('groups my navigation without granting or withholding a single row', async () => {
    // Baseline: what the sidebar shows before anything is grouped.
    const before = await get('/platform/me/applications');
    expect(before.status).toBe(200);
    const routesOf = (body: unknown): string[] =>
      (
        body as {
          data: {
            applications: { route: string }[];
            sections: { applications: { route: string }[] }[];
          }[];
        }
      ).data
        .flatMap((c) => [...c.applications, ...c.sections.flatMap((s) => s.applications)])
        .map((a) => a.route)
        .sort();
    const baseline = routesOf(before.body);
    expect(baseline).toContain('/sections-test/one');

    // Group two of them.
    const section = await post('/platform/application-sections', {
      name: { ar: 'مجموعة', en: 'Grouped' },
      categoryId,
    });
    const sectionId = (section.body as { data: { id: string } }).data.id;
    await patch('/platform/applications/reorder', {
      categoryId,
      sectionId,
      applicationIds: [appIds[0], appIds[1]],
    });

    const after = await get('/platform/me/applications');
    // EXACTLY the same set of pages — grouping moved rows, it did not add or remove one.
    expect(routesOf(after.body)).toEqual(baseline);

    const category = (
      after.body as {
        data: {
          id: string;
          applications: { route: string }[];
          sections: {
            id: string;
            name: { ar: string; en: string };
            applications: { route: string }[];
          }[];
        }[];
      }
    ).data.find((c) => c.id === categoryId);
    expect(category?.sections).toHaveLength(1);
    expect(category?.sections[0]?.name).toEqual({ ar: 'مجموعة', en: 'Grouped' });
    expect(category?.sections[0]?.applications.map((a) => a.route)).toEqual([
      '/sections-test/one',
      '/sections-test/two',
    ]);
    // The ungrouped one is still directly under the module — it did not disappear.
    expect(category?.applications.map((a) => a.route)).toEqual(['/sections-test/three']);
  });
});

describe('refresh rotation with reuse detection (ADR-006)', () => {
  const signIn = async () => {
    const login = await doLogin('admin@ecms.local', PASSWORD);
    const session = await SessionModel.findOne({ revokedAt: null }).sort({ createdAt: -1 }).exec();
    const signOut = () =>
      request(app)
        .post('/api/v1/auth/logout')
        .set('Authorization', `Bearer ${login.body.data?.accessToken ?? ''}`)
        .expect(204);
    return {
      cookie: (login.cookie ?? '').split(';')[0] ?? '',
      sessionId: String(session?._id),
      signOut,
    };
  };
  const sessionOf = (sessionId: string) => SessionModel.findById(sessionId).lean().exec();

  /** A renewal, and the cookie the browser holds after it. */
  const renew = async (cookie: string, body: { presence?: boolean } = {}) => {
    const res = await request(app).post('/api/v1/auth/refresh').set('Cookie', cookie).send(body);
    const issued = [res.headers['set-cookie']]
      .flat()
      .find((c) => typeof c === 'string' && c.startsWith('ecms_refresh='));
    const { error } = res.body as { error?: { code: string } };
    return { status: res.status, code: error?.code, cookie: (issued ?? '').split(';')[0] ?? '' };
  };

  /** Lets the session's token be exchanged again, as a minute later (`MIN_TOKEN_AGE_MS`). */
  const aMinuteLater = (sessionId: string) =>
    SessionModel.updateOne(
      { _id: sessionId },
      { $set: { rotatedAt: new Date(Date.now() - 61_000) } },
    ).exec();

  /** One exchange, a minute after the last. */
  const exchange = async (sessionId: string, cookie: string): Promise<string> => {
    await aMinuteLater(sessionId);
    const renewed = await renew(cookie);
    expect(renewed.status).toBe(200);
    expect(renewed.cookie).not.toBe(cookie);
    return renewed.cookie;
  };

  /** Runs `act` inside the next renewal, after it has read the session and before it writes it. */
  const betweenReadAndWrite = (act: () => Promise<unknown>) => {
    const getById = userService.getById.bind(userService);
    vi.spyOn(userService, 'getById').mockImplementationOnce(async (id) => {
      await act();
      return getById(id);
    });
  };
  afterEach(() => vi.restoreAllMocks());

  const reports = () => AuditLogModel.countDocuments({ action: 'refreshReuse' }).exec();

  const REFUSED = { status: 401, code: 'AUTH_SESSION_REVOKED' };

  it('rotates the refresh token, and closes the session when an older one is back', async () => {
    const { cookie: first, sessionId } = await signIn();
    const second = await exchange(sessionId, first);
    const third = await exchange(sessionId, second);

    // The first was given up two exchanges ago: a copy is in use.
    expect(await renew(first)).toMatchObject(REFUSED);
    expect((await sessionOf(sessionId))?.revokedReason).toBe('refresh-reuse');
    // The newest token is dead too.
    expect(await renew(third)).toMatchObject(REFUSED);
  });

  it('takes a browser back that lost the answer: closed, reloaded or killed before it was kept', async () => {
    const { cookie: kept, sessionId } = await signIn();
    // Three visits in a row whose new cookie never reached the disk.
    await exchange(sessionId, kept);
    expect((await renew(kept)).status).toBe(200);
    const last = await renew(kept);
    expect(last.status).toBe(200);
    // And the one it did keep carries on.
    await exchange(sessionId, last.cookie);
    expect((await sessionOf(sessionId))?.revokedAt).toBeNull();
  });

  it('closes the session when a copy and its owner both go on renewing, whoever came first', async () => {
    // The thief renews with a copy of the current token; the owner, with the same one, after. Both
    // are let in: the thief's next renewal is the one that is refused.
    const byThief = await signIn();
    const thief = await exchange(byThief.sessionId, byThief.cookie);
    const owner = await renew(byThief.cookie);
    expect(owner.status).toBe(200);
    expect(await renew(thief)).toMatchObject(REFUSED);
    expect(await renew(owner.cookie)).toMatchObject(REFUSED);

    // The owner renews first; the thief comes with the copy, and the owner's next one is refused.
    const byOwner = await signIn();
    const owned = await exchange(byOwner.sessionId, byOwner.cookie);
    expect((await renew(byOwner.cookie)).status).toBe(200);
    expect(await renew(owned)).toMatchObject(REFUSED);
    expect((await sessionOf(byOwner.sessionId))?.revokedReason).toBe('refresh-reuse');
  });

  it('keeps a token for its first minute: page loads in a row cannot leave the disk two behind', async () => {
    const { cookie, sessionId } = await signIn();
    const second = await exchange(sessionId, cookie);
    for (let load = 0; load < 3; load += 1) {
      expect(await renew(second)).toMatchObject({ status: 200, cookie: second });
    }
    // The app is killed with only the first cookie on disk.
    expect((await renew(cookie)).status).toBe(200);
  });

  it('a copy of the previous token cannot push the token of its owner off the list', async () => {
    const { cookie: copy, sessionId } = await signIn();
    const owned = await exchange(sessionId, copy);
    const before = await reports();
    // As many as the list holds: the owner's token would be unknown, and nobody told.
    const statuses: number[] = [];
    for (let i = 0; i < 20; i += 1) statuses.push((await renew(copy)).status);
    expect(await renew(owned)).toMatchObject(REFUSED);
    // Ten are answered, as a phone's would be. The next one closes the session.
    expect(statuses).toEqual([...Array<number>(10).fill(200), ...Array<number>(10).fill(401)]);
    expect((await sessionOf(sessionId))?.revokedReason).toBe('refresh-reuse');
    expect((await reports()) - before).toBe(1);
  });

  it('a token that is kept still moves the end of the session', async () => {
    const { cookie, sessionId } = await signIn();
    const soon = new Date(Date.now() + 60_000);
    await SessionModel.updateOne({ _id: sessionId }, { $set: { expiresAt: soon } }).exec();
    expect(await renew(cookie)).toMatchObject({ status: 200, cookie });
    const expiresAt = (await sessionOf(sessionId))?.expiresAt.getTime() ?? 0;
    expect(expiresAt).toBeGreaterThan(soon.getTime() + 86_400_000);
  });

  it('answers every one of many tabs that renew at once, with tokens that are all still good', async () => {
    const { cookie, sessionId } = await signIn();
    await aMinuteLater(sessionId);
    const all = await Promise.all(Array.from({ length: 13 }, () => renew(cookie)));
    expect(all.map(({ status }) => status)).toEqual(Array<number>(13).fill(200));
    const session = await sessionOf(sessionId);
    expect(session?.revokedAt).toBeNull();
    // One exchanged the token. Whichever answer comes last to the browser, it holds one that is good.
    expect(session?.usedTokenHashes).toHaveLength(1);
    const good = [session?.currentTokenHash, session?.usedTokenHashes.at(-1)];
    for (const given of all) {
      const token = given.cookie.slice('ecms_refresh='.length);
      expect(good).toContain(createHash('sha256').update(token).digest('hex'));
    }
  });

  it('a reloaded page is not signed out by the renewal of the page before it, answered late', async () => {
    const { cookie, sessionId } = await signIn();
    await aMinuteLater(sessionId);
    // The new page renews while the old one's renewal waits on the database. Nobody reads the late
    // answer: the browser holds the cookie the new page was given.
    let held = '';
    betweenReadAndWrite(async () => {
      held = (await renew(cookie)).cookie;
    });
    expect((await renew(cookie)).status).toBe(200);
    expect(held).not.toBe(cookie);
    await exchange(sessionId, held);
    expect((await sessionOf(sessionId))?.revokedAt).toBeNull();
  });

  it('a poll that lost to another renewal is still not a person', async () => {
    const { cookie, sessionId } = await signIn();
    await aMinuteLater(sessionId);
    const lastUsedAt = new Date(Date.now() - 5 * 60_000);
    await SessionModel.updateOne({ _id: sessionId }, { $set: { lastUsedAt } }).exec();
    betweenReadAndWrite(() => renew(cookie, { presence: false }));
    // Answered with the token it sent: it was the second to come.
    expect(await renew(cookie, { presence: false })).toMatchObject({ status: 200, cookie });
    const session = await sessionOf(sessionId);
    expect(session?.lastUsedAt).toEqual(lastUsedAt);
  });

  it('a session closed while its renewal is on the way stays closed', async () => {
    const { cookie, sessionId } = await signIn();
    betweenReadAndWrite(() =>
      SessionModel.updateOne(
        { _id: sessionId },
        { $set: { revokedAt: new Date(), revokedReason: 'logout' } },
      ).exec(),
    );
    expect(await renew(cookie)).toMatchObject(REFUSED);
    expect((await sessionOf(sessionId))?.revokedReason).toBe('logout');
  });

  it('a session that was open before the date was kept renews as before', async () => {
    const { cookie, sessionId } = await signIn();
    await SessionModel.updateOne({ _id: sessionId }, { $unset: { rotatedAt: 1 } }).exec();
    const renewed = await renew(cookie);
    expect(renewed.status).toBe(200);
    expect(renewed.cookie).not.toBe(cookie);
    expect((await sessionOf(sessionId))?.rotatedAt).toBeInstanceOf(Date);
  });

  it('reports a stolen cookie once, however often it is sent again', async () => {
    const { cookie: first, sessionId } = await signIn();
    await exchange(sessionId, await exchange(sessionId, first));

    const before = await reports();
    // All at once, then one after another.
    const atOnce = await Promise.all(Array.from({ length: 8 }, () => renew(first)));
    for (const replay of atOnce) expect(replay).toMatchObject(REFUSED);
    for (let i = 0; i < 8; i += 1) expect(await renew(first)).toMatchObject(REFUSED);
    expect((await reports()) - before).toBe(1);
  });

  it('a stolen cookie is still reported when Redis fails while the session is being closed', async () => {
    const { cookie: first, sessionId } = await signIn();
    await exchange(sessionId, await exchange(sessionId, first));

    const before = await reports();
    vi.spyOn(getCache(), 'set').mockRejectedValueOnce(new Error('redis is away'));
    expect((await renew(first)).status).toBe(500);
    // The next replay finds the session still open, and closes it.
    expect(await renew(first)).toMatchObject(REFUSED);
    expect((await reports()) - before).toBe(1);
    expect((await sessionOf(sessionId))?.revokedReason).toBe('refresh-reuse');
    expect(await getCache().get(`denylist:${sessionId}`)).not.toBeNull();
  });

  it('a thief who signs out when done is still reported, once, and the reason it closed stays', async () => {
    const { cookie: first, sessionId, signOut } = await signIn();
    await exchange(sessionId, await exchange(sessionId, first));
    await signOut();

    const before = await reports();
    for (let i = 0; i < 3; i += 1) expect(await renew(first)).toMatchObject(REFUSED);
    expect((await reports()) - before).toBe(1);
    expect((await sessionOf(sessionId))?.revokedReason).toBe('logout');
  });

  it('the last cookies of a closed session, left in a browser, are refused without a report', async () => {
    const { cookie: first, sessionId, signOut } = await signIn();
    const second = await exchange(sessionId, first);
    await signOut();

    const before = await reports();
    for (const cookie of [first, second]) expect(await renew(cookie)).toMatchObject(REFUSED);
    expect(await reports()).toBe(before);
  });
});

/**
 * A screen nobody is looking at stops being a signed-in screen (`auth.session.idleMinutes`, a
 * setting on the settings page: 30 minutes unless changed there).
 *
 * The clock the rule reads is `sessions.lastUsedAt`, which the browser keeps fresh by renewing
 * while somebody is there. These tests move that timestamp rather than waiting half an hour, which
 * is the only honest way to test a deadline — the alternative is a sleep that makes the suite
 * slower than the feature.
 */
describe('a session nobody has touched is closed', () => {
  // Nothing in this block stores a value, so the code default is the window (the block that
  // changes it, below, puts it back).
  const WINDOW_MINUTES = SESSION_IDLE_MINUTES.default;

  const idleCookieFor = async (): Promise<{ cookie: string; sessionId: string }> => {
    const login = await doLogin('admin@ecms.local', PASSWORD);
    const cookie = (login.cookie ?? '').split(';')[0] ?? '';
    const session = await SessionModel.findOne({ revokedAt: null }).sort({ createdAt: -1 }).exec();
    return { cookie, sessionId: String(session?._id ?? '') };
  };

  it('tells the browser the window, so both count to the same number', async () => {
    const login = await doLogin('admin@ecms.local', PASSWORD);
    const cookie = (login.cookie ?? '').split(';')[0] ?? '';
    const refreshed = await request(app).post('/api/v1/auth/refresh').set('Cookie', cookie);
    expect(refreshed.status).toBe(200);
    expect((refreshed.body as { data: { idleMinutes: number } }).data.idleMinutes).toBe(
      WINDOW_MINUTES,
    );
    // And at the way in, so a fresh tab is counting before its first renewal.
    expect((login.body as { data: { idleMinutes?: number } }).data.idleMinutes).toBe(
      WINDOW_MINUTES,
    );
  });

  it('refuses to renew one that has sat past the window, and REVOKES it', async () => {
    const { cookie, sessionId } = await idleCookieFor();
    const pastTheWindow = new Date(Date.now() - (WINDOW_MINUTES + 1) * 60_000);
    await SessionModel.updateOne({ _id: sessionId }, { $set: { lastUsedAt: pastTheWindow } });

    const refused = await request(app).post('/api/v1/auth/refresh').set('Cookie', cookie);
    expect(refused.status).toBe(401);
    expect((refused.body as { error: { code: string } }).error.code).toBe('AUTH_SESSION_IDLE');

    // A refusal alone would leave the cookie usable a second later, which is the whole hole.
    const session = await SessionModel.findById(sessionId).exec();
    expect(session?.revokedAt).not.toBeNull();
    expect(session?.revokedReason).toBe('idle-timeout');

    // And the same cookie stays dead on a second attempt.
    const again = await request(app).post('/api/v1/auth/refresh').set('Cookie', cookie);
    expect(again.status).toBe(401);
  });

  it('renews one that was touched inside the window, however old the SESSION is', async () => {
    // The rule is about the last sign of life, not about how long ago somebody signed in: a
    // person working all day must never be cut off by their own morning login.
    const { cookie, sessionId } = await idleCookieFor();
    await SessionModel.updateOne(
      { _id: sessionId },
      {
        $set: {
          createdAt: new Date(Date.now() - 6 * 60 * 60_000),
          lastUsedAt: new Date(Date.now() - 60_000),
        },
      },
    );
    const renewed = await request(app).post('/api/v1/auth/refresh').set('Cookie', cookie);
    expect(renewed.status).toBe(200);
  });

  it('sits exactly on the boundary without closing', async () => {
    // `>` and not `>=`: a browser that renews the instant the window elapses must be served, or
    // the cadence would have to be tuned against an off-by-one.
    const { cookie, sessionId } = await idleCookieFor();
    await SessionModel.updateOne(
      { _id: sessionId },
      { $set: { lastUsedAt: new Date(Date.now() - WINDOW_MINUTES * 60_000 + 2_000) } },
    );
    const renewed = await request(app).post('/api/v1/auth/refresh').set('Cookie', cookie);
    expect(renewed.status).toBe(200);
  });
});

/**
 * The window is set on the settings page («الدخول وكلمات المرور»), not in the deployment.
 *
 * «فين أقدر أتحكم فى المدة اللى بعدها بيحصل تسجيل خروج … ضيفها في صفحة الإعدادات وخليها 30
 * دقيقة». What has to hold: the page's write is the number the next renewal enforces AND the
 * number it tells the browser; it is audited like any setting; and the page cannot store a window
 * that would close a working session (below ten minutes) or switch the control off.
 */
describe('the inactivity window is a setting', () => {
  const setWindow = async (token: string, value: unknown): Promise<request.Response> =>
    request(app)
      .patch('/api/v1/platform/settings/values')
      .set('Authorization', `Bearer ${token}`)
      .send({ key: SettingKeys.SessionIdleMinutes, scope: 'organization', value });

  const signIn = async (): Promise<{
    token: string;
    cookie: string;
    sessionId: string;
    idleMinutes: number | undefined;
  }> => {
    const login = await doLogin('admin@ecms.local', PASSWORD);
    const cookie = (login.cookie ?? '').split(';')[0] ?? '';
    const session = await SessionModel.findOne({ revokedAt: null }).sort({ createdAt: -1 }).exec();
    return {
      token: login.body.data?.accessToken ?? '',
      cookie,
      sessionId: String(session?._id ?? ''),
      idleMinutes: (login.body as { data?: { idleMinutes?: number } }).data?.idleMinutes,
    };
  };

  const renew = (cookie: string, body?: unknown): Promise<request.Response> => {
    const call = request(app).post('/api/v1/auth/refresh').set('Cookie', cookie);
    return body === undefined ? call : call.send(body as object);
  };

  /** The cookie the last renewal set, for the next renewal of the same session. */
  const cookieOf = (res: request.Response): string => {
    const set = res.headers['set-cookie'] as unknown as string[] | string | undefined;
    const first = Array.isArray(set) ? set[0] : set;
    return (first ?? '').split(';')[0] ?? '';
  };

  const lastUsedAtOf = async (sessionId: string): Promise<number> =>
    (await SessionModel.findById(sessionId).lean<{ lastUsedAt: Date }>().exec())?.lastUsedAt.getTime() ??
    Number.NaN;

  const ageSession = async (sessionId: string, minutes: number): Promise<void> => {
    await SessionModel.updateOne(
      { _id: sessionId },
      { $set: { lastUsedAt: new Date(Date.now() - minutes * 60_000) } },
    );
  };

  afterEach(async () => {
    // Back to the code default, so no other test inherits a changed window.
    await SettingValueModel.deleteMany({ key: SettingKeys.SessionIdleMinutes });
    await getCache().delByPrefix(`settings:${SettingKeys.SessionIdleMinutes}:`);
  });

  it('is listed with its 30-minute default for the settings page', async () => {
    const { token } = await signIn();
    const res = await request(app)
      .get('/api/v1/platform/settings/definitions')
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    const definition = (res.body as { data: { key: string; defaultValue: unknown }[] }).data.find(
      (d) => d.key === SettingKeys.SessionIdleMinutes,
    );
    expect(definition?.defaultValue).toBe(30);
  });

  it('a value saved on the page is told at sign-in and enforced from then on', async () => {
    const { token } = await signIn();
    expect((await setWindow(token, 15)).status).toBe(204);

    // A session opened after the save is told 15 at the way in, so a fresh tab counts to 15
    // before its first renewal — and is judged by it: twenty minutes is past it.
    const told = await signIn();
    expect(told.idleMinutes).toBe(15);
    await ageSession(told.sessionId, 20);
    const refused = await renew(told.cookie);
    expect(refused.status).toBe(401);
    expect((refused.body as { error: { code: string } }).error.code).toBe('AUTH_SESSION_IDLE');

    // Inside the window it renews, and is told the same number.
    const fresh = await signIn();
    await ageSession(fresh.sessionId, 14);
    const renewed = await renew(fresh.cookie);
    expect(renewed.status).toBe(200);
    expect((renewed.body as { data: { idleMinutes: number } }).data.idleMinutes).toBe(15);
  });

  it('a longer window saved on the page keeps open a session the default would close', async () => {
    const { token, cookie, sessionId } = await signIn();
    expect((await setWindow(token, 120)).status).toBe(204);
    await ageSession(sessionId, 90);
    const renewed = await request(app).post('/api/v1/auth/refresh').set('Cookie', cookie);
    expect(renewed.status).toBe(200);
    expect((renewed.body as { data: { idleMinutes: number } }).data.idleMinutes).toBe(120);
  });

  it('records the change in the audit log, old and new', async () => {
    const { token } = await signIn();
    expect((await setWindow(token, 45)).status).toBe(204);
    const row = await AuditLogModel.findOne({
      action: 'settingChanged',
      'entityRef.entityId': SettingKeys.SessionIdleMinutes,
    })
      .sort({ _id: -1 })
      .lean<{ changes: { field: string; old: unknown; new: unknown }[] }>()
      .exec();
    // The first save of this block: no stored value before it (afterEach removes it).
    expect(row?.changes[0]).toMatchObject({ field: 'organization', old: null, new: 45 });
  });

  it('a lowered window waits for the screen to be told it: the renewal is judged by the longer', async () => {
    // The screen was told 30 at sign-in and is counting down to 30. Fifteen minutes in, past the
    // new 10 but inside the 30 it was told, it is still inside ITS window, so its first renewal by
    // a person must be served — and tell it 10. Judged by 10 straight away, the person would come back to a session closed without the
    // one-minute warning and lose what they had typed.
    const { token, cookie, sessionId } = await signIn();
    expect((await setWindow(token, 10)).status).toBe(204);
    await ageSession(sessionId, 15);
    const told = await renew(cookie, { presence: true });
    expect(told.status).toBe(200);
    expect((told.body as { data: { idleMinutes: number } }).data.idleMinutes).toBe(10);

    // From that renewal on, the session is judged by 10.
    await ageSession(sessionId, 11);
    const refused = await renew(cookieOf(told), { presence: true });
    expect(refused.status).toBe(401);
    expect((refused.body as { error: { code: string } }).error.code).toBe('AUTH_SESSION_IDLE');
  });

  it('a request’s renewal never shortens the countdown: a lowered window waits for a person', async () => {
    // A badge poll on an idle screen meets an expired token after the setting has dropped. It is
    // served, but it does not move the clock, so it must not bring the lower number in either:
    // told 10 against a clock fifteen minutes old, the screen would expire on its next tick.
    const { token, cookie, sessionId } = await signIn();
    expect((await setWindow(token, 10)).status).toBe(204);
    await ageSession(sessionId, 15);
    const polled = await renew(cookie, { presence: false });
    expect(polled.status).toBe(200);
    expect((polled.body as { data: { idleMinutes: number } }).data.idleMinutes).toBe(30);

    // The person comes back inside the 30 their screen showed: served, and told 10 from now on.
    await ageSession(sessionId, 16);
    const back = await renew(cookieOf(polled), { presence: true });
    expect(back.status).toBe(200);
    expect((back.body as { data: { idleMinutes: number } }).data.idleMinutes).toBe(10);

    // From that renewal on, 10 is the rule.
    await ageSession(sessionId, 11);
    const refused = await renew(cookieOf(back), { presence: true });
    expect(refused.status).toBe(401);
    expect((refused.body as { error: { code: string } }).error.code).toBe('AUTH_SESSION_IDLE');
  });

  it('a renewal a request asked for does not move the inactivity clock; a person’s does', async () => {
    const { cookie, sessionId } = await signIn();
    await ageSession(sessionId, 20);
    const aged = await lastUsedAtOf(sessionId);

    // A badge poll met an expired token: the token rotates, the clock stays where the person left it.
    const polled = await renew(cookie, { presence: false });
    expect(polled.status).toBe(200);
    expect(await lastUsedAtOf(sessionId)).toBe(aged);

    // A person renews: the clock moves.
    const person = await renew(cookieOf(polled), { presence: true });
    expect(person.status).toBe(200);
    expect(await lastUsedAtOf(sessionId)).toBeGreaterThan(aged + 19 * 60_000);
  });

  it('a renewal with no body counts as a person, as every browser sent before the field', async () => {
    const { cookie, sessionId } = await signIn();
    await ageSession(sessionId, 20);
    const aged = await lastUsedAtOf(sessionId);
    const renewed = await renew(cookie);
    expect(renewed.status).toBe(200);
    expect(await lastUsedAtOf(sessionId)).toBeGreaterThan(aged + 19 * 60_000);
  });

  it('polls cannot keep an abandoned screen open: past the window, a request’s renewal is refused too', async () => {
    const { cookie, sessionId } = await signIn();
    await ageSession(sessionId, 20);
    const polled = await renew(cookie, { presence: false });
    expect(polled.status).toBe(200);
    // Nobody came back; the poll's renewal did not reset the clock, so it runs out on time.
    await ageSession(sessionId, SESSION_IDLE_MINUTES.default + 1);
    const refused = await renew(cookieOf(polled), { presence: false });
    expect(refused.status).toBe(401);
    expect((refused.body as { error: { code: string } }).error.code).toBe('AUTH_SESSION_IDLE');
  });

  it('refuses a renewal body it does not understand', async () => {
    const { cookie } = await signIn();
    const res = await renew(cookie, { presence: 'yes' });
    expect(res.status).toBe(400);
  });

  it.each([0, 9, 1441, 12.5, '30'])(
    'refuses %p: no off switch, no window that would close a working session',
    async (value) => {
      const { token } = await signIn();
      const res = await setWindow(token, value);
      expect(res.status).toBe(422);
      expect((res.body as { error: { code: string } }).error.code).toBe('SETTING_INVALID_VALUE');
    },
  );
});

describe('account lockout (settings-driven policy)', () => {
  it('locks the account after repeated failures', async () => {
    // Fresh victim account so other tests keep their sessions.
    const { user } = await userService.create(
      {
        email: 'victim@ecms.local',
        firstName: { ar: 'ض', en: 'V' },
        lastName: { ar: 'ض', en: 'V' },
        locale: 'en',
        organization: { branchId: null, departmentId: null, sectionId: null, jobTitleId: null },
      },
      adminId,
    );
    await userService.setPassword(String(user._id), PASSWORD, 'passwordReset');
    await userService.forceActivate(String(user._id));

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const failed = await doLogin('victim@ecms.local', 'Wrong#Pass1x');
      expect(failed.status).toBe(401);
      await getCache().delByPrefix('rl:');
    }
    const locked = await doLogin('victim@ecms.local', PASSWORD);
    expect(locked.status).toBe(401);
    expect(locked.body.error?.code).toBe('AUTH_ACCOUNT_LOCKED');
  });
});

describe('TOTP 2FA enforced for privileged accounts (Review R13)', () => {
  it('forces enrollment at login, completes it, then requires the code on the next login', async () => {
    await setTotpEnforcement(true);

    // 1. Privileged login → enrollment challenge (no tokens yet).
    const first = await doLogin('admin@ecms.local', PASSWORD);
    expect(first.status).toBe(200);
    expect(first.body.data?.totpRequired).toBe(true);
    expect(first.body.data?.enrollmentRequired).toBe(true);
    expect(first.cookie).toBeNull();
    const enrollToken = first.body.data?.challengeToken ?? '';

    // 2. Fetch the secret via the enrollment challenge.
    const enrollment = await request(app)
      .post('/api/v1/auth/totp/enroll-challenge')
      .send({ challengeToken: enrollToken });
    expect(enrollment.status).toBe(200);
    const secret = (enrollment.body as { data: { secret: string } }).data.secret;

    // 3. Verify with a live code → login completes, backup codes issued once.
    const verify = await request(app)
      .post('/api/v1/auth/totp/challenge')
      .send({ challengeToken: enrollToken, code: await freshCode(secret) });
    expect(verify.status).toBe(200);
    const verifyData = (
      verify.body as {
        data: { totpRequired: boolean; accessToken: string; backupCodes: string[] };
      }
    ).data;
    expect(verifyData.totpRequired).toBe(false);
    expect(verifyData.backupCodes).toHaveLength(10);

    // 4. Next login: enrolled → code required (no enrollment).
    const second = await doLogin('admin@ecms.local', PASSWORD);
    expect(second.body.data?.totpRequired).toBe(true);
    expect(second.body.data?.enrollmentRequired).toBe(false);
    const challenge = second.body.data?.challengeToken ?? '';

    const badCode = await request(app)
      .post('/api/v1/auth/totp/challenge')
      .send({ challengeToken: challenge, code: '000000' });
    expect(badCode.status).toBe(401);

    const goodCode = await request(app)
      .post('/api/v1/auth/totp/challenge')
      .send({ challengeToken: challenge, code: await freshCode(secret) });
    expect(goodCode.status).toBe(200);

    // 5. Backup codes are single-use.
    const third = await doLogin('admin@ecms.local', PASSWORD);
    const backupChallenge = third.body.data?.challengeToken ?? '';
    const backupCode = verifyData.backupCodes[0] ?? '';
    const backupOk = await request(app)
      .post('/api/v1/auth/totp/challenge')
      .send({ challengeToken: backupChallenge, code: backupCode });
    expect(backupOk.status).toBe(200);

    const fourth = await doLogin('admin@ecms.local', PASSWORD);
    const reuseChallenge = fourth.body.data?.challengeToken ?? '';
    const backupReuse = await request(app)
      .post('/api/v1/auth/totp/challenge')
      .send({ challengeToken: reuseChallenge, code: backupCode });
    expect(backupReuse.status).toBe(401);

    await setTotpEnforcement(false);
  });
});

describe('rate limiting (API Standards §9)', () => {
  /** A plain active account (no role, no TOTP) that signs in with PASSWORD. */
  const activeUser = async (email: string): Promise<string> => {
    const { user } = await userService.create(
      {
        email,
        firstName: { ar: 'ض', en: 'R' },
        lastName: { ar: 'ض', en: 'L' },
        locale: 'en',
        organization: { branchId: null, departmentId: null, sectionId: null, jobTitleId: null },
      },
      adminId,
    );
    await userService.setPassword(String(user._id), PASSWORD, 'passwordReset');
    await userService.forceActivate(String(user._id));
    return String(user._id);
  };

  /** A sign-in sent as if from `address`, the way Railway's edge states it (X-Real-IP). */
  const loginFrom = (address: string, email: string, password: string) =>
    request(app).post('/api/v1/auth/login').set('X-Real-IP', address).send({ email, password });

  /**
   * Failed sign-ins are counted in fixed slots of the clock, so a test that counts up to the limit
   * must not run across the edge of a slot, where the count starts again. Near an edge, wait it out.
   */
  const clearOfSlotEdge = async (): Promise<void> => {
    const slotMs = FAILED_SIGN_IN_WINDOW_SECONDS * 1000;
    const left = slotMs - (Date.now() % slotMs);
    if (left < 20_000) await new Promise((resolve) => setTimeout(resolve, left + 100));
  };

  const refreshCookieOf = (response: request.Response): string => {
    const issued = [response.headers['set-cookie']]
      .flat()
      .find((c) => typeof c === 'string' && c.startsWith('ecms_refresh='));
    return (issued ?? '').split(';')[0] ?? '';
  };

  it('throttles repeated login attempts on one account', async () => {
    let lastStatus = 200;
    for (let i = 0; i < 12; i += 1) {
      const response = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'nobody@ecms.local', password: 'Wrong#Pass1x' });
      lastStatus = response.status;
    }
    expect(lastStatus).toBe(429);
  });

  it('limits each account on its own, so colleagues behind one office address are not blocked together', async () => {
    // Every request in this suite comes from the same address — an office behind one NAT. Each
    // test starts with empty buckets, so first one account is tried until it is limited.
    for (let i = 0; i < 10; i += 1) {
      await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'tried-too-often@ecms.local', password: 'Wrong#Pass1x' });
    }
    const limited = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'tried-too-often@ecms.local', password: 'Wrong#Pass1x' });
    expect(limited.status).toBe(429);
    // Fifteen different people signing in from the same address are not held back by it.
    const statuses: number[] = [];
    for (let i = 0; i < 15; i += 1) {
      const response = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: `colleague-${String(i)}@ecms.local`, password: 'Wrong#Pass1x' });
      statuses.push(response.status);
    }
    expect(statuses).not.toContain(429);
  });

  it('limits renewal per session: a runaway session is cut off, another session from the same address is not', async () => {
    // No refresh cookie: only the generous per-IP ceiling applies, so the bootstrap renewal that
    // every public page load sends cannot use up anybody's session budget.
    for (let i = 0; i < 70; i += 1) {
      const response = await request(app).post('/api/v1/auth/refresh');
      expect(response.status).not.toBe(429);
    }
    // A real session: every renewal here rotates the cookie (the token is made old enough each
    // time, `MIN_TOKEN_AGE_MS`), and the next request carries the new one, exactly as a browser
    // does. 60 renewals per 5 minutes, then 429.
    const renewerId = await activeUser('renewer@ecms.local');
    const signedIn = await doLogin('renewer@ecms.local', PASSWORD);
    expect(signedIn.status).toBe(200);
    let cookie = (signedIn.cookie ?? '').split(';')[0] ?? '';
    for (let i = 0; i < 60; i += 1) {
      await SessionModel.updateOne(
        { userId: renewerId },
        { $set: { rotatedAt: new Date(Date.now() - 61_000) } },
      ).exec();
      const renewed = await request(app).post('/api/v1/auth/refresh').set('Cookie', cookie);
      expect(renewed.status).toBe(200);
      const next = refreshCookieOf(renewed);
      expect(next).not.toBe(cookie);
      cookie = next;
    }
    const refused = await request(app).post('/api/v1/auth/refresh').set('Cookie', cookie);
    expect(refused.status).toBe(429);
    expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);
    // Refused, not ended: no new cookie, and the session is still there to carry on with.
    expect(refreshCookieOf(refused)).toBe('');
    const session = await SessionModel.findOne({ userId: renewerId }).exec();
    expect(session).not.toBeNull();
    expect(session?.revokedAt ?? null).toBeNull();

    // Another session from the same address renews.
    const otherSignIn = await doLogin('renewer@ecms.local', PASSWORD);
    const other = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', (otherSignIn.cookie ?? '').split(';')[0] ?? '');
    expect(other.status).toBe(200);
  });

  it('limits TOTP codes per ACCOUNT, however many challenge tokens fresh sign-ins hand out', async () => {
    const secret = authenticator.generateSecret();
    const holderId = await activeUser('totp-holder@ecms.local');
    await userService.setTotp(holderId, { enabled: true, secret, backupCodeHashes: [] });
    const wrongCode = authenticator.generate(secret) === '000000' ? '111111' : '000000';

    // Three password sign-ins, three challenge tokens. A token carries its issue time in whole
    // seconds, so the sign-ins are a second apart to make the tokens differ.
    const tokens: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      if (i > 0) await new Promise((resolve) => setTimeout(resolve, 1_100));
      const signIn = await doLogin('totp-holder@ecms.local', PASSWORD);
      expect(signIn.body.data?.totpRequired).toBe(true);
      tokens.push(signIn.body.data?.challengeToken ?? '');
    }
    expect(new Set(tokens).size).toBe(3);

    // Wrong codes spread over the three tokens: ten are checked for the account, then 429.
    const statuses: number[] = [];
    for (let i = 0; i < 12; i += 1) {
      const response = await request(app)
        .post('/api/v1/auth/totp/challenge')
        .send({ challengeToken: tokens[i % 3], code: wrongCode });
      statuses.push(response.status);
    }
    expect(statuses).toEqual([...Array<number>(10).fill(401), 429, 429]);

    // A colleague's account, from the same address, is unaffected...
    const colleagueSecret = authenticator.generateSecret();
    const colleagueId = await activeUser('totp-colleague@ecms.local');
    await userService.setTotp(colleagueId, {
      enabled: true,
      secret: colleagueSecret,
      backupCodeHashes: [],
    });
    // ...even by a token forged in the colleague's name. It is not signed by this server, so it
    // spends a bucket of its own and none of the colleague's guesses.
    const forged = jwt.sign({ sub: colleagueId, typ: 'totp-challenge' }, 'not-this-servers-secret');
    // Nor by a plain string spelled like an account's bucket key: a token that does not verify is
    // hashed under its own prefix, so no string sent as a token can reach an account's bucket.
    for (const challengeToken of [forged, `account:${colleagueId}`, `totp:${colleagueId}`]) {
      for (let i = 0; i < 11; i += 1) {
        await request(app)
          .post('/api/v1/auth/totp/challenge')
          .send({ challengeToken, code: '000000' });
      }
    }
    const colleagueSignIn = await doLogin('totp-colleague@ecms.local', PASSWORD);
    const colleagueCode = await request(app)
      .post('/api/v1/auth/totp/challenge')
      .send({
        challengeToken: colleagueSignIn.body.data?.challengeToken ?? '',
        code: await freshCode(colleagueSecret),
      });
    expect(colleagueCode.status).toBe(200);
  });

  it('limits starting a TOTP enrolment per ACCOUNT too, not per enrolment token', async () => {
    const enrolleeId = await activeUser('totp-enrollee@ecms.local');
    await userService.setTotpRequired(enrolleeId, true);
    const tokens: string[] = [];
    for (let i = 0; i < 2; i += 1) {
      if (i > 0) await new Promise((resolve) => setTimeout(resolve, 1_100));
      const signIn = await doLogin('totp-enrollee@ecms.local', PASSWORD);
      expect(signIn.body.data?.enrollmentRequired).toBe(true);
      tokens.push(signIn.body.data?.challengeToken ?? '');
    }
    expect(new Set(tokens).size).toBe(2);
    const statuses: number[] = [];
    for (let i = 0; i < 11; i += 1) {
      const response = await request(app)
        .post('/api/v1/auth/totp/enroll-challenge')
        .send({ challengeToken: tokens[i % 2] });
      statuses.push(response.status);
    }
    expect(statuses.slice(0, 10).every((status) => status !== 429)).toBe(true);
    expect(statuses[10]).toBe(429);
  });

  it('refuses every sign-in from an address once it has used up its failed sign-ins, even with the right password', async () => {
    await clearOfSlotEdge();
    await activeUser('office-worker@ecms.local');
    const limit = env.AUTH_FAILED_LOGIN_LIMIT_PER_IP;
    for (let i = 0; i < limit; i += 1) {
      // A different identifier each time, so no per-account limit is what refuses them.
      const guess = await loginFrom('203.0.113.40', `guess-${String(i)}@ecms.local`, PASSWORD);
      expect(guess.status).toBe(401);
    }
    const right = await loginFrom('203.0.113.40', 'office-worker@ecms.local', PASSWORD);
    expect(right.status).toBe(429);
    expect(Number(right.headers['retry-after'])).toBeGreaterThan(0);

    // Another address is unaffected.
    const elsewhere = await loginFrom('203.0.113.41', 'office-worker@ecms.local', PASSWORD);
    expect(elsewhere.status).toBe(200);
  });

  it('counts only refused credentials: successful sign-ins and a locked account do not count', async () => {
    await clearOfSlotEdge();
    await activeUser('signs-in-fine@ecms.local');
    const lockedId = await activeUser('locked-colleague@ecms.local');
    await userService.recordFailedLogin(lockedId, 1, 15);
    const limit = env.AUTH_FAILED_LOGIN_LIMIT_PER_IP;
    for (let i = 0; i < limit - 1; i += 1) {
      const guess = await loginFrom('203.0.113.42', `typo-${String(i)}@ecms.local`, PASSWORD);
      expect(guess.status).toBe(401);
    }
    for (let i = 0; i < 5; i += 1) {
      const fine = await loginFrom('203.0.113.42', 'signs-in-fine@ecms.local', PASSWORD);
      expect(fine.status).toBe(200);
      const locked = await loginFrom('203.0.113.42', 'locked-colleague@ecms.local', PASSWORD);
      expect(locked.body.error?.code).toBe('AUTH_ACCOUNT_LOCKED');
    }
    // The last failure the address has left is still answered...
    const last = await loginFrom('203.0.113.42', 'one-more-typo@ecms.local', PASSWORD);
    expect(last.status).toBe(401);
    // ...and only then is the address refused.
    const after = await loginFrom('203.0.113.42', 'signs-in-fine@ecms.local', PASSWORD);
    expect(after.status).toBe(429);
  });

  it('counts wrong passwords on real accounts too, so spraying passwords is limited per address', async () => {
    await clearOfSlotEdge();
    const limit = env.AUTH_FAILED_LOGIN_LIMIT_PER_IP;
    // Three wrong passwords per account at most, well under the lockout, so every answer is a
    // plain refusal of the credentials and none of them is a lockout.
    const perAccount = 3;
    const accounts: string[] = [];
    for (let i = 0; i < Math.ceil(limit / perAccount); i += 1) {
      const email = `sprayed-${String(i)}@ecms.local`;
      await activeUser(email);
      accounts.push(email);
    }
    for (let i = 0; i < limit; i += 1) {
      const guess = await loginFrom(
        '203.0.113.70',
        accounts[i % accounts.length] ?? '',
        'Wrong#Pass1x',
      );
      expect(guess.status).toBe(401);
      expect((guess.body as { error?: { code?: string } }).error?.code).toBe(
        'AUTH_INVALID_CREDENTIALS',
      );
    }
    const right = await loginFrom('203.0.113.70', accounts[0] ?? '', PASSWORD);
    expect(right.status).toBe(429);
    // The account itself is fine: from another address its owner signs in.
    const owner = await loginFrom('203.0.113.71', accounts[0] ?? '', PASSWORD);
    expect(owner.status).toBe(200);
  });

  it('counts the address the edge saw (X-Real-IP), not the X-Forwarded-For the caller writes', async () => {
    await clearOfSlotEdge();
    // A caller that writes a fresh X-Forwarded-For on every request still comes from one address.
    let lastStatus = 200;
    for (let i = 0; i <= env.AUTH_FAILED_LOGIN_LIMIT_PER_IP; i += 1) {
      const response = await request(app)
        .post('/api/v1/auth/login')
        .set('X-Real-IP', '203.0.113.60')
        .set('X-Forwarded-For', `198.51.100.${String(i + 1)}`)
        .send({ email: `rotating-${String(i)}@ecms.local`, password: 'Wrong#Pass1x' });
      lastStatus = response.status;
    }
    expect(lastStatus).toBe(429);
  });

  it('still has a ceiling per address that counts every sign-in request, not only failed ones', async () => {
    // Failed sign-ins have their own, lower limit, so these requests never reach a password check
    // (no password: refused by validation). The ceiling counts them all the same.
    let lastStatus = 200;
    for (let i = 0; i < env.AUTH_RATE_LIMIT_PER_IP + 1; i += 1) {
      const response = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: `spray-${String(i)}@ecms.local` });
      lastStatus = response.status;
    }
    expect(lastStatus).toBe(429);
  });
});
