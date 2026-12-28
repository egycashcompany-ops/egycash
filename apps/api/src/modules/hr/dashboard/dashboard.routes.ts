// Router: authenticate → authorize → validate → controller. Mounted under /api/v1/hr/dashboard.
//
// `hrDashboard.view` opens the page and nothing more. Each panel needs, besides it, the key of the
// list it counts, and is narrowed by that key's reach. `waiting` and `recruitment` read several lists,
// so each of their rows is asked for its own key in the service.
import { Router, type RequestHandler } from 'express';
import { HrDashboardQuerySchema } from '@ecms/contracts';
import { asyncHandler, validate } from '../../../platform/web';
import { authenticate } from '../../../platform/auth';
import { authorize } from '../../../platform/rbac';
import {
  getHrDashboardMoves,
  getHrDashboardPeople,
  getHrDashboardRecruitment,
  getHrDashboardToday,
  getHrDashboardTurnover,
  getHrDashboardUnknownFingerprints,
  getHrDashboardWaiting,
} from './dashboard.controller';

/** Names, and figures good for a minute: nobody's to cache. */
const noStore: RequestHandler = (_req, res, next) => {
  res.setHeader('Cache-Control', 'private, no-store');
  next();
};

export const buildHrDashboardRouter = (): Router => {
  const router = Router();
  router.use(noStore);
  const department = validate({ query: HrDashboardQuerySchema });

  router.get(
    '/today',
    authenticate,
    authorize('hrDashboard.view'),
    authorize('attendance.view'),
    department,
    asyncHandler(getHrDashboardToday),
  );
  router.get(
    '/people',
    authenticate,
    authorize('hrDashboard.view'),
    authorize('employee.view'),
    department,
    asyncHandler(getHrDashboardPeople),
  );
  router.get(
    '/turnover',
    authenticate,
    authorize('hrDashboard.view'),
    authorize('employee.view'),
    department,
    asyncHandler(getHrDashboardTurnover),
  );
  router.get(
    '/moves',
    authenticate,
    authorize('hrDashboard.view'),
    authorize('employee.view'),
    department,
    asyncHandler(getHrDashboardMoves),
  );
  router.get(
    '/waiting',
    authenticate,
    authorize('hrDashboard.view'),
    asyncHandler(getHrDashboardWaiting),
  );
  router.get(
    '/recruitment',
    authenticate,
    authorize('hrDashboard.view'),
    asyncHandler(getHrDashboardRecruitment),
  );
  router.get(
    '/unknown-fingerprints',
    authenticate,
    authorize('hrDashboard.view'),
    authorize('attendanceDevice.view'),
    asyncHandler(getHrDashboardUnknownFingerprints),
  );
  return router;
};
