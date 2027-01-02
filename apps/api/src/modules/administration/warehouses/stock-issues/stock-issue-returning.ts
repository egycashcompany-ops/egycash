// What a stock return reads of the issue it cites (P6 plan §4.2, §7.7), the issue itself, whole; and what it
// takes back of it as it is posted, `returnedQty`, which nothing else moves. The one file through which a
// return meets an issue, as `goods-receipt-returning.ts` is for a supplier's return and its receipt. What a
// return may bring back is `returningProblems`, the issues' own rule.
import { Types, type ClientSession } from 'mongoose';
import type { ScopeSelector } from '../../../../shared/types';
import type { AdministrationStockIssueDoc } from './stock-issue.model';
import { administrationStockIssueRepository as repository } from './stock-issue.repository';

/** Awaited by a return's posting before it opens its transaction, where a first write may build no collection. */
export const stockIssuesReady = repository.ensureCollection;

/** The issue where `scope` finds it, or null: what a return is begun on, under the returns' own key. */
export const stockIssueWithin = async (
  id: string,
  scope: ScopeSelector,
): Promise<AdministrationStockIssueDoc | null> => repository.findById(id, scope);

/**
 * The issue of a return that is already written, or null; as the return's own transaction sees it, when it is
 * asked with one. NO SCOPE: the return was reached by its own branch, which is its issue's.
 */
export const stockIssueForReturn = async (
  id: string,
  session?: ClientSession,
): Promise<AdministrationStockIssueDoc | null> =>
  session === undefined ? repository.findById(id) : repository.inTransaction(id, session);

/**
 * What a posted return brings back of its issue, in the return's transaction: each line's `returnedQty` up by
 * its own, all of them or none. Null when nothing matched: more than may still come back was asked of a line,
 * for a posted issue stays posted. Which line, and what is left of it, `returningProblems` says of the issue
 * read again on the same session.
 */
export const takeBackIssued = async (
  id: string,
  lines: readonly { issueLineId: string; qty: number }[],
  by: { userId: string },
  session: ClientSession,
): Promise<AdministrationStockIssueDoc | null> =>
  repository.moveReturned(
    id,
    lines.map(({ issueLineId, qty }) => ({ lineId: new Types.ObjectId(issueLineId), qty })),
    by.userId,
    session,
  );
