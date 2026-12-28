// The returns of a goods receipt (P5.W5a), proven against what they render: each by its number, a link where
// its reader may open it and text elsewhere (P5.W4a), and its day; what it was, goods sent back or a
// correction, and its reasons, which a correction does not give twice; and what became of the quantity on the
// order, by the server's word and never by the kind; in the order sent, and nothing at all where there is
// none.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ADMINISTRATION_SUPPLIER_RETURN_REASONS,
  type AdministrationGoodsReceiptReturnDto,
} from '@ecms/contracts';
import { receiptReturn } from '../goods-receipt-fixtures';
import { formatYmd } from '../lib/purchase-request-view';
import { ar, renderScreen, text } from '../screen-fixtures';
import { GoodsReceiptReturns } from './GoodsReceiptReturns';

const SOURCE = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), 'GoodsReceiptReturns.tsx'),
  'utf8',
);
const V = 'administration.supplierReturns';
const GOODS = ar(`${V}.kinds.goods`);
const CORRECTION = ar(`${V}.kinds.correction`);
const TOOK_BACK = ar(`${V}.order.tookBack`);
const UNCHANGED = ar(`${V}.order.unchanged`);
const why = (...reasons: string[]): string =>
  reasons.map((reason) => ar(`${V}.reasonCodes.${reason}`)).join(' · ');

const drawn = (...returns: AdministrationGoodsReceiptReturnDto[]): string =>
  renderScreen({
    element: <GoodsReceiptReturns returns={returns} />,
    route: '/',
    path: '/',
    keys: [],
  });
/** What each return says: its first line, then each sentence under it. */
const says = (html: string): string[][] =>
  html
    .split('<li ')
    .slice(1)
    .map((row) =>
      `<li ${row}`
        .split(/<\/div>|<\/p>/u)
        .map(text)
        .filter((line) => line !== ''),
    );
const first = (number: string, day: string, kind: string): string =>
  `${number}${formatYmd(day, 'ar')}${kind}`;

describe('the returns of a goods receipt', () => {
  it('say each its number, its day and what it was, in the order sent', () => {
    const html = drawn(
      receiptReturn({ number: 'SRN-2026-000009', day: '2026-12-22', reasons: ['expired'] }),
      receiptReturn(),
    );
    expect(says(html)).toEqual([
      [first('SRN-2026-000009', '2026-12-22', GOODS), why('expired'), TOOK_BACK],
      [first('SRN-2026-000001', '2026-12-23', GOODS), why('damaged', 'offSpec'), TOOK_BACK],
    ]);
    // Neither its number nor its day is broken in two on a phone.
    for (const [, tag] of html.matchAll(/<(a|span)[^>]*>SRN-/gu)) expect(tag).toBe('a');
    expect(html.match(/<a class="whitespace-nowrap [^>]*dir="ltr"[^>]*>SRN-/gu)).toHaveLength(2);
    expect(html).toContain(
      `<span class="whitespace-nowrap">${formatYmd('2026-12-23', 'ar')}</span>`,
    );
    expect(drawn()).toBe('');
  });

  it('word each reason, and give a correction none beside its kind', () => {
    for (const reason of ADMINISTRATION_SUPPLIER_RETURN_REASONS) {
      expect(says(drawn(receiptReturn({ reasons: [reason] })))[0]?.[1], reason).toBe(why(reason));
    }
    const correction = receiptReturn({ entryError: true, reasons: ['entryError'] });
    expect(says(drawn(correction))).toEqual([
      [first('SRN-2026-000001', '2026-12-23', CORRECTION), TOOK_BACK],
    ]);
  });

  it('say what became of the quantity by the server’s word, whatever the return was', () => {
    for (const entryError of [true, false]) {
      for (const gaveBack of [true, false]) {
        const [said] = says(drawn(receiptReturn({ entryError, gaveBack })));
        const name = `entryError ${entryError}, gaveBack ${gaveBack}`;
        expect(said?.[0], name).toContain(entryError ? CORRECTION : GOODS);
        expect(said?.at(-1), name).toBe(gaveBack ? TOOK_BACK : UNCHANGED);
      }
    }
  });

  it('are told apart by their numbers, for one out of reach has no id', () => {
    const shut = { opens: false, id: null };
    const html = drawn(receiptReturn(shut), receiptReturn({ ...shut, number: 'SRN-2026-000002' }));
    expect(html.match(/SRN-2026-\d+(?=<)/gu)).toEqual(['SRN-2026-000001', 'SRN-2026-000002']);
    // Two rows under one key would be drawn over each other as the list changes, which no markup shows.
    expect(SOURCE).toContain('<li key={number} ');
  });

  it('open the return’s record by its number, only for whoever may open it', () => {
    const html = drawn(
      receiptReturn({ id: 'sr-7' }),
      receiptReturn({ opens: false, id: null, number: 'SRN-2026-000002' }),
      // Known by its id, and still out of reach by the server's word.
      receiptReturn({ opens: false, id: 'sr-9', number: 'SRN-2026-000009' }),
    );
    expect(
      [...html.matchAll(/href="([^"]*)"[^>]*>([^<]*)</gu)].map(([, to, of]) => [to, of]),
    ).toEqual([['/administration/supplier-returns/sr-7', 'SRN-2026-000001']]);
    for (const number of ['SRN-2026-000002', 'SRN-2026-000009']) {
      expect(html).toContain(
        `<span dir="ltr" class="whitespace-nowrap font-mono text-xs">${number}</span>`,
      );
    }
  });
});
