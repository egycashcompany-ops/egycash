// Error tracking (Review R31): Sentry wired into api and worker when a DSN is
// configured; a no-op otherwise.
//
// What it scrubs, and how (DEC-34): `@sentry/node` attaches incoming request bodies to error events
// by default (`maxIncomingRequestBodySize: 'medium'`), and `captureError` runs on every unexpected
// error. So the HTTP integration never captures a body on the ATM register's routes (entries and
// the workbook upload — combinations and key codes), and `beforeSend` removes the register's secret
// field names from every event, at any depth, in case one reached `extra` or `contexts` another way.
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
// of which the server keeps only the SHA-256. Every body under `/auth/offline` is left out, and
// `checkSecret` is scrubbed wherever else it might turn up.
import * as Sentry from '@sentry/node';
import { env } from '../config/env';
import { REGISTER_SECRET_FIELD_NAMES } from '../logging/logger';

const SECRET_NAMES: ReadonlySet<string> = new Set([
  ...REGISTER_SECRET_FIELD_NAMES,
  'clientSecret',
  'checkSecret',
]);

/** Every route whose body carries a secret, under any `BASE_PATH`, matched as Express routes it. */
const SECRET_BODY_ROUTES = [
  '/api/v1/atm/register',
  '/api/v1/atm/mailbox',
  '/api/v1/it/fingerprint-fleet/agent',
  '/api/v1/auth/offline',
];

/**
 * The register routes (the import upload), the maintenance mailbox, the fingerprint agent's, and
 * offline use's (the check secret).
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
    if (SECRET_NAMES.has(key)) continue;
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
  }
  if (event.extra !== undefined) event.extra = scrub(event.extra);
  if (event.contexts !== undefined) event.contexts = scrub(event.contexts);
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
    beforeSend: scrubSentryEvent,
  });
};

export const captureError = (error: unknown, context?: Record<string, unknown>): void => {
  if (env.SENTRY_DSN === '') return;
  Sentry.captureException(error, context === undefined ? undefined : { extra: context });
};
