// A fuel card's PIN at rest (DB-6): the context, the refusal to store without a key, what counts as
// a PIN, the reader's order and its failure, what a typed PIN writes, the boot's sealing row by row,
// the nightly re-wrap, and where the two run. The same against MongoDB, over HTTP and through a
// rollback: `tests/integration/fleet-fuel-card-pin-sealed.spec.ts`.
//
// Real: the platform crypto store, on a key ring of the test's own (synthetic keys, synthetic PINs).
// Stubbed: the cards collection, so what the sealing and the sweep ask of it — the filters, the
// compare-and-set, `timestamps: false` — is what is checked. Logs are silent under test, so what
// they would carry is read from a spy.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Types } from 'mongoose';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ErrorCodes, type SecretRef } from '@ecms/contracts';
import type * as FuelCardModelModule from './fuel-card.model';

const model = vi.hoisted(() => ({ find: vi.fn(), updateOne: vi.fn() }));

vi.mock('./fuel-card.model', async (importOriginal) => ({
  ...(await importOriginal<typeof FuelCardModelModule>()),
  FleetFuelCardModel: model,
}));

const { env } = await import('../../../infrastructure/config/env');
const { logger } = await import('../../../infrastructure/logging/logger');
const { cryptoService } = await import('../../../platform/crypto');
const { platformCryptoStore, resetSecretStore, setSecretStore } =
  await import('../../../platform/secrets');
const { sealedPinFilter } = await import('./fuel-card.model');
const {
  hasPin,
  openPin,
  openPins,
  pinContext,
  rotateFuelCardPinKeys,
  sealLegacyFuelCardPins,
  sealPin,
  sealPins,
  startFuelCardPinSealing,
  typedPin,
} = await import('./fuel-card-pin');
type PinAtRest = Parameters<typeof openPins>[0];

const settings = env as unknown as {
  PLATFORM_ENCRYPTION_KEYS: string;
  PLATFORM_ENCRYPTION_ACTIVE_KEY: string;
};
const original = {
  keys: settings.PLATFORM_ENCRYPTION_KEYS,
  active: settings.PLATFORM_ENCRYPTION_ACTIVE_KEY,
};
const KEY_A = Buffer.alloc(32, 7).toString('base64');
const KEY_B = Buffer.alloc(32, 9).toString('base64');

const useKeys = (keys: string, active: string): void => {
  settings.PLATFORM_ENCRYPTION_KEYS = keys;
  settings.PLATFORM_ENCRYPTION_ACTIVE_KEY = active;
  cryptoService.resetKeyRing();
};

/** Distinctive and never four digits, so one anywhere it must not be is unambiguous. */
const PIN = 'P-000001x';
const OTHER = 'P-000002x';
const THIRD = 'P-000003x';

/** A Mongoose query as the code under test chains it. */
const chain = <T>(result: T) => {
  const query = {
    sort: vi.fn(() => query),
    limit: vi.fn(() => query),
    lean: vi.fn(() => query),
    exec: vi.fn(async () => result),
  };
  return query;
};

type Row = PinAtRest & { _id: Types.ObjectId; __v: number };
const card = (fields: Omit<PinAtRest, '_id'> = {}, __v = 4): Row => ({
  _id: new Types.ObjectId(),
  __v,
  ...fields,
});

const opens = (ref: SecretRef | null | undefined, id: Types.ObjectId): Promise<string> =>
  platformCryptoStore.open(ref as SecretRef, pinContext(String(id)));

/** One ref per PIN, sealed for the card. */
const sealed = (doc: Row, ...pins: string[]): Promise<SecretRef[]> =>
  Promise.all(pins.map((pin) => sealPin(String(doc._id), pin)));
const openAll = (refs: readonly SecretRef[] | undefined, id: Types.ObjectId): Promise<string[]> =>
  Promise.all((refs ?? []).map((ref) => opens(ref, id)));

/** Everything the logger spies saw, as one string — to show no PIN and no ref reached it. */
const logged = (): string => JSON.stringify([warn, error, info].flatMap((spy) => spy.mock.calls));

const codeOf = async (promise: Promise<unknown>): Promise<string> => {
  try {
    await promise;
  } catch (failure) {
    return (failure as { code: string }).code;
  }
  throw new Error('expected a refusal');
};

