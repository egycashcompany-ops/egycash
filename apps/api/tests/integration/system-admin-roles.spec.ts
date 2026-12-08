// SA-3 integration suite: roles, the permission registry and role assignments — over real HTTP with
// real RBAC.
//
// The rules this file exists to hold down are all of one kind: **the authorization system is the one
// thing an administration screen must not be able to talk its way past.** Before SA-3, `role.create`
// was effectively `*` — an administrator could mint a role carrying every key in the registry and
// assign it to themselves — and nothing in the code said otherwise.
//
// Every security test here asserts the REASON, not merely the status. A 422 that arrives because
// some unrelated guard fired first proves nothing about the guard under test, and that failure mode
// is invisible when only the status code is checked. So each one pins the message or the error code
// the intended guard produces, and several first prove the same request succeeds once the one thing
// being tested is changed.
//
// Error mapping: 400 = the body could not be READ, 403 = the grant is missing, 404 = out of scope or
// absent, 409 = a conflict with stored state, 422 = a rule about state refused it.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import {
  ErrorCodes,
  PERMISSION_NAME_AR,
  PERMISSION_NAME_EN,
  SettingKeys,
  platformPermissions,
  type PermissionCatalogDto,
  type PermissionDef,
  type RoleAssignmentDto,
  type RoleDto,
  type UserDto,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { getRegisteredModules } from '../../src/platform/kernel/module-registry';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { hrPermissions } from '../../src/modules/hr/hr.module';
import { rbacService } from '../../src/platform/rbac';
import { roleRepository } from '../../src/platform/rbac/rbac.repository';
import { RoleModel } from '../../src/platform/rbac/role.model';
import { userService } from '../../src/platform/users';
import { settingsService } from '../../src/platform/settings';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { getCache } from '../../src/infrastructure/redis/cache';
import { type AuthContext } from '../../src/shared/types';

const PASSWORD = 'Str0ng#Pass!';

let replSet: MongoMemoryReplSet | null = null;
let app: Express;

let adminToken = ''; // super-admin: everything, at organization scope
let adminId = '';
let superAdminRoleId = '';

let granterToken = ''; // role.* + user.view + a NARROW slice of grantable authority
let granterId = '';
let branchGranterToken = ''; // the same keys, but only at BRANCH scope, placed in branch B
let readerToken = ''; // role.view only — the negative control for every write

let BRANCH_A = '';
let BRANCH_B = '';
let DEPT_A = ''; // belongs to branch A
let DEPT_B = ''; // belongs to branch B
let SECTION_A = ''; // belongs to department A

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-sa-roles-test-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

const data = <T>(res: request.Response): T => (res.body as { data: T }).data;
const errorOf = (res: request.Response): { code: string; message: string } =>
  (res.body as { error: { code: string; message: string } }).error;

/**
 * A paginated body is `{ success, data: [...], meta }` — `okPage` puts the ROWS in `data` and the
 * page metadata beside it, not inside it. Reading `data.items` yields `undefined`, which then fails
 * on `.length` several lines later with a message about the wrong thing entirely.
 */
const rows = <T>(res: request.Response): T[] => (res.body as { data: T[] }).data;
const pageMeta = (res: request.Response): { totalItems: number; totalPages: number } =>
  (res.body as { meta: { totalItems: number; totalPages: number } }).meta;

const login = (identifier: string): request.Test =>
  request(app).post('/api/v1/auth/login').send({ identifier, password: PASSWORD });

let seq = 0;
const seedUser = async (
  email: string,
  placement: {
    branchId?: string | null;
    departmentId?: string | null;
    sectionId?: string | null;
  } = {},
): Promise<string> => {
  seq += 1;
  const { user } = await userService.create(
    {
      email,
      firstName: { ar: `م${String(seq)}`, en: `U${String(seq)}` },
      lastName: { ar: `ن${String(seq)}`, en: `N${String(seq)}` },
      locale: 'en',
      organization: {
        branchId: placement.branchId ?? null,
        departmentId: placement.departmentId ?? null,
        sectionId: placement.sectionId ?? null,
        jobTitleId: null,
      },
    },
    null,
  );
  await userService.setPassword(String(user._id), PASSWORD, 'passwordReset');
  await userService.forceActivate(String(user._id));
  return String(user._id);
};

const tokenOf = async (email: string): Promise<string> => {
  const res = await login(email);
  expect(res.status).toBe(200);
  return data<{ accessToken: string }>(res).accessToken;
};

// ── HTTP helpers ────────────────────────────────────────────────────────────

const postRole = (body: Record<string, unknown>, token = adminToken): request.Test =>
  request(app).post('/api/v1/platform/roles').set('Authorization', `Bearer ${token}`).send(body);

const patchRole = (id: string, body: Record<string, unknown>, token = adminToken): request.Test =>
  request(app)
    .patch(`/api/v1/platform/roles/${id}`)
    .set('Authorization', `Bearer ${token}`)
    .send(body);

const deleteRole = (id: string, token = adminToken): request.Test =>
  request(app).delete(`/api/v1/platform/roles/${id}`).set('Authorization', `Bearer ${token}`);

const listRoles = (query: string, token = adminToken): request.Test =>
  request(app).get(`/api/v1/platform/roles${query}`).set('Authorization', `Bearer ${token}`);

const postAssignment = (body: Record<string, unknown>, token = adminToken): request.Test =>
  request(app)
    .post('/api/v1/platform/role-assignments')
    .set('Authorization', `Bearer ${token}`)
    .send(body);

const patchAssignment = (
  id: string,
  body: Record<string, unknown>,
  token = adminToken,
): request.Test =>
  request(app)
    .patch(`/api/v1/platform/role-assignments/${id}`)
    .set('Authorization', `Bearer ${token}`)
    .send(body);

const revoke = (id: string, token = adminToken): request.Test =>
  request(app)
    .delete(`/api/v1/platform/role-assignments/${id}`)
    .set('Authorization', `Bearer ${token}`);

const listAssignments = (query: string, token = adminToken): request.Test =>
  request(app)
    .get(`/api/v1/platform/role-assignments${query}`)
    .set('Authorization', `Bearer ${token}`);

const patchUser = (id: string, body: Record<string, unknown>, token = adminToken): request.Test =>
  request(app)
    .patch(`/api/v1/platform/users/${id}`)
    .set('Authorization', `Bearer ${token}`)
    .send(body);

const getUser = async (id: string, token = adminToken): Promise<UserDto> => {
  const res = await request(app)
    .get(`/api/v1/platform/users/${id}`)
    .set('Authorization', `Bearer ${token}`);
  expect(res.status).toBe(200);
  return data<UserDto>(res);
};

/** A role created as the SYSTEM (no actor), so the escalation guards do not apply to the fixture. */
const seedRole = async (en: string, permissionKeys: string[]): Promise<string> => {
  const doc = await rbacService.createRole({ name: { en, ar: en }, permissionKeys }, adminId);
  return String(doc._id);
};

const auditActions = async (entityType: string, entityId: string): Promise<string[]> => {
  const rows = await AuditLogModel.find({
    'entityRef.entityType': entityType,
    'entityRef.entityId': entityId,
  })
    .lean<{ action: string }[]>()
    .exec();
  return rows.map((row) => row.action);
};

