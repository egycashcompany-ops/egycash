// What the integrity report sets side by side (P5 plan §7.15): each comparison from both sides, in
// quantities alone.
import type { AdministrationStockDifferenceDto } from '@ecms/contracts';
import { describe, expect, it } from 'vitest';
import type { MovedLeg, StockBooks } from '../warehouses/stock/index';
import {
  compareBooks,
  compareCounters,
  compareDocuments,
  inReportOrder,
  leftOpen,
  type StockDifference,
} from './stock-integrity-rules';

const sides = (differences: readonly StockDifference[]) =>
  differences.map(({ figure, warehouseId, itemId, document, expected, actual }) => [
    ...[figure, warehouseId, itemId, document?.id ?? null, expected, actual],
  ]);

describe('a balance and its movements', () => {
  const books = (...rows: [store: string, item: string, onHandQty: number, moveSeq: number][]) =>
    new Map(
      rows.map(([warehouseId, itemId, onHandQty, moveSeq]) => [
        `${warehouseId}:${itemId}`,
        { warehouseId, itemId, onHandQty, moveSeq },
      ]),
    ) as StockBooks;

  it('agree in what is there and in how many moved it: one difference a figure', () => {
    const { compared, differences } = compareBooks(
      books(['S1', 'pen', 7, 3], ['S1', 'ink', 4, 2], ['S2', 'pen', 5, 1], ['S2', 'ink', 9, 4]),
      books(['S1', 'pen', 7, 3], ['S1', 'ink', 6, 2], ['S2', 'pen', 5, 2], ['S2', 'ink', 0, 0]),
    );
    expect(compared).toBe(4);
    expect(sides(differences)).toEqual([
      ['onHandQty', 'S1', 'ink', null, 4, 6],
      ['moveSeq', 'S2', 'pen', null, 1, 2],
      ['onHandQty', 'S2', 'ink', null, 9, 0],
      ['moveSeq', 'S2', 'ink', null, 4, 0],
    ]);
  });

  it('a side that is not there is nothing, and a row made before its first use is none', () => {
    const { compared, differences } = compareBooks(
      books(['S1', 'pen', 7, 3]),
      books(['S1', 'ink', 6, 1], ['S1', 'glue', 0, 0]),
    );
    expect(compared).toBe(3);
    expect(sides(differences)).toEqual([
      ['onHandQty', 'S1', 'pen', null, 7, 0],
      ['moveSeq', 'S1', 'pen', null, 3, 0],
      ['onHandQty', 'S1', 'ink', null, 0, 6],
      ['moveSeq', 'S1', 'ink', null, 0, 1],
    ]);
  });
});

describe('a posted document and its movements', () => {
  const posted = {
    ...{ id: 'D1', number: 'ADJ-2026-000001', warehouseId: 'S1' },
    lines: [
      { lineId: 'L1', itemId: 'pen', kind: 'adjustmentIn' as const, qty: 5 },
      { lineId: 'L2', itemId: 'ink', kind: 'writeOff' as const, qty: 2 },
    ],
  };
  const leg = (over: Partial<MovedLeg> = {}): MovedLeg => ({
    ...{ docId: 'D1', docNumber: 'ADJ-2026-000001', lineId: 'L1', warehouseId: 'S1' },
    ...{ itemId: 'pen', kind: 'adjustmentIn', direction: 'in', qty: 5, ...over },
  });
  const second = leg({ lineId: 'L2', itemId: 'ink', kind: 'writeOff', direction: 'out', qty: 2 });
  const compare = (legs: readonly MovedLeg[], documents = [posted]) =>
    compareDocuments('stockAdjustment', documents, legs);

  it('agree line by line, each the way that its kind moves', () => {
    expect(compare([leg(), second])).toEqual({ compared: 2, differences: [] });
  });

  it.each([
    ['a line that moved nothing', [second], 2, [['pen', 'S1', 5, 0]]],
    ['a line that moved twice', [leg({ qty: 10 }), second], 2, [['pen', 'S1', 5, 10]]],
    [
      'a line that moved in another store is two',
      [leg({ warehouseId: 'S2' }), second],
      3,
      [
        ['pen', 'S1', 5, 0],
        ['pen', 'S2', 0, 5],
      ],
    ],
    [
      'and so is one of another item',
      [leg({ itemId: 'glue' }), second],
      3,
      [
        ['pen', 'S1', 5, 0],
        ['glue', 'S1', 0, 5],
      ],
    ],
    [
      'and one that went the other way',
      [leg({ direction: 'out' }), second],
      3,
      [
        ['pen', 'S1', 5, 0],
        ['pen', 'S1', 0, 5],
      ],
    ],
    [
      'and one written as of another kind, though it went the same way',
      [leg({ kind: 'openingBalance' }), second],
      3,
      [
        ['pen', 'S1', 5, 0],
        ['pen', 'S1', 0, 5],
      ],
    ],
    ['a movement of no line', [leg(), second, leg({ lineId: 'L9' })], 3, [['pen', 'S1', 0, 5]]],
  ] as const)('%s', (_, legs, compared, expected) => {
    const found = compare(legs);
    expect(found.compared).toBe(compared);
    expect(
      found.differences.map(({ itemId, warehouseId, expected: due, actual }) => [
        ...[itemId, warehouseId, due, actual],
      ]),
    ).toEqual(expected);
    for (const { figure, document } of found.differences) {
      expect([figure, document]).toEqual([
        'movedQty',
        { kind: 'stockAdjustment', id: 'D1', number: 'ADJ-2026-000001' },
      ]);
    }
  });

  it('a movement whose document is not posted is named by the number that it cites', () => {
    const stray = leg({ docId: 'D9', docNumber: 'ADJ-2026-000009' });
    const { compared, differences } = compare([stray], []);
    expect(compared).toBe(1);
    expect(differences).toEqual([
      {
        ...{ figure: 'movedQty', warehouseId: 'S1', itemId: 'pen', expected: 0, actual: 5 },
        document: { kind: 'stockAdjustment', id: 'D9', number: 'ADJ-2026-000009' },
      },
    ]);
  });

  it('a movement that cites another document is not its own, though it cites its line', () => {
    const { compared, differences } = compare([leg({ docId: 'D9' }), second]);
    expect(compared).toBe(3);
    expect(sides(differences)).toEqual([
      ['movedQty', 'S1', 'pen', 'D1', 5, 0],
      ['movedQty', 'S1', 'pen', 'D9', 0, 5],
    ]);
  });

  it('a line that moves nothing is compared, and may have no movement', () => {
    const service = { ...posted, lines: [{ ...posted.lines[0], qty: 0 }] } as typeof posted;
    expect(compare([], [service])).toEqual({ compared: 1, differences: [] });
    expect(compare([leg()], [service]).differences).toHaveLength(1);
  });
});

