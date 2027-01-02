// The drafts of purchase requests whose requesters have left, for the daily task that ends them (P6 plan §7.10;
// OD-44 A). What it does of them is `shared/leaver-drafts.ts`'s.
import { leaverDraftsOf } from '../../shared/leaver-drafts';
import { auditPurchaseRequestCancelled } from './purchase-request-audit';
import { administrationPurchaseRequestRepository } from './purchase-request.repository';

export const purchaseRequestLeaverDrafts = leaverDraftsOf({
  name: 'the sweep of the purchase requests that leavers began',
  idField: 'purchaseRequestId',
  store: administrationPurchaseRequestRepository,
  audit: auditPurchaseRequestCancelled,
});
