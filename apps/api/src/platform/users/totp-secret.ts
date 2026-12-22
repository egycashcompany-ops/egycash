// The TOTP secret at rest (DB-4, step 1 of 2: expand) — the `register-secrets.ts` twin for the one
// secret every enrolled account signs in with.
//
// The secret is sealed through the platform secret store under a context that names the account
// (`users:<id>:security.totp.secret`, the AAD rule of platform/crypto): a ref copied onto another
// account fails to open instead of letting that account sign in with somebody else's codes.
//
// FOR ONE RELEASE THE PLAINTEXT IS STILL WRITTEN BESIDE IT (`security.totp.secret`), so that going
// back to the release before changes nothing for anybody: it reads only the plaintext. While both
// are written the plaintext is authoritative, and the ref is opened beside it as a check that
// warns and never refuses. Step 2 stops writing and reading the plaintext and removes it.
//
// What fails, fails as a SERVER error: a TOTP account whose secret cannot be had (no copy, or a ref
// that will not open) is answered INTERNAL — never "Invalid TOTP code", which would count a guess
// the person did not make, and never a sign-in or step-up without the code. Backup codes never
// touch the store, so they stay a way in.
//
// Logs carry the account id, the key id, an outcome and an error's name — never a secret, a ref or
// a code.
import { timingSafeEqual } from 'node:crypto';
import { type Types } from 'mongoose';
import { SecretRefSchema, type SecretRef } from '@ecms/contracts';
import { logger } from '../../infrastructure/logging/logger';
import { BusinessRuleError, InternalError } from '../../shared/errors';
import { getSecretStore, type SecretStore } from '../secrets';
import { UserModel, sealedTotpFilter } from './user.model';

/** The AAD context an account's TOTP secret is sealed under — names the record and the field. */
export const totpSecretContext = (userId: string): string => `users:${userId}:security.totp.secret`;

/** The context of the secret an enrolment holds in the cache until its first code is verified. */
export const pendingTotpContext = (userId: string): string =>
  `users:${userId}:security.totp.pending`;

/** What an account's TOTP subdocument holds at rest, as a lean read returns it. */
export interface TotpAtRest {
  secret?: string | null | undefined;
  secretRef?: SecretRef | null | undefined;
}

const errorName = (error: unknown): string => (error instanceof Error ? error.name : 'Error');

/** A legacy plaintext secret, when there is one (an empty string is none). */
const legacySecretOf = (totp: TotpAtRest): string | null =>
  typeof totp.secret === 'string' && totp.secret !== '' ? totp.secret : null;

