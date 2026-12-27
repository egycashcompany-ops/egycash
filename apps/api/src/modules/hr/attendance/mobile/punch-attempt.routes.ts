// /hr/attendance/punch-attempts — «محاولات الحضور المرفوضة» (D13). Read-only: an attempt is
// written by the punch that was refused and removed only by its retention, so the routes are the
// review list and its summary by area, both behind `attendanceAttempt.view`.
import { Router } from 'express';
import {
  ListRefusedPunchAttemptsQuerySchema,
  RefusedAttemptsByAreaQuerySchema,
} from '@ecms/contracts';
import { asyncHandler, validate } from '../../../../platform/web';
import { authenticate } from '../../../../platform/auth';
import { authorize } from '../../../../platform/rbac';
import { listRefusedPunchAttempts, refusedPunchAttemptsByArea } from './punch-attempt.controller';

export const buildAttendancePunchAttemptsRouter = (): Router => {
  const router = Router();

  router.get(
    '/',
    authenticate,
    authorize('attendanceAttempt.view'),
    validate({ query: ListRefusedPunchAttemptsQuerySchema }),
    asyncHandler(listRefusedPunchAttempts),
  );
  router.get(
    '/by-area',
    authenticate,
    authorize('attendanceAttempt.view'),
    validate({ query: RefusedAttemptsByAreaQuerySchema }),
    asyncHandler(refusedPunchAttemptsByArea),
  );

  return router;
};
