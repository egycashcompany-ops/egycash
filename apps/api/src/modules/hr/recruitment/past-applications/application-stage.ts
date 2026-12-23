// The stage an application ended at, or is at now, for many applicants in one read.
//
// Where somebody IS comes from the stage records, as every recruitment screen reads it: the last thing
// written on the timeline is not where they are, since the security and the medical check run side by
// side and passing one says nothing of the other.
//
// How it ENDED comes from the timeline, which every stage writes to. The entry that says «rejected» is
// about the applicant and names no stage, so a rejected one is answered by the last DECISION before
// it; a closed sibling stage («cancelled» because the candidate was rejected elsewhere) is never
// mistaken for the place it happened.
import { type Types } from 'mongoose';
import {
  type ApplicantStatus,
  type ApplicationStageDto,
  type LocalizedString,
  type RecruitmentTimelineType,
} from '@ecms/contracts';
import { directoryProfileService } from '../../../../platform/directory';
import { RecruitmentTimelineModel } from '../timeline/recruitment-timeline.model';
import { liveStageRowsOf, standingAt } from '../workflow';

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
  /** Where they stand; for a rejected one, the stage that refused them. */
  stage: ApplicationStageDto | null;
  reason: string | null;
  /** Who decided it: the person who refused at the stage, else whoever closed the application. */
  decidedBy: LocalizedString | null;
  endedAt: Date | null;
}

// What the system writes when nobody typed a reason («rejected at securityCheck») is not a reason.
export const typedReason = (text: string | null | undefined): string | null => {
  const trimmed = text?.trim() ?? '';
  return trimmed === '' || /^rejected at \w+$/i.test(trimmed) ? null : trimmed;
};
// The person behind an entry: the timeline keeps their user id, the directory their name today.
const actorOf = (entry: Entry | undefined): string | null =>
  entry?.actorUserId === null || entry?.actorUserId === undefined
    ? null
    : String(entry.actorUserId);

interface Entry {
  applicantId: Types.ObjectId;
  type: RecruitmentTimelineType;
  stageKind: ApplicationStageDto['kind'] | null;
  stageName: ApplicationStageDto['name'];
  reason: string | null;
  note: string | null;
  actorUserId: Types.ObjectId | null;
  at: Date;
}

export const applicationEndings = async (
  applicants: readonly { _id: Types.ObjectId; status: ApplicantStatus }[],
): Promise<Map<string, ApplicationEnding>> => {
  if (applicants.length === 0) return new Map();
  const running = applicants.filter((a) => a.status === 'new' || a.status === 'withdrawn');
  const [records, entries] = await Promise.all([
    liveStageRowsOf(running.map((a) => a._id)),
    RecruitmentTimelineModel.find(
      {
        applicantId: { $in: applicants.map((a) => a._id) },
        supersededAt: null,
        type: { $nin: [...CLOSED] },
        $or: [{ stageKind: { $ne: null } }, { type: { $in: [...ENDINGS] } }],
      },
      {
        applicantId: 1,
        type: 1,
        stageKind: 1,
        stageName: 1,
        reason: 1,
        note: 1,
        actorUserId: 1,
        at: 1,
      },
    )
      .sort({ at: -1, _id: -1 })
      .lean<Entry[]>()
      .exec(),
  ]);
  const byApplicant = new Map<string, Entry[]>();
  for (const entry of entries) {
    const id = String(entry.applicantId);
    const known = byApplicant.get(id);
    if (known === undefined) byApplicant.set(id, [entry]);
    else known.push(entry);
  }
  const deciders = new Map<string, string | null>();
  const decided = new Map<string, ApplicationEnding>(
    applicants.map(({ _id, status }) => {
      const own = byApplicant.get(String(_id)) ?? [];
      const ending = status === 'new' ? undefined : own.find((e) => e.type === status);
      // A refusal is explained where it was decided — the security check's own reason, not the
      // applicant-level entry it caused.
      const decision =
        status === 'rejected'
          ? own.find((e) => e.stageKind !== null && DECISIONS.includes(e.type))
          : undefined;
      const stage: ApplicationStageDto | null =
        status === 'new' || status === 'withdrawn'
          ? standingAt(records.get(String(_id)) ?? [], status)
          : decision === undefined || decision.stageKind === null
            ? null
            : { kind: decision.stageKind, name: decision.stageName ?? null };
      deciders.set(String(_id), actorOf(decision) ?? actorOf(ending));
      return [
        String(_id),
        {
          stage,
          reason:
            typedReason(decision?.reason) ??
            typedReason(decision?.note) ??
            typedReason(ending?.reason) ??
            typedReason(ending?.note),
          decidedBy: null,
          endedAt: ending?.at ?? null,
        },
      ] as const;
    }),
  );
  const profiles = await directoryProfileService.resolve([
    ...new Set([...deciders.values()].filter((id): id is string => id !== null)),
  ]);
  for (const [id, ending] of decided) {
    const userId = deciders.get(id);
    const name =
      userId === null || userId === undefined ? undefined : profiles.get(userId)?.displayName;
    if (name !== undefined && (name.ar.trim() !== '' || name.en.trim() !== ''))
      ending.decidedBy = name;
  }
  return decided;
};
