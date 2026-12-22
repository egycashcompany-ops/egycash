import { Router } from 'express';
import { z } from 'zod';
import {
  CreateFleetDriverProfileSchema,
  FLEET_LICENCE_EXPIRY_KEYS,
  FLEET_LICENCE_IMAGE_KEYS,
  ListFleetDriversQuerySchema,
  SetFleetDriverLicenseExpirySchema,
  SetFleetDriverLicenseImageFieldsSchema,
  UpdateFleetDriverProfileSchema,
  objectId,
} from '@ecms/contracts';
import { authenticate } from '../../../platform/auth';
import { authorize, authorizeAny } from '../../../platform/rbac';
import { asyncHandler, validate } from '../../../platform/web';
import { fleetFullEditOnly } from '../fleet-full-edit';
import { multipartSingle } from '../license-image-upload';
import {
  createDriverProfile,
  deleteDriverLicenseImage,
  getDriverLicenseImage,
  getDriverProfile,
  listDriverProfiles,
  putDriverLicenseImageForEmployee,
  setDriverLicenseExpiry,
  updateDriverProfile,
  uploadDriverLicenseImage,
} from './driver-profile.controller';

const IdParamSchema = z.object({ id: objectId() }).strict();
const EmployeeParamSchema = z.object({ employeeId: objectId() }).strict();

export const buildFleetDriversRouter = (): Router => {
  const router = Router();
  router.get(
    '/',
    authenticate,
    authorize('fleetDriver.view'),
    validate({ query: ListFleetDriversQuerySchema }),
    asyncHandler(listDriverProfiles),
  );
  router.get(
    '/:id',
    authenticate,
    authorize('fleetDriver.view'),
    validate({ params: IdParamSchema }),
    asyncHandler(getDriverProfile),
  );
  router.post(
    '/',
    authenticate,
    authorize('fleetDriver.manage'),
    fleetFullEditOnly('fleetDriver.manage'),
    validate({ body: CreateFleetDriverProfileSchema }),
    asyncHandler(createDriverProfile),
  );
  router.patch(
    '/:id',
    authenticate,
    authorize('fleetDriver.manage'),
    fleetFullEditOnly('fleetDriver.manage'),
    validate({ body: UpdateFleetDriverProfileSchema, params: IdParamSchema }),
    asyncHandler(updateDriverProfile),
  );
  // A branch user outside the full-edit branch edits no driver, but keeps the licence's two facts
  // current (owner, 2026-12-14 and 2026-12-22). Each has its own key, or `manage`, restricted or
  // not, inside the writer's reach; a driver with no file yet gets one carrying that fact alone.
  // By the EMPLOYEE, so a row of «السائقين» with no file is reached the same way as one with.
  router.patch(
    '/employee/:employeeId/license-expiry',
    authenticate,
    authorizeAny(...FLEET_LICENCE_EXPIRY_KEYS),
    validate({ body: SetFleetDriverLicenseExpirySchema, params: EmployeeParamSchema }),
    asyncHandler(setDriverLicenseExpiry),
  );
  router.post(
    '/employee/:employeeId/license-image',
    authenticate,
    authorizeAny(...FLEET_LICENCE_IMAGE_KEYS),
    multipartSingle(),
    validate({ body: SetFleetDriverLicenseImageFieldsSchema, params: EmployeeParamSchema }),
    asyncHandler(putDriverLicenseImageForEmployee),
  );
  // The licence image rides on the DRIVER PROFILE's own grants: whoever may manage a profile may
  // manage its licence scan, and whoever may view one may see it. A full writer's only here
  // (`fleetFullEditOnly`, before multer); a branch user uploads or replaces it through the route
  // above, and never deletes it.
  router.get(
    '/:id/license-image',
    authenticate,
    authorize('fleetDriver.view'),
    validate({ params: IdParamSchema }),
    asyncHandler(getDriverLicenseImage),
  );
  router.post(
    '/:id/license-image',
    authenticate,
    authorize('fleetDriver.manage'),
    fleetFullEditOnly('fleetDriver.manage'),
    multipartSingle(),
    validate({ params: IdParamSchema }),
    asyncHandler(uploadDriverLicenseImage),
  );
  router.delete(
    '/:id/license-image',
    authenticate,
    authorize('fleetDriver.manage'),
    fleetFullEditOnly('fleetDriver.manage'),
    validate({ params: IdParamSchema }),
    asyncHandler(deleteDriverLicenseImage),
  );
  return router;
};
