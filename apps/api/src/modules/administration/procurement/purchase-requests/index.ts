// The purchase request's line lock registers with the item feature as this index loads, with the
// manifest (design §3.6): from then on an item edit that changes a unit asks it.
import './purchase-request-item-lock';

export { buildAdministrationPurchaseRequestsRouter } from './purchase-request.routes';
export {
  administrationPurchaseRequestService,
  // What an order's record says of the requests it buys for, and the refresh its acts send them.
  closedRequestNumbers,
  ensurePurchaseRequestNumberCounter,
  signalPurchaseRequests,
  // What a request for quotation, and an order, read of the request lines they cite (P3 plan §7.7).
  sourceableLines,
  type PurchaseRequestSource,
  type SourceableLine,
} from './purchase-request.service';
// What the RFQ feature registers at module load, so the queue and the cancel ask it who cites a
// request (P3 plan §7.8, P3.2); and the branch snapshot all three documents copy.
export {
  registerRfqCitationReader,
  type RfqCitation,
  type RfqCitationReader,
} from './purchase-request-citations';
// And what the order feature registers, so the record, the queue and the cancel ask it which orders
// buy for a request (P4 plan §7.7, P4.4), and the cancel of what is left whether one is still open (P5
// plan §7.11, P5.5).
export {
  registerPurchaseOrderCitationReader,
  registerPurchaseOrderClaimReader,
  type PurchaseOrderCitation,
  type PurchaseOrderCitationReader,
  type PurchaseOrderClaimReader,
} from './purchase-request-orders';
// What a purchase order moves of the requests it buys for, in its own transaction (P4 plan §7.5; P5
// plan §7.11), once the service's `ready` was awaited: the claim and its miss, the give-back, and the
// settlement of an order that closes; then what tells of it, after the commit.
export {
  PurchaseRequestClaimMissed,
  claimPurchaseRequestLines,
  giveBackPurchaseRequestLines,
  settlePurchaseRequests,
  type MovedPurchaseRequest,
  type PurchaseRequestQuantity,
} from './purchase-request-progress';
export { auditPurchaseRequestClosed, signalPurchaseRequest } from './purchase-request-audit';
export { announcePurchaseRequestClosed } from './purchase-request-events';
// And what its requesters hear of an order once it is issued, or cancelled after that (P4 plan §11.1); and
// of the goods it was to bring, that some arrived or will not come (P5 plan §11.1).
export {
  notifyDeliveryEnded,
  notifyDeliveryEndedOfClosed,
  notifyGoodsReceived,
  notifyOrderCancelled,
  notifyOrdered,
} from './purchase-request-notices';
// And what the integrity report asks: what was ordered of each line, and which should have closed (P5.10b).
export { approvedRequests, orderedCounters, requestsLeftOpen } from './purchase-request-reports';
export { branchSnap } from './purchase-request-snapshots';
export {
  type AdministrationPurchaseRequestBranchSnap,
  type AdministrationPurchaseRequestDoc,
} from './purchase-request.model';
// The seed ensures the request files' category; the manifest registers their authorizer (P2.6).
export {
  ensureRequestAttachmentsCategory,
  purchaseRequestFileAuthorizer,
} from './purchase-request-files';
// The daily sweep the manifest schedules (P2 plan §11.2, P2.7).
export { purchaseRequestSweeps } from './purchase-request-sweeps';
// Management's desk, which the manifest registers.
export { registerPurchaseRequestDesk } from './purchase-request-desk';
