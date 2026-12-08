// Synthetic PINs for the offline PIN's specs (slice S3b, offline-mode design §6). Nothing outside a
// spec imports this file.
//
// The secret scan (`scripts/check-secrets.mjs`, rule `pin-field`) lets a spec write only the
// reserved PIN `0000`, which a six-digit PIN that is not weak cannot be. So the PINs the specs set
// live here, in the one file the scan's allowlist names for that rule, and the specs name them.
// None of them is, or was, anyone's PIN.

/** The PIN the crypto, copy, enrolment and tries specs set. */
export const PIN = '402917';
/** {@link PIN} one digit short. */
export const SHORT_PIN = '40291';
/** The PIN the enrolment form's specs type. */
export const FORM_PIN = '482915';
/** {@link FORM_PIN} as an Arabic keyboard types it. */
export const FORM_PIN_ARABIC = '٤٨٢٩١٥';
/** {@link FORM_PIN} one digit short. */
export const SHORT_FORM_PIN = '48291';
/** {@link FORM_PIN} with its last digit changed: a confirmation that does not match. */
export const NEAR_FORM_PIN = '482916';
/** A PIN whose key was made for another PIN than the one sent. */
export const OTHER_PIN = '739154';
