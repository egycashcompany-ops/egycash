// The one writer of stock (stock-posting.ts), at the level that needs no database: the filter of each
// leg, what a kind refuses and in what words, the order in which rows are met, and what a posting tells
// afterwards. The balances are a small stand-in that answers the filter it is given, so a guard left out
// of the filter lets a leg through here too. MongoDB's own answer, and the races, are
// `administration-stock.spec.ts`.
import {
  ADMINISTRATION_STOCK_MOVEMENT_KINDS,
  ErrorCodes,
  type AdministrationStockMovementKind,
} from '@ecms/contracts';
import { Types, type ClientSession } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '../../../../shared/errors';

const mocks = vi.hoisted(() => ({
  itemFacts: vi.fn(),
  firstMoved: vi.fn(),
  storeFacts: vi.fn(),
  insertLegs: vi.fn(),
  move: vi.fn(),
  find: vi.fn(),
}));

vi.mock('../../catalog/items/index', () => ({
  itemPostingFactsOf: mocks.itemFacts,
  markItemsFirstMoved: mocks.firstMoved,
}));
vi.mock('../warehouses/index', () => ({ warehousePostingFactsOf: mocks.storeFacts }));
vi.mock('./stock-movement.repository', () => ({
  administrationStockMovementRepository: {
    ensureCollection: vi.fn(),
    insertLegs: mocks.insertLegs,
  },
}));
vi.mock('./stock-balance.model', () => ({
  AdministrationStockBalanceModel: { findOneAndUpdate: mocks.move, find: mocks.find },
}));

const { alreadyMovedRefusal, postStockLegs, shortLines, stockShortageRefusal } =
  await import('./stock-posting');
type Leg = Parameters<typeof postStockLegs>[0][number];

const session = { id: 'the caller’s' } as unknown as ClientSession;
const AT = new Date('2026-12-25T09:00:00.000Z');
const POSTER = new Types.ObjectId();
const PIECE = new Types.ObjectId();
const CARTON = new Types.ObjectId();
const [CAIRO, GIZA] = [new Types.ObjectId(), new Types.ObjectId()];
/** Two of each, in the order their ids sort in: what the rows are met by. */
const [STORE, OTHER_STORE] = [
  new Types.ObjectId('a'.repeat(24)),
  new Types.ObjectId('b'.repeat(24)),
];
const [PEN, PAPER] = [new Types.ObjectId('1'.repeat(24)), new Types.ObjectId('2'.repeat(24))];

interface Row {
  onHandQty: number;
  lastMovementAt: Date | null;
  moveSeq: number;
}
const rows = new Map<string, Row & { warehouseId: Types.ObjectId; itemId: Types.ObjectId }>();
const stand = (warehouseId: Types.ObjectId, itemId: Types.ObjectId, onHandQty: number): void => {
  const moved = onHandQty > 0;
  rows.set(`${String(warehouseId)}:${String(itemId)}`, {
    warehouseId,
    itemId,
    onHandQty,
    lastMovementAt: moved ? new Date('2026-12-01T09:00:00.000Z') : null,
    moveSeq: moved ? 4 : 0,
  });
};
const onHand = (warehouseId: Types.ObjectId, itemId: Types.ObjectId): number | undefined =>
  rows.get(`${String(warehouseId)}:${String(itemId)}`)?.onHandQty;

type Filter = {
  warehouseId: Types.ObjectId;
  itemId: Types.ObjectId;
  onHandQty?: { $gte: number };
  lastMovementAt?: null;
};
type Update = { $inc: { onHandQty: number; moveSeq: number }; $max: { lastMovementAt: Date } };

const items = new Map<string, object>();
const stores = new Map<string, object>();
const item = (id: Types.ObjectId, facts: object = {}): void => {
  items.set(String(id), {
    unitId: PIECE,
    stockTracked: true,
    isActive: true,
    minQty: null,
    ...facts,
  });
};

