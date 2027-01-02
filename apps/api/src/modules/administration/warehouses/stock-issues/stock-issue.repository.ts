import { Types, type ClientSession, type QueryFilter } from 'mongoose';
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
import { collectionReady } from '../../shared/collection-ready';
import {
  highestNumberPipeline,
  numberFloorFrom,
  type DocumentNumberSeries,
} from '../../shared/document-number';
import { type AdministrationFileLinkSub } from '../../shared/file-link';
import { statusesWhere } from '../../shared/lifecycle';
import { counterMoves, everyLineHasRoom, type LineMove } from '../../shared/line-moves';
import { readForReport, sumOfLines, type ReportRead } from '../../shared/report-read';
import type { DocumentDepartment } from '../stock/index';
import { invalidTransition } from './stock-issue-rules';
import {
  AdministrationStockIssueModel,
  type AdministrationStockIssueDoc,
  type AdministrationStockIssueLineSub,
} from './stock-issue.model';

/**
 * An issue as its request asks after it: which, whose and when, for whom, and what of each line went out and
 * came back.
 */
export type StockIssueRef = Pick<
  AdministrationStockIssueDoc,
  | '_id'
  | 'number'
  | 'status'
  | 'branchId'
  | 'recipientName'
  | 'postedAt'
  | 'createdBy'
  | 'createdAt'
> & { lines: Pick<AdministrationStockIssueLineSub, 'mrLineId' | 'qty' | 'returnedQty'>[] };

/** An issue as the integrity report reads it: its store, what of each line, and what came back of that. */
export type ReportedStockIssue = Pick<
  AdministrationStockIssueDoc,
  '_id' | 'number' | 'warehouseId'
> & { lines: Pick<AdministrationStockIssueLineSub, '_id' | 'itemId' | 'qty' | 'returnedQty'>[] };

class AdministrationStockIssueRepository extends BaseRepository<AdministrationStockIssueDoc> {
  /** Awaited before every write: `ux_number` is what two postings taking one number would meet. */
  readonly ensureCollection = collectionReady(AdministrationStockIssueModel);

  constructor() {
    super(AdministrationStockIssueModel, { branchField: 'branchId' }); // its store's branch's document (§9.3)
  }

  /**
   * Every scoped read and write through the shared fail-closed rule (design §7.2), as a receipt's: a
   * department- or section-scoped grant is narrowed to its branch, never widened to the company, and
   * `own` reads nothing. A read without a selector is the system's own and is not narrowed.
   */
  protected override scopeFilter(
    selector: ScopeSelector | undefined,
  ): QueryFilter<AdministrationStockIssueDoc> {
    if (selector === undefined) return {};
    // The shared rule answers a plain filter over `branchId`; this collection's field is that name.
    return branchScopeMatch(selector) as QueryFilter<AdministrationStockIssueDoc>;
  }

  /** Content moves only while the issue is a draft: it rides in the same atomic write as an edit. */
  protected override writeConditions(): QueryFilter<AdministrationStockIssueDoc> {
    return { status: { $in: statusesWhere(POSTING_CONTENT_EDITABLE) } };
  }

  /** A write the draft condition excluded: the real reason, before a stale version is reported. */
  protected override assertWritable(current: AdministrationStockIssueDoc): void {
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
    set: Partial<AdministrationStockIssueDoc>,
    by: string,
    scope: ScopeSelector,
    session?: ClientSession,
  ): Promise<AdministrationStockIssueDoc | null> {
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
      .lean<AdministrationStockIssueDoc>()
      .exec();
  }

  /**
   * One more print of record (P6 plan §8): one `$inc`, on a posted issue, which answers with the number it
   * is, so two prints at once are never both the original. The version stays, since a print changes nothing
   * another act is judged on. Null when it matched nothing.
   */
  async recordPrint(
    id: string,
    at: Date,
    scope: ScopeSelector,
  ): Promise<AdministrationStockIssueDoc | null> {
    return this.model
      .findOneAndUpdate(
        this.baseFilter(scope, {
          _id: new Types.ObjectId(id),
          status: { $in: statusesWhere(POSTING_IS_POSTED) },
        }),
        { $inc: { printCount: 1 }, $set: { lastPrintedAt: at } },
        { returnDocument: 'after' },
      )
      .lean<AdministrationStockIssueDoc>()
      .exec();
  }

