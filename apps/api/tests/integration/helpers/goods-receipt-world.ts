// What the suites of the goods receipts share (P5 plan §12.2): who writes one, who reads it and who may do
// neither, over the orders, the two stores and the chain of `order-closing-world.ts`; an order that many
// cases may begin from; a receipt brought by the module's own routes to wherever a case begins; and what
// is held after every case.
import { Types } from 'mongoose';
import { expect, vi } from 'vitest';
import {
  type AdministrationGoodsReceiptDetailDto,
  type AdministrationItemDto,
  type AdministrationPurchaseOrderDetailDto,
  type AdministrationWarehouseDto,
} from '@ecms/contracts';
import { FileModel } from '../../../src/platform/files/file.model';
import { AdministrationPurchaseOrderModel } from '../../../src/modules/administration/procurement/purchase-orders/purchase-order.model';
import { AdministrationCounterModel } from '../../../src/modules/administration/shared/counter.model';
import { AdministrationGoodsReceiptModel } from '../../../src/modules/administration/warehouses/goods-receipts/goods-receipt.model';
import { administrationGoodsReceiptRepository as repository } from '../../../src/modules/administration/warehouses/goods-receipts/goods-receipt.repository';
import { AdministrationStockMovementModel } from '../../../src/modules/administration/warehouses/stock/stock-movement.model';
import { AdministrationWarehouseModel } from '../../../src/modules/administration/warehouses/warehouses/warehouse.model';
import { refusal } from './administration-fixtures';
import {
  RECEIPTS,
  RECEIVE,
  answered,
  as,
  awarded,
  bootOrderClosing,
  called,
  closingHeldAfterEach,
  drafted,
  need,
  read,
  sent,
  signIn,
  toldBy,
  trail,
  type Answer,
  type Award,
  type Bought,
  type ClosingWorld,
  type Detail,
  type Named,
  type Need,
  type Order,
  type Person,
} from './order-closing-world';

export const RETIRED = 'ADMINISTRATION_REFERENCE_INACTIVE';

export type Receipt = AdministrationGoodsReceiptDetailDto;
/** What an act needs of a receipt as its caller last read it. */
export type Read = Pick<Receipt, 'id' | 'version'>;
export type Lines = readonly Record<string, unknown>[];

/** Beside the orders' people, of whom منى keeps A's store and هالة B's. */
export interface ReceiptWorld extends ClosingWorld {
  /** Another who keeps A's store, and holds the platform's file keys, to try its routes. */
  karim: Named;
  /** The receipts' two keys over the company, and over a department of A. */
  company: Person;
  unit: Person;
  /** Who writes in A and may read none; and who reads A's and writes none. */
  blind: Person;
  reader: Person;
  /** Two items that a case may rename, count in another unit, or retire. */
  pen: AdministrationItemDto;
  glue: AdministrationItemDto;
}

let here: ReceiptWorld;
/** One request and one award for every order of the suite: they are the slow part of one. */
let supply: Need;
let award: Award;

const admin = () => as({ token: here.world.adminToken });
export const made = async <T>(path: string, body: Record<string, unknown>): Promise<T> =>
  answered<T>(await admin().post(path, body), 201);
export const change = async <T extends { id: string; version: number }>(
  path: string,
  { id, version }: T,
  body: Record<string, unknown>,
): Promise<T> => answered<T>(await admin().patch(`${path}/${id}`, { version, ...body }));

/** An order's line: how many of an item, and the store it goes to, which is A's unless it says. */
type Wanted = readonly [item: { id: string }, qty: number, store?: AdministrationWarehouseDto];
/** A draft bought in A, of the one supplier, to come on `day` where the case says one. */
export const draftOf = (wanted: readonly Wanted[], day?: string): Promise<Detail> =>
  drafted(
    wanted.map(([{ id }, qty, store = here.storeA]): Bought => ({
      for: [[supply, qty, supply.lines.findIndex(({ itemId }) => itemId === id)]],
      store,
    })),
    award,
    day,
  );
/** The same, issued, unless the case stops before. */
export const orderOf = async (
  wanted: readonly Wanted[],
  status?: Parameters<typeof sent>[1],
  day?: string,
): Promise<Order> => sent(await draftOf(wanted, day), status);
/** 10 reams into A's store, and 4 toners into B's. */
export const twoStores = (status?: Parameters<typeof sent>[1]): Promise<Order> =>
  orderOf(
    [
      [here.paper, 10],
      [here.toner, 4, here.storeB],
    ],
    status,
  );

/** Of whom an order buys, as its receipts say it. */
export const supplierOf = ({ supplier: { supplierId, code, name } }: Order) => ({
  ...{ supplierId, code, name },
});

