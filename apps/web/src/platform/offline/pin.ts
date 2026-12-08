// The PIN (offline-mode design §3.3–§3.5, §3.8, slice S3b; ADR-043 decision 5): the six digits
// that unlock the copy on a phone where the fingerprint path is unavailable (no platform
// authenticator, no PRF result, or passkeys switched off), and nothing of the screens.
//
// WHAT IS A PIN. Six digits. A phone in Arabic types `٠-٩`: every PIN is folded to ASCII first
// (`normalizePin`, `asciiDigits` from the contracts, the owner's decision of 2026-12-06), so a PIN
// set in one script opens in the other and never counts as a wrong try for being typed the other
// way. Refused when set (`pinWeakness`, `pin.weak`): one digit repeated; an ascending or descending
// run, wrap-around included (`890123`, `098765`); the employee code's digits, its last six, padded
// with zeros when shorter; the birth date as `ddmmyy` or `yymmdd`. The last two come from the
// person's cached summary; without it only the patterns are checked.
//
// WHAT IT COSTS (`calibratePinIterations`, the owner's decision of 2026-12-06, «الموبايل يقيس
// نفسه»). PBKDF2-SHA256's iteration count is calibrated on each phone when the PIN is set, to take
// about `PIN_PBKDF2_TARGET_MS` there, never below `PIN_PBKDF2_MIN_ITERATIONS` and never above
// `PIN_PBKDF2_MAX_ITERATIONS` (ten times the floor). There is no measured constant:
//   1. the probe (`copy-crypto.ts` `pbkdf2Probe`) derives 256 bits over a random password and
//      salt, never the PIN, the same primitive and size as the KEK;
//   2. the clock is `performance.now()`, which is monotonic (never `Date.now()`, which the person
//      can move); with none, or one that gives no usable reading, the count is the floor;
//   3. from 100,000 iterations, the probe grows (by `ceil(300 ms / elapsed)`, between 2 and 8
//      times) until one takes 250 ms or more, the cap is reached, 8 probes have run or 4 s have
//      passed;
//   4. at that size two more probes run, within the 4 s, and the fastest of the three counts: jank
//      only ever adds time;
//   5. the count is `iterations × 1000 / fastest`, rounded down to a multiple of 10,000 and held
//      between the floor and the cap. The cap reached still under 250 ms is the cap (unless the
//      reading there is zero: no clock measures that, and the floor is taken); the 4 s spent first
//      is estimated from the longest probe, when it took 50 ms or more, and is the floor otherwise;
//   6. only time in view counts (`document.visibilityState`): a probe waits while the page is out
//      of view, and one the page left view during (to copy the password from another app, or a
//      page frozen meanwhile) is timed again, up to 8 times (then the floor). The time out of view
//      is left out of the 4 s, so a phone does not get the floor for being put aside.
// It runs once per page (`pinIterations`): the PIN form starts it when it is shown and awaits it at
// submit, so a mistyped password does not calibrate again. The count is recorded in the header
// (`pbkdf2Iterations`, fixed for the copy's life), and the unlock always uses the recorded count,
// whatever it is: a copy made under an older floor still opens, and its count rises only when the
// copy is next made (turned off and on).
//
// THE TRIES (`unlockKeyWithPin`, shared by the unlock screen and `PendingSendsSheet`). The counter
// and the wait are the header's (`failedPinAttempts`, `pinRetryNotBefore`), so every tab and both
// screens share them. Every try is counted, in one read and write of the header, BEFORE its PIN is
// derived (`countTry`): tries made at once, from tabs or from both screens, are each counted before
// any is answered, so together they never get past the five; and a reload while a PIN is derived
// undoes nothing (the try stays counted: it fails closed). In that one write:
//   · a stored count of 5 or more (`spent`: a 5th try cut short, even a right one, or a wipe that
//     did not finish) wipes the copy at once, whatever the PIN, and nothing is derived. The
//     screens say so before the try (`unlock.spent`: the next try deletes the copy, even with the
//     right code), never `unlock.lastTry`, whose «a wrong code» would not hold;
//   · while a wait runs, the try is answered `wait`, and nothing is counted or derived;
//   · otherwise the try is counted, and the 3rd starts a 30-second wait (`pin.wait`).
// Then the PIN is derived and tried. A right PIN holds the copy key in memory (`copy.ts`
// `unwrapKey`) and starts the count again. A wrong one is answered from its count: the 4th as the
// last try (`unlock.lastTry`), and the 5th wipes the copy (the owner's list of §8 Q1, «إدخال رمز
// التطبيق خطأً خمس مرات»): the forms it still held are counted from the header, the copy is wiped
// leaving its report (`wipe.ts`, sent at once when online), and the wipe's notice (`pinLimit`,
// `pin.wiped`: five tries that did not open the copy, which holds for a spent count too) says how
// many forms went with it.
// `unlockCopyWithPin` is the unlock screen's: the same, then `copy.ts` `openCopy`.
//
// The PIN is never stored, never sent and never kept: it becomes the KEK (`copy-crypto.ts`
// `kekFromPin`), which is non-extractable and lives only as long as the call that uses it (at
// enrolment, the PIN form that made it ahead, `enrol.ts` `preparePinKey`, and is dropped with it).
import { asciiDigits } from '@ecms/contracts';
import { isOnline } from './connectivity';
import { openCopy, unwrapKey, type OpenOutcome } from './copy';
import {
  CopyCryptoError,
  PIN_SALT_BYTES,
  kekFromPin,
  pbkdf2Probe,
  type Bytes,
} from './copy-crypto';
import {
  CopyStoreError,
  readHeader,
  updateHeader,
  type CopyHeader,
  type HeaderUpdate,
} from './copy-store';
import { reconnect, type ValueStore, type WipeNoticeState } from './reconnect';
import { wipeDeviceCopy, type WipeOptions, type WipeOutcome } from './wipe';

