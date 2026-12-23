// `/hr/attendance/status-officers` — the «مسؤولو المواقف» settings tab (design §4.1, §6).
//
// ONE KEY, `attendance.manageStatusOfficers`, and EVERY route needs it AT ORGANIZATION SCOPE. A
// group selects its members company-wide with no caller to bound it — the officer reads resolve it
// later, for somebody else — so the whole bound is applied here, as notification rules do for their
// writes, their check and their audience options. A branch-scoped holder could otherwise write a
// group reaching every branch, or read one: the list counts members company-wide, the preview names
// them, the people search lists every employee login and the employee search every employee.
import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  CreateStatusOfficerGroupSchema,
  ListStatusOfficerPeopleQuerySchema,
  PreviewStatusOfficerGroupSchema,
  UpdateStatusOfficerGroupSchema,
  objectId,
} from '@ecms/contracts';
import { authContext, authenticate } from '../../../../platform/auth';
import { authorize } from '../../../../platform/rbac';
import { asyncHandler, validate } from '../../../../platform/web';
import { ForbiddenError } from '../../../../shared/errors';
import { scopeOf } from '../../../../shared/types';
import {
  createStatusOfficerGroup,
  deleteStatusOfficerGroup,
  getStatusOfficerGroup,
  listStatusOfficerEmployees,
  listStatusOfficerGroups,
  listStatusOfficerJobHoldings,
  listStatusOfficerOfficers,
  listStatusOfficerPeople,
  previewStatusOfficerGroup,
  updateStatusOfficerGroup,
} from './group.controller';

const KEY = 'attendance.manageStatusOfficers';

const IdParamSchema = z.object({ id: objectId() }).strict();

/**
 * Refuse a manage grant narrower than the organization. Read from the GRANT (`scopeOf`), not
 * through `scopeSelector`, which folds in the command bar's branch narrowing — that is about which
 * rows a screen shows, and using it here would lock an organization-wide administrator out of the
 * groups for as long as they happened to be looking at one branch.
 */
const requireOrganizationScope = (req: Request, _res: Response, next: NextFunction): void => {
  if (scopeOf(authContext(req), KEY) !== 'organization') {
    next(
      new ForbiddenError(
        'A status-officer group selects employees company-wide, so this screen requires an organization-wide grant',
      ),
    );
    return;
  }
  next();
};

const guarded = [authenticate, authorize(KEY), requireOrganizationScope];

export const buildStatusOfficerGroupsRouter = (): Router => {
  const router = Router();

  // Static segments before `/groups/:id`, so they are not read as ids.
  router.get(
    '/people',
    ...guarded,
    validate({ query: ListStatusOfficerPeopleQuerySchema }),
    asyncHandler(listStatusOfficerPeople),
  );
  router.get(
    '/officers',
    ...guarded,
    validate({ query: ListStatusOfficerPeopleQuerySchema }),
    asyncHandler(listStatusOfficerOfficers),
  );
  router.get(
    '/employees',
    ...guarded,
    validate({ query: ListStatusOfficerPeopleQuerySchema }),
    asyncHandler(listStatusOfficerEmployees),
  );
  router.get('/job-holdings', ...guarded, asyncHandler(listStatusOfficerJobHoldings));
  router.post(
    '/groups/preview',
    ...guarded,
    validate({ body: PreviewStatusOfficerGroupSchema }),
    asyncHandler(previewStatusOfficerGroup),
  );
  router.get('/groups', ...guarded, asyncHandler(listStatusOfficerGroups));
  router.post(
    '/groups',
    ...guarded,
    validate({ body: CreateStatusOfficerGroupSchema }),
    asyncHandler(createStatusOfficerGroup),
  );
  router.get(
    '/groups/:id',
    ...guarded,
    validate({ params: IdParamSchema }),
    asyncHandler(getStatusOfficerGroup),
  );
  router.patch(
    '/groups/:id',
    ...guarded,
    validate({ params: IdParamSchema, body: UpdateStatusOfficerGroupSchema }),
    asyncHandler(updateStatusOfficerGroup),
  );
  router.delete(
    '/groups/:id',
    ...guarded,
    validate({ params: IdParamSchema }),
    asyncHandler(deleteStatusOfficerGroup),
  );

  return router;
};
