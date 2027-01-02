// The two cards of the stock and their files (P5 plan §4.1, §6.12, §7.13, §8.3, §12.2; P5.10b; design §14.6),
// over real HTTP, real grants and a real database: «كارت صنف», an item's movements each with the balance just
// after it, in one store or in all those within reach; and «كارت مخزن», what each item of a store did over a
// range. What a card opens with, says and closes with, by Cairo's days and by the order in which it happened;
// that the two agree with each other and with what the stores hold; whom each is for; and what each is as a
// file, and leaves in the trail.
//
// Every movement here is of a document that its own routes posted, at an instant that the case names. Where a
// case needs what no route can leave, it writes it by hand, says so, and mends it.
import { Types } from 'mongoose';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  type AdministrationItemCardRowDto,
  type AdministrationStockIntegrityDto,
} from '@ecms/contracts';
import { auditService } from '../../src/platform/audit';
import { AdministrationItemModel } from '../../src/modules/administration/catalog/items/item.model';
import { addDaysYmd, cairoYmd } from '../../src/modules/administration/shared/cairo-day';
import { AdministrationGoodsReceiptModel } from '../../src/modules/administration/warehouses/goods-receipts/goods-receipt.model';
import { administrationGoodsReceiptRepository as receipts } from '../../src/modules/administration/warehouses/goods-receipts/goods-receipt.repository';
import { AdministrationStockBalanceModel } from '../../src/modules/administration/warehouses/stock/stock-balance.model';
import { AdministrationStockMovementModel } from '../../src/modules/administration/warehouses/stock/stock-movement.model';
import { administrationStockMovementRepository as movements } from '../../src/modules/administration/warehouses/stock/stock-movement.repository';
import { AdministrationWarehouseModel } from '../../src/modules/administration/warehouses/warehouses/warehouse.model';
import { AdministrationSupplierReturnModel } from '../../src/modules/administration/warehouses/supplier-returns/supplier-return.model';
import { stopAdministration } from './helpers/administration-fixtures';
import { commandsOn, explainAggregate, explainFind } from './helpers/explain-plan';
import { begun, came, onHand, orderOf, posted } from './helpers/goods-receipt-world';
import {
  RECEIPTS,
  answered,
  as,
  refused,
  signIn,
  type Answer,
  type Person,
} from './helpers/order-closing-world';
import {
  ITEM_CARD,
  STORE_CARD,
  SUMMER,
  WINTER,
  after,
  asked,
  bootStockCards,
  cameAt,
  figures,
  itemCard,
  leftAfter,
  signed,
  standingAt,
  storeCard,
  wentAt,
  type StockCardWorld,
} from './helpers/stock-card-world';
import {
  LISTS,
  RANGE,
  dayOf,
  exported,
  linesOf,
  openedWith,
  takenOf,
} from './helpers/stock-export-world';
import { RETURNS, alsoHolds, returnsHeldAfterEach, storeOf } from './helpers/supplier-return-world';

let here: StockCardWorld;
beforeAll(async () => {
  here = await bootStockCards('stock-reports');
}, 300_000);
afterEach(returnsHeldAfterEach);
afterAll(stopAdministration);

const of = (item: { id: string }, store: { id: string }): string =>
  `itemId=${item.id}&warehouseId=${store.id}`;
const on = (from: string, to = from): string => `from=${from}&to=${to}`;
const daysOf = (query: string): Record<string, unknown> =>
  Object.fromEntries(new URLSearchParams(query));

