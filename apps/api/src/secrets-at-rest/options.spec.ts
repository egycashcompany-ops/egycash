// The sealed-secrets count's command line and its report file (DB-4). The report is the one thing
// the command writes to disk, and it must hold account ids and nothing else.
import { Types } from 'mongoose';
import { authenticator } from 'otplib';
import { describe, expect, it } from 'vitest';
import { parseSecretsAtRestArgs, secretsAtRestReport } from './options';

describe('the command line', () => {
  it('is a dry run with no report unless told otherwise', () => {
    expect(parseSecretsAtRestArgs([])).toEqual({ write: false, reportPath: null });
  });

  it('takes --write and --report <file>, in either order', () => {
    expect(parseSecretsAtRestArgs(['--write', '--report', 'ids.json'])).toEqual({
      write: true,
      reportPath: 'ids.json',
    });
    expect(parseSecretsAtRestArgs(['--report', 'ids.json', '--write'])).toEqual({
      write: true,
      reportPath: 'ids.json',
    });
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
  it('holds the account ids, grouped by what a person has to look at, and nothing else', () => {
    const [a, b, c] = [new Types.ObjectId(), new Types.ObjectId(), new Types.ObjectId()].map(
      String,
    );
    const file = secretsAtRestReport({
      totp: { unopenable: [a ?? ''], mismatch: [b ?? ''], enabledWithoutSecret: [c ?? ''] },
    });
    expect(JSON.parse(file)).toEqual({
      totp: { unopenable: [a], mismatch: [b], enabledWithoutSecret: [c] },
    });
    // Every string in it is a key of the shape above or a 24-hex ObjectId.
    const strings = file.match(/"[^"]*"/gu) ?? [];
    for (const quoted of strings) {
      expect(quoted).toMatch(/^"(totp|unopenable|mismatch|enabledWithoutSecret|[0-9a-f]{24})"$/u);
    }
  });

  it('refuses to write anything that is not an ObjectId', () => {
    // Nothing the count hands over is anything else; this is what keeps it so if that changes. A
    // secret drawn here stands for the worst thing that could slip in.
    const drawn = authenticator.generateSecret();
    expect(() =>
      secretsAtRestReport({
        totp: { unopenable: [drawn], mismatch: [], enabledWithoutSecret: [] },
      }),
    ).toThrow(/account ids only/);
    expect(() =>
      secretsAtRestReport({
        totp: { unopenable: [], mismatch: [], enabledWithoutSecret: ['not-an-id'] },
      }),
    ).toThrow(/account ids only/);
  });
});
