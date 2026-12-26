// Telling an evaluator what waits for them (P-HR-PRF D4). A review names its evaluator without asking
// them, and most evaluators hold no key that shows it, so the notice is how they learn of it.
//
// It carries no rating and no words of an assessment, only where to find it. An evaluator with no
// active login is told nothing: the open result counts those reviews for HR. A notice that fails is a
// line in the log, never a refusal of the act it follows.
import { HrPerformanceTemplates } from '@ecms/contracts';
import { logger } from '../../../../infrastructure/logging/logger';
import { notificationsService, type NotifyOptions } from '../../../../platform/notifications';
import { userService } from '../../../../platform/users';
import { performanceCycleRepository, performanceReviewRepository } from '../performance.repository';
import { type PerformanceReviewDoc } from './performance-review.model';

const send = async (
  userId: string,
  template: string,
  cycleId: string,
  data: Record<string, string>,
  options: NotifyOptions = {},
): Promise<void> => {
  await notificationsService.notify(
    {
      template,
      to: { userId },
      data,
      // Opens «أدائي», which lists what they have to write. The id is the round's.
      entityRef: { moduleId: 'hr', entityType: 'performanceReviewsToWrite', entityId: cycleId },
    },
    options,
  );
};

const orLog = async (evaluatorId: string, telling: () => Promise<void>): Promise<void> => {
  try {
    await telling();
  } catch (err) {
    logger.warn({ err, evaluatorId }, 'performance: an evaluator was not told');
  }
};

/** A round opened: one notice to each evaluator, with how many reviews wait for them. Sent once. */
export const tellRoundEvaluators = async (cycleId: string): Promise<void> => {
  const [cycle, waiting, logins] = await Promise.all([
    performanceCycleRepository.findById(cycleId),
    performanceReviewRepository.countDraftsByEvaluatorSystem(cycleId),
    userService.activeEmployeeLogins(),
  ]);
  if (cycle === null) return;
  const template = HrPerformanceTemplates.ReviewsToWrite;
  for (const [evaluatorId, count] of waiting) {
    const userId = logins.get(evaluatorId);
    if (userId === undefined) continue;
    const data = { cycleAr: cycle.name.ar, cycleEn: cycle.name.en, count: String(count) };
    await orLog(evaluatorId, () =>
      send(userId, template, cycleId, data, { idempotencyKey: `${template}:${cycleId}` }),
    );
  }
};

/** Tell one review's evaluator, with what `data` adds to the round's name. */
const tellEvaluatorOf = async (
  review: PerformanceReviewDoc,
  template: string,
  data: (evaluatorId: string, cycleId: string) => Promise<Record<string, string>>,
): Promise<void> => {
  if (review.evaluatorId === null) return;
  const evaluatorId = String(review.evaluatorId);
  const cycleId = String(review.cycleId);
  await orLog(evaluatorId, async () => {
    const userId = (await userService.activeEmployeeLogins()).get(evaluatorId);
    if (userId === undefined) return;
    const { ar: cycleAr, en: cycleEn } = review.cycleName;
    await send(userId, template, cycleId, {
      cycleAr,
      cycleEn,
      ...(await data(evaluatorId, cycleId)),
    });
  });
};

/** A review given to them by hand: how many wait for them in that round now, this one included. */
export const tellAssigned = async (review: PerformanceReviewDoc): Promise<void> =>
  tellEvaluatorOf(review, HrPerformanceTemplates.ReviewsToWrite, async (evaluatorId, cycleId) => {
    const waiting = await performanceReviewRepository.countDraftsByEvaluatorSystem(cycleId);
    return { count: String(waiting.get(evaluatorId) ?? 1) };
  });

/** HR sent it back. The reason stays on the review: this goes by email too. */
export const tellReturned = async (review: PerformanceReviewDoc): Promise<void> =>
  tellEvaluatorOf(review, HrPerformanceTemplates.ReviewReturned, async () => ({
    employeeCode: review.employeeCode,
  }));
