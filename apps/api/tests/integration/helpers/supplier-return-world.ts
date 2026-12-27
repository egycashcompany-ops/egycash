// What the suites of the supplier returns share (P5 plan §12.2): who writes one, who reads it and what
// each may open beside it, over the orders, the stores and the receipts' people of
// `goods-receipt-world.ts`; goods that came in on a posted receipt, and are in its store; a return brought
// by the module's own routes to wherever a case begins, posted among them; and what is held after every
// case.
//
// No route posts a receipt before P5.8. `received` writes here what that posting will: the order's part by
// the orders' own function, and the stock through the ledger's own door.
import { Types } from 'mongoose';
import { expect, vi } from 'vitest';
import {
  type AdministrationGoodsReceiptDetailDto,
  type AdministrationItemDto,
  type AdministrationSupplierReturnDetailDto,
  type AdministrationWarehouseDto,
} from '@ecms/contracts';
import { FileModel } from '../../../src/platform/files/file.model';
import { unitOfWork } from '../../../src/platform/kernel/unit-of-work';
import { rbacService } from '../../../src/platform/rbac';
import { AdministrationItemModel } from '../../../src/modules/administration/catalog/items/item.model';
import { AdministrationCounterModel } from '../../../src/modules/administration/shared/counter.model';
import { AdministrationGoodsReceiptModel } from '../../../src/modules/administration/warehouses/goods-receipts/goods-receipt.model';
import {
  ensureStockRows,
  postStockLegs,
  stockReady,
  type StockLeg,
  type StockPosted,
  type StockSource,
} from '../../../src/modules/administration/warehouses/stock';
import { AdministrationStockBalanceModel } from '../../../src/modules/administration/warehouses/stock/stock-balance.model';
import { AdministrationStockMovementModel } from '../../../src/modules/administration/warehouses/stock/stock-movement.model';
import { AdministrationSupplierReturnModel } from '../../../src/modules/administration/warehouses/supplier-returns/supplier-return.model';
import { AdministrationWarehouseModel } from '../../../src/modules/administration/warehouses/warehouses/warehouse.model';
import { stockBooks } from './administration-fixtures';
import {
  bootReceipts,
  change,
  made,
  nowhere,
  orderOf,
  plantReceipt,
  rowOf as receiptRowOf,
  type Lines,
  type ReceiptWorld,
} from './goods-receipt-world';
import {
  answered,
  as,
  called,
  ordersHeld,
  receive,
  signIn,
  booksOf,
  toldBy,
  trail,
  type Answer,
  type Named,
  type Order,
  type Person,
} from './order-closing-world';

export const RETURNS = 'administrationSupplierReturn.view';
export const RETURN = 'administrationSupplierReturn.create';

export type Return = AdministrationSupplierReturnDetailDto;
/** What an act needs of a return as its caller last read it. */
export type Read = Pick<Return, 'id' | 'version'>;

/**
 * Beside the receipts' people, of whom منى and هالة hold the receipts' keys and none of the returns'. The
 * four whom both worlds have hold the returns' here.
 */
export interface ReturnWorld extends ReceiptWorld {
  /** Who gives back from A's store, and holds the platform's file keys, to try its routes; and from B's. */
  amira: Named;
  adel: Named;
  /** The returns' two keys over the company, and over a department of A. */
  company: Person;
  unit: Person;
  /** Who writes in A and may read none; and who reads A's and writes none. */
  blind: Person;
  reader: Person;
}

let here: ReturnWorld;

/** The same person with one key more, over a reach of its own. */
export const alsoHolds = async (
  who: Person,
  key: string,
  scope: 'branch' | 'organization',
): Promise<Person> => {
  const { world } = here;
  const name = `Administration ${who.email} ${key}`;
  const role = await rbacService.createRole(
    { name: { en: name, ar: name }, permissionKeys: [key] },
    world.adminId,
  );
  await rbacService.ensureAssignment(who.id, String(role._id), scope);
  return { ...who, token: await world.login(who.email) };
};

// ── The stores and what they hold ───────────────────────────────────────────

