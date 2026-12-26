// Purchase requests (P2 plan §4.1): `administrationPurchaseRequest.view` reads the register, its
// summary (P2.7) and the awaiting-sourcing queue (P3.1); `.view` or `.approve` reads one request,
// each with its own scope, so a holder of the approve key alone opens what they decide (design
// §5.1.4); `.create` raises a draft and submits it, and `.edit` edits one — the requester's own,
// checked in the service, since the gate here knows the key and not the request. `.approve` decides
// a rung and returns a request, and the platform's `approval.override` stands in for it within its
// own reach (P2.4; P2 plan §1.2 item 19), the engine judging which rung; `.approve` also lists what
// awaits a decision. `.view` gates the cancel (P2.5): the service admits a holder of `.cancel` over
// the request's Unit, or its requester's own withdrawal (P2 plan §7.4). `.cancel` itself gates the
// cancel of what is left once something is ordered (P4.3), which is nobody's withdrawal. There is no
// delete of a request: it ends in a terminal status; the one DELETE removes a file's link (P2.6).
import { Router } from 'express';
import { z } from 'zod';
import {
  ADMINISTRATION_REQUEST_ATTACHMENT_MAX_MB,
  AddAdministrationPurchaseRequestAttachmentSchema,
  AdministrationPurchaseRequestAttachmentVersionQuerySchema,
  AdministrationPurchaseRequestSummaryQuerySchema,
  CancelAdministrationPurchaseRequestRemainderSchema,
  CancelAdministrationPurchaseRequestSchema,
  CreateAdministrationPurchaseRequestSchema,
  DecideAdministrationPurchaseRequestSchema,
  ListAdministrationPurchaseRequestsAwaitingDecisionQuerySchema,
  ListAdministrationPurchaseRequestsAwaitingSourcingQuerySchema,
  ListAdministrationPurchaseRequestsQuerySchema,
  ReturnAdministrationPurchaseRequestSchema,
  SubmitAdministrationPurchaseRequestSchema,
  UpdateAdministrationPurchaseRequestSchema,
  objectId,
} from '@ecms/contracts';
import { authenticate } from '../../../../platform/auth';
import { authorize, authorizeAny } from '../../../../platform/rbac';
import { asyncHandler, validate } from '../../../../platform/web';
import { multipartUpload } from '../../shared/file-upload';
import {
  addAdministrationPurchaseRequestAttachment,
  cancelAdministrationPurchaseRequest,
  cancelAdministrationPurchaseRequestRemainder,
  createAdministrationPurchaseRequest,
  decideAdministrationPurchaseRequest,
  getAdministrationPurchaseRequestAttachment,
  getAdministrationPurchaseRequest,
  listAdministrationPurchaseRequests,
  listAdministrationPurchaseRequestsAwaitingDecision,
  listAdministrationPurchaseRequestsAwaitingSourcing,
  removeAdministrationPurchaseRequestAttachment,
  returnAdministrationPurchaseRequest,
  submitAdministrationPurchaseRequest,
  summarizeAdministrationPurchaseRequests,
  updateAdministrationPurchaseRequest,
} from './purchase-request.controller';

const IdParamSchema = z.object({ id: objectId() }).strict();
const AttachmentParamSchema = z.object({ id: objectId(), attachmentId: objectId() }).strict();

