// The PIN (offline-mode design §3.3–§3.5, §3.8, §6 `pin.spec.ts`, slice S3b), on `fake-indexeddb`
// and real Node WebCrypto, with small PBKDF2 counts to keep the suite fast:
//   · what a PIN is: six digits, Arabic-Indic folded to ASCII; the weak ones refused (one digit
//     repeated, runs up and down with wrap-around, the employee code's last six digits padded, the
//     birth date as ddmmyy and yymmdd), typed in either script;
//   · the tries: the 1st and 2nd wrong leave 4 and 3; the 3rd starts the 30-second wait, during
//     which a try neither derives nor counts; the 4th is the last try; the 5th wipes the copy for
//     real, leaving its report (sent at once online), with the `pinLimit` notice and the count of
//     the forms that went; the right PIN holds the key and starts the count again; a copy whose
//     count is below the floor still opens with that count;
//   · every try counted BEFORE its PIN is derived: two wrong tries at once count twice; eight at
//     once try three and the rest wait; at the last try, the other of two at once wipes untried; a
//     stored count of 5 or more wipes on the next try, untried; a count that cannot be written is
//     no try; a right PIN whose reset cannot be written still holds the key; a copy made again
//     while a PIN was derived is neither wiped nor reset;
//   · the calibration, on a fake clock and probe: the target, the floor, the cap, the rounding, a
//     100 ms coarse timer, a janky sample, no timer or a broken one, the cap reached early, the
//     4-second budget; the probe never sees the PIN; it runs once per page.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { type IssuedOfflineGrantDto, type MeDto, type OfflineCheck } from '@ecms/contracts';
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authSlice, copyLocked, signedIn } from '../../store/authSlice';
import { dropCopyKey, heldCopyKey, makeCopy, openCopy } from './copy';
import { kekFromPin, kekFromPrf, pbkdf2Probe, sealRecord, type Bytes } from './copy-crypto';
import {
  COPY_DATABASE,
  CopyStoreError,
  clearCopy,
  readHeader,
  recordKeys,
  updateHeader,
  writeQueueRecord,
  type CopyHeader,
} from './copy-store';
import { persistMe } from './persist';
import {
  PIN_ATTEMPTS,
  PIN_CALIBRATION,
  PIN_LENGTH,
  PIN_PBKDF2_MAX_ITERATIONS,
  PIN_PBKDF2_MIN_ITERATIONS,
  PIN_PBKDF2_TARGET_MS,
  PIN_WAIT_AFTER,
  PIN_WAIT_MS,
  PinError,
  calibratePinIterations,
  isPin,
  makePinSalt,
  normalizePin,
  pinGate,
  pinIterations,
  pinWeakness,
  unlockCopyWithPin,
  unlockKeyWithPin,
  type CalibrationEnv,
  type CalibrationView,
  type PinUnlockEnv,
} from './pin';
import { reconnect, type WipeNoticeState } from './reconnect';
import { FakeStorage } from './test-fakes';
import { readWipeReport, wipeDeviceCopy } from './wipe';
import { PIN, SHORT_PIN } from './pin-fixtures';

const NOW = Date.parse('2026-12-15T10:00:00.000Z');
const HOUR = 3_600_000;
const GRANT = '65f0c0ffee0000000000abcd';
const SECRET = 'c2VjcmV0LXNlY3JldC1zZWNyZXQtc2VjcmV0LXNlY3I';
const WRONG = '402918';
/** Far below the floor: the unlock uses the recorded count, whatever it is. */
const COUNT = 1_000;

const ME: MeDto = {
  id: 'user-1',
  email: 'person@example.com',
  username: 'person',
  mustChangePassword: false,
  name: { firstName: { ar: 'أ', en: 'A' }, lastName: { ar: 'ب', en: 'B' } },
  locale: 'ar',
  navLayout: 'launchpad',
  theme: 'system',
  branchId: 'branch-1',
  branchIds: [],
  employeeId: 'emp-1',
  permissions: {},
  isPrivileged: false,
  flags: {},
  totpEnabled: false,
  external: null,
  offlineEnabled: true,
};

const GRANT_ANSWER: IssuedOfflineGrantDto = {
  grantId: GRANT,
  checkSecret: SECRET,
  serverTime: new Date(NOW).toISOString(),
  expiresAt: new Date(NOW + 72 * HOUR).toISOString(),
};

const makeSession = () => configureStore({ reducer: { auth: authSlice.reducer } });

let client: QueryClient;
let session: ReturnType<typeof makeSession>;
let storage: FakeStorage;
let clock: number;
let online: boolean;
let checks: OfflineCheck[];
let notices: Array<WipeNoticeState | null>;
let discards: number[];
let derived: Array<{ pin: string; iterations: number }>;

/** A PIN copy of `ME`'s on this phone, made with `count`, holding `me` and `queued` forms. */
const enrolPin = async (queued = 0, count = COUNT): Promise<CopyHeader> => {
  const pinSalt = makePinSalt();
  const header = await makeCopy({
    unlockMethod: 'pin',
    grant: GRANT_ANSWER,
    userId: ME.id,
    pinSalt,
    pbkdf2Iterations: count,
    kek: await kekFromPin(PIN, pinSalt, count),
    idleMinutes: 30,
    deviceNow: NOW,
  });
  expect(await persistMe(ME)).toBe(true);
  for (let form = 0; form < queued; form += 1) {
    const key = recordKeys.queue(crypto.randomUUID());
    await writeQueueRecord(
      key,
      await sealRecord(header.publicKeyJwk, { grantId: GRANT, recordKey: key }, 1, { form }),
    );
  }
  return (await readHeader()) ?? header;
};

