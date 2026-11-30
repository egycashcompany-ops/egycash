// The phone check-in's pure rules (D13). No I/O and no clock of its own — every «now» is passed in
// — so each rule the punch service applies is pinned in `mobile-punch.logic.spec.ts`.
//
// What is here, in the order a punch meets it:
//   • `isPhoneUserAgent` — «from the phone only», the same test the browser makes (`isPhone`,
//     apps/web/.../lib/this-device.ts), so the server refuses exactly what the card hides;
//   • `punchSigningPayload` + `verifyDeviceSignature` — the text the phone's own key signs and its
//     check, built EXACTLY as apps/web/.../lib/punch-flow.ts builds it: a different digit and every
//     punch is a `deviceMismatch`;
//   • `positionRefusal` — a fix that is stale, from the future or too rough is no position;
//   • `areaForPunch` / `insideAreaWithTolerance` / `nearestArea` — inside an active area, with the
//     edge tolerance the GPS needs, and how far outside an attempt was when it was not;
//   • `workDateFor` / `yesterdayStillOpen` / `punchCountsOn` / `dayOpensAt` — which work date (D3)
//     a punch belongs to, read off the engine's own punch window (`punchWindowFor`), and whether
//     that window holds the punch yet;
//   • `originOf` — where a counted punch came from, in the employee's words.
//
// ONE GEOMETRY WITH THE REST OF THE APP. Inside a polygon is the contracts' `pointInPolygon` (the
// function the areas page checks with); distances on the ground are great-circle (haversine, the
// contracts' mean Earth radius), never degrees — the same arithmetic as the browser's
// area-geometry.ts, so the map and the server agree on where the edge is.
import { createPublicKey, verify, type KeyObject } from 'node:crypto';
import {
  ATM_MAP_EARTH_RADIUS_METERS,
  MOBILE_PUNCH_DEFAULT_MAX_ACCURACY_M,
  MOBILE_PUNCH_EDGE_TOLERANCE_M,
  MOBILE_PUNCH_MAX_FIX_AGE_SECONDS,
  pointInPolygon,
  round6,
  type AttendanceAreaShape,
  type AttendancePunchDirection,
  type AttendancePunchSource,
  type DevicePublicKey,
  type GeoPoint,
  type MobilePunchKind,
  type MobilePunchRefusal,
  type MyPunchDto,
  type MyPunchOrigin,
} from '@ecms/contracts';
import { addDays, cairoCalendarDate } from '../../shared/business-date';
import { punchWindowFor, shiftWindow, type EngineShift } from '../day-records/derive-day';

// ── «From the phone only» ───────────────────────────────────────────────────

/**
 * A phone, by the browser's own word where it gives one — the `Sec-CH-UA-Mobile` client hint,
 * which is what `navigator.userAgentData.mobile` reads on the phone — else by the user-agent
 * string: an iPhone, or an Android build that says «Mobile» (an Android tablet does not). An iPad,
 * a tablet and a computer are not phones. A declaration, not a proof: the fingerprint and the
 * phone's own key are the proof; this keeps the check-in where the owner put it.
 */
export const isPhoneUserAgent = (
  userAgent: string | null | undefined,
  clientHintMobile?: string | null,
): boolean => {
  if (typeof clientHintMobile === 'string' && clientHintMobile.trim() === '?1') return true;
  const ua = typeof userAgent === 'string' ? userAgent : '';
  return /iPhone|iPod/.test(ua) || /Android.*Mobile/.test(ua);
};

// ── What the phone's key signs ──────────────────────────────────────────────

/** The position as the phone signed it: the body's numbers, re-rounded the way it rounded them. */
export interface SignedPosition {
  lat: number;
  lng: number;
  accuracyMeters: number;
  fixedAt: Date;
}

const round1 = (value: number): number => Math.round(value * 10) / 10;

/**
 * `challenge|kind|lat|lng|accuracy|fixedAt` — byte for byte the browser's `punchSigningPayload`:
 * the point to 6 decimals and the accuracy to 1 (the phone sends the rounded numbers, and rounding
 * them again changes nothing), each number in its shortest JS form (`String`: `30.04442`, never
 * `30.044420`; `-0` is `0`), the fix time as `toISOString()` (UTC, milliseconds).
 */
