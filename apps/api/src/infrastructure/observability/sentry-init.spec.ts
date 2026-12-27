// DEC-34 and offline-mode design §3.13: what `initSentry` hands the SDK. The scrub runs on error
// events (`beforeSend`) AND on transactions (`beforeSendTransaction`): a sampled transaction carries
// the incoming request's body too (`requestDataIntegration` copies it onto every event), and the
// SDK never passes a transaction to `beforeSend`. The SDK is replaced by a recorder here; every
// value below is synthetic.
import { type Event } from '@sentry/node';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as EnvModule from '../config/env';

const sdk = vi.hoisted(() => ({
  init: vi.fn(),
  httpIntegration: vi.fn((options: unknown) => ({ name: 'Http', options })),
  captureException: vi.fn(),
}));

vi.mock('@sentry/node', () => sdk);
vi.mock('../config/env', async (importOriginal) => {
  const actual = await importOriginal<typeof EnvModule>();
  return { ...actual, env: { ...actual.env, SENTRY_DSN: 'https://public@o0.ingest.sentry.io/0' } };
});

const { initSentry, isSecretBodyUrl, scrubSentryEvent } = await import('./sentry');

const PASSWORD = 'synthetic-password-0000';

/** The options `initSentry` gave the SDK. */
const initOptions = (): Record<string, unknown> => {
  initSentry('api');
  expect(sdk.init).toHaveBeenCalledTimes(1);
  return sdk.init.mock.calls[0]?.[0] as Record<string, unknown>;
};

beforeEach(() => {
  sdk.init.mockClear();
  sdk.httpIntegration.mockClear();
});

describe('initSentry', () => {
  it('scrubs error events and transactions alike, and never captures a secret route’s body', () => {
    const options = initOptions();
    expect(options.beforeSend).toBe(scrubSentryEvent);
    expect(options.beforeSendTransaction).toBe(scrubSentryEvent);
    expect(sdk.httpIntegration).toHaveBeenCalledWith({
      ignoreIncomingRequestBody: isSecretBodyUrl,
    });
  });

  it('a sampled sign-in transaction leaves without its body', () => {
    const scrubTransaction = initOptions().beforeSendTransaction as (event: Event) => Event;
    const sent = scrubTransaction({
      type: 'transaction',
      transaction: 'POST /api/v1/auth/login',
      request: {
        url: 'http://localhost:4000/api/v1/auth/login',
        data: JSON.stringify({ identifier: 'person@example.com', password: PASSWORD }),
      },
    });
    expect(JSON.stringify(sent)).not.toContain(PASSWORD);
    expect(sent.request?.data).toBeUndefined();
  });

  // A29 — a save of «بيانات الشركة في أوراق التعيين» carries the company's facts (invented here).
  it('a sampled hiring-paper-settings save leaves without its body', () => {
    const scrubTransaction = initOptions().beforeSendTransaction as (event: Event) => Event;
    const facts = { payrollBankCode: '00004', insuranceNumber: '0000002', signatoryName: 'منير سامح التجريبي' };
    const sent = scrubTransaction({
      type: 'transaction',
      transaction: 'PUT /api/v1/hr/contract-templates/hiring-paper-settings',
      request: {
        url: 'http://localhost:4000/api/v1/hr/contract-templates/hiring-paper-settings',
        data: JSON.stringify({ ...facts, version: 3 }),
      },
    });
    for (const value of Object.values(facts)) expect(JSON.stringify(sent)).not.toContain(value);
    expect(sent.request?.data).toBeUndefined();
  });

  // «Am I inside?» carries where a person is, several times a minute while they walk in (D13).
  it('a sampled question about a phone’s place leaves without the position', () => {
    const scrubTransaction = initOptions().beforeSendTransaction as (event: Event) => Event;
    for (const route of ['me/place', 'me/punch']) {
      const sent = scrubTransaction({
        type: 'transaction',
        transaction: `POST /api/v1/hr/attendance/mobile/${route}`,
        request: {
          url: `http://localhost:4000/api/v1/hr/attendance/mobile/${route}`,
          data: JSON.stringify({ lat: 30.012345, lng: 31.254321, accuracyMeters: 12 }),
        },
      });
      expect(JSON.stringify(sent)).not.toContain('30.012345');
      expect(sent.request?.data).toBeUndefined();
    }
  });

  // A route whose body is captured: the transaction keeps the body, without its secrets.
  it('a sampled transaction on another route leaves without its password or TOTP code', () => {
    const scrubTransaction = initOptions().beforeSendTransaction as (event: Event) => Event;
    const sent = scrubTransaction({
      type: 'transaction',
      transaction: 'POST /api/v1/system-admin/users',
      request: {
        url: 'http://localhost:4000/api/v1/system-admin/users',
        data: JSON.stringify({ username: 'someone', password: PASSWORD, totpCode: '778899' }),
      },
    });
    expect(JSON.stringify(sent)).not.toContain(PASSWORD);
    expect(JSON.stringify(sent)).not.toContain('778899');
    expect(JSON.parse(String(sent.request?.data))).toEqual({ username: 'someone' });
  });
});
