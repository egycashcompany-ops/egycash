// `/hr/reporting-lines` — who each job on the org chart answers to (P-ORG-4 §4.4).
//
// ONE KEY, `jobTitle.manageReporting`, held AT ORGANIZATION SCOPE: a line covers every branch that
// has the job, and the preview names employees and managers company-wide. The lines themselves are
// read with the chart (`GET /platform/org-chart`), by everybody who may open it. The one other route is
// what a promotion, a transfer or an exit asks: who answers to that employee.
import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  AnswerReturningReportsSchema,
  ManagerReportsQuerySchema,
  PreviewReportingLineSchema,
  SetReportingLineSchema,
  SetReportingStateSchema,
  objectId,
} from '@ecms/contracts';
import { authContext, authenticate } from '../../../platform/auth';
import { authorize, authorizeAny } from '../../../platform/rbac';
import { asyncHandler, validate } from '../../../platform/web';
import { assertOrganizationScope } from '../../../shared/base/org-authority';
import {
  answerReturningReports,
  clearPersonalLines,
  getManagerReports,
  getReportingState,
  getReturningReports,
  previewReportingLine,
  setReportingLine,
  setReportingState,
} from './reporting-lines.controller';

const KEY = 'jobTitle.manageReporting';

const PlaceParamSchema = z.object({ placeId: objectId() }).strict();
const EmployeeParamSchema = z.object({ id: objectId() }).strict();

const requireOrganizationScope = (req: Request, _res: Response, next: NextFunction): void => {
  assertOrganizationScope(authContext(req), KEY, 'a reporting line covers every branch');
  next();
};

const guarded = [authenticate, authorize(KEY), requireOrganizationScope];

export const buildReportingLinesRouter = (): Router => {
  const router = Router();
  router.get('/state', ...guarded, asyncHandler(getReportingState));
  // Before `/:placeId`, so it is not read as an id.
  router.put(
    '/state',
    ...guarded,
    validate({ body: SetReportingStateSchema }),
    asyncHandler(setReportingState),
  );
  router.post(
    '/preview',
    ...guarded,
    validate({ body: PreviewReportingLineSchema }),
    asyncHandler(previewReportingLine),
  );
  router.post(
    '/:placeId/clear-personal',
    ...guarded,
    validate({ params: PlaceParamSchema }),
    asyncHandler(clearPersonalLines),
  );
  router.get(
    '/employees/:id/reports',
    authenticate,
    authorizeAny('employee.manageActions', 'employee.exit'),
    validate({ params: EmployeeParamSchema, query: ManagerReportsQuerySchema }),
    asyncHandler(getManagerReports),
  );
  const RETURNING = '/employees/:id/returning';
  const returning = [authenticate, authorize('employee.manageActions')];
  router.get(
    RETURNING,
    ...returning,
    validate({ params: EmployeeParamSchema }),
    asyncHandler(getReturningReports),
  );
  router.post(
    RETURNING,
    ...returning,
    validate({ params: EmployeeParamSchema, body: AnswerReturningReportsSchema }),
    asyncHandler(answerReturningReports),
  );
  router.put(
    '/:placeId',
    ...guarded,
    validate({ body: SetReportingLineSchema, params: PlaceParamSchema }),
    asyncHandler(setReportingLine),
  );
  return router;
};
