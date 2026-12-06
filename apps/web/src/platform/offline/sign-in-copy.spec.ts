// What the sign-in page does with the copy on this phone (offline-mode design §3.4, §3.8), on
// `fake-indexeddb`:
//   · the `prf` input is asked for only while a fingerprint copy is on the phone;
//   · the one touch: a sign-in of the copy's account with its bound passkey's PRF result releases
//     the copy key into memory, and the result is zeroed whatever it opened;
//   · the account switch never shows the previous account's copy: a sign-in of another account
//     opens nothing of it, and only the confirmed switch (which wipes it first) lets the new
//     account in; while the copy is open on the page, whose it is comes from the store, so a slow
//     or failed read can never leave its key under another account's session.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { type MeDto } from '@ecms/contracts';
import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dropCopyKey, heldCopyKey, makeCopy } from './copy';
import { kekFromPrf, sealRecord, type Bytes } from './copy-crypto';
import { readHeader, recordKeys, writeRecord, type CopyHeader } from './copy-store';
import { passkeyUserHandle } from './prf';
import { copyAtSignIn, signInPrfOf } from './sign-in-copy';
import { FakeStorage } from './test-fakes';
import { confirmAccountSwitch, readWipeReport, type WipeEnv } from './wipe';

const NOW = Date.parse('2026-12-15T10:00:00.000Z');
const HOUR = 3_600_000;
const GRANT = '65f0c0ffee0000000000abcd';
const SECRET = 'c2VjcmV0LXNlY3JldC1zZWNyZXQtc2VjcmV0LXNlY3I';
const OWNER = 'user-a';
const OTHER = 'user-b';
const BOUND = 'Ym91bmQ';

/** The PRF result the copy's passkey gives, as bytes the test keeps a copy of. */
const PRF = new Uint8Array(32).fill(5);
const prfResult = (bytes: Uint8Array = PRF): ArrayBuffer => Uint8Array.from(bytes).buffer;
const zeroed = (buffer: ArrayBuffer): boolean => new Uint8Array(buffer).every((byte) => byte === 0);

/** Enrol this phone for `OWNER`: the copy key wrapped under the KEK of `PRF`, and its `me`. */
const enrol = async (): Promise<CopyHeader> => {
  const salt: Bytes = crypto.getRandomValues(new Uint8Array(32));
  const header = await makeCopy({
    grant: {
      grantId: GRANT,
      checkSecret: SECRET,
      serverTime: new Date(NOW).toISOString(),
      expiresAt: new Date(NOW + 72 * HOUR).toISOString(),
    },
    userId: OWNER,
    rpId: 'ecms.example.com',
    boundCredentialId: BOUND,
    prfSalt: salt,
    kek: await kekFromPrf(PRF, salt),
    idleMinutes: 30,
    deviceNow: NOW,
  });
  await writeRecord(
    recordKeys.me,
    await sealRecord(header.publicKeyJwk, { grantId: GRANT, recordKey: recordKeys.me }, 1, {
      id: OWNER,
    }),
  );
  return header;
};

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
});

afterEach(() => {
  dropCopyKey();
  vi.unstubAllGlobals();
});

describe('the `prf` input of the sign-in page', () => {
  it('is the copy’s salt, bound credential and account handle, for a fingerprint copy only', async () => {
    const header = await enrol();
    const prf = await signInPrfOf(header);
    expect(prf).toEqual({
      salt: header.prfSalt,
      credentialId: BOUND,
      userHandle: await passkeyUserHandle(OWNER),
    });
    expect(await signInPrfOf(null)).toBeNull();
    // A PIN copy (S3b) has no passkey to ask: the sign-in is today's.
    expect(
      await signInPrfOf({
        ...header,
        unlockMethod: 'pin',
        boundCredentialId: undefined,
        prfSalt: undefined,
      } as unknown as CopyHeader),
    ).toBeNull();
  });
});

