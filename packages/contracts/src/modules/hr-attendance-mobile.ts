// HR / Attendance — the phone check-in: «الحضور بالبصمة من الموبايل».
//
// «عايز فوق عيد ميلادك اللى فى الـ Landing Page يبقى فى إمكانية الحضور بالبصمة» — with the
// owner's rules (2026-11-29):
//   • from the phone only, for every employee, inside any of the areas the company draws on a map;
//   • the location must be on; outside every area the punch is refused, and the refusal is KEPT;
//   • one check-in and one check-out a day;
//   • beside the fingerprint device, not instead of it: punched on the device is punched; punched
//     on both, the FIRST counts — for the check-out too (a later one is recorded, never counted).
//
// What a browser cannot give, and what stands in its place. A web page reads neither the SIM's
// numbers nor the phone's MAC address (and modern phones hide the MAC even from apps). «This is
// the person's phone» is instead a DEVICE BINDING made on the phone itself, the first time the
// employee registers it: a key the browser keeps on that phone (it never leaves it) plus the
// fingerprint credential made there. Every punch then carries a signature from that key and a
// fresh fingerprint check, so a punch from any other phone is refused — and kept.
//
// No approval step (owner, 2026-11-30: «موضوع اعتماد الموبايل دا مش فعال قوي.. الغيه .. هو يسجل
// بالموبايل واحنا نسجل موبايله وخلاص»): the first phone registered is the person's phone at once.
// Changing it is HR's one action — removing the registered phone — after which the employee
// registers the new one the same way. The SAME phone needs no HR: opened in another browser, or
// after the browser lost its key, it confirms itself with the fingerprint made at the registration
// (`ConfirmMobileDeviceSchema`).
import { z } from 'zod';
import { integer, utf16Max, validBeforeTransform, zod3Number } from '../common/zod-compat.js';
import { isYmd } from '../common/cairo-date.js';
import { objectId, PaginationQuerySchema } from '../common/index.js';
import { ErrorCodes } from '../errors/index.js';
import {
  PasskeyAuthenticationResponseSchema,
  PasskeyRegistrationResponseSchema,
} from '../platform/auth.js';
import { type AtmMapLatLng, round6 } from './atm-map-geometry.js';
import { type AttendancePunchDirection } from './hr-attendance.js';

export type GeoPoint = AtmMapLatLng;

const latitude = () => zod3Number().finite().min(-90).max(90);
const longitude = () => zod3Number().finite().min(-180).max(180);

/** A point as every map in the app stores it: 6 decimals (DM-48). */
export const GeoPointSchema = z
  .object({ lat: latitude(), lng: longitude() })
  .strict()
  .check(validBeforeTransform())
  .transform((p): GeoPoint => ({ lat: round6(p.lat), lng: round6(p.lng) }));

// ── Areas: where a phone punch is accepted ──────────────────────────────────

/** A drawn outline, or a centre and a radius — the quick shape for one building. */
export const ATTENDANCE_AREA_SHAPES = ['polygon', 'circle'] as const;
export const AttendanceAreaShapeSchema = z.enum(ATTENDANCE_AREA_SHAPES);
export type AttendanceAreaShape = z.infer<typeof AttendanceAreaShapeSchema>;

export const ATTENDANCE_AREA_NAME_MAX = 80;
export const ATTENDANCE_AREA_MIN_RADIUS_M = 20;
export const ATTENDANCE_AREA_MAX_RADIUS_M = 2_000;
export const ATTENDANCE_AREA_MAX_POINTS = 500;

export interface AttendanceAreaDto {
  id: string;
  name: string;
  shape: AttendanceAreaShape;
  /** The outline (polygon); empty for a circle. */
  points: GeoPoint[];
  /** The centre and radius (circle); null for a polygon. */
  center: GeoPoint | null;
  radiusMeters: number | null;
  isActive: boolean;
  note: string | null;
  /** Phone punches accepted here in the last 30 days — how much the area is used. */
  punchesLast30Days: number;
  updatedAt: string;
  updatedByName: string | null;
}

