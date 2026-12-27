// What the suites of the supplier returns share (P5 plan §12.2): who writes one, who reads it and what
// each may open beside it, over the orders, the stores and the receipts' people of
// `goods-receipt-world.ts`; goods that came in on a posted receipt; a return brought by the module's own
// routes to wherever a case begins; and what is held after every case.
//
// No route posts a receipt before P5.8, nor a return before P5.7b. `arrived` and `posted` write here what
// those postings will, the order's part of each by the orders' own functions, in one transaction.
import { Types } from 'mongoose';
import { expect } from 'vitest';
import {
  type AdministrationGoodsReceiptDetailDto,
  type AdministrationSupplierReturnDetailDto,
} from '@ecms/contracts';
import { FileModel } from '../../../src/platform/files/file.model';
import { unitOfWork } from '../../../src/platform/kernel/unit-of-work';
import { rbacService } from '../../../src/platform/rbac';
import { giveBackReceivedLines } from '../../../src/modules/administration/procurement/purchase-orders';
import { cairoYmd } from '../../../src/modules/administration/shared/cairo-day';
import { AdministrationCounterModel } from '../../../src/modules/administration/shared/counter.model';
import { AdministrationGoodsReceiptModel } from '../../../src/modules/administration/warehouses/goods-receipts/goods-receipt.model';
import { AdministrationStockMovementModel } from '../../../src/modules/administration/warehouses/stock/stock-movement.model';
import { AdministrationSupplierReturnModel } from '../../../src/modules/administration/warehouses/supplier-returns/supplier-return.model';
import { administrationSupplierReturnRepository } from '../../../src/modules/administration/warehouses/supplier-returns/supplier-return.repository';
import {
  bootReceipts,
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
let serial = 0;
/** Of a year gone by: none of them is a number that this year's series gave. */
const nextNumber = (): string => `SRN-2024-${String((serial += 1)).padStart(6, '0')}`;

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

// ── What came in ────────────────────────────────────────────────────────────

/** A posted receipt, as a return of it is begun: its lines by their place on it. */
export interface Arrived {
  id: string;
  number: string;
  order: Order;
  storeId: string;
  lines: readonly { lineId: string }[];
}
/** What a posted receipt accepted of an order. `kept` is false for the lines of what no store keeps. */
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
  const { lines } = await receiptRowOf({ id });
  await plantReceipt(
    { id },
    Object.fromEntries(lines.map((_, i) => [`lines.${String(i)}.movedStock`, kept(i)])),
  );
  return {
    id,
    number,
    order,
    storeId: store.id,
    lines: lines.map(({ _id }) => ({ lineId: String(_id) })),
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
/** A draft posted: its receipt says what went back, and its order gets it where it still can. */
export const posted = async (doc: { id: string }, at = new Date()): Promise<Return> => {
  const { goodsReceiptId, purchaseOrderId, lines } = await rowOf(doc);
  const by = new Types.ObjectId(here.keeper.id);
  await unitOfWork(async (session) => {
    const { gaveBack } = await giveBackReceivedLines(
      {
        purchaseOrderId: String(purchaseOrderId),
        lines: lines.map(({ poLineId, qty }) => ({ poLineId: String(poLineId), qty })),
        entryError: lines.every(({ reasonCode }) => reasonCode === 'entryError'),
      },
      { userId: String(by), at },
      session,
    );
    for (const { grnLineId, qty } of lines) {
      await AdministrationGoodsReceiptModel.collection.updateOne(
        { _id: goodsReceiptId, 'lines._id': grnLineId },
        { $inc: { 'lines.$.returnedQty': qty } },
        { session },
      );
    }
    await AdministrationSupplierReturnModel.collection.updateOne(
      { _id: new Types.ObjectId(doc.id) },
      {
        $set: {
          ...{ status: 'posted', number: nextNumber(), gaveBack, postedAt: at, postedByUserId: by },
          businessDate: new Date(`${cairoYmd(at)}T00:00:00.000Z`),
        },
        $inc: { __v: 1 },
      },
      { session },
    );
  });
  return shown(doc);
};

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

/** That an act left the return as it was, its row and its trail, and told nobody of anything. */
export const untouched = async (
  doc: { id: string },
  one: () => Promise<unknown>,
): Promise<void> => {
  const state = async () => [await rowOf(doc), await trail('supplierReturn', doc)];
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
 * Whatever a case was about: an order received what its posted receipts accepted, less what its posted
 * returns gave it back, and the requests agree; a line of a receipt says that so much went back of it as
 * the posted returns took; nothing moved in any store, and this year's series gave no number. And every
 * return is its receipt's: its store, its branch, its order and its supplier; each line once, with the
 * item, the unit, the price and the stock that the receipt says; wholly a correction, or none. Only one
 * that was posted has a number and a day, and only one cancelled the stamp of it.
 */
export const returnsHeldAfterEach = async (): Promise<void> => {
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
  expect(await AdministrationStockMovementModel.countDocuments(), 'a draft moves nothing').toBe(0);
  const counters = await AdministrationCounterModel.find({ key: /^(goodsReceipt|supplierReturn):/ })
    .lean()
    .exec();
  expect(counters.map(({ seq }) => seq)).toEqual([0, 0]);

  const { receipts, returns } = await rows();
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
  // No collection is made inside the transaction that posts the first of them.
  await administrationSupplierReturnRepository.ensureCollection();
  return here;
};
