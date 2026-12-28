// Public surface of the Regularizations feature (ADR-003 barrel).
export {
  regularizationService,
  toRegularizationDto,
  type RegularizationCallerFlags,
  type RegularizationFiling,
} from './regularization.service';
export { regularizationCallerFlags } from './regularization.caller';
export { buildAttendanceRegularizationsRouter } from './regularization.routes';
export { regularizationRepository } from './regularization.repository';
export {
  AttendanceRegularizationModel,
  REGULARIZATION_CLIENT_REQUEST_INDEX,
  byClientRequestId,
  regularizationIndexesReady,
  type AttendanceRegularizationDoc,
} from './regularization.model';
export { decisionProblem, nextStatus, stepOf } from './regularization-rules';
