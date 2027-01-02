// How an item's card is asked for and drawn (P5 plan §7.13, §9.4), proven by its rules: the days it opens on
// and the word that leaves the start open, in one store alone; the refusals, held against the server's own
// schema; the address of a card; its lines on each page; what is said where nothing moved; and whom a
// movement was with.
import { describe, expect, it } from 'vitest';
import {
  ADMINISTRATION_STOCK_MOVEMENT_KINDS,
  ADMINISTRATION_STOCK_RANGE_MAX_DAYS,
  AdministrationItemCardQuerySchema,
  addDaysYmd,
} from '@ecms/contracts';
import { cardPage, itemCard, itemCardRow } from '../stock-fixtures';
import {
  WHOLE_HISTORY,
  itemCardDaysProblem,
  itemCardLineKey,
  itemCardLines,
  itemCardNotMovedKey,
  itemCardParty,
  movementsAround,
  readItemCardDays,
  stockItemCardPath,
} from './stock-card-view';

const TODAY = '2026-12-18';
const THIRTY = { from: '2026-11-19', to: TODAY };
const [ITEM, STORE] = ['6500000000000000000000a1', '6500000000000000000000b1'];

describe('the days of an item’s card', () => {
  const read = (from: string | null, to: string | null, warehouseId = 'w-1') =>
    readItemCardDays({ from, to, warehouseId }, TODAY);

  it('are the last thirty, and an address’s own real days, each alone', () => {
    for (const warehouseId of ['', 'w-1']) {
      expect(read(null, null, warehouseId)).toEqual(THIRTY);
      expect(read('2026-10-01', null, warehouseId)).toEqual({ from: '2026-10-01', to: TODAY });
      expect(read(null, '2026-12-01', warehouseId)).toEqual({ ...THIRTY, to: '2026-12-01' });
      expect(read('2026-02-30', 'today', warehouseId)).toEqual(THIRTY);
    }
  });

  it('have no start where one store’s was emptied, and the thirty days back over every store', () => {
    expect(WHOLE_HISTORY).toBe('start');
    expect(read('start', null)).toEqual({ from: null, to: TODAY });
    expect(read('start', '2026-12-01')).toEqual({ from: null, to: '2026-12-01' });
    expect(read('start', null, '')).toEqual(THIRTY);
    // The word is of the start alone.
    expect(read(null, 'start')).toEqual(THIRTY);
  });

  it('are refused here exactly where the server refuses them: of one store only what is backwards', () => {
    const from = '2024-01-01';
    const last = addDaysYmd(from, ADMINISTRATION_STOCK_RANGE_MAX_DAYS - 1);
    for (const [days, everyStore, oneStore] of [
      [{ from, to: from }, null, null],
      [{ from, to: last }, null, null],
      [{ from, to: addDaysYmd(last, 1) }, 'tooLong', null],
      [{ from, to: TODAY }, 'tooLong', null],
      [{ from, to: '2023-12-31' }, 'order', 'order'],
      [{ from: null, to: TODAY }, null, null],
    ] as const) {
      const sent = { itemId: ITEM, to: days.to, ...(days.from === null ? {} : { from }) };
      const of = JSON.stringify(days);
      expect(itemCardDaysProblem(days, STORE), of).toBe(oneStore);
      expect(
        AdministrationItemCardQuerySchema.safeParse({ ...sent, warehouseId: STORE }).success,
        of,
      ).toBe(oneStore === null);
      // No start is asked of one store alone, and `readItemCardDays` gives none over them all.
      if (days.from === null) continue;
      expect(itemCardDaysProblem(days, ''), of).toBe(everyStore);
      expect(AdministrationItemCardQuerySchema.safeParse(sent).success, of).toBe(
        everyStore === null,
      );
    }
  });
});

describe('the address of an item’s card', () => {
  it('is its item, its store where one is chosen, and only days it would not open on by itself', () => {
    const page = '/administration/stock/item-card';
    for (const [asked, query] of [
      [{ itemId: 'i-1' }, 'item=i-1'],
      [{ itemId: 'i-1', warehouseId: '' }, 'item=i-1'],
      [{ itemId: 'i-1', warehouseId: 'w-1', ...THIRTY }, 'item=i-1&warehouse=w-1'],
      [{ itemId: 'i-1', from: '2026-10-01', to: TODAY }, 'item=i-1&from=2026-10-01'],
      [
        { itemId: 'i-1', warehouseId: 'w-1', from: '2026-10-01', to: '2026-11-01' },
        'item=i-1&warehouse=w-1&from=2026-10-01&to=2026-11-01',
      ],
    ] as const) {
      expect(stockItemCardPath(asked, TODAY)).toBe(`${page}?${query}`);
    }
  });
});