/** A try's environment: the real copy, wipe and open, with this spec's clock, storage and server. */
const env = (change: Partial<PinUnlockEnv> = {}): Partial<PinUnlockEnv> => ({
  now: () => clock,
  isOnline: () => online,
  deriveKek: async (pin, salt, iterations) => {
    derived.push({ pin, iterations });
    return kekFromPin(pin, salt, iterations);
  },
  open: () => openCopy({ client, store: session, now: () => clock }),
  wipe: (options) =>
    wipeDeviceCopy(options, {
      client,
      storage: () => storage,
      broadcast: () => undefined,
      wait: async () => undefined,
      check: async (body) => {
        checks.push(body);
        return {
          action: 'wipe',
          reason: 'wiped-on-device' as never,
          serverTime: new Date(clock).toISOString(),
          expiresAt: null,
          expired: false,
          permissionsChanged: false,
        };
      },
    }),
  notice: { set: (value) => notices.push(value) },
  discarded: { set: (value) => discards.push(value) },
  ...change,
});

const databaseNames = async (): Promise<string[]> =>
  (await indexedDB.databases()).map((database) => database.name ?? '');

const counters = async (): Promise<Pick<CopyHeader, 'failedPinAttempts' | 'pinRetryNotBefore'>> => {
  const header = await readHeader();
  return {
    failedPinAttempts: header?.failedPinAttempts ?? -1,
    pinRetryNotBefore: header?.pinRetryNotBefore ?? null,
  };
};

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  client = new QueryClient();
  session = makeSession();
  session.dispatch(signedIn(ME));
  storage = new FakeStorage();
  clock = NOW + HOUR;
  online = true;
  checks = [];
  notices = [];
  discards = [];
  derived = [];
});

afterEach(() => {
  dropCopyKey();
  client.clear();
  vi.unstubAllGlobals();
});

// ── What a PIN is ───────────────────────────────────────────────────────────────────────────────

describe('what a PIN is', () => {
  it('six digits, Arabic-Indic and extended Arabic-Indic folded to ASCII, anything else dropped', () => {
    expect(PIN_LENGTH).toBe(6);
    expect(normalizePin('٤٠٢٩١٧')).toBe(PIN);
    expect(normalizePin('۴۰۲۹۱۷')).toBe(PIN);
    expect(normalizePin('40 29-17')).toBe(PIN);
    expect(isPin(normalizePin('٤٠٢٩١٧'))).toBe(true);
    for (const typed of [SHORT_PIN, '4029170', '', 'abcdef']) {
      expect(isPin(normalizePin(typed)), typed).toBe(false);
    }
    // Not folded, not a PIN: the caller folds first.
    expect(isPin('٤٠٢٩١٧')).toBe(false);
  });
});

describe('a PIN easy to guess (`pin.weak`)', () => {
  const none = { employeeCode: null, birthDate: null };

  it('one digit repeated', () => {
    for (const pin of ['000000', '111111', '777777', '999999']) {
      expect(pinWeakness(pin, none), pin).toBe('repeated');
    }
  });

  it('a run up or down, wrap-around included', () => {
    for (const pin of [
      '012345',
      '123456',
      '456789',
      '567890',
      '678901',
      '789012',
      '890123',
      '901234',
      '987654',
      '876543',
      '210987',
      '109876',
      '098765',
    ]) {
      expect(pinWeakness(pin, none), pin).toBe('run');
    }
    for (const pin of ['135790', '124578', '123465', PIN]) {
      expect(pinWeakness(pin, none), pin).toBeNull();
    }
  });

  it('the employee code’s last six digits, a shorter code padded with zeros', () => {
    expect(pinWeakness('024315', { employeeCode: '9900024315', birthDate: null })).toBe(
      'employeeCode',
    );
    expect(pinWeakness('024315', { employeeCode: '2024315', birthDate: null })).toBe(
      'employeeCode',
    );
    // An external code: its digits, padded.
    expect(pinWeakness('000042', { employeeCode: 'EXT-42', birthDate: null })).toBe('employeeCode');
    // A code with no digit names no PIN.
    expect(pinWeakness(PIN, { employeeCode: 'EXT-AB', birthDate: null })).toBeNull();
    expect(pinWeakness(PIN, { employeeCode: '9900024315', birthDate: null })).toBeNull();
  });

  it('the birth date as ddmmyy or yymmdd', () => {
    const facts = { employeeCode: null, birthDate: '1990-07-25' };
    expect(pinWeakness('250790', facts)).toBe('birthDate');
    expect(pinWeakness('900725', facts)).toBe('birthDate');
    for (const pin of ['072590', '199007', PIN]) {
      expect(pinWeakness(pin, facts), pin).toBeNull();
    }
    // A date of another form is not read.
    expect(pinWeakness('250790', { employeeCode: null, birthDate: '25/07/1990' })).toBeNull();
  });

  it('judges a PIN typed in Arabic-Indic digits as the one it opens with', () => {
    const facts = { employeeCode: '2024315', birthDate: '1990-07-25' };
    expect(pinWeakness('٢٥٠٧٩٠', facts)).toBe('birthDate');
    expect(pinWeakness('٠٢٤٣١٥', facts)).toBe('employeeCode');
    expect(pinWeakness('١٢٣٤٥٦', facts)).toBe('run');
    expect(pinWeakness('٥٥٥٥٥٥', facts)).toBe('repeated');
    expect(pinWeakness('٤٠٢٩١٧', facts)).toBeNull();
    // And facts in Arabic-Indic digits too.
    expect(pinWeakness('250790', { employeeCode: null, birthDate: '١٩٩٠-٠٧-٢٥' })).toBe(
      'birthDate',
    );
  });

  it('without the summary, only the patterns; what is not a PIN is not judged', () => {
    expect(pinWeakness('250790', none)).toBeNull();
    expect(pinWeakness('024315', none)).toBeNull();
    expect(pinWeakness('12345', none)).toBeNull();
  });
});

