// `/security/employee-documents` — «مستندات الموظف» on the security file (SEC-4).
//
// Router: authenticate → authorize → (multer for the upload) → validate → controller.
//
// ONE GRANT EACH, and no national-ID gate. The licence letters chain `securityEmployee.viewSensitive`
// because a letter prints fourteen unmasked digits; this screen prints no digits at all — it lists
// paper NAMES and hands the bytes to the platform's own file route, which applies its own rule to
// them. A second gate here would be a gate on nothing.
//
// THE UPLOAD IS A POST TO THE EMPLOYEE, not to a document id, because the caller does not know one:
// HR owns the set and may not even have opened it yet. The type key in the body says which paper.
import {
  Router,
  type NextFunction,
  type Request,
  type RequestHandler,
  type Response,
} from 'express';
import multer from 'multer';
import {
  ErrorCodes,
  SecurityEmployeeIdParamSchema,
  UploadSecurityEmployeeDocumentSchema,
} from '@ecms/contracts';
import { authenticate } from '../../../platform/auth';
import { authorize } from '../../../platform/rbac';
import { asyncHandler, validate } from '../../../platform/web';
import { AppError } from '../../../shared/errors';
import {
  getSecurityEmployeeDocuments,
  uploadSecurityEmployeeDocument,
} from './document.controller';

/**
 * Outer multipart cap, matching HR's own route for the same papers.
 *
 * It is the FIRST-LINE defence only: the file category HR files these under is PDF-only with a
 * 20 MB cap, and that is the authoritative rule. Capping lower here than HR does would refuse a
 * paper HR itself would accept, which is the one thing a second door onto the same store must
 * not do.
 */
const DOCUMENT_MAX_MB = 25;

const multipartSingle = (): RequestHandler => {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: DOCUMENT_MAX_MB * 1024 * 1024, files: 1 },
  }).single('file');
  return (req: Request, res: Response, next: NextFunction): void => {
    upload(req, res, (error: unknown) => {
      if (error === undefined || error === null) {
        next();
        return;
      }
      if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
        next(
          new AppError(
            ErrorCodes.FILE_TOO_LARGE,
            422,
            `File exceeds the ${DOCUMENT_MAX_MB} MB cap`,
          ),
        );
        return;
      }
      next(error);
    });
  };
};

export const buildSecurityEmployeeDocumentsRouter = (): Router => {
  const router = Router();

  router.get(
    '/:employeeId',
    authenticate,
    authorize('employeeDocument.view'),
    validate({ params: SecurityEmployeeIdParamSchema }),
    asyncHandler(getSecurityEmployeeDocuments),
  );

  router.post(
    '/:employeeId',
    authenticate,
    authorize('employeeDocument.upload'),
    multipartSingle(),
    validate({ params: SecurityEmployeeIdParamSchema, body: UploadSecurityEmployeeDocumentSchema }),
    asyncHandler(uploadSecurityEmployeeDocument),
  );

  return router;
};
