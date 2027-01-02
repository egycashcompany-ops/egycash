import { Types, type ClientSession, type QueryFilter, type UpdateQuery } from 'mongoose';
import {
  ADMINISTRATION_MAX_LIST_ATTACHMENTS,
  APPROVAL_PENDING,
  CONTENT_EDITABLE,
  PR_CANCELLABLE,
  PR_SOURCEABLE,
} from '@ecms/contracts';
import { type ScopeSelector } from '../../../../shared/types';
import { ApprovalHostRepository, type ChainRead } from '../../shared/approval-host';
import {
  type AdministrationApprovalEntrySub,
  type AdministrationApprovalRoundSub,
} from '../../shared/approval-trail';
import { CAIRO_TIME_ZONE } from '../../shared/cairo-day';
import { collectionReady } from '../../shared/collection-ready';
import {
  highestNumberPipeline,
  numberFloorFrom,
  type DocumentNumberSeries,
} from '../../shared/document-number';
import { type AdministrationAttachmentSub } from '../../shared/file-link';
import { statusesWhere } from '../../shared/lifecycle';
import { counterMoves, type LineMove } from '../../shared/line-moves';
import { readForReport, type ReportRead } from '../../shared/report-read';
import {
  AdministrationPurchaseRequestModel,
  type AdministrationPurchaseRequestDoc,
  type AdministrationPurchaseRequestLineSub,
} from './purchase-request.model';
import { type LineCounters } from './purchase-request-lifecycle';
import { invalidTransition } from './purchase-request-rules';

/** A request as the integrity report reads it: how far each line of it was bought. */
export type ReportedPurchaseRequest = Pick<AdministrationPurchaseRequestDoc, '_id' | 'number'> & {
  lines: (Pick<AdministrationPurchaseRequestLineSub, '_id' | 'itemId'> & LineCounters)[];
};

/** The register's set counted (P2 plan §6.5), as the database groups it. */
export interface PurchaseRequestCounts {
  total: number;
  byStatus: { _id: AdministrationPurchaseRequestDoc['status']; count: number }[];
  byDepartment: { _id: Types.ObjectId; count: number }[];
  /** `_id` is the Cairo month, 'YYYY-MM'. */
  byMonth: { _id: string; count: number }[];
}

/** The list's last slot: while it is empty, the list holds fewer than the bound (design §11.4). */
const LAST_SLOT = `attachments.${String(ADMINISTRATION_MAX_LIST_ATTACHMENTS - 1)}`;

/** What a decision sets beside its entries: the settling rung's status and stamp, or nothing. */
export type DecisionSet = Partial<
  Pick<
    AdministrationPurchaseRequestDoc,
    'status' | 'approvedAt' | 'approvedByUserId' | 'rejectedAt' | 'rejectedByUserId'
  >
>;

/** What a cancel sets: the status and its stamp, and the reason where it has one (P2 plan §7.4). */
export type CancelSet = Pick<
  AdministrationPurchaseRequestDoc,
  'status' | 'cancelledAt' | 'cancelledByUserId' | 'cancelReason'
>;

/**
 * What a remainder's cancel sets: its stamp, and the physical status of what is left (P4 plan §7.7);
 * and the request's own status with its instant, when that settles the last of it.
 */
export type RemainderSet = Required<
  Pick<
    AdministrationPurchaseRequestDoc,
    'orderStatus' | 'remainderCancelledAt' | 'remainderCancelledByUserId' | 'remainderCancelReason'
  >
> &
  Partial<Pick<AdministrationPurchaseRequestDoc, 'status' | 'closedAt'>>;

/** What a return sets beside the round it archives (P2 plan §8.5). */
export type ReturnSet = Pick<
  AdministrationPurchaseRequestDoc,
  | 'status'
  | 'lines'
  | 'approvalWorkflowId'
  | 'approvalChainShape'
  | 'returnedAt'
  | 'returnedByUserId'
  | 'returnReason'
>;

class AdministrationPurchaseRequestRepository extends ApprovalHostRepository<AdministrationPurchaseRequestDoc> {
  protected readonly awaitingDecision = statusesWhere(APPROVAL_PENDING);

  /** Awaited before every write: `ux_number` is what two submissions taking one number meet. */
  readonly ensureCollection = collectionReady(AdministrationPurchaseRequestModel);

  constructor() {
    super(AdministrationPurchaseRequestModel, {
      branchField: 'branchId',
      departmentField: 'departmentId',
      ownerUserField: 'requesterUserId',
    }); // a document of its requester's department copy, in that copy's branch (§7.1)
  }

