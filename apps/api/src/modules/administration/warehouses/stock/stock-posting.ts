// The one writer of stock (P5 plan §7.6; design §2.4.4; ADR-050): what a document's posting moves, in
// the transaction that posts it. A receipt, a supplier's return, an opening balance, an adjustment, a stock
// issue and a stock return hand their lines here, and nothing else in the module writes a movement or a
// balance (`stock-door.spec.ts`).
//
// IT OPENS NO TRANSACTION. The caller's holds the number, the document, what the document cites and
// this, so all of it commits or none does. And it catches nothing: whatever it refuses is thrown, since
// a null handed back inside `unitOfWork` would let the rest commit without it.
//
// THE FILTER IS THE GUARD. What an item or a store may do is read on the transaction's own session, and
// how much is there is asked by the write itself. Two postings of one row meet a write conflict, and
// `unitOfWork` runs the later one again from its start. So the legs go in one order everywhere, by store
// and item, and two documents that share rows meet on the first of them.
import {
  ErrorCodes,
  directionOf,
  type AdministrationStockDocumentKind,
  type AdministrationStockLegProblem,
  type AdministrationStockMovementKind,
} from '@ecms/contracts';
import { type ClientSession, type Types } from 'mongoose';
import { AppError, ConflictError, InternalError, NotFoundError } from '../../../../shared/errors';
import {
  itemPostingFactsOf,
  markItemsFirstMoved,
  type ItemPostingFacts,
} from '../../catalog/items/index';
import { warehousePostingFactsOf, type WarehousePostingFacts } from '../warehouses/index';
import { balancesOf, balancesReady, moveBalance, pairKey } from './stock-balance.data';
import { type AdministrationStockBalanceDoc } from './stock-balance.model';
import {
  administrationStockMovementRepository as movements,
  type NewStockMovement,
} from './stock-movement.repository';

/** One line of a document, as its posting hands it over. */
export interface StockLeg {
  /** The line's place in its document, which a refusal names it by. */
  index: number;
  lineId: Types.ObjectId;
  warehouseId: Types.ObjectId;
  itemId: Types.ObjectId;
  itemCode: string;
  /** The unit the line was written in, which must still be its item's. */
  unitId: Types.ObjectId;
  kind: AdministrationStockMovementKind;
  qty: number;
  /** On a return of either kind and an adjustment alone: an issue, which its request explains, has none. */
  reasonCode: string | null;
  reason: string | null;
  /** On a receipt and an opening alone, what one unit cost, with its currency: null together. */
  unitCostMinor: number | null;
  currency: string | null;
}

/** The document that posts: its movements name it, and its number. */
export interface StockSource {
  docType: AdministrationStockDocumentKind;
  docId: Types.ObjectId;
  docNumber: string;
}

/** A row that went from above its item's minimum to it or under it (OD-09). */
export interface CrossedMinimum {
  warehouseId: string;
  itemId: string;
  itemCode: string;
  onHandQty: number;
  minQty: number;
}

/** What a posting did to the stock, for what its document stores and tells once it has committed. */
export interface StockPosted {
  /** Each branch whose stock moved, once. */
  branches: string[];
  crossed: CrossedMinimum[];
  /** The lines that wrote a movement, by their ids. */
  posted: ReadonlySet<string>;
}

/** Both collections and their indexes, waited for before the transaction opens. */
export const stockReady = async (): Promise<void> => {
  await balancesReady();
  await movements.ensureCollection();
};

/** What a kind asks of its line's item, and of its row. A kind without a row does not compile. */
interface KindRule {
  /**
   * A line of an item no store keeps (OD-14 C). A receipt records it and moves nothing. A return of
   * either kind is handed over only for lines that moved stock as they came or as they went out, so it
   * does not ask again. The others were written of a stock item, so one that is none now is refused.
   */
  notStocked: 'movesNothing' | 'notAsked' | 'refused';
  /** A retired item takes no more in, and what is left of it still goes out or is put right (OD-70 A). */
  retiredItem: 'refused' | 'taken';
  /** Only as the item's first movement in the store (ADR-050 decision 6). */
  onlyFirst: boolean;
  /** What its movement keeps beside the quantity: what it cost, or why it moved (decision 9). */
  keeps: 'cost' | 'reason';
}

