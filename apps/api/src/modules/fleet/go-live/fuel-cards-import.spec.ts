// The fuel-card sheets, on rows, with no database: how a sheet file is read, where the plan puts
// each card — nothing left out — and that nothing the step writes out carries a whole number.
//
// The data is SYNTHETIC, written to a temp folder: card numbers are the issuer's public prefix,
// six zeros and one index digit, and every password is «0000». The owner's real sheets are in the
// database and never in the repository.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type SecretRef } from '@ecms/contracts';
import { platformCryptoStore, resetSecretStore, setSecretStore } from '../../../platform/secrets';
import { FleetFuelCardModel, type FleetFuelCardDoc } from '../fuel-cards/fuel-card.model';
import { pinContext } from '../fuel-cards/fuel-card-pin';
import {
  applyFuelCards,
  FUEL_CARDS_FILE,
  parseFuelCards,
  planFuelCards,
  type FuelCardRow,
} from './fuel-cards-import';
import { FUEL_CARDS_GO_LIVE_MARK } from './fuel-cards';
import { FUEL_CARD_PHOTOS_GO_LIVE_MARK, planFuelCardPhotos } from './fuel-card-photos';

/** The public issuer prefix (nine digits) of the reserved synthetic card numbers. */
const ISSUER = '548564000';
const numberOf = (index: number): string => `${ISSUER}000000${String(index)}`;

const row = (over: Partial<FuelCardRow>): FuelCardRow => ({
  company: 'wataniya',
  number: numberOf(1),
  name: 'EGYCASH-1',
  balance: 100,
  expiresAt: '2027-01-31',
  password: '0000',
  sheetCode: '61',
  vehicleCode: '61',
  label: null,
  ...over,
});

