// The writes of a document on an approval chain (design §5.1.3, A): a decision's append and a return's
// archive. They live in `platform/approval-hosts`, where Marketing's contracts use them too.
//
// Here are the reads of the documents' daily tasks (P2 plan §11.2), since a second document has one (P4.8).
import { type QueryFilter, type Types } from 'mongoose';
import {
  ApprovalHostRepository as ChainHostRepository,
  type ApprovalHostDoc,
} from '../../../platform/approval-hosts';

export { type ApprovalHostDoc, type ChainRead } from '../../../platform/approval-hosts';

/** The daily sweeps' page (P2 plan §11.2): a page shorter than this one is its last. */
export const PENDING_APPROVAL_PAGE = 100;

export abstract class ApprovalHostRepository<
  T extends ApprovalHostDoc,
> extends ChainHostRepository<T> {
  /** One page of the documents waiting on their chains, for their daily reminder. */
  async pendingApprovalAfter(lastId: Types.ObjectId | null): Promise<T[]> {
    return this.pageAfter(
      { status: { $in: [...this.awaitingDecision] } } as unknown as QueryFilter<T>,
      lastId,
    );
  }

  /**
   * One page of the documents `filter` finds, after `lastId` in `_id` order, unscoped — a daily sweep acts
   * for nobody (P2 plan §11.2). An `_id` cursor neither skips nor repeats a document when an act moves
   * another out of the set between two pages; an offset would skip.
   */
  protected async pageAfter(filter: QueryFilter<T>, lastId: Types.ObjectId | null): Promise<T[]> {
    return this.model
      .find(
        this.baseFilter(undefined, {
          ...filter,
          ...(lastId === null ? {} : { _id: { $gt: lastId } }),
        } as QueryFilter<T>),
      )
      .sort({ _id: 1 })
      .limit(PENDING_APPROVAL_PAGE)
      .lean<T[]>()
      .exec();
  }
}
