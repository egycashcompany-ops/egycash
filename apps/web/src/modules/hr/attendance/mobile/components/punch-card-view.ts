// The welcome card «الحضور والانصراف», decided in one place.
//
// «عايز فوق عيد ميلادك اللى فى الـ Landing Page يبقى فى إمكانية الحضور بالبصمة» — from the phone
// only, for every employee, inside any drawn area, with the location on; one check-in and one
// check-out a day, and the FIRST punch of each counts, whichever way it was made («لأ الاولى لان
// لو حسبت التانية هيتحسب متأخر ! بس هنسجلها عادى»).
//
// Pure. What the card shows follows from four things: what the server said about the day (the
// counted check-in and check-out, the phone binding), what this browser knows about itself (is it
// a phone, can it ask for a fingerprint, which device key it holds), where the location stands, and
// what the card is busy doing.
// The container gathers them, this file decides, the view draws — so every state can be pinned by
// a test without a phone, a fingerprint or a GPS fix.
import {
  type Locale,
  type MobilePunchKind,
  type MobilePunchPlaceDto,
  type MobilePunchRefusal,
  type MyMobileAttendanceDto,
  type MyPunchDto,
} from '@ecms/contracts';
import { hasError } from '../../../../../shared/lib/errors';
import { formatDate, formatDateTime, formatNumber } from '../../../../../shared/lib/format';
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
 *   confirming  — the registered phone is proving itself in a browser that lacks its key;
 *   preparing   — the challenge is being fetched (only when none was ready at the tap);
 *   verifying   — the fingerprint prompt is open, then the punch is on its way.
 */
export type PunchBusy = 'registering' | 'confirming' | 'preparing' | 'verifying';

/** Where the location stands, in the words the card uses. */
export type PunchLocation =
  | { state: 'needsPermission' }
  | { state: 'locating' }
  | { state: 'denied' }
  | { state: 'unavailable' }
  | { state: 'imprecise'; meters: number }
  | { state: 'ok'; meters: number };

/**
 * Where a good position is, against the areas, as the server measured it (owner, 2026-12-27: the
 * employee is told before the press whether they are inside, and how far from where they are not):
 *   inside  — a punch from here is accepted;
 *   outside — it would be refused: the nearest area, how far its edge is, and whether the phone's
 *             own error reaches it (`mayBeInside`) — then waiting for a finer position can be enough,
 *             and walking may not be needed;
 *   noArea  — no area is active anywhere, which only HR can change.
 */
export type PunchPlace =
  | { state: 'inside'; area: string }
  | { state: 'outside'; area: string; meters: number; mayBeInside: boolean }
  | { state: 'noArea' };

/** What went wrong last: a refusal the server (or the phone) named, or a plain message. */
export type PunchProblem =
  { kind: 'refusal'; reason: MobilePunchRefusal } | { kind: 'message'; text: string };

