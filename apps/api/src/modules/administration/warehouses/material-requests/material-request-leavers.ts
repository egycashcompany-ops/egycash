// The drafts of material requests whose requesters have left, for the daily task that ends them (P6 plan §7.10;
// OD-44 A). What it does of them is `shared/leaver-drafts.ts`'s.
import { leaverDraftsOf } from '../../shared/leaver-drafts';
import { auditMaterialRequestCancelled } from './material-request-audit';
import { administrationMaterialRequestRepository } from './material-request.repository';

export const materialRequestLeaverDrafts = leaverDraftsOf({
  name: 'the sweep of the material requests that leavers began',
  idField: 'materialRequestId',
  store: administrationMaterialRequestRepository,
  audit: auditMaterialRequestCancelled,
});
