// The secrets ECMS keeps sealed at rest, counted from a service shell — the accounts' TOTP secrets
// (DB-4) and the fuel cards' PINs (DB-6): the operator's dry run before and after a release that
// seals a value, and the check that two services hold the same key ring.
//
//   node apps/api/dist/secrets-at-rest.cli.js                     # DRY RUN: counts; writes nothing
//   node apps/api/dist/secrets-at-rest.cli.js --report ids.json   # and the ids to look at
//   node apps/api/dist/secrets-at-rest.cli.js --write             # seal, and repair what diverged
//   node apps/api/dist/secrets-at-rest.cli.js --restore-kept-pin <card id>   # alone: swap one card's PINs
//
// Locally the same flags go through `npm run secrets:at-rest -w apps/api -- …` (tsx, dev only).
//
// IT DOES NOT BOOT THE PLATFORM. `bootPlatform` runs the seeds, the migrations and HR's login
// backfill, which messages every employee who has no login — so a "dry run" that booted would not
// be one. This connects, registers the secret store `bootPlatform` would register, loads the user
// and the fuel-card models and nothing else, counts and exits: the shape of `sync-indexes.cli.ts`.
// That is also why it runs from the api's shell and the worker's alike, with
// `HR_PROVISION_MISSING_LOGINS` as it is.
//
// WHAT IT PRINTS: counts, key ids, a key check per key id, and the ids of the cards whose PIN an
// earlier release replaced — never a secret, a PIN, a ref, a code, a card number or a key. The key
// check is the first 16 hex digits of HMAC-SHA256(key, a fixed label)
// (`cryptoService.keyChecks`). Run it on the api's shell and on the worker's: the two
// `secrets at rest: the secret store` lines must show the same active key id and the same check
// for every key id. Equal ids alone prove nothing: one id with other bytes passes that comparison,
// and the worker's nightly re-wrap would then seal values the api cannot open.
//
// THE TOTP COUNT: `{ scanned, enabled, plaintextOnly, sealedOnly, both, bothMismatch, unopenable,
// enabledWithoutSecret, byKeyId }`, deleted accounts included. Every ref is opened in memory under
// its account's context and compared with the plaintext beside it; "unopenable" is on THIS
// service's key ring.
//
// THE FUEL-CARD PIN COUNT: `{ scanned, withPin, plaintextOnly, sealedOnly, both, bothMismatch, kept,
// unopenable, byKeyId }`, deleted cards included. `kept` is the cards that keep, sealed, a PIN they
// had before, whichever release replaced it; `unopenable` and `byKeyId` cover those refs too.
//
// --write, FROM THE API'S SHELL: seals every plaintext-only TOTP secret with the boot's own function
// (`sealLegacyTotpSecrets`, the same compare-and-set), then gives every account whose ref will not
// open, or opens to another secret, a new ref sealed from the plaintext — the copy this release
// still treats as the truth. Then it seals and clears every PIN still in the clear, with the boot's
// own function again (`sealLegacyFuelCardPins`), and counts both again. New refs are sealed under
// this service's active key, which is why the api's shell: the api opens them. Refused before
// connecting when the store has no usable key. Idempotent; a second run finds nothing to do. Exits 1
// if anything failed.
//
// --report <file>: ObjectIds only — accounts grouped as `unopenable`, `mismatch` and
// `enabledWithoutSecret`, fuel cards as `unopenable` and `kept` — after the write, when there was
// one. The file lives as long as the shell's container; read it there.
//
// --restore-kept-pin <card id>, ALONE: swaps the card's PIN and the last one it had before, for a
// card whose earlier PIN turns out to be the right one. Run again, it brings back the one before
// that, and after the last of them the PIN it started from; none is dropped. Refused with no kept
// PIN, with a PIN still in the clear on the card (seal it first), and when no kept one opens on this
// ring. Prints the card id and the outcome, and exits 1 when nothing was swapped. It writes no
// audit row: no person's session is behind a shell.
import { writeFile } from 'node:fs/promises';
import mongoose from 'mongoose';
import { connectMongo, disconnectMongo } from './infrastructure/database/mongo';
import { logger } from './infrastructure/logging/logger';
import { cryptoService } from './platform/crypto';
import { getSecretStore, platformCryptoStore, setSecretStore } from './platform/secrets';
import { parseSecretsAtRestArgs, secretsAtRestReport } from './secrets-at-rest/options';

/** The key ring as ids and checks, or why it could not be read (an entry's place and a length). */
const keyRing = (): { keyRing: { keyId: string; check: string }[] } | { keyRingError: string } => {
  try {
    return { keyRing: cryptoService.keyChecks() };
  } catch (error) {
    return { keyRingError: error instanceof Error ? error.message : 'unreadable' };
  }
};