export const punchSigningPayload = (
  challenge: string,
  kind: MobilePunchKind,
  position: SignedPosition,
): string =>
  [
    challenge,
    kind,
    String(round6(position.lat)),
    String(round6(position.lng)),
    String(round1(position.accuracyMeters)),
    position.fixedAt.toISOString(),
  ].join('|');

/** OpenSSL's name for P-256, as node reports a key's curve. */
const P256 = 'prime256v1';
/** An IEEE P1363 P-256 signature: r‖s, 32 bytes each — what WebCrypto's `sign` answers. */
const P1363_P256_BYTES = 64;
const BASE64URL = /^[A-Za-z0-9_-]+$/;

/**
 * The phone's public key as node holds it, or null when the JWK is not a usable P-256 public key
 * (another curve, a point off the curve, a private member, junk). The registration refuses a phone
 * whose key this cannot read — a key that cannot verify would refuse every punch it signs.
 */
export const devicePublicKeyObject = (jwk: DevicePublicKey): KeyObject | null => {
  try {
    // Only the four public members: whatever else the phone exported is not trusted here.
    const key = createPublicKey({
      key: { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y },
      format: 'jwk',
    });
    if (key.type !== 'public' || key.asymmetricKeyType !== 'ec') return null;
    return key.asymmetricKeyDetails?.namedCurve === P256 ? key : null;
  } catch {
    return null;
  }
};

/**
 * Did the phone's own key sign exactly this text? ECDSA P-256 over SHA-256, the signature as
 * WebCrypto gives it (IEEE P1363, base64url). Never throws: anything unreadable is «no».
 */
export const verifyDeviceSignature = (
  publicKey: DevicePublicKey,
  payload: string,
  signature: string,
): boolean => {
  if (!BASE64URL.test(signature)) return false;
  const bytes = Buffer.from(signature, 'base64url');
  if (bytes.length !== P1363_P256_BYTES) return false;
  const key = devicePublicKeyObject(publicKey);
  if (key === null) return false;
  try {
    return verify(
      'sha256',
      Buffer.from(payload, 'utf8'),
      { key, dsaEncoding: 'ieee-p1363' },
      bytes,
    );
  } catch {
    return false;
  }
};

// ── The position ────────────────────────────────────────────────────────────

/** A fix this far ahead of the server's clock is still taken: a phone's clock drifts a little. */
export const MOBILE_PUNCH_MAX_FIX_FUTURE_SECONDS = 30;

/**
 * Why the position cannot be used, or null: taken more than `MOBILE_PUNCH_MAX_FIX_AGE_SECONDS`
 * ago or more than 30 s in the future (`locationUnavailable` — the phone must take a new one), or
 * rougher than `MOBILE_PUNCH_DEFAULT_MAX_ACCURACY_M` (`lowAccuracy` — too rough to say inside or
 * outside).
 */
export const positionRefusal = (
  position: Pick<SignedPosition, 'accuracyMeters' | 'fixedAt'>,
  now: Date,
): Extract<MobilePunchRefusal, 'locationUnavailable' | 'lowAccuracy'> | null => {
  const fixedAt = position.fixedAt.getTime();
  if (!Number.isFinite(fixedAt)) return 'locationUnavailable';
  const age = now.getTime() - fixedAt;
  if (age > MOBILE_PUNCH_MAX_FIX_AGE_SECONDS * 1000) return 'locationUnavailable';
  if (-age > MOBILE_PUNCH_MAX_FIX_FUTURE_SECONDS * 1000) return 'locationUnavailable';
  if (!(position.accuracyMeters <= MOBILE_PUNCH_DEFAULT_MAX_ACCURACY_M)) return 'lowAccuracy';
  return null;
};

// ── The areas ───────────────────────────────────────────────────────────────

/** The fields of an area that say where it is — a stored area and a DTO both have them. */
export interface AreaGeometry {
  shape: AttendanceAreaShape;
  points: readonly GeoPoint[];
  center: GeoPoint | null;
  radiusMeters: number | null;
}

const RAD = Math.PI / 180;

/** Great-circle distance in metres — the contracts' mean Earth radius, as the browser measures. */
export const haversineMeters = (a: GeoPoint, b: GeoPoint): number => {
  const dLat = (b.lat - a.lat) * RAD;
  const dLng = (b.lng - a.lng) * RAD;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * ATM_MAP_EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(h)));
};

