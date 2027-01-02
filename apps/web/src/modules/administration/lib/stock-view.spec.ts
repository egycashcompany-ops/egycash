// How the stock's screens read a balance and a movement (P5 plan §4.1, §9.4), proven by their rules:
// each kind's pill and its words; what an address may hold; which sentence an empty list says; the days
// the movements open on, and the two refusals the server would answer; where a balance's row leads, so
// that it never opens on an empty list; when a document is a link; and one item's totals.
import { describe, expect, it } from 'vitest';
import {
  ADMINISTRATION_STOCK_ADJUSTMENT_REASON_CODES,
  ADMINISTRATION_STOCK_BALANCE_LEVELS,
  ADMINISTRATION_STOCK_DOCUMENT_KINDS,
  ADMINISTRATION_STOCK_MOVEMENT_KINDS,
  ADMINISTRATION_STOCK_RETURN_REASONS,
  ADMINISTRATION_STOCK_RANGE_MAX_DAYS,
  ADMINISTRATION_SUPPLIER_RETURN_REASONS,
  ListAdministrationStockMovementsQuerySchema,
  addDaysYmd,
  type AdministrationStockMovementKind,
} from '@ecms/contracts';
import { balanceRow, movementRow } from '../stock-fixtures';
import { stockItemCardPath } from './stock-card-view';
import {
  STOCK_DOCUMENT_PATHS,
  STOCK_MOVEMENT_TONE,
  daysOfBalance,
  defaultStockRange,
  isMovementKind,
  isStockLevel,
  readDay,
  readStockRange,
  stockDocumentPath,
  stockEmptyKey,
  stockMovementsPath,
  stockRangeProblem,
  stockReasonKey,
  stockTotalCells,
} from './stock-view';

const TODAY = '2026-12-25';

describe('words and tones', () => {
  it('give each kind its pill: in green, out blue, a return of either kind the brand’s, a loss red', () => {
    expect(STOCK_MOVEMENT_TONE).toEqual({
      openingBalance: 'neutral',
      goodsReceipt: 'success',
      supplierReturn: 'brand',
      issue: 'info',
      issueReturn: 'brand',
      adjustmentIn: 'success',
      adjustmentOut: 'info',
      writeOff: 'danger',
    } satisfies Record<AdministrationStockMovementKind, string>);
  });

  it('take a level and a kind of the contract from an address, and no other word', () => {
    for (const level of ADMINISTRATION_STOCK_BALANCE_LEVELS) expect(isStockLevel(level)).toBe(true);
    for (const kind of ADMINISTRATION_STOCK_MOVEMENT_KINDS) expect(isMovementKind(kind)).toBe(true);
    for (const word of ['', 'all', 'LOW', 'goodsReceipt']) expect(isStockLevel(word)).toBe(false);
    for (const word of ['', 'low', 'stockAdjustment']) expect(isMovementKind(word)).toBe(false);
  });

  it('name an adjustment’s reasons and those of a return of either kind, each in its own words, and no code that has none', () => {
    expect(ADMINISTRATION_STOCK_ADJUSTMENT_REASON_CODES).toHaveLength(9);
    for (const kind of ['adjustmentIn', 'adjustmentOut', 'writeOff'] as const) {
      for (const code of ADMINISTRATION_STOCK_ADJUSTMENT_REASON_CODES) {
        expect(stockReasonKey(code, kind), `${kind} ${code}`).toBe(
          `administration.stockAdjustments.lineReasons.${code}`,
        );
      }
      expect(stockReasonKey('offSpec', kind), kind).toBeNull();
    }
    expect(ADMINISTRATION_SUPPLIER_RETURN_REASONS).toHaveLength(5);
    for (const code of ADMINISTRATION_SUPPLIER_RETURN_REASONS) {
      expect(stockReasonKey(code, 'supplierReturn'), code).toBe(
        `administration.supplierReturns.reasonCodes.${code}`,
      );
    }
    expect(ADMINISTRATION_STOCK_RETURN_REASONS).toHaveLength(4);
    for (const code of ADMINISTRATION_STOCK_RETURN_REASONS) {
      expect(stockReasonKey(code, 'issueReturn'), code).toBe(
        `administration.stockReturns.reasonCodes.${code}`,
      );
    }
    // Three codes are both lists', and «other» is the stock return's too: each is said as its own document
    // says it.
    const shared = ADMINISTRATION_SUPPLIER_RETURN_REASONS.filter((code) =>
      (ADMINISTRATION_STOCK_ADJUSTMENT_REASON_CODES as readonly string[]).includes(code),
    );
    expect(shared).toEqual(['damaged', 'expired', 'other']);
    // A code of none of the lists, none at all, a kind whose lines give no reason, and a code of another
    // document's list.
    for (const kind of ADMINISTRATION_STOCK_MOVEMENT_KINDS) {
      for (const code of ['notToSpecification', '', null]) {
        expect(stockReasonKey(code, kind), `${kind} ${String(code)}`).toBeNull();
      }
    }
    for (const kind of ['openingBalance', 'goodsReceipt', 'issue'] as const) {
      expect(stockReasonKey('damaged', kind), kind).toBeNull();
    }
    expect(stockReasonKey('damaged', 'issueReturn')).toBeNull();
    expect(stockReasonKey('surplus', 'supplierReturn')).toBeNull();
  });
});

