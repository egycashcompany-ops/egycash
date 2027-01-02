// What the suites of the goods receipts share (P5 plan §12.2): who writes one, who reads it and who may do
// neither, over the orders, the two stores and the chain of `order-closing-world.ts`; an order that many
// cases may begin from; a receipt brought by the module's own routes to wherever a case begins, posted
// among them; and what is held after every case, over every receipt, every return and the whole ledger.
import { Types } from 'mongoose';
import { expect, vi } from 'vitest';
import {
  formatAdministrationNumber,
  type AdministrationGoodsReceiptDetailDto,
  type AdministrationItemDto,
  type AdministrationPurchaseOrderDetailDto,
  type AdministrationWarehouseDto,
} from '@ecms/contracts';
import { AuditLogModel } from '../../../src/platform/audit/audit.model';
import { FileModel } from '../../../src/platform/files/file.model';
import { AdministrationPurchaseOrderModel } from '../../../src/modules/administration/procurement/purchase-orders/purchase-order.model';
import { AdministrationCounterModel } from '../../../src/modules/administration/shared/counter.model';
import { AdministrationGoodsReceiptModel } from '../../../src/modules/administration/warehouses/goods-receipts/goods-receipt.model';
import { administrationGoodsReceiptRepository as repository } from '../../../src/modules/administration/warehouses/goods-receipts/goods-receipt.repository';
import { AdministrationStockBalanceModel } from '../../../src/modules/administration/warehouses/stock/stock-balance.model';
import { AdministrationStockMovementModel } from '../../../src/modules/administration/warehouses/stock/stock-movement.model';
import { AdministrationSupplierReturnModel } from '../../../src/modules/administration/warehouses/supplier-returns/supplier-return.model';
import { AdministrationWarehouseModel } from '../../../src/modules/administration/warehouses/warehouses/warehouse.model';
import { refusal } from './administration-fixtures';
import {
  BY_HAND,
  RECEIPTS,
  RECEIVE,
  answered,
  as,
  awarded,
  booksOf,
  bootOrderClosing,
  called,
  closingHeldAfterEach,
  drafted,
  need,
  read,
  sent,
  signIn,
  summed,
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
  /** What an order buys and no store keeps: it is received, and moves nothing. */
  visit: AdministrationItemDto;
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

/** The posting's own route. */
export const post = (who: { token: string }, doc: Read, activeBranchId?: string): Promise<Answer> =>
  as(who, activeBranchId).post(`${at(doc)}/post`, { version: doc.version });
/** What `act` does while the server's clock begins at `day`, where a case names one. */
export const onDay = async <T>(day: Date | undefined, act: () => Promise<T>): Promise<T> => {
  if (day === undefined) return act();
  vi.useFakeTimers({ toFake: ['Date'], now: day, shouldAdvanceTime: true });
  try {
    return await act();
  } finally {
    vi.useRealTimers();
  }
};
/** A draft posted by whoever keeps its store; on `day`, by the server's own clock, where a case names one. */
export const posted = (doc: Read & Pick<Receipt, 'branchId'>, day?: Date): Promise<Receipt> =>
  onDay(day, async () =>
    got(await post(doc.branchId === here.atB.branchId ? here.hala : here.mona, doc)),
  );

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
/** Its paper: a draft's preview, or a print of record. The body is empty, unless a case sends one. */
export const print = (
  who: { token: string },
  doc: { id: string },
  body: Record<string, unknown> = {},
  activeBranchId?: string,
): Promise<Answer> => as(who, activeBranchId).post(`${at(doc)}/print`, body);
export const SIGNED = 'إذن استلام موقع';
export const copyAt = (doc: { id: string }): string => `${at(doc)}/signed-copy`;
/** The copy of its paper that was signed, filed over the one it has, if any. */
export const fileCopy = (
  who: { token: string },
  doc: Read,
  {
    file = pdf(SIGNED),
    activeBranchId,
  }: { file?: ReturnType<typeof pdf>; activeBranchId?: string } = {},
): Promise<Answer> =>
  as(who, activeBranchId).upload(copyAt(doc), { version: String(doc.version) }, file);
export const withdrawCopy = (
  who: { token: string },
  doc: Read,
  activeBranchId?: string,
): Promise<Answer> =>
  as(who, activeBranchId).delete(`${copyAt(doc)}?version=${String(doc.version)}`);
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

// ── What it moved ───────────────────────────────────────────────────────────

export const onHand = async (store: { id: string }, item: { id: string }): Promise<number> =>
  (
    await AdministrationStockBalanceModel.findOne({ warehouseId: store.id, itemId: item.id })
      .lean()
      .exec()
  )?.onHandQty ?? 0;
/** The movements of one document, whatever its kind, in the order they were written. */
export const movementsOf = ({ id }: { id: string }) =>
  AdministrationStockMovementModel.find({ 'source.docId': new Types.ObjectId(id) })
    .sort({ _id: 1 })
    .lean()
    .exec();

type Numbered = 'goodsReceipt' | 'supplierReturn' | 'stockIssue' | 'stockReturn';
/** A document's series, one a year: how many numbers each has given. */
const seriesOf = (kind: Numbered) =>
  AdministrationCounterModel.find({ key: new RegExp(`^${kind}:`) })
    .lean()
    .exec();
/** How many numbers were ever given, whatever their years: a run may begin in one and end in the next. */
export const numbersGiven = async (kind: Numbered = 'goodsReceipt'): Promise<number> =>
  (await seriesOf(kind)).reduce((sum, { seq }) => sum + seq, 0);
/** That the series gave each posted document its number, each year's from the first and with no gap. */
export const numbersHeld = async (
  kind: Numbered,
  rows: readonly { number: string | null }[],
): Promise<void> => {
  expect(
    rows
      .flatMap(({ number }) => (number === null || number.startsWith(BY_HAND) ? [] : [number]))
      .sort(),
    'a number for each that was posted, and none lost',
  ).toEqual(
    (await seriesOf(kind))
      .flatMap(({ key, seq }) =>
        Array.from({ length: seq }, (_, i) =>
          formatAdministrationNumber(kind, Number(key.slice(-4)), i + 1),
        ),
      )
      .sort(),
  );
};
/** All that `warehouseId` holds of what has moved in it. */
export const storeHolds = (warehouseId: Types.ObjectId) =>
  AdministrationStockBalanceModel.find({ warehouseId, moveSeq: { $gt: 0 } })
    .sort({ _id: 1 })
    .lean()
    .exec();
/**
 * That an act left the receipt as it was, its row and its trail, its order, what its store holds, what it
 * moved and its series; and told nobody of anything.
 */
export const untouched = async (
  doc: { id: string },
  one: () => Promise<unknown>,
): Promise<void> => {
  const { purchaseOrderId, warehouseId } = await rowOf(doc);
  const state = async () => [
    await rowOf(doc),
    await trail('goodsReceipt', doc),
    await booksOf({ orders: [{ id: String(purchaseOrderId) }] }),
    await storeHolds(warehouseId),
    await movementsOf(doc),
    await numbersGiven(),
  ];
  const before = await state();
  expect(await toldBy(one)).toEqual([]);
  expect(await state()).toEqual(before);
};

/**
 * What the posted receipts and returns say that they moved, line by line, and what the ledger says of them
 * (P5 plan §7.15, check 4): one movement of a line that moves stock, and none of any other, of a draft or
 * of one let go of.
 */
const movedBooks = async (): Promise<{ asked: string[]; moved: string[] }> => {
  const [receipts, returns, movements] = await Promise.all([
    AdministrationGoodsReceiptModel.find({ status: 'posted' }).lean().exec(),
    AdministrationSupplierReturnModel.find({ status: 'posted' }).lean().exec(),
    AdministrationStockMovementModel.find({
      'source.docType': { $in: ['goodsReceipt', 'supplierReturn'] },
    })
      .lean()
      .exec(),
  ]);
  const row = (...facts: unknown[]): string => facts.map(String).join(' ');
  const moves = <L extends { _id: Types.ObjectId; itemId: Types.ObjectId; movedStock: unknown }>(
    kind: Numbered,
    doc: Pick<(typeof returns)[number], 'number' | 'warehouseId' | 'branchId'> &
      Pick<(typeof returns)[number], '_id' | 'postedAt' | 'postedByUserId'> & { lines: L[] },
    facts: (line: L) => unknown[],
  ): string[] =>
    doc.lines
      .filter(({ movedStock }) => movedStock === true)
      .map((line) =>
        row(
          ...[kind, doc._id, doc.number, line._id, doc.warehouseId, doc.branchId, line.itemId],
          ...[doc.postedAt?.toISOString(), doc.postedByUserId, ...facts(line)],
        ),
      );
  return {
    asked: [
      ...receipts.flatMap((doc) =>
        moves('goodsReceipt', doc, (line) => [
          ...['in', line.acceptedQty, null, null, line.unitPriceMinor, doc.currency],
        ]),
      ),
      // Why it left, and no price: that is the receipt's.
      ...returns.flatMap((doc) =>
        moves('supplierReturn', doc, (line) => [
          ...['out', line.qty, line.reasonCode, line.reason, null, null],
        ]),
      ),
    ].sort(),
    moved: movements
      .map(({ source, ...one }) =>
        row(
          ...[one.kind, source.docId, source.docNumber, source.lineId, one.warehouseId],
          ...[one.branchId, one.itemId, one.at.toISOString(), one.byUserId],
          ...[one.direction, one.qty, one.reasonCode, one.reason, one.unitCostMinor, one.currency],
        ),
      )
      .sort(),
  };
};

/**
 * The prints of record that the trail tells of each document of one kind, by its id: their numbers, the lowest
 * first.
 */
export const printsTold = async (
  entityType: 'goodsReceipt' | 'stockIssue' | 'stockReturn',
): Promise<ReadonlyMap<string, number[]>> => {
  const rows = await AuditLogModel.find({
    'entityRef.moduleId': 'administration',
    'entityRef.entityType': entityType,
    action: 'administrationPrint',
  })
    .lean()
    .exec();
  const told = new Map<string, number[]>();
  for (const { entityRef, changes } of rows) {
    const number = Number(changes.find(({ field }) => field === 'printNumber')?.new);
    const others = told.get(entityRef.entityId) ?? [];
    told.set(
      entityRef.entityId,
      [...others, number].sort((a, b) => a - b),
    );
  }
  return told;
};

/**
 * Whatever a case was about: the orders, the requests and the stores agree with the posted documents, the
 * stores moved what those say line by line, and each year's series gave as many numbers as there are
 * posted receipts, from the first and with no gap. And every receipt is of its store's branch, names lines
 * that its order sends to that store, each once and at the order's price, and says of each that what was
 * refused is the difference, whether it moved stock once it is posted, and that so much went back of it as
 * the posted returns took. Only one that was posted has a number, a day and the names of that day, is ever
 * counted as printed, by a row of the trail for each number, and may hold a signed copy; and only one
 * cancelled the stamp of it.
 */
export const receiptsHeldAfterEach = async (): Promise<void> => {
  await closingHeldAfterEach();
  const books = await movedBooks();
  expect(books.moved, 'and what was posted is what moved').toEqual(books.asked);
  const [receipts, returns, orders, stores, printed] = await Promise.all([
    AdministrationGoodsReceiptModel.find().lean().exec(),
    AdministrationSupplierReturnModel.find({ status: 'posted' }).lean().exec(),
    AdministrationPurchaseOrderModel.find().lean().exec(),
    AdministrationWarehouseModel.find().lean().exec(),
    printsTold('goodsReceipt'),
  ]);
  await numbersHeld('goodsReceipt', receipts);
  const took = summed(
    returns.flatMap(({ lines }) => lines.map(({ grnLineId, qty }) => [grnLineId, qty] as const)),
  );
  const due = new Map(
    orders.flatMap(({ _id, lines }) =>
      lines.map((line): [string, string] => [
        `${String(_id)}:${String(line._id)}`,
        `${String(line.deliveryWarehouseId)} ${String(line.itemId)} ${String(line.unitPriceMinor)}`,
      ]),
    ),
  );
  for (const { _id, status, warehouseId, purchaseOrderId, lines, ...receipt } of receipts) {
    const [name, isPosted] = [`${String(_id)} ${status}`, status === 'posted'];
    const store = stores.find((one) => one._id.equals(warehouseId));
    expect(String(receipt.branchId), `${name}: its store's branch`).toBe(String(store?.branchId));
    expect(
      lines.map(
        (line) => `${String(warehouseId)} ${String(line.itemId)} ${String(line.unitPriceMinor)}`,
      ),
      `${name}: its order's lines`,
    ).toEqual(lines.map((line) => due.get(`${String(purchaseOrderId)}:${String(line.poLineId)}`)));
    expect(new Set(lines.map(({ poLineId }) => String(poLineId))).size, name).toBe(lines.length);
    for (const { _id: lineId, qty, acceptedQty, movedStock, ...line } of lines) {
      const back = took.get(String(lineId)) ?? 0;
      expect([line.rejectedQty, line.returnedQty], name).toEqual([qty - acceptedQty, back]);
      expect(back, `${name}: no more than came`).toBeLessThanOrEqual(acceptedQty);
      expect(typeof movedStock, `${name}: whether it moved`).toBe(isPosted ? 'boolean' : 'object');
    }
    const stamps = [receipt.number, receipt.businessDate, receipt.postedAt, receipt.postedByUserId];
    expect(
      [...stamps, receipt.postedByName].map((one) => one !== null),
      name,
    ).toEqual([...stamps, null].map(() => isPosted));
    if (!isPosted) {
      expect([receipt.keeperEmployeeId, receipt.keeperName], name).toEqual([null, null]);
      expect([receipt.printCount, receipt.signedCopy], name).toEqual([0, null]);
    }
    expect(printed.get(String(_id)) ?? [], `${name}: a row for each print`).toEqual(
      Array.from({ length: receipt.printCount }, (_, i) => i + 1),
    );
    expect(receipt.lastPrintedAt !== null, `${name}: when it was`).toBe(receipt.printCount > 0);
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
  const item = (ar: string, en: string, stockTracked = true): Promise<AdministrationItemDto> =>
    made('/items', {
      ...{ name: { ar, en }, categoryId: paper.categoryId, unitId: paper.unitId, stockTracked },
    });
  here.pen = await item('قلم', 'Pen');
  here.glue = await item('صمغ', 'Glue');
  here.visit = await item('زيارة صيانة', 'Servicing visit', false);

  const all = [paper, here.toner, here.pen, here.glue, here.visit];
  supply = await need(all.map((one) => [one, 2_000] as const));
  award = await awarded(all.map((_, i) => ({ for: [[supply, 2_000, i]] })));
  return here;
};