// ── The tries ───────────────────────────────────────────────────────────────────────────────────

describe('where the tries stand', () => {
  it('counts down to the last try; a stored count of 5 or more is spent, never the last try (the next try wipes, whatever its PIN, below)', () => {
    expect(pinGate({ failedPinAttempts: 0, pinRetryNotBefore: null }, NOW)).toEqual({
      kind: 'ready',
      left: 5,
      lastTry: false,
    });
    expect(pinGate({ failedPinAttempts: 4, pinRetryNotBefore: null }, NOW)).toEqual({
      kind: 'ready',
      left: 1,
      lastTry: true,
    });
    for (const failed of [PIN_ATTEMPTS, PIN_ATTEMPTS + 2]) {
      expect(pinGate({ failedPinAttempts: failed, pinRetryNotBefore: null }, NOW)).toEqual({
        kind: 'spent',
      });
      // A wait stored with it changes nothing: spent comes first, as in the count.
      expect(pinGate({ failedPinAttempts: failed, pinRetryNotBefore: NOW + 10_000 }, NOW)).toEqual({
        kind: 'spent',
      });
    }
  });

  it('waits until the wait ends; a wait longer than 30 seconds from now (a clock set back) is over', () => {
    expect(pinGate({ failedPinAttempts: 3, pinRetryNotBefore: NOW + 10_000 }, NOW)).toEqual({
      kind: 'wait',
      until: NOW + 10_000,
      left: 2,
    });
    expect(pinGate({ failedPinAttempts: 3, pinRetryNotBefore: NOW }, NOW).kind).toBe('ready');
    expect(pinGate({ failedPinAttempts: 3, pinRetryNotBefore: NOW + PIN_WAIT_MS }, NOW).kind).toBe(
      'wait',
    );
    expect(
      pinGate({ failedPinAttempts: 3, pinRetryNotBefore: NOW + PIN_WAIT_MS + 1 }, NOW).kind,
    ).toBe('ready');
  });
});

