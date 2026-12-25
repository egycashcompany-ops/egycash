// Stock adjustments (P5 plan §4.1): `administrationStockAdjustment.view` reads the register, a record
// and its evidence; `.create` writes a draft on a store of its reach, changes it, files its evidence and
// cancels it. No adjustment is deleted: it ends in a terminal status, and the one DELETE here takes a
// file's link off a draft.
import { Router } from 'express';
import { z } from 'zod';
import {
  ADMINISTRATION_EVIDENCE_MAX_MB,
  AddAdministrationStockDocumentFileSchema,
  AdministrationStockDocumentFileVersionSchema,
  CancelAdministrationStockAdjustmentSchema,
  CreateAdministrationStockAdjustmentSchema,
  ListAdministrationStockAdjustmentsQuerySchema,
  UpdateAdministrationStockAdjustmentSchema,
  objectId,
} from '@ecms/contracts';
import { authenticate } from '../../../../platform/auth';
import { authorize } from '../../../../platform/rbac';
import { asyncHandler, validate } from '../../../../platform/web';
import { multipartUpload } from '../../shared/file-upload';
import {
  addAdministrationStockAdjustmentAttachment,
  cancelAdministrationStockAdjustment,
  createAdministrationStockAdjustment,
  getAdministrationStockAdjustment,
  getAdministrationStockAdjustmentAttachment,
  listAdministrationStockAdjustments,
  removeAdministrationStockAdjustmentAttachment,
  updateAdministrationStockAdjustment,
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
  router.get(
    '/:id',
    authenticate,
    authorize('administrationStockAdjustment.view'),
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
    '/:id/cancel',
    authenticate,
    authorize('administrationStockAdjustment.create'),
    validate({ params: IdParamSchema, body: CancelAdministrationStockAdjustmentSchema }),
    asyncHandler(cancelAdministrationStockAdjustment),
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
    authorize('administrationStockAdjustment.view'),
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
  return router;
};
