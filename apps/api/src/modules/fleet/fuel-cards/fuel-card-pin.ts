// A fuel card's PIN at rest (DB-6) — the `totp-secret.ts` twin for the one secret a card carries.
//
// The PIN is sealed by the platform secret store under a context that names the card
// (`fleet_fuel_cards:<id>:password`, the AAD rule of platform/crypto): a ref copied onto another
// card fails to open instead of showing somebody the wrong PIN. This release never stores a PIN in
// the clear: every write seals it and sets the legacy `password` to null, and the api's boot seals
// what is still there and clears it. There is no second copy, so a ref that will not open is a
// SERVER error — never "this card has no PIN", which somebody would answer by typing one.
//
// THE LEGACY STRING STILL WINS WHEN THERE IS ONE. This release writes none, so a string is either
// not sealed yet or was typed on an earlier release after a rollback, and either way it is the
// newest. That earlier release sees every sealed card as a card with no PIN, demands one on ANY
// edit and stores what is typed in the clear: when this release boots again and the typed PIN is
// not the sealed one, the typed one becomes the card's PIN and the sealed one is KEPT, sealed.
//
// A PIN THAT IS REPLACED IS KEPT (owner: «احمي الـ PIN القديم»), at the end of `passwordKeptRefs`,
// whichever release it was typed on. This release cannot tell a PIN somebody meant from one a screen
// demanded: a card list or an edit dialog loaded from the earlier release still shows «no PIN», and
// can be saved here, during the deploy's overlap or after a rollback and a return. A list, not one
// slot: whichever PIN is the right one can be the one the next rollback replaces.
//
// Logs carry the card id, the key id, counts and an error's name — never a PIN, a ref or a card
// number.
import { type Types } from 'mongoose';
import { type SecretRef } from '@ecms/contracts';
import { logger } from '../../../infrastructure/logging/logger';
import { getSecretStore } from '../../../platform/secrets';
import { sameSecret } from '../../../platform/users/totp-secret';
import { BusinessRuleError, InternalError } from '../../../shared/errors';
import { FleetFuelCardModel, sealedPinFilter } from './fuel-card.model';

/** What a card holds of its PIN at rest, as a lean read returns it. */
export interface PinAtRest {
  _id: Types.ObjectId | string;
  password?: string | null | undefined;
  passwordRef?: SecretRef | null | undefined;
  passwordKeptRefs?: readonly SecretRef[] | null | undefined;
}

/** The three PIN fields as a write of this release leaves them: nothing in the clear. */
export interface SealedPinFields {
  password: null;
  passwordRef: SecretRef | null;
  passwordKeptRefs: SecretRef[];
}

/** A card's PIN and the ones it keeps, oldest first, opened — in memory only, for the number repair. */
export interface OpenedPins {
  pin: string | null;
  kept: string[];
}

/**
 * The AAD context a card's PIN is sealed under — names the record and the field. The kept PINs stay
 * under this SAME context: each was this card's PIN, and moving its ref as it is means that one that
 * will not open today is kept too.
 */
export const pinContext = (cardId: string): string => `fleet_fuel_cards:${cardId}:password`;

const errorName = (error: unknown): string => (error instanceof Error ? error.name : 'Error');

/** A legacy PIN in the clear, when there is one (an empty string is none). */
const legacyPinOf = (doc: Pick<PinAtRest, 'password'>): string | null =>
  typeof doc.password === 'string' && doc.password !== '' ? doc.password : null;

/** Seal a card's PIN. Refuses, rather than storing it in the clear, with no usable key. */
export const sealPin = async (cardId: string, pin: string): Promise<SecretRef> => {
  const store = getSecretStore();
  if (!store.available()) {
    throw new BusinessRuleError(
      'the card PIN cannot be stored: the secret store has no usable key on this deployment',
    );
  }
  return store.seal(pin, pinContext(cardId));
};

/**
 * Whether the card holds a PIN in either form — presence only, nothing is opened. A kept PIN alone
 * is not one: it is what the card had before.
 */