/** A PIN's length (§3.3). */
export const PIN_LENGTH = 6;
/** The wrong PIN that wipes the copy is the 5th (§3.4). */
export const PIN_ATTEMPTS = 5;
/** The wrong PIN that starts the wait is the 3rd (§3.4). */
export const PIN_WAIT_AFTER = 3;
/** The wait (`pin.wait`). */
export const PIN_WAIT_MS = 30_000;

/** The PBKDF2 floor (the owner's decision of 2026-12-06): OWASP's 2023 figure for SHA-256. */
export const PIN_PBKDF2_MIN_ITERATIONS = 600_000;
/** The cap: ten times the floor. */
export const PIN_PBKDF2_MAX_ITERATIONS = 6_000_000;
/** What the count is calibrated to take on the phone that sets the PIN. */
export const PIN_PBKDF2_TARGET_MS = 1_000;

/** How the calibration runs (see the top of this file). */
export const PIN_CALIBRATION = {
  /** The first probe's iterations. */
  firstProbe: 100_000,
  /** A probe this long or longer is measured; a shorter one grows. */
  minProbeMs: 250,
  /** What a growing probe aims at. */
  growToMs: 300,
  /** The probes at the final size, the first included; the fastest counts. */
  samples: 3,
  maxProbes: 8,
  budgetMs: 4_000,
  /** The shortest probe the count is estimated from once the budget is spent. */
  estimateMinMs: 50,
  /** The count is a multiple of this. */
  rounding: 10_000,
  /** A probe the page left view during is timed again, this many times at most; then the floor. */
  retimes: 8,
} as const;

// ── What a PIN is ───────────────────────────────────────────────────────────────────────────────

/** What was typed, as ASCII digits only: Arabic-Indic digits folded, anything else dropped. */
export const normalizePin = (typed: string): string => asciiDigits(typed).replace(/[^0-9]/g, '');

/** Whether `value` is a PIN: six ASCII digits, nothing else (fold it first: `normalizePin`). */
export const isPin = (value: string): boolean => /^[0-9]{6}$/.test(value);

/** Why a PIN is refused when it is set (`pin.weak`). */
export type PinWeakness = 'repeated' | 'run' | 'employeeCode' | 'birthDate';

