// The TOTP secrets at rest, counted — and the one repair the plaintext copy still makes possible
// (DB-4, step 1 of 2). Read by the operator's dry run (`secrets-at-rest.cli.ts`); the api never
// calls this file.
//
// COUNTS, KEY IDS AND ACCOUNT IDS — NEVER A VALUE. Every secret is opened in memory, compared and
// dropped; nothing here returns, logs or throws a secret, a code or a ref.
//
// THE COUNT READS THE RAW COLLECTION, not the model. Step 2 drops `security.totp.secret` from the
// schema, and Mongoose's strict query mode then removes a filter or a projection on a path the
// schema does not declare: a count through the model would report no plaintext copy whatever the
// database holds, and the figures step 2 waits for would read clean when they are not. The write
// below goes through the model, as the boot's own sealing and the nightly re-wrap do; step 2
// replaces it.
import { type Types } from 'mongoose';
import { type SecretRef } from '@ecms/contracts';
import { getSecretStore } from '../secrets';
import { UserModel } from './user.model';
import { sameSecret, totpSecretContext } from './totp-secret';

/** What the count reads of an account, as MongoDB holds it: no schema, no defaults, no casts. */
type RawTotpRow = {
  _id: Types.ObjectId;
  security?: { totp?: { enabled?: unknown; secret?: unknown; secretRef?: unknown } };
};

/** The TOTP secrets at rest, in numbers. Deleted accounts are counted with the rest. */
export interface TotpCensus {
  /** Accounts read: TOTP on, or holding either copy of a secret. */
  scanned: number;
  /** Accounts with TOTP on. */
  enabled: number;
  /** A plaintext secret and no ref — what the api's boot seals. */
  plaintextOnly: number;
  /** A ref and no plaintext — what step 2 leaves on every account. */
  sealedOnly: number;
  /** Both copies — what step 1 writes. */
  both: number;
  /** Both copies, and the ref opens to another secret than the plaintext. */
  bothMismatch: number;
  /** A ref that does not open with this process's key ring, whatever is beside it. */
  unopenable: number;
  /**
   * TOTP on and neither copy. Such an account's six-digit code and step-up answer INTERNAL; its
   * backup codes still sign it in.
   */
  enabledWithoutSecret: number;
  /** Refs per key id: what the nightly re-wrap still has to move off a retired key. */
  byKeyId: Record<string, number>;
}

/** The accounts behind the three counts that need a person — ObjectIds only. */
export interface TotpCensusIds {
  unopenable: string[];
  mismatch: string[];
  enabledWithoutSecret: string[];
}

// The three below are shared with the fuel-card count (`fuel-card-pin-census.ts`).
export const nonEmptyString = (value: unknown): string | null =>
  typeof value === 'string' && value !== '' ? value : null;

export const isRefShaped = (value: unknown): value is SecretRef =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The key id a ref names, for `byKeyId`; a ref that names none is counted under `(none)`. */
export const keyIdOf = (ref: SecretRef): string =>
  typeof ref.keyId === 'string' && ref.keyId !== '' ? ref.keyId : '(none)';

/** Every account the count reads: TOTP on, a non-empty plaintext, or any ref at all. */
const censusFilter = () => ({
  $or: [
    { 'security.totp.enabled': true },
    { 'security.totp.secret': { $type: 'string' as const, $ne: '' } },
    { 'security.totp.secretRef': { $ne: null } },
  ],
});

/**
 * Count the TOTP secrets at rest. Opens every ref in memory, under the account's own context, and
 * compares it with the plaintext beside it in constant time. Reads only; writes nothing.
 *
 * A ref is "unopenable" on THIS process's key ring: run from a shell whose ring differs from the
 * api's, the figure says so — which is one of the things the count is for.
 */
export const censusTotpSecrets = async (): Promise<{ counts: TotpCensus; ids: TotpCensusIds }> => {
  const store = getSecretStore();
  const counts: TotpCensus = {
    scanned: 0,
    enabled: 0,
    plaintextOnly: 0,
    sealedOnly: 0,
    both: 0,
    bothMismatch: 0,
    unopenable: 0,
    enabledWithoutSecret: 0,
    byKeyId: {},
  };
  const ids: TotpCensusIds = { unopenable: [], mismatch: [], enabledWithoutSecret: [] };
  const cursor = UserModel.collection
    .find<RawTotpRow>(censusFilter(), {
      projection: {
        'security.totp.enabled': 1,
        'security.totp.secret': 1,
        'security.totp.secretRef': 1,
      },
    })
    .sort({ _id: 1 });
  for await (const row of cursor) {
    counts.scanned += 1;
    const userId = String(row._id);
    const totp = row.security?.totp ?? {};
    const enabled = totp.enabled === true;
    const legacy = nonEmptyString(totp.secret);
    const ref = totp.secretRef ?? null;
    if (enabled) counts.enabled += 1;
    if (legacy !== null && ref === null) counts.plaintextOnly += 1;
    if (legacy === null && ref !== null) counts.sealedOnly += 1;
    if (legacy !== null && ref !== null) counts.both += 1;
    if (enabled && legacy === null && ref === null) {
      counts.enabledWithoutSecret += 1;
      ids.enabledWithoutSecret.push(userId);
    }
    if (ref === null) continue;
    if (isRefShaped(ref)) {
      const keyId = keyIdOf(ref);
      counts.byKeyId[keyId] = (counts.byKeyId[keyId] ?? 0) + 1;
    }
    let opened: string | null = null;
    try {
      if (isRefShaped(ref)) opened = await store.open(ref, totpSecretContext(userId));
    } catch {
      opened = null;
    }
    if (opened === null) {
      counts.unopenable += 1;
      ids.unopenable.push(userId);
    } else if (legacy !== null && !sameSecret(opened, legacy)) {
      counts.bothMismatch += 1;
      ids.mismatch.push(userId);
    }
  }
  return { counts, ids };
};

