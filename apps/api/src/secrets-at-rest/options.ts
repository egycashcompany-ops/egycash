// What `secrets-at-rest.cli.ts` takes, and the one file it writes. Pure, so the specs can hold both
// without a database.
import type { TotpCensusIds } from '../platform/users/totp-secret-census';

export interface SecretsAtRestOptions {
  /** Seal what the boot seals, and re-seal a ref that diverged from its plaintext. */
  write: boolean;
  /** Where the account ids that need a person go; null writes no file. */
  reportPath: string | null;
}

const USAGE = 'it takes --write and --report <file>, nothing else';

/**
 * The command line, refused rather than half-read. A mistyped `--wirte` would otherwise run a dry
 * run the operator takes for a write.
 */
export const parseSecretsAtRestArgs = (argv: readonly string[]): SecretsAtRestOptions => {
  let write = false;
  let reportPath: string | null = null;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--write') {
      write = true;
    } else if (arg === '--report') {
      const path = argv[index + 1];
      if (path === undefined || path === '' || path.startsWith('--')) {
        throw new Error(`--report needs a file name; ${USAGE}`);
      }
      reportPath = path;
      index += 1;
    } else {
      throw new Error(`unknown argument "${String(arg)}"; ${USAGE}`);
    }
  }
  return { write, reportPath };
};

/** A MongoDB ObjectId as text: 24 lowercase hex digits. */
const OBJECT_ID = /^[0-9a-f]{24}$/u;

const objectIdsOnly = (ids: readonly string[]): string[] => {
  for (const id of ids) {
    if (!OBJECT_ID.test(id)) throw new Error('the report takes account ids only');
  }
  return [...ids];
};

/**
 * The `--report` file: account ObjectIds, grouped by why a person has to look at them, and
 * nothing else — no count, no key id, no value. It is a list to act on, read on the shell that
 * wrote it; the counts are in the log.
 */
export const secretsAtRestReport = (sections: { totp: TotpCensusIds }): string =>
  `${JSON.stringify(
    {
      totp: {
        unopenable: objectIdsOnly(sections.totp.unopenable),
        mismatch: objectIdsOnly(sections.totp.mismatch),
        enabledWithoutSecret: objectIdsOnly(sections.totp.enabledWithoutSecret),
      },
    },
    null,
    2,
  )}\n`;
