// The ledger's side of the integrity report (P5 plan §7.15), read off the calls to the database: a balance and
// its movements asked over the same pairs, of every store or of one, or of those that a transaction reads
// again; and what the movements of a document add up to. What they find is the integration suite's.
import { type PipelineStage, Types, type ClientSession } from 'mongoose';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { pairKey } from './stock-balance.data';
import { AdministrationStockBalanceModel } from './stock-balance.model';
import {
  booksOfBalances,
  booksOfMovements,
  documentsThatMoved,
  legsOfDocuments,
} from './stock-ledger-sums';
import { AdministrationStockMovementModel } from './stock-movement.model';

const id = (n: number): Types.ObjectId => new Types.ObjectId(n.toString(16).padStart(24, '0'));
const [STORE, OTHER, PEN] = [id(1), id(2), id(11)];
const session = {} as ClientSession;
const HELD = { maxTimeMS: 60_000, allowDiskUse: true };
const MOVEMENTS = { isDeleted: false, bucket: 'onHand' };
const SIGNED = { $cond: [{ $eq: ['$direction', 'in'] }, '$qty', { $multiply: ['$qty', -1] }] };

/** What was said of the last query, which answers `rows`. */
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
          return name === 'cursor' ? 'the cursor' : query;
        },
    },
  );
  const taking = (first: string) => (sent: unknown) => {
    said.push([first, sent]);
    return query as never;
  };
  vi.spyOn(AdministrationStockMovementModel, 'aggregate').mockImplementation(taking('aggregate'));
  vi.spyOn(AdministrationStockBalanceModel, 'find').mockImplementation(taking('find') as never);
  return said;
};
const matched = (said: readonly [string, ...unknown[]][]): unknown => {
  const [first, sent] = said[0] ?? [];
  return first === 'find' ? sent : (sent as PipelineStage.Match[])[0]?.$match;
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('what a store has of an item', () => {
  const book = { onHandQty: 7, moveSeq: 3 };
  const BOOKS = [
    [pairKey(STORE, PEN), { warehouseId: String(STORE), itemId: String(PEN), ...book }],
  ];

  it('is, by its movements, their sum and how many they are', async () => {
    const said = asked([{ _id: { warehouseId: STORE, itemId: PEN }, ...book }]);
    expect([...(await booksOfMovements({}))]).toEqual(BOOKS);
    expect(said).toEqual([
      [
        'aggregate',
        [
          { $match: MOVEMENTS },
          {
            $group: {
              _id: { warehouseId: '$warehouseId', itemId: '$itemId' },
              onHandQty: { $sum: SIGNED },
              moveSeq: { $sum: 1 },
            },
          },
        ],
      ],
      ['option', HELD],
      ['session', null],
    ]);
  });

  it('is, by its row, what the row says', async () => {
    const said = asked([{ _id: id(9), warehouseId: STORE, itemId: PEN, ...book }]);
    expect([...(await booksOfBalances({}))]).toEqual(BOOKS);
    expect(said).toEqual([
      ['find', {}],
      ['select', { warehouseId: 1, itemId: 1, onHandQty: 1, moveSeq: 1 }],
      ['session', null],
      ['setOptions', HELD],
      ['lean'],
    ]);
  });

  it.each([
    ['movements', booksOfMovements, MOVEMENTS],
    ['balances', booksOfBalances, {}],
  ] as const)(
    'is asked of one store, and of the pairs a transaction names: %s',
    async (_, books, all) => {
      let said = asked([]);
      await books({ warehouseId: String(STORE) });
      expect(matched(said)).toEqual({ ...all, warehouseId: STORE });

      said = asked([]);
      await books({ keys: [pairKey(STORE, PEN), pairKey(OTHER, PEN)], session });
      expect(matched(said)).toEqual({
        ...all,
        $or: [
          { warehouseId: STORE, itemId: PEN },
          { warehouseId: OTHER, itemId: PEN },
        ],
      });
      expect(said).toContainEqual(['session', session]);
    },
  );
});

describe('what a document moved', () => {
  const RECEIPT = id(21);

  it('is added up by its line, the store, the item, the kind and the direction', async () => {
    const of = {
      ...{ docId: RECEIPT, lineId: id(31), warehouseId: STORE, itemId: PEN },
      ...{ kind: 'goodsReceipt', direction: 'in' },
    };
    const said = asked([{ _id: of, docNumber: 'GRN-2026-000001', qty: 12 }]);
    expect(await legsOfDocuments('goodsReceipt', [String(RECEIPT)], session)).toEqual([
      {
        ...{ docId: String(RECEIPT), docNumber: 'GRN-2026-000001', lineId: String(id(31)) },
        ...{ warehouseId: String(STORE), itemId: String(PEN) },
        ...{ kind: 'goodsReceipt', direction: 'in', qty: 12 },
      },
    ]);
    expect(said).toEqual([
      [
        'aggregate',
        [
          {
            $match: {
              ...MOVEMENTS,
              'source.docType': 'goodsReceipt',
              'source.docId': { $in: [RECEIPT] },
            },
          },
          {
            $group: {
              _id: {
                ...{ docId: '$source.docId', lineId: '$source.lineId' },
                ...{ warehouseId: '$warehouseId', itemId: '$itemId' },
                ...{ kind: '$kind', direction: '$direction' },
              },
              docNumber: { $first: '$source.docNumber' },
              qty: { $sum: '$qty' },
            },
          },
        ],
      ],
      ['option', HELD],
      ['session', session],
    ]);
  });

  it('is asked in one store, where the report is of one', async () => {
    const said = asked([]);
    await legsOfDocuments('stockAdjustment', [String(RECEIPT)], null, String(STORE));
    expect(matched(said)).toMatchObject({
      'source.docType': 'stockAdjustment',
      warehouseId: STORE,
    });
  });

  it('each document that moved anything is met once, a row at a time', () => {
    const said = asked([]);
    expect(documentsThatMoved('openingBalance', String(STORE))).toBe('the cursor');
    expect(said).toEqual([
      [
        'aggregate',
        [
          {
            $match: { ...MOVEMENTS, 'source.docType': 'openingBalance', warehouseId: STORE },
          },
          { $group: { _id: '$source.docId' } },
        ],
      ],
      ['option', HELD],
      ['cursor'],
    ]);
  });
});
