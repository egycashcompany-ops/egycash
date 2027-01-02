import { Types, type ClientSession, type QueryFilter } from 'mongoose';
import {
  MR_APPROVAL_PENDING,
  MR_CANCELLABLE,
  MR_CONTENT_EDITABLE,
  MR_HOLDS_WAREHOUSE,
  MR_ISSUABLE,
} from '@ecms/contracts';
import { type ScopeSelector } from '../../../../shared/types';
import { ApprovalHostRepository, type ChainRead } from '../../shared/approval-host';
import {
  type AdministrationApprovalEntrySub,
  type AdministrationApprovalRoundSub,
} from '../../shared/approval-trail';
import { collectionReady } from '../../shared/collection-ready';
import {
  highestNumberPipeline,
  numberFloorFrom,
  type DocumentNumberSeries,
} from '../../shared/document-number';
import { type AdministrationAttachmentSub } from '../../shared/file-link';
import { statusesWhere } from '../../shared/lifecycle';
import { counterMoves, everyLineHasRoom, type LineMove } from '../../shared/line-moves';
import { LAST_ATTACHMENT_SLOT, writeLink } from '../../shared/link-write';
import { readForReport, type ReportRead } from '../../shared/report-read';
import { invalidTransition } from './material-request-rules';
import {
  AdministrationMaterialRequestModel,
  type AdministrationMaterialRequestDoc,
  type AdministrationMaterialRequestLineSub,
} from './material-request.model';

/** A request as the integrity report reads it: how far each line of it was given out. */
export type ReportedMaterialRequest = Pick<AdministrationMaterialRequestDoc, '_id' | 'number'> & {
  lines: Pick<
    AdministrationMaterialRequestLineSub,
    '_id' | 'itemId' | 'qty' | 'issuedQty' | 'cancelledQty'
  >[];
};

/** What the decision that settles the chain sets; nothing, of a rung that leaves another to come. */
export type DecisionSet = Partial<
  Pick<
    AdministrationMaterialRequestDoc,
    'status' | 'approvedAt' | 'approvedByUserId' | 'rejectedAt' | 'rejectedByUserId'
  >
>;

/** What a cancel sets, a draft's and any other's. */
export type CancelSet = Pick<
  AdministrationMaterialRequestDoc,
  'status' | 'cancelledAt' | 'cancelledByUserId' | 'cancelReason'
>;

/**
 * What the cancel of what is left sets: whose it was and why, and what its lines then say was issued of it;
 * with the request's own end where nothing is left.
 */
export type RemainderSet = Pick<
  AdministrationMaterialRequestDoc,
  | 'issueStatus'
  | 'remainderCancelledAt'
  | 'remainderCancelledByUserId'
  | 'remainderCancelReason'
  | 'remainderCancelledAs'
> &
  Partial<Pick<AdministrationMaterialRequestDoc, 'status' | 'closedAt'>>;

/** What a return for amendment sets beside the round it archives. */
export type ReturnSet = Pick<
  AdministrationMaterialRequestDoc,
  | 'status'
  | 'lines'
  | 'approvalWorkflowId'
  | 'approvalChainShape'
  | 'returnedAt'
  | 'returnedByUserId'
  | 'returnReason'
>;

class AdministrationMaterialRequestRepository extends ApprovalHostRepository<AdministrationMaterialRequestDoc> {
  protected readonly awaitingDecision = statusesWhere(MR_APPROVAL_PENDING);

  /** Awaited before every write: `ux_number` is what two submissions taking one number would meet. */
  readonly ensureCollection = collectionReady(AdministrationMaterialRequestModel);

  constructor() {
    super(AdministrationMaterialRequestModel, {
      branchField: 'branchId',
      departmentField: 'departmentId',
      ownerUserField: 'requesterUserId',
    }); // a document of its requester's department, in that department's branch (P6 plan §9.3)
  }

  /**
   * A `section` grant reads as `own` (design §7.3), as on a purchase request: a request carries no section,
   * and over a collection with no section field the base answers `section` with the whole organization.
   */
  protected override scopeFilter(
    selector: ScopeSelector | undefined,
  ): QueryFilter<AdministrationMaterialRequestDoc> {
    if (selector?.scope === 'section') return super.scopeFilter({ ...selector, scope: 'own' });
    return super.scopeFilter(selector);
  }

  /** Content moves only while the request is a draft: it rides in the same atomic write as an edit. */
  protected override writeConditions(): QueryFilter<AdministrationMaterialRequestDoc> {
    return { status: { $in: statusesWhere(MR_CONTENT_EDITABLE) } };
  }

  /** A write the draft condition excluded: the real reason, before a stale version is reported. */
  protected override assertWritable(current: AdministrationMaterialRequestDoc): void {
    if (!MR_CONTENT_EDITABLE[current.status]) throw invalidTransition(current.status);
  }