let stores = 0;
/** A store of A's that no other case knows, so that what it holds is the case's own. */
export const storeOf = (
  over: Record<string, unknown> = {},
): Promise<AdministrationWarehouseDto> => {
  const code = `SR-${String((stores += 1)).padStart(3, '0')}`;
  return made('/warehouses', {
    ...{ code, name: { ar: `مخزن ${code}`, en: `Store ${code}` } },
    ...{ branchId: here.atA.branchId, type: 'main', ...over },
  });
};
/** Written past the routes: a draft holds its store, and a unit is locked once its item has moved. */
export const plantStore = async ({ id }: { id: string }, set: object): Promise<void> => {
  await AdministrationWarehouseModel.updateOne({ _id: id }, { $set: set }).exec();
};
export const plantItem = async ({ id }: { id: string }, set: object): Promise<void> => {
  await AdministrationItemModel.updateOne({ _id: id }, { $set: set }).exec();
};
/** An item edited as it stands now: its first movement raised its version. */
export const changeItem = async (
  { id }: { id: string },
  body: Record<string, unknown>,
): Promise<AdministrationItemDto> =>
  change(
    '/items',
    answered<AdministrationItemDto>(await as({ token: here.world.adminToken }).get(`/items/${id}`)),
    body,
  );

/** What a document posts through the ledger, as its own posting would, in a transaction of its own. */
const moves = async (
  legs: readonly StockLeg[],
  source: StockSource,
  act: { at: Date; byUserId: Types.ObjectId },
): Promise<StockPosted> => {
  await stockReady();
  await ensureStockRows(
    legs.map(({ warehouseId, itemId }) => ({
      warehouseId: String(warehouseId),
      itemId: String(itemId),
    })),
  );
  return unitOfWork((session) => postStockLegs(legs, source, act, session));
};
/** So many of an item brought into a store, or taken out of it, by an adjustment that is not on file. */
export const adjusted = async (
  store: { id: string },
  item: Pick<AdministrationItemDto, 'id' | 'code' | 'unitId'>,
  by: number,
): Promise<void> => {
  await moves(
    [
      {
        ...{ index: 0, lineId: new Types.ObjectId(), warehouseId: new Types.ObjectId(store.id) },
        ...{ itemId: new Types.ObjectId(item.id), itemCode: item.code },
        ...{ unitId: new Types.ObjectId(item.unitId), qty: Math.abs(by) },
        ...{ kind: by < 0 ? 'adjustmentOut' : 'adjustmentIn', reasonCode: null, reason: null },
        ...{ unitCostMinor: null, currency: null },
      },
    ],
    { docType: 'stockAdjustment', docId: new Types.ObjectId(), docNumber: 'ADJ-TEST' },
    { at: new Date(), byUserId: new Types.ObjectId(here.keeper.id) },
  );
};
export const onHand = async (store: { id: string }, item: { id: string }): Promise<number> =>
  (
    await AdministrationStockBalanceModel.findOne({ warehouseId: store.id, itemId: item.id })
      .lean()
      .exec()
  )?.onHandQty ?? 0;
export const movementsOf = ({ id }: { id: string }) =>
  AdministrationStockMovementModel.find({ 'source.docId': new Types.ObjectId(id) })
    .sort({ _id: 1 })
    .lean()
    .exec();

// ── What came in ────────────────────────────────────────────────────────────

/** A posted receipt, as a return of it is begun: its lines by their place on it. */
export interface Arrived {
  id: string;
  number: string;
  order: Order;
  storeId: string;
  lines: readonly { lineId: string }[];
}
/**
 * What a posted receipt accepted of an order, put into its store. What no store keeps moves nothing, by
 * the ledger's own word; `kept` is false for a line whose item no store kept when it came.
 */
export const received = async (
  order: Order,
  accepted: Parameters<typeof receive>[1],
  {
    store = here.storeA,
    kept = () => true,
    at,
  }: { store?: { id: string }; kept?: (place: number) => boolean; at?: Date } = {},
): Promise<Arrived> => {
  const { receiptId: id, number } = await receive(order, accepted, {
    store,
    ...(at === undefined ? {} : { at }),
  });
  const { _id, warehouseId, currency, lines, postedAt } = await receiptRowOf({ id });
  const legs = lines.flatMap((line, index): StockLeg[] =>
    line.acceptedQty === 0 || !kept(index)
      ? []
      : [
          {
            ...{ index, lineId: line._id, warehouseId, itemId: line.itemId },
            ...{ itemCode: line.itemCode, unitId: line.unitId, qty: line.acceptedQty },
            ...{ kind: 'goodsReceipt', reasonCode: null, reason: null },
            ...{ unitCostMinor: line.unitPriceMinor, currency },
          },
        ],
  );
  const { posted: moved } = await moves(
    legs,
    { docType: 'goodsReceipt', docId: _id, docNumber: number },
    { at: postedAt ?? new Date(), byUserId: new Types.ObjectId(here.keeper.id) },
  );
  await plantReceipt(
    { id },
    Object.fromEntries(
      lines.map((line, i) => [`lines.${String(i)}.movedStock`, moved.has(String(line._id))]),
    ),
  );
  return {
    id,
    number,
    order,
    storeId: store.id,
    lines: lines.map((line) => ({ lineId: String(line._id) })),
  };
};
/** All that an order of A's sends to one store, on one receipt: the order closes as it comes. */
export const arrived = async (
  wanted: Parameters<typeof orderOf>[0],
  over: Parameters<typeof received>[2] = {},
): Promise<Arrived> => {
  const [[, , store] = []] = wanted;
  return received(
    await orderOf(wanted),
    wanted.map(([, qty], place) => [place, qty] as const),
    { ...(store === undefined ? {} : { store }), ...over },
  );
};