/**
 * The closest point of the segment ab to p, as a point on the ground. Measured in a flat plane
 * about p (metres east and north), which at an area's size is exact to well under a metre; the
 * distance is then the haversine to that point.
 */
const closestOnSegment = (p: GeoPoint, a: GeoPoint, b: GeoPoint): GeoPoint => {
  const kx = Math.cos(p.lat * RAD);
  const ax = (a.lng - p.lng) * kx;
  const ay = a.lat - p.lat;
  const bx = (b.lng - p.lng) * kx;
  const by = b.lat - p.lat;
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSquared = dx * dx + dy * dy;
  const t =
    lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lengthSquared));
  return { lat: a.lat + t * (b.lat - a.lat), lng: a.lng + t * (b.lng - a.lng) };
};

const usableCircle = (
  area: AreaGeometry,
): area is AreaGeometry & { center: GeoPoint; radiusMeters: number } =>
  area.shape === 'circle' &&
  area.center !== null &&
  area.radiusMeters !== null &&
  Number.isFinite(area.radiusMeters) &&
  area.radiusMeters > 0;

/**
 * How far the point is from the area, in metres: 0 inside it (a polygon's boundary counts as
 * inside, as `pointInPolygon` draws it); otherwise the distance to the nearest edge of the outline,
 * or to the circle's rim. `Infinity` for a shape with nothing to measure to — a ring of fewer than
 * three points, a circle without a centre or a radius — which therefore contains nothing.
 */
export const distanceToAreaMeters = (point: GeoPoint, area: AreaGeometry): number => {
  if (area.shape === 'circle') {
    if (!usableCircle(area)) return Infinity;
    return Math.max(0, haversineMeters(point, area.center) - area.radiusMeters);
  }
  const ring = area.points;
  if (ring.length < 3) return Infinity;
  if (pointInPolygon(point, ring)) return 0;
  let best = Infinity;
  for (let i = 0; i < ring.length; i += 1) {
    const a = ring[i] as GeoPoint;
    const b = ring[(i + 1) % ring.length] as GeoPoint;
    best = Math.min(best, haversineMeters(point, closestOnSegment(point, a, b)));
  }
  return best;
};

/**
 * How close to an edge counts as inside: `MOBILE_PUNCH_EDGE_TOLERANCE_M`, capped by the fix's own
 * accuracy — a person at the door is not refused for the GPS wandering, but a 5 m fix gets 5 m of
 * benefit, never 25.
 */
export const edgeToleranceMeters = (accuracyMeters: number): number =>
  Number.isFinite(accuracyMeters)
    ? Math.max(0, Math.min(MOBILE_PUNCH_EDGE_TOLERANCE_M, accuracyMeters))
    : 0;

/**
 * Inside the area, edge tolerance included: a polygon when the point is inside it or within the
 * tolerance of an edge; a circle when the point is within radius + tolerance of the centre.
 */
export const insideAreaWithTolerance = (
  point: GeoPoint,
  area: AreaGeometry,
  accuracyMeters: number,
): boolean => distanceToAreaMeters(point, area) <= edgeToleranceMeters(accuracyMeters);

/**
 * The nearest of `areas` to the point and how far it is (0 inside), or null when none has a shape
 * to measure to. The first of equally near areas wins, so a caller that passes the areas in a
 * stable order gets a stable answer.
 */
export const nearestArea = <T extends AreaGeometry>(
  point: GeoPoint,
  areas: readonly T[],
): { area: T; distanceMeters: number } | null => {
  let found: { area: T; distanceMeters: number } | null = null;
  for (const area of areas) {
    const distanceMeters = distanceToAreaMeters(point, area);
    if (!Number.isFinite(distanceMeters)) continue;
    if (found === null || distanceMeters < found.distanceMeters) found = { area, distanceMeters };
  }
  return found;
};

/**
 * The area a punch is accepted in, or null — the punch is then `outsideAreas`, and `nearestArea`
 * says how far it was. Inside-with-tolerance is «distance ≤ tolerance» for both shapes, so the area
 * a punch counts in is simply the nearest one, when that one is near enough.
 */
