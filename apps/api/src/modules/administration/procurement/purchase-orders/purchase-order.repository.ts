import { Types, type ClientSession, type QueryFilter } from 'mongoose';
import {
  PO_APPROVAL_PENDING,
  PO_CONTENT_EDITABLE,
  PO_HOLDS_WAREHOUSE,
  PO_LOCKS_ITEM_UNIT,
  PO_PRINTS_RECORD,
  PO_RECEIVABLE,
  type AdministrationPurchaseOrderGuardSet,
  type ListAdministrationReceivableQuery,
  type LocalizedString,
  type Paginated,
} from '@ecms/contracts';
import { branchScopeMatch } from '../../../../shared/base/branch-scope';
import { type ScopeSelector } from '../../../../shared/types';
import { type ClosableCursor } from '../../../../shared/utils/stream-rows';
import { ApprovalHostRepository, type ChainRead } from '../../shared/approval-host';
import {
  type AdministrationApprovalEntrySub,
  type AdministrationApprovalRoundSub,
} from '../../shared/approval-trail';
import { branchScopeMatchOn } from '../../shared/branch-scope';
import { collectionReady } from '../../shared/collection-ready';
import {
  highestNumberPipeline,
  numberFloorFrom,
  type DocumentNumberSeries,
} from '../../shared/document-number';
import { type AdministrationFileLinkSub } from '../../shared/file-link';
import { statusesWhere } from '../../shared/lifecycle';
import { counterMoves, everyLineHasRoom, type LineMove } from '../../shared/line-moves';
import { escapeRegExp, masterSearchClause } from '../../shared/master-data';
import { readForReport, type ReportRead } from '../../shared/report-read';
import { type WHOLE_READ } from '../../shared/whole-read';
import { invalidTransition } from './purchase-order-rules';
import {
  AdministrationPurchaseOrderModel,
  type AdministrationPurchaseOrderDoc,
  type AdministrationPurchaseOrderLineSub,
} from './purchase-order.model';

/** One page of the orders the late deliveries' sweep reads; a full page means there may be another. */
export const LATE_ORDER_PAGE = 100;

/** What a citation is read from: the order's number, how far it is, its branch, award and sources. */
export type PurchaseOrderCitationRow = Pick<
  AdministrationPurchaseOrderDoc,
  '_id' | 'number' | 'status' | 'receiptStatus' | 'branchId' | 'rfqId' | 'lines'
>;

/** An order as the integrity report reads it: how much of each line it says arrived. */
export type ReportedPurchaseOrder = Pick<AdministrationPurchaseOrderDoc, '_id' | 'number'> & {
  lines: Pick<AdministrationPurchaseOrderLineSub, '_id' | 'itemId' | 'receivedQty'>[];
};

/** What a cancel of what is left sets: its own stamps, or the order's end when it takes all of it. */
export type PurchaseOrderRemainderSet =
  | Pick<
      AdministrationPurchaseOrderDoc,
      'remainderCancelledAt' | 'remainderCancelledByUserId' | 'remainderCancelReason'
    >
  | Required<
      Pick<
        AdministrationPurchaseOrderDoc,
        'status' | 'receiptStatus' | 'closedAt' | 'closedByUserId' | 'closeReason'
      >
    >;

/** The stores and the items a page of the stock asks about. */
export interface PurchaseOrderToComeOf {
  warehouses: readonly { id: Types.ObjectId; branchId: Types.ObjectId }[];
  itemIds: readonly Types.ObjectId[];
}

/** How much of an item is on its way to a store. */
export interface PurchaseOrderToCome {
  warehouseId: Types.ObjectId;
  itemId: Types.ObjectId;
  qty: number;
}

/** Where a reader receives goods: their key's selector, and the branches it writes in whole. */
export interface PurchaseOrderLinesDueReach {
  scope: ScopeSelector;
  branches: 'all' | readonly string[];
}

