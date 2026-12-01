// Public surface of the gate-log feature (SEC-5). The module manifest and the tests import from
// here; internal files are not reached across the feature boundary.
export {
  buildSecurityEquipmentMovementsRouter,
  buildSecurityVisitorVisitsRouter,
} from './gate-log.routes';
export { securityGateLogService } from './gate-log.service';
export {
  sweepExpiredVisitorVisits,
  visitorLogCutoff,
  VISITOR_SWEEP_BATCH,
} from './gate-log.retention';
export {
  SecurityEquipmentMovementModel,
  SecurityVisitorVisitModel,
  type SecurityEquipmentMovementDoc,
  type SecurityVisitorVisitDoc,
} from './gate-log.model';
export {
  securityEquipmentMovementRepository,
  securityVisitorVisitRepository,
} from './gate-log.repository';
