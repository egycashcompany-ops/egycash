import { Router } from 'express';
import { z } from 'zod';
import {
  CreateFleetDriverExtraSchema,
  FleetDriverExtraSummaryQuerySchema,
  ListFleetDriverExtrasQuerySchema,
  UpdateFleetDriverExtraSchema,
  objectId,
} from '@ecms/contracts';
import { authenticate } from '../../../platform/auth';
import { authorize } from '../../../platform/rbac';
import { asyncHandler, validate } from '../../../platform/web';
import {
  createDriverExtra,
  deleteDriverExtra,
  driverExtraSummary,
  listDriverExtras,
  updateDriverExtra,
} from './driver-extra.controller';

const IdParamSchema = z.object({ id: objectId() }).strict();

export const buildFleetDriverExtrasRouter = (): Router => {
  const router = Router();
  // The period export — over the whole filtered set, never a page, on the screen's own view key
  // like every Fleet Excel button. Before `/:id`, which would otherwise read `summary` as an id.
  router.get(
    '/summary',
    authenticate,
    authorize('fleetDriverExtra.view'),
    validate({ query: FleetDriverExtraSummaryQuerySchema }),
    asyncHandler(driverExtraSummary),
  );
  router.get(
    '/',
    authenticate,
    authorize('fleetDriverExtra.view'),
    validate({ query: ListFleetDriverExtrasQuerySchema }),
    asyncHandler(listDriverExtras),
  );
  router.post(
    '/',
    authenticate,
    authorize('fleetDriverExtra.create'),
    validate({ body: CreateFleetDriverExtraSchema }),
    asyncHandler(createDriverExtra),
  );
  router.patch(
    '/:id',
    authenticate,
    authorize('fleetDriverExtra.edit'),
    validate({ body: UpdateFleetDriverExtraSchema, params: IdParamSchema }),
    asyncHandler(updateDriverExtra),
  );
  router.delete(
    '/:id',
    authenticate,
    authorize('fleetDriverExtra.delete'),
    validate({ params: IdParamSchema }),
    asyncHandler(deleteDriverExtra),
  );
  return router;
};