describe('an item’s card in one store (P5 plan §7.13)', () => {
  it('is its whole history where no day is asked: each movement, and what was on hand just after it', async () => {
    const { bought, first, inFirst, ofA, paper } = here;
    const card = await itemCard(ofA, of(paper, first));
    const kinds = ['goodsReceipt', 'supplierReturn'] as const;
    const row = (at: number, qty: number, balanceAfter: number) => {
      const { id, number, postedAt } = inFirst[at] ?? {};
      const kind = at === 0 ? 'openingBalance' : kinds[qty < 0 ? 1 : 0];
      const { supplierId, code, name } = bought.supplier;
      return {
        ...{ id: expect.any(String) as string, at: postedAt, kind, qty: Math.abs(qty) },
        ...{ warehouseId: first.id, warehouseCode: first.code, warehouseName: first.name },
        direction: qty < 0 ? 'out' : 'in',
        // They read the stock, whose key an opening rides, and neither of the other two documents.
        document: { kind, id, number, opens: at === 0 },
        ...{ supplier: at === 0 ? null : { supplierId, code, name }, department: null },
        ...{ reasonCode: qty < 0 ? 'damaged' : null, reason: null, balanceAfter },
      };
    };
    expect(card.data).toEqual({
      item: {
        id: paper.id,
        code: paper.code,
        name: paper.name,
        unitName: { ar: 'رزمة', en: 'Ream' },
      },
      warehouse: {
        ...{ id: first.id, code: first.code, name: first.name },
        branchName: { ar: 'فرع أ', en: 'Branch A' },
      },
      ...{ from: null, to: null, openingQty: 0, closingQty: 16 },
      rows: [
        ...[row(0, 10, 10), row(1, 5, 15), row(2, -3, 12), row(3, 4, 16), row(4, 1, 17)],
        ...[row(5, -2, 15), row(6, 6, 21), row(7, -5, 16)],
      ],
    });
    expect(card.meta).toEqual({ page: 1, pageSize: 25, totalItems: 8, totalPages: 1 });
    // What every movement left behind it is there, so the last of them is what the store holds.
    expect(await onHand(first, paper)).toBe(16);
  });

  it('opens with what was there before a day’s first instant and closes with its last, in winter and in summer', async () => {
    const { first, ofA, paper } = here;
    const says = async (days: string) =>
      figures(await itemCard(ofA, `${of(paper, first)}&${days}`));
    expect(await says(on('2026-01-19'))).toEqual([0, [10], 10]);
    expect(await says(on(WINTER))).toEqual([10, [5, -3], 12]);
    expect(await says(on('2026-01-21'))).toEqual([12, [4], 16]);
    expect(await says(on('2026-06-30'))).toEqual([16, [1], 17]);
    expect(await says(on(SUMMER))).toEqual([17, [-2, 6], 21]);
    expect(await says(on('2026-07-02'))).toEqual([21, [-5], 16]);
    // One end alone, and more days than a list may ask for: the store's history has no such cap.
    expect(await says(`from=${SUMMER}`)).toEqual([17, [-2, 6, -5], 16]);
    expect(await says(`to=${WINTER}`)).toEqual([0, [10, 5, -3], 12]);
    expect(await says(on('2010-01-01', '2026-06-30'))).toEqual([0, [10, 5, -3, 4, 1], 17]);
    // Days on which nothing moved close with what they opened with; and before it all there was nothing.
    expect(await says(on('2026-02-01', '2026-03-01'))).toEqual([16, [], 16]);
    expect(await says(on('2025-02-01', '2025-03-01'))).toEqual([0, [], 0]);
    const { data } = await itemCard(ofA, `${of(paper, first)}&from=${SUMMER}`);
    expect([data.from, data.to]).toEqual([SUMMER, null]);
  });

  it('is cut into pages once it is added up: no balance changes with the page it is read on', async () => {
    const { first, ofA, paper } = here;
    const query = `${of(paper, first)}&from=${WINTER}`;
    const whole = await itemCard(ofA, query);
    expect(after(whole)).toEqual([15, 12, 16, 17, 15, 21, 16]);
    const rows: AdministrationItemCardRowDto[] = [];
    for (const page of [1, 2, 3, 4, 5]) {
      const card = await itemCard(ofA, `${query}&page=${String(page)}&pageSize=2`);
      expect([card.data.openingQty, card.data.closingQty]).toEqual([10, 16]);
      expect(card.meta).toEqual({ page, pageSize: 2, totalItems: 7, totalPages: 4 });
      rows.push(...card.data.rows);
    }
    expect(rows).toEqual(whole.data.rows);
  });

  it('goes by the order in which it happened, whatever two servers’ clocks said of a midnight', async () => {
    const { glue, ofA } = here;
    const store = await storeOf();
    await standingAt('2026-03-05T21:59:59.000Z', () => openedWith(store, [[glue, 2]]));
    const order = await orderOf([[glue, 8, store]]);
    const receipt = await cameAt('2026-03-05T22:00:00.500Z', order, 0, 8, store);
    // After it, by a server whose clock is a second behind: on the day before.
    await wentAt('2026-03-05T21:59:59.500Z', order, receipt, 5);
    const whole = await itemCard(ofA, of(glue, store));
    expect([figures(whole), after(whole)]).toEqual([
      [0, [2, 8, -5], 5],
      [2, 10, 5],
    ]);
    // The days are cut by the clocks, so what left is told before what it left of. Nothing corrects it, and
    // what the last of them closes with is right.
    const eve = await itemCard(ofA, `${of(glue, store)}&${on('2026-03-05')}`);
    expect([figures(eve), after(eve)]).toEqual([
      [0, [2, -5], -3],
      [2, -3],
    ]);
    const next = await itemCard(ofA, `${of(glue, store)}&from=2026-03-06`);
    expect([figures(next), after(next)]).toEqual([[-3, [8], 5], [5]]);
    const { data } = await storeCard(ofA, `warehouseId=${store.id}&${on('2026-03-06')}`);
    expect(data.rows).toMatchObject([{ openingQty: -3, inQty: 8, outQty: 0, closingQty: 5 }]);
  });

  it('has what is posted while it is read once, or not yet: never in what it opens with as well', async () => {
    const { ofA, pen } = here;
    const store = await storeOf();
    await standingAt('2026-07-01T08:00:00.000Z', () => openedWith(store, [[pen, 5]]));
    const order = await orderOf([[pen, 9, store]]);
    const query = `${of(pen, store)}&from=${cairoYmd(new Date())}`;
    const real = {
      netQty: movements.netQty.bind(movements),
      forCard: movements.forCard.bind(movements),
    };
    /** The card, where `qty` more came once `first` of its two reads was over, and before the other. */
    const meanwhile = async (first: keyof typeof real, qty: number) => {
      const draft = await begun(order, [came(order, 0, qty)], {}, store);
      let landed: () => void = () => undefined;
      const landing = new Promise<void>((done) => {
        landed = done;
      });
      const inTurn = async <T>(name: keyof typeof real, read: () => Promise<T>): Promise<T> => {
        if (name !== first) return landing.then(read);
        const found = await read();
        await posted(draft);
        landed();
        return found;
      };
      vi.spyOn(movements, 'netQty').mockImplementationOnce((...asks) =>
        inTurn('netQty', () => real.netQty(...asks)),
      );
      vi.spyOn(movements, 'forCard').mockImplementationOnce((...asks) =>
        inTurn('forCard', () => real.forCard(...asks)),
      );
      return figures(await itemCard(ofA, query));
    };
    expect(await meanwhile('netQty', 4)).toEqual([5, [4], 9]);
    // Its movements were read before it came, and what it opens with after: it is in neither.
    expect(await meanwhile('forCard', 3)).toEqual([5, [4], 9]);
    expect(figures(await itemCard(ofA, query))).toEqual([5, [4, 3], 12]);
    expect(await onHand(store, pen)).toBe(12);
  });
});

describe('an item’s card over every store within reach (P5 plan §7.13)', () => {
  it('goes by the hour at which each moved, one balance over all the stores that the reader’s key reaches', async () => {
    const { atA, atB, auditor, first, ofA, ofB, ofNone, ofSection, ofUnit, paper } = here;
    const { second, storeB } = here;
    const query = `itemId=${paper.id}&${on(SUMMER)}`;
    const says = async (who: Person, activeBranchId?: string) => {
      const { data } = await itemCard(who, query, activeBranchId);
      expect(data.warehouse).toBeNull();
      const rows = data.rows.map((row) => [row.warehouseCode, signed(row), row.balanceAfter]);
      return [data.openingQty, ...rows, data.closingQty];
    };
    const near = [57, [first.code, -2, 55], [second.code, -20, 35], [first.code, 6, 41], 41];
    expect(await says(ofA)).toEqual(near);
    // A department or a section reads the stores of its branch: a store has neither.
    expect(await says(ofUnit)).toEqual(near);
    expect(await says(ofSection)).toEqual(near);
    const far = [30, [storeB.code, 7, 37], 37];
    expect(await says(ofB)).toEqual(far);
    expect(await says(auditor)).toEqual([
      87,
      [first.code, -2, 85],
      [storeB.code, 7, 92],
      [second.code, -20, 72],
      [first.code, 6, 78],
      78,
    ]);
    // A branch chosen in the top bar takes the others out of what it opens with too.
    expect(await says(auditor, atA.branchId)).toEqual(near);
    expect(await says(auditor, atB.branchId)).toEqual(far);
    // A store is nobody's own.
    expect(await says(ofNone)).toEqual([0, 0]);
    // And over pages, as in one store.
    const { data, meta } = await itemCard(auditor, `${query}&page=2&pageSize=3`);
    expect([data.openingQty, after({ data, meta }), data.closingQty]).toEqual([87, [78], 78]);
    expect(meta).toEqual({ page: 2, pageSize: 3, totalItems: 4, totalPages: 2 });
  });

  it('keeps one order of what moved in two stores at one instant: as it was written, and then by its id', async () => {
    const { ofA, toner } = here;
    const [left, right] = [await storeOf(), await storeOf()];
    const at = '2026-04-10T08:00:00.000Z';
    await standingAt(at, () => openedWith(left, [[toner, 5]]));
    await standingAt(at, () => openedWith(right, [[toner, 3]]));
    const query = `itemId=${toner.id}&${on('2026-04-10')}`;
    const says = async () => {
      const rows = [];
      for (const page of ['1', '2']) {
        const { data } = await itemCard(ofA, `${query}&pageSize=1&page=${page}`);
        rows.push(...data.rows);
      }
      expect(rows).toEqual((await itemCard(ofA, query)).data.rows);
      return rows.map((row) => [row.warehouseCode, row.balanceAfter]);
    };
    const { collection } = AdministrationStockMovementModel;
    const row = await collection.findOne({ warehouseId: new Types.ObjectId(left.id) });
    if (row === null) throw new Error('it moved');
    const leftFirst = [
      [left.code, 5],
      [right.code, 8],
    ];
    expect(await says()).toEqual(leftFirst);
    // As another server may write it: the lower of the two ids lands last.
    await collection.deleteOne({ _id: row._id });
    await collection.insertOne(row);
    expect(await says()).toEqual(leftFirst);
    // And written a moment later than the other.
    const createdAt = new Date(new Date(at).getTime() + 1);
    await collection.updateOne({ _id: row._id }, { $set: { createdAt } });
    expect(await says()).toEqual([
      [right.code, 3],
      [left.code, 8],
    ]);
  });
});