export const areaForPunch = <T extends AreaGeometry>(
  point: GeoPoint,
  accuracyMeters: number,
  areas: readonly T[],
): { area: T; distanceMeters: number } | null => {
  const nearest = nearestArea(point, areas);
  return nearest !== null && nearest.distanceMeters <= edgeToleranceMeters(accuracyMeters)
    ? nearest
    : null;
};

// ── The work date (D3) ──────────────────────────────────────────────────────
//
// ONE NOTION OF A DAY WITH THE DAY ROW. A phone punch is written for a work date and counts on that
// date alone (`attributePunches`), and the day row reads a date's punches from `punchWindowFor` —
// so a phone punch written for a date whose window does not hold it would be counted by nobody. The
// rules below therefore ask the engine's own window, never one of their own, and they read the
// expectation the day row is derived against (the shift assignment, else the department's hours or
// the branch's default pattern) — a 24-hour security day included.

/** What the work date reads of an expectation — a shift's or a working pattern's times. */
export type WorkDateShift = Pick<EngineShift, 'startTime' | 'endTime' | 'crossesMidnight'>;

/**
 * The engine's half day: a check-in belongs to the day whose expected start it is within half a day
 * of (`attributePunches`). A check-in that late into yesterday's shift is the next shift's, early.
 */
const HALF_DAY_MS = 12 * 60 * 60 * 1000;

/**
 * Yesterday, today and tomorrow on Cairo's calendar (UTC-midnight date-only): the dates a punch can
 * join. Tomorrow only once today's window is over (`workDateFor`).
 */
export const workDateCandidates = (now: Date): { yesterday: Date; today: Date; tomorrow: Date } => {
  const today = cairoCalendarDate(now);
  return { yesterday: addDays(today, -1), today, tomorrow: addDays(today, 1) };
};

/**
 * Does the work date's punch window (`punchWindowFor`, inclusive at both ends as the repository
 * reads it) hold `now`? The day row draws the date's punches from that window and nowhere else, so
 * a phone punch written for a date whose window does not hold it is counted by nobody — and takes
 * the date's one phone check-in or check-out from the real one. The service writes none.
 */
export const punchCountsOn = (now: Date, workDate: Date, shift: WorkDateShift | null): boolean => {
  const { from, to } = punchWindowFor(workDate, shift);
  return now.getTime() >= from.getTime() && now.getTime() <= to.getTime();
};

/**
 * When the work date's punch window opens, while it has not yet — null once it has. What the card
 * holds its button until (`MyMobileAttendanceDto.dayOpensAt`).
 */
export const dayOpensAt = (now: Date, workDate: Date, shift: WorkDateShift | null): Date | null => {
  const { from } = punchWindowFor(workDate, shift);
  return now.getTime() < from.getTime() ? from : null;
};

/**
 * Can yesterday still take a punch made at `now`? While `now` lies inside yesterday's punch
 * window (`punchWindowFor`, inclusive at both ends as the repository reads it) — a night shift's
 * end + 12 h, a day shift's overtime tail into the small hours — and until TODAY's own window
 * begins, from when a punch is today's: without that cut a long night shift (19:00–07:00) would
 * stay open until tonight's start, and a forgotten check-out would take tonight's check-in.
 *
 * Two answers that cut does not overrule:
 *   · today with no expectation has the whole calendar day for a window, which would cut every
 *     night at midnight — so a day nobody has given hours to never cuts one short;
 *   · a shift that has not ENDED is still open. Only a shift longer than eighteen hours outlives
 *     the start of the next day's window — a 24-hour security day, 08:00 to 08:00 — and its
 *     guard's 07:50 check-out is that shift's, not the start of the next.
 *
 * Yesterday with no expectation had the calendar day for a window, over at midnight: never open.
 * The service reads yesterday's punches only when this says yes.
 */
export const yesterdayStillOpen = (
  now: Date,
  yesterdayShift: WorkDateShift | null,
  todayShift: WorkDateShift | null,
): boolean => {
  if (yesterdayShift === null) return false;
  const { today, yesterday } = workDateCandidates(now);
  if (now.getTime() > punchWindowFor(yesterday, yesterdayShift).to.getTime()) return false;
  if (todayShift === null) return true;
  if (now.getTime() < punchWindowFor(today, todayShift).from.getTime()) return true;
  return now.getTime() < shiftWindow(yesterday, yesterdayShift).end.getTime();
};

