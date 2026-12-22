// Requests for quotation (P3 plan §4.1): `administrationRfq.view` reads the register and one RFQ;
// `.create` drafts one, on the caller's own branch; `.edit` changes a draft and cancels it. There is
// no delete: an RFQ ends in a terminal status. The issue and the acts after it join with P3.3.
import { Router } from 'express';
import { z } from 'zod';
import {
  CancelAdministrationRfqSchema,
  CreateAdministrationRfqSchema,
  ListAdministrationRfqsQuerySchema,
  UpdateAdministrationRfqSchema,
  objectId,
} from '@ecms/contracts';
import { authenticate } from '../../../../platform/auth';
import { authorize } from '../../../../platform/rbac';
import { asyncHandler, validate } from '../../../../platform/web';
import {
  cancelAdministrationRfq,
  createAdministrationRfq,
  getAdministrationRfq,
  listAdministrationRfqs,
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
    '/:id/cancel',
    authenticate,
    authorize('administrationRfq.edit'),
    validate({ params: IdParamSchema, body: CancelAdministrationRfqSchema }),
    asyncHandler(cancelAdministrationRfq),
  );
  return router;
};