describe('the other side of a movement (P5 plan §6.12)', () => {
  it('is the supplier of a receipt or a return, and of an adjustment its reason', async () => {
    const { ofA, order, mop, paper, soap, storeA } = here;
    const says = async (item: { id: string }) =>
      (await itemCard(ofA, of(item, storeA))).data.rows.map((row) => [
        ...[row.kind, row.supplier, row.reasonCode, row.reason, row.balanceAfter],
      ]);
    const { supplierId, code, name } = order.supplier;
    const palm = { supplierId, code, name };
    expect(await says(paper)).toEqual([
      ['goodsReceipt', palm, null, null, 6],
      ['supplierReturn', palm, 'damaged', null, 4],
    ]);
    expect(await says(soap)).toEqual([
      ['openingBalance', null, null, null, 2],
      ['writeOff', null, 'damaged', '-1 عبوة', 0],
    ]);
    expect(await says(mop)).toEqual([
      ['openingBalance', null, null, null, 5],
      ['adjustmentIn', null, 'entryCorrection', null, 6],
    ]);
  });

  it('is asked of each of the two documents once for the whole card, and of neither where no row cites one', async () => {
    const { auditor, first, ofA, paper } = here;
    /** How often `act` reads the receipts, and the returns. */
    const readsOf = async (act: () => Promise<unknown>): Promise<number[]> => {
      let returns = 0;
      const receives = await commandsOn('administration_goods_receipts', async () => {
        returns = (await commandsOn('administration_supplier_returns', act)).length;
      });
      return [receives.length, returns];
    };
    // Four receipts and three returns of one item.
    expect(await readsOf(() => itemCard(ofA, of(paper, first)))).toEqual([1, 1]);
    expect(await readsOf(() => exported(ITEM_CARD, auditor, of(paper, first)))).toEqual([1, 1]);
    expect(await readsOf(() => itemCard(ofA, `${of(paper, first)}&pageSize=1`))).toEqual([0, 0]);
    expect(await readsOf(() => itemCard(ofA, `${of(paper, first)}&pageSize=1&page=2`))).toEqual([
      1, 0,
    ]);
  });

  it('opens its document to whoever holds that document’s own key over the store', async () => {
    const { atA, auditor, mop, paper, second, storeA, storeB } = here;
    const opens = async (who: Person, item: { id: string }) =>
      (await itemCard(who, of(item, storeA))).data.rows.map(({ document }) => document.opens);
    const reads = (name: string, key: string) =>
      signIn(`cards-${name}`, [LISTS, key], 'branch', atA);
    const receives = await reads('receipts', RECEIPTS);
    const returns = await reads('returns', RETURNS);
    const decides = await reads('decides', 'administrationStockAdjustment.approve');
    // Of paper a receipt and a return, and of the mops an opening and an adjustment.
    expect([await opens(receives, paper), await opens(receives, mop)]).toEqual([
      [true, false],
      [true, false],
    ]);
    expect([await opens(returns, paper), await opens(returns, mop)]).toEqual([
      [false, true],
      [true, false],
    ]);
    expect([await opens(decides, paper), await opens(decides, mop)]).toEqual([
      [false, false],
      [true, true],
    ]);
    // Over several stores, each by its own branch: the company's stock, and B's receipts alone.
    const ofB = await signIn('cards-company', [LISTS], 'organization', here.atB);
    const wide = await alsoHolds(ofB, RECEIPTS, 'branch');
    const by = async (who: Person) =>
      (await itemCard(who, `itemId=${paper.id}&${on('2026-06-30')}`)).data.rows.map(
        ({ warehouseId, document }) => [warehouseId, document.opens],
      );
    const [near, far] = [second.id, storeB.id];
    expect((await by(wide)).slice(0, 2)).toEqual([
      [near, false],
      [far, true],
    ]);
    expect((await by(auditor)).slice(0, 2)).toEqual([
      [near, true],
      [far, true],
    ]);
  });

  it('of a document that is gone is nobody, and why its goods went back is not put in its place', async () => {
    const { auditor, first, inFirst, paper } = here;
    const lost = [
      [AdministrationGoodsReceiptModel.collection, inFirst[1]],
      [AdministrationSupplierReturnModel.collection, inFirst[2]],
    ] as const;
    const rows = await Promise.all(
      lost.map(([from, doc]) => from.findOneAndDelete({ _id: new Types.ObjectId(doc?.id) })),
    );
    try {
      const { data } = await itemCard(auditor, of(paper, first));
      expect(data.rows.map(({ supplier }) => supplier?.code ?? null)).toEqual([
        ...[null, null, null],
        ...Array.from({ length: 5 }, () => here.bought.supplier.code),
      ]);
      expect(data.closingQty).toBe(16);
      const file = await linesOf(await exported(ITEM_CARD, auditor, of(paper, first)));
      expect(file.slice(3, 5).map((line) => line.split(' | ').slice(2, 4))).toEqual([
        ['Receipt', ''],
        ['Supplier return', ''],
      ]);
    } finally {
      for (const [i, [from]] of lost.entries()) await from.insertOne(rows[i] as never);
    }
  });
});