beforeEach(() => {
  vi.resetAllMocks();
  rows.clear();
  items.clear();
  stores.clear();
  for (const id of [PEN, PAPER]) item(id);
  stores.set(String(STORE), { branchId: CAIRO, isActive: true });
  stores.set(String(OTHER_STORE), { branchId: GIZA, isActive: true });
  for (const store of [STORE, OTHER_STORE]) for (const id of [PEN, PAPER]) stand(store, id, 10);
  const among = (known: Map<string, object>) => async (ids: readonly string[]) =>
    new Map([...known].filter(([id]) => ids.includes(id)));
  mocks.itemFacts.mockImplementation(among(items));
  mocks.storeFacts.mockImplementation(among(stores));
  mocks.move.mockImplementation((filter: Filter, update: Update) => ({
    lean: () => ({
      exec: async () => {
        const key = `${String(filter.warehouseId)}:${String(filter.itemId)}`;
        const row = rows.get(key);
        if (row === undefined) return null;
        if (filter.onHandQty !== undefined && row.onHandQty < filter.onHandQty.$gte) return null;
        if (filter.lastMovementAt === null && row.lastMovementAt !== null) return null;
        const after = {
          ...row,
          onHandQty: row.onHandQty + update.$inc.onHandQty,
          moveSeq: row.moveSeq + update.$inc.moveSeq,
          lastMovementAt: update.$max.lastMovementAt,
        };
        rows.set(key, after);
        return after;
      },
    }),
  }));
  mocks.find.mockImplementation(() => ({
    session: (one: ClientSession | null) => ({
      // The caller's transaction, or none: what is asked before one opens.
      lean: () => ({
        exec: async () => (one === session || one === null ? [...rows.values()] : []),
      }),
    }),
  }));
});

let lineIds: Types.ObjectId[] = [];
const leg = (index: number, changes: Partial<Leg> = {}): Leg => {
  lineIds[index] ??= new Types.ObjectId();
  return {
    index,
    lineId: lineIds[index],
    warehouseId: STORE,
    itemId: PEN,
    itemCode: 'ITEM-000001',
    unitId: PIECE,
    kind: 'goodsReceipt',
    qty: 1,
    reasonCode: null,
    reason: null,
    unitCostMinor: null,
    currency: null,
    ...changes,
  };
};
beforeEach(() => {
  lineIds = [];
});

const SOURCE = {
  docType: 'goodsReceipt',
  docId: new Types.ObjectId(),
  docNumber: 'GRN-2026-000001',
} as const;
const post = (legs: readonly Leg[]) =>
  postStockLegs(legs, SOURCE, { at: AT, byUserId: POSTER }, session);

/** The refusal of a posting: its code, its status and each line it names. */
const refusalOf = async (legs: readonly Leg[]) => {
  const error: unknown = await post(legs).then(
    () => null,
    (thrown: unknown) => thrown,
  );
  expect(error, 'the posting is refused').toBeInstanceOf(AppError);
  const { code, httpStatus, details } = error as AppError;
  return { code, httpStatus, details };
};
const lines = (
  indexes: readonly number[],
  field: string,
  code: string,
  message: unknown = expect.any(String),
) => indexes.map((index) => ({ field: `lines.${String(index)}.${field}`, code, message }));

describe('a leg’s guarded write (ADR-050 decisions 3 and 6)', () => {
  const FILTERS: Record<AdministrationStockMovementKind, object> = {
    openingBalance: { lastMovementAt: null },
    goodsReceipt: {},
    supplierReturn: { onHandQty: { $gte: 3 } },
    issue: { onHandQty: { $gte: 3 } },
    issueReturn: {},
    adjustmentIn: {},
    adjustmentOut: { onHandQty: { $gte: 3 } },
    writeOff: { onHandQty: { $gte: 3 } },
  };

  it.each(ADMINISTRATION_STOCK_MOVEMENT_KINDS)(
    '%s asks its row for what the kind needs',
    async (kind) => {
      if (kind === 'openingBalance') stand(STORE, PEN, 0);
      await post([leg(0, { kind, qty: 3 })]);
      const out = 'onHandQty' in FILTERS[kind];
      expect(mocks.move.mock.calls).toEqual([
        [
          { warehouseId: STORE, itemId: PEN, ...FILTERS[kind] },
          { $inc: { onHandQty: out ? -3 : 3, moveSeq: 1 }, $max: { lastMovementAt: AT } },
          // Never an upsert: a row is made before the transaction, or the posting is refused.
          { returnDocument: 'after', session },
        ],
      ]);
    },
  );

  it('meets the rows by store, then item, then the line’s place', async () => {
    await post([
      leg(0, { warehouseId: OTHER_STORE, itemId: PEN }),
      leg(1, { itemId: PAPER }),
      leg(2, { itemId: PEN, qty: 2 }),
      leg(3, { itemId: PEN, qty: 3 }),
    ]);
    const met = (mocks.move.mock.calls as [Filter, Update][]).map(([filter, update]) => [
      String(filter.warehouseId),
      String(filter.itemId),
      update.$inc.onHandQty,
    ]);
    expect(met).toEqual([
      [String(STORE), String(PEN), 2],
      [String(STORE), String(PEN), 3],
      [String(STORE), String(PAPER), 1],
      [String(OTHER_STORE), String(PEN), 1],
    ]);
  });
});

