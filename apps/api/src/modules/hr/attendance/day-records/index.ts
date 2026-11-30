// Public surface of the Day Records feature (ADR-003 barrel).
export { dayRecordService, toAttendanceDayDto } from './day-record.service';
export { attendanceSweepService } from './attendance-sweeps';
export { monthRange, toFeedRow } from './attendance-feed';
export { dayRecordRepository } from './day-record.repository';
export { buildAttendanceDaysRouter, buildAttendanceExportRouter } from './day-record.routes';
export { AttendanceDayModel, type AttendanceDayDoc } from './day-record.model';
export {
  attributedTo,
  cairoInstant,
  countedPunches,
  deriveDay,
  shiftWindow,
  PUNCH_WINDOW_AFTER_MS,
  PUNCH_WINDOW_BEFORE_MS,
  type AttributablePunch,
  type CountablePunch,
  type CountedPunches,
  type DeriveDayInput,
  type DerivedDay,
  type EnginePunch,
  type EngineShift,
} from './derive-day';