export interface WorkDateInput {
  now: Date;
  /** What the person was expected to work on YESTERDAY's date, or null. */
  yesterdayShift: WorkDateShift | null;
  /** What the person is expected to work on TODAY's date, or null. */
  todayShift: WorkDateShift | null;
  /**
   * `countedPair` over yesterday's punches — read only when `yesterdayStillOpen`; null when it was
   * not read. Only the departure's direction is read: a departure that is not an `out` is the
   * engine's last later scan, not a check-out (`MyPunchDto.direction`).
   */
  yesterdayCounted: {
    arrival: unknown;
    departure: { direction: AttendancePunchDirection } | null;
  } | null;
}

/**
 * Has the day a CHECK-OUT — a counted departure that is an `out`? The engine also reports the last
 * later scan as the departure when nobody checked out (a lunch-break scan, a presence-only reader),
 * and that scan closes nothing: a check-out after it replaces it as the departure. So a night whose
 * only departure is such a scan is still waiting for its check-out.
 */
const checkedOut = (counted: NonNullable<WorkDateInput['yesterdayCounted']>): boolean =>
  counted.departure !== null && counted.departure.direction === 'out';

/**
 * The work date a punch made now belongs to, and the day the welcome card speaks for.
 *
 * ALWAYS A DATE WHOSE WINDOW HOLDS THE PUNCH, when one does. The day row draws a date's punches
 * from `punchWindowFor` and a phone punch counts on its own work date only (`attributePunches`),
 * so a date whose window does not hold `now` would count the punch on no day — and give away the
 * date's one phone check-in or check-out (`ux_mobile_employee_workDate_direction`), so the real
 * one later is refused as already recorded. In order:
 *
 *   1. YESTERDAY, while it is still open (`yesterdayStillOpen`) and
 *      • today's window has not opened yet: yesterday's is then the only window that holds a punch
 *        made now. A night that has its check-out is shown as done — a second check-in or
 *        check-out there is a recorded repeat or «already recorded», never a lost punch — and one
 *        with a check-in takes its check-out. A night with NOTHING on it takes a check-in only as
 *        the engine would give one to it, within half a day of its start (a check-in forgotten at
 *        22:00 and pressed at 06:05 is last night's, as a reader's 06:05 is); later than that, a
 *        check-in is nobody's yet — a day worker in at 01:30 after missing yesterday is not
 *        yesterday's arrival — and the card waits for today's window (3); or
 *      • it has a counted check-in and no check-out (`checkedOut`): the punch is that day's
 *        check-out — a night shift's morning exit, a day shift's late one after midnight, a
 *        24-hour guard's at 07:50; or
 *      • nothing is counted on it and its shift is under way — not ended, and within the engine's
 *        half day of its start: a check-in after midnight (late) is that night's check-in.
 *   2. TOMORROW, once today's window is over — only an early-morning shift's is over before
 *      midnight (00:00–08:00: the engine hands everything from 18:00 to the next day), and a
 *      check-in at 23:50 is the next day's shift starting. (Held like 3 if tomorrow's own
 *      expectation opens later still.)
 *   3. TODAY otherwise. Its window holds `now` — or has not opened yet, when yesterday is closed
 *      and today's expectation starts late (a gap between two different shifts, or the first day
 *      of a shift for somebody with no hours before it), or yesterday can take no check-in (1):
 *      no date can count the punch then, and the card holds the button until today's window opens
 *      (`dayOpensAt`); the service writes none.
 *
 * A shift is one working day owned by the date it started (D3).
 */
export const workDateFor = (input: WorkDateInput): Date => {
  const { yesterday, today, tomorrow } = workDateCandidates(input.now);
  const { yesterdayShift, todayShift } = input;
  const now = input.now.getTime();
  if (yesterdayShift !== null && yesterdayStillOpen(input.now, yesterdayShift, todayShift)) {
    const counted = input.yesterdayCounted;
    const waitingForCheckIn = counted !== null && counted.arrival === null && !checkedOut(counted);
    const { start, end } = shiftWindow(yesterday, yesterdayShift);
    const checkInIsYesterdays = now - start.getTime() <= HALF_DAY_MS;
    if (todayShift !== null && now < punchWindowFor(today, todayShift).from.getTime()) {
      return !waitingForCheckIn || checkInIsYesterdays ? yesterday : today;
    }
    if (counted !== null && !checkedOut(counted)) {
      if (counted.arrival !== null) return yesterday;
      if (now < end.getTime() && checkInIsYesterdays) return yesterday;
    }
  }
  if (todayShift !== null && now > punchWindowFor(today, todayShift).to.getTime()) return tomorrow;
  return today;
};