export const hasPin = (doc: Pick<PinAtRest, 'password' | 'passwordRef'>): boolean =>
  legacyPinOf(doc) !== null || (doc.passwordRef ?? null) !== null;

/** Open one of a card's refs; one that will not open is logged and answered INTERNAL. */
const openRef = async (cardId: string, ref: SecretRef): Promise<string> => {
  try {
    return await getSecretStore().open(ref, pinContext(cardId));
  } catch (error) {
    logger.error(
      { cardId, provider: ref.provider, keyId: ref.keyId, err: errorName(error) },
      'fleet: a fuel card’s sealed PIN did not open',
    );
    throw new InternalError();
  }
};

/** The same, where a ref that will not open is an answer (`null`) and not a failure. */
const openRefOrNull = async (cardId: string, ref: SecretRef): Promise<string | null> => {
  try {
    return await getSecretStore().open(ref, pinContext(cardId));
  } catch {
    return null;
  }
};

/**
 * The card's PIN, or null when it has none. A legacy string wins (see the header); otherwise the
 * ref is opened, and one that will not open throws: it must never read as "no PIN".
 */
export const openPin = async (doc: PinAtRest): Promise<string | null> => {
  const legacy = legacyPinOf(doc);
  if (legacy !== null) return legacy;
  const ref = doc.passwordRef ?? null;
  return ref === null ? null : openRef(String(doc._id), ref);
};

/**
 * Seal a PIN held in the clear for a write that also removes it, its only other copy: the new ref is
 * opened again in memory and compared before anybody writes it.
 */
const sealOnlyCopy = async (cardId: string, pin: string): Promise<SecretRef> => {
  const ref = await sealPin(cardId, pin);
  if (!sameSecret(await openRef(cardId, ref), pin)) throw new InternalError();
  return ref;
};

/** A PIN a card holds beside its own; `pin` is null when its ref does not open. */
interface EarlierPin {
  pin: string | null;
  ref: SecretRef;
}

/**
 * What a card keeps once `pin` is its PIN, oldest first: the ones it keeps already, the sealed one
 * and one still in the clear (sealed here). Each PIN once, at its latest place, and `pin` itself
 * nowhere among them, so the list grows by one small ref for each different PIN a card has had. A
 * ref that does not open cannot be compared; it stays in its place.
 */
const earlierPins = async (doc: PinAtRest, pin: string | null): Promise<EarlierPin[]> => {
  const cardId = String(doc._id);
  const same = (a: string | null, b: string | null): boolean =>
    a !== null && b !== null && sameSecret(a, b);
  const held: EarlierPin[] = [];
  const ref = doc.passwordRef ?? null;
  for (const one of [...(doc.passwordKeptRefs ?? []), ...(ref === null ? [] : [ref])]) {
    held.push({ pin: await openRefOrNull(cardId, one), ref: one });
  }
  const legacy = legacyPinOf(doc);
  if (legacy !== null && !same(legacy, pin)) {
    held.push({ pin: legacy, ref: await sealOnlyCopy(cardId, legacy) });
  }
  return held.filter(
    (one, index) =>
      !same(one.pin, pin) && !held.slice(index + 1).some((later) => same(later.pin, one.pin)),
  );
};

/**
 * All of a card's PINs, for moving them with its number (`number-repair.service.ts`). A card the
 * boot has not sealed since a rollback — a typed string beside a ref of another PIN — gives that
 * other PIN as a kept one, as the boot would. A ref that will not open throws: what cannot be opened
 * here cannot be sealed for another card.
 */
export const openPins = async (doc: PinAtRest): Promise<OpenedPins> => {
  const pin = await openPin(doc);
  const kept: string[] = [];
  for (const earlier of await earlierPins(doc, pin)) {
    kept.push(earlier.pin ?? (await openRef(String(doc._id), earlier.ref)));
  }
  return { pin, kept };
};

