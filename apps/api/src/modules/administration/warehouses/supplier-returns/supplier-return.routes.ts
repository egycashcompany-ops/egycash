// Supplier returns (P5 plan §4.1): `administrationSupplierReturn.view` reads the register, a record and its
// files, and prints the form of a posted one, within its branch; `administrationSupplierReturn.create`
// writes a draft on a posted receipt of a branch it reaches, changes it, files its evidence, posts it, files
// the copy of its form that was signed, and cancels a draft. What a receipt has left to return is the
// receipts' own route. No return is deleted: it ends in a terminal status, and each DELETE here takes a
// file's link off.
import { Router } from 'express';
import { z } from 'zod';
import {
  ADMINISTRATION_EVIDENCE_MAX_MB,
  ADMINISTRATION_SIGNED_PAPER_MAX_MB,
  AddAdministrationStockDocumentFileSchema,
  AdministrationStockDocumentFileVersionSchema,
  CancelAdministrationStockDocumentSchema,
  CreateAdministrationSupplierReturnSchema,
  ListAdministrationSupplierReturnsQuerySchema,
  PostAdministrationStockDocumentSchema,
  PrintAdministrationStockDocumentSchema,
  UpdateAdministrationSupplierReturnSchema,
  objectId,
} from '@ecms/contracts';
import { authenticate } from '../../../../platform/auth';
import { authorize } from '../../../../platform/rbac';
import { asyncHandler, validate } from '../../../../platform/web';
import { multipartUpload } from '../../shared/file-upload';
import {
  addAdministrationSupplierReturnAttachment,
  cancelAdministrationSupplierReturn,
  createAdministrationSupplierReturn,
  fileAdministrationSupplierReturnSignedCopy,
  getAdministrationSupplierReturn,
  getAdministrationSupplierReturnAttachment,
  getAdministrationSupplierReturnSignedCopy,
  listAdministrationSupplierReturns,
  postAdministrationSupplierReturn,
  printAdministrationSupplierReturn,
  removeAdministrationSupplierReturnAttachment,
  updateAdministrationSupplierReturn,
  withdrawAdministrationSupplierReturnSignedCopy,
} from './supplier-return.controller';

const IdParamSchema = z.object({ id: objectId() }).strict();
const AttachmentParamSchema = z.object({ id: objectId(), attachmentId: objectId() }).strict();

export const buildAdministrationSupplierReturnsRouter = (): Router => {
  const router = Router();
  router.get(
    '/',
    authenticate,
    authorize('administrationSupplierReturn.view'),
    validate({ query: ListAdministrationSupplierReturnsQuerySchema }),
    asyncHandler(listAdministrationSupplierReturns),
  );
  router.get(
    '/:id',
    authenticate,
    authorize('administrationSupplierReturn.view'),
    validate({ params: IdParamSchema }),
    asyncHandler(getAdministrationSupplierReturn),
  );
  router.post(
    '/',
    authenticate,
    authorize('administrationSupplierReturn.create'),
    validate({ body: CreateAdministrationSupplierReturnSchema }),
    asyncHandler(createAdministrationSupplierReturn),
  );
  router.patch(
    '/:id',
    authenticate,
    authorize('administrationSupplierReturn.create'),
    validate({ params: IdParamSchema, body: UpdateAdministrationSupplierReturnSchema }),
    asyncHandler(updateAdministrationSupplierReturn),
  );
  router.post(
    '/:id/post',
    authenticate,
    authorize('administrationSupplierReturn.create'),
    validate({ params: IdParamSchema, body: PostAdministrationStockDocumentSchema }),
    asyncHandler(postAdministrationSupplierReturn),
  );
  router.post(
    '/:id/cancel',
    authenticate,
    authorize('administrationSupplierReturn.create'),
    validate({ params: IdParamSchema, body: CancelAdministrationStockDocumentSchema }),
    asyncHandler(cancelAdministrationSupplierReturn),
  );
  router.post(
    '/:id/print',
    authenticate,
    authorize('administrationSupplierReturn.view'),
    validate({ params: IdParamSchema, body: PrintAdministrationStockDocumentSchema }),
    asyncHandler(printAdministrationSupplierReturn),
  );
  // The multipart part comes first, so its text fields are the body the schema reads.
  router.post(
    '/:id/attachments',
    authenticate,
    authorize('administrationSupplierReturn.create'),
    multipartUpload(ADMINISTRATION_EVIDENCE_MAX_MB),
    validate({ params: IdParamSchema, body: AddAdministrationStockDocumentFileSchema }),
    asyncHandler(addAdministrationSupplierReturnAttachment),
  );
  router.get(
    '/:id/attachments/:attachmentId',
    authenticate,
    authorize('administrationSupplierReturn.view'),
    validate({ params: AttachmentParamSchema }),
    asyncHandler(getAdministrationSupplierReturnAttachment),
  );
  router.delete(
    '/:id/attachments/:attachmentId',
    authenticate,
    authorize('administrationSupplierReturn.create'),
    validate({
      params: AttachmentParamSchema,
      query: AdministrationStockDocumentFileVersionSchema,
    }),
    asyncHandler(removeAdministrationSupplierReturnAttachment),
  );
  router.get(
    '/:id/signed-copy',
    authenticate,
    authorize('administrationSupplierReturn.view'),
    validate({ params: IdParamSchema }),
    asyncHandler(getAdministrationSupplierReturnSignedCopy),
  );
  router.post(
    '/:id/signed-copy',
    authenticate,
    authorize('administrationSupplierReturn.create'),
    multipartUpload(ADMINISTRATION_SIGNED_PAPER_MAX_MB),
    validate({ params: IdParamSchema, body: AdministrationStockDocumentFileVersionSchema }),
    asyncHandler(fileAdministrationSupplierReturnSignedCopy),
  );
  router.delete(
    '/:id/signed-copy',
    authenticate,
    authorize('administrationSupplierReturn.create'),
    validate({ params: IdParamSchema, query: AdministrationStockDocumentFileVersionSchema }),
    asyncHandler(withdrawAdministrationSupplierReturnSignedCopy),
  );
  return router;
};
