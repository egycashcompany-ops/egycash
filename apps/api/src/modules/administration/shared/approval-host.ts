// The writes of a document on an approval chain (design §5.1.3, A): a decision's append and a return's
// archive. They live in `platform/approval-hosts/document.ts`, where Marketing's contracts use them too.
//
// Here is the read of the documents' daily sweeps (P2 plan §11.2), since a second document has one (P4.8).
import { type QueryFilter, type Types } from 'mongoose';
import {
  ApprovalHostRepository as ChainHostRepository,
  type ApprovalHostDoc,
} from '../../../platform/approval-hosts/document';

export { type ApprovalHostDoc, type ChainRead } from '../../../platform/approval-hosts/document';

/** The daily sweeps' page (P2 plan §11.2): a page shorter than this one is its last. */
export const PENDING_APPROVAL_PAGE = 100;

export abstract class ApprovalHostRepository<
  T extends ApprovalHostDoc,
> extends ChainHostRepository<T> {
  /**
   * One page of the documents waiting on their chains, after `lastId` in `_id` order, unscoped — a
   * daily sweep acts for nobody (P2 plan §11.2). An `_id` cursor neither skips nor repeats a document
   * when a decision moves another out of the set between two pages; an offset would skip.
   */
  async pendingApprovalAfter(lastId: Types.ObjectId | null): Promise<T[]> {
    return this.model
      .find(
        this.baseFilter(undefined, {
          status: { $in: [...this.awaitingDecision] },
          ...(lastId === null ? {} : { _id: { $gt: lastId } }),
        } as QueryFilter<T>),
      )
      .sort({ _id: 1 })
      .limit(PENDING_APPROVAL_PAGE)
      .lean<T[]>()
      .exec();
  }
}
