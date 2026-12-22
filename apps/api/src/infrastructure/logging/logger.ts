// Pino is the only logger (ADR-012); console.* is lint-banned.
// PII fields are redacted here (Review R31). Sentry scrubs its own events — it does not read this
// list as a path list (see observability/sentry.ts), only the field NAMES below: the personal-data
// names and the register's secret names, one list each, read by both.
import { pino } from 'pino';
import { env, isTest } from '../config/env';
import { getRequestId } from '../http/request-context';

/**
 * The ATM register's secret fields (spec §5.4, D3): the sealed safe-door combination, the key
 * codes, the two notes columns, and the import's in-memory plaintext. Redacted at the same depth
 * set for every name. Depth is a backstop, not the rule: no register entry, entry DTO, request
 * body or parsed import row is ever passed to the logger.
 */
export const REGISTER_SECRET_FIELD_NAMES = [
  'safeCombination',
  'keys',
  'receiptNotes',
  'handoverNotes',
  'plaintextCombination',
] as const;

/**
 * Personal data and credentials by FIELD NAME — ONE list, read by the logger (redacted one level
 * deep, `*.<name>`) and by Sentry (removed at any depth from every event). A fuel card's PIN
 * travels as `password` (`pin` where a form names it so); a line's SIM serial and its carrier
 * account, a person's national ID and phones are what the 2026-12 security review found reaching
 * logs and error reports. Adding a name here covers both.
 */
export const PERSONAL_DATA_FIELD_NAMES = [
  'password',
  'newPassword',
  'currentPassword',
  'pin',
  'nationalId',
  'phone',
  'phone2',
  'simSerial',
  'accountNumber',
] as const;

/**
 * A phone inside a list of contact people — an Administrative Affairs supplier's `contacts`
 * (administration-module-design-flows.md §6.8). `*.phone` reaches one level only, so a phone one
 * array deeper is listed at the same three depths as the register's names.
 */
export const CONTACT_PHONE_PATHS = [
  'contacts[*].phone',
  '*.contacts[*].phone',
  '*.*.contacts[*].phone',
] as const;

/**
 * The TOTP secret (DB-4): the legacy plaintext path of a user document, at the root, one and two
 * levels deep, and the enrolment's `otpauthUrl`, which carries the secret in its query string.
 * Like every list here, a backstop: no user document or enrolment answer is passed to the logger.
 */
export const TOTP_SECRET_PATHS = [
  'security.totp.secret',
  '*.security.totp.secret',
  '*.*.security.totp.secret',
  'otpauthUrl',
  '*.otpauthUrl',
] as const;

export const PII_REDACTION_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  ...PERSONAL_DATA_FIELD_NAMES.map((name) => `*.${name}`),
  '*.passwordHash',
  '*.refreshToken',
  ...CONTACT_PHONE_PATHS,
  '*.secret',
  // An account's TOTP secret where a user document is logged whole (DB-4): `*.secret` reaches one
  // level only, and the secret sits three deep.
  ...TOTP_SECRET_PATHS,
  // A TOTP code sent with a password for a step-up (adding a passkey, setting an offline PIN).
  '*.totpCode',
  // An offline grant's check secret (ADR-043): a bearer value, of which only its SHA-256 is kept.
  '*.checkSecret',
  // Root, one level and two levels deep — 15 paths.
  ...REGISTER_SECRET_FIELD_NAMES.flatMap((name) => [name, `*.${name}`, `*.*.${name}`]),
];

export const logger = pino({
  level: isTest ? 'silent' : env.LOG_LEVEL,
  redact: { paths: PII_REDACTION_PATHS, censor: '[REDACTED]' },
  base: null,
  mixin() {
    const requestId = getRequestId();
    return requestId === undefined ? {} : { requestId };
  },
});
