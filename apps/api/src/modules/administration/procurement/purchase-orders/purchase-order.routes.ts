// Purchase orders (P4 plan §4.1): `administrationPurchaseOrder.view` reads the register; `.view` or
// `.approve` opens one order, since whoever decides it sees all of it; `.create` drafts one from an
// RFQ's award, on the caller's own branch, and sends one for approval, `.edit` changes a draft, and
// either reads what may still be ordered of an award; `.approve`, or the platform's override, decides
// and returns; `.print` prints; `.issue` sends one to its supplier, and files the copy that comes back
// signed, which whoever opens the order reads; `.close` cancels one, or what is left of it, and ends
// one short once goods were received on it; and `.export` takes the register away as a file. No order
// is deleted: it ends in a terminal status, and the one DELETE here withdraws that copy.
import { Router } from 'express';
import { z } from 'zod';
import {
  ADMINISTRATION_SIGNED_PAPER_MAX_MB,
  AdministrationPurchaseOrderAwardQuerySchema,
  AdministrationPurchaseOrderSignedCopyVersionSchema,
  CancelAdministrationPurchaseOrderRemainderSchema,
  CancelAdministrationPurchaseOrderSchema,
  CloseAdministrationPurchaseOrderSchema,
  CreateAdministrationPurchaseOrderSchema,
  DecideAdministrationPurchaseOrderSchema,
  ExportAdministrationPurchaseOrdersQuerySchema,
  IssueAdministrationPurchaseOrderSchema,
  ListAdministrationPurchaseOrdersAwaitingDecisionQuerySchema,
  ListAdministrationPurchaseOrdersQuerySchema,
  PrintAdministrationPurchaseOrderSchema,
  ReturnAdministrationPurchaseOrderSchema,
  SubmitAdministrationPurchaseOrderSchema,
  UpdateAdministrationPurchaseOrderSchema,
  objectId,
} from '@ecms/contracts';
import { authenticate } from '../../../../platform/auth';
import { authorize, authorizeAny } from '../../../../platform/rbac';
import { asyncHandler, validate } from '../../../../platform/web';
import { multipartUpload } from '../../shared/file-upload';
import {
  cancelAdministrationPurchaseOrder,
  cancelAdministrationPurchaseOrderRemainder,
  closeAdministrationPurchaseOrder,
  createAdministrationPurchaseOrder,
  decideAdministrationPurchaseOrder,
  exportAdministrationPurchaseOrders,
  fileAdministrationPurchaseOrderSignedCopy,
  getAdministrationPurchaseOrder,
  getAdministrationPurchaseOrderAward,
  getAdministrationPurchaseOrderSignedCopy,
  issueAdministrationPurchaseOrder,
  listAdministrationPurchaseOrders,
  listAdministrationPurchaseOrdersAwaitingDecision,
  printAdministrationPurchaseOrder,
  returnAdministrationPurchaseOrder,
  submitAdministrationPurchaseOrder,
  updateAdministrationPurchaseOrder,
  withdrawAdministrationPurchaseOrderSignedCopy,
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
  // This one and the two after it before `/:id`, which would read each as an id.
  router.get(
    '/export',
    authenticate,
    authorize('administrationPurchaseOrder.export'),
    validate({ query: ExportAdministrationPurchaseOrdersQuerySchema }),
    asyncHandler(exportAdministrationPurchaseOrders),
  );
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
  // A preview or a paper of record, as the order stands: the first writes nothing, the other is counted.
  router.post(
    '/:id/print',
    authenticate,
    authorize('administrationPurchaseOrder.print'),
    validate({ params: IdParamSchema, body: PrintAdministrationPurchaseOrderSchema }),
    asyncHandler(printAdministrationPurchaseOrder),
  );
  router.post(
    '/:id/issue',
    authenticate,
    authorize('administrationPurchaseOrder.issue'),
    validate({ params: IdParamSchema, body: IssueAdministrationPurchaseOrderSchema }),
    asyncHandler(issueAdministrationPurchaseOrder),
  );
  router.get(
    '/:id/signed-copy',
    authenticate,
    authorizeAny('administrationPurchaseOrder.view', 'administrationPurchaseOrder.approve'),
    validate({ params: IdParamSchema }),
    asyncHandler(getAdministrationPurchaseOrderSignedCopy),
  );
  router.post(
    '/:id/signed-copy',
    authenticate,
    authorize('administrationPurchaseOrder.issue'),
    multipartUpload(ADMINISTRATION_SIGNED_PAPER_MAX_MB),
    validate({ params: IdParamSchema, body: AdministrationPurchaseOrderSignedCopyVersionSchema }),
    asyncHandler(fileAdministrationPurchaseOrderSignedCopy),
  );
  router.delete(
    '/:id/signed-copy',
    authenticate,
    authorize('administrationPurchaseOrder.issue'),
    validate({ params: IdParamSchema, query: AdministrationPurchaseOrderSignedCopyVersionSchema }),
    asyncHandler(withdrawAdministrationPurchaseOrderSignedCopy),
  );
  router.post(
    '/:id/cancel',
    authenticate,
    authorize('administrationPurchaseOrder.close'),
    validate({ params: IdParamSchema, body: CancelAdministrationPurchaseOrderSchema }),
    asyncHandler(cancelAdministrationPurchaseOrder),
  );
  router.post(
    '/:id/close',
    authenticate,
    authorize('administrationPurchaseOrder.close'),
    validate({ params: IdParamSchema, body: CloseAdministrationPurchaseOrderSchema }),
    asyncHandler(closeAdministrationPurchaseOrder),
  );
  router.post(
    '/:id/cancel-remainder',
    authenticate,
    authorize('administrationPurchaseOrder.close'),
    validate({ params: IdParamSchema, body: CancelAdministrationPurchaseOrderRemainderSchema }),
    asyncHandler(cancelAdministrationPurchaseOrderRemainder),
  );
  return router;
};
