// The stock (P5 plan §4.1): `administrationStock.view` reads what each store within its reach holds,
// and the movements that made it so; `administrationStock.export` takes either list away as a file, within
// its own reach. Nothing here writes: a document's own routes post it.
import { Router } from 'express';
import {
  ExportAdministrationStockBalancesQuerySchema,
  ExportAdministrationStockMovementsQuerySchema,
  ListAdministrationStockBalancesQuerySchema,
  ListAdministrationStockMovementsQuerySchema,
} from '@ecms/contracts';
import { authenticate } from '../../../../platform/auth';
import { authorize } from '../../../../platform/rbac';
import { asyncHandler, validate } from '../../../../platform/web';
import {
  exportAdministrationStockBalances,
  exportAdministrationStockMovements,
  listAdministrationStockBalances,
  listAdministrationStockMovements,
} from './stock.controller';

export const buildAdministrationStockBalancesRouter = (): Router => {
  const router = Router();
  router.get(
    '/',
    authenticate,
    authorize('administrationStock.view'),
    validate({ query: ListAdministrationStockBalancesQuerySchema }),
    asyncHandler(listAdministrationStockBalances),
  );
  router.get(
    '/export',
    authenticate,
    authorize('administrationStock.export'),
    validate({ query: ExportAdministrationStockBalancesQuerySchema }),
    asyncHandler(exportAdministrationStockBalances),
  );
  return router;
};

export const buildAdministrationStockMovementsRouter = (): Router => {
  const router = Router();
  router.get(
    '/',
    authenticate,
    authorize('administrationStock.view'),
    validate({ query: ListAdministrationStockMovementsQuerySchema }),
    asyncHandler(listAdministrationStockMovements),
  );
  router.get(
    '/export',
    authenticate,
    authorize('administrationStock.export'),
    validate({ query: ExportAdministrationStockMovementsQuerySchema }),
    asyncHandler(exportAdministrationStockMovements),
  );
  return router;
};
