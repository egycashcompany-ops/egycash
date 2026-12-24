// Purchase orders (P4 plan §4.1): `administrationPurchaseOrder.view` reads the register; `.view` or
// `.approve` opens one order, since whoever decides it sees all of it; `.create` drafts one from an
// RFQ's award, on the caller's own branch, and sends one for approval, `.edit` changes a draft, and
// either reads what may still be ordered of an award; `.approve`, or the platform's override, decides
// and returns; `.close` cancels. No order is deleted: it ends in a terminal status.
import { Router } from 'express';
import { z } from 'zod';
import {
  AdministrationPurchaseOrderAwardQuerySchema,
  CancelAdministrationPurchaseOrderSchema,
  CreateAdministrationPurchaseOrderSchema,
  DecideAdministrationPurchaseOrderSchema,
  ListAdministrationPurchaseOrdersAwaitingDecisionQuerySchema,
  ListAdministrationPurchaseOrdersQuerySchema,
  ReturnAdministrationPurchaseOrderSchema,
  SubmitAdministrationPurchaseOrderSchema,
  UpdateAdministrationPurchaseOrderSchema,
  objectId,
} from '@ecms/contracts';
import { authenticate } from '../../../../platform/auth';
import { authorize, authorizeAny } from '../../../../platform/rbac';
import { asyncHandler, validate } from '../../../../platform/web';
import {
  cancelAdministrationPurchaseOrder,
  createAdministrationPurchaseOrder,
  decideAdministrationPurchaseOrder,
  getAdministrationPurchaseOrder,
  getAdministrationPurchaseOrderAward,
  listAdministrationPurchaseOrders,
  listAdministrationPurchaseOrdersAwaitingDecision,
  returnAdministrationPurchaseOrder,
  submitAdministrationPurchaseOrder,
  updateAdministrationPurchaseOrder,
} from './purchase-order.controller';

const IdParamSchema = z.object({ id: objectId() }).strict();

export const buildAdministrationPurchaseOrdersRouter = (): Router => {
  const router = Router();
  router.get(
    '/',
    authenticate,
    authorize('administrationPurchaseOrder.view'),
    validate({ query: ListAdministrationPurchaseOrdersQuerySchema }),
    asyncHandler(listAdministrationPurchaseOrders),
  );
  // This one and the next before `/:id`, which would read each as an id.
  router.get(
    '/awaiting-decision',
    authenticate,
    authorize('administrationPurchaseOrder.approve'),
    validate({ query: ListAdministrationPurchaseOrdersAwaitingDecisionQuerySchema }),
    asyncHandler(listAdministrationPurchaseOrdersAwaitingDecision),
  );
  router.get(
    '/award',
    authenticate,
    authorizeAny('administrationPurchaseOrder.create', 'administrationPurchaseOrder.edit'),
    validate({ query: AdministrationPurchaseOrderAwardQuerySchema }),
    asyncHandler(getAdministrationPurchaseOrderAward),
  );
  router.get(
    '/:id',
    authenticate,
    authorizeAny('administrationPurchaseOrder.view', 'administrationPurchaseOrder.approve'),
    validate({ params: IdParamSchema }),
    asyncHandler(getAdministrationPurchaseOrder),
  );
  router.post(
    '/',
    authenticate,
    authorize('administrationPurchaseOrder.create'),
    validate({ body: CreateAdministrationPurchaseOrderSchema }),
    asyncHandler(createAdministrationPurchaseOrder),
  );
  router.patch(
    '/:id',
    authenticate,
    authorize('administrationPurchaseOrder.edit'),
    validate({ params: IdParamSchema, body: UpdateAdministrationPurchaseOrderSchema }),
    asyncHandler(updateAdministrationPurchaseOrder),
  );
  router.post(
    '/:id/submit',
    authenticate,
    authorize('administrationPurchaseOrder.create'),
    validate({ params: IdParamSchema, body: SubmitAdministrationPurchaseOrderSchema }),
    asyncHandler(submitAdministrationPurchaseOrder),
  );
  router.post(
    '/:id/decide',
    authenticate,
    authorizeAny('administrationPurchaseOrder.approve', 'approval.override'),
    validate({ params: IdParamSchema, body: DecideAdministrationPurchaseOrderSchema }),
    asyncHandler(decideAdministrationPurchaseOrder),
  );
  router.post(
    '/:id/return',
    authenticate,
    authorizeAny('administrationPurchaseOrder.approve', 'approval.override'),
    validate({ params: IdParamSchema, body: ReturnAdministrationPurchaseOrderSchema }),
    asyncHandler(returnAdministrationPurchaseOrder),
  );
  router.post(
    '/:id/cancel',
    authenticate,
    authorize('administrationPurchaseOrder.close'),
    validate({ params: IdParamSchema, body: CancelAdministrationPurchaseOrderSchema }),
    asyncHandler(cancelAdministrationPurchaseOrder),
  );
  return router;
};
