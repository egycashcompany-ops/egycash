// Public surface of the licence-letters feature (SEC-2a). The manifest and the tests import from
// here; internal files are not reached across the feature boundary.
export { buildSecurityLicenceLettersRouter } from './letter.routes';
export { securityLicenceLetterService, toLetterDto } from './letter.service';
export { SecurityLicenceLetterModel, type SecurityLicenceLetterDoc } from './letter.model';
