// Public surface of the professional-licences feature (SEC-2). The manifest, the letters feature
// and the tests import from here; internal files are not reached across the feature boundary.
export { buildSecurityProfessionalLicencesRouter } from './licence.routes';
export {
  cycleIsOver,
  movesBackwards,
  securityProfessionalLicenceService,
  toProfessionalLicenceDto,
} from './licence.service';
export { currentCycle, registerPractisingLicenceSeam } from './licence.seam';
// The read side the dashboard and the expiry sweep count through (SEC-6): both ask the whole
// register a question rather than opening one cycle, which the service has no method for.
export { securityProfessionalLicenceRepository } from './licence.repository';
export {
  SecurityProfessionalLicenceModel,
  type SecurityProfessionalLicenceDoc,
} from './licence.model';
