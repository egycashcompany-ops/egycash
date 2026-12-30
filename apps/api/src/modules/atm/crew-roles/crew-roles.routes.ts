// /atm/crew-roles — «القادة والأخصائيون» (docs/12-planning/atm-crew-board.md §9.1, D9).
//
// Reading rides the board's `atmCrew.view`; setting a role is a planning decision and rides
// `atmCrew.plan` — the CIT precedent: «كشف الأطقم»'s flags are written under `operationsCrew.plan`.
// «اسم الشهرة» (§27) is written by the same people, on the same page, under the same key.
// Which branch either reaches is decided in the service from the caller's grants (crew-branch.ts).
import { Router } from 'express';
import { z } from 'zod';
import {
  AtmCrewRolesQuerySchema,
  SetAtmCrewNicknameSchema,
  SetAtmCrewRoleSchema,
  objectId,
} from '@ecms/contracts';
import { authenticate } from '../../../platform/auth';
import { authorize } from '../../../platform/rbac';
import { asyncHandler, validate } from '../../../platform/web';
import { listAtmCrewRoles, setAtmCrewNickname, setAtmCrewRole } from './crew-roles.controller';

const EmployeeParamSchema = z.object({ employeeId: objectId() }).strict();

export const buildAtmCrewRolesRouter = (): Router => {
  const router = Router();
  router.get(
    '/',
    authenticate,
    authorize('atmCrew.view'),
    validate({ query: AtmCrewRolesQuerySchema }),
    asyncHandler(listAtmCrewRoles),
  );
  router.put(
    '/:employeeId',
    authenticate,
    authorize('atmCrew.plan'),
    validate({ params: EmployeeParamSchema, body: SetAtmCrewRoleSchema }),
    asyncHandler(setAtmCrewRole),
  );
  router.put(
    '/:employeeId/nickname',
    authenticate,
    authorize('atmCrew.plan'),
    validate({ params: EmployeeParamSchema, body: SetAtmCrewNicknameSchema }),
    asyncHandler(setAtmCrewNickname),
  );
  return router;
};