describe('the movements (P5 plan §6.1)', () => {
  it('are one insert, each with its row’s place in the order, the store’s branch and the line', async () => {
    stand(STORE, PAPER, 0);
    const posted = await post([
      leg(0, { itemId: PAPER, qty: 5, unitCostMinor: 1250, currency: 'EGP' }),
      leg(1, { kind: 'supplierReturn', qty: 2, reasonCode: 'damaged', reason: 'broken' }),
    ]);
    expect(mocks.insertLegs).toHaveBeenCalledTimes(1);
    const [written, inSession] = mocks.insertLegs.mock.calls[0] as [object[], ClientSession];
    expect(inSession).toBe(session);
    const shared = {
      warehouseId: STORE,
      branchId: CAIRO,
      bucket: 'onHand',
      at: AT,
      byUserId: POSTER,
    };
    expect(written).toEqual([
      {
        ...shared,
        itemId: PEN,
        kind: 'supplierReturn',
        direction: 'out',
        qty: 2,
        source: { ...SOURCE, lineId: lineIds[1] },
        moveSeq: 5,
        reasonCode: 'damaged',
        reason: 'broken',
        unitCostMinor: null,
        currency: null,
      },
      {
        ...shared,
        itemId: PAPER,
        kind: 'goodsReceipt',
        direction: 'in',
        qty: 5,
        source: { ...SOURCE, lineId: lineIds[0] },
        moveSeq: 1,
        reasonCode: null,
        reason: null,
        unitCostMinor: 1250,
        currency: 'EGP',
      },
    ]);
    expect(posted.branches).toEqual([String(CAIRO)]);
    expect([...posted.posted].sort()).toEqual(lineIds.map(String).sort());
  });

  it('raise the version of the items that moved for the first time, once, and of no other', async () => {
    stand(STORE, PAPER, 0);
    stand(OTHER_STORE, PAPER, 0);
    await post([
      leg(0, { itemId: PEN }),
      leg(1, { itemId: PAPER }),
      leg(2, { itemId: PAPER }),
      leg(3, { itemId: PAPER, warehouseId: OTHER_STORE }),
    ]);
    expect(mocks.firstMoved.mock.calls).toEqual([[[String(PAPER)], session]]);
  });

  it('answer each branch whose stock moved, once', async () => {
    const { branches } = await post([
      leg(0, { warehouseId: OTHER_STORE }),
      leg(1),
      leg(2, { itemId: PAPER }),
    ]);
    expect(branches).toEqual([String(CAIRO), String(GIZA)]);
  });

  it('are none for goods that no store keeps, and a retired store takes those too (OD-14 C)', async () => {
    item(PEN, { stockTracked: false });
    stores.set(String(STORE), { branchId: CAIRO, isActive: false });
    expect(await post([leg(0)])).toEqual({ branches: [], crossed: [], posted: new Set() });
    expect(mocks.move).not.toHaveBeenCalled();
    expect(mocks.insertLegs).not.toHaveBeenCalled();
  });

  it('are of the kept items alone when a receipt holds both', async () => {
    item(PEN, { stockTracked: false });
    const { posted } = await post([leg(0), leg(1, { itemId: PAPER })]);
    expect([...posted]).toEqual([String(lineIds[1])]);
    expect(onHand(STORE, PEN)).toBe(10);
    expect(onHand(STORE, PAPER)).toBe(11);
  });
});

