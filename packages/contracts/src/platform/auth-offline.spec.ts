// The offline grant's contracts (ADR-043, offline-mode design §3.12), checked at the schema: what a
// phone may send to turn offline use on, renew its grant, or ask whether to keep its copy.
//
// Every schema is strict, because the check is anonymous and the issue sits behind a session: a
// field the server does not know is refused rather than carried into a write. A PIN grant carries
// the password (and the TOTP code where the account has one) for the step-up (slice S3b): without
// it anyone holding an unattended, signed-in phone could set a PIN of their own on its owner's copy.
import { describe, expect, it } from 'vitest';
import {
  IssueOfflineGrantSchema,
  OFFLINE_MAX_HOURS,
  OFFLINE_UNLOCK_METHODS,
  OFFLINE_WIPE_REASONS,
  OfflineCheckSchema,
  OfflineGrantIdParamSchema,
  OfflineRenewSchema,
} from './auth-offline.js';
import { zod3Issues } from '../common/zod-compat.js';
import * as contracts from '../index.js';

const GRANT_ID = '64b000000000000000000001';
/** 32 bytes, base64url, unpadded. */
const SECRET = Buffer.alloc(32, 7).toString('base64url');
const CREDENTIAL = 'cHJmLWNyZWRlbnRpYWwtaWQ';

describe('the constants', () => {
  it('counts 72 hours, as the owner fixed (OM8)', () => {
    expect(OFFLINE_MAX_HOURS).toBe(72);
  });

  it('tells the phone only closed or accountStopped', () => {
    expect(OFFLINE_WIPE_REASONS).toEqual(['closed', 'accountStopped']);
    expect(OFFLINE_UNLOCK_METHODS).toEqual(['passkey', 'pin']);
  });

  it('is exported from the package index', () => {
    expect(contracts.OFFLINE_MAX_HOURS).toBe(72);
    expect(contracts.IssueOfflineGrantSchema).toBe(IssueOfflineGrantSchema);
    expect(contracts.OfflineCheckSchema).toBe(OfflineCheckSchema);
    expect(contracts.OfflineRenewSchema).toBe(OfflineRenewSchema);
  });
});

describe('IssueOfflineGrantSchema', () => {
  const passkey = { deviceLabel: 'iPhone', unlockMethod: 'passkey', boundCredentialId: CREDENTIAL };

  it('accepts a passkey grant naming its passkey', () => {
    const parsed = IssueOfflineGrantSchema.safeParse(passkey);
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data).toEqual(passkey);
  });

  it('refuses a passkey grant without boundCredentialId, and says so on that field', () => {
    const parsed = IssueOfflineGrantSchema.safeParse({
      deviceLabel: 'iPhone',
      unlockMethod: 'passkey',
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success) expect(parsed.error.issues[0]?.path).toEqual(['boundCredentialId']);
  });

  const pin = { deviceLabel: 'Android', unlockMethod: 'pin', password: 'Str0ng#Pass!' };

  const pathsOf = (input: unknown): (string | number)[][] => {
    const parsed = IssueOfflineGrantSchema.safeParse(input);
    expect(parsed.success).toBe(false);
    return parsed.success ? [] : zod3Issues(parsed.error.issues).map((issue) => issue.path);
  };

  it('accepts a PIN grant carrying the password, with or without a six-digit code', () => {
    const bare = IssueOfflineGrantSchema.safeParse(pin);
    expect(bare.success).toBe(true);
    if (bare.success) expect(bare.data).toEqual(pin);
    const withCode = IssueOfflineGrantSchema.safeParse({ ...pin, totpCode: '123456' });
    expect(withCode.success).toBe(true);
    if (withCode.success) expect(withCode.data).toEqual({ ...pin, totpCode: '123456' });
  });

  it('refuses a PIN grant without the password, and says so on that field alone', () => {
    expect(pathsOf({ deviceLabel: 'Android', unlockMethod: 'pin' })).toEqual([['password']]);
    // A code alone is not the step-up either.
    expect(pathsOf({ deviceLabel: 'Android', unlockMethod: 'pin', totpCode: '123456' })).toEqual([
      ['password'],
    ]);
  });

  it('refuses a PIN grant naming a passkey, on boundCredentialId', () => {
    expect(pathsOf({ ...pin, boundCredentialId: CREDENTIAL })).toEqual([['boundCredentialId']]);
  });

  it('refuses a passkey grant carrying a password or a code, each on its own field', () => {
    expect(pathsOf({ ...passkey, password: 'Str0ng#Pass!' })).toEqual([['password']]);
    expect(pathsOf({ ...passkey, totpCode: '123456' })).toEqual([['totpCode']]);
    expect(pathsOf({ ...passkey, password: 'Str0ng#Pass!', totpCode: '123456' })).toEqual([
      ['password'],
      ['totpCode'],
    ]);
    // Without its passkey as well: every problem is named.
    expect(
      pathsOf({ deviceLabel: 'iPhone', unlockMethod: 'passkey', password: 'Str0ng#Pass!' }),
    ).toEqual([['boundCredentialId'], ['password']]);
  });

  it('takes the code as six digits and the password as 1–256 characters, as registration does', () => {
    for (const totpCode of ['12345', '1234567', '12345a', '١٢٣٤٥٦', '']) {
      expect(IssueOfflineGrantSchema.safeParse({ ...pin, totpCode }).success).toBe(false);
    }
    expect(IssueOfflineGrantSchema.safeParse({ ...pin, password: '' }).success).toBe(false);
    expect(IssueOfflineGrantSchema.safeParse({ ...pin, password: 'x'.repeat(256) }).success).toBe(
      true,
    );
    expect(IssueOfflineGrantSchema.safeParse({ ...pin, password: 'x'.repeat(257) }).success).toBe(
      false,
    );
  });

  it('is strict for a PIN grant too', () => {
    expect(IssueOfflineGrantSchema.safeParse({ ...pin, pin: '0000' }).success).toBe(false);
    expect(IssueOfflineGrantSchema.safeParse({ ...pin, userId: GRANT_ID }).success).toBe(false);
  });

  it('is strict', () => {
    expect(IssueOfflineGrantSchema.safeParse({ ...passkey, userId: GRANT_ID }).success).toBe(false);
  });

  it('bounds the label to 1–80 characters once trimmed', () => {
    expect(IssueOfflineGrantSchema.safeParse({ ...passkey, deviceLabel: '   ' }).success).toBe(
      false,
    );
    expect(
      IssueOfflineGrantSchema.safeParse({ ...passkey, deviceLabel: 'x'.repeat(80) }).success,
    ).toBe(true);
    expect(
      IssueOfflineGrantSchema.safeParse({ ...passkey, deviceLabel: 'x'.repeat(81) }).success,
    ).toBe(false);
    const parsed = IssueOfflineGrantSchema.parse({ ...passkey, deviceLabel: '  iPhone  ' });
    expect(parsed.deviceLabel).toBe('iPhone');
  });

  it('takes a WebAuthn credential id in base64url only', () => {
    expect(
      IssueOfflineGrantSchema.safeParse({ ...passkey, boundCredentialId: 'a+b/c=' }).success,
    ).toBe(false);
    expect(
      IssueOfflineGrantSchema.safeParse({ ...passkey, boundCredentialId: 'a'.repeat(1365) })
        .success,
    ).toBe(false);
  });

  it('refuses an unlock method it does not know', () => {
    expect(IssueOfflineGrantSchema.safeParse({ ...passkey, unlockMethod: 'face' }).success).toBe(
      false,
    );
  });
});

