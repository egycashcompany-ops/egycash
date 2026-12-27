import { Types, type ClientSession, type QueryFilter, type UpdateQuery } from 'mongoose';
import {
  POSTING_CONTENT_EDITABLE,
  POSTING_HOLDS_WAREHOUSE,
  POSTING_IS_POSTED,
  type AdministrationPostingGuardSet,
} from '@ecms/contracts';
import { BaseRepository } from '../../../../shared/base/base.repository';
import { branchScopeMatch } from '../../../../shared/base/branch-scope';
import { type ScopeSelector } from '../../../../shared/types';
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
import { readForReport, sumOfLines, type ReportRead } from '../../shared/report-read';
import { invalidTransition } from './supplier-return-rules';
import {
  AdministrationSupplierReturnModel,
  type AdministrationSupplierReturnDoc,
  type AdministrationSupplierReturnLineSub,
} from './supplier-return.model';

/** A posted return as its receipt asks after it: which, where and when, what it did, and why. */
export type SupplierReturnRef = Pick<
  AdministrationSupplierReturnDoc,
  '_id' | 'number' | 'branchId' | 'goodsReceiptId' | 'gaveBack' | 'postedAt'
> & { lines: Pick<AdministrationSupplierReturnLineSub, 'reasonCode'>[] };

/** A return as the integrity report reads it: what it moved. No price. */
export type ReportedSupplierReturn = Pick<
  AdministrationSupplierReturnDoc,
  '_id' | 'number' | 'warehouseId'
> & {
  lines: Pick<AdministrationSupplierReturnLineSub, '_id' | 'itemId' | 'qty' | 'movedStock'>[];
};

/** A return, and whom its goods went back to. */
export type SuppliedReturn = Pick<
  AdministrationSupplierReturnDoc,
  '_id' | 'supplierId' | 'supplier'
>;

class AdministrationSupplierReturnRepository extends BaseRepository<AdministrationSupplierReturnDoc> {
  /** Awaited before every write: `ux_number` is what two postings taking one number would meet. */
  readonly ensureCollection = collectionReady(AdministrationSupplierReturnModel);

  constructor() {
    super(AdministrationSupplierReturnModel, { branchField: 'branchId' }); // its store's branch's document (§7.2)
  }

  /**
   * Every scoped read and write through the shared fail-closed rule (design §7.2), as a receipt's: a
   * department- or section-scoped grant is narrowed to its branch, never widened to the company, and
   * `own` reads nothing. A read without a selector is the system's own and is not narrowed.
   */
  protected override scopeFilter(
    selector: ScopeSelector | undefined,
  ): QueryFilter<AdministrationSupplierReturnDoc> {
    if (selector === undefined) return {};
    // The shared rule answers a plain filter over `branchId`; this collection's field is that name.
    return branchScopeMatch(selector) as QueryFilter<AdministrationSupplierReturnDoc>;
  }

  /** Content moves only while the return is a draft: it rides in the same atomic write as an edit. */
  protected override writeConditions(): QueryFilter<AdministrationSupplierReturnDoc> {
    return { status: { $in: statusesWhere(POSTING_CONTENT_EDITABLE) } };
  }

  /** A write the draft condition excluded: the real reason, before a stale version is reported. */
  protected override assertWritable(current: AdministrationSupplierReturnDoc): void {
    if (!POSTING_CONTENT_EDITABLE[current.status]) throw invalidTransition(current.status);
  }

  /**
   * An act that moves the status (design §5.1.3, C): ONE write whose filter holds the version the act
   * was judged at and the guard set it starts from, so an act that lands first makes it miss. Null when
   * it matched nothing; the caller re-reads to say why.
   */
  async moveStatus(
    id: string,
    read: { version: number; from: AdministrationPostingGuardSet },
    set: Partial<AdministrationSupplierReturnDoc>,
    by: string,
    scope: ScopeSelector,
    session?: ClientSession,
  ): Promise<AdministrationSupplierReturnDoc | null> {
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
      .lean<AdministrationSupplierReturnDoc>()
      .exec();
  }

  /**
   * Whether its order got the quantity back, which only the posting's own transaction learns, after it has
   * written the status. The version was raised with that.
   */
  async storeGaveBack(id: string, gaveBack: boolean, session: ClientSession): Promise<void> {
    await this.model
      .updateOne({ _id: new Types.ObjectId(id) }, { $set: { gaveBack } }, { session })
      .exec();
  }

  /** The highest number the series already gave, deleted rows included, or 0: its counter's floor. */
  async highestNumber(series: DocumentNumberSeries): Promise<number> {
    const rows = await this.model
      .aggregate<{ top?: unknown }>(highestNumberPipeline(series))
      .exec();
    return numberFloorFrom(series, rows);
  }

