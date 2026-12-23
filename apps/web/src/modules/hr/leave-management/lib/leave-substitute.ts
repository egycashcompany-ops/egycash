// «البديل» on a leave request (leave design §17), as the screens word it: pure, so a spec proves
// each state without a browser.
import {
  LEAVE_PENDING_STATUSES,
  leaveTypeNamesSubstitute,
  type LeaveEligibilityDto,
  type LeaveRequestDto,
  type LeaveSubstituteCandidateDto,
  type LeaveSubstituteDto,
  type LeaveTypeDto,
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

/** The department each colleague is listed under, where the manager names from the whole branch. */
export const candidateHeading = (
  candidates: readonly LeaveSubstituteCandidateDto[],
  locale: Locale,
): ((employeeId: string) => string | undefined) => {
  const names = new Map(candidates.map((c) => [c.employeeId, c.department?.[locale]]));
  return (id) => names.get(id);
};

export interface SubstituteStep {
  /** The colleagues to choose from; null when nobody is asked for one, or it is not known yet. */
  candidates: readonly LeaveSubstituteCandidateDto[] | null;
  /** The colleague chosen, while they are still among them: other dates may have taken them off. */
  chosen: LeaveSubstituteCandidateDto | undefined;
  /** The check that lists the colleagues failed, so the form cannot say who may be chosen. */
  failed: boolean;
  /** The request cannot be sent yet on the substitute's account. */
  blocks: boolean;
}

/**
 * What the request form does about the substitute, from what the preflight answered. The employee
 * chooses before sending, so an answer still on its way, or failed, holds the form; HR filing for
 * somebody may leave the name to the manager, and only waits for the answer.
 */
export const substituteStep = (p: {
  type: Pick<LeaveTypeDto, 'code'> | undefined;
  preflight: { data: LeaveEligibilityDto | undefined; isLoading: boolean; isError: boolean };
  chosenId: string;
  onBehalf: boolean;
}): SubstituteStep => {
  const candidates = p.preflight.data?.substitute?.candidates ?? null;
  const chosen = candidates?.find((c) => c.employeeId === p.chosenId);
  const unanswered =
    p.type !== undefined && leaveTypeNamesSubstitute(p.type) && p.preflight.data === undefined;
  const failed = unanswered && p.preflight.isError && !p.onBehalf;
  const unchosen = !p.onBehalf && (candidates?.length ?? 0) > 0 && chosen === undefined;
  return {
    candidates,
    chosen,
    failed,
    blocks: (unanswered && p.preflight.isLoading) || failed || unchosen,
  };
};