/** What the lines due copy of an order's line: what the store is to look for, and no price. */
const LINE_DUE_FIELDS = [
  'itemId',
  'itemCode',
  'itemName',
  'unitId',
  'unitName',
  'qty',
  'receivedQty',
  'cancelledQty',
] as const satisfies readonly (keyof AdministrationPurchaseOrderLineSub)[];

/** A line with something to come, and how much. */
export type PurchaseOrderLineDue = Pick<
  AdministrationPurchaseOrderLineSub,
  (typeof LINE_DUE_FIELDS)[number]
> & { poLineId: Types.ObjectId; toCome: number };

type DecidedStep = Pick<AdministrationApprovalEntrySub, 'outcome' | 'deciderUserId'>;

/** What one issued order still brings to one store, and the decisions it was approved by. No price. */
export interface PurchaseOrderLinesDueRow {
  purchaseOrderId: Types.ObjectId;
  /** An order that was sent has one. */
  number: string;
  supplierId: Types.ObjectId;
  supplier: { code: string; name: LocalizedString };
  expectedDeliveryAt: Date | null;
  warehouseId: Types.ObjectId;
  /** The store as the order copied it. */
  warehouse: NonNullable<AdministrationPurchaseOrderLineSub['deliveryWarehouse']>;
  /** The store's branch, and not the buyer's. */
  branchId: Types.ObjectId;
  lines: PurchaseOrderLineDue[];
  approvalSteps: DecidedStep[];
  approvalRounds: { steps: DecidedStep[] }[];
}

/**
 * The orders of one RFQ, as `ix_rfq` answers them: the index is partial on the id's type, and an
 * equality alone does not tell the planner that the id is one, so it would read every order.
 */
export const ofRfqFilter = (rfqId: string): Record<string, unknown> => ({
  $eq: new Types.ObjectId(rfqId),
  $type: 'objectId',
});

/**
 * What a search asks of a group of the lines due, or null when nothing is searched: the start of its
 * order's number, or any part of the code or the name of one of its `items`.
 */
const searchOfGroup = (search: string | undefined): Record<string, RegExp>[] | null => {
  const words = masterSearchClause(search);
  if (words === null) return null;
  return [
    { number: new RegExp(`^${escapeRegExp(search ?? '')}`, 'i') },
    ...words.map((clause) =>
      Object.fromEntries(
        Object.entries(clause).map(([field, pattern]) => [`items.${field}`, pattern]),
      ),
    ),
  ];
};

class AdministrationPurchaseOrderRepository extends ApprovalHostRepository<AdministrationPurchaseOrderDoc> {
  protected readonly awaitingDecision = statusesWhere(PO_APPROVAL_PENDING);

  /** Awaited before every write: `ux_number` is what two submissions taking one number would meet. */
  readonly ensureCollection = collectionReady(AdministrationPurchaseOrderModel);

  constructor() {
    super(AdministrationPurchaseOrderModel, { branchField: 'branchId' }); // the buyer's branch's document (§7.2)
  }

  /**
   * Every scoped read and write through the shared fail-closed rule (design §7.2), as the RFQ's: the
   * base repository would WIDEN a department- or section-scoped grant to the whole company, for the
   * order's `departmentId` is no scope field. This narrows the first to its branch and reads `own` as
   * nothing. A read without a selector is the system's own and is not narrowed.
   */
  protected override scopeFilter(
    selector: ScopeSelector | undefined,
  ): QueryFilter<AdministrationPurchaseOrderDoc> {
    if (selector === undefined) return {};
    // The shared rule answers a plain filter over `branchId`; this collection's field is that name.
    return branchScopeMatch(selector) as QueryFilter<AdministrationPurchaseOrderDoc>;
  }

