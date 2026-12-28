// Goods receipts (P5 plan §4.1): `administrationGoodsReceipt.view` reads the register, a record and its
// files, within its branch; `administrationGoodsReceipt.create` reads what is due at the stores of the
// branches it reaches, writes a draft on an order and a store it delivers to, changes it, files what came
// with the goods, posts it, files the copy of its paper that was signed, and cancels a draft;
// `administrationGoodsReceipt.print` previews a draft's paper and prints a posted one's; both are asked of
// the store's branch; and `administrationGoodsReceipt.export` takes the register away as a file. What is
// left to return of a posted receipt is also for whoever writes the returns,
// `administrationSupplierReturn.create`, each key within its own reach. The receipts of one order are for
// whoever reads or approves orders, within the order's reach, and no key of receipts is asked. No receipt is
// deleted: it ends in a terminal status, and each DELETE here takes a file's link off.
import { Router } from 'express';
import { z } from 'zod';
import {
  ADMINISTRATION_DELIVERY_DOCUMENT_MAX_MB,
  ADMINISTRATION_SIGNED_PAPER_MAX_MB,
  AddAdministrationStockDocumentFileSchema,
  AdministrationReturnableLinesQuerySchema,
  AdministrationStockDocumentFileVersionSchema,
  CancelAdministrationStockDocumentSchema,
  CreateAdministrationGoodsReceiptSchema,
  ExportAdministrationGoodsReceiptsQuerySchema,
  ListAdministrationGoodsReceiptsQuerySchema,
  ListAdministrationReceivableQuerySchema,
  PostAdministrationStockDocumentSchema,
  PrintAdministrationStockDocumentSchema,
  UpdateAdministrationGoodsReceiptSchema,
  objectId,
} from '@ecms/contracts';
import { authenticate } from '../../../../platform/auth';
import { authorize, authorizeAny } from '../../../../platform/rbac';
import { asyncHandler, validate } from '../../../../platform/web';
import { multipartUpload } from '../../shared/file-upload';
import {
  addAdministrationGoodsReceiptAttachment,
  cancelAdministrationGoodsReceipt,
  createAdministrationGoodsReceipt,
  exportAdministrationGoodsReceipts,
  fileAdministrationGoodsReceiptSignedCopy,
  getAdministrationGoodsReceipt,
  getAdministrationGoodsReceiptAttachment,
  getAdministrationGoodsReceiptSignedCopy,
  listAdministrationGoodsReceipts,
  listAdministrationOrderGoodsReceipts,
  listAdministrationReceivable,
  listAdministrationReturnableLines,
  postAdministrationGoodsReceipt,
  printAdministrationGoodsReceipt,
  removeAdministrationGoodsReceiptAttachment,
  updateAdministrationGoodsReceipt,
  withdrawAdministrationGoodsReceiptSignedCopy,
} from './goods-receipt.controller';

const IdParamSchema = z.object({ id: objectId() }).strict();
const AttachmentParamSchema = z.object({ id: objectId(), attachmentId: objectId() }).strict();

