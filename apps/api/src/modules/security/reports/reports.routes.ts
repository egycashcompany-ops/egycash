// `/security/reports` — the owner's seven, and the dashboard (SEC-6, design §8).
//
// ONE ENDPOINT, not seven. They are read together, on one screen, under one period and one scope;
// seven endpoints would mean seven round trips to draw one page and seven places for the scope to
// be built differently.
//
// `securityReport.view` and nothing else. Deliberately NOT the view key of each register: the
// whole point of a report is a number without the rows behind it, and a company that wants a
// branch manager to see «كم رخصة» without opening the licence register has to be able to say so.
import { Router } from 'express';
import { SecurityReportsQuerySchema } from '@ecms/contracts';
import { authenticate } from '../../../platform/auth';
import { authorize } from '../../../platform/rbac';
import { asyncHandler, validate } from '../../../platform/web';
import { getSecurityReports } from './reports.controller';

export const buildSecurityReportsRouter = (): Router => {
  const router = Router();
  router.get(
    '/',
    authenticate,
    authorize('securityReport.view'),
    validate({ query: SecurityReportsQuerySchema }),
    asyncHandler(getSecurityReports),
  );
  return router;
};
