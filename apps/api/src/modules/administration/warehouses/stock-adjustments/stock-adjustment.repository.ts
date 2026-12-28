import { Types, type ClientSession, type QueryFilter, type UpdateQuery } from 'mongoose';
import {
  ADJ_APPROVAL_PENDING,
  ADJ_CANCELLABLE,
  ADJ_CONTENT_EDITABLE,
  type AdministrationStockAdjustmentGuardSet,
} from '@ecms/contracts';
import { branchScopeMatch } from '../../../../shared/base/branch-scope';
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
import {
  type AdministrationAttachmentSub,
  type AdministrationFileLinkSub,
} from '../../shared/file-link';
import { statusesWhere } from '../../shared/lifecycle';
import { LAST_ATTACHMENT_SLOT, writeLink } from '../../shared/link-write';
import { readForReport, type ReportRead } from '../../shared/report-read';
import { invalidTransition } from './stock-adjustment-rules';
import {
  AdministrationStockAdjustmentModel,
  type AdministrationStockAdjustmentDoc,
  type AdministrationStockAdjustmentLineSub,
} from './stock-adjustment.model';

/** An adjustment as the integrity report reads it: what it moved. */
export type ReportedStockAdjustment = Pick<
  AdministrationStockAdjustmentDoc,
  '_id' | 'number' | 'warehouseId'
> & { lines: Pick<AdministrationStockAdjustmentLineSub, '_id' | 'itemId' | 'kind' | 'qty'>[] };

class AdministrationStockAdjustmentRepository extends ApprovalHostRepository<AdministrationStockAdjustmentDoc> {
  protected readonly awaitingDecision = statusesWhere(ADJ_APPROVAL_PENDING);

  /** Awaited before every write: `ux_number` is what two submissions taking one number would meet. */
  readonly ensureCollection = collectionReady(AdministrationStockAdjustmentModel);

  constructor() {
    super(AdministrationStockAdjustmentModel, { branchField: 'branchId' }); // its store's branch's document (§7.2)
  }

  /**
   * Every scoped read and write through the shared fail-closed rule (design §7.2), as an order's: a
   * department- or section-scoped grant is narrowed to its branch, never widened to the company, and
   * `own` reads nothing. A read without a selector is the system's own and is not narrowed.
   */
  protected override scopeFilter(
    selector: ScopeSelector | undefined,
  ): QueryFilter<AdministrationStockAdjustmentDoc> {
    if (selector === undefined) return {};
    // The shared rule answers a plain filter over `branchId`; this collection's field is that name.
    return branchScopeMatch(selector) as QueryFilter<AdministrationStockAdjustmentDoc>;
  }

  /** Content moves only while the adjustment is a draft: it rides in the same atomic write as an edit. */
  protected override writeConditions(): QueryFilter<AdministrationStockAdjustmentDoc> {
    return { status: { $in: statusesWhere(ADJ_CONTENT_EDITABLE) } };
  }

  /** A write the draft condition excluded: the real reason, before a stale version is reported. */
  protected override assertWritable(current: AdministrationStockAdjustmentDoc): void {
    if (!ADJ_CONTENT_EDITABLE[current.status]) throw invalidTransition(current.status);
  }

  /**
   * An act that moves the status (design §5.1.3, C): ONE write whose filter holds the version the act
   * was judged at and the guard set it starts from, so an act that lands first makes it miss. Null when
   * it matched nothing; the caller re-reads to say why.
   */
  async moveStatus(
    id: string,
    read: { version: number; from: AdministrationStockAdjustmentGuardSet },
    set: Partial<AdministrationStockAdjustmentDoc>,
    by: string,
    scope: ScopeSelector,
    session?: ClientSession,
  ): Promise<AdministrationStockAdjustmentDoc | null> {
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
      .lean<AdministrationStockAdjustmentDoc>()
      .exec();
  }

  /**
   * A decision's entries, and what the rung that settles sets. The session is the posting's alone: a
   * rejection, and a rung that does not settle, write this one document and nothing else.
   */
  async appendDecision(
    id: string,
    read: ChainRead,
    change: {
      set: Partial<AdministrationStockAdjustmentDoc>;
      entries: readonly AdministrationApprovalEntrySub[];
    },
    by: string,
    scope: ScopeSelector,
    session?: ClientSession,
  ): Promise<AdministrationStockAdjustmentDoc | null> {
    return this.appendToRound(id, read, change, by, scope, session);
  }

