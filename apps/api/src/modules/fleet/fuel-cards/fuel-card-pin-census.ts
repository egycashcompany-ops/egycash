// The fuel-card PINs at rest, counted, and the one thing only an operator does with them: bringing
// back a PIN that was kept (DB-6). Read by `secrets-at-rest.cli.ts`; the api never calls this file.
//
// COUNTS, KEY IDS AND CARD IDS — NEVER A VALUE. Every PIN is opened in memory, compared and dropped;
// nothing here returns, logs or throws a PIN, a ref or a card number.
//
// THE COUNT READS THE RAW COLLECTION, not the model, for the reason `totp-secret-census.ts` gives:
// once the schema no longer declares `password`, a count through the model would report no PIN in
// the clear whatever the database holds.
import { type Types } from 'mongoose';
import { type SecretRef } from '@ecms/contracts';
import { getSecretStore } from '../../../platform/secrets';
import { sameSecret } from '../../../platform/users/totp-secret';
import { isRefShaped, keyIdOf, nonEmptyString } from '../../../platform/users/totp-secret-census';
import { FleetFuelCardModel } from './fuel-card.model';
import { keptRefsAsRead, pinContext, refAsRead, type PinAtRest } from './fuel-card-pin';

/** What the count reads of a card, as MongoDB holds it: no schema, no defaults, no casts. */
type RawPinRow = {
  _id: Types.ObjectId;
  password?: unknown;
  passwordRef?: unknown;
  passwordKeptRefs?: unknown;
};

/** The fuel-card PINs at rest, in numbers. Deleted cards are counted with the rest. */
export interface FuelCardPinCensus {
  /** Every card. */
  scanned: number;
  /** Cards with a PIN, in the clear or sealed. A kept PIN alone is not one. */
  withPin: number;
  /** A PIN in the clear and no ref — what the api's boot seals and clears. */
  plaintextOnly: number;
  /** A ref and nothing in the clear — what every write of this release leaves. */
  sealedOnly: number;
  /** Both — a card an earlier release edited after a rollback, until the next boot. */
  both: number;
  /** Both, and the ref opens to another PIN than the one in the clear. */
  bothMismatch: number;
  /** Cards that keep a PIN they had before, whichever release replaced it. */
  kept: number;
  /** Cards with a ref that does not open with this process's key ring, a kept one included. */
  unopenable: number;
  /** Refs per key id, kept ones included: what the nightly re-wrap still has to move. */
  byKeyId: Record<string, number>;
}

/** The cards behind the two counts that need a person — ObjectIds only. */
export interface FuelCardPinCensusIds {
  unopenable: string[];
  kept: string[];
}

/**
 * Count the fuel-card PINs at rest. Opens every ref in memory, under the card's own context, and
 * compares it with the PIN in the clear beside it in constant time. Reads only; writes nothing.
 *
 * A ref is "unopenable" on THIS process's key ring: run from a shell whose ring differs from the
 * api's, the figure says so.
 */
export const censusFuelCardPins = async (): Promise<{
  counts: FuelCardPinCensus;
  ids: FuelCardPinCensusIds;
}> => {
  const store = getSecretStore();
  const counts: FuelCardPinCensus = {
    scanned: 0,
    withPin: 0,
    plaintextOnly: 0,
    sealedOnly: 0,
    both: 0,
    bothMismatch: 0,
    kept: 0,
    unopenable: 0,
    byKeyId: {},
  };
  const ids: FuelCardPinCensusIds = { unopenable: [], kept: [] };
  const openOrNull = async (cardId: string, ref: unknown): Promise<string | null> => {
    if (!isRefShaped(ref)) return null;
    const keyId = keyIdOf(ref);
    counts.byKeyId[keyId] = (counts.byKeyId[keyId] ?? 0) + 1;
    try {
      return await store.open(ref, pinContext(cardId));
    } catch {
      return null;
    }
  };
  const cursor = FleetFuelCardModel.collection
    .find<RawPinRow>(
      {},
      { projection: { _id: 1, password: 1, passwordRef: 1, passwordKeptRefs: 1 } },
    )
    .sort({ _id: 1 });
  for await (const row of cursor) {
    counts.scanned += 1;
    const cardId = String(row._id);
    const legacy = nonEmptyString(row.password);
    const ref = row.passwordRef ?? null;
    const keptRefs: unknown[] = Array.isArray(row.passwordKeptRefs) ? row.passwordKeptRefs : [];
    if (legacy !== null || ref !== null) counts.withPin += 1;
    if (legacy !== null && ref === null) counts.plaintextOnly += 1;
    if (legacy === null && ref !== null) counts.sealedOnly += 1;
    if (legacy !== null && ref !== null) counts.both += 1;
    let unopenable = false;
    if (ref !== null) {
      const opened = await openOrNull(cardId, ref);
      if (opened === null) unopenable = true;
      else if (legacy !== null && !sameSecret(opened, legacy)) counts.bothMismatch += 1;
    }
    if (keptRefs.length > 0) {
      counts.kept += 1;
      ids.kept.push(cardId);
    }
    for (const keptRef of keptRefs) {
      if ((await openOrNull(cardId, keptRef)) === null) unopenable = true;
    }
    if (unopenable) {
      counts.unopenable += 1;
      ids.unopenable.push(cardId);
    }
  }
  return { counts, ids };
};

