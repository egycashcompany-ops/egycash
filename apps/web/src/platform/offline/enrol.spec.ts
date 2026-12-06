// Turning offline use on and off on this phone (offline-mode design §3.3, §3.5, §6), on
// `fake-indexeddb` and the fakes of `test-fakes.ts`:
//   · who is offered it: nothing at all while the switch is off; a browser tab is told to install
//     first, whatever its passkeys; a person with no passkey is sent to add one first
//     (`offer.addPasskeyFirst`); the fingerprint path where passkeys are on and the phone has a
//     platform authenticator, and the PIN otherwise (S3b);
//   · «not now» for thirty days, per account, under the key the platform sign-out forgets;
//   · the enrolment: the passkey's discoverable `get()` with PRF, called before anything is awaited,
//     then the grant with `boundCredentialId`, then the copy, `persist()` and the first prefetch;
//   · a failed enrolment leaves no grant and no database: refused before the grant, nothing was
//     made; an issue whose answer was lost revokes the grant it may have made (this session's
//     `current`); a copy that could not be made deletes the database and revokes the grant, or
//     reports it when the revoke gets no answer;
//   · the enrolment by PIN (S3b): a weak PIN is refused before the enrolment awaits the
//     calibration, derives or sends anything; the count, the salt and the KEK come before the
//     issue, which carries the password and the TOTP code; given no count of its own, the
//     enrolment awaits the page's calibration (`pinIterations`, which the form started); the
//     header records the count, and the copy opens with the PIN; the step-up's refusal, a lost
//     answer and a copy that could not be made leave what the fingerprint's leave; nothing of the
//     PIN or the password is stored;
//   · turning it off: asked first when forms wait, with their count, a cancel changing nothing
//     (the owner's decision of 2026-12-06); then the queue, the grant revoked, then the wipe, with
//     no report.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import {
  type IssuedOfflineGrantDto,
  type IssueOfflineGrant,
  type MeDto,
  type OfflineGrantDto,
} from '@ecms/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../shared/lib/api-client';
import { accountKeys } from '../auth/useSignOut';
import { dropCopyKey, heldCopyKey, makeCopy } from './copy';
import { kekFromPin, sealRecord } from './copy-crypto';
import {
  COPY_DATABASE,
  readHeader,
  recordKeys,
  writeQueueRecord,
  type CopyHeader,
} from './copy-store';
import {
  ENROL_LOCK,
  OFFER_DECLINE_DAYS,
  UNNAMED_DEVICE_LABEL,
  declineOfflineOffer,
  deviceLabelOf,
  enrolOffer,
  enrolThisPhone,
  enrolThisPhoneWithPin,
  offlineOfferKeyOf,
  offlineOfferSuppressed,
  preparePinKey,
  turnOffThisPhone,
  type EnrolEnv,
  type PinEnrolInput,
  type PreparedPinKey,
} from './enrol';
import { persistMe } from './persist';
import { pinIterations, unlockKeyWithPin } from './pin';
import { FakeLocks, FakeStorage, fakeCredentialsGet, fakePasskeyCredential } from './test-fakes';
import { leaveWipeReport, readWipeReport, wipeDeviceCopy } from './wipe';
import { PIN, SHORT_PIN, OTHER_PIN } from './pin-fixtures';

const NOW = Date.parse('2026-12-15T10:00:00.000Z');
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const GRANT = '65f0c0ffee0000000000abcd';
const SECRET = 'c2VjcmV0LXNlY3JldC1zZWNyZXQtc2VjcmV0LXNlY3I';
const RP = 'ecms.example.com';
const CREDENTIAL = 'Ym91bmQtY3JlZGVudGlhbA';

const me = (change: Partial<MeDto> = {}): MeDto => ({
  id: 'user-1',
  email: 'me@ecms.local',
  username: null,
  mustChangePassword: false,
  name: { firstName: { ar: 'أ', en: 'A' }, lastName: { ar: 'ب', en: 'B' } },
  locale: 'en',
  navLayout: 'rail',
  theme: 'system',
  branchId: null,
  branchIds: [],
  employeeId: 'emp-1',
  permissions: {},
  isPrivileged: false,
  flags: {},
  totpEnabled: false,
  external: null,
  offlineEnabled: true,
  ...change,
});

const handleOf = async (userId: string): Promise<ArrayBuffer> =>
  crypto.subtle.digest('SHA-256', new TextEncoder().encode(`ecms-passkey-user:${userId}`));

const issued: IssuedOfflineGrantDto = {
  grantId: GRANT,
  checkSecret: SECRET,
  serverTime: new Date(NOW).toISOString(),
  expiresAt: new Date(NOW + 72 * HOUR).toISOString(),
};

const databaseNames = async (): Promise<string[]> =>
  (await indexedDB.databases()).map((database) => database.name ?? '');

let credentials: ReturnType<typeof fakeCredentialsGet>;
let locks: FakeLocks;
let storage: FakeStorage;
let calls: string[];
let issuedBodies: IssueOfflineGrant[];

