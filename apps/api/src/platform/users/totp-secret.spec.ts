// The TOTP secret at rest (DB-4, step 1 of 2): the contexts, the refusal to store without a key,
// the reader's order (the plaintext while it is still written, the ref when it is not, a server
// error when neither is usable), the pending enrolment value, the boot's sealing and the nightly
// re-wrap.
//
// Real: the platform crypto store, on a key ring of the test's own (synthetic keys, synthetic
// secrets). Stubbed: the users collection, so what the backfill and the sweep ask of it — the
// filters, the compare-and-set, `timestamps: false` — is what is checked. Logs are silent under
// test, so what they would carry is read from a spy.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Types } from 'mongoose';
import { authenticator } from 'otplib';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ErrorCodes, type SecretRef } from '@ecms/contracts';
import type * as UserModelModule from './user.model';

const model = vi.hoisted(() => ({ find: vi.fn(), updateOne: vi.fn() }));

vi.mock('./user.model', async (importOriginal) => ({
  ...(await importOriginal<typeof UserModelModule>()),
  UserModel: model,
}));

const { env } = await import('../../infrastructure/config/env');
const { logger } = await import('../../infrastructure/logging/logger');
const { cryptoService } = await import('../crypto');
const { platformCryptoStore, resetSecretStore, setSecretStore } = await import('../secrets');
const { sealedTotpFilter } = await import('./user.model');
const {
  hasTotpSecret,
  openPendingTotpSecret,
  pendingTotpContext,
  rotateTotpSecretKeys,
  sealLegacyTotpSecrets,
  sealPendingTotpSecret,
  sealTotpSecret,
  totpSecretContext,
  totpSecretOf,
} = await import('./totp-secret');

const settings = env as unknown as {
  PLATFORM_ENCRYPTION_KEYS: string;
  PLATFORM_ENCRYPTION_ACTIVE_KEY: string;
};
const original = {
  keys: settings.PLATFORM_ENCRYPTION_KEYS,
  active: settings.PLATFORM_ENCRYPTION_ACTIVE_KEY,
};
const KEY_A = Buffer.alloc(32, 7).toString('base64');
const KEY_B = Buffer.alloc(32, 9).toString('base64');

const useKeys = (keys: string, active: string): void => {
  settings.PLATFORM_ENCRYPTION_KEYS = keys;
  settings.PLATFORM_ENCRYPTION_ACTIVE_KEY = active;
  cryptoService.resetKeyRing();
};

/** A Mongoose query as the code under test chains it. */
const chain = <T>(result: T) => {
  const query = {
    sort: vi.fn(() => query),
    limit: vi.fn(() => query),
    lean: vi.fn(() => query),
    exec: vi.fn(async () => result),
  };
  return query;
};

const account = (totp: { secret?: string | null; secretRef?: SecretRef | null }) => ({
  _id: new Types.ObjectId(),
  security: { totp },
});

/** Everything the logger spies saw, as one string — to show no secret reached it. */
const logged = (...spies: { mock: { calls: unknown[][] } }[]): string =>
  JSON.stringify(spies.flatMap((spy) => spy.mock.calls));

const codeOf = async (promise: Promise<unknown>): Promise<string> => {
  try {
    await promise;
  } catch (error) {
    return (error as { code: string }).code;
  }
  throw new Error('expected a refusal');
};

let warn: ReturnType<typeof vi.spyOn>;
let error: ReturnType<typeof vi.spyOn>;
let info: ReturnType<typeof vi.spyOn>;

beforeAll(() => setSecretStore(platformCryptoStore));
afterAll(() => {
  resetSecretStore();
  useKeys(original.keys, original.active);
});

beforeEach(() => {
  vi.clearAllMocks();
  useKeys(`a:${KEY_A}`, 'a');
  warn = vi.spyOn(logger, 'warn');
  error = vi.spyOn(logger, 'error');
  info = vi.spyOn(logger, 'info');
});
afterEach(() => vi.resetAllMocks().restoreAllMocks());

