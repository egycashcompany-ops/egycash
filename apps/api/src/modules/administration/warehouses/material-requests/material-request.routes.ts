// Material requests (P6 plan §4.1): `administrationMaterialRequest.view` reads the register, and it or
// `.approve` a request with its files, each within its own scope; `.create` raises a draft and submits it,
// and `.edit` edits one — the requester's own, checked in the service, since the gate here knows the key and
// not the request. `.approve` decides a rung, returns a request and lists what awaits a decision, and the
// platform's `approval.override` stands in for it on the first two, the engine judging which rung. `.view`
// gates the cancel: the service admits a holder of `.cancel` over the request's department, or its
// requester's own withdrawal. What is left of one that was partly issued is ended under `.cancel` or under
// the key that writes stock issues, whichever reaches it first, which the service asks. Whoever may write a
// request reads the stores it may ask, with no key to the stores themselves. There is no delete of a request:
// it ends in a terminal status; the one DELETE removes a file's link.
import { Router } from 'express';
import { z } from 'zod';
import {
  ADMINISTRATION_REQUEST_ATTACHMENT_MAX_MB,
  AddAdministrationStockDocumentFileSchema,
  AdministrationStockDocumentFileVersionSchema,
  CancelAdministrationMaterialRequestSchema,
  CancelAdministrationRequestRemainderSchema,
  CreateAdministrationMaterialRequestSchema,
  DecideAdministrationMaterialRequestSchema,
  ListAdministrationMaterialRequestsAwaitingDecisionQuerySchema,
  ListAdministrationMaterialRequestsQuerySchema,
  ListAdministrationRequestableWarehousesQuerySchema,
  ReturnAdministrationMaterialRequestSchema,
  SubmitAdministrationMaterialRequestSchema,
  UpdateAdministrationMaterialRequestSchema,
  objectId,
} from '@ecms/contracts';
import { authenticate } from '../../../../platform/auth';
import { authorize, authorizeAny } from '../../../../platform/rbac';
import { asyncHandler, validate } from '../../../../platform/web';
import { multipartUpload } from '../../shared/file-upload';
import {
  addAdministrationMaterialRequestAttachment,
  cancelAdministrationMaterialRequest,
  cancelAdministrationMaterialRequestRemainder,
  createAdministrationMaterialRequest,
  decideAdministrationMaterialRequest,
  getAdministrationMaterialRequest,
  getAdministrationMaterialRequestAttachment,
  listAdministrationMaterialRequests,
  listAdministrationMaterialRequestsAwaitingDecision,
  listAdministrationRequestableWarehouses,
  removeAdministrationMaterialRequestAttachment,
  returnAdministrationMaterialRequest,
  submitAdministrationMaterialRequest,
  updateAdministrationMaterialRequest,
} from './material-request.controller';

const IdParamSchema = z.object({ id: objectId() }).strict();
const AttachmentParamSchema = z.object({ id: objectId(), attachmentId: objectId() }).strict();

export const buildAdministrationMaterialRequestsRouter = (): Router => {
  const router = Router();
  router.get(
    '/',
    authenticate,
    authorize('administrationMaterialRequest.view'),
    validate({ query: ListAdministrationMaterialRequestsQuerySchema }),
    asyncHandler(listAdministrationMaterialRequests),
  );
  // A literal segment is registered before `/:id`, whose schema would read it as an id.
  router.get(
    '/awaiting-decision',
    authenticate,
    authorize('administrationMaterialRequest.approve'),
    validate({ query: ListAdministrationMaterialRequestsAwaitingDecisionQuerySchema }),
    asyncHandler(listAdministrationMaterialRequestsAwaitingDecision),
  );
  router.get(
    '/warehouses',
    authenticate,
    authorizeAny('administrationMaterialRequest.create', 'administrationMaterialRequest.edit'),
    validate({ query: ListAdministrationRequestableWarehousesQuerySchema }),
    asyncHandler(listAdministrationRequestableWarehouses),
  );
  router.get(
    '/:id',
    authenticate,
    authorizeAny('administrationMaterialRequest.view', 'administrationMaterialRequest.approve'),
    validate({ params: IdParamSchema }),
    asyncHandler(getAdministrationMaterialRequest),
  );
  router.post(
    '/',
    authenticate,
    authorize('administrationMaterialRequest.create'),
    validate({ body: CreateAdministrationMaterialRequestSchema }),
    asyncHandler(createAdministrationMaterialRequest),
  );
  router.patch(
    '/:id',
    authenticate,
    authorize('administrationMaterialRequest.edit'),
    validate({ params: IdParamSchema, body: UpdateAdministrationMaterialRequestSchema }),
    asyncHandler(updateAdministrationMaterialRequest),
  );
  router.post(
    '/:id/submit',
    authenticate,
    authorize('administrationMaterialRequest.create'),
    validate({ params: IdParamSchema, body: SubmitAdministrationMaterialRequestSchema }),
    asyncHandler(submitAdministrationMaterialRequest),
  );
  router.post(
    '/:id/decide',
    authenticate,
    authorizeAny('administrationMaterialRequest.approve', 'approval.override'),
    validate({ params: IdParamSchema, body: DecideAdministrationMaterialRequestSchema }),
    asyncHandler(decideAdministrationMaterialRequest),
  );
  router.post(
    '/:id/return',
    authenticate,
    authorizeAny('administrationMaterialRequest.approve', 'approval.override'),
    validate({ params: IdParamSchema, body: ReturnAdministrationMaterialRequestSchema }),
    asyncHandler(returnAdministrationMaterialRequest),
  );
  // A cancel, or the requester's own withdrawal: the service tells the two apart.
  router.post(
    '/:id/cancel',
    authenticate,
    authorize('administrationMaterialRequest.view'),
    validate({ params: IdParamSchema, body: CancelAdministrationMaterialRequestSchema }),
    asyncHandler(cancelAdministrationMaterialRequest),
  );
  // What is left of it, for its department or for its store.
  router.post(
    '/:id/cancel-remainder',
    authenticate,
    authorizeAny('administrationMaterialRequest.cancel', 'administrationStockIssue.create'),
    validate({ params: IdParamSchema, body: CancelAdministrationRequestRemainderSchema }),
    asyncHandler(cancelAdministrationMaterialRequestRemainder),
  );
  // Its files. The multipart part comes first, so its text fields are the body the schema reads.
  router.post(
    '/:id/attachments',
    authenticate,
    authorizeAny('administrationMaterialRequest.create', 'administrationMaterialRequest.edit'),
    multipartUpload(ADMINISTRATION_REQUEST_ATTACHMENT_MAX_MB),
    validate({ params: IdParamSchema, body: AddAdministrationStockDocumentFileSchema }),
    asyncHandler(addAdministrationMaterialRequestAttachment),
  );
  router.get(
    '/:id/attachments/:attachmentId',
    authenticate,
    authorizeAny('administrationMaterialRequest.view', 'administrationMaterialRequest.approve'),
    validate({ params: AttachmentParamSchema }),
    asyncHandler(getAdministrationMaterialRequestAttachment),
  );
  router.delete(
    '/:id/attachments/:attachmentId',
    authenticate,
    authorizeAny('administrationMaterialRequest.create', 'administrationMaterialRequest.edit'),
    validate({
      params: AttachmentParamSchema,
      query: AdministrationStockDocumentFileVersionSchema,
    }),
    asyncHandler(removeAdministrationMaterialRequestAttachment),
  );
  return router;
};