let roleSeq = 0;
const roleName = (): { ar: string; en: string } => {
  roleSeq += 1;
  return { ar: `دور ${String(roleSeq)}`, en: `Role ${String(roleSeq)}` };
};

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();

  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    [...platformPermissions, ...hrPermissions].map((p) => p.key),
  );
  superAdminRoleId = String(superAdmin._id);
  adminId = await seedUser('roles-admin@ecms.local');
  await rbacService.ensureAssignment(adminId, superAdminRoleId, 'organization');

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
  adminToken = await tokenOf('roles-admin@ecms.local');

  const mkBranch = async (code: string, en: string): Promise<string> => {
    const res = await request(app)
      .post('/api/v1/platform/branches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code, name: { ar: en, en } });
    expect(res.status).toBe(201);
    return data<{ id: string }>(res).id;
  };
  const mkDepartment = async (code: string, en: string, branchId: string): Promise<string> => {
    const res = await request(app)
      .post('/api/v1/platform/departments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code, name: { ar: en, en }, branchId });
    expect(res.status).toBe(201);
    return data<{ id: string }>(res).id;
  };

  BRANCH_A = await mkBranch('001', 'HQ');
  BRANCH_B = await mkBranch('002', 'Branch B');
  DEPT_A = await mkDepartment('OPS', 'Operations', BRANCH_A);
  DEPT_B = await mkDepartment('FIN', 'Finance', BRANCH_B);
  // A section names only its DEPARTMENT — its branch is the department's, and `CreateSectionSchema`
  // is `.strict()`, so naming the branch too is a 400.
  const section = await request(app)
    .post('/api/v1/platform/sections')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ code: 'TILL', name: { ar: 'الخزينة', en: 'Till' }, departmentId: DEPT_A });
  expect(section.status).toBe(201);
  SECTION_A = data<{ id: string }>(section).id;

  // The three principals every test below is written against. The granter deliberately holds a
  // NARROW slice: `role.*` plus exactly two grantable keys, so "a key I do not hold" is an ordinary
  // catalog key rather than something exotic.
  const mkPrincipal = async (
    en: string,
    permissionKeys: string[],
    email: string,
    placement: { branchId?: string | null } = {},
    scope: 'organization' | 'branch' = 'organization',
  ): Promise<{ id: string; token: string }> => {
    const roleId = await seedRole(en, permissionKeys);
    const id = await seedUser(email, placement);
    await rbacService.ensureAssignment(id, roleId, scope);
    return { id, token: await tokenOf(email) };
  };

  const granter = await mkPrincipal(
    'Role administrator',
    [
      'role.view',
      'role.create',
      'role.edit',
      'role.delete',
      'role.assign',
      'permission.view',
      'user.view',
      'branch.view',
    ],
    'roles-granter@ecms.local',
  );
  granterId = granter.id;
  granterToken = granter.token;

  const branchGranter = await mkPrincipal(
    'Branch role administrator',
    ['role.view', 'role.create', 'role.edit', 'role.assign', 'user.view', 'branch.view'],
    'roles-branch@ecms.local',
    { branchId: BRANCH_B },
    'branch',
  );
  branchGranterToken = branchGranter.token;

  readerToken = (await mkPrincipal('Role reader', ['role.view'], 'roles-reader@ecms.local')).token;
}, 240_000);

afterAll(async () => {
  await disconnectMongo();
  await getCache().close();
  if (replSet !== null) await replSet.stop();
});

beforeEach(async () => {
  await getCache().delByPrefix('rl:');
});

// ── T1–T4. Nobody hands out an authority they do not hold ───────────────────

describe('T1–T4 — a role may only carry permissions its author holds', () => {
  it('T1 — creates a role from keys the actor holds', async () => {
    const res = await postRole(
      { name: roleName(), permissionKeys: ['user.view', 'branch.view'] },
      granterToken,
    );
    expect(res.status).toBe(201);
    const role = data<RoleDto>(res);
    expect(role.permissionKeys.sort()).toEqual(['branch.view', 'user.view']);
    // Derived, never stored: an administrator-created role is editable and has no key.
    expect(role.managed).toBe('none');
    expect(role.key).toBeNull();
    expect(role.isSystem).toBe(false);
  });

  it('T2 — refuses a key the actor does NOT hold, naming it, and creates nothing', async () => {
    const before = await roleRepository.list({
      filter: {},
      page: 1,
      pageSize: 1,
      sortBy: 'createdAt',
      sortDir: 'desc',
      sortableFields: ['createdAt'],
    });
    const res = await postRole(
      { name: roleName(), permissionKeys: ['user.view', 'user.delete'] },
      granterToken,
    );
    expect(res.status).toBe(422);
    // The REASON matters: this must be the escalation guard, not the unknown-key check and not a
    // missing `role.create` grant (the granter holds it — T1 just used it).
    expect(errorOf(res).message).toContain('user.delete');
    expect(errorOf(res).message).toContain('do not hold');

    const after = await roleRepository.list({
      filter: {},
      page: 1,
      pageSize: 1,
      sortBy: 'createdAt',
      sortDir: 'desc',
      sortableFields: ['createdAt'],
    });
    expect(after.meta.totalItems).toBe(before.meta.totalItems);
  });

  it('T3 — re-sending an untouched list is allowed even when it carries a key the actor lacks', async () => {
    // Seeded as the admin, so it legitimately carries something the granter cannot hand out.
    const id = await seedRole('Carries user.delete', ['user.view', 'user.delete']);
    const current = data<RoleDto>(
      await request(app)
        .get(`/api/v1/platform/roles/${id}`)
        .set('Authorization', `Bearer ${granterToken}`),
    );

    const res = await patchRole(
      id,
      { name: roleName(), permissionKeys: current.permissionKeys, version: current.version },
      granterToken,
    );
    expect(res.status).toBe(200);
    expect(data<RoleDto>(res).permissionKeys.sort()).toEqual(['user.delete', 'user.view']);
  });

  it('T4 — narrowing is always allowed; only what the edit ADDS is checked', async () => {
    const id = await seedRole('To be narrowed', ['user.view', 'user.delete']);
    const before = data<RoleDto>(
      await request(app)
        .get(`/api/v1/platform/roles/${id}`)
        .set('Authorization', `Bearer ${granterToken}`),
    );

    // Removing the key the actor lacks: a narrowing, and permitted.
    const narrowed = await patchRole(
      id,
      { permissionKeys: ['user.view'], version: before.version },
      granterToken,
    );
    expect(narrowed.status).toBe(200);
    expect(data<RoleDto>(narrowed).permissionKeys).toEqual(['user.view']);

    // Putting it back is an ADDITION, and refused for the same reason T2 was.
    const widened = await patchRole(
      id,
      {
        permissionKeys: ['user.view', 'user.delete'],
        version: data<RoleDto>(narrowed).version,
      },
      granterToken,
    );
    expect(widened.status).toBe(422);
    expect(errorOf(widened).message).toContain('user.delete');
  });
});

// ── T5–T7. Managed roles, and what "managed" is derived from ────────────────

describe('T5–T7 — a managed role refuses edits, for the reason that applies to it', () => {
  it('T5 — a system role cannot be edited or deleted', async () => {
    const current = data<RoleDto>(
      await request(app)
        .get(`/api/v1/platform/roles/${superAdminRoleId}`)
        .set('Authorization', `Bearer ${adminToken}`),
    );
    expect(current.managed).toBe('system');
    expect(current.isSystem).toBe(true);

    // As the SUPER ADMIN — so the refusal cannot be mistaken for a missing grant.
    const edited = await patchRole(superAdminRoleId, {
      name: roleName(),
      version: current.version,
    });
    expect(edited.status).toBe(422);
    expect(errorOf(edited).code).toBe(ErrorCodes.ROLE_PROTECTED);

    const removed = await deleteRole(superAdminRoleId);
    expect(removed.status).toBe(422);
    expect(errorOf(removed).code).toBe(ErrorCodes.ROLE_PROTECTED);
  });

  it('T6 — an hr-only:* derivative is protected too, and is deliberately NOT isSystem', async () => {
    // Minted the way the confinement reconciliation mints it: keyed, not flagged.
    const doc = await roleRepository.create(
      {
        key: 'hr-only:test-derivative',
        name: { ar: 'مشتق', en: 'Derivative' },
        description: null,
        isSystem: false,
        permissionKeys: ['user.view'],
      },
      { by: null },
    );
    const id = String(doc._id);

    const read = data<RoleDto>(
      await request(app)
        .get(`/api/v1/platform/roles/${id}`)
        .set('Authorization', `Bearer ${adminToken}`),
    );
    // The distinction that matters: `isSystem` would make its holders PRIVILEGED, which is why the
    // confinement does not set it — so `isSystem` alone cannot tell an administrator that editing
    // this role is pointless. `managed` can.
    expect(read.isSystem).toBe(false);
    expect(read.managed).toBe('derived');

    const edited = await patchRole(id, { name: roleName(), version: read.version });
    expect(edited.status).toBe(422);
    expect(errorOf(edited).code).toBe(ErrorCodes.ROLE_PROTECTED);
    expect(errorOf(edited).message).toContain('HR-only');

    const removed = await deleteRole(id);
    expect(removed.status).toBe(422);
    expect(errorOf(removed).code).toBe(ErrorCodes.ROLE_PROTECTED);
  });

  it('T7 — `managed` is derived from the stored role, and the list filters on it', async () => {
    const system = rows<RoleDto>(await listRoles('?managed=system&pageSize=50'));
    expect(system.length).toBeGreaterThan(0);
    expect(system.every((role) => role.isSystem && role.managed === 'system')).toBe(true);

    const derived = rows<RoleDto>(await listRoles('?managed=derived&pageSize=50'));
    expect(derived.every((role) => role.managed === 'derived')).toBe(true);
    expect(derived.every((role) => role.key?.startsWith('hr-only:') === true)).toBe(true);

    const ordinary = rows<RoleDto>(await listRoles('?managed=none&pageSize=50'));
    expect(ordinary.length).toBeGreaterThan(0);
    expect(ordinary.every((role) => role.managed === 'none' && !role.isSystem)).toBe(true);
    expect(ordinary.some((role) => role.key?.startsWith('hr-only:') === true)).toBe(false);
  });
});