  /** Whether a draft is written on a store (OD-70 B): a retirement waits for it. */
  async namesWarehouse(warehouseId: string): Promise<boolean> {
    if (!Types.ObjectId.isValid(warehouseId)) return false;
    return this.exists({
      warehouseId: new Types.ObjectId(warehouseId),
      status: { $in: statusesWhere(POSTING_HOLDS_WAREHOUSE) },
    });
  }

  /**
   * What was posted of these receipts, the oldest first, whoever asks and in whatever branch: a receipt
   * says all that went back of it. Served by `ix_receipt`.
   */
  async postedOn(goodsReceiptIds: readonly string[]): Promise<SupplierReturnRef[]> {
    return this.model
      .find(
        this.baseFilter(undefined, {
          goodsReceiptId: { $in: goodsReceiptIds.map((id) => new Types.ObjectId(id)) },
          status: { $in: statusesWhere(POSTING_IS_POSTED) },
        }),
      )
      .select({
        number: 1,
        branchId: 1,
        goodsReceiptId: 1,
        gaveBack: 1,
        postedAt: 1,
        'lines.reasonCode': 1,
      })
      .sort({ postedAt: 1, _id: 1 })
      .lean<SupplierReturnRef[]>()
      .exec();
  }

  /** Whom the goods of these returns went back to, whoever asks and in whatever branch. */
  async suppliersOf(ids: readonly string[]): Promise<SuppliedReturn[]> {
    return this.model
      .find(this.baseFilter(undefined, { _id: { $in: ids.map((id) => new Types.ObjectId(id)) } }))
      .select({ supplierId: 1, supplier: 1 })
      .lean<SuppliedReturn[]>()
      .exec();
  }

  /** The returns that `filter` finds, for the integrity report. */
  async forReport(
    read: ReportRead,
    filter: QueryFilter<AdministrationSupplierReturnDoc>,
  ): Promise<ReportedSupplierReturn[]> {
    return readForReport(this.model, this.baseFilter(undefined, filter), read, [
      'number',
      'warehouseId',
      'lines._id',
      'lines.itemId',
      'lines.qty',
      'lines.movedStock',
    ]);
  }

  /**
   * What went back of each line of these orders, by its id, on every return posted of them whose order got it
   * back. Served by `ix_po`.
   */
  async givenBackOn(
    purchaseOrderIds: readonly string[],
    session: ClientSession | null,
  ): Promise<ReadonlyMap<string, number>> {
    return this.sumOfPosted(
      {
        purchaseOrderId: { $in: purchaseOrderIds.map((id) => new Types.ObjectId(id)) },
        gaveBack: true,
      },
      'poLineId',
      session,
    );
  }

  /** What went back of each line of these receipts, by its id. Served by `ix_receipt`. */
  async returnedOn(
    goodsReceiptIds: readonly string[],
    session: ClientSession | null,
  ): Promise<ReadonlyMap<string, number>> {
    return this.sumOfPosted(
      { goodsReceiptId: { $in: goodsReceiptIds.map((id) => new Types.ObjectId(id)) } },
      'grnLineId',
      session,
    );
  }

  private sumOfPosted(
    filter: QueryFilter<AdministrationSupplierReturnDoc>,
    by: 'poLineId' | 'grnLineId',
    session: ClientSession | null,
  ): Promise<ReadonlyMap<string, number>> {
    return sumOfLines(
      this.model,
      this.baseFilter(undefined, {
        ...filter,
        status: { $in: statusesWhere(POSTING_IS_POSTED) },
      }),
      { by, qty: 'qty' },
      session,
    );
  }

  // ── Its files (P5 plan §4.3) ─────────────────────────────────────────────────

  /** The signed copy filed, replaced, or with null withdrawn. Null when it matched nothing. */
  async linkSignedCopy(
    id: string,
    read: { version: number; from: AdministrationPostingGuardSet },
    signedCopy: AdministrationFileLinkSub | null,
    by: string,
    scope: ScopeSelector,
  ): Promise<AdministrationSupplierReturnDoc | null> {
    return this.moveStatus(id, read, { signedCopy }, by, scope);
  }

  /** Link one file of its evidence, while the list has room for it. Null when it matched nothing. */
  async pushAttachment(
    id: string,
    version: number,
    entry: AdministrationAttachmentSub,
    by: string,
    scope: ScopeSelector,
  ): Promise<AdministrationSupplierReturnDoc | null> {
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
  ): Promise<AdministrationSupplierReturnDoc | null> {
    return this.linkWrite(
      id,
      version,
      { 'attachments.attachmentId': attachmentId },
      { $pull: { attachments: { attachmentId } } },
      by,
      scope,
    );
  }

  /** A link write is held to the draft's version and its status, and it raises the first. */
  private async linkWrite(
    id: string,
    version: number,
    condition: QueryFilter<AdministrationSupplierReturnDoc>,
    change: UpdateQuery<AdministrationSupplierReturnDoc>,
    by: string,
    scope: ScopeSelector,
  ): Promise<AdministrationSupplierReturnDoc | null> {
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

export const administrationSupplierReturnRepository = new AdministrationSupplierReturnRepository();
