// What the two suites of the opening balances share (P5 plan §12.2): who writes, posts and reads them, in
// the world of the stock adjustments, for an adjustment is one of the things that may have moved an item
// before its opening; an opening brought by the module's own routes to wherever a case begins; and what
// is held after every case. `administration-opening-balances.spec.ts` has the draft, its record and its
// readers, `administration-opening-balance-postings.spec.ts` what is posted.
import { Types } from 'mongoose';
import { expect, vi } from 'vitest';
import {
  AUDIT_STREAM_TOPIC,
  topicRoom,
  type AdministrationOpeningBalanceDetailDto,
  type EntityChangedPayload,
} from '@ecms/contracts';
import { emitToRoom } from '../../../src/infrastructure/realtime/socket-server';
import { AuditLogModel } from '../../../src/platform/audit/audit.model';
import { AdministrationItemModel } from '../../../src/modules/administration/catalog/items/item.model';
import { addDaysYmd, cairoYmd } from '../../../src/modules/administration/shared/cairo-day';
import { AdministrationCounterModel } from '../../../src/modules/administration/shared/counter.model';
import { documentNumberAt } from '../../../src/modules/administration/shared/document-number';
import { AdministrationOpeningBalanceModel } from '../../../src/modules/administration/warehouses/opening-balances/opening-balance.model';
import { AdministrationStockBalanceModel } from '../../../src/modules/administration/warehouses/stock/stock-balance.model';
import { AdministrationStockMovementModel } from '../../../src/modules/administration/warehouses/stock/stock-movement.model';
import { AdministrationWarehouseModel } from '../../../src/modules/administration/warehouses/warehouses/warehouse.model';
import { refusal } from './administration-fixtures';
import {
  answered,
  as,
  bootAdjustments,
  heldAfterEach,
  pdf,
  person,
  type AdjustmentWorld,
  type Answer,
  type Lines,
  type Person,
} from './stock-adjustment-world';

export const STOCK = 'administrationStock.view';
export const OPEN = 'administrationStock.openBalance';
export const ORDERS = 'administrationPurchaseOrder.view';

export const BLOCKED = 'ADMINISTRATION_TRANSITION_BLOCKED';
export const NOT_FIRST = 'ADMINISTRATION_OPENING_BALANCE_NOT_FIRST';
export const NOT_IN_STATUS = 'ADMINISTRATION_INVALID_TRANSITION';
export const PAIR = 'ADMINISTRATION_SEPARATION_OF_DUTIES';
export const RETIRED = 'ADMINISTRATION_REFERENCE_INACTIVE';

export type Detail = AdministrationOpeningBalanceDetailDto;
/** What an act needs of the opening as its caller last read it. */
export type Read = Pick<Detail, 'id' | 'version'>;

/** Of the adjustments' people: branch A's keeper and the head of its chain put stock right and open none. */
export interface OpeningWorld extends Pick<
  AdjustmentWorld,
  'world' | 'piece' | 'box' | 'keeper' | 'companyHead'
> {
  /** Three who hold the openings' key for the company. The first also holds the platform's file keys. */
  writer: Person;
  poster: Person;
  third: Person;
  /** The same key over branch A alone, with the file keys; and over a department of it. */
  local: Person;
  department: Person;
  /** Who reads the stock: of A, of B, and of the company with its orders. */
  reader: Person;
  elsewhere: Person;
  buyer: Person;
  /** The openings' key for the company, and no key to read one. */
  blind: Person;
}

let here: OpeningWorld;

export const BASE = '/opening-balances';
export const today = (): string => cairoYmd(new Date());
export const tomorrow = (): string => addDaysYmd(today(), 1);
export const nowhere = () => ({ id: String(new Types.ObjectId()) });

/** An item as it was counted: in pieces, unless the case says that it was not. */
export const count = (
  { id }: { id: string },
  qty = 5,
  over: Record<string, unknown> = {},
): Record<string, unknown> => ({ itemId: id, unitId: here.piece.id, qty, ...over });
export const write = (
  who: Person,
  warehouse: { id: string },
  lines: Lines,
  over: Record<string, unknown> = {},
  activeBranchId?: string,
): Promise<Answer> =>
  as(who, activeBranchId).post(BASE, {
    warehouseId: warehouse.id,
    asOfDate: today(),
    lines,
    ...over,
  });
