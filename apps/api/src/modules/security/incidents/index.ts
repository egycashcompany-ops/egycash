// Public surface of the incidents feature (SEC-5b). The module manifest and the tests import from
// here; internal files are not reached across the feature boundary.
export { buildSecurityIncidentsRouter } from './incident.routes';
export { securityIncidentService } from './incident.service';
export { securityIncidentRepository } from './incident.repository';
export { SecurityIncidentModel, type SecurityIncidentDoc } from './incident.model';
