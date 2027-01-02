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
import type { DocumentDepartment } from '../stock/index';
import { invalidTransition } from './stock-return-rules';
import {
  AdministrationStockReturnModel,
  type AdministrationStockReturnDoc,
  type AdministrationStockReturnLineSub,
} from './stock-return.model';

/** A posted return as its issue asks after it: which, where and when, and in what condition the goods came. */
export type StockReturnRef = Pick<
  AdministrationStockReturnDoc,
  '_id' | 'number' | 'branchId' | 'postedAt'
> & { lines: Pick<AdministrationStockReturnLineSub, 'condition'>[] };

/** A return as the integrity report reads it: its store, and what of each line. */
export type ReportedStockReturn = Pick<
  AdministrationStockReturnDoc,
  '_id' | 'number' | 'warehouseId'
> & { lines: Pick<AdministrationStockReturnLineSub, '_id' | 'itemId' | 'qty'>[] };

class AdministrationStockReturnRepository extends BaseRepository<AdministrationStockReturnDoc> {
  /** Awaited before every write: `ux_number` is what two postings taking one number would meet. */
  readonly ensureCollection = collectionReady(AdministrationStockReturnModel);

  constructor() {
    super(AdministrationStockReturnModel, { branchField: 'branchId' }); // its store's branch's document (§9.3)
  }

  /**
   * Every scoped read and write through the shared fail-closed rule (design §7.2), as an issue's: a
   * department- or section-scoped grant is narrowed to its branch, never widened to the company, and
   * `own` reads nothing. A read without a selector is the system's own and is not narrowed.
   */
  protected override scopeFilter(
    selector: ScopeSelector | undefined,
  ): QueryFilter<AdministrationStockReturnDoc> {
    if (selector === undefined) return {};
    // The shared rule answers a plain filter over `branchId`; this collection's field is that name.
    return branchScopeMatch(selector) as QueryFilter<AdministrationStockReturnDoc>;
  }

  /** Content moves only while the return is a draft: it rides in the same atomic write as an edit. */
  protected override writeConditions(): QueryFilter<AdministrationStockReturnDoc> {
    return { status: { $in: statusesWhere(POSTING_CONTENT_EDITABLE) } };
  }

  /** A write the draft condition excluded: the real reason, before a stale version is reported. */
  protected override assertWritable(current: AdministrationStockReturnDoc): void {
    if (!POSTING_CONTENT_EDITABLE[current.status]) throw invalidTransition(current.status);
  }

  /**
   * An act that moves the status (design §5.1.3, C): ONE write whose filter holds the version the act
   * was judged at and the guard set it starts from, so an act that lands first makes it miss. Null when
   * it matched nothing; the caller re-reads to say why. A posting hands its transaction's session.
   */
  async moveStatus(
    id: string,
    read: { version: number; from: AdministrationPostingGuardSet },
    set: Partial<AdministrationStockReturnDoc>,
    by: string,
    scope: ScopeSelector,
    session?: ClientSession,
  ): Promise<AdministrationStockReturnDoc | null> {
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
      .lean<AdministrationStockReturnDoc>()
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

  /** What was posted of an issue, the oldest first, whoever asks. Served by `ix_issue`. */
  async postedOn(stockIssueId: string): Promise<StockReturnRef[]> {
    return this.model
      .find(
        this.baseFilter(undefined, {
          stockIssueId: new Types.ObjectId(stockIssueId),
          status: { $in: statusesWhere(POSTING_IS_POSTED) },
        }),
      )
      .select({ number: 1, branchId: 1, postedAt: 1, 'lines.condition': 1 })
      .sort({ postedAt: 1, _id: 1 })
      .lean<StockReturnRef[]>()
      .exec();
  }

  /** What came back of each line of these issues, by its id, on every return posted of them (`ix_issue`). */
  async returnedOn(
    stockIssueIds: readonly string[],
    session: ClientSession | null,
  ): Promise<ReadonlyMap<string, number>> {
    return sumOfLines(
      this.model,
      this.baseFilter(undefined, {
        stockIssueId: { $in: stockIssueIds.map((id) => new Types.ObjectId(id)) },
        status: { $in: statusesWhere(POSTING_IS_POSTED) },
      }),
      { by: 'issueLineId', qty: 'qty' },
      session,
    );
  }

  /** The departments that had asked for the goods of these returns. */
  async departmentsOf(ids: readonly string[]): Promise<DocumentDepartment[]> {
    return this.model
      .find(this.baseFilter(undefined, { _id: { $in: ids.map((id) => new Types.ObjectId(id)) } }))
      .select({ department: 1 })
      .lean<DocumentDepartment[]>()
      .exec();
  }

  /** The returns that the report asks for, each with what it should have moved (P6 plan §7.11). */
  async forReport(
    read: ReportRead,
    filter: QueryFilter<AdministrationStockReturnDoc>,
  ): Promise<ReportedStockReturn[]> {
    return readForReport(this.model, this.baseFilter(undefined, filter), read, [
      'number',
      'warehouseId',
      'lines._id',
      'lines.itemId',
      'lines.qty',
    ]);
  }

  // ── Its files (P6 plan §4.3) ─────────────────────────────────────────────────

  /** The signed copy filed, replaced, or with null withdrawn. Null when it matched nothing. */
  async linkSignedCopy(
    id: string,
    read: { version: number; from: AdministrationPostingGuardSet },
    signedCopy: AdministrationFileLinkSub | null,
    by: string,
    scope: ScopeSelector,
  ): Promise<AdministrationStockReturnDoc | null> {
    return this.moveStatus(id, read, { signedCopy }, by, scope);
  }

  /** Link one file of its evidence, while the list has room for it. Null when it matched nothing. */
  async pushAttachment(
    id: string,
    version: number,
    entry: AdministrationAttachmentSub,
    by: string,
    scope: ScopeSelector,
  ): Promise<AdministrationStockReturnDoc | null> {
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
  ): Promise<AdministrationStockReturnDoc | null> {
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
    condition: QueryFilter<AdministrationStockReturnDoc>,
    change: UpdateQuery<AdministrationStockReturnDoc>,
    by: string,
    scope: ScopeSelector,
  ): Promise<AdministrationStockReturnDoc | null> {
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

export const administrationStockReturnRepository = new AdministrationStockReturnRepository();