/** What the person's cached summary tells of them; null where it is not known. */
export interface PinFacts {
  /** The employee code, as the summary has it (`MyEmployeeSummaryDto.code`). */
  employeeCode: string | null;
  /** `YYYY-MM-DD` (`MyEmployeeSummaryDto.birthDate`). */
  birthDate: string | null;
}

/** Each digit the one before it plus `step`, modulo 10: 1 ascends, 9 descends, both wrap. */
const isRun = (pin: string, step: 1 | 9): boolean =>
  [...pin].every(
    (digit, index) => index === 0 || Number(digit) === (Number(pin[index - 1]) + step) % 10,
  );

/** The employee code's digits as a PIN: its last six, padded with zeros when shorter. */
const codePin = (code: string | null): string | null => {
  if (code === null) return null;
  const digits = asciiDigits(code).replace(/[^0-9]/g, '');
  return digits === '' ? null : digits.slice(-PIN_LENGTH).padStart(PIN_LENGTH, '0');
};

/** The birth date as `ddmmyy` and `yymmdd`; none when it is not a `YYYY-MM-DD` day. */
const birthDatePins = (birthDate: string | null): string[] => {
  const match =
    birthDate === null ? null : /^\d{2}(\d{2})-(\d{2})-(\d{2})$/.exec(asciiDigits(birthDate));
  if (match === null) return [];
  const [, yy = '', mm = '', dd = ''] = match;
  return [`${dd}${mm}${yy}`, `${yy}${mm}${dd}`];
};

/**
 * Why `pin` is too easy to guess, or null (§3.3). It is folded first, so a PIN typed in Arabic is
 * judged as the one it opens with; what is not a PIN once folded is not judged (null): its shape is
 * `isPin`'s to refuse.
 */
export const pinWeakness = (pin: string, facts: PinFacts): PinWeakness | null => {
  const digits = normalizePin(pin);
  if (!isPin(digits)) return null;
  if (/^(\d)\1+$/.test(digits)) return 'repeated';
  if (isRun(digits, 1) || isRun(digits, 9)) return 'run';
  if (codePin(facts.employeeCode) === digits) return 'employeeCode';
  if (birthDatePins(facts.birthDate).includes(digits)) return 'birthDate';
  return null;
};

// ── What it costs ───────────────────────────────────────────────────────────────────────────────

/** Whether the page is in view, as the calibration reads it (`document.visibilityState`). */
export interface CalibrationView {
  /** Which stretch in view this is: it changes at each hide and show; null while hidden. */
  stretch: () => number | null;
  /** Resolves once the page is in view (at once when it is). */
  shown: () => Promise<void>;
}

/** What the calibration acts on. The phone's own by default; the specs pass their own. */
export interface CalibrationEnv {
  /** A monotonic clock, in ms (`performance.now`); null where there is none. */
  now: (() => number) | null;
  /** One PBKDF2-SHA256 derivation of this many iterations (`pbkdf2Probe`). It gets no PIN. */
  probe: (iterations: number) => Promise<void>;
  /** Whether the page is in view; null where there is no page to watch. */
  view: CalibrationView | null;
}

const browserClock = (): (() => number) | null =>
  typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? () => performance.now()
    : null;

/** How many times the page has been hidden or shown since the calibration first watched it. */
let viewChanges = 0;
let watchingView = false;

const browserView = (): CalibrationView | null => {
  if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') {
    return null;
  }
  if (!watchingView) {
    watchingView = true;
    document.addEventListener('visibilitychange', () => {
      viewChanges += 1;
    });
  }
  const inView = (): boolean => document.visibilityState !== 'hidden';
  return {
    stretch: () => (inView() ? viewChanges : null),
    shown: () =>
      inView()
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            const back = (): void => {
              if (!inView()) return;
              document.removeEventListener('visibilitychange', back);
              resolve();
            };
            document.addEventListener('visibilitychange', back);
          }),
  };
};

