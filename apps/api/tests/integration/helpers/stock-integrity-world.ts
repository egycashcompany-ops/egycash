// What `administration-stock-integrity.spec.ts` reads (P5 plan §7.15, §12.2), over the stores, the people and
// the documents of `stock-export-world.ts`: every act of this phase that moves a figure of a document, each by
// its own route, so that a report with nothing to find has every kind of thing to compare. Beside it, a
// person's hand on the database, which is put back when a case is done with it.
import mongoose, { Types } from 'mongoose';
import { expect } from 'vitest';
import {
  type AdministrationStockAdjustmentDetailDto,
  type AdministrationWarehouseDto,
} from '@ecms/contracts';
import { AdministrationPurchaseOrderModel } from '../../../src/modules/administration/procurement/purchase-orders/purchase-order.model';
import { AdministrationPurchaseRequestModel } from '../../../src/modules/administration/procurement/purchase-requests/purchase-request.model';
import { AdministrationGoodsReceiptModel } from '../../../src/modules/administration/warehouses/goods-receipts/goods-receipt.model';
import { AdministrationOpeningBalanceModel } from '../../../src/modules/administration/warehouses/opening-balances/opening-balance.model';
import { AdministrationStockBalanceModel } from '../../../src/modules/administration/warehouses/stock/stock-balance.model';
import { AdministrationStockMovementModel } from '../../../src/modules/administration/warehouses/stock/stock-movement.model';
import { AdministrationStockAdjustmentModel } from '../../../src/modules/administration/warehouses/stock-adjustments/stock-adjustment.model';
import { AdministrationSupplierReturnModel } from '../../../src/modules/administration/warehouses/supplier-returns/supplier-return.model';
import { type SentCommand } from './explain-plan';
import { begun, came, orderOf, posted, type Receipt } from './goods-receipt-world';
import {
  answered,
  as,
  close,
  cut,
  cutNeed,
  need,
  ordered,
  read,
  readNeed,
  signIn,
  type Need,
  type Order,
  type Person,
} from './order-closing-world';
import { bootStockExports, type StockExportWorld } from './stock-export-world';
import {
  back,
  begun as returnBegun,
  letGo as returnLetGo,
  posted as returnPosted,
  storeOf,
  type Arrived,
  type Return,
} from './supplier-return-world';

export interface StockIntegrityWorld extends StockExportWorld {
  /** Whoever reads the stock of the company, and the same of less: a branch, a department, and their own. */
  reader: Person;
  inBranch: Person;
  inUnit: Person;
  ofNone: Person;
  /** Two stores of A's that this world alone writes to. */
  first: AdministrationWarehouseDto;
  second: AdministrationWarehouseDto;
  /** Paper and toner into the first and glue into the second; a pen of it never came, and it ended short. */
  mixed: Order;
  /** What came of it: 12 of the paper and 18 toners of 20, and 6 of the glue. */
  one: Receipt;
  two: Receipt;
  /** Of the first of those: 5 of the paper, and 3 toners by an entry error, while the order was waiting. */
  spoiled: Return;
  entered: Return;
  /** Sent to its approval, and waiting there. */
  waiting: AdministrationStockAdjustmentDetailDto;
  /** Bought whole, and all of it came; bought in part, and the rest let go of; bought whole, and on its way. */
  boughtWhole: Need;
  cutShort: Need;
  onItsWay: Need;
  /** Two that one line of an order buys for, of which some was let go of again: the newer lost it. */
  newer: Need;
}

/** A posted receipt, as a return of it is begun. */
const arrivedOn = (receipt: Receipt, order: Order): Arrived => ({
  ...{ id: receipt.id, number: receipt.number ?? '', order, lines: receipt.lines },
  storeId: receipt.warehouse.warehouseId,
});