/** All of them sealed again for the card that receives them: a copied ref would not open there. */
export const sealPins = async (cardId: string, pins: OpenedPins): Promise<SealedPinFields> => ({
  password: null,
  passwordRef: pins.pin === null ? null : await sealPin(cardId, pins.pin),
  passwordKeptRefs: await Promise.all(pins.kept.map((kept) => sealPin(cardId, kept))),
});

/**
 * The write that moves a PIN held in the clear into its sealed form.
 * - `sealed`: there was no ref.
 * - `cleared`: the ref already opens to this PIN, so only the string goes.
 * - `kept`: the ref opens to ANOTHER PIN, or does not open — the string was typed on an earlier
 *   release. It is sealed as the card's PIN, and the ref joins the kept ones as it is.
 */
const sealHeldPin = async (
  doc: PinAtRest,
  pin: string,
): Promise<{ outcome: 'sealed' | 'cleared' | 'kept'; set: Partial<SealedPinFields> }> => {
  const cardId = String(doc._id);
  const ref = doc.passwordRef ?? null;
  if (ref !== null) {
    const opened = await openRefOrNull(cardId, ref);
    if (opened !== null && sameSecret(opened, pin)) {
      return { outcome: 'cleared', set: { password: null } };
    }
  }
  const next = await sealOnlyCopy(cardId, pin);
  if (ref === null) return { outcome: 'sealed', set: { password: null, passwordRef: next } };
  return {
    outcome: 'kept',
    set: {
      password: null,
      passwordRef: next,
      passwordKeptRefs: (await earlierPins(doc, pin)).map((earlier) => earlier.ref),
    },
  };
};

/**
 * What a PIN typed on the card's screen writes, compared in memory with the one the card holds: the
 * dialog sends a revealed PIN back unchanged, and that is no change of PIN.
 * - The same PIN: nothing — unless it is still held in the clear, which this seals.
 * - Another PIN: a new ref, and the one it replaces is kept (the header says why one typed on this
 *   release is not taken as proof that the one before it was wrong).
 * - A ref that will not open, the card's or a kept one: typing a PIN is the repair, so it goes, with
 *   a warning and not a refusal.
 */
export const typedPin = async (
  doc: PinAtRest,
  pin: string,
): Promise<{ changed: boolean; set: Partial<SealedPinFields> }> => {
  const cardId = String(doc._id);
  const legacy = legacyPinOf(doc);
  const ref = doc.passwordRef ?? null;
  const held = legacy ?? (ref === null ? null : await openRefOrNull(cardId, ref));
  if (held !== null && sameSecret(held, pin)) {
    return { changed: false, set: legacy === null ? {} : (await sealHeldPin(doc, pin)).set };
  }
  const passwordRef = await sealPin(cardId, pin);
  const passwordKeptRefs: SecretRef[] = [];
  for (const earlier of await earlierPins(doc, pin)) {
    if (earlier.pin !== null) {
      passwordKeptRefs.push(earlier.ref);
      continue;
    }
    logger.warn(
      { cardId, provider: earlier.ref.provider, keyId: earlier.ref.keyId },
      'fleet: a fuel card’s sealed PIN did not open; the PIN typed replaces it',
    );
  }
  return { changed: true, set: { password: null, passwordRef, passwordKeptRefs } };
};

export interface FuelCardPinSealingReport {
  /** Cards read with a string in the legacy field. */
  scanned: number;
  /** A PIN in the clear and no ref: sealed, the string cleared. */
  sealed: number;
  /** A PIN in the clear beside a ref that opens to the same one: the string cleared. */
  cleared: number;
  /** An empty string: cleared. */
  emptied: number;
  /** A PIN in the clear that is not the sealed one: sealed as the card's, the old one kept. */
  kept: number;
  /** Changed between the read and the write (edited, or sealed by another process). */
  raced: number;
  failed: number;
}

