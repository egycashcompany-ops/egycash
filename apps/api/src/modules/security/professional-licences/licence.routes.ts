// `/security/professional-licences` — «رخص مزاولة المهنة» (SEC-2).
//
// Three keys rather than two: `view` reads the register, `create` opens a cycle for somebody, and
// `edit` moves one along its chain or corrects its dates. Opening is separated from editing
// because opening a cycle is a decision to START extracting a licence for a guard, and the company
// may well want fewer people doing that than keeping the dates up to date.
//
// `/by-employee/:employeeId` sits before `/:id` as every literal segment must, so an employee id
// is never read as a licence id.
import { Router } from 'express';
import {
  ListSecurityProfessionalLicencesQuerySchema,
  MoveSecurityProfessionalLicenceSchema,
  OpenSecurityProfessionalLicenceSchema,
  SecurityEmployeeIdParamSchema,
  SecurityProfessionalLicenceIdParamSchema,
  UpdateSecurityProfessionalLicenceSchema,
} from '@ecms/contracts';
import { importLicenceSheets, licenceSheetUpload } from '../licence-import/licence-import.handler';
import { authenticate } from '../../../platform/auth';
import { authorize } from '../../../platform/rbac';
import { asyncHandler, validate } from '../../../platform/web';
import {
  getProfessionalLicence,
  listEmployeeProfessionalLicences,
  listProfessionalLicences,
  moveProfessionalLicence,
  openProfessionalLicence,
  updateProfessionalLicence,
} from './licence.controller';

export const buildSecurityProfessionalLicencesRouter = (): Router => {
  const router = Router();
  router.get(
    '/',
    authenticate,
    authorize('professionalLicence.view'),
    validate({ query: ListSecurityProfessionalLicencesQuerySchema }),
    asyncHandler(listProfessionalLicences),
  );
  // Before '/:id'.
  router.get(
    '/by-employee/:employeeId',
    authenticate,
    authorize('professionalLicence.view'),
    validate({ params: SecurityEmployeeIdParamSchema }),
    asyncHandler(listEmployeeProfessionalLicences),
  );
  router.post(
    '/',
    authenticate,
    authorize('professionalLicence.create'),
    validate({ body: OpenSecurityProfessionalLicenceSchema }),
    asyncHandler(openProfessionalLicence),
  );
  // «بيان كشف المزاولة», uploaded. ITS OWN KEY, not `create`: one upload writes across every branch
  // in the register at once, which is a different amount of authority from opening one cycle.
  // Declared before '/:id', as the register's other helpers are, and no `validate` because the body
  // is a multipart upload rather than JSON — `decisions` is checked inside the handler.
  router.post(
    '/import',
    authenticate,
    authorize('professionalLicence.import'),
    licenceSheetUpload(),
    asyncHandler(importLicenceSheets('practice')),
  );
  router.get(
    '/:id',
    authenticate,
    authorize('professionalLicence.view'),
    validate({ params: SecurityProfessionalLicenceIdParamSchema }),
    asyncHandler(getProfessionalLicence),
  );
  router.patch(
    '/:id',
    authenticate,
    authorize('professionalLicence.edit'),
    validate({
      params: SecurityProfessionalLicenceIdParamSchema,
      body: UpdateSecurityProfessionalLicenceSchema,
    }),
    asyncHandler(updateProfessionalLicence),
  );
  router.post(
    '/:id/move',
    authenticate,
    authorize('professionalLicence.edit'),
    validate({
      params: SecurityProfessionalLicenceIdParamSchema,
      body: MoveSecurityProfessionalLicenceSchema,
    }),
    asyncHandler(moveProfessionalLicence),
  );

  return router;
};