// ── T8–T13. Granting: keys, reach, visibility, placement ────────────────────

describe('T8–T13 — a grant can never exceed the granter', () => {
  it('T8 — refuses to assign a role carrying a key the actor does not hold', async () => {
    const roleId = await seedRole('Holds user.delete', ['user.delete']);
    const target = await seedUser('t8-target@ecms.local');

    const res = await postAssignment({ userId: target, roleId, scope: 'own' }, granterToken);
    expect(res.status).toBe(422);
    expect(errorOf(res).message).toContain('user.delete');
    expect(errorOf(res).message).toContain('do not hold');
  });

  it('T9 — a branch-scoped granter cannot grant the same key at organization scope', async () => {
    const roleId = await seedRole('Branch grantable', ['user.view']);
    const target = await seedUser('t9-target@ecms.local', { branchId: BRANCH_B });

    // First prove the ONLY thing wrong is the reach: the same grant at branch scope succeeds.
    const narrow = await postAssignment(
      { userId: target, roleId, scope: 'branch' },
      branchGranterToken,
    );
    expect(narrow.status).toBe(201);

    const wide = await postAssignment(
      { userId: target, roleId, scope: 'organization' },
      branchGranterToken,
    );
    expect(wide.status).toBe(422);
    expect(errorOf(wide).message).toContain('user.view');
    expect(errorOf(wide).message).toContain('more narrowly');
  });

  it('T10 — an equal-or-narrower reach is allowed', async () => {
    const roleId = await seedRole('Equal reach', ['user.view']);
    const target = await seedUser('t10-target@ecms.local', { branchId: BRANCH_B });
    const res = await postAssignment({ userId: target, roleId, scope: 'own' }, branchGranterToken);
    expect(res.status).toBe(201);
    expect(data<RoleAssignmentDto>(res).scope).toBe('own');
  });

  it('T11 — a target outside the granter’s scope is 404, not a hint that it exists', async () => {
    const roleId = await seedRole('For an unseen target', ['user.view']);
    const unseen = await seedUser('t11-target@ecms.local', { branchId: BRANCH_A });

    const res = await postAssignment(
      { userId: unseen, roleId, scope: 'own' },
      branchGranterToken, // placed in branch B, scoped to branch B
    );
    expect(res.status).toBe(404);

    // Same request as the organization-scoped granter: the account is real and grantable.
    const seen = await postAssignment({ userId: unseen, roleId, scope: 'own' }, granterToken);
    expect(seen.status).toBe(201);
  });

  it('T12 — a hierarchical scope with no placement at that level is refused', async () => {
    const roleId = await seedRole('Needs a branch', ['user.view']);
    const unplaced = await seedUser('t12-target@ecms.local');

    const res = await postAssignment({ userId: unplaced, roleId, scope: 'branch' }, granterToken);
    expect(res.status).toBe(422);
    expect(errorOf(res).message).toContain('requires the user to have a branch');

    // The same account with a placement takes the same grant.
    const placed = await seedUser('t12-placed@ecms.local', { branchId: BRANCH_A });
    const ok = await postAssignment({ userId: placed, roleId, scope: 'branch' }, granterToken);
    expect(ok.status).toBe(201);
    expect(data<RoleAssignmentDto>(ok).branchId).toBe(BRANCH_A);
  });

  it('T13 — a supplied unit that is not the account’s home placement is refused', async () => {
    const roleId = await seedRole('Home placement only', ['user.view']);
    const target = await seedUser('t13-target@ecms.local', { branchId: BRANCH_A });

    const res = await postAssignment(
      { userId: target, roleId, scope: 'branch', branchId: BRANCH_B },
      granterToken,
    );
    expect(res.status).toBe(422);
    expect(errorOf(res).message).toContain("must target the user's home branch");

    // Supplying the RIGHT one is accepted — the input is checked, not ignored.
    const ok = await postAssignment(
      { userId: target, roleId, scope: 'branch', branchId: BRANCH_A },
      granterToken,
    );
    expect(ok.status).toBe(201);
  });
});

// ── T14–T15. The two grants that must never be removable ────────────────────

describe('T14–T15 — an administrator cannot lock the system (or themselves) out', () => {
  it('T14 — you cannot revoke or re-window your OWN assignment', async () => {
    const mine = rows<RoleAssignmentDto>(
      await listAssignments(`?userId=${granterId}`, granterToken),
    );
    expect(mine.length).toBeGreaterThan(0);
    const own = mine[0];
    if (own === undefined) throw new Error('the granter holds no assignment to test with');

    const revoked = await revoke(own.id, granterToken);
    expect(revoked.status).toBe(422);
    expect(errorOf(revoked).message).toContain('your own role assignment');

    const rewindowed = await patchAssignment(
      own.id,
      { validTo: '2030-01-01T00:00:00.000Z', version: own.version },
      granterToken,
    );
    expect(rewindowed.status).toBe(422);
    expect(errorOf(rewindowed).message).toContain('your own role assignment');

    // Another administrator can: the rule is about SELF, not about the grant.
    const byAnother = await patchAssignment(
      own.id,
      { validTo: '2030-01-01T00:00:00.000Z', version: own.version },
      adminToken,
    );
    expect(byAnother.status).toBe(200);
  });

  it('T15 — the last Super Admin assignment cannot be revoked; a second holder unlocks it', async () => {
    const holders = rows<RoleAssignmentDto>(
      await listAssignments(`?roleId=${superAdminRoleId}&pageSize=50`),
    );
    expect(holders, 'the fixture starts with exactly one Super Admin').toHaveLength(1);
    const only = holders[0];
    if (only === undefined) throw new Error('no super-admin assignment');

    // Attempted by the GRANTER, not the holder: the self-assignment guard runs first, so using the
    // admin's own token here would prove nothing about the last-holder rule. The granter holds
    // `role.assign` at organization scope and can read the admin account, so both earlier guards
    // pass and the refusal can only be the one under test.
    const refused = await revoke(only.id, granterToken);
    expect(refused.status).toBe(422);
    expect(errorOf(refused).message).toContain('last Super Admin');

    // Grant the role to a second account. The identical call is now allowed — which is what makes
    // the refusal above a rule about the LAST holder rather than about the role.
    const second = await seedUser('t15-second-admin@ecms.local');
    await rbacService.ensureAssignment(second, superAdminRoleId, 'organization');
    const secondAssignment = rows<RoleAssignmentDto>(
      await listAssignments(`?roleId=${superAdminRoleId}&pageSize=50`),
    ).find((a) => a.userId === second);
    if (secondAssignment === undefined) throw new Error('the second grant was not created');

    const allowed = await revoke(secondAssignment.id, granterToken);
    expect(allowed.status).toBe(204);

    // The fixture is back to one Super Admin — the rest of the file depends on it.
    const after = rows<RoleAssignmentDto>(
      await listAssignments(`?roleId=${superAdminRoleId}&pageSize=50`),
    );
    expect(after).toHaveLength(1);
    expect(after[0]?.userId).toBe(adminId);
  });
});

// ── T16–T17. The validity window, and only the validity window ──────────────