/**
 * Seal every PIN still held in the clear, and clear it. The api runs it at every boot, not only the
 * first: a release rolled back to writes such cards again. Deleted cards included.
 *
 * The write is a compare-and-set on `__v` AS READ and on a string still being there. `__v` is what
 * an older replica still serving during the deploy moves on every edit, so a PIN typed in between is
 * never overwritten by a seal of the one before it; the next boot seals it. It is NOT incremented,
 * and `updatedAt` does not move: nothing about the card changed, and a dialog a clerk has open must
 * not turn stale because of this. THE PIN NEVER APPEARS IN A FILTER: the database's slow-query log
 * and profiler record filter values.
 *
 * A card that fails is counted, never thrown. Counts only are logged, and only when there was work;
 * the ids of the cards whose PIN was replaced on an earlier release are named in a warning, for a
 * person to look at. Both lines are written even when a read fails half way: a card already moved
 * holds no string any more, so no later boot would name it.
 */
export const sealLegacyFuelCardPins = async (
  batchSize = 200,
): Promise<FuelCardPinSealingReport> => {
  const report: FuelCardPinSealingReport = {
    scanned: 0,
    sealed: 0,
    cleared: 0,
    emptied: 0,
    kept: 0,
    raced: 0,
    failed: 0,
  };
  const store = getSecretStore();
  // Production does not boot without a usable key (`secretStoreBootProblem`); elsewhere the string
  // stays the card's PIN, and the next boot with a key seals it.
  if (!store.available()) return report;
  type Row = PinAtRest & { _id: Types.ObjectId; __v: number };
  const keptCardIds: string[] = [];
  let after: Types.ObjectId | null = null;
  try {
    for (;;) {
      const batch: Row[] = await FleetFuelCardModel.find(
        { password: { $type: 'string' }, ...(after === null ? {} : { _id: { $gt: after } }) },
        { password: 1, passwordRef: 1, passwordKeptRefs: 1, __v: 1 },
      )
        .sort({ _id: 1 })
        .limit(batchSize)
        .lean<Row[]>()
        .exec();
      for (const doc of batch) {
        report.scanned += 1;
        try {
          const pin = legacyPinOf(doc);
          const { outcome, set } =
            pin === null
              ? { outcome: 'emptied' as const, set: { password: null } }
              : await sealHeldPin(doc, pin);
          const result = await FleetFuelCardModel.updateOne(
            { _id: doc._id, __v: doc.__v, password: { $type: 'string' } },
            { $set: set },
            { timestamps: false },
          ).exec();
          if (result.modifiedCount !== 1) {
            report.raced += 1;
            continue;
          }
          report[outcome] += 1;
          if (outcome === 'kept') keptCardIds.push(String(doc._id));
        } catch {
          report.failed += 1;
        }
      }
      const last = batch.at(-1);
      if (batch.length < batchSize || last === undefined) break;
      after = last._id;
    }
  } finally {
    if (report.scanned > 0) {
      logger.info(
        { ...report, keyId: store.status().currentKeyId },
        'fleet: fuel-card PINs held in the clear, sealed',
      );
    }
    if (keptCardIds.length > 0) {
      logger.warn(
        { cardIds: keptCardIds },
        'fleet: these fuel cards hold a PIN typed on an earlier release; the PIN each had before is kept, sealed',
      );
    }
  }
  return report;
};

/**
 * At the api's boot, NOT awaited: until a card is sealed its string is still read, so nothing has to
 * wait for this. Cannot reject; an error is logged by its name.
 */
export const startFuelCardPinSealing = (): void => {
  void sealLegacyFuelCardPins().catch((error: unknown) => {
    logger.error(
      { err: errorName(error) },
      'fleet: sealing the fuel-card PINs stopped; the next boot carries on',
    );
  });
};

/** The places on a card that can hold a ref. */
type PinRefPath = 'passwordRef' | `passwordKeptRefs.${number}`;

/**
 * The condition that `path` still holds the ref AS READ: its key id and its wrapped data key, which
 * every seal and every re-wrap changes. Only a filter names them; nothing is read from the ref.
 */