  /** One page of the drafts, whoever began them, for the daily task that ends a leaver's (P6 plan §7.10). */
  async draftsAfter(lastId: Types.ObjectId | null): Promise<AdministrationMaterialRequestDoc[]> {
    return this.pageAfter(this.writeConditions(), lastId);
  }

  /** The highest number the series already gave, deleted rows included, or 0: its counter's floor. */
  async highestNumber(series: DocumentNumberSeries): Promise<number> {
    const rows = await this.model
      .aggregate<{ top?: unknown }>(highestNumberPipeline(series))
      .exec();
    return numberFloorFrom(series, rows);
  }

  /**
   * Whether a line of a request that had an effect names the item: every request but a cancelled draft
   * that never took a number, which decided nothing. It scans with no index, as a purchase request's does:
   * its only caller is an item's edit that changes the unit.
   */
  async namesItem(itemId: string): Promise<boolean> {
    if (!Types.ObjectId.isValid(itemId)) return false;
    return this.exists({
      'lines.itemId': new Types.ObjectId(itemId),
      $nor: [{ status: 'cancelled', number: null }],
    });
  }

  /** Whether a request not yet ended asks this store (OD-70 B): a retirement waits for it. */
  async namesWarehouse(warehouseId: string): Promise<boolean> {
    if (!Types.ObjectId.isValid(warehouseId)) return false;
    return this.exists({
      warehouseId: new Types.ObjectId(warehouseId),
      status: { $in: statusesWhere(MR_HOLDS_WAREHOUSE) },
    });
  }

  // ── Its chain and its end (P6 plan §7.2) ──

  /**
   * A decision: the entries the engine returned, the cuts it carries, and the status and the stamp when it
   * settles the chain. Null when it matched nothing; the caller re-reads to say why.
   */
  async appendDecision(
    id: string,
    read: ChainRead,
    {
      set,
      entries,
      cuts,
    }: {
      set: DecisionSet;
      entries: readonly AdministrationApprovalEntrySub[];
      cuts: readonly LineMove[];
    },
    by: string,
    scope: ScopeSelector,
  ): Promise<AdministrationMaterialRequestDoc | null> {
    const change = { set, entries, ...counterMoves('cancelledQty', cuts) };
    return this.appendToRound(id, read, change, by, scope);
  }

  /** A return for amendment: the round archived and emptied, and what the service sets. Null on a miss. */
  async archiveRound(
    id: string,
    read: ChainRead,
    change: { set: ReturnSet; round: AdministrationApprovalRoundSub },
    by: string,
    scope: ScopeSelector,
  ): Promise<AdministrationMaterialRequestDoc | null> {
    return this.archiveAndSet(id, read, change, by, scope);
  }

  /**
   * The cancel of a request past draft: ONE write on the version it was judged at, a status that may be
   * cancelled and nothing issued on any line, so a decision, a return or an issue that lands first makes it
   * miss. Null then; the caller re-reads to say why. On a session, where the act asks more once it is written.
   * A draft's cancel is the draft's own versioned update.
   */
  async cancelWrite(
    id: string,
    version: number,
    set: CancelSet,
    by: string,
    scope: ScopeSelector,
    session?: ClientSession,
  ): Promise<AdministrationMaterialRequestDoc | null> {
    return this.model
      .findOneAndUpdate(
        this.baseFilter(scope, {
          _id: new Types.ObjectId(id),
          __v: version,
          status: { $in: statusesWhere(MR_CANCELLABLE) },
          lines: { $not: { $elemMatch: { issuedQty: { $gt: 0 } } } },
        }),
        { $set: { ...set, updatedBy: new Types.ObjectId(by) }, $inc: { __v: 1 } },
        { returnDocument: 'after', session: session ?? null },
      )
      .lean<AdministrationMaterialRequestDoc>()
      .exec();
  }

  /**
   * The cancel of what is left (P6 plan §7.5): ONE write on the version it was judged at, a request that may
   * be issued, and room for each cut beside what its line gave out, so an issue that lands first makes it
   * miss. NO SCOPE: one of its two keys reaches a store and not a department, and the service judged both
   * against the request itself. Null when it matched nothing; the caller re-reads to say why.
   */
  async cancelRemainderWrite(
    id: string,
    version: number,
    { set, cuts }: { set: RemainderSet; cuts: readonly LineMove[] },
    by: string,
    session: ClientSession,
  ): Promise<AdministrationMaterialRequestDoc | null> {
    const { inc, arrayFilters } = counterMoves('cancelledQty', cuts);
    return this.model
      .findOneAndUpdate(
        this.baseFilter(undefined, {
          _id: new Types.ObjectId(id),
          __v: version,
          status: { $in: statusesWhere(MR_ISSUABLE) },
          ...everyLineHasRoom(cuts, 'cancelledQty', 'issuedQty'),
        }),
        { $set: { ...set, updatedBy: new Types.ObjectId(by) }, $inc: { ...inc, __v: 1 } },
        { returnDocument: 'after', arrayFilters, session },
      )
      .lean<AdministrationMaterialRequestDoc>()
      .exec();
  }

