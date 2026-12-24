// The writes of a document on an approval chain (design §5.1.3, A), moved from the purchase request's
// repository before a second document needed them (P4 plan §1.4 item 7): a decision's append and a
// return's archive are one conditional write, whose filter holds the version the act was judged at,
// the statuses that await a decision and the round as it was read. Each document's repository
// extends this, names its pending set, and words its own `set`: no status is named here.
//
// A session is optional: the purchase request's decision moves no other document, so it opens no
// transaction; an order's gives its quantities back to its requests in one.
//
// And the read of the documents' daily sweeps (P2 plan §11.2), since a second document has one (P4.8).
import { Types, type ClientSession, type QueryFilter, type UpdateQuery } from 'mongoose';
import { type BaseDocFields } from '../../../shared/base/base.model';
import { BaseRepository } from '../../../shared/base/base.repository';
import { type ScopeSelector } from '../../../shared/types';
import {
  type AdministrationApprovalEntrySub,
  type AdministrationApprovalRoundSub,
} from './approval-trail';

/** What the chain's writes read and move of a document. */
export interface ApprovalHostDoc extends BaseDocFields {
  status: string;
  approvalSteps: AdministrationApprovalEntrySub[];
  approvalRounds: AdministrationApprovalRoundSub[];
}

/** What a decision or a return was judged on: the version read, and the round's entries then. */
export interface ChainRead {
  version: number;
  entries: number;
}

/** The daily sweeps' page (P2 plan §11.2): a page shorter than this one is its last. */
export const PENDING_APPROVAL_PAGE = 100;

export abstract class ApprovalHostRepository<T extends ApprovalHostDoc> extends BaseRepository<T> {
  /** The statuses in which the document waits on its chain, from the contract's guard set. */
  protected abstract readonly awaitingDecision: readonly T['status'][];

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

  /**
   * A decision's append: the entries the engine returned, what the settling rung sets, and what the
   * document counts beside them (a request's cuts). Null when it matched nothing; the caller
   * re-reads to say why.
   */
  protected async appendToRound(
    id: string,
    read: ChainRead,
    change: {
      set: object;
      entries: readonly AdministrationApprovalEntrySub[];
      inc?: Record<string, number>;
      arrayFilters?: Record<string, unknown>[];
    },
    by: string,
    scope: ScopeSelector,
    session?: ClientSession,
  ): Promise<T | null> {
    return this.chainWrite(
      id,
      read,
      {
        $set: { ...change.set, updatedBy: new Types.ObjectId(by) },
        $push: { approvalSteps: { $each: [...change.entries] } },
        $inc: { ...change.inc, __v: 1 },
      } as UpdateQuery<T>,
      scope,
      change.arrayFilters ?? [],
      session,
    );
  }

  /**
   * A return's write (OD-72 B): the round moved to `approvalRounds` and emptied, and what the
   * service sets — the draft status, the pin cleared, the stamp. Null when it matched nothing; the
   * caller re-reads to say why.
   */
  protected async archiveAndSet(
    id: string,
    read: ChainRead,
    change: { set: object; round: AdministrationApprovalRoundSub },
    by: string,
    scope: ScopeSelector,
    session?: ClientSession,
  ): Promise<T | null> {
    return this.chainWrite(
      id,
      read,
      {
        $set: { ...change.set, approvalSteps: [], updatedBy: new Types.ObjectId(by) },
        $push: { approvalRounds: change.round },
        $inc: { __v: 1 },
      } as UpdateQuery<T>,
      scope,
      [],
      session,
    );
  }

  /**
   * A write on a document waiting on its chain (design §5.1.3, A): its filter holds the version the
   * act was judged at, the pending set, and the round as it was read — no entry at the index the
   * next one would take — so a decision or a return that lands first makes this one miss, and two
   * appends never both land. The scope is the act's key's that found the document, so the filter
   * reaches no row its load could not.
   */
  private async chainWrite(
    id: string,
    read: ChainRead,
    change: UpdateQuery<T>,
    scope: ScopeSelector,
    arrayFilters: Record<string, unknown>[],
    session: ClientSession | undefined,
  ): Promise<T | null> {
    return this.model
      .findOneAndUpdate(
        this.baseFilter(scope, {
          _id: new Types.ObjectId(id),
          __v: read.version,
          status: { $in: [...this.awaitingDecision] },
          [`approvalSteps.${String(read.entries)}`]: { $exists: false },
        } as QueryFilter<T>),
        change,
        {
          returnDocument: 'after',
          session: session ?? null,
          ...(arrayFilters.length === 0 ? {} : { arrayFilters }),
        },
      )
      .lean<T>()
      .exec();
  }
}
