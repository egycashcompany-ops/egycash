// «السيارات» and «السائقين» for a branch user — no edits, only the licence date and picture.
//
// The owner, 2026-12-22: «عاوز ميعرفش يعدل على اى حاجه فى شاشة السيارات و يقدر يرفع صورة رخصه بس
// لسواق او يعدل تاريخ انتهاء الرخصه», for anyone whose grant reaches a branch or two but not the
// full-edit branch («المهندسين») and not the whole company.
//
// What lives here is what the server and the browser must read the same way: the keys of a full
// write, the keys of the two narrow actions, and the licence date's window.
import { z } from 'zod';
import { integer, validBeforeTransform, zod3Number } from '../common/zod-compat.js';
import { cairoYmd, isYmd, ymdOf } from '../common/cairo-date.js';
import { FleetCalendarDaySchema } from './fleet-driver-extras.js';

/**
 * The keys of a FULL write on «السيارات» and «السائقين». A holder below organization scope whose
 * grant does not reach the full-edit branch is refused each of them (403).
 */
export const FLEET_FULL_EDIT_KEYS = Object.freeze([
  'fleetVehicle.create',
  'fleetVehicle.edit',
  'fleetVehicle.changeStatus',
  'fleetVehicle.delete',
  'fleetDriver.manage',
] as const);
export type FleetFullEditKey = (typeof FLEET_FULL_EDIT_KEYS)[number];

/** The licence date's own key, or the full driver key. A tuple, so `authorizeAny` gets a key. */
export const FLEET_LICENCE_EXPIRY_KEYS = Object.freeze([
  'fleetDriver.editLicenseExpiry',
  'fleetDriver.manage',
] as const);

/** The licence picture's own key (upload or replace, never delete), or the full driver key. */
export const FLEET_LICENCE_IMAGE_KEYS = Object.freeze([
  'fleetDriver.uploadLicenseImage',
  'fleetDriver.manage',
] as const);

/** The first day a licence may expire on. */
export const LICENCE_EXPIRY_FIRST_DAY = '2000-01-01';

/** How far ahead a licence may expire: this many years from today (Cairo). */
export const LICENCE_EXPIRY_YEARS_AHEAD = 20;

/**
 * The last day a licence may expire on: Cairo's today plus `LICENCE_EXPIRY_YEARS_AHEAD` years, as
 * `YYYY-MM-DD`. 29 February becomes 28 February in a year with no 29th.
 */
export const licenceExpiryLastDay = (now: Date): string => {
  const today = cairoYmd(now);
  const year = String(Number(today.slice(0, 4)) + LICENCE_EXPIRY_YEARS_AHEAD).padStart(4, '0');
  const day = `${year}-${today.slice(5)}`;
  return isYmd(day) ? day : `${year}-02-28`;
};

/** Is this calendar day inside the licence window, both ends included? */
export const isLicenceExpiryInWindow = (ymd: string, now: Date = new Date()): boolean =>
  ymd >= LICENCE_EXPIRY_FIRST_DAY && ymd <= licenceExpiryLastDay(now);

const WINDOW_MESSAGE = `a day from ${LICENCE_EXPIRY_FIRST_DAY} to ${String(LICENCE_EXPIRY_YEARS_AHEAD)} years from today`;

/**
 * The licence date: one calendar day (text or a Date, nothing else), inside the window. `null`,
 * `''`, `0` and `true` are refused: the day schema never hands them to `z.coerce.date()`, which
 * would turn each into 1970-01-01. The window is read when the value is parsed, not at load time.
 */
export const FleetLicenceExpiryDaySchema = FleetCalendarDaySchema.refine(
  (value) => isLicenceExpiryInWindow(ymdOf(value)),
  WINDOW_MESSAGE,
);

/**
 * `PATCH /fleet/drivers/employee/:employeeId/license-expiry` — the date alone. `version` is the
 * version of the driver's file the client read; `null` means «this driver has no file yet», and
 * the first date then opens one that carries the date and nothing else. A stale version is 409.
 */
export const SetFleetDriverLicenseExpirySchema = z
  .object({
    licenseExpiresAt: FleetLicenceExpiryDaySchema,
    version: zod3Number().check(integer()).min(0).nullable(),
  })
  .strict();
export type SetFleetDriverLicenseExpiry = z.infer<typeof SetFleetDriverLicenseExpirySchema>;

/**
 * `POST /fleet/drivers/employee/:employeeId/license-image` — the text field sent beside the
 * picture. `version` is the version of the driver's file the client read, and `''` means «this
 * driver has no file yet» (a multipart field is text). The screen asks before it REPLACES a
 * picture, so a client that read an older file must not replace one silently: a stale version is
 * 409, as on the date route.
 */
export const SetFleetDriverLicenseImageFieldsSchema = z
  .object({
    version: z
      .string()
      .regex(/^\d{0,9}$/, 'the file version the client read, or empty for no file')
      .check(validBeforeTransform())
      .transform((raw) => (raw === '' ? null : Number(raw))),
  })
  .strict();
export type SetFleetDriverLicenseImageFields = z.infer<
  typeof SetFleetDriverLicenseImageFieldsSchema
>;

/**
 * `GET /fleet/edit-rights` — may the caller make each full write? `true`: organization-wide, or
 * his grant reaches the full-edit branch. `false`: the key is not held, or held elsewhere only.
 */
export interface FleetEditRightsDto {
  full: Record<FleetFullEditKey, boolean>;
}
