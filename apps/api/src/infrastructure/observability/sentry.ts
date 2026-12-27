// Error tracking (Review R31): Sentry wired into api and worker when a DSN is
// configured; a no-op otherwise.
//
// What it scrubs, and how (DEC-34): `@sentry/node` attaches incoming request bodies to error events
// by default (`maxIncomingRequestBodySize: 'medium'`), and `captureError` runs on every unexpected
// error. So the HTTP integration never captures a body on the ATM register's routes (entries and
// the workbook upload — combinations and key codes), and `scrubSentryEvent` removes the register's
// secret field names from every event, at any depth, in case one reached `extra` or `contexts`
// another way. It runs as `beforeSend`, which the SDK calls for error events only, AND as
// `beforeSendTransaction`: a sampled transaction (`tracesSampleRate`) carries the request's body
// too (`requestDataIntegration` copies it onto every event), and `beforeSend` never sees it.
// The Pino redaction PATHS are not read here; only the field names are shared with the logger.
//
// The maintenance mailbox (/atm/settings, 2026-10-28) is the same case: `PUT /atm/mailbox` carries
// the Graph client secret in plaintext on its way to being sealed, so its body is never captured
// either, and `clientSecret` is scrubbed wherever else it might turn up.
//
// The fingerprint network's branch servers (IT, «شبكة أجهزة البصمة») are the same case for personal
// data: `POST …/it/fingerprint-fleet/agent/report` carries a person's fingerprint templates on the
// way to being sealed for a move, and `…/agent/people` and `…/agent/records` carry the employees'
// ids, names and punch times. None of those bodies is ever captured.
//
// Offline use on an enrolled phone (ADR-043) is the same case for a bearer secret: `POST
// …/auth/offline/check` and `POST …/auth/offline/grants/:id/renew` carry the grant's check secret,
// of which the server keeps only the SHA-256. `checkSecret` is scrubbed wherever else it might
// turn up. The PIN's issue (`POST …/auth/offline/grants`, offline-mode design §3.11) carries the
// current password and the TOTP code for its step-up, so `totpCode` is scrubbed by name as well
// (the passwords are on the personal-data list below). `code` is not on the list: it would also
// remove the error codes events carry.
//
// The 2026-12 security review widened both halves. NO BODY of any route under `/api/v1/auth`
// (sign-in, passwords, two-step codes, passkeys, offline use) or `/api/v1/fleet/fuel-cards` (a card's
// PIN on create, edit and the statement reconcile) is ever captured. And the personal-data field
// names the logger redacts — passwords, `pin`, `nationalId`, `phone`, `phone2`, `simSerial`,
// `accountNumber` (`PERSONAL_DATA_FIELD_NAMES`, one list for both) — are removed from every event,
// at any depth, whatever the route.
//
// Its review widened it again. A name list misses the same data under another key: an IT line's
// `phoneNumber`, the applicant form's `primaryPhone` / `secondaryPhone`, the `…NationalId`
// compounds (a husband's, a key holder's, a representative's). So a key is also judged by its
// SHAPE (`isPersonalFieldName`, case-insensitive). And a value can reach an event outside any
// field: a raw duplicate-key error quotes the card number or phone it refused, a URL or a query
// string carries a search. So the query string is dropped, and the URL, the message, every
// exception's value and every breadcrumb's message have each card-like run (12–19 digits) and each
// Egyptian mobile cut to its last four (`maskPersonalDigits`).
import * as Sentry from '@sentry/node';
import { env } from '../config/env';
import { PERSONAL_DATA_FIELD_NAMES, REGISTER_SECRET_FIELD_NAMES } from '../logging/logger';

const SECRET_NAMES: ReadonlySet<string> = new Set([
  ...PERSONAL_DATA_FIELD_NAMES,
  ...REGISTER_SECRET_FIELD_NAMES,
  'clientSecret',
  'checkSecret',
  'totpCode',
  // An account's TOTP secret (`security.totp.secret`) and the enrolment's `otpauthUrl`, which
  // carries it (DB-4). The sealed `secretRef` holds no plaintext.
  'secret',
  'otpauthUrl',
]);

/**
 * The shapes of a personal-data key, judged on the key lower-cased: a password or passcode
 * anywhere in it, a PIN (`pin`, `pinCode`), a phone or mobile (`phone`, `phone2`, `phoneNumber`,
 * `primaryPhone`, `mobileNumber`), a national ID (`nationalId`, `husbandNationalId`), a SIM serial
 * or ICCID, a carrier or bank account number.
 */
const PERSONAL_FIELD_SHAPE =
  /pass(?:word|code)|^pin$|pin_?code$|(?:phone|mobile)(?:_?number)?\d*$|national_?id(?:_?number)?$|sim_?serial|iccid|account_?number/;

/** Is this key personal data or a secret — by the shared list, or by its shape? */
export const isPersonalFieldName = (key: string): boolean =>
  SECRET_NAMES.has(key) || PERSONAL_FIELD_SHAPE.test(key.toLowerCase().replace(/-/g, '_'));

/** A card-like run of digits standing on its own (never part of an id or a word). */
const CARD_RUN = /(?<![0-9A-Za-z])\d{12,19}(?![0-9A-Za-z])/g;
/** An Egyptian mobile, with or without its leading zero or the country code. */
const MOBILE_RUN = /(?<![0-9A-Za-z])(?:\+?20|0020)?0?1[0125]\d{8}(?![0-9A-Za-z])/g;