/** The enrolment's environment: the real copy store, the fakes, and a server that issues. */
const env = (change: Partial<EnrolEnv> = {}): Partial<EnrolEnv> => ({
  get: credentials.get,
  locks,
  issue: async (body) => {
    calls.push('issue');
    issuedBodies.push(body);
    return issued;
  },
  revoke: async (grantId) => {
    calls.push(`revoke:${grantId}`);
  },
  list: async () => {
    calls.push('list');
    return [];
  },
  leaveReport: (report) => leaveWipeReport(report, { storage: () => storage }),
  requestPersist: async () => {
    calls.push('persist');
    return true;
  },
  warm: async () => {
    calls.push('warm');
  },
  persistMe: async () => {
    calls.push('persistMe');
  },
  prefetch: async () => {
    calls.push('prefetch');
  },
  idleMinutes: () => 30,
  deviceLabel: () => 'iPhone',
  now: () => NOW,
  ...change,
});

/** The passkey of this phone answers with a PRF result and `userId`'s handle. */
const passkeyAnswers = async (
  userId = 'user-1',
  prfFirst: ArrayBuffer | null = new Uint8Array(32).fill(3).buffer,
): Promise<void> => {
  credentials.answer(
    fakePasskeyCredential({ id: CREDENTIAL, userHandle: await handleOf(userId), prfFirst }),
  );
};

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  credentials = fakeCredentialsGet();
  locks = new FakeLocks();
  storage = new FakeStorage();
  calls = [];
  issuedBodies = [];
});

afterEach(() => {
  dropCopyKey();
  vi.unstubAllGlobals();
});

describe('who is offered it', () => {
  const on = { enabled: true, count: 1 };

  it('nothing at all while the switch is off, whatever the phone', () => {
    // Off, or absent (an older API's `me`, which reads as off).
    for (const switchOff of [{ offlineEnabled: false }, {}]) {
      for (const eligibility of ['offer', 'installFirst', 'none'] as const) {
        expect(enrolOffer({ me: switchOff, eligibility, passkeys: on, platform: true })).toBe(
          'none',
        );
      }
    }
    expect(enrolOffer({ me: null, eligibility: 'offer', passkeys: on, platform: true })).toBe(
      'none',
    );
  });

  it('the fingerprint path where passkeys are on and the phone has a platform authenticator; the PIN otherwise (S3b)', () => {
    const switchOn = { offlineEnabled: true };
    expect(enrolOffer({ me: switchOn, eligibility: 'offer', passkeys: on, platform: true })).toBe(
      'offer',
    );
    // Passkeys switched off, whatever the phone and the account's passkeys: the PIN.
    for (const passkeys of [
      { enabled: false, count: 1 },
      { enabled: false, count: 0 },
    ]) {
      for (const platform of [true, false]) {
        expect(enrolOffer({ me: switchOn, eligibility: 'offer', passkeys, platform })).toBe(
          'offerPin',
        );
      }
    }
    // No platform authenticator, even with passkeys on (and with none on the account): the PIN.
    for (const passkeys of [on, { enabled: true, count: 0 }]) {
      expect(enrolOffer({ me: switchOn, eligibility: 'offer', passkeys, platform: false })).toBe(
        'offerPin',
      );
    }
    expect(enrolOffer({ me: switchOn, eligibility: 'none', passkeys: on, platform: true })).toBe(
      'none',
    );
    expect(
      enrolOffer({
        me: switchOn,
        eligibility: 'none',
        passkeys: { enabled: false, count: 0 },
        platform: false,
      }),
    ).toBe('none');
  });

  it('a browser tab is told to install first, whatever its passkeys, known or not', () => {
    const switchOn = { offlineEnabled: true };
    for (const passkeys of [on, { enabled: false, count: 0 }, null]) {
      for (const platform of [true, false, null]) {
        expect(
          enrolOffer({ me: switchOn, eligibility: 'installFirst', passkeys, platform }),
          `${JSON.stringify(passkeys)} ${String(platform)}`,
        ).toBe('installFirst');
      }
    }
  });

  it('nothing while anything is still unknown', () => {
    const switchOn = { offlineEnabled: true };
    expect(enrolOffer({ me: switchOn, eligibility: 'offer', passkeys: null, platform: true })).toBe(
      'none',
    );
    expect(enrolOffer({ me: switchOn, eligibility: 'offer', passkeys: on, platform: null })).toBe(
      'none',
    );
  });

  it('a person with no passkey is sent to add one first; a browser tab to install first', () => {
    const switchOn = { offlineEnabled: true };
    expect(
      enrolOffer({
        me: switchOn,
        eligibility: 'offer',
        passkeys: { enabled: true, count: 0 },
        platform: true,
      }),
    ).toBe('addPasskeyFirst');
    expect(
      enrolOffer({ me: switchOn, eligibility: 'installFirst', passkeys: on, platform: true }),
    ).toBe('installFirst');
  });
});

describe('«not now»', () => {
  it('hides the card for thirty days, per account, then it shows once more', () => {
    expect(offlineOfferSuppressed('user-1', NOW, storage)).toBe(false);
    declineOfflineOffer('user-1', NOW, storage);
    expect(offlineOfferSuppressed('user-1', NOW + DAY, storage)).toBe(true);
    expect(offlineOfferSuppressed('user-2', NOW + DAY, storage)).toBe(false);
    expect(offlineOfferSuppressed('user-1', NOW + OFFER_DECLINE_DAYS * DAY + 1, storage)).toBe(
      false,
    );
  });

  it('is kept under the key the platform sign-out forgets', () => {
    expect(accountKeys('user-1')).toContain(offlineOfferKeyOf('user-1'));
  });

  it('shows the card rather than failing where storage is refused', () => {
    expect(offlineOfferSuppressed('user-1', NOW, null)).toBe(false);
    expect(() => declineOfflineOffer('user-1', NOW, null)).not.toThrow();
  });
});

