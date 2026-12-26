// The order's answers to the features its lines cite (P4 plan §6.7, §7.7), each registered at module
// load: which orders buy for a purchase request, for its record, its queue and its cancel; which still
// have an open claim on one, for the act that would close it; and which were written from an RFQ's
// award, for the RFQ's record.
import { PO_CLAIM_OPEN, PO_COUNTS_AS_ORDERED } from '@ecms/contracts';
import {
  registerPurchaseOrderCitationReader,
  registerPurchaseOrderClaimReader,
  type PurchaseOrderCitation,
  type PurchaseOrderClaimReader,
} from '../purchase-requests/index';
import { registerRfqOrderReader } from '../rfqs/index';
import { heldBySource, heldSourcesOf } from './purchase-order-progress';
import { opensOrdersOf } from './purchase-order-readers';
import {
  administrationPurchaseOrderRepository as repository,
  type PurchaseOrderCitationRow,
} from './purchase-order.repository';

/** One citation per source of the order that names one of `purchaseRequestIds`, in its line order. */
export const orderCitations = (
  order: PurchaseOrderCitationRow,
  purchaseRequestIds: ReadonlySet<string>,
  opens: boolean,
): PurchaseOrderCitation[] =>
  order.lines.flatMap((line) => {
    const held = heldBySource(line);
    return line.sources.flatMap((source, i) =>
      purchaseRequestIds.has(String(source.purchaseRequestId))
        ? [
            {
              purchaseRequestId: String(source.purchaseRequestId),
              prLineId: String(source.prLineId),
              orderId: String(order._id),
              number: order.number,
              status: order.status,
              receiptStatus: order.receiptStatus,
              rfqId: order.rfqId === null ? null : String(order.rfqId),
              heldQty: PO_COUNTS_AS_ORDERED[order.status] ? (held[i] ?? 0) : 0,
              opens,
            },
          ]
        : [],
    );
  });

registerPurchaseOrderCitationReader(async (purchaseRequestIds, reader) => {
  const asked = new Set(purchaseRequestIds);
  const opens = opensOrdersOf(reader);
  return (await repository.citing(purchaseRequestIds)).flatMap((order) =>
    orderCitations(order, asked, opens(order.branchId)),
  );
});

/**
 * Which of these requests an order that is still open holds some of (design §4.2.2; P5 plan §7.11),
 * read in the transaction of the act that would close them.
 */
export const openClaimsOf: PurchaseOrderClaimReader = async (purchaseRequestIds, session) => {
  const asked = new Set(purchaseRequestIds);
  const open = (await repository.citing(purchaseRequestIds, session)).filter(
    ({ status }) => PO_CLAIM_OPEN[status],
  );
  return new Set(
    open
      .flatMap((order) => heldSourcesOf(order))
      .map(({ purchaseRequestId }) => purchaseRequestId)
      .filter((id) => asked.has(id)),
  );
};

registerPurchaseOrderClaimReader(openClaimsOf);

registerRfqOrderReader(async (rfqId, reader) => {
  const opens = opensOrdersOf(reader);
  return (await repository.ofRfq(rfqId))
    .filter(({ branchId }) => opens(branchId))
    .map(({ _id, number, status }) => ({ id: String(_id), number, status }));
});
