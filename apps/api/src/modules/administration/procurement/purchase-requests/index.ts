// The purchase request's line lock registers with the item feature as this index loads, with the
// manifest (design §3.6): from then on an item edit that changes a unit asks it.
import './purchase-request-item-lock';

export { buildAdministrationPurchaseRequestsRouter } from './purchase-request.routes';
export {
  administrationPurchaseRequestService,
  ensurePurchaseRequestNumberCounter,
  // What a request for quotation reads of the request lines it cites (P3 plan §7.7, P3.1).
  sourceableLines,
  type PurchaseRequestSource,
  type SourceableLine,
} from './purchase-request.service';
// The seed ensures the request files' category; the manifest registers their authorizer (P2.6).
export {
  ensureRequestAttachmentsCategory,
  purchaseRequestFileAuthorizer,
} from './purchase-request-files';
// The daily sweep the manifest schedules (P2 plan §11.2, P2.7).
export { purchaseRequestSweeps } from './purchase-request-sweeps';