const AreaFields = {
  name: z.string().trim().min(1).check(utf16Max(ATTENDANCE_AREA_NAME_MAX)),
  note: z.string().trim().check(utf16Max(500)).nullable().optional(),
};

export const CreateAttendanceAreaSchema = z.discriminatedUnion('shape', [
  z
    .object({
      shape: z.literal('polygon'),
      points: z.array(GeoPointSchema).min(3).max(ATTENDANCE_AREA_MAX_POINTS),
      ...AreaFields,
    })
    .strict(),
  z
    .object({
      shape: z.literal('circle'),
      center: GeoPointSchema,
      radiusMeters: zod3Number()
        .check(integer())
        .min(ATTENDANCE_AREA_MIN_RADIUS_M)
        .max(ATTENDANCE_AREA_MAX_RADIUS_M),
      ...AreaFields,
    })
    .strict(),
]);
export type CreateAttendanceArea = z.infer<typeof CreateAttendanceAreaSchema>;

export const UpdateAttendanceAreaSchema = z
  .object({
    name: AreaFields.name.optional(),
    note: AreaFields.note,
    isActive: z.boolean().optional(),
    points: z.array(GeoPointSchema).min(3).max(ATTENDANCE_AREA_MAX_POINTS).optional(),
    center: GeoPointSchema.optional(),
    radiusMeters: zod3Number()
      .check(integer())
      .min(ATTENDANCE_AREA_MIN_RADIUS_M)
      .max(ATTENDANCE_AREA_MAX_RADIUS_M)
      .optional(),
  })
  .strict();
export type UpdateAttendanceArea = z.infer<typeof UpdateAttendanceAreaSchema>;

// ── The phone binding ───────────────────────────────────────────────────────

/** active (registered by the employee on the phone) → revoked (HR removed it). One active a person. */
export const MOBILE_DEVICE_STATUSES = ['active', 'revoked'] as const;
export const MobileDeviceStatusSchema = z.enum(MOBILE_DEVICE_STATUSES);
export type MobileDeviceStatus = z.infer<typeof MobileDeviceStatusSchema>;

export interface MobileDeviceEmployeeRef {
  id: string;
  code: string;
  fullNameAr: string;
  fullNameEn: string | null;
  department: string | null;
}

export interface MobileAttendanceDeviceDto {
  id: string;
  employee: MobileDeviceEmployeeRef;
  status: MobileDeviceStatus;
  /** What the phone said it is, for the reviewer's eyes: «Samsung SM-A546E · Chrome 131». */
  label: string;
  platform: 'android' | 'ios' | 'other';
  /** When the employee registered it on the phone. */
  registeredAt: string;
  lastPunchAt: string | null;
  /** When HR removed it, who did, and why (in HR's own words). */
  revokedAt: string | null;
  revokedByName: string | null;
  reason: string | null;
}

export const ListMobileDevicesQuerySchema = PaginationQuerySchema.extend({
  status: MobileDeviceStatusSchema.optional(),
  employeeId: objectId().optional(),
  q: z.string().trim().check(utf16Max(100)).optional(),
}).strict();
export type ListMobileDevicesQuery = z.infer<typeof ListMobileDevicesQuerySchema>;

/** HR removes a registered phone (a new phone, a lost one): the employee then registers again. */
export const RevokeMobileDeviceSchema = z
  .object({ reason: z.string().trim().min(1).check(utf16Max(300)) })
  .strict();
export type RevokeMobileDevice = z.infer<typeof RevokeMobileDeviceSchema>;

// ── The employee's own day, as the welcome card shows it ────────────────────

/** Where a counted punch came from, as the employee reads it. */
export type MyPunchOrigin = 'mobile' | 'device' | 'correction' | 'manual';

