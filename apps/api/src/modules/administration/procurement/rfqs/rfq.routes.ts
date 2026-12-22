// Requests for quotation (P3 plan §4.1): `administrationRfq.view` reads the register and one RFQ,
// and prints its papers, a POST that writes nothing; `.create` drafts one, on the caller's own
// branch, and issues it; `.edit` changes a draft, closes the bidding and cancels. There is no
// delete: an RFQ ends in a terminal status.
import { Router } from 'express';
import { z } from 'zod';
import {
  CancelAdministrationRfqSchema,
  CloseAdministrationRfqBiddingSchema,
  CreateAdministrationRfqSchema,
  IssueAdministrationRfqSchema,
  ListAdministrationRfqsQuerySchema,
  PrintAdministrationRfqSchema,
  UpdateAdministrationRfqSchema,
  objectId,
} from '@ecms/contracts';
import { authenticate } from '../../../../platform/auth';
import { authorize } from '../../../../platform/rbac';
import { asyncHandler, validate } from '../../../../platform/web';
import {
  cancelAdministrationRfq,
  closeAdministrationRfqBidding,
  createAdministrationRfq,
  getAdministrationRfq,
  issueAdministrationRfq,
  listAdministrationRfqs,
  printAdministrationRfq,
  updateAdministrationRfq,
} from './rfq.controller';

const IdParamSchema = z.object({ id: objectId() }).strict();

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
  return router;
};
