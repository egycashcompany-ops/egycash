// Requests for quotation (P3 plan §4.1): `administrationRfq.view` reads the register and one RFQ,
// and prints its papers, a POST that writes nothing; `.create` drafts one, on the caller's own
// branch, and issues it; `.edit` changes a draft, closes the bidding and cancels. Its suppliers'
// quotations are nested under it (P3.4) and have no key of their own: `.view` reads them, prices and
// files included, and `.edit` records, corrects and withdraws them. `.view` compares them too,
// `.export` (P3.7) takes the comparison away as a file, and `.award` (P3.6) chooses among them and
// files the signed award sheet. No RFQ is deleted, it ends in a terminal status, and no quotation, it
// is withdrawn: the one DELETE removes the signed copy's link.
import { Router } from 'express';
import { z } from 'zod';
import {
  ADMINISTRATION_QUOTATION_FILE_MAX_MB,
  ADMINISTRATION_SIGNED_PAPER_MAX_MB,
  AdministrationRfqSignedCopyVersionSchema,
  AwardAdministrationRfqSchema,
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
  awardAdministrationRfq,
  cancelAdministrationRfq,
  closeAdministrationRfqBidding,
  compareAdministrationRfq,
  createAdministrationRfq,
  exportAdministrationRfqComparison,
  fileAdministrationRfqSignedCopy,
  getAdministrationQuotationFile,
  getAdministrationRfq,
  getAdministrationRfqSignedCopy,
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
  withdrawAdministrationRfqSignedCopy,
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
  router.get(
    '/:id/comparison',
    authenticate,
    authorize('administrationRfq.view'),
    validate({ params: IdParamSchema }),
    asyncHandler(compareAdministrationRfq),
  );
  router.get(
    '/:id/comparison/export',
    authenticate,
    authorize('administrationRfq.export'),
    validate({ params: IdParamSchema }),
    asyncHandler(exportAdministrationRfqComparison),
  );
  router.post(
    '/:id/award',
    authenticate,
    authorize('administrationRfq.award'),
    validate({ params: IdParamSchema, body: AwardAdministrationRfqSchema }),
    asyncHandler(awardAdministrationRfq),
  );
  router.get(
    '/:id/award-signed-copy',
    authenticate,
    authorize('administrationRfq.view'),
    validate({ params: IdParamSchema }),
    asyncHandler(getAdministrationRfqSignedCopy),
  );
  router.post(
    '/:id/award-signed-copy',
    authenticate,
    authorize('administrationRfq.award'),
    multipartUpload(ADMINISTRATION_SIGNED_PAPER_MAX_MB),
    validate({ params: IdParamSchema, body: AdministrationRfqSignedCopyVersionSchema }),
    asyncHandler(fileAdministrationRfqSignedCopy),
  );
  router.delete(
    '/:id/award-signed-copy',
    authenticate,
    authorize('administrationRfq.award'),
    validate({ params: IdParamSchema, query: AdministrationRfqSignedCopyVersionSchema }),
    asyncHandler(withdrawAdministrationRfqSignedCopy),
  );
  return router;
};
