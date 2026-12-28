// Public surface of the Day Records feature (ADR-003 barrel).
export { dayRecordService, toAttendanceDayDto } from './day-record.service';
export { attendanceSweepService } from './attendance-sweeps';
export { monthRange, toFeedRow } from './attendance-feed';
export { dayRecordRepository } from './day-record.repository';
export { registeredToCheckIn } from './registered-to-check-in';
export { buildAttendanceDaysRouter, buildAttendanceExportRouter } from './day-record.routes';
export { AttendanceDayModel, type AttendanceDayDoc } from './day-record.model';
export {
  attributePunches,
  cairoInstant,
  isCorrection,
  countedPair,
  deriveDay,
  punchWindowFor,
  shiftWindow,
  PUNCH_WINDOW_AFTER_MS,
  PUNCH_WINDOW_BEFORE_MS,
  type DeriveDayInput,
  type DerivedDay,
  type EnginePunch,
  type EngineShift,
} from './derive-day';
export {
  resolveDayStatus,
  type DayResolutionInput,
} from './resolve-display-status';
export {
  defaultPatternFor,
  departmentHoursMap,
  defaultPatternForBranch,
  expectationsForDate,
  workingTimesEnabled,
  type DayExpectation,
  type ExpectationSubject,
} from './expectations';
export {
  arrivalOn,
  beforeArrivals,
  isRoundTheClock,
  loadWindowFor,
  phoneCheckInOpen,
  punchesByScan,
  punchesOfDate,
  scanDayWindow,
  scanWindowFor,
} from './scan-pairing';
export { scanReaderFor, type ScanReader } from './scan-reader';
export { patternFrom, type DefaultPatternSettings } from './default-pattern';