let warn: ReturnType<typeof vi.spyOn>;
let error: ReturnType<typeof vi.spyOn>;
let info: ReturnType<typeof vi.spyOn>;

beforeAll(() => setSecretStore(platformCryptoStore));
afterAll(() => {
  resetSecretStore();
  useKeys(original.keys, original.active);
});

beforeEach(() => {
  vi.clearAllMocks();
  useKeys(`a:${KEY_A}`, 'a');
  warn = vi.spyOn(logger, 'warn');
  error = vi.spyOn(logger, 'error');
  info = vi.spyOn(logger, 'info');
});
afterEach(() => {
  // Whatever a test logged, it named no PIN and quoted no ref.
  const seen = logged();
  for (const pin of [PIN, OTHER, THIRD]) expect(seen).not.toContain(pin);
  expect(seen).not.toMatch(/ciphertext|wrappedKey/u);
  vi.resetAllMocks().restoreAllMocks();
});

describe('sealing one PIN', () => {
  it('seals under the card’s own context, on the active key', async () => {
    const id = new Types.ObjectId();
    expect(pinContext('66a1b2c3d4e5f60718293a4b')).toBe(
      'fleet_fuel_cards:66a1b2c3d4e5f60718293a4b:password',
    );
    const ref = await sealPin(String(id), PIN);
    expect(ref).toMatchObject({ provider: 'platformCrypto', keyId: 'a' });
    expect(JSON.stringify(ref)).not.toContain(PIN);
    expect(await opens(ref, id)).toBe(PIN);
  });

  it('refuses rather than storing in the clear when the store has no usable key', async () => {
    useKeys(`a:${KEY_A}`, 'missing');
    const seal = vi.spyOn(platformCryptoStore, 'seal');
    const id = String(new Types.ObjectId());
    expect(await codeOf(sealPin(id, PIN))).toBe(ErrorCodes.BUSINESS_RULE_VIOLATION);
    for (const pins of [
      { pin: PIN, kept: [] },
      { pin: null, kept: [OTHER] },
    ]) {
      expect(await codeOf(sealPins(id, pins))).toBe(ErrorCodes.BUSINESS_RULE_VIOLATION);
    }
    expect(await codeOf(typedPin(card(), PIN))).toBe(ErrorCodes.BUSINESS_RULE_VIOLATION);
    expect(seal).not.toHaveBeenCalled();
  });
});

describe('hasPin — presence in either form, nothing opened', () => {
  it('counts a string or a ref, and neither an empty one, nor a kept PIN alone', async () => {
    const open = vi.spyOn(platformCryptoStore, 'open');
    const ref = await sealPin(String(new Types.ObjectId()), PIN);
    expect(hasPin({ password: PIN })).toBe(true);
    expect(hasPin({ passwordRef: ref })).toBe(true);
    expect(hasPin({ password: null, passwordRef: ref })).toBe(true);
    expect(hasPin({ password: '', passwordRef: null })).toBe(false);
    expect(hasPin({ password: null, passwordRef: null })).toBe(false);
    expect(hasPin(card())).toBe(false);
    expect(hasPin(card({ password: null, passwordRef: null, passwordKeptRefs: [ref] }))).toBe(
      false,
    );
    expect(open).not.toHaveBeenCalled();
  });
});

