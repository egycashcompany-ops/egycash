// `/security/employees` — «بيانات الموظف الرئيسية».
//
// Read-only by construction: the security department writes nothing about a person here (every
// fact is HR's), so there is no POST and no PATCH in this router at all. What the department
// writes — licences, papers, gate movements — are this module's own entities and arrive with
// SEC-2 onwards.
import { Router } from 'express';
import {
  ListSecurityEmployeesQuerySchema,
  SecurityEmployeeIdParamSchema,
} from '@ecms/contracts';
import { authenticate } from '../../../platform/auth';
import { authorize } from '../../../platform/rbac';
import { asyncHandler, validate } from '../../../platform/web';
import { getSecurityEmployee, listSecurityEmployees } from './security-employee.controller';

export const buildSecurityEmployeesRouter = (): Router => {
  const router = Router();
  router.get(
    '/',
    authenticate,
    authorize('securityEmployee.view'),
    validate({ query: ListSecurityEmployeesQuerySchema }),
    asyncHandler(listSecurityEmployees),
  );
  router.get(
    '/:employeeId',
    authenticate,
    authorize('securityEmployee.view'),
    validate({ params: SecurityEmployeeIdParamSchema }),
    asyncHandler(getSecurityEmployee),
  );
  return router;
};
