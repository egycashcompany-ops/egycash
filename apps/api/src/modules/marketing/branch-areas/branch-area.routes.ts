// «تعيين المناطق» (design §9): the banks to choose from, one bank's branches with their areas, and the
// save of what changed. By bank and not by client, since a route's other end may be a branch of a
// bank that is no client (§5.4).
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  ListMarketingBranchAreasQuerySchema,
  SaveMarketingBranchAreasSchema,
  objectId,
  type ListMarketingBranchAreasQuery,
  type SaveMarketingBranchAreas,
  type SaveMarketingBranchAreasResultDto,
} from '@ecms/contracts';
import { authContext } from '../../../platform/auth';
import { companyWide } from '../../../platform/rbac';
import { asyncHandler, ok, validate, validated } from '../../../platform/web';
import { marketingBranchAreaService as service } from './branch-area.service';

const BankParamSchema = z.object({ bankId: objectId() }).strict();
type BankParam = { bankId: string };

export const buildMarketingBranchAreasRouter = (): Router => {
  const router = Router();
  router.get(
    '/banks',
    ...companyWide('marketingCatalog.view'),
    asyncHandler(async (_req: Request, res: Response) => {
      ok(res, await service.banks());
    }),
  );
  router.get(
    '/banks/:bankId',
    ...companyWide('marketingCatalog.view'),
    validate({ params: BankParamSchema, query: ListMarketingBranchAreasQuerySchema }),
    asyncHandler(async (req: Request, res: Response) => {
      const { params, query } = validated<never, ListMarketingBranchAreasQuery, BankParam>(req);
      const { items, meta } = await service.list(params.bankId, query);
      ok(res, items, meta);
    }),
  );
  router.patch(
    '/banks/:bankId',
    ...companyWide('marketingCatalog.manage'),
    validate({ params: BankParamSchema, body: SaveMarketingBranchAreasSchema }),
    asyncHandler(async (req: Request, res: Response) => {
      const { body, params } = validated<SaveMarketingBranchAreas, never, BankParam>(req);
      const saved = await service.save(params.bankId, body, authContext(req));
      ok<SaveMarketingBranchAreasResultDto>(res, { saved });
    }),
  );
  return router;
};