  /** A return's write: the round archived, and the draft it leaves. */
  async archiveRound(
    id: string,
    read: ChainRead,
    change: {
      set: Partial<AdministrationStockAdjustmentDoc>;
      round: AdministrationApprovalRoundSub;
    },
    by: string,
    scope: ScopeSelector,
  ): Promise<AdministrationStockAdjustmentDoc | null> {
    return this.archiveAndSet(id, read, change, by, scope);
  }

  /** The highest number the series already gave, deleted rows included, or 0: its counter's floor. */
  async highestNumber(series: DocumentNumberSeries): Promise<number> {
    const rows = await this.model
      .aggregate<{ top?: unknown }>(highestNumberPipeline(series))
      .exec();
    return numberFloorFrom(series, rows);
  }

  /** Whether an adjustment not yet ended is a store's (OD-70 B): a retirement waits for it. */
  async namesWarehouse(warehouseId: string): Promise<boolean> {
    if (!Types.ObjectId.isValid(warehouseId)) return false;
    return this.exists({
      warehouseId: new Types.ObjectId(warehouseId),
      status: { $in: statusesWhere(ADJ_CANCELLABLE) },
    });
  }

  /** The adjustments that `filter` finds, whoever asks and in whatever branch, for the integrity report. */
  async forReport(
    read: ReportRead,
    filter: QueryFilter<AdministrationStockAdjustmentDoc>,
  ): Promise<ReportedStockAdjustment[]> {
    return readForReport(this.model, this.baseFilter(undefined, filter), read, [
      'number',
      'warehouseId',
      'lines._id',
      'lines.itemId',
      'lines.kind',
      'lines.qty',
    ]);
  }

  // ── Its files (P5 plan §4.3) ─────────────────────────────────────────────────

  /** The signed copy filed, replaced, or with null withdrawn. Null when it matched nothing. */
  async linkSignedCopy(
    id: string,
    read: { version: number; from: AdministrationStockAdjustmentGuardSet },
    signedCopy: AdministrationFileLinkSub | null,
    by: string,
    scope: ScopeSelector,
  ): Promise<AdministrationStockAdjustmentDoc | null> {
    return this.moveStatus(id, read, { signedCopy }, by, scope);
  }

  /** Link one file of the evidence, while the list has room for it. Null when it matched nothing. */
  async pushAttachment(
    id: string,
    version: number,
    entry: AdministrationAttachmentSub,
    by: string,
    scope: ScopeSelector,
  ): Promise<AdministrationStockAdjustmentDoc | null> {
    return this.linkWrite(
      id,
      version,
      { [LAST_ATTACHMENT_SLOT]: { $exists: false } },
      { $push: { attachments: entry } },
      by,
      scope,
    );
  }

  /** Unlink one of them. Null when it matched nothing. */
  async pullAttachment(
    id: string,
    version: number,
    attachmentId: Types.ObjectId,
    by: string,
    scope: ScopeSelector,
  ): Promise<AdministrationStockAdjustmentDoc | null> {
    return this.linkWrite(
      id,
      version,
      { 'attachments.attachmentId': attachmentId },
      { $pull: { attachments: { attachmentId } } },
      by,
      scope,
    );
  }

  /** A link write is an edit of the draft: held to its version and its status, and it raises the first. */
  private async linkWrite(
    id: string,
    version: number,
    condition: QueryFilter<AdministrationStockAdjustmentDoc>,
    change: UpdateQuery<AdministrationStockAdjustmentDoc>,
    by: string,
    scope: ScopeSelector,
  ): Promise<AdministrationStockAdjustmentDoc | null> {
    return writeLink(
      this.model,
      this.baseFilter(scope, {
        _id: new Types.ObjectId(id),
        __v: version,
        ...condition,
        ...this.writeConditions(),
      }),
      change,
      by,
    );
  }
}

export const administrationStockAdjustmentRepository =
  new AdministrationStockAdjustmentRepository();
