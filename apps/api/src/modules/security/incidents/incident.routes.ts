// `/security/incidents` — «المواقف الأمنية» (SEC-5b, design §3.5).
//
// Router: authenticate → authorize → validate → controller.
//
// FOUR KEYS, and `create` apart from `edit` for a reason this log has more of than the others: the
// person who FILES an incident is often a guard on a gate at three in the morning, and the person
// who moves it to «تحت المراجعة» and closes it with a resolution is a supervisor in daylight. One
// `manage` would have made every guard able to close their own incidents.
import { Router } from 'express';
import {
  ListSecurityIncidentsQuerySchema,
  MoveSecurityIncidentSchema,
  OpenSecurityIncidentSchema,
  SecurityIncidentIdParamSchema,
  UpdateSecurityIncidentSchema,
} from '@ecms/contracts';
import { authenticate } from '../../../platform/auth';
import { authorize } from '../../../platform/rbac';
import { asyncHandler, validate } from '../../../platform/web';
import {
  getSecurityIncident,
  listSecurityIncidents,
  moveSecurityIncident,
  openSecurityIncident,
  updateSecurityIncident,
} from './incident.controller';

export const buildSecurityIncidentsRouter = (): Router => {
  const router = Router();

  router.get(
    '/',
    authenticate,
    authorize('securityIncident.view'),
    validate({ query: ListSecurityIncidentsQuerySchema }),
    asyncHandler(listSecurityIncidents),
  );
  router.post(
    '/',
    authenticate,
    authorize('securityIncident.create'),
    validate({ body: OpenSecurityIncidentSchema }),
    asyncHandler(openSecurityIncident),
  );
  router.get(
    '/:id',
    authenticate,
    authorize('securityIncident.view'),
    validate({ params: SecurityIncidentIdParamSchema }),
    asyncHandler(getSecurityIncident),
  );
  router.patch(
    '/:id',
    authenticate,
    authorize('securityIncident.edit'),
    validate({ params: SecurityIncidentIdParamSchema, body: UpdateSecurityIncidentSchema }),
    asyncHandler(updateSecurityIncident),
  );
  router.post(
    '/:id/move',
    authenticate,
    authorize('securityIncident.edit'),
    validate({ params: SecurityIncidentIdParamSchema, body: MoveSecurityIncidentSchema }),
    asyncHandler(moveSecurityIncident),
  );

  return router;
};