export interface MyPunchDto {
  at: string;
  origin: MyPunchOrigin;
  /** The area a phone punch was accepted in. */
  areaName: string | null;
  /**
   * What the scan itself said — `in`, `out`, or `unknown` (a presence-only reader, or a break code
   * the branch maps to it).
   *
   * IT IS WHAT TELLS A CHECK-OUT FROM A LAST SCAN. With no check-out after the arrival, the engine
   * still reports the last later scan as the day's departure (`countedPunches`' fallback) — a
   * lunch-break scan at 13:00 reads as «انصراف 13:00» on the day row until somebody checks out.
   * That scan closes nothing: a check-out after it is the first check-out after the arrival and
   * replaces it. So the card treats a `checkOut` as the day's check-out only when its direction is
   * `out`, and keeps offering the check-out while it is anything else.
   */
  direction: AttendancePunchDirection;
}

export interface MyMobileAttendanceDto {
  /**
   * The Cairo work date the card speaks for, and the one a punch made now is written for: always a
   * date whose punch window holds the instant, or the next date to open (`dayOpensAt`). A night
   * shift's check-out belongs to its start day; before today's window opens a punch is
   * yesterday's when yesterday can count it (a check-in within half a day of its start, as the
   * engine reads one); a shift with its check-in and no check-out still takes that check-out after
   * it ended, until today's shift starts and for six hours at most (a 24-hour guard leaving at
   * 08:10); after an early-morning shift's window closes it is tomorrow's.
   */
  workDate: string;
  /**
   * What the person is expected to work on `workDate` — EXACTLY the expectation the day row is
   * derived against: their shift assignment, else their department's working hours or the branch's
   * default working pattern. Null when nobody has said when they work (the day is then the Cairo
   * calendar day).
   *
   * `name` is the assigned shift's name, in the reader's language, and NULL when the hours come
   * from the department or the branch default: a pattern is not a shift document and has no name,
   * and inventing one would claim a shift nobody assigned. The card words that case itself.
   */
  shift: {
    name: string | null;
    startTime: string;
    endTime: string;
    crossesMidnight: boolean;
  } | null;
  /**
   * The punches that count as the day's check-in / check-out — the engine's own pairing over the
   * work date's punches, from every origin: the FIRST check-in (an earlier reader scan beats a
   * phone check-in made after it) and the first check-out after it, re-taps collapsed. With no
   * check-out yet, `checkOut` is the engine's last later scan, whose `direction` is not `out`.
   *
   * THE PUNCHES, NOT THE DAY'S VERDICT. Leave, a public holiday, the weekly rest day and a
   * manager's decision are the day row's to apply (`deriveDay`), not the card's: on a Friday the
   * card still shows the 09:00 the person checked in at while the day row reads «عطلة», and a
   * manager's «edit times» moves the day row's arrival but not the punch the card names.
   */
  checkIn: MyPunchDto | null;
  checkOut: MyPunchDto | null;
  /**
   * WHEN THE WORK DATE'S PUNCHES OPEN, while they have not yet — null once they have.
   *
   * The day row draws a date's punches from the engine's window (`punchWindowFor`: the expected
   * start − 6 h onwards), and a phone punch counts on its own work date only. So a punch made
   * before that window opens could count on no day, and written it would take the date's one phone
   * check-in from the real one. The server writes no punch then (it answers the day as it stands),
   * and the card holds the button until this instant and says from when. It happens only between
   * two expectations that leave a gap — the first day of a later shift, say, at noon before a
   * 22:00 start.
   */
  dayOpensAt: string | null;
  /**
   * HOW CLOSE TWO SCANS HAVE TO BE TO COUNT AS ONE — the organization's setting
   * `hr.attendance.minPunchGapMinutes` (0 switches it off), the same number the day row is derived
   * with. A phone punch made less than this many minutes after the last scan the engine keeps is
   * folded into that scan, whatever its direction or source: the server does not write it (it
   * could never count, and it would take the work date's one phone punch of its kind from the real
   * one), so the card holds the button until `retapOpensAt` and says from when.
   */
  minPunchGapMinutes: number;
  /**
   * WHEN A PUNCH MADE NOW WOULD NO LONGER BE FOLDED INTO THE LAST SCAN — that scan + the gap, while
   * it is still ahead; null otherwise. The last scan is the latest the engine keeps, from any
   * source and in any direction: the counted check-in, a reader's check-out pressed by mistake on
   * arrival, a reader scan with no direction at the exit. A card that measured only from the
   * check-in offered a punch the engine would fold into one of the others.
   */
  retapOpensAt: string | null;
  /**
   * WHETHER THE WORK DATE'S ONE PHONE CHECK-IN / CHECK-OUT IS ALREADY RECORDED
   * (`ux_mobile_employee_workDate_direction`), counted or not. A phone punch the day row does not
   * count — folded into a reader scan that synced after it — still holds its slot, so the card
   * offers no punch of that kind again: pressed, it could only answer «already recorded».
   */
  phoneRecorded: { in: boolean; out: boolean };
  /** The phone this person punches from — or none yet, and the card offers to register this one. */
  device:
    | { status: 'none' }
    | { status: 'active'; deviceId: string; keyId: string; label: string; registeredAt: string };
  /** The server's clock, so the card never trusts the phone's. */
  serverTime: string;
}

