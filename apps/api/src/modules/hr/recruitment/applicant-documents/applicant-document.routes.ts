// Two routers, and they are two on purpose.
//
// The PORTAL router is mounted under the one prefix the applicant's write surface declares
// (`/hr/applicant-portal`), and not one of its paths names a person — see `portal-subject.ts`.
// The STAFF router is an ordinary HR surface behind ordinary permissions, and it is the only one
// that takes an `:applicantId`.
//
// Keeping them apart is what makes the confinement gate meaningful. One router that served both
// audiences would need a branch inside every handler asking "is this caller a candidate?", and
// that branch is exactly the thing that gets forgotten in the eleventh handler.
import {
  Router,
  type NextFunction,
  type Request,
  type RequestHandler,
  type Response,
} from 'express';
import multer from 'multer';
import {
  BulkDeleteApplicantFoldersSchema,
  DeleteApplicantFolderSchema,
  ErrorCodes,
  ListApplicantDocumentSetsQuerySchema,
  ListApplicantFoldersQuerySchema,
  ListApplicantDocumentTypesQuerySchema,
  ReviewApplicantDocumentSchema,
  UpdateApplicantDocumentTypeSchema,
  UploadApplicantDocumentSchema,
} from '@ecms/contracts';
import { AppError } from '../../../../shared/errors';
import { asyncHandler, validate } from '../../../../platform/web';
import { authenticate } from '../../../../platform/auth';
import { authorize } from '../../../../platform/rbac';
import {
  bulkDeleteApplicantFolders,
  deleteApplicantFolder,
  getApplicantDocuments,
  getMyDocuments,
  getMyStatus,
  listApplicantDocumentSets,
  staffPutApplicantDocument,
  staffRemoveApplicantDocument,
  staffReplaceApplicantCard,
  editApplicantCard,
  applicantCardHistory,
  restoreApplicantCard,
  swapApplicantCardSides,
  autoFixApplicantCard,
  cardAutoFixOverview,
  startCardAutoFixRun,
  stopCardAutoFixRun,
  listApplicantFolders,
  getApplicantFolder,
  listApplicantDocumentTypes,
  reviewApplicantDocument,
  submitMyDocument,
  updateApplicantDocumentType,
} from './applicant-document.controller';
import {
  ApplicantDocumentParamSchema,
  ApplicantDocumentTypeParamSchema,
  ApplicantCardSideParamSchema,
  ApplicantParamSchema,
  StaffDocumentBodySchema,
} from './applicant-document.validation';
import {
  EditNationalIdCardSchema,
  RestoreNationalIdCardSchema,
  SwapNationalIdCardSidesSchema,
} from '@ecms/contracts';

/** Outer multipart cap (first-line defence); the file category's `maxSizeMb` is authoritative. */
const DOCUMENT_MAX_MB = 15;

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

/**
 * The candidate's own surface. Mounted under `/hr/applicant-portal`.
 *
 * `authorize('applicantPortal.view')` and nothing narrower: the portal account carries exactly
 * that one permission, and what a candidate may reach is decided by the confinement surface plus
 * the session subject, not by minting a second key that would grant the same thing twice.
 */
export const buildApplicantPortalDocumentsRouter = (): Router => {
  const router = Router();

  router.get('/status', authenticate, authorize('applicantPortal.view'), asyncHandler(getMyStatus));
  router.get(
    '/documents',
    authenticate,
    authorize('applicantPortal.view'),
    asyncHandler(getMyDocuments),
  );
  // One route for the first upload AND the replacement — from where the candidate stands they are
  // the same act, and which write runs is the slot's business, not the URL's.
  router.post(
    '/documents',
    authenticate,
    authorize('applicantPortal.view'),
    multipartSingle(),
    validate({ body: UploadApplicantDocumentSchema }),
    asyncHandler(submitMyDocument),
  );

  return router;
};