describe('a store’s card (P5 plan §7.13)', () => {
  it('says of each item what the item’s own card says, whatever the store and the days', async () => {
    const { auditor, first, second, storeA, storeB } = here;
    const seen: number[] = [];
    for (const [{ id }, days] of [
      [first, on(WINTER)],
      [first, on('2026-01-21', SUMMER)],
      [second, on(SUMMER)],
      [storeB, on(SUMMER)],
      [storeA, RANGE],
      [storeB, RANGE],
    ] as const) {
      const { data, meta } = await storeCard(auditor, `warehouseId=${id}&${days}`);
      expect(data.warehouse.id).toBe(id);
      for (const row of data.rows) {
        const own = await itemCard(auditor, `itemId=${row.itemId}&warehouseId=${id}&${days}`);
        const byKind: Partial<Record<AdministrationItemCardRowDto['kind'], number>> = {};
        for (const { kind, qty } of own.data.rows) byKind[kind] = (byKind[kind] ?? 0) + qty;
        const sum = (way: 'in' | 'out') =>
          own.data.rows.reduce((n, { direction, qty }) => (direction === way ? n + qty : n), 0);
        expect(row).toEqual({
          ...{ itemId: own.data.item.id, itemCode: own.data.item.code },
          ...{ itemName: own.data.item.name, unitName: own.data.item.unitName },
          categoryName: expect.any(Object) as object,
          ...{ openingQty: own.data.openingQty, inQty: sum('in'), outQty: sum('out'), byKind },
          closingQty: own.data.closingQty,
        });
      }
      expect(meta.totalItems).toBe(data.rows.length);
      seen.push(data.rows.length);
    }
    expect(seen).toEqual([1, 1, 1, 1, 4, 3]);
    const summer = await storeCard(auditor, `warehouseId=${first.id}&${on(SUMMER)}`);
    expect(summer.data).toEqual({
      warehouse: {
        ...{ id: first.id, code: first.code, name: first.name },
        branchName: { ar: 'فرع أ', en: 'Branch A' },
      },
      ...{ from: SUMMER, to: SUMMER },
      rows: [
        {
          ...{ itemId: here.paper.id, itemCode: here.paper.code, itemName: here.paper.name },
          categoryName: { ar: 'قرطاسية', en: 'Stationery' },
          unitName: { ar: 'رزمة', en: 'Ream' },
          ...{ openingQty: 17, inQty: 6, outQty: 2 },
          // A kind that moved nothing is not told as 0.
          byKind: { goodsReceipt: 6, supplierReturn: 2 },
          closingQty: 21,
        },
      ],
    });
  });

  it('has the items that moved by its last day, by their codes, and of a category those under it too', async () => {
    const { cleaning, glue, mop, ofA, pen, soap } = here;
    const store = await storeOf();
    // Before the days alone; on them; and after them alone.
    await standingAt('2026-03-01T08:00:00.000Z', () => openedWith(store, [[soap, 3]]));
    await standingAt('2026-03-10T08:00:00.000Z', () =>
      openedWith(store, [
        [mop, 5],
        [pen, 9],
      ]),
    );
    await standingAt('2026-04-01T08:00:00.000Z', () => openedWith(store, [[glue, 4]]));
    const says = async (query = '') => {
      const { data, meta } = await storeCard(
        ofA,
        `warehouseId=${store.id}&${on('2026-03-05', '2026-03-31')}${query}`,
      );
      const rows = data.rows.map((row) => [
        ...[row.itemCode, row.categoryName?.en, row.openingQty, row.inQty, row.outQty],
        ...[row.byKind, row.closingQty],
      ]);
      return [rows, meta.totalItems, meta.totalPages];
    };
    // Its first stock is the document of that name, and nothing that the days found there.
    const opening = (qty: number) => [0, qty, 0, { openingBalance: qty }, qty];
    const rows = [
      [pen.code, 'Stationery', ...opening(9)],
      [soap.code, 'Soaps', 3, 0, 0, {}, 3],
      [mop.code, 'Tools', ...opening(5)],
    ];
    expect(await says()).toEqual([rows, 3, 1]);
    expect(await says(`&categoryId=${cleaning.id}`)).toEqual([rows.slice(1), 2, 1]);
    expect(await says(`&categoryId=${mop.categoryId}`)).toEqual([rows.slice(2), 1, 1]);
    expect(await says(`&categoryId=${String(new Types.ObjectId())}`)).toEqual([[], 0, 1]);
    expect(await says('&pageSize=2')).toEqual([rows.slice(0, 2), 3, 2]);
    expect(await says('&pageSize=2&page=2')).toEqual([rows.slice(2), 3, 2]);
    expect(await says('&pageSize=2&page=3')).toEqual([[], 3, 2]);
    // An item is written after its code is taken, so two servers may write them the other way round. By hand
    // here: the last of the three to be written has the first of the codes.
    const { collection } = AdministrationItemModel;
    const last = { _id: new Types.ObjectId(mop.id) };
    await collection.updateOne(last, { $set: { code: 'A-1' } });
    try {
      const { data } = await storeCard(ofA, `warehouseId=${store.id}&${on('2026-03-10')}`);
      expect(data.rows.map(({ itemCode }) => itemCode)).toEqual(['A-1', pen.code, soap.code]);
    } finally {
      await collection.updateOne(last, { $set: { code: mop.code } });
    }
  });
});

describe('what the cards close with (P5 plan §7.13, §7.15)', () => {
  it('is what each store holds of each item, and at no point of its history less than nothing', async () => {
    const { auditor, ofA } = here;
    const balances = await AdministrationStockBalanceModel.find({ moveSeq: { $gt: 0 } })
      .lean()
      .exec();
    const total = new Map<string, number>();
    for (const { itemId, warehouseId, onHandQty, moveSeq } of balances) {
      const [item, store] = [{ id: String(itemId) }, { id: String(warehouseId) }];
      total.set(item.id, (total.get(item.id) ?? 0) + onHandQty);
      const card = await itemCard(auditor, `${of(item, store)}&pageSize=100`);
      expect([card.data.openingQty, card.data.closingQty]).toEqual([0, onHandQty]);
      expect([after(card).at(-1), card.meta.totalItems]).toEqual([onHandQty, moveSeq]);
      expect(Math.min(...after(card))).toBeGreaterThanOrEqual(0);
    }
    expect(balances.length).toBeGreaterThan(10);
    const held = new Map(
      balances.map((row) => [`${String(row.warehouseId)} ${String(row.itemId)}`, row.onHandQty]),
    );
    const told = new Map<string, number>();
    for (const id of new Set(balances.map(({ warehouseId }) => String(warehouseId)))) {
      const { data } = await storeCard(auditor, `warehouseId=${id}&${RANGE}`);
      for (const row of data.rows) told.set(`${id} ${row.itemId}`, row.closingQty);
    }
    expect(told).toEqual(held);
    // Over every store, what they hold between them.
    for (const [id, qty] of total) {
      expect((await itemCard(auditor, `itemId=${id}&${RANGE}`)).data.closingQty).toBe(qty);
    }
    expect((await itemCard(ofA, `itemId=${here.paper.id}&${RANGE}`)).data.closingQty).toBe(40);
  });
});