  /** The requests that `filter` finds, whoever asked for them, for the integrity report. */
  async forReport(
    read: ReportRead,
    filter: QueryFilter<AdministrationMaterialRequestDoc> = {},
  ): Promise<ReportedMaterialRequest[]> {
    return readForReport(this.model, this.baseFilter(undefined, filter), read, [
      'number',
      'lines._id',
      'lines.itemId',
      'lines.qty',
      'lines.issuedQty',
      'lines.cancelledQty',
    ]);
  }

  // ── What stock issues give out of it (P6 plan §7.4), for `material-request-issuing.ts` alone ──

  /** The request as a posting's own transaction reads it, unscoped: whoever keeps the store need not reach it. */
  async inTransaction(
    id: string,
    session: ClientSession,
  ): Promise<AdministrationMaterialRequestDoc | null> {
    return this.model
      .findOne(this.baseFilter(undefined, { _id: new Types.ObjectId(id) }))
      .session(session)
      .lean<AdministrationMaterialRequestDoc>()
      .exec();
  }

  /**
   * The lines' `issuedQty` raised, and the version once, so that an act judged before it meets a stale one:
   * `condition` is the act's guard, and there is no scope. Null when it matched nothing.
   */
  async moveIssued(
    id: string,
    condition: QueryFilter<AdministrationMaterialRequestDoc>,
    moves: readonly LineMove[],
    by: string,
    session: ClientSession,
  ): Promise<AdministrationMaterialRequestDoc | null> {
    const { inc, arrayFilters } = counterMoves('issuedQty', moves);
    return this.model
      .findOneAndUpdate(
        this.baseFilter(undefined, { _id: new Types.ObjectId(id), ...condition }),
        { $set: { updatedBy: new Types.ObjectId(by) }, $inc: { ...inc, __v: 1 } },
        { returnDocument: 'after', arrayFilters, session },
      )
      .lean<AdministrationMaterialRequestDoc>()
      .exec();
  }

  /**
   * What its lines now say was issued of it, right after they moved, and its end with it when nothing is
   * left. The version was raised with the lines.
   */
  async storeIssued(
    id: string,
    set: Pick<AdministrationMaterialRequestDoc, 'issueStatus'> &
      Partial<Pick<AdministrationMaterialRequestDoc, 'status' | 'closedAt'>>,
    session: ClientSession,
  ): Promise<void> {
    await this.model.updateOne({ _id: new Types.ObjectId(id) }, { $set: set }, { session }).exec();
  }

  // ── Its files (P6 plan §4.3) ──

  /**
   * Link one file: ONE write that holds the version the requester saw, the draft status and the list's
   * bound, so a stale view, a submitted request and a 21st file are refused even when two adds race. Null
   * when it matched nothing; the caller re-reads to say why.
   */
  async pushAttachment(
    id: string,
    version: number,
    entry: AdministrationAttachmentSub,
    by: string,
    scope: ScopeSelector,
  ): Promise<AdministrationMaterialRequestDoc | null> {
    return writeLink(
      this.model,
      this.draftAt(id, version, scope, { [LAST_ATTACHMENT_SLOT]: { $exists: false } }),
      { $push: { attachments: entry } },
      by,
    );
  }

  /** Take one file off, under the version the requester saw, while a draft. Null when it missed. */
  async pullAttachment(
    id: string,
    version: number,
    attachmentId: Types.ObjectId,
    by: string,
    scope: ScopeSelector,
  ): Promise<AdministrationMaterialRequestDoc | null> {
    return writeLink(
      this.model,
      this.draftAt(id, version, scope, { 'attachments.attachmentId': attachmentId }),
      { $pull: { attachments: { attachmentId } } },
      by,
    );
  }

  /** The draft as a link's write holds it: its key's scope, its version, its status and `condition`. */
  private draftAt(
    id: string,
    version: number,
    scope: ScopeSelector,
    condition: QueryFilter<AdministrationMaterialRequestDoc>,
  ): QueryFilter<AdministrationMaterialRequestDoc> {
    return this.baseFilter(scope, {
      _id: new Types.ObjectId(id),
      __v: version,
      ...this.writeConditions(),
      ...condition,
    });
  }
}

export const administrationMaterialRequestRepository =
  new AdministrationMaterialRequestRepository();