export const STOCK_KIND_RULES: Readonly<Record<AdministrationStockMovementKind, KindRule>> = {
  openingBalance: {
    notStocked: 'refused',
    retiredItem: 'refused',
    onlyFirst: true,
    keeps: 'cost',
  },
  goodsReceipt: {
    notStocked: 'movesNothing',
    retiredItem: 'refused',
    onlyFirst: false,
    keeps: 'cost',
  },
  supplierReturn: {
    notStocked: 'notAsked',
    retiredItem: 'taken',
    onlyFirst: false,
    keeps: 'reason',
  },
  issue: { notStocked: 'refused', retiredItem: 'taken', onlyFirst: false, keeps: 'reason' },
  issueReturn: { notStocked: 'notAsked', retiredItem: 'taken', onlyFirst: false, keeps: 'reason' },
  adjustmentIn: {
    notStocked: 'refused',
    retiredItem: 'taken',
    onlyFirst: false,
    keeps: 'reason',
  },
  adjustmentOut: {
    notStocked: 'refused',
    retiredItem: 'taken',
    onlyFirst: false,
    keeps: 'reason',
  },
  writeOff: { notStocked: 'refused', retiredItem: 'taken', onlyFirst: false, keeps: 'reason' },
};

const directionOfLeg = ({ kind }: Pick<StockLeg, 'kind'>): 'in' | 'out' =>
  directionOf(kind, 'onHand');
const keyOf = (leg: Pick<StockLeg, 'warehouseId' | 'itemId'>): string =>
  pairKey(leg.warehouseId, leg.itemId);

/**
 * A line hands over only what its kind keeps, and a cost only with its currency. One that does not is a
 * bug of ours, and stops here: no row could be put right after.
 */
const assertKept = (legs: readonly StockLeg[]): void => {
  for (const { index, kind, reasonCode, reason, unitCostMinor, currency } of legs) {
    const foreign =
      STOCK_KIND_RULES[kind].keeps === 'cost' ? [reasonCode, reason] : [unitCostMinor, currency];
    if (
      foreign.some((value) => value !== null) ||
      (unitCostMinor === null) !== (currency === null)
    ) {
      throw new InternalError(
        new Error(`line ${String(index)} of a posting: a ${kind} keeps no such cost or reason`),
      );
    }
  }
};

/** By store, then item, then the line's place: the one order in which rows are met. */
const inOrder = <L extends Pick<StockLeg, 'index' | 'warehouseId' | 'itemId'>>(
  legs: readonly L[],
): L[] =>
  [...legs].sort((one, other) => {
    const [first, second] = [keyOf(one), keyOf(other)];
    if (first === second) return one.index - other.index;
    return first < second ? -1 : 1;
  });

/** A line refused, by its place in the document, and what the reader is told beside the code. */
interface RefusedLine {
  index: number;
  message?: string;
}

const refusal = (
  [code, status]: readonly [code: AppError['code'], status: number],
  message: string,
  [field, problem]: readonly [field: 'itemId' | 'qty', problem: AdministrationStockLegProblem],
  lines: readonly RefusedLine[],
): AppError =>
  new AppError(code, status, message, {
    details: [...lines]
      .sort((one, other) => one.index - other.index)
      .map((line) => ({
        field: `lines.${String(line.index)}.${field}`,
        code: problem,
        message: line.message ?? message,
      })),
  });

const SHORT = [ErrorCodes.ADMINISTRATION_INSUFFICIENT_STOCK, 422] as const;

