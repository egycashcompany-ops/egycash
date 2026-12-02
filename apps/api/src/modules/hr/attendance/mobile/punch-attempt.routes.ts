// /hr/attendance/punch-attempts — «محاولات الحضور المرفوضة» (D13). Read-only: an attempt is
// written by the punch that was refused and removed only by its retention, so the one route is
// the review list, behind `attendanceAttempt.view`.
import { Router } from 'express';
import { ListRefusedPunchAttemptsQuerySchema } from '@ecms/contracts';
import { asyncHandler, validate } from '../../../../platform/web';
import { authenticate } from '../../../../platform/auth';
import { authorize } from '../../../../platform/rbac';
import { listRefusedPunchAttempts } from './punch-attempt.controller';

export const buildAttendancePunchAttemptsRouter = (): Router => {
  const router = Router();

  router.get(
    '/',
    authenticate,
    authorize('attendanceAttempt.view'),
    validate({ query: ListRefusedPunchAttemptsQuerySchema }),
    asyncHandler(listRefusedPunchAttempts),
  );

  return router;
};