export const BASE = '/goods-receipts';
export const at = ({ id }: { id: string }): string => `${BASE}/${id}`;
export const nowhere = (): { id: string } => ({ id: String(new Types.ObjectId()) });
/** What came of the order's line at a place: all of it accepted, unless the case says less. */
export const came = (
  { lines }: Pick<AdministrationPurchaseOrderDetailDto, 'lines'>,
  place: number,
  delivered: number,
  accepted = delivered,
  over: Record<string, unknown> = {},
): Record<string, unknown> => ({
  poLineId: lines[place]?.lineId ?? nowhere().id,
  deliveredQty: delivered,
  acceptedQty: accepted,
  ...over,
});
export const write = (
  who: { token: string },
  order: { id: string },
  store: { id: string },
  lines: Lines = [],
  over: Record<string, unknown> = {},
  activeBranchId?: string,
): Promise<Answer> =>
  as(who, activeBranchId).post(BASE, {
    purchaseOrderId: order.id,
    warehouseId: store.id,
    lines,
    ...over,
  });
export const got = (res: Answer, status = 200): Receipt => answered<Receipt>(res, status);
/** A draft on A's store, or on the one that the case names, by whoever keeps it. */
export const begun = async (
  order: { id: string },
  lines: Lines = [],
  over: Record<string, unknown> = {},
  store: { id: string } = here.storeA,
  who: Person = store.id === here.storeB.id ? here.hala : here.mona,
): Promise<Receipt> => got(await write(who, order, store, lines, over), 201);
export const shown = async (
  doc: { id: string },
  who: { token: string } = here.mona,
  activeBranchId?: string,
): Promise<Receipt> => got(await as(who, activeBranchId).get(at(doc)));
export const edit = (
  who: { token: string },
  doc: Read,
  body: Record<string, unknown>,
  activeBranchId?: string,
): Promise<Answer> => as(who, activeBranchId).patch(at(doc), { version: doc.version, ...body });
/** The cancel of a draft, which is how an order and a store are let go of. */
export const letGo = (
  who: { token: string },
  doc: Read,
  activeBranchId?: string,
): Promise<Answer> => as(who, activeBranchId).post(`${at(doc)}/cancel`, { version: doc.version });

/**
 * A draft on a store of A's that was saved as `ends` ended its order: it was not there yet when that act
 * asked what stands on the order, and no write of the order's meets it (P5 plan §7.10).
 */
export const endedUnder = async (
  order: Order,
  ends: (now: Order) => Promise<Answer>,
  lines: Lines = [],
  store: { id: string } = here.storeA,
): Promise<Receipt> => {
  const now = await read(order);
  const asks = repository.standingOn.bind(repository);
  const saved: Receipt[] = [];
  vi.spyOn(repository, 'standingOn').mockImplementationOnce(async (...asked) => {
    const found = await asks(...asked);
    saved.push(await begun(order, lines, {}, store));
    return found;
  });
  answered(await ends(now));
  const [doc] = saved;
  if (doc === undefined) throw new Error('the act asks what stands on its order');
  return shown(doc);
};

const pdf = (label: string) => ({
  buffer: Buffer.from(`%PDF-1.4 ${label}`),
  filename: `${label}.pdf`,
  contentType: 'application/pdf',
});
export const NOTE = 'إذن التوريد';
export const attach = (
  who: { token: string },
  doc: Read,
  {
    file = pdf(NOTE),
    activeBranchId,
  }: { file?: ReturnType<typeof pdf>; activeBranchId?: string } = {},
): Promise<Answer> =>
  as(who, activeBranchId).upload(
    `${at(doc)}/attachments`,
    { label: NOTE, version: String(doc.version) },
    file,
  );
export const paperOf = (doc: Receipt): string =>
  `${at(doc)}/attachments/${doc.attachments[0]?.attachmentId ?? nowhere().id}`;
export const takeOff = (
  who: { token: string },
  doc: Receipt,
  activeBranchId?: string,
): Promise<Answer> =>
  as(who, activeBranchId).delete(`${paperOf(doc)}?version=${String(doc.version)}`);
export const filesOf = ({ id }: { id: string }) =>
  FileModel.find({ 'entityRef.entityType': 'goodsReceipt', 'entityRef.entityId': id })
    .sort({ _id: 1 })
    .lean()
    .exec();

export const said = (res: Answer): string => (refusal(res) as { message?: string }).message ?? '';
export const rowOf = async ({ id }: { id: string }) => {
  const row = await AdministrationGoodsReceiptModel.findById(id).lean().exec();
  if (row === null) throw new Error('the receipt is stored');
  return row;
};
export const receiptsOf = ({ id }: { id: string }): Promise<number> =>
  AdministrationGoodsReceiptModel.countDocuments({ purchaseOrderId: id }).exec();