describe('openPin — the reader', () => {
  it('returns a string in the clear without opening the ref beside it', async () => {
    const doc = card({ password: PIN });
    doc.passwordRef = await sealPin(String(doc._id), OTHER);
    const open = vi.spyOn(platformCryptoStore, 'open');
    expect(await openPin(doc)).toBe(PIN);
    expect(open).not.toHaveBeenCalled();
  });

  it('opens the ref otherwise — an empty string is no PIN — and null is a card with no copy', async () => {
    const doc = card({ password: '' });
    doc.passwordRef = await sealPin(String(doc._id), PIN);
    expect(await openPin(doc)).toBe(PIN);
    expect(await openPin({ ...doc, password: null })).toBe(PIN);
    for (const none of [{}, { password: null, passwordRef: null }, { password: '' }]) {
      expect(await openPin(card(none))).toBeNull();
    }
    // A kept PIN is never read as the card's.
    expect(await openPin(card({ passwordKeptRefs: [doc.passwordRef] }))).toBeNull();
  });

  it('answers INTERNAL for a ref that will not open — another card’s, or a key gone from the ring', async () => {
    const moved = card({ passwordRef: await sealPin(String(new Types.ObjectId()), PIN) });
    expect(await codeOf(openPin(moved))).toBe(ErrorCodes.INTERNAL);
    expect(error.mock.calls[0]?.[0]).toEqual({
      cardId: String(moved._id),
      provider: 'platformCrypto',
      keyId: 'a',
      err: 'DecryptionError',
    });

    useKeys(`a:${KEY_A},b:${KEY_B}`, 'b');
    const dropped = card();
    dropped.passwordRef = await sealPin(String(dropped._id), PIN);
    useKeys(`a:${KEY_A}`, 'a');
    expect(await codeOf(openPin(dropped))).toBe(ErrorCodes.INTERNAL);
    expect(error.mock.calls[1]?.[0]).toMatchObject({ keyId: 'b', err: 'DecryptionError' });
  });
});

describe('openPins and sealPins — a PIN moving with its card number', () => {
  it('opens them all, and seals them all again under the receiving card, in their order', async () => {
    const donor = card({ password: null });
    donor.passwordRef = await sealPin(String(donor._id), PIN);
    donor.passwordKeptRefs = await sealed(donor, THIRD, OTHER);
    const pins = await openPins(donor);
    expect(pins).toEqual({ pin: PIN, kept: [THIRD, OTHER] });

    const receiver = new Types.ObjectId();
    const fields = await sealPins(String(receiver), pins);
    expect(fields.password).toBeNull();
    expect(await opens(fields.passwordRef, receiver)).toBe(PIN);
    expect(await openAll(fields.passwordKeptRefs, receiver)).toEqual([THIRD, OTHER]);
    expect(await sealPins(String(receiver), { pin: null, kept: [] })).toEqual({
      password: null,
      passwordRef: null,
      passwordKeptRefs: [],
    });
  });

  it('gives the sealed PIN beside a typed one as a kept one, as the boot would', async () => {
    const donor = card({ password: PIN });
    donor.passwordRef = await sealPin(String(donor._id), OTHER);
    expect(await openPins(donor)).toEqual({ pin: PIN, kept: [OTHER] });
    donor.passwordKeptRefs = await sealed(donor, THIRD);
    expect(await openPins(donor)).toEqual({ pin: PIN, kept: [THIRD, OTHER] });
    donor.passwordRef = await sealPin(String(donor._id), PIN);
    expect(await openPins(donor)).toEqual({ pin: PIN, kept: [THIRD] });
  });

  it('gives the kept ones of a card with no PIN of its own', async () => {
    const donor = card({ password: null, passwordRef: null });
    donor.passwordKeptRefs = await sealed(donor, OTHER);
    expect(await openPins(donor)).toEqual({ pin: null, kept: [OTHER] });
  });

  it('throws when any will not open: it could not be sealed for another card', async () => {
    const foreign = await sealPin(String(new Types.ObjectId()), PIN);
    for (const fields of [
      { passwordRef: foreign },
      { password: PIN, passwordRef: foreign },
      { password: PIN, passwordKeptRefs: [foreign] },
    ]) {
      expect(await codeOf(openPins(card(fields))), Object.keys(fields).join()).toBe(
        ErrorCodes.INTERNAL,
      );
    }
  });
});

