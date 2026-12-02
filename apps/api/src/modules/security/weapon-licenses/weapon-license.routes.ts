// `/security/weapon-licenses` — «رخص السلاح» (SEC-3, ADR-042).
//
// The first router in this module that WRITES. Four keys rather than one: the register is read by
// whoever keeps the security file, and a licence is filed, corrected and withdrawn by whoever is
// trusted with the weapon register — which the company may well decide is a smaller group.
//
// `/by-employee/:employeeId` sits before `/:id` as every literal segment must, so an employee id
// is never read as a licence id.
import { Router } from 'express';
import {
  CreateSecurityWeaponLicenseSchema,
  ListSecurityWeaponLicensesQuerySchema,
  SecurityEmployeeIdParamSchema,
  UpdateSecurityWeaponLicenseSchema,
  SecurityWeaponLicenseIdParamSchema,
} from '@ecms/contracts';
import { authenticate } from '../../../platform/auth';
import { authorize } from '../../../platform/rbac';
import { asyncHandler, validate } from '../../../platform/web';
import {
  createWeaponLicense,
  deleteWeaponLicense,
  getWeaponLicense,
  listEmployeeWeaponLicenses,
  listWeaponLicenses,
  updateWeaponLicense,
} from './weapon-license.controller';

export const buildSecurityWeaponLicensesRouter = (): Router => {
  const router = Router();
  router.get(
    '/',
    authenticate,
    authorize('weaponLicense.view'),
    validate({ query: ListSecurityWeaponLicensesQuerySchema }),
    asyncHandler(listWeaponLicenses),
  );
  // Before '/:id'.
  router.get(
    '/by-employee/:employeeId',
    authenticate,
    authorize('weaponLicense.view'),
    validate({ params: SecurityEmployeeIdParamSchema }),
    asyncHandler(listEmployeeWeaponLicenses),
  );
  router.post(
    '/',
    authenticate,
    authorize('weaponLicense.create'),
    validate({ body: CreateSecurityWeaponLicenseSchema }),
    asyncHandler(createWeaponLicense),
  );
  router.get(
    '/:id',
    authenticate,
    authorize('weaponLicense.view'),
    validate({ params: SecurityWeaponLicenseIdParamSchema }),
    asyncHandler(getWeaponLicense),
  );
  router.patch(
    '/:id',
    authenticate,
    authorize('weaponLicense.edit'),
    validate({
      body: UpdateSecurityWeaponLicenseSchema,
      params: SecurityWeaponLicenseIdParamSchema,
    }),
    asyncHandler(updateWeaponLicense),
  );
  router.delete(
    '/:id',
    authenticate,
    authorize('weaponLicense.delete'),
    validate({ params: SecurityWeaponLicenseIdParamSchema }),
    asyncHandler(deleteWeaponLicense),
  );
  return router;
};
