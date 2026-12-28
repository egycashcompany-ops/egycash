// The module's reports (P5 plan §4.1, §7.13, §8.3): «كارت صنف» and «كارت مخزن», read under
// `administrationStock.view` and taken away as a file under `administrationStock.export`, each within its own
// reach. They ride the stock's keys, for a card is the stock read another way. And «مطابقة الأرصدة»
// (§7.15), for who holds the first of them for the whole company. Nothing here writes.
import { Router } from 'express';
import {
  AdministrationItemCardQuerySchema,
  AdministrationStockIntegrityQuerySchema,
  AdministrationWarehouseCardQuerySchema,
  ExportAdministrationItemCardQuerySchema,
  ExportAdministrationWarehouseCardQuerySchema,
} from '@ecms/contracts';
import { authenticate } from '../../../platform/auth';
import { authorize } from '../../../platform/rbac';
import { asyncHandler, validate } from '../../../platform/web';
import {
  exportAdministrationItemCard,
  exportAdministrationWarehouseCard,
  getAdministrationItemCard,
  getAdministrationStockIntegrity,
  getAdministrationWarehouseCard,
} from './report.controller';

export const buildAdministrationReportsRouter = (): Router => {
  const router = Router();
  router.get(
    '/item-card',
    authenticate,
    authorize('administrationStock.view'),
    validate({ query: AdministrationItemCardQuerySchema }),
    asyncHandler(getAdministrationItemCard),
  );
  router.get(
    '/item-card/export',
    authenticate,
    authorize('administrationStock.export'),
    validate({ query: ExportAdministrationItemCardQuerySchema }),
    asyncHandler(exportAdministrationItemCard),
  );
  router.get(
    '/warehouse-card',
    authenticate,
    authorize('administrationStock.view'),
    validate({ query: AdministrationWarehouseCardQuerySchema }),
    asyncHandler(getAdministrationWarehouseCard),
  );
  router.get(
    '/warehouse-card/export',
    authenticate,
    authorize('administrationStock.export'),
    validate({ query: ExportAdministrationWarehouseCardQuerySchema }),
    asyncHandler(exportAdministrationWarehouseCard),
  );
  router.get(
    '/stock-integrity',
    authenticate,
    authorize('administrationStock.view'),
    validate({ query: AdministrationStockIntegrityQuerySchema }),
    asyncHandler(getAdministrationStockIntegrity),
  );
  return router;
};
