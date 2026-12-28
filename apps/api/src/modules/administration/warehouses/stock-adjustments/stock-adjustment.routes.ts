// Stock adjustments (P5 plan §4.1): `administrationStockAdjustment.view` reads the register, a record
// and its files, and `.approve` a record and its files, since whoever decides it sees all of it; its form
// is `.view`'s alone; `.create` writes a draft on a store of its reach, changes it, files its evidence,
// submits it, files the copy that was signed, and cancels it; `.approve`, or the platform's override,
// decides and returns. No route posts: the approval that settles the chain does. No adjustment is deleted:
// it ends in a terminal status, and each DELETE here takes a file's link off.
import { Router } from 'express';
import { z } from 'zod';
import {
  ADMINISTRATION_EVIDENCE_MAX_MB,
  ADMINISTRATION_SIGNED_PAPER_MAX_MB,
  AddAdministrationStockDocumentFileSchema,
  AdministrationStockDocumentFileVersionSchema,
  CancelAdministrationStockAdjustmentSchema,
  CreateAdministrationStockAdjustmentSchema,
  DecideAdministrationStockAdjustmentSchema,
  ListAdministrationStockAdjustmentsAwaitingDecisionQuerySchema,
  ListAdministrationStockAdjustmentsQuerySchema,
  PrintAdministrationStockDocumentSchema,
  ReturnAdministrationStockAdjustmentSchema,
  SubmitAdministrationStockAdjustmentSchema,
  UpdateAdministrationStockAdjustmentSchema,
  objectId,
} from '@ecms/contracts';
import { authenticate } from '../../../../platform/auth';
import { authorize, authorizeAny } from '../../../../platform/rbac';
import { asyncHandler, validate } from '../../../../platform/web';
import { multipartUpload } from '../../shared/file-upload';
import {
  addAdministrationStockAdjustmentAttachment,
  cancelAdministrationStockAdjustment,
  createAdministrationStockAdjustment,
  decideAdministrationStockAdjustment,
  fileAdministrationStockAdjustmentSignedCopy,
  getAdministrationStockAdjustment,
  getAdministrationStockAdjustmentAttachment,
  getAdministrationStockAdjustmentSignedCopy,
  listAdministrationStockAdjustments,
  listAdministrationStockAdjustmentsAwaitingDecision,
  printAdministrationStockAdjustment,
  removeAdministrationStockAdjustmentAttachment,
  returnAdministrationStockAdjustment,
  submitAdministrationStockAdjustment,
  updateAdministrationStockAdjustment,
  withdrawAdministrationStockAdjustmentSignedCopy,
} from './stock-adjustment.controller';

const IdParamSchema = z.object({ id: objectId() }).strict();
const AttachmentParamSchema = z.object({ id: objectId(), attachmentId: objectId() }).strict();

