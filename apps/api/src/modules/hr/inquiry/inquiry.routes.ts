// Router: authenticate → authorize → validate → controller. Mounted under /api/v1/hr/inquiry.
// Three reads and no write.
import { Router, type RequestHandler } from 'express';
import {
  InquiryPersonParamSchema,
  InquirySummaryQuerySchema,
  ListInquiryQuerySchema,
} from '@ecms/contracts';
import { asyncHandler, validate } from '../../../platform/web';
import { authenticate } from '../../../platform/auth';
import { authorize } from '../../../platform/rbac';
import { getInquiryPerson, getInquirySummary, listInquiry } from './inquiry.controller';

/** People's names and what became of them: nobody's to cache. */
const noStore: RequestHandler = (_req, res, next) => {
  res.setHeader('Cache-Control', 'private, no-store');
  next();
};

export const buildInquiryRouter = (): Router => {
  const router = Router();
  router.use(noStore);

  router.get(
    '/summary',
    authenticate,
    authorize('inquiry.view'),
    validate({ query: InquirySummaryQuerySchema }),
    asyncHandler(getInquirySummary),
  );
  router.get(
    '/',
    authenticate,
    authorize('inquiry.view'),
    validate({ query: ListInquiryQuerySchema }),
    asyncHandler(listInquiry),
  );
  router.get(
    '/:group/:id',
    authenticate,
    authorize('inquiry.view'),
    validate({ params: InquiryPersonParamSchema }),
    asyncHandler(getInquiryPerson),
  );
  return router;
};