describe('the phone’s label', () => {
  it('names the kind of phone, never the person', () => {
    expect(
      deviceLabelOf('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15'),
    ).toBe('iPhone');
    expect(deviceLabelOf('Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X)')).toBe('iPad');
    expect(
      deviceLabelOf('Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 Chrome/131'),
    ).toBe('Android · SM-S918B');
    expect(deviceLabelOf('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36')).toBe('Android');
    expect(deviceLabelOf('')).toBe('Phone');
  });

  it('an iPad, which names a Mac by default, by its touch screen; a kind not named is the fallback', () => {
    const desktopSafari =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15';
    expect(deviceLabelOf(desktopSafari, 5)).toBe('iPad');
    expect(deviceLabelOf(desktopSafari, 0)).toBe(UNNAMED_DEVICE_LABEL);
    expect(deviceLabelOf(desktopSafari)).toBe(UNNAMED_DEVICE_LABEL);
  });
});

describe('the enrolment', () => {
  it('the passkey’s prompt is asked for before anything is awaited', async () => {
    await passkeyAnswers();
    const run = enrolThisPhone(me(), RP, {}, env());
    // Synchronously, inside the tap: no network call stands between the tap and `get()`.
    expect(credentials.calls).toHaveLength(1);
    await run;
  });

  it('discoverable, user-verified, with PRF; then the grant, the copy, persist and the prefetch', async () => {
    await passkeyAnswers();
    const outcome = await enrolThisPhone(me(), RP, {}, env());

    expect(outcome.kind).toBe('enabled');
    const asked = credentials.calls[0]?.publicKey;
    expect(asked?.rpId).toBe(RP);
    expect(asked?.allowCredentials).toEqual([]);
    expect(asked?.userVerification).toBe('required');
    expect(asked?.extensions?.prf?.eval?.first).toBeInstanceOf(Uint8Array);

    expect(issuedBodies).toEqual([
      { deviceLabel: 'iPhone', unlockMethod: 'passkey', boundCredentialId: CREDENTIAL },
    ]);
    const header = await readHeader();
    expect(header).toMatchObject({
      grantId: GRANT,
      checkSecret: SECRET,
      userId: 'user-1',
      rpId: RP,
      unlockMethod: 'passkey',
      boundCredentialId: CREDENTIAL,
      idleMinutes: 30,
      expired: false,
    });
    expect(calls.slice(0, 2)).toEqual(['issue', 'persist']);
    await vi.waitFor(() =>
      expect(calls).toEqual(expect.arrayContaining(['warm', 'persistMe', 'prefetch'])),
    );
    // One tab at a time, from the issue to the copy.
    expect(locks.requests.map((request) => request.name)).toEqual([ENROL_LOCK]);
    expect(outcome.kind === 'enabled' && outcome.persisted).toBe(true);
  });

  it('a colleague’s passkey on a shared phone enrols nothing', async () => {
    await passkeyAnswers('user-2');
    expect(await enrolThisPhone(me(), RP, {}, env())).toEqual({ kind: 'otherAccount' });
    expect(calls).toEqual([]);
    expect(await databaseNames()).toEqual([]);
  });

  it('a phone that gives no PRF result is told so (`method.noPrf`), and nothing is enrolled', async () => {
    await passkeyAnswers('user-1', null);
    expect(await enrolThisPhone(me(), RP, {}, env())).toEqual({ kind: 'noPrf' });
    expect(calls).toEqual([]);
    expect(await databaseNames()).toEqual([]);
  });

  it('a dismissed prompt does nothing', async () => {
    credentials.refuse('NotAllowedError');
    expect(await enrolThisPhone(me(), RP, {}, env())).toEqual({ kind: 'cancelled' });
    expect(calls).toEqual([]);
  });

  it('a phone that already holds a copy enrols nothing', async () => {
    await passkeyAnswers();
    await enrolThisPhone(me(), RP, {}, env());
    calls = [];
    await passkeyAnswers();
    expect(await enrolThisPhone(me(), RP, {}, env())).toEqual({ kind: 'exists' });
    expect(calls).toEqual([]);
  });

  it('an evicted copy’s grant is revoked before the new one is issued', async () => {
    await passkeyAnswers();
    const outcome = await enrolThisPhone(me(), RP, { revokeFirst: 'evicted-grant' }, env());
    expect(outcome.kind).toBe('enabled');
    expect(calls.slice(0, 2)).toEqual(['revoke:evicted-grant', 'issue']);
  });

  it('an evicted copy’s grant whose revoke fails: that failure is told, and nothing is issued', async () => {
    await passkeyAnswers();
    const unanswered = new TypeError('Failed to fetch');
    const outcome = await enrolThisPhone(
      me(),
      RP,
      { revokeFirst: 'evicted-grant' },
      env({
        revoke: async () => {
          throw unanswered;
        },
      }),
    );
    // The network's own failure, worded as the app words it (`enrolNotice`), never the device's.
    expect(outcome).toEqual({ kind: 'failed', error: unanswered });
    expect(issuedBodies).toEqual([]);
  });
});