describe('what refuses a posting (P5 plan §4.4)', () => {
  const REFUSED: Record<'retired' | 'notStocked', readonly AdministrationStockMovementKind[]> = {
    retired: ['openingBalance', 'goodsReceipt'],
    notStocked: ['openingBalance', 'issue', 'adjustmentIn', 'adjustmentOut', 'writeOff'],
  };

  it.each(ADMINISTRATION_STOCK_MOVEMENT_KINDS)('%s of a retired item (OD-70 A)', async (kind) => {
    if (kind === 'openingBalance') stand(STORE, PEN, 0);
    item(PEN, { isActive: false });
    if (!REFUSED.retired.includes(kind)) {
      await post([leg(0, { kind })]);
      expect(mocks.insertLegs).toHaveBeenCalledTimes(1);
      return;
    }
    expect(await refusalOf([leg(0, { kind })])).toEqual({
      code: ErrorCodes.ADMINISTRATION_ITEM_INACTIVE,
      httpStatus: 422,
      details: lines([0], 'itemId', 'inactive'),
    });
  });

  it.each(ADMINISTRATION_STOCK_MOVEMENT_KINDS)('%s of an item no store keeps', async (kind) => {
    if (kind === 'openingBalance') stand(STORE, PEN, 0);
    item(PEN, { stockTracked: false });
    if (!REFUSED.notStocked.includes(kind)) {
      await post([leg(0, { kind })]);
      // A receipt moves nothing; a return of either kind was handed over because its line moved stock
      // when it came, or when it went out.
      expect(mocks.move).toHaveBeenCalledTimes(kind === 'goodsReceipt' ? 0 : 1);
      return;
    }
    expect(await refusalOf([leg(0, { kind })])).toEqual({
      code: ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
      httpStatus: 422,
      details: lines([0], 'itemId', 'notStocked'),
    });
  });

  it.each(ADMINISTRATION_STOCK_MOVEMENT_KINDS)(
    '%s in a unit the item no longer has',
    async (kind) => {
      expect(await refusalOf([leg(0, { kind, unitId: CARTON })])).toEqual({
        code: ErrorCodes.ADMINISTRATION_ITEM_UNIT_CHANGED,
        httpStatus: 409,
        details: lines([0], 'itemId', 'unitChanged'),
      });
    },
  );

  it('asks the unit of a line that moves nothing too: its receipt would store it', async () => {
    item(PEN, { stockTracked: false });
    expect((await refusalOf([leg(0, { unitId: CARTON })])).code).toBe(
      ErrorCodes.ADMINISTRATION_ITEM_UNIT_CHANGED,
    );
  });

  it.each(ADMINISTRATION_STOCK_MOVEMENT_KINDS)('%s in a retired store (OD-70 B)', async (kind) => {
    stores.set(String(STORE), { branchId: CAIRO, isActive: false });
    expect(await refusalOf([leg(0, { kind }), leg(1, { kind, itemId: PAPER })])).toEqual({
      code: ErrorCodes.ADMINISTRATION_WAREHOUSE_INACTIVE,
      httpStatus: 422,
      details: [{ field: 'warehouseId', code: 'inactive', message: expect.any(String) }],
    });
    expect(mocks.move).not.toHaveBeenCalled();
  });

  it('names every line that fails one test, by its place, and the tests in their order', async () => {
    item(PEN, { isActive: false });
    item(PAPER, { isActive: false });
    // Their places in the document, which has other lines that this posting was not handed.
    const both = [leg(2), leg(5, { itemId: PAPER, unitId: CARTON }), leg(7)];
    expect((await refusalOf(both)).details).toEqual(lines([2, 5, 7], 'itemId', 'inactive'));
    item(PEN);
    item(PAPER);
    expect((await refusalOf(both)).details).toEqual(lines([5], 'itemId', 'unitChanged'));
    expect(mocks.move).not.toHaveBeenCalled();
  });

  it('answers 404 for an item or a store that is not there', async () => {
    items.delete(String(PEN));
    expect((await refusalOf([leg(0)])).httpStatus).toBe(404);
    item(PEN);
    stores.delete(String(OTHER_STORE));
    expect((await refusalOf([leg(0), leg(1, { warehouseId: OTHER_STORE })])).httpStatus).toBe(404);
    expect(mocks.move).not.toHaveBeenCalled();
  });

  it('an opening names every item of the document that has moved in the store already', async () => {
    const STAPLER = new Types.ObjectId('3'.repeat(24));
    item(STAPLER);
    stand(STORE, STAPLER, 0);
    const openings = [
      leg(0, { kind: 'openingBalance', itemId: PAPER }),
      leg(1, { kind: 'openingBalance', itemId: STAPLER }),
      leg(2, { kind: 'openingBalance', itemId: PEN }),
    ];
    expect(await refusalOf(openings)).toEqual({
      code: ErrorCodes.ADMINISTRATION_OPENING_BALANCE_NOT_FIRST,
      httpStatus: 422,
      details: lines([0, 2], 'itemId', 'alreadyMoved'),
    });
  });

  it('…and never one that this very opening moved a moment before', async () => {
    stand(STORE, PEN, 0);
    const openings = [
      leg(0, { kind: 'openingBalance', itemId: PEN }),
      leg(1, { kind: 'openingBalance', itemId: PAPER }),
    ];
    expect((await refusalOf(openings)).details).toEqual(lines([1], 'itemId', 'alreadyMoved'));
  });

  it('too little on hand names each short line, with what the lines before it left', async () => {
    stand(STORE, PEN, 5);
    stand(STORE, PAPER, 1);
    const document = [
      leg(1, { kind: 'adjustmentOut', qty: 4 }),
      leg(4, { kind: 'adjustmentOut', qty: 2 }),
      leg(6, { kind: 'writeOff', itemId: PAPER, qty: 3 }),
    ];
    // The pens’ first line took four of the five before the second one missed.
    expect(await refusalOf(document)).toEqual({
      code: ErrorCodes.ADMINISTRATION_INSUFFICIENT_STOCK,
      httpStatus: 422,
      details: [
        ...lines([4], 'qty', 'insufficientStock', '1'),
        ...lines([6], 'qty', 'insufficientStock', '1'),
      ],
    });
    expect(mocks.insertLegs).not.toHaveBeenCalled();
  });

  it('a row that is not there is a conflict, and the next press makes it', async () => {
    rows.delete(`${String(STORE)}:${String(PEN)}`);
    for (const kind of ['goodsReceipt', 'openingBalance', 'writeOff'] as const) {
      expect(await refusalOf([leg(0, { kind })])).toEqual({
        code: ErrorCodes.ADMINISTRATION_STOCK_ROW_NOT_READY,
        httpStatus: 409,
        details: undefined,
      });
    }
  });

  it.each(ADMINISTRATION_STOCK_MOVEMENT_KINDS)(
    '%s keeps a cost or a reason, never both, and a cost only with its currency (decision 9)',
    async (kind) => {
      if (kind === 'openingBalance') stand(STORE, PEN, 0);
      const cost = { unitCostMinor: 1250, currency: 'EGP' };
      const why = { reasonCode: 'damaged', reason: 'broken' };
      const costs = kind === 'openingBalance' || kind === 'goodsReceipt';
      const foreign = costs
        ? [{ reasonCode: 'damaged' }, { reason: 'broken' }]
        : [cost, { currency: 'EGP' }];
      for (const carried of [...foreign, { unitCostMinor: 1250 }]) {
        expect((await refusalOf([leg(0, { kind, ...carried })])).httpStatus).toBe(500);
      }
      expect(mocks.itemFacts).not.toHaveBeenCalled();
      await post([leg(0, { kind, ...(costs ? cost : why) })]);
      expect(mocks.insertLegs).toHaveBeenCalledTimes(1);
    },
  );

  it('reads the items, the stores and the rows on the caller’s session', async () => {
    await refusalOf([leg(0, { kind: 'writeOff', qty: 11 })]);
    expect(mocks.itemFacts).toHaveBeenCalledWith([String(PEN)], session);
    expect(mocks.storeFacts).toHaveBeenCalledWith([String(STORE)], session);
    // The stand-in answers another session nothing, and the refusal above names a row it read.
    expect(mocks.find).toHaveBeenCalledTimes(1);
  });
});

