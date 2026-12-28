import { Types, type ClientSession, type QueryFilter, type UpdateQuery } from 'mongoose';
import {
  POSTING_CONTENT_EDITABLE,
  POSTING_HOLDS_WAREHOUSE,
  POSTING_IS_POSTED,
  POSTING_STANDS,
  type AdministrationPostingGuardSet,
} from '@ecms/contracts';
import { BaseRepository } from '../../../../shared/base/base.repository';
import { branchScopeMatch } from '../../../../shared/base/branch-scope';
import { type ScopeSelector } from '../../../../shared/types';
import { type ClosableCursor } from '../../../../shared/utils/stream-rows';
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
import { counterMoves, everyLineHasRoom, type LineMove } from '../../shared/line-moves';
import { LAST_ATTACHMENT_SLOT, writeLink } from '../../shared/link-write';
import { readForReport, sumOfLines, type ReportRead } from '../../shared/report-read';
import { WHOLE_READ } from '../../shared/whole-read';
import { invalidTransition } from './goods-receipt-rules';
import {
  AdministrationGoodsReceiptModel,
  type AdministrationGoodsReceiptDoc,
  type AdministrationGoodsReceiptLineSub,
} from './goods-receipt.model';

/** A receipt, and whom its goods came from. */
export type SuppliedGoodsReceipt = Pick<
  AdministrationGoodsReceiptDoc,
  '_id' | 'supplierId' | 'supplier'
>;

/** A receipt as the integrity report reads it: what it moved, and what went back of it. No price. */
export type ReportedGoodsReceipt = Pick<
  AdministrationGoodsReceiptDoc,
  '_id' | 'number' | 'warehouseId'
> & {
  lines: Pick<
    AdministrationGoodsReceiptLineSub,
    '_id' | 'itemId' | 'acceptedQty' | 'returnedQty' | 'movedStock'
  >[];
};

/** A receipt as another one's record names it, and as its order asks after it: which, where, and by whom. */
export type GoodsReceiptRef = Pick<
  AdministrationGoodsReceiptDoc,
  | '_id'
  | 'number'
  | 'status'
  | 'branchId'
  | 'warehouseId'
  | 'warehouse'
  | 'purchaseOrderId'
  | 'postedAt'
  | 'createdAt'
  | 'createdBy'
>;

class AdministrationGoodsReceiptRepository extends BaseRepository<AdministrationGoodsReceiptDoc> {
  /** Awaited before every write: `ux_number` is what two postings taking one number would meet. */
  readonly ensureCollection = collectionReady(AdministrationGoodsReceiptModel);

  constructor() {
    super(AdministrationGoodsReceiptModel, { branchField: 'branchId' }); // its store's branch's document (§7.2)
  }

  /**
   * Every scoped read and write through the shared fail-closed rule (design §7.2), as an adjustment's: a
   * department- or section-scoped grant is narrowed to its branch, never widened to the company, and
   * `own` reads nothing. A read without a selector is the system's own and is not narrowed.
   */
  protected override scopeFilter(
    selector: ScopeSelector | undefined,
  ): QueryFilter<AdministrationGoodsReceiptDoc> {
    if (selector === undefined) return {};
    // The shared rule answers a plain filter over `branchId`; this collection's field is that name.
    return branchScopeMatch(selector) as QueryFilter<AdministrationGoodsReceiptDoc>;
  }

  /** Content moves only while the receipt is a draft: it rides in the same atomic write as an edit. */
  protected override writeConditions(): QueryFilter<AdministrationGoodsReceiptDoc> {
    return { status: { $in: statusesWhere(POSTING_CONTENT_EDITABLE) } };
  }

  /** A write the draft condition excluded: the real reason, before a stale version is reported. */
  protected override assertWritable(current: AdministrationGoodsReceiptDoc): void {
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
    set: Partial<AdministrationGoodsReceiptDoc>,
    by: string,
    scope: ScopeSelector,
    session?: ClientSession,
  ): Promise<AdministrationGoodsReceiptDoc | null> {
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
      .lean<AdministrationGoodsReceiptDoc>()
      .exec();
  }

  /**
   * Whether each line wrote a movement, `posted` naming those that did by their ids, which only the
   * posting's own transaction learns, after it has written the status. The version was raised with that.
   */
  async storeMovedStock(
    id: string,
    posted: ReadonlySet<string>,
    session: ClientSession,
  ): Promise<void> {
    const ids = [...posted].map((lineId) => new Types.ObjectId(lineId));
    await this.model
      .updateOne(
        { _id: new Types.ObjectId(id) },
        { $set: { 'lines.$[moved].movedStock': true, 'lines.$[still].movedStock': false } },
        { arrayFilters: [{ 'moved._id': { $in: ids } }, { 'still._id': { $nin: ids } }], session },
      )
      .exec();
  }