describe('the tries', () => {
  it('the 1st and 2nd wrong PIN leave 4 and 3, each counted before it is answered', async () => {
    await enrolPin();
    expect(await unlockKeyWithPin(WRONG, env())).toEqual({
      kind: 'wrong',
      left: 4,
      waitUntil: null,
      lastTry: false,
    });
    expect(await counters()).toEqual({ failedPinAttempts: 1, pinRetryNotBefore: null });
    expect(await unlockKeyWithPin(WRONG, env())).toEqual({
      kind: 'wrong',
      left: 3,
      waitUntil: null,
      lastTry: false,
    });
    expect(await counters()).toEqual({ failedPinAttempts: 2, pinRetryNotBefore: null });
    expect(heldCopyKey()).toBeNull();
  });

  it('the 3rd starts the 30-second wait; a try during it neither derives nor counts', async () => {
    await enrolPin();
    expect(PIN_WAIT_AFTER).toBe(3);
    await unlockKeyWithPin(WRONG, env());
    await unlockKeyWithPin(WRONG, env());
    expect(await unlockKeyWithPin(WRONG, env())).toEqual({
      kind: 'wrong',
      left: 2,
      waitUntil: clock + PIN_WAIT_MS,
      lastTry: false,
    });
    expect(await counters()).toEqual({ failedPinAttempts: 3, pinRetryNotBefore: clock + 30_000 });

    derived = [];
    clock += 10_000;
    // Even the right PIN waits: nothing is derived, nothing counted, no key held.
    for (const pin of [WRONG, PIN]) {
      expect(await unlockKeyWithPin(pin, env())).toEqual({
        kind: 'wait',
        until: clock + 20_000,
        left: 2,
      });
    }
    expect(derived).toEqual([]);
    expect(await counters()).toEqual({ failedPinAttempts: 3, pinRetryNotBefore: clock + 20_000 });
    expect(heldCopyKey()).toBeNull();
  });

  it('after the wait, the 4th is answered as the last try', async () => {
    await enrolPin();
    for (let attempt = 0; attempt < 3; attempt += 1) await unlockKeyWithPin(WRONG, env());
    clock += PIN_WAIT_MS;
    expect(await unlockKeyWithPin(WRONG, env())).toEqual({
      kind: 'wrong',
      left: 1,
      waitUntil: null,
      lastTry: true,
    });
    expect(
      pinGate((await readHeader()) ?? { failedPinAttempts: 0, pinRetryNotBefore: null }, clock),
    ).toEqual({ kind: 'ready', left: 1, lastTry: true });
  });

  it('the 5th wipes the copy for real: its report sent at once online, the notice and the forms that went', async () => {
    await enrolPin(2);
    for (let attempt = 0; attempt < 4; attempt += 1) {
      if (attempt === PIN_WAIT_AFTER) clock += PIN_WAIT_MS;
      await unlockKeyWithPin(WRONG, env());
    }
    expect(PIN_ATTEMPTS).toBe(5);
    // The app's own notice and count (`reconnect.ts`), drawn by App over the page.
    const outcome = await unlockKeyWithPin(
      WRONG,
      env({ notice: reconnect.notice, discarded: reconnect.discarded }),
    );
    try {
      expect(outcome).toEqual({ kind: 'wiped', discarded: 2 });
      expect(reconnect.notice.get()).toEqual({ reason: 'pinLimit' });
      expect(reconnect.discarded.get()).toBe(2);
    } finally {
      reconnect.notice.set(null);
      reconnect.discarded.set(0);
    }
    expect(await databaseNames()).not.toContain(COPY_DATABASE);
    expect(await readHeader()).toBeNull();
    expect(heldCopyKey()).toBeNull();
    // The report of a wipe the phone decided, sent at once: the page is online.
    await vi.waitFor(() =>
      expect(checks).toEqual([{ grantId: GRANT, checkSecret: SECRET, wiped: true }]),
    );
    // A session in use is kept: the wipe takes the copy, not the sign-in.
    expect(session.getState().auth.status).toBe('signedIn');
  });

  it('the 5th without the network leaves the report for the next contact', async () => {
    online = false;
    await enrolPin();
    await updateHeader(() => ({ failedPinAttempts: 4 }));
    expect(await unlockKeyWithPin(WRONG, env())).toEqual({ kind: 'wiped', discarded: 0 });
    expect(notices).toEqual([{ reason: 'pinLimit' }]);
    expect(discards).toEqual([0]);
    expect(checks).toEqual([]);
    expect(readWipeReport({ storage: () => storage })).toEqual({
      grantId: GRANT,
      checkSecret: SECRET,
    });
    expect(await readHeader()).toBeNull();
  });

  it('the right PIN holds the key, changes no status, and starts the count again', async () => {
    await enrolPin();
    await unlockKeyWithPin(WRONG, env());
    await unlockKeyWithPin(WRONG, env());
    expect(await unlockKeyWithPin(PIN, env())).toEqual({ kind: 'held' });
    expect(heldCopyKey()).not.toBeNull();
    expect(session.getState().auth.status).toBe('signedIn');
    expect(await counters()).toEqual({ failedPinAttempts: 0, pinRetryNotBefore: null });
    // From the last try, too.
    dropCopyKey();
    await updateHeader(() => ({ failedPinAttempts: 4, pinRetryNotBefore: clock - 1 }));
    expect(await unlockKeyWithPin(PIN, env())).toEqual({ kind: 'held' });
    expect(await counters()).toEqual({ failedPinAttempts: 0, pinRetryNotBefore: null });
  });

  it('the PIN typed in Arabic-Indic digits opens the copy set in ASCII, and is not a wrong try', async () => {
    await enrolPin();
    expect(await unlockKeyWithPin('٤٠٢٩١٧', env())).toEqual({ kind: 'held' });
    expect(derived).toEqual([{ pin: PIN, iterations: COUNT }]);
    expect(await counters()).toEqual({ failedPinAttempts: 0, pinRetryNotBefore: null });
  });

  it('a copy whose count is below the floor still opens, with the count recorded', async () => {
    const header = await enrolPin();
    expect(header.pbkdf2Iterations).toBe(COUNT);
    expect(COUNT).toBeLessThan(PIN_PBKDF2_MIN_ITERATIONS);
    expect(await unlockKeyWithPin(PIN, env())).toEqual({ kind: 'held' });
    expect(derived).toEqual([{ pin: PIN, iterations: COUNT }]);
  });

  it('two wrong tries at once count twice', async () => {
    await enrolPin();
    const answers = await Promise.all([
      unlockKeyWithPin(WRONG, env()),
      unlockKeyWithPin(WRONG, env()),
    ]);
    expect(await counters()).toEqual({ failedPinAttempts: 2, pinRetryNotBefore: null });
    expect(answers.map((answer) => (answer.kind === 'wrong' ? answer.left : null)).sort()).toEqual([
      3, 4,
    ]);
    // And at the edge of the wipe: one of the two wipes, the copy is gone.
    await enrolPinAgain(3);
    const last = await Promise.all([
      unlockKeyWithPin(WRONG, env()),
      unlockKeyWithPin(WRONG, env()),
    ]);
    expect(last.map((answer) => answer.kind).sort()).toEqual(['wiped', 'wrong']);
    expect(await readHeader()).toBeNull();
  });

  it('each try is counted before its PIN is derived: a reload meanwhile undoes nothing', async () => {
    await enrolPin();
    const during: Array<Pick<CopyHeader, 'failedPinAttempts' | 'pinRetryNotBefore'>> = [];
    const watched = env({
      deriveKek: async (pin, salt, iterations) => {
        during.push(await counters());
        derived.push({ pin, iterations });
        return kekFromPin(pin, salt, iterations);
      },
    });
    await unlockKeyWithPin(WRONG, watched);
    await unlockKeyWithPin(WRONG, watched);
    await unlockKeyWithPin(PIN, watched);
    // Counted while derived, the right PIN too (the 3rd, with its wait); the right one then starts
    // the count again.
    expect(during).toEqual([
      { failedPinAttempts: 1, pinRetryNotBefore: null },
      { failedPinAttempts: 2, pinRetryNotBefore: null },
      { failedPinAttempts: 3, pinRetryNotBefore: clock + PIN_WAIT_MS },
    ]);
    expect(await counters()).toEqual({ failedPinAttempts: 0, pinRetryNotBefore: null });
  });

  it('tries at once are each counted before any is tried: eight at once try three, and the rest wait', async () => {
    await enrolPin();
    const guesses = ['111112', '111113', '111114', '111115', '111116', '111117', '111118', PIN];
    const answers = await Promise.all(guesses.map((guess) => unlockKeyWithPin(guess, env())));
    expect(answers.map((answer) => answer.kind)).toEqual([
      'wrong',
      'wrong',
      'wrong',
      'wait',
      'wait',
      'wait',
      'wait',
      'wait',
    ]);
    // The right PIN came once the wait had begun: it was never tried, and opened nothing.
    expect(derived.map(({ pin }) => pin)).toEqual(guesses.slice(0, PIN_WAIT_AFTER));
    expect(heldCopyKey()).toBeNull();
    expect(await counters()).toEqual({
      failedPinAttempts: PIN_WAIT_AFTER,
      pinRetryNotBefore: clock + PIN_WAIT_MS,
    });
  });

  it('at the last try, two at once: the first counted is the 5th, and the other wipes untried, even the right PIN', async () => {
    await enrolPin(1);
    await updateHeader(() => ({ failedPinAttempts: PIN_ATTEMPTS - 1 }));
    const answers = await Promise.allSettled([
      unlockKeyWithPin(WRONG, env()),
      unlockKeyWithPin(PIN, env()),
    ]);
    // Only the 5th was derived: the right PIN, a 6th try, was never tried.
    expect(derived).toEqual([{ pin: WRONG, iterations: COUNT }]);
    const kinds = answers.map((answer) =>
      answer.status === 'fulfilled' ? answer.value.kind : 'rejected',
    );
    expect(kinds).toContain('wiped');
    expect(kinds).not.toContain('held');
    expect(heldCopyKey()).toBeNull();
    expect(await readHeader()).toBeNull();
    expect(notices.length).toBeGreaterThan(0);
    expect(new Set(notices.map((notice) => notice?.reason))).toEqual(new Set(['pinLimit']));
    expect(new Set(discards)).toEqual(new Set([1]));
  });

  it('a stored count of 5 or more (a 5th try cut short) wipes on the next try, whatever its PIN, untried', async () => {
    for (const failed of [PIN_ATTEMPTS, PIN_ATTEMPTS + 2]) {
      await enrolPinAgain(failed);
      derived = [];
      notices = [];
      discards = [];
      expect(await unlockKeyWithPin(PIN, env())).toEqual({ kind: 'wiped', discarded: 0 });
      expect(derived).toEqual([]);
      expect(heldCopyKey()).toBeNull();
      expect(await readHeader()).toBeNull();
      expect(notices).toEqual([{ reason: 'pinLimit' }]);
      expect(discards).toEqual([0]);
    }
    // Each wipe's report, sent at once: the page is online.
    await vi.waitFor(() =>
      expect(checks).toEqual([
        { grantId: GRANT, checkSecret: SECRET, wiped: true },
        { grantId: GRANT, checkSecret: SECRET, wiped: true },
      ]),
    );
  });

  it('a count that cannot be written is no try: it rejects, and nothing is derived', async () => {
    await enrolPin();
    const refused = new Error('The storage refused the write');
    const unwritable = env({ updateHeader: () => Promise.reject(refused) });
    for (const pin of [WRONG, PIN]) {
      await expect(unlockKeyWithPin(pin, unwritable)).rejects.toBe(refused);
    }
    expect(derived).toEqual([]);
    expect(heldCopyKey()).toBeNull();
    expect(await counters()).toEqual({ failedPinAttempts: 0, pinRetryNotBefore: null });
  });

  it('a right PIN whose reset cannot be written still holds the key; the try stays counted until the next right PIN', async () => {
    await enrolPin();
    await unlockKeyWithPin(WRONG, env());
    let writes = 0;
    const resetRefused = env({
      updateHeader: (change) => {
        writes += 1;
        return writes === 1 ? updateHeader(change) : Promise.reject(new Error('refused'));
      },
    });
    expect(await unlockKeyWithPin(PIN, resetRefused)).toEqual({ kind: 'held' });
    expect(writes).toBe(2);
    expect(heldCopyKey()).not.toBeNull();
    expect(await counters()).toEqual({ failedPinAttempts: 2, pinRetryNotBefore: null });
    dropCopyKey();
    expect(await unlockKeyWithPin(PIN, env())).toEqual({ kind: 'held' });
    expect(await counters()).toEqual({ failedPinAttempts: 0, pinRetryNotBefore: null });
  });

  it('a copy made again while a PIN was derived (another tab) is not the one tried: the 5th wipes nothing, a right PIN resets nothing', async () => {
    await enrolPin();
    await updateHeader(() => ({ failedPinAttempts: PIN_ATTEMPTS - 1 }));
    /** Derives, then makes the copy again under `grantId` with `failed` tries counted. */
    const remadeWhileDerived = (grantId: string, failed: number): Partial<PinUnlockEnv> =>
      env({
        deriveKek: async (pin, salt, iterations) => {
          const kek = await kekFromPin(pin, salt, iterations);
          await makeAgain(grantId, failed);
          return kek;
        },
      });
    // The 5th: the new copy's key does not open with the old salt, and the new copy is not wiped.
    await expect(unlockKeyWithPin(WRONG, remadeWhileDerived(OTHER_GRANT, 0))).rejects.toMatchObject(
      { failure: 'noCopy' },
    );
    expect((await readHeader())?.grantId).toBe(OTHER_GRANT);
    expect(notices).toEqual([]);
    expect(checks).toEqual([]);
    // A right PIN (the unwrap stands in here): the key held, the new copy's count left alone.
    const held = { ...remadeWhileDerived(THIRD_GRANT, 2), unwrap: async () => undefined };
    expect(await unlockKeyWithPin(PIN, held)).toEqual({ kind: 'held' });
    expect((await readHeader())?.grantId).toBe(THIRD_GRANT);
    expect(await counters()).toEqual({ failedPinAttempts: 2, pinRetryNotBefore: null });
  });

  it('what is not six digits is not a try, and is not counted', async () => {
    await enrolPin();
    for (const typed of [SHORT_PIN, '4029170', '']) {
      await expect(unlockKeyWithPin(typed, env())).rejects.toMatchObject({ failure: 'shape' });
    }
    await expect(unlockKeyWithPin(SHORT_PIN, env())).rejects.toBeInstanceOf(PinError);
    expect(derived).toEqual([]);
    expect(await counters()).toEqual({ failedPinAttempts: 0, pinRetryNotBefore: null });
  });

  it('refuses a fingerprint copy (`method`), and a phone with no copy (`noCopy`)', async () => {
    await expect(unlockKeyWithPin(PIN, env())).rejects.toBeInstanceOf(CopyStoreError);
    const prfSalt: Bytes = crypto.getRandomValues(new Uint8Array(32));
    await makeCopy({
      grant: GRANT_ANSWER,
      userId: ME.id,
      rpId: 'ecms.example.com',
      boundCredentialId: 'Ym91bmQ',
      prfSalt,
      kek: await kekFromPrf(crypto.getRandomValues(new Uint8Array(32)), prfSalt),
      idleMinutes: 30,
      deviceNow: NOW,
    });
    await expect(unlockKeyWithPin(PIN, env())).rejects.toMatchObject({ failure: 'method' });
    expect(derived).toEqual([]);
  });

  it('the unlock screen’s try: the right PIN opens the copy; a wrong one opens nothing', async () => {
    session = makeSession();
    session.dispatch(copyLocked());
    await enrolPin();
    expect(await unlockCopyWithPin(WRONG, env())).toEqual({
      kind: 'wrong',
      left: 4,
      waitUntil: null,
      lastTry: false,
    });
    expect(session.getState().auth.status).toBe('locked');
    const opened = await unlockCopyWithPin(PIN, env());
    expect('outcome' in opened && opened.outcome).toBe('opened');
    expect(session.getState().auth.status).toBe('offline');
    expect(await counters()).toEqual({ failedPinAttempts: 0, pinRetryNotBefore: null });
  });
});