// ── A punch, and why one is refused ─────────────────────────────────────────

export const MOBILE_PUNCH_KINDS = ['in', 'out'] as const;
export const MobilePunchKindSchema = z.enum(MOBILE_PUNCH_KINDS);
export type MobilePunchKind = z.infer<typeof MobilePunchKindSchema>;

/**
 * Every reason a phone punch is turned down. Each refusal is kept for review, with whatever the
 * phone sent; the employee is told the reason in plain words. How far they are from an area is said
 * by the card before the press (`MobilePunchPlaceDto`), not by the refusal.
 */
export const MOBILE_PUNCH_REFUSALS = [
  'outsideAreas',
  'lowAccuracy',
  'locationUnavailable',
  'locationDenied',
  'deviceNotRegistered',
  'deviceMismatch',
  'fingerprintFailed',
  'notAPhone',
] as const;
export const MobilePunchRefusalSchema = z.enum(MOBILE_PUNCH_REFUSALS);
export type MobilePunchRefusal = z.infer<typeof MobilePunchRefusalSchema>;

/** Above this the fix is too rough to say inside or outside. */
export const MOBILE_PUNCH_DEFAULT_MAX_ACCURACY_M = 100;
/**
 * A point this close to an area's edge counts as inside it — GPS wanders, and a person standing at
 * the door must not be refused. Capped by the fix's own accuracy: a 5 m fix gets 5 m, never 25.
 */
export const MOBILE_PUNCH_EDGE_TOLERANCE_M = 25;
/** A fix older than this was taken somewhere else, perhaps: the phone must take a new one. */
export const MOBILE_PUNCH_MAX_FIX_AGE_SECONDS = 120;
/** How long a refused attempt is kept (location is personal data, Law 151/2020): a year. */
export const PUNCH_ATTEMPT_RETENTION_DAYS = 365;

export const MobilePositionSchema = z
  .object({
    lat: latitude(),
    lng: longitude(),
    accuracyMeters: zod3Number().finite().min(0).max(100_000),
    /** When the phone took the fix — a stale one is refused. */
    fixedAt: z.coerce.date(),
  })
  .strict();
export type MobilePosition = z.infer<typeof MobilePositionSchema>;

/**
 * Where the phone is, asked before the press: the position alone. No time is asked for, because
 * nothing is recorded: the card asks only with a position it would punch with.
 */
export const MobilePunchPlaceQuerySchema = MobilePositionSchema.omit({ fixedAt: true }).strict();
export type MobilePunchPlaceQuery = z.infer<typeof MobilePunchPlaceQuerySchema>;