  /**
   * Content moves only while the order is a draft (design §5.1.4): riding inside the same atomic
   * write as every edit, so a submission that lands a moment earlier is never overtaken.
   */
  protected override writeConditions(): QueryFilter<AdministrationPurchaseOrderDoc> {
    return { status: { $in: statusesWhere(PO_CONTENT_EDITABLE) } };
  }

  /** A write the draft condition excluded: the real reason, before a stale version is reported. */
  protected override assertWritable(current: AdministrationPurchaseOrderDoc): void {
    if (!PO_CONTENT_EDITABLE[current.status]) throw invalidTransition(current.status);
  }

  /**
   * An act that moves the status (design §5.1.3, C): ONE write whose filter holds the version the act
   * was judged at and the guard set it starts from, so an act that lands first makes it miss. The
   * status it sets is the service's. Null when it matched nothing; the caller re-reads to say why.
   */
  async moveStatus(
    id: string,
    read: { version: number; from: AdministrationPurchaseOrderGuardSet },
    set: Partial<AdministrationPurchaseOrderDoc>,
    by: string,
    scope: ScopeSelector,
    session?: ClientSession,
  ): Promise<AdministrationPurchaseOrderDoc | null> {
    return this.model
      .findOneAndUpdate(
        this.baseFilter(scope, {
          _id: new Types.ObjectId(id),
          __v: read.version,
          status: { $in: statusesWhere(read.from) },
        }),
        { $set: { ...set, updatedBy: new Types.ObjectId(by) }, $inc: { __v: 1 } },
        { returnDocument: 'after', session: session ?? null },
      )
      .lean<AdministrationPurchaseOrderDoc>()
      .exec();
  }

  /**
   * The signed copy's link, set or cleared (P4 plan §4.2, C): the same one conditional write, which
   * moves no status and raises the version, so whoever has the order open reads it again.
   */
  async linkSignedCopy(
    id: string,
    read: { version: number; from: AdministrationPurchaseOrderGuardSet },
    signedCopy: AdministrationFileLinkSub | null,
    by: string,
    scope: ScopeSelector,
  ): Promise<AdministrationPurchaseOrderDoc | null> {
    return this.moveStatus(id, read, { signedCopy }, by, scope);
  }

  /**
   * One more print of record (P4 plan §8.3): one `$inc`, on an order that was approved, which answers
   * with the number it is, so two prints at once are never both the original. The version stays, since a
   * print changes nothing another act is judged on. Null when it matched nothing.
   */
  async recordPrint(
    id: string,
    at: Date,
    scope: ScopeSelector,
  ): Promise<AdministrationPurchaseOrderDoc | null> {
    return this.model
      .findOneAndUpdate(
        this.baseFilter(scope, {
          _id: new Types.ObjectId(id),
          status: { $in: statusesWhere(PO_PRINTS_RECORD) },
          approvedAt: { $ne: null },
        }),
        { $inc: { printCount: 1 }, $set: { lastPrintedAt: at } },
        { returnDocument: 'after' },
      )
      .lean<AdministrationPurchaseOrderDoc>()
      .exec();
  }

  /**
   * A cancel of what is left (OD-26 A; P4 plan §4.2), or of all of it as the order ends short (P5 plan
   * §7.10): the chosen lines' `cancelledQty` raised, each within what neither arrived nor was cancelled,
   * on the version it was judged at. The totals stay, as the order was approved. Null when it matched
   * nothing.
   */
  async cancelRemainderWrite(
    id: string,
    read: { version: number; from: AdministrationPurchaseOrderGuardSet },
    change: { set: PurchaseOrderRemainderSet; cuts: readonly LineMove[] },
    by: string,
    scope: ScopeSelector,
    session: ClientSession,
  ): Promise<AdministrationPurchaseOrderDoc | null> {
    const { inc, arrayFilters } = counterMoves('cancelledQty', change.cuts);
    return this.model
      .findOneAndUpdate(
        this.baseFilter(scope, {
          _id: new Types.ObjectId(id),
          __v: read.version,
          status: { $in: statusesWhere(read.from) },
          ...everyLineHasRoom(change.cuts, 'cancelledQty', 'receivedQty'),
        }),
        {
          $set: { ...change.set, updatedBy: new Types.ObjectId(by) },
          $inc: { ...inc, __v: 1 },
        },
        { returnDocument: 'after', arrayFilters, session },
      )
      .lean<AdministrationPurchaseOrderDoc>()
      .exec();
  }