  /**
   * One more print of record (P5 plan §8.1): one `$inc`, on a posted receipt, which answers with the number
   * it is, so two prints at once are never both the original. The version stays, since a print changes
   * nothing another act is judged on. Null when it matched nothing.
   */
  async recordPrint(
    id: string,
    at: Date,
    scope: ScopeSelector,
  ): Promise<AdministrationGoodsReceiptDoc | null> {
    return this.model
      .findOneAndUpdate(
        this.baseFilter(scope, {
          _id: new Types.ObjectId(id),
          status: { $in: statusesWhere(POSTING_IS_POSTED) },
        }),
        { $inc: { printCount: 1 }, $set: { lastPrintedAt: at } },
        { returnDocument: 'after' },
      )
      .lean<AdministrationGoodsReceiptDoc>()
      .exec();
  }

  // ── What supplier returns take back (P5 plan §7.9), for `goods-receipt-returning.ts` alone ──

  /** The receipt as a return's own transaction reads it, unscoped: the return was reached by its own. */
  async inTransaction(
    id: string,
    session: ClientSession,
  ): Promise<AdministrationGoodsReceiptDoc | null> {
    return this.model
      .findOne(this.baseFilter(undefined, { _id: new Types.ObjectId(id) }))
      .session(session)
      .lean<AdministrationGoodsReceiptDoc>()
      .exec();
  }

  /**
   * The lines' `returnedQty` raised, and the version once, while the receipt is posted and each line has
   * that much left of what it accepted. The one write of `returnedQty` after its draft's zero. Null when
   * it matched nothing.
   */
  async moveReturned(
    id: string,
    moves: readonly LineMove[],
    by: string,
    session: ClientSession,
  ): Promise<AdministrationGoodsReceiptDoc | null> {
    const { inc, arrayFilters } = counterMoves('returnedQty', moves);
    return this.model
      .findOneAndUpdate(
        this.baseFilter(undefined, {
          _id: new Types.ObjectId(id),
          status: { $in: statusesWhere(POSTING_IS_POSTED) },
          ...everyLineHasRoom(moves, 'returnedQty', null, 'acceptedQty'),
        }),
        { $set: { updatedBy: new Types.ObjectId(by) }, $inc: { ...inc, __v: 1 } },
        { returnDocument: 'after', arrayFilters, session },
      )
      .lean<AdministrationGoodsReceiptDoc>()
      .exec();
  }

  /** The highest number the series already gave, deleted rows included, or 0: its counter's floor. */
  async highestNumber(series: DocumentNumberSeries): Promise<number> {
    const rows = await this.model
      .aggregate<{ top?: unknown }>(highestNumberPipeline(series))
      .exec();
    return numberFloorFrom(series, rows);
  }

  /** Every receipt `filter` finds within `scope`, for the register's file, in the register's order. */
  toExport(
    filter: Record<string, unknown>,
    scope: ScopeSelector,
  ): ClosableCursor<AdministrationGoodsReceiptDoc> {
    return this.model
      .find(this.baseFilter(scope, filter))
      .sort({ createdAt: -1, _id: -1 })
      .setOptions(WHOLE_READ)
      .lean<AdministrationGoodsReceiptDoc[]>()
      .cursor() as ClosableCursor<AdministrationGoodsReceiptDoc>;
  }

  /** Whether a draft is written on a store (OD-70 B): a retirement waits for it. */
  async namesWarehouse(warehouseId: string): Promise<boolean> {
    if (!Types.ObjectId.isValid(warehouseId)) return false;
    return this.exists({
      warehouseId: new Types.ObjectId(warehouseId),
      status: { $in: statusesWhere(POSTING_HOLDS_WAREHOUSE) },
    });
  }

  // ── What others ask of the receipts, whoever asks and in whatever branch ─────

  /**
   * What stands on an order, a draft or posted, the oldest first: asked by the acts that end it, on their
   * own session (P5 plan §7.10), and by whoever reads the order (§4.1). Served by `ix_po`.
   */
  async standingOn(purchaseOrderId: string, session?: ClientSession): Promise<GoodsReceiptRef[]> {
    return this.refsWhere(
      {
        purchaseOrderId: new Types.ObjectId(purchaseOrderId),
        status: { $in: statusesWhere(POSTING_STANDS) },
      },
      session,
    );
  }

