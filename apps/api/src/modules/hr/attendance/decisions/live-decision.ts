// The one question the derivation asks of this feature: "has a manager decided this day?"
//
// IT LIVES IN ITS OWN FILE TO BREAK A CYCLE, and the cycle is real rather than theoretical: the
// decision service recomputes the day it just decided, so it imports `dayRecordService`; if
// `dayRecordService` then imported the decision service back, the two modules would initialise
// into each other. This file imports the model and nothing else, so both sides can depend on it.
//
// It is also in the HOT PATH. Every `days/recompute` from every branch server runs it once per
// employee-day, which on this deployment is a few calls a second all morning — hence the single
// indexed lookup on `ix_employee_workDate_status` and no joins.
import { Types } from 'mongoose';
import { ATTENDANCE_DECISION_TYPES, type AttendanceDecisionType } from '@ecms/contracts';
import { AttendanceDecisionModel, type AttendanceDecisionDoc } from './decision.model';

/**
 * The decision types that can be IN FORCE on a day: every type but `revoke`, which undoes a
 * decision rather than deciding the day.
 *
 * A list as well as a type because the batch loader (`day-records/day-inputs.ts`) filters rows
 * whose `type` it reads as a plain string. That filter used to name the types by hand, where the
 * compiler could not see it, so a new type would have been dropped there while `computeDay` applied
 * it — a day stored as a rest day reading «لا يوجد تسجيل» on the sheet. Taken from the contracts'
 * own list, it cannot fall behind.
 */
export const LIVE_DECISION_TYPES: readonly Exclude<AttendanceDecisionType, 'revoke'>[] =
  ATTENDANCE_DECISION_TYPES.filter(
    (type): type is Exclude<AttendanceDecisionType, 'revoke'> => type !== 'revoke',
  );

/** What the engine needs of a decision, and nothing more. */
export interface LiveDecision {
  type: (typeof LIVE_DECISION_TYPES)[number];
  inAt: Date | null;
  outAt: Date | null;
}

/**
 * The decision in force for one employee-day, or null.
 *
 * ONLY `applied` COUNTS. A decision waiting for HR (`pendingHr`) has been recorded and has changed
 * nothing — that is the entire meaning of the old-day path — and a `rejected` or `revoked` one has
 * been undone. Reading any of those as live would make the queue decorative.
 *
 * The NEWEST applied decision wins when a day has more than one. That is not arbitrary: the only
 * way to supersede a decision is to revoke it (which takes it out of `applied`) or to record a
 * later one, so the most recent applied row is by construction the standing judgement.
 */
export const liveDecisionFor = async (
  employeeId: string,
  workDate: Date,
): Promise<LiveDecision | null> => {
  const doc = await AttendanceDecisionModel.findOne({
    employeeId: new Types.ObjectId(employeeId),
    workDate,
    status: 'applied',
    type: { $ne: 'revoke' },
    isDeleted: false,
  })
    .sort({ createdAt: -1 })
    .select({ type: 1, inAt: 1, outAt: 1 })
    .lean<Pick<AttendanceDecisionDoc, 'type' | 'inAt' | 'outAt'>>()
    .exec();
  if (doc === null) return null;
  if (doc.type === 'revoke') return null;
  return { type: doc.type, inAt: doc.inAt, outAt: doc.outAt };
};
