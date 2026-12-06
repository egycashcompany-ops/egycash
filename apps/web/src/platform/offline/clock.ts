// The 72 hours and the phone's clock (offline-mode design §3.9, ADR-043 decision 9). Pure: every
// time is milliseconds since the epoch, and the phone's time is passed in, never read here, so the
// rules are tested by table (`clock.spec.ts`).
//
// THE ANCHOR. Every answer from the server (an issue, a renew or a check) gives its own time; the
// header keeps it as `lastContactServerAt`, the phone's time at that answer as
// `lastContactDeviceAt`, resets `highWaterDeviceAt` to that same phone time (so a clock put right
// at a contact is not then read as one set back), and keeps the `expiresAt` it gave
// (`timingAtContact`). Only a renew moves `expiresAt` on the server; a check reports it unchanged.
//
// OFFLINE the phone counts the time since that contact with its own clock:
// `effectiveServerNow = lastContactServerAt + (deviceNow − lastContactDeviceAt)`. A clock that was
// already wrong at the contact cancels out, because both terms read the same clock; a time-zone
// change moves nothing, because epoch time has no zone.
//
// What `readClock` answers, the first that holds:
//   · `wipe`    — more than 7 days past `expiresAt`: the whole copy goes (§3.8 step 0's report);
//   · `expired` — `effectiveServerNow ≥ expiresAt`, or the header already says so: lock, delete
//                 the reads, keep the key wraps and the queue, `expiry.ended`; a clock set back
//                 afterwards never brings the copy back;
//   · `clock`   — the phone reads more than 5 minutes earlier than the highest time it has seen
//                 since the contact, or than the contact itself: the unlock is refused and nothing
//                 is deleted, because the person may be innocent;
//   · `open`    — none of these.
// Expiry comes before the suspect clock: a clock moved back reads less time, not more, so a copy
// expired by its reading is expired by any later one.
//
// `highWaterDeviceAt` is raised (`raiseHighWater`) at each unlock, every 60 s while unlocked, on
// lock and on `visibilitychange`; the rules run at boot, at unlock, every 60 s while unlocked and
// on `visibilitychange`. Those triggers are the caller's (`start.ts`, `copy.ts`, S3a.3).
//
// What cannot be caught: a clock set back while the app is closed, to just after the high water.
// The owner accepted that residual (§8 Q5).

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** How far back the phone's clock may read before it is suspect. */
export const CLOCK_SUSPECT_MS = 5 * MINUTE;
/** How often the rules run, and the high water is raised, while the copy is unlocked. */
export const CLOCK_CHECK_EVERY_MS = MINUTE;
/** The last 24 hours: amber, `expiry.soon`. */
export const EXPIRY_SOON_MS = DAY;
/** The last 6 hours: red. */
export const EXPIRY_LAST_MS = 6 * HOUR;
/** An open more than 7 days after expiry wipes the whole copy. */
export const WIPE_AFTER_EXPIRY_MS = 7 * DAY;

/** The header's timing fields (§3.5). */
export interface CopyTiming {
  lastContactServerAt: number;
  lastContactDeviceAt: number;
  expiresAt: number;
  highWaterDeviceAt: number;
  expired: boolean;
}

export type ClockVerdict = 'open' | 'clock' | 'expired' | 'wipe';

/** How the time left is announced (§3.9): `unlock.until` always, amber and then red near the end. */
export type ExpiryTone = 'plain' | 'amber' | 'red';

export interface ClockReading {
  verdict: ClockVerdict;
  /** The server's time as the phone counts it. */
  effectiveServerNow: number;
  /** Until `expiresAt`, never below 0. */
  remainingMs: number;
  /** Plain until the last 24 hours, amber in them, red in the last 6; red once expired. */
  tone: ExpiryTone;
  /**
   * `expiresAt` as the phone's own clock will read it: what `unlock.until` shows, so the hour on
   * screen agrees with the phone's clock even when that clock is off.
   */
  untilDeviceAt: number;
}

/** The server's time as the phone counts it since the last contact. */
export const effectiveServerNow = (timing: CopyTiming, deviceNow: number): number =>
  timing.lastContactServerAt + (deviceNow - timing.lastContactDeviceAt);

/** The phone reads more than 5 minutes before the high water or the last contact. */
export const isClockSuspect = (timing: CopyTiming, deviceNow: number): boolean =>
  deviceNow < timing.highWaterDeviceAt - CLOCK_SUSPECT_MS ||
  deviceNow < timing.lastContactDeviceAt - CLOCK_SUSPECT_MS;

/** The high water after the phone read `deviceNow`: the largest time seen since the contact. */
export const raiseHighWater = (timing: CopyTiming, deviceNow: number): number =>
  Math.max(timing.highWaterDeviceAt, deviceNow);

const toneFor = (remainingMs: number): ExpiryTone => {
  if (remainingMs <= EXPIRY_LAST_MS) return 'red';
  if (remainingMs <= EXPIRY_SOON_MS) return 'amber';
  return 'plain';
};

/** The rules of §3.9 at `deviceNow`. */
export const readClock = (timing: CopyTiming, deviceNow: number): ClockReading => {
  const serverNow = effectiveServerNow(timing, deviceNow);
  const remainingMs = Math.max(0, timing.expiresAt - serverNow);
  let verdict: ClockVerdict;
  if (serverNow > timing.expiresAt + WIPE_AFTER_EXPIRY_MS) verdict = 'wipe';
  else if (timing.expired || serverNow >= timing.expiresAt) verdict = 'expired';
  else if (isClockSuspect(timing, deviceNow)) verdict = 'clock';
  else verdict = 'open';
  return {
    verdict,
    effectiveServerNow: serverNow,
    remainingMs: verdict === 'expired' || verdict === 'wipe' ? 0 : remainingMs,
    tone: verdict === 'expired' || verdict === 'wipe' ? 'red' : toneFor(remainingMs),
    untilDeviceAt: timing.expiresAt - timing.lastContactServerAt + timing.lastContactDeviceAt,
  };
};

/** The server's answer as far as the clock reads it: an issue, or a `keep` from a renew or check. */
export interface ContactAnswer {
  serverTime: string;
  expiresAt: string;
}

const epochOf = (iso: string, field: string): number => {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) throw new RangeError(`The answer's ${field} is not a time`);
  return time;
};

/**
 * The timing fields after an answer received at `deviceNow`: the new anchor, the high water reset
 * to the phone's time of the contact, and the `expiresAt` the server gave.
 */
export const timingAtContact = (
  answer: ContactAnswer,
  deviceNow: number,
): Omit<CopyTiming, 'expired'> => ({
  lastContactServerAt: epochOf(answer.serverTime, 'serverTime'),
  lastContactDeviceAt: deviceNow,
  highWaterDeviceAt: deviceNow,
  expiresAt: epochOf(answer.expiresAt, 'expiresAt'),
});
