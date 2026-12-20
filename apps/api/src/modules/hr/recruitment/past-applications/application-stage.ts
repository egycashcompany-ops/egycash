// The stage an application ended at, or is at now, for many applicants in one read.
//
// Read off the recruitment timeline, which every stage writes to. The entry that says «rejected» is
// about the applicant and names no stage, so a rejected one is answered by the last DECISION before
// it; a closed sibling stage («cancelled» because the candidate was rejected elsewhere) is never
// mistaken for the place it happened.
import { type Types } from 'mongoose';
import {
  type ApplicantStatus,
  type ApplicationStageDto,
  type RecruitmentTimelineType,
} from '@ecms/contracts';
import { RecruitmentTimelineModel } from '../timeline/recruitment-timeline.model';

const DECISIONS: readonly RecruitmentTimelineType[] = [
  'screeningDecided',
  'interviewCompleted',
  'evaluationDecided',
];
const CLOSED: readonly RecruitmentTimelineType[] = [
  'screeningCancelled',
  'interviewCancelled',
  'evaluationCancelled',
];
const ENDINGS: readonly RecruitmentTimelineType[] = ['rejected', 'withdrawn', 'hired'];

export interface ApplicationEnding {
  stage: ApplicationStageDto | null;
  reason: string | null;
  endedAt: Date | null;
}

interface Entry {
  applicantId: Types.ObjectId;
  type: RecruitmentTimelineType;
  stageKind: ApplicationStageDto['kind'] | null;
  stageName: ApplicationStageDto['name'];
  reason: string | null;
  at: Date;
}

export const applicationEndings = async (
  applicants: readonly { _id: Types.ObjectId; status: ApplicantStatus }[],
): Promise<Map<string, ApplicationEnding>> => {
  if (applicants.length === 0) return new Map();
  const entries = await RecruitmentTimelineModel.find(
    {
      applicantId: { $in: applicants.map((a) => a._id) },
      supersededAt: null,
      type: { $nin: [...CLOSED] },
      $or: [{ stageKind: { $ne: null } }, { type: { $in: [...ENDINGS] } }],
    },
    { applicantId: 1, type: 1, stageKind: 1, stageName: 1, reason: 1, at: 1 },
  )
    .sort({ at: -1, _id: -1 })
    .lean<Entry[]>()
    .exec();
  const byApplicant = new Map<string, Entry[]>();
  for (const entry of entries) {
    const id = String(entry.applicantId);
    const known = byApplicant.get(id);
    if (known === undefined) byApplicant.set(id, [entry]);
    else known.push(entry);
  }
  return new Map(
    applicants.map(({ _id, status }) => {
      const own = byApplicant.get(String(_id)) ?? [];
      const staged = own.filter((e) => e.stageKind !== null);
      const stage =
        status === 'rejected'
          ? staged.find((e) => DECISIONS.includes(e.type))
          : status === 'hired'
            ? undefined
            : staged[0];
      const ending = status === 'new' ? undefined : own.find((e) => e.type === status);
      return [
        String(_id),
        {
          stage:
            stage === undefined || stage.stageKind === null
              ? null
              : { kind: stage.stageKind, name: stage.stageName ?? null },
          reason: ending?.reason ?? null,
          endedAt: ending?.at ?? null,
        },
      ] as const;
    }),
  );
};
