// `/security/licence-relatives` — «نموذج اقارب طالب الترخيص» (SEC-2b, design §4.1).
//
// A GRANT OF ITS OWN, and that is the point of §4.1 point 2. `securityEmployee.view` opens a
// guard's security file; it does not open his sisters' husbands' identity-card numbers. Nothing
// here accepts that key.
//
// THE PRINT ROUTE CHAINS THE SENSITIVE KEY, as the licence letters' generate route chains
// `securityEmployee.viewSensitive`: the sheet carries every national ID in full, so producing one
// has to demand the key that unmasks them — otherwise the paper becomes the way to read what the
// screen would not show you. Chained rather than `authorizeAny`, and both are audited.
import { Router } from 'express';
import {
  SaveSecurityLicenceRelativesSchema,
  SecurityEmployeeIdParamSchema,
  SecurityLicenceRelativesQuerySchema,
} from '@ecms/contracts';
import { authenticate } from '../../../platform/auth';
import { authorize } from '../../../platform/rbac';
import { asyncHandler, validate } from '../../../platform/web';
import {
  getLicenceRelatives,
  printLicenceRelatives,
  saveLicenceRelatives,
} from './relatives.controller';

export const buildSecurityLicenceRelativesRouter = (): Router => {
  const router = Router();

  router.get(
    '/:employeeId',
    authenticate,
    authorize('licenceRelatives.view'),
    validate({ params: SecurityEmployeeIdParamSchema }),
    asyncHandler(getLicenceRelatives),
  );

  router.put(
    '/:employeeId',
    authenticate,
    authorize('licenceRelatives.edit'),
    validate({
      params: SecurityEmployeeIdParamSchema,
      body: SaveSecurityLicenceRelativesSchema,
      query: SecurityLicenceRelativesQuerySchema,
    }),
    asyncHandler(saveLicenceRelatives),
  );

  router.get(
    '/:employeeId/print',
    authenticate,
    authorize('licenceRelatives.view'),
    authorize('licenceRelatives.viewSensitive'),
    validate({ params: SecurityEmployeeIdParamSchema }),
    asyncHandler(printLicenceRelatives),
  );

  return router;
};
