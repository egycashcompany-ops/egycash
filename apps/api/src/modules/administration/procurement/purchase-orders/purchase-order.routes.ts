// Purchase orders (P4 plan §4.1): `administrationPurchaseOrder.view` reads the register; `.view` or
// `.approve` opens one order, since whoever decides it sees all of it; `.create` drafts one from an
// RFQ's award, on the caller's own branch, `.edit` changes a draft, and either reads what may still be
// ordered of an award; `.close` cancels. No order is deleted: it ends in a terminal status.
import { Router } from 'express';
import { z } from 'zod';
import {
  AdministrationPurchaseOrderAwardQuerySchema,
  CancelAdministrationPurchaseOrderSchema,
  CreateAdministrationPurchaseOrderSchema,
  ListAdministrationPurchaseOrdersQuerySchema,
  UpdateAdministrationPurchaseOrderSchema,
  objectId,
} from '@ecms/contracts';
import { authenticate } from '../../../../platform/auth';
import { authorize, authorizeAny } from '../../../../platform/rbac';
import { asyncHandler, validate } from '../../../../platform/web';
import {
  cancelAdministrationPurchaseOrder,
  createAdministrationPurchaseOrder,
  getAdministrationPurchaseOrder,
  getAdministrationPurchaseOrderAward,
  listAdministrationPurchaseOrders,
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
  // Before `/:id`, which would read it as an id.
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
    '/:id/cancel',
    authenticate,
    authorize('administrationPurchaseOrder.close'),
    validate({ params: IdParamSchema, body: CancelAdministrationPurchaseOrderSchema }),
    asyncHandler(cancelAdministrationPurchaseOrder),
  );
  return router;
};
