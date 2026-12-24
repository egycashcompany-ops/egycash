// Router: authenticate → authorize → validate → controller (v1.1 §5).
//
// `/days/me` carries no permission on purpose: it is own-scope BY CONSTRUCTION — the rows are
// resolved from the caller's own login link and nothing the caller sends can widen that — the
// same posture My Leave has always had for an authenticated employee login.
import { Router } from 'express';
import {
  ExportAttendanceQuerySchema,
  ListAttendanceDaysQuerySchema,
  ListAttendanceSheetQuerySchema,
  AttendanceEmployeeSummaryQuerySchema,
  AttendanceSheetSummaryQuerySchema,
  RecomputeAttendanceDaysSchema,
} from '@ecms/contracts';
import { asyncHandler, validate } from '../../../../platform/web';
import { authenticate } from '../../../../platform/auth';
import { authorize } from '../../../../platform/rbac';
import {
  attendanceEmployeeSummary,
  attendanceSheetSummary,
  myAttendanceSummary,
  exportAttendance,
  exportAttendanceEmployeeReport,
  exportAttendancePeriodReport,
  exportAttendanceSheetReport,
  listAttendanceDays,
  listAttendanceSheet,
  listMyAttendanceDays,
  recomputeAttendanceDays,
  attendanceEmployeePeriod,
  myAttendancePeriod,
} from './day-record.controller';

export const buildAttendanceDaysRouter = (): Router => {
  const router = Router();

  // Before `/me`, so the longer literal path is not swallowed by it. No permission, for the same
  // reason `/me` carries none: the employee is resolved from the login and the query cannot name
  // one, so it is own-scope by construction.
  router.get(
    '/me/summary',
    authenticate,
    validate({ query: AttendanceEmployeeSummaryQuerySchema }),
    asyncHandler(myAttendanceSummary),
  );
  // Before `/me`, for the same reason `/me/summary` is: the longer literal path must not be
  // swallowed by it.
  router.get(
    '/me/period',
    authenticate,
    validate({ query: AttendanceEmployeeSummaryQuerySchema }),
    asyncHandler(myAttendancePeriod),
  );
  router.get(
    '/me',
    authenticate,
    validate({ query: ListAttendanceDaysQuerySchema }),
    asyncHandler(listMyAttendanceDays),
  );
  // One employee's period, added up. The same key the rows behind it are governed by: a figure is
  // a reading of those rows, not a second kind of access to them.
  router.get(
    '/employee-summary',
    authenticate,
    authorize('attendance.view'),
    validate({ query: AttendanceEmployeeSummaryQuerySchema }),
    asyncHandler(attendanceEmployeeSummary),
  );
  // Every date of one employee's period, resolved. The same key the rows behind it are governed
  // by: a resolved day is a reading of those rows, not a second kind of access to them.
  router.get(
    '/employee-period',
    authenticate,
    authorize('attendance.view'),
    validate({ query: AttendanceEmployeeSummaryQuerySchema }),
    asyncHandler(attendanceEmployeePeriod),
  );
  // Before `/` so the literal path is matched as one, and on this router because it answers the
  // same question `attendance.view` already governs — a sheet is a day list that starts from the
  // people rather than from the rows, not a second kind of access.
  // Before `/sheet`, so the longer literal path is not swallowed by it.
  router.get(
    '/sheet/summary',
    authenticate,
    authorize('attendance.view'),
    validate({ query: AttendanceSheetSummaryQuerySchema }),
    asyncHandler(attendanceSheetSummary),
  );
  router.get(
    '/sheet',
    authenticate,
    authorize('attendance.view'),
    validate({ query: ListAttendanceSheetQuerySchema }),
    asyncHandler(listAttendanceSheet),
  );
  router.get(
    '/',
    authenticate,
    authorize('attendance.view'),
    validate({ query: ListAttendanceDaysQuerySchema }),
    asyncHandler(listAttendanceDays),
  );
  router.post(
    '/recompute',
    authenticate,
    authorize('attendance.recompute'),
    validate({ body: RecomputeAttendanceDaysSchema }),
    asyncHandler(recomputeAttendanceDays),
  );

  return router;
};

/** Mounted at `/hr/attendance/export` — its own key, its own audit row (AT-6). */
export const buildAttendanceExportRouter = (): Router => {
  const router = Router();
  router.get(
    '/',
    authenticate,
    authorize('attendance.export'),
    validate({ query: ExportAttendanceQuerySchema }),
    asyncHandler(exportAttendance),
  );
  router.get(
    '/sheet',
    authenticate,
    authorize('attendance.export'),
    validate({ query: ExportAttendanceQuerySchema }),
    asyncHandler(exportAttendanceSheetReport),
  );
  router.get(
    '/period',
    authenticate,
    authorize('attendance.export'),
    validate({ query: ExportAttendanceQuerySchema }),
    asyncHandler(exportAttendancePeriodReport),
  );
  router.get(
    '/employee',
    authenticate,
    authorize('attendance.export'),
    validate({ query: ExportAttendanceQuerySchema }),
    asyncHandler(exportAttendanceEmployeeReport),
  );
  return router;
};