export interface TotpResealReport {
  /** Accounts holding both copies, read. */
  checked: number;
  /** Of those, the ref did not open, or opened to another secret than the plaintext. */
  divergent: number;
  /** Given a new ref sealed from the plaintext. */
  resealed: number;
  /** Changed between the read and the write (re-enrolled, disabled, re-sealed by another run). */
  raced: number;
  /** Sealing failed, the new ref did not open to the plaintext, or the ref has no data key to match. */
  failed: number;
}

/**
 * `--write`'s repair: every account holding both copies whose ref will not open, or opens to
 * another secret, is given a new ref sealed from the plaintext — the copy step 1 still treats as
 * the truth. The case it exists for: the boot's sealing read a plaintext, an older replica still
 * serving during the deploy re-enrolled the account, and the seal of the old secret then landed
 * beside the new one. Also a ref left on a key dropped from the ring too early.
 *
 * The same rules as the boot's sealing and the nightly re-wrap. Each new ref is opened again in
 * memory and compared before it is written. The write is a compare-and-set on the ref AS READ — its
 * key id and its wrapped data key, which every seal and every re-wrap changes — and on a plaintext
 * still being there, with `timestamps: false`. Every writer of an enrolment replaces the whole TOTP
 * subdocument (`setTotp`, `setTotpRequired`, `resetTotp`, the release before), so a re-enrolment in
 * between changes the wrapped key or removes the ref, and wins. THE PLAINTEXT NEVER APPEARS IN A
 * FILTER: the database's slow-query log and profiler record filter values.
 *
 * Run it from the api's shell: the new refs are sealed under THIS process's active key.
 */
export const resealDivergentTotpSecrets = async (batchSize = 200): Promise<TotpResealReport> => {
  const report: TotpResealReport = { checked: 0, divergent: 0, resealed: 0, raced: 0, failed: 0 };
  const store = getSecretStore();
  if (!store.available()) return report;
  type Row = {
    _id: Types.ObjectId;
    security?: { totp?: { secret?: unknown; secretRef?: unknown } };
  };
  let after: Types.ObjectId | null = null;
  for (;;) {
    const batch: Row[] = await UserModel.find(
      {
        'security.totp.secret': { $type: 'string', $ne: '' },
        'security.totp.secretRef': { $ne: null },
        ...(after === null ? {} : { _id: { $gt: after } }),
      },
      { 'security.totp.secret': 1, 'security.totp.secretRef': 1 },
    )
      .sort({ _id: 1 })
      .limit(batchSize)
      .lean<Row[]>()
      .exec();
    for (const doc of batch) {
      report.checked += 1;
      const userId = String(doc._id);
      const legacy = nonEmptyString(doc.security?.totp?.secret);
      const ref = doc.security?.totp?.secretRef ?? null;
      if (legacy === null || ref === null) {
        report.raced += 1;
        continue;
      }
      // A ref that is not even an object: nothing to match the write on, so it is left as it is
      // and the count names it as unopenable.
      if (!isRefShaped(ref)) {
        report.failed += 1;
        continue;
      }
      let opened: string | null = null;
      try {
        opened = await store.open(ref, totpSecretContext(userId));
      } catch {
        opened = null;
      }
      if (opened !== null && sameSecret(opened, legacy)) continue;
      report.divergent += 1;
      // The version of the ref as read. Only the filter below names it; nothing is read from it.
      const wrappedKey = (ref.ref as { wrappedKey?: unknown } | null | undefined)?.wrappedKey;
      if (typeof wrappedKey !== 'string') {
        report.failed += 1;
        continue;
      }
      try {
        const next = await store.seal(legacy, totpSecretContext(userId));
        if (!sameSecret(await store.open(next, totpSecretContext(userId)), legacy)) {
          report.failed += 1;
          continue;
        }
        const result = await UserModel.updateOne(
          {
            _id: doc._id,
            'security.totp.secret': { $type: 'string' },
            'security.totp.secretRef.keyId': ref.keyId,
            'security.totp.secretRef.ref.wrappedKey': wrappedKey,
          },
          { $set: { 'security.totp.secretRef': next } },
          { timestamps: false },
        ).exec();
        if (result.modifiedCount === 1) report.resealed += 1;
        else report.raced += 1;
      } catch {
        report.failed += 1;
      }
    }
    const last = batch.at(-1);
    if (batch.length < batchSize || last === undefined) break;
    after = last._id;
  }
  return report;
};