/** Make the PIN copy again on a phone whose copy was just used up, with `failed` tries counted. */
const enrolPinAgain = async (failed: number): Promise<void> => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  await enrolPin();
  await updateHeader(() => ({ failedPinAttempts: failed, pinRetryNotBefore: null }));
};

const OTHER_GRANT = '65f0c0ffee0000000000dcba';
const THIRD_GRANT = '65f0c0ffee0000000000beef';

/** The copy made again under `grantId` (another tab turned offline use off and on), same PIN. */
const makeAgain = async (grantId: string, failed: number): Promise<void> => {
  await clearCopy();
  const pinSalt = makePinSalt();
  await makeCopy({
    unlockMethod: 'pin',
    grant: { ...GRANT_ANSWER, grantId },
    userId: ME.id,
    pinSalt,
    pbkdf2Iterations: COUNT,
    kek: await kekFromPin(PIN, pinSalt, COUNT),
    idleMinutes: 30,
    deviceNow: NOW,
  });
  await updateHeader(() => ({ failedPinAttempts: failed, pinRetryNotBefore: null }));
};

// ── The calibration ─────────────────────────────────────────────────────────────────────────────

/**
 * A phone whose PBKDF2 runs `rate` iterations a second, read on a clock that steps by `coarse` ms
 * (1 ms by default), from `start`. `jank(n)` adds time to the n-th probe (1-based).
 */