/** Written past the routes: what a case needs and no route can leave, which the case says why. */
export const plantReceipt = async (
  { id }: { id: string },
  set: Record<string, unknown>,
): Promise<void> => {
  await AdministrationGoodsReceiptModel.collection.updateOne(
    { _id: new Types.ObjectId(id) },
    { $set: set },
  );
};
/** That an act left the receipt as it was, its row and its trail, and told nobody of anything. */
export const untouched = async (
  doc: { id: string },
  one: () => Promise<unknown>,
): Promise<void> => {
  const state = async () => [await rowOf(doc), await trail('goodsReceipt', doc)];
  const before = await state();
  expect(await toldBy(one)).toEqual([]);
  expect(await state()).toEqual(before);
};

/**
 * Whatever a case was about: the orders and the requests agree, nothing moved in any store, and this year's
 * series gave no number; and every receipt is of its store's branch, names lines that its order sends to
 * that store, each once and at the order's price, and says of each that what was refused is the
 * difference. Only one that was posted has a number and a day, and only one cancelled the stamp of it.
 */
export const receiptsHeldAfterEach = async (): Promise<void> => {
  await closingHeldAfterEach();
  expect(await AdministrationStockMovementModel.countDocuments(), 'a draft moves nothing').toBe(0);
  const counters = await AdministrationCounterModel.find({ key: /^goodsReceipt:/ })
    .lean()
    .exec();
  expect(counters.map(({ seq }) => seq)).toEqual([0]);
  const [receipts, orders, stores] = await Promise.all([
    AdministrationGoodsReceiptModel.find().lean().exec(),
    AdministrationPurchaseOrderModel.find().lean().exec(),
    AdministrationWarehouseModel.find().lean().exec(),
  ]);
  const due = new Map(
    orders.flatMap(({ _id, lines }) =>
      lines.map((line): [string, string] => [
        `${String(_id)}:${String(line._id)}`,
        `${String(line.deliveryWarehouseId)} ${String(line.itemId)} ${String(line.unitPriceMinor)}`,
      ]),
    ),
  );
  for (const { _id, status, warehouseId, purchaseOrderId, lines, ...receipt } of receipts) {
    const name = `${String(_id)} ${status}`;
    const store = stores.find((one) => one._id.equals(warehouseId));
    expect(String(receipt.branchId), `${name}: its store's branch`).toBe(String(store?.branchId));
    expect(
      lines.map(
        (line) => `${String(warehouseId)} ${String(line.itemId)} ${String(line.unitPriceMinor)}`,
      ),
      `${name}: its order's lines`,
    ).toEqual(lines.map((line) => due.get(`${String(purchaseOrderId)}:${String(line.poLineId)}`)));
    expect(new Set(lines.map(({ poLineId }) => String(poLineId))).size, name).toBe(lines.length);
    for (const { qty, acceptedQty, rejectedQty, returnedQty } of lines) {
      expect([rejectedQty, returnedQty], name).toEqual([qty - acceptedQty, 0]);
    }
    const stamps = [receipt.number, receipt.businessDate, receipt.postedAt, receipt.postedByUserId];
    expect(
      stamps.map((one) => one !== null),
      name,
    ).toEqual(stamps.map(() => status === 'posted'));
    expect(receipt.cancelledAt !== null, name).toBe(status === 'cancelled');
  }
};

export const bootReceipts = async (label: string): Promise<ReceiptWorld> => {
  const closing = await bootOrderClosing(label);
  here = closing as ReceiptWorld;
  const { atA, atB, paper } = here;
  const both = [RECEIPTS, RECEIVE];
  const files = ['file.view', 'file.edit', 'file.delete'];
  here.karim = await called(await signIn('karim', [...both, ...files], 'branch', atA), [
    'كريم',
    'Karim',
  ]);
  here.company = await signIn('company', both, 'organization', atB);
  here.unit = await signIn('unit', both, 'department', atA);
  here.blind = await signIn('blind', [RECEIVE], 'branch', atA);
  here.reader = await signIn('reader', [RECEIPTS], 'branch', atA);
  const item = (ar: string, en: string): Promise<AdministrationItemDto> =>
    made('/items', { name: { ar, en }, categoryId: paper.categoryId, unitId: paper.unitId });
  here.pen = await item('قلم', 'Pen');
  here.glue = await item('صمغ', 'Glue');

  const all = [paper, here.toner, here.pen, here.glue];
  supply = await need(all.map((one) => [one, 2_000] as const));
  award = await awarded(all.map((_, i) => ({ for: [[supply, 2_000, i]] })));
  return here;
};
