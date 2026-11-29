// The welcome card «الحضور والانصراف», decided in one place.
//
// «عايز فوق عيد ميلادك اللى فى الـ Landing Page يبقى فى إمكانية الحضور بالبصمة» — from the phone
// only, for every employee, inside any drawn area, with the location on; one check-in and one
// check-out a day, and the FIRST punch of each counts, whichever way it was made («لأ الاولى لان
// لو حسبت التانية هيتحسب متأخر ! بس هنسجلها عادى»).
//
// Pure. What the card shows follows from four things: what the server said about the day (the
// counted check-in and check-out, the phone binding), what this browser knows about itself (is it
// a phone, which device key it holds), where the location stands, and what the card is busy doing.
// The container gathers them, this file decides, the view draws — so every state can be pinned by
// a test without a phone, a fingerprint or a GPS fix.
import {
  type Locale,
  type MobilePunchKind,
  type MobilePunchRefusal,
  type MyMobileAttendanceDto,
  type MyPunchDto,
} from '@ecms/contracts';
import { hasError } from '../../../../../shared/lib/errors';
import {
  fixIsFresh,
  fixIsPrecise,
  type FixResult,
  type LocationPermission,
} from '../lib/geolocation';

// ── What the card can be doing ───────────────────────────────────────────────

/**
 * The one thing in flight, said on the card while it lasts:
 *   registering — the phone's key and fingerprint credential are being made and sent;
 *   withdrawing — the request waiting for HR is being taken back;
 *   preparing   — the punch challenge is being fetched (only when none was ready at the tap);
 *   verifying   — the fingerprint prompt is open, then the punch is on its way.
 */
export type PunchBusy = 'registering' | 'withdrawing' | 'preparing' | 'verifying';

/** Where the location stands, in the words the card uses. */
export type PunchLocation =
  | { state: 'needsPermission' }
  | { state: 'locating' }
  | { state: 'denied' }
  | { state: 'unavailable' }
  | { state: 'imprecise'; meters: number }
  | { state: 'ok'; meters: number };

/** What went wrong last: a refusal the server (or the phone) named, or a plain message. */
export type PunchProblem =
  | { kind: 'refusal'; reason: MobilePunchRefusal }
  | { kind: 'message'; text: string };

/** The day the server speaks for — every state with an answer carries it. */
export interface PunchDay {
  workDate: string;
  shift: MyMobileAttendanceDto['shift'];
  checkIn: MyPunchDto | null;
  checkOut: MyPunchDto | null;
}

interface Doing {
  busy: PunchBusy | null;
  problem: PunchProblem | null;
}

export type PunchCardView =
  | { state: 'loading' }
  | { state: 'error'; error: unknown }
  /** Not a phone: the day, read-only, and where a punch can be made from. */
  | ({
      state: 'desktop';
      device: MyMobileAttendanceDto['device']['status'];
      registeredLabel: string | null;
    } & PunchDay)
  /** No phone bound and none requested: the one-time registration. */
  | ({ state: 'unregistered' } & PunchDay & Doing)
  /** This phone's request waits for HR: the code to show them. */
  | ({ state: 'pendingHere'; matchCode: string } & PunchDay & Doing)
  /** Another phone's request waits (or this phone lost its key). */
  | ({ state: 'pendingElsewhere' } & PunchDay & Doing)
  /** A phone is approved, but not this one. */
  | ({ state: 'otherPhone'; registeredLabel: string } & PunchDay & Doing)
  /** This is the approved phone, and the day still has a punch to make. */
  | ({
      state: 'ready';
      kind: MobilePunchKind;
      location: PunchLocation;
      /** The big button is live: the location is good and nothing is in flight. */
      canPunch: boolean;
      /** The location failed: offer to ask again (and report a second failure). */
      canRetryLocation: boolean;
    } & PunchDay &
      Doing)
  /** Both counted: nothing left to do today. */
  | ({ state: 'done' } & PunchDay);

export type PunchCardState = PunchCardView['state'];

export interface PunchCardInput {
  /** The server's answer about today; `undefined` until it first arrives. */
  data: MyMobileAttendanceDto | undefined;
  /** The query's error (TanStack's `null` when none). */
  loadError: unknown;
  /** `null` until the browser has been asked. */
  isPhone: boolean | null;
  /** The device key this browser holds: `undefined` until read, `null` when it holds none. */
  localKeyId: string | null | undefined;
  /** `null` until the browser has been asked. */
  permission: LocationPermission | null;
  /** The card has asked the phone for a position (the watch is running or has run). */
  locationRequested: boolean;
  /** The latest answer from the position watch. */
  fixResult: FixResult | null;
  now: Date;
  busy: PunchBusy | null;
  refusal: MobilePunchRefusal | null;
  /** A failure that is not a refusal, already in the reader's words. */
  errorText: string | null;
}