/**
 * What a punch from this position would be told about the areas, before it is made (owner,
 * 2026-12-27). THE SERVER ANSWERS IT WITH THE PUNCH'S OWN TEST, so the card can never say «inside»
 * where the punch is refused for the same position, and no phone is handed the company's outlines.
 * The position is measured and dropped: neither stored nor logged.
 */
export interface MobilePunchPlaceDto {
  /** Inside an active area, the edge tolerance included. */
  inside: boolean;
  /** That area, or outside them all the nearest one. Null when no area is active at all. */
  area: {
    name: string;
    /** Whole metres from its edge; 0 inside the outline itself. */
    distanceMeters: number;
  } | null;
}

export interface RefusedPunchAttemptDto {
  id: string;
  at: string;
  employee: MobileDeviceEmployeeRef;
  kind: MobilePunchKind;
  reason: MobilePunchRefusal;
  position: { lat: number; lng: number; accuracyMeters: number } | null;
  /** The closest active area and how far the point was from its edge. */
  nearestArea: { id: string; name: string; distanceMeters: number } | null;
  deviceLabel: string | null;
  ip: string | null;
}

export const ListRefusedPunchAttemptsQuerySchema = PaginationQuerySchema.extend({
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  reason: MobilePunchRefusalSchema.optional(),
  employeeId: objectId().optional(),
  /** The nearest area at the attempt, which only an `outsideAreas` refusal has. */
  areaId: objectId().optional(),
}).strict();
export type ListRefusedPunchAttemptsQuery = z.infer<typeof ListRefusedPunchAttemptsQuerySchema>;

/** Within this many metres of an edge, an attempt is «near»: the gate, the street, a tight outline. */
export const REFUSED_NEAR_METERS = 100;
/** Past this many metres the person was elsewhere: a phone's error does not reach that far. */
export const REFUSED_FAR_METERS = 300;

export const RefusedAttemptsByAreaQuerySchema = z
  .object({ from: z.coerce.date().optional(), to: z.coerce.date().optional() })
  .strict();
export type RefusedAttemptsByAreaQuery = z.infer<typeof RefusedAttemptsByAreaQuerySchema>;

/**
 * The `outsideAreas` refusals of a period, gathered by the area each was nearest to — so an area
 * drawn tighter than the place it stands for shows itself (owner, 2026-12-27).
 *
 * PEOPLE, NOT PRESSES. One person pressing eighteen times is one person: `employees` and
 * `byDistance` count each of them once for an area, at the middle one of their days, each day
 * measured by its first attempt. The first, because somebody on the way in is farthest then, while
 * somebody who is at work outside a tight outline is as near on the first press as on the last.
 * Somebody nearest to one area and later to another is in both rows.
 */
export interface RefusedAttemptsByAreaDto {
  /** Null when no area was active to measure against. */
  area: {
    id: string;
    name: string;
    /** As it is NOW. A paused or removed area accepts nobody, whatever its outline. */
    state: 'active' | 'paused' | 'removed';
    /** When HR last changed it: the attempts before that were measured against another outline. */
    changedAt: string | null;
  } | null;
  attempts: number;
  employees: number;
  /** Up to `REFUSED_NEAR_METERS`, up to `REFUSED_FAR_METERS`, and past it. All 0 without an area. */
  byDistance: { near: number; middle: number; far: number };
  /** The middle employee's distance and the middle accuracy; null when there is none to take. */
  typicalDistanceMeters: number | null;
  typicalAccuracyMeters: number | null;
  /**
   * The outline as it stands may be tighter than the place: since the area last changed, several
   * people — and at least half of those refused there — stood near it, farther than their phones'
   * own error. A prompt to open the map: people pressing at the gate look the same.
   */
  tight: boolean;
}

// ── The ceremonies the phone runs ───────────────────────────────────────────

/**
 * The phone's own key, as the browser exports its PUBLIC half (JWK, P-256). The private half is
 * created non-extractable and never leaves the browser's storage on that phone.
 */
