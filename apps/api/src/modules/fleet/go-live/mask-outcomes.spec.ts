// What a go-live run may write about a card or a phone — the last four — and the one-off step that
// rewrites the outcomes stored before that rule, with no database. The database half is
// `tests/integration/fleet-go-live-mask-outcomes.spec.ts`.
//
// Every value here is SYNTHETIC: card numbers are the issuer's public prefix, six zeros and one
// index digit; mobiles are «0100000» and four digits.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { DRIVER_DETAILS_GO_LIVE_MARK } from './driver-details';
import { DRIVERS_EXTRA_GO_LIVE_MARK } from './drivers-extra';
import { FUEL_CARD_PHOTOS_GO_LIVE_MARK } from './fuel-card-photos';
import { FUEL_CARDS_GO_LIVE_MARK } from './fuel-cards';
import { MASK_OUTCOMES_GO_LIVE_MARK, MASKED_RUN_KEYS, maskOutcome } from './mask-outcomes';
import { lastFour, masked, maskText } from './masking';

const ISSUER = '548564000';
const card = (index: number): string => `${ISSUER}000000${String(index)}`;
const phone = (last: string): string => `0100000${last}`;

const HERE = dirname(fileURLToPath(import.meta.url));
/** The source with its comments removed, so naming a call in a comment cannot satisfy a guard. */
const code = (file: string): string =>
  readFileSync(join(HERE, file), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

describe('lastFour / maskText', () => {
  it('names a card or a phone by its last four, the way the receipts table does', () => {
    expect(lastFour(card(7))).toBe('•••• 0007');
    expect(lastFour(phone('1234'))).toBe('•••• 1234');
    expect(lastFour('5485 6400 0000 0007')).toBe('•••• 0007');
  });

  it('masks a card inside a file name, a «number — code» line and a quoted error', () => {
    expect(masked(`${card(1)}.jpg`)).toBe('•••• 0001.jpg');
    expect(masked(`${card(2)} — 61`)).toBe('•••• 0002 — 61');
    expect(masked(`dup key: { number: "${card(3)}" }`)).toBe('dup key: { number: "•••• 0003" }');
  });

  it('masks a mobile with or without its leading zero, and says how many of each it cut', () => {
    expect(maskText(`سائق تجريبى — ${phone('0026')}`)).toEqual({
      text: 'سائق تجريبى — •••• 0026',
      cards: 0,
      phones: 1,
    });
    expect(masked(`book wrote 1000000026 for ${phone('0026')}`)).toBe(
      'book wrote •••• 0026 for •••• 0026',
    );
    expect(maskText(`${card(4)}, ${card(5)} and ${phone('0001')}`)).toMatchObject({
      cards: 2,
      phones: 1,
    });
  });

  it('leaves what is not a card or a phone alone — codes, dates, counts, ids, a longer run', () => {
    for (const text of [
      '9900026 — سائق تجريبى',
      '2027-01-31',
      '1938 visits on 209 cars',
      String(new Types.ObjectId('0000000000000000000000aa')),
      '6650123456789012345abcde',
      '1'.repeat(24),
      'v61|wataniya',
      '•••• 0001 — 99',
    ]) {
      expect(maskText(text), text).toEqual({ text, cards: 0, phones: 0 });
    }
  });

  it('masking a masked text changes nothing', () => {
    const once = masked(`${card(6)}.jpg, ${phone('0042')}`);
    expect(masked(once)).toBe(once);
  });
});

describe('maskOutcome — a stored outcome, through every list and object', () => {
  const failedAt = new Date('2026-10-05T08:00:00.000Z');
  const outcome = {
    rows: 6,
    created: 4,
    unknownCodes: [`${card(1)} — 99`],
    carTaken: [`${card(2)} — 61`],
    failures: [`${card(3)}: dup key: { number: "${card(3)}" }`],
    nested: { unmatched: [`${card(4)}.jpg`], label: `سائق تجريبى — ${phone('0026')}` },
    filled: { jobId: 3, area: 1 },
    refused: true,
    failedAt,
  };

  it('cuts every card and phone, counts them, and keeps every other value as it was', () => {
    const result = maskOutcome(outcome);
    expect(result.cards).toBe(5);
    expect(result.phones).toBe(1);
    expect(result.value).toEqual({
      rows: 6,
      created: 4,
      unknownCodes: ['•••• 0001 — 99'],
      carTaken: ['•••• 0002 — 61'],
      failures: ['•••• 0003: dup key: { number: "•••• 0003" }'],
      nested: { unmatched: ['•••• 0004.jpg'], label: 'سائق تجريبى — •••• 0026' },
      filled: { jobId: 3, area: 1 },
      refused: true,
      failedAt,
    });
    expect(result.value.failedAt).toBeInstanceOf(Date);
    expect(JSON.stringify(result.value)).not.toMatch(new RegExp(`${ISSUER}|0100000`, 'u'));
  });

  it('is pure — the outcome handed in is not changed', () => {
    const before = JSON.stringify(outcome);
    maskOutcome(outcome);
    expect(JSON.stringify(outcome)).toBe(before);
  });

  it('a counts-only outcome has nothing to mask', () => {
    expect(maskOutcome({ files: 406, attached: 406, kept: 0 })).toEqual({
      value: { files: 406, attached: 406, kept: 0 },
      cards: 0,
      phones: 0,
    });
  });
});

describe('the step', () => {
  it('has its own run key, and reads only the four runs that wrote a card or a phone', () => {
    expect(MASK_OUTCOMES_GO_LIVE_MARK).toBe('go-live:mask-outcomes:v1');
    expect([...MASKED_RUN_KEYS]).toEqual([
      FUEL_CARDS_GO_LIVE_MARK,
      FUEL_CARD_PHOTOS_GO_LIVE_MARK,
      DRIVER_DETAILS_GO_LIVE_MARK,
      DRIVERS_EXTRA_GO_LIVE_MARK,
    ]);
  });

  it('writes only `outcome`, only on those rows, and finishes only clean', () => {
    const source = code('mask-outcomes.ts');
    expect(source).toContain('{ key: { $in: [...MASKED_RUN_KEYS] } }');
    expect(source).toContain('{ $set: { outcome: masked.value } }');
    expect(source).not.toMatch(
      /updateMany|deleteMany|deleteOne|FleetFuelCardModel|FleetDriverProfileModel/u,
    );
    const partial = source.indexOf("'fleet go-live: partial outcome masking");
    const finish = source.indexOf('finishGoLiveRun(MASK_OUTCOMES_GO_LIVE_MARK');
    expect(partial).toBeGreaterThan(-1);
    expect(finish).toBeGreaterThan(partial);
    expect(source.slice(partial, finish)).toContain('return;');
    expect(source.slice(0, partial)).toContain('recordGoLiveFailure(MASK_OUTCOMES_GO_LIVE_MARK');
    expect(source).toMatch(
      /startMaskOutcomesGoLive\s*=\s*\(\):\s*void\s*=>\s*\{\s*\n\s*if \(isTest\) return;/u,
    );
  });

  it('the steps that wrote whole numbers now write the last four', () => {
    expect(code('fuel-cards-import.ts')).toContain('lastFour(row.number)');
    expect(code('fuel-card-photos.ts')).toContain('unmatched: plan.unmatched.map(masked)');
    expect(code('fuel-card-photos.ts')).toContain('lastFour(number)');
    expect(code('driver-details-import.ts')).toContain('`${name} — ${lastFour(shown)}`');
    // A refused row is named by its id or its place — never the row, which holds the phones.
    expect(code('driver-details-import.ts')).not.toContain('JSON.stringify(entry');
  });
});