  // ── What goods receipts move (P5 plan §7.8, §7.9), for `purchase-order-receiving.ts` alone ──

  /** The order as a posting's own transaction reads it, unscoped: whoever posts need not reach it. */
  async inTransaction(
    id: string,
    session: ClientSession,
  ): Promise<AdministrationPurchaseOrderDoc | null> {
    return this.model
      .findOne(this.baseFilter(undefined, { _id: new Types.ObjectId(id) }))
      .session(session)
      .lean<AdministrationPurchaseOrderDoc>()
      .exec();
  }

  /**
   * The lines' `receivedQty` moved, up by a receipt or down by what goes back, and the version raised
   * once: `condition` is the act's guard, and there is no scope. Null when it matched nothing.
   */
  async moveReceived(
    id: string,
    condition: QueryFilter<AdministrationPurchaseOrderDoc>,
    counter: Parameters<typeof counterMoves>[0],
    moves: readonly LineMove[],
    by: string,
    session: ClientSession,
  ): Promise<AdministrationPurchaseOrderDoc | null> {
    const { inc, arrayFilters } = counterMoves(counter, moves);
    return this.model
      .findOneAndUpdate(
        this.baseFilter(undefined, { _id: new Types.ObjectId(id), ...condition }),
        { $set: { updatedBy: new Types.ObjectId(by) }, $inc: { ...inc, __v: 1 } },
        { returnDocument: 'after', arrayFilters, session },
      )
      .lean<AdministrationPurchaseOrderDoc>()
      .exec();
  }

  /**
   * What its lines now say has arrived of the order, right after they moved, and the order's end or its
   * reopening with it. The version was raised with the lines.
   */
  async storeReceipt(
    id: string,
    set: Pick<AdministrationPurchaseOrderDoc, 'receiptStatus'> &
      Partial<Pick<AdministrationPurchaseOrderDoc, 'status' | 'closedAt'>>,
    session: ClientSession,
  ): Promise<void> {
    await this.model.updateOne({ _id: new Types.ObjectId(id) }, { $set: set }, { session }).exec();
  }

  /** A decision's entries, and what the rung that settles sets (P4 plan §4.2). */
  async appendDecision(
    id: string,
    read: ChainRead,
    change: {
      set: Partial<AdministrationPurchaseOrderDoc>;
      entries: readonly AdministrationApprovalEntrySub[];
    },
    by: string,
    scope: ScopeSelector,
    session: ClientSession,
  ): Promise<AdministrationPurchaseOrderDoc | null> {
    return this.appendToRound(id, read, change, by, scope, session);
  }

  /** A return's write: the round archived, and the draft it leaves. */
  async archiveRound(
    id: string,
    read: ChainRead,
    change: {
      set: Partial<AdministrationPurchaseOrderDoc>;
      round: AdministrationApprovalRoundSub;
    },
    by: string,
    scope: ScopeSelector,
    session: ClientSession,
  ): Promise<AdministrationPurchaseOrderDoc | null> {
    return this.archiveAndSet(id, read, change, by, scope, session);
  }

  /**
   * The sequence of the series' highest number already taken, deleted rows included — a number is
   * never reused — and 0 before the first: the yearly counter's floor (P4 plan §6.6).
   */
  async highestNumber(series: DocumentNumberSeries): Promise<number> {
    const rows = await this.model
      .aggregate<{ top?: unknown }>(highestNumberPipeline(series))
      .exec();
    return numberFloorFrom(series, rows);
  }

