// The clients' routes (design §9). Every key counts for the whole company only (`companyWide`). There
// is no delete of a client: `isActive: false` retires it. The two DELETEs let go of a paper or a link.
import { Router } from 'express';
import { z } from 'zod';
import {
  AddMarketingClientLinkSchema,
  AddMarketingClientPaperSchema,
  CreateMarketingClientSchema,
  ListMarketingClientsQuerySchema,
  MARKETING_CLIENT_PAPER_MAX_MB,
  MarketingClientLinkSchema,
  MarketingClientVersionQuerySchema,
  UpdateMarketingClientSchema,
  objectId,
} from '@ecms/contracts';
import { multipartUpload } from '../../../platform/files';
import { companyWide } from '../../../platform/rbac';
import { asyncHandler, validate } from '../../../platform/web';
import {
  addMarketingClientLink,
  addMarketingClientPaper,
  createMarketingClient,
  getMarketingClient,
  getMarketingClientPaper,
  listMarketingClients,
  listUnlinkedClientRows,
  removeMarketingClientLink,
  removeMarketingClientPaper,
  updateMarketingClient,
} from './client.controller';

const IdParamSchema = z.object({ id: objectId() }).strict();
const PaperParamSchema = z.object({ id: objectId(), paperId: objectId() }).strict();
const LinkParamSchema = MarketingClientLinkSchema.extend({ id: objectId() }).strict();

export const buildMarketingClientsRouter = (): Router => {
  const router = Router();
  router.get(
    '/',
    ...companyWide('marketingClient.view'),
    validate({ query: ListMarketingClientsQuerySchema }),
    asyncHandler(listMarketingClients),
  );
  router.post(
    '/',
    ...companyWide('marketingClient.create'),
    validate({ body: CreateMarketingClientSchema }),
    asyncHandler(createMarketingClient),
  );
  router.get(
    '/:id',
    ...companyWide('marketingClient.view'),
    validate({ params: IdParamSchema }),
    asyncHandler(getMarketingClient),
  );
  router.patch(
    '/:id',
    ...companyWide('marketingClient.edit'),
    validate({ body: UpdateMarketingClientSchema, params: IdParamSchema }),
    asyncHandler(updateMarketingClient),
  );
  // The multipart part comes first, so its text fields are the body the schema reads.
  router.post(
    '/:id/papers',
    ...companyWide('marketingClient.edit'),
    multipartUpload(MARKETING_CLIENT_PAPER_MAX_MB),
    validate({ body: AddMarketingClientPaperSchema, params: IdParamSchema }),
    asyncHandler(addMarketingClientPaper),
  );
  router.get(
    '/:id/papers/:paperId',
    ...companyWide('marketingClient.view'),
    validate({ params: PaperParamSchema }),
    asyncHandler(getMarketingClientPaper),
  );
  router.delete(
    '/:id/papers/:paperId',
    ...companyWide('marketingClient.edit'),
    validate({ params: PaperParamSchema, query: MarketingClientVersionQuerySchema }),
    asyncHandler(removeMarketingClientPaper),
  );
  router.post(
    '/:id/links',
    ...companyWide('marketingClient.edit'),
    validate({ body: AddMarketingClientLinkSchema, params: IdParamSchema }),
    asyncHandler(addMarketingClientLink),
  );
  router.delete(
    '/:id/links/:source/:sourceId',
    ...companyWide('marketingClient.edit'),
    validate({ params: LinkParamSchema, query: MarketingClientVersionQuerySchema }),
    asyncHandler(removeMarketingClientLink),
  );
  return router;
};

/** The rows of the other lists that wait for a client. */
export const buildMarketingClientSourcesRouter = (): Router => {
  const router = Router();
  router.get(
    '/unlinked',
    ...companyWide('marketingClient.view'),
    asyncHandler(listUnlinkedClientRows),
  );
  return router;
};
