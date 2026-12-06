// «القطاعات» (2026-12-01, docs/12-planning/atm-crew-board.md §6.2). Every route is the catalog's own
// grant, `operationsCatalog.manage` — the LIST too: the CIT crew board reads no sectors, and the ATM
// crew board reads them inside its own payload (D5), so no board key opens this list. The one grant
// of the reference surface (banks/bank.routes.ts), as «أنواع التشغيل»'s writes are.
import { Router } from 'express';
import { z } from 'zod';
import {
  CreateOperationsSectorSchema,
  ListOperationsReferenceQuerySchema,
  OrderOperationsSectorsSchema,
  UpdateOperationsSectorSchema,
  objectId,
} from '@ecms/contracts';
import { authenticate } from '../../../platform/auth';
import { authorize } from '../../../platform/rbac';
import { asyncHandler, validate } from '../../../platform/web';
import { createSector, listSectors, orderSectors, updateSector } from './sector.controller';

const IdParamSchema = z.object({ id: objectId() }).strict();

export const buildOperationsSectorsRouter = (): Router => {
  const router = Router();
  router.get(
    '/',
    authenticate,
    authorize('operationsCatalog.manage'),
    validate({ query: ListOperationsReferenceQuerySchema }),
    asyncHandler(listSectors),
  );
  router.post(
    '/',
    authenticate,
    authorize('operationsCatalog.manage'),
    validate({ body: CreateOperationsSectorSchema }),
    asyncHandler(createSector),
  );
  // The dragged order — static, before `/:id`.
  router.put(
    '/order',
    authenticate,
    authorize('operationsCatalog.manage'),
    validate({ body: OrderOperationsSectorsSchema }),
    asyncHandler(orderSectors),
  );
  // No DELETE, as every catalog here: a crew row may point at the sector, and `isActive: false` is
  // the honest "no longer offered" that leaves those rows reading their sector.
  router.patch(
    '/:id',
    authenticate,
    authorize('operationsCatalog.manage'),
    validate({ body: UpdateOperationsSectorSchema, params: IdParamSchema }),
    asyncHandler(updateSector),
  );
  return router;
};
