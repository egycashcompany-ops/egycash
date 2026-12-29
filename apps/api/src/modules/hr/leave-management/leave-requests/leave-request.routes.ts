// Routers: authenticate → authorize → validate → controller. DOCUMENTED DEVIATION from the
// route-authorize idiom (frozen design R9): decide/cancel/return/attach/pending-approvals
// authenticate only — the primary actor is the employee's CURRENT MANAGER, matched by
// relationship, not permission; the service authorizes (relationship OR scoped leave.approve)
// and denials are audited. Handing a request to the manager is HR's own act (§18), and carries
// `leave.approve` on the route. The substitute's routes authenticate only for the same reason: the
// service matches the colleague named on the request, and whoever may name one (leave design §17).
// Literal paths are declared before `/:id`.
import { Router, type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import multer from 'multer';
import { ErrorCodes } from '@ecms/contracts';
import { AppError } from '../../../../shared/errors';
import { asyncHandler, validate } from '../../../../platform/web';
import { authenticate } from '../../../../platform/auth';
import { authorize, authorizeAny } from '../../../../platform/rbac';
import {
  answerLeaveSubstitute,
  approveLeaveRequest,
  assignLeaveSubstitute,
  attachToLeaveRequest,
  cancelLeaveRequest,
  getLeaveRequest,
  handLeaveToManager,
  leaveCalendar,
  leaveSubstituteAsks,
  leaveSubstituteCandidates,
  listLeaveAttachments,
  listLeaveRequests,
  pendingLeaveApprovals,
  readLeaveAttachment,
  rejectLeaveRequest,
  returnLeaveRequest,
  submitLeaveRequest,
  unreconciledLeave,
} from './leave-request.controller';
import {
  AnswerLeaveSubstituteSchema,
  AssignLeaveSubstituteSchema,
  CancelLeaveRequestSchema,
  CreateLeaveRequestSchema,
  DecideLeaveRequestSchema,
  HandLeaveToManagerSchema,
  LeaveAttachmentParamSchema,
  LeaveCalendarQuerySchema,
  LeaveRequestIdParamSchema,
  ListLeaveRequestsQuerySchema,
  ReturnLeaveRequestSchema,
} from './leave-request.validation';

/** Outer multipart cap (first-line defence); the file category's `maxSizeMb` is authoritative. */
const ATTACHMENT_MAX_MB = 15;

const multipartSingle = (): RequestHandler => {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: ATTACHMENT_MAX_MB * 1024 * 1024, files: 1 },
  }).single('file');
  return (req: Request, res: Response, next: NextFunction): void => {
    upload(req, res, (error: unknown) => {
      if (error === undefined || error === null) {
        next();
        return;
      }
      if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
        next(new AppError(ErrorCodes.FILE_TOO_LARGE, 422, `File exceeds the ${ATTACHMENT_MAX_MB} MB cap`));
        return;
      }
      next(error);
    });
  };
};

export const buildLeaveRequestsRouter = (): Router => {
  const router = Router();

  router.get(
    '/',
    authenticate,
    authorize('leave.view'),
    validate({ query: ListLeaveRequestsQuerySchema }),
    asyncHandler(listLeaveRequests),
  );
  router.post(
    '/',
    authenticate,
    authorizeAny('leave.request', 'leave.requestForOthers'),
    validate({ body: CreateLeaveRequestSchema }),
    asyncHandler(submitLeaveRequest),
  );
  // The approvals inbox unions the relationship-based manager queue and the HR queue (R9).
  router.get('/pending-approvals', authenticate, asyncHandler(pendingLeaveApprovals));
  // The requests that wait for the caller's own answer as the substitute.
  router.get('/substitute-asks', authenticate, asyncHandler(leaveSubstituteAsks));
  // Migration §12 ③ — employees left onLeave by manual actions with no leave request.
  router.get(
    '/unreconciled',
    authenticate,
    authorize('leave.approve'),
    asyncHandler(unreconciledLeave),
  );
  router.get(
    '/:id',
    authenticate,
    validate({ params: LeaveRequestIdParamSchema }),
    asyncHandler(getLeaveRequest),
  );
  router.post(
    '/:id/approve',
    authenticate,
    validate({ body: DecideLeaveRequestSchema, params: LeaveRequestIdParamSchema }),
    asyncHandler(approveLeaveRequest),
  );
  router.post(
    '/:id/reject',
    authenticate,
    validate({ body: DecideLeaveRequestSchema, params: LeaveRequestIdParamSchema }),
    asyncHandler(rejectLeaveRequest),
  );
  router.post(
    '/:id/hand-to-manager',
    authenticate,
    authorize('leave.approve'),
    validate({ body: HandLeaveToManagerSchema, params: LeaveRequestIdParamSchema }),
    asyncHandler(handLeaveToManager),
  );
  router.post(
    '/:id/cancel',
    authenticate,
    validate({ body: CancelLeaveRequestSchema, params: LeaveRequestIdParamSchema }),
    asyncHandler(cancelLeaveRequest),
  );
  router.post(
    '/:id/return',
    authenticate,
    validate({ body: ReturnLeaveRequestSchema, params: LeaveRequestIdParamSchema }),
    asyncHandler(returnLeaveRequest),
  );
  router.get(
    '/:id/substitute-candidates',
    authenticate,
    validate({ params: LeaveRequestIdParamSchema }),
    asyncHandler(leaveSubstituteCandidates),
  );
  router.put(
    '/:id/substitute',
    authenticate,
    validate({ body: AssignLeaveSubstituteSchema, params: LeaveRequestIdParamSchema }),
    asyncHandler(assignLeaveSubstitute),
  );
  router.post(
    '/:id/substitute/answer',
    authenticate,
    validate({ body: AnswerLeaveSubstituteSchema, params: LeaveRequestIdParamSchema }),
    asyncHandler(answerLeaveSubstitute),
  );
  router.post(
    '/:id/attachments',
    authenticate,
    multipartSingle(),
    validate({ params: LeaveRequestIdParamSchema }),
    asyncHandler(attachToLeaveRequest),
  );
  // Read as the request is (R9, enforced in the service): no permission key of their own.
  router.get(
    '/:id/attachments',
    authenticate,
    validate({ params: LeaveRequestIdParamSchema }),
    asyncHandler(listLeaveAttachments),
  );
  router.get(
    '/:id/attachments/:fileId',
    authenticate,
    validate({ params: LeaveAttachmentParamSchema }),
    asyncHandler(readLeaveAttachment),
  );

  return router;
};

export const buildLeaveCalendarRouter = (): Router => {
  const router = Router();
  router.get(
    '/',
    authenticate,
    authorize('leave.view'),
    validate({ query: LeaveCalendarQuerySchema }),
    asyncHandler(leaveCalendar),
  );
  return router;
};
