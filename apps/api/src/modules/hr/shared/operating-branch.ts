// Where does an employee work on a given day? (operating-branch design §4, P-HR-OPB)
//
// An employee has two branches. The APPOINTMENT branch (`branchId`, «فرع التعيين») is where they
// are employed on paper: the code, the contract, pay and every data scope follow it. The OPERATING
// branch (`operatingBranchId`, «فرع التشغيل») is where they work day to day, and is the same branch
// unless HR seconds them elsewhere with «تغيير فرع التشغيل».
//
// The day-by-day answer is the department rule applied to branch moves: `departmentAt` already
// states "the latest move on or before D, else the first move's origin, else today's value", and
// normalizes the action log's time-stamped dates to business dates. Nothing here re-derives it.
//
// The day rule is pure (the one mutation is `moveOperatingBranch`'s, on the document it is handed),
// so it is tested without a database (`operating-branch.spec.ts`); `isActiveBranch` reads one row.
import { Types } from 'mongoose';
import { branchRepository } from '../../../platform/organization';
import { cairoCalendarDate, cairoToday } from './business-date';
import { departmentAt } from './department-at';

/** The fields this rule reads — an employee document, lean or hydrated. */
export interface OperatingBranchSubject {
  branchId: Types.ObjectId | string;
  /** Absent on a row written before the boot backfill (or a raw test fixture): the appointment. */
  operatingBranchId?: Types.ObjectId | string | null;
  operatingBranchMoves?: readonly { from: unknown; to: unknown; effectiveDate: Date }[];
}

/** The operating branch today — the stored value, or the appointment branch when none is stored. */
export const currentOperatingBranch = (employee: OperatingBranchSubject): string =>
  String(employee.operatingBranchId ?? employee.branchId);

/** The operating branch in force on the business date of `at`. */
export const operatingBranchOn = (employee: OperatingBranchSubject, at: Date): string => {
  const current = currentOperatingBranch(employee);
  const moves = (employee.operatingBranchMoves ?? []).map((move) => ({
    from: String(move.from),
    to: String(move.to),
    effectiveDate: move.effectiveDate,
  }));
  return departmentAt(moves, at, current) ?? current;
};

/** True while the employee works at a branch other than the one they are appointed to. */
export const isSeconded = (employee: OperatingBranchSubject): boolean =>
  currentOperatingBranch(employee) !== String(employee.branchId);

/** The document `moveOperatingBranch` writes to — a hydrated employee. */
export interface OperatingBranchTarget extends OperatingBranchSubject {
  operatingBranchId: Types.ObjectId;
  operatingBranchMoves: { from: Types.ObjectId; to: Types.ObjectId; effectiveDate: Date }[];
}

/**
 * Record that from `effectiveDate` the employee works at `to`.
 *
 * Returns the move as `{ from, to }` (the branch in force on that date, and the new one), or null
 * when they already work at `to` on that date — nothing is recorded then. A back-dated move lands
 * among the existing ones by its date (the reader sorts), and `operatingBranchId` is set to the
 * value in force TODAY, which a back-dated move older than a later one does not change.
 */
export const moveOperatingBranch = (
  employee: OperatingBranchTarget,
  to: string,
  effectiveDate: Date,
): { from: string; to: string } | null => {
  // Stored as the Cairo business date: an action applied "now" at 01:00 Cairo is still the
  // previous day in UTC, and `departmentAt` reads a move's date by its UTC parts.
  const day = cairoCalendarDate(effectiveDate);
  const from = operatingBranchOn(employee, day);
  if (from === to) return null;
  employee.operatingBranchMoves.push({
    from: new Types.ObjectId(from),
    to: new Types.ObjectId(to),
    effectiveDate: day,
  });
  employee.operatingBranchId = new Types.ObjectId(operatingBranchOn(employee, cairoToday()));
  return { from, to };
};

/**
 * Whether a branch exists and is active — a yes or no, never the branch itself.
 *
 * The actions engine may not hold a branch document: the code-freeze guard keeps anything that
 * could rebuild an Employee Code out of it (`code-freeze.spec.ts`). This answers the one question
 * «تغيير فرع التشغيل» needs and hands back nothing else.
 */
export const isActiveBranch = async (branchId: string): Promise<boolean> => {
  if (!Types.ObjectId.isValid(branchId)) return false;
  const branch = await branchRepository.findById(branchId);
  return branch !== null && branch.status === 'active';
};