export const buildAdministrationPurchaseRequestsRouter = (): Router => {
  const router = Router();
  router.get(
    '/',
    authenticate,
    authorize('administrationPurchaseRequest.view'),
    validate({ query: ListAdministrationPurchaseRequestsQuerySchema }),
    asyncHandler(listAdministrationPurchaseRequests),
  );
  // The register's summary (P2 plan §4.1, §6.5; P2.7): its filters and its key, and a literal
  // segment before `/:id`, as the next one is.
  router.get(
    '/summary',
    authenticate,
    authorize('administrationPurchaseRequest.view'),
    validate({ query: AdministrationPurchaseRequestSummaryQuerySchema }),
    asyncHandler(summarizeAdministrationPurchaseRequests),
  );
  // A literal segment, before `/:id` (P2 plan §4.1): what awaits a decision in the reader's reach.
  router.get(
    '/awaiting-decision',
    authenticate,
    authorize('administrationPurchaseRequest.approve'),
    validate({ query: ListAdministrationPurchaseRequestsAwaitingDecisionQuerySchema }),
    asyncHandler(listAdministrationPurchaseRequestsAwaitingDecision),
  );
  // A literal segment, before `/:id` (P3 plan §4.1, §7.7; P3.1): what is approved and still to buy.
  router.get(
    '/awaiting-sourcing',
    authenticate,
    authorize('administrationPurchaseRequest.view'),
    validate({ query: ListAdministrationPurchaseRequestsAwaitingSourcingQuerySchema }),
    asyncHandler(listAdministrationPurchaseRequestsAwaitingSourcing),
  );
  router.get(
    '/:id',
    authenticate,
    authorizeAny('administrationPurchaseRequest.view', 'administrationPurchaseRequest.approve'),
    validate({ params: IdParamSchema }),
    asyncHandler(getAdministrationPurchaseRequest),
  );
  router.post(
    '/',
    authenticate,
    authorize('administrationPurchaseRequest.create'),
    validate({ body: CreateAdministrationPurchaseRequestSchema }),
    asyncHandler(createAdministrationPurchaseRequest),
  );
  router.patch(
    '/:id',
    authenticate,
    authorize('administrationPurchaseRequest.edit'),
    validate({ body: UpdateAdministrationPurchaseRequestSchema, params: IdParamSchema }),
    asyncHandler(updateAdministrationPurchaseRequest),
  );
  // Row 2 (design §5.4): a draft to its chain, under the key that raised it (P2 plan §4.1).
  router.post(
    '/:id/submit',
    authenticate,
    authorize('administrationPurchaseRequest.create'),
    validate({ body: SubmitAdministrationPurchaseRequestSchema, params: IdParamSchema }),
    asyncHandler(submitAdministrationPurchaseRequest),
  );
  // Rows 3 to 5 (design §5.4): a decision on a rung, and a return for amendment, under the approve
  // key or the override that stands in for it (P2 plan §8.3, §8.5).
  router.post(
    '/:id/decide',
    authenticate,
    authorizeAny('administrationPurchaseRequest.approve', 'approval.override'),
    validate({ body: DecideAdministrationPurchaseRequestSchema, params: IdParamSchema }),
    asyncHandler(decideAdministrationPurchaseRequest),
  );
  router.post(
    '/:id/return',
    authenticate,
    authorizeAny('administrationPurchaseRequest.approve', 'approval.override'),
    validate({ body: ReturnAdministrationPurchaseRequestSchema, params: IdParamSchema }),
    asyncHandler(returnAdministrationPurchaseRequest),
  );
  // Rows 6 to 8 (design §5.4): a cancel, or the requester's own withdrawal, under the read key —
  // the service picks the row from the status and the right from the caller (P2 plan §7.4).
  router.post(
    '/:id/cancel',
    authenticate,
    authorize('administrationPurchaseRequest.view'),
    validate({ body: CancelAdministrationPurchaseRequestSchema, params: IdParamSchema }),
    asyncHandler(cancelAdministrationPurchaseRequest),
  );
  // In-state (design §5.4; P4 plan §4.2): what is left of an approved request, once something on it
  // is ordered.
  router.post(
    '/:id/cancel-remainder',
    authenticate,
    authorize('administrationPurchaseRequest.cancel'),
    validate({ body: CancelAdministrationPurchaseRequestRemainderSchema, params: IdParamSchema }),
    asyncHandler(cancelAdministrationPurchaseRequestRemainder),
  );
  // A request's files (P2 plan §4.3; P2.6). A write takes either key of the acts that make the
  // draft, and is the requester's own on a draft — checked in the service, which knows the
  // request; a read is the record's, an approver's included. The multipart part comes first, so
  // its text fields are the body the schema reads; the category's own limit, 10 MB, is the one a
  // requester meets.
  router.post(
    '/:id/attachments',
    authenticate,
    authorizeAny('administrationPurchaseRequest.create', 'administrationPurchaseRequest.edit'),
    multipartUpload(ADMINISTRATION_REQUEST_ATTACHMENT_MAX_MB),
    validate({ body: AddAdministrationPurchaseRequestAttachmentSchema, params: IdParamSchema }),
    asyncHandler(addAdministrationPurchaseRequestAttachment),
  );
  router.get(
    '/:id/attachments/:attachmentId',
    authenticate,
    authorizeAny('administrationPurchaseRequest.view', 'administrationPurchaseRequest.approve'),
    validate({ params: AttachmentParamSchema }),
    asyncHandler(getAdministrationPurchaseRequestAttachment),
  );
  // The one DELETE removes a file's link, never a request (P2 plan §4.1).
  router.delete(
    '/:id/attachments/:attachmentId',
    authenticate,
    authorizeAny('administrationPurchaseRequest.create', 'administrationPurchaseRequest.edit'),
    validate({
      query: AdministrationPurchaseRequestAttachmentVersionQuerySchema,
      params: AttachmentParamSchema,
    }),
    asyncHandler(removeAdministrationPurchaseRequestAttachment),
  );
  return router;
};
