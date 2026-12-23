// The redaction list is the logger's half of D3 (spec §5.4): the register's five secret field names
// are censored at the root, one level and two levels deep. Checked through a REAL pino instance
// built with the exported list and writing to memory — the paths are pino's syntax, and only pino
// can say whether it accepts and applies them. Every value below is synthetic.
import { Writable } from 'node:stream';
import { pino, type Logger } from 'pino';
import { describe, expect, it } from 'vitest';
import {
  CONTACT_PHONE_PATHS,
  PERSONAL_DATA_FIELD_NAMES,
  PII_REDACTION_PATHS,
  REGISTER_SECRET_FIELD_NAMES,
  TOTP_SECRET_PATHS,
} from './logger';

const captureLine = (log: (instance: Logger) => void): Record<string, unknown> => {
  const chunks: string[] = [];
  const sink = new Writable({
    write(chunk: Buffer, _encoding, done) {
      chunks.push(chunk.toString('utf8'));
      done();
    },
  });
  const instance = pino(
    { level: 'info', base: null, redact: { paths: PII_REDACTION_PATHS, censor: '[REDACTED]' } },
    sink,
  );
  log(instance);
  return JSON.parse(chunks.join('')) as Record<string, unknown>;
};

const FAKE = 'synthetic-value-0000';

describe('logger redaction paths', () => {
  it('lists each register secret name at three depths (15 paths)', () => {
    for (const name of REGISTER_SECRET_FIELD_NAMES) {
      expect(PII_REDACTION_PATHS).toContain(name);
      expect(PII_REDACTION_PATHS).toContain(`*.${name}`);
      expect(PII_REDACTION_PATHS).toContain(`*.*.${name}`);
    }
    expect(REGISTER_SECRET_FIELD_NAMES).toHaveLength(5);
  });

  it('redacts the five names at the root', () => {
    const line = captureLine((log) => {
      log.info(Object.fromEntries(REGISTER_SECRET_FIELD_NAMES.map((n) => [n, FAKE])), 'root');
    });
    for (const name of REGISTER_SECRET_FIELD_NAMES) expect(line[name]).toBe('[REDACTED]');
    expect(JSON.stringify(line)).not.toContain(FAKE);
  });

  it('redacts the five names one level deep', () => {
    const line = captureLine((log) => {
      log.info(
        { entry: Object.fromEntries(REGISTER_SECRET_FIELD_NAMES.map((n) => [n, FAKE])) },
        'one',
      );
    });
    const entry = line.entry as Record<string, unknown>;
    for (const name of REGISTER_SECRET_FIELD_NAMES) expect(entry[name]).toBe('[REDACTED]');
    expect(JSON.stringify(line)).not.toContain(FAKE);
  });

  it('redacts the five names two levels deep', () => {
    const line = captureLine((log) => {
      log.info(
        { req: { body: Object.fromEntries(REGISTER_SECRET_FIELD_NAMES.map((n) => [n, FAKE])) } },
        'two',
      );
    });
    const body = (line.req as Record<string, Record<string, unknown>>).body ?? {};
    for (const name of REGISTER_SECRET_FIELD_NAMES) expect(body[name]).toBe('[REDACTED]');
    expect(JSON.stringify(line)).not.toContain(FAKE);
  });

  it('redacts a whole nested keys object, not just its leaves', () => {
    const line = captureLine((log) => {
      log.info({ entry: { keys: { supervisorCode: FAKE, cashUnitCode: FAKE } } }, 'object');
    });
    expect((line.entry as Record<string, unknown>).keys).toBe('[REDACTED]');
    expect(JSON.stringify(line)).not.toContain(FAKE);
  });

  it('leaves unrelated fields alone', () => {
    const line = captureLine((log) => {
      log.info({ entryId: 'abc', counts: { rotated: 2 } }, 'plain');
    });
    expect(line.entryId).toBe('abc');
    expect(line.counts).toEqual({ rotated: 2 });
  });
});

describe('an offline grant’s check secret (ADR-043)', () => {
  it('is redacted one level deep', () => {
    const line = captureLine((log) => {
      log.info({ input: { grantId: 'g-1', checkSecret: FAKE } }, 'check');
    });
    expect((line.input as Record<string, unknown>).checkSecret).toBe('[REDACTED]');
    expect(JSON.stringify(line)).not.toContain(FAKE);
  });
});