// ── A return ────────────────────────────────────────────────────────────────

export const BASE = '/supplier-returns';
export const at = ({ id }: { id: string }): string => `${BASE}/${id}`;
/** What goes back of the receipt's line at a place, as damaged unless the case says why. */
export const back = (
  { lines }: Pick<Arrived, 'lines'>,
  place: number,
  qty: number,
  over: Record<string, unknown> = {},
): Record<string, unknown> => ({
  grnLineId: lines[place]?.lineId ?? nowhere().id,
  qty,
  reasonCode: 'damaged',
  ...over,
});
export const write = (
  who: { token: string },
  receipt: { id: string },
  lines: Lines = [],
  over: Record<string, unknown> = {},
  activeBranchId?: string,
): Promise<Answer> =>
  as(who, activeBranchId).post(BASE, { goodsReceiptId: receipt.id, lines, ...over });
export const got = (res: Answer, status = 200): Return => answered<Return>(res, status);
/** A draft on a receipt, by whoever keeps its store. */
export const begun = async (
  receipt: Arrived,
  lines: Lines = [],
  over: Record<string, unknown> = {},
  who: Person = receipt.storeId === here.storeB.id ? here.adel : here.amira,
): Promise<Return> => got(await write(who, receipt, lines, over), 201);
export const shown = async (
  doc: { id: string },
  who: { token: string } = here.company,
  activeBranchId?: string,
): Promise<Return> => got(await as(who, activeBranchId).get(at(doc)));
export const edit = (
  who: { token: string },
  doc: Read,
  body: Record<string, unknown>,
  activeBranchId?: string,
): Promise<Answer> => as(who, activeBranchId).patch(at(doc), { version: doc.version, ...body });
/** The cancel of a draft, which is how a store is let go of. */
export const letGo = (
  who: { token: string },
  doc: Read,
  activeBranchId?: string,
): Promise<Answer> => as(who, activeBranchId).post(`${at(doc)}/cancel`, { version: doc.version });
/** What is left to return of a receipt, as the form that begins a return asks it. */
export const left = (
  who: { token: string },
  { id }: { id: string },
  activeBranchId?: string,
): Promise<Answer> =>
  as(who, activeBranchId).get(`/goods-receipts/returnable-lines?goodsReceiptId=${id}`);
/** The record of the receipt, which says what went back of it. */
export const receiptShown = async (
  { id }: { id: string },
  who: { token: string } = here.mona,
): Promise<AdministrationGoodsReceiptDetailDto> =>
  answered(await as(who).get(`/goods-receipts/${id}`));

export const rowOf = async ({ id }: { id: string }) => {
  const row = await AdministrationSupplierReturnModel.findById(id).lean().exec();
  if (row === null) throw new Error('the return is stored');
  return row;
};
export const returnsOf = ({ id }: { id: string }): Promise<number> =>
  AdministrationSupplierReturnModel.countDocuments({ goodsReceiptId: id }).exec();
/** Written past the routes: what a case needs and no route can leave, which the case says why. */
export const plantReturn = async (
  { id }: { id: string },
  set: Record<string, unknown>,
): Promise<void> => {
  await AdministrationSupplierReturnModel.collection.updateOne(
    { _id: new Types.ObjectId(id) },
    { $set: set },
  );
};
/** The posting's own route. */
export const post = (who: { token: string }, doc: Read, activeBranchId?: string): Promise<Answer> =>
  as(who, activeBranchId).post(`${at(doc)}/post`, { version: doc.version });
/** A draft posted by whoever keeps its store; on `day`, by the server's own clock, where a case names one. */
export const posted = async (doc: Read & Pick<Return, 'branchId'>, day?: Date): Promise<Return> => {
  if (day !== undefined) {
    vi.useFakeTimers({ toFake: ['Date'], now: day, shouldAdvanceTime: true });
  }
  try {
    return got(await post(doc.branchId === here.atB.branchId ? here.adel : here.amira, doc));
  } finally {
    vi.useRealTimers();
  }
};
/** The returns' series, one a year: how many numbers each has given. */
const seriesOf = () =>
  AdministrationCounterModel.find({ key: /^supplierReturn:/ })
    .lean()
    .exec();
