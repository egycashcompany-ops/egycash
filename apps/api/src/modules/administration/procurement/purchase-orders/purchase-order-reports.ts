// What the integrity report asks of the orders (P5 plan §7.15), whoever bought them.
import { type ClientSession } from 'mongoose';
import { asCounted, type CountedDocument, type ReportRead } from '../../shared/report-read';
import { WHOLE_READ } from '../../shared/whole-read';
import { heldSourcesOf } from './purchase-order-progress';
import { administrationPurchaseOrderRepository as repository } from './purchase-order.repository';

/** What every order says it received of its lines. */
export const receivedCounters = async (read: ReportRead): Promise<CountedDocument[]> =>
  asCounted(await repository.forReport(read), ({ receivedQty }) => receivedQty);

/**
 * What the orders that count hold of these requests, by the request's line. Through `heldSourcesOf`, as an
 * order that ends gives it back: what was cancelled of a line leaves the newest request first, and a second
 * formula for it would drift from that one.
 */
export const heldOfRequests = async (
  purchaseRequestIds: readonly string[],
  session: ClientSession | null,
): Promise<ReadonlyMap<string, number>> => {
  const held = new Map<string, number>();
  const orders = await repository.citing(purchaseRequestIds, session ?? undefined, WHOLE_READ);
  for (const order of orders) {
    for (const { prLineId, qty } of heldSourcesOf(order)) {
      held.set(prLineId, (held.get(prLineId) ?? 0) + qty);
    }
  }
  return held;
};
