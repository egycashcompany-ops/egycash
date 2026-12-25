// Administrative Affairs' stock ledger on a real database (P5 plan §7.6, §12.2; ADR-050): what one
// posting moves, and what two of them do to one another. No document posts yet, so each case hands its
// lines to the ledger as one will, inside `unitOfWork`; the items and the stores are the module's own,
// written through its routes.
//
// What a mocked spec cannot see: the guarded write judged by MongoDB itself, a transaction undone
// whole, a write conflict that `unitOfWork` runs again, two first uses of one row meeting on its unique
// index, and an item's version raised under an edit that was already on its way.
import { randomBytes } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Types, type ClientSession } from 'mongoose';
import {
  ErrorCodes,
  type AdministrationCatalogItemDto,
  type AdministrationItemCategoryDto,
  type AdministrationItemDto,
  type AdministrationWarehouseDto,
} from '@ecms/contracts';
import { unitOfWork } from '../../src/platform/kernel/unit-of-work';
import { AppError } from '../../src/shared/errors';
import { AdministrationItemModel } from '../../src/modules/administration/catalog/items/item.model';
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
  refusal,
  stockBooks,
  stopAdministration,
  type AdministrationWorld,
} from './helpers/administration-fixtures';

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
    code: `ST-${String(serial)}`,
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

/** Whatever a case was about, what a store holds is what moved in it (exit criterion of P5). */
afterEach(async () => {
  const { moved, stands } = await stockBooks();
  expect(stands).toEqual(moved);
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
    // Written as its screen will refuse to, from P5.2, while it holds stock.
    answered(await change('/warehouses', cairo, { isActive: false }), 200);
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