/** The lines of an opening whose items have already moved in their store (ADR-050 decision 6). */
const notFirstRefusal = (lines: readonly RefusedLine[]): AppError =>
  refusal(
    [ErrorCodes.ADMINISTRATION_OPENING_BALANCE_NOT_FIRST, 422],
    'an opening balance is accepted only as the item’s first movement in the warehouse',
    ['itemId', 'alreadyMoved'],
    lines,
  );

/** What a line's item keeps it from: each test over every line, so a refusal names all that fail it. */
const itemRefusal = (
  legs: readonly StockLeg[],
  items: ReadonlyMap<string, ItemPostingFacts>,
): AppError | null => {
  const failing = (test: (leg: StockLeg, item: ItemPostingFacts) => boolean): StockLeg[] =>
    legs.filter((leg) => {
      const item = items.get(String(leg.itemId));
      if (item === undefined) throw new NotFoundError('Item not found');
      return test(leg, item);
    });
  const retired = failing(
    ({ kind }, item) => !item.isActive && STOCK_KIND_RULES[kind].retiredItem === 'refused',
  );
  if (retired.length > 0) {
    return refusal(
      [ErrorCodes.ADMINISTRATION_ITEM_INACTIVE, 422],
      'a retired item takes no more stock in',
      ['itemId', 'inactive'],
      retired,
    );
  }
  const notStocked = failing(
    ({ kind }, item) => !item.stockTracked && STOCK_KIND_RULES[kind].notStocked === 'refused',
  );
  if (notStocked.length > 0) {
    return refusal(
      [ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 422],
      'no store keeps stock of this item',
      ['itemId', 'notStocked'],
      notStocked,
    );
  }
  const changed = failing(({ unitId }, item) => String(unitId) !== String(item.unitId));
  if (changed.length === 0) return null;
  return refusal(
    [ErrorCodes.ADMINISTRATION_ITEM_UNIT_CHANGED, 409],
    'the item is no longer counted in the unit this line was written in',
    ['itemId', 'unitChanged'],
    changed,
  );
};

/** A retired store takes no movement of any kind (OD-70 B). One is enough to refuse the document. */
const storeRefusal = (stores: ReadonlyMap<string, WarehousePostingFacts>): AppError | null => {
  if ([...stores.values()].every((store) => store.isActive)) return null;
  const message = 'nothing moves in a retired warehouse';
  return new AppError(ErrorCodes.ADMINISTRATION_WAREHOUSE_INACTIVE, 422, message, {
    details: [{ field: 'warehouseId', code: 'inactive', message }],
  });
};

/** What `shortLines` asks of a line: an adjustment asks it before it posts, with no movement to write. */
export type ShortLineAsk = Pick<StockLeg, 'index' | 'warehouseId' | 'itemId' | 'kind' | 'qty'>;

/** A line that takes more than there is, and what there is of its item at its turn. */
export interface ShortLine {
  index: number;
  onHandQty: number;
}

/**
 * The lines that `onHand` cannot meet, by their place in the document. A document may take an item out
 * and bring it in on several lines, so each is asked in the order the posting takes them, from what the
 * lines before it left. One that is short is named and left out, and those after it go on without it. A
 * row that is not there holds nothing.
 */
export const shortLines = (
  legs: readonly ShortLineAsk[],
  onHand: ReadonlyMap<string, number>,
): ShortLine[] => {
  const left = new Map(onHand);
  const short: ShortLine[] = [];
  for (const leg of inOrder(legs)) {
    const key = keyOf(leg);
    const there = left.get(key) ?? 0;
    const after = directionOfLeg(leg) === 'in' ? there + leg.qty : there - leg.qty;
    if (after < 0) short.push({ index: leg.index, onHandQty: there });
    else left.set(key, after);
  }
  return short.sort((one, other) => one.index - other.index);
};

const shortRefusal = (short: readonly ShortLine[]): AppError =>
  refusal(
    SHORT,
    'the warehouse does not hold this much of the item',
    ['qty', 'insufficientStock'],
    short.map(({ index, onHandQty }) => ({ index, message: String(onHandQty) })),
  );

