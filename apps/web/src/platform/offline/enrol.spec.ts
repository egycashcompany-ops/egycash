// Turning offline use on and off on this phone (offline-mode design §3.3, §3.5, §6), on
// `fake-indexeddb` and the fakes of `test-fakes.ts`:
//   · who is offered it: nothing at all while the switch is off; a person with no passkey is sent
//     to add one first (`offer.addPasskeyFirst`); only where the fingerprint path is available;
//   · «not now» for thirty days, per account, under the key the platform sign-out forgets;
//   · the enrolment: the passkey's discoverable `get()` with PRF, called before anything is awaited,
//     then the grant with `boundCredentialId`, then the copy, `persist()` and the first prefetch;
//   · a failed enrolment leaves no grant and no database: refused before the grant, nothing was
//     made; an issue whose answer was lost revokes the grant it may have made (this session's
//     `current`); a copy that could not be made deletes the database and revokes the grant, or
//     reports it when the revoke gets no answer;
//   · turning it off: the queue first, the grant revoked, then the wipe, with no report.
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
import { dropCopyKey, makeCopy } from './copy';
import { readHeader, type CopyHeader } from './copy-store';
import {
  ENROL_LOCK,
  OFFER_DECLINE_DAYS,
  UNNAMED_DEVICE_LABEL,
  declineOfflineOffer,
  deviceLabelOf,
  enrolOffer,
  enrolThisPhone,
  offlineOfferKeyOf,
  offlineOfferSuppressed,
  turnOffThisPhone,
  type EnrolEnv,
} from './enrol';
import { FakeLocks, FakeStorage, fakeCredentialsGet, fakePasskeyCredential } from './test-fakes';
import { leaveWipeReport, readWipeReport, wipeDeviceCopy } from './wipe';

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

  it('the fingerprint path only, until the PIN (S3b): passkeys on and a platform authenticator', () => {
    const switchOn = { offlineEnabled: true };
    expect(enrolOffer({ me: switchOn, eligibility: 'offer', passkeys: on, platform: true })).toBe(
      'offer',
    );
    expect(
      enrolOffer({
        me: switchOn,
        eligibility: 'offer',
        passkeys: { enabled: false, count: 1 },
        platform: true,
      }),
    ).toBe('none');
    expect(enrolOffer({ me: switchOn, eligibility: 'offer', passkeys: on, platform: false })).toBe(
      'none',
    );
    expect(enrolOffer({ me: switchOn, eligibility: 'none', passkeys: on, platform: true })).toBe(
      'none',
    );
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
