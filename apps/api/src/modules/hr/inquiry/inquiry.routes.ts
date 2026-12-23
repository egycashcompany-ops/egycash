// Router: authenticate → authorize → validate → controller. Mounted under /api/v1/hr/inquiry.
// Three reads, and the notes: whoever may open a person here writes one, and only its writer changes
// it (`inquiry-note.service.ts`). No record of a person is written.
import { Router, type RequestHandler } from 'express';
import {
  CreateInquiryNoteSchema,
  InquiryNoteParamSchema,
  InquiryPersonParamSchema,
  InquirySummaryQuerySchema,
  ListInquiryQuerySchema,
  UpdateInquiryNoteSchema,
} from '@ecms/contracts';
import { asyncHandler, validate } from '../../../platform/web';
import { authenticate } from '../../../platform/auth';
import { authorize } from '../../../platform/rbac';
import {
  addInquiryNote,
  editInquiryNote,
  getInquiryPerson,
  getInquirySummary,
  listInquiry,
  removeInquiryNote,
} from './inquiry.controller';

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
  router.post(
    '/:group/:id/notes',
    authenticate,
    authorize('inquiry.view'),
    validate({ params: InquiryPersonParamSchema, body: CreateInquiryNoteSchema }),
    asyncHandler(addInquiryNote),
  );
  router.patch(
    '/notes/:noteId',
    authenticate,
    authorize('inquiry.view'),
    validate({ params: InquiryNoteParamSchema, body: UpdateInquiryNoteSchema }),
    asyncHandler(editInquiryNote),
  );
  router.delete(
    '/notes/:noteId',
    authenticate,
    authorize('inquiry.view'),
    validate({ params: InquiryNoteParamSchema }),
    asyncHandler(removeInquiryNote),
  );
  return router;
};