/** How many numbers were ever given, whatever their years: a run may begin in one and end in the next. */
export const numbersGiven = async (): Promise<number> =>
  (await seriesOf()).reduce((sum, { seq }) => sum + seq, 0);

const photo = (label: string) => ({
  buffer: Buffer.from(`%PDF-1.4 ${label}`),
  filename: `${label}.pdf`,
  contentType: 'application/pdf',
});
export const FINDING = 'محضر الفحص';
export const attach = (
  who: { token: string },
  doc: Read,
  {
    file = photo(FINDING),
    activeBranchId,
  }: { file?: ReturnType<typeof photo>; activeBranchId?: string } = {},
): Promise<Answer> =>
  as(who, activeBranchId).upload(
    `${at(doc)}/attachments`,
    { label: FINDING, version: String(doc.version) },
    file,
  );
export const paperOf = (doc: Return): string =>
  `${at(doc)}/attachments/${doc.attachments[0]?.attachmentId ?? nowhere().id}`;
export const takeOff = (who: { token: string }, doc: Return): Promise<Answer> =>
  as(who).delete(`${paperOf(doc)}?version=${String(doc.version)}`);
export const filesOf = ({ id }: { id: string }) =>
  FileModel.find({ 'entityRef.entityType': 'supplierReturn', 'entityRef.entityId': id })
    .sort({ _id: 1 })
    .lean()
    .exec();

/**
 * That an act left the return as it was, its row and its trail, what its receipt says went back, its order,
 * its requests, what its store holds and its series; and told nobody of anything.
 */
export const untouched = async (
  doc: { id: string },
  one: () => Promise<unknown>,
): Promise<void> => {
  const { goodsReceiptId, purchaseOrderId, warehouseId } = await rowOf(doc);
  const state = async () => [
    await rowOf(doc),
    await trail('supplierReturn', doc),
    await receiptRowOf({ id: String(goodsReceiptId) }),
    await booksOf({ orders: [{ id: String(purchaseOrderId) }] }),
    await AdministrationStockBalanceModel.find({ warehouseId, moveSeq: { $gt: 0 } })
      .sort({ _id: 1 })
      .lean()
      .exec(),
    await movementsOf(doc),
    await numbersGiven(),
  ];
  const before = await state();
  expect(await toldBy(one)).toEqual([]);
  expect(await state()).toEqual(before);
};