/** The day the server speaks for — every state with an answer carries it. */
export interface PunchDay {
  workDate: string;
  shift: MyMobileAttendanceDto['shift'];
  checkIn: MyPunchDto | null;
  checkOut: MyPunchDto | null;
  /**
   * The punch the phone can still add to the day (`punchKindOf`), or null. A departure that is not
   * a check-out is marked «آخر بصمة حتى الآن» only while this is still `out`.
   */
  next: MobilePunchKind | null;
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
  /**
   * A phone whose browser cannot ask for a fingerprint (`canAskFingerprint`): neither a registration
   * nor a punch can be made in it, so the card says which browser to open instead of offering one.
   */
  | ({ state: 'otherBrowser'; registeredLabel: string | null } & PunchDay)
  /** No phone registered yet: the one-time registration, this phone the person's at once. */
  | ({ state: 'unregistered' } & PunchDay & Doing)
  /**
   * A phone is registered, and this browser does not hold its key. Which of two things that is, only
   * the phone's fingerprint can say: the registered phone itself (another browser, a cleared one),
   * which confirms itself here; or another phone, which HR's removing the registered one lets in.
   */
  | ({ state: 'otherPhone'; registeredLabel: string } & PunchDay & Doing)
  /** This is the registered phone, and the day still has a punch to make. */
  | ({
      state: 'ready';
      kind: MobilePunchKind;
      location: PunchLocation;
      /** Null until the server has said, and while the location is not good: the card claims nothing. */
      place: PunchPlace | null;
      /**
       * The punch held back until this instant (ISO, the server's clock), for one of three reasons
       * (`opensFor`), each a punch the server would not write because it could never count:
       *   `day`      — the work date's punches have not opened yet (`dayOpensAt`): before its window
       *                no day can count a punch, and the date's one phone check-in would be spent;
       *   `checkOut` — a check-out within the organization's re-tap gap (`minPunchGapMinutes`) of
       *                the check-in would be the check-in again;
       *   `retap`    — a punch within the gap of a later scan (`retapOpensAt`) would be folded into
       *                it: a reader's check-out pressed on arrival, a scan with no direction at
       *                the exit.
       * Null when nothing holds the punch back.
       */
      opensAt: string | null;
      opensFor: 'day' | 'checkOut' | 'retap' | null;
      /**
       * The gap `opensAt` was measured with, as the server sent it: the words under the button
       * name it. The setting is the organization's (`hr.attendance.minPunchGapMinutes`), so the
       * card carries the number it was handed rather than one of its own.
       */
      minPunchGapMinutes: number;
      /** The big button is live: the location is good, nothing holds it back or is in flight. */
      canPunch: boolean;
      /** The location failed: offer to ask again (and report a second failure). */
      canRetryLocation: boolean;
    } & PunchDay &
      Doing)
  /**
   * A check-in and a check-out counted — a real `out`, not a last scan — or the phone's one punch
   * of the kind the day waits for already spent: nothing left the phone can do.
   */
  | ({ state: 'done' } & PunchDay);

export type PunchCardState = PunchCardView['state'];

export interface PunchCardInput {
  /** The server's answer about today; `undefined` until it first arrives. */
  data: MyMobileAttendanceDto | undefined;
  /** The query's error (TanStack's `null` when none). */
  loadError: unknown;
  /** `null` until the browser has been asked. */
  isPhone: boolean | null;
  /** This browser can ask the phone for a fingerprint at all; read with `isPhone`. */
  canAskFingerprint: boolean;
  /** The device key this browser holds: `undefined` until read, `null` when it holds none. */
  localKeyId: string | null | undefined;
  /** `null` until the browser has been asked. */
  permission: LocationPermission | null;
  /** The card has asked the phone for a position (the watch is running or has run). */
  locationRequested: boolean;
  /** The latest answer from the position watch. */
  fixResult: FixResult | null;
  /** What the server said of that position (`placeShown`); null while it has not. */
  place: MobilePunchPlaceDto | null;
  now: Date;
  busy: PunchBusy | null;
  refusal: MobilePunchRefusal | null;
  /** A failure that is not a refusal, already in the reader's words. */
  errorText: string | null;
  /**
   * The server's clock minus this browser's, from the last answer (`serverTime` against when it
   * arrived) — the window after a check-in is the server's to measure. 0 when unknown.
   */
  serverOffsetMs?: number;
}

// ── The decision ─────────────────────────────────────────────────────────────

/**
 * The punch the day is waiting for from the phone — `null` once it has its check-in and its
 * CHECK-OUT, or once the phone's one punch of the kind it waits for is spent.
 *
 * A departure is a check-out only when its scan said `out`. With nobody checked out, the engine
 * still reports the last later scan as the departure — a lunch-break code at 13:00, a presence-only
 * reader — and the day row reads «انصراف 13:00» until a check-out replaces it (the first check-out
 * after the arrival is the departure, whichever recorded it). Read as done, the card would hide
 * the one button that fixes the day: 09:00–17:00 with a reader's 08:40 and a break scan at 13:00
 * would stay four hours of early leave.
 *
 * The work date holds one phone check-in and one phone check-out, counted or not
 * (`phoneRecorded`): a phone check-out that a reader scan synced afterwards swallowed still holds
 * its slot. Offered again, the button could only answer «already recorded», so the card offers
 * nothing. (A server from before the field sends none: nothing is taken to be spent.)
 */
export const punchKindOf = (day: {
  checkIn: MyPunchDto | null;
  checkOut: MyPunchDto | null;
  phoneRecorded?: MyMobileAttendanceDto['phoneRecorded'] | undefined;
}): MobilePunchKind | null => {
  const waiting: MobilePunchKind | null =
    day.checkIn === null
      ? 'in'
      : day.checkOut === null || day.checkOut.direction !== 'out'
        ? 'out'
        : null;
  return waiting !== null && day.phoneRecorded?.[waiting] === true ? null : waiting;
};

/**
 * When a check-out after this check-in can first count — or `null` when nothing holds it back.
 *
 * The gap is the organization's setting (`hr.attendance.minPunchGapMinutes`), the same number the
 * day row is derived with, and the server's rule is STRICTLY less: a check-out less than the gap
 * after the counted check-in is not written, one exactly the gap after it is written and counts
 * (the engine keeps a scan the gap apart as a second visit). So the earliest instant is the
 * check-in plus the gap itself, rounded up to the whole minute the card shows — the button never
 * wakes up before the time it said.
 *
 * A gap of 0 switches re-tap collapsing off: the server holds nothing back, and neither does the
 * card (rounding up would hold the button for up to a minute the server never asked for). A gap
 * that is not a number — a server older than the setting, mid-deploy — holds nothing back either:
 * the server still holds back a check-out it would not write, so the worst case is a punch that
 * answers with the day as it stands, never a button that stays shut.
 */
export const checkOutOpensAt = (checkIn: MyPunchDto, minPunchGapMinutes: number): Date | null => {
  if (!Number.isFinite(minPunchGapMinutes) || minPunchGapMinutes <= 0) return null;
  return upToTheMinute(Date.parse(checkIn.at) + minPunchGapMinutes * 60_000);
};

/** An instant rounded up to the whole minute the card shows: never earlier than it says. */
const upToTheMinute = (ms: number): Date => new Date(Math.ceil(ms / 60_000) * 60_000);

/**
 * When a punch would no longer be folded into the last scan the engine keeps (`retapOpensAt`, the
 * server's: it sees every scan, the card only the counted two), rounded up to the minute — or null
 * (none sent, mid-deploy, or nothing held back).
 */
export const retapHoldOf = (data: Pick<MyMobileAttendanceDto, 'retapOpensAt'>): Date | null => {
  if (data.retapOpensAt == null) return null;
  const at = Date.parse(data.retapOpensAt);
  return Number.isFinite(at) ? upToTheMinute(at) : null;
};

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

/** The server's answer about a position, in what the card can say of it. */
export const placeOf = (dto: MobilePunchPlaceDto, accuracyMeters: number): PunchPlace => {
  if (dto.area === null) return { state: 'noArea' };
  const { name: area, distanceMeters: meters } = dto.area;
  return dto.inside
    ? { state: 'inside', area }
    : { state: 'outside', area, meters, mayBeInside: meters <= accuracyMeters };
};

/** What the card can explain under the location: how to allow it, or how to make it precise. */
export type LocationSteps = 'allow' | 'precise';

/**
 * Which steps the card offers, given the ones it offered before. They come with a location that is
 * blocked or too rough, and stay while the next position is looked for or fails to come: the watch
 * starts again whenever a position grows old or the person returns from the phone's settings, and
 * steps that went away meanwhile would go from under the reader's eyes.
 */
export const locationStepsAfter = (
  before: LocationSteps | null,
  state: PunchLocation['state'],
): LocationSteps | null => {
  switch (state) {
    case 'denied':
      return 'allow';
    case 'imprecise':
      return 'precise';
    case 'locating':
    case 'unavailable':
      return before;
    case 'needsPermission':
    case 'ok':
      return null;
  }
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
    return hasError(input.loadError)
      ? { state: 'error', error: input.loadError }
      : { state: 'loading' };
  }
  // Until the browser has said what it is, any guess would flash the wrong card.
  if (input.isPhone === null) return { state: 'loading' };