describe('what an empty list of balances says', () => {
  const asked = (over: Partial<Parameters<typeof stockEmptyKey>[0]> = {}) =>
    stockEmptyKey({ level: '', search: '', categoryId: '', itemId: '', warehouseId: '', ...over });

  it('is that there is none yet, only where nothing was asked', () => {
    expect(asked()).toBe('none');
    for (const one of [
      { level: 'out' },
      { search: 'ورق' },
      { categoryId: 'c-1' },
      { itemId: 'i-1' },
      { warehouseId: 'w-1' },
    ] as const) {
      expect(asked(one), JSON.stringify(one)).toBe('filtered');
    }
  });

  it('is that no item is below its minimum, of one store too, and not once the items are narrowed', () => {
    expect(asked({ level: 'low' })).toBe('low');
    expect(asked({ level: 'low', warehouseId: 'w-1' })).toBe('low');
    for (const one of [{ search: 'ورق' }, { categoryId: 'c-1' }, { itemId: 'i-1' }]) {
      expect(asked({ level: 'low', ...one }), JSON.stringify(one)).toBe('filtered');
    }
  });
});

describe('the days the movements are asked for', () => {
  it('are the last thirty, today among them, where an address names none', () => {
    expect(defaultStockRange(TODAY)).toEqual({ from: '2026-11-26', to: TODAY });
    expect(readStockRange({ from: null, to: null }, TODAY)).toEqual(defaultStockRange(TODAY));
  });

  it('are an address’s own, each alone, and one that is no real day reads as absent', () => {
    expect(readStockRange({ from: '2026-10-01', to: null }, TODAY)).toEqual({
      from: '2026-10-01',
      to: TODAY,
    });
    expect(readStockRange({ from: null, to: '2026-12-01' }, TODAY)).toEqual({
      from: '2026-11-26',
      to: '2026-12-01',
    });
    for (const word of ['', '2026-02-30', 'today']) {
      expect(readStockRange({ from: word, to: word }, TODAY), word).toEqual(
        defaultStockRange(TODAY),
      );
    }
  });

  it('are, for a list that opens on none, the address’s own real day or nothing', () => {
    expect(readDay('2026-10-01')).toBe('2026-10-01');
    for (const word of [null, '', '2026-02-30', 'today'])
      expect(readDay(word), word ?? '').toBe('');
  });

  it('are refused here exactly where the server refuses them: backwards, or past a year and a day', () => {
    const from = '2026-01-01';
    const last = addDaysYmd(from, ADMINISTRATION_STOCK_RANGE_MAX_DAYS - 1);
    for (const [to, problem] of [
      [from, null],
      [last, null],
      [addDaysYmd(last, 1), 'tooLong'],
      ['2025-12-31', 'order'],
    ] as const) {
      expect(stockRangeProblem({ from, to }), to).toBe(problem);
      const asked = ListAdministrationStockMovementsQuerySchema.safeParse({ from, to });
      expect(asked.success, to).toBe(problem === null);
    }
  });
});