describe('shortLines', () => {
  const key = `${String(STORE)}:${String(PEN)}`;
  const ask = (index: number, kind: AdministrationStockMovementKind, qty: number) => ({
    index,
    kind,
    qty,
    warehouseId: STORE,
    itemId: PEN,
  });

  it('asks each line of what the ones before it left, in and out', () => {
    const document = [
      ask(0, 'adjustmentOut', 3),
      ask(1, 'adjustmentIn', 2),
      ask(2, 'writeOff', 4),
      ask(3, 'adjustmentOut', 1),
    ];
    expect(shortLines(document, new Map([[key, 5]]))).toEqual([{ index: 3, onHandQty: 0 }]);
    // A line that is short is left out, and the ones after it go on without it.
    expect(shortLines(document, new Map([[key, 2]]))).toEqual([
      { index: 0, onHandQty: 2 },
      { index: 3, onHandQty: 0 },
    ]);
    expect(shortLines(document, new Map([[key, 6]]))).toEqual([]);
  });

  it('holds nothing where there is no row, and takes the lines by their place', () => {
    const document = [ask(1, 'writeOff', 2), ask(0, 'adjustmentIn', 2)];
    expect(shortLines(document, new Map())).toEqual([]);
    expect(shortLines([ask(0, 'writeOff', 2)], new Map())).toEqual([{ index: 0, onHandQty: 0 }]);
  });

  it('answers the lines in their order in the document, not the rows’', () => {
    const first = { ...ask(0, 'writeOff', 9), itemId: PAPER };
    expect(shortLines([first, ask(1, 'writeOff', 9)], new Map()).map((line) => line.index)).toEqual(
      [0, 1],
    );
  });
});