  /**
   * A `section` grant reads as `own` (design §7.3). A request carries no section, and over a
   * collection with no section field the base repository answers `section` with `{}`, the whole
   * organization; read as `own`, the grant fails closed to the caller's own requests. Every other
   * scope is the base's: organization (narrowed by the top bar), branch, department copy, and
   * `own` as the rows the caller created or requested.
   */
  protected override scopeFilter(
    selector: ScopeSelector | undefined,
  ): QueryFilter<AdministrationPurchaseRequestDoc> {
    if (selector?.scope === 'section') return super.scopeFilter({ ...selector, scope: 'own' });
    return super.scopeFilter(selector);
  }

  /**
   * Content moves only while the request is a draft (design §5.1.4): riding inside the same
   * atomic write as every edit, so a submission landing a moment earlier cannot be overtaken by an
   * edit read before it. Built from the guard set, so the filter and the set agree.
   */
  protected override writeConditions(): QueryFilter<AdministrationPurchaseRequestDoc> {
    return { status: { $in: statusesWhere(CONTENT_EDITABLE) } };
  }

  /** A write the draft condition excluded: the real reason, before a stale version is reported. */
  protected override assertWritable(current: AdministrationPurchaseRequestDoc): void {
    if (!CONTENT_EDITABLE[current.status]) throw invalidTransition(current.status);
  }

  /** One page of the drafts, whoever began them, for the daily task that ends a leaver's (P6 plan §7.10). */
  async draftsAfter(lastId: Types.ObjectId | null): Promise<AdministrationPurchaseRequestDoc[]> {
    return this.pageAfter(this.writeConditions(), lastId);
  }

  /** The requests `ids` name, in no set order: those `scope` reads, or all of them without one. */
  async findByIds(
    ids: readonly string[],
    scope?: ScopeSelector,
  ): Promise<AdministrationPurchaseRequestDoc[]> {
    return this.model
      .find(this.baseFilter(scope, { _id: { $in: ids.map((id) => new Types.ObjectId(id)) } }))
      .lean<AdministrationPurchaseRequestDoc[]>()
      .exec();
  }

  /** The requests that `filter` finds, whoever asked for them, for the integrity report. */
  async forReport(
    read: ReportRead,
    filter: QueryFilter<AdministrationPurchaseRequestDoc> = {},
  ): Promise<ReportedPurchaseRequest[]> {
    return readForReport(this.model, this.baseFilter(undefined, filter), read, [
      'number',
      'lines._id',
      'lines.itemId',
      'lines.qty',
      'lines.orderedQty',
      'lines.cancelledQty',
    ]);
  }

  /**
   * The sequence of the series' highest number already taken, deleted rows included — a number is
   * never reused — and 0 before the first: the yearly counter's floor (P2 plan §6.3).
   */
  async highestNumber(series: DocumentNumberSeries): Promise<number> {
    const rows = await this.model
      .aggregate<{ top?: unknown }>(highestNumberPipeline(series))
      .exec();
    return numberFloorFrom(series, rows);
  }

  // ── The register's summary (P2.7; P2 plan §6.5) ──

  /**
   * The register's set counted, in one read (P2 plan §6.5): under the scope and the filter the
   * register's `list` reads, so `total` is its `totalItems`; by status, by department copy, and by
   * the Cairo month of `createdAt` — the calendar the register's `from` and `to` bound it by.
   */
  async summarize(
    filter: QueryFilter<AdministrationPurchaseRequestDoc>,
    scope: ScopeSelector,
  ): Promise<PurchaseRequestCounts> {
    const group = (key: unknown) => [{ $group: { _id: key, count: { $sum: 1 } } }];
    const [counts] = await this.model
      .aggregate<Omit<PurchaseRequestCounts, 'total'> & { total: { count: number }[] }>([
        { $match: this.baseFilter(scope, filter) },
        {
          $facet: {
            total: [{ $count: 'count' }],
            byStatus: group('$status'),
            byDepartment: group('$departmentId'),
            byMonth: group({
              $dateToString: { format: '%Y-%m', date: '$createdAt', timezone: CAIRO_TIME_ZONE },
            }),
          },
        },
      ])
      .exec();
    return {
      total: counts?.total[0]?.count ?? 0,
      byStatus: counts?.byStatus ?? [],
      byDepartment: counts?.byDepartment ?? [],
      byMonth: counts?.byMonth ?? [],
    };
  }

