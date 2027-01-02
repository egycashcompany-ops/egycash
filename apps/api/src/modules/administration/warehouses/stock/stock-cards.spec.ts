// The two cards (P5 plan §7.13, §12.1; design §14.6). The balance that an item's card carries: from the
// opening, over every row of the range, to the closing; and that a page picks rows out of a card whose figures
// it cannot move. Then what each card asks of the ledger, read off the calls to it: the range cut on Cairo's
// days, which a summer lengthens and shortens; the order of one store and of several; the reader's scope
// before all else; and a limit on a read of everything. What those reads find, and that both cards agree, is
// asked on a real database.
import { type PipelineStage, Types } from 'mongoose';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { branchScopeMatch } from '../../../../shared/base/branch-scope';
import type { ScopeSelector } from '../../../../shared/types';
import {
  cardRowsOn,
  foldItemCard,
  itemCardOpening,
  itemCardRows,
  listWarehouseCard,
} from './stock-cards';
import { AdministrationStockMovementModel } from './stock-movement.model';

const came = (qty: number) => ({ direction: 'in' as const, qty });
const went = (qty: number) => ({ direction: 'out' as const, qty });

describe('the balance carried over a card', () => {
  it('closes as it opened where nothing moved', () => {
    expect(foldItemCard(0, [])).toEqual({ openingQty: 0, rows: [], closingQty: 0 });
    expect(foldItemCard(7, [])).toEqual({ openingQty: 7, rows: [], closingQty: 7 });
  });

  it('says after each movement what was on hand just after it, and closes with the last', () => {
    expect(foldItemCard(5, [came(3)])).toEqual({
      openingQty: 5,
      rows: [{ direction: 'in', qty: 3, after: 8 }],
      closingQty: 8,
    });
    const card = foldItemCard(4, [came(10), went(6), went(8), came(1)]);
    expect(card.rows.map(({ after }) => after)).toEqual([14, 8, 0, 1]);
    expect(card).toMatchObject({ openingQty: 4, closingQty: 1 });
  });

  it('keeps each row as the ledger wrote it, in the order it was given', () => {
    const rows = [
      { id: 'b', ...came(2) },
      { id: 'a', ...went(2) },
    ];
    const card = foldItemCard(0, rows);
    expect(card.rows).toEqual([
      { id: 'b', direction: 'in', qty: 2, after: 2 },
      { id: 'a', direction: 'out', qty: 2, after: 0 },
    ]);
    // The rows it was handed say no balance after it.
    expect(rows[0]).not.toHaveProperty('after');
  });

  it('corrects nothing: an `out` met before the `in` it rests on passes below nought (design §14.6)', () => {
    const card = foldItemCard(0, [went(3), came(5)]);
    expect(card.rows.map(({ after }) => after)).toEqual([-3, 2]);
    expect(card.closingQty).toBe(2);
  });
});

describe('a page of a card', () => {
  const moved = Array.from({ length: 23 }, (_, at) => (at % 3 === 2 ? went(at) : came(at + 1)));
  const card = foldItemCard(9, moved);

  it('picks its rows out of the whole, and no balance changes with the page or its size', () => {
    for (const pageSize of [1, 5, 10, 23, 100]) {
      const pages = Array.from({ length: Math.ceil(23 / pageSize) }, (_, at) =>
        cardRowsOn(card.rows, { page: at + 1, pageSize }),
      );
      expect(pages.flat(), String(pageSize)).toEqual(card.rows);
      expect(Math.max(...pages.map(({ length }) => length))).toBe(Math.min(pageSize, 23));
    }
    expect(card.closingQty).toBe(card.rows.at(-1)?.after);
  });

  it('is empty past the last, and is all of it for a file', () => {
    expect(cardRowsOn(card.rows, { page: 4, pageSize: 10 })).toEqual([]);
    expect(cardRowsOn(card.rows, null)).toEqual(card.rows);
  });
});

const [CAIRO, STORE, PEN, OFFICE, SALEM] = [
  '64a0000000000000000000b1',
  '64a0000000000000000000d1',
  '64a0000000000000000000c1',
  '64a0000000000000000000a7',
  '64a000000000000000000011',
];
const id = (hex: string) => new Types.ObjectId(hex);
const scope: ScopeSelector = {
  scope: 'branch',
  userId: SALEM,
  branchId: CAIRO,
  departmentId: null,
  sectionId: null,
};
/** A minute at most, and the server's disk for what its memory does not hold. */
const HELD = { maxTimeMS: 60_000, allowDiskUse: true };
/** What went out counts below nought, by the direction the row says and by nothing else. */
const SIGNED = { $cond: [{ $eq: ['$direction', 'in'] }, '$qty', { $multiply: ['$qty', -1] }] };