describe('a line’s counter', () => {
  it('is what the documents that move it add up to, and nothing where none does', () => {
    const line = (lineId: string, counted: number) => ({ lineId, itemId: 'pen', counted });
    const { compared, differences } = compareCounters(
      { kind: 'purchaseOrder', figure: 'receivedQty' },
      [
        { id: 'P1', number: 'PO-2026-000001', lines: [line('L1', 5), line('L2', 0)] },
        { id: 'P2', number: null, lines: [line('L3', 4), line('L4', 1)] },
      ],
      new Map([
        ['L1', 5],
        ['L3', 6],
      ]),
    );
    expect(compared).toBe(4);
    expect(differences).toEqual([
      {
        ...{ figure: 'receivedQty', warehouseId: null, itemId: 'pen', expected: 6, actual: 4 },
        document: { kind: 'purchaseOrder', id: 'P2', number: null },
      },
      {
        ...{ figure: 'receivedQty', warehouseId: null, itemId: 'pen', expected: 0, actual: 1 },
        document: { kind: 'purchaseOrder', id: 'P2', number: null },
      },
    ]);
  });
});

it.each(['purchaseRequest', 'materialRequest'] as const)(
  'a request that should have closed is approved, where closed was expected: %s',
  (kind) => {
    expect(leftOpen(kind)({ id: 'R1', number: 'N-1' })).toEqual({
      ...{ figure: 'status', warehouseId: null, itemId: null },
      document: { kind, id: 'R1', number: 'N-1' },
      ...{ expected: 'closed', actual: 'approved' },
    });
  },
);

it('they are told by the document’s number, or by the store’s code and then the item’s', () => {
  const of = (
    document: AdministrationStockDifferenceDto['document'],
    store: string | null,
    item: string | null,
  ): AdministrationStockDifferenceDto => ({
    ...{ figure: 'onHandQty', document, expected: 0, actual: 1 },
    warehouse: { id: '1', code: store, name: null },
    item: { id: '2', code: item, name: null },
  });
  const codes = (rows: readonly AdministrationStockDifferenceDto[]) =>
    [...rows]
      .sort(inReportOrder)
      .map(({ document, warehouse, item }) => [
        ...[document?.number ?? document?.id, warehouse?.code, item?.code].filter(Boolean),
      ]);
  expect(
    codes([of(null, 'S2', 'A'), of(null, 'S1', 'B'), of(null, 'S1', 'A'), of(null, null, 'Z')]),
  ).toEqual([['Z'], ['S1', 'A'], ['S1', 'B'], ['S2', 'A']]);
  const paper = (number: string | null, id = 'x') => ({
    kind: 'goodsReceipt' as const,
    id,
    number,
  });
  expect(
    codes([
      // Its id is the earlier: a draft takes its number as it is posted.
      of(paper('GRN-2026-000010', 'c'), 'S1', 'A'),
      of(paper('GRN-2026-000002', 'd'), 'S2', 'A'),
      of(paper(null, 'b'), 'S1', 'A'),
      of(paper(null, 'a'), 'S1', 'A'),
    ]),
  ).toEqual([
    ['a', 'S1', 'A'],
    ['b', 'S1', 'A'],
    ['GRN-2026-000002', 'S2', 'A'],
    ['GRN-2026-000010', 'S1', 'A'],
  ]);
});