describe('what a document is short of, asked before its transaction (P5 plan §4.2)', () => {
  it('is refused as the posting itself would refuse it, every short line at once, and writes nothing', async () => {
    const document = [
      leg(0, { kind: 'adjustmentOut', qty: 11 }),
      leg(1, { kind: 'adjustmentIn', itemId: PAPER, qty: 1 }),
      leg(2, { kind: 'writeOff', itemId: PAPER, qty: 12 }),
    ];
    const told = await stockShortageRefusal(document);
    expect(told).toBeInstanceOf(AppError);
    expect(mocks.move).not.toHaveBeenCalled();
    const { code, httpStatus, details } = told as AppError;
    expect({ code, httpStatus, details }).toEqual({
      code: ErrorCodes.ADMINISTRATION_INSUFFICIENT_STOCK,
      httpStatus: 422,
      details: [
        ...lines([0], 'qty', 'insufficientStock', '10'),
        ...lines([2], 'qty', 'insufficientStock', '11'),
      ],
    });
    expect(await refusalOf(document)).toEqual({ code, httpStatus, details });
  });

  it('is null when every line is met, by the lines before it too, and an item it never held is short', async () => {
    expect(
      await stockShortageRefusal([
        leg(0, { kind: 'adjustmentIn', qty: 2 }),
        leg(1, { kind: 'writeOff', qty: 12 }),
      ]),
    ).toBeNull();
    rows.clear();
    expect(await stockShortageRefusal([leg(0, { kind: 'adjustmentIn' })])).toBeNull();
    expect((await stockShortageRefusal([leg(0, { kind: 'writeOff' })]))?.details).toEqual(
      lines([0], 'qty', 'insufficientStock', '0'),
    );
  });
});

describe('a shortage of an item that the posting would not take at all', () => {
  const asked = [leg, leg].map((one, index) =>
    one(index, { kind: 'issue', itemId: [PEN, PAPER][index], qty: 11 }),
  );
  const told = async (): Promise<unknown> => {
    const refused = await stockShortageRefusal(asked);
    expect(mocks.move).not.toHaveBeenCalled();
    const { code, httpStatus, details } = refused as AppError;
    return { code, httpStatus, details };
  };

  it.each([
    [{ stockTracked: false }, 'ADMINISTRATION_TRANSITION_BLOCKED', 422, 'notStocked'],
    [{ unitId: CARTON }, 'ADMINISTRATION_ITEM_UNIT_CHANGED', 409, 'unitChanged'],
  ] as const)(
    'is the item’s own refusal, %j, as its posting’s is',
    async (facts, code, status, why) => {
      rows.delete(`${String(STORE)}:${String(PAPER)}`);
      item(PAPER, facts);
      const said = { code, httpStatus: status, details: lines([1], 'itemId', why) };
      expect(await told()).toEqual(said);
      expect(await refusalOf(asked)).toEqual(said);
    },
  );

  it('reads the items with no session, and only where something is short', async () => {
    item(PAPER, { stockTracked: false });
    expect(await stockShortageRefusal([leg(0, { kind: 'issue', itemId: PAPER })])).toBeNull();
    expect(mocks.itemFacts).not.toHaveBeenCalled();
    await told();
    expect(mocks.itemFacts.mock.calls).toEqual([[[String(PEN), String(PAPER)], null]]);
  });
});

