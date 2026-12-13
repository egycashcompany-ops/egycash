// `/security/weapons` — «عهدة السلاح» (SEC-7).
//
// `/filter-options` sits BEFORE `/:id`, as every literal segment must, or the word would be read
// as a weapon id and answer 404 to a request that is not asking for a weapon at all.
//
// THE TWO CUSTODY ROUTES ARE POSTS, not patches, and they are separate from `PATCH /:id`. Handing
// a weapon over is an EVENT the register records, not a field somebody sets: it appends to a
// history, it is refused while the weapon is out, and it answers a different permission
// (`weapon.handover`) from the one that corrects a typo in «البيان».
import { Router } from 'express';
import {
  CreateSecurityWeaponSchema,
  HandOverSecurityWeaponSchema,
  ListSecurityWeaponsQuerySchema,
  ReturnSecurityWeaponSchema,
  SecurityWeaponIdParamSchema,
  UpdateSecurityWeaponSchema,
} from '@ecms/contracts';
import { authenticate } from '../../../platform/auth';
import { authorize } from '../../../platform/rbac';
import { asyncHandler, validate } from '../../../platform/web';
import {
  createWeapon,
  deleteWeapon,
  getWeapon,
  handOverWeapon,
  listWeaponFilterOptions,
  listWeapons,
  returnWeapon,
  updateWeapon,
} from './weapon.controller';

export const buildSecurityWeaponsRouter = (): Router => {
  const router = Router();
  router.get(
    '/',
    authenticate,
    authorize('weapon.view'),
    validate({ query: ListSecurityWeaponsQuerySchema }),
    asyncHandler(listWeapons),
  );
  // Before '/:id'.
  router.get(
    '/filter-options',
    authenticate,
    authorize('weapon.view'),
    asyncHandler(listWeaponFilterOptions),
  );
  router.post(
    '/',
    authenticate,
    authorize('weapon.create'),
    validate({ body: CreateSecurityWeaponSchema }),
    asyncHandler(createWeapon),
  );
  router.get(
    '/:id',
    authenticate,
    authorize('weapon.view'),
    validate({ params: SecurityWeaponIdParamSchema }),
    asyncHandler(getWeapon),
  );
  router.patch(
    '/:id',
    authenticate,
    authorize('weapon.edit'),
    validate({ body: UpdateSecurityWeaponSchema, params: SecurityWeaponIdParamSchema }),
    asyncHandler(updateWeapon),
  );
  router.post(
    '/:id/handover',
    authenticate,
    authorize('weapon.handover'),
    validate({ body: HandOverSecurityWeaponSchema, params: SecurityWeaponIdParamSchema }),
    asyncHandler(handOverWeapon),
  );
  router.post(
    '/:id/return',
    authenticate,
    authorize('weapon.handover'),
    validate({ body: ReturnSecurityWeaponSchema, params: SecurityWeaponIdParamSchema }),
    asyncHandler(returnWeapon),
  );
  router.delete(
    '/:id',
    authenticate,
    authorize('weapon.delete'),
    validate({ params: SecurityWeaponIdParamSchema }),
    asyncHandler(deleteWeapon),
  );
  return router;
};