// ── Where a counted punch came from ─────────────────────────────────────────

/** Exhaustive by type: a new punch source does not compile until it is given an origin. */
const ORIGINS: Record<AttendancePunchSource, MyPunchOrigin> = {
  mobile: 'mobile',
  device: 'device',
  regularization: 'correction',
  manual: 'manual',
  web: 'manual',
};

/** The punch's origin as the employee reads it on the card: phone, device, correction, by hand. */
export const originOf = (source: AttendancePunchSource): MyPunchOrigin => ORIGINS[source];

// ── Client reports ──────────────────────────────────────────────────────────

/**
 * A refusal the phone found on its own (`ReportClientPunchRefusalSchema`) is stored at most once
 * per person, kind and reason in this window: the card reports it every time it is opened.
 */
export const CLIENT_REFUSAL_DEDUPE_MS = 10 * 60 * 1000;

// ── The punch's own checks, before the cryptography ─────────────────────────

/** What a punch challenge may answer: one asked for `in` never answers `out`. */
export const punchPurpose = (kind: MobilePunchKind): `punch-${MobilePunchKind}` => `punch-${kind}`;

/** What step 2 of a punch reads of the person's registered phone. */
export interface BindingDevice {
  keyId: string;
  credentialId: string;
}

/**
 * Step 2 of a punch, in its order: from a phone at all (`notAPhone`); a phone registered to the
 * person (`deviceNotRegistered`); and that phone — the key the punch names and the fingerprint
 * credential that answered must both be the registered phone's (`deviceMismatch`). Null when the
 * punch may go on to the fingerprint check. A claim only: steps 3 and 4 prove it.
 */
export const bindingRefusal = (input: {
  phone: boolean;
  device: BindingDevice | null;
  keyId: string;
  credentialId: string;
  rawCredentialId: string;
}): Extract<MobilePunchRefusal, 'notAPhone' | 'deviceNotRegistered' | 'deviceMismatch'> | null => {
  if (!input.phone) return 'notAPhone';
  if (input.device === null) return 'deviceNotRegistered';
  if (input.keyId !== input.device.keyId) return 'deviceMismatch';
  if (
    input.credentialId !== input.device.credentialId ||
    input.rawCredentialId !== input.device.credentialId
  ) {
    return 'deviceMismatch';
  }
  return null;
};

// ── The card's punches ──────────────────────────────────────────────────────

/** What the card reads of a counted punch. */
export interface CardPunch {
  at: Date;
  direction: AttendancePunchDirection;
  source: AttendancePunchSource;
  areaId?: { toString(): string } | null;
}

/**
 * A counted punch as the employee reads it: when, from where it came, what the scan said (a
 * departure that is not an `out` is a last scan, not a check-out) and — for a phone punch — the
 * area it was accepted in (by name, a removed area's included; null when the name is gone).
 */
export const toMyPunch = (
  punch: CardPunch | null,
  areaNames: ReadonlyMap<string, string>,
): MyPunchDto | null => {
  if (punch === null) return null;
  const origin = originOf(punch.source);
  const areaId = punch.areaId ?? null;
  return {
    at: punch.at.toISOString(),
    origin,
    areaName:
      origin === 'mobile' && areaId !== null ? (areaNames.get(String(areaId)) ?? null) : null,
    direction: punch.direction,
  };
};

/** The area ids the card has to name: those of its counted phone punches. */
export const areaIdsOf = (punches: readonly (CardPunch | null)[]): string[] => [
  ...new Set(
    punches.flatMap((punch) =>
      punch !== null && originOf(punch.source) === 'mobile' && (punch.areaId ?? null) !== null
        ? [String(punch.areaId)]
        : [],
    ),
  ),
];
