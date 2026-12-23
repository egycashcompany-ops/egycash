// The sealed-secrets count's command line and its report file (DB-4, DB-6). The report is the one
// thing the command writes to disk, and it must hold account and card ids and nothing else.
import { Types } from 'mongoose';
import { authenticator } from 'otplib';
import { describe, expect, it } from 'vitest';
import { parseSecretsAtRestArgs, secretsAtRestReport } from './options';

/** What a refused command line says — the text that goes to the log. */
const refusalOf = (argv: readonly string[]): string => {
  try {
    parseSecretsAtRestArgs(argv);
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error('expected a refusal');
};

describe('the command line', () => {
  it('is a dry run with no report unless told otherwise', () => {
    expect(parseSecretsAtRestArgs([])).toEqual({
      write: false,
      reportPath: null,
      restoreKeptPin: null,
    });
  });

  it('takes --write and --report <file>, in either order', () => {
    const both = { write: true, reportPath: 'ids.json', restoreKeptPin: null };
    expect(parseSecretsAtRestArgs(['--write', '--report', 'ids.json'])).toEqual(both);
    expect(parseSecretsAtRestArgs(['--report', 'ids.json', '--write'])).toEqual(both);
  });

  it('takes --restore-kept-pin <card id>, and only alone', () => {
    const cardId = String(new Types.ObjectId());
    const restore = ['--restore-kept-pin', cardId];
    expect(parseSecretsAtRestArgs(restore)).toEqual({
      write: false,
      reportPath: null,
      restoreKeptPin: cardId,
    });
    for (const argv of [
      ['--write', ...restore],
      [...restore, '--write'],
      [...restore, '--report', 'ids.json'],
    ]) {
      expect(() => parseSecretsAtRestArgs(argv), argv.join(' ')).toThrow(/runs alone/);
    }
    expect(() => parseSecretsAtRestArgs([...restore, ...restore])).toThrow(/one .* at a time/);
  });

  it('refuses a --restore-kept-pin value that is not a card id, and does not repeat it', () => {
    expect(() => parseSecretsAtRestArgs(['--restore-kept-pin'])).toThrow(/needs a card id/);
    // A card's NUMBER is the likely slip, and the message goes to the log.
    const number = '5485640000000001';
    for (const value of [number, '', '--write', 'P-000001x', 'Z'.repeat(24)]) {
      const message = refusalOf(['--restore-kept-pin', value]);
      expect(message, value).toMatch(/^--restore-kept-pin needs a card id \(24 hex digits\)/);
      expect(message).not.toContain(number);
    }
    // Nor in the other forms the slip takes: joined to the flag, or a word too many.
    const cardId = String(new Types.ObjectId());
    for (const [argv, named] of [
      [[`--restore-kept-pin=${number}`], '"--restore-kept-pin…"'],
      [[`--restore-kept-pin${number}`], '"--restore-kept-pin…"'],
      [[`--${number}`], 'at position 1'],
      [[number], 'at position 1'],
      [['--restore-kept-pin', cardId, number], 'at position 3'],
      [['--write', number], 'at position 2'],
    ] as const) {
      const message = refusalOf(argv);
      expect(message).toMatch(/^unknown argument /);
      expect(message).toContain(named);
      expect(message).not.toMatch(/\d{4}/u);
    }
  });

  it('refuses anything else, so a mistyped --write is not taken for a dry run that wrote', () => {
    expect(() => parseSecretsAtRestArgs(['--wirte'])).toThrow(/unknown argument "--wirte"/);
    expect(() => parseSecretsAtRestArgs(['write'])).toThrow(/unknown argument/);
  });

  it('refuses --report without a file name', () => {
    expect(() => parseSecretsAtRestArgs(['--report'])).toThrow(/--report needs a file name/);
    expect(() => parseSecretsAtRestArgs(['--report', '--write'])).toThrow(/needs a file name/);
    expect(() => parseSecretsAtRestArgs(['--report', ''])).toThrow(/needs a file name/);
  });
});

describe('the --report file', () => {
  it('holds the account and card ids, grouped by what a person has to look at, and nothing else', () => {
    const [a, b, c, d, e] = Array.from({ length: 5 }, () => String(new Types.ObjectId()));
    const file = secretsAtRestReport({
      totp: { unopenable: [a ?? ''], mismatch: [b ?? ''], enabledWithoutSecret: [c ?? ''] },
      fuelCards: { unopenable: [d ?? ''], kept: [e ?? ''] },
    });
    expect(JSON.parse(file)).toEqual({
      totp: { unopenable: [a], mismatch: [b], enabledWithoutSecret: [c] },
      fuelCards: { unopenable: [d], kept: [e] },
    });
    // Every string in it is a key of the shape above or a 24-hex ObjectId.
    const strings = file.match(/"[^"]*"/gu) ?? [];
    for (const quoted of strings) {
      expect(quoted).toMatch(
        /^"(totp|fuelCards|unopenable|mismatch|enabledWithoutSecret|kept|[0-9a-f]{24})"$/u,
      );
    }
  });

  it('refuses to write anything that is not an ObjectId', () => {
    // Nothing the count hands over is anything else; this is what keeps it so if that changes. A
    // secret drawn here stands for the worst thing that could slip in.
    const drawn = authenticator.generateSecret();
    const totp = { unopenable: [], mismatch: [], enabledWithoutSecret: [] };
    const fuelCards = { unopenable: [], kept: [] };
    for (const sections of [
      { totp: { ...totp, unopenable: [drawn] }, fuelCards },
      { totp: { ...totp, enabledWithoutSecret: ['not-an-id'] }, fuelCards },
      { totp, fuelCards: { ...fuelCards, unopenable: ['P-000001x'] } },
      { totp, fuelCards: { ...fuelCards, kept: ['0000'] } },
    ]) {
      expect(() => secretsAtRestReport(sections)).toThrow(/account and card ids only/);
    }
  });
});
