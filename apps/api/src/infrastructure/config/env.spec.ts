// The environment's two security-remediation rules (2026-12): the seed never runs in production
// with the published dev passwords, and no staff address is a code default any more.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PUBLISHED_SEED_PASSWORDS, assertSeedPasswordsUsable, seedPasswordProblem } from './env';

const own = { adminPassword: 'Own-admin-pass#1', hrPassword: 'Own-hr-pass#2' };

describe('seedPasswordProblem — production is never seeded with a published password', () => {
  it('leaves development and test alone, dev defaults included', () => {
    for (const nodeEnv of ['development', 'test']) {
      expect(
        seedPasswordProblem({
          nodeEnv,
          adminPassword: PUBLISHED_SEED_PASSWORDS.admin,
          hrPassword: PUBLISHED_SEED_PASSWORDS.hr,
        }),
      ).toBeNull();
    }
  });

  it('refuses production with either published password, naming the variable to set', () => {
    expect(
      seedPasswordProblem({
        nodeEnv: 'production',
        adminPassword: PUBLISHED_SEED_PASSWORDS.admin,
        hrPassword: own.hrPassword,
      }),
    ).toMatch(/^SEED_ADMIN_PASSWORD must be set/);
    expect(
      seedPasswordProblem({
        nodeEnv: 'production',
        adminPassword: own.adminPassword,
        hrPassword: PUBLISHED_SEED_PASSWORDS.hr,
      }),
    ).toMatch(/^SEED_HR_PASSWORD must be set/);
    // Either published value in either variable: swapping them is no way round it.
    expect(
      seedPasswordProblem({
        nodeEnv: 'production',
        adminPassword: PUBLISHED_SEED_PASSWORDS.hr,
        hrPassword: PUBLISHED_SEED_PASSWORDS.admin,
      }),
    ).toMatch(/SEED_ADMIN_PASSWORD and SEED_HR_PASSWORD must be set/);
  });

  it('refuses production with one password for both accounts', () => {
    expect(
      seedPasswordProblem({
        nodeEnv: 'production',
        adminPassword: own.adminPassword,
        hrPassword: own.adminPassword,
      }),
    ).toMatch(/must differ/);
  });

  it('lets production seed with two passwords of its own', () => {
    expect(seedPasswordProblem({ nodeEnv: 'production', ...own })).toBeNull();
    expect(() => assertSeedPasswordsUsable({ nodeEnv: 'production', ...own })).not.toThrow();
    expect(() =>
      assertSeedPasswordsUsable({
        nodeEnv: 'production',
        adminPassword: PUBLISHED_SEED_PASSWORDS.admin,
        hrPassword: own.hrPassword,
      }),
    ).toThrow(/published in the repository/);
  });
});

describe('HR_ONLY_USER_IDENTIFIERS', () => {
  const saved = process.env.HR_ONLY_USER_IDENTIFIERS;
  afterEach(() => {
    if (saved === undefined) delete process.env.HR_ONLY_USER_IDENTIFIERS;
    else process.env.HR_ONLY_USER_IDENTIFIERS = saved;
    vi.resetModules();
  });

  it('is empty unless the deployment sets it — no address is a code default', async () => {
    delete process.env.HR_ONLY_USER_IDENTIFIERS;
    vi.resetModules();
    const { env } = await import('./env');
    expect(env.HR_ONLY_USER_IDENTIFIERS).toBe('');
  });

  it('reads the deployment variable when it is set', async () => {
    process.env.HR_ONLY_USER_IDENTIFIERS = 'hr.one@ecms.local, hr.two@ecms.local';
    vi.resetModules();
    const { env } = await import('./env');
    expect(env.HR_ONLY_USER_IDENTIFIERS).toBe('hr.one@ecms.local, hr.two@ecms.local');
  });
});

describe("MONGO_QUERY_TIME_LIMIT_MS — the api's ceiling on one database read", () => {
  const saved = process.env.MONGO_QUERY_TIME_LIMIT_MS;
  afterEach(() => {
    if (saved === undefined) delete process.env.MONGO_QUERY_TIME_LIMIT_MS;
    else process.env.MONGO_QUERY_TIME_LIMIT_MS = saved;
    vi.resetModules();
  });

  it('is 30 seconds unless the deployment sets it', async () => {
    delete process.env.MONGO_QUERY_TIME_LIMIT_MS;
    vi.resetModules();
    const { env } = await import('./env');
    expect(env.MONGO_QUERY_TIME_LIMIT_MS).toBe(30_000);
  });

  it('reads 0, which turns the ceiling off', async () => {
    process.env.MONGO_QUERY_TIME_LIMIT_MS = '0';
    vi.resetModules();
    const { env } = await import('./env');
    expect(env.MONGO_QUERY_TIME_LIMIT_MS).toBe(0);
  });

  it('fails the boot on a negative, a fraction or more than ten minutes', async () => {
    for (const value of ['-1', '1.5', '600001']) {
      process.env.MONGO_QUERY_TIME_LIMIT_MS = value;
      vi.resetModules();
      await expect(import('./env'), value).rejects.toThrow(/MONGO_QUERY_TIME_LIMIT_MS/);
    }
  });
});
