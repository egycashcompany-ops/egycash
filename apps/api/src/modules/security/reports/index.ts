// Public surface of the reports feature (SEC-6). The module manifest and the tests import from
// here; internal files are not reached across the feature boundary.
export { buildSecurityReportsRouter } from './reports.routes';
export { practisingFigures, securityReportsService, weaponFigures } from './reports.service';
export { registerSecuritySettings } from './reports.settings';
export {
  licenceAnnouncement,
  sweepExpiringSecurityLicences,
  type LicenceAnnouncement,
} from './expiry-sweep';