describe('a failed enrolment leaves no grant and no database', () => {
  it('a refused issue: nothing was made', async () => {
    await passkeyAnswers();
    const refused = new ApiError('AUTH_OFFLINE_DISABLED', 'off', 403);
    const outcome = await enrolThisPhone(
      me(),
      RP,
      {},
      env({
        issue: async () => {
          throw refused;
        },
      }),
    );
    expect(outcome).toEqual({ kind: 'failed', error: refused });
    expect(await databaseNames()).toEqual([]);
    expect(calls.filter((call) => call.startsWith('revoke'))).toEqual([]);
  });

  it('an issue whose answer was lost: the grant it may have made, this session’s, is revoked', async () => {
    const grant = (id: string, current: boolean): OfflineGrantDto => ({
      id,
      deviceLabel: 'iPhone',
      unlockMethod: 'passkey',
      createdAt: new Date(NOW).toISOString(),
      lastContactAt: new Date(NOW).toISOString(),
      expiresAt: new Date(NOW + 72 * HOUR).toISOString(),
      current,
    });
    for (const lost of [new TypeError('The connection dropped'), new ApiError('X', 'x', 502)]) {
      calls = [];
      await passkeyAnswers();
      const outcome = await enrolThisPhone(
        me(),
        RP,
        {},
        env({
          issue: async () => {
            calls.push('issue');
            throw lost;
          },
          list: async () => {
            calls.push('list');
            return [grant('another-phone', false), grant('unseen', true)];
          },
        }),
      );
      expect(outcome).toEqual({ kind: 'failed', error: lost });
      // Its secret was never seen here, so this phone could never use it: it goes.
      expect(calls).toEqual(['issue', 'list', 'revoke:unseen']);
      expect(await databaseNames()).toEqual([]);
    }

    // A refusal is the server's word that nothing was made: nothing is listed or revoked.
    calls = [];
    await passkeyAnswers();
    await enrolThisPhone(
      me(),
      RP,
      {},
      env({
        issue: async () => {
          calls.push('issue');
          throw new ApiError('AUTH_OFFLINE_LIMIT', 'limit', 409);
        },
      }),
    );
    expect(calls).toEqual(['issue']);
  });

  it('a copy that could not be made: the database deleted and the grant revoked', async () => {
    await passkeyAnswers();
    const broken = new Error('quota');
    const outcome = await enrolThisPhone(
      me(),
      RP,
      {},
      env({
        makeCopy: async (input) => {
          // Half made: the database exists when it fails.
          await makeCopy(input);
          throw broken;
        },
      }),
    );
    expect(outcome).toEqual({ kind: 'failed', error: broken });
    expect(await databaseNames()).toEqual([]);
    expect(calls).toEqual(['issue', `revoke:${GRANT}`]);
    expect(readWipeReport({ storage: () => storage })).toBeNull();
  });

  it('a revoke that gets no answer leaves the grant as a wipe report, for the next contact', async () => {
    await passkeyAnswers();
    const outcome = await enrolThisPhone(
      me(),
      RP,
      {},
      env({
        makeCopy: async () => {
          throw new Error('quota');
        },
        revoke: async () => {
          throw new TypeError('Failed to fetch');
        },
      }),
    );
    expect(outcome.kind).toBe('failed');
    expect(await databaseNames()).toEqual([]);
    expect(readWipeReport({ storage: () => storage })).toEqual({
      grantId: GRANT,
      checkSecret: SECRET,
    });
  });
});

