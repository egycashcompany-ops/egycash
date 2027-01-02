// What the material request answers to an item's unit and to a store's retirement registers as this index
// loads, with the manifest (design §3.6).
import './material-request-item-lock';
import './material-request-warehouse-hold';

// The manifest registers senior management's desk and the authorizer of a request's files, and schedules
// the daily sweep, and the task that ends the drafts of a leaver (P6 plan §7.10, P6.7).
export { registerMaterialRequestDesk } from './material-request-desk';
export { materialRequestFileAuthorizer } from './material-request-files';
export { materialRequestLeaverDrafts } from './material-request-leavers';
export { materialRequestSweeps } from './material-request-sweeps';
// What a stock issue reads of its request (P6 plan §4.2): the request itself, what is left of its lines and why
// it would refuse the issue; for the list of its issues, the request as its own reader finds it; the reader
// that the issues register, so that the cancel of a request asks them whether one is in draft (§7.5); and the
// request's signal, for whoever reads that answer on its record (§10.1). What the issue's posting moves of it
// (§7.4), and what that leaves and tells once it has committed: its row, its notice and its event.
export { auditMaterialRequestIssued, signalMaterialRequest } from './material-request-audit';
export { announceMaterialRequestClosed } from './material-request-events';
export {
  registerMaterialRequestIssueReader,
  type MaterialRequestIssueReader,
} from './material-request-issues';
export {
  issueMaterialRequestLines,
  materialRequestsReady,
  type IssuedMaterialRequest,
} from './material-request-issuing';
export { notifyIssued } from './material-request-notices';
export { type AdministrationMaterialRequestDoc } from './material-request.model';
export { materialRequestForIssue, materialRequestWithin } from './material-request-readers';
// What the integrity report reads of them (P6 plan §7.11).
export {
  approvedMaterialRequests,
  issuedCounters,
  materialRequestsLeftOpen,
} from './material-request-reports';
export { issuingProblems, leftToIssueOf } from './material-request-rules';
export { buildAdministrationMaterialRequestsRouter } from './material-request.routes';
export { ensureMaterialRequestNumberCounter } from './material-request.service';
