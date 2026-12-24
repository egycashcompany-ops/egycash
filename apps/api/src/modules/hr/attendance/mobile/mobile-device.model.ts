// Registered phones (D13) — «موبايلات الحضور»: the phone a person checks in from.
//
// A web page reads neither the SIM nor the MAC address, so «this is the person's phone» is a
// binding made on the phone itself, the first time the employee registers it, and it holds two
// things the phone proves again on every punch:
//   • `keyId` / `publicKey` — the public half of an ECDSA P-256 key the browser made on the phone
//     NON-EXTRACTABLE: it signs every punch and never leaves that phone. It is that BROWSER's: the
//     same phone in another browser, or after its storage was cleared, confirms itself with the
//     credential below and its new key takes this one's place (`rebindKey`);
//   • `credentialId` / `credentialPublicKey` / `counter` — the WebAuthn credential made on the same
//     phone with user verification required (the fingerprint).
//
// NO APPROVAL STEP (owner, 2026-11-30: «موضوع اعتماد الموبايل دا مش فعال قوي.. الغيه .. هو يسجل
// بالموبايل واحنا نسجل موبايله وخلاص»): a phone is `active` the moment it is registered. HR's one
// action is to remove it (`revoked`), after which the employee registers the new phone the same
// way. ONE ACTIVE PHONE A PERSON is a database rule (`ux_active_employee`), so two registrations
// racing cannot both win — and ONE PERSON A PHONE is its mirror (`ux_active_keyId`): the key is
// the phone's, so a colleague signed in on the same phone cannot register it as theirs too. A
// revoked row is kept: the punches it signed still point at it.
//
// `employeeBranchId` is the reader's axis, as on a punch: reach follows the person.
import { Schema, model, type Types } from 'mongoose';
import { type DevicePublicKey, type MobileDeviceStatus } from '@ecms/contracts';
import {
  baseFields,
  baseSchemaOptions,
  type BaseDocFields,
} from '../../../../shared/base/base.model';

export type MobileDevicePlatform = 'android' | 'ios' | 'other';

export interface MobileDeviceDoc extends BaseDocFields {
  employeeId: Types.ObjectId;
  /** The account that registered it — the employee's own user. */
  userId: Types.ObjectId;
  /** The employee's branch when it was registered — the reader's axis (ADR-015). */
  employeeBranchId: Types.ObjectId;
  status: MobileDeviceStatus;
  /**
   * The phone key's id, as the phone names it in every punch. One key a phone (not a person), so
   * unique across the ACTIVE registrations: one phone serves one employee at a time.
   */
  keyId: string;
  /** The phone key's public half, JWK (P-256). */
  publicKey: DevicePublicKey;
  /** The fingerprint credential's id, base64url. Unique across all phones. */
  credentialId: string;
  /** The credential's COSE public key, base64url (as `@simplewebauthn/server` returns it). */
  credentialPublicKey: string;
  /** The authenticator's signature counter; 0 for the many that never count. */
  counter: number;
  transports: string[];
  /** What the phone said it is, for HR's eyes: «Samsung SM-A546E · Chrome 131». */
  label: string;
  platform: MobileDevicePlatform;
  registeredAt: Date;
  lastPunchAt: Date | null;
  /** When HR removed it, who did, and why — in HR's own words. */
  revokedAt: Date | null;
  revokedBy: Types.ObjectId | null;
  reason: string | null;
}

const publicKeySchema = new Schema<DevicePublicKey>(
  {
    kty: { type: String, required: true },
    crv: { type: String, required: true },
    x: { type: String, required: true },
    y: { type: String, required: true },
  },
  { _id: false },
);

const mobileDeviceSchema = new Schema<MobileDeviceDoc>(
  {
    employeeId: { type: Schema.Types.ObjectId, required: true },
    userId: { type: Schema.Types.ObjectId, required: true },
    employeeBranchId: { type: Schema.Types.ObjectId, required: true },
    status: { type: String, enum: ['active', 'revoked'], required: true, default: 'active' },
    keyId: { type: String, required: true },
    publicKey: { type: publicKeySchema, required: true },
    credentialId: { type: String, required: true },
    credentialPublicKey: { type: String, required: true },
    counter: { type: Number, required: true, default: 0 },
    transports: { type: [String], default: [] },
    label: { type: String, required: true, trim: true },
    platform: { type: String, enum: ['android', 'ios', 'other'], required: true },
    registeredAt: { type: Date, required: true },
    lastPunchAt: { type: Date, default: null },
    revokedAt: { type: Date, default: null },
    revokedBy: { type: Schema.Types.ObjectId, default: null },
    reason: { type: String, default: null },
    ...baseFields,
  },
  baseSchemaOptions,
);

// One active phone a person — the race-safe half of «registering another is refused».
mobileDeviceSchema.index(
  { employeeId: 1 },
  { unique: true, name: 'ux_active_employee', partialFilterExpression: { status: 'active' } },
);
// A fingerprint credential belongs to one registration, ever: every registration makes a new one.
mobileDeviceSchema.index({ credentialId: 1 }, { unique: true, name: 'ux_credentialId' });
// ONE PHONE, ONE EMPLOYEE AT A TIME. The phone's key is the browser's, not the person's: one key a
// phone, whoever signs in on it (web device-key.ts), so an active registration holding a key is
// that phone taken — another employee signed in on it is refused (`MOBILE_DEVICE_TAKEN`). Partial
// on `active`: once HR removes a registration, the same phone (the same key) is registered again.
mobileDeviceSchema.index(
  { keyId: 1 },
  { unique: true, name: 'ux_active_keyId', partialFilterExpression: { status: 'active' } },
);
// Every phone a person has had, newest first (the registration's excluded credentials).
mobileDeviceSchema.index({ employeeId: 1, registeredAt: -1 }, { name: 'ix_employee_registeredAt' });
// The phones page: one status tab, newest first — narrowed by branch for a branch reader.
mobileDeviceSchema.index(
  { employeeBranchId: 1, status: 1, registeredAt: -1 },
  { name: 'ix_employeeBranch_status_registeredAt' },
);
mobileDeviceSchema.index({ status: 1, registeredAt: -1 }, { name: 'ix_status_registeredAt' });

export const MobileDeviceModel = model<MobileDeviceDoc>(
  'AttendanceMobileDevice',
  mobileDeviceSchema,
  'hr_attendance_mobile_devices',
);
