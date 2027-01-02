// Stock returns (P6 plan §4.1): `administrationStockReturn.view` reads the register, a record and its files,
// and prints its form, within its branch; `administrationStockReturn.create` writes a draft on a posted issue
// of a branch it reaches, changes it, files its evidence, posts it, cancels it and files its signed copy. What
// may still come back of an issue is the issues' own route. No return is deleted: it ends in a terminal
// status, and the DELETEs here take a file's link off.
import { Router } from 'express';
import { z } from 'zod';
import {
  ADMINISTRATION_EVIDENCE_MAX_MB,
  ADMINISTRATION_SIGNED_PAPER_MAX_MB,
  AddAdministrationStockDocumentFileSchema,
  AdministrationStockDocumentFileVersionSchema,
  CancelAdministrationStockDocumentSchema,
  CreateAdministrationStockReturnSchema,
  ListAdministrationStockReturnsQuerySchema,
  PostAdministrationStockDocumentSchema,
  PrintAdministrationStockDocumentSchema,
  UpdateAdministrationStockReturnSchema,
  objectId,
} from '@ecms/contracts';
import { authenticate } from '../../../../platform/auth';
import { authorize } from '../../../../platform/rbac';
import { asyncHandler, validate } from '../../../../platform/web';
import { multipartUpload } from '../../shared/file-upload';
import {
  addAdministrationStockReturnAttachment,
  cancelAdministrationStockReturn,
  createAdministrationStockReturn,
  fileAdministrationStockReturnSignedCopy,
  getAdministrationStockReturn,
  getAdministrationStockReturnAttachment,
  getAdministrationStockReturnSignedCopy,
  listAdministrationStockReturns,
  postAdministrationStockReturn,
  printAdministrationStockReturn,
  removeAdministrationStockReturnAttachment,
  updateAdministrationStockReturn,
  withdrawAdministrationStockReturnSignedCopy,
} from './stock-return.controller';

const IdParamSchema = z.object({ id: objectId() }).strict();
const AttachmentParamSchema = z.object({ id: objectId(), attachmentId: objectId() }).strict();

export const buildAdministrationStockReturnsRouter = (): Router => {
  const router = Router();
  router.get(
    '/',
    authenticate,
    authorize('administrationStockReturn.view'),
    validate({ query: ListAdministrationStockReturnsQuerySchema }),
    asyncHandler(listAdministrationStockReturns),
  );
  router.get(
    '/:id',
    authenticate,
    authorize('administrationStockReturn.view'),
    validate({ params: IdParamSchema }),
    asyncHandler(getAdministrationStockReturn),
  );
  router.post(
    '/',
    authenticate,
    authorize('administrationStockReturn.create'),
    validate({ body: CreateAdministrationStockReturnSchema }),
    asyncHandler(createAdministrationStockReturn),
  );
  router.patch(
    '/:id',
    authenticate,
    authorize('administrationStockReturn.create'),
    validate({ params: IdParamSchema, body: UpdateAdministrationStockReturnSchema }),
    asyncHandler(updateAdministrationStockReturn),
  );
  router.post(
    '/:id/post',
    authenticate,
    authorize('administrationStockReturn.create'),
    validate({ params: IdParamSchema, body: PostAdministrationStockDocumentSchema }),
    asyncHandler(postAdministrationStockReturn),
  );
  router.post(
    '/:id/cancel',
    authenticate,
    authorize('administrationStockReturn.create'),
    validate({ params: IdParamSchema, body: CancelAdministrationStockDocumentSchema }),
    asyncHandler(cancelAdministrationStockReturn),
  );
  // Its form, for whoever reads it: nothing is counted, so no key of its own stands on it.
  router.post(
    '/:id/print',
    authenticate,
    authorize('administrationStockReturn.view'),
    validate({ params: IdParamSchema, body: PrintAdministrationStockDocumentSchema }),
    asyncHandler(printAdministrationStockReturn),
  );
  // The multipart part comes first, so its text fields are the body the schema reads.
  router.post(
    '/:id/attachments',
    authenticate,
    authorize('administrationStockReturn.create'),
    multipartUpload(ADMINISTRATION_EVIDENCE_MAX_MB),
    validate({ params: IdParamSchema, body: AddAdministrationStockDocumentFileSchema }),
    asyncHandler(addAdministrationStockReturnAttachment),
  );
  router.get(
    '/:id/attachments/:attachmentId',
    authenticate,
    authorize('administrationStockReturn.view'),
    validate({ params: AttachmentParamSchema }),
    asyncHandler(getAdministrationStockReturnAttachment),
  );
  router.delete(
    '/:id/attachments/:attachmentId',
    authenticate,
    authorize('administrationStockReturn.create'),
    validate({
      params: AttachmentParamSchema,
      query: AdministrationStockDocumentFileVersionSchema,
    }),
    asyncHandler(removeAdministrationStockReturnAttachment),
  );
  router.get(
    '/:id/signed-copy',
    authenticate,
    authorize('administrationStockReturn.view'),
    validate({ params: IdParamSchema }),
    asyncHandler(getAdministrationStockReturnSignedCopy),
  );
  router.post(
    '/:id/signed-copy',
    authenticate,
    authorize('administrationStockReturn.create'),
    multipartUpload(ADMINISTRATION_SIGNED_PAPER_MAX_MB),
    validate({ params: IdParamSchema, body: AdministrationStockDocumentFileVersionSchema }),
    asyncHandler(fileAdministrationStockReturnSignedCopy),
  );
  router.delete(
    '/:id/signed-copy',
    authenticate,
    authorize('administrationStockReturn.create'),
    validate({ params: IdParamSchema, query: AdministrationStockDocumentFileVersionSchema }),
    asyncHandler(withdrawAdministrationStockReturnSignedCopy),
  );
  return router;
};
