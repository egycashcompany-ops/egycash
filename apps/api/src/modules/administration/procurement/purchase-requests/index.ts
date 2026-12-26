// The purchase request's line lock registers with the item feature as this index loads, with the
// manifest (design §3.6): from then on an item edit that changes a unit asks it.
import './purchase-request-item-lock';

export { buildAdministrationPurchaseRequestsRouter } from './purchase-request.routes';
export {
  administrationPurchaseRequestService,
  ensurePurchaseRequestNumberCounter,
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
// buy for a request (P4 plan §7.7, P4.4).
export {
  registerPurchaseOrderCitationReader,
  type PurchaseOrderCitation,
  type PurchaseOrderCitationReader,
} from './purchase-request-orders';
// What a purchase order moves of the requests it buys for, in its own transaction (P4 plan §7.5), once
// the service's `ready` was awaited: the claim and its miss, the give-back, and the signal after it.
export {
  PurchaseRequestClaimMissed,
  claimPurchaseRequestLines,
  giveBackPurchaseRequestLines,
  type MovedPurchaseRequest,
  type PurchaseRequestQuantity,
} from './purchase-request-progress';
export { signalPurchaseRequest } from './purchase-request-audit';
// And what its requesters hear of an order once it is issued, or cancelled after that (P4 plan §11.1).
export { notifyOrderCancelled, notifyOrdered } from './purchase-request-notices';
export { branchSnap } from './purchase-request-snapshots';
export { type AdministrationPurchaseRequestBranchSnap } from './purchase-request.model';
// The seed ensures the request files' category; the manifest registers their authorizer (P2.6).
export {
  ensureRequestAttachmentsCategory,
  purchaseRequestFileAuthorizer,
} from './purchase-request-files';
// The daily sweep the manifest schedules (P2 plan §11.2, P2.7).
export { purchaseRequestSweeps } from './purchase-request-sweeps';
// Management's desk, which the manifest registers.
export { registerPurchaseRequestDesk } from './purchase-request-desk';
