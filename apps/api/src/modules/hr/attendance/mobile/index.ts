// Public surface of the phone check-in (D13, ADR-003 barrel). Models and repositories register
// here — the attendance barrel re-exports this one, which is how the index sync and the workforce
// reset reach the three collections.
export { AttendanceAreaModel, type AttendanceAreaDoc } from './attendance-area.model';
export { attendanceAreaRepository } from './attendance-area.repository';
export {
  MobileDeviceModel,
  type MobileDeviceDoc,
  type MobileDevicePlatform,
} from './mobile-device.model';
export {
  mobileDeviceDuplicateOf,
  mobileDeviceRepository,
  type MobileDeviceDuplicate,
  type MobileDeviceListFilter,
  type NewMobileDevice,
} from './mobile-device.repository';
export {
  PunchAttemptModel,
  PUNCH_ATTEMPT_RETENTION_SECONDS,
  type PunchAttemptDoc,
  type PunchAttemptNearestArea,
  type PunchAttemptPosition,
} from './punch-attempt.model';
export { punchAttemptRepository } from './punch-attempt.repository';
export { mobileAttendanceIndexesReady, MOBILE_PUNCH_UNIQUE_INDEX } from './mobile-indexes';
export {
  areaForPunch,
  areaIdsOf,
  attributionWindow,
  bindingRefusal,
  CLIENT_REFUSAL_DEDUPE_MS,
  devicePublicKeyObject,
  distanceToAreaMeters,
  edgeToleranceMeters,
  insideAreaWithTolerance,
  isPhoneUserAgent,
  MOBILE_PUNCH_MAX_FIX_FUTURE_SECONDS,
  nearestArea,
  originOf,
  positionRefusal,
  punchPurpose,
  punchSigningPayload,
  toMyPunch,
  verifyDeviceSignature,
  workDateCandidates,
  workDateFor,
  yesterdayStillOpen,
  type AreaGeometry,
  type BindingDevice,
  type CardPunch,
  type SignedPosition,
  type WorkDateInput,
  type WorkDateShift,
} from './mobile-punch.logic';
// The employee's own endpoints: the welcome card's day, registering this phone, the punch.
export { mobilePunchRefused, mobilePunchService, type MobileClient } from './mobile-punch.service';
export { buildAttendanceMobileRouter } from './mobile-punch.routes';
// HR's three screens: the areas («مناطق الحضور»), the registered phones («موبايلات الحضور») and
// the refused attempts («محاولات الحضور المرفوضة»).
export {
  areaShapeIssues,
  attendanceAreaService,
  AREA_USAGE_WINDOW_DAYS,
  toAttendanceAreaDto,
} from './attendance-area.service';
export { buildAttendanceAreasRouter } from './attendance-area.routes';
export { mobileDeviceService, toMobileDeviceDto } from './mobile-device.service';
export { buildAttendanceMobileDevicesRouter } from './mobile-device.routes';
export { punchAttemptService, toRefusedPunchAttemptDto } from './punch-attempt.service';
export { buildAttendancePunchAttemptsRouter } from './punch-attempt.routes';