  /** Every order `filter` finds within `scope`, for the register's file, in the register's order. */
  toExport(
    filter: Record<string, unknown>,
    scope: ScopeSelector,
  ): {
    cursor: () => ClosableCursor<AdministrationPurchaseOrderDoc>;
    buyers: () => Promise<string[]>;
  } {
    const found = this.baseFilter(scope, filter);
    return {
      cursor: () =>
        this.model
          .find(found)
          .sort({ createdAt: -1, _id: -1 })
          .lean<AdministrationPurchaseOrderDoc[]>()
          .cursor() as ClosableCursor<AdministrationPurchaseOrderDoc>,
      buyers: async () =>
        (await this.model.distinct('createdBy', found).exec()).flatMap((id) =>
          id === null ? [] : [String(id)],
        ),
    };
  }

  /**
   * Every order written from this RFQ's award, in any status, newest first and unscoped: what the
   * live ones hold together binds whoever may open them (P4 plan §6.2, §7.5). A submission reads them
   * in its own transaction, its order among them as it has just been written. Served by `ix_rfq`.
   */
  async ofRfq(rfqId: string, session?: ClientSession): Promise<AdministrationPurchaseOrderDoc[]> {
    return this.model
      .find(this.baseFilter(undefined, { rfqId: ofRfqFilter(rfqId) }))
      .session(session ?? null)
      .sort({ _id: -1 })
      .lean<AdministrationPurchaseOrderDoc[]>()
      .exec();
  }

  /**
   * Every order citing one of these purchase requests, in any status, newest first and unscoped: the
   * queue and the request's cancel ask for the company, not for a reader, and so does whatever would
   * close the request, in its own transaction. Served by `ix_pr`. `limits` are the integrity report's.
   */
  async citing(
    purchaseRequestIds: readonly string[],
    session?: ClientSession,
    limits: Partial<typeof WHOLE_READ> = {},
  ): Promise<PurchaseOrderCitationRow[]> {
    return this.model
      .find(
        this.baseFilter(undefined, {
          'lines.sources.purchaseRequestId': {
            $in: purchaseRequestIds.map((id) => new Types.ObjectId(id)),
          },
        }),
      )
      .select({ number: 1, status: 1, receiptStatus: 1, branchId: 1, rfqId: 1, lines: 1 })
      .setOptions(limits)
      .session(session ?? null)
      .sort({ _id: -1 })
      .lean<PurchaseOrderCitationRow[]>()
      .exec();
  }

  /**
   * Whether a line of an order that keeps its quantities names the item: every order but a cancelled
   * one. Scans `lines.itemId` with no index: its only caller is an item edit that changes the unit.
   */
  async namesItem(itemId: string): Promise<boolean> {
    if (!Types.ObjectId.isValid(itemId)) return false;
    return this.exists({
      'lines.itemId': new Types.ObjectId(itemId),
      status: { $in: statusesWhere(PO_LOCKS_ITEM_UNIT) },
    });
  }

  /**
   * Whether an order that has not ended is delivered, in part, to the warehouse. Scans with no index:
   * its only caller is a warehouse's retirement.
   */
  async namesWarehouse(warehouseId: string): Promise<boolean> {
    if (!Types.ObjectId.isValid(warehouseId)) return false;
    return this.exists({
      'lines.deliveryWarehouseId': new Types.ObjectId(warehouseId),
      status: { $in: statusesWhere(PO_HOLDS_WAREHOUSE) },
    });
  }