describe('the enrolment by PIN (S3b)', () => {
  const PASSWORD = 'MARKER-PASSWORD-7f3a';
  /** Far below the floor, to keep the suite fast: the copy records what the phone calibrated. */
  const COUNT = 1_000;
  const facts = { employeeCode: '9900024315', birthDate: '1990-07-25' };
  const input = (change: Partial<PinEnrolInput> = {}): PinEnrolInput => ({
    pin: PIN,
    password: PASSWORD,
    facts,
    ...change,
  });
  /** The PIN's environment: this phone's count is `COUNT`, and each step is recorded. */
  const pinEnv = (change: Partial<EnrolEnv> = {}): Partial<EnrolEnv> =>
    env({
      calibrate: async () => {
        calls.push('calibrate');
        return COUNT;
      },
      deriveKek: async (pin, salt, iterations) => {
        calls.push(`derive:${iterations}`);
        return kekFromPin(pin, salt, iterations);
      },
      ...change,
    });

  it('a weak PIN is refused before the enrolment awaits the calibration, derives or sends anything, and takes no lock', async () => {
    for (const [pin, weakness] of [
      ['111111', 'repeated'],
      ['890123', 'run'],
      ['024315', 'employeeCode'],
      ['250790', 'birthDate'],
      ['٩٠٠٧٢٥', 'birthDate'],
    ] as const) {
      expect(await enrolThisPhoneWithPin(me(), input({ pin }), {}, pinEnv()), pin).toEqual({
        kind: 'weakPin',
        weakness,
      });
    }
    expect(calls).toEqual([]);
    expect(locks.requests).toEqual([]);
    expect(await databaseNames()).toEqual([]);
  });

  it('a PIN that is not six digits is refused before anything runs', async () => {
    const outcome = await enrolThisPhoneWithPin(me(), input({ pin: SHORT_PIN }), {}, pinEnv());
    expect(outcome.kind).toBe('failed');
    expect(outcome.kind === 'failed' && outcome.error).toBeInstanceOf(RangeError);
    expect(calls).toEqual([]);
  });

  it('the count, the salt and the KEK before the issue; then the copy, persist and the prefetch', async () => {
    const outcome = await enrolThisPhoneWithPin(me(), input(), {}, pinEnv());
    expect(outcome.kind).toBe('enabled');
    expect(calls.slice(0, 4)).toEqual(['calibrate', `derive:${COUNT}`, 'issue', 'persist']);
    await vi.waitFor(() =>
      expect(calls).toEqual(expect.arrayContaining(['warm', 'persistMe', 'prefetch'])),
    );
    // The step-up's password, and no passkey, no PIN, no code the account does not have.
    expect(issuedBodies).toEqual([
      { deviceLabel: 'iPhone', unlockMethod: 'pin', password: PASSWORD },
    ]);
    expect(locks.requests.map((request) => request.name)).toEqual([ENROL_LOCK]);

    // The header records the count and a fresh 32-byte salt, and nothing of the passkey.
    const header = await readHeader();
    expect(header).toMatchObject({
      grantId: GRANT,
      checkSecret: SECRET,
      userId: 'user-1',
      unlockMethod: 'pin',
      pbkdf2Iterations: COUNT,
      failedPinAttempts: 0,
      pinRetryNotBefore: null,
    });
    expect(header?.pinSalt).toHaveLength(32);
    for (const field of ['rpId', 'boundCredentialId', 'prfSalt'] as const) {
      expect(header !== null && field in header, field).toBe(false);
    }
    // And it opens with the PIN, typed in either script.
    expect(await unlockKeyWithPin('٤٠٢٩١٧', { isOnline: () => false })).toEqual({ kind: 'held' });
    expect(heldCopyKey()).not.toBeNull();
  });

  it('given no count of its own, awaits this page’s calibration: the one the form started when shown', async () => {
    // The form started it on mount (`pinIterations`): a phone of 1,234,567 a second, on its clock.
    let time = 0;
    const probes: number[] = [];
    const started = pinIterations({
      now: () => time,
      probe: async (iterations) => {
        probes.push(iterations);
        time += (iterations / 1_234_567) * 1_000;
      },
      view: null,
    });
    const given = pinEnv({
      // The KEK at the suite's count, to keep it fast: what is checked is the count recorded.
      deriveKek: async (pin, salt, iterations) => {
        calls.push(`derive:${iterations}`);
        return kekFromPin(pin, salt, COUNT);
      },
    });
    delete given.calibrate;
    const outcome = await enrolThisPhoneWithPin(me(), input(), {}, given);
    expect(outcome.kind).toBe('enabled');
    expect(await started).toBe(1_230_000);
    expect(calls.slice(0, 2)).toEqual(['derive:1230000', 'issue']);
    expect((await readHeader())?.pbkdf2Iterations).toBe(1_230_000);
    // Measured once for the page: the enrolment ran no probe of its own.
    const measured = probes.length;
    expect(await pinIterations()).toBe(1_230_000);
    expect(probes).toHaveLength(measured);
  });

  it('a key made ahead by the form, for this PIN: nothing derived between the form sent and the issue, so the TOTP code goes out at once', async () => {
    const madeAhead = await preparePinKey('٤٠٢٩١٧', {
      calibrate: async () => COUNT,
      deriveKek: (pin, salt, iterations) => kekFromPin(pin, salt, iterations),
    });
    // Folded, with this phone's count and a fresh 32-byte salt.
    expect(madeAhead).toMatchObject({ pin: PIN, pbkdf2Iterations: COUNT });
    expect(madeAhead.pinSalt).toHaveLength(32);
    const outcome = await enrolThisPhoneWithPin(
      me({ totpEnabled: true }),
      input({ totpCode: '123456', prepared: Promise.resolve(madeAhead) }),
      {},
      pinEnv(),
    );
    expect(outcome.kind).toBe('enabled');
    // The issue comes first: no calibration awaited, nothing derived after the form was sent.
    expect(calls.slice(0, 2)).toEqual(['issue', 'persist']);
    expect(calls).not.toContain('calibrate');
    expect(calls.some((call) => call.startsWith('derive:'))).toBe(false);
    expect(issuedBodies).toEqual([
      { deviceLabel: 'iPhone', unlockMethod: 'pin', password: PASSWORD, totpCode: '123456' },
    ]);
    // The copy is made with the key made ahead: its salt and its count, and the PIN opens it.
    const header = await readHeader();
    expect(header?.pbkdf2Iterations).toBe(COUNT);
    expect(header?.pinSalt).toEqual(madeAhead.pinSalt);
    expect(await unlockKeyWithPin(PIN, { isOnline: () => false })).toEqual({ kind: 'held' });
  });

  it('a key made ahead for another PIN, or that failed, is not used: the key is made before the issue', async () => {
    const otherPin: PreparedPinKey = await preparePinKey(OTHER_PIN, {
      calibrate: async () => COUNT,
      deriveKek: (pin, salt, iterations) => kekFromPin(pin, salt, iterations),
    });
    const failed = Promise.reject(new DOMException('PBKDF2 is not supported', 'NotSupportedError'));
    // Handled at once, as the form handles the one it makes.
    void failed.catch(() => undefined);
    for (const prepared of [Promise.resolve(otherPin), failed]) {
      calls = [];
      vi.stubGlobal('indexedDB', new IDBFactory());
      const outcome = await enrolThisPhoneWithPin(me(), input({ prepared }), {}, pinEnv());
      expect(outcome.kind).toBe('enabled');
      expect(calls.slice(0, 3)).toEqual(['calibrate', `derive:${COUNT}`, 'issue']);
      // The copy opens with the PIN sent, never the one the key was made for.
      const header = await readHeader();
      expect(header?.pinSalt).not.toEqual(otherPin.pinSalt);
      dropCopyKey();
      expect(await unlockKeyWithPin(PIN, { isOnline: () => false })).toEqual({ kind: 'held' });
    }
  });

  it('a key is made ahead only for a PIN: one that is not six digits once folded is refused, with nothing calibrated', async () => {
    let calibrated = 0;
    await expect(
      preparePinKey(SHORT_PIN, {
        calibrate: async () => {
          calibrated += 1;
          return COUNT;
        },
      }),
    ).rejects.toBeInstanceOf(RangeError);
    expect(calibrated).toBe(0);
  });

  it('sends the TOTP code where the account has one, folded to ASCII digits', async () => {
    await enrolThisPhoneWithPin(
      me({ totpEnabled: true }),
      input({ totpCode: '١٢٣٤٥٦' }),
      {},
      pinEnv(),
    );
    expect(issuedBodies).toEqual([
      { deviceLabel: 'iPhone', unlockMethod: 'pin', password: PASSWORD, totpCode: '123456' },
    ]);
    // A blank code is no code: the server answers it as missing, in the login's own words.
    issuedBodies = [];
    vi.stubGlobal('indexedDB', new IDBFactory());
    await enrolThisPhoneWithPin(me(), input({ totpCode: '  ' }), {}, pinEnv());
    expect(issuedBodies).toEqual([
      { deviceLabel: 'iPhone', unlockMethod: 'pin', password: PASSWORD },
    ]);
  });

  it('a derivation that fails issues nothing', async () => {
    const broken = new DOMException('PBKDF2 is not supported', 'NotSupportedError');
    const outcome = await enrolThisPhoneWithPin(
      me(),
      input(),
      {},
      pinEnv({
        deriveKek: async () => {
          throw broken;
        },
      }),
    );
    expect(outcome).toEqual({ kind: 'failed', error: broken });
    expect(calls).toEqual(['calibrate']);
    expect(issuedBodies).toEqual([]);
    expect(await databaseNames()).toEqual([]);
  });

  it('the step-up refused (a wrong password or code, a locked account, too many tries): nothing is made', async () => {
    for (const refused of [
      new ApiError('AUTH_INVALID_CREDENTIALS', 'wrong', 401),
      new ApiError('AUTH_TOTP_INVALID', 'code', 401),
      new ApiError('AUTH_ACCOUNT_LOCKED', 'locked', 401),
      new ApiError('RATE_LIMITED', 'slow down', 429),
    ]) {
      calls = [];
      const outcome = await enrolThisPhoneWithPin(
        me(),
        input(),
        {},
        pinEnv({
          issue: async () => {
            calls.push('issue');
            throw refused;
          },
        }),
      );
      expect(outcome).toEqual({ kind: 'failed', error: refused });
      // A refusal is the server's word that nothing was made: nothing is listed or revoked.
      expect(calls).toEqual(['calibrate', `derive:${COUNT}`, 'issue']);
      expect(await databaseNames()).toEqual([]);
    }
  });

  it('an issue whose answer was lost: the grant it may have made, this session’s, is revoked', async () => {
    const lost = new TypeError('The connection dropped');
    const outcome = await enrolThisPhoneWithPin(
      me(),
      input(),
      {},
      pinEnv({
        issue: async () => {
          calls.push('issue');
          throw lost;
        },
        list: async () => {
          calls.push('list');
          return [
            {
              id: 'unseen',
              deviceLabel: 'iPhone',
              unlockMethod: 'pin',
              createdAt: new Date(NOW).toISOString(),
              lastContactAt: new Date(NOW).toISOString(),
              expiresAt: new Date(NOW + 72 * HOUR).toISOString(),
              current: true,
            },
          ];
        },
      }),
    );
    expect(outcome).toEqual({ kind: 'failed', error: lost });
    expect(calls).toEqual(['calibrate', `derive:${COUNT}`, 'issue', 'list', 'revoke:unseen']);
    expect(await databaseNames()).toEqual([]);
  });

  it('a copy that could not be made: the database deleted and the grant revoked, or reported', async () => {
    const broken = new Error('quota');
    const outcome = await enrolThisPhoneWithPin(
      me(),
      input(),
      {},
      pinEnv({
        makeCopy: async (copy) => {
          await makeCopy(copy);
          throw broken;
        },
      }),
    );
    expect(outcome).toEqual({ kind: 'failed', error: broken });
    expect(await databaseNames()).toEqual([]);
    expect(calls).toEqual(['calibrate', `derive:${COUNT}`, 'issue', `revoke:${GRANT}`]);

    calls = [];
    await enrolThisPhoneWithPin(
      me(),
      input(),
      {},
      pinEnv({
        makeCopy: async () => {
          throw broken;
        },
        revoke: async () => {
          throw new TypeError('Failed to fetch');
        },
      }),
    );
    expect(readWipeReport({ storage: () => storage })).toEqual({
      grantId: GRANT,
      checkSecret: SECRET,
    });
  });

  it('an evicted copy’s grant is revoked first; a phone that already holds a copy enrols nothing', async () => {
    const outcome = await enrolThisPhoneWithPin(
      me(),
      input(),
      { revokeFirst: 'evicted-grant' },
      pinEnv(),
    );
    expect(outcome.kind).toBe('enabled');
    expect(calls.slice(0, 4)).toEqual([
      'revoke:evicted-grant',
      'calibrate',
      `derive:${COUNT}`,
      'issue',
    ]);
    calls = [];
    expect(await enrolThisPhoneWithPin(me(), input(), {}, pinEnv())).toEqual({ kind: 'exists' });
    expect(calls).toEqual([]);
  });

  it('keeps nothing of the PIN or the password: not in IndexedDB, not in localStorage', async () => {
    // A report left in storage, as a copy that could not be made leaves one…
    await enrolThisPhoneWithPin(
      me(),
      input(),
      {},
      pinEnv({
        makeCopy: async () => {
          throw new Error('quota');
        },
        revoke: async () => {
          throw new TypeError('Failed to fetch');
        },
      }),
    );
    expect(storage.length).toBe(1);
    // …and a copy made, on a phone that held none, with `me` written into it.
    vi.stubGlobal('indexedDB', new IDBFactory());
    expect((await enrolThisPhoneWithPin(me(), input(), {}, pinEnv({ persistMe }))).kind).toBe(
      'enabled',
    );

    const header = await readHeader();
    const kekBits = new Uint8Array(
      await crypto.subtle.deriveBits(
        {
          name: 'PBKDF2',
          hash: 'SHA-256',
          salt: header?.pinSalt ?? new Uint8Array(32),
          iterations: COUNT,
        },
        await crypto.subtle.importKey('raw', utf8(PIN), 'PBKDF2', false, ['deriveBits']),
        256,
      ),
    );
    const rows = await rawCopyRows();
    // Not vacuous: the header and `me` are there.
    expect(rows).toHaveLength(2);
    const local = Array.from({ length: storage.length }, (_, at) => {
      const key = storage.key(at) ?? '';
      return [key, storage.getItem(key)];
    });
    for (const secret of [utf8(PIN), utf8(PASSWORD), kekBits]) {
      expect(carries(rows, secret)).toBe(false);
      expect(carries(local, secret)).toBe(false);
    }
    // The checks can see a secret where there is one.
    expect(carries({ deep: [`x${PIN}y`] }, utf8(PIN))).toBe(true);
    expect(carries([new Uint8Array([9, ...kekBits])], kekBits)).toBe(true);
  });
});

