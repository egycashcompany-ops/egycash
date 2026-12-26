// The stock (P5 plan §4.1): `administrationStock.view` reads what each store within its reach holds,
// and the movements that made it so. Nothing here writes: a document's own routes post it.
import { Router } from 'express';
import {
  ListAdministrationStockBalancesQuerySchema,
  ListAdministrationStockMovementsQuerySchema,
} from '@ecms/contracts';
import { authenticate } from '../../../../platform/auth';
import { authorize } from '../../../../platform/rbac';
import { asyncHandler, validate } from '../../../../platform/web';
import {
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
  return router;
};