describe('T16–T17 — moving a grant’s window is an edit; everything else is a new grant', () => {
  const grant = async (email: string): Promise<RoleAssignmentDto> => {
    const roleId = await seedRole(`Windowed ${email}`, ['user.view']);
    const userId = await seedUser(email);
    const res = await postAssignment({ userId, roleId, scope: 'own' }, granterToken);
    expect(res.status).toBe(201);
    return data<RoleAssignmentDto>(res);
  };

  it('T16 — the PATCH accepts a window and refuses the role, the user and the scope', async () => {
    const assignment = await grant('t16-target@ecms.local');

    const moved = await patchAssignment(
      assignment.id,
      { validTo: '2031-06-30T00:00:00.000Z', version: assignment.version },
      granterToken,
    );
    expect(moved.status).toBe(200);
    const after = data<RoleAssignmentDto>(moved);
    expect(after.validTo?.slice(0, 10)).toBe('2031-06-30');
    // Untouched — and the row is the SAME grant, so the trail keeps when it was first made.
    expect(after.id).toBe(assignment.id);
    expect(after.roleId).toBe(assignment.roleId);
    expect(after.scope).toBe(assignment.scope);
    expect(after.createdAt).toBe(assignment.createdAt);

    // `.strict()` is what turns "not declared" into "rejected" rather than "ignored".
    for (const forbidden of [
      { scope: 'organization' },
      { roleId: assignment.roleId },
      { userId: assignment.userId },
    ]) {
      const res = await patchAssignment(
        assignment.id,
        { ...forbidden, validTo: '2032-01-01T00:00:00.000Z', version: after.version },
        granterToken,
      );
      expect(res.status, `${JSON.stringify(forbidden)} was not rejected`).toBe(400);
    }
    // And a body with no window at all says so rather than being a silent no-op.
    const empty = await patchAssignment(assignment.id, { version: after.version }, granterToken);
    expect(empty.status).toBe(400);
  });

  it('T17 — a stale version is refused with 409 and changes nothing', async () => {
    const assignment = await grant('t17-target@ecms.local');

    const first = await patchAssignment(
      assignment.id,
      { validTo: '2030-01-01T00:00:00.000Z', version: assignment.version },
      granterToken,
    );
    expect(first.status).toBe(200);
    const current = data<RoleAssignmentDto>(first);
    expect(current.version).toBeGreaterThan(assignment.version);

    // The second administrator is still holding the version they read before the first write.
    const stale = await patchAssignment(
      assignment.id,
      { validTo: '2029-01-01T00:00:00.000Z', version: assignment.version },
      granterToken,
    );
    expect(stale.status).toBe(409);
    expect(errorOf(stale).code).toBe(ErrorCodes.STALE_DOCUMENT);

    // The first administrator's window survived — which is the whole point of the check.
    const reread = rows<RoleAssignmentDto>(
      await listAssignments(`?userId=${assignment.userId}`, granterToken),
    ).find((a) => a.id === assignment.id);
    expect(reread?.validTo?.slice(0, 10)).toBe('2030-01-01');
  });
});

// ── T18. Assignments are scoped through the holder ──────────────────────────

describe('T18 — who may see a grant is decided by where its HOLDER sits', () => {
  it('lists only assignments whose holder the caller may read, and totals agree with rows', async () => {
    const roleId = await seedRole('Visible or not', ['user.view']);
    const inScope = await seedUser('t18-inscope@ecms.local', { branchId: BRANCH_B });
    const outOfScope = await seedUser('t18-outscope@ecms.local', { branchId: BRANCH_A });
    expect((await postAssignment({ userId: inScope, roleId, scope: 'own' })).status).toBe(201);
    expect((await postAssignment({ userId: outOfScope, roleId, scope: 'own' })).status).toBe(201);

    const branchView = await listAssignments(`?roleId=${roleId}&pageSize=50`, branchGranterToken);
    const holders = rows<RoleAssignmentDto>(branchView).map((a) => a.userId);
    expect(holders).toContain(inScope);
    expect(holders).not.toContain(outOfScope);
    // `$facet` returns the page and its total from one pass, so the count cannot disagree.
    expect(pageMeta(branchView).totalItems).toBe(rows<RoleAssignmentDto>(branchView).length);

    const adminView = await listAssignments(`?roleId=${roleId}&pageSize=50`);
    expect(pageMeta(adminView).totalItems).toBe(2);
    // The role is resolved server-side for the page — one batched read, never one per row.
    expect(rows<RoleAssignmentDto>(adminView).every((a) => a.role !== null)).toBe(true);
  });
});

// ── T19. A placement must be a real path down the tree ──────────────────────

describe('T19 — an account cannot be placed in a department outside its branch', () => {
  it('refuses an inconsistent placement on create and on update, and accepts a real path', async () => {
    const bad = await request(app)
      .post('/api/v1/platform/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        firstName: { ar: 'ت', en: 'T' },
        lastName: { ar: 'ت', en: 'T' },
        username: 't19.mismatch',
        locale: 'en',
        organization: {
          branchId: BRANCH_A,
          departmentId: DEPT_B,
          sectionId: null,
          jobTitleId: null,
        },
      });
    expect(bad.status).toBe(422);
    expect(errorOf(bad).message).toContain('does not belong to the selected branch');

    const good = await request(app)
      .post('/api/v1/platform/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        firstName: { ar: 'ت', en: 'T' },
        lastName: { ar: 'ت', en: 'T' },
        username: 't19.consistent',
        locale: 'en',
        organization: {
          branchId: BRANCH_A,
          departmentId: DEPT_A,
          sectionId: SECTION_A,
          jobTitleId: null,
        },
      });
    expect(good.status).toBe(201);
    const created = data<UserDto>(good);
    expect(created.organization.sectionId).toBe(SECTION_A);

    // The rule is about the RESULTING state, not about which fields the request happened to name:
    // moving the branch alone would leave a department belonging to somewhere else.
    const moved = await patchUser(created.id, {
      organization: { branchId: BRANCH_B },
      version: created.version,
    });
    expect(moved.status).toBe(422);
    expect(errorOf(moved).message).toContain('does not belong to the selected branch');

    // Moving the whole path together is fine.
    const together = await patchUser(created.id, {
      organization: { branchId: BRANCH_B, departmentId: DEPT_B, sectionId: null },
      version: created.version,
    });
    expect(together.status).toBe(200);
    expect((await getUser(created.id)).organization.departmentId).toBe(DEPT_B);
  });

  // The rule refuses a CONTRADICTION, not an incomplete path. HR provisions accounts this way —
  // and the platform's own HR-only confinement fixtures do — so refusing it would reject placements
  // that name no branch they do not belong to. It fails closed where it matters instead: T12 shows
  // a branch-scoped grant to an account with no branch is refused rather than silently widened.
  it('accepts a department with no branch, and a section with no department', async () => {
    const partial = await request(app)
      .post('/api/v1/platform/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        firstName: { ar: 'ت', en: 'T' },
        lastName: { ar: 'ت', en: 'T' },
        username: 't19.partial',
        locale: 'en',
        organization: { branchId: null, departmentId: DEPT_A, sectionId: null, jobTitleId: null },
      });
    expect(partial.status).toBe(201);
    const created = data<UserDto>(partial);
    expect(created.organization.branchId).toBeNull();
    expect(created.organization.departmentId).toBe(DEPT_A);

    // …but a section that belongs to a DIFFERENT branch than the one named is still a contradiction.
    const contradiction = await patchUser(created.id, {
      organization: { branchId: BRANCH_B, departmentId: null, sectionId: SECTION_A },
      version: created.version,
    });
    expect(contradiction.status).toBe(422);
    expect(errorOf(contradiction).message).toContain('does not belong to the selected branch');
  });
});

// ── T20. The stored placement on a grant is not an authorization source ─────

describe('T20 — authorization reads the holder’s CURRENT placement, never the grant’s snapshot', () => {
  it('follows the account when it moves, while the grant keeps the placement it was made at', async () => {
    const roleId = await seedRole('Branch reader', ['user.view']);
    const holderId = await seedUser('t20-holder@ecms.local', { branchId: BRANCH_A });
    const granted = await postAssignment({ userId: holderId, roleId, scope: 'branch' });
    expect(granted.status).toBe(201);
    const assignment = data<RoleAssignmentDto>(granted);
    expect(assignment.branchId).toBe(BRANCH_A);

    // A neighbour in branch A — visible to the holder while the holder is in branch A.
    const neighbourA = await seedUser('t20-neighbour-a@ecms.local', { branchId: BRANCH_A });
    const neighbourB = await seedUser('t20-neighbour-b@ecms.local', { branchId: BRANCH_B });

    const holderToken = await tokenOf('t20-holder@ecms.local');
    const beforeMove = rows<UserDto>(
      await request(app)
        .get('/api/v1/platform/users?pageSize=50')
        .set('Authorization', `Bearer ${holderToken}`),
    ).map((u) => u.id);
    expect(beforeMove).toContain(neighbourA);
    expect(beforeMove).not.toContain(neighbourB);

    // Move the account to branch B. The GRANT row is untouched — it still records branch A.
    const holder = await getUser(holderId);
    const moved = await patchUser(holderId, {
      organization: { branchId: BRANCH_B },
      version: holder.version,
    });
    expect(moved.status).toBe(200);

    // The SAME token: a placement lives on the cached auth snapshot, which `update` drops, so the
    // move takes effect on the next request rather than when the snapshot's TTL happens to lapse.
    const afterMove = rows<UserDto>(
      await request(app)
        .get('/api/v1/platform/users?pageSize=50')
        .set('Authorization', `Bearer ${holderToken}`),
    ).map((u) => u.id);
    // What the holder may read followed the ACCOUNT, not the snapshot on the grant.
    expect(afterMove).toContain(neighbourB);
    expect(afterMove).not.toContain(neighbourA);

    const stored = rows<RoleAssignmentDto>(await listAssignments(`?userId=${holderId}`)).find(
      (a) => a.id === assignment.id,
    );
    expect(stored?.branchId, 'the grant still records where it was made').toBe(BRANCH_A);
  });
});