describe('OfflineCheckSchema', () => {
  it('accepts a check, and the phone’s report of its own wipe', () => {
    expect(OfflineCheckSchema.safeParse({ grantId: GRANT_ID, checkSecret: SECRET }).success).toBe(
      true,
    );
    expect(
      OfflineCheckSchema.safeParse({ grantId: GRANT_ID, checkSecret: SECRET, wiped: true }).success,
    ).toBe(true);
  });

  it('takes `wiped` only as true', () => {
    expect(
      OfflineCheckSchema.safeParse({ grantId: GRANT_ID, checkSecret: SECRET, wiped: false })
        .success,
    ).toBe(false);
  });

  it('takes a 32-byte base64url secret and an object id, nothing else', () => {
    expect(OfflineCheckSchema.safeParse({ grantId: 'nope', checkSecret: SECRET }).success).toBe(
      false,
    );
    expect(
      OfflineCheckSchema.safeParse({ grantId: GRANT_ID, checkSecret: SECRET.slice(1) }).success,
    ).toBe(false);
    expect(
      OfflineCheckSchema.safeParse({ grantId: GRANT_ID, checkSecret: `${SECRET.slice(1)}=` })
        .success,
    ).toBe(false);
  });

  it('is strict', () => {
    expect(
      OfflineCheckSchema.safeParse({ grantId: GRANT_ID, checkSecret: SECRET, sessionId: GRANT_ID })
        .success,
    ).toBe(false);
  });
});

describe('OfflineRenewSchema and the grant id parameter', () => {
  it('renews with the secret alone, strictly', () => {
    expect(OfflineRenewSchema.safeParse({ checkSecret: SECRET }).success).toBe(true);
    expect(OfflineRenewSchema.safeParse({}).success).toBe(false);
    expect(OfflineRenewSchema.safeParse({ checkSecret: SECRET, wiped: true }).success).toBe(false);
  });

  it('names a grant by object id, strictly', () => {
    expect(OfflineGrantIdParamSchema.safeParse({ id: GRANT_ID }).success).toBe(true);
    expect(OfflineGrantIdParamSchema.safeParse({ id: 'x' }).success).toBe(false);
    expect(OfflineGrantIdParamSchema.safeParse({ id: GRANT_ID, other: 1 }).success).toBe(false);
  });
});
