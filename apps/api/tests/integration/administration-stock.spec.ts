// Administrative Affairs' stock ledger on a real database (P5 plan §7.6, §12.2; ADR-050): what one
// posting moves, and what two of them do to one another. Each case hands its lines to the ledger as a
// document that posts does, inside `unitOfWork`; what an adjustment posts by its last approval is held
// by `administration-stock-adjustment-decisions.spec.ts`. The items and the stores are the module's
// own, written through its routes.
//
// What a mocked spec cannot see: the guarded write judged by MongoDB itself, a transaction undone
// whole, a write conflict that `unitOfWork` runs again, two first uses of one row meeting on its unique
// index, and an item's version raised under an edit that was already on its way.
//
// And what people read of it (P5.2), through the two lists' routes: who sees which store, what a row
// says and holds back, and what stock keeps a store and an item from.
import { randomBytes } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Types, type ClientSession } from 'mongoose';
import {
  ErrorCodes,
  type AdministrationCatalogItemDto,
  type AdministrationItemCategoryDto,
  type AdministrationItemDto,
  type AdministrationStockBalanceDto,
  type AdministrationStockMovementDto,
  type AdministrationStockMovementsMeta,
  type AdministrationWarehouseDto,
} from '@ecms/contracts';
import { unitOfWork } from '../../src/platform/kernel/unit-of-work';
import { AppError } from '../../src/shared/errors';
import { AdministrationItemModel } from '../../src/modules/administration/catalog/items/item.model';
import { AdministrationPurchaseOrderModel } from '../../src/modules/administration/procurement/purchase-orders/purchase-order.model';
import { AdministrationWarehouseModel } from '../../src/modules/administration/warehouses/warehouses/warehouse.model';
import {
  ensureStockRows,
  postStockLegs,
  stockReady,
  type StockLeg,
  type StockPosted,
} from '../../src/modules/administration/warehouses/stock';
import { AdministrationStockBalanceModel } from '../../src/modules/administration/warehouses/stock/stock-balance.model';
import { AdministrationStockMovementModel } from '../../src/modules/administration/warehouses/stock/stock-movement.model';
import { administrationStockMovementRepository } from '../../src/modules/administration/warehouses/stock/stock-movement.repository';
import {
  administrationApi,
  bootAdministration,
  data,
  plantedStock,
  refusal,
  stockBooks,
  stockIntegrityHeld,
  stopAdministration,
  type AdministrationWorld,
  type KnownDifference,
} from './helpers/administration-fixtures';
import { commandsOn, explainAggregate } from './helpers/explain-plan';

let world: AdministrationWorld;
let piece: AdministrationCatalogItemDto;
let carton: AdministrationCatalogItemDto;
let category: AdministrationItemCategoryDto;

const api = () => administrationApi(world.app, world.adminToken);
type Answer = Awaited<ReturnType<ReturnType<typeof api>['get']>>;
const answered = <T>(res: Answer, status: number): T => {
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  return data<T>(res);
};
const made = async <T>(path: string, body: Record<string, unknown>): Promise<T> =>
  answered(await api().post(path, body), 201);

// Every case its own items and stores: two cases never share a row of stock.
let serial = 0;
const item = (over: Record<string, unknown> = {}): Promise<AdministrationItemDto> => {
  serial += 1;
  return made('/items', {
    name: { ar: `صنف ${String(serial)}`, en: `Item ${String(serial)}` },
    categoryId: category.id,
    unitId: piece.id,
    ...over,
  });
};
const store = (branchId = world.branchAId): Promise<AdministrationWarehouseDto> => {
  serial += 1;
  return made('/warehouses', {
    // Padded, so the codes sort as they are made.
    code: `ST-${String(serial).padStart(4, '0')}`,
    name: { ar: `مخزن ${String(serial)}`, en: `Store ${String(serial)}` },
    branchId,
    type: 'main',
  });
};
const change = (
  path: string,
  { id, version }: { id: string; version: number },
  body: Record<string, unknown>,
) => api().patch(`${path}/${id}`, { version, ...body });

type Line = [
  kind: StockLeg['kind'],
  warehouse: { id: string },
  item: AdministrationItemDto,
  qty: number,
  more?: Partial<StockLeg>,
];

/** A document’s lines, as its posting hands them over. */
const legsOf = (lines: readonly Line[]): StockLeg[] =>
  lines.map(([kind, warehouse, { id, code, unitId }, qty, more], index) => ({
    index,
    lineId: new Types.ObjectId(),
    warehouseId: new Types.ObjectId(warehouse.id),
    itemId: new Types.ObjectId(id),
    itemCode: code,
    unitId: new Types.ObjectId(unitId),
    kind,
    qty,
    reasonCode: null,
    reason: null,
    unitCostMinor: null,
    currency: null,
    ...more,
  }));

interface Around {
  /** Once the rows are there, before the transaction opens. */
  beforeWrite?: () => Promise<void>;
  /** Inside the transaction, before the ledger is asked: what else the document writes first. */
  first?: (session: ClientSession) => Promise<unknown>;
  /** Inside it, once the ledger has written. */
  then?: () => void;
}

/** One posting as every document will do it: the rows outside its transaction, the legs inside. */
const post = async (
  lines: readonly Line[],
  { beforeWrite, first, then }: Around = {},
): Promise<StockPosted> => {
  const legs = legsOf(lines);
  await stockReady();
  await ensureStockRows(
    lines.map(([, warehouse, { id }]) => ({ warehouseId: warehouse.id, itemId: id })),
  );
  await beforeWrite?.();
  const source = {
    docType: 'stockAdjustment',
    docId: new Types.ObjectId(),
    docNumber: `ADJ-TEST-${randomBytes(3).toString('hex')}`,
  } as const;
  return unitOfWork(async (session) => {
    await first?.(session);
    const posted = await postStockLegs(
      legs,
      source,
      { at: new Date(), byUserId: new Types.ObjectId(world.adminId) },
      session,
    );
    then?.();
    return posted;
  });
};

