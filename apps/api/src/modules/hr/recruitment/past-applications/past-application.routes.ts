// Router: authenticate → authorize → (multer) → validate → controller. Mounted under
// /api/v1/hr/past-applications.
import {
  Router,
  type NextFunction,
  type Request,
  type RequestHandler,
  type Response,
} from 'express';
import multer from 'multer';
import {
  ApplicationHistorySummaryQuerySchema,
  DecidePastApplicationSchema,
  ErrorCodes,
  ListPastApplicationsQuerySchema,
  PAST_APPLICATIONS_IMPORT_MAX_MB,
} from '@ecms/contracts';
import { AppError, ValidationError } from '../../../../shared/errors';
import { asyncHandler, validate } from '../../../../platform/web';
import { authenticate } from '../../../../platform/auth';
import { authorize } from '../../../../platform/rbac';
import { ApplicantIdParamSchema } from '../applicants/applicant.validation';
import {
  decidePastApplication,
  getApplicationHistory,
  getApplicationHistorySummaries,
  importPastApplications,
  listPastApplications,
  previewPastApplications,
} from './past-application.controller';

/** Held in memory, read once, and dropped: the sheet itself is never stored. */
const sheetUpload = (): RequestHandler => {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: PAST_APPLICATIONS_IMPORT_MAX_MB * 1024 * 1024, files: 1, fields: 1 },
  }).single('file');
  return (req: Request, res: Response, next: NextFunction): void => {
    upload(req, res, (error: unknown) => {
      if (error instanceof multer.MulterError) {
        next(
          error.code === 'LIMIT_FILE_SIZE'
            ? new AppError(
                ErrorCodes.FILE_TOO_LARGE,
                422,
                `File exceeds the ${String(PAST_APPLICATIONS_IMPORT_MAX_MB)} MB cap`,
              )
            : new ValidationError([
                { field: 'file', code: error.code, message: 'one sheet under "file"' },
              ]),
        );
        return;
      }
      next(error ?? undefined);
    });
  };
};

/** People's names and what became of them: nobody's to cache. */
const noStore: RequestHandler = (_req, res, next) => {
  res.setHeader('Cache-Control', 'private, no-store');
  next();
};

export const buildPastApplicationsRouter = (): Router => {
  const router = Router();
  router.use(noStore);

  router.get(
    '/',
    authenticate,
    authorize('applicant.view'),
    validate({ query: ListPastApplicationsQuerySchema }),
    asyncHandler(listPastApplications),
  );
  router.get(
    '/summaries',
    authenticate,
    authorize('applicant.view'),
    validate({ query: ApplicationHistorySummaryQuerySchema }),
    asyncHandler(getApplicationHistorySummaries),
  );
  router.get(
    '/applicants/:id',
    authenticate,
    authorize('applicant.view'),
    validate({ params: ApplicantIdParamSchema }),
    asyncHandler(getApplicationHistory),
  );
  router.post(
    '/import/preview',
    authenticate,
    authorize('applicant.importPast'),
    sheetUpload(),
    asyncHandler(previewPastApplications),
  );
  router.post(
    '/import',
    authenticate,
    authorize('applicant.importPast'),
    sheetUpload(),
    asyncHandler(importPastApplications),
  );
  router.post(
    '/:id/decision',
    authenticate,
    authorize('applicant.edit'),
    validate({ body: DecidePastApplicationSchema, params: ApplicantIdParamSchema }),
    asyncHandler(decidePastApplication),
  );
  return router;
};
