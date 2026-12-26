import { Types, type ClientSession, type QueryFilter } from 'mongoose';
import {
  RFQ_CITES_LINES,
  RFQ_CONTENT_EDITABLE,
  RFQ_TAKES_QUOTATIONS,
  type AdministrationRfqGuardSet,
  type AdministrationRfqStatus,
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
import { statusesWhere } from '../../shared/lifecycle';
import { type AdministrationFileLinkSub } from '../../shared/file-link';
import { AdministrationRfqModel, type AdministrationRfqDoc } from './rfq.model';
import { invalidTransition } from './rfq-rules';

/** What a citation is read from: the RFQ's number and status, its sources, and what it awarded. */
export type RfqCitationRow = Pick<
  AdministrationRfqDoc,
  '_id' | 'number' | 'status' | 'lines' | 'awards'
>;

/** The rows one page of the daily sweep reads (P3 plan §11): a shorter page ends its run. */
export const ISSUED_RFQ_PAGE = 100;

class AdministrationRfqRepository extends BaseRepository<AdministrationRfqDoc> {
  /** Awaited before every write: `ux_number` is what two issues taking one number would meet. */
  readonly ensureCollection = collectionReady(AdministrationRfqModel);

  constructor() {
    super(AdministrationRfqModel, { branchField: 'branchId' }); // the buyer's branch's document (§7.2)
  }

  /**
   * Every scoped read and write through the shared fail-closed rule (design §7.2), as the
   * warehouses': the base repository would WIDEN a department- or section-scoped grant to the whole
   * company over a collection with no department. This narrows the first to its branch and reads
   * `own` as nothing. A read without a selector is the system's own and is not narrowed.
   */
  protected override scopeFilter(
    selector: ScopeSelector | undefined,
  ): QueryFilter<AdministrationRfqDoc> {
    if (selector === undefined) return {};
    // The shared rule answers a plain filter over `branchId`; this collection's field is that name.
    return branchScopeMatch(selector) as QueryFilter<AdministrationRfqDoc>;
  }

  /**
   * Content moves only while the RFQ is a draft (design §5.1.4): riding inside the same atomic write
   * as every edit and the issue itself, so an issue that lands a moment earlier is never overtaken.
   */
  protected override writeConditions(): QueryFilter<AdministrationRfqDoc> {
    return { status: { $in: statusesWhere(RFQ_CONTENT_EDITABLE) } };
  }

  /** A write the draft condition excluded: the real reason, before a stale version is reported. */
  protected override assertWritable(current: AdministrationRfqDoc): void {
    if (!RFQ_CONTENT_EDITABLE[current.status]) throw invalidTransition(current.status);
  }

  /**
   * An act that moves the status — the close of bidding, the award, a cancel (design §5.1.3, C):
   * ONE write whose filter holds the version the act was judged at and the guard set it starts from,
   * so an act that lands first makes it miss. The status it sets is the service's. Null when it
   * matched nothing; the caller re-reads to say why. In `session` when the move settles the
   * quotations too.
   */
  async moveStatus(
    id: string,
    read: { version: number; from: AdministrationRfqGuardSet },
    set: Partial<AdministrationRfqDoc>,
    by: string,
    scope: ScopeSelector,
    session?: ClientSession,
  ): Promise<AdministrationRfqDoc | null> {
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
      .lean<AdministrationRfqDoc>()
      .exec();
  }

  /**
   * The signed award sheet's link, set or cleared (P3 plan §4.2, C): the same one conditional write,
   * which moves no status and raises the version, so whoever has the RFQ open reads it again.
   */
  async linkSignedCopy(
    id: string,
    read: { version: number; from: AdministrationRfqGuardSet },
    awardSignedCopy: AdministrationFileLinkSub | null,
    by: string,
    scope: ScopeSelector,
  ): Promise<AdministrationRfqDoc | null> {
    return this.moveStatus(id, read, { awardSignedCopy }, by, scope);
  }

  /**
   * The first write of every quotation's act, the plan's touch-write (P3 plan §4.2): the RFQ's
   * version raised and nothing else, while the RFQ is in one of `from`. It is what makes a
   * quotation's act and its RFQ's meet on one row: no quotation lands on an RFQ that has moved on,
   * and a close or a cancel judged before the quotation came in misses its version. The version is
   * raised and never asked, so two officers may record two suppliers' offers at once. False when it
   * matched nothing. An undefined `scope` is the system's own: the submission of an order, which
   * cites the RFQ already (P4 plan §7.8).
   */
  async touch(
    id: string,
    from: readonly AdministrationRfqStatus[],
    scope: ScopeSelector | undefined,
    session: ClientSession,
  ): Promise<boolean> {
    const { matchedCount } = await this.model
      .updateOne(
        this.baseFilter(scope, { _id: new Types.ObjectId(id), status: { $in: [...from] } }),
        { $inc: { __v: 1 } },
        { session },
      )
      .exec();
    return matchedCount === 1;
  }

  /**
   * The sequence of the series' highest number already taken, deleted rows included — a number is
   * never reused — and 0 before the first: the yearly counter's floor (P3 plan §6.5).
   */
  async highestNumber(series: DocumentNumberSeries): Promise<number> {
    const rows = await this.model
      .aggregate<{ top?: unknown }>(highestNumberPipeline(series))
      .exec();
    return numberFloorFrom(series, rows);
  }

  /**
   * Every RFQ citing one of these purchase requests, in any status, oldest first and unscoped: the
   * queue and the purchase request's cancel ask for the company, not for a reader (P3 plan §7.8).
   * Served by `ix_pr`.
   */
  async citing(purchaseRequestIds: readonly string[]): Promise<RfqCitationRow[]> {
    return this.model
      .find(
        this.baseFilter(undefined, {
          'lines.sources.purchaseRequestId': {
            $in: purchaseRequestIds.map((id) => new Types.ObjectId(id)),
          },
        }),
      )
      .select({ number: 1, status: 1, lines: 1, awards: 1 })
      .sort({ _id: 1 })
      .lean<RfqCitationRow[]>()
      .exec();
  }

  /**
   * One page of the issued RFQs, those whose bidding is open, after `lastId` in `_id` order and
   * unscoped: the daily sweep acts for nobody (P3 plan §11). An `_id` cursor neither skips nor
   * repeats an RFQ when an act moves another out of the set between two pages; an offset would skip.
   */
  async issuedAfter(lastId: Types.ObjectId | null): Promise<AdministrationRfqDoc[]> {
    return this.model
      .find(
        this.baseFilter(undefined, {
          status: { $in: statusesWhere(RFQ_TAKES_QUOTATIONS) },
          ...(lastId === null ? {} : { _id: { $gt: lastId } }),
        }),
      )
      .sort({ _id: 1 })
      .limit(ISSUED_RFQ_PAGE)
      .lean<AdministrationRfqDoc[]>()
      .exec();
  }

  /**
   * Whether a line of an RFQ that still cites its sources names the item: every RFQ but a cancelled
   * one. Scans `lines.itemId` with no index: its only caller is an item edit that changes the unit.
   */
  async namesItem(itemId: string): Promise<boolean> {
    if (!Types.ObjectId.isValid(itemId)) return false;
    return this.exists({
      'lines.itemId': new Types.ObjectId(itemId),
      status: { $in: statusesWhere(RFQ_CITES_LINES) },
    });
  }
}

export const administrationRfqRepository = new AdministrationRfqRepository();