describe('where a balance’s row leads', () => {
  /** The address's own words, for a balance that last moved so many days before today, at noon. */
  const asked = (daysAgo: number): Record<string, string> => {
    const [path, query] = stockMovementsPath(
      balanceRow({ lastMovementAt: `${addDaysYmd(TODAY, -daysAgo)}T10:00:00.000Z` }),
      TODAY,
    ).split('?');
    expect(path).toBe('/administration/stock/movements');
    return Object.fromEntries(new URLSearchParams(query));
  };
  const OF = { item: 'i-1', warehouse: 'w-1' };

  it('is its item and its store, on the list’s own days while they hold its last movement', () => {
    expect(asked(5)).toEqual(OF);
    expect(asked(29)).toEqual(OF);
  });

  it('is from its last movement on, where that is older, and never an empty list or a refused range', () => {
    expect(asked(30)).toEqual({ ...OF, from: '2026-11-25' });
    // A year and a day, both ends counted, is what one read takes: to today, then no longer.
    expect(asked(365)).toEqual({ ...OF, from: '2025-12-25' });
    expect(asked(700)).toEqual({ ...OF, from: '2025-01-24', to: '2026-01-24' });
    for (const daysAgo of [5, 29, 30, 365, 366, 700]) {
      const { from = null, to = null } = asked(daysAgo);
      const range = readStockRange({ from, to }, TODAY);
      const moved = addDaysYmd(TODAY, -daysAgo);
      expect(stockRangeProblem(range), String(daysAgo)).toBeNull();
      expect(range.from <= moved && moved <= range.to, String(daysAgo)).toBe(true);
    }
  });

  it('is on the same days whether it opens the movements or the item’s card (P5.W6b)', () => {
    for (const daysAgo of [5, 30, 700]) {
      const { lastMovementAt } = balanceRow({
        lastMovementAt: `${addDaysYmd(TODAY, -daysAgo)}T10:00:00.000Z`,
      });
      const card = stockItemCardPath(
        { itemId: 'i-1', warehouseId: 'w-1', ...daysOfBalance({ lastMovementAt }, TODAY) },
        TODAY,
      );
      expect(Object.fromEntries(new URLSearchParams(card.split('?')[1])), String(daysAgo)).toEqual(
        asked(daysAgo),
      );
    }
  });

  it('is counted in Cairo’s days: past midnight there, it is no longer the day before', () => {
    // Half past midnight in Cairo on the first of the thirty days, while it is still the 25th by UTC.
    const path = stockMovementsPath(
      balanceRow({ lastMovementAt: '2026-11-25T22:30:00.000Z' }),
      TODAY,
    );
    expect(path).not.toContain('from=');
  });
});

describe('a movement’s document', () => {
  it('is a link to its record, whatever its kind', () => {
    expect(STOCK_DOCUMENT_PATHS).toEqual({
      goodsReceipt: '/administration/goods-receipts',
      openingBalance: '/administration/stock/opening-balances',
      stockAdjustment: '/administration/stock-adjustments',
      stockIssue: '/administration/stock-issues',
      stockReturn: '/administration/stock-returns',
      supplierReturn: '/administration/supplier-returns',
    });
    expect(
      ADMINISTRATION_STOCK_DOCUMENT_KINDS.map((kind) => [
        kind,
        stockDocumentPath({ kind, id: 'd-1', number: 'X-2026-000001', opens: true }),
      ]),
    ).toEqual([
      ['goodsReceipt', '/administration/goods-receipts/d-1'],
      ['supplierReturn', '/administration/supplier-returns/d-1'],
      ['openingBalance', '/administration/stock/opening-balances/d-1'],
      ['stockAdjustment', '/administration/stock-adjustments/d-1'],
      ['stockIssue', '/administration/stock-issues/d-1'],
      ['stockReturn', '/administration/stock-returns/d-1'],
    ]);
  });

  it('is text to whoever may not open it', () => {
    const { document } = movementRow();
    expect(stockDocumentPath(document)).toBe('/administration/stock-adjustments/adj-1');
    expect(stockDocumentPath({ ...document, opens: false })).toBeNull();
  });
});

describe('one item’s totals', () => {
  it('are the eight kinds in one order, and nothing found of a kind is 0', () => {
    const cells = stockTotalCells({ adjustmentIn: 5, writeOff: 2 }, []);
    expect(cells.map(({ kind }) => kind)).toEqual([...ADMINISTRATION_STOCK_MOVEMENT_KINDS]);
    expect(cells.map(({ qty }) => qty)).toEqual([0, 0, 0, 0, 0, 5, 0, 2]);
  });

  it('say nothing of a kind the filter left out, which is not known to be 0', () => {
    expect(
      stockTotalCells({ adjustmentIn: 5 }, ['adjustmentIn', 'writeOff']).map(({ qty }) => qty),
    ).toEqual([undefined, undefined, undefined, undefined, undefined, 5, undefined, 0]);
  });

  it('are unknown, all eight, until they are read', () => {
    for (const totals of [null, undefined]) {
      expect(stockTotalCells(totals, []).map(({ qty }) => qty)).toEqual(
        Array.from({ length: 8 }, () => undefined),
      );
    }
  });
});