export const DevicePublicKeySchema = z
  .object({
    kty: z.literal('EC'),
    crv: z.literal('P-256'),
    x: z.string().min(1).check(utf16Max(64)),
    y: z.string().min(1).check(utf16Max(64)),
  })
  .passthrough()
  .check(validBeforeTransform())
  .transform(({ kty, crv, x, y }) => ({ kty, crv, x, y }));
export type DevicePublicKey = z.infer<typeof DevicePublicKeySchema>;

/**
 * A registration challenge for the phone's fingerprint credential, in the WebAuthn JSON `create()`
 * takes. Unlike a sign-in passkey it is NOT discoverable (`residentKey: 'discouraged'`): it never
 * appears in the phone's sign-in picker, and it answers only a punch challenge naming it.
 */
export interface MobileDeviceCreationOptionsDto {
  challenge: string;
  rp: { id: string; name: string };
  user: { id: string; name: string; displayName: string };
  pubKeyCredParams: { type: 'public-key'; alg: number }[];
  timeout: number;
  excludeCredentials: { id: string; type: 'public-key'; transports?: string[] }[];
  authenticatorSelection: {
    authenticatorAttachment: 'platform';
    residentKey: 'discouraged';
    requireResidentKey: false;
    userVerification: 'required';
  };
  attestation: 'none';
}

/**
 * «تسجيل هذا الموبايل»: the phone's key, the fingerprint credential made on it, and what it is.
 * Accepted only while the person has no registered phone; the phone is theirs at once.
 */
export const RegisterMobileDeviceSchema = z
  .object({
    keyId: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/),
    publicKey: DevicePublicKeySchema,
    credential: PasskeyRegistrationResponseSchema,
    label: z.string().trim().min(1).check(utf16Max(120)),
    platform: z.enum(['android', 'ios', 'other']),
  })
  .strict();
export type RegisterMobileDevice = z.infer<typeof RegisterMobileDeviceSchema>;

/**
 * «هذا موبايلي المسجّل»: the registered phone, in a browser that does not hold its key — another
 * browser on it, the home-screen app on an iPhone, or the same one after its storage was cleared.
 * The fingerprint credential made at the registration answers (it is the phone's, not the
 * browser's), and the key this browser holds takes the place of the old one: a registration holds
 * one key at a time.
 */
export const ConfirmMobileDeviceSchema = z
  .object({
    keyId: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/),
    publicKey: DevicePublicKeySchema,
    assertion: PasskeyAuthenticationResponseSchema,
    label: z.string().trim().min(1).check(utf16Max(120)),
  })
  .strict();
export type ConfirmMobileDevice = z.infer<typeof ConfirmMobileDeviceSchema>;

/**
 * A punch challenge, in the WebAuthn JSON the browser's `get()` takes: unlike sign-in, it names the
 * ONE credential approved for this person's phone. `origin` is the page address the server accepts.
 * The challenge a phone confirms itself against has the same shape.
 */
export interface MobilePunchOptionsDto {
  challenge: string;
  rpId: string;
  timeout: number;
  userVerification: 'required';
  allowCredentials: { id: string; type: 'public-key'; transports?: string[] }[];
  origin: string;
  /** When the challenge stops being accepted — the card asks for a new one before then. */
  expiresAt: string;
}

export const MobilePunchOptionsSchema = z.object({ kind: MobilePunchKindSchema }).strict();
export type MobilePunchOptions = z.infer<typeof MobilePunchOptionsSchema>;

/**
 * One punch: the fingerprint answer to a challenge bound to this person, this session and this
 * kind, the phone key's signature over the same challenge and the position, and the position.
 */