export const buildAdministrationGoodsReceiptsRouter = (): Router => {
  const router = Router();
  router.get(
    '/',
    authenticate,
    authorize('administrationGoodsReceipt.view'),
    validate({ query: ListAdministrationGoodsReceiptsQuerySchema }),
    asyncHandler(listAdministrationGoodsReceipts),
  );
  // These three before the record's, which would read their words as an id.
  router.get(
    '/export',
    authenticate,
    authorize('administrationGoodsReceipt.export'),
    validate({ query: ExportAdministrationGoodsReceiptsQuerySchema }),
    asyncHandler(exportAdministrationGoodsReceipts),
  );
  router.get(
    '/receivable',
    authenticate,
    authorize('administrationGoodsReceipt.create'),
    validate({ query: ListAdministrationReceivableQuerySchema }),
    asyncHandler(listAdministrationReceivable),
  );
  router.get(
    '/returnable-lines',
    authenticate,
    authorizeAny('administrationGoodsReceipt.view', 'administrationSupplierReturn.create'),
    validate({ query: AdministrationReturnableLinesQuerySchema }),
    asyncHandler(listAdministrationReturnableLines),
  );
  // The id is the order's.
  router.get(
    '/of-order/:id',
    authenticate,
    authorizeAny('administrationPurchaseOrder.view', 'administrationPurchaseOrder.approve'),
    validate({ params: IdParamSchema }),
    asyncHandler(listAdministrationOrderGoodsReceipts),
  );
  router.get(
    '/:id',
    authenticate,
    authorize('administrationGoodsReceipt.view'),
    validate({ params: IdParamSchema }),
    asyncHandler(getAdministrationGoodsReceipt),
  );
  router.post(
    '/',
    authenticate,
    authorize('administrationGoodsReceipt.create'),
    validate({ body: CreateAdministrationGoodsReceiptSchema }),
    asyncHandler(createAdministrationGoodsReceipt),
  );
  router.patch(
    '/:id',
    authenticate,
    authorize('administrationGoodsReceipt.create'),
    validate({ params: IdParamSchema, body: UpdateAdministrationGoodsReceiptSchema }),
    asyncHandler(updateAdministrationGoodsReceipt),
  );
  router.post(
    '/:id/post',
    authenticate,
    authorize('administrationGoodsReceipt.create'),
    validate({ params: IdParamSchema, body: PostAdministrationStockDocumentSchema }),
    asyncHandler(postAdministrationGoodsReceipt),
  );
  router.post(
    '/:id/cancel',
    authenticate,
    authorize('administrationGoodsReceipt.create'),
    validate({ params: IdParamSchema, body: CancelAdministrationStockDocumentSchema }),
    asyncHandler(cancelAdministrationGoodsReceipt),
  );
  router.post(
    '/:id/print',
    authenticate,
    authorize('administrationGoodsReceipt.print'),
    validate({ params: IdParamSchema, body: PrintAdministrationStockDocumentSchema }),
    asyncHandler(printAdministrationGoodsReceipt),
  );
  // The multipart part comes first, so its text fields are the body the schema reads.
  router.post(
    '/:id/attachments',
    authenticate,
    authorize('administrationGoodsReceipt.create'),
    multipartUpload(ADMINISTRATION_DELIVERY_DOCUMENT_MAX_MB),
    validate({ params: IdParamSchema, body: AddAdministrationStockDocumentFileSchema }),
    asyncHandler(addAdministrationGoodsReceiptAttachment),
  );
  router.get(
    '/:id/attachments/:attachmentId',
    authenticate,
    authorize('administrationGoodsReceipt.view'),
    validate({ params: AttachmentParamSchema }),
    asyncHandler(getAdministrationGoodsReceiptAttachment),
  );
  router.delete(
    '/:id/attachments/:attachmentId',
    authenticate,
    authorize('administrationGoodsReceipt.create'),
    validate({
      params: AttachmentParamSchema,
      query: AdministrationStockDocumentFileVersionSchema,
    }),
    asyncHandler(removeAdministrationGoodsReceiptAttachment),
  );
  router.get(
    '/:id/signed-copy',
    authenticate,
    authorize('administrationGoodsReceipt.view'),
    validate({ params: IdParamSchema }),
    asyncHandler(getAdministrationGoodsReceiptSignedCopy),
  );
  router.post(
    '/:id/signed-copy',
    authenticate,
    authorize('administrationGoodsReceipt.create'),
    multipartUpload(ADMINISTRATION_SIGNED_PAPER_MAX_MB),
    validate({ params: IdParamSchema, body: AdministrationStockDocumentFileVersionSchema }),
    asyncHandler(fileAdministrationGoodsReceiptSignedCopy),
  );
  router.delete(
    '/:id/signed-copy',
    authenticate,
    authorize('administrationGoodsReceipt.create'),
    validate({ params: IdParamSchema, query: AdministrationStockDocumentFileVersionSchema }),
    asyncHandler(withdrawAdministrationGoodsReceiptSignedCopy),
  );
  return router;
};
