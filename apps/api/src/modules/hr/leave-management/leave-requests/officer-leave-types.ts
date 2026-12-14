// Which leave a status officer may record, and the two rules that differ on the officer's path
// (status officers design §4.6, E-5, E-9).
//
// The officer settles one past day of somebody else's, and approves the leave in the same call.
// So only a type that is a plain day off from a balance is offered: one that needs a certificate
// would wait on a document the officer does not have, one with no balance would give a day off
// that touches nothing, and one that changes the employee's status (maternity, Hajj) must not be
// started by a one-day settlement. The list the officer is offered and the write that records the
// leave read this one function, so the dialog never offers what the write refuses.
import { LEAVE_BLOCKING_STATUSES, type Gender, type LeaveRequestStatus } from '@ecms/contracts';
import { leaveTypeService, type LeaveTypeDoc } from '../leave-types';

/** Why a leave type is not one a status officer records; null when it is. */
export type OfficerLeaveTypeProblem =
  'inactive' | 'requiresAttachment' | 'noBalance' | 'affectsStatus' | 'gender';

/**
 * Whether a type restricted to one gender may be taken by this employee. A gender the file does
 * not hold (no national id read yet) refuses nothing, exactly as `validate`'s gender rule has
 * always read it, so the officer is offered what the leave form would accept.
 */
export const genderAllows = (typeGender: Gender | null, employeeGender: Gender | null): boolean =>
  typeGender === null || employeeGender === null || typeGender === employeeGender;

export const officerLeaveTypeProblem = (
  type: LeaveTypeDoc,
  employeeGender: Gender | null,
): OfficerLeaveTypeProblem | null => {
  if (!type.active) return 'inactive';
  if (type.requiresAttachment) return 'requiresAttachment';
  if (leaveTypeService.resolveBalanceTypeId(type) === null) return 'noBalance';
  if (type.affectsEmployeeStatus) return 'affectsStatus';
  if (!genderAllows(type.gender, employeeGender)) return 'gender';
  return null;
};

/**
 * The leave rules the officer's path does not apply. `backdate` only: the officer settles past
 * days by design, and the direct window (E-5) bounds how far back instead. Every other hard rule
 * still refuses.
 */
export const OFFICER_WAIVED_RULES: readonly string[] = ['backdate'];

/**
 * The statuses the officer's overlap checks count: the blocking ones plus `completed`. An
 * officer's leave for a past day completes in the call that records it, so a second leave for the
 * same day — another officer's, a moment later or in the same instant — would not see the first
 * one through the blocking statuses alone.
 */
export const OFFICER_OVERLAP_STATUSES: readonly LeaveRequestStatus[] = [
  ...LEAVE_BLOCKING_STATUSES,
  'completed',
];
