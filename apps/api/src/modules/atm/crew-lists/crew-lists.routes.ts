// «القطاعات والخطوط» (docs/12-planning/atm-crew-lists.md §5.2). The grant opens the route; which branch
// it reaches, and what needs it for the whole company, is the service's to ask. The boards read the
// lists inside their own payload, so no board key opens these. No DELETE: a row may hold any of them,
// and `isActive: false` is the honest "no longer offered".
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  AddAtmCrewLinesSchema,
  CreateAtmCrewSectorSchema,
  CreateAtmCrewTypeSchema,
  OrderAtmCrewLinesSchema,
  OrderAtmCrewSectorsSchema,
  OrderAtmCrewTypesSchema,
  UpdateAtmCrewLineSchema,
  UpdateAtmCrewSectorSchema,
  UpdateAtmCrewTypeSchema,
  objectId,
} from '@ecms/contracts';
import { authenticate } from '../../../platform/auth';
import { authorize } from '../../../platform/rbac';
import { asyncHandler, validate } from '../../../platform/web';
import {
  addAtmCrewLines,
  createAtmCrewSector,
  createAtmCrewType,
  getAtmCrewLists,
  orderAtmCrewLines,
  orderAtmCrewSectors,
  orderAtmCrewTypes,
  updateAtmCrewLine,
  updateAtmCrewSector,
  updateAtmCrewType,
} from './crew-lists.controller';

const params = z.object({ id: objectId() }).strict();
const manage = (): RequestHandler[] => [authenticate, authorize('atmCrewLists.manage')];

export const buildAtmCrewListsRouter = (): Router => {
  const router = Router();
  router.get('/', authenticate, authorize('atmCrewLists.view'), asyncHandler(getAtmCrewLists));

  // The orders are static paths, each before its `/:id`.
  router.post(
    '/sectors',
    ...manage(),
    validate({ body: CreateAtmCrewSectorSchema }),
    asyncHandler(createAtmCrewSector),
  );
  router.put(
    '/sectors/order',
    ...manage(),
    validate({ body: OrderAtmCrewSectorsSchema }),
    asyncHandler(orderAtmCrewSectors),
  );
  router.patch(
    '/sectors/:id',
    ...manage(),
    validate({ body: UpdateAtmCrewSectorSchema, params }),
    asyncHandler(updateAtmCrewSector),
  );
  router.post(
    '/sectors/:id/lines',
    ...manage(),
    validate({ body: AddAtmCrewLinesSchema, params }),
    asyncHandler(addAtmCrewLines),
  );
  router.put(
    '/sectors/:id/lines/order',
    ...manage(),
    validate({ body: OrderAtmCrewLinesSchema, params }),
    asyncHandler(orderAtmCrewLines),
  );
  router.patch(
    '/lines/:id',
    ...manage(),
    validate({ body: UpdateAtmCrewLineSchema, params }),
    asyncHandler(updateAtmCrewLine),
  );

  router.post(
    '/types',
    ...manage(),
    validate({ body: CreateAtmCrewTypeSchema }),
    asyncHandler(createAtmCrewType),
  );
  router.put(
    '/types/order',
    ...manage(),
    validate({ body: OrderAtmCrewTypesSchema }),
    asyncHandler(orderAtmCrewTypes),
  );
  router.patch(
    '/types/:id',
    ...manage(),
    validate({ body: UpdateAtmCrewTypeSchema, params }),
    asyncHandler(updateAtmCrewType),
  );
  return router;
};
