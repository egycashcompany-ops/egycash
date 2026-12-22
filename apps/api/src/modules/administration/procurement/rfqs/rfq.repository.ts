import { Types, type QueryFilter } from 'mongoose';
import { RFQ_CITES_LINES, RFQ_CONTENT_EDITABLE } from '@ecms/contracts';
import { BaseRepository } from '../../../../shared/base/base.repository';
import { branchScopeMatch } from '../../../../shared/base/branch-scope';
import { type ScopeSelector } from '../../../../shared/types';
import { collectionReady } from '../../shared/collection-ready';
import { statusesWhere } from '../../shared/lifecycle';
import { AdministrationRfqModel, type AdministrationRfqDoc } from './rfq.model';
import { invalidTransition } from './rfq-rules';

/** What a citation is read from: the RFQ's number and status, its sources, and what it awarded. */
export type RfqCitationRow = Pick<
  AdministrationRfqDoc,
  '_id' | 'number' | 'status' | 'lines' | 'awards'
>;

class AdministrationRfqRepository extends BaseRepository<AdministrationRfqDoc> {
  /** Awaited before every write: `ux_number` is what two issues taking one number meet (P3.3). */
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
   * as every edit and a draft's cancel, so an issue that lands a moment earlier is never overtaken.
   */
  protected override writeConditions(): QueryFilter<AdministrationRfqDoc> {
    return { status: { $in: statusesWhere(RFQ_CONTENT_EDITABLE) } };
  }

  /** A write the draft condition excluded: the real reason, before a stale version is reported. */
  protected override assertWritable(current: AdministrationRfqDoc): void {
    if (!RFQ_CONTENT_EDITABLE[current.status]) throw invalidTransition(current.status);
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