const main = async (): Promise<number> => {
  const options = parseSecretsAtRestArgs(process.argv.slice(2));

  // The store `bootPlatform` registers — registered without the boot.
  setSecretStore(platformCryptoStore);
  const status = getSecretStore().status();
  logger.info(
    {
      provider: status.provider,
      available: status.available,
      rotatable: status.rotatable,
      currentKeyId: status.currentKeyId,
      ...keyRing(),
    },
    'secrets at rest: the secret store on this service',
  );
  // BEFORE CONNECTING: a write this store cannot make is refused while nothing has been read.
  if (options.write && !status.available) {
    throw new Error(
      'refusing --write: the secret store has no usable key on this service (the active key is ' +
        'not in PLATFORM_ENCRYPTION_KEYS). The dry run still counts; fix the ring first.',
    );
  }
  if (options.restoreKeptPin !== null && !status.available) {
    throw new Error(
      'refusing --restore-kept-pin: the secret store has no usable key on this service, so the ' +
        'kept PIN cannot be shown to open. Fix the ring first.',
    );
  }

  await connectMongo();
  // Nothing built behind the count's back. Set before a model loads: a model reads the option when
  // it initialises.
  mongoose.set('autoIndex', false);
  const { censusFuelCardPins, restoreKeptFuelCardPin } =
    await import('./modules/fleet/fuel-cards/fuel-card-pin-census');
  if (options.restoreKeptPin !== null) {
    const cardId = options.restoreKeptPin;
    const outcome = await restoreKeptFuelCardPin(cardId);
    if (outcome === 'swapped') {
      logger.info(
        { cardId, outcome },
        'secrets at rest: the last PIN the card had before is its PIN again, and the one it replaces is kept; run it again for the one before that or, with no other, to swap them back',
      );
      return 0;
    }
    logger.warn({ cardId, outcome }, 'secrets at rest: nothing swapped');
    return 1;
  }
  const { censusTotpSecrets, resealDivergentTotpSecrets } =
    await import('./platform/users/totp-secret-census');
  const { sealLegacyTotpSecrets } = await import('./platform/users/totp-secret');
  const { sealLegacyFuelCardPins } = await import('./modules/fleet/fuel-cards/fuel-card-pin');

  const before = await censusTotpSecrets();
  logger.info(before.counts, 'secrets at rest: TOTP secrets');
  const beforePins = await censusFuelCardPins();
  logger.info(beforePins.counts, 'secrets at rest: fuel-card PINs');

  let final = before;
  let finalPins = beforePins;
  let failed = 0;
  if (options.write) {
    const sealed = await sealLegacyTotpSecrets();
    logger.info(sealed, 'secrets at rest: TOTP secrets held only in the clear, sealed');
    const resealed = await resealDivergentTotpSecrets();
    logger.info(
      resealed,
      'secrets at rest: TOTP refs that diverged, sealed again from the plaintext',
    );
    const pins = await sealLegacyFuelCardPins();
    logger.info(pins, 'secrets at rest: fuel-card PINs held in the clear, sealed');
    failed = sealed.failed + resealed.failed + pins.failed;
    final = await censusTotpSecrets();
    logger.info(final.counts, 'secrets at rest: TOTP secrets after the write');
    finalPins = await censusFuelCardPins();
    logger.info(finalPins.counts, 'secrets at rest: fuel-card PINs after the write');
  }

  if (options.reportPath !== null) {
    await writeFile(
      options.reportPath,
      secretsAtRestReport({ totp: final.ids, fuelCards: finalPins.ids }),
      'utf8',
    );
    logger.info(
      {
        reportPath: options.reportPath,
        unopenable: final.ids.unopenable.length,
        mismatch: final.ids.mismatch.length,
        enabledWithoutSecret: final.ids.enabledWithoutSecret.length,
        cardsUnopenable: finalPins.ids.unopenable.length,
        cardsKept: finalPins.ids.kept.length,
      },
      'secrets at rest: report written — account and card ids only',
    );
  }

  if (!options.write) {
    logger.info('secrets at rest: DRY RUN — nothing written. --write seals and repairs.');
  } else if (failed > 0) {
    logger.warn({ failed }, 'secrets at rest: written WITH FAILURES — run it again, then read');
  } else {
    logger.info('secrets at rest: written');
  }
  return failed > 0 ? 1 : 0;
};

main()
  .then(async (code) => {
    await disconnectMongo().catch(() => undefined);
    process.exit(code);
  })
  .catch(async (error: unknown) => {
    // Our own errors by their message, which names no value; a database error by its name and code
    // only, because a server message can quote a field's value.
    const serverCode = (error as { code?: unknown } | null)?.code;
    const fields =
      typeof serverCode === 'number'
        ? { err: error instanceof Error ? error.name : 'Error', code: serverCode }
        : { err: error instanceof Error ? error.message : 'Error' };
    logger.error(
      fields,
      'secrets at rest: stopped — anything written before stays written; a new run carries on',
    );
    await disconnectMongo().catch(() => undefined);
    process.exit(1);
  });
