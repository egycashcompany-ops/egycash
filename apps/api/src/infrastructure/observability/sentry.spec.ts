// DEC-34: an error event never carries a register request body or a register secret field — and,
// since the 2026-12 security review, no auth or fuel-card body and no personal-data field. Pure
// checks on the two exported functions — `initSentry` hands them to the SDK unchanged. Every value
// below is synthetic.
import { type Event } from '@sentry/node';
import { describe, expect, it } from 'vitest';
import { PERSONAL_DATA_FIELD_NAMES } from '../logging/logger';
import {
  isPersonalFieldName,
  isSecretBodyUrl,
  maskPersonalDigits,
  scrubSentryEvent,
} from './sentry';

const FAKE = 'synthetic-value-0000';
/** The reserved synthetic shapes (scripts/check-secrets.mjs): a card and a mobile nobody owns. */
const CARD = '123456789' + '000000' + '7';
const MOBILE = '0100000' + '0042';

describe('isSecretBodyUrl', () => {
  it('matches the register entries and the import upload', () => {
    expect(isSecretBodyUrl('http://localhost:4000/api/v1/atm/register/entries')).toBe(true);
    expect(isSecretBodyUrl('http://localhost:4000/api/v1/atm/register/entries/abc/reveal')).toBe(
      true,
    );
    expect(isSecretBodyUrl('http://localhost:4000/api/v1/atm/register/import')).toBe(true);
    expect(isSecretBodyUrl('/api/v1/atm/register/entries?page=1')).toBe(true);
  });

  it('matches under a BASE_PATH prefix', () => {
    expect(isSecretBodyUrl('https://ecms.example/ecms/api/v1/atm/register/entries')).toBe(true);
  });

  it('does not match other ATM routes', () => {
    expect(isSecretBodyUrl('http://localhost:4000/api/v1/atm/machines')).toBe(false);
    expect(isSecretBodyUrl('http://localhost:4000/api/v1/atm/replenishments')).toBe(false);
  });

  // /atm/settings: `PUT /atm/mailbox` carries the Graph client secret in plaintext until it is
  // sealed — every spelling Express routes there (it ignores case, lets a doubled slash through).
  it('matches the maintenance mailbox, however its path is spelled', () => {
    expect(isSecretBodyUrl('http://localhost:4000/api/v1/atm/mailbox')).toBe(true);
    expect(isSecretBodyUrl('https://ecms.example/ecms/api/v1/atm/mailbox/test')).toBe(true);
    expect(isSecretBodyUrl('http://localhost:4000/API/V1/ATM/Mailbox')).toBe(true);
    expect(isSecretBodyUrl('http://localhost:4000/api/v1//atm/mailbox')).toBe(true);
    expect(isSecretBodyUrl('http://localhost:4000/api/v1/atm/mail-tickets')).toBe(false);
  });

  // «شبكة أجهزة البصمة»: the branch servers' reports carry fingerprint templates on their way to
  // being sealed, and the people and records uploads carry the employees' ids, names and punches.
  it('matches every route of the branch servers, however its path is spelled, and only those', () => {
    for (const route of ['report', 'people', 'records']) {
      const url = `http://localhost:4000/api/v1/it/fingerprint-fleet/agent/${route}`;
      expect(isSecretBodyUrl(url)).toBe(true);
    }
    expect(isSecretBodyUrl('http://localhost:4000/API/V1/IT/Fingerprint-Fleet/Agent/report')).toBe(
      true,
    );
    expect(isSecretBodyUrl('http://localhost:4000/api/v1/it//fingerprint-fleet/agent/people')).toBe(
      true,
    );
    // The dashboard's own routes carry no templates: their bodies stay as any other route's.
    expect(isSecretBodyUrl('http://localhost:4000/api/v1/it/fingerprint-fleet/machines')).toBe(
      false,
    );
    expect(isSecretBodyUrl('http://localhost:4000/api/v1/it/fingerprint-fleet/commands')).toBe(
      false,
    );
  });

  // A29 — the company's facts the hiring papers print travel in this body: never to Sentry.
  it("matches the hiring papers' company facts, however the path is spelled, and only them", () => {
    expect(
      isSecretBodyUrl('http://localhost:4000/api/v1/hr/contract-templates/hiring-paper-settings'),
    ).toBe(true);
    expect(
      isSecretBodyUrl('https://ecms.example/ecms/API/V1/hr//contract-templates/Hiring-Paper-Settings'),
    ).toBe(true);
    expect(isSecretBodyUrl('http://localhost:4000/api/v1/hr/contract-templates/branding')).toBe(
      false,
    );
  });

  it('matches the phone check-in, whose body says where a person is, and not HR’s own screens', () => {
    expect(isSecretBodyUrl('http://localhost:4000/api/v1/hr/attendance/mobile/me/place')).toBe(
      true,
    );
    expect(isSecretBodyUrl('https://ecms.example/ecms/API/v1/hr//attendance/Mobile/me/punch')).toBe(
      true,
    );
    expect(isSecretBodyUrl('http://localhost:4000/api/v1/hr/attendance/mobile-devices')).toBe(
      false,
    );
    expect(isSecretBodyUrl('http://localhost:4000/api/v1/hr/attendance/areas')).toBe(false);
  });

  // Offline use (ADR-043): the check and the renew carry the grant's check secret, a bearer value.
  it('matches every offline-use route, however its path is spelled', () => {
    expect(isSecretBodyUrl('http://localhost:4000/api/v1/auth/offline/check')).toBe(true);
    expect(isSecretBodyUrl('https://ecms.example/ecms/api/v1/auth/offline/grants/abc/renew')).toBe(
      true,
    );
    expect(isSecretBodyUrl('http://localhost:4000/API/V1/Auth/Offline/Check')).toBe(true);
    expect(isSecretBodyUrl('http://localhost:4000/api/v1//auth/offline/check')).toBe(true);
    // The issue: a PIN grant carries the current password and the TOTP code for its step-up.
    expect(isSecretBodyUrl('http://localhost:4000/api/v1/auth/offline/grants')).toBe(true);
    expect(isSecretBodyUrl('https://ecms.example/ecms/API/v1/auth/Offline/Grants')).toBe(true);
  });

  // Security review 2026-12: sign-in, password changes, two-step codes and passkeys all carry
  // credentials, so NO auth body is captured — not only offline use's.
  it('matches every auth route, however its path is spelled, and only auth routes', () => {
    for (const route of [
      'login',
      'totp/verify',
      'password/change',
      'password/reset',
      'passkeys',
      'activate',
      'refresh',
    ]) {
      expect(isSecretBodyUrl(`http://localhost:4000/api/v1/auth/${route}`), route).toBe(true);
    }
    expect(isSecretBodyUrl('https://ecms.example/ecms/API/V1/Auth/Login')).toBe(true);
    expect(isSecretBodyUrl('http://localhost:4000/api/v1//auth/login')).toBe(true);
    expect(isSecretBodyUrl('http://localhost:4000/api/v1/authorizations')).toBe(false);
    expect(isSecretBodyUrl('http://localhost:4000/api/v1/hr/employees')).toBe(false);
  });

  // A fuel card's PIN travels in the body of its create, its edit and the statement reconcile.
  it('matches every fuel-card route, however its path is spelled, and no other fleet route', () => {
    for (const url of [
      'http://localhost:4000/api/v1/fleet/fuel-cards',
      'http://localhost:4000/api/v1/fleet/fuel-cards/abc',
      'https://ecms.example/ecms/api/v1/fleet/fuel-cards/reconcile/abc/cards',
      'http://localhost:4000/API/V1/Fleet/Fuel-Cards/abc',
      'http://localhost:4000/api/v1//fleet/fuel-cards/abc',
    ]) {
      expect(isSecretBodyUrl(url), url).toBe(true);
    }
    expect(isSecretBodyUrl('http://localhost:4000/api/v1/fleet/vehicles')).toBe(false);
    expect(isSecretBodyUrl('http://localhost:4000/api/v1/fleet/drivers')).toBe(false);
  });
});