/** What a posting answered: 'posted', or the code of its refusal with each line it names. */
const outcome = async (posting: Promise<StockPosted>): Promise<string> =>
  posting.then(
    () => 'posted',
    (error: unknown) => {
      if (!(error instanceof AppError)) throw error;
      const lines = (error.details ?? []).map(({ field, code, message }) =>
        /^\d+$/.test(message) ? `${field}:${code}:${message}` : `${field}:${code}`,
      );
      return [error.code, ...lines].join(' ');
    },
  );

const balance = async (warehouse: { id: string }, { id }: { id: string }) => {
  const rows = await AdministrationStockBalanceModel.find({
    warehouseId: warehouse.id,
    itemId: id,
  })
    .lean()
    .exec();
  expect(rows, 'one row per store and item').toHaveLength(1);
  return rows[0] as (typeof rows)[number];
};
const movementsOf = (warehouse: { id: string }, { id }: { id: string }) =>
  AdministrationStockMovementModel.find({ warehouseId: warehouse.id, itemId: id })
    .sort({ moveSeq: 1 })
    .lean()
    .exec();
const versionOf = async ({ id }: { id: string }): Promise<number | undefined> =>
  (await AdministrationItemModel.findById(id).lean().exec())?.__v;

beforeAll(async () => {
  world = await bootAdministration('stock');
  piece = await made('/catalog-items', { kind: 'unit', name: { ar: 'قطعة', en: 'Piece' } });
  carton = await made('/catalog-items', { kind: 'unit', name: { ar: 'كرتونة', en: 'Carton' } });
  category = await made('/item-categories', { name: { ar: 'قرطاسية', en: 'Stationery' } });
}, 300_000);

afterAll(async () => {
  await stopAdministration();
}, 60_000);

/** What the orders that a case wrote raw say came of them, for there is no receipt of any. */
const receivedByHand = async (): Promise<KnownDifference[]> =>
  (
    await AdministrationPurchaseOrderModel.find({ number: /^PO-TEST-/ })
      .lean()
      .exec()
  ).flatMap(({ _id, lines }) =>
    lines
      .filter(({ receivedQty }) => receivedQty > 0)
      .map(({ itemId, receivedQty }) => ({
        check: 'counters',
        figure: 'receivedQty',
        documentId: String(_id),
        warehouseId: null,
        itemId: String(itemId),
        expected: 0,
        actual: receivedQty,
      })),
  );
/**
 * Whatever a case was about, what a store holds is what moved in it (exit criterion of P5). The integrity
 * report says the same, but for the documents: `post` moves stock for one that is not on file.
 */
afterEach(async () => {
  const { moved, stands } = await stockBooks();
  expect(stands).toEqual(moved);
  await stockIntegrityHeld([...(await plantedStock()), ...(await receivedByHand())]);
});

describe('one posting', () => {
  it('moves the balance and writes the ledger, each row with its place in the order', async () => {
    const [cairo, pen, paper] = [await store(), await item(), await item()];
    const first = await post([
      ['openingBalance', cairo, pen, 10],
      ['openingBalance', cairo, paper, 4],
    ]);
    expect(first.branches).toEqual([world.branchAId]);
    expect(first.posted.size).toBe(2);
    const cost = { unitCostMinor: 1250, currency: 'EGP' };
    const why = { reasonCode: 'damaged', reason: 'broken in the store' };
    const second = await post([
      ['goodsReceipt', cairo, pen, 5, cost],
      ['writeOff', cairo, pen, 3, why],
    ]);
    expect(await balance(cairo, pen)).toMatchObject({
      onHandQty: 12,
      moveSeq: 3,
      branchId: new Types.ObjectId(world.branchAId),
    });
    const written = await movementsOf(cairo, pen);
    expect(
      written.map(({ moveSeq, kind, bucket, direction, qty }) => [
        moveSeq,
        kind,
        bucket,
        direction,
        qty,
      ]),
    ).toEqual([
      [1, 'openingBalance', 'onHand', 'in', 10],
      [2, 'goodsReceipt', 'onHand', 'in', 5],
      [3, 'writeOff', 'onHand', 'out', 3],
    ]);
    for (const row of written) {
      expect(row).toMatchObject({
        byUserId: new Types.ObjectId(world.adminId),
        createdBy: new Types.ObjectId(world.adminId),
        branchId: new Types.ObjectId(world.branchAId),
        isDeleted: false,
      });
    }
    // What the line handed over is what stands in the ledger, and the document that posted it.
    const none = { reasonCode: null, reason: null, unitCostMinor: null, currency: null };
    expect(
      written.map((row) =>
        Object.fromEntries(Object.keys(none).map((key) => [key, row[key as keyof typeof none]])),
      ),
    ).toEqual([none, { ...none, ...cost }, { ...none, ...why }]);
    const sources = written.slice(1).map((row) => row.source);
    expect(new Set(sources.map(({ lineId }) => String(lineId)))).toEqual(second.posted);
    expect(sources).toEqual(
      Array.from({ length: 2 }, () => ({
        docType: 'stockAdjustment',
        docId: sources[0]?.docId,
        docNumber: expect.stringMatching(/^ADJ-TEST-/) as string,
        lineId: expect.any(Types.ObjectId) as Types.ObjectId,
      })),
    );
  });

  it('raises an item’s version as it first moves in a store, and never after', async () => {
    const [cairo, giza, pen] = [await store(), await store(world.branchBId), await item()];
    expect(await versionOf(pen)).toBe(0);
    const before = await AdministrationItemModel.findById(pen.id).lean().exec();
    await post([['goodsReceipt', cairo, pen, 5]]);
    expect(await versionOf(pen)).toBe(1);
    await post([['goodsReceipt', cairo, pen, 5]]);
    expect(await versionOf(pen)).toBe(1);
    await post([['goodsReceipt', giza, pen, 5]]);
    // The version alone: who last edited the item, and when, is what its record shows.
    expect(await AdministrationItemModel.findById(pen.id).lean().exec()).toEqual({
      ...before,
      __v: 2,
    });
  });

  it('tells which rows went down to their minimum, by the level of the item now', async () => {
    const [cairo, pen] = [await store(), await item({ minQty: 6 })];
    await post([['openingBalance', cairo, pen, 10]]);
    expect((await post([['writeOff', cairo, pen, 3]])).crossed).toEqual([]);
    expect((await post([['writeOff', cairo, pen, 1]])).crossed).toEqual([
      { warehouseId: cairo.id, itemId: pen.id, itemCode: pen.code, onHandQty: 6, minQty: 6 },
    ]);
  });

  it('counts an item written before an item said whether it is stocked (P2.1)', async () => {
    const [cairo, pen] = [await store(), await item()];
    await AdministrationItemModel.updateOne(
      { _id: pen.id },
      { $unset: { stockTracked: '' } },
    ).exec();
    expect((await post([['goodsReceipt', cairo, pen, 5]])).posted.size).toBe(1);
    expect(await balance(cairo, pen)).toMatchObject({ onHandQty: 5, moveSeq: 1 });
  });

  it('receives a service and moves nothing for it', async () => {
    const [cairo, service] = [await store(), await item({ stockTracked: false })];
    const { posted } = await post([['goodsReceipt', cairo, service, 2]]);
    expect(posted.size).toBe(0);
    expect(await movementsOf(cairo, service)).toEqual([]);
    expect(await versionOf(service)).toBe(0);
  });
});