const utf8 = (text: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(text);

/** Every string and byte array in `value`, at any depth. */
const leaves = (value: unknown, found: { strings: string[]; bytes: Uint8Array[] }): void => {
  if (typeof value === 'string') found.strings.push(value);
  else if (value instanceof Uint8Array) found.bytes.push(value);
  else if (value instanceof ArrayBuffer) found.bytes.push(new Uint8Array(value));
  else if (Array.isArray(value)) value.forEach((item) => leaves(item, found));
  else if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach((item) => leaves(item, found));
  }
};

const holds = (haystack: Uint8Array, needle: Uint8Array): boolean => {
  outer: for (let at = 0; at + needle.length <= haystack.length; at += 1) {
    for (let index = 0; index < needle.length; index += 1) {
      if (haystack[at + index] !== needle[index]) continue outer;
    }
    return true;
  }
  return false;
};

/** Whether `secret` is anywhere in `value`: as bytes, or as text, base64, base64url or hex. */
const carries = (value: unknown, secret: Uint8Array): boolean => {
  const found = { strings: [] as string[], bytes: [] as Uint8Array[] };
  leaves(value, found);
  const texts = [
    new TextDecoder().decode(secret),
    Buffer.from(secret).toString('base64'),
    Buffer.from(secret).toString('base64url'),
    Buffer.from(secret).toString('hex'),
  ];
  return (
    found.bytes.some((bytes) => holds(bytes, secret)) ||
    found.strings.some((text) => texts.some((encoded) => text.includes(encoded)))
  );
};

