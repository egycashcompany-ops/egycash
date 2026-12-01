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
export {
  SecurityProfessionalLicenceModel,
  type SecurityProfessionalLicenceDoc,
} from './licence.model';