describe('at a sign-in', () => {
  it('with no copy, is today’s sign-in, and makes no database', async () => {
    const result = prfResult();
    expect(await copyAtSignIn({ id: OWNER }, result)).toEqual({ kind: 'none' });
    expect(zeroed(result)).toBe(true);
    expect(await indexedDB.databases()).toEqual([]);
  });

  it('the one touch: the copy’s account with its PRF result holds the copy key', async () => {
    await enrol();
    const result = prfResult();
    expect(await copyAtSignIn({ id: OWNER }, result)).toEqual({ kind: 'own', keyHeld: true });
    expect(heldCopyKey()).not.toBeNull();
    // The result is gone once it opened the key; nothing of it is kept.
    expect(zeroed(result)).toBe(true);
  });

  it('the copy’s account without a PRF result (a password, the autofill without one) keeps it', async () => {
    await enrol();
    expect(await copyAtSignIn({ id: OWNER }, null)).toEqual({ kind: 'own', keyHeld: false });
    expect(heldCopyKey()).toBeNull();
    expect(await readHeader()).not.toBeNull();
  });

  it('a result that does not open the key signs in all the same, holding nothing', async () => {
    await enrol();
    const wrong = prfResult(new Uint8Array(32).fill(6));
    expect(await copyAtSignIn({ id: OWNER }, wrong)).toEqual({ kind: 'own', keyHeld: false });
    expect(heldCopyKey()).toBeNull();
    expect(zeroed(wrong)).toBe(true);
  });

  it('a header that cannot be read in time reads as no copy', async () => {
    vi.useFakeTimers();
    try {
      const found = copyAtSignIn({ id: OWNER }, null, {
        readHeader: () => new Promise<CopyHeader | null>(() => undefined),
      });
      await vi.advanceTimersByTimeAsync(3_000);
      expect(await found).toEqual({ kind: 'none' });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('while this page holds the copy key (the copy open)', () => {
  const never = (): Promise<CopyHeader | null> => new Promise<CopyHeader | null>(() => undefined);

  it('another account is the switch at once, with nothing read, so the key never stays under it', async () => {
    const readHeader = vi.fn(never);
    const result = prfResult();
    expect(
      await copyAtSignIn({ id: OTHER }, result, { keyHolder: () => OWNER, readHeader }),
    ).toEqual({ kind: 'other' });
    expect(readHeader).not.toHaveBeenCalled();
    expect(zeroed(result)).toBe(true);
  });

  it('the copy’s own account goes on to the header, as before', async () => {
    await enrol();
    expect(await copyAtSignIn({ id: OWNER }, null, { keyHolder: () => OWNER })).toEqual({
      kind: 'own',
      keyHeld: false,
    });
  });

  it('read from the store: the account of an open copy whose key is held, else nobody', async () => {
    const { store } = await import('../../store');
    const { copyLocked, copyUnlocked, signedOut } = await import('../../store/authSlice');
    await enrol();
    // Held, and the copy open as OWNER's: OTHER's sign-in is the switch even if the read hangs.
    expect(await copyAtSignIn({ id: OWNER }, prfResult())).toEqual({ kind: 'own', keyHeld: true });
    store.dispatch(copyLocked());
    store.dispatch(copyUnlocked({ id: OWNER } as MeDto));
    try {
      expect(await copyAtSignIn({ id: OTHER }, null, { readHeader: never })).toEqual({
        kind: 'other',
      });
    } finally {
      store.dispatch(signedOut());
    }
  });
});

describe('the account switch never shows the previous account’s copy', () => {
  it('another account’s sign-in opens nothing of it, whatever it brings', async () => {
    await enrol();
    const unwrap = vi.fn(async () => undefined);
    const result = prfResult();
    expect(await copyAtSignIn({ id: OTHER }, result, { unwrap })).toEqual({ kind: 'other' });
    expect(unwrap).not.toHaveBeenCalled();
    expect(heldCopyKey()).toBeNull();
    expect(zeroed(result)).toBe(true);
    // Left as it was until the person answers the switch.
    expect((await readHeader())?.userId).toBe(OWNER);
  });

  it('confirmed: the copy, its key and the cache go, and its report is sent, before the new account', async () => {
    await enrol();
    // The previous account's copy open on this page: its key held, its reads in the cache.
    expect(await copyAtSignIn({ id: OWNER }, prfResult())).toEqual({ kind: 'own', keyHeld: true });
    const client = new QueryClient();
    client.setQueryData(['hr', 'employees', 'me', 'summary'], { name: 'A' });
    const storage = new FakeStorage();
    const checks: unknown[] = [];
    const env: Partial<WipeEnv> = {
      client,
      storage: () => storage,
      broadcast: () => undefined,
      wait: async () => undefined,
      check: async (body) => {
        checks.push(body);
        return {
          action: 'wipe',
          reason: 'closed',
          serverTime: new Date(NOW).toISOString(),
          expiresAt: null,
          expired: false,
          permissionsChanged: false,
        };
      },
    };

    expect(await copyAtSignIn({ id: OTHER }, null)).toEqual({ kind: 'other' });
    await confirmAccountSwitch(env);

    expect(await readHeader()).toBeNull();
    expect(heldCopyKey()).toBeNull();
    expect(client.getQueryData(['hr', 'employees', 'me', 'summary'])).toBeUndefined();
    await vi.waitFor(() =>
      expect(checks).toEqual([{ grantId: GRANT, checkSecret: SECRET, wiped: true }]),
    );
    await vi.waitFor(() => expect(readWipeReport({ storage: () => storage })).toBeNull());
    // Signed in afterwards, the new account finds no copy at all.
    expect(await copyAtSignIn({ id: OTHER }, null)).toEqual({ kind: 'none' });
  });
});