describe('who reads a card, and what is refused (P5 plan §9.3)', () => {
  /** A card of each kind, and its file, of one store: what each answers to a reader. */
  const codes = async (
    who: { token: string },
    store: { id: string },
    activeBranchId?: string,
  ): Promise<number[]> => {
    const answers = await Promise.all([
      asked(ITEM_CARD, who, of(here.paper, store), activeBranchId),
      asked(STORE_CARD, who, `warehouseId=${store.id}&${on(SUMMER)}`, activeBranchId),
      exported(ITEM_CARD, who, of(here.paper, store), activeBranchId),
      exported(STORE_CARD, who, `warehouseId=${store.id}&${on(SUMMER)}`, activeBranchId),
    ]);
    for (const res of answers) {
      if (res.status === 403) refused(res, 403, 'FORBIDDEN');
      if (res.status === 404) expect(res.text).toContain('warehouse not found');
      if (res.status !== 200) expect(res.headers['content-disposition']).toBeUndefined();
    }
    return answers.map(({ status }) => status);
  };

  it('a card is the list’s key’s and its file the file’s, and neither opens the other', async () => {
    const { affairs, auditor, first, near, ofA, ofUnit, officer, world } = here;
    expect(await codes(ofA, first)).toEqual([200, 200, 403, 403]);
    expect(await codes(near, first)).toEqual([403, 403, 200, 200]);
    for (const who of [auditor, affairs, ofUnit]) {
      expect(await codes(who, first)).toEqual([200, 200, 200, 200]);
    }
    expect(await codes(officer, first)).toEqual([403, 403, 403, 403]);
    expect(await codes({ token: world.outsiderToken }, first)).toEqual([403, 403, 403, 403]);
    expect(await codes({ token: 'none' }, first)).toEqual([401, 401, 401, 401]);
  });

  it('a store out of the key’s reach, or of the branch in the top bar, is answered as one that is not there', async () => {
    const { atA, atB, auditor, first, near, ofA, ofNone, storeB } = here;
    const gone = { id: String(new Types.ObjectId()) };
    expect(await codes(auditor, gone)).toEqual([404, 404, 404, 404]);
    expect(await codes(ofA, storeB)).toEqual([404, 404, 403, 403]);
    expect(await codes(near, storeB)).toEqual([403, 403, 404, 404]);
    expect(await codes(auditor, storeB, atB.branchId)).toEqual([200, 200, 200, 200]);
    expect(await codes(auditor, storeB, atA.branchId)).toEqual([404, 404, 404, 404]);
    expect(await codes(ofNone, first)).toEqual([404, 404, 404, 404]);
    // Each by its own key: the company's cards, and the files of A.
    const wide = await alsoHolds(near, LISTS, 'organization');
    expect(await codes(wide, storeB)).toEqual([200, 200, 404, 404]);
    const every = `itemId=${here.paper.id}&${on(SUMMER)}`;
    expect((await itemCard(wide, every)).data.closingQty).toBe(78);
    expect((await linesOf(await exported(ITEM_CARD, wide, every))).at(-1)).toMatch(/ \| 41$/);
  });

  it('an item that is not there has no card, and no row on its stores’', async () => {
    const { auditor, kiosk, odd, opened } = here;
    const store = `warehouseId=${kiosk.id}&${RANGE}`;
    expect((await storeCard(auditor, store)).data.rows).toMatchObject([
      { itemCode: odd.code, closingQty: 3 },
    ]);
    const { collection } = AdministrationItemModel;
    const row = await collection.findOneAndDelete({ _id: new Types.ObjectId(odd.id) });
    try {
      for (const read of [asked, exported]) {
        const res = await read(ITEM_CARD, auditor, `itemId=${odd.id}&${RANGE}`);
        refused(res, 404, 'NOT_FOUND');
        expect(res.text).toContain('item not found');
        expect(res.headers['content-disposition']).toBeUndefined();
      }
      const { data, meta } = await storeCard(auditor, store);
      expect([data.rows, meta.totalItems]).toEqual([[], 0]);
      expect(await linesOf(await exported(STORE_CARD, auditor, store))).toHaveLength(1);
    } finally {
      await collection.insertOne(row as never);
    }
    const { data } = await itemCard(auditor, `itemId=${odd.id.toUpperCase()}&${RANGE}`);
    expect(data.rows.map(({ document }) => document.number)).toEqual([opened[2].number]);
  });

  it('is asked of one item or one store, of days that are, and of a year of them where no store is named', async () => {
    const { auditor, first, paper } = here;
    const [item, store] = [`itemId=${paper.id}`, `warehouseId=${first.id}`];
    const wrong: [path: string, query: string, fields: string[]][] = [
      [ITEM_CARD, on(SUMMER), ['itemId']],
      [ITEM_CARD, `itemId=paper&${on(SUMMER)}`, ['itemId']],
      [ITEM_CARD, `${item}&warehouseId=first&${on(SUMMER)}`, ['warehouseId']],
      [ITEM_CARD, item, ['from', 'to']],
      [ITEM_CARD, `${item}&from=${SUMMER}`, ['to']],
      [ITEM_CARD, `${item}&to=${SUMMER}`, ['from']],
      [ITEM_CARD, `${item}&${on(SUMMER, WINTER)}`, ['to']],
      [ITEM_CARD, `${item}&${store}&${on(SUMMER, WINTER)}`, ['to']],
      [ITEM_CARD, `${item}&${on('2025-07-01', '2026-07-02')}`, ['to']],
      [ITEM_CARD, `${item}&${on('2026-02-30', SUMMER)}`, ['from']],
      [STORE_CARD, on(SUMMER), ['warehouseId']],
      [STORE_CARD, store, ['from', 'to']],
      [STORE_CARD, `${store}&${on('2025-07-01', '2026-07-02')}`, ['to']],
      [STORE_CARD, `${store}&${on(SUMMER, WINTER)}`, ['to']],
      [STORE_CARD, `${store}&${on(SUMMER)}&categoryId=paper`, ['categoryId']],
    ];
    const fieldsOf = (res: Answer): (string | undefined)[] => {
      refused(res, 400, 'VALIDATION_FAILED');
      return (res.body as { error: { details: { field?: string }[] } }).error.details.map(
        ({ field }) => field,
      );
    };
    for (const [path, query, fields] of wrong) {
      for (const read of [asked, exported]) {
        expect([query, fieldsOf(await read(path, auditor, query))]).toEqual([
          query,
          fields.map((name) => `query.${name}`),
        ]);
      }
    }
    // What a card does not know is refused, and its file has no page.
    for (const [path, query] of [
      [ITEM_CARD, `${item}&${store}`],
      [STORE_CARD, `${store}&${on(SUMMER)}`],
    ] as const) {
      expect((await asked(path, auditor, `${query}&pageSize=101`)).status).toBe(400);
      expect((await asked(path, auditor, `${query}&kinds=goodsReceipt`)).status).toBe(400);
      expect((await exported(path, auditor, `${query}&page=1`)).status).toBe(400);
      expect((await exported(path, auditor, `${query}&pageSize=10`)).status).toBe(400);
    }
    // 366 days are a year's.
    const year = on('2025-07-01', SUMMER);
    expect((await itemCard(auditor, `${item}&${year}`)).data.closingQty).toBe(78);
    expect((await storeCard(auditor, `${store}&${year}`)).data.rows).toHaveLength(1);
  });
});

