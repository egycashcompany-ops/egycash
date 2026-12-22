// Production does not boot without a usable secret store (DB-4, owner approval 2026-12-15): the
// rule on the real platform-crypto store, with synthetic key rings, and its place in the api's
// boot.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

const { env } = await import('../../infrastructure/config/env');
const { cryptoService } = await import('../crypto');
const { assertSecretStoreUsable, platformCryptoStore, secretStoreBootProblem } =
  await import('./index');

const settings = env as unknown as {
  PLATFORM_ENCRYPTION_KEYS: string;
  PLATFORM_ENCRYPTION_ACTIVE_KEY: string;
};
const original = {
  keys: settings.PLATFORM_ENCRYPTION_KEYS,
  active: settings.PLATFORM_ENCRYPTION_ACTIVE_KEY,
};
const KEY_A = Buffer.alloc(32, 7).toString('base64');

const useKeys = (keys: string, active: string): void => {
  settings.PLATFORM_ENCRYPTION_KEYS = keys;
  settings.PLATFORM_ENCRYPTION_ACTIVE_KEY = active;
  cryptoService.resetKeyRing();
};

const store = platformCryptoStore;

beforeEach(() => useKeys(`a:${KEY_A}`, 'a'));
afterAll(() => useKeys(original.keys, original.active));

describe('secretStoreBootProblem', () => {
  it('lets production boot when the active key is in the ring', () => {
    expect(secretStoreBootProblem({ nodeEnv: 'production', store })).toBeNull();
    expect(() => assertSecretStoreUsable({ nodeEnv: 'production', store })).not.toThrow();
  });

  it.each([
    ['the active key is not in the ring', `a:${KEY_A}`, 'b'],
    ['the ring is empty', '', 'a'],
    ['the active key is not 32 bytes', `a:${Buffer.alloc(16, 7).toString('base64')}`, 'a'],
  ])('refuses production when %s', (_label, keys, active) => {
    useKeys(keys, active);
    const problem = secretStoreBootProblem({ nodeEnv: 'production', store });
    expect(problem).toMatch(/^the secret store 'platformCrypto' has no usable key/);
    expect(problem).toContain('PLATFORM_ENCRYPTION_ACTIVE_KEY');
    // It names the variables to set, never a key.
    expect(problem).not.toContain(KEY_A);
    expect(() => assertSecretStoreUsable({ nodeEnv: 'production', store })).toThrow(problem ?? '');
  });

  it('leaves development and test alone, an unusable store included', () => {
    useKeys(`a:${KEY_A}`, 'missing');
    for (const nodeEnv of ['development', 'test']) {
      expect(secretStoreBootProblem({ nodeEnv, store })).toBeNull();
      expect(() => assertSecretStoreUsable({ nodeEnv, store })).not.toThrow();
    }
  });
});

describe('the api’s boot', () => {
  const API_ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..');
  const code = (path: string): string =>
    readFileSync(join(API_ROOT, path), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');

  it('checks the store before it boots anything, so a refused deploy writes nothing and never listens', () => {
    const server = code('src/server.ts');
    const check = server.indexOf(
      'assertSecretStoreUsable({ nodeEnv: env.NODE_ENV, store: platformCryptoStore });',
    );
    expect(check).toBeGreaterThan(-1);
    expect(check).toBeLessThan(server.indexOf('await bootPlatform('));
    expect(check).toBeLessThan(server.indexOf('app.listen('));
    // The store checked is the one the boot registers.
    expect(code('src/platform/kernel/bootstrap.ts')).toContain(
      'setSecretStore(platformCryptoStore);',
    );
  });
});
