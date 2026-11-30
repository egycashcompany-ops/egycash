// /hr/attendance/areas — «مناطق الحضور» (D13). authenticate → authorize → validate → controller.
//
// ORGANIZATION-WIDE, like the collection: any employee may punch inside any active area, so an
// area is nobody's branch and the keys carry no scope to narrow by. Reading is `attendanceArea.view`;
// every write — draw, edit, pause, remove — is `attendanceArea.manage`, the key the screen asks
// before it offers one.
import { Router } from 'express';
import { z } from 'zod';
import { CreateAttendanceAreaSchema, objectId, UpdateAttendanceAreaSchema } from '@ecms/contracts';
import { asyncHandler, validate } from '../../../../platform/web';
import { authenticate } from '../../../../platform/auth';
import { authorize } from '../../../../platform/rbac';
import {
  createAttendanceArea,
  deleteAttendanceArea,
  listAttendanceAreas,
  updateAttendanceArea,
} from './attendance-area.controller';

const IdParamSchema = z.object({ id: objectId() }).strict();

export const buildAttendanceAreasRouter = (): Router => {
  const router = Router();

  router.get(
    '/',
    authenticate,
    authorize('attendanceArea.view'),
    asyncHandler(listAttendanceAreas),
  );
  router.post(
    '/',
    authenticate,
    authorize('attendanceArea.manage'),
    validate({ body: CreateAttendanceAreaSchema }),
    asyncHandler(createAttendanceArea),
  );
  router.patch(
    '/:id',
    authenticate,
    authorize('attendanceArea.manage'),
    validate({ body: UpdateAttendanceAreaSchema, params: IdParamSchema }),
    asyncHandler(updateAttendanceArea),
  );
  router.delete(
    '/:id',
    authenticate,
    authorize('attendanceArea.manage'),
    validate({ params: IdParamSchema }),
    asyncHandler(deleteAttendanceArea),
  );

  return router;
};
