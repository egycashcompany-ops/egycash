// Public surface of the weapon-licences feature (SEC-3). The manifest, the ADR-042 migration and
// the tests import from here; internal files are not reached across the feature boundary.
export { buildSecurityWeaponLicensesRouter } from './weapon-license.routes';
export { securityWeaponLicenseService, toSecurityWeaponLicenseDto } from './weapon-license.service';
export { liveWeaponLicence, registerWeaponLicenceSeam } from './weapon-license.seam';
// The migration's write side (`weapon-licence-backfill/`): it inserts rows the service's rules do
// not apply to — a leaver's existing licence is copied, where filing a NEW one is refused.
export { securityWeaponLicenseRepository } from './weapon-license.repository';
export { SecurityWeaponLicenseModel, type SecurityWeaponLicenseDoc } from './weapon-license.model';