/** A count rounded down to the calibration's step and held between the floor and the cap. */
const heldCount = (count: number): number =>
  Math.min(
    PIN_PBKDF2_MAX_ITERATIONS,
    Math.max(
      PIN_PBKDF2_MIN_ITERATIONS,
      Math.floor(count / PIN_CALIBRATION.rounding) * PIN_CALIBRATION.rounding,
    ),
  );

/** The count that takes the target here, from a probe of `iterations` that took `ms`. */
const countFor = (iterations: number, ms: number): number =>
  Number.isFinite(ms) && ms > 0
    ? heldCount((iterations * PIN_PBKDF2_TARGET_MS) / ms)
    : PIN_PBKDF2_MIN_ITERATIONS;

/** A probe's time, and the clock when it ended; null when the clock gave no usable reading. */
type Reading = { ms: number; at: number } | null;

const calibrate = async ({ now, probe, view }: CalibrationEnv): Promise<number> => {
  if (now === null) return PIN_PBKDF2_MIN_ITERATIONS;
  // Moved later by the time the page spent out of view, which the budget does not count.
  let start = now();
  if (!Number.isFinite(start)) return PIN_PBKDF2_MIN_ITERATIONS;
  let retimes = 0;
  // The clock is read once at the start and once on each side of each probe (and on each side of
  // a wait for the page to come back into view).
  const timed = async (iterations: number): Promise<Reading> => {
    for (;;) {
      if (view !== null && view.stretch() === null) {
        // Out of view: a probe would time the background, so it waits for the page to be back.
        const left = now();
        await view.shown();
        const away = now() - left;
        if (Number.isFinite(away) && away > 0) start += away;
      }
      const stretch = view === null ? null : view.stretch();
      const before = now();
      await probe(iterations);
      const after = now();
      const ms = after - before;
      if (!Number.isFinite(ms) || ms < 0) return null;
      if (view === null || (stretch !== null && view.stretch() === stretch)) {
        return { ms, at: after };
      }
      // The page left view during the probe (another app, a frozen page): that time is not the
      // PBKDF2's. It is timed again, and the time is left out of the budget.
      start += ms;
      retimes += 1;
      if (retimes > PIN_CALIBRATION.retimes) return null;
    }
  };

  let iterations: number = PIN_CALIBRATION.firstProbe;
  let longest = { iterations: 0, ms: 0 };
  for (let probes = 1; ; probes += 1) {
    const reading = await timed(iterations);
    if (reading === null) return PIN_PBKDF2_MIN_ITERATIONS;
    if (reading.ms >= longest.ms) longest = { iterations, ms: reading.ms };

    if (reading.ms >= PIN_CALIBRATION.minProbeMs) {
      // Measured: two more at this size, within the budget; the fastest counts.
      let fastest = reading.ms;
      let at = reading.at;
      for (
        let sample = 1;
        sample < PIN_CALIBRATION.samples && at - start < PIN_CALIBRATION.budgetMs;
        sample += 1
      ) {
        const again = await timed(iterations);
        if (again === null) return PIN_PBKDF2_MIN_ITERATIONS;
        fastest = Math.min(fastest, again.ms);
        at = again.at;
      }
      return countFor(iterations, fastest);
    }
    // The cap, still under the measured size: the cap, unless nothing was measured at all there.
    if (iterations >= PIN_PBKDF2_MAX_ITERATIONS) {
      return reading.ms > 0 ? PIN_PBKDF2_MAX_ITERATIONS : PIN_PBKDF2_MIN_ITERATIONS;
    }
    if (probes >= PIN_CALIBRATION.maxProbes || reading.at - start >= PIN_CALIBRATION.budgetMs) {
      return longest.ms >= PIN_CALIBRATION.estimateMinMs
        ? countFor(longest.iterations, longest.ms)
        : PIN_PBKDF2_MIN_ITERATIONS;
    }
    // A reading of zero (a coarse timer) grows the most: 300 / 0 is Infinity, held to 8.
    const factor = Math.min(8, Math.max(2, Math.ceil(PIN_CALIBRATION.growToMs / reading.ms)));
    iterations = Math.min(PIN_PBKDF2_MAX_ITERATIONS, iterations * factor);
  }
};

