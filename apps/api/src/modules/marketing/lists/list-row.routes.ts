// The three lists' routes (design §9): read by whoever holds a list's reading keys for the whole
// company, written by the keeper of the lists. A row is retired by an edit; there is no delete.
import { Router, type Request, type Response } from 'express';
import { z, type ZodType } from 'zod';
import {
  CreateMarketingAreaSchema,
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
import {
  toMarketingAreaDto,
  toMarketingListRowDto,
  toMarketingServiceDto,
} from '../marketing.mappers';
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
  /** What answers these rows, once whatever else they name has been read. */
  dtoOf: (rows: readonly D[]) => Promise<(row: D) => MarketingListRowDto>;
  readKeys: [string, ...string[]];
}): Router => {
  const { service, createSchema, dtoOf, readKeys } = list;
  const one = async (row: D): Promise<MarketingListRowDto> => (await dtoOf([row]))(row);
  const router = Router();
  router.get(
    '/',
    ...companyWide(...readKeys),
    validate({ query: ListMarketingRowsQuerySchema }),
    asyncHandler(async (req: Request, res: Response) => {
      const { query } = validated<never, ListMarketingRowsQuery>(req);
      const page = await service.list(query);
      okPage(res, page, await dtoOf(page.items));
    }),
  );
  router.post(
    '/',
    ...companyWide('marketingCatalog.manage'),
    validate({ body: createSchema }),
    asyncHandler(async (req: Request, res: Response) => {
      const { body } = validated<Create>(req);
      created(res, await one(await service.create(body, authContext(req))));
    }),
  );
  router.patch(
    '/:id',
    ...companyWide('marketingCatalog.manage'),
    validate({ body: UpdateMarketingListRowSchema, params: IdParamSchema }),
    asyncHandler(async (req: Request, res: Response) => {
      const { body, params } = validated<UpdateMarketingListRow, never, { id: string }>(req);
      ok(res, await one(await service.update(params.id, body, authContext(req))));
    }),
  );
  return router;
};

export const buildMarketingServicesRouter = (): Router =>
  listRouter({
    service: marketingServices,
    createSchema: CreateMarketingServiceSchema,
    dtoOf: async () => toMarketingServiceDto,
    readKeys: ['marketingCatalog.view'],
  });

export const buildMarketingAreasRouter = (): Router =>
  listRouter({
    service: marketingAreas,
    createSchema: CreateMarketingAreaSchema,
    dtoOf: async (rows) => {
      const around = rows.flatMap((row) =>
        row.insideAreaId == null ? [] : [String(row.insideAreaId)],
      );
      const names = await marketingAreas.names(around);
      return (row) => toMarketingAreaDto(row, names);
    },
    readKeys: ['marketingCatalog.view'],
  });

/** Read with a client's own key too: whoever adds a paper to a client chooses its kind. */
export const buildMarketingPaperKindsRouter = (): Router =>
  listRouter({
    service: marketingPaperKinds,
    createSchema: CreateMarketingListRowSchema,
    dtoOf: async () => toMarketingListRowDto,
    readKeys: ['marketingCatalog.view', 'marketingClient.view'],
  });