// ── Regressions the phase must not break ────────────────────────────────────

// ── P7-C — duplicating a role is CREATING one, and is guarded as one ────────
//
// The UI copies a role by reading its `permissionKeys` and POSTing them as a new role. There is no
// duplicate endpoint, deliberately: the copy is the one operation whose whole purpose is to
// reproduce a set of authorities in a single click, so it is exactly where a dedicated path would
// be most tempting to write and most dangerous to get wrong. These tests exercise that flow over
// HTTP and assert the two server guards still refuse it — the screen refuses earlier and more
// kindly, but the screen is not what makes it safe.

describe('P7-C — the duplicate flow passes through createRole’s guards', () => {
  it('copies a role the actor can fully grant, as an ordinary unmanaged role held by nobody', async () => {
    const sourceId = await seedRole('Duplicable source', ['user.view', 'branch.view']);
    const source = data<RoleDto>(
      await request(app)
        .get(`/api/v1/platform/roles/${sourceId}`)
        .set('Authorization', `Bearer ${granterToken}`),
    );

    // Exactly what the dialog sends: the source's keys, a new name, the copied description.
    const res = await postRole(
      {
        name: { ar: 'مصدر (نسخة)', en: 'Duplicable source (Copy)' },
        permissionKeys: source.permissionKeys,
      },
      granterToken,
    );
    expect(res.status).toBe(201);
    const copy = data<RoleDto>(res);
    expect(copy.permissionKeys.sort()).toEqual([...source.permissionKeys].sort());
    expect(copy.id).not.toBe(source.id);
    // `managed: none` and no key — a duplicate of anything is an ordinary role.
    expect(copy.managed).toBe('none');
    expect(copy.key).toBeNull();
    expect(copy.isSystem).toBe(false);
  });

  it('carries no assignments — the copy starts held by nobody', async () => {
    const sourceId = await seedRole('Held source', ['user.view']);
    const holder = await seedUser('dup-holder@ecms.local');
    expect((await postAssignment({ userId: holder, roleId: sourceId, scope: 'own' })).status).toBe(
      201,
    );

    const copyId = data<RoleDto>(
      await postRole({ name: roleName(), permissionKeys: ['user.view'] }, granterToken),
    ).id;

    const sourceHolders = await listAssignments(`?roleId=${sourceId}`);
    const copyHolders = await listAssignments(`?roleId=${copyId}`);
    expect(pageMeta(sourceHolders).totalItems).toBe(1);
    expect(pageMeta(copyHolders).totalItems).toBe(0);
  });

  // All-or-nothing. A partial copy would succeed, look right, and grant less than its name implies.
  it('refuses the WHOLE copy when the source carries a key the actor does not hold', async () => {
    const sourceId = await seedRole('Beyond the granter', ['user.view', 'user.manageSessions']);
    const source = data<RoleDto>(
      await request(app)
        .get(`/api/v1/platform/roles/${sourceId}`)
        .set('Authorization', `Bearer ${adminToken}`),
    );

    const res = await postRole(
      { name: roleName(), permissionKeys: source.permissionKeys },
      granterToken,
    );
    expect(res.status).toBe(422);
    expect(errorOf(res).message).toContain('user.manageSessions');
    // Nothing partial was created: the same call minus that key is what WOULD have worked.
    const narrowed = await postRole(
      { name: roleName(), permissionKeys: ['user.view'] },
      granterToken,
    );
    expect(narrowed.status).toBe(201);
  });

  it('refuses a copy carrying a key the registry no longer declares', async () => {
    const res = await postRole(
      { name: roleName(), permissionKeys: ['user.view', 'retired.view'] },
      granterToken,
    );
    expect(res.status).toBe(422);
    expect(errorOf(res).code).toBe(ErrorCodes.PERMISSION_UNKNOWN);
    expect(errorOf(res).message).toContain('retired.view');
  });

  it('still refuses a caller without role.create, whatever they are copying', async () => {
    expect(
      (await postRole({ name: roleName(), permissionKeys: ['user.view'] }, readerToken)).status,
    ).toBe(403);
  });
});

// «لما بعدل صلاحيات دور بيظهر كدا ! Unknown permission keys: applicant.returnToStage» — the role
// «الموارد البشرية Test» held a key that was retired after it was granted, and every save of the
// role was refused for it. A key the registry no longer declares may not be ADDED; one the role
// already holds must not make the role unsaveable.
describe('a role holding a key the registry has since retired', () => {
  const withRetiredKey = async (): Promise<{ id: string; version: number }> => {
    const id = await seedRole('Holds a retired key', ['user.view']);
    // As the database is after the key's retirement: the role still lists it.
    await RoleModel.updateOne({ _id: id }, { $push: { permissionKeys: 'retired.view' } }).exec();
    const role = await roleRepository.getById(id);
    return { id, version: role.__v };
  };

  it('saves with the retired key re-sent, and keeps it', async () => {
    const { id, version } = await withRetiredKey();
    const res = await patchRole(id, {
      name: roleName(),
      permissionKeys: ['user.view', 'branch.view', 'retired.view'],
      version,
    });
    expect(res.status).toBe(200);
    expect(data<{ permissionKeys: string[] }>(res).permissionKeys.sort()).toEqual([
      'branch.view',
      'retired.view',
      'user.view',
    ]);
  });

  it('drops the retired key when the edit leaves it out', async () => {
    const { id, version } = await withRetiredKey();
    const res = await patchRole(id, { permissionKeys: ['user.view'], version });
    expect(res.status).toBe(200);
    expect(data<{ permissionKeys: string[] }>(res).permissionKeys).toEqual(['user.view']);
  });

  it('still refuses ADDING a key the registry does not declare', async () => {
    const { id, version } = await withRetiredKey();
    const res = await patchRole(id, {
      permissionKeys: ['user.view', 'retired.view', 'never.existed'],
      version,
    });
    expect(res.status).toBe(422);
    expect(errorOf(res).code).toBe(ErrorCodes.PERMISSION_UNKNOWN);
    expect(errorOf(res).message).toContain('never.existed');
    expect(errorOf(res).message).not.toContain('retired.view');
  });
});

