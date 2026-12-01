// Public surface of the relatives-form feature (SEC-2b). The module manifest and the tests import
// from here; internal files are not reached across the feature boundary.
export { buildSecurityLicenceRelativesRouter } from './relatives.routes';
export { securityLicenceRelativesService, relativesCount } from './relatives.service';
export { sweepExpiredRelativesForms } from './relatives.retention';
export { renderRelativesPaperHtml, RELATIVES_PAPER_LABEL } from './relatives-paper';
export { SecurityLicenceRelativesModel } from './relatives.model';
