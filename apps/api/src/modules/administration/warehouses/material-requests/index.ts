// What the material request answers to an item's unit and to a store's retirement registers as this index
// loads, with the manifest (design §3.6).
import './material-request-item-lock';
import './material-request-warehouse-hold';

// The manifest registers senior management's desk and the authorizer of a request's files, and schedules
// the daily sweep.
export { registerMaterialRequestDesk } from './material-request-desk';
export { materialRequestFileAuthorizer } from './material-request-files';
export { materialRequestSweeps } from './material-request-sweeps';
export { buildAdministrationMaterialRequestsRouter } from './material-request.routes';
export { ensureMaterialRequestNumberCounter } from './material-request.service';