// «...issions you do not hold: applicant.returnToStage» — the owner, signed in as the Super Admin,
// could not grant «الموارد البشرية Test» to anybody, at any scope.
//
// `applicant.returnToStage` was retired in favour of `applicantReturn.execute`
// (`platform/rbac/retired-permissions.ts`). The catalog sync holds `super-admin` equal to the
// registry, so it lost the key at once and correctly; an ordinary role document is never
// reconciled, so the one that held it when it was retired kept it. `assignRole` checks EVERY key in
// the role, so the grant was refused for a key nobody could hold — to protect against handing over
// a capability that no longer exists.
//
// What must hold now: a retired key is passed over, and NOTHING else is. T8 and T9 above are the
// other half of this — a live key the granter lacks, and a scope wider than their own, both still
// refuse — and the third test here proves the two rules together on one role.
describe('granting a role that still carries a retired key', () => {
  const RETIRED = 'applicant.returnToStage';
  const fullCatalog = (): PermissionDef[] => [
    ...platformPermissions,
    ...getRegisteredModules().flatMap((m) => m.permissions),
  ];

  /** A role as the database holds it after the retirement: live keys, plus the dead one. */
  const carryingRetiredKey = async (en: string, live: string[] = ['user.view']): Promise<string> => {
    const id = await seedRole(en, live);
    await RoleModel.updateOne({ _id: id }, { $push: { permissionKeys: RETIRED } }).exec();
    return id;
  };

  it('is held by nobody — not even the Super Admin, which is what made the refusal inescapable', async () => {
    const superAdmin = await roleRepository.getById(superAdminRoleId);
    expect(superAdmin.permissionKeys).not.toContain(RETIRED);
    expect(superAdmin.permissionKeys).toContain('applicantReturn.execute');
  });

  it('the Super Admin can grant it', async () => {
    const roleId = await carryingRetiredKey('HR carrying a retired key');
    const target = await seedUser('retired-grant@ecms.local');

    const res = await postAssignment({ userId: target, roleId, scope: 'own' });
    expect(res.status).toBe(201);
    expect(data<RoleAssignmentDto>(res).roleId).toBe(roleId);
  });

  it('an ordinary administrator can grant it too, when every LIVE key is theirs', async () => {
    const roleId = await carryingRetiredKey('Grantable but for the dead key');
    const target = await seedUser('retired-grant-narrow@ecms.local');

    const res = await postAssignment({ userId: target, roleId, scope: 'own' }, granterToken);
    expect(res.status).toBe(201);
  });

  it('still refuses a LIVE key the granter does not hold, and names only that one', async () => {
    const roleId = await carryingRetiredKey('Retired key beside user.delete', [
      'user.view',
      'user.delete',
    ]);
    const target = await seedUser('retired-plus-live@ecms.local');

    const res = await postAssignment({ userId: target, roleId, scope: 'own' }, granterToken);
    expect(res.status).toBe(422);
    expect(errorOf(res).code).toBe(ErrorCodes.PERMISSION_NOT_HELD);
    expect(errorOf(res).message).toContain('user.delete');
    expect(errorOf(res).message).not.toContain(RETIRED);
  });

  it('still refuses a scope wider than the granter holds, dead key or not', async () => {
    const roleId = await carryingRetiredKey('Retired key, branch granter');
    const target = await seedUser('retired-wide@ecms.local', { branchId: BRANCH_B });

    // The only thing wrong is the reach: the same grant at branch scope goes through.
    expect(
      (await postAssignment({ userId: target, roleId, scope: 'branch' }, branchGranterToken)).status,
    ).toBe(201);

    const wide = await postAssignment(
      { userId: target, roleId, scope: 'organization' },
      branchGranterToken,
    );
    expect(wide.status).toBe(422);
    expect(errorOf(wide).message).toContain('more narrowly');
  });

  it('names the refused permissions, so the screen can word it in Arabic', async () => {
    const roleId = await seedRole('Holds user.delete alone', ['user.delete']);
    const target = await seedUser('named-refusal@ecms.local');

    const res = await postAssignment({ userId: target, roleId, scope: 'own' }, granterToken);
    expect(res.status).toBe(422);
    const details =
      (res.body as { error: { details?: { field?: string; code: string; message: string }[] } })
        .error.details ?? [];
    expect(details.map((d) => d.field)).toEqual(['user.delete', 'user.delete']);
    // The permission's own NAME in each language, not the key again — the point of carrying it.
    const declared = platformPermissions.find((def) => def.key === 'user.delete')?.name;
    expect(details.find((d) => d.code === PERMISSION_NAME_AR)?.message).toBe(declared?.ar);
    expect(details.find((d) => d.code === PERMISSION_NAME_EN)?.message).toBe(declared?.en);
    expect(declared?.ar).not.toBe('user.delete');
  });

  it('the registry sync strips it out of the role documents that still carry it', async () => {
    const roleId = await carryingRetiredKey('Carries it until the next boot');
    expect((await roleRepository.getById(roleId)).permissionKeys).toContain(RETIRED);

    await rbacService.syncPermissionRegistry(fullCatalog());

    const after = await roleRepository.getById(roleId);
    expect(after.permissionKeys).not.toContain(RETIRED);
    // Only the dead key goes; the role keeps what it actually grants.
    expect(after.permissionKeys).toEqual(['user.view']);
  });
});