  /** The drafts of these orders, at every store, the oldest first. Served by `ix_po`. */
  async draftsAt(purchaseOrderIds: readonly string[]): Promise<GoodsReceiptRef[]> {
    return this.refsWhere({
      purchaseOrderId: { $in: purchaseOrderIds.map((id) => new Types.ObjectId(id)) },
      status: { $in: statusesWhere(POSTING_CONTENT_EDITABLE) },
    });
  }

  /**
   * Whatever else stands under one note's number of one supplier, the oldest first: the same paper may
   * have been entered twice (OD-58). The number is compared as it was typed. `ix_supplier_posted` finds
   * the supplier's.
   */
  async withNote(
    supplierId: Types.ObjectId,
    deliveryNoteNo: string,
    exceptId: Types.ObjectId,
  ): Promise<GoodsReceiptRef[]> {
    return this.refsWhere({
      supplierId,
      deliveryNoteNo,
      _id: { $ne: exceptId },
      status: { $in: statusesWhere(POSTING_STANDS) },
    });
  }

  /** Whom the goods of these receipts came from. */
  async suppliersOf(ids: readonly string[]): Promise<SuppliedGoodsReceipt[]> {
    return this.model
      .find(this.baseFilter(undefined, { _id: { $in: ids.map((id) => new Types.ObjectId(id)) } }))
      .select({ supplierId: 1, supplier: 1 })
      .lean<SuppliedGoodsReceipt[]>()
      .exec();
  }

  /** The receipts that `filter` finds, for the integrity report. */
  async forReport(
    read: ReportRead,
    filter: QueryFilter<AdministrationGoodsReceiptDoc> = {},
  ): Promise<ReportedGoodsReceipt[]> {
    return readForReport(this.model, this.baseFilter(undefined, filter), read, [
      'number',
      'warehouseId',
      'lines._id',
      'lines.itemId',
      'lines.acceptedQty',
      'lines.returnedQty',
      'lines.movedStock',
    ]);
  }

  /** What was accepted of each line of these orders, by its id, on every receipt posted of them (`ix_po`). */
  async acceptedOn(
    purchaseOrderIds: readonly string[],
    session: ClientSession | null,
  ): Promise<ReadonlyMap<string, number>> {
    return sumOfLines(
      this.model,
      this.baseFilter(undefined, {
        purchaseOrderId: { $in: purchaseOrderIds.map((id) => new Types.ObjectId(id)) },
        status: { $in: statusesWhere(POSTING_IS_POSTED) },
      }),
      { by: 'poLineId', qty: 'acceptedQty' },
      session,
    );
  }

  private async refsWhere(
    filter: QueryFilter<AdministrationGoodsReceiptDoc>,
    session?: ClientSession,
  ): Promise<GoodsReceiptRef[]> {
    return this.model
      .find(this.baseFilter(undefined, filter))
      .session(session ?? null)
      .select({
        number: 1,
        status: 1,
        branchId: 1,
        warehouseId: 1,
        warehouse: 1,
        purchaseOrderId: 1,
        postedAt: 1,
        createdAt: 1,
        createdBy: 1,
      })
      .sort({ createdAt: 1, _id: 1 })
      .lean<GoodsReceiptRef[]>()
      .exec();
  }

  // ── Its files (P5 plan §4.3) ─────────────────────────────────────────────────

  /** The signed copy filed, replaced, or with null withdrawn. Null when it matched nothing. */
  async linkSignedCopy(
    id: string,
    read: { version: number; from: AdministrationPostingGuardSet },
    signedCopy: AdministrationFileLinkSub | null,
    by: string,
    scope: ScopeSelector,
  ): Promise<AdministrationGoodsReceiptDoc | null> {
    return this.moveStatus(id, read, { signedCopy }, by, scope);
  }

  /** Link one file that came with the goods, while the list has room for it. Null when it matched nothing. */
  async pushAttachment(
    id: string,
    version: number,
    entry: AdministrationAttachmentSub,
    by: string,
    scope: ScopeSelector,
  ): Promise<AdministrationGoodsReceiptDoc | null> {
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
  ): Promise<AdministrationGoodsReceiptDoc | null> {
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
    condition: QueryFilter<AdministrationGoodsReceiptDoc>,
    change: UpdateQuery<AdministrationGoodsReceiptDoc>,
    by: string,
    scope: ScopeSelector,
  ): Promise<AdministrationGoodsReceiptDoc | null> {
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

export const administrationGoodsReceiptRepository = new AdministrationGoodsReceiptRepository();
