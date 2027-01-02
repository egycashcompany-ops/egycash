// Stock issues (P6 plan §4.1): `administrationStockIssue.view` reads the register and a record, within its
// branch; `administrationStockIssue.create` reads what is left to issue of a request at a store of a branch it
// reaches, writes a draft on it, changes it, posts it, cancels it and files its signed copy; and
// `administrationStockIssue.print` prints it. Each is asked of the store's branch. The issues of one request
// are for whoever reads that request, and no key of issues is asked; what may still come back of an issue is
// for whoever reads issues or writes returns. No issue is deleted: it ends in a terminal status, and the
// DELETE here withdraws its signed copy.
import { Router } from 'express';
import { z } from 'zod';
import {
  ADMINISTRATION_SIGNED_PAPER_MAX_MB,
  AdministrationIssuableLinesQuerySchema,
  AdministrationIssueReturnableLinesQuerySchema,
  AdministrationStockDocumentFileVersionSchema,
  CancelAdministrationStockDocumentSchema,
  CreateAdministrationStockIssueSchema,
  ListAdministrationStockIssuesQuerySchema,
  PostAdministrationStockDocumentSchema,
  PrintAdministrationStockDocumentSchema,
  UpdateAdministrationStockIssueSchema,
  objectId,
} from '@ecms/contracts';
import { authenticate } from '../../../../platform/auth';
import { authorize, authorizeAny } from '../../../../platform/rbac';
import { asyncHandler, validate } from '../../../../platform/web';
import { multipartUpload } from '../../shared/file-upload';
import {
  cancelAdministrationStockIssue,
  createAdministrationStockIssue,
  fileAdministrationStockIssueSignedCopy,
  getAdministrationStockIssue,
  getAdministrationStockIssueSignedCopy,
  listAdministrationIssuableLines,
  listAdministrationIssueReturnableLines,
  listAdministrationRequestStockIssues,
  listAdministrationStockIssues,
  postAdministrationStockIssue,
  printAdministrationStockIssue,
  updateAdministrationStockIssue,
  withdrawAdministrationStockIssueSignedCopy,
} from './stock-issue.controller';

const IdParamSchema = z.object({ id: objectId() }).strict();

export const buildAdministrationStockIssuesRouter = (): Router => {
  const router = Router();
  router.get(
    '/',
    authenticate,
    authorize('administrationStockIssue.view'),
    validate({ query: ListAdministrationStockIssuesQuerySchema }),
    asyncHandler(listAdministrationStockIssues),
  );
  // Before `/:id`: they are no ids.
  router.get(
    '/issuable-lines',
    authenticate,
    authorize('administrationStockIssue.create'),
    validate({ query: AdministrationIssuableLinesQuerySchema }),
    asyncHandler(listAdministrationIssuableLines),
  );
  // Each key answers within its own reach: a writer of returns need open no issue.
  router.get(
    '/returnable-lines',
    authenticate,
    authorizeAny('administrationStockIssue.view', 'administrationStockReturn.create'),
    validate({ query: AdministrationIssueReturnableLinesQuerySchema }),
    asyncHandler(listAdministrationIssueReturnableLines),
  );
  // The id is the request's.
  router.get(
    '/of-request/:id',
    authenticate,
    authorizeAny('administrationMaterialRequest.view', 'administrationMaterialRequest.approve'),
    validate({ params: IdParamSchema }),
    asyncHandler(listAdministrationRequestStockIssues),
  );
  router.get(
    '/:id',
    authenticate,
    authorize('administrationStockIssue.view'),
    validate({ params: IdParamSchema }),
    asyncHandler(getAdministrationStockIssue),
  );
  router.post(
    '/',
    authenticate,
    authorize('administrationStockIssue.create'),
    validate({ body: CreateAdministrationStockIssueSchema }),
    asyncHandler(createAdministrationStockIssue),
  );
  router.patch(
    '/:id',
    authenticate,
    authorize('administrationStockIssue.create'),
    validate({ params: IdParamSchema, body: UpdateAdministrationStockIssueSchema }),
    asyncHandler(updateAdministrationStockIssue),
  );
  router.post(
    '/:id/post',
    authenticate,
    authorize('administrationStockIssue.create'),
    validate({ params: IdParamSchema, body: PostAdministrationStockDocumentSchema }),
    asyncHandler(postAdministrationStockIssue),
  );
  router.post(
    '/:id/cancel',
    authenticate,
    authorize('administrationStockIssue.create'),
    validate({ params: IdParamSchema, body: CancelAdministrationStockDocumentSchema }),
    asyncHandler(cancelAdministrationStockIssue),
  );
  router.post(
    '/:id/print',
    authenticate,
    authorize('administrationStockIssue.print'),
    validate({ params: IdParamSchema, body: PrintAdministrationStockDocumentSchema }),
    asyncHandler(printAdministrationStockIssue),
  );
  router.get(
    '/:id/signed-copy',
    authenticate,
    authorize('administrationStockIssue.view'),
    validate({ params: IdParamSchema }),
    asyncHandler(getAdministrationStockIssueSignedCopy),
  );
  // The multipart part comes first, so its text fields are the body the schema reads.
  router.post(
    '/:id/signed-copy',
    authenticate,
    authorize('administrationStockIssue.create'),
    multipartUpload(ADMINISTRATION_SIGNED_PAPER_MAX_MB),
    validate({ params: IdParamSchema, body: AdministrationStockDocumentFileVersionSchema }),
    asyncHandler(fileAdministrationStockIssueSignedCopy),
  );
  router.delete(
    '/:id/signed-copy',
    authenticate,
    authorize('administrationStockIssue.create'),
    validate({ params: IdParamSchema, query: AdministrationStockDocumentFileVersionSchema }),
    asyncHandler(withdrawAdministrationStockIssueSignedCopy),
  );
  return router;
};
