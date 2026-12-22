import { Router } from 'express';
import { z } from 'zod';
import {
  ChangeFleetVehicleStatusSchema,
  CreateFleetVehicleSchema,
  ListFleetVehiclesQuerySchema,
  UpdateFleetVehicleSchema,
  objectId,
} from '@ecms/contracts';
import { authenticate } from '../../../platform/auth';
import { authorize } from '../../../platform/rbac';
import { asyncHandler, validate } from '../../../platform/web';
import { fleetFullEditOnly } from '../fleet-full-edit';
import { multipartSingle } from '../license-image-upload';
import {
  changeVehicleStatus,
  createVehicle,
  deleteVehicle,
  deleteVehicleLicenseImage,
  fixVehicleLicenseImage,
  getDefaultBranch,
  getVehicle,
  getVehicleLicenseImage,
  listVehicles,
  updateVehicle,
  uploadVehicleLicenseImage,
} from './vehicle.controller';

const IdParamSchema = z.object({ id: objectId() }).strict();

export const buildFleetVehiclesRouter = (): Router => {
  const router = Router();
  router.get(
    '/',
    authenticate,
    authorize('fleetVehicle.view'),
    validate({ query: ListFleetVehiclesQuerySchema }),
    asyncHandler(listVehicles),
  );
  // Declared before '/:id' so the literal path wins over the parameter.
  router.get(
    '/default-branch',
    authenticate,
    authorize('fleetVehicle.view'),
    asyncHandler(getDefaultBranch),
  );
  router.get(
    '/:id',
    authenticate,
    authorize('fleetVehicle.view'),
    validate({ params: IdParamSchema }),
    asyncHandler(getVehicle),
  );
  router.post(
    '/',
    authenticate,
    authorize('fleetVehicle.create'),
    fleetFullEditOnly('fleetVehicle.create'),
    validate({ body: CreateFleetVehicleSchema }),
    asyncHandler(createVehicle),
  );
  router.patch(
    '/:id',
    authenticate,
    authorize('fleetVehicle.edit'),
    fleetFullEditOnly('fleetVehicle.edit'),
    validate({ body: UpdateFleetVehicleSchema, params: IdParamSchema }),
    asyncHandler(updateVehicle),
  );
  router.post(
    '/:id/status',
    authenticate,
    authorize('fleetVehicle.changeStatus'),
    fleetFullEditOnly('fleetVehicle.changeStatus'),
    validate({ body: ChangeFleetVehicleStatusSchema, params: IdParamSchema }),
    asyncHandler(changeVehicleStatus),
  );
  router.delete(
    '/:id',
    authenticate,
    authorize('fleetVehicle.delete'),
    fleetFullEditOnly('fleetVehicle.delete'),
    validate({ params: IdParamSchema }),
    asyncHandler(deleteVehicle),
  );
  // The license image rides on the VEHICLE's own grants (§13): whoever may edit a vehicle may
  // manage its license scan, and whoever may view one may see it. No separate permission: a branch
  // user outside the full-edit branch changes nothing on «السيارات», its picture included (owner,
  // 2026-12-22) — every write here is a full writer's (`fleetFullEditOnly`, before multer).
  router.get(
    '/:id/license-image',
    authenticate,
    authorize('fleetVehicle.view'),
    validate({ params: IdParamSchema }),
    asyncHandler(getVehicleLicenseImage),
  );
  router.post(
    '/:id/license-image',
    authenticate,
    authorize('fleetVehicle.edit'),
    fleetFullEditOnly('fleetVehicle.edit'),
    multipartSingle(),
    validate({ params: IdParamSchema }),
    asyncHandler(uploadVehicleLicenseImage),
  );
  // The wand: the licence cut out of its photo and stood upright, filed as the photo's next version.
  // An edit of the scan like a re-upload, so the same grant.
  router.post(
    '/:id/license-image/fix',
    authenticate,
    authorize('fleetVehicle.edit'),
    fleetFullEditOnly('fleetVehicle.edit'),
    validate({ params: IdParamSchema }),
    asyncHandler(fixVehicleLicenseImage),
  );
  router.delete(
    '/:id/license-image',
    authenticate,
    authorize('fleetVehicle.edit'),
    fleetFullEditOnly('fleetVehicle.edit'),
    validate({ params: IdParamSchema }),
    asyncHandler(deleteVehicleLicenseImage),
  );
  return router;
};