/**
 * What `--restore-kept-pin` did:
 * - `swapped`: the last PIN it had before is the card's, and the one it had is kept;
 * - `notFound`: no card has that id;
 * - `noKeptPin`: the card keeps no earlier PIN;
 * - `heldInTheClear`: the legacy field still holds a string, which would win over any ref — the
 *   api's boot (or `--write`) seals it first;
 * - `keptUnopenable`: no kept PIN opens on this key ring, so one would hide the card's PIN;
 * - `raced`: the card changed between the read and the write; nothing was written.
 */
export type RestoreKeptPinOutcome =
  'swapped' | 'notFound' | 'noKeptPin' | 'heldInTheClear' | 'keptUnopenable' | 'raced';

/**
 * SWAP a card's PIN and the last one it had before. With one kept PIN, a second run undoes the
 * first. With more, each run brings back the one before — the PIN it replaces goes to the far end —
 * so going on reaches every one of them and comes round to the start; none is dropped on the way.
 * The refs are sealed under the card's one context, so they change places as they are and no PIN is
 * sealed again; the one brought back is opened first, in memory, to show that it can be. A kept one
 * that does not open is passed over and stays.
 *
 * The write is a compare-and-set on every ref as read. It DOES move `__v` and `updatedAt`, unlike
 * the boot's sealing and the nightly re-wrap: the card's PIN changes, and an edit dialog open since
 * before it must be refused rather than send the PIN it had revealed back over this one.
 */
export const restoreKeptFuelCardPin = async (cardId: string): Promise<RestoreKeptPinOutcome> => {
  const card = await FleetFuelCardModel.findOne(
    { _id: cardId },
    { password: 1, passwordRef: 1, passwordKeptRefs: 1 },
  )
    .lean<PinAtRest>()
    .exec();
  if (card === null) return 'notFound';
  const keptRefs = card.passwordKeptRefs ?? [];
  const ref: SecretRef | null = card.passwordRef ?? null;
  if (keptRefs.length === 0) return 'noKeptPin';
  if (typeof card.password === 'string') return 'heldInTheClear';
  let back: SecretRef | null = null;
  for (const keptRef of [...keptRefs].reverse()) {
    try {
      await getSecretStore().open(keptRef, pinContext(cardId));
      back = keptRef;
      break;
    } catch {
      // Passed over: the one before it may open.
    }
  }
  if (back === null) return 'keptUnopenable';
  const result = await FleetFuelCardModel.updateOne(
    {
      _id: card._id,
      password: null,
      ...refAsRead('passwordRef', ref),
      ...keptRefsAsRead(keptRefs),
    },
    {
      $set: {
        passwordRef: back,
        passwordKeptRefs: [
          ...(ref === null ? [] : [ref]),
          ...keptRefs.filter((keptRef) => keptRef !== back),
        ],
      },
      $inc: { __v: 1 },
    },
  ).exec();
  return result.modifiedCount === 1 ? 'swapped' : 'raced';
};