/** What was said of the ledger, call by call; it answers `rows`. */
const asked = (rows: unknown) => {
  const said: [string, ...unknown[]][] = [];
  const query: object = new Proxy(
    {},
    {
      get:
        (_, name: string) =>
        (...args: unknown[]) => {
          if (name === 'exec') return Promise.resolve(rows);
          said.push([name, ...args]);
          return query;
        },
    },
  );
  const taking = (first: string) => (sent: unknown) => {
    said.push([first, sent]);
    return query as never;
  };
  vi.spyOn(AdministrationStockMovementModel, 'aggregate').mockImplementation(taking('aggregate'));
  vi.spyOn(AdministrationStockMovementModel, 'find').mockImplementation(taking('find') as never);
  return said;
};
/** The filter of a read, its live rows and its reader's scope first of all. */
const scoped = (of: object) => ({ $and: [{ isDeleted: false }, branchScopeMatch(scope), of] });

afterEach(() => {
  vi.restoreAllMocks();
});

describe('what an item’s card asks of the ledger', () => {
  const days = { from: '2026-12-01', to: '2026-12-31' };
  const ofStore = { itemId: id(PEN), warehouseId: id(STORE), bucket: 'onHand' };

  it('its opening is all that moved before the range, in the store it is of, within the reader’s scope', async () => {
    const said = asked([{ qty: 7 }]);
    expect(await itemCardOpening({ itemId: PEN, warehouseId: STORE, ...days }, scope)).toBe(7);
    expect(said).toEqual([
      [
        'aggregate',
        [
          {
            // Before the first instant of the range, and never at it: that movement is a row of the card.
            $match: scoped({ ...ofStore, at: { $lt: new Date('2026-11-30T22:00:00.000Z') } }),
          },
          { $group: { _id: null, qty: { $sum: SIGNED } } },
        ],
      ],
      ['option', HELD],
    ]);
  });

  it('…of every store within reach where it is of none, and nothing where nothing moved before', async () => {
    const said = asked([]);
    expect(await itemCardOpening({ itemId: PEN, ...days }, scope)).toBe(0);
    const [, stages] = said[0] as [string, PipelineStage.Match[]];
    expect(stages[0]?.$match).toEqual(
      scoped({
        itemId: id(PEN),
        bucket: 'onHand',
        at: { $lt: new Date('2026-11-30T22:00:00.000Z') },
      }),
    );
  });

  it('…and is nought, unasked, where the card begins with the item’s first movement', async () => {
    const said = asked([{ qty: 7 }]);
    expect(await itemCardOpening({ itemId: PEN, warehouseId: STORE }, scope)).toBe(0);
    expect(await itemCardOpening({ itemId: PEN, warehouseId: STORE, to: days.to }, scope)).toBe(0);
    expect(said).toEqual([]);
  });

  it('its rows are the range whole, with no page and no cost, in the order they happened to one store', async () => {
    const said = asked(['a row']);
    expect(await itemCardRows({ itemId: PEN, warehouseId: STORE, ...days }, scope)).toEqual([
      'a row',
    ]);
    expect(said).toEqual([
      [
        'find',
        scoped({
          ...ofStore,
          at: {
            $gte: new Date('2026-11-30T22:00:00.000Z'),
            $lt: new Date('2026-12-31T22:00:00.000Z'),
          },
        }),
      ],
      ['sort', { moveSeq: 1 }],
      [
        'select',
        {
          ...{ warehouseId: 1, branchId: 1, kind: 1, direction: 1, qty: 1, source: 1, at: 1 },
          ...{ reasonCode: 1, reason: 1 },
        },
      ],
      ['setOptions', HELD],
      ['lean'],
    ]);
  });

  it('…and over several stores by their time, which share no sequence', async () => {
    const said = asked([]);
    await itemCardRows({ itemId: PEN, ...days }, scope);
    expect(said[0]?.[1]).toMatchObject({ $and: [{}, {}, { itemId: id(PEN), bucket: 'onHand' }] });
    expect(JSON.stringify(said[0])).not.toContain('warehouseId');
    // Which comes first is the order of the keys, which an equality of objects does not see.
    expect(JSON.stringify(said[1])).toBe('["sort",{"at":1,"createdAt":1,"_id":1}]');
  });

  it.each([
    ['its first movement on', { from: '2026-12-01' }, { $gte: '2026-11-30T22:00:00.000Z' }],
    ['its first movement to a day', { to: '2026-12-31' }, { $lt: '2026-12-31T22:00:00.000Z' }],
  ])(
    'a store’s card with one end alone is cut there and nowhere else: %s',
    async (_, range, at) => {
      const said = asked([]);
      await itemCardRows({ itemId: PEN, warehouseId: STORE, ...range }, scope);
      const [, { $and }] = said[0] as [string, { $and: { at?: unknown }[] }];
      expect(JSON.parse(JSON.stringify($and[2]?.at))).toEqual(at);
    },
  );

  it('a store’s card with no range is its whole history', async () => {
    const said = asked([]);
    await itemCardRows({ itemId: PEN, warehouseId: STORE }, scope);
    expect(said[0]).toEqual(['find', scoped(ofStore)]);
  });

  it.each([
    // Cairo's clocks go forward at the 24th's first instant, and back at the end of the 29th of October.
    ['the day before summer', '2026-04-23', '2026-04-22T22:00:00.000Z', '2026-04-23T22:00:00.000Z'],
    ['its first day', '2026-04-24', '2026-04-23T22:00:00.000Z', '2026-04-24T21:00:00.000Z'],
    ['a month’s last, in it', '2026-08-31', '2026-08-30T21:00:00.000Z', '2026-08-31T21:00:00.000Z'],
    ['its last', '2026-10-29', '2026-10-28T21:00:00.000Z', '2026-10-29T22:00:00.000Z'],
    ['the day after', '2026-10-30', '2026-10-29T22:00:00.000Z', '2026-10-30T22:00:00.000Z'],
    ['a winter’s day', '2026-12-31', '2026-12-30T22:00:00.000Z', '2026-12-31T22:00:00.000Z'],
  ])(
    'a day is Cairo’s, on both cards and at both of its ends: %s',
    async (_, day, begins, ends) => {
      const range = { from: day, to: day };
      const [start, end] = [new Date(begins), new Date(ends)];
      const opening = asked([]);
      await itemCardOpening({ itemId: PEN, ...range }, scope);
      const [, [{ $match: before } = { $match: {} }]] = opening[0] as [
        string,
        PipelineStage.Match[],
      ];
      expect(before).toMatchObject({ $and: [{}, {}, { at: { $lt: start } }] });

      const rows = asked([]);
      await itemCardRows({ itemId: PEN, ...range }, scope);
      expect(rows[0]?.[1]).toMatchObject({ $and: [{}, {}, { at: { $gte: start, $lt: end } }] });

      const store = asked([]);
      await listWarehouseCard({ warehouseId: STORE, ...range }, null, scope);
      const [, [upTo, sums]] = store[0] as [string, [PipelineStage.Match, PipelineStage.Group]];
      expect(upTo.$match).toMatchObject({ $and: [{}, {}, { at: { $lt: end } }] });
      expect(sums.$group).toMatchObject({
        openingQty: { $sum: { $cond: [{ $lt: ['$at', start] }, SIGNED, 0] } },
      });
    },
  );
});

