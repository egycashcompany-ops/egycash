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
// the person's phone» is instead a DEVICE BINDING approved by HR in person: a key the browser
// keeps on that phone (it never leaves it) plus the fingerprint credential the employee registers
// there. HR approves by typing the match code the phone shows — so the approval needs the phone in
// front of them. Every punch then carries a signature from that key and a fresh fingerprint check.
import { z } from 'zod';
import { objectId, PaginationQuerySchema } from '../common/index.js';
import {
  PasskeyAuthenticationResponseSchema,
  PasskeyRegistrationResponseSchema,
} from '../platform/auth.js';
import { type AtmMapLatLng, round6 } from './atm-map-geometry.js';

export type GeoPoint = AtmMapLatLng;

const latitude = () => z.number().finite().min(-90).max(90);
const longitude = () => z.number().finite().min(-180).max(180);

/** A point as every map in the app stores it: 6 decimals (DM-48). */
export const GeoPointSchema = z
  .object({ lat: latitude(), lng: longitude() })
  .strict()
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
  name: z.string().trim().min(1).max(ATTENDANCE_AREA_NAME_MAX),
  note: z.string().trim().max(500).nullable().optional(),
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
      radiusMeters: z
        .number()
        .int()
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
    radiusMeters: z
      .number()
      .int()
      .min(ATTENDANCE_AREA_MIN_RADIUS_M)
      .max(ATTENDANCE_AREA_MAX_RADIUS_M)
      .optional(),
  })
  .strict();
export type UpdateAttendanceArea = z.infer<typeof UpdateAttendanceAreaSchema>;

// ── The phone binding ───────────────────────────────────────────────────────

/**
 * pending → active (HR typed the phone's match code) | rejected;
 * active → revoked (HR, or replaced by the employee's next approved phone). One active per person.
 */
export const MOBILE_DEVICE_STATUSES = ['pending', 'active', 'rejected', 'revoked'] as const;
export const MobileDeviceStatusSchema = z.enum(MOBILE_DEVICE_STATUSES);
export type MobileDeviceStatus = z.infer<typeof MobileDeviceStatusSchema>;

export const MOBILE_DEVICE_MATCH_CODE_LENGTH = 6;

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
  requestedAt: string;
  decidedAt: string | null;
  decidedByName: string | null;
  lastPunchAt: string | null;
  /** Why it was rejected or revoked — said by HR, or «replaced by a newer phone». */
  reason: string | null;
}

export const ListMobileDevicesQuerySchema = PaginationQuerySchema.extend({
  status: MobileDeviceStatusSchema.optional(),
  employeeId: objectId().optional(),
  q: z.string().trim().max(100).optional(),
}).strict();
export type ListMobileDevicesQuery = z.infer<typeof ListMobileDevicesQuerySchema>;

/** HR approves by typing the code the phone shows: the approval needs the phone in front of them. */
export const ApproveMobileDeviceSchema = z
  .object({ matchCode: z.string().trim().regex(/^\d{6}$/) })
  .strict();
export type ApproveMobileDevice = z.infer<typeof ApproveMobileDeviceSchema>;

export const DecideMobileDeviceSchema = z
  .object({ reason: z.string().trim().min(1).max(300) })
  .strict();
export type DecideMobileDevice = z.infer<typeof DecideMobileDeviceSchema>;

// ── The employee's own day, as the welcome card shows it ────────────────────

/** Where a counted punch came from, as the employee reads it. */
export type MyPunchOrigin = 'mobile' | 'device' | 'correction' | 'manual';

export interface MyPunchDto {
  at: string;
  origin: MyPunchOrigin;
  /** The area a phone punch was accepted in. */
  areaName: string | null;
}