  /**
   * Whether a line of a request that had an effect names the item: every request but a cancelled
   * draft that never took a number. Such a draft decided nothing, and a draft re-reads its items'
   * units on every save, so an abandoned one does not fix a wrong unit for ever (P2 plan §6.2).
   * Scans `lines.itemId` with no index: its only caller is an item edit that changes the unit.
   */
  async namesItem(itemId: string): Promise<boolean> {
    if (!Types.ObjectId.isValid(itemId)) return false;
    return this.exists({
      'lines.itemId': new Types.ObjectId(itemId),
      $nor: [{ status: 'cancelled', number: null }],
    });
  }

  // ── The cancel (P2.5; P2 plan §7.4) ─────────────────────────────────────────

  /**
   * A cancel of a request past draft (design §5.1.3, C; rows 7 and 8): ONE write whose filter holds
   * the version the cancel was judged at, the cancellable set and nothing ordered on any line
   * (OD-28 A) — so a decision, a return or an order that lands first makes it miss, and the status
   * it judged cannot have moved under it. The status it sets is the service's. The scope is
   * `.view`'s, which found the request, so the filter reaches no row its load could not. Null when
   * it matched nothing; the caller re-reads to say why. A draft's cancel is the draft's own
   * versioned update (V), not this.
   */
  async cancelWrite(
    id: string,
    version: number,
    set: CancelSet,
    by: string,
    scope: ScopeSelector,
  ): Promise<AdministrationPurchaseRequestDoc | null> {
    return this.model
      .findOneAndUpdate(
        this.baseFilter(scope, {
          _id: new Types.ObjectId(id),
          __v: version,
          status: { $in: statusesWhere(PR_CANCELLABLE) },
          lines: { $not: { $elemMatch: { orderedQty: { $gt: 0 } } } },
        }),
        { $set: { ...set, updatedBy: new Types.ObjectId(by) }, $inc: { __v: 1 } },
        { returnDocument: 'after' },
      )
      .lean<AdministrationPurchaseRequestDoc>()
      .exec();
  }

  /**
   * A cancel of what is left (OD-28 A; P4 plan §7.7): ONE write on the version it was judged at and
   * the statuses that still buy, so what each line had open cannot have moved under it — an order's
   * claim, its give-back and its end each raise the version. It raises the chosen lines'
   * `cancelledQty`, in the transaction that asked whether an order still claims the request. The scope
   * is the cancel key's, which found the request. Null when it matched nothing; the caller re-reads to
   * say why.
   */
  async cancelRemainderWrite(
    id: string,
    version: number,
    change: { set: RemainderSet; cuts: readonly LineMove[] },
    by: string,
    scope: ScopeSelector,
    session: ClientSession,
  ): Promise<AdministrationPurchaseRequestDoc | null> {
    const { inc, arrayFilters } = counterMoves('cancelledQty', change.cuts);
    return this.model
      .findOneAndUpdate(
        this.baseFilter(scope, {
          _id: new Types.ObjectId(id),
          __v: version,
          status: { $in: statusesWhere(PR_SOURCEABLE) },
        }),
        {
          $set: { ...change.set, updatedBy: new Types.ObjectId(by) },
          $inc: { ...inc, __v: 1 },
        },
        { returnDocument: 'after', arrayFilters, session },
      )
      .lean<AdministrationPurchaseRequestDoc>()
      .exec();
  }

  // ── What orders claim (P4 plan §7.5), for `purchase-request-progress.ts` alone ──

  /**
   * One request's `orderedQty` moved, up by a claim or down by a give-back, which a closed request
   * takes as cancelled, in the order's own transaction: `condition` is the act's guard, and there is no
   * scope, since the buyer who orders need not reach the requester's branch. Who ordered is the order's
   * to say, so `updatedBy` stays. Null when it matched nothing.
   */
  async moveOrdered(
    id: string,
    condition: QueryFilter<AdministrationPurchaseRequestDoc>,
    counter: Parameters<typeof counterMoves>[0],
    moves: readonly LineMove[],
    session: ClientSession,
  ): Promise<AdministrationPurchaseRequestDoc | null> {
    const { inc, arrayFilters } = counterMoves(counter, moves);
    return this.model
      .findOneAndUpdate(
        this.baseFilter(undefined, { _id: new Types.ObjectId(id), ...condition }),
        { $inc: { ...inc, __v: 1 } },
        { returnDocument: 'after', arrayFilters, session },
      )
      .lean<AdministrationPurchaseRequestDoc>()
      .exec();
  }

