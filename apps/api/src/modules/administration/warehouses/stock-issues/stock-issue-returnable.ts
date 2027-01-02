// What may still come back of one posted issue (P6 plan §4.1, §7.7): what a stock return starts from, and the
// issue itself, whole, as a return that is written on it reads it. What a return may bring back is
// `returningProblems`, the issues' own rule.
//
// The list is asked by whoever reads issues and by whoever writes returns, each within the reach of that key
// alone: one key's reach is never lent to the other. It says nothing of what the store holds.
import { ErrorCodes, type AdministrationIssueReturnableLinesQuery } from '@ecms/contracts';
import { AppError, InternalError, NotFoundError } from '../../../../shared/errors';
import {
  hasPermission,
  scopeSelector,
  type AuthContext,
  type ScopeSelector,
} from '../../../../shared/types';
import { RETURN, VIEW } from './stock-issue-lifecycle';
import { returnableOf, returningProblems } from './stock-issue-rules';
import type {
  AdministrationStockIssueDoc,
  AdministrationStockIssueLineSub,
} from './stock-issue.model';
import { administrationStockIssueRepository as repository } from './stock-issue.repository';

/** What a return of one issue starts from. */
export interface ReturnableIssue {
  issue: AdministrationStockIssueDoc;
  number: string;
  /** The lines of which something may still come back, in the issue's order. */
  lines: { line: AdministrationStockIssueLineSub; returnable: number }[];
}

/** The issue where `scope` finds it, or null: what a return is begun on, under the returns' own key. */
export const stockIssueWithin = async (
  id: string,
  scope: ScopeSelector,
): Promise<AdministrationStockIssueDoc | null> => repository.findById(id, scope);

/**
 * The issue of a return that is already written, or null. NO SCOPE: the return was reached by its own branch,
 * which is its issue's.
 */
export const stockIssueForReturn = async (
  id: string,
): Promise<AdministrationStockIssueDoc | null> => repository.findById(id);

/** The issue as one of the reader's keys finds it: the first that does. */
const issueFor = async (id: string, ctx: AuthContext): Promise<AdministrationStockIssueDoc> => {
  for (const key of [VIEW, RETURN]) {
    if (!hasPermission(ctx, key)) continue;
    const found = await stockIssueWithin(id, scopeSelector(ctx, key));
    if (found !== null) return found;
  }
  throw new NotFoundError('stock issue not found');
};

export const returnableLinesOf = async (
  { stockIssueId }: AdministrationIssueReturnableLinesQuery,
  ctx: AuthContext,
): Promise<ReturnableIssue> => {
  const issue = await issueFor(stockIssueId, ctx);
  const details = returningProblems(issue, []);
  if (details.length > 0) {
    throw new AppError(
      ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
      422,
      'nothing comes back of this stock issue',
      { details },
    );
  }
  const { number } = issue;
  if (number === null) {
    throw new InternalError(
      new Error(`stock issue ${String(issue._id)} is posted without a number`),
    );
  }
  const left = returnableOf(issue);
  return {
    issue,
    number,
    lines: issue.lines.flatMap((line) => {
      const returnable = left.get(String(line._id)) ?? 0;
      return returnable > 0 ? [{ line, returnable }] : [];
    }),
  };
};