/**
 * The PBKDF2 count that takes about `PIN_PBKDF2_TARGET_MS` on this phone (see the top of this
 * file). Never rejects: a probe or a clock that fails gives the floor.
 */
export const calibratePinIterations = (given: Partial<CalibrationEnv> = {}): Promise<number> =>
  (async () =>
    calibrate({
      now: given.now === undefined ? browserClock() : given.now,
      probe: given.probe ?? pbkdf2Probe,
      view: given.view === undefined ? browserView() : given.view,
    }))().catch(() => PIN_PBKDF2_MIN_ITERATIONS);

let calibrated: Promise<number> | null = null;

/**
 * This page's calibration, run once (the PIN form starts it when it is shown, and awaits it at
 * submit). The first call's environment is the one used. Never rejects.
 */
export const pinIterations = (given: Partial<CalibrationEnv> = {}): Promise<number> => {
  calibrated ??= calibratePinIterations(given);
  return calibrated;
};

/** A fresh PIN salt for a new copy: 32 random bytes (§3.5). */
export const makePinSalt = (): Bytes => crypto.getRandomValues(new Uint8Array(PIN_SALT_BYTES));

// ── The tries ───────────────────────────────────────────────────────────────────────────────────

/**
 * Where the tries stand: one may be made now, the wait runs until `until`, or the tries are spent
 * (the next try wipes the copy, whatever its PIN).
 */
export type PinGate =
  | { kind: 'ready'; left: number; lastTry: boolean }
  | { kind: 'wait'; until: number; left: number }
  | { kind: 'spent' };

/**
 * Where the tries stand at `now` (the phone's clock), for the screens and the count: `left` is how
 * many wrong PINs remain before the wipe, `lastTry` when one does. A stored count of 5 or more (a
 * 5th try cut short, even a right one, or a wipe that did not finish) is `spent`: `unlockKeyWithPin`
 * then wipes on the next try, whatever its PIN, without deriving it, and the screens say so
 * (`unlock.spent`). A wait that would end more than `PIN_WAIT_MS` from now was set before the
 * phone's clock went back, and is over: the wait is a pause, not a lock.
 */
export const pinGate = (
  header: Pick<CopyHeader, 'failedPinAttempts' | 'pinRetryNotBefore'>,
  now: number,
): PinGate => {
  if (header.failedPinAttempts >= PIN_ATTEMPTS) return { kind: 'spent' };
  const left = PIN_ATTEMPTS - header.failedPinAttempts;
  const until = header.pinRetryNotBefore;
  if (until !== null && until > now && until - now <= PIN_WAIT_MS) {
    return { kind: 'wait', until, left };
  }
  return { kind: 'ready', left, lastTry: left === 1 };
};

/** What a try came to. */
export type PinUnlock =
  /** The copy key is held in memory; nothing else changed (the sheet then sends). */
  | { kind: 'held' }
  /** Counted. `waitUntil` while the wait it started (or one already running) runs. */
  | { kind: 'wrong'; left: number; waitUntil: number | null; lastTry: boolean }
  /** The wait runs: nothing was derived or counted. */
  | { kind: 'wait'; until: number; left: number }
  /** The 5th wrong PIN: the copy is wiped, with `discarded` unsent forms. */
  | { kind: 'wiped'; discarded: number };

export type PinFailure =
  /** What was given is not six digits, once folded: not a try, and not counted. */
  | 'shape'
  /** The copy on the phone is not unlocked with a PIN. */
  | 'method';

const FAILURE_MESSAGES: Record<PinFailure, string> = {
  shape: 'A PIN is six digits.',
  method: 'This copy is not unlocked with a PIN.',
};

export class PinError extends Error {
  readonly failure: PinFailure;

  constructor(failure: PinFailure) {
    super(FAILURE_MESSAGES[failure]);
    this.name = 'PinError';
    this.failure = failure;
  }
}