describe('regressions', () => {
  it('every mutating role path refuses a caller without the grant (403, not 404 or 422)', async () => {
    const roleId = await seedRole('Untouchable by the reader', ['user.view']);
    const target = await seedUser('reg-target@ecms.local');

    expect(
      (await postRole({ name: roleName(), permissionKeys: ['user.view'] }, readerToken)).status,
    ).toBe(403);
    expect((await patchRole(roleId, { name: roleName(), version: 0 }, readerToken)).status).toBe(
      403,
    );
    expect((await deleteRole(roleId, readerToken)).status).toBe(403);
    expect(
      (await postAssignment({ userId: target, roleId, scope: 'own' }, readerToken)).status,
    ).toBe(403);
  });

  it('the permission registry is readable with permission.view and refused without it', async () => {
    const allowed = await request(app)
      .get('/api/v1/platform/permissions')
      .set('Authorization', `Bearer ${granterToken}`);
    expect(allowed.status).toBe(200);
    // P7-A: the endpoint answers the catalog AND the pages it groups into. They travel together
    // because a `pageId` the client cannot resolve is not useful, and two requests could disagree
    // about a tree that has to be rendered from both.
    const { permissions: registry, pages } = data<PermissionCatalogDto>(allowed);
    expect(registry.some((p) => p.key === 'role.assign')).toBe(true);
    expect(registry.some((p) => p.breakGlass)).toBe(true);

    // Every page a permission names resolves, and nothing authorizes on one — a page is
    // organizational only (ADR-026 is unchanged by P7-A).
    const pageIds = new Set(pages.map((page) => page.id));
    for (const permission of registry) {
      if (permission.pageId === null) continue;
      expect(pageIds, permission.key).toContain(permission.pageId);
    }
    expect(pages.length).toBeGreaterThan(0);
    // The unassigned set is a deliberate answer (D1), not an empty registry.
    expect(registry.some((p) => p.pageId === null)).toBe(true);

    const refused = await request(app)
      .get('/api/v1/platform/permissions')
      .set('Authorization', `Bearer ${readerToken}`);
    expect(refused.status).toBe(403);
  });

  it('the roles list searches names AND permission keys, and finds the unassigned ones', async () => {
    const id = await seedRole('Findable by its key', ['fleetVehicle.view']);
    const byKey = rows<RoleDto>(await listRoles('?search=fleetVehicle.view&pageSize=50'));
    expect(byKey.map((r) => r.id)).toContain(id);

    const unassigned = rows<RoleDto>(await listRoles('?unassigned=true&pageSize=50'));
    expect(
      unassigned.map((r) => r.id),
      'a role nobody holds is unassigned',
    ).toContain(id);
    expect(
      unassigned.map((r) => r.id),
      'super-admin is held, so it is not unassigned',
    ).not.toContain(superAdminRoleId);
  });

  it('offers no bulk revoke endpoint — each revocation stays independently authorized', async () => {
    const roleId = await seedRole('No bulk path', ['user.view']);
    for (const res of [
      await request(app)
        .delete(`/api/v1/platform/roles/${roleId}/assignments`)
        .set('Authorization', `Bearer ${adminToken}`),
      await request(app)
        .post(`/api/v1/platform/roles/${roleId}/revoke-all`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({}),
    ]) {
      expect(res.status).toBe(404);
    }
  });

  it('records the grant, the window change and the revocation on the ACCOUNT’s trail', async () => {
    const roleId = await seedRole('Audited', ['user.view']);
    const userId = await seedUser('reg-audit@ecms.local');
    const granted = await postAssignment({ userId, roleId, scope: 'own' }, granterToken);
    expect(granted.status).toBe(201);
    const assignment = data<RoleAssignmentDto>(granted);

    const moved = await patchAssignment(
      assignment.id,
      { validTo: '2030-03-01T00:00:00.000Z', version: assignment.version },
      granterToken,
    );
    expect(moved.status).toBe(200);
    expect((await revoke(assignment.id, granterToken)).status).toBe(204);

    const actions = await auditActions('user', userId);
    expect(actions).toContain('roleAssigned');
    expect(actions).toContain('roleAssignmentUpdated');
    expect(actions).toContain('roleRevoked');
  });

  // The invariant is a partial unique index on (user, role, scope) over LIVE rows, not a check in
  // the service — so it holds against a race, and it stops applying the moment the grant is revoked.
  it('refuses a second identical grant, and allows the same role at a different reach', async () => {
    const roleId = await seedRole('Granted once', ['user.view']);
    const userId = await seedUser('reg-duplicate@ecms.local', { branchId: BRANCH_A });

    const first = await postAssignment({ userId, roleId, scope: 'own' }, granterToken);
    expect(first.status).toBe(201);

    const duplicate = await postAssignment({ userId, roleId, scope: 'own' }, granterToken);
    expect(duplicate.status).toBe(409);

    // A different reach is a different grant, and permitted.
    const wider = await postAssignment({ userId, roleId, scope: 'branch' }, granterToken);
    expect(wider.status).toBe(201);

    // …and once revoked, the same grant can be made again — the index covers live rows only.
    expect((await revoke(data<RoleAssignmentDto>(first).id, granterToken)).status).toBe(204);
    const again = await postAssignment({ userId, roleId, scope: 'own' }, granterToken);
    expect(again.status).toBe(201);
  });

  it('a role with assignments cannot be deleted out from under its holders', async () => {
    const roleId = await seedRole('Held', ['user.view']);
    const userId = await seedUser('reg-held@ecms.local');
    expect((await postAssignment({ userId, roleId, scope: 'own' }, granterToken)).status).toBe(201);

    const res = await deleteRole(roleId, granterToken);
    expect(res.status).toBe(422);
    expect(errorOf(res).message).toContain('revoke them first');
  });

  // ONE token throughout, deliberately. Permissions are resolved per request against the account's
  // CURRENT permission version — the token carries no grants — so a role must take effect and go
  // away without signing in again. Re-logging in between the steps would have hidden a cache the
  // grant failed to invalidate.
  it('a granted role takes effect, and revoking it takes it away, on the same session', async () => {
    const roleId = await seedRole('Grants branch.view', ['branch.view']);
    const userId = await seedUser('reg-effect@ecms.local');
    const token = await tokenOf('reg-effect@ecms.local');
    const readBranches = (): request.Test =>
      request(app).get('/api/v1/platform/branches').set('Authorization', `Bearer ${token}`);

    expect((await readBranches()).status).toBe(403);

    const granted = await postAssignment({ userId, roleId, scope: 'organization' });
    expect(granted.status).toBe(201);
    expect((await readBranches()).status).toBe(200);

    expect((await revoke(data<RoleAssignmentDto>(granted).id)).status).toBe(204);
    expect((await readBranches()).status).toBe(403);
  });
});

/**
 * A grant that reaches beyond the holder's own unit.
 *
 * A department is one record per branch but ONE department to the company, so «مدير الحركة» in one
 * site can be given a second site to follow, and «مدير عام الحركة» is that department everywhere.
 * These pin the three things that make that safe: the reach lands in the effective permissions
 * (so the scope filter sees it), it comes back on the grant with names (so the roles tab can say
 * it), and nobody can hand out a reach they do not hold.
 */
describe('a grant with a reach', () => {
  const mkCatalog = async (code: string, en: string): Promise<string> => {
    const res = await request(app)
      .post('/api/v1/platform/department-catalog')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code, name: { ar: en, en } });
    expect(res.status).toBe(201);
    return data<{ id: string }>(res).id;
  };
  const mkCopy = async (code: string, branchId: string, catalogId: string): Promise<string> => {
    const res = await request(app)
      .post('/api/v1/platform/departments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code, branchId, catalogId });
    expect(res.status).toBe(201);
    return data<{ id: string }>(res).id;
  };
  const reachOf = async (userId: string) => {
    const user = await userService.getById(userId);
    return (await rbacService.getEffectivePermissions(userId, user.security.permissionVersion)).reach;
  };

  it('R1 — a branch grant can reach a second site, and says so by name', async () => {
    const roleId = await seedRole('Follows two sites', ['user.view']);
    const target = await seedUser('r1-target@ecms.local', { branchId: BRANCH_B });

    const res = await postAssignment(
      { userId: target, roleId, scope: 'branch', branchIds: [BRANCH_A] },
      adminToken,
    );
    expect(res.status).toBe(201);
    const dto = data<RoleAssignmentDto>(res);
    // Home first, then what was added — and the home branch is not listed twice.
    expect(dto.branchIds).toEqual([BRANCH_B, BRANCH_A]);
    expect(dto.branches.map((b) => b.name.en)).toEqual(['Branch B', 'HQ']);

    // What the scope filter will read: both branches.
    const reach = await reachOf(target);
    expect(reach.branchIds.sort()).toEqual([BRANCH_A, BRANCH_B].sort());
  });

  it('R2 — a company-wide department grant reaches its copy in every listed site', async () => {
    const movement = await mkCatalog('MOV', 'Movement');
    const inA = await mkCopy('MOV-A', BRANCH_A, movement);
    const inB = await mkCopy('MOV-B', BRANCH_B, movement);
    const roleId = await seedRole('Movement manager', ['user.view']);
    const target = await seedUser('r2-target@ecms.local', { branchId: BRANCH_B, departmentId: inB });

    const res = await postAssignment(
      { userId: target, roleId, scope: 'department', departmentCatalogId: movement, branchIds: [BRANCH_A] },
      adminToken,
    );
    expect(res.status).toBe(201);
    const dto = data<RoleAssignmentDto>(res);
    expect(dto.departmentCatalog?.name.en).toBe('Movement');
    expect(dto.allBranches).toBe(false);

    const reach = await reachOf(target);
    expect(reach.departments.map((d) => d.id).sort()).toEqual([inA, inB].sort());
  });

  it('R3 — «every site» reaches copies that exist in branches the grant never listed', async () => {
    const security = await mkCatalog('SEC', 'Security');
    const inA = await mkCopy('SEC-A', BRANCH_A, security);
    const inB = await mkCopy('SEC-B', BRANCH_B, security);
    const roleId = await seedRole('Security GM', ['user.view']);
    // Placed in NO branch: a general manager need not sit anywhere in particular.
    const target = await seedUser('r3-target@ecms.local');

    const res = await postAssignment(
      { userId: target, roleId, scope: 'department', departmentCatalogId: security, allBranches: true },
      adminToken,
    );
    expect(res.status).toBe(201);
    expect(data<RoleAssignmentDto>(res).allBranches).toBe(true);

    const reach = await reachOf(target);
    expect(reach.departments.map((d) => d.id).sort()).toEqual([inA, inB].sort());
    // A department grant reaches the department in those branches — never the branches as wholes.
    expect(reach.branchIds).toEqual([]);
    expect(reach.departments.map((d) => d.branchId).sort()).toEqual([BRANCH_A, BRANCH_B].sort());
  });

  /** THE CEILING. A branch-scoped granter reaches branch B, so B is all they can pass on. */
  it('R4 — a granter cannot hand out a site their own grants do not reach', async () => {
    const roleId = await seedRole('Reach-limited', ['user.view']);
    const target = await seedUser('r4-target@ecms.local', { branchId: BRANCH_B });

    const beyond = await postAssignment(
      { userId: target, roleId, scope: 'branch', branchIds: [BRANCH_A] },
      branchGranterToken,
    );
    expect(beyond.status).toBe(422);
    expect(errorOf(beyond).message).toContain('do not reach');

    const everywhere = await postAssignment(
      { userId: target, roleId, scope: 'branch', allBranches: true },
      branchGranterToken,
    );
    expect(everywhere.status).toBe(422);
    expect(errorOf(everywhere).message).toContain('organization-wide');
  });

  it('R5 — a site that does not exist is refused rather than granted to nothing', async () => {
    const roleId = await seedRole('Ghost site', ['user.view']);
    const target = await seedUser('r5-target@ecms.local', { branchId: BRANCH_B });
    const res = await postAssignment(
      { userId: target, roleId, scope: 'branch', branchIds: ['650000000000000000000999'] },
      adminToken,
    );
    expect(res.status).toBe(422);
    expect(errorOf(res).message).toContain('Unknown or inactive branch');
  });

  /** The same role — «مدير إدارة» — held for two departments is two grants, not a collision. */
  it('R6 — one role can be granted for two different departments at once', async () => {
    const ops = await mkCatalog('OPS2', 'Ops');
    const fin = await mkCatalog('FIN2', 'Fin');
    const opsB = await mkCopy('OPS2-B', BRANCH_B, ops);
    await mkCopy('FIN2-B', BRANCH_B, fin);
    const roleId = await seedRole('Department manager', ['user.view']);
    const target = await seedUser('r6-target@ecms.local', { branchId: BRANCH_B, departmentId: opsB });

    const first = await postAssignment(
      { userId: target, roleId, scope: 'department', departmentCatalogId: ops },
      adminToken,
    );
    const second = await postAssignment(
      { userId: target, roleId, scope: 'department', departmentCatalogId: fin },
      adminToken,
    );
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
  });

  /** Phase 2: the screens that filter by hand (the roles list joins its holders) read the reach. */
  it('R8 — a holder who reaches a second site sees that site\'s grants in the roles list', async () => {
    const roleId = await seedRole('Two-site role admin', ['role.view', 'user.view']);
    const email = 'r8-holder@ecms.local';
    const holder = await seedUser(email, { branchId: BRANCH_B });
    expect(
      (await postAssignment({ userId: holder, roleId, scope: 'branch', branchIds: [BRANCH_A] }, adminToken))
        .status,
    ).toBe(201);
    const watched = await seedRole('Watched', ['user.view']);
    const inA = await seedUser('r8-in-a@ecms.local', { branchId: BRANCH_A });
    const inB = await seedUser('r8-in-b@ecms.local', { branchId: BRANCH_B });
    expect((await postAssignment({ userId: inA, roleId: watched, scope: 'own' })).status).toBe(201);
    expect((await postAssignment({ userId: inB, roleId: watched, scope: 'own' })).status).toBe(201);

    const view = await listAssignments(`?roleId=${watched}&pageSize=50`, await tokenOf(email));
    expect(view.status).toBe(200);
    const holders = rows<RoleAssignmentDto>(view).map((a) => a.userId);
    expect(holders).toContain(inA);
    expect(holders).toContain(inB);
    expect(pageMeta(view).totalItems).toBe(2);

    // And the fan-out that names recipients by branch finds them for the site they reach.
    const forA = await rbacService.listUserIdsWithPermission('user.view', 'branch', BRANCH_A);
    expect(forA).toContain(holder);
  });

  /** A grant with no reach is byte-for-byte the grant that existed before this feature. */
  it('R7 — a plain grant carries an empty reach and the old single placement', async () => {
    const roleId = await seedRole('Plain', ['user.view']);
    const target = await seedUser('r7-target@ecms.local', { branchId: BRANCH_B });
    const res = await postAssignment({ userId: target, roleId, scope: 'branch' }, adminToken);
    expect(res.status).toBe(201);
    const dto = data<RoleAssignmentDto>(res);
    expect(dto.branchId).toBe(BRANCH_B);
    expect(dto.branchIds).toEqual([]);
    expect(dto.allBranches).toBe(false);
    expect((await reachOf(target)).branchIds).toEqual([]);
  });
});