  /**
   * The physical status its lines now give (design §5.12), right after they moved, and the request's
   * own when they are settled.
   */
  async storeOrderStatus(
    id: string,
    set: Pick<AdministrationPurchaseRequestDoc, 'orderStatus'> &
      Partial<Pick<AdministrationPurchaseRequestDoc, 'status' | 'closedAt'>>,
    session: ClientSession,
  ): Promise<void> {
    await this.model.updateOne({ _id: new Types.ObjectId(id) }, { $set: set }, { session }).exec();
  }

  // ── The chain's writes (P2.4; P2 plan §8.3, §8.5) ──────────────────────────

  /**
   * A decision's append (design §5.1.3, A): the entries the engine returned, the cuts it carries,
   * and the settling rung's status and stamp. Null when it matched nothing; the caller re-reads to
   * say why. No other document moves in P2, so it needs no transaction.
   */
  async appendDecision(
    id: string,
    read: ChainRead,
    change: {
      set: DecisionSet;
      entries: readonly AdministrationApprovalEntrySub[];
      cuts: readonly LineMove[];
    },
    by: string,
    scope: ScopeSelector,
  ): Promise<AdministrationPurchaseRequestDoc | null> {
    // A line is cut at most once per decision (the contract), and the line ids are the request's own
    // (the service's `cutsRefusal`).
    return this.appendToRound(
      id,
      read,
      {
        set: change.set,
        entries: change.entries,
        ...counterMoves('cancelledQty', change.cuts),
      },
      by,
      scope,
    );
  }

  /**
   * A return's write (OD-72 B; P2 plan §8.5): the round moved to `approvalRounds` and emptied, and
   * what the service sets — the draft status, the pin cleared, the cuts folded, the stamp. Null
   * when it matched nothing; the caller re-reads to say why.
   */
  async archiveRound(
    id: string,
    read: ChainRead,
    change: { set: ReturnSet; round: AdministrationApprovalRoundSub },
    by: string,
    scope: ScopeSelector,
  ): Promise<AdministrationPurchaseRequestDoc | null> {
    return this.archiveAndSet(id, read, change, by, scope);
  }

  // ── A request's files (P2.6; P2 plan §4.3) ─────────────────────────────────

  /**
   * Link one file: ONE write that holds the version the requester saw, the draft status and the
   * list's bound in its filter, so a stale view, a submitted request and a 21st file are refused
   * even when two adds race. Null when it matched nothing; the caller re-reads to say why.
   */
  async pushAttachment(
    id: string,
    version: number,
    entry: AdministrationAttachmentSub,
    by: string,
    scope: ScopeSelector,
  ): Promise<AdministrationPurchaseRequestDoc | null> {
    return this.linkWrite(
      id,
      version,
      { [LAST_SLOT]: { $exists: false } },
      { $push: { attachments: entry } },
      by,
      scope,
    );
  }

  /** Unlink one file, under the version the requester saw, while a draft. Null when it missed. */
  async pullAttachment(
    id: string,
    version: number,
    attachmentId: Types.ObjectId,
    by: string,
    scope: ScopeSelector,
  ): Promise<AdministrationPurchaseRequestDoc | null> {
    return this.linkWrite(
      id,
      version,
      { 'attachments.attachmentId': attachmentId },
      { $pull: { attachments: { attachmentId } } },
      by,
      scope,
    );
  }

  /**
   * A link write is an edit of the draft (design §11.4): version-held, it moves the version, so an
   * edit decided before it is answered as stale; `writeConditions()` keeps it to a draft, as on
   * every content write; and the scope is the write key's that found the request, so the filter
   * reaches no row its load could not. It writes the list alone — never the status.
   */
  private async linkWrite(
    id: string,
    version: number,
    condition: QueryFilter<AdministrationPurchaseRequestDoc>,
    change: UpdateQuery<AdministrationPurchaseRequestDoc>,
    by: string,
    scope: ScopeSelector,
  ): Promise<AdministrationPurchaseRequestDoc | null> {
    return this.model
      .findOneAndUpdate(
        this.baseFilter(scope, {
          _id: new Types.ObjectId(id),
          __v: version,
          ...condition,
          ...this.writeConditions(),
        }),
        { ...change, $set: { updatedBy: new Types.ObjectId(by) }, $inc: { __v: 1 } },
        { returnDocument: 'after' },
      )
      .lean<AdministrationPurchaseRequestDoc>()
      .exec();
  }
}

export const administrationPurchaseRequestRepository =
  new AdministrationPurchaseRequestRepository();