// ── The decision ─────────────────────────────────────────────────────────────

/** The punch the day is waiting for — `null` once both are counted. */
export const punchKindOf = (day: {
  checkIn: MyPunchDto | null;
  checkOut: MyPunchDto | null;
}): MobilePunchKind | null =>
  day.checkIn === null ? 'in' : day.checkOut === null ? 'out' : null;

/**
 * The location, as the card says it. A position the watch reported wins over what the permission
 * said before it (the permission is read once, and goes stale the moment the person answers the
 * browser's prompt); without one, the permission decides whether to ask or to wait.
 */
export const locationOf = (
  permission: LocationPermission | null,
  requested: boolean,
  fixResult: FixResult | null,
  now: Date,
): PunchLocation => {
  if (fixResult !== null) {
    if (!fixResult.ok) {
      return { state: fixResult.reason === 'locationDenied' ? 'denied' : 'unavailable' };
    }
    const { fix } = fixResult;
    // An old fix proves nothing about where the person is now: wait for the next one.
    if (!fixIsFresh(fix, now)) return { state: 'locating' };
    const meters = Math.max(1, Math.round(fix.accuracyMeters));
    return fixIsPrecise(fix) ? { state: 'ok', meters } : { state: 'imprecise', meters };
  }
  if (permission === 'denied') return { state: 'denied' };
  if (permission === 'prompt' && !requested) return { state: 'needsPermission' };
  return { state: 'locating' };
};

const problemOf = (
  refusal: MobilePunchRefusal | null,
  errorText: string | null,
): PunchProblem | null =>
  refusal !== null
    ? { kind: 'refusal', reason: refusal }
    : errorText !== null
      ? { kind: 'message', text: errorText }
      : null;

export const derivePunchCard = (input: PunchCardInput): PunchCardView => {
  const { data } = input;
  // An answer already on screen stays there when a refresh fails; only a card with nothing to
  // show says it could not be read.
  if (data === undefined) {
    return hasError(input.loadError) ? { state: 'error', error: input.loadError } : { state: 'loading' };
  }
  // Until the browser has said what it is, any guess would flash the wrong card.
  if (input.isPhone === null) return { state: 'loading' };

  const day: PunchDay = {
    workDate: data.workDate,
    shift: data.shift,
    checkIn: data.checkIn,
    checkOut: data.checkOut,
  };
  const kind = punchKindOf(data);
  const { device } = data;

  if (!input.isPhone) {
    if (kind === null) return { state: 'done', ...day };
    return {
      state: 'desktop',
      ...day,
      device: device.status,
      registeredLabel: device.status === 'active' ? device.label : null,
    };
  }

  // On the phone, the binding comes before the day: a request waiting for HR is something to do
  // now, whatever was punched today on the fingerprint device.
  const doing: Doing = { busy: input.busy, problem: problemOf(input.refusal, input.errorText) };
  if (device.status === 'none') return { state: 'unregistered', ...day, ...doing };
  if (input.localKeyId === undefined) return { state: 'loading' };
  if (device.status === 'pending') {
    return device.keyId === input.localKeyId
      ? { state: 'pendingHere', ...day, ...doing, matchCode: device.matchCode }
      : { state: 'pendingElsewhere', ...day, ...doing };
  }
  if (device.keyId !== input.localKeyId) {
    return { state: 'otherPhone', ...day, ...doing, registeredLabel: device.label };
  }
  if (kind === null) return { state: 'done', ...day };

  const location = locationOf(input.permission, input.locationRequested, input.fixResult, input.now);
  return {
    state: 'ready',
    ...day,
    ...doing,
    kind,
    location,
    canPunch: location.state === 'ok' && input.busy === null,
    canRetryLocation:
      (location.state === 'denied' || location.state === 'unavailable') && input.busy === null,
  };
};

// ── Words and numbers ────────────────────────────────────────────────────────

/** Western digits in both languages, as everywhere in the app. */
export const intlLocale = (locale: Locale): string =>
  locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB';

/** The Cairo wall-clock time of an instant, «08:42» — never the phone's own zone. */
export const cairoClock = (iso: string, locale: Locale): string =>
  new Intl.DateTimeFormat(intlLocale(locale), {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'Africa/Cairo',
  }).format(new Date(iso));

/** The work date the server named, «الأحد، 29 نوفمبر 2026» — a calendar day, so read as UTC. */
export const workDayText = (workDate: string, locale: Locale): string =>
  new Intl.DateTimeFormat(intlLocale(locale), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${workDate.slice(0, 10)}T00:00:00Z`));

/** A count of metres, grouped the reader's way. */
export const metersText = (meters: number, locale: Locale): string =>
  new Intl.NumberFormat(intlLocale(locale), { maximumFractionDigits: 0 }).format(meters);