export const buildAdministrationStockAdjustmentsRouter = (): Router => {
  const router = Router();
  router.get(
    '/',
    authenticate,
    authorize('administrationStockAdjustment.view'),
    validate({ query: ListAdministrationStockAdjustmentsQuerySchema }),
    asyncHandler(listAdministrationStockAdjustments),
  );
  // A literal path is registered before '/:id', whose schema would otherwise read it as an id.
  router.get(
    '/awaiting-decision',
    authenticate,
    authorize('administrationStockAdjustment.approve'),
    validate({ query: ListAdministrationStockAdjustmentsAwaitingDecisionQuerySchema }),
    asyncHandler(listAdministrationStockAdjustmentsAwaitingDecision),
  );
  router.get(
    '/:id',
    authenticate,
    authorizeAny('administrationStockAdjustment.view', 'administrationStockAdjustment.approve'),
    validate({ params: IdParamSchema }),
    asyncHandler(getAdministrationStockAdjustment),
  );
  router.post(
    '/',
    authenticate,
    authorize('administrationStockAdjustment.create'),
    validate({ body: CreateAdministrationStockAdjustmentSchema }),
    asyncHandler(createAdministrationStockAdjustment),
  );
  router.patch(
    '/:id',
    authenticate,
    authorize('administrationStockAdjustment.create'),
    validate({ params: IdParamSchema, body: UpdateAdministrationStockAdjustmentSchema }),
    asyncHandler(updateAdministrationStockAdjustment),
  );
  router.post(
    '/:id/submit',
    authenticate,
    authorize('administrationStockAdjustment.create'),
    validate({ params: IdParamSchema, body: SubmitAdministrationStockAdjustmentSchema }),
    asyncHandler(submitAdministrationStockAdjustment),
  );
  router.post(
    '/:id/decide',
    authenticate,
    authorizeAny('administrationStockAdjustment.approve', 'approval.override'),
    validate({ params: IdParamSchema, body: DecideAdministrationStockAdjustmentSchema }),
    asyncHandler(decideAdministrationStockAdjustment),
  );
  router.post(
    '/:id/return',
    authenticate,
    authorizeAny('administrationStockAdjustment.approve', 'approval.override'),
    validate({ params: IdParamSchema, body: ReturnAdministrationStockAdjustmentSchema }),
    asyncHandler(returnAdministrationStockAdjustment),
  );
  router.post(
    '/:id/cancel',
    authenticate,
    authorize('administrationStockAdjustment.create'),
    validate({ params: IdParamSchema, body: CancelAdministrationStockAdjustmentSchema }),
    asyncHandler(cancelAdministrationStockAdjustment),
  );
  router.post(
    '/:id/print',
    authenticate,
    authorize('administrationStockAdjustment.view'),
    validate({ params: IdParamSchema, body: PrintAdministrationStockDocumentSchema }),
    asyncHandler(printAdministrationStockAdjustment),
  );
  // The multipart part comes first, so its text fields are the body the schema reads.
  router.post(
    '/:id/attachments',
    authenticate,
    authorize('administrationStockAdjustment.create'),
    multipartUpload(ADMINISTRATION_EVIDENCE_MAX_MB),
    validate({ params: IdParamSchema, body: AddAdministrationStockDocumentFileSchema }),
    asyncHandler(addAdministrationStockAdjustmentAttachment),
  );
  router.get(
    '/:id/attachments/:attachmentId',
    authenticate,
    authorizeAny('administrationStockAdjustment.view', 'administrationStockAdjustment.approve'),
    validate({ params: AttachmentParamSchema }),
    asyncHandler(getAdministrationStockAdjustmentAttachment),
  );
  router.delete(
    '/:id/attachments/:attachmentId',
    authenticate,
    authorize('administrationStockAdjustment.create'),
    validate({
      params: AttachmentParamSchema,
      query: AdministrationStockDocumentFileVersionSchema,
    }),
    asyncHandler(removeAdministrationStockAdjustmentAttachment),
  );
  router.get(
    '/:id/signed-copy',
    authenticate,
    authorizeAny('administrationStockAdjustment.view', 'administrationStockAdjustment.approve'),
    validate({ params: IdParamSchema }),
    asyncHandler(getAdministrationStockAdjustmentSignedCopy),
  );
  router.post(
    '/:id/signed-copy',
    authenticate,
    authorize('administrationStockAdjustment.create'),
    multipartUpload(ADMINISTRATION_SIGNED_PAPER_MAX_MB),
    validate({ params: IdParamSchema, body: AdministrationStockDocumentFileVersionSchema }),
    asyncHandler(fileAdministrationStockAdjustmentSignedCopy),
  );
  router.delete(
    '/:id/signed-copy',
    authenticate,
    authorize('administrationStockAdjustment.create'),
    validate({ params: IdParamSchema, query: AdministrationStockDocumentFileVersionSchema }),
    asyncHandler(withdrawAdministrationStockAdjustmentSignedCopy),
  );
  return router;
};
