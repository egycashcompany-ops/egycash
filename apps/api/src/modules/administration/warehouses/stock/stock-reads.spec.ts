// What the stock's two lists and their files ask of the database (P5 plan §7.14, §8.3), read off the calls to
// it: that a file asks exactly what its list does, in its order and with no page; that what a file names is
// asked of the same rows; that the reader's scope is asked first of all; and that a read of everything a
// filter finds is given a limit, and may sort on the disk. What each of them finds is
// `administration-stock.spec.ts`'s, on a real database.
import { type PipelineStage, Types } from 'mongoose';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { branchScopeMatch } from '../../../../shared/base/branch-scope';
import type { ScopeSelector } from '../../../../shared/types';
import { AdministrationStockBalanceModel } from './stock-balance.model';
import { AdministrationStockMovementModel } from './stock-movement.model';
import {
  listStockBalances,
  listStockMovements,
  stockBalancesToExport,
  stockMovementsToExport,
} from './stock-reads';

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
/** A minute at most, and the server's disk for what its memory does not hold: decided for every file. */
const HELD = { maxTimeMS: 60_000, allowDiskUse: true };
const PAGE = { page: 3, pageSize: 20 };

/** A query or a pipeline that keeps what it was told, and answers `rows`. */
const asked = (rows: unknown) => {
  const said: [string, ...unknown[]][] = [];
  const query: object = new Proxy(
    {},
    {
      get: (_, name: string) =>
        name === 'exec'
          ? async () => rows
          : (...args: unknown[]) => {
              said.push([name, ...args]);
              return name === 'cursor' ? 'the cursor' : query;
            },
    },
  );
  return { said, query };
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the balances', () => {
  /** The last read: its stages, and what was said on it. */
  let stages: PipelineStage[] = [];
  let said: [string, ...unknown[]][] = [];
  const answers = (rows: unknown) =>
    vi.spyOn(AdministrationStockBalanceModel, 'aggregate').mockImplementation(((
      sent: PipelineStage[],
    ) => {
      const one = asked(rows);
      [stages, said] = [sent, one.said];
      return one.query;
    }) as never);
  const named = (stage: PipelineStage | undefined) => Object.keys(stage ?? {})[0];

  beforeEach(() => {
    answers([]);
  });

  const ALL = {
    warehouseId: [STORE],
    itemId: PEN,
    categoryIds: [OFFICE],
    level: 'low',
    search: 'قلم',
  } as const;

  it.each([
    ['no filter', {}],
    ['every filter', ALL],
    ['what is out', { level: 'out' }],
  ] as const)(
    'are the list’s own rows in a file, in its order and with no page: %s',
    async (_, filters) => {
      await listStockBalances(filters as never, PAGE, scope);
      const list = stages;
      expect(list.map(named).slice(-2)).toEqual(['$sort', '$facet']);
      const { $facet } = list.at(-1) as PipelineStage.Facet;
      const page = $facet.items?.at(-1) as PipelineStage.Project;

      expect(stockBalancesToExport(filters as never, scope).cursor()).toBe('the cursor');
      const file = stages;
      // What the item is filed under is the file's alone.
      expect(Object.keys(page.$project)).not.toContain('item.categoryId');
      expect(file.at(-1)).toEqual({ $project: { ...page.$project, 'item.categoryId': 1 } });
      expect(file.slice(0, -1)).toEqual(list.slice(0, -1));
      // Which code goes first is the order of the keys, which an equality of objects does not see.
      const { $sort } = file.at(-2) as PipelineStage.Sort;
      expect(Object.keys($sort)).toEqual(['item.code', 'warehouse.code']);
      expect(file.map(named)).not.toContain('$limit');
      // First of all, before a join: the reader's scope, and a row that has moved.
      const { $match: first } = file[0] as PipelineStage.Match;
      expect(first.$and?.slice(0, 2)).toEqual([
        branchScopeMatch(scope),
        { lastMovementAt: { $ne: null } },
      ]);
      expect(said).toEqual([['option', HELD], ['cursor']]);
    },
  );

  it('name each store with its branch, each item, its unit and its category once, of the rows the file holds', async () => {
    const refs = {
      warehouses: [{ id: id(STORE), branchId: id(CAIRO) }],
      itemIds: [id(PEN)],
      unitIds: [id(PEN)],
      categoryIds: [id(OFFICE)],
    };
    answers([refs]);
    const file = stockBalancesToExport(ALL as never, scope);
    file.cursor();
    const rows = stages;
    expect(await file.refs()).toBe(refs);
    // The same rows: all that comes before the file's order and its columns.
    expect(stages.slice(0, -1)).toEqual(rows.slice(0, -2));
    expect(stages.at(-1)).toEqual({
      $group: {
        _id: null,
        warehouses: { $addToSet: { id: '$warehouseId', branchId: '$branchId' } },
        itemIds: { $addToSet: '$itemId' },
        unitIds: { $addToSet: '$item.unitId' },
        categoryIds: { $addToSet: '$item.categoryId' },
      },
    });
    answers([]);
    expect(await stockBalancesToExport({}, scope).refs()).toEqual({
      warehouses: [],
      itemIds: [],
      unitIds: [],
      categoryIds: [],
    });
  });
});

