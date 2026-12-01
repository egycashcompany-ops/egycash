// Public surface of the employee-documents feature (SEC-4). The module manifest and the tests
// import from here; internal files are not reached across the feature boundary.
export { buildSecurityEmployeeDocumentsRouter } from './document.routes';
export { securityEmployeeDocumentsService } from './document.service';
