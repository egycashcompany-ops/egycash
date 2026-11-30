// /hr/attendance/mobile-devices — «موبايلات الحضور» (D13). authenticate → authorize → validate.
//
// Two routes, because the page has two jobs: the list (`attendanceMobileDevice.view`) and the
// removal (`attendanceMobileDevice.revoke`). There is no approval route — a phone is the person's
// the moment they register it (owner, 2026-11-30) — and no create: only the employee registers a
// phone, from the phone, through their own `/hr/attendance/mobile/me/device`.
import { Router } from 'express';
import { z } from 'zod';
import { ListMobileDevicesQuerySchema, objectId, RevokeMobileDeviceSchema } from '@ecms/contracts';
import { asyncHandler, validate } from '../../../../platform/web';
import { authenticate } from '../../../../platform/auth';
import { authorize } from '../../../../platform/rbac';
import { listMobileDevices, revokeMobileDevice } from './mobile-device.controller';

const IdParamSchema = z.object({ id: objectId() }).strict();

export const buildAttendanceMobileDevicesRouter = (): Router => {
  const router = Router();

  router.get(
    '/',
    authenticate,
    authorize('attendanceMobileDevice.view'),
    validate({ query: ListMobileDevicesQuerySchema }),
    asyncHandler(listMobileDevices),
  );
  router.post(
    '/:id/revoke',
    authenticate,
    authorize('attendanceMobileDevice.revoke'),
    validate({ body: RevokeMobileDeviceSchema, params: IdParamSchema }),
    asyncHandler(revokeMobileDevice),
  );

  return router;
};