/** What a try acts on. The app's own by default; the specs pass their own. */
export interface PinUnlockEnv {
  readHeader: () => Promise<CopyHeader | null>;
  updateHeader: (change: (header: CopyHeader) => HeaderUpdate) => Promise<CopyHeader | null>;
  /** `copy-crypto.ts` `kekFromPin`. */
  deriveKek: (pin: string, pinSalt: Bytes, iterations: number) => Promise<CryptoKey>;
  /** Hold the copy key opened with the KEK (`copy.ts` `unwrapKey`). */
  unwrap: (kek: CryptoKey) => Promise<void>;
  /** The open after a right PIN, for the unlock screen (`copy.ts` `openCopy`). */
  open: () => Promise<OpenOutcome>;
  wipe: (options: WipeOptions) => Promise<WipeOutcome>;
  isOnline: () => boolean;
  /** The wipe's notice and its count of discarded forms (`reconnect.ts`, drawn by App). */
  notice: Pick<ValueStore<WipeNoticeState | null>, 'set'>;
  discarded: Pick<ValueStore<number>, 'set'>;
  /** The phone's clock, ms since the epoch: the wait is stored in the header. */
  now: () => number;
}

const pinUnlockEnv = (given: Partial<PinUnlockEnv>): PinUnlockEnv => ({
  readHeader: given.readHeader ?? readHeader,
  updateHeader: given.updateHeader ?? updateHeader,
  deriveKek: given.deriveKek ?? kekFromPin,
  unwrap: given.unwrap ?? unwrapKey,
  open: given.open ?? (() => openCopy()),
  wipe: given.wipe ?? ((options) => wipeDeviceCopy(options)),
  isOnline: given.isOnline ?? isOnline,
  notice: given.notice ?? reconnect.notice,
  discarded: given.discarded ?? reconnect.discarded,
  now: given.now ?? Date.now,
});

/** What a try's count decided, in its one read and write of the header. */
type Counted =
  /** Counted: `tried` is the header as written, and the PIN is tried with its salt and count. */
  | { kind: 'counted'; tried: CopyHeader; pinSalt: Bytes; iterations: number }
  /** The wait runs: nothing counted, nothing to derive. */
  | { kind: 'wait'; until: number; left: number }
  /** A count of 5 or more is stored: the copy is wiped, whatever the PIN, and nothing derived. */
  | { kind: 'spent'; tried: CopyHeader };

/**
 * Count a try at `now`, in one read and write of the header, BEFORE its PIN is derived: refused
 * while the wait runs; the wipe when a count of 5 or more is stored (a 5th try cut short, or a
 * wipe that did not finish); otherwise one more try, with the wait from the 3rd. Tries made at once
 * (tabs, the two screens) are each counted before any is answered, so together they never get past
 * the five, and a reload while a PIN is derived undoes nothing: the try stays counted.
 */
const countTry = async (env: PinUnlockEnv, now: number): Promise<Counted> => {
  const decided: { counted: Counted | null } = { counted: null };
  const written = await env.updateHeader((stored) => {
    const { unlockMethod, pinSalt, pbkdf2Iterations } = stored;
    if (unlockMethod !== 'pin' || pinSalt === undefined || pbkdf2Iterations === undefined) {
      throw new PinError('method');
    }
    const gate = pinGate(stored, now);
    if (gate.kind === 'spent') {
      decided.counted = { kind: 'spent', tried: stored };
      return {};
    }
    if (gate.kind === 'wait') {
      decided.counted = { kind: 'wait', until: gate.until, left: gate.left };
      return {};
    }
    const failed = stored.failedPinAttempts + 1;
    const counted: HeaderUpdate =
      failed === PIN_WAIT_AFTER
        ? { failedPinAttempts: failed, pinRetryNotBefore: now + PIN_WAIT_MS }
        : { failedPinAttempts: failed };
    decided.counted = {
      kind: 'counted',
      tried: { ...stored, ...counted },
      pinSalt,
      iterations: pbkdf2Iterations,
    };
    return counted;
  });
  if (written === null || decided.counted === null) throw new CopyStoreError('noCopy');
  return decided.counted;
};

