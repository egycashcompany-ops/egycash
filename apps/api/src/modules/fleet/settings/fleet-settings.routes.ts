// `/fleet/settings` — «إعدادات الحركة»'s values. Read through the platform's GET /settings/me like
// every setting; SAVED here, behind the screen's own key — see fleet-settings.service.ts.
import { Router } from 'express';
import { SetFleetSettingSchema } from '@ecms/contracts';
import { authenticate } from '../../../platform/auth';
import { authorize } from '../../../platform/rbac';
import { asyncHandler, validate } from '../../../platform/web';
import { setFleetSetting } from './fleet-settings.controller';
import { FLEET_SETTINGS_KEY } from './fleet-settings.service';

export const buildFleetSettingsRouter = (): Router => {
  const router = Router();
  router.patch(
    '/values',
    authenticate,
    authorize(FLEET_SETTINGS_KEY),
    validate({ body: SetFleetSettingSchema }),
    asyncHandler(setFleetSetting),
  );
  return router;
};