describe('the contexts', () => {
  it('name the account and the field, the pending enrolment apart', () => {
    expect(totpSecretContext('66a1b2c3d4e5f60718293a4b')).toBe(
      'users:66a1b2c3d4e5f60718293a4b:security.totp.secret',
    );
    expect(pendingTotpContext('66a1b2c3d4e5f60718293a4b')).toBe(
      'users:66a1b2c3d4e5f60718293a4b:security.totp.pending',
    );
  });
});

describe('sealing', () => {
  it('seals under the account’s context, on the active key', async () => {
    const user = account({});
    const secret = authenticator.generateSecret();
    const ref = await sealTotpSecret(String(user._id), secret);
    expect(ref).toMatchObject({ provider: 'platformCrypto', keyId: 'a' });
    expect(JSON.stringify(ref)).not.toContain(secret);
    expect(await platformCryptoStore.open(ref, totpSecretContext(String(user._id)))).toBe(secret);
  });

  it('refuses rather than storing anything when the store has no usable key', async () => {
    useKeys(`a:${KEY_A}`, 'missing');
    const seal = vi.spyOn(platformCryptoStore, 'seal');
    const id = String(new Types.ObjectId());
    expect(await codeOf(sealTotpSecret(id, authenticator.generateSecret()))).toBe(
      ErrorCodes.BUSINESS_RULE_VIOLATION,
    );
    expect(await codeOf(sealPendingTotpSecret(id, authenticator.generateSecret()))).toBe(
      ErrorCodes.BUSINESS_RULE_VIOLATION,
    );
    expect(seal).not.toHaveBeenCalled();
  });
});

describe('hasTotpSecret — presence in either form, nothing opened', () => {
  it('counts a plaintext or a ref, and neither an empty, null or absent one', async () => {
    const ref = await sealTotpSecret(String(new Types.ObjectId()), authenticator.generateSecret());
    expect(hasTotpSecret({ secret: 'JBSWY3DPEHPK3PXP' })).toBe(true);
    expect(hasTotpSecret({ secretRef: ref })).toBe(true);
    expect(hasTotpSecret({ secret: null, secretRef: ref })).toBe(true);
    expect(hasTotpSecret({ secret: null, secretRef: null })).toBe(false);
    expect(hasTotpSecret({ secret: '' })).toBe(false);
    expect(hasTotpSecret({})).toBe(false);
  });
});