/**
 * The 5th wrong PIN, or a try on a copy whose count had already reached it: the forms it still
 * holds are counted from the header, the copy is wiped leaving its report (sent at once when
 * online), and the notice is set. A copy made again meanwhile (another tab) is not the one tried:
 * it is answered `noCopy` and not wiped.
 */
const wipeAtLimit = async (tried: CopyHeader, env: PinUnlockEnv): Promise<PinUnlock> => {
  const current = await env.readHeader();
  if (current === null || current.grantId !== tried.grantId) throw new CopyStoreError('noCopy');
  const discarded = current.queueCount;
  await env.wipe({ report: true, sendReport: env.isOnline() });
  env.discarded.set(discarded);
  env.notice.set({ reason: 'pinLimit' });
  return { kind: 'wiped', discarded };
};

/** A wrong PIN, already counted (`tried` is the header as the count wrote it): the wipe at the 5th. */
const wrongPin = (tried: CopyHeader, env: PinUnlockEnv): Promise<PinUnlock> | PinUnlock => {
  const gate = pinGate(tried, env.now());
  if (gate.kind === 'spent') return wipeAtLimit(tried, env);
  return {
    kind: 'wrong',
    left: gate.left,
    waitUntil: gate.kind === 'wait' ? gate.until : null,
    lastTry: gate.left === 1,
  };
};

/**
 * One try of `typed` on the PIN copy on this phone (see THE TRIES, above): the copy key held in
 * memory with no status changed (`held`), or `wrong`, `wait` or `wiped`. Rejects with `PinError`
 * `shape` (not six digits once folded: not counted) or `method` (not a PIN copy), with
 * `CopyStoreError` `noCopy` when the copy is gone (or was made again while the PIN was tried), and
 * with what the storage or the derivation threw: a count that cannot be written is no try (nothing
 * is derived), and a derivation that fails after its try was counted leaves it counted.
 */
export const unlockKeyWithPin = async (
  typed: string,
  given: Partial<PinUnlockEnv> = {},
): Promise<PinUnlock> => {
  const env = pinUnlockEnv(given);
  const pin = normalizePin(typed);
  if (!isPin(pin)) throw new PinError('shape');
  const counted = await countTry(env, env.now());
  if (counted.kind === 'wait') return counted;
  if (counted.kind === 'spent') return wipeAtLimit(counted.tried, env);

  // The count the copy was made with, whatever it is (a copy made under an older floor opens).
  const { tried } = counted;
  const kek = await env.deriveKek(pin, counted.pinSalt, counted.iterations);
  try {
    await env.unwrap(kek);
  } catch (error) {
    if (error instanceof CopyCryptoError && error.failure === 'unwrap') return wrongPin(tried, env);
    throw error;
  }
  // Right: the count starts again, on the copy the PIN was tried on. A reset that cannot be
  // written leaves the key held all the same, and this try counted: the next right PIN resets it,
  // unless this try was the 5th, when the count is spent and the next try wipes the copy (above).
  await env
    .updateHeader((stored) =>
      stored.grantId !== tried.grantId ||
      (stored.failedPinAttempts === 0 && stored.pinRetryNotBefore === null)
        ? {}
        : { failedPinAttempts: 0, pinRetryNotBefore: null },
    )
    .catch(() => null);
  return { kind: 'held' };
};

/** What the unlock screen's try came to: a refusal of the PIN, or the open's own outcome. */
export type PinOpen = Exclude<PinUnlock, { kind: 'held' }> | OpenOutcome;

/**
 * The unlock screen's try (§3.4): `unlockKeyWithPin`, then, with the key held, `copy.ts`
 * `openCopy` (the clock rules, hydration, then `offline`). Rejects as `unlockKeyWithPin` does.
 */
export const unlockCopyWithPin = async (
  typed: string,
  given: Partial<PinUnlockEnv> = {},
): Promise<PinOpen> => {
  const env = pinUnlockEnv(given);
  const unlocked = await unlockKeyWithPin(typed, env);
  return unlocked.kind === 'held' ? env.open() : unlocked;
};
