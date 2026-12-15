// `/hr/attendance/status-officers` — the officer's side (design §4.3, §4.5, §4.6, §6).
//
// ONE KEY, `attendance.decideAsStatusOfficer`, and NO scope check — unlike the settings routes
// beside it. The key is the managed role's, given by the groups at `own` scope; what the officer
// reads and settles is decided by the groups inside the service on every request, never by the
// grant's scope, so a holder whose grant an administrator narrowed to a branch is not refused
// for it.
//
// Mounted AFTER the groups router on the same prefix: that one guards each of its routes rather
// than the whole router, so these paths fall through to here.
import { Router } from 'express';
import { z } from 'zod';
import {
  ListStatusOfficerDaysQuerySchema,
  ListStatusOfficerLeaveTypesQuerySchema,
  RecordStatusOfficerOutcomeSchema,
  objectId,
} from '@ecms/contracts';
import { authenticate } from '../../../../platform/auth';
import { authorize } from '../../../../platform/rbac';
import { asyncHandler, validate } from '../../../../platform/web';
import {
  listMyStatusOfficerDays,
  listMyStatusOfficerGroups,
  listStatusOfficerLeaveTypes,
  recordStatusOfficerOutcome,
} from './officer.controller';

const KEY = 'attendance.decideAsStatusOfficer';

const EmployeeParamSchema = z.object({ employeeId: objectId() }).strict();

export const buildStatusOfficerDecisionsRouter = (): Router => {
  const router = Router();

  router.get('/my-groups', authenticate, authorize(KEY), asyncHandler(listMyStatusOfficerGroups));
  router.get(
    '/my-days',
    authenticate,
    authorize(KEY),
    validate({ query: ListStatusOfficerDaysQuerySchema }),
    asyncHandler(listMyStatusOfficerDays),
  );
  // The leave types «إجازة» may offer for one member on one day (§4.3) — asked as the write asks.
  router.get(
    '/my-days/:employeeId/leave-types',
    authenticate,
    authorize(KEY),
    validate({ params: EmployeeParamSchema, query: ListStatusOfficerLeaveTypesQuerySchema }),
    asyncHandler(listStatusOfficerLeaveTypes),
  );
  router.post(
    '/decisions',
    authenticate,
    authorize(KEY),
    validate({ body: RecordStatusOfficerOutcomeSchema }),
    asyncHandler(recordStatusOfficerOutcome),
  );

  return router;
};