describe('a posting refused leaves nothing', () => {
  it('names every short line, and undoes the legs that had gone before', async () => {
    // Made first, so its leg is met first, and has to be undone.
    const [cairo, toner, pen, paper] = [await store(), await item(), await item(), await item()];
    await post([
      ['goodsReceipt', cairo, pen, 5],
      ['goodsReceipt', cairo, paper, 1],
    ]);
    const stood = [await balance(cairo, pen), await balance(cairo, paper), await versionOf(pen)];
    const refused = post([
      ['adjustmentIn', cairo, toner, 7],
      ['adjustmentOut', cairo, pen, 4],
      ['adjustmentOut', cairo, pen, 2],
      ['writeOff', cairo, paper, 3],
    ]);
    expect(await outcome(refused)).toBe(
      `${ErrorCodes.ADMINISTRATION_INSUFFICIENT_STOCK} lines.2.qty:insufficientStock:1 lines.3.qty:insufficientStock:1`,
    );
    expect([await balance(cairo, pen), await balance(cairo, paper), await versionOf(pen)]).toEqual(
      stood,
    );
    expect(await balance(cairo, toner)).toMatchObject({ onHandQty: 0, moveSeq: 0 });
    expect(await movementsOf(cairo, pen)).toHaveLength(1);
  });

  it('a later step of the document that fails undoes the movements and the item’s mark too', async () => {
    const [cairo, pen] = [await store(), await item()];
    const failed = post([['goodsReceipt', cairo, pen, 5]], {
      then: () => {
        throw new Error('a later step failed');
      },
    });
    await expect(failed).rejects.toThrow('a later step failed');
    expect(await movementsOf(cairo, pen)).toEqual([]);
    expect(await balance(cairo, pen)).toMatchObject({
      onHandQty: 0,
      moveSeq: 0,
      lastMovementAt: null,
    });
    expect(await versionOf(pen)).toBe(0);
  });

  it('a row that the ledger will not take undoes the whole posting, and is never left out', async () => {
    const [cairo, pen, paper] = [await store(), await item(), await item()];
    // No document hands over half a unit: its own form refuses it.
    const half = post([
      ['goodsReceipt', cairo, pen, 5],
      ['goodsReceipt', cairo, paper, 1.5],
    ]);
    await expect(half).rejects.toThrow('qty takes a whole number');
    for (const one of [pen, paper]) {
      expect(await balance(cairo, one)).toMatchObject({ onHandQty: 0, moveSeq: 0 });
      expect(await movementsOf(cairo, one)).toEqual([]);
    }
  });

  it('judges the item and the store as its own transaction sees them', async () => {
    const [cairo, pen] = [await store(), await item()];
    const now =
      (
        model: typeof AdministrationItemModel | typeof AdministrationWarehouseModel,
        id: string,
        set: object,
      ) =>
      (session: ClientSession) =>
        model.collection.updateOne({ _id: new Types.ObjectId(id) }, { $set: set }, { session });
    const inCartons: Line = [
      'goodsReceipt',
      cairo,
      pen,
      1,
      { unitId: new Types.ObjectId(carton.id) },
    ];
    // Nobody outside sees the unit it wrote a moment before: a read outside would refuse the line.
    const unit = now(AdministrationItemModel, pen.id, { unitId: new Types.ObjectId(carton.id) });
    expect(await outcome(post([inCartons], { first: unit }))).toBe('posted');
    const retired = now(AdministrationWarehouseModel, cairo.id, { isActive: false });
    expect(await outcome(post([inCartons], { first: retired }))).toBe(
      `${ErrorCodes.ADMINISTRATION_WAREHOUSE_INACTIVE} warehouseId:inactive`,
    );
  });

  it('an opening is taken once, and never after anything else has moved', async () => {
    const [cairo, giza, pen, paper] = [
      await store(),
      await store(world.branchBId),
      await item(),
      await item(),
    ];
    await post([['openingBalance', cairo, pen, 10]]);
    // All gone since: it is the movement that counts, not what is left.
    await post([['writeOff', cairo, pen, 10]]);
    const again = post([
      ['openingBalance', cairo, paper, 1],
      ['openingBalance', cairo, pen, 1],
    ]);
    expect(await outcome(again)).toBe(
      `${ErrorCodes.ADMINISTRATION_OPENING_BALANCE_NOT_FIRST} lines.1.itemId:alreadyMoved`,
    );
    expect(await movementsOf(cairo, paper)).toEqual([]);
    // Another store's opening is its own.
    expect(await outcome(post([['openingBalance', giza, pen, 1]]))).toBe('posted');
  });

  it('a retired item takes nothing in, and what is left of it still goes out (OD-70 A)', async () => {
    const [cairo, pen] = [await store(), await item()];
    await post([['goodsReceipt', cairo, pen, 5]]);
    answered(await change('/items', { id: pen.id, version: 1 }, { isActive: false }), 200);
    expect(await outcome(post([['goodsReceipt', cairo, pen, 1]]))).toBe(
      `${ErrorCodes.ADMINISTRATION_ITEM_INACTIVE} lines.0.itemId:inactive`,
    );
    expect(await outcome(post([['writeOff', cairo, pen, 5]]))).toBe('posted');
  });

  it('a retired store takes nothing in and lets nothing out (OD-70 B)', async () => {
    const [cairo, pen] = [await store(), await item()];
    await post([['goodsReceipt', cairo, pen, 5]]);
    // Written as no screen can: a store that holds stock is not retired (P5.2).
    await AdministrationWarehouseModel.updateOne({ _id: cairo.id }, { isActive: false }).exec();
    for (const kind of ['goodsReceipt', 'writeOff', 'supplierReturn'] as const) {
      expect(await outcome(post([[kind, cairo, pen, 1]]))).toBe(
        `${ErrorCodes.ADMINISTRATION_WAREHOUSE_INACTIVE} warehouseId:inactive`,
      );
    }
  });

  it('a row that nobody made is refused, and the next press makes it', async () => {
    const [cairo, pen] = [await store(), await item()];
    const line: Line = ['goodsReceipt', cairo, pen, 1];
    const unmade = post([line], {
      beforeWrite: async () => {
        await AdministrationStockBalanceModel.deleteMany({ itemId: pen.id }).exec();
      },
    });
    expect(await outcome(unmade)).toBe(ErrorCodes.ADMINISTRATION_STOCK_ROW_NOT_READY);
    expect(await outcome(post([line]))).toBe('posted');
  });
});

