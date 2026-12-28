// Opening balances (P5 plan §4.1): `administrationStock.view` reads the register, a record and its files,
// within its branch; `administrationStock.openBalance` writes a draft on any store, changes it, files its
// evidence, posts it and cancels it, and counts at the company's level alone, which the service asks. Whoever
// wrote or edited one does not post it. No opening is deleted: it ends in a terminal status, and the DELETE
// here takes a file's link off.
import { Router } from 'express';
import { z } from 'zod';
import {
  ADMINISTRATION_EVIDENCE_MAX_MB,
  AddAdministrationStockDocumentFileSchema,
  AdministrationStockDocumentFileVersionSchema,
  CancelAdministrationStockDocumentSchema,
  CreateAdministrationOpeningBalanceSchema,
  ListAdministrationOpeningBalancesQuerySchema,
  PostAdministrationStockDocumentSchema,
  UpdateAdministrationOpeningBalanceSchema,
  objectId,
} from '@ecms/contracts';
import { authenticate } from '../../../../platform/auth';
import { authorize } from '../../../../platform/rbac';
import { asyncHandler, validate } from '../../../../platform/web';
import { multipartUpload } from '../../shared/file-upload';
import {
  addAdministrationOpeningBalanceAttachment,
  cancelAdministrationOpeningBalance,
  createAdministrationOpeningBalance,
  getAdministrationOpeningBalance,
  getAdministrationOpeningBalanceAttachment,
  listAdministrationOpeningBalances,
  postAdministrationOpeningBalance,
  removeAdministrationOpeningBalanceAttachment,
  updateAdministrationOpeningBalance,
} from './opening-balance.controller';

const IdParamSchema = z.object({ id: objectId() }).strict();
const AttachmentParamSchema = z.object({ id: objectId(), attachmentId: objectId() }).strict();

export const buildAdministrationOpeningBalancesRouter = (): Router => {
  const router = Router();
  router.get(
    '/',
    authenticate,
    authorize('administrationStock.view'),
    validate({ query: ListAdministrationOpeningBalancesQuerySchema }),
    asyncHandler(listAdministrationOpeningBalances),
  );
  router.get(
    '/:id',
    authenticate,
    authorize('administrationStock.view'),
    validate({ params: IdParamSchema }),
    asyncHandler(getAdministrationOpeningBalance),
  );
  router.post(
    '/',
    authenticate,
    authorize('administrationStock.openBalance'),
    validate({ body: CreateAdministrationOpeningBalanceSchema }),
    asyncHandler(createAdministrationOpeningBalance),
  );
  router.patch(
    '/:id',
    authenticate,
    authorize('administrationStock.openBalance'),
    validate({ params: IdParamSchema, body: UpdateAdministrationOpeningBalanceSchema }),
    asyncHandler(updateAdministrationOpeningBalance),
  );
  router.post(
    '/:id/post',
    authenticate,
    authorize('administrationStock.openBalance'),
    validate({ params: IdParamSchema, body: PostAdministrationStockDocumentSchema }),
    asyncHandler(postAdministrationOpeningBalance),
  );
  router.post(
    '/:id/cancel',
    authenticate,
    authorize('administrationStock.openBalance'),
    validate({ params: IdParamSchema, body: CancelAdministrationStockDocumentSchema }),
    asyncHandler(cancelAdministrationOpeningBalance),
  );
  // The multipart part comes first, so its text fields are the body the schema reads.
  router.post(
    '/:id/attachments',
    authenticate,
    authorize('administrationStock.openBalance'),
    multipartUpload(ADMINISTRATION_EVIDENCE_MAX_MB),
    validate({ params: IdParamSchema, body: AddAdministrationStockDocumentFileSchema }),
    asyncHandler(addAdministrationOpeningBalanceAttachment),
  );
  router.get(
    '/:id/attachments/:attachmentId',
    authenticate,
    authorize('administrationStock.view'),
    validate({ params: AttachmentParamSchema }),
    asyncHandler(getAdministrationOpeningBalanceAttachment),
  );
  router.delete(
    '/:id/attachments/:attachmentId',
    authenticate,
    authorize('administrationStock.openBalance'),
    validate({
      params: AttachmentParamSchema,
      query: AdministrationStockDocumentFileVersionSchema,
    }),
    asyncHandler(removeAdministrationOpeningBalanceAttachment),
  );
  return router;
};