/**
 * The lines that ask more than is there now, refused as their posting would refuse them, or null. Asked
 * before a document's transaction, so that an approver is told before anything is decided, and a keeper
 * before an issue takes its number; it binds nobody, since the write is the guard. Their items are asked
 * first, as the posting asks them: one that no store keeps is never there, and no goods are to be waited for.
 */
export const stockShortageRefusal = async (legs: readonly StockLeg[]): Promise<AppError | null> => {
  const rows = await balancesOf(legs, null);
  const short = shortLines(legs, new Map([...rows].map(([key, row]) => [key, row.onHandQty])));
  if (short.length === 0) return null;
  const items = await itemPostingFactsOf(
    idsOf(legs, (leg) => leg.itemId),
    null,
  );
  return itemRefusal(legs, items) ?? shortRefusal(short);
};

/**
 * The lines whose items have moved in their store already, refused as an opening's posting would refuse
 * them, or null. Asked when a draft is saved, since what is refused so stays refused (P5 plan §4.4). A
 * row that a posting made and never moved is no movement.
 */
export const alreadyMovedRefusal = async (
  lines: readonly Pick<StockLeg, 'index' | 'warehouseId' | 'itemId'>[],
): Promise<AppError | null> => {
  const rows = await balancesOf(lines, null);
  const moved = lines.filter((line) => (rows.get(keyOf(line))?.lastMovementAt ?? null) !== null);
  return moved.length === 0 ? null : notFirstRefusal(moved);
};

/** How far the legs already written moved each row: what a refusal adds back to see it as it was. */
type Written = ReadonlyMap<string, number>;

/**
 * Why `missed` matched no row, with every other line that the same answer refuses. The rows are read on
 * the transaction's session, which sees what this posting has moved so far, so that is taken off first:
 * the lines are judged from the stock as it stood before the document, and each short one is told what
 * the lines before it left.
 */
const explainMiss = async (
  missed: StockLeg,
  legs: readonly StockLeg[],
  written: Written,
  session: ClientSession,
): Promise<AppError> => {
  const rows = await balancesOf(legs, session);
  const row = rows.get(keyOf(missed));
  if (row === undefined) {
    return new ConflictError(
      'the stock row of this item is not ready yet, try again',
      ErrorCodes.ADMINISTRATION_STOCK_ROW_NOT_READY,
    );
  }
  if (STOCK_KIND_RULES[missed.kind].onlyFirst) {
    const moved = (leg: StockLeg): boolean =>
      leg === missed ||
      (STOCK_KIND_RULES[leg.kind].onlyFirst &&
        !written.has(keyOf(leg)) &&
        (rows.get(keyOf(leg))?.lastMovementAt ?? null) !== null);
    return notFirstRefusal(legs.filter(moved));
  }
  const before = [...rows].map(
    ([key, { onHandQty }]) => [key, onHandQty - (written.get(key) ?? 0)] as const,
  );
  const short = shortLines(legs, new Map(before));
  if (short.length === 0) {
    // The write asked for the store, the item and the quantity, and all three are there.
    return new InternalError(new Error(`stock row ${keyOf(missed)} refused a leg it can meet`));
  }
  return shortRefusal(short);
};

/** What each row held before the posting's first leg of it, and after its last. */
interface RowMoved {
  leg: StockLeg;
  before: number;
  after: number;
}

/** The rows that went down to their item's minimum or under it: never one that was there already. */
const crossedMinimum = (
  rows: readonly RowMoved[],
  items: ReadonlyMap<string, ItemPostingFacts>,
): CrossedMinimum[] =>
  rows.flatMap(({ leg, before, after }) => {
    const minQty = items.get(String(leg.itemId))?.minQty ?? null;
    if (minQty === null || before <= minQty || after > minQty) return [];
    return [
      {
        warehouseId: String(leg.warehouseId),
        itemId: String(leg.itemId),
        itemCode: leg.itemCode,
        onHandQty: after,
        minQty,
      },
    ];
  });

