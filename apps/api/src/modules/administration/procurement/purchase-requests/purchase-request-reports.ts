// What the integrity report asks of the requests (P5 plan §7.15), whoever asked for them.
import { PR_SOURCEABLE } from '@ecms/contracts';
import { type ClientSession } from 'mongoose';
import { statusesWhere } from '../../shared/lifecycle';
import { asCounted, type CountedDocument, type ReportRead } from '../../shared/report-read';
import { closeCondition } from './purchase-request-lifecycle';
import { openClaimsOf } from './purchase-request-orders';
import {
  administrationPurchaseRequestRepository as repository,
  type ReportedPurchaseRequest,
} from './purchase-request.repository';

/** What every request says was ordered of its lines. */
export const orderedCounters = async (read: ReportRead): Promise<CountedDocument[]> =>
  asCounted(await repository.forReport(read), ({ orderedQty }) => orderedQty);

const approved = (read: ReportRead): Promise<ReportedPurchaseRequest[]> =>
  repository.forReport(read, { status: { $in: statusesWhere(PR_SOURCEABLE) } });

/**
 * The approved requests, and whether nothing is left to buy of each. One of those may still wait for an order
 * that holds some of it, which is asked in a transaction alone, by `requestsLeftOpen`. Its lines are judged,
 * and not its `orderStatus`: one whose every line was cut reads `notOrdered`.
 */
export const approvedRequests = async (
  read: ReportRead,
): Promise<{ id: string; bought: boolean }[]> =>
  (await approved(read)).map(({ _id, lines }) => ({
    id: String(_id),
    bought: closeCondition({ lines, hasOpenClaim: false }),
  }));

/** Those of these requests that should have closed and are still approved, as `session` sees them. */
export const requestsLeftOpen = async (
  ids: readonly string[],
  session: ClientSession,
): Promise<{ id: string; number: string | null }[]> => {
  const claimed = await openClaimsOf(ids, session);
  return (await approved({ ids, session })).flatMap(({ _id, number, lines }) =>
    closeCondition({ lines, hasOpenClaim: claimed.has(String(_id)) })
      ? [{ id: String(_id), number }]
      : [],
  );
};