describe('typedPin — what a PIN typed on the card’s screen writes', () => {
  it('writes nothing for the PIN the card already holds sealed', async () => {
    const doc = card({ password: null });
    doc.passwordRef = await sealPin(String(doc._id), PIN);
    doc.passwordKeptRefs = await sealed(doc, OTHER);
    expect(await typedPin(doc, PIN)).toEqual({ changed: false, set: {} });
  });

  it('seals the same PIN when it is still in the clear, keeping another one sealed beside it', async () => {
    const plain = card({ password: PIN });
    const first = await typedPin(plain, PIN);
    expect([first.changed, first.set.password, 'passwordKeptRefs' in first.set]).toEqual([
      false,
      null,
      false,
    ]);
    expect(await opens(first.set.passwordRef, plain._id)).toBe(PIN);

    const both = card({ password: PIN });
    both.passwordRef = await sealPin(String(both._id), OTHER);
    const second = await typedPin(both, PIN);
    expect(second.changed).toBe(false);
    expect(await opens(second.set.passwordRef, both._id)).toBe(PIN);
    expect(second.set.passwordKeptRefs).toEqual([both.passwordRef]);
  });

  it('keeps the PIN another one replaces, after the ones kept already: it may be the right one', async () => {
    const doc = card({ password: null });
    doc.passwordRef = await sealPin(String(doc._id), PIN);
    const first = await typedPin(doc, THIRD);
    expect([first.changed, first.set.password]).toEqual([true, null]);
    expect(await opens(first.set.passwordRef, doc._id)).toBe(THIRD);
    // The refs themselves, moved as they are.
    expect(first.set.passwordKeptRefs).toEqual([doc.passwordRef]);

    doc.passwordKeptRefs = await sealed(doc, OTHER);
    const second = await typedPin(doc, THIRD);
    expect(second.set.passwordKeptRefs).toEqual([...doc.passwordKeptRefs, doc.passwordRef]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('keeps one still in the clear too, sealed, after the sealed one beside it', async () => {
    const doc = card({ password: PIN });
    const plain = await typedPin(doc, THIRD);
    expect(plain.changed).toBe(true);
    expect(await openAll(plain.set.passwordKeptRefs, doc._id)).toEqual([PIN]);

    doc.passwordRef = await sealPin(String(doc._id), OTHER);
    const both = await typedPin(doc, THIRD);
    expect(both.set.password).toBeNull();
    expect(await openAll(both.set.passwordKeptRefs, doc._id)).toEqual([OTHER, PIN]);
  });

  it('refuses the edit when one in the clear does not open again once sealed: it is the only copy', async () => {
    vi.spyOn(platformCryptoStore, 'open').mockResolvedValueOnce(OTHER);
    expect(await codeOf(typedPin(card({ password: PIN }), THIRD))).toBe(ErrorCodes.INTERNAL);
  });

  it('keeps each PIN once, and never the one that is the card’s', async () => {
    // Kept: THIRD, OTHER. The card has PIN; OTHER is typed back, so it leaves the kept ones.
    const doc = card({ password: null });
    doc.passwordRef = await sealPin(String(doc._id), PIN);
    doc.passwordKeptRefs = await sealed(doc, THIRD, OTHER);
    const back = await typedPin(doc, OTHER);
    expect(await opens(back.set.passwordRef, doc._id)).toBe(OTHER);
    expect(await openAll(back.set.passwordKeptRefs, doc._id)).toEqual([THIRD, PIN]);

    // PIN is kept already, from an earlier time it was the card's: only its latest place stays.
    doc.passwordKeptRefs = await sealed(doc, PIN, OTHER);
    const again = await typedPin(doc, THIRD);
    expect(await openAll(again.set.passwordKeptRefs, doc._id)).toEqual([OTHER, PIN]);
  });

  it('takes any PIN over a ref that will not open, with a warning and no refusal', async () => {
    const foreign = await sealPin(String(new Types.ObjectId()), PIN);
    const doc = card({ passwordRef: foreign });
    const { changed, set } = await typedPin(doc, PIN);
    expect(changed).toBe(true);
    expect(await opens(set.passwordRef, doc._id)).toBe(PIN);
    expect(set.passwordKeptRefs).toEqual([]);
    const said = { cardId: String(doc._id), provider: 'platformCrypto', keyId: 'a' };
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toEqual(said);

    // A kept one that will not open goes the same way; the PINs that do open stay.
    const kept = card({ password: null });
    kept.passwordRef = await sealPin(String(kept._id), PIN);
    kept.passwordKeptRefs = [foreign, ...(await sealed(kept, OTHER))];
    const repaired = await typedPin(kept, THIRD);
    expect(await openAll(repaired.set.passwordKeptRefs, kept._id)).toEqual([OTHER, PIN]);
    expect(warn).toHaveBeenCalledTimes(2);
  });
});

describe('sealLegacyFuelCardPins — the boot’s sealing', () => {
  const NONE = { scanned: 0, sealed: 0, cleared: 0, emptied: 0, kept: 0, raced: 0, failed: 0 };
  type Set = Record<'password' | 'passwordRef', SecretRef | null> & {
    passwordKeptRefs: SecretRef[];
  };
  const writeOf = (index: number) => {
    const [filter, update, options] = model.updateOne.mock.calls[index] ?? [];
    return { filter, set: (update as { $set: Set }).$set, update, options };
  };

  it('handles each kind of card, with a compare-and-set on __v and no PIN in what it sends', async () => {
    const empty = card({ password: '' }, 1);
    const plain = card({ password: PIN }, 2);
    const same = card({ password: PIN }, 3);
    same.passwordRef = await sealPin(String(same._id), PIN);
    const other = card({ password: PIN }, 4);
    other.passwordRef = await sealPin(String(other._id), OTHER);
    // A second rollback: the PIN from before the first is kept already, and the one this replaces
    // joins it — after a restore, or where the one typed was right, that is the card's right PIN.
    const again = card({ password: PIN }, 5);
    again.passwordRef = await sealPin(String(again._id), OTHER);
    again.passwordKeptRefs = await sealed(again, THIRD);
    const foreign = card({ password: PIN }, 6);
    foreign.passwordRef = await sealPin(String(new Types.ObjectId()), OTHER);
    const rows = [empty, plain, same, other, again, foreign];
    model.find.mockReturnValueOnce(chain(rows));
    model.updateOne.mockReturnValue(chain({ modifiedCount: 1 }));

    const counts = { ...NONE, scanned: 6, emptied: 1, sealed: 1, cleared: 1, kept: 3 };
    expect(await sealLegacyFuelCardPins()).toEqual(counts);

    // Every string, deleted cards' too, an empty one included.
    expect(model.find.mock.calls[0]).toEqual([
      { password: { $type: 'string' } },
      { password: 1, passwordRef: 1, passwordKeptRefs: 1, __v: 1 },
    ]);
    for (const [index, row] of rows.entries()) {
      const { filter, update, options, set } = writeOf(index);
      expect(filter).toEqual({ _id: row._id, __v: row.__v, password: { $type: 'string' } });
      expect(options).toEqual({ timestamps: false });
      expect(Object.keys(update as object)).toEqual(['$set']);
      expect(set.password).toBeNull();
      expect(JSON.stringify([filter, update])).not.toContain(PIN);
    }
    expect(writeOf(0).set).toEqual({ password: null });
    expect(Object.keys(writeOf(1).set).sort()).toEqual(['password', 'passwordRef']);
    expect(await opens(writeOf(1).set.passwordRef, plain._id)).toBe(PIN);
    expect(writeOf(2).set).toEqual({ password: null });
    for (const [index, row, kept] of [
      [3, other, [other.passwordRef]],
      [4, again, [...again.passwordKeptRefs, again.passwordRef]],
      // One that does not open is kept all the same, as it is.
      [5, foreign, [foreign.passwordRef]],
    ] as const) {
      expect(await opens(writeOf(index).set.passwordRef, row._id)).toBe(PIN);
      expect(writeOf(index).set.passwordKeptRefs).toEqual(kept);
    }

    expect(info).toHaveBeenCalledTimes(1);
    expect(info.mock.calls[0]?.[0]).toEqual({ ...counts, keyId: 'a' });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toEqual({
      cardIds: [other, again, foreign].map((row) => String(row._id)),
    });
  });

  it('counts a card changed meanwhile as raced — not as kept — and one that fails, and goes on', async () => {
    const both = card({ password: PIN });
    both.passwordRef = await sealPin(String(both._id), OTHER);
    model.find.mockReturnValueOnce(chain([both, card({ password: PIN }), card({ password: PIN })]));
    model.updateOne
      .mockReturnValueOnce(chain({ modifiedCount: 0 }))
      .mockReturnValueOnce(chain({ modifiedCount: 1 }));
    const real = platformCryptoStore.seal.bind(platformCryptoStore);
    vi.spyOn(platformCryptoStore, 'seal')
      .mockImplementationOnce(real)
      .mockRejectedValueOnce(new Error('synthetic seal failure'));
    expect(await sealLegacyFuelCardPins()).toEqual({
      ...NONE,
      scanned: 3,
      raced: 1,
      failed: 1,
      sealed: 1,
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it('writes nothing when the new ref does not open to the PIN it sealed', async () => {
    model.find.mockReturnValueOnce(chain([card({ password: PIN })]));
    vi.spyOn(platformCryptoStore, 'open').mockResolvedValueOnce(OTHER);
    expect(await sealLegacyFuelCardPins()).toEqual({ ...NONE, scanned: 1, failed: 1 });
    expect(model.updateOne).not.toHaveBeenCalled();
  });

  it('pages by _id until a batch comes back short', async () => {
    const rows = [1, 2, 3].map(() => card({ password: PIN }));
    model.find
      .mockReturnValueOnce(chain(rows.slice(0, 2)))
      .mockReturnValueOnce(chain(rows.slice(2)));
    model.updateOne.mockReturnValue(chain({ modifiedCount: 1 }));
    expect(await sealLegacyFuelCardPins(2)).toEqual({ ...NONE, scanned: 3, sealed: 3 });
    expect(model.find).toHaveBeenCalledTimes(2);
    expect(model.find.mock.calls[1]?.[0]).toEqual({
      password: { $type: 'string' },
      _id: { $gt: rows[1]?._id },
    });
  });

  it('names the cards already moved when a later read fails: no later boot would', async () => {
    const other = card({ password: PIN });
    other.passwordRef = await sealPin(String(other._id), OTHER);
    model.find.mockReturnValueOnce(chain([other])).mockImplementationOnce(() => {
      throw new TypeError('synthetic read failure');
    });
    model.updateOne.mockReturnValue(chain({ modifiedCount: 1 }));
    await expect(sealLegacyFuelCardPins(1)).rejects.toThrow('synthetic read failure');
    expect(info.mock.calls[0]?.[0]).toEqual({ ...NONE, scanned: 1, kept: 1, keyId: 'a' });
    expect(warn.mock.calls[0]?.[0]).toEqual({ cardIds: [String(other._id)] });
  });

  it('logs nothing with nothing to seal, and reads nothing without a usable key', async () => {
    model.find.mockReturnValueOnce(chain([]));
    expect(await sealLegacyFuelCardPins()).toEqual(NONE);
    expect(info).not.toHaveBeenCalled();

    useKeys(`a:${KEY_A}`, 'missing');
    model.find.mockClear();
    expect(await sealLegacyFuelCardPins()).toEqual(NONE);
    expect(model.find).not.toHaveBeenCalled();
  });

  it('started at boot it cannot reject: an error is logged by its name only', async () => {
    model.find.mockImplementationOnce(() => {
      throw new TypeError(`synthetic failure naming ${PIN}`);
    });
    startFuelCardPinSealing();
    await vi.waitFor(() => expect(error).toHaveBeenCalledTimes(1));
    expect(error.mock.calls[0]?.[0]).toEqual({ err: 'TypeError' });
  });
});

describe('rotateFuelCardPinKeys — the nightly re-wrap (DEC-33)', () => {
  const wrappedKeyOf = (ref: SecretRef | null | undefined): unknown =>
    (ref?.ref as { wrappedKey: string }).wrappedKey;

  it('re-wraps every ref of a card, each under a compare-and-set on that ref as read', async () => {
    const doc = card();
    doc.passwordRef = await sealPin(String(doc._id), PIN);
    const keptBefore = await sealed(doc, OTHER);
    useKeys(`a:${KEY_A},b:${KEY_B}`, 'b');
    // Kept: one on the current key already — nothing to move — and one that is not.
    doc.passwordKeptRefs = [...(await sealed(doc, THIRD)), ...keptBefore];
    model.find.mockReturnValueOnce(chain([doc])).mockReturnValueOnce(chain([doc]));
    model.updateOne.mockReturnValue(chain({ modifiedCount: 1 }));

    expect(await rotateFuelCardPinKeys()).toEqual({ rotated: 2, failed: 0 });
    expect(model.updateOne).toHaveBeenCalledTimes(2);

    // Deleted cards too: no read names `isDeleted`. The first spreads the index's own filter.
    expect(model.find.mock.calls).toEqual([
      [{ ...sealedPinFilter(), 'passwordRef.keyId': { $ne: 'b' } }, { passwordRef: 1 }],
      [{ passwordKeptRefs: { $elemMatch: { keyId: { $ne: 'b' } } } }, { passwordKeptRefs: 1 }],
    ]);
    for (const [index, path, pin, ref] of [
      [0, 'passwordRef', PIN, doc.passwordRef],
      [1, 'passwordKeptRefs.1', OTHER, keptBefore[0]],
    ] as const) {
      const [filter, update, options] = model.updateOne.mock.calls[index] ?? [];
      expect(filter).toEqual({
        _id: doc._id,
        [`${path}.keyId`]: 'a',
        [`${path}.ref.wrappedKey`]: wrappedKeyOf(ref),
      });
      expect(options).toEqual({ timestamps: false });
      expect(Object.keys(update as object)).toEqual(['$set']);
      const next = (update as { $set: Record<string, SecretRef> }).$set[path];
      expect(next?.keyId).toBe('b');
      expect(await opens(next, doc._id)).toBe(pin);
    }
    expect(info.mock.calls[0]?.[0]).toEqual({
      provider: 'platformCrypto',
      currentKeyId: 'b',
      rotated: 2,
      failed: 0,
    });
  });

  it('counts a ref on a key already gone and one that changed meanwhile, and pages past both', async () => {
    useKeys(`a:${KEY_A},gone:${KEY_B}`, 'gone');
    const stranded = card();
    stranded.passwordRef = await sealPin(String(stranded._id), PIN);
    useKeys(`a:${KEY_A}`, 'a');
    const changed = card();
    changed.passwordRef = await sealPin(String(changed._id), PIN);
    const fine = card();
    fine.passwordRef = await sealPin(String(fine._id), PIN);
    useKeys(`a:${KEY_A},b:${KEY_B}`, 'b');
    model.find
      .mockReturnValueOnce(chain([stranded, changed]))
      .mockReturnValueOnce(chain([fine]))
      .mockReturnValueOnce(chain([]));
    model.updateOne
      .mockReturnValueOnce(chain({ modifiedCount: 0 }))
      .mockReturnValueOnce(chain({ modifiedCount: 1 }));
    expect(await rotateFuelCardPinKeys(2)).toEqual({ rotated: 1, failed: 2 });
    expect(model.find.mock.calls[1]?.[0]).toMatchObject({ _id: { $gt: changed._id } });
  });

  it('logs a clean night, and warns instead of reading when there is no usable key', async () => {
    model.find.mockReturnValue(chain([]));
    expect(await rotateFuelCardPinKeys()).toEqual({ rotated: 0, failed: 0 });
    expect(info.mock.calls[0]?.[0]).toMatchObject({ rotated: 0, failed: 0 });

    useKeys(`a:${KEY_A}`, 'missing');
    model.find.mockClear();
    expect(await rotateFuelCardPinKeys()).toEqual({ rotated: 0, failed: 0 });
    expect(model.find).not.toHaveBeenCalled();
    expect(warn.mock.calls[0]?.[1]).toContain('no usable key');
  });
});

describe('where they run', () => {
  const API_ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../..');
  const code = (path: string): string =>
    readFileSync(join(API_ROOT, path), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');

  it('the api seals at every boot, not awaited — and the worker does not', () => {
    const server = code('src/server.ts');
    expect(server).toMatch(/^ {2}startFuelCardPinSealing\(\);$/mu);
    expect(server.match(/startFuelCardPinSealing\(/g)).toHaveLength(1);
    // After the boot that registers the secret store and connects.
    expect(server.indexOf('startFuelCardPinSealing();')).toBeGreaterThan(
      server.indexOf('await bootPlatform('),
    );
    expect(code('src/worker.ts')).not.toContain('FuelCardPin');
  });

  it('the re-wrap is a Fleet scheduled task at 02:40', () => {
    const tasks = code('src/modules/fleet/fleet.module.ts');
    const at = tasks.indexOf("key: 'fleet.rotateFuelCardPinKeys'");
    expect(at).toBeGreaterThan(-1);
    expect(tasks.slice(at, at + 500)).toContain("cron: '40 2 * * *'");
    expect(tasks.slice(at, at + 500)).toContain('await rotateFuelCardPinKeys();');
  });
});
