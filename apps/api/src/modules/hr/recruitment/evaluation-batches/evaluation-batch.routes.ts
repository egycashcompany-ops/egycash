// Router: authenticate → (multer for uploads) → validate → controller. Mounted by the HR manifest
// under /api/v1/hr. Uses the platform web kit so the module never imports infrastructure directly.
//
// There is deliberately no `authorize()` here: a batch's permission resource is a property of its
// PHASE (RW7), which is only known once the request's batch or `phaseId` is resolved. Every
// handler performs that check first — see `evaluation-batch.access.ts`.
import {
  Router,
  type NextFunction,
  type Request,
  type RequestHandler,
  type Response,
} from 'express';
import multer from 'multer';
import { ErrorCodes } from '@ecms/contracts';
import { AppError } from '../../../../shared/errors';
import { asyncHandler, validate } from '../../../../platform/web';
import { authenticate } from '../../../../platform/auth';
import {
  addEvaluationBatchItems,
  addEvaluationBatchManualEntry,
  listEvaluationBatchManualEntryActivity,
  listEvaluationBatchMissingCards,
  removeEvaluationBatchManualEntry,
  bulkEvaluationBatchItems,
  bulkEvaluationBatches,
  cancelEvaluationBatch,
  closeEvaluationBatch,
  createEvaluationBatch,
  decideEvaluationBatchItem,
  getEvaluationBatch,
  issueEvaluationBatch,
  listBatchCandidates,
  listEvaluationBatches,
  removeEvaluationBatchItem,
  retryEvaluationBatchPackage,
  previewEvaluationBatch,
  reopenEvaluationBatch,
  cutEvaluationBatchManualCard,
  setEvaluationBatchItemAddress,
  setEvaluationBatchItemMotherName,
  updateEvaluationBatch,
  uploadEvaluationBatchResult,
  voidEvaluationBatchItem,
} from './evaluation-batch.controller';
import {
  AddBatchItemsSchema,
  AddBatchManualEntrySchema,
  RemoveBatchManualEntrySchema,
  EvaluationBatchEntryParamSchema,
  BulkBatchItemsSchema,
  BulkEvaluationBatchesSchema,
  CancelEvaluationBatchSchema,
  CloseEvaluationBatchSchema,
  CreateEvaluationBatchSchema,
  DecideBatchItemSchema,
  EvaluationBatchIdParamSchema,
  EvaluationBatchItemParamSchema,
  IssueEvaluationBatchSchema,
  ReopenEvaluationBatchSchema,
  ListBatchCandidatesQuerySchema,
  ListEvaluationBatchesQuerySchema,
  RemoveBatchItemSchema,
  SetBatchItemAddressSchema,
  SetBatchItemMotherNameSchema,
  UpdateEvaluationBatchSchema,
  UploadBatchResultSchema,
  VoidBatchItemSchema,
} from './evaluation-batch.validation';

/** Outer multipart cap (first-line defence); the file category's `maxSizeMb` is authoritative. */
const RESULT_MAX_MB = 25;

const multipartSingle = (): RequestHandler => {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: RESULT_MAX_MB * 1024 * 1024, files: 1 },
  }).single('file');
  return (req: Request, res: Response, next: NextFunction): void => {
    upload(req, res, (error: unknown) => {
      if (error === undefined || error === null) {
        next();
        return;
      }
      if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
        next(
          new AppError(ErrorCodes.FILE_TOO_LARGE, 422, `File exceeds the ${RESULT_MAX_MB} MB cap`),
        );
        return;
      }
      next(error);
    });
  };
};