export const MobilePunchSchema = z
  .object({
    kind: MobilePunchKindSchema,
    position: MobilePositionSchema,
    keyId: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/),
    /** ECDSA P-256 / SHA-256 over `challenge|kind|lat|lng|accuracy|fixedAt`, base64url. */
    deviceSignature: z.string().regex(/^[A-Za-z0-9_-]{40,200}$/),
    assertion: PasskeyAuthenticationResponseSchema,
    /**
     * The work date the card offered this punch for (`MyMobileAttendanceDto.workDate`). The server
     * still writes for the date it decides itself; when that is another date — the card was read
     * before a cut-over and pressed after it — it writes nothing and answers `stale` with the new
     * day, instead of spending the new date's one phone punch of this kind. Not signed: a wrong
     * value can only stop a punch, never move one. Optional for a page loaded before it existed.
     */
    workDate: z.string().refine(isYmd, 'a real day as YYYY-MM-DD').optional(),
  })
  .strict();
export type MobilePunch = z.infer<typeof MobilePunchSchema>;

/**
 * What became of a punch that passed every check:
 *   recorded        — written for the work date (it may still be a recorded repeat, «بس هنسجلها
 *                     عادى», when the day already had what it was for);
 *   held            — not written, because it could not count yet: the work date's window has not
 *                     opened (`dayOpensAt`), or it would be folded into the last scan
 *                     (`retapOpensAt`) while the day still lacks it — the card says from when;
 *   stale           — not written, because the card was out of date: it offered the punch for
 *                     another work date, or a check-out for a day with no check-in;
 *   alreadyRecorded — not written, because the work date's one phone punch of this kind is
 *                     (`ux_mobile_employee_workDate_direction`).
 * Only `recorded` wrote anything; the card says «recorded» for that one alone.
 */
export const MOBILE_PUNCH_OUTCOMES = ['recorded', 'held', 'stale', 'alreadyRecorded'] as const;
export type MobilePunchOutcome = (typeof MOBILE_PUNCH_OUTCOMES)[number];

/** A punch's answer: the card's day as it now stands, and what became of the punch. */
export interface MobilePunchResultDto extends MyMobileAttendanceDto {
  outcome: MobilePunchOutcome;
}

/**
 * Sent, as `1`, by a phone whose browser asks for the desktop site. Such a browser names a computer
 * in its user agent («Macintosh», «X11; Linux»), so the server cannot tell the phone from one; the
 * page can, by the touch screen and its size. Like the user agent, a declaration and not a proof.
 */
export const PHONE_DESKTOP_SITE_HEADER = 'X-Phone-Desktop-Site';

/** What the phone itself found before it could ask the server: kept like any other refusal. */
export const CLIENT_PUNCH_REFUSALS = [
  'locationUnavailable',
  'locationDenied',
  'notAPhone',
] as const;
export const ReportClientPunchRefusalSchema = z
  .object({
    kind: MobilePunchKindSchema,
    reason: z.enum(CLIENT_PUNCH_REFUSALS),
    keyId: z
      .string()
      .regex(/^[A-Za-z0-9_-]{16,64}$/)
      .nullable(),
  })
  .strict();
export type ReportClientPunchRefusal = z.infer<typeof ReportClientPunchRefusalSchema>;

// The four codes live in the one catalog (`ErrorCodes`); these names are the same strings, kept so
// a screen can import the code beside the schema it answers.

/** The error code a refused punch answers with; `details[0].code` is the MobilePunchRefusal. */
export const MOBILE_PUNCH_REFUSED = ErrorCodes.MOBILE_PUNCH_REFUSED;
/** Registering a second phone while one is registered: HR removes the old one first. */
export const MOBILE_DEVICE_ALREADY_REGISTERED = ErrorCodes.MOBILE_DEVICE_ALREADY_REGISTERED;
/** Registering a phone that is another employee's registered phone: HR removes that one first. */
export const MOBILE_DEVICE_TAKEN = ErrorCodes.MOBILE_DEVICE_TAKEN;
/** The punch challenge was used, expired or belongs to another session: ask for a new one. */
export const MOBILE_PUNCH_CHALLENGE_EXPIRED = ErrorCodes.MOBILE_PUNCH_CHALLENGE_EXPIRED;