export const got = (res: Answer, status = 200): Detail => answered<Detail>(res, status);
export const opened = async (
  warehouse: { id: string },
  lines: Lines,
  who = here.writer,
  over: Record<string, unknown> = {},
): Promise<Detail> => got(await write(who, warehouse, lines, over), 201);
export const at = ({ id }: { id: string }): string => `${BASE}/${id}`;
export const shown = async (
  doc: { id: string },
  who = here.writer,
  activeBranchId?: string,
): Promise<Detail> => got(await as(who, activeBranchId).get(at(doc)));
export const edit = (
  who: Person,
  doc: Read,
  body: Record<string, unknown>,
  activeBranchId?: string,
): Promise<Answer> => as(who, activeBranchId).patch(at(doc), { version: doc.version, ...body });
const act =
  (name: 'post' | 'cancel') =>
  (who: Person, doc: Read, activeBranchId?: string): Promise<Answer> =>
    as(who, activeBranchId).post(`${at(doc)}/${name}`, { version: doc.version });
export const post = act('post');
export const cancel = act('cancel');
export const attach = (
  who: Person,
  doc: Read,
  label = 'ورقة الجرد',
  activeBranchId?: string,
): Promise<Answer> =>
  as(who, activeBranchId).upload(
    `${at(doc)}/attachments`,
    { label, version: String(doc.version) },
    pdf(label),
  );
export const sheet = (doc: Detail): string =>
  `${at(doc)}/attachments/${doc.attachments[0]?.attachmentId ?? String(new Types.ObjectId())}`;
export const takeOff = (who: Person, doc: Detail, activeBranchId?: string): Promise<Answer> =>
  as(who, activeBranchId).delete(`${sheet(doc)}?version=${String(doc.version)}`);
export const said = (res: Answer): string => (refusal(res) as { message?: string }).message ?? '';

export const rowOf = async ({ id }: { id: string }) => {
  const row = await AdministrationOpeningBalanceModel.findById(id).lean().exec();
  if (row === null) throw new Error('the opening is stored');
  return row;
};
/** Written past the routes: what a case needs and no route can leave, which the case says why. */
export const plant = async (
  { id }: { id: string },
  set: Record<string, unknown>,
): Promise<void> => {
  await AdministrationOpeningBalanceModel.collection.updateOne(
    { _id: new Types.ObjectId(id) },
    { $set: set },
  );
};
export const plantStore = async (
  { id }: { id: string },
  set: Record<string, unknown>,
): Promise<void> => {
  await AdministrationWarehouseModel.updateOne({ _id: id }, { $set: set }).exec();
};
export const trail = ({ id }: { id: string }) =>
  AuditLogModel.find({ 'entityRef.entityType': 'openingBalance', 'entityRef.entityId': id })
    .sort({ _id: 1 })
    .lean()
    .exec();
export const movementsOf = ({ id }: { id: string }) =>
  AdministrationStockMovementModel.find({ 'source.docId': new Types.ObjectId(id) })
    .sort({ _id: 1 })
    .lean()
    .exec();
export const balance = (warehouse: { id: string }, { id }: { id: string }) =>
  AdministrationStockBalanceModel.findOne({ warehouseId: warehouse.id, itemId: id }).lean().exec();
export const onHand = async (warehouse: { id: string }, one: { id: string }): Promise<number> =>
  (await balance(warehouse, one))?.onHandQty ?? 0;
export const versionOf = async ({ id }: { id: string }): Promise<number | undefined> =>
  (await AdministrationItemModel.findById(id).lean().exec())?.__v;
/** Read at each use, as the service does: a run may begin in one year and end in the next. */
const series = (): string => documentNumberAt('openingBalance', new Date()).series.key;
export const lastNumber = async (): Promise<number> =>
  (await AdministrationCounterModel.findOne({ key: series() }).lean().exec())?.seq ?? -1;
export const numbered = (seq: number): string =>
  `OB-${series().slice(-4)}-${String(seq).padStart(6, '0')}`;
export const statuses = (answers: readonly Answer[]): number[] =>
  answers.map(({ status }) => status).sort((a, b) => a - b);

export const OPENINGS_TOPIC = 'administration.openingBalance';
export const STOCK_TOPIC = 'administration.stock';
/** The rooms told of an opening or of the stock while `one` ran, in order. The audit screen's hears all. */
export const toldBy = async (one: () => Promise<unknown>): Promise<string[]> => {
  const emitted = vi.mocked(emitToRoom);
  emitted.mockClear();
  await one();
  return emitted.mock.calls.flatMap(([room, , payload]) => {
    const { module, entity } = payload as EntityChangedPayload;
    const topic = `${module}.${entity}`;
    const ours = topic === OPENINGS_TOPIC || topic === STOCK_TOPIC;
    return ours && room !== topicRoom(AUDIT_STREAM_TOPIC) ? [room] : [];
  });
};
/** That an act left the opening as it was: its row, its trail, what it moved, its series; and told nobody. */
export const leaves = async (doc: { id: string }, one: () => Promise<void>): Promise<void> => {
  const read = async () => [
    await rowOf(doc),
    await trail(doc),
    await movementsOf(doc),
    await lastNumber(),
  ];
  const before = await read();
  expect(await toldBy(one)).toEqual([]);
  expect(await read()).toEqual(before);
};