const fakePhone = (
  rate: number,
  options: {
    coarse?: number;
    start?: number;
    jank?: (probe: number) => number;
    view?: CalibrationView | null;
  } = {},
): { env: CalibrationEnv; probes: number[]; advance: (ms: number) => void } => {
  let time = options.start ?? 1_000;
  const coarse = options.coarse ?? 1;
  const probes: number[] = [];
  return {
    probes,
    advance: (ms) => {
      time += ms;
    },
    env: {
      now: () => Math.floor(time / coarse) * coarse,
      probe: async (iterations) => {
        probes.push(iterations);
        time += (iterations / rate) * 1_000 + (options.jank?.(probes.length) ?? 0);
      },
      view: options.view ?? null,
    },
  };
};

/** A page's view the spec moves: `leave` hides it, `back` shows it again; `shown` awaits `back`. */
const fakeView = (
  onShown: () => void = () => undefined,
): { view: CalibrationView; leave: () => void; back: () => void; waits: () => number } => {
  let stretch = 0;
  let hidden = false;
  let waits = 0;
  const back = (): void => {
    hidden = false;
    stretch += 1;
  };
  return {
    view: {
      stretch: () => (hidden ? null : stretch),
      shown: async () => {
        if (!hidden) return;
        waits += 1;
        onShown();
        back();
      },
    },
    leave: () => {
      hidden = true;
      stretch += 1;
    },
    back,
    waits: () => waits,
  };
};

/** A clock that reads the given times in turn, and a probe that takes none of its own. */
const scriptedPhone = (readings: number[]): { env: CalibrationEnv; probes: number[] } => {
  const probes: number[] = [];
  let at = 0;
  return {
    probes,
    env: {
      now: () => {
        const reading = readings[Math.min(at, readings.length - 1)] ?? 0;
        at += 1;
        return reading;
      },
      probe: async (iterations) => {
        probes.push(iterations);
      },
      view: null,
    },
  };
};

