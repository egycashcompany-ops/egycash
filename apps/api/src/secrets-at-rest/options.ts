// What `secrets-at-rest.cli.ts` takes, and the one file it writes. Pure, so the specs can hold both
// without a database.
import type { FuelCardPinCensusIds } from '../modules/fleet/fuel-cards/fuel-card-pin-census';
import type { TotpCensusIds } from '../platform/users/totp-secret-census';

export interface SecretsAtRestOptions {
  /** Seal what the boot seals, and re-seal a ref that diverged from its plaintext. */
  write: boolean;
  /** Where the account and card ids that need a person go; null writes no file. */
  reportPath: string | null;
  /** The fuel card whose PIN and last kept PIN change places; null swaps nothing. Runs alone. */
  restoreKeptPin: string | null;
}

const USAGE =
  'it takes --write and --report <file>, or --restore-kept-pin <card id> alone, nothing else';

/** A MongoDB ObjectId as text: 24 lowercase hex digits. */
const OBJECT_ID = /^[0-9a-f]{24}$/u;

/**
 * How a refusal names an argument it does not know. The message goes to the log and a card NUMBER is
 * the likely slip (`--restore-kept-pin=<number>`, or one more word after the id), so only a flag's
 * own letters are repeated: anything after them is cut, and any other word is named by its place.
 */
const unknownArgument = (arg: string, index: number): string => {
  const flag = /^--[a-z][a-z-]*/iu.exec(arg)?.[0];
  if (flag === undefined) return `unknown argument at position ${String(index + 1)}`;
  return `unknown argument "${flag}${flag === arg ? '' : '…'}"`;
};

/**
 * The command line, refused rather than half-read. A mistyped `--wirte` would otherwise run a dry
 * run the operator takes for a write.
 */
export const parseSecretsAtRestArgs = (argv: readonly string[]): SecretsAtRestOptions => {
  let write = false;
  let reportPath: string | null = null;
  let restoreKeptPin: string | null = null;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index] ?? '';
    if (arg === '--write') {
      write = true;
    } else if (arg === '--report') {
      const path = argv[index + 1];
      if (path === undefined || path === '' || path.startsWith('--')) {
        throw new Error(`--report needs a file name; ${USAGE}`);
      }
      reportPath = path;
      index += 1;
    } else if (arg === '--restore-kept-pin') {
      const cardId = argv[index + 1];
      // The value is not repeated in the message: see `unknownArgument`.
      if (cardId === undefined || !OBJECT_ID.test(cardId)) {
        throw new Error(`--restore-kept-pin needs a card id (24 hex digits); ${USAGE}`);
      }
      if (restoreKeptPin !== null) throw new Error(`one --restore-kept-pin at a time; ${USAGE}`);
      restoreKeptPin = cardId;
      index += 1;
    } else {
      throw new Error(`${unknownArgument(arg, index)}; ${USAGE}`);
    }
  }
  if (restoreKeptPin !== null && (write || reportPath !== null)) {
    throw new Error(`--restore-kept-pin runs alone; ${USAGE}`);
  }
  return { write, reportPath, restoreKeptPin };
};

const objectIdsOnly = (ids: readonly string[]): string[] => {
  for (const id of ids) {
    if (!OBJECT_ID.test(id)) throw new Error('the report takes account and card ids only');
  }
  return [...ids];
};

/**
 * The `--report` file: account and fuel-card ObjectIds, grouped by why a person has to look at them,
 * and nothing else — no count, no key id, no value. It is a list to act on, read on the shell that
 * wrote it; the counts are in the log.
 */
export const secretsAtRestReport = (sections: {
  totp: TotpCensusIds;
  fuelCards: FuelCardPinCensusIds;
}): string =>
  `${JSON.stringify(
    {
      totp: {
        unopenable: objectIdsOnly(sections.totp.unopenable),
        mismatch: objectIdsOnly(sections.totp.mismatch),
        enabledWithoutSecret: objectIdsOnly(sections.totp.enabledWithoutSecret),
      },
      fuelCards: {
        unopenable: objectIdsOnly(sections.fuelCards.unopenable),
        kept: objectIdsOnly(sections.fuelCards.kept),
      },
    },
    null,
    2,
  )}\n`;