describe('what of an opening has moved already, asked when its draft is saved (P5 plan §4.4)', () => {
  const opening = (index: number, itemId: Types.ObjectId) =>
    leg(index, { kind: 'openingBalance', itemId });

  it('is refused as the posting itself would refuse it, every such line at once, and writes nothing', async () => {
    const STAPLER = new Types.ObjectId('3'.repeat(24));
    item(STAPLER);
    stand(STORE, STAPLER, 0);
    const document = [opening(0, PAPER), opening(1, STAPLER), opening(2, PEN)];
    const told = await alreadyMovedRefusal(document);
    expect(told).toBeInstanceOf(AppError);
    expect(mocks.move).not.toHaveBeenCalled();
    const { code, httpStatus, details, message } = told as AppError;
    expect({ code, httpStatus, details }).toEqual({
      code: ErrorCodes.ADMINISTRATION_OPENING_BALANCE_NOT_FIRST,
      httpStatus: 422,
      details: lines([0, 2], 'itemId', 'alreadyMoved', message),
    });
    expect(await refusalOf(document)).toEqual({ code, httpStatus, details });
  });

  it('is null for an item that never moved there, its row made or not, and for one that moved in another store', async () => {
    stand(STORE, PEN, 0);
    rows.delete(`${String(STORE)}:${String(PAPER)}`);
    expect(await alreadyMovedRefusal([opening(0, PEN), opening(1, PAPER)])).toBeNull();
    // Both stand in the other store, and have moved there.
    expect(onHand(OTHER_STORE, PEN)).toBe(10);
    expect(await alreadyMovedRefusal([])).toBeNull();
  });

  it('goes by the movement and not by the figure: what all went out has moved', async () => {
    rows.set(`${String(STORE)}:${String(PEN)}`, {
      warehouseId: STORE,
      itemId: PEN,
      onHandQty: 0,
      lastMovementAt: AT,
      moveSeq: 2,
    });
    expect((await alreadyMovedRefusal([opening(0, PEN)]))?.details).toEqual(
      lines([0], 'itemId', 'alreadyMoved'),
    );
  });
});

describe('the rows that went down to their minimum (OD-09)', () => {
  const crossedBy = async (minQty: number | null, ...legs: Leg[]) => {
    item(PEN, { minQty });
    return (await post(legs)).crossed;
  };

  it.each([
    ['from above to it', 7, 3, true],
    ['from above to under it', 8, 5, true],
    ['from above, and still above', 6, 3, false],
    ['from it to under it: told already', 10, 1, false],
    ['of an item with no minimum', null, 9, false],
  ] as const)('%s', async (_, minQty, qty, crossed) => {
    const told = await crossedBy(minQty, leg(0, { kind: 'writeOff', qty }));
    expect(told).toEqual(
      crossed
        ? [
            {
              warehouseId: String(STORE),
              itemId: String(PEN),
              itemCode: 'ITEM-000001',
              onHandQty: 10 - qty,
              minQty,
            },
          ]
        : [],
    );
  });

  it('judges the document whole: out and back in again crosses nothing, and up never does', async () => {
    const outAndIn = [
      leg(0, { kind: 'adjustmentOut', qty: 5 }),
      leg(1, { kind: 'adjustmentIn', qty: 4 }),
    ];
    expect(await crossedBy(7, ...outAndIn)).toEqual([]);
    stand(STORE, PEN, 2);
    expect(await crossedBy(7, leg(0, { qty: 1 }))).toEqual([]);
    // Two lines of one row are one crossing, told with what is left after both.
    stand(STORE, PEN, 10);
    const twice = [leg(0, { kind: 'writeOff', qty: 3 }), leg(1, { kind: 'writeOff', qty: 2 })];
    expect(await crossedBy(7, ...twice)).toEqual([expect.objectContaining({ onHandQty: 5 })]);
  });
});