describe('the lines of an item’s card', () => {
  const rows = (count: number) =>
    Array.from({ length: count }, (_, i) => itemCardRow({ id: `mv-${String(i)}` }));
  /** The lines of a page of 25, by what they are, movements by their number. */
  const drawn = (count: number, page: number, totalItems: number) => {
    const { card, meta } = cardPage(itemCard({ rows: rows(count) }), totalItems, page);
    const lines = itemCardLines(card, movementsAround(meta, count));
    return {
      said: lines.map((line) =>
        line.is === 'opening' || line.is === 'closing'
          ? `${line.is} ${String(line.qty)}`
          : line.is === 'before' || line.is === 'after'
            ? `${line.is} ${String(line.count)}`
            : line.is,
      ),
      keys: lines.map(itemCardLineKey),
    };
  };

  it('are the movements between two balances, which are the answer’s and the whole range’s', () => {
    const card = itemCard();
    const lines = itemCardLines(card, { before: 0, after: 0 });
    expect(lines).toEqual([
      { is: 'opening', qty: 10 },
      ...card.rows.map((movement) => ({ is: 'movement', movement })),
      { is: 'closing', qty: 33 },
    ]);
    // A balance that the page's own rows do not add up to is the answer's all the same.
    expect(
      itemCardLines(itemCard({ openingQty: 900, closingQty: 7 }), { before: 0, after: 0 }).filter(
        ({ is }) => is === 'opening' || is === 'closing',
      ),
    ).toEqual([
      { is: 'opening', qty: 900 },
      { is: 'closing', qty: 7 },
    ]);
  });

  it('stand in the server’s order, though a clock would put them in another', () => {
    const late = itemCardRow({ id: 'mv-late', at: '2026-12-02T00:10:00.000Z' });
    const early = itemCardRow({ id: 'mv-early', at: '2026-12-01T23:50:00.000Z' });
    expect(
      itemCardLines(itemCard({ rows: [late, early] }), { before: 0, after: 0 }).map(
        itemCardLineKey,
      ),
    ).toEqual(['opening', 'mv-late', 'mv-early', 'closing']);
  });

  it('say on each page of many how many movements stand on the others, between the same balances', () => {
    const movements = (count: number) => Array.from({ length: count }, () => 'movement');
    expect(drawn(25, 1, 60).said).toEqual([
      'opening 10',
      ...movements(25),
      'after 35',
      'closing 33',
    ]);
    expect(drawn(25, 2, 60).said).toEqual([
      'opening 10',
      'before 25',
      ...movements(25),
      'after 10',
      'closing 33',
    ]);
    expect(drawn(10, 3, 60).said).toEqual([
      'opening 10',
      'before 50',
      ...movements(10),
      'closing 33',
    ]);
    const { keys } = drawn(25, 2, 60);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('say that nothing moved only where the whole range holds nothing', () => {
    expect(drawn(0, 1, 0).said).toEqual(['opening 10', 'notMoved', 'closing 33']);
    // Past the last page, before the reader is taken back: the earlier pages hold them all.
    expect(drawn(0, 5, 60).said).toEqual(['opening 10', 'before 60', 'closing 33']);
  });

  it('say it of the days, of one store’s whole history, or of every store within reach', () => {
    const { warehouse } = itemCard();
    for (const [card, says] of [
      [{ warehouse, ...THIRTY }, 'notMoved'],
      [{ warehouse, from: null, to: TODAY }, 'neverMoved'],
      [{ warehouse, from: null, to: null }, 'neverMoved'],
      // Read to an earlier day, it may have moved since.
      [{ warehouse, from: null, to: '2026-12-17' }, 'notMoved'],
      [{ warehouse: null, ...THIRTY }, 'notMovedAnywhere'],
    ] as const) {
      expect(itemCardNotMovedKey(card, TODAY), JSON.stringify(card)).toBe(says);
    }
  });
});

describe('whom a movement was with', () => {
  it('is its supplier, whom the goods came from or went back to', () => {
    const [receipt, sentBack] = itemCard().rows;
    for (const row of [receipt, sentBack]) {
      expect(row === undefined ? null : itemCardParty(row)).toEqual({
        supplier: { ar: 'المتحدة للتوريدات', en: 'United Supplies' },
      });
    }
  });

  it('is the department that asked, of what a store gave out or took back (P6.W4a)', () => {
    const department = { ar: 'خدمة العملاء', en: 'Customer service' };
    for (const kind of ['issue', 'issueReturn'] as const) {
      // Why it came back is not whom it came from, and stands on the return.
      const row = itemCardRow({ kind, supplier: null, department, reasonCode: 'surplus' });
      expect(itemCardParty(row), kind).toEqual({ department });
    }
  });

  it('is why an adjustment or a write-off was made, and never why goods went back', () => {
    const of = (over: Parameters<typeof itemCardRow>[0]) =>
      itemCardParty(itemCardRow({ supplier: null, ...over }));
    for (const kind of ['adjustmentIn', 'adjustmentOut', 'writeOff'] as const) {
      expect(of({ kind, reasonCode: 'other', reason: 'كلام' }), kind).toEqual({
        reasonKey: 'administration.stockAdjustments.lineReasons.other',
        reason: 'كلام',
      });
      expect(of({ kind, reasonCode: 'lost', reason: null }), kind).toEqual({
        reasonKey: 'administration.stockAdjustments.lineReasons.lost',
        reason: null,
      });
    }
    expect(of({ kind: 'supplierReturn', reasonCode: 'damaged', reason: 'وصلت مبتلة' })).toBeNull();
    expect(of({ kind: 'issueReturn', reasonCode: 'other', reason: 'انتهى المشروع' })).toBeNull();
    // A movement whose document gives no reason, whatever its kind.
    for (const kind of ADMINISTRATION_STOCK_MOVEMENT_KINDS) {
      expect(of({ kind, reasonCode: null, reason: null }), kind).toBeNull();
    }
  });
});