export const buildEvaluationBatchesRouter = (): Router => {
  const router = Router();

  router.get(
    '/',
    authenticate,
    validate({ query: ListEvaluationBatchesQuerySchema }),
    asyncHandler(listEvaluationBatches),
  );
  router.post(
    '/',
    authenticate,
    validate({ body: CreateEvaluationBatchSchema }),
    asyncHandler(createEvaluationBatch),
  );
  // Static paths are declared before `/:id` so they are never swallowed by the id route.
  router.get(
    '/candidates',
    authenticate,
    validate({ query: ListBatchCandidatesQuerySchema }),
    asyncHandler(listBatchCandidates),
  );
  router.post(
    '/bulk',
    authenticate,
    validate({ body: BulkEvaluationBatchesSchema }),
    asyncHandler(bulkEvaluationBatches),
  );

  router.get(
    '/:id',
    authenticate,
    validate({ params: EvaluationBatchIdParamSchema }),
    asyncHandler(getEvaluationBatch),
  );
  // «بيانات ناقصة» on a security check: who has no National-ID card front on file.
  router.get(
    '/:id/missing-cards',
    authenticate,
    validate({ params: EvaluationBatchIdParamSchema }),
    asyncHandler(listEvaluationBatchMissingCards),
  );
  // «معاينة الكشف» — the list (or cards) PDF as it would print right now; never stored.
  router.get(
    '/:id/preview',
    authenticate,
    validate({ params: EvaluationBatchIdParamSchema }),
    asyncHandler(previewEvaluationBatch),
  );
  router.patch(
    '/:id',
    authenticate,
    validate({ body: UpdateEvaluationBatchSchema, params: EvaluationBatchIdParamSchema }),
    asyncHandler(updateEvaluationBatch),
  );
  router.post(
    '/:id/items',
    authenticate,
    validate({ body: AddBatchItemsSchema, params: EvaluationBatchIdParamSchema }),
    asyncHandler(addEvaluationBatchItems),
  );
  router.post(
    '/:id/items/bulk',
    authenticate,
    validate({ body: BulkBatchItemsSchema, params: EvaluationBatchIdParamSchema }),
    asyncHandler(bulkEvaluationBatchItems),
  );
  router.delete(
    '/:id/items/:applicantId',
    authenticate,
    validate({ body: RemoveBatchItemSchema, params: EvaluationBatchItemParamSchema }),
    asyncHandler(removeEvaluationBatchItem),
  );
  router.post(
    '/:id/issue',
    authenticate,
    validate({ body: IssueEvaluationBatchSchema, params: EvaluationBatchIdParamSchema }),
    asyncHandler(issueEvaluationBatch),
  );
  // «إرجاع إلى مسودة» — an issued batch back to draft; Super Admin only (the controller).
  router.post(
    '/:id/reopen',
    authenticate,
    validate({ body: ReopenEvaluationBatchSchema, params: EvaluationBatchIdParamSchema }),
    asyncHandler(reopenEvaluationBatch),
  );
  router.post(
    '/:id/package/retry',
    authenticate,
    validate({ params: EvaluationBatchIdParamSchema }),
    asyncHandler(retryEvaluationBatchPackage),
  );
  router.post(
    '/:id/results',
    authenticate,
    multipartSingle(),
    validate({ body: UploadBatchResultSchema, params: EvaluationBatchIdParamSchema }),
    asyncHandler(uploadEvaluationBatchResult),
  );
  router.patch(
    '/:id/items/:applicantId/decision',
    authenticate,
    validate({ body: DecideBatchItemSchema, params: EvaluationBatchItemParamSchema }),
    asyncHandler(decideEvaluationBatchItem),
  );
  // «بيانات ناقصة» — a member's missing address, saved on the applicant file and this item.
  router.patch(
    '/:id/items/:applicantId/address',
    authenticate,
    validate({ body: SetBatchItemAddressSchema, params: EvaluationBatchItemParamSchema }),
    asyncHandler(setEvaluationBatchItemAddress),
  );
  // The security-check form's mother's name, for this one item only (the applicant is untouched).
  router.patch(
    '/:id/items/:applicantId/mother-name',
    authenticate,
    validate({ body: SetBatchItemMotherNameSchema, params: EvaluationBatchItemParamSchema }),
    asyncHandler(setEvaluationBatchItemMotherName),
  );
  router.post(
    '/:id/items/:applicantId/void',
    authenticate,
    validate({ body: VoidBatchItemSchema, params: EvaluationBatchItemParamSchema }),
    asyncHandler(voidEvaluationBatchItem),
  );
  // A person added by hand to ONE security-check list (multipart: `file` = the card front). Adding
  // and removing need `securityCheck.addToList` on top of managing the batch (the controller).
  // «السجل» of the list: who added, removed or opened the card of whom.
  router.get(
    '/:id/manual-entries/activity',
    authenticate,
    validate({ params: EvaluationBatchIdParamSchema }),
    asyncHandler(listEvaluationBatchManualEntryActivity),
  );
  // «تصحيح الصورة»: the picked card photo, cut and stood upright, sent back — nothing is saved.
  router.post(
    '/:id/manual-entries/card-cut',
    authenticate,
    multipartSingle(),
    validate({ params: EvaluationBatchIdParamSchema }),
    asyncHandler(cutEvaluationBatchManualCard),
  );
  router.post(
    '/:id/manual-entries',
    authenticate,
    multipartSingle(),
    validate({ body: AddBatchManualEntrySchema, params: EvaluationBatchIdParamSchema }),
    asyncHandler(addEvaluationBatchManualEntry),
  );
  router.delete(
    '/:id/manual-entries/:entryId',
    authenticate,
    validate({ body: RemoveBatchManualEntrySchema, params: EvaluationBatchEntryParamSchema }),
    asyncHandler(removeEvaluationBatchManualEntry),
  );
  router.post(
    '/:id/close',
    authenticate,
    validate({ body: CloseEvaluationBatchSchema, params: EvaluationBatchIdParamSchema }),
    asyncHandler(closeEvaluationBatch),
  );
  router.post(
    '/:id/cancel',
    authenticate,
    validate({ body: CancelEvaluationBatchSchema, params: EvaluationBatchIdParamSchema }),
    asyncHandler(cancelEvaluationBatch),
  );

  return router;
};