describe('scrubSentryEvent', () => {
  it('drops the whole body of a register request', () => {
    const event: Event = {
      request: {
        method: 'POST',
        url: 'http://localhost:4000/api/v1/atm/register/entries',
        data: JSON.stringify({
          name: 'ATM',
          safeCombination: FAKE,
          keys: { supervisorCode: FAKE },
        }),
      },
    };
    const scrubbed = scrubSentryEvent(event);
    expect(scrubbed.request).toBeDefined();
    expect(scrubbed.request?.data).toBeUndefined();
    expect(JSON.stringify(scrubbed)).not.toContain(FAKE);
  });

  it('removes nested secret names from extra and contexts', () => {
    const event: Event = {
      extra: {
        requestId: 'r-1',
        entry: { safeCombination: FAKE, deep: { keys: { cashUnitCode: FAKE } } },
        receiptNotes: FAKE,
      },
      contexts: {
        register: { handoverNotes: FAKE, rows: [{ plaintextCombination: FAKE, importRow: 3 }] },
      },
    };
    const scrubbed = scrubSentryEvent(event);
    expect(JSON.stringify(scrubbed)).not.toContain(FAKE);
    expect(scrubbed.extra?.requestId).toBe('r-1');
    const entry = scrubbed.extra?.entry as Record<string, unknown>;
    expect(entry).not.toHaveProperty('safeCombination');
    expect(entry.deep).toEqual({});
    expect(scrubbed.extra).not.toHaveProperty('receiptNotes');
    expect(scrubbed.contexts?.register).toEqual({ rows: [{ importRow: 3 }] });
  });

  it('scrubs a JSON body of another route without dropping it', () => {
    const event: Event = {
      request: {
        url: 'http://localhost:4000/api/v1/atm/machines',
        data: JSON.stringify({ area: 'North', nested: { receiptNotes: FAKE } }),
      },
    };
    const scrubbed = scrubSentryEvent(event);
    expect(JSON.parse(String(scrubbed.request?.data))).toEqual({ area: 'North', nested: {} });
  });

  it('drops the whole body of a mailbox save, and the secret anywhere else', () => {
    const event: Event = {
      request: {
        method: 'PUT',
        url: 'http://localhost:4000/api/v1/atm/mailbox',
        data: JSON.stringify({ tenantId: 'syn.example', clientSecret: FAKE }),
      },
      extra: { input: { clientSecret: FAKE, enabled: true } },
    };
    const scrubbed = scrubSentryEvent(event);
    expect(scrubbed.request?.data).toBeUndefined();
    expect(scrubbed.extra?.input).toEqual({ enabled: true });
    expect(JSON.stringify(scrubbed)).not.toContain(FAKE);
  });

  it('drops the whole body of an offline check, and the check secret anywhere else', () => {
    const event: Event = {
      request: {
        method: 'POST',
        url: 'http://localhost:4000/api/v1/auth/offline/check',
        data: JSON.stringify({ grantId: 'g-1', checkSecret: FAKE }),
      },
      extra: { input: { checkSecret: FAKE, wiped: true } },
    };
    const scrubbed = scrubSentryEvent(event);
    expect(scrubbed.request?.data).toBeUndefined();
    expect(scrubbed.extra?.input).toEqual({ wiped: true });
    expect(JSON.stringify(scrubbed)).not.toContain(FAKE);
  });

  it('drops the whole body of a PIN grant’s issue, password and code with it', () => {
    const event: Event = {
      request: {
        method: 'POST',
        url: 'http://localhost:4000/api/v1/auth/offline/grants',
        data: JSON.stringify({
          deviceLabel: 'Android',
          unlockMethod: 'pin',
          password: FAKE,
          totpCode: '123456',
        }),
      },
    };
    const scrubbed = scrubSentryEvent(event);
    expect(scrubbed.request?.data).toBeUndefined();
    expect(JSON.stringify(scrubbed)).not.toContain(FAKE);
    expect(JSON.stringify(scrubbed)).not.toContain('123456');
  });

  // Every auth body carries a password or a code: none of them is ever captured.
  it.each([
    ['the sign-in', '/api/v1/auth/login', { identifier: 'someone', password: FAKE }],
    [
      'a passkey’s step-up',
      '/api/v1/auth/passkeys/registration/options',
      { password: FAKE, totpCode: '654321' },
    ],
    [
      'a password change',
      '/api/v1/auth/password/change',
      { currentPassword: FAKE, newPassword: `${FAKE}-new` },
    ],
    ['the account setup', '/api/v1/auth/activate', { token: 't-1', password: FAKE }],
  ])('drops the whole body of %s, password and TOTP code with it', (_l, path, body) => {
    const event: Event = {
      request: {
        method: 'POST',
        url: `http://localhost:4000${path}`,
        data: JSON.stringify(body),
      },
    };
    const scrubbed = scrubSentryEvent(event);
    expect(scrubbed.request?.data).toBeUndefined();
    expect(JSON.stringify(scrubbed)).not.toContain(FAKE);
    expect(JSON.stringify(scrubbed)).not.toContain('654321');
  });

  // A TOTP code is not on the personal-data list: it is scrubbed by name, at any depth, on any
  // route, and so are the passwords.
  it('scrubs a TOTP code in the body of a route whose body is captured', () => {
    const scrubbed = scrubSentryEvent({
      request: {
        method: 'POST',
        url: 'http://localhost:4000/api/v1/hr/employees',
        data: JSON.stringify({ code: 'E-1', totpCode: '445566', nested: { totpCode: '445566' } }),
      },
    });
    expect(JSON.stringify(scrubbed)).not.toContain('445566');
    expect(JSON.parse(String(scrubbed.request?.data))).toEqual({ code: 'E-1', nested: {} });
  });

  it('scrubs passwords and TOTP codes from extra and contexts at any depth, and keeps `code`', () => {
    const event: Event = {
      extra: {
        code: 'AUTH_INVALID_CREDENTIALS',
        input: { password: FAKE, totpCode: '112233', deep: { currentPassword: FAKE } },
      },
      contexts: { change: { newPassword: FAKE, rows: [{ password: FAKE, at: 1 }] } },
    };
    const scrubbed = scrubSentryEvent(event);
    expect(JSON.stringify(scrubbed)).not.toContain(FAKE);
    expect(JSON.stringify(scrubbed)).not.toContain('112233');
    // An error code is not a secret: `code` is not on the list.
    expect(scrubbed.extra?.code).toBe('AUTH_INVALID_CREDENTIALS');
    expect(scrubbed.extra?.input).toEqual({ deep: {} });
    expect(scrubbed.contexts?.change).toEqual({ rows: [{ at: 1 }] });
  });

  it('drops the whole body of a sign-in and of a fuel-card save', () => {
    for (const [url, body] of [
      ['http://localhost:4000/api/v1/auth/login', { identifier: 'a@ecms.local', password: FAKE }],
      ['http://localhost:4000/api/v1/fleet/fuel-cards/abc', { carCode: '901', password: FAKE }],
    ] as const) {
      const scrubbed = scrubSentryEvent({ request: { method: 'POST', url, data: body } });
      expect(scrubbed.request?.data, url).toBeUndefined();
      expect(JSON.stringify(scrubbed)).not.toContain(FAKE);
    }
  });

  // One list with the logger (`PERSONAL_DATA_FIELD_NAMES`), removed at any depth on every route.
  it('removes every personal-data field name, at any depth, from any route', () => {
    expect(PERSONAL_DATA_FIELD_NAMES).toEqual([
      'password',
      'newPassword',
      'currentPassword',
      'pin',
      'nationalId',
      'phone',
      'phone2',
      'simSerial',
      'accountNumber',
    ]);
    const personal = Object.fromEntries(PERSONAL_DATA_FIELD_NAMES.map((name) => [name, FAKE]));
    const event: Event = {
      request: {
        url: 'http://localhost:4000/api/v1/hr/employees',
        data: JSON.stringify({ code: 'E-1', ...personal, nested: { rows: [personal] } }),
      },
      extra: { input: { ...personal, kept: true } },
      contexts: { line: { deep: { ...personal } } },
    };
    const scrubbed = scrubSentryEvent(event);
    expect(JSON.stringify(scrubbed)).not.toContain(FAKE);
    expect(JSON.parse(String(scrubbed.request?.data))).toEqual({
      code: 'E-1',
      nested: { rows: [{}] },
    });
    expect(scrubbed.extra?.input).toEqual({ kept: true });
    expect(scrubbed.contexts?.line).toEqual({ deep: {} });
  });

  // DB-4: a user document's TOTP secret and the enrolment's otpauthUrl, by name, at any depth.
  it('removes an account’s TOTP secret and an otpauthUrl at any depth, and keeps the sealed ref', () => {
    const url = `otpauth://totp/ECMS:someone?secret=${FAKE}&issuer=ECMS`;
    const scrubbed = scrubSentryEvent({
      extra: {
        user: {
          _id: 'u-1',
          security: { totp: { enabled: true, secret: FAKE, secretRef: { keyId: 'a' } } },
        },
        enrollment: { secret: FAKE, otpauthUrl: url },
      },
      contexts: { deep: { rows: [{ otpauthUrl: url, at: 1 }] } },
    });
    expect(JSON.stringify(scrubbed)).not.toContain(FAKE);
    expect(scrubbed.extra?.user).toEqual({
      _id: 'u-1',
      security: { totp: { enabled: true, secretRef: { keyId: 'a' } } },
    });
    expect(scrubbed.extra?.enrollment).toEqual({});
    expect(scrubbed.contexts?.deep).toEqual({ rows: [{ at: 1 }] });
    expect(isPersonalFieldName('secret')).toBe(true);
    expect(isPersonalFieldName('otpauthUrl')).toBe(true);
    expect(isPersonalFieldName('secretRef')).toBe(false);
  });

  // The same data under another key: judged by the key's shape, not only by the list.
  it('removes a personal-data key by its shape — the IT line, the applicant form, the compounds', () => {
    for (const key of [
      'phoneNumber',
      'primaryPhone',
      'secondaryPhone',
      'mobileNumber',
      'Phone2',
      'husbandNationalId',
      'keyHolderNationalId',
      'representativeNationalId',
      'nationalIdNumber',
      'pinCode',
      'PIN',
      'passwordConfirm',
      'simSerialNumber',
      'iccid',
      'bankAccountNumber',
    ]) {
      expect(isPersonalFieldName(key), key).toBe(true);
    }
    for (const key of ['code', 'name', 'phoneCount', 'pinned', 'spin', 'nationalIdImage', 'kept']) {
      expect(isPersonalFieldName(key), key).toBe(false);
    }
    const scrubbed = scrubSentryEvent({
      request: {
        url: 'http://localhost:4000/api/v1/it/mobile-lines',
        data: JSON.stringify({ phoneNumber: FAKE, carrier: 'x' }),
      },
      extra: { applicant: { primaryPhone: FAKE, secondaryPhone: FAKE, husbandNationalId: FAKE } },
    });
    expect(JSON.stringify(scrubbed)).not.toContain(FAKE);
    expect(JSON.parse(String(scrubbed.request?.data))).toEqual({ carrier: 'x' });
  });

  // A value outside any field: a raw duplicate-key error, a search in the URL, a breadcrumb.
  it('cuts card numbers and mobiles to their last four in the message, exceptions, URL and breadcrumbs', () => {
    expect(maskPersonalDigits(`E11000 dup key: { number: "${CARD}" }`)).toBe(
      `E11000 dup key: { number: "•••• ${CARD.slice(-4)}" }`,
    );
    for (const written of [
      MOBILE,
      MOBILE.slice(1),
      `+20${MOBILE.slice(1)}`,
      `0020${MOBILE.slice(1)}`,
    ]) {
      expect(maskPersonalDigits(`call ${written}`), written).toBe(`call •••• ${MOBILE.slice(-4)}`);
    }
    // An ObjectId or a short count is not a number to cut.
    expect(maskPersonalDigits('id 64b7f0c2e4b0a1c2d3e4f5a6 count 1200')).toBe(
      'id 64b7f0c2e4b0a1c2d3e4f5a6 count 1200',
    );

    const scrubbed = scrubSentryEvent({
      message: `card ${CARD} refused`,
      exception: { values: [{ type: 'MongoServerError', value: `E11000 phone: "${MOBILE}"` }] },
      request: {
        url: `http://localhost:4000/api/v1/fleet/fuel-cards/by-number/${CARD}?q=${MOBILE}`,
        query_string: `q=${MOBILE}`,
      },
      breadcrumbs: [
        { message: `looked up ${MOBILE}` },
        { category: 'http', data: { url: `http://host/x?phone=${MOBILE}`, phoneNumber: MOBILE } },
      ],
    });
    const text = JSON.stringify(scrubbed);
    expect(text).not.toContain(CARD);
    expect(text).not.toContain(MOBILE);
    expect(text).not.toContain(MOBILE.slice(1));
    expect(scrubbed.request?.query_string).toBeUndefined();
    expect(scrubbed.request?.url).toBe(
      `http://localhost:4000/api/v1/fleet/fuel-cards/by-number/•••• ${CARD.slice(-4)}`,
    );
    expect(scrubbed.exception?.values?.[0]?.value).toBe(`E11000 phone: "•••• ${MOBILE.slice(-4)}"`);
    expect(scrubbed.breadcrumbs?.[1]?.data).toEqual({ url: 'http://host/x' });
  });

  it('leaves an unrelated event unchanged', () => {
    const event: Event = {
      message: 'boom',
      request: { url: 'http://localhost:4000/api/v1/atm/machines', data: { area: 'North' } },
      extra: { requestId: 'r-2', path: '/atm/machines' },
      contexts: { os: { name: 'linux' } },
    };
    const before = structuredClone(event);
    expect(scrubSentryEvent(event)).toEqual(before);
  });
});