/** Every row of the copy's database, read raw. */
const rawCopyRows = async (): Promise<unknown[]> => {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(COPY_DATABASE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const rows: unknown[] = [];
  for (const store of Array.from(db.objectStoreNames)) {
    const [keys, values] = await new Promise<[IDBValidKey[], unknown[]]>((resolve, reject) => {
      const tx = db.transaction(store, 'readonly');
      const keysRequest = tx.objectStore(store).getAllKeys();
      const valuesRequest = tx.objectStore(store).getAll();
      tx.oncomplete = () => resolve([keysRequest.result, valuesRequest.result]);
      tx.onerror = () => reject(tx.error);
    });
    keys.forEach((key, at) => rows.push({ store, key, value: values[at] }));
  }
  db.close();
  return rows;
};

describe('turning it off on this phone', () => {
  /** A copy on this phone, made directly. */
  const enrolled = async (): Promise<CopyHeader> => {
    await passkeyAnswers();
    const outcome = await enrolThisPhone(me(), RP, {}, env());
    if (outcome.kind !== 'enabled') throw new Error('not enrolled');
    return outcome.header;
  };

  it('the queue first, then the grant revoked, then the wipe, with no report', async () => {
    await enrolled();
    const order: string[] = [];
    const outcome = await turnOffThisPhone({
      sendQueue: async () => {
        order.push('queue');
      },
      revoke: async (grantId) => {
        order.push(`revoke:${grantId}`);
      },
      wipe: async (options) => {
        order.push(`wipe:${JSON.stringify(options)}`);
        return wipeDeviceCopy(options, {
          storage: () => storage,
          broadcast: () => undefined,
          wait: async () => undefined,
        });
      },
    });
    expect(outcome).toEqual({ kind: 'off' });
    expect(order).toEqual(['queue', `revoke:${GRANT}`, 'wipe:{}']);
    expect(await readHeader()).toBeNull();
    expect(readWipeReport({ storage: () => storage })).toBeNull();
  });

  it('a revoke that fails changes nothing on the phone', async () => {
    await enrolled();
    const wipe = vi.fn();
    const outcome = await turnOffThisPhone({
      sendQueue: async () => undefined,
      revoke: async () => {
        throw new TypeError('Failed to fetch');
      },
      wipe,
    });
    expect(outcome.kind).toBe('failed');
    expect(wipe).not.toHaveBeenCalled();
    expect(await readHeader()).not.toBeNull();
  });

  it('a phone with no copy is off already', async () => {
    const revoke = vi.fn();
    expect(await turnOffThisPhone({ revoke })).toEqual({ kind: 'off' });
    expect(revoke).not.toHaveBeenCalled();
  });
});

describe('turning it off while forms wait (the owner’s decision of 2026-12-06)', () => {
  /** Seal `count` forms into the send queue of the copy `header` heads. */
  const queueForms = async (header: CopyHeader, count: number): Promise<void> => {
    for (let form = 0; form < count; form += 1) {
      const key = recordKeys.queue(crypto.randomUUID());
      await writeQueueRecord(
        key,
        await sealRecord(header.publicKeyJwk, { grantId: header.grantId, recordKey: key }, 1, {
          form,
        }),
      );
    }
  };

  /** A copy of each method on this phone. */
  const copies: Record<'passkey' | 'pin', () => Promise<CopyHeader>> = {
    passkey: async () => {
      await passkeyAnswers();
      const outcome = await enrolThisPhone(me(), RP, {}, env());
      if (outcome.kind !== 'enabled') throw new Error('not enrolled');
      return outcome.header;
    },
    pin: async () => {
      const outcome = await enrolThisPhoneWithPin(
        me(),
        { pin: PIN, password: 'p', facts: { employeeCode: null, birthDate: null } },
        {},
        env({ calibrate: async () => 1_000 }),
      );
      if (outcome.kind !== 'enabled') throw new Error('not enrolled');
      return outcome.header;
    },
  };

  const steps = (order: string[]) => ({
    sendQueue: async () => {
      order.push('queue');
    },
    revoke: async (grantId: string) => {
      order.push(`revoke:${grantId}`);
    },
    wipe: async () => {
      order.push('wipe');
      return wipeDeviceCopy(
        {},
        { storage: () => storage, broadcast: () => undefined, wait: async () => undefined },
      );
    },
  });

  for (const method of ['passkey', 'pin'] as const) {
    it(`a ${method} copy: asked first with their count; a cancel changes nothing`, async () => {
      await queueForms(await copies[method](), 2);
      const order: string[] = [];
      const outcome = await turnOffThisPhone({
        ...steps(order),
        confirmUnsent: async (unsent) => {
          order.push(`ask:${unsent}`);
          return false;
        },
      });
      expect(outcome).toEqual({ kind: 'cancelled' });
      // Nothing sent, nothing revoked, nothing wiped: the copy and its forms are as they were.
      expect(order).toEqual(['ask:2']);
      expect(await readHeader()).toMatchObject({ grantId: GRANT, queueCount: 2 });
    });

    it(`a ${method} copy: confirmed, the queue, the revoke and the wipe follow`, async () => {
      await queueForms(await copies[method](), 3);
      const order: string[] = [];
      const outcome = await turnOffThisPhone({
        ...steps(order),
        confirmUnsent: async (unsent) => {
          order.push(`ask:${unsent}`);
          return true;
        },
      });
      expect(outcome).toEqual({ kind: 'off' });
      expect(order).toEqual(['ask:3', 'queue', `revoke:${GRANT}`, 'wipe']);
      expect(await readHeader()).toBeNull();
    });
  }

  it('with none waiting, nothing is asked', async () => {
    await copies.pin();
    const confirmUnsent = vi.fn(async () => false);
    const order: string[] = [];
    expect(await turnOffThisPhone({ ...steps(order), confirmUnsent })).toEqual({ kind: 'off' });
    expect(confirmUnsent).not.toHaveBeenCalled();
    expect(order).toEqual(['queue', `revoke:${GRANT}`, 'wipe']);
  });

  it('a copy gone while the question was open is off, with nothing revoked', async () => {
    await queueForms(await copies.passkey(), 1);
    const order: string[] = [];
    const outcome = await turnOffThisPhone({
      ...steps(order),
      confirmUnsent: async () => {
        // Another tab turned it off meanwhile.
        await wipeDeviceCopy(
          {},
          { storage: () => storage, broadcast: () => undefined, wait: async () => undefined },
        );
        return true;
      },
    });
    expect(outcome).toEqual({ kind: 'off' });
    expect(order).toEqual([]);
  });
});
