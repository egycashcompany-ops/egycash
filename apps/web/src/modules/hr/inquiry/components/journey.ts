// How far somebody went, read off one row of the list. PURE.
import {
  PAST_APPLICATION_PHASES,
  RECRUITMENT_STAGE_KINDS,
  type InquiryRowDto,
} from '@ecms/contracts';

/** `go`: still on the way · `ok`: arrived · `bad`: refused · `off`: it ended with no refusal. */
export type Standing = 'go' | 'ok' | 'bad' | 'off' | 'warn';

export interface Journey {
  /** How many phases there are in this kind of record. */
  of: number;
  /** The phase they are at or stopped at, from 0; -1 when no record says which. */
  at: number;
  tone: Standing;
}

const APPLICANT_TONE = { new: 'go', hired: 'ok', rejected: 'bad', withdrawn: 'off' } as const;
const PAST_TONE = { hired: 'ok', readyToHire: 'go', rejected: 'bad', notHired: 'off' } as const;
const EMPLOYEE_TONE = {
  probation: 'ok',
  active: 'ok',
  onLeave: 'ok',
  suspended: 'warn',
  exited: 'off',
} as const;

export const journeyOf = (row: InquiryRowDto): Journey => {
  if (row.group === 'employees') return { of: 1, at: 0, tone: EMPLOYEE_TONE[row.status] };
  if (row.group === 'past') {
    const of = PAST_APPLICATION_PHASES.length;
    const tone = PAST_TONE[row.outcome];
    if (tone === 'ok' || tone === 'go') return { of, at: of - 1, tone };
    return {
      of,
      at:
        tone === 'bad' && row.rejectedAt !== null
          ? PAST_APPLICATION_PHASES.indexOf(row.rejectedAt)
          : -1,
      tone,
    };
  }
  const of = RECRUITMENT_STAGE_KINDS.length;
  const tone = APPLICANT_TONE[row.status];
  if (tone === 'ok') return { of, at: of - 1, tone };
  if (row.stage !== null) return { of, at: RECRUITMENT_STAGE_KINDS.indexOf(row.stage.kind), tone };
  // Nobody has touched it yet: they have applied, and that is as far as it goes.
  return { of, at: tone === 'go' ? 0 : -1, tone };
};
