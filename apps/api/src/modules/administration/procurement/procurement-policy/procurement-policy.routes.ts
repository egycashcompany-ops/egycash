// The procurement policy's routes (P3 plan §4.1): one policy, so no id. The read answers on the same
// key as the writes, and the service holds all three to organization scope (design §6.7). The
// signatories have a route of their own because they are platform settings, with no version.
import { Router } from 'express';
import {
  UpdateAdministrationProcurementPolicySchema,
  UpdateAdministrationSignatoriesSchema,
} from '@ecms/contracts';
import { authenticate } from '../../../../platform/auth';
import { authorize } from '../../../../platform/rbac';
import { asyncHandler, validate } from '../../../../platform/web';
import {
  getAdministrationProcurementPolicy,
  updateAdministrationProcurementPolicy,
  updateAdministrationSignatories,
} from './procurement-policy.controller';

export const buildAdministrationProcurementPolicyRouter = (): Router => {
  const router = Router();
  router.get(
    '/',
    authenticate,
    authorize('administrationProcurementPolicy.manage'),
    asyncHandler(getAdministrationProcurementPolicy),
  );
  router.patch(
    '/',
    authenticate,
    authorize('administrationProcurementPolicy.manage'),
    validate({ body: UpdateAdministrationProcurementPolicySchema }),
    asyncHandler(updateAdministrationProcurementPolicy),
  );
  router.patch(
    '/signatories',
    authenticate,
    authorize('administrationProcurementPolicy.manage'),
    validate({ body: UpdateAdministrationSignatoriesSchema }),
    asyncHandler(updateAdministrationSignatories),
  );
  return router;
};
