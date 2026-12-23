// Requests for quotation (P3 plan §4.1): `administrationRfq.view` reads the register and one RFQ,
// and prints its papers, a POST that writes nothing; `.create` drafts one, on the caller's own
// branch, and issues it; `.edit` changes a draft, closes the bidding and cancels. Its suppliers'
// quotations are nested under it (P3.4) and have no key of their own: `.view` reads them, prices and
// files included, and `.edit` records, corrects and withdraws them. There is no delete: an RFQ ends
// in a terminal status, and a quotation is withdrawn.
import { Router } from 'express';
import { z } from 'zod';
import {
  ADMINISTRATION_QUOTATION_FILE_MAX_MB,
  CancelAdministrationRfqSchema,
  CloseAdministrationRfqBiddingSchema,
  CreateAdministrationQuotationSchema,
  CreateAdministrationRfqSchema,
  IssueAdministrationRfqSchema,
  ListAdministrationRfqsQuerySchema,
  PrintAdministrationRfqSchema,
  ReplaceAdministrationQuotationFileSchema,
  UpdateAdministrationQuotationSchema,
  UpdateAdministrationRfqSchema,
  UploadAdministrationQuotationFileSchema,
  WithdrawAdministrationQuotationSchema,
  objectId,
} from '@ecms/contracts';
import { authenticate } from '../../../../platform/auth';
import { authorize } from '../../../../platform/rbac';
import { asyncHandler, validate } from '../../../../platform/web';
import { multipartUpload } from '../../shared/file-upload';
import {
  cancelAdministrationRfq,
  closeAdministrationRfqBidding,
  createAdministrationRfq,
  getAdministrationQuotationFile,
  getAdministrationRfq,
  issueAdministrationRfq,
  listAdministrationQuotations,
  listAdministrationRfqs,
  printAdministrationRfq,
  recordAdministrationQuotation,
  replaceAdministrationQuotationFile,
  updateAdministrationQuotation,
  updateAdministrationRfq,
  uploadAdministrationQuotationFile,
  withdrawAdministrationQuotation,
} from './rfq.controller';

const IdParamSchema = z.object({ id: objectId() }).strict();
const QuotationParamSchema = z.object({ id: objectId(), quotationId: objectId() }).strict();

export const buildAdministrationRfqsRouter = (): Router => {
  const router = Router();
  router.get(
    '/',
    authenticate,
    authorize('administrationRfq.view'),
    validate({ query: ListAdministrationRfqsQuerySchema }),
    asyncHandler(listAdministrationRfqs),
  );
  router.get(
    '/:id',
    authenticate,
    authorize('administrationRfq.view'),
    validate({ params: IdParamSchema }),
    asyncHandler(getAdministrationRfq),
  );
  router.post(
    '/',
    authenticate,
    authorize('administrationRfq.create'),
    validate({ body: CreateAdministrationRfqSchema }),
    asyncHandler(createAdministrationRfq),
  );
  router.patch(
    '/:id',
    authenticate,
    authorize('administrationRfq.edit'),
    validate({ params: IdParamSchema, body: UpdateAdministrationRfqSchema }),
    asyncHandler(updateAdministrationRfq),
  );
  router.post(
    '/:id/issue',
    authenticate,
    authorize('administrationRfq.create'),
    validate({ params: IdParamSchema, body: IssueAdministrationRfqSchema }),
    asyncHandler(issueAdministrationRfq),
  );
  router.post(
    '/:id/close-bidding',
    authenticate,
    authorize('administrationRfq.edit'),
    validate({ params: IdParamSchema, body: CloseAdministrationRfqBiddingSchema }),
    asyncHandler(closeAdministrationRfqBidding),
  );
  router.post(
    '/:id/cancel',
    authenticate,
    authorize('administrationRfq.edit'),
    validate({ params: IdParamSchema, body: CancelAdministrationRfqSchema }),
    asyncHandler(cancelAdministrationRfq),
  );
  router.post(
    '/:id/print',
    authenticate,
    authorize('administrationRfq.view'),
    validate({ params: IdParamSchema, body: PrintAdministrationRfqSchema }),
    asyncHandler(printAdministrationRfq),
  );
  router.get(
    '/:id/quotations',
    authenticate,
    authorize('administrationRfq.view'),
    validate({ params: IdParamSchema }),
    asyncHandler(listAdministrationQuotations),
  );
  router.post(
    '/:id/quotations',
    authenticate,
    authorize('administrationRfq.edit'),
    validate({ params: IdParamSchema, body: CreateAdministrationQuotationSchema }),
    asyncHandler(recordAdministrationQuotation),
  );
  // The paper is uploaded first, and the recording names it.
  router.post(
    '/:id/quotations/file',
    authenticate,
    authorize('administrationRfq.edit'),
    multipartUpload(ADMINISTRATION_QUOTATION_FILE_MAX_MB),
    validate({ params: IdParamSchema, body: UploadAdministrationQuotationFileSchema }),
    asyncHandler(uploadAdministrationQuotationFile),
  );
  router.patch(
    '/:id/quotations/:quotationId',
    authenticate,
    authorize('administrationRfq.edit'),
    validate({ params: QuotationParamSchema, body: UpdateAdministrationQuotationSchema }),
    asyncHandler(updateAdministrationQuotation),
  );
  router.get(
    '/:id/quotations/:quotationId/file',
    authenticate,
    authorize('administrationRfq.view'),
    validate({ params: QuotationParamSchema }),
    asyncHandler(getAdministrationQuotationFile),
  );
  router.post(
    '/:id/quotations/:quotationId/file',
    authenticate,
    authorize('administrationRfq.edit'),
    multipartUpload(ADMINISTRATION_QUOTATION_FILE_MAX_MB),
    validate({ params: QuotationParamSchema, body: ReplaceAdministrationQuotationFileSchema }),
    asyncHandler(replaceAdministrationQuotationFile),
  );
  router.post(
    '/:id/quotations/:quotationId/withdraw',
    authenticate,
    authorize('administrationRfq.edit'),
    validate({ params: QuotationParamSchema, body: WithdrawAdministrationQuotationSchema }),
    asyncHandler(withdrawAdministrationQuotation),
  );
  return router;
};