describe('a card as a file (P5 plan §8.3)', () => {
  const saidOf = ({ new: said }: { new: unknown }): unknown => said;
  /** How many downloads the trail was told of since it was last asked. */
  const toldTrail = (): (() => number) => {
    const record = vi.spyOn(auditService, 'record');
    return () => {
      const files = record.mock.calls.filter(([{ action }]) => action === 'export');
      record.mockClear();
      return files.length;
    };
  };

  it('of an item: the balance it opens with, each movement, and the balance it closes with', async () => {
    const { arab, auditor, first, inFar, inFirst, inSecond, paper, second } = here;
    const query = `${of(paper, first)}&from=${WINTER}`;
    const res = await exported(ITEM_CARD, auditor, query);
    expect(res.headers).toMatchObject({
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="item-card-${paper.code}-${cairoYmd(new Date())}.csv"`,
      'cache-control': 'private, no-store',
    });
    expect(res.text.startsWith('\uFEFF')).toBe(true);
    const numbers = inFirst.map(({ number }) => number);
    const at = `Palm Stationers | ${first.code} | Store ${first.code}`;
    expect(await linesOf(res)).toEqual([
      'Date | Document number | Movement | Other party | Warehouse code | Warehouse | In | Out | Balance',
      ' |  | Balance at start of period |  |  |  |  |  | 10',
      `2026-01-20 | ${String(numbers[1])} | Receipt | ${at} | 5 |  | 15`,
      `2026-01-20 | ${String(numbers[2])} | Supplier return | ${at} |  | 3 | 12`,
      `2026-01-21 | ${String(numbers[3])} | Receipt | ${at} | 4 |  | 16`,
      `2026-06-30 | ${String(numbers[4])} | Receipt | ${at} | 1 |  | 17`,
      `2026-07-01 | ${String(numbers[5])} | Supplier return | ${at} |  | 2 | 15`,
      `2026-07-01 | ${String(numbers[6])} | Receipt | ${at} | 6 |  | 21`,
      `2026-07-02 | ${String(numbers[7])} | Supplier return | ${at} |  | 5 | 16`,
      ' |  | Balance at end of period |  |  |  |  |  | 16',
    ]);
    const [taken] = await takenOf('stock', daysOf(query), 1);
    // The two balances are no movement of it.
    expect(taken).toEqual({
      action: 'export',
      by: auditor.id,
      changes: [
        { field: 'report', old: null, new: 'item-card' },
        { field: 'rowCount', old: null, new: 7 },
        { field: 'completed', old: null, new: true },
        { field: 'filter', old: null, new: JSON.stringify(daysOf(query)) },
      ],
    });
    // Over every store, in Arabic: what a person named is text, whatever it would run as.
    const palm = here.bought.supplier.name.ar;
    const every = `itemId=${paper.id}&${on(SUMMER)}`;
    expect(await linesOf(await exported(ITEM_CARD, arab, every))).toEqual([
      'التاريخ | رقم المستند | الحركة | الطرف الآخر | كود المخزن | المخزن | وارد | صادر | الرصيد',
      ' |  | رصيد أول المدة |  |  |  |  |  | 87',
      `${SUMMER} | ${String(numbers[5])} | مرتجع مشتريات | ${palm} | ${first.code} | مخزن ${first.code} |  | 2 | 85`,
      `${SUMMER} | ${String(inFar[1]?.number)} | توريد | ${palm} | OC-ST-B | مخزن OC-ST-B | 7 |  | 92`,
      `${SUMMER} | ${String(inSecond[1]?.number)} | مرتجع مشتريات | ${palm} | ${second.code} | '-مخزن الحي |  | 20 | 72`,
      `${SUMMER} | ${String(numbers[6])} | توريد | ${palm} | ${first.code} | مخزن ${first.code} | 6 |  | 78`,
      ' |  | رصيد آخر المدة |  |  |  |  |  | 78',
    ]);
    const near = await linesOf(await exported(ITEM_CARD, auditor, of(paper, second)));
    expect(near.slice(2, -1).map((line) => line.split(' | ').slice(4, 6))).toEqual([
      [second.code, "'3/4"],
      [second.code, "'3/4"],
    ]);
  });

  it('of an item that was counted and put right: why, in words, where the other side would be', async () => {
    const { arab, auditor, mop, opened, put, soap, storeA } = here;
    const [began, right] = [opened[0], put].map((doc) => [dayOf(doc), doc.number].join(' | '));
    const lines = async (who: Person, item: { id: string }) =>
      (await linesOf(await exported(ITEM_CARD, who, of(item, storeA)))).slice(2, -1);
    expect(await lines(auditor, soap)).toEqual([
      `${String(began)} | Opening balance |  | OC-ST-A | Store OC-ST-A | 2 |  | 2`,
      `${String(right)} | Write-off | Damaged: -1 عبوة | OC-ST-A | Store OC-ST-A |  | 2 | 0`,
    ]);
    expect(await lines(arab, mop)).toEqual([
      `${String(began)} | رصيد افتتاحي |  | OC-ST-A | مخزن OC-ST-A | 5 |  | 5`,
      `${String(right)} | تسوية بالزيادة | تصحيح إدخال | OC-ST-A | مخزن OC-ST-A | 1 |  | 6`,
    ]);
    // Nothing moved: it opens and closes, and nothing is between them.
    const none = `${of(mop, storeA)}&${on(WINTER)}`;
    expect((await linesOf(await exported(ITEM_CARD, auditor, none))).slice(1)).toEqual([
      ' |  | Balance at start of period |  |  |  |  |  | 0',
      ' |  | Balance at end of period |  |  |  |  |  | 0',
    ]);
    expect((await takenOf('stock', daysOf(none), 1))[0]?.changes[1]).toMatchObject({ new: 0 });
  });

  it('of a store: a row an item, every kind in its place, in the reader’s language', async () => {
    const { arab, auditor, cleaning, kiosk, mop, odd, paper, pen, soap, storeA } = here;
    const query = `warehouseId=${storeA.id}&${RANGE}`;
    const res = await exported(STORE_CARD, auditor, query);
    expect(res.headers['content-disposition']).toBe(
      `attachment; filename="warehouse-card-${storeA.code}-${cairoYmd(new Date())}.csv"`,
    );
    const rest = ' | Ream | 0';
    expect(await linesOf(res)).toEqual([
      'Item code | Item | Category | Unit | Start of period | Opening balance | Receipt | Supplier return | Issue | Stock return | Adjustment in | Adjustment out | Write-off | In | Out | End of period',
      `${paper.code} | Paper | Stationery${rest} | 0 | 6 | 2 | 0 | 0 | 0 | 0 | 0 | 6 | 2 | 4`,
      `${pen.code} | Pen | Stationery${rest} | 0 | 10 | 0 | 0 | 0 | 0 | 0 | 0 | 10 | 0 | 10`,
      `${soap.code} | Liquid soap | Soaps${rest} | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 2 | 2 | 2 | 0`,
      `${mop.code} | Mop | Tools${rest} | 5 | 0 | 0 | 0 | 0 | 1 | 0 | 0 | 6 | 0 | 6`,
    ]);
    const [taken] = await takenOf('stock', daysOf(query), 1);
    expect(taken?.changes.slice(0, 3).map(saidOf)).toEqual(['warehouse-card', 4, true]);
    const ofCleaning = await exported(STORE_CARD, arab, `${query}&categoryId=${cleaning.id}`);
    expect(await linesOf(ofCleaning)).toEqual([
      'كود الصنف | الصنف | التصنيف | الوحدة | أول المدة | رصيد افتتاحي | توريد | مرتجع مشتريات | صرف | مرتجع صرف | تسوية بالزيادة | تسوية بالنقص | هالك | وارد | صادر | آخر المدة',
      `${soap.code} | صابون سائل | صابون | رزمة | 0 | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 2 | 2 | 2 | 0`,
      `${mop.code} | ممسحة | أدوات | رزمة | 0 | 5 | 0 | 0 | 0 | 0 | 1 | 0 | 0 | 6 | 0 | 6`,
    ]);
    // An item named as a formula, or as a day, is the text of it.
    const namedOddly = async (who: Person): Promise<string[]> => {
      const file = await exported(STORE_CARD, who, `warehouseId=${kiosk.id}&${RANGE}`);
      return (await linesOf(file)).slice(1).map((line) => line.split(' | ').slice(0, 2).join(' '));
    };
    expect(await namedOddly(arab)).toEqual([`${odd.code} '=1+1`]);
    expect(await namedOddly(auditor)).toEqual([`${odd.code} '1/2`]);
  });

  it('says no cost and no price, to whoever may see them all, and neither does the card', async () => {
    const { auditor, mop, paper, storeA } = here;
    for (const [path, query] of [
      [ITEM_CARD, of(mop, storeA)],
      [ITEM_CARD, of(paper, storeA)],
      [STORE_CARD, `warehouseId=${storeA.id}&${RANGE}`],
    ] as const) {
      const [card, file] = [
        answered<object>(await asked(path, auditor, query)),
        (await exported(path, auditor, query)).text,
      ];
      const names = /cost|price|minor|currency|EGP|تكلفة|سعر|العملة/i;
      expect(JSON.stringify(card)).not.toMatch(names);
      expect(file).not.toMatch(names);
      // What a mop was counted at, and what a ream was bought at.
      expect(file).not.toMatch(/12\.5|50\.00/);
    }
  });

  it('left by its reader is in the trail by the rows that they took, and one that is taken whole as whole', async () => {
    const { auditor, first, paper, storeA } = here;
    const wentOf = async (query: string, n: number) =>
      (await takenOf('stock', daysOf(query), n)).map((row) => row.changes.slice(0, 3).map(saidOf));
    const today = cairoYmd(new Date());
    const store = `warehouseId=${storeA.id}&${on(addDaysYmd(today, -3), addDaysYmd(today, 1))}`;
    for (const [path, query, name, before, whole] of [
      // The headings, and the balance that it opens with.
      [ITEM_CARD, `${of(paper, first)}&from=2026-01-02`, 'item-card', 2, 8],
      [STORE_CARD, store, 'warehouse-card', 1, 4],
    ] as const) {
      // They take two rows more, and leave as a third is on its way.
      expect(await leftAfter(here.world.app, auditor, `${path}/export?${query}`, before + 3)).toBe(
        before + 3,
      );
      expect(await wentOf(query, 1)).toEqual([[name, 2, false]]);
      await exported(path, auditor, query);
      expect(await wentOf(query, 2)).toEqual([
        [name, 2, false],
        [name, whole, true],
      ]);
    }
  });

  it('asked for by its headers alone is refused as the file is, and is not in the trail', async () => {
    const { atA, auditor, first, ofA, paper, storeB, world } = here;
    const head = (path: string, query: string, who: Person, activeBranchId?: string) => {
      const sent = request(world.app)
        .head(`/api/v1/administration${path}/export?${query}`)
        .set('Authorization', `Bearer ${who.token}`);
      return activeBranchId === undefined ? sent : sent.set('X-Active-Branch', activeBranchId);
    };
    const told = toldTrail();
    const headersOf = ({ headers }: Answer): unknown[] =>
      ['content-type', 'content-disposition', 'cache-control'].map((name) => headers[name]);
    for (const [path, query, elsewhere] of [
      [ITEM_CARD, `${of(paper, first)}&from=2026-01-03`, of(paper, storeB)],
      [
        STORE_CARD,
        `warehouseId=${first.id}&${on(WINTER)}`,
        `warehouseId=${storeB.id}&${on(WINTER)}`,
      ],
    ] as const) {
      const alone = await head(path, query, auditor);
      const file = await exported(path, auditor, query);
      expect([alone.status, alone.text ?? '', headersOf(alone)]).toEqual([
        ...[200, '', headersOf(file)],
      ]);
      expect(told(), 'the file’s').toBe(1);
      expect((await head(path, query, ofA)).status).toBe(403);
      const out = await head(path, elsewhere, auditor, atA.branchId);
      expect([out.status, out.headers['content-disposition']]).toEqual([404, undefined]);
    }
  });

  it('whose reads fail is an error and no file, as the card is, and is not in the trail', async () => {
    const { auditor, first, paper } = here;
    const told = toldTrail();
    const [item, store] = [
      `${of(paper, first)}&from=2026-01-04`,
      `warehouseId=${first.id}&${on('2026-01-04', WINTER)}`,
    ];
    for (const [path, query, fails] of [
      [ITEM_CARD, item, () => vi.spyOn(movements, 'netQty')],
      [ITEM_CARD, item, () => vi.spyOn(movements, 'forCard')],
      // Whom it names is asked last, and before a header too.
      [ITEM_CARD, item, () => vi.spyOn(receipts, 'suppliersOf')],
      [STORE_CARD, store, () => vi.spyOn(movements, 'sumsByItem')],
    ] as const) {
      for (const read of [asked, exported]) {
        fails().mockRejectedValueOnce(new Error('the read broke') as never);
        const res = await read(path, auditor, query);
        expect([path, res.status]).toEqual([path, 500]);
        expect(res.headers['content-type']).toContain('application/json');
        expect(res.headers['content-disposition']).toBeUndefined();
      }
    }
    // The same is asked again, and all is well: that one is in it, and it is the first that is.
    expect((await exported(ITEM_CARD, auditor, item)).status).toBe(200);
    await takenOf('stock', daysOf(item), 1);
    expect(told()).toBe(1);
  });
});

