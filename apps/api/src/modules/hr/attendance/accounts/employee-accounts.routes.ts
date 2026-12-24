// /hr/attendance/accounts — «الحسابات والبصمة». authenticate → authorize → validate.
//
// ONE route, and it is a GET: the owner asked for the accounts «بدون أى Action عليهم». Resending a
// link, resetting a password and suspending an account stay on «المستخدمون», behind `user.*`.
import { Router } from 'express';
import { ListEmployeeAccountsQuerySchema } from '@ecms/contracts';
import { asyncHandler, validate } from '../../../../platform/web';
import { authenticate } from '../../../../platform/auth';
import { authorize } from '../../../../platform/rbac';
import { listEmployeeAccounts } from './employee-accounts.controller';

export const buildAttendanceAccountsRouter = (): Router => {
  const router = Router();
  router.get(
    '/',
    authenticate,
    authorize('attendanceAccount.view'),
    validate({ query: ListEmployeeAccountsQuerySchema }),
    asyncHandler(listEmployeeAccounts),
  );
  return router;
};
