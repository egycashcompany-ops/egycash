// Router: authenticate → authorize → validate → controller.
//
// THE PERMISSION SPLIT. `performanceCycle.manage` defines a round and `performanceCycle.conduct`
// OPENS and CLOSES one — separated because opening writes a row for every employee in scope and
// closing is the act that ends the round, while editing a draft's dates is neither. The same
// reasoning that kept `trainingSession.conduct` out of `trainingSession.edit`.
//
// `performanceReview.view` is its own key rather than folded into the cycle's: a round is a
// company object anybody planning one may read, and the reviews are about NAMED PEOPLE.
import { Router } from 'express';
import { z } from 'zod';
import {
  AssignPerformanceEvaluatorSchema,
  ClosePerformanceCycleSchema,
  ClosePerformanceGoalSchema,
  CreatePerformanceCycleSchema,
  CreatePerformanceGoalSchema,
  ExcusePerformanceReviewSchema,
  FinalizePerformanceReviewSchema,
  ListPerformanceCyclesQuerySchema,
  ListPerformanceGoalsQuerySchema,
  ListPerformanceReviewsQuerySchema,
  OpenPerformanceCycleSchema,
  ProgressPerformanceGoalSchema,
  ReturnPerformanceReviewSchema,
  SubmitPerformanceReviewSchema,
  UpdatePerformanceCycleSchema,
  UpdatePerformanceGoalSchema,
  objectId,
} from '@ecms/contracts';
import { asyncHandler, validate } from '../../../platform/web';
import { authenticate } from '../../../platform/auth';
import { authorize } from '../../../platform/rbac';
import {
  assignPerformanceEvaluator,
  closePerformanceCycle,
  closePerformanceGoal,
  createPerformanceCycle,
  createPerformanceGoal,
  excusePerformanceReview,
  finalizePerformanceReview,
  getPerformanceCycle,
  getPerformanceGoal,
  getPerformanceReview,
  listPerformanceCycles,
  listMyPerformanceReviews,
  listPerformanceGoals,
  listPerformanceReviews,
  listPerformanceReviewsToWrite,
  openPerformanceCycle,
  progressPerformanceGoal,
  returnPerformanceReview,
  submitPerformanceReview,
  updatePerformanceCycle,
  updatePerformanceGoal,
} from './performance.controller';

const IdParamSchema = z.object({ id: objectId() }).strict();

export const buildPerformanceCyclesRouter = (): Router => {
  const router = Router();
  router.get(
    '/',
    authenticate,
    authorize('performanceCycle.view'),
    validate({ query: ListPerformanceCyclesQuerySchema }),
    asyncHandler(listPerformanceCycles),
  );
  router.get(
    '/:id',
    authenticate,
    authorize('performanceCycle.view'),
    validate({ params: IdParamSchema }),
    asyncHandler(getPerformanceCycle),
  );
  router.post(
    '/',
    authenticate,
    authorize('performanceCycle.manage'),
    validate({ body: CreatePerformanceCycleSchema }),
    asyncHandler(createPerformanceCycle),
  );
  router.patch(
    '/:id',
    authenticate,
    authorize('performanceCycle.manage'),
    validate({ body: UpdatePerformanceCycleSchema, params: IdParamSchema }),
    asyncHandler(updatePerformanceCycle),
  );
  router.post(
    '/:id/open',
    authenticate,
    authorize('performanceCycle.conduct'),
    validate({ body: OpenPerformanceCycleSchema, params: IdParamSchema }),
    asyncHandler(openPerformanceCycle),
  );
  router.post(
    '/:id/close',
    authenticate,
    authorize('performanceCycle.conduct'),
    validate({ body: ClosePerformanceCycleSchema, params: IdParamSchema }),
    asyncHandler(closePerformanceCycle),
  );
  return router;
};

