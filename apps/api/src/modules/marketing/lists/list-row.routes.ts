// The three lists' routes (design §9): read by whoever holds a list's reading keys for the whole
// company, written by the keeper of the lists. A row is retired by an edit; there is no delete.
import { Router, type Request, type Response } from 'express';
import { z, type ZodType } from 'zod';
import {
  CreateMarketingListRowSchema,
  CreateMarketingServiceSchema,
  ListMarketingRowsQuerySchema,
  UpdateMarketingListRowSchema,
  objectId,
  type CreateMarketingListRow,
  type ListMarketingRowsQuery,
  type MarketingListRowDto,
  type UpdateMarketingListRow,
} from '@ecms/contracts';
import { authContext } from '../../../platform/auth';
import { companyWide } from '../../../platform/rbac';
import { asyncHandler, created, ok, okPage, validate, validated } from '../../../platform/web';
import { toMarketingListRowDto, toMarketingServiceDto } from '../marketing.mappers';
import { type MarketingListRowDoc } from './list-row.model';
import {
  marketingAreas,
  marketingPaperKinds,
  marketingServices,
  type MarketingListService,
} from './list-row.service';

const IdParamSchema = z.object({ id: objectId() }).strict();

const listRouter = <D extends MarketingListRowDoc, Create extends CreateMarketingListRow>(list: {
  service: MarketingListService<D, Create>;
  createSchema: ZodType<Create>;
  toDto: (row: D) => MarketingListRowDto;
  readKeys: [string, ...string[]];
}): Router => {
  const { service, createSchema, toDto, readKeys } = list;
  const router = Router();
  router.get(
    '/',
    ...companyWide(...readKeys),
    validate({ query: ListMarketingRowsQuerySchema }),
    asyncHandler(async (req: Request, res: Response) => {
      const { query } = validated<never, ListMarketingRowsQuery>(req);
      okPage(res, await service.list(query), toDto);
    }),
  );
  router.post(
    '/',
    ...companyWide('marketingCatalog.manage'),
    validate({ body: createSchema }),
    asyncHandler(async (req: Request, res: Response) => {
      const { body } = validated<Create>(req);
      created(res, toDto(await service.create(body, authContext(req))));
    }),
  );
  router.patch(
    '/:id',
    ...companyWide('marketingCatalog.manage'),
    validate({ body: UpdateMarketingListRowSchema, params: IdParamSchema }),
    asyncHandler(async (req: Request, res: Response) => {
      const { body, params } = validated<UpdateMarketingListRow, never, { id: string }>(req);
      ok(res, toDto(await service.update(params.id, body, authContext(req))));
    }),
  );
  return router;
};

export const buildMarketingServicesRouter = (): Router =>
  listRouter({
    service: marketingServices,
    createSchema: CreateMarketingServiceSchema,
    toDto: toMarketingServiceDto,
    readKeys: ['marketingCatalog.view'],
  });

export const buildMarketingAreasRouter = (): Router =>
  listRouter({
    service: marketingAreas,
    createSchema: CreateMarketingListRowSchema,
    toDto: toMarketingListRowDto,
    readKeys: ['marketingCatalog.view'],
  });

/** Read with a client's own key too: whoever adds a paper to a client chooses its kind. */
export const buildMarketingPaperKindsRouter = (): Router =>
  listRouter({
    service: marketingPaperKinds,
    createSchema: CreateMarketingListRowSchema,
    toDto: toMarketingListRowDto,
    readKeys: ['marketingCatalog.view', 'marketingClient.view'],
  });