describe('the movements', () => {
  const days = { from: '2026-08-01', to: '2026-08-31' };
  const filters = {
    ...days,
    warehouseId: STORE,
    itemId: PEN,
    kinds: ['writeOff' as const],
    search: 'ADJ-2026',
  };

  it('are the list’s own rows in a file, in its order and with no page, and a file names what they name', async () => {
    const reads = {
      find: asked([]),
      countDocuments: asked(0),
      distinct: asked([id(SALEM)]),
    };
    const find = vi
      .spyOn(AdministrationStockMovementModel, 'find')
      .mockReturnValue(reads.find.query as never);
    vi.spyOn(AdministrationStockMovementModel, 'countDocuments').mockReturnValue(
      reads.countDocuments.query as never,
    );
    const distinct = vi
      .spyOn(AdministrationStockMovementModel, 'distinct')
      .mockReturnValue(reads.distinct.query as never);

    await listStockMovements(filters, PAGE, scope);
    const [listed] = find.mock.lastCall ?? [];
    const order = reads.find.said.find(([call]) => call === 'sort');
    expect(order?.map((said) => JSON.stringify(said))).toEqual(['"sort"', '{"at":-1,"_id":-1}']);
    reads.find.said.length = 0;

    const file = stockMovementsToExport(filters, scope);
    expect(file.cursor()).toBe('the cursor');
    const [found] = find.mock.lastCall ?? [];
    expect(found).toEqual(listed);
    expect(reads.find.said).toEqual([order, ['setOptions', HELD], ['lean'], ['cursor']]);
    expect(JSON.stringify(reads.find.said[0])).toBe(JSON.stringify(order));
    // Of the reader's branches, and the whole of the last day: Cairo's August ends at 21:00 UTC.
    expect(found).toMatchObject({
      $and: [
        { isDeleted: false },
        branchScopeMatch(scope),
        {
          at: {
            $gte: new Date('2026-07-31T21:00:00.000Z'),
            $lt: new Date('2026-08-31T21:00:00.000Z'),
          },
        },
      ],
    });

    expect(await file.refs()).toEqual({
      warehouseIds: [SALEM],
      itemIds: [SALEM],
      userIds: [SALEM],
    });
    expect(distinct.mock.calls).toEqual([
      ['warehouseId', found],
      ['itemId', found],
      ['byUserId', found],
    ]);
    // And the documents of one kind, among the same rows.
    expect(await file.documents('stockIssue')).toEqual([SALEM]);
    expect(distinct.mock.lastCall).toEqual([
      'source.docId',
      { $and: [found, { 'source.docType': 'stockIssue' }] },
    ]);
  });
});