describe('an item edited while a posting is on its way (P5 plan §1.3 item 6)', () => {
  it('the edit first: a line in the old unit is refused', async () => {
    const [cairo, pen] = [await store(), await item()];
    const held = post([['goodsReceipt', cairo, pen, 1]], {
      beforeWrite: async () => {
        answered(await change('/items', pen, { unitId: carton.id }), 200);
      },
    });
    expect(await outcome(held)).toBe(
      `${ErrorCodes.ADMINISTRATION_ITEM_UNIT_CHANGED} lines.0.itemId:unitChanged`,
    );
  });

  it('the edit first: an item no longer stocked is refused in an opening, and a receipt moves none', async () => {
    const [cairo, pen, paper] = [await store(), await item(), await item()];
    const service = (one: AdministrationItemDto) => ({
      beforeWrite: async () => {
        answered(await change('/items', one, { stockTracked: false }), 200);
      },
    });
    expect(await outcome(post([['openingBalance', cairo, pen, 1]], service(pen)))).toBe(
      `${ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED} lines.0.itemId:notStocked`,
    );
    const received = await post([['goodsReceipt', cairo, paper, 1]], service(paper));
    expect(received.posted.size).toBe(0);
    expect(await movementsOf(cairo, paper)).toEqual([]);
  });

  it('the posting first: the edit meets a version that has moved on, and is judged again', async () => {
    const [cairo, pen] = [await store(), await item()];
    await post([['goodsReceipt', cairo, pen, 1]]);
    // The version it read before the item had ever moved.
    const late = await change('/items', pen, { unitId: carton.id });
    expect(late.status).toBe(409);
    expect(refusal(late).code).toBe(ErrorCodes.STALE_DOCUMENT);
  });
});

describe('two postings at once', () => {
  it('the first use of a row: one row, and the two take their places in it', async () => {
    const [cairo, pen] = [await store(), await item()];
    const line: Line = ['goodsReceipt', cairo, pen, 5];
    expect(await Promise.all([outcome(post([line])), outcome(post([line]))])).toEqual([
      'posted',
      'posted',
    ]);
    expect(await balance(cairo, pen)).toMatchObject({ onHandQty: 10, moveSeq: 2 });
    expect((await movementsOf(cairo, pen)).map((row) => row.moveSeq)).toEqual([1, 2]);
    expect(await versionOf(pen)).toBe(1);
  });

  it('two openings of one item: one is posted, and the other is told it moved', async () => {
    const [cairo, pen] = [await store(), await item()];
    const line: Line = ['openingBalance', cairo, pen, 5];
    const both = await Promise.all([outcome(post([line])), outcome(post([line]))]);
    expect(both.sort()).toEqual(
      [
        'posted',
        `${ErrorCodes.ADMINISTRATION_OPENING_BALANCE_NOT_FIRST} lines.0.itemId:alreadyMoved`,
      ].sort(),
    );
    expect(await balance(cairo, pen)).toMatchObject({ onHandQty: 5, moveSeq: 1 });
  });

  it('two that together take more than there is: one does, and nothing goes below nought', async () => {
    const [cairo, pen] = [await store(), await item()];
    await post([['goodsReceipt', cairo, pen, 5]]);
    const both = await Promise.all([
      outcome(post([['supplierReturn', cairo, pen, 3]])),
      outcome(post([['adjustmentOut', cairo, pen, 4]])),
    ]);
    const short = (left: number): string =>
      `${ErrorCodes.ADMINISTRATION_INSUFFICIENT_STOCK} lines.0.qty:insufficientStock:${String(left)}`;
    expect([
      ['posted', short(2)],
      [short(1), 'posted'],
    ]).toContainEqual(both);
  });

  it('eight over the same rows, their lines in opposite orders: all land, and none waits for ever', async () => {
    const [cairo, giza] = [await store(), await store(world.branchBId)];
    const [pen, paper] = [await item(), await item()];
    const lines: Line[] = [
      ['goodsReceipt', cairo, pen, 1],
      ['goodsReceipt', giza, paper, 2],
      ['goodsReceipt', giza, pen, 3],
      ['goodsReceipt', cairo, paper, 4],
    ];
    const all = await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        outcome(post(i % 2 === 0 ? lines : [...lines].reverse())),
      ),
    );
    expect(all).toEqual(Array.from({ length: 8 }, () => 'posted'));
    expect(await balance(cairo, pen)).toMatchObject({ onHandQty: 8, moveSeq: 8 });
    expect(await balance(giza, pen)).toMatchObject({ onHandQty: 24, moveSeq: 8 });
    expect(await balance(giza, paper)).toMatchObject({ onHandQty: 16, moveSeq: 8 });
    expect(await balance(cairo, paper)).toMatchObject({ onHandQty: 32, moveSeq: 8 });
    // The first of the eight moved each item in both stores: once, in one write.
    expect([await versionOf(pen), await versionOf(paper)]).toEqual([1, 1]);
  }, 60_000);
});