describe('how a card is read (P5 plan §6.9)', () => {
  it('by the ledger’s indexes, and no longer than a minute, its page as its file', async () => {
    const { auditor, first, ofA, paper } = here;
    const { collection } = AdministrationStockMovementModel;
    /** Of each read of the ledger that a card makes: the indexes it goes by, and whether it sorts. */
    const plansOf = async (read: () => Promise<unknown>): Promise<string[]> => {
      const plans: string[] = [];
      for (const sent of await commandsOn(collection.name, read)) {
        expect([sent.command.maxTimeMS, sent.command.allowDiskUse]).toEqual([60_000, true]);
        const plan = await (sent.commandName === 'find'
          ? explainFind(collection, sent)
          : explainAggregate(collection, sent));
        expect(plan.stages, plan.text).not.toContain('COLLSCAN');
        plans.push([sent.commandName, ...plan.indexes, plan.sortsInMemory].join(' '));
      }
      return plans.sort();
    };
    const whole = of(paper, first);
    for (const read of [asked, exported]) {
      // The whole history of a store comes in its own order.
      expect(await plansOf(() => read(ITEM_CARD, auditor, whole))).toEqual([
        'find ix_warehouse_item_seq false',
      ]);
      const ranged = await plansOf(() => read(ITEM_CARD, auditor, `${whole}&from=${SUMMER}`));
      expect(ranged).toHaveLength(2);
      expect(ranged[0]).toBe('aggregate ix_warehouse_item_at false');
      expect(ranged[1]).toMatch(/^find ix_warehouse_item_(at true|seq false)$/);
      // Over the company, by the item and the hour, and what is left of the order is sorted in memory.
      const every = `itemId=${paper.id}&${on(SUMMER)}`;
      expect(await plansOf(() => read(ITEM_CARD, auditor, every))).toEqual([
        'aggregate ix_item_at false',
        'find ix_item_at true',
      ]);
      const store = `warehouseId=${first.id}&${on(SUMMER)}`;
      expect((await plansOf(() => read(STORE_CARD, auditor, store)))[0]).toMatch(
        /^aggregate ix_warehouse_item_(at|seq) /,
      );
    }
    // Of one branch it may go by either, and never through the whole ledger.
    const near = await plansOf(() => asked(ITEM_CARD, ofA, `itemId=${paper.id}&${on(SUMMER)}`));
    expect(near).toHaveLength(2);
  });
});

