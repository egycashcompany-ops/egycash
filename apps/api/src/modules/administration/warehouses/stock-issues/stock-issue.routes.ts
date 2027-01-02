// Stock issues (P6 plan §4.1): `administrationStockIssue.view` reads the register and a record, within its
// branch; `administrationStockIssue.create` reads what is left to issue of a request at a store of a branch it
// reaches, writes a draft on it, changes it and cancels it. Both are asked of the store's branch. The issues of
// one request are for whoever reads that request, and no key of issues is asked. No issue is deleted: it ends
// in a terminal status. Its posting, its paper and its signed copy come with their slices.
import { Router } from 'express';
import { z } from 'zod';
import {
  AdministrationIssuableLinesQuerySchema,
  CancelAdministrationStockDocumentSchema,
  CreateAdministrationStockIssueSchema,
  ListAdministrationStockIssuesQuerySchema,
  UpdateAdministrationStockIssueSchema,
  objectId,
} from '@ecms/contracts';
import { authenticate } from '../../../../platform/auth';
import { authorize, authorizeAny } from '../../../../platform/rbac';
import { asyncHandler, validate } from '../../../../platform/web';
import {
  cancelAdministrationStockIssue,
  createAdministrationStockIssue,
  getAdministrationStockIssue,
  listAdministrationIssuableLines,
  listAdministrationRequestStockIssues,
  listAdministrationStockIssues,
  updateAdministrationStockIssue,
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
    '/:id/cancel',
    authenticate,
    authorize('administrationStockIssue.create'),
    validate({ params: IdParamSchema, body: CancelAdministrationStockDocumentSchema }),
    asyncHandler(cancelAdministrationStockIssue),
  );
  return router;
};
