// The price tables' routes (design §9). Reading one takes the contract's key, and then what reading its
// prices takes (§8), which the service asks since it depends on the document.
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  RebaseMarketingPriceTableSchema,
  SaveMarketingPriceTableSchema,
  objectId,
  type RebaseMarketingPriceTable,
  type SaveMarketingPriceTable,
} from '@ecms/contracts';
import { authContext } from '../../../platform/auth';
import { companyWide } from '../../../platform/rbac';
import { asyncHandler, ok, validate, validated } from '../../../platform/web';
import { sourceUnavailableRefusal } from '../shared/refusals';
import { marketingCurrencies, marketingPriceTableService as service } from './price-table.service';

const IdParamSchema = z.object({ id: objectId() }).strict();
type IdParam = { id: string };

export const buildMarketingPriceTablesRouter = (): Router => {
  const router = Router();
  router.get(
    '/:id',
    ...companyWide('marketingContract.view'),
    validate({ params: IdParamSchema }),
    asyncHandler(async (req: Request, res: Response) => {
      const { params } = validated<never, never, IdParam>(req);
      ok(res, await service.view(params.id, authContext(req)));
    }),
  );
  router.put(
    '/:id',
    ...companyWide('marketingPrice.edit'),
    validate({ body: SaveMarketingPriceTableSchema, params: IdParamSchema }),
    asyncHandler(async (req: Request, res: Response) => {
      const { body, params } = validated<SaveMarketingPriceTable, never, IdParam>(req);
      ok(res, await service.save(params.id, body, authContext(req)));
    }),
  );
  router.post(
    '/:id/base',
    ...companyWide('marketingPrice.edit'),
    validate({ body: RebaseMarketingPriceTableSchema, params: IdParamSchema }),
    asyncHandler(async (req: Request, res: Response) => {
      const { body, params } = validated<RebaseMarketingPriceTable, never, IdParam>(req);
      ok(res, await service.rebase(params.id, body, authContext(req)));
    }),
  );
  return router;
};

/** Operations' currencies, through the seam, for whoever reads prices. */
export const buildMarketingCurrenciesRouter = (): Router => {
  const router = Router();
  router.get(
    '/',
    ...companyWide('marketingPrice.view'),
    asyncHandler(async (_req: Request, res: Response) => {
      const currencies = await marketingCurrencies();
      if (currencies === null) throw sourceUnavailableRefusal('currencies');
      ok(res, currencies);
    }),
  );
  return router;
};