describe('the calibration (the owner’s decision of 2026-12-06)', () => {
  it('about 1 s of this phone’s own PBKDF2: probes grow to 250 ms, then three at that size', async () => {
    expect(PIN_PBKDF2_TARGET_MS).toBe(1_000);
    const phone = fakePhone(2_000_000);
    expect(await calibratePinIterations(phone.env)).toBe(2_000_000);
    // 100,000 took 50 ms: ×6 aims at 300 ms; then two more at that size.
    expect(phone.probes).toEqual([100_000, 600_000, 600_000, 600_000]);
  });

  it('rounds down to a multiple of 10,000', async () => {
    const count = await calibratePinIterations(fakePhone(1_234_567).env);
    expect(count).toBe(1_230_000);
    expect(count % PIN_CALIBRATION.rounding).toBe(0);
  });

  it('never below the floor, 600,000, on a slow phone', async () => {
    expect(PIN_PBKDF2_MIN_ITERATIONS).toBe(600_000);
    const phone = fakePhone(300_000);
    expect(await calibratePinIterations(phone.env)).toBe(PIN_PBKDF2_MIN_ITERATIONS);
    // 100,000 already took 333 ms: measured at once.
    expect(phone.probes).toEqual([100_000, 100_000, 100_000]);
  });

  it('never above the cap, ten times the floor', async () => {
    expect(PIN_PBKDF2_MAX_ITERATIONS).toBe(10 * PIN_PBKDF2_MIN_ITERATIONS);
    const phone = fakePhone(15_000_000);
    expect(await calibratePinIterations(phone.env)).toBe(PIN_PBKDF2_MAX_ITERATIONS);
    expect(Math.max(...phone.probes)).toBeLessThanOrEqual(PIN_PBKDF2_MAX_ITERATIONS);
  });

  it('the cap reached still under 250 ms is the cap, with no more probes', async () => {
    const phone = fakePhone(40_000_000);
    expect(await calibratePinIterations(phone.env)).toBe(PIN_PBKDF2_MAX_ITERATIONS);
    expect(phone.probes).toEqual([100_000, 800_000, PIN_PBKDF2_MAX_ITERATIONS]);
  });

  it('a 100 ms coarse timer: between two thirds and one and a half times the truth, wherever its ticks fall', async () => {
    // Each reading is within 100 ms of the time taken, and the size measured takes over 200 ms
    // (it read 300 or more), so the fastest of three reads at most 100 ms short of a probe under
    // 300 ms (under 1.5 times the count) and at most 100 ms long of one over 200 ms (over 2/3).
    for (const rate of [650_000, 700_000, 1_000_000, 1_500_000, 2_000_000, 3_500_000, 5_000_000]) {
      for (let start = 1_000; start < 1_100; start += 7) {
        const count = await calibratePinIterations(fakePhone(rate, { coarse: 100, start }).env);
        const truth = Math.min(
          Math.max(rate, PIN_PBKDF2_MIN_ITERATIONS),
          PIN_PBKDF2_MAX_ITERATIONS,
        );
        expect(count / truth, `${rate}/s from ${start}`).toBeGreaterThan(2 / 3);
        expect(count / truth, `${rate}/s from ${start}`).toBeLessThan(1.5);
        expect(count).toBeGreaterThanOrEqual(PIN_PBKDF2_MIN_ITERATIONS);
        expect(count).toBeLessThanOrEqual(PIN_PBKDF2_MAX_ITERATIONS);
      }
    }
  });

  it('one janky sample is passed over: the fastest of the three counts', async () => {
    // The first probe at the final size, or a later one, takes half a second longer.
    for (const janky of [2, 3, 4]) {
      const phone = fakePhone(2_000_000, { jank: (probe) => (probe === janky ? 500 : 0) });
      expect(await calibratePinIterations(phone.env), `probe ${janky}`).toBe(2_000_000);
    }
  });

  it('no timer, or one that gives no usable reading, is the floor', async () => {
    const probe = vi.fn(async () => undefined);
    expect(await calibratePinIterations({ now: null, probe })).toBe(PIN_PBKDF2_MIN_ITERATIONS);
    expect(probe).not.toHaveBeenCalled();
    expect(await calibratePinIterations({ now: () => Number.NaN, probe })).toBe(
      PIN_PBKDF2_MIN_ITERATIONS,
    );
    // A clock that does not move: every probe reads 0 ms, the cap among them.
    expect(await calibratePinIterations({ now: () => 5, probe })).toBe(PIN_PBKDF2_MIN_ITERATIONS);
    // A clock that goes back.
    expect(await calibratePinIterations(scriptedPhone([100, 100, 50]).env)).toBe(
      PIN_PBKDF2_MIN_ITERATIONS,
    );
    // A clock that throws, or a probe that fails: the floor, never a rejection.
    expect(
      await calibratePinIterations({
        now: () => {
          throw new Error('no clock');
        },
        probe,
      }),
    ).toBe(PIN_PBKDF2_MIN_ITERATIONS);
    expect(
      await calibratePinIterations({
        now: () => 0,
        probe: async () => {
          throw new DOMException('no PBKDF2', 'NotSupportedError');
        },
      }),
    ).toBe(PIN_PBKDF2_MIN_ITERATIONS);
  });

  it('the 4-second budget: spent before any probe reached 250 ms, the longest probe estimates', async () => {
    // A tab throttled between probes: each probe reads 200 ms, and 1.3 s pass between them.
    const throttled = scriptedPhone([0, 0, 200, 1_500, 1_700, 3_000, 3_200, 4_500, 4_700]);
    expect(await calibratePinIterations(throttled.env)).toBe(4_000_000);
    expect(throttled.probes).toEqual([100_000, 200_000, 400_000, 800_000]);
    // The longest probe under 50 ms estimates nothing: the floor.
    const short = scriptedPhone([0, 0, 20, 4_100, 4_120]);
    expect(await calibratePinIterations(short.env)).toBe(PIN_PBKDF2_MIN_ITERATIONS);
    expect(short.probes).toEqual([100_000, 800_000]);
  });

  it('the samples stay within the budget', async () => {
    const late = scriptedPhone([0, 0, 50, 3_900, 4_200]);
    expect(await calibratePinIterations(late.env)).toBe(2_000_000);
    expect(late.probes).toEqual([100_000, 600_000]);
  });

  it('a probe the page left view during (the password copied from another app) is timed again, out of the budget', async () => {
    // Without the guard, 5 s away in the first probe would read as a slow phone: the floor.
    const page = fakeView();
    const phone = fakePhone(3_000_000, {
      view: page.view,
      jank: (probe) => {
        if (probe !== 1) return 0;
        page.leave();
        page.back();
        return 5_000;
      },
    });
    expect(await calibratePinIterations(phone.env)).toBe(3_000_000);
    // The first probe timed again; then the growth and the samples as on a page left in view.
    expect(phone.probes).toEqual([100_000, 100_000, 800_000, 800_000, 800_000]);
  });

  it('a page out of view waits to be back before it probes; the wait is not in the budget', async () => {
    let phone: ReturnType<typeof fakePhone> | null = null;
    const page = fakeView(() => phone?.advance(60_000));
    phone = fakePhone(2_000_000, { view: page.view });
    page.leave();
    expect(await calibratePinIterations(phone.env)).toBe(2_000_000);
    expect(page.waits()).toBe(1);
    expect(phone.probes).toEqual([100_000, 600_000, 600_000, 600_000]);
  });

  it('a page that keeps leaving view during the probes: the floor, past 8 timings again', async () => {
    const page = fakeView();
    const phone = fakePhone(3_000_000, {
      view: page.view,
      jank: () => {
        page.leave();
        page.back();
        return 0;
      },
    });
    expect(PIN_CALIBRATION.retimes).toBe(8);
    expect(await calibratePinIterations(phone.env)).toBe(PIN_PBKDF2_MIN_ITERATIONS);
    expect(phone.probes).toHaveLength(PIN_CALIBRATION.retimes + 1);
  });

  it('on the phone: the clock is `performance.now()`, and no page here means no view to watch', async () => {
    let time = 0;
    vi.stubGlobal('performance', { now: () => time });
    const probes: number[] = [];
    // A probe that takes 50 ms of `performance.now()` per 100,000 iterations, and none of the
    // wall clock's: 2,000,000 a second, read on that clock alone.
    const count = await calibratePinIterations({
      probe: async (iterations) => {
        probes.push(iterations);
        time += iterations / 2_000;
      },
    });
    expect(count).toBe(2_000_000);
    expect(probes).toEqual([100_000, 600_000, 600_000, 600_000]);
    // Without `performance`, no clock: the floor, and nothing probed.
    vi.stubGlobal('performance', undefined);
    const none = vi.fn(async () => undefined);
    expect(await calibratePinIterations({ probe: none })).toBe(PIN_PBKDF2_MIN_ITERATIONS);
    expect(none).not.toHaveBeenCalled();
  });

  it('the probe never sees the PIN: it is given a count, over random bytes of its own', async () => {
    const raw: Array<{ bytes: Uint8Array; usages: readonly string[] }> = [];
    const importKey = crypto.subtle.importKey.bind(crypto.subtle);
    const spy = vi
      .spyOn(crypto.subtle, 'importKey')
      .mockImplementation((format, keyData, algorithm, extractable, usages) => {
        if (algorithm === 'PBKDF2' && keyData instanceof Uint8Array) {
          raw.push({ bytes: new Uint8Array(keyData), usages: [...usages] });
        }
        return importKey(
          format as 'raw',
          keyData as BufferSource,
          algorithm as Algorithm,
          extractable,
          usages as KeyUsage[],
        );
      });
    const given: unknown[][] = [];
    let time = 0;
    try {
      // The real probe, on a clock that reads each probe as 300 ms: three probes of 100,000.
      await calibratePinIterations({
        now: () => time,
        probe: async (...args) => {
          given.push(args);
          await pbkdf2Probe(...args);
          time += 300;
        },
      });
      // The enrolment then derives the KEK from the PIN: that, and only that, reads its digits.
      await kekFromPin(PIN, makePinSalt(), COUNT);
    } finally {
      spy.mockRestore();
    }
    expect(given).toEqual([[100_000], [100_000], [100_000]]);
    const pinBytes = new TextEncoder().encode(PIN).join(',');
    const probes = raw.filter((entry) => entry.usages.includes('deriveBits'));
    expect(probes).toHaveLength(3);
    for (const probe of probes) {
      expect(probe.bytes).toHaveLength(32);
      expect(probe.bytes.join(',')).not.toBe(pinBytes);
    }
    expect(new Set(probes.map((probe) => probe.bytes.join(','))).size).toBe(3);
    expect(raw.filter((entry) => entry.bytes.join(',') === pinBytes)).toHaveLength(1);
  });

  it('runs once per page: later calls share the first one’s count', async () => {
    const first = fakePhone(2_000_000);
    const second = fakePhone(5_000_000);
    const counted = pinIterations(first.env);
    expect(pinIterations(second.env)).toBe(counted);
    expect(await counted).toBe(2_000_000);
    expect(await pinIterations()).toBe(2_000_000);
    expect(first.probes).toHaveLength(4);
    expect(second.probes).toEqual([]);
  });
});