/** The two copies compared in constant time — never `===` on a secret. */
export const sameSecret = (left: string, right: string): boolean => {
  const a = Buffer.from(left, 'utf8');
  const b = Buffer.from(right, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
};

/** The store, refusing rather than storing in the clear when it has no usable key. */
const storeForSealing = (what: string): SecretStore => {
  const store = getSecretStore();
  if (!store.available()) {
    throw new BusinessRuleError(
      `${what} cannot be stored: the secret store has no usable key on this deployment`,
    );
  }
  return store;
};

/** Seal an account's TOTP secret. Refuses when the store has no usable key. */
export const sealTotpSecret = async (userId: string, plaintext: string): Promise<SecretRef> =>
  storeForSealing('the TOTP secret').seal(plaintext, totpSecretContext(userId));

/**
 * Whether the account holds a TOTP secret in either form — presence only, nothing is opened. The
 * sign-in, the step-up and disabling key on `enabled` instead, so that an enabled account with no
 * usable secret is an error rather than an account without TOTP.
 */
export const hasTotpSecret = (totp: TotpAtRest): boolean =>
  legacySecretOf(totp) !== null || (totp.secretRef ?? null) !== null;

/** Open the ref beside the plaintext and say so when they differ. Never throws, never refuses. */
const shadowCheck = async (userId: string, legacy: string, ref: SecretRef): Promise<void> => {
  let outcome: 'mismatch' | 'unopenable';
  try {
    const opened = await getSecretStore().open(ref, totpSecretContext(userId));
    if (sameSecret(opened, legacy)) return;
    outcome = 'mismatch';
  } catch {
    outcome = 'unopenable';
  }
  logger.warn(
    { userId, keyId: ref.keyId, outcome },
    'users: the sealed TOTP secret does not match the plaintext one; the plaintext is used',
  );
};

/**
 * The account's TOTP secret, for verifying a code. In this order:
 * 1. a legacy plaintext is authoritative while it is still written beside the ref — the ref, if
 *    any, is opened and compared to it, and a difference or a failure to open is a warning only;
 * 2. otherwise the ref is opened (an absent plaintext is not "TOTP off": it is what step 2 leaves);
 * 3. a ref that will not open, or no copy at all, is logged and answered INTERNAL.
 */
export const totpSecretOf = async (user: {
  _id: Types.ObjectId | string;
  security: { totp: TotpAtRest };
}): Promise<string> => {
  const userId = String(user._id);
  const { totp } = user.security;
  const legacy = legacySecretOf(totp);
  const ref = totp.secretRef ?? null;
  if (legacy !== null) {
    if (ref !== null) await shadowCheck(userId, legacy, ref);
    return legacy;
  }
  if (ref === null) {
    logger.error({ userId, outcome: 'missing' }, 'users: TOTP is on but the account has no secret');
    throw new InternalError();
  }
  try {
    return await getSecretStore().open(ref, totpSecretContext(userId));
  } catch (error) {
    logger.error(
      { userId, provider: ref.provider, keyId: ref.keyId, err: errorName(error) },
      'users: the sealed TOTP secret did not open',
    );
    throw new InternalError();
  }
};

/**
 * The value an enrolment keeps in the cache until its first code is verified: the new secret
 * sealed under the pending context, as JSON. Refuses when the store has no usable key, so an
 * enrolment cannot start that could not be stored.
 */
export const sealPendingTotpSecret = async (userId: string, secret: string): Promise<string> =>
  JSON.stringify(
    await storeForSealing('the TOTP enrolment').seal(secret, pendingTotpContext(userId)),
  );

/**
 * The pending secret back from the cache. A value that is not JSON is the plaintext the release
 * before wrote during the deploy overlap, and is used as it is (step 2 drops this branch). One
 * that will not open is a server error; starting the enrolment again replaces it.
 */
export const openPendingTotpSecret = async (userId: string, cached: string): Promise<string> => {
  if (!cached.trimStart().startsWith('{')) return cached;
  try {
    const ref = SecretRefSchema.parse(JSON.parse(cached));
    return await getSecretStore().open(ref, pendingTotpContext(userId));
  } catch (error) {
    logger.error({ userId, err: errorName(error) }, 'users: the pending TOTP secret did not open');
    throw new InternalError();
  }
};

/** The accounts that still hold only a plaintext secret: what the boot seals. */
const plaintextOnlyFilter = () => ({
  'security.totp.secret': { $type: 'string' as const, $ne: '' },
  'security.totp.secretRef': null,
});

export interface TotpSealingReport {
  scanned: number;
  sealed: number;
  /** Changed between the read and the write (re-enrolled, disabled, sealed by another process). */
  raced: number;
  failed: number;
}

/**
 * Seal every plaintext-only TOTP secret, keeping the plaintext (step 1 writes both). The api runs
 * it at every boot, awaited, after the HR-only confinement has cleared what it clears — so a secret
 * about to be removed is not sealed — and it runs again on every boot because a release rolled
 * back to can write plaintext-only rows again.
 *
 * Deleted accounts included. Each value is sealed, opened again in memory and compared before it
 * is written; the write is a compare-and-set on "still a plaintext, still no ref", so of several
 * processes only one seals a row. THE PLAINTEXT NEVER APPEARS IN A FILTER: the database's
 * slow-query log and profiler record filter values. Counts only are logged, and only when there
 * was work.
 */
export const sealLegacyTotpSecrets = async (batchSize = 200): Promise<TotpSealingReport> => {
  const report: TotpSealingReport = { scanned: 0, sealed: 0, raced: 0, failed: 0 };
  const store = getSecretStore();
  // Production does not boot without a usable key (`secretStoreBootProblem`); elsewhere the
  // plaintext stays the copy that signs in, and the next boot with a key seals it.
  if (!store.available()) return report;
  let after: Types.ObjectId | null = null;
  for (;;) {
    const batch: { _id: Types.ObjectId; security?: { totp?: { secret?: unknown } } }[] =
      await UserModel.find(
        { ...plaintextOnlyFilter(), ...(after === null ? {} : { _id: { $gt: after } }) },
        { 'security.totp.secret': 1 },
      )
        .sort({ _id: 1 })
        .limit(batchSize)
        .lean<{ _id: Types.ObjectId; security?: { totp?: { secret?: unknown } } }[]>()
        .exec();
    for (const doc of batch) {
      report.scanned += 1;
      const plaintext = doc.security?.totp?.secret;
      if (typeof plaintext !== 'string' || plaintext === '') {
        report.raced += 1;
        continue;
      }
      const userId = String(doc._id);
      try {
        const ref = await store.seal(plaintext, totpSecretContext(userId));
        if (!sameSecret(await store.open(ref, totpSecretContext(userId)), plaintext)) {
          report.failed += 1;
          continue;
        }
        const result = await UserModel.updateOne(
          {
            _id: doc._id,
            'security.totp.secret': { $type: 'string' },
            'security.totp.secretRef': null,
          },
          { $set: { 'security.totp.secretRef': ref } },
          { timestamps: false },
        ).exec();
        if (result.modifiedCount === 1) report.sealed += 1;
        else report.raced += 1;
      } catch {
        report.failed += 1;
      }
    }
    const last = batch.at(-1);
    if (batch.length < batchSize || last === undefined) break;
    after = last._id;
  }
  if (report.scanned > 0) {
    logger.info(
      { ...report, keyId: store.status().currentKeyId },
      'users: plaintext TOTP secrets sealed',
    );
  }
  return report;
};

/**
 * DEC-33 — move every sealed TOTP secret not on the current key onto it, the
 * `atm.rotateRegisterCombinationKeys` mirror: the DATA KEY only, no plaintext at any point.
 * Deleted accounts are rewrapped too (no `isDeleted` filter), so the old key can leave the ring
 * once every sweep reports nothing left on it.
 *
 * ONE RUN COVERS EVERY STALE ROW: it pages by `_id`, so a row that keeps failing never stands in
 * front of the rest. The write is a compare-and-set on the key id and the wrapped data key as read
 * (both change on every seal and every rewrap), never on `__v`, which a re-enrolment does not move;
 * a re-enrolment meanwhile wins. A ref on a key already gone, or one that changed under the sweep,
 * is a count — never a throw. One line a night, zeros included: a pass logging `rotated: 0,
 * failed: 0` is what says the old key holds no TOTP secret any more.
 */
export const rotateTotpSecretKeys = async (
  batchSize = 200,
): Promise<{ rotated: number; failed: number }> => {
  const store = getSecretStore();
  const status = store.status();
  if (!status.available || !status.rotatable || status.currentKeyId === null) {
    // The worker, which runs this, is not covered by the api's boot refusal: with no usable key it
    // boots and every sweep is skipped. Said out loud, so a missing line never reads as a clean one.
    if (!status.available) {
      logger.warn(
        { provider: status.provider },
        'users: TOTP secret key rotation pass skipped — the secret store has no usable key',
      );
    }
    return { rotated: 0, failed: 0 };
  }
  let rotated = 0;
  let failed = 0;
  let after: Types.ObjectId | null = null;
  for (;;) {
    const stale: { _id: Types.ObjectId; security?: { totp?: { secretRef?: SecretRef | null } } }[] =
      await UserModel.find(
        {
          ...sealedTotpFilter(),
          'security.totp.secretRef.keyId': { $ne: status.currentKeyId },
          ...(after === null ? {} : { _id: { $gt: after } }),
        },
        { 'security.totp.secretRef': 1 },
      )
        .sort({ _id: 1 })
        .limit(batchSize)
        .lean<{ _id: Types.ObjectId; security?: { totp?: { secretRef?: SecretRef | null } } }[]>()
        .exec();
    for (const doc of stale) {
      const ref = doc.security?.totp?.secretRef ?? null;
      // The version of the value as read. Only the filter below names it; nothing is read from it.
      const wrappedKey = (ref?.ref as { wrappedKey?: unknown } | null | undefined)?.wrappedKey;
      if (ref === null || typeof wrappedKey !== 'string') {
        failed += 1;
        continue;
      }
      try {
        const next = await store.rewrap(ref);
        const result = await UserModel.updateOne(
          {
            _id: doc._id,
            'security.totp.secretRef.keyId': ref.keyId,
            'security.totp.secretRef.ref.wrappedKey': wrappedKey,
          },
          { $set: { 'security.totp.secretRef': next } },
          { timestamps: false },
        ).exec();
        if (result.modifiedCount === 1) rotated += 1;
        else failed += 1;
      } catch {
        failed += 1;
      }
    }
    const last = stale.at(-1);
    if (stale.length < batchSize || last === undefined) break;
    after = last._id;
  }
  logger.info(
    { provider: status.provider, currentKeyId: status.currentKeyId, rotated, failed },
    'users: TOTP secret key rotation pass',
  );
  return { rotated, failed };
};
