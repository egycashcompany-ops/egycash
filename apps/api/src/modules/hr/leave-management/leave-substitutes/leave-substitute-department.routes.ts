// Router: authenticate → authorize → validate → controller. Both routes are the settings tab's, on
// the key that administers the leave types. The leave form never reads this list: the eligibility
// preflight tells one employee whether they name a substitute.
import { Router } from 'express';
import { asyncHandler, validate } from '../../../../platform/web';
import { authenticate } from '../../../../platform/auth';
import { authorize } from '../../../../platform/rbac';
import {
  listLeaveSubstituteDepartments,
  updateLeaveSubstituteDepartment,
} from './leave-substitute-department.controller';
import {
  LeaveSubstituteDepartmentParamSchema,
  UpdateLeaveSubstituteDepartmentSchema,
} from './leave-substitute-department.validation';

export const buildLeaveSubstituteDepartmentsRouter = (): Router => {
  const router = Router();

  router.get(
    '/',
    authenticate,
    authorize('leave.manageSubstitutes'),
    asyncHandler(listLeaveSubstituteDepartments),
  );
  router.put(
    '/:departmentCatalogId',
    authenticate,
    authorize('leave.manageSubstitutes'),
    validate({
      body: UpdateLeaveSubstituteDepartmentSchema,
      params: LeaveSubstituteDepartmentParamSchema,
    }),
    asyncHandler(updateLeaveSubstituteDepartment),
  );

  return router;
};