export const bootStockIntegrity = async (label: string): Promise<StockIntegrityWorld> => {
  const world = await bootStockExports(label);
  const { amira, atA, glue, inA, order, paper, pen, toner } = world;
  const [first, second] = [await storeOf(), await storeOf()];
  const store = first;

  const mixed = await orderOf([
    [paper, 30, first],
    [glue, 6, second],
    [toner, 20, first],
    [pen, 2, first],
  ]);
  const one = await posted(
    await begun(
      mixed,
      [came(mixed, 0, 12), came(mixed, 2, 20, 18, { reasonCode: 'damaged' })],
      {},
      first,
    ),
  );
  const two = await posted(await begun(mixed, [came(mixed, 1, 6)], {}, second));
  const of = arrivedOn(one, mixed);
  const spoiled = await returnPosted(await returnBegun(of, [back(of, 0, 5)]));
  const entered = await returnPosted(
    await returnBegun(of, [back(of, 1, 3, { reasonCode: 'entryError' })]),
  );
  answered(await close(await read(mixed)));
  // Nothing is given back to an order that has ended; nor is stock taken for what no store keeps.
  const late = await returnPosted(await returnBegun(of, [back(of, 0, 1)]));
  const visits = arrivedOn(inA, order);
  const unkept = await returnPosted(await returnBegun(visits, [back(visits, 2, 1)]));
  expect([spoiled, entered, late, unkept].map(({ gaveBack }) => gaveBack)).toEqual([
    ...[true, true, false, true],
  ]);
  // Two that move nothing: a draft, and one that was let go of.
  await returnBegun(of, [back(of, 0, 1)]);
  answered(await returnLetGo(amira, await returnBegun(of, [back(of, 0, 1)])));

  const boughtWhole = await need([
    [pen, 4],
    [glue, 3],
  ]);
  const all = await ordered([
    { for: [[boughtWhole, 4]], store },
    { for: [[boughtWhole, 3, 1]], store },
  ]);
  await posted(await begun(all, [came(all, 0, 4), came(all, 1, 3)], {}, store));
  const cutShort = await need([[toner, 8]]);
  const part = await ordered([{ for: [[cutShort, 3]], store }]);
  answered(await cutNeed(await readNeed(cutShort)));
  await posted(await begun(part, [came(part, 0, 3)], {}, store));
  const onItsWay = await need([[pen, 11]]);
  await ordered([{ for: [[onItsWay, 11]], store }]);
  const [older, newer] = [await need([[glue, 6]]), await need([[glue, 4]])];
  const both = await ordered([
    {
      for: [
        [older, 6],
        [newer, 4],
      ],
      store,
    },
  ]);
  answered(await cut(both, [[0, 3]]));

  const rights = ['administrationStockAdjustment.view', 'administrationStockAdjustment.create'];
  const keeper = await signIn('integrity-keeper', rights, 'branch', atA);
  const line = { itemId: pen.id, unitId: pen.unitId, kind: 'adjustmentIn', qty: 9 };
  const { id, version } = answered<AdministrationStockAdjustmentDetailDto>(
    await as(keeper).post('/stock-adjustments', {
      ...{ warehouseId: first.id, lines: [{ ...line, reasonCode: 'entryCorrection' }] },
    }),
    201,
  );
  const waiting = answered<AdministrationStockAdjustmentDetailDto>(
    await as(keeper).post(`/stock-adjustments/${id}/submit`, { version }),
  );
  expect([waiting.status, waiting.number === null]).toEqual(['pendingApproval', false]);

  const view = ['administrationStock.view'];
  return {
    ...world,
    reader: await signIn('integrity-company', view, 'organization', atA),
    inBranch: await signIn('integrity-branch', view, 'branch', atA),
    inUnit: await signIn('integrity-unit', view, 'department', atA),
    ofNone: await signIn('integrity-own', view, 'own', atA),
    ...{ first, second, mixed, one, two, spoiled, entered, waiting },
    ...{ boughtWhole, cutShort, onItsWay, newer },
  };
};

// ── A hand on the database ──────────────────────────────────────────────────

/** The rows that the report sets side by side. */
export const [movements, balances] = [
  AdministrationStockMovementModel.collection,
  AdministrationStockBalanceModel.collection,
];
export const [receipts, returns, openings, adjustments] = [
  AdministrationGoodsReceiptModel.collection,
  AdministrationSupplierReturnModel.collection,
  AdministrationOpeningBalanceModel.collection,
  AdministrationStockAdjustmentModel.collection,
];
export const [orders, requests] = [
  AdministrationPurchaseOrderModel.collection,
  AdministrationPurchaseRequestModel.collection,
];
type Rows = typeof movements;
const BOOKS: readonly Rows[] = [
  ...[movements, balances, receipts, returns, openings, adjustments, orders, requests],
];
/** Every row of them, as it is stored. */
export const booksNow = () =>
  Promise.all(BOOKS.map((rows) => rows.find().sort({ _id: 1 }).toArray()));

/**
 * What a hand does past every route, for as long as `then` reads it; then every row of these books is what
 * it was. Nothing but the hand may write to them meanwhile.
 */
export const byHand = async (
  hand: () => Promise<unknown>,
  then: () => Promise<unknown>,
): Promise<void> => {
  const kept = await booksNow();
  try {
    await hand();
    await then();
  } finally {
    for (const [i, rows] of BOOKS.entries()) {
      await rows.deleteMany({});
      const were = kept[i] ?? [];
      if (were.length > 0) await rows.insertMany(were);
    }
  }
};

export const oid = (id: string): Types.ObjectId => new Types.ObjectId(id);
/** One row changed by hand, and it was there to change. */
export const put = async (
  rows: Rows,
  { id }: { id: string },
  update: Record<string, unknown>,
): Promise<void> => {
  const { modifiedCount } = await rows.updateOne({ _id: oid(id) }, update);
  expect(modifiedCount).toBe(1);
};
export const pairOf = (store: { id: string }, item: { id: string }) => ({
  ...{ warehouseId: oid(store.id), itemId: oid(item.id) },
});
/**
 * A balance changed by hand; or made to go with what a hand did to the movements, so that no check but the
 * documents' has anything to say of it.
 */
export const putBalance = async (
  store: { id: string },
  item: { id: string },
  by: { onHandQty?: number; moveSeq?: number },
): Promise<void> => {
  await balances.updateOne(pairOf(store, item), { $inc: by }, { upsert: true });
};
/** The one movement of an item that a document posted. */
export const movementOf = async (doc: { id: string }, item: { id: string }) => {
  const [row, ...more] = await movements
    .find({ 'source.docId': oid(doc.id), itemId: oid(item.id) })
    .toArray();
  if (row === undefined || more.length > 0) throw new Error('it moved once');
  return row as typeof row & {
    qty: number;
    source: { docType: string; docId: Types.ObjectId; docNumber: string; lineId: Types.ObjectId };
  };
};

/** Every command that reached the database while `run` ran, on whatever collection. */
export const commandsIn = async (run: () => Promise<unknown>): Promise<SentCommand[]> => {
  const sent: SentCommand[] = [];
  const client = mongoose.connection.getClient();
  const hear = ({ commandName, command }: SentCommand): void => {
    sent.push({ commandName, command });
  };
  client.on('commandStarted', hear);
  try {
    await run();
  } finally {
    client.off('commandStarted', hear);
  }
  return sent;
};