describe('what a card does not ask (P5 plan §7.13, §7.15)', () => {
  const report = async (query = '') => {
    const res = await as(here.auditor).get(`/reports/stock-integrity${query}`);
    return answered<AdministrationStockIntegrityDto>(res).checks;
  };

  it('whether its store and its item are still in use: what moved in one stays, and is compared', async () => {
    const { auditor, first, paper } = here;
    const [item, store] = [of(paper, first), `warehouseId=${first.id}&${RANGE}`];
    const says = async () => ({
      cards: [(await itemCard(auditor, item)).data, (await storeCard(auditor, store)).data],
      files: [
        await linesOf(await exported(ITEM_CARD, auditor, item)),
        await linesOf(await exported(STORE_CARD, auditor, store)),
      ],
    });
    const before = await says();
    expect(before.files.map(({ length }) => length)).toEqual([11, 2]);
    const [storeId, itemId] = [new Types.ObjectId(first.id), new Types.ObjectId(paper.id)];
    const retired = async (yes: boolean): Promise<void> => {
      const isActive = { $set: { isActive: !yes } };
      await AdministrationWarehouseModel.collection.updateOne({ _id: storeId }, isActive);
      await AdministrationItemModel.collection.updateOne({ _id: itemId }, isActive);
    };
    const holds = (onHandQty: number) =>
      AdministrationStockBalanceModel.collection.updateOne(
        { warehouseId: storeId, itemId },
        { $set: { onHandQty } },
      );
    await retired(true);
    try {
      expect(await says()).toEqual(before);
      await holds(17);
      for (const query of ['', `?warehouseId=${first.id}`]) {
        const [balances, ...others] = await report(query);
        expect(balances, query).toMatchObject({
          found: 1,
          differences: [
            { warehouse: { id: first.id }, item: { id: paper.id }, expected: 16, actual: 17 },
          ],
        });
        expect(others.map(({ found }) => found)).toEqual([0, 0, 0]);
      }
    } finally {
      await holds(16);
      await retired(false);
    }
  });

  it('a line whose movement was put in another store by hand: the cards tell it there, and the report twice', async () => {
    const { auditor, inFar, paper, second, storeB } = here;
    const [, last] = inFar;
    const { collection } = AdministrationStockMovementModel;
    const mine = { 'source.docId': new Types.ObjectId(last?.id) };
    const row = await collection.findOne(mine);
    if (row === null) throw new Error('it moved');
    const says = async () =>
      Promise.all(
        [storeB, second].map(async (store) => {
          const { data } = await itemCard(auditor, `${of(paper, store)}&${on(SUMMER)}`);
          return [data.openingQty, data.rows.length, data.closingQty];
        }),
      );
    expect(await says()).toEqual([
      [30, 1, 37],
      [40, 1, 20],
    ]);
    // Of all that this suite posted by the routes, the report has nothing to say.
    expect((await report()).map(({ found }) => found)).toEqual([0, 0, 0, 0]);
    await collection.updateOne(mine, {
      $set: {
        warehouseId: new Types.ObjectId(second.id),
        branchId: new Types.ObjectId(second.branchId),
      },
    });
    try {
      // A card adds up the ledger, and does not ask the balance whether it agrees.
      expect(await says()).toEqual([
        [30, 0, 30],
        [40, 2, 27],
      ]);
      const [, documents, ...others] = await report();
      const line = (store: typeof storeB, expected: number, actual: number) => ({
        figure: 'movedQty',
        warehouse: { id: store.id, code: store.code, name: store.name },
        item: { id: paper.id, code: paper.code, name: paper.name },
        document: { kind: 'goodsReceipt', id: last?.id, number: last?.number },
        ...{ expected, actual },
      });
      // Its own store lacks what the document says, and the other has what it does not.
      expect(documents?.found).toBe(2);
      expect(new Set(documents?.differences)).toEqual(
        new Set([line(storeB, 7, 0), line(second, 0, 7)]),
      );
      expect(others.map(({ found }) => found)).toEqual([0, 0]);
    } finally {
      await collection.updateOne(mine, {
        $set: { warehouseId: row.warehouseId as unknown, branchId: row.branchId as unknown },
      });
    }
  });
});
