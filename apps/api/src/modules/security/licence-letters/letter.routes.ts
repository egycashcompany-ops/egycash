// `/security/licence-letters` — the professional-licence packet's four letters (SEC-2a).
//
// TWO GRANTS ON THE WRITE, chained. `securityLicenceLetter.generate` says who may produce a
// letter; `securityEmployee.viewSensitive` is the national-ID gate (Security Architecture §3), and
// a letter prints fourteen unmasked digits for every person it names. Chained rather than
// `authorizeAny`, exactly as `/operations/crew-board/attendance` chains HR's `attendance.view`:
// this endpoint surfaces a gated column, and it must not become the way to read it without the
// grant.
//
// The READ needs only the letter's own `view`: a stored letter is a record of a request the
// company made, and its rows are the snapshot that was printed — which is why the register's own
// screen shows the codes and names and leaves the digits to the file itself.
import { Router } from 'express';
import {
  GenerateSecurityLicenceLetterSchema,
  ListSecurityLicenceLettersQuerySchema,
  SecurityLicenceLetterIdParamSchema,
} from '@ecms/contracts';
import { authenticate } from '../../../platform/auth';
import { authorize } from '../../../platform/rbac';
import { asyncHandler, validate } from '../../../platform/web';
import {
  generateLicenceLetter,
  getLicenceLetter,
  listLicenceLetters,
  printLicenceLetter,
} from './letter.controller';

export const buildSecurityLicenceLettersRouter = (): Router => {
  const router = Router();
  router.get(
    '/',
    authenticate,
    authorize('securityLicenceLetter.view'),
    validate({ query: ListSecurityLicenceLettersQuerySchema }),
    asyncHandler(listLicenceLetters),
  );
  router.post(
    '/',
    authenticate,
    authorize('securityLicenceLetter.generate'),
    authorize('securityEmployee.viewSensitive'),
    validate({ body: GenerateSecurityLicenceLetterSchema }),
    asyncHandler(generateLicenceLetter),
  );
  router.get(
    '/:id',
    authenticate,
    authorize('securityLicenceLetter.view'),
    validate({ params: SecurityLicenceLetterIdParamSchema }),
    asyncHandler(getLicenceLetter),
  );
  router.get(
    '/:id/print',
    authenticate,
    authorize('securityLicenceLetter.view'),
    validate({ params: SecurityLicenceLetterIdParamSchema }),
    asyncHandler(printLicenceLetter),
  );

  return router;
};
