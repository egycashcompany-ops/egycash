// `GET /fleet/edit-rights` — may the caller make each full write on «السيارات» and «السائقين»?
//
// The browser asks this instead of resolving the full-edit branch itself: the answer depends on a
// company setting read by name against live branch data (`fleet-full-edit.ts`), and one server
// answer keeps the buttons and the routes from ever disagreeing. Open to a holder of any full-edit
// key; it reads his own grants and one setting, and no record.
import { Router, type Request, type Response } from 'express';
import { FLEET_FULL_EDIT_KEYS } from '@ecms/contracts';
import { authContext, authenticate } from '../../../platform/auth';
import { authorizeAny } from '../../../platform/rbac';
import { asyncHandler, ok } from '../../../platform/web';
import { fleetFullEditRights } from '../fleet-full-edit';

export const getFleetEditRights = async (req: Request, res: Response): Promise<void> => {
  ok(res, await fleetFullEditRights(authContext(req)));
};

export const buildFleetEditRightsRouter = (): Router => {
  const router = Router();
  router.get(
    '/',
    authenticate,
    authorizeAny(...FLEET_FULL_EDIT_KEYS),
    asyncHandler(getFleetEditRights),
  );
  return router;
};