export interface MyMobileAttendanceDto {
  /** The Cairo work date the card speaks for (a night shift's check-out belongs to its start day). */
  workDate: string;
  shift: { name: string; startTime: string; endTime: string; crossesMidnight: boolean } | null;
  /** The punch that counts as the day's check-in / check-out — the FIRST of each, any origin. */
  checkIn: MyPunchDto | null;
  checkOut: MyPunchDto | null;
  /** The phone this person may punch from, or the request waiting for HR. */
  device:
    | { status: 'none' }
    | { status: 'pending'; deviceId: string; keyId: string; matchCode: string; requestedAt: string }
    | { status: 'active'; deviceId: string; keyId: string; label: string; approvedAt: string };
  /** The server's clock, so the card never trusts the phone's. */
  serverTime: string;
}

// ── A punch, and why one is refused ─────────────────────────────────────────

export const MOBILE_PUNCH_KINDS = ['in', 'out'] as const;
export const MobilePunchKindSchema = z.enum(MOBILE_PUNCH_KINDS);
export type MobilePunchKind = z.infer<typeof MobilePunchKindSchema>;

/**
 * Every reason a phone punch is turned down. Each refusal is kept for review, with whatever the
 * phone sent; the employee is told the reason in plain words, never the distance to an area.
 */
export const MOBILE_PUNCH_REFUSALS = [
  'outsideAreas',
  'lowAccuracy',
  'locationUnavailable',
  'locationDenied',
  'deviceNotRegistered',
  'deviceNotApproved',
  'deviceMismatch',
  'fingerprintFailed',
  'notAPhone',
] as const;
export const MobilePunchRefusalSchema = z.enum(MOBILE_PUNCH_REFUSALS);
export type MobilePunchRefusal = z.infer<typeof MobilePunchRefusalSchema>;

/** Above this the fix is too rough to say inside or outside (the setting may tighten it). */
export const MOBILE_PUNCH_DEFAULT_MAX_ACCURACY_M = 100;

export const MobilePositionSchema = z
  .object({
    lat: latitude(),
    lng: longitude(),
    accuracyMeters: z.number().finite().min(0).max(100_000),
    /** When the phone took the fix — a stale one is refused. */
    fixedAt: z.coerce.date(),
  })
  .strict();
export type MobilePosition = z.infer<typeof MobilePositionSchema>;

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
}).strict();
export type ListRefusedPunchAttemptsQuery = z.infer<typeof ListRefusedPunchAttemptsQuerySchema>;

// ── The ceremonies the phone runs ───────────────────────────────────────────

/**
 * The phone's own key, as the browser exports its PUBLIC half (JWK, P-256). The private half is
 * created non-extractable and never leaves the browser's storage on that phone.
 */
export const DevicePublicKeySchema = z
  .object({
    kty: z.literal('EC'),
    crv: z.literal('P-256'),
    x: z.string().min(1).max(64),
    y: z.string().min(1).max(64),
  })
  .passthrough()
  .transform(({ kty, crv, x, y }) => ({ kty, crv, x, y }));
export type DevicePublicKey = z.infer<typeof DevicePublicKeySchema>;

/** «سجّل هذا الموبايل»: the phone's key, the fingerprint credential made on it, and what it is. */
export const RegisterMobileDeviceSchema = z
  .object({
    keyId: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/),
    publicKey: DevicePublicKeySchema,
    credential: PasskeyRegistrationResponseSchema,
    label: z.string().trim().min(1).max(120),
    platform: z.enum(['android', 'ios', 'other']),
  })
  .strict();
export type RegisterMobileDevice = z.infer<typeof RegisterMobileDeviceSchema>;

/**
 * A punch challenge, in the WebAuthn JSON the browser's `get()` takes: unlike sign-in, it names the
 * ONE credential approved for this person's phone. `origin` is the page address the server accepts.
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
  })
  .strict();
export type MobilePunch = z.infer<typeof MobilePunchSchema>;

/** What the phone itself found before it could ask the server: kept like any other refusal. */
export const CLIENT_PUNCH_REFUSALS = ['locationUnavailable', 'locationDenied', 'notAPhone'] as const;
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

/** The error code a refused punch answers with; `details[0].code` is the MobilePunchRefusal. */
export const MOBILE_PUNCH_REFUSED = 'MOBILE_PUNCH_REFUSED';