/** HR's surface. Mounted under `/hr/applicant-documents`. */
export const buildApplicantDocumentsRouter = (): Router => {
  const router = Router();

  router.get(
    '/types',
    authenticate,
    authorize('applicantDocument.view'),
    validate({ query: ListApplicantDocumentTypesQuerySchema }),
    asyncHandler(listApplicantDocumentTypes),
  );
  router.patch(
    '/types/:id',
    authenticate,
    authorize('applicantDocumentType.manage'),
    validate({ body: UpdateApplicantDocumentTypeSchema, params: ApplicantDocumentTypeParamSchema }),
    asyncHandler(updateApplicantDocumentType),
  );
  router.get(
    '/',
    authenticate,
    authorize('applicantDocument.view'),
    validate({ query: ListApplicantDocumentSetsQuerySchema }),
    asyncHandler(listApplicantDocumentSets),
  );
  // «Fix every ID card photo» — one run over every card already on applicants' files, tidying each
  // like a new card is tidied when filed. Its own key: it changes the card of every applicant at once.
  // Before `/:applicantId`, so «cards» is never read as an id.
  router.get(
    '/cards/auto-fix',
    authenticate,
    authorize('applicantDocument.fixAllCards'),
    asyncHandler(cardAutoFixOverview),
  );
  router.post(
    '/cards/auto-fix',
    authenticate,
    authorize('applicantDocument.fixAllCards'),
    asyncHandler(startCardAutoFixRun),
  );
  router.post(
    '/cards/auto-fix/stop',
    authenticate,
    authorize('applicantDocument.fixAllCards'),
    asyncHandler(stopCardAutoFixRun),
  );
  // The folders view: everything kept for each applicant — their National-ID card (front, back,
  // face), HR's attachments and what they handed in. Before `/:applicantId`, which would
  // otherwise read «folders» as an id.
  router.get(
    '/folders',
    authenticate,
    authorize('applicantDocument.view'),
    validate({ query: ListApplicantFoldersQuerySchema }),
    asyncHandler(listApplicantFolders),
  );
  // Emptying folders. `/folders/bulk-delete` is a POST and `/folders/:applicantId` a DELETE, so
  // neither path can read the other's segment as an id — but the bulk route is declared first
  // anyway, because the next person to add a verb here will copy whatever is at the top.
  //
  // `applicantDocument.delete`, not `.review`: ruling on a document and emptying somebody's file
  // are different acts. A folder belonging to a hired applicant — or to one who is about to be —
  // is refused here by the service, whatever key the caller holds.
  router.post(
    '/folders/bulk-delete',
    authenticate,
    authorize('applicantDocument.delete'),
    validate({ body: BulkDeleteApplicantFoldersSchema }),
    asyncHandler(bulkDeleteApplicantFolders),
  );
  router.get(
    '/folders/:applicantId',
    authenticate,
    authorize('applicantDocument.view'),
    validate({ params: ApplicantParamSchema }),
    asyncHandler(getApplicantFolder),
  );
  // A body on a DELETE, as ten other routes in this codebase already do: the optional «withdraw
  // the application too» rides with the request rather than in the query string, where a reason of
  // up to five hundred characters does not belong.
  router.delete(
    '/folders/:applicantId',
    authenticate,
    authorize('applicantDocument.delete'),
    validate({ body: DeleteApplicantFolderSchema, params: ApplicantParamSchema }),
    asyncHandler(deleteApplicantFolder),
  );
  router.get(
    '/:applicantId',
    authenticate,
    authorize('applicantDocument.view'),
    validate({ params: ApplicantParamSchema }),
    asyncHandler(getApplicantDocuments),
  );
  router.post(
    '/:applicantId/documents/:typeId/review',
    authenticate,
    authorize('applicantDocument.review'),
    validate({ body: ReviewApplicantDocumentSchema, params: ApplicantDocumentParamSchema }),
    asyncHandler(reviewApplicantDocument),
  );
  // HR fixing a folder: a clearer copy of a paper, a paper taken out, a clearer card photo.
  router.post(
    '/:applicantId/documents/:typeId/file',
    authenticate,
    authorize('applicantDocument.review'),
    multipartSingle(),
    validate({ body: StaffDocumentBodySchema, params: ApplicantDocumentParamSchema }),
    asyncHandler(staffPutApplicantDocument),
  );
  router.delete(
    '/:applicantId/documents/:typeId',
    authenticate,
    authorize('applicantDocument.delete'),
    validate({ params: ApplicantDocumentParamSchema }),
    asyncHandler(staffRemoveApplicantDocument),
  );
  // The front and the back filed the wrong way round trade places. Before `/card/:side`, which
  // would read «swap» as a side.
  router.post(
    '/:applicantId/card/swap',
    authenticate,
    authorize('applicantDocument.review'),
    validate({ body: SwapNationalIdCardSidesSchema, params: ApplicantParamSchema }),
    asyncHandler(swapApplicantCardSides),
  );
  router.post(
    '/:applicantId/card/:side',
    authenticate,
    authorize('applicantDocument.review'),
    multipartSingle(),
    validate({ params: ApplicantCardSideParamSchema }),
    asyncHandler(staffReplaceApplicantCard),
  );
  // Rotate / crop a card image, its version history (who and when), and restoring a version.
  router.post(
    '/:applicantId/card/:side/edit',
    authenticate,
    authorize('applicantDocument.review'),
    multipartSingle(),
    validate({ body: EditNationalIdCardSchema, params: ApplicantCardSideParamSchema }),
    asyncHandler(editApplicantCard),
  );
  // «Fix automatically» on one card: the same key as rotating or cropping it by hand.
  router.post(
    '/:applicantId/card/:side/auto-fix',
    authenticate,
    authorize('applicantDocument.review'),
    validate({ params: ApplicantCardSideParamSchema }),
    asyncHandler(autoFixApplicantCard),
  );
  router.get(
    '/:applicantId/card/:side/history',
    authenticate,
    authorize('applicant.view'),
    validate({ params: ApplicantCardSideParamSchema }),
    asyncHandler(applicantCardHistory),
  );
  router.post(
    '/:applicantId/card/:side/restore',
    authenticate,
    authorize('applicantDocument.review'),
    validate({ body: RestoreNationalIdCardSchema, params: ApplicantCardSideParamSchema }),
    asyncHandler(restoreApplicantCard),
  );

  return router;
};
