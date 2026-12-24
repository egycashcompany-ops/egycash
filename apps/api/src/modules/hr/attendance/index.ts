// Public surface of the Attendance sub-module (ADR-003 barrels per feature).
export * from './shifts';
export * from './devices';
export * from './enrollments';
export * from './assignments';
export * from './punches';
export * from './day-records';
export * from './regularizations';
export * from './decisions';
export * from './overtime';
export * from './backfill';
export * from './quarantine';
export {
  buildAttendanceWorkingHoursRouter,
  buildAttendanceWorkingTimesRouter,
} from './working-hours/working-hours.routes';
export * from './mobile';
export * from './accounts';
export { registerHrAttendanceSettings } from './attendance.settings';
export { migrateAttendance } from './attendance.migration';
