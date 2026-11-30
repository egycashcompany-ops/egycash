// Boot catch-up for the first-interview default job (see `placement/default-job.ts`).
//
// Candidates who reached the interviews before the default existed have no job at all. Each live
// one with an interview record and an empty job is given the default job («أخصائي») now, through the same
// audited reassignment. Idempotent: a candidate with any job is never touched, so a re-run, or a
// job HR has since chosen, changes nothing.
import { logger } from '../../../infrastructure/logging/logger';
import { ApplicantModel } from './applicants/applicant.model';
import { InterviewModel } from './interviews/interview.model';
import {
  assignDefaultJob,
  DEFAULT_FIRST_INTERVIEW_JOB,
  findDefaultJobTitleId,
  moveOffPreviousDefault,
  PREVIOUS_DEFAULT_JOB,
} from './placement';
import { jobTitleRepository, jobTitleService } from '../../../platform/organization';
import { rbacService } from '../../../platform/rbac';
import { HrGoLiveRunModel, isHrGoLiveRunDone } from '../go-live/go-live-run.model';

export const backfillDefaultJobAtFirstInterview = async (): Promise<number> => {
  const jobTitleId = await findDefaultJobTitleId();
  if (jobTitleId === null) return 0;
  const interviewed = await InterviewModel.distinct('applicantId').exec();
  if (interviewed.length === 0) return 0;
  const missing = await ApplicantModel.find(
    { _id: { $in: interviewed }, status: 'new', 'placement.jobTitleId': null },
    { _id: 1 },
  )
    .lean<{ _id: unknown }[]>()
    .exec();
  let assigned = 0;
  for (const row of missing) {
    if (await assignDefaultJob(String(row._id), null, jobTitleId)) assigned += 1;
  }
  if (assigned > 0) logger.info({ assigned }, 'recruitment: default first-interview job assigned');
  return assigned;
};

/** The one-time switch below, recorded in `hr_go_live_runs` so it never runs twice. */
export const DEFAULT_JOB_SPECIALIST_RUN = 'recruitment:default-job-specialist:v1';

/** «أخصائي» — the default job from 2026-11-30, created once if the catalog has no such title. */
const SPECIALIST_TITLE = { name: { ar: DEFAULT_FIRST_INTERVIEW_JOB, en: 'Specialist' }, jobGrade: 'G1' };

/** A free code for it: SPECIALIST, else SPECIALIST-2, -3 … (codes are unique across live titles). */
const freeCode = async (): Promise<string> => {
  for (let n = 1; n < 50; n += 1) {
    const code = n === 1 ? 'SPECIALIST' : `SPECIALIST-${n}`;
    if (!(await jobTitleRepository.exists({ code }))) return code;
  }
  return `SPECIALIST-${Date.now().toString(36).toUpperCase()}`;
};

/**
 * ONCE, at the first boot after the default became «أخصائي» (owner, 2026-11-30):
 *
 *  1. «أخصائي» is added to the job titles — unless a title of that name already exists (active OR
 *     inactive: an inactive one is HR's decision and is not reactivated). Because the run is
 *     recorded, a title HR deletes later is never re-created on the next restart.
 *  2. Candidates still holding the OLD automatic default («أخصائي نقل أموال», given by the system
 *     and never changed by HR) move to «أخصائي», through the ordinary audited reassignment. Anyone
 *     HR placed by hand keeps their job.
 *
 * Never fails the boot: a failure is logged and the run is NOT recorded, so the next start retries.
 */
export const switchDefaultJobToSpecialist = async (): Promise<void> => {
  try {
    if (await isHrGoLiveRunDone(DEFAULT_JOB_SPECIALIST_RUN)) return;
    const actor = (await rbacService.userIdsWithSystemRole('super-admin'))[0];
    if (actor === undefined) return; // a database not seeded yet — the next start does it

    let jobTitleId = await findDefaultJobTitleId();
    let created = false;
    if (jobTitleId === null) {
      const inactive = await jobTitleRepository.findOne({
        'name.ar': { $regex: /^\s*[أاإآ]خصائ[يى]\s*$/ },
      });
      if (inactive === null) {
        const doc = await jobTitleService.create({ code: await freeCode(), ...SPECIALIST_TITLE }, actor);
        jobTitleId = String(doc._id);
        created = true;
      }
    }

    let moved = 0;
    const previous = jobTitleId === null ? null : await findDefaultJobTitleId(PREVIOUS_DEFAULT_JOB);
    if (jobTitleId !== null && previous !== null) {
      const holders = await ApplicantModel.find(
        { status: 'new', 'placement.jobTitleId': previous },
        { _id: 1 },
      )
        .lean<{ _id: unknown }[]>()
        .exec();
      for (const row of holders) {
        if (await moveOffPreviousDefault(String(row._id), previous, jobTitleId, actor)) moved += 1;
      }
    }

    await HrGoLiveRunModel.create({
      key: DEFAULT_JOB_SPECIALIST_RUN,
      finishedAt: new Date(),
      outcome: { jobTitleId, created, moved },
    }).catch(() => undefined); // a second instance recorded it first — nothing to do
    logger.info({ jobTitleId, created, moved }, 'recruitment: default first-interview job is «أخصائي»');
  } catch (error) {
    logger.error({ err: error }, 'recruitment: switching the default job to «أخصائي» failed — retried next start');
  }
};