  /**
   * What is still to come of each item to each warehouse, over the lines that name one of `itemIds` and
   * one of the warehouses: on issued orders within `scope`, a line's quantity less what arrived and what
   * was cancelled of it (P5 plan §7.14). The warehouses' branches are what `ix_delivery_receipt` finds
   * the orders by. A pair that nothing is coming for is absent.
   */
  async toCome(
    { warehouses, itemIds }: PurchaseOrderToComeOf,
    scope: ScopeSelector,
  ): Promise<PurchaseOrderToCome[]> {
    const named = {
      'lines.deliveryWarehouseId': { $in: warehouses.map(({ id }) => id) },
      'lines.itemId': { $in: [...itemIds] },
    };
    const rows = await this.model
      .aggregate<{ _id: Pick<PurchaseOrderToCome, 'warehouseId' | 'itemId'>; qty: number }>([
        {
          $match: this.baseFilter(scope, {
            'lines.deliveryBranchId': { $in: warehouses.map(({ branchId }) => branchId) },
            status: { $in: statusesWhere(PO_RECEIVABLE) },
            ...named,
          }),
        },
        { $unwind: '$lines' },
        { $match: named },
        {
          $group: {
            _id: { warehouseId: '$lines.deliveryWarehouseId', itemId: '$lines.itemId' },
            qty: {
              $sum: {
                $subtract: ['$lines.qty', { $add: ['$lines.receivedQty', '$lines.cancelledQty'] }],
              },
            },
          },
        },
        { $match: { qty: { $gt: 0 } } },
      ])
      .exec();
    return rows.map(({ _id, qty }) => ({ ..._id, qty }));
  }

  /**
   * One page of what is due (P5 plan §4.1): what each issued order still brings to each store within
   * reach, the earliest delivery day first and an order without one last, then by the order's number and
   * the store's code.
   *
   * The reach is asked of the branch a line is DELIVERED to, whoever bought it, so the order's own scope
   * is not. It is asked twice: of the orders, which `ix_delivery_receipt` finds by it, and of each line,
   * since an order may bring goods to stores of several branches. A search is asked of a whole group, by
   * the names its items have now, so that a group it finds is shown with every line due.
   */
  async linesDue(
    {
      warehouseId,
      supplierId,
      purchaseOrderId,
      search,
      page,
      pageSize,
    }: ListAdministrationReceivableQuery,
    { scope, branches }: PurchaseOrderLinesDueReach,
  ): Promise<Paginated<PurchaseOrderLinesDueRow>> {
    const within = {
      $and: [
        branchScopeMatchOn(scope, 'lines.deliveryBranchId'),
        ...(branches === 'all'
          ? []
          : [{ 'lines.deliveryBranchId': { $in: branches.map((id) => new Types.ObjectId(id)) } }]),
        ...(warehouseId === undefined
          ? []
          : [{ 'lines.deliveryWarehouseId': new Types.ObjectId(warehouseId) }]),
      ],
    };
    const searched = searchOfGroup(search);
    const [found] = await this.model
      .aggregate<{ rows: PurchaseOrderLinesDueRow[]; total: { count: number }[] }>([
        {
          $match: this.baseFilter(undefined, {
            $and: [
              within,
              { status: { $in: statusesWhere(PO_RECEIVABLE) } },
              ...(supplierId === undefined ? [] : [{ supplierId: new Types.ObjectId(supplierId) }]),
              ...(purchaseOrderId === undefined
                ? []
                : [{ _id: new Types.ObjectId(purchaseOrderId) }]),
            ],
          }),
        },
        { $unwind: '$lines' },
        { $match: within },
        {
          $set: {
            toCome: {
              $subtract: ['$lines.qty', { $add: ['$lines.receivedQty', '$lines.cancelledQty'] }],
            },
          },
        },
        { $match: { toCome: { $gt: 0 } } },
        ...(searched === null
          ? []
          : [
              {
                $lookup: {
                  from: 'administration_items',
                  localField: 'lines.itemId',
                  foreignField: '_id',
                  as: 'item',
                },
              },
            ]),
        {
          $group: {
            _id: { purchaseOrderId: '$_id', warehouseId: '$lines.deliveryWarehouseId' },
            number: { $first: '$number' },
            supplierId: { $first: '$supplierId' },
            supplier: { $first: { code: '$supplier.code', name: '$supplier.name' } },
            expectedDeliveryAt: { $first: '$expectedDeliveryAt' },
            warehouse: { $first: '$lines.deliveryWarehouse' },
            branchId: { $first: '$lines.deliveryBranchId' },
            // In the order's own order.
            lines: {
              $push: {
                poLineId: '$lines._id',
                ...Object.fromEntries(LINE_DUE_FIELDS.map((field) => [field, `$lines.${field}`])),
                toCome: '$toCome',
              },
            },
            ...(searched === null ? {} : { items: { $push: { $first: '$item' } } }),
            approvalSteps: { $first: '$approvalSteps' },
            approvalRounds: { $first: '$approvalRounds' },
          },
        },
        ...(searched === null ? [] : [{ $match: { $or: searched } }]),
        // A null would sort before every day.
        { $set: { undated: { $eq: ['$expectedDeliveryAt', null] } } },
        { $sort: { undated: 1, expectedDeliveryAt: 1, number: 1, 'warehouse.code': 1 } },
        {
          $facet: {
            rows: [
              { $skip: (page - 1) * pageSize },
              { $limit: pageSize },
              {
                $project: {
                  _id: 0,
                  purchaseOrderId: '$_id.purchaseOrderId',
                  warehouseId: '$_id.warehouseId',
                  number: 1,
                  supplierId: 1,
                  supplier: 1,
                  expectedDeliveryAt: 1,
                  warehouse: 1,
                  branchId: 1,
                  lines: 1,
                  'approvalSteps.outcome': 1,
                  'approvalSteps.deciderUserId': 1,
                  'approvalRounds.steps.outcome': 1,
                  'approvalRounds.steps.deciderUserId': 1,
                },
              },
            ],
            total: [{ $count: 'count' }],
          },
        },
      ])
      .exec();
    const totalItems = found?.total[0]?.count ?? 0;
    return {
      items: found?.rows ?? [],
      meta: {
        page,
        pageSize,
        totalItems,
        totalPages: Math.max(1, Math.ceil(totalItems / pageSize)),
      },
    };
  }