describe('totpSecretOf — the reader', () => {
  it('returns a legacy plaintext without opening anything', async () => {
    const open = vi.spyOn(platformCryptoStore, 'open');
    const secret = authenticator.generateSecret();
    expect(await totpSecretOf(account({ secret, secretRef: null }))).toBe(secret);
    expect(await totpSecretOf(account({ secret }))).toBe(secret);
    expect(open).not.toHaveBeenCalled();
  });

  it('opens a sealed-only secret', async () => {
    const user = account({});
    const secret = authenticator.generateSecret();
    user.security.totp = {
      secret: null,
      secretRef: await sealTotpSecret(String(user._id), secret),
    };
    expect(await totpSecretOf(user)).toBe(secret);
  });

  it('opens the ref when the plaintext is ABSENT — what step 2 leaves, so going back to step 1 signs in', async () => {
    const user = account({});
    const secret = authenticator.generateSecret();
    user.security.totp = { secretRef: await sealTotpSecret(String(user._id), secret) };
    expect('secret' in user.security.totp).toBe(false);
    expect(await totpSecretOf(user)).toBe(secret);
  });

  it('uses the plaintext when both match, and says nothing', async () => {
    const user = account({});
    const secret = authenticator.generateSecret();
    user.security.totp = { secret, secretRef: await sealTotpSecret(String(user._id), secret) };
    const open = vi.spyOn(platformCryptoStore, 'open');
    expect(await totpSecretOf(user)).toBe(secret);
    expect(open).toHaveBeenCalledTimes(1);
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it('uses the plaintext when the two differ, with a warning that carries no value', async () => {
    const user = account({});
    const plaintext = authenticator.generateSecret();
    const sealed = authenticator.generateSecret();
    const ref = await sealTotpSecret(String(user._id), sealed);
    user.security.totp = { secret: plaintext, secretRef: ref };
    expect(await totpSecretOf(user)).toBe(plaintext);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toEqual({
      userId: String(user._id),
      keyId: 'a',
      outcome: 'mismatch',
    });
    const seen = logged(warn, error, info);
    expect(seen).not.toContain(plaintext);
    expect(seen).not.toContain(sealed);
    expect(seen).not.toContain(JSON.stringify(ref.ref));
  });

  it('uses the plaintext when the ref beside it will not open, with a warning', async () => {
    const user = account({});
    const secret = authenticator.generateSecret();
    // Sealed for another account: the context does not match.
    const moved = await sealTotpSecret(String(new Types.ObjectId()), secret);
    user.security.totp = { secret, secretRef: moved };
    expect(await totpSecretOf(user)).toBe(secret);
    expect(warn.mock.calls[0]?.[0]).toMatchObject({ outcome: 'unopenable', keyId: 'a' });
    expect(logged(warn, error, info)).not.toContain(secret);
  });

  it('answers INTERNAL for a ref moved from another account with no plaintext, logging no value', async () => {
    const user = account({});
    const secret = authenticator.generateSecret();
    const moved = await sealTotpSecret(String(new Types.ObjectId()), secret);
    user.security.totp = { secret: null, secretRef: moved };
    expect(await codeOf(totpSecretOf(user))).toBe(ErrorCodes.INTERNAL);
    expect(error).toHaveBeenCalledTimes(1);
    expect(error.mock.calls[0]?.[0]).toEqual({
      userId: String(user._id),
      provider: 'platformCrypto',
      keyId: 'a',
      err: 'DecryptionError',
    });
    const seen = logged(warn, error, info);
    expect(seen).not.toContain(secret);
    expect(seen).not.toContain(JSON.stringify(moved.ref));
  });

  it('answers INTERNAL for a ref on a key no longer in the ring', async () => {
    const user = account({});
    useKeys(`a:${KEY_A},b:${KEY_B}`, 'b');
    const ref = await sealTotpSecret(String(user._id), authenticator.generateSecret());
    useKeys(`a:${KEY_A}`, 'a');
    user.security.totp = { secretRef: ref };
    expect(await codeOf(totpSecretOf(user))).toBe(ErrorCodes.INTERNAL);
    expect(error.mock.calls[0]?.[0]).toMatchObject({ keyId: 'b', err: 'DecryptionError' });
  });

  it('answers INTERNAL when there is no copy at all — never "no TOTP"', async () => {
    for (const totp of [{}, { secret: null, secretRef: null }, { secret: '' }]) {
      error.mockClear();
      expect(await codeOf(totpSecretOf(account(totp))), JSON.stringify(totp)).toBe(
        ErrorCodes.INTERNAL,
      );
      expect(error.mock.calls[0]?.[0]).toMatchObject({ outcome: 'missing' });
    }
  });
});

describe('the pending enrolment value in the cache', () => {
  it('is the secret sealed under the pending context, as JSON, and opens back', async () => {
    const id = String(new Types.ObjectId());
    const secret = authenticator.generateSecret();
    const cached = await sealPendingTotpSecret(id, secret);
    expect(cached.startsWith('{')).toBe(true);
    expect(cached).not.toContain(secret);
    expect(await openPendingTotpSecret(id, cached)).toBe(secret);
    // Not the account's own context: a pending value is no stored secret.
    const ref = JSON.parse(cached) as SecretRef;
    await expect(platformCryptoStore.open(ref, totpSecretContext(id))).rejects.toThrow();
  });

  it('takes a plaintext the release before wrote during the deploy overlap as it is', async () => {
    const open = vi.spyOn(platformCryptoStore, 'open');
    const secret = authenticator.generateSecret();
    expect(await openPendingTotpSecret(String(new Types.ObjectId()), secret)).toBe(secret);
    expect(open).not.toHaveBeenCalled();
  });

  it('answers INTERNAL for a value sealed for another account, or that is not a ref', async () => {
    const secret = authenticator.generateSecret();
    const cached = await sealPendingTotpSecret(String(new Types.ObjectId()), secret);
    expect(await codeOf(openPendingTotpSecret(String(new Types.ObjectId()), cached))).toBe(
      ErrorCodes.INTERNAL,
    );
    expect(await codeOf(openPendingTotpSecret(String(new Types.ObjectId()), '{"x":1}'))).toBe(
      ErrorCodes.INTERNAL,
    );
    expect(logged(warn, error, info)).not.toContain(secret);
  });
});

describe('sealLegacyTotpSecrets — the boot’s sealing', () => {
  const legacyRow = () => ({
    _id: new Types.ObjectId(),
    security: { totp: { secret: authenticator.generateSecret() } },
  });

  it('asks for the plaintext-only rows, deleted ones included, and names no plaintext in any filter or update', async () => {
    const rows = [legacyRow(), legacyRow()];
    model.find.mockReturnValueOnce(chain(rows));
    model.updateOne.mockReturnValue(chain({ modifiedCount: 1 }));

    expect(await sealLegacyTotpSecrets()).toEqual({ scanned: 2, sealed: 2, raced: 0, failed: 0 });

    expect(model.find).toHaveBeenCalledWith(
      {
        'security.totp.secret': { $type: 'string', $ne: '' },
        'security.totp.secretRef': null,
      },
      { 'security.totp.secret': 1 },
    );
    expect(JSON.stringify(model.find.mock.calls[0]?.[0])).not.toContain('isDeleted');
    for (const [index, row] of rows.entries()) {
      const [filter, update, options] = model.updateOne.mock.calls[index] ?? [];
      expect(filter).toEqual({
        _id: row._id,
        'security.totp.secret': { $type: 'string' },
        'security.totp.secretRef': null,
      });
      expect(options).toEqual({ timestamps: false });
      const ref = (update as { $set: { 'security.totp.secretRef': SecretRef } }).$set[
        'security.totp.secretRef'
      ];
      expect(Object.keys((update as Record<string, unknown>).$set as object)).toEqual([
        'security.totp.secretRef',
      ]);
      // The ref written opens, under this account's context, to the plaintext it read.
      expect(await platformCryptoStore.open(ref, totpSecretContext(String(row._id)))).toBe(
        row.security.totp.secret,
      );
      const asked = JSON.stringify([filter, update, options]);
      for (const other of rows) expect(asked).not.toContain(other.security.totp.secret);
    }
    // Counts and the key only.
    expect(info).toHaveBeenCalledTimes(1);
    expect(info.mock.calls[0]?.[0]).toEqual({
      scanned: 2,
      sealed: 2,
      raced: 0,
      failed: 0,
      keyId: 'a',
    });
    for (const row of rows)
      expect(logged(warn, error, info)).not.toContain(row.security.totp.secret);
  });

  it('counts a row changed meanwhile as raced, and one that would not seal as failed, and goes on', async () => {
    const rows = [legacyRow(), legacyRow(), legacyRow()];
    model.find.mockReturnValueOnce(chain(rows));
    model.updateOne
      .mockReturnValueOnce(chain({ modifiedCount: 0 }))
      .mockReturnValueOnce(chain({ modifiedCount: 1 }));
    const seal = vi.spyOn(platformCryptoStore, 'seal');
    seal.mockRejectedValueOnce(new Error('synthetic seal failure'));
    expect(await sealLegacyTotpSecrets()).toEqual({ scanned: 3, sealed: 1, raced: 1, failed: 1 });
    expect(model.updateOne).toHaveBeenCalledTimes(2);
  });

  it('pages by _id until a batch comes back short', async () => {
    const rows = [legacyRow(), legacyRow(), legacyRow()];
    model.find
      .mockReturnValueOnce(chain(rows.slice(0, 2)))
      .mockReturnValueOnce(chain(rows.slice(2)));
    model.updateOne.mockReturnValue(chain({ modifiedCount: 1 }));
    expect(await sealLegacyTotpSecrets(2)).toEqual({ scanned: 3, sealed: 3, raced: 0, failed: 0 });
    expect(model.find).toHaveBeenCalledTimes(2);
    expect(model.find.mock.calls[1]?.[0]).toMatchObject({ _id: { $gt: rows[1]?._id } });
  });

  it('logs nothing on a database with nothing to seal, and reads nothing without a usable key', async () => {
    model.find.mockReturnValueOnce(chain([]));
    expect(await sealLegacyTotpSecrets()).toEqual({ scanned: 0, sealed: 0, raced: 0, failed: 0 });
    expect(info).not.toHaveBeenCalled();

    useKeys(`a:${KEY_A}`, 'missing');
    model.find.mockClear();
    expect(await sealLegacyTotpSecrets()).toEqual({ scanned: 0, sealed: 0, raced: 0, failed: 0 });
    expect(model.find).not.toHaveBeenCalled();
  });
});

describe('rotateTotpSecretKeys — the nightly re-wrap (DEC-33)', () => {
  /** A row sealed on key `a`, read back as the sweep projects it. */
  const sealedRow = async () => {
    const _id = new Types.ObjectId();
    const secret = authenticator.generateSecret();
    const ref = await sealTotpSecret(String(_id), secret);
    return { secret, row: { _id, security: { totp: { secretRef: ref } } } };
  };

  it('asks for every sealed secret off the current key — deleted accounts included — and re-wraps under a compare-and-set on the key and the wrapped data key', async () => {
    const { secret, row } = await sealedRow();
    useKeys(`a:${KEY_A},b:${KEY_B}`, 'b');
    model.find.mockReturnValueOnce(chain([row]));
    model.updateOne.mockReturnValue(chain({ modifiedCount: 1 }));

    expect(await rotateTotpSecretKeys()).toEqual({ rotated: 1, failed: 0 });

    const [query, projection] = model.find.mock.calls[0] ?? [];
    expect(query).toEqual({
      ...sealedTotpFilter(),
      'security.totp.secretRef.keyId': { $ne: 'b' },
    });
    expect(projection).toEqual({ 'security.totp.secretRef': 1 });
    expect(JSON.stringify(query)).not.toContain('isDeleted');

    const read = row.security.totp.secretRef;
    const [filter, update, options] = model.updateOne.mock.calls[0] ?? [];
    expect(filter).toEqual({
      _id: row._id,
      'security.totp.secretRef.keyId': 'a',
      'security.totp.secretRef.ref.wrappedKey': (read.ref as { wrappedKey: string }).wrappedKey,
    });
    expect(options).toEqual({ timestamps: false });
    const next = (update as { $set: { 'security.totp.secretRef': SecretRef } }).$set[
      'security.totp.secretRef'
    ];
    expect(next.keyId).toBe('b');
    expect(await platformCryptoStore.open(next, totpSecretContext(String(row._id)))).toBe(secret);
    expect(info.mock.calls[0]?.[0]).toEqual({
      provider: 'platformCrypto',
      currentKeyId: 'b',
      rotated: 1,
      failed: 0,
    });
    expect(logged(warn, error, info)).not.toContain(secret);
  });

  it('counts a ref on a key already gone, and one changed meanwhile, never throws, and goes on', async () => {
    useKeys(`a:${KEY_A},c:${KEY_B}`, 'c');
    const gone = await sealedRow();
    useKeys(`a:${KEY_A},b:${KEY_B}`, 'a');
    const raced = await sealedRow();
    const fine = await sealedRow();
    useKeys(`a:${KEY_A},b:${KEY_B}`, 'b');
    model.find.mockReturnValueOnce(chain([gone.row, raced.row, fine.row]));
    model.updateOne
      .mockReturnValueOnce(chain({ modifiedCount: 0 }))
      .mockReturnValueOnce(chain({ modifiedCount: 1 }));
    expect(await rotateTotpSecretKeys()).toEqual({ rotated: 1, failed: 2 });
    // The row on the dropped key was never written; the other two were.
    expect(model.updateOne).toHaveBeenCalledTimes(2);
  });

  it('reaches every stale row in one run: it pages by _id past a row that fails', async () => {
    const rows = await Promise.all([sealedRow(), sealedRow(), sealedRow()]);
    useKeys(`a:${KEY_A},b:${KEY_B}`, 'b');
    model.find
      .mockReturnValueOnce(chain([rows[0]?.row, rows[1]?.row]))
      .mockReturnValueOnce(chain([rows[2]?.row]));
    model.updateOne
      .mockReturnValueOnce(chain({ modifiedCount: 0 }))
      .mockReturnValue(chain({ modifiedCount: 1 }));
    expect(await rotateTotpSecretKeys(2)).toEqual({ rotated: 2, failed: 1 });
    expect(model.find).toHaveBeenCalledTimes(2);
    expect(model.find.mock.calls[1]?.[0]).toMatchObject({ _id: { $gt: rows[1]?.row._id } });
  });

  it('logs a clean pass as zeros, and does nothing on a store ECMS does not rotate', async () => {
    model.find.mockReturnValueOnce(chain([]));
    expect(await rotateTotpSecretKeys()).toEqual({ rotated: 0, failed: 0 });
    expect(info.mock.calls[0]?.[0]).toMatchObject({ rotated: 0, failed: 0, currentKeyId: 'a' });

    model.find.mockClear();
    const status = vi.spyOn(platformCryptoStore, 'status').mockReturnValue({
      provider: 'vault',
      available: true,
      rotatable: false,
      currentKeyId: null,
    });
    const rewrap = vi.spyOn(platformCryptoStore, 'rewrap');
    expect(await rotateTotpSecretKeys()).toEqual({ rotated: 0, failed: 0 });
    expect(warn).not.toHaveBeenCalled();
    status.mockReturnValue({
      provider: 'platformCrypto',
      available: false,
      rotatable: true,
      currentKeyId: null,
    });
    expect(await rotateTotpSecretKeys()).toEqual({ rotated: 0, failed: 0 });
    // No usable key is said out loud: a silent night would read as a clean one.
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[1]).toContain('no usable key');
    expect(model.find).not.toHaveBeenCalled();
    expect(rewrap).not.toHaveBeenCalled();
  });
});

describe('where they run', () => {
  const API_ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..');
  const code = (path: string): string =>
    readFileSync(join(API_ROOT, path), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');

  it('the api seals at every boot, awaited, after the HR-only confinement — and the worker does not', () => {
    const server = code('src/server.ts');
    const confine = server.indexOf('await syncHrOnlyAccounts();');
    const seal = server.indexOf('await sealLegacyTotpSecrets();');
    expect(confine).toBeGreaterThan(-1);
    expect(seal).toBeGreaterThan(confine);
    expect(server.match(/sealLegacyTotpSecrets\(/g)).toHaveLength(1);
    expect(code('src/worker.ts')).not.toContain('sealLegacyTotpSecrets');
  });

  it('the re-wrap is a platform scheduled task at 02:55, after the SMS key’s', () => {
    const tasks = code('src/platform/scheduler/scheduler.tasks.ts');
    const sms = tasks.indexOf("key: 'platform.messaging.rotateSmsTokenKey'");
    const totp = tasks.indexOf("key: 'platform.users.rotateTotpSecretKeys'");
    expect(totp).toBeGreaterThan(sms);
    expect(tasks.slice(totp, totp + 600)).toContain("cron: '55 2 * * *'");
    expect(tasks.slice(totp, totp + 600)).toContain('await rotateTotpSecretKeys();');
  });
});