  const kind = punchKindOf(data);
  const day: PunchDay = {
    workDate: data.workDate,
    shift: data.shift,
    checkIn: data.checkIn,
    checkOut: data.checkOut,
    next: kind,
  };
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

  // Nothing the card could offer works in this browser. A registered person's finished day still
  // reads as done: there is nothing left to open another browser for.
  if (!input.canAskFingerprint) {
    if (device.status === 'none') return { state: 'otherBrowser', ...day, registeredLabel: null };
    if (kind === null) return { state: 'done', ...day };
    return { state: 'otherBrowser', ...day, registeredLabel: device.label };
  }

  // On the phone, the binding comes before the day: a phone not registered yet is something to do
  // now, whatever was punched today on the fingerprint device.
  const doing: Doing = { busy: input.busy, problem: problemOf(input.refusal, input.errorText) };
  if (device.status === 'none') return { state: 'unregistered', ...day, ...doing };
  if (input.localKeyId === undefined) return { state: 'loading' };
  if (device.keyId !== input.localKeyId) {
    return { state: 'otherPhone', ...day, ...doing, registeredLabel: device.label };
  }
  if (kind === null) return { state: 'done', ...day };

  const location = locationOf(
    input.permission,
    input.locationRequested,
    input.fixResult,
    input.now,
  );
  const place =
    location.state === 'ok' && input.place !== null ? placeOf(input.place, location.meters) : null;
  // «You were outside» is over once the person is in: left in red beside «you are inside», it would
  // read as the answer to a press they have yet to make.
  const problem =
    place?.state === 'inside' && input.refusal === 'outsideAreas' ? null : doing.problem;
  // A check-out right after the check-in (a second tap on the same big button) is the same punch:
  // the server would not write it, so the card does not offer it until it can count. Nor a punch
  // within the gap of any other scan the engine keeps (`retapOpensAt` — a reader's check-out
  // pressed on arrival, a scan with no direction at the exit), nor one before the work date's
  // window opens (`dayOpensAt`), which no day could count. When more than one holds, the button
  // waits for the latest; on a tie the check-in's own words are the ones said.
  const serverNow = input.now.getTime() + (input.serverOffsetMs ?? 0);
  const { minPunchGapMinutes } = data;
  const outOpens =
    kind === 'out' && day.checkIn !== null
      ? checkOutOpensAt(day.checkIn, minPunchGapMinutes)
      : null;
  // `== null`: a server from before the field (mid-deploy) sends none, and holds nothing back.
  const dayOpens = data.dayOpensAt == null ? null : new Date(data.dayOpensAt);
  const holds = [
    { at: dayOpens, reason: 'day' as const },
    { at: outOpens, reason: 'checkOut' as const },
    { at: retapHoldOf(data), reason: 'retap' as const },
  ].filter(
    (h): h is { at: Date; reason: 'day' | 'checkOut' | 'retap' } =>
      h.at !== null && Number.isFinite(h.at.getTime()) && h.at.getTime() > serverNow,
  );
  const hold = holds.reduce<(typeof holds)[number] | null>(
    (later, h) => (later === null || h.at.getTime() > later.at.getTime() ? h : later),
    null,
  );
  return {
    state: 'ready',
    ...day,
    ...doing,
    problem,
    kind,
    location,
    place,
    opensAt: hold === null ? null : hold.at.toISOString(),
    opensFor: hold === null ? null : hold.reason,
    minPunchGapMinutes,
    canPunch: location.state === 'ok' && input.busy === null && hold === null,
    canRetryLocation:
      (location.state === 'denied' || location.state === 'unavailable') && input.busy === null,
  };
};

// ── Words and numbers ────────────────────────────────────────────────────────

// All in the reader's digits («الأرقام»): Latin unless the reader chose Arabic-Indic.

/** The Cairo wall-clock time of an instant, «08:42» — never the phone's own zone. */
export const cairoClock = (iso: string, locale: Locale): string =>
  formatDateTime(iso, locale, {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'Africa/Cairo',
  });

/** The work date the server named, «الأحد، 29 نوفمبر 2026» — a calendar day, so read as UTC. */
export const workDayText = (workDate: string, locale: Locale): string =>
  formatDate(`${workDate.slice(0, 10)}T00:00:00Z`, locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

/** A count of metres, grouped the reader's way. */
export const metersText = (meters: number, locale: Locale): string =>
  formatNumber(meters, locale, { maximumFractionDigits: 0 });