  /**
   * One page of the orders that still receive and have a delivery date, after `lastId` in `_id` order and
   * unscoped: the late deliveries' sweep acts for nobody (P5 plan §11.2). By an `_id` cursor, as the RFQs'
   * sweep reads its own. No index serves it, so each morning's run walks the whole collection.
   */
  async datedAfter(lastId: Types.ObjectId | null): Promise<AdministrationPurchaseOrderDoc[]> {
    return this.model
      .find(
        this.baseFilter(undefined, {
          status: { $in: statusesWhere(PO_RECEIVABLE) },
          expectedDeliveryAt: { $ne: null },
          ...(lastId === null ? {} : { _id: { $gt: lastId } }),
        }),
      )
      .sort({ _id: 1 })
      .limit(LATE_ORDER_PAGE)
      .lean<AdministrationPurchaseOrderDoc[]>()
      .exec();
  }

  /**
   * An order as a goods receipt meets it, whatever its status and whoever bought it: the receipt is
   * scoped by the stores the lines go to, which its own service asks, and not by the buyer's branch.
   */
  async forReceiving(id: string): Promise<AdministrationPurchaseOrderDoc | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    return this.model
      .findOne(this.baseFilter(undefined, { _id: new Types.ObjectId(id) }))
      .lean<AdministrationPurchaseOrderDoc>()
      .exec();
  }

  /** Every order, whoever bought it, for the integrity report. */
  async forReport(read: ReportRead): Promise<ReportedPurchaseOrder[]> {
    return readForReport(this.model, this.baseFilter(), read, [
      'number',
      'lines._id',
      'lines.itemId',
      'lines.receivedQty',
    ]);
  }
}

export const administrationPurchaseOrderRepository = new AdministrationPurchaseOrderRepository();
