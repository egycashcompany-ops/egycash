// Router: authenticate → authorize → validate → controller. One's own proposal is on the key that asks
// for one's own leave. The team's authenticates only, as the approvals inbox beside it does (R9): the
// reader is whoever decides these people's leave, matched by relationship in the service, and for
// anybody else the list is empty.
import { Router } from 'express';
import { SaveLeavePlanSchema } from '@ecms/contracts';
import { asyncHandler, validate } from '../../../../platform/web';
import { authenticate } from '../../../../platform/auth';
import { authorize } from '../../../../platform/rbac';
import { getMyLeavePlan, listTeamLeavePlans, saveMyLeavePlan } from './leave-plan.controller';

export const buildLeavePlansRouter = (): Router => {
  const router = Router();

  router.get('/me', authenticate, authorize('leave.request'), asyncHandler(getMyLeavePlan));
  router.put(
    '/me',
    authenticate,
    authorize('leave.request'),
    validate({ body: SaveLeavePlanSchema }),
    asyncHandler(saveMyLeavePlan),
  );
  router.get('/team', authenticate, asyncHandler(listTeamLeavePlans));

  return router;
};