/** The ids of `of`, each once: what a read or a write of many rows is given. */
const idsOf = (legs: readonly StockLeg[], of: (leg: StockLeg) => Types.ObjectId): string[] => [
  ...new Set(legs.map((leg) => String(of(leg)))),
];

/**
 * Move what `legs` say, and write it in the ledger, inside the transaction that posts `source`. The rows
 * they move were made before it began (`ensureStockRows`), and `act.at` is read in each attempt. Whatever
 * refuses a line is thrown and undoes the whole posting.
 */
export const postStockLegs = async (
  legs: readonly StockLeg[],
  source: StockSource,
  act: { at: Date; byUserId: Types.ObjectId },
  session: ClientSession,
): Promise<StockPosted> => {
  assertKept(legs);
  const items = await itemPostingFactsOf(
    idsOf(legs, (leg) => leg.itemId),
    session,
  );
  const refused = itemRefusal(legs, items);
  if (refused !== null) throw refused;

  const moving = inOrder(
    legs.filter(
      ({ kind, itemId }) =>
        STOCK_KIND_RULES[kind].notStocked !== 'movesNothing' ||
        items.get(String(itemId))?.stockTracked === true,
    ),
  );
  // Goods that no store keeps ask nothing of the store that took them in, not even that it is active.
  if (moving.length === 0) return { branches: [], crossed: [], posted: new Set() };

  const warehouseIds = idsOf(moving, (leg) => leg.warehouseId);
  const stores = await warehousePostingFactsOf(warehouseIds, session);
  if (stores.size !== warehouseIds.length) throw new NotFoundError('Warehouse not found');
  const closed = storeRefusal(stores);
  if (closed !== null) throw closed;
  const branchOf = (leg: StockLeg): Types.ObjectId =>
    (stores.get(String(leg.warehouseId)) as WarehousePostingFacts).branchId;

  const rows = new Map<string, RowMoved>();
  const written: NewStockMovement[] = [];
  for (const leg of moving) {
    const direction = directionOfLeg(leg);
    const after: AdministrationStockBalanceDoc | null = await moveBalance(
      { ...leg, direction, onlyFirst: STOCK_KIND_RULES[leg.kind].onlyFirst, at: act.at },
      session,
    );
    if (after === null) {
      const net = new Map([...rows].map(([key, row]) => [key, row.after - row.before]));
      throw await explainMiss(leg, moving, net, session);
    }
    const before = after.onHandQty + (direction === 'in' ? -leg.qty : leg.qty);
    const known = rows.get(keyOf(leg));
    rows.set(keyOf(leg), { leg, before: known?.before ?? before, after: after.onHandQty });
    written.push({
      warehouseId: leg.warehouseId,
      itemId: leg.itemId,
      branchId: branchOf(leg),
      kind: leg.kind,
      bucket: 'onHand',
      direction,
      qty: leg.qty,
      source: { ...source, lineId: leg.lineId },
      at: act.at,
      moveSeq: after.moveSeq,
      byUserId: act.byUserId,
      reasonCode: leg.reasonCode,
      reason: leg.reason,
      unitCostMinor: leg.unitCostMinor,
      currency: leg.currency,
    });
  }
  await movements.insertLegs(written, session);
  // An edit of an item's unit or kind asks the ledger, then writes. One that asked before this item had
  // moved anywhere now meets a new version, and is judged again (plan §1.3 item 6).
  await markItemsFirstMoved(
    [...new Set(written.filter((row) => row.moveSeq === 1).map((row) => String(row.itemId)))],
    session,
  );

  return {
    branches: [...new Set(moving.map((leg) => String(branchOf(leg))))],
    crossed: crossedMinimum([...rows.values()], items),
    posted: new Set(moving.map((leg) => String(leg.lineId))),
  };
};