  /** The signed copy filed, replaced, or with null withdrawn. Null when it matched nothing. */
  async linkSignedCopy(
    id: string,
    read: { version: number; from: AdministrationPostingGuardSet },
    signedCopy: AdministrationFileLinkSub | null,
    by: string,
    scope: ScopeSelector,
  ): Promise<AdministrationStockIssueDoc | null> {
    return this.moveStatus(id, read, { signedCopy }, by, scope);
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

  // ── What stock returns bring back (P6 plan §7.7), for `stock-issue-returning.ts` alone ──

  /** The issue as a return's own transaction reads it, unscoped: the return was reached by its own. */
  async inTransaction(
    id: string,
    session: ClientSession,
  ): Promise<AdministrationStockIssueDoc | null> {
    return this.model
      .findOne(this.baseFilter(undefined, { _id: new Types.ObjectId(id) }))
      .session(session)
      .lean<AdministrationStockIssueDoc>()
      .exec();
  }

  /**
   * What a posted return brings back of the issue's lines: each one's `returnedQty` up by its
   * own, and no line past what it gave out. The version goes up, so an act judged before it meets a stale
   * one. Null when it matched nothing.
   */
  async moveReturned(
    id: string,
    moves: readonly LineMove[],
    by: string,
    session: ClientSession,
  ): Promise<AdministrationStockIssueDoc | null> {
    const { inc, arrayFilters } = counterMoves('returnedQty', moves);
    return this.model
      .findOneAndUpdate(
        this.baseFilter(undefined, {
          _id: new Types.ObjectId(id),
          status: { $in: statusesWhere(POSTING_IS_POSTED) },
          ...everyLineHasRoom(moves, 'returnedQty', null),
        }),
        { $set: { updatedBy: new Types.ObjectId(by) }, $inc: { ...inc, __v: 1 } },
        { returnDocument: 'after', arrayFilters, session },
      )
      .lean<AdministrationStockIssueDoc>()
      .exec();
  }

  /** The departments that asked for the goods of these issues. */
  async departmentsOf(ids: readonly string[]): Promise<DocumentDepartment[]> {
    return this.model
      .find(this.baseFilter(undefined, { _id: { $in: ids.map((id) => new Types.ObjectId(id)) } }))
      .select({ department: 1 })
      .lean<DocumentDepartment[]>()
      .exec();
  }

  /** The issues that the report asks for, with what each moved and what came back of it (P6 plan §7.11). */
  async forReport(
    read: ReportRead,
    filter: QueryFilter<AdministrationStockIssueDoc> = {},
  ): Promise<ReportedStockIssue[]> {
    return readForReport(this.model, this.baseFilter(undefined, filter), read, [
      'number',
      'warehouseId',
      'lines._id',
      'lines.itemId',
      'lines.qty',
      'lines.returnedQty',
    ]);
  }

  // ── What its request asks, whoever asks. Served by `ix_mr` ──

  /** What was issued of each line of these requests, by its id, on every issue posted of them. */
  async issuedOn(
    materialRequestIds: readonly string[],
    session: ClientSession | null,
  ): Promise<ReadonlyMap<string, number>> {
    return sumOfLines(
      this.model,
      this.baseFilter(undefined, {
        materialRequestId: { $in: materialRequestIds.map((id) => new Types.ObjectId(id)) },
        status: { $in: statusesWhere(POSTING_IS_POSTED) },
      }),
      { by: 'mrLineId', qty: 'qty' },
      session,
    );
  }

  /** What stands on a request, a draft or posted, the oldest first: its page lists them (P6 plan §4.1). */
  async standingOn(materialRequestId: string): Promise<StockIssueRef[]> {
    return this.refsOn(materialRequestId, POSTING_STANDS);
  }

  /**
   * The drafts of a request, the oldest first: told beside a draft of it, and asked by the acts that end it,
   * on their own session (P6 plan §7.5).
   */
  async draftsOn(materialRequestId: string, session?: ClientSession): Promise<StockIssueRef[]> {
    return this.refsOn(materialRequestId, POSTING_CONTENT_EDITABLE, session);
  }

  private async refsOn(
    materialRequestId: string,
    among: AdministrationPostingGuardSet,
    session?: ClientSession,
  ): Promise<StockIssueRef[]> {
    return this.model
      .find(
        this.baseFilter(undefined, {
          materialRequestId: new Types.ObjectId(materialRequestId),
          status: { $in: statusesWhere(among) },
        }),
      )
      .select({
        number: 1,
        status: 1,
        branchId: 1,
        recipientName: 1,
        postedAt: 1,
        createdBy: 1,
        createdAt: 1,
        'lines.mrLineId': 1,
        'lines.qty': 1,
        'lines.returnedQty': 1,
      })
      .sort({ createdAt: 1, _id: 1 })
      .session(session ?? null)
      .lean<StockIssueRef[]>()
      .exec();
  }
}

export const administrationStockIssueRepository = new AdministrationStockIssueRepository();