const summed = (of: readonly (readonly [id: unknown, qty: number])[]): Map<string, number> => {
  const sums = new Map<string, number>();
  for (const [id, qty] of of) sums.set(String(id), (sums.get(String(id)) ?? 0) + qty);
  return sums;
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
    AdministrationStockMovementModel.find({ 'source.docType': { $ne: 'stockAdjustment' } })
      .lean()
      .exec(),
  ]);
  const row = (...facts: unknown[]): string => facts.map(String).join(' ');
  const moves = <L extends { _id: Types.ObjectId; itemId: Types.ObjectId; movedStock: unknown }>(
    kind: string,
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
 * Whatever a case was about, worked out of the documents: an order received what its posted receipts
 * accepted, less what its posted returns gave it back, and the requests agree; a line of a receipt says
 * that so much went back of it as the posted returns took, and never more than it accepted; a store holds
 * what moved in it, never less than nothing, and it moved what the posted documents say; each year's
 * series gave as many numbers as there are posted returns, from the first and with no gap. And every
 * return is its receipt's: its store, its branch, its order and its supplier; each line once, with the
 * item, the unit, the price and the stock that the receipt says; wholly a correction, or none. Only one
 * that was posted has a number, a day and the names of that day, and only one cancelled the stamp of it.
 */
export const returnsHeldAfterEach = async (): Promise<void> => {
  vi.useRealTimers();
  const rows = async () => ({
    receipts: await AdministrationGoodsReceiptModel.find().lean().exec(),
    returns: await AdministrationSupplierReturnModel.find().lean().exec(),
  });
  await ordersHeld(async () => {
    const { receipts, returns } = await rows();
    const came = receipts.filter(({ status }) => status === 'posted');
    const gone = returns.filter(({ gaveBack }) => gaveBack === true);
    return summed([
      ...came.flatMap(({ lines }) =>
        lines.map(({ poLineId, acceptedQty }) => [poLineId, acceptedQty] as const),
      ),
      ...gone.flatMap(({ lines }) => lines.map(({ poLineId, qty }) => [poLineId, -qty] as const)),
    ]);
  });
  const { moved, stands } = await stockBooks();
  expect(stands, 'a store holds what moved in it').toEqual(moved);
  expect(Object.values(stands).filter(({ onHandQty }) => onHandQty < 0)).toEqual([]);
  const books = await movedBooks();
  expect(books.moved, 'and what was posted is what moved').toEqual(books.asked);

  const { receipts, returns } = await rows();
  expect(
    returns.flatMap(({ number }) => (number === null ? [] : [number])).sort(),
    'a number for each that was posted, and none lost',
  ).toEqual(
    (await seriesOf())
      .flatMap(({ key, seq }) =>
        Array.from(
          { length: seq },
          (_, i) => `SRN-${key.slice(-4)}-${String(i + 1).padStart(6, '0')}`,
        ),
      )
      .sort(),
  );
  const took = summed(
    returns
      .filter(({ status }) => status === 'posted')
      .flatMap(({ lines }) => lines.map(({ grnLineId, qty }) => [grnLineId, qty] as const)),
  );
  for (const { number, lines } of receipts) {
    expect(
      lines.map(({ returnedQty }) => returnedQty),
      `${String(number)}: what went back of it`,
    ).toEqual(lines.map(({ _id }) => took.get(String(_id)) ?? 0));
    expect(
      lines.filter(({ acceptedQty, returnedQty }) => returnedQty > acceptedQty),
      `${String(number)}: no more than came`,
    ).toEqual([]);
  }
  for (const doc of returns) {
    const name = `${String(doc._id)} ${doc.status}`;
    const receipt = receipts.find(({ _id }) => _id.equals(doc.goodsReceiptId));
    if (receipt === undefined) throw new Error(`${name} is of no receipt`);
    const facts = (of: Omit<typeof receipt, 'lines'> | typeof doc) => ({
      ...{ store: of.warehouseId, branch: of.branchId, order: of.purchaseOrderId },
      ...{ orderNumber: of.purchaseOrderNumber, buyers: of.purchaseOrderBranchId },
      ...{ supplierId: of.supplierId, supplier: of.supplier, currency: of.currency },
    });
    expect(facts(doc), `${name}: its receipt's`).toEqual(facts(receipt));
    expect(doc.goodsReceiptNumber, name).toBe(receipt.number);
    const copied = (line: (typeof doc.lines)[number] | (typeof receipt.lines)[number]) => ({
      ...{ poLineId: line.poLineId, itemId: line.itemId, itemCode: line.itemCode },
      ...{ itemName: line.itemName, unitId: line.unitId, unitName: line.unitName },
      ...{ unitPriceMinor: line.unitPriceMinor, movedStock: line.movedStock },
    });
    const own = new Map(receipt.lines.map((line) => [String(line._id), copied(line)]));
    expect(doc.lines.map(copied), `${name}: its receipt's lines`).toEqual(
      doc.lines.map(({ grnLineId }) => own.get(String(grnLineId))),
    );
    expect(new Set(doc.lines.map(({ grnLineId }) => String(grnLineId))).size, name).toBe(
      doc.lines.length,
    );
    const corrects = doc.lines.map(({ reasonCode }) => reasonCode === 'entryError');
    expect(new Set(corrects).size, `${name}: one thing`).toBeLessThan(2);
    const stamps = [doc.number, doc.businessDate, doc.postedAt, doc.postedByUserId, doc.gaveBack];
    expect(
      stamps.map((one) => one !== null),
      name,
    ).toEqual(stamps.map(() => doc.status === 'posted'));
    if (doc.status !== 'posted') {
      expect([doc.postedByName, doc.keeperEmployeeId, doc.keeperName], name).toEqual([
        ...[null, null, null],
      ]);
    }
    expect(doc.cancelledAt !== null, name).toBe(doc.status === 'cancelled');
  }
};

export const bootReturns = async (label: string): Promise<ReturnWorld> => {
  const receipts = await bootReceipts(label);
  here = { ...receipts } as ReturnWorld;
  const { atA, atB } = here;
  const both = [RETURNS, RETURN];
  const files = ['file.view', 'file.edit', 'file.delete'];
  here.amira = await called(await signIn('amira', [...both, ...files], 'branch', atA), [
    'أميرة',
    'Amira',
  ]);
  here.adel = await called(await signIn('adel', both, 'branch', atB), ['عادل', 'Adel']);
  here.company = await signIn('returns-company', both, 'organization', atB);
  here.unit = await signIn('returns-unit', both, 'department', atA);
  here.blind = await signIn('returns-blind', [RETURN], 'branch', atA);
  here.reader = await signIn('returns-reader', [RETURNS], 'branch', atA);
  return here;
};
