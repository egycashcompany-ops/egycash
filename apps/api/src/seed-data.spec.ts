// The seed in PRODUCTION (security remediation, 2026-12): it refuses the published dev passwords
// before it writes anything, and it never turns two-step sign-in enforcement off there. The
// development behaviour — every seeded login usable without an authenticator — is unchanged and is
// covered end to end by tests/integration/auth-seed-login.spec.ts; this file mocks the services so
// it can run the seed as production without a production database.
import { SettingKeys } from '@ecms/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as EnvModule from './infrastructure/config/env';

const state = vi.hoisted(() => ({
  env: {
    NODE_ENV: 'production',
    SEED_ADMIN_EMAIL: 'admin@ecms.local',
    SEED_ADMIN_PASSWORD: '',
    SEED_HR_EMAIL: 'hr@ecms.local',
    SEED_HR_PASSWORD: '',
    HR_ONLY_USER_IDENTIFIERS: '',
    HR_ONLY_ALLOW_NAME_IDENTIFIERS: false,
  },
  isProduction: true,
}));

vi.mock('./infrastructure/config/env', async (importOriginal) => {
  const actual = await importOriginal<typeof EnvModule>();
  return {
    ...actual,
    get env() {
      return state.env;
    },
    get isProduction() {
      return state.isProduction;
    },
  };
});

const services = vi.hoisted(() => ({
  ensureSystemRole: vi.fn(async () => ({ _id: 'role-id' })),
  superAdminPermissionKeys: vi.fn(() => []),
  ensureAssignment: vi.fn(async () => undefined),
  findByEmail: vi.fn(async () => null),
  create: vi.fn(async () => ({ user: { _id: 'user-id' } })),
  setPassword: vi.fn(async () => undefined),
  forceActivate: vi.fn(async () => undefined),
  setSetting: vi.fn(async () => undefined),
  ensureCategory: vi.fn(async () => undefined),
  seedNavigation: vi.fn(async () => undefined),
  seedSections: vi.fn(async () => undefined),
  reconcile: vi.fn(async () => undefined),
}));

vi.mock('./platform/rbac', () => ({
  rbacService: {
    ensureSystemRole: services.ensureSystemRole,
    superAdminPermissionKeys: services.superAdminPermissionKeys,
    ensureAssignment: services.ensureAssignment,
  },
}));
vi.mock('./platform/users', () => ({
  userService: {
    findByEmail: services.findByEmail,
    create: services.create,
    setPassword: services.setPassword,
    forceActivate: services.forceActivate,
  },
}));
vi.mock('./platform/settings', () => ({ settingsService: { set: services.setSetting } }));
vi.mock('./platform/files', () => ({ fileCategoryService: { ensure: services.ensureCategory } }));
vi.mock('./seed-navigation', () => ({ seedBootstrapNavigation: services.seedNavigation }));
vi.mock('./seed-application-sections', () => ({
  seedApplicationSections: services.seedSections,
}));
vi.mock('./hr-only-access', () => ({
  parseIdentifierList: () => [],
  reconcileHrOnlyUsers: services.reconcile,
}));

const { seedDevData } = await import('./seed-data');
const { PUBLISHED_SEED_PASSWORDS } = await import('./infrastructure/config/env');

const totpWrites = (): unknown[] =>
  services.setSetting.mock.calls.filter(
    (call: unknown[]) =>
      (call[1] as { key?: string } | undefined)?.key === SettingKeys.TotpEnforcedForPrivileged,
  );

beforeEach(() => {
  for (const mock of Object.values(services)) mock.mockClear();
  state.isProduction = true;
  state.env.NODE_ENV = 'production';
  state.env.SEED_ADMIN_PASSWORD = 'Own-admin-pass#1';
  state.env.SEED_HR_PASSWORD = 'Own-hr-pass#2';
});

describe('seedDevData in production', () => {
  it('refuses the published dev passwords before it writes anything', async () => {
    state.env.SEED_ADMIN_PASSWORD = PUBLISHED_SEED_PASSWORDS.admin;
    state.env.SEED_HR_PASSWORD = PUBLISHED_SEED_PASSWORDS.hr;
    await expect(seedDevData()).rejects.toThrow(/published in the repository/);
    expect(services.ensureSystemRole).not.toHaveBeenCalled();
    expect(services.create).not.toHaveBeenCalled();
    expect(services.setPassword).not.toHaveBeenCalled();
    expect(services.setSetting).not.toHaveBeenCalled();
  });

  it('refuses one published password too', async () => {
    state.env.SEED_HR_PASSWORD = PUBLISHED_SEED_PASSWORDS.hr;
    await expect(seedDevData()).rejects.toThrow(/SEED_HR_PASSWORD/);
    expect(services.create).not.toHaveBeenCalled();
  });

  it('seeds with passwords of its own and never turns two-step sign-in enforcement off', async () => {
    await seedDevData();
    expect(services.setPassword).toHaveBeenCalledWith(
      'user-id',
      'Own-admin-pass#1',
      'passwordReset',
    );
    expect(services.setPassword).toHaveBeenCalledWith('user-id', 'Own-hr-pass#2', 'passwordReset');
    expect(totpWrites()).toEqual([]);
  });
});

describe('seedDevData outside production', () => {
  it('keeps the dev-login convenience: the dev passwords work and enforcement is relaxed', async () => {
    state.isProduction = false;
    state.env.NODE_ENV = 'development';
    state.env.SEED_ADMIN_PASSWORD = PUBLISHED_SEED_PASSWORDS.admin;
    state.env.SEED_HR_PASSWORD = PUBLISHED_SEED_PASSWORDS.hr;
    await seedDevData();
    expect(totpWrites()).toHaveLength(1);
    expect(totpWrites()[0]).toEqual([
      expect.anything(),
      { key: SettingKeys.TotpEnforcedForPrivileged, scope: 'organization', value: false },
    ]);
  });
});