export const buildPerformanceReviewsRouter = (): Router => {
  const router = Router();
  /**
   * D15 — every employee login, no permission key.
   *
   * The self-service read, and it is declared BEFORE `/:id` because Express matches in order and
   * `/:id` would otherwise swallow `me` as an object id. That is the same trap
   * `platform-routes-exist.spec.ts` was written for after `/platform/job-titles/options` shipped
   * behind `/:id` and answered 404 to two live screens.
   *
   * No `authorize` on purpose: requiring `performanceReview.view` would mean somebody could read
   * their own assessment only if they could also read everybody's. The narrowing is the employee
   * id, and it comes from the token.
   */
  router.get(
    '/me',
    authenticate,
    validate({ query: ListPerformanceReviewsQuerySchema }),
    asyncHandler(listMyPerformanceReviews),
  );
  /**
   * What the caller has to write, as the evaluator a review names (D4). No key, for the reason `/me`
   * has none: opening a round names people by the org chart, and most of them hold no
   * `performanceReview` key. Before `/:id`, as `/me` is.
   */
  router.get('/to-write', authenticate, asyncHandler(listPerformanceReviewsToWrite));
  router.get(
    '/',
    authenticate,
    authorize('performanceReview.view'),
    validate({ query: ListPerformanceReviewsQuerySchema }),
    asyncHandler(listPerformanceReviews),
  );
  router.get(
    '/:id',
    authenticate,
    authorize('performanceReview.view'),
    validate({ params: IdParamSchema }),
    asyncHandler(getPerformanceReview),
  );
  /**
   * Assigning is `performanceCycle.conduct`, NOT a review-level key: naming who reviews whom is
   * running the round, not writing an assessment.
   */
  router.patch(
    '/:id/evaluator',
    authenticate,
    authorize('performanceCycle.conduct'),
    validate({ body: AssignPerformanceEvaluatorSchema, params: IdParamSchema }),
    asyncHandler(assignPerformanceEvaluator),
  );
  /**
   * WRITING AN ASSESSMENT AND CLOSING ONE BELONG TO DIFFERENT PEOPLE (D6).
   *
   * Writing takes NO key: the service lets in the evaluator the review names, and nobody else. It had
   * one, `performanceReview.assess`, which an evaluator needed on top of being named. A round names
   * its evaluators by the org chart, so each of them had to be given that key by hand, and
   * `performanceReview.view` with it, which opens everybody's reviews. The key is retired
   * (`rbac/retired-permissions.ts`).
   *
   * `performanceReview.finalize` is HR closing the round's records, and it also carries `return` and
   * `excuse`, because all three are the same act from the same chair: deciding what happens to
   * somebody else's assessment.
   */
  router.post(
    '/:id/submit',
    authenticate,
    validate({ body: SubmitPerformanceReviewSchema, params: IdParamSchema }),
    asyncHandler(submitPerformanceReview),
  );
  router.post(
    '/:id/return',
    authenticate,
    authorize('performanceReview.finalize'),
    validate({ body: ReturnPerformanceReviewSchema, params: IdParamSchema }),
    asyncHandler(returnPerformanceReview),
  );
  router.post(
    '/:id/finalize',
    authenticate,
    authorize('performanceReview.finalize'),
    validate({ body: FinalizePerformanceReviewSchema, params: IdParamSchema }),
    asyncHandler(finalizePerformanceReview),
  );
  router.post(
    '/:id/excuse',
    authenticate,
    authorize('performanceReview.finalize'),
    validate({ body: ExcusePerformanceReviewSchema, params: IdParamSchema }),
    asyncHandler(excusePerformanceReview),
  );
  return router;
};

/**
 * Goals get their own two keys rather than riding on the cycle's.
 *
 * `performanceGoal.manage` is held by whoever sets and moves goals — a line manager working with
 * one person — and that is a different, wider group than the one that opens and closes company
 * rounds. Folding goals into `performanceCycle.conduct` would mean giving every line manager the
 * power to close a company-wide cycle so they could write a goal.
 *
 * PROGRESS AND CLOSE CARRY THE SAME KEY, deliberately. Both are the goal's owner saying what
 * happened to it; the difference between them is whether it is over, not who is entitled to speak.
 */
export const buildPerformanceGoalsRouter = (): Router => {
  const router = Router();
  router.get(
    '/',
    authenticate,
    authorize('performanceGoal.view'),
    validate({ query: ListPerformanceGoalsQuerySchema }),
    asyncHandler(listPerformanceGoals),
  );
  router.get(
    '/:id',
    authenticate,
    authorize('performanceGoal.view'),
    validate({ params: IdParamSchema }),
    asyncHandler(getPerformanceGoal),
  );
  router.post(
    '/',
    authenticate,
    authorize('performanceGoal.manage'),
    validate({ body: CreatePerformanceGoalSchema }),
    asyncHandler(createPerformanceGoal),
  );
  router.patch(
    '/:id',
    authenticate,
    authorize('performanceGoal.manage'),
    validate({ body: UpdatePerformanceGoalSchema, params: IdParamSchema }),
    asyncHandler(updatePerformanceGoal),
  );
  router.post(
    '/:id/progress',
    authenticate,
    authorize('performanceGoal.manage'),
    validate({ body: ProgressPerformanceGoalSchema, params: IdParamSchema }),
    asyncHandler(progressPerformanceGoal),
  );
  router.post(
    '/:id/close',
    authenticate,
    authorize('performanceGoal.manage'),
    validate({ body: ClosePerformanceGoalSchema, params: IdParamSchema }),
    asyncHandler(closePerformanceGoal),
  );
  return router;
};
