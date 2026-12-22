// The hiring phases of an application, read off the stage records themselves: what was decided,
// when, by whom and why. A superseded attempt is left out — the candidate was sent back and the
// stage was decided again.
import { type Types } from 'mongoose';
import {
  type ApplicationStageDto,
  type InquiryStepDto,
  type InquiryStepResult,
} from '@ecms/contracts';
import { directoryProfileService } from '../../../platform/directory';
import { ScreeningModel, type ScreeningDoc } from '../recruitment/screening/screening.model';
import { InterviewModel, type InterviewDoc } from '../recruitment/interviews/interview.model';
import { EvaluationModel, type EvaluationDoc } from '../recruitment/evaluations/evaluation.model';
import { JobOfferModel, type JobOfferDoc } from '../recruitment/job-offers/job-offer.model';
import { typedReason } from '../recruitment/past-applications/application-stage';

export interface Step {
  id: string;
  applicantId: string;
  stage: ApplicationStageDto;
  result: InquiryStepResult;
  at: Date | null;
  by: Types.ObjectId | null;
  reason: string | null;
}

type Decision = Pick<Step, 'result' | 'at' | 'by' | 'reason'>;
type Loose<T> = { [K in keyof T]?: T[K] | null | undefined };

const OPEN: Decision = { result: 'open', at: null, by: null, reason: null };
const decided = (
  result: InquiryStepResult,
  at: Date | null | undefined,
  by: Types.ObjectId | null | undefined,
  reason: string | null | undefined,
): Decision => ({ result, at: at ?? null, by: by ?? null, reason: typedReason(reason) });

export const screeningDecision = (row: Loose<ScreeningDoc>): Decision => {
  if (row.status === 'waiting') return OPEN;
  const result =
    row.status === 'accepted' ? 'passed' : row.status === 'rejected' ? 'rejected' : 'closed';
  return decided(result, row.decidedAt, row.decidedBy, row.decisionReason);
};

export const interviewDecision = (row: Loose<InterviewDoc>): Decision => {
  if (row.status === 'cancelled')
    return decided('closed', row.cancelledAt, row.cancelledBy, row.cancelledReason);
  if (row.status !== 'completed' || row.outcome === 'pending') return OPEN;
  return decided(
    row.outcome === 'passed' ? 'passed' : 'rejected',
    row.decidedAt,
    row.decidedBy,
    row.decisionNotes,
  );
};

export const evaluationDecision = (row: Loose<EvaluationDoc>): Decision => {
  if (row.status === 'waiting') return OPEN;
  const result =
    row.status === 'approved' ? 'passed' : row.status === 'rejected' ? 'rejected' : 'closed';
  return decided(result, row.decidedAt, row.decidedBy, row.reason);
};

export const offerDecision = (row: Loose<JobOfferDoc>): Decision => {
  switch (row.status) {
    case 'accepted':
      return decided('passed', row.respondedAt, null, row.responseNote);
    case 'rejected':
      return decided('declined', row.respondedAt, null, row.rejectionReason ?? row.responseNote);
    case 'expired':
      return decided('closed', row.expiredAt, null, null);
    case 'withdrawn':
    case 'superseded':
      return decided('closed', row.withdrawnAt, row.withdrawnBy, row.withdrawnReason);
    default:
      return OPEN;
  }
};

/** Every phase of these applications, by application, in the order they are run. */
export const stepsOf = async (
  applicantIds: readonly Types.ObjectId[],
): Promise<Map<string, Step[]>> => {
  const steps = new Map<string, Step[]>(applicantIds.map((id) => [String(id), []]));
  if (applicantIds.length === 0) return steps;
  const live = { applicantId: { $in: [...applicantIds] }, supersededAt: null, isDeleted: false };
  const [screenings, interviews, evaluations, offers] = await Promise.all([
    ScreeningModel.find(live).sort({ createdAt: 1 }).lean<ScreeningDoc[]>().exec(),
    InterviewModel.find(live).sort({ stageOrder: 1, createdAt: 1 }).lean<InterviewDoc[]>().exec(),
    EvaluationModel.find(live).sort({ phaseOrder: 1, createdAt: 1 }).lean<EvaluationDoc[]>().exec(),
    JobOfferModel.find(live).sort({ createdAt: 1 }).lean<JobOfferDoc[]>().exec(),
  ]);
  const add = (
    row: { _id: Types.ObjectId; applicantId: Types.ObjectId },
    stage: ApplicationStageDto,
    decision: Decision,
  ): void => {
    const applicantId = String(row.applicantId);
    steps.get(applicantId)?.push({ id: String(row._id), applicantId, stage, ...decision });
  };
  screenings.forEach((r) => add(r, { kind: 'screening', name: null }, screeningDecision(r)));
  interviews.forEach((r) =>
    add(r, { kind: 'interview', name: r.stageName ?? null }, interviewDecision(r)),
  );
  evaluations.forEach((r) =>
    add(r, { kind: 'evaluation', name: r.phaseName ?? null }, evaluationDecision(r)),
  );
  offers.forEach((r) => add(r, { kind: 'jobOffer', name: null }, offerDecision(r)));
  return steps;
};

/** Steps as the reader sees them: who decided is a name, and null when nobody is recorded. */
export const toStepDtos = async (
  steps: ReadonlyMap<string, readonly Step[]>,
): Promise<Map<string, InquiryStepDto[]>> => {
  const deciders = [...steps.values()].flat().flatMap((s) => (s.by === null ? [] : [String(s.by)]));
  const profiles = await directoryProfileService.resolve([...new Set(deciders)]);
  return new Map(
    [...steps].map(([applicantId, own]) => [
      applicantId,
      own.map(({ id, stage, result, at, by, reason }) => {
        const name = by === null ? undefined : profiles.get(String(by))?.displayName;
        const known = name !== undefined && (name.ar.trim() !== '' || name.en.trim() !== '');
        return {
          id,
          stage,
          result,
          at: at?.toISOString() ?? null,
          by: known ? name : null,
          reason,
        };
      }),
    ]),
  );
};