export const refAsRead = (path: PinRefPath, ref: SecretRef | null): Record<string, unknown> =>
  ref === null
    ? { [path]: null }
    : {
        [`${path}.keyId`]: ref.keyId ?? null,
        [`${path}.ref.wrappedKey`]:
          (ref.ref as { wrappedKey?: unknown } | null | undefined)?.wrappedKey ?? null,
      };

/** The same for all the kept ones: as many as were read, each in its place. */
export const keptRefsAsRead = (refs: readonly SecretRef[]): Record<string, unknown> =>
  refs.reduce<Record<string, unknown>>(
    (filter, ref, index) => ({ ...filter, ...refAsRead(`passwordKeptRefs.${index}`, ref) }),
    { passwordKeptRefs: { $size: refs.length } },
  );

/** The sweep's two reads: the PINs through `ix_sealed_pin_key`, the few kept ones by a scan. */
const SEALED_REFS: readonly {
  field: 'passwordRef' | 'passwordKeptRefs';
  staleOn: (currentKeyId: string) => Record<string, unknown>;
  refsOf: (doc: PinAtRest) => { path: PinRefPath; ref: SecretRef | null }[];
}[] = [
  {
    field: 'passwordRef',
    staleOn: (keyId) => ({ ...sealedPinFilter(), 'passwordRef.keyId': { $ne: keyId } }),
    refsOf: (doc) => [{ path: 'passwordRef', ref: doc.passwordRef ?? null }],
  },
  {
    field: 'passwordKeptRefs',
    staleOn: (keyId) => ({ passwordKeptRefs: { $elemMatch: { keyId: { $ne: keyId } } } }),
    refsOf: (doc) =>
      (doc.passwordKeptRefs ?? []).map((ref, index) => ({
        path: `passwordKeptRefs.${index}` as const,
        ref,
      })),
  },
];

/**
 * DEC-33 — move every sealed PIN not on the current key onto it, a card's kept PINs too: the
 * `rotateTotpSecretKeys` mirror, the DATA KEY only, no PIN at any point. Deleted cards are
 * re-wrapped with the rest, so the old key can leave the ring once every sweep reports nothing left
 * on it.
 *
 * ONE RUN COVERS EVERY STALE REF: it pages by `_id`, so a card that keeps failing never stands in
 * front of the rest. The write is a compare-and-set on the ref as read; a PIN typed meanwhile wins.
 * `__v` and `updatedAt` stay: the PIN is the same. A ref on a key already gone, or one that changed
 * under the sweep, is a count — never a throw. One line a night, zeros included.
 */
export const rotateFuelCardPinKeys = async (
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
        'fleet: fuel-card PIN key rotation pass skipped — the secret store has no usable key',
      );
    }
    return { rotated: 0, failed: 0 };
  }
  let rotated = 0;
  let failed = 0;
  for (const { field, staleOn, refsOf } of SEALED_REFS) {
    let after: Types.ObjectId | null = null;
    for (;;) {
      type Row = PinAtRest & { _id: Types.ObjectId };
      const stale: Row[] = await FleetFuelCardModel.find(
        { ...staleOn(status.currentKeyId), ...(after === null ? {} : { _id: { $gt: after } }) },
        { [field]: 1 },
      )
        .sort({ _id: 1 })
        .limit(batchSize)
        .lean<Row[]>()
        .exec();
      for (const { _id, path, ref } of stale.flatMap((doc) =>
        refsOf(doc).map((held) => ({ _id: doc._id, ...held })),
      )) {
        // A card's other kept PINs may be on the current key already.
        if (ref?.keyId === status.currentKeyId) continue;
        if (ref === null) {
          failed += 1;
          continue;
        }
        try {
          const next = await store.rewrap(ref);
          const result = await FleetFuelCardModel.updateOne(
            { _id, ...refAsRead(path, ref) },
            { $set: { [path]: next } },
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
  }
  logger.info(
    { provider: status.provider, currentKeyId: status.currentKeyId, rotated, failed },
    'fleet: fuel-card PIN key rotation pass',
  );
  return { rotated, failed };
};