/**
 * A text with every card-like run and every Egyptian mobile cut to its last four — the shape the
 * go-live outcomes use. A raw database error that quoted the value it refused keeps saying which
 * one, by its last four, and nothing more.
 */
export const maskPersonalDigits = (text: string): string =>
  // The mobile first: written with +20 or 0020 it is also 12–14 digits, and its sign goes with it.
  text
    .replace(MOBILE_RUN, (digits) => `•••• ${digits.slice(-4)}`)
    .replace(CARD_RUN, (digits) => `•••• ${digits.slice(-4)}`);

/** Every route whose body carries a secret, under any `BASE_PATH`, matched as Express routes it. */
const SECRET_BODY_ROUTES = [
  '/api/v1/atm/register',
  '/api/v1/atm/mailbox',
  '/api/v1/it/fingerprint-fleet/agent',
  // Every auth route, offline use's included; the trailing slash keeps `/api/v1/authz…` out.
  '/api/v1/auth/',
  '/api/v1/fleet/fuel-cards',
  // A29 — «بيانات الشركة في أوراق التعيين»: the company's facts (the bank code, the establishment's
  // insurance number, the signatory…) — company data, read only with the template grant.
  '/api/v1/hr/contract-templates/hiring-paper-settings',
  // The employee's own phone check-in: where they are (Law 151/2020), before a press and in it. The
  // trailing slash keeps HR's `mobile-devices` out.
  '/api/v1/hr/attendance/mobile/',
];

/**
 * The register routes (the import upload), the maintenance mailbox, the fingerprint agent's, every
 * auth route (passwords, codes, offline use's check secret), the fuel cards' (the PIN), the hiring
 * papers' company facts and the phone check-in's positions.
 */
export const isSecretBodyUrl = (url: string): boolean => {
  const routed = url.toLowerCase().replace(/(?<!:)\/{2,}/g, '/');
  return SECRET_BODY_ROUTES.some((route) => routed.includes(route));
};

/** A copy of `value` without any property named in `SECRET_NAMES`, at any depth. */
const withoutSecretNames = (value: unknown, seen: WeakSet<object>): unknown => {
  if (typeof value !== 'object' || value === null) return value;
  if (seen.has(value)) return '[Circular]';
  seen.add(value);
  if (Array.isArray(value)) return value.map((item) => withoutSecretNames(item, seen));
  const out: Record<string, unknown> = {};
  for (const [key, inner] of Object.entries(value)) {
    if (isPersonalFieldName(key)) continue;
    out[key] = withoutSecretNames(inner, seen);
  }
  return out;
};

const scrub = <T>(value: T): T => withoutSecretNames(value, new WeakSet()) as T;

/** A body Sentry kept as text: scrubbed when it is JSON, otherwise left as it is. */
const scrubBody = (data: unknown): unknown => {
  if (typeof data !== 'string') return scrub(data);
  try {
    const parsed: unknown = JSON.parse(data);
    return typeof parsed === 'object' && parsed !== null ? JSON.stringify(scrub(parsed)) : data;
  } catch {
    return data;
  }
};

export const scrubSentryEvent = <E extends Sentry.Event>(event: E): E => {
  const request = event.request;
  if (request !== undefined) {
    if (typeof request.url === 'string' && isSecretBodyUrl(request.url)) {
      delete request.data;
    } else if (request.data !== undefined) {
      request.data = scrubBody(request.data);
    }
    // A search typed into a list (a phone, a card number) rides the query string: never sent.
    delete request.query_string;
    if (typeof request.url === 'string') {
      const url = request.url.split('?')[0] ?? request.url;
      request.url = maskPersonalDigits(url);
    }
  }
  if (event.extra !== undefined) event.extra = scrub(event.extra);
  if (event.contexts !== undefined) event.contexts = scrub(event.contexts);
  if (typeof event.message === 'string') event.message = maskPersonalDigits(event.message);
  for (const exception of event.exception?.values ?? []) {
    if (typeof exception.value === 'string') exception.value = maskPersonalDigits(exception.value);
  }
  for (const crumb of event.breadcrumbs ?? []) {
    if (typeof crumb.message === 'string') crumb.message = maskPersonalDigits(crumb.message);
    if (crumb.data !== undefined) {
      crumb.data = scrub(crumb.data);
      if (typeof crumb.data['url'] === 'string') {
        crumb.data['url'] = maskPersonalDigits(crumb.data['url'].split('?')[0] ?? '');
      }
    }
  }
  return event;
};

export const initSentry = (processName: 'api' | 'worker'): void => {
  if (env.SENTRY_DSN === '') return;
  Sentry.init({
    dsn: env.SENTRY_DSN,
    environment: env.NODE_ENV,
    serverName: processName,
    tracesSampleRate: 0.1,
    integrations: [Sentry.httpIntegration({ ignoreIncomingRequestBody: isSecretBodyUrl })],
    // Errors, and the sampled transactions, which carry the request's body too.
    beforeSend: scrubSentryEvent,
    beforeSendTransaction: scrubSentryEvent,
  });
};

export const captureError = (error: unknown, context?: Record<string, unknown>): void => {
  if (env.SENTRY_DSN === '') return;
  Sentry.captureException(error, context === undefined ? undefined : { extra: context });
};