describe('what stands for good (ADR-050 decision 1)', () => {
  it('no write of the repository reaches a movement that is there', async () => {
    const [cairo, pen] = [await store(), await item()];
    await post([['goodsReceipt', cairo, pen, 5]]);
    const [row] = await movementsOf(cairo, pen);
    const id = String(row?._id);
    const by = world.adminId;
    await expect(
      administrationStockMovementRepository.updateById(id, { qty: 50 }, { by, version: 0 }),
    ).rejects.toMatchObject({ httpStatus: 500 });
    await expect(
      administrationStockMovementRepository.softDeleteById(id, { by }),
    ).rejects.toMatchObject({ httpStatus: 500 });
    expect(await movementsOf(cairo, pen)).toEqual([row]);
  });

  it('both collections stand with every index they declare', async () => {
    await stockReady();
    for (const model of [AdministrationStockMovementModel, AdministrationStockBalanceModel]) {
      const built = (await model.collection.indexes()).map((index) => String(index.name));
      const declared = model.schema.indexes().map(([, options]) => String(options?.name));
      expect(built, model.modelName).toEqual(expect.arrayContaining(declared));
    }
  });
});

describe('what the stores hold, as people read it (P5.2)', () => {
  const VIEW = 'administrationStock.view';
  const ORDERS = 'administrationPurchaseOrder.view';
  /** Cairo's keeper, whose key reaches branch A; and whoever reads the stock of the whole company. */
  let keeper: string;
  let company: string;
  let cairo: AdministrationWarehouseDto;
  let giza: AdministrationWarehouseDto;
  let pen: AdministrationItemDto;
  let paper: AdministrationItemDto;
  let toner: AdministrationItemDto;
  let printing: AdministrationItemCategoryDto;

  const read = async <T>(token: string, path: string): Promise<{ rows: T[]; meta: unknown }> => {
    const res = await administrationApi(world.app, token).get(path);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return { rows: data<T[]>(res), meta: (res.body as { meta: unknown }).meta };
  };
  const balances = async (token: string, query: Record<string, string> = {}) =>
    (
      await read<AdministrationStockBalanceDto>(
        token,
        `/stock-balances?${new URLSearchParams({ pageSize: '100', ...query }).toString()}`,
      )
    ).rows.filter((row) => [cairo.id, giza.id].includes(row.warehouseId));
  /** The rows of this suite's stores, as `store item quantity`. */
  const held = async (token: string, query: Record<string, string> = {}): Promise<string[]> =>
    (await balances(token, query)).map((row) =>
      [
        row.warehouseId === cairo.id ? 'cairo' : 'giza',
        [pen, paper, toner].findIndex((one) => one.id === row.itemId),
        row.onHandQty,
      ].join(' '),
    );

  // Two days of Cairo, one after the other: the first posting below is written on the first, the second
  // on the last.
  const FIRST = '2026-03-01';
  const LAST = '2026-03-02';
  const movements = (token: string, query: Record<string, string> = {}) =>
    read<AdministrationStockMovementDto>(
      token,
      `/stock-movements?${new URLSearchParams({ from: FIRST, to: LAST, ...query }).toString()}`,
    );

  beforeAll(async () => {
    // Giza's code comes first, and Cairo's rows are made first: the order below is the codes'.
    [giza, cairo] = [await store(world.branchBId), await store()];
    printing = await made('/item-categories', {
      name: { ar: 'مستلزمات طباعة', en: 'Printing' },
      parentId: (
        await made<AdministrationItemCategoryDto>('/item-categories', {
          name: { ar: 'مستلزمات مكتبية', en: 'Office supplies' },
        })
      ).id,
    });
    pen = await item({ name: { ar: 'قلم جاف أزرق', en: 'Blue pen' }, minQty: 6 });
    paper = await item({ name: { ar: 'ورق تصوير', en: 'Copy paper' } });
    toner = await item({
      name: { ar: 'حبر طابعة', en: 'Toner' },
      categoryId: printing.id,
      minQty: 2,
    });
    keeper = (await world.personWith('stock-keeper', [VIEW, ORDERS], 'branch', world.branchAId))
      .token;
    company = (await world.personWith('stock-company', [VIEW, ORDERS], 'organization', null)).token;

    const cost = { unitCostMinor: 1250, currency: 'EGP' };
    await post([
      ['openingBalance', cairo, pen, 10, cost],
      ['openingBalance', cairo, paper, 4, cost],
      ['openingBalance', giza, pen, 20, cost],
      ['openingBalance', giza, toner, 3, cost],
    ]);
    await post([
      ['writeOff', cairo, pen, 4, { reasonCode: 'damaged', reason: 'تلف في المخزن' }],
      ['adjustmentOut', cairo, paper, 4],
    ]);
    // Made for a posting that never came: a row, and no balance yet.
    await ensureStockRows([{ warehouseId: cairo.id, itemId: toner.id }]);

    // The first posting on the first day's first instant of Cairo, the second on the last's last; and
    // each balance as it last moved, or the books would no longer say the same. The second is also the
    // earlier to be recorded, so newest first is by when stock moved; and the first is said to be of an
    // opening balance, whose record the stock's own key opens.
    const stamped = async (kinds: string[], at: string, more: Record<string, unknown>) =>
      AdministrationStockMovementModel.collection.updateMany(
        {
          warehouseId: { $in: [cairo.id, giza.id].map((id) => new Types.ObjectId(id)) },
          kind: { $in: kinds },
        },
        { $set: { at: new Date(at), ...more } },
      );
    await stamped(['openingBalance'], '2026-02-28T22:00:00.000Z', {
      'source.docType': 'openingBalance',
    });
    await stamped(['writeOff', 'adjustmentOut'], '2026-03-02T21:59:59.999Z', {
      createdAt: new Date(0),
    });
    for (const [one, at] of [
      [giza, '2026-02-28T22:00:00.000Z'],
      [cairo, '2026-03-02T21:59:59.999Z'],
    ] as const) {
      await AdministrationStockBalanceModel.collection.updateMany(
        { warehouseId: new Types.ObjectId(one.id), lastMovementAt: { $ne: null } },
        { $set: { lastMovementAt: new Date(at) } },
      );
    }
  });

  it('each store’s rows go to whoever reads its branch, and to nobody without the key', async () => {
    expect(await held(company)).toEqual(['giza 0 20', 'cairo 0 6', 'cairo 1 0', 'giza 2 3']);
    expect(await held(keeper)).toEqual(['cairo 0 6', 'cairo 1 0']);
    // A store out of reach finds nothing, as if it held nothing.
    expect(await held(keeper, { warehouseId: giza.id })).toEqual([]);
    expect(await held(keeper, { warehouseId: `${giza.id},${cairo.id}`, itemId: pen.id })).toEqual([
      'cairo 0 6',
    ]);
    for (const path of ['/stock-balances', `/stock-movements?from=${FIRST}&to=${LAST}`]) {
      const refused = await administrationApi(world.app, world.managerToken).get(path);
      expect(refused.status, path).toBe(403);
    }
  });

  it('a row names its item, its unit and its store as they are now, and marks what is at its minimum', async () => {
    const [row] = await balances(keeper, { itemId: pen.id });
    expect(row).toEqual({
      warehouseId: cairo.id,
      warehouseCode: cairo.code,
      warehouseName: cairo.name,
      itemId: pen.id,
      itemCode: pen.code,
      itemName: pen.name,
      unitName: piece.name,
      onHandQty: 6,
      minQty: 6,
      belowMin: true,
      lastMovementAt: '2026-03-02T21:59:59.999Z',
      onOrderQty: null,
    });
    const [none] = await balances(keeper, { itemId: paper.id });
    expect(none).toMatchObject({ onHandQty: 0, minQty: null, belowMin: false });
  });

  it('is found by the level, the category with its subcategories, and the item’s code or either name', async () => {
    expect(await held(company, { level: 'low' })).toEqual(['cairo 0 6']);
    // Nothing on hand, with a minimum or without; and a row that never moved is in neither level.
    expect(await held(company, { level: 'out' })).toEqual(['cairo 1 0']);
    expect(await held(company, { categoryId: printing.id })).toEqual(['giza 2 3']);
    expect(await held(company, { categoryId: printing.parentId ?? '' })).toEqual(['giza 2 3']);
    expect(await held(company, { categoryId: category.id, level: 'low' })).toEqual(['cairo 0 6']);
    expect(await held(company, { search: 'blue PEN' })).toEqual(['giza 0 20', 'cairo 0 6']);
    // Folded, as the item's own register finds it.
    expect(await held(company, { search: 'أزرَق' })).toEqual(['giza 0 20', 'cairo 0 6']);
    expect(await held(company, { search: toner.code })).toEqual(['giza 2 3']);
    // What MongoDB refuses in a pattern is read as a space.
    for (const cut of ['\u0000', '\u2028']) {
      const words = `${cut}blue${cut}pen`;
      expect(await held(company, { search: words })).toEqual(['giza 0 20', 'cairo 0 6']);
      expect(await held(company, { search: cut })).toEqual(await held(company));
    }
  });

  it('a level lists no retired store and no retired item, which take no more; the whole list still does', async () => {
    const [closed, open, kept, dropped] = [
      await store(),
      await store(),
      await item({ minQty: 1 }),
      await item({ minQty: 1 }),
    ];
    await post([
      ['openingBalance', closed, kept, 1],
      ['openingBalance', open, dropped, 1],
      ['openingBalance', open, kept, 1],
    ]);
    await post([
      ['writeOff', closed, kept, 1],
      ['writeOff', open, dropped, 1],
      ['writeOff', open, kept, 1],
    ]);
    answered(await change('/warehouses', closed, { isActive: false }), 200);
    const now = { id: dropped.id, version: (await versionOf(dropped)) ?? 0 };
    answered(await change('/items', now, { isActive: false }), 200);
    const rows = async (query: string): Promise<string[][]> =>
      (
        await read<AdministrationStockBalanceDto>(
          company,
          `/stock-balances?warehouseId=${closed.id},${open.id}${query}`,
        )
      ).rows.map((row) => [row.warehouseId, row.itemId]);
    expect(await rows('')).toEqual([
      [closed.id, kept.id],
      [open.id, kept.id],
      [open.id, dropped.id],
    ]);
    for (const level of ['low', 'out']) {
      expect(await rows(`&level=${level}`), level).toEqual([[open.id, kept.id]]);
    }
  });

  it('comes a page at a time, and counts what the filters find', async () => {
    const query = `warehouseId=${cairo.id},${giza.id}&pageSize=3`;
    const second = await read<AdministrationStockBalanceDto>(
      company,
      `/stock-balances?${query}&page=2`,
    );
    expect(second.rows.map((row) => row.itemCode)).toEqual([toner.code]);
    expect(second.meta).toEqual({ page: 2, pageSize: 3, totalItems: 4, totalPages: 2 });
    const none = await read(company, `/stock-balances?warehouseId=${cairo.id}&itemId=${toner.id}`);
    expect(none.meta).toMatchObject({ totalItems: 0, totalPages: 1 });
  });

  it('with a level, says what issued orders are still to bring, of the orders the reader sees', async () => {
    let number = 0;
    const order = (
      branchId: string,
      status: string,
      ...lines: [
        AdministrationWarehouseDto,
        AdministrationItemDto,
        qty: number,
        came: number,
        cut: number,
      ][]
    ): Record<string, unknown> => {
      number += 1;
      return {
        branchId: new Types.ObjectId(branchId),
        number: `PO-TEST-${String(number)}`,
        status,
        receiptStatus: 'none',
        isDeleted: false,
        lines: lines.map(([to, what, qty, receivedQty, cancelledQty]) => ({
          itemId: new Types.ObjectId(what.id),
          deliveryWarehouseId: new Types.ObjectId(to.id),
          deliveryBranchId: new Types.ObjectId(to.branchId),
          qty,
          receivedQty,
          cancelledQty,
        })),
      };
    };
    // Written raw: an order's own road to its supplier is its suite's.
    await AdministrationPurchaseOrderModel.collection.insertMany([
      // Two lines of one item to one store add up; a line to the other store, and another item, do not.
      order(
        world.branchAId,
        'issued',
        [cairo, pen, 10, 3, 2],
        [cairo, pen, 4, 0, 0],
        [giza, pen, 50, 0, 0],
      ),
      // Bought by the other branch, for this one's store.
      order(world.branchBId, 'issued', [cairo, pen, 100, 0, 0]),
      // Nothing comes on these.
      order(world.branchAId, 'approved', [cairo, pen, 1000, 0, 0]),
      order(world.branchAId, 'closed', [cairo, pen, 1000, 10, 0]),
      order(world.branchAId, 'issued', [cairo, paper, 7, 7, 0]),
    ]);
    // By the store's branch, which its line names for the index: never by reading every order.
    const { collection } = AdministrationPurchaseOrderModel;
    const [sent] = (
      await commandsOn(collection.name, () => balances(company, { level: 'low' }))
    ).filter(({ commandName }) => commandName === 'aggregate');
    if (sent === undefined) throw new Error('what is on order was not asked for');
    expect((await explainAggregate(collection, sent)).indexes).toEqual(['ix_delivery_receipt']);

    const onOrder = async (token: string, level: string) =>
      (await balances(token, { level })).map((row) => row.onOrderQty);
    expect(await onOrder(company, 'low')).toEqual([109]);
    expect(await onOrder(keeper, 'low')).toEqual([9]);
    // All of it came: nothing is to come, which is not the same as not being told.
    expect(await onOrder(keeper, 'out')).toEqual([0]);
    const { token } = await world.personWith('stock-alone', [VIEW], 'organization', null);
    expect(await onOrder(token, 'low')).toEqual([null]);
    expect((await balances(company, { itemId: pen.id })).map((row) => row.onOrderQty)).toEqual([
      null,
      null,
    ]);
  });

  it('the movements are a branch’s too, newest first, by Cairo days with both ends in', async () => {
    const { rows, meta } = await movements(keeper);
    expect(
      rows.map((row) => [row.kind, row.direction, row.qty, row.warehouseCode, row.itemCode]).sort(),
    ).toEqual(
      [
        ['adjustmentOut', 'out', 4, cairo.code, paper.code],
        ['openingBalance', 'in', 10, cairo.code, pen.code],
        ['openingBalance', 'in', 4, cairo.code, paper.code],
        ['writeOff', 'out', 4, cairo.code, pen.code],
      ].sort(),
    );
    expect(rows.map((row) => row.at)).toEqual(
      rows
        .map((row) => row.at)
        .sort()
        .reverse(),
    );
    expect(meta).toMatchObject({ totalItems: 4, totals: null });
    const on = async (from: string, to: string) =>
      (await movements(keeper, { from, to })).rows.map((row) => row.kind);
    expect((await on(FIRST, FIRST)).every((kind) => kind === 'openingBalance')).toBe(true);
    expect(await on(FIRST, FIRST)).toHaveLength(2);
    expect((await on(LAST, LAST)).sort()).toEqual(['adjustmentOut', 'writeOff']);
    expect(await on('2026-02-27', '2026-02-28')).toEqual([]);
    expect(await on('2026-03-03', '2026-03-04')).toEqual([]);
    expect((await movements(keeper, { warehouseId: giza.id })).rows).toEqual([]);
    expect((await movements(company, { warehouseId: giza.id })).rows).toHaveLength(2);
  });

  it('…with the totals of one item by kind, and found by kind and by the start of a document’s number', async () => {
    const { meta } = await movements(company, { itemId: pen.id });
    expect((meta as AdministrationStockMovementsMeta).totals).toEqual({
      openingBalance: 30,
      writeOff: 4,
    });
    // Over the whole filter and not the page, within what the reader sees.
    const one = await movements(keeper, { itemId: pen.id, pageSize: '1' });
    expect(one.rows).toHaveLength(1);
    expect((one.meta as AdministrationStockMovementsMeta).totals).toEqual({
      openingBalance: 10,
      writeOff: 4,
    });
    const off = await movements(company, { kinds: 'writeOff,adjustmentIn' });
    expect(off.rows.map((row) => row.kind)).toEqual(['writeOff']);
    const number = off.rows[0]?.document.number ?? '';
    const start = number.slice(0, -1).toLowerCase();
    const found = await movements(company, { search: start });
    expect(found.rows.map((row) => row.document.number)).toContain(number);
    expect((await movements(company, { search: number.slice(1) })).rows).toEqual([]);
    // A character that the search would otherwise read as a pattern is only itself.
    expect((await movements(company, { search: '.' })).rows).toEqual([]);
    // One that MongoDB refuses in a pattern is read as a space.
    for (const cut of ['\u0000', '\u2028']) {
      expect((await movements(company, { search: `${cut}${start}` })).rows).toEqual(found.rows);
    }
  });

  it('…a cost only to whoever sees the whole company’s orders (OD-73 A), and a reason to every reader', async () => {
    const opening = async (token: string) =>
      (await movements(token, { itemId: pen.id, warehouseId: cairo.id, kinds: 'openingBalance' }))
        .rows[0];
    expect(await opening(company)).toMatchObject({ unitCost: 12.5, currency: 'EGP' });
    // The keeper opens the orders of their own branch, and this may be another's. All else of the row is
    // theirs to read, and so is the opening's own record.
    const [row] = await AdministrationStockMovementModel.find({
      warehouseId: new Types.ObjectId(cairo.id),
      itemId: new Types.ObjectId(pen.id),
      kind: 'openingBalance',
    }).lean();
    expect(await opening(keeper)).toEqual({
      id: String(row?._id),
      at: '2026-02-28T22:00:00.000Z',
      warehouseId: cairo.id,
      warehouseCode: cairo.code,
      warehouseName: cairo.name,
      itemId: pen.id,
      itemCode: pen.code,
      itemName: pen.name,
      unitName: piece.name,
      kind: 'openingBalance',
      direction: 'in',
      qty: 10,
      document: {
        kind: 'openingBalance',
        id: String(row?.source.docId),
        number: row?.source.docNumber,
        opens: true,
      },
      byUserId: world.adminId,
      reasonCode: null,
      reason: null,
      unitCost: null,
      currency: null,
    });
    const [off] = (await movements(keeper, { kinds: 'writeOff' })).rows;
    expect(off).toMatchObject({
      reasonCode: 'damaged',
      reason: 'تلف في المخزن',
      unitCost: null,
      currency: null,
      byUserId: world.adminId,
      unitName: piece.name,
      // Its document opens to a key of the adjustments', which the keeper does not hold.
      document: { kind: 'stockAdjustment', opens: false },
    });
  });

  it('refuses a query it does not know, a day that is not one, and more days than a year’s', async () => {
    for (const query of [
      '',
      'from=2026-03-01',
      'from=2026-02-30&to=2026-03-02',
      'from=2026-03-02&to=2026-03-01',
      'from=2025-03-01&to=2026-03-02',
      'from=2026-03-01&to=2026-03-02&kinds=stockIssue',
      'from=2026-03-01&to=2026-03-02&sort=qty',
    ]) {
      const res = await administrationApi(world.app, company).get(`/stock-movements?${query}`);
      expect(res.status, query).toBe(400);
    }
    for (const query of ['level=high', 'warehouseId=x', 'sortBy=onHandQty']) {
      const res = await administrationApi(world.app, company).get(`/stock-balances?${query}`);
      expect(res.status, query).toBe(400);
    }
  });
});

