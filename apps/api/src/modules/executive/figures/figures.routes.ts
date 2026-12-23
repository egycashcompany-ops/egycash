// `/executive/figures` and its `/shipment-trend` — what the four figure screens read.
import { Router, type Request, type Response } from 'express';
import { ExecutiveFiguresQuerySchema, type ExecutiveFiguresQuery } from '@ecms/contracts';
import { authContext } from '../../../platform/auth';
import { asyncHandler, ok, validate, validated } from '../../../platform/web';
import { companyWide } from '../shared/company-wide';
import { executiveFiguresService } from './figures.service';

const figures = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, ExecutiveFiguresQuery>(req);
  ok(res, await executiveFiguresService.figures(query, authContext(req)));
};

const shipmentTrend = async (_req: Request, res: Response): Promise<void> => {
  ok(res, await executiveFiguresService.shipmentTrend());
};

export const buildExecutiveFiguresRouter = (): Router => {
  const router = Router();
  router.get(
    '/',
    ...companyWide('executiveOverview.view'),
    validate({ query: ExecutiveFiguresQuerySchema }),
    asyncHandler(figures),
  );
  router.get(
    '/shipment-trend',
    ...companyWide('executiveOverview.view'),
    asyncHandler(shipmentTrend),
  );
  return router;
};
