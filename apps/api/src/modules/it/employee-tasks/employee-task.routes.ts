// «مهمات الموظفين» routes (FR-23; docs/12-planning/it-employee-tasks-design.md §7.1), under
// `/api/v1/it/employee-tasks`.
//
// Two keys. READS and the acts every participant has ride EITHER — `itEmployeeTask.view`, which
// IT staff and whoever is on an open task hold (§15), or `itEmployeeTask.assign` — and the service
// applies the read rule (§5.1), answering 404 for a task the caller may not open. The manager's
// acts (edit, confirm, return, cancel) and the people picker ride `itEmployeeTask.assign`; the
// service then checks the caller manages THIS task (§5.2). A step rides the view key: only an
// assignee reports one, and an assignee is never a manager.
//
// The keys are written out as literals, as on every IT router, so the route specs read the gates
// from the source. The literal `/people` routes come before `/:id`, so the id matcher never
// swallows them. A person's photo (§13.2) rides either key; the service answers 404 unless the
// caller may see that person on this page.
import { Router } from 'express';
import {
  CancelItEmployeeTaskSchema,
  ConfirmItEmployeeTaskSchema,
  CreateItEmployeeTaskCommentSchema,
  CreateItEmployeeTaskSchema,
  ItEmployeeTaskFileParamSchema,
  ItEmployeeTaskIdParamSchema,
  ItEmployeeTaskImageFieldsSchema,
  ItEmployeeTaskPersonParamSchema,
  ListItEmployeeTaskPeopleQuerySchema,
  ListItEmployeeTaskThreadQuerySchema,
  ListItEmployeeTasksQuerySchema,
  ReportItEmployeeTaskStepSchema,
  ReturnItEmployeeTaskSchema,
  UpdateItEmployeeTaskSchema,
} from '@ecms/contracts';
import { authenticate } from '../../../platform/auth';
import { authorize, authorizeAny } from '../../../platform/rbac';
import { asyncHandler, validate } from '../../../platform/web';
import { signedCopyUpload } from '../assets/receipt.controller';
import {
  addItEmployeeTaskImageHandler,
  cancelItEmployeeTask,
  commentOnItEmployeeTask,
  confirmItEmployeeTask,
  createItEmployeeTask,
  getItEmployeeTask,
  getItEmployeeTaskImage,
  getItEmployeeTaskPersonPhoto,
  listItEmployeeTaskPeople,
  listItEmployeeTaskThread,
  listItEmployeeTasks,
  removeItEmployeeTaskImageHandler,
  reportItEmployeeTaskStep,
  returnItEmployeeTask,
  updateItEmployeeTask,
} from './employee-task.controller';

export const buildItEmployeeTasksRouter = (): Router => {
  const router = Router();
  router.get(
    '/',
    authenticate,
    authorizeAny('itEmployeeTask.view', 'itEmployeeTask.assign'),
    validate({ query: ListItEmployeeTasksQuerySchema }),
    asyncHandler(listItEmployeeTasks),
  );
  router.get(
    '/people',
    authenticate,
    authorize('itEmployeeTask.assign'),
    validate({ query: ListItEmployeeTaskPeopleQuerySchema }),
    asyncHandler(listItEmployeeTaskPeople),
  );
  router.get(
    '/people/:userId/photo',
    authenticate,
    authorizeAny('itEmployeeTask.view', 'itEmployeeTask.assign'),
    validate({ params: ItEmployeeTaskPersonParamSchema }),
    asyncHandler(getItEmployeeTaskPersonPhoto),
  );
  router.post(
    '/',
    authenticate,
    authorize('itEmployeeTask.assign'),
    validate({ body: CreateItEmployeeTaskSchema }),
    asyncHandler(createItEmployeeTask),
  );
  router.get(
    '/:id',
    authenticate,
    authorizeAny('itEmployeeTask.view', 'itEmployeeTask.assign'),
    validate({ params: ItEmployeeTaskIdParamSchema }),
    asyncHandler(getItEmployeeTask),
  );
  router.patch(
    '/:id',
    authenticate,
    authorize('itEmployeeTask.assign'),
    validate({ params: ItEmployeeTaskIdParamSchema, body: UpdateItEmployeeTaskSchema }),
    asyncHandler(updateItEmployeeTask),
  );
  router.get(
    '/:id/thread',
    authenticate,
    authorizeAny('itEmployeeTask.view', 'itEmployeeTask.assign'),
    validate({ params: ItEmployeeTaskIdParamSchema, query: ListItEmployeeTaskThreadQuerySchema }),
    asyncHandler(listItEmployeeTaskThread),
  );
  router.post(
    '/:id/step',
    authenticate,
    authorize('itEmployeeTask.view'),
    validate({ params: ItEmployeeTaskIdParamSchema, body: ReportItEmployeeTaskStepSchema }),
    asyncHandler(reportItEmployeeTaskStep),
  );
  router.post(
    '/:id/confirm',
    authenticate,
    authorize('itEmployeeTask.assign'),
    validate({ params: ItEmployeeTaskIdParamSchema, body: ConfirmItEmployeeTaskSchema }),
    asyncHandler(confirmItEmployeeTask),
  );
  router.post(
    '/:id/return',
    authenticate,
    authorize('itEmployeeTask.assign'),
    validate({ params: ItEmployeeTaskIdParamSchema, body: ReturnItEmployeeTaskSchema }),
    asyncHandler(returnItEmployeeTask),
  );
  router.post(
    '/:id/cancel',
    authenticate,
    authorize('itEmployeeTask.assign'),
    validate({ params: ItEmployeeTaskIdParamSchema, body: CancelItEmployeeTaskSchema }),
    asyncHandler(cancelItEmployeeTask),
  );
  router.post(
    '/:id/comments',
    authenticate,
    authorizeAny('itEmployeeTask.view', 'itEmployeeTask.assign'),
    validate({ params: ItEmployeeTaskIdParamSchema, body: CreateItEmployeeTaskCommentSchema }),
    asyncHandler(commentOnItEmployeeTask),
  );
  router.get(
    '/:id/images/:fileId',
    authenticate,
    authorizeAny('itEmployeeTask.view', 'itEmployeeTask.assign'),
    validate({ params: ItEmployeeTaskFileParamSchema }),
    asyncHandler(getItEmployeeTaskImage),
  );
  // The grant first, so a caller without either key is refused before any byte is buffered; then
  // the multipart intake, whose text fields are validated beside the id.
  router.post(
    '/:id/images',
    authenticate,
    authorizeAny('itEmployeeTask.view', 'itEmployeeTask.assign'),
    signedCopyUpload(),
    validate({ params: ItEmployeeTaskIdParamSchema, body: ItEmployeeTaskImageFieldsSchema }),
    asyncHandler(addItEmployeeTaskImageHandler),
  );
  router.delete(
    '/:id/images/:fileId',
    authenticate,
    authorizeAny('itEmployeeTask.view', 'itEmployeeTask.assign'),
    validate({ params: ItEmployeeTaskFileParamSchema }),
    asyncHandler(removeItEmployeeTaskImageHandler),
  );
  return router;
};