/** A posting of a past year, planted for a case that is not about how it was posted. */
const PLANTED = /^OB-2024-/;
let planted = 0;
export const plantPosted = async (doc: { id: string }, postedAt: Date): Promise<string> => {
  planted += 1;
  const number = `OB-2024-${String(planted).padStart(6, '0')}`;
  await plant(doc, {
    status: 'posted',
    number,
    businessDate: new Date(`${cairoYmd(postedAt)}T00:00:00.000Z`),
    postedAt,
    postedByUserId: new Types.ObjectId(here.poster.id),
  });
  return number;
};

/**
 * What the posted openings say they brought in, line by line, and what the ledger says of them (P5 plan
 * §7.15, check 4); how many there are, and how many numbers their series gave: no gap, whatever was
 * refused; and how many carry a number without being posted.
 */
const openingBooks = async () => {
  const [documents, movements, counters, loose] = await Promise.all([
    AdministrationOpeningBalanceModel.find({ status: 'posted', number: { $not: PLANTED } })
      .lean()
      .exec(),
    AdministrationStockMovementModel.find({ 'source.docType': 'openingBalance' }).lean().exec(),
    AdministrationCounterModel.find({ key: /^openingBalance:/ })
      .lean()
      .exec(),
    AdministrationOpeningBalanceModel.countDocuments({
      status: { $ne: 'posted' },
      number: { $ne: null },
    }),
  ]);
  const row = (...facts: unknown[]): string => facts.map(String).join(' ');
  return {
    asked: documents
      .flatMap(({ number, warehouseId, lines, currency, postedAt, postedByUserId }) =>
        lines.map(({ _id, itemId, qty, unitCostMinor }) =>
          row(
            ...[number, _id, warehouseId, itemId, 'openingBalance', 'in', qty, unitCostMinor],
            ...[unitCostMinor === null ? null : currency, postedAt?.toISOString(), postedByUserId],
          ),
        ),
      )
      .sort(),
    moved: movements
      .map((one) =>
        row(
          ...[one.source.docNumber, one.source.lineId, one.warehouseId, one.itemId, one.kind],
          ...[one.direction, one.qty, one.unitCostMinor],
          ...[one.currency, one.at.toISOString(), one.byUserId],
        ),
      )
      .sort(),
    posted: documents.length,
    given: counters.reduce((sum, { seq }) => sum + seq, 0),
    loose,
  };
};

/** Whatever a case was about: what a store holds is what moved in it, and only what was posted moved. */
export const openingsHeldAfterEach = async (): Promise<void> => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await heldAfterEach();
  const { asked, moved, posted, given, loose } = await openingBooks();
  expect(moved).toEqual(asked);
  expect({ given, loose }).toEqual({ given: posted, loose: 0 });
};

/** The world, once per suite: a store's openers and readers, beside those who put its stock right. */
export const bootOpenings = async (label: string): Promise<OpeningWorld> => {
  const { world, wh, piece, box, keeper, companyHead } = await bootAdjustments(label);
  const files = ['file.view', 'file.edit', 'file.delete'];
  const inA = { branchId: world.branchAId };
  here = {
    ...{ world, piece, box, keeper, companyHead },
    writer: await person('opening-writer', [STOCK, OPEN, ...files], 'organization'),
    poster: await person('opening-poster', [STOCK, OPEN], 'organization'),
    third: await person('opening-third', [STOCK, OPEN], 'organization'),
    local: await person('opening-local', [STOCK, OPEN, ...files], 'branch', inA),
    department: await person('opening-department', [STOCK, OPEN], 'department', {
      ...inA,
      departmentId: wh.departmentAId,
    }),
    reader: await person('opening-reader', [STOCK], 'branch', inA),
    elsewhere: await person('opening-elsewhere', [STOCK], 'branch', { branchId: world.branchBId }),
    buyer: await person('opening-buyer', [STOCK, ORDERS], 'organization'),
    blind: await person('opening-blind', [OPEN], 'organization'),
  };
  return here;
};