describe('what a store’s card asks of the ledger', () => {
  const filters = { warehouseId: STORE, from: '2026-12-01', to: '2026-12-31' };
  const START = new Date('2026-11-30T22:00:00.000Z');
  const inRange = (field: string, value: string) => ({
    $sum: {
      $cond: [{ $and: [{ $gte: ['$at', START] }, { $eq: [`$${field}`, value] }] }, '$qty', 0],
    },
  });
  const FOUND = [
    {
      $match: scoped({
        warehouseId: id(STORE),
        bucket: 'onHand',
        // Whatever moved by the range's end: an item that moved before the range alone has its row.
        at: { $lt: new Date('2026-12-31T22:00:00.000Z') },
      }),
    },
    {
      $group: {
        _id: '$itemId',
        openingQty: { $sum: { $cond: [{ $lt: ['$at', START] }, SIGNED, 0] } },
        inQty: inRange('direction', 'in'),
        outQty: inRange('direction', 'out'),
        openingBalance: inRange('kind', 'openingBalance'),
        goodsReceipt: inRange('kind', 'goodsReceipt'),
        supplierReturn: inRange('kind', 'supplierReturn'),
        issue: inRange('kind', 'issue'),
        issueReturn: inRange('kind', 'issueReturn'),
        adjustmentIn: inRange('kind', 'adjustmentIn'),
        adjustmentOut: inRange('kind', 'adjustmentOut'),
        writeOff: inRange('kind', 'writeOff'),
      },
    },
    {
      $lookup: {
        ...{ from: 'administration_items', localField: '_id', foreignField: '_id', as: 'item' },
      },
    },
    { $unwind: '$item' },
    { $sort: { 'item.code': 1 } },
  ];
  const SAID = {
    $project: {
      ...{ _id: 0, itemId: '$_id' },
      ...{ 'item.code': 1, 'item.name': 1, 'item.unitId': 1, 'item.categoryId': 1 },
      ...{ openingQty: 1, inQty: 1, outQty: 1 },
      byKind: {
        ...{ openingBalance: '$openingBalance', goodsReceipt: '$goodsReceipt' },
        ...{ supplierReturn: '$supplierReturn', issue: '$issue', issueReturn: '$issueReturn' },
        ...{
          adjustmentIn: '$adjustmentIn',
          adjustmentOut: '$adjustmentOut',
          writeOff: '$writeOff',
        },
      },
    },
  };
  const NONE = {
    ...{ openingBalance: 0, goodsReceipt: 0, supplierReturn: 0, issue: 0, issueReturn: 0 },
    ...{ adjustmentIn: 0, adjustmentOut: 0, writeOff: 0 },
  };

  it('is every item by its code, what came before the range apart from what came in it, all of them for a file', async () => {
    const said = asked([]);
    await listWarehouseCard(filters, null, scope);
    expect(said).toEqual([
      ['aggregate', [...FOUND, SAID]],
      ['option', HELD],
    ]);
  });

  it('…and a page of them for the screen, counted whole', async () => {
    const row = { itemId: id(PEN), openingQty: 5, inQty: 0, outQty: 0, byKind: NONE };
    const said = asked([{ items: [row], total: [{ count: 41 }] }]);
    const card = await listWarehouseCard(filters, { page: 3, pageSize: 20 }, scope);
    expect(said).toEqual([
      [
        'aggregate',
        [
          ...FOUND,
          {
            $facet: {
              items: [{ $skip: 40 }, { $limit: 20 }, SAID],
              total: [{ $count: 'count' }],
            },
          },
        ],
      ],
      ['option', HELD],
    ]);
    expect([card.rows.length, card.totalItems]).toEqual([1, 41]);
    asked([{ items: [], total: [] }]);
    expect(await listWarehouseCard(filters, { page: 1, pageSize: 20 }, scope)).toEqual({
      ...{ rows: [], totalItems: 0 },
    });
  });

  it('is of the categories it is handed, and of nothing where it is handed none of them', async () => {
    for (const categoryIds of [[OFFICE, SALEM], []]) {
      const said = asked([]);
      await listWarehouseCard({ ...filters, categoryIds }, null, scope);
      const stages = said[0]?.[1] as PipelineStage[];
      // Once the item is joined, which alone says its category.
      expect(stages[4]).toEqual({ $match: { 'item.categoryId': { $in: categoryIds.map(id) } } });
      expect(stages.filter((_, at) => at !== 4)).toEqual([...FOUND, SAID]);
    }
  });

  it('closes each item with its opening, what came in and less what went out, and tells the kinds that moved it', async () => {
    const pen = { itemId: id(PEN), item: { code: 'ITM-1' }, openingQty: 5, inQty: 21, outQty: 9 };
    asked([
      { ...pen, byKind: { ...NONE, goodsReceipt: 20, adjustmentIn: 1, writeOff: 9 } },
      // It moved before the range alone.
      { ...pen, openingQty: 3, inQty: 0, outQty: 0, byKind: NONE },
    ]);
    expect(await listWarehouseCard(filters, null, scope)).toEqual({
      rows: [
        { ...pen, byKind: { goodsReceipt: 20, adjustmentIn: 1, writeOff: 9 }, closingQty: 17 },
        { ...pen, openingQty: 3, inQty: 0, outQty: 0, byKind: {}, closingQty: 3 },
      ],
      totalItems: 2,
    });
  });
});