describe('SA-4 — a service account’s key is never a person’s by default', () => {
  // `itFingerprint.agent` is what a branch server's link account reports with. The Super Admin
  // role tracks the catalog, but not that key: no person holds it unless it is granted on purpose.
  const AGENT = 'itFingerprint.agent';

  // This file's Super Admin starts with the platform and HR keys only; in production it is the
  // boot sync that gives the role the rest of the catalog. Run that sync here, so this block does
  // not depend on an earlier test having run it.
  beforeAll(async () => {
    await rbacService.syncPermissionRegistry([
      ...platformPermissions,
      ...getRegisteredModules().flatMap((m) => m.permissions),
    ]);
  });

  /** An administrator holding `permissionKeys` at `scope`, signed in. */
  const administrator = async (
    email: string,
    permissionKeys: string[],
    scope: 'organization' | 'branch',
  ): Promise<string> => {
    const roleId = await seedRole(`Holds ${email}`, permissionKeys);
    const id = await seedUser(email, scope === 'branch' ? { branchId: BRANCH_A } : {});
    await rbacService.ensureAssignment(id, roleId, scope);
    return tokenOf(email);
  };

  it('the Super Admin role holds the whole catalog except the service-account-only keys', async () => {
    const role = await RoleModel.findById(superAdminRoleId).lean().exec();
    expect(role?.permissionKeys).toContain('itFingerprint.view');
    expect(role?.permissionKeys).not.toContain(AGENT);
    expect(rbacService.superAdminPermissionKeys()).not.toContain(AGENT);
    expect(rbacService.registeredPermissionKeys()).toContain(AGENT);
  });

  it('a Super Admin still builds a link role carrying it and grants it to the link account', async () => {
    const created = await postRole({ name: roleName(), permissionKeys: [AGENT, 'employee.view'] });
    expect(created.status).toBe(201);
    const roleId = data<RoleDto>(created).id;
    const account = await seedUser('svc.link.sa4@ecms.local');
    const granted = await postAssignment({ userId: account, roleId, scope: 'organization' });
    expect(granted.status).toBe(201);
  });

  it('an administrator who does not hold the whole catalog cannot put it in a role, for that reason', async () => {
    const res = await postRole({ name: roleName(), permissionKeys: [AGENT] }, granterToken);
    expect(res.status).toBe(422);
    expect(errorOf(res).message).toContain(AGENT);
    expect(errorOf(res).message).toContain('do not hold');
  });

  // The two edges of "the whole catalog, organization-wide". Each administrator first builds a role
  // with a key they DO hold, so the refusal that follows is about the link key and nothing else.
  it('holding every other key but one is not enough', async () => {
    const keys = rbacService.superAdminPermissionKeys().filter((key) => key !== 'employee.view');
    const token = await administrator('sa4-all-but-one@ecms.local', keys, 'organization');
    const own = await postRole({ name: roleName(), permissionKeys: ['user.view'] }, token);
    expect(own.status).toBe(201);
    const res = await postRole({ name: roleName(), permissionKeys: [AGENT] }, token);
    expect(res.status).toBe(422);
    expect(errorOf(res).message).toContain(AGENT);
  });

  it('holding every other key at branch scope only is not enough', async () => {
    const token = await administrator(
      'sa4-branch-wide@ecms.local',
      rbacService.superAdminPermissionKeys(),
      'branch',
    );
    const own = await postRole({ name: roleName(), permissionKeys: ['user.view'] }, token);
    expect(own.status).toBe(201);
    const res = await postRole({ name: roleName(), permissionKeys: [AGENT] }, token);
    expect(res.status).toBe(422);
    expect(errorOf(res).message).toContain(AGENT);
  });

  it('the catalog marks it, so the role screens can offer it to a Super Admin and keep it out of bulk selection', async () => {
    const res = await request(app)
      .get('/api/v1/platform/permissions')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    const { permissions } = data<PermissionCatalogDto>(res);
    expect(permissions.find((p) => p.key === AGENT)?.serviceAccountOnly).toBe(true);
    expect(permissions.find((p) => p.key === 'itFingerprint.view')?.serviceAccountOnly).toBe(false);
    expect(permissions.filter((p) => p.serviceAccountOnly === true).map((p) => p.key)).toEqual([
      AGENT,
    ]);
  });
});

// Bringing «إرجاع إلى مرحلة سابقة» back to the candidate page is only half the job: the button is
// behind `applicantReturn.execute`, and the key is granted to no role, so somebody has to be able
// to hand it out from Settings → Roles. Break-glass changes how a key is BADGED and audited, not
// whether an administrator may grant it — and this is the test that says so, because «make it
// assignable if it is not» is otherwise a question answered by reading code.
describe('«إرجاع إلى مرحلة سابقة» can be granted from the roles screen', () => {
  const KEY = 'applicantReturn.execute';

  it('is in the catalog the roles screen reads, flagged break-glass and filed under a page', async () => {
    const res = await request(app)
      .get('/api/v1/platform/permissions')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    const { permissions, pages } = data<PermissionCatalogDto>(res);
    const found = permissions.find((p) => p.key === KEY);
    expect(found, `${KEY} is missing from the catalog — the roles screen cannot offer it`).toBeDefined();
    // Badged, not hidden: the matrix shows «صلاحية استثنائية» beside it so the grant is a choice.
    expect(found?.breakGlass).toBe(true);
    // Filed under a page, or it lands in the unassigned pile at the bottom of the tree.
    expect(found?.pageId).not.toBeNull();
    expect(pages.map((p) => p.id)).toContain(found?.pageId);
  });

  it('goes onto an ordinary role and from there onto a person', async () => {
    const roleId = await seedRole('Recruitment supervisor (return)', ['applicant.view', KEY]);
    const stored = await roleRepository.getById(roleId);
    expect(stored.permissionKeys).toContain(KEY);

    const target = await seedUser('return-key-holder@ecms.local');
    const res = await postAssignment({ userId: target, roleId, scope: 'organization' });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
  });
});