describe('a password and a TOTP code sent for a step-up (a passkey, an offline PIN)', () => {
  it('are redacted one level deep', () => {
    const line = captureLine((log) => {
      log.info(
        { body: { deviceLabel: 'Android', unlockMethod: 'pin', password: FAKE, totpCode: FAKE } },
        'issue',
      );
    });
    const body = line.body as Record<string, unknown>;
    expect(body.password).toBe('[REDACTED]');
    expect(body.totpCode).toBe('[REDACTED]');
    expect(body.unlockMethod).toBe('pin');
    expect(JSON.stringify(line)).not.toContain(FAKE);
  });
});

describe('an account’s TOTP secret and the enrolment’s otpauthUrl (DB-4)', () => {
  /** A user document's security block as a lean read returns it, with a synthetic secret. */
  const security = () => ({
    failedLogins: 0,
    totp: { enabled: true, secret: FAKE, secretRef: { provider: 'platformCrypto', keyId: 'a' } },
  });

  it('is on the list: the secret three ways deep, the URL at the root and one level', () => {
    for (const path of TOTP_SECRET_PATHS) expect(PII_REDACTION_PATHS).toContain(path);
  });

  it.each([
    ['a user document at the root', () => ({ _id: 'u-1', security: security() })],
    ['a user document one level deep', () => ({ user: { _id: 'u-1', security: security() } })],
    [
      'a user document two levels deep',
      () => ({ result: { user: { _id: 'u-1', security: security() } } }),
    ],
  ])('redacts the secret in %s, and keeps what is beside it', (_label, payload) => {
    const line = captureLine((log) => {
      log.info(payload(), 'user');
    });
    expect(JSON.stringify(line)).not.toContain(FAKE);
    expect(JSON.stringify(line)).toContain('[REDACTED]');
    expect(JSON.stringify(line)).toContain('"keyId":"a"');
    expect(JSON.stringify(line)).toContain('"failedLogins":0');
  });

  it('redacts an otpauthUrl at the root and one level deep', () => {
    const url = `otpauth://totp/ECMS:someone?secret=${FAKE}&issuer=ECMS`;
    const line = captureLine((log) => {
      log.info({ otpauthUrl: url, enrollment: { otpauthUrl: url, secret: FAKE } }, 'enrol');
    });
    expect(line.otpauthUrl).toBe('[REDACTED]');
    expect((line.enrollment as Record<string, unknown>).otpauthUrl).toBe('[REDACTED]');
    expect(JSON.stringify(line)).not.toContain(FAKE);
  });
});

describe('a contact person’s phone, one array deeper than `*.phone` reaches', () => {
  it('is on the list at three depths', () => {
    for (const path of CONTACT_PHONE_PATHS) expect(PII_REDACTION_PATHS).toContain(path);
  });

  it.each([
    ['at the root', (contacts: unknown) => ({ contacts })],
    ['one level deep', (contacts: unknown) => ({ supplier: { contacts } })],
    ['two levels deep', (contacts: unknown) => ({ req: { body: { contacts } } })],
  ])('is redacted %s, every contact of the list', (_label, wrap) => {
    const line = captureLine((log) => {
      log.info(wrap([{ name: 'n', phone: FAKE }, { phone: FAKE }]), 'contacts');
    });
    expect(JSON.stringify(line)).not.toContain(FAKE);
    expect(JSON.stringify(line)).toContain('[REDACTED]');
  });
});

describe('personal data by field name — the list Sentry reads too (security review, 2026-12)', () => {
  it('lists every name one level deep', () => {
    for (const name of PERSONAL_DATA_FIELD_NAMES)
      expect(PII_REDACTION_PATHS).toContain(`*.${name}`);
    for (const name of ['pin', 'phone2', 'simSerial', 'accountNumber']) {
      expect(PERSONAL_DATA_FIELD_NAMES).toContain(name);
    }
  });

  it('redacts a card PIN, a SIM serial, a carrier account, a national ID and phones', () => {
    const line = captureLine((log) => {
      log.info(
        { input: Object.fromEntries(PERSONAL_DATA_FIELD_NAMES.map((name) => [name, FAKE])) },
        'personal',
      );
    });
    const input = line.input as Record<string, unknown>;
    for (const name of PERSONAL_DATA_FIELD_NAMES) expect(input[name]).toBe('[REDACTED]');
    expect(JSON.stringify(line)).not.toContain(FAKE);
  });

  it('accepts the whole path list — no duplicate path, which pino would reject or repeat', () => {
    expect(new Set(PII_REDACTION_PATHS).size).toBe(PII_REDACTION_PATHS.length);
  });
});
