// «البديل» on a leave request (leave design §17), as the screens word it: pure, so a spec proves
// each state without a browser.
import {
  LEAVE_PENDING_STATUSES,
  type LeaveRequestDto,
  type LeaveSubstituteCandidateDto,
  type LeaveSubstituteDto,
  type Locale,
} from '@ecms/contracts';

const isPending = (request: Pick<LeaveRequestDto, 'status'>): boolean =>
  (LEAVE_PENDING_STATUSES as readonly string[]).includes(request.status);

/**
 * The key that says where the substitute stands. Once the leave is decided nobody is waited for:
 * one who never answered is «دون رد», and one never named is not «لم يُحدَّد بعد».
 */
export const substituteStateKey = (
  request: Pick<LeaveRequestDto, 'status'>,
  substitute: Pick<LeaveSubstituteDto, 'state'>,
): string => {
  if (!isPending(request)) {
    if (substitute.state === 'pending') return 'leave.substitute.unanswered';
    if (substitute.state === 'missing') return 'leave.substitute.none';
  }
  return `leave.substitute.state.${substitute.state}`;
};

/** Whether the request waits for the manager to name somebody. Its approval does not wait for it. */
export const managerNamesSubstitute = (
  request: Pick<LeaveRequestDto, 'status' | 'substitute'>,
): boolean =>
  isPending(request) &&
  (request.substitute?.state === 'missing' || request.substitute?.state === 'declined');

/** Whether this reader opened the request as the colleague named on it, and nothing more. */
export const readsAsSubstitute = (request: Pick<LeaveRequestDto, 'viewer'>): boolean =>
  request.viewer?.as === 'substitute';

/** A colleague as the pickers list them: the name, the job, and the code that tells two apart. */
export const candidateOptions = (
  candidates: readonly LeaveSubstituteCandidateDto[],
  locale: Locale,
): { value: string; label: string }[] =>
  candidates.map((c) => ({
    value: c.employeeId,
    label: `${[c.name, ...(c.jobTitle === null ? [] : [c.jobTitle[locale]])].join(' — ')} (${c.code})`,
  }));