describe('what stock keeps a store and an item from (P5.2)', () => {
  it('a store that holds something is not retired; once it is all out, it is', async () => {
    const [cairo, pen] = [await store(), await item()];
    await post([['openingBalance', cairo, pen, 5]]);
    const held = await change('/warehouses', cairo, { isActive: false });
    expect(held.status).toBe(422);
    expect(refusal(held)).toMatchObject({
      code: ErrorCodes.ADMINISTRATION_DEACTIVATION_BLOCKED,
      details: [{ field: 'isActive', code: 'holdsStock' }],
    });
    await post([['writeOff', cairo, pen, 5]]);
    answered(await change('/warehouses', cairo, { isActive: false }), 200);
  });

  it('an item that has moved keeps its unit and its kind, and everything else of it still changes', async () => {
    const [cairo, pen] = [await store(), await item()];
    await post([['openingBalance', cairo, pen, 5]]);
    // All gone since: the movement still counts it in its unit.
    await post([['writeOff', cairo, pen, 5]]);
    const now = { id: pen.id, version: (await versionOf(pen)) ?? 0 };
    const unit = await change('/items', now, { unitId: carton.id });
    expect(unit.status).toBe(422);
    expect(refusal(unit)).toMatchObject({
      code: ErrorCodes.ADMINISTRATION_ITEM_UNIT_LOCKED,
      details: [{ field: 'unitId', code: 'stockMovement' }],
    });
    const kind = await change('/items', now, { stockTracked: false });
    expect(kind.status).toBe(422);
    expect(refusal(kind)).toMatchObject({
      code: ErrorCodes.ADMINISTRATION_ITEM_KIND_LOCKED,
      details: [{ field: 'stockTracked', code: 'stockMovement' }],
    });
    // What it already is, sent again, asks nothing.
    answered(await change('/items', now, { stockTracked: true, unitId: piece.id, minQty: 3 }), 200);
  });
});