const dir = mkdtempSync(join(tmpdir(), 'fleet-fuel-cards-import-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
afterEach(() => vi.restoreAllMocks());

describe('a sheets file, as the step reads it', () => {
  // Both companies, a card on a car, the three kinds of card on no car the owner named, a card
  // with no password and one with no date — the shapes the real sheets had, none of their values.
  writeFileSync(
    join(dir, FUEL_CARDS_FILE),
    JSON.stringify({
      source: 'synthetic',
      cards: [
        row({ number: numberOf(1), balance: 1250.255 }),
        row({ number: numberOf(2), company: 'chillout', name: 'EGYCASHTCS-2' }),
        row({ number: numberOf(3), vehicleCode: null, label: 'سفر 1', sheetCode: 'سفر 1' }),
        row({ number: numberOf(4), company: 'chillout', vehicleCode: null, label: 'اسبير' }),
        row({ number: numberOf(5), vehicleCode: null, label: 'تويوتا اللواء', password: null }),
        row({ number: numberOf(6), vehicleCode: '62', sheetCode: '194', expiresAt: null }),
      ],
    }),
  );
  const parsed = parseFuelCards(JSON.parse(readFileSync(join(dir, FUEL_CARDS_FILE), 'utf8')));

  it('reads every card, none rejected, each balance to the piastre', () => {
    expect(parsed.rejected).toEqual([]);
    expect(parsed.rows).toHaveLength(6);
    expect(parsed.rows.filter((card) => card.company === 'wataniya')).toHaveLength(4);
    expect(parsed.rows.filter((card) => card.company === 'chillout')).toHaveLength(2);
    expect(parsed.rows[0]?.balance).toBe(1250.26);
  });

  it('a card on no car keeps its label; a card on a car keeps the code it was matched to', () => {
    expect(
      parsed.rows
        .filter((card) => card.vehicleCode === null)
        .map((card) => `${card.company}:${card.label}`),
    ).toEqual(['wataniya:سفر 1', 'chillout:اسبير', 'wataniya:تويوتا اللواء']);
    const matched = parsed.rows.find((card) => card.sheetCode === '194');
    expect(matched?.vehicleCode).toBe('62');
  });

  it('keeps a password as TEXT, its leading zeros with it, and a missing one as none', () => {
    expect(parsed.rows[0]?.password).toBe('0000');
    expect(parsed.rows[4]?.password).toBeNull();
  });

  it('keeps a «VALID THRU» day as written, and a card neither source dates as undated', () => {
    expect(parsed.rows[0]?.expiresAt).toBe('2027-01-31');
    expect(parsed.rows[5]?.expiresAt).toBeNull();
  });

  it('has its own run keys', () => {
    expect(FUEL_CARDS_GO_LIVE_MARK).toBe('go-live:fuel-cards:v1');
    expect(FUEL_CARD_PHOTOS_GO_LIVE_MARK).toBe('go-live:fuel-card-photos:v1');
  });
});

describe('planFuelCardPhotos', () => {
  it('a photo goes on the card of its number; a stranger is listed, a non-image refused', () => {
    const plan = planFuelCardPhotos(
      ['1111.jpg', '2222.jpg', '3333.jpg', 'notes.txt', '1111.png'],
      new Map([
        ['1111', { cardId: 'c1', hasImage: false }],
        ['2222', { cardId: 'c2', hasImage: true }],
      ]),
    );
    expect(plan.matched).toEqual([
      { file: '1111.jpg', number: '1111', cardId: 'c1', hasImage: false },
      { file: '2222.jpg', number: '2222', cardId: 'c2', hasImage: true },
    ]);
    expect(plan.unmatched).toEqual(['3333.jpg']);
    expect(plan.notImages).toEqual(['notes.txt']);
    expect(plan.duplicates).toEqual(['1111']);
  });
});

describe('parseFuelCards', () => {
  it('refuses a row with no number, a car AND a label, or a number twice', () => {
    const parsed = parseFuelCards({
      cards: [
        row({ number: '' }),
        row({ label: 'سفر 1' }),
        row({ vehicleCode: null, label: null }),
        row({ number: numberOf(9) }),
        row({ number: numberOf(9), vehicleCode: '62', sheetCode: '62' }),
        row({ number: numberOf(8), expiresAt: '01/27' }),
        { ...row({}), number: numberOf(7), company: 'misr' },
      ],
    });
    expect(parsed.rows.map((card) => card.number)).toEqual([numberOf(9)]);
    expect(parsed.rejected).toHaveLength(6);
  });

  it('names a refused row by its card’s LAST FOUR — the refusal is written on the run’s row', () => {
    const parsed = parseFuelCards({
      cards: [row({ number: numberOf(9) }), row({ number: numberOf(9), sheetCode: '62' })],
    });
    expect(parsed.rejected).toEqual(['#2 •••• 0009 (62): number appears twice']);
    expect(parsed.rejected.join(' ')).not.toContain(numberOf(9));
  });
});

describe('planFuelCards — where each card goes', () => {
  const vehicles = new Map([
    ['61', 'v61'],
    ['62', 'v62'],
  ]);

  it('a card goes on its car; a labelled one on no car', () => {
    const plan = planFuelCards(
      [
        row({}),
        row({ number: '2', company: 'chillout' }),
        row({ number: '3', vehicleCode: null, label: 'سفر 1' }),
      ],
      vehicles,
      new Set(),
      new Set(),
    );
    expect(plan.create.map((card) => [card.row.number, card.vehicleId, card.label])).toEqual([
      [numberOf(1), 'v61', null],
      ['2', 'v61', null],
      ['3', null, 'سفر 1'],
    ]);
  });

  it('a number already on a card is not written again — a re-run writes nothing', () => {
    const plan = planFuelCards([row({})], vehicles, new Set([numberOf(1)]), new Set());
    expect(plan.create).toEqual([]);
    expect(plan.alreadyThere).toEqual([numberOf(1)]);
  });

  it('a code the registry lost, or a car whose slot is taken, still imports — on no car, by the code', () => {
    const plan = planFuelCards(
      [row({ vehicleCode: '99', sheetCode: '99' }), row({ number: numberOf(2) })],
      vehicles,
      new Set(),
      new Set(['v61|wataniya']),
    );
    expect(plan.create.map((card) => [card.row.number, card.vehicleId, card.label])).toEqual([
      [numberOf(1), null, '99'],
      [numberOf(2), null, '61'],
    ]);
    // Written on the run's row: the last four and the code, never the number.
    expect(plan.unknownCodes).toEqual(['•••• 0001 — 99']);
    expect(plan.carTaken).toEqual(['•••• 0002 — 61']);
  });

  it('two rows for one car and company: the first takes the slot, the second goes on no car', () => {
    const plan = planFuelCards([row({}), row({ number: '2' })], vehicles, new Set(), new Set());
    expect(plan.create.map((card) => card.vehicleId)).toEqual(['v61', null]);
  });
});

describe('applyFuelCards — a failure names its card by the last four', () => {
  // The step seals each PIN before it writes the card (DB-6).
  beforeEach(() => setSecretStore(platformCryptoStore));
  afterEach(() => resetSecretStore());

  it('masks the number in the failure AND in the message the database gave', async () => {
    vi.spyOn(FleetFuelCardModel, 'create').mockRejectedValue(
      new Error(`E11000 duplicate key error dup key: { number: "${numberOf(3)}" }`),
    );
    const plan = planFuelCards([row({ number: numberOf(3) })], new Map(), new Set(), new Set());
    const outcome = await applyFuelCards(plan, '0123456789abcdef01234567');
    expect(outcome.created).toBe(0);
    expect(outcome.failures).toEqual([
      '•••• 0003: E11000 duplicate key error dup key: { number: "•••• 0003" }',
    ]);
  });

  it('writes the PIN sealed, and a card with none with no ref', async () => {
    const create = vi.spyOn(FleetFuelCardModel, 'create').mockResolvedValue([] as never);
    const rows = [row({ number: numberOf(3) }), row({ number: numberOf(4), password: null })];
    const plan = planFuelCards(rows, new Map(), new Set(), new Set());
    expect(await applyFuelCards(plan, '0123456789abcdef01234567')).toEqual({
      created: 2,
      failures: [],
    });
    const [sealed, none] = create.mock.calls.map(
      ([doc]) => doc as unknown as Pick<FleetFuelCardDoc, '_id' | 'password' | 'passwordRef'>,
    );
    expect([sealed?.password, none?.password, none?.passwordRef]).toEqual([null, null, null]);
    expect(
      await platformCryptoStore.open(
        sealed?.passwordRef as SecretRef,
        pinContext(String(sealed?._id)),
      ),
    ).toBe('0000');
  });

  it('reports a PIN that cannot be sealed as that card’s failure, and goes on', async () => {
    const create = vi.spyOn(FleetFuelCardModel, 'create').mockResolvedValue([] as never);
    vi.spyOn(platformCryptoStore, 'seal').mockRejectedValueOnce(
      new Error(`synthetic seal failure on ${numberOf(3)}`),
    );
    const rows = [row({ number: numberOf(3) }), row({ number: numberOf(4) })];
    const plan = planFuelCards(rows, new Map(), new Set(), new Set());
    expect(await applyFuelCards(plan, '0123456789abcdef01234567')).toEqual({
      created: 1,
      failures: ['•••• 0003: synthetic seal failure on •••• 0003'],
    });
    expect(create).toHaveBeenCalledTimes(1);
  });
});
