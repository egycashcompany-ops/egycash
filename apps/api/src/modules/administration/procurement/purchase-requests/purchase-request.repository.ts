import { Types, type QueryFilter, type UpdateQuery } from 'mongoose';
import {
  ADMINISTRATION_MAX_LIST_ATTACHMENTS,
  APPROVAL_PENDING,
  CONTENT_EDITABLE,
  PR_CANCELLABLE,
} from '@ecms/contracts';
import { BaseRepository } from '../../../../shared/base/base.repository';
import { type ScopeSelector } from '../../../../shared/types';
import { CAIRO_TIME_ZONE } from '../../shared/cairo-day';
import { collectionReady } from '../../shared/collection-ready';
import {
  highestNumberPipeline,
  numberFloorFrom,
  type DocumentNumberSeries,
} from '../../shared/document-number';
import { statusesWhere } from '../../shared/lifecycle';
import {
  AdministrationPurchaseRequestModel,
  type AdministrationApprovalEntrySub,
  type AdministrationApprovalRoundSub,
  type AdministrationPurchaseRequestAttachmentSub,
  type AdministrationPurchaseRequestDoc,
} from './purchase-request.model';
import { invalidTransition } from './purchase-request-rules';

/** The daily sweep's page (P2 plan §11.2): a page shorter than this one is its last. */
export const PENDING_APPROVAL_PAGE = 100;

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

/** What a decision or a return was judged on: the version read, and the round's entries then. */
export interface ChainRead {
  version: number;
  entries: number;
}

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

class AdministrationPurchaseRequestRepository extends BaseRepository<AdministrationPurchaseRequestDoc> {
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

  // ── The sweep's read and the register's summary (P2.7; P2 plan §11.2, §6.5) ──

  /**
   * One page of the requests waiting on their chains, after `lastId` in `_id` order, unscoped —
   * the daily sweep acts for nobody (P2 plan §11.2). An `_id` cursor neither skips nor repeats a
   * request when a decision moves another out of the set between two pages; an offset would skip.
   */
  async pendingApprovalAfter(
    lastId: Types.ObjectId | null,
  ): Promise<AdministrationPurchaseRequestDoc[]> {
    return this.model
      .find(
        this.baseFilter(undefined, {
          status: { $in: statusesWhere(APPROVAL_PENDING) },
          ...(lastId === null ? {} : { _id: { $gt: lastId } }),
        }),
      )
      .sort({ _id: 1 })
      .limit(PENDING_APPROVAL_PAGE)
      .lean<AdministrationPurchaseRequestDoc[]>()
      .exec();
  }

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
      cuts: readonly { lineId: Types.ObjectId; qty: number }[];
    },
    by: string,
    scope: ScopeSelector,
  ): Promise<AdministrationPurchaseRequestDoc | null> {
    // One array filter per cut line: a line is cut at most once per decision (the contract), and
    // the line ids are the request's own (the service's `cutsRefusal`).
    const cut = Object.fromEntries(
      change.cuts.map((entry, i) => [`lines.$[cut${String(i)}].cancelledQty`, entry.qty]),
    );
    return this.chainWrite(
      id,
      read,
      {
        $set: { ...change.set, updatedBy: new Types.ObjectId(by) },
        $push: { approvalSteps: { $each: [...change.entries] } },
        $inc: { ...cut, __v: 1 },
      },
      scope,
      change.cuts.map((entry, i) => ({ [`cut${String(i)}._id`]: entry.lineId })),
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
    return this.chainWrite(
      id,
      read,
      {
        $set: { ...change.set, approvalSteps: [], updatedBy: new Types.ObjectId(by) },
        $push: { approvalRounds: change.round },
        $inc: { __v: 1 },
      },
      scope,
      [],
    );
  }

  /**
   * A write on a request waiting on its chain (design §5.1.3, A): its filter holds the version the
   * act was judged at, the pending set, and the round as it was read — no entry at the index the
   * next one would take — so a decision or a return that lands first makes this one miss, and two
   * appends never both land. The scope is the act's key's that found the request, so the filter
   * reaches no row its load could not.
   */
  private async chainWrite(
    id: string,
    read: ChainRead,
    change: UpdateQuery<AdministrationPurchaseRequestDoc>,
    scope: ScopeSelector,
    arrayFilters: Record<string, unknown>[],
  ): Promise<AdministrationPurchaseRequestDoc | null> {
    return this.model
      .findOneAndUpdate(
        this.baseFilter(scope, {
          _id: new Types.ObjectId(id),
          __v: read.version,
          status: { $in: statusesWhere(APPROVAL_PENDING) },
          [`approvalSteps.${String(read.entries)}`]: { $exists: false },
        }),
        change,
        { returnDocument: 'after', ...(arrayFilters.length === 0 ? {} : { arrayFilters }) },
      )
      .lean<AdministrationPurchaseRequestDoc>()
      .exec();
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
    entry: AdministrationPurchaseRequestAttachmentSub,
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
