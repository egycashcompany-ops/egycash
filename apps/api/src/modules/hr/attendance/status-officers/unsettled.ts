// The unsettled days — design §4.3.
//
// A member's day is UNSETTLED when nobody punched and nothing answers for it:
//
//   1. the status a screen shows for it — `resolveDayStatus(stored, derived)` from live inputs, the
//      daily sheet's own resolution — is `noRecord` or `absent`;
//   2. no decision other than a `revoke` is `applied` or `pendingHr` for it (a revoke is stored as
//      an `applied` row of its own, and HR revoking an officer's outcome must open the day again);
//   3. no leave covering it is waiting for approval (`LEAVE_PENDING_STATUSES`);
//   4. payroll has not frozen it.
//
// ONE FUNCTION answers it for every reader — the officer's page, the write's re-check, HR's group
// counts and the morning reminder — so none of them can disagree with another, or with the sheet.
// It takes employee documents, not ids, because the live inputs read the document. Each caller
// drops the reader's own employee and applies its search and group filter before calling.
//
// THE ORDER IS THE COST. The live check (`loadDayInputs`, punches included) is the expensive read,
// so everything cheap runs first and shrinks what it has to load: the employment periods (no I/O),
// one projected read of the stored rows, and one indexed read each for rules 2 and 3. What is left
// is checked live in tiers, so one dense day cannot make the sparse remainder load every member's
// punches for the whole range.
import { type Types } from 'mongoose';
import {
  LEAVE_PENDING_STATUSES,
  statusOfficerListingFrom,
  type AttendanceDayStatus,
} from '@ecms/contracts';
import { addDays, cairoCalendarDate, dateOnlyIso, toDateOnly } from '../../shared/business-date';
import { type EmployeeDoc } from '../../employee-management/employees/employee.model';
import { LeaveRequestModel } from '../../leave-management/leave-requests';
import { AttendanceDecisionModel } from '../decisions/decision.model';
import {
  AttendanceDayModel,
  deriveDay,
  expectationsForDate,
  resolveDayStatus,
  workingTimesEnabled,
} from '../day-records';
import { employedOn, loadDayInputs, type ResolvedExpectation } from '../day-records/day-inputs';

/** The two statuses an unsettled day shows: «لا يوجد تسجيل», or «غائب» with `countAbsence` on. */
export type UnsettledStatus = Extract<AttendanceDayStatus, 'noRecord' | 'absent'>;

export interface UnsettledDay {
  employee: EmployeeDoc;
  /** Date-only, UTC midnight of the Cairo day. */
  workDate: Date;
  status: UnsettledStatus;
  /** What was expected of them that day, as the sheet resolves it; null when nobody said. */
  expectation: ResolvedExpectation | null;
}

export interface UnsettledDaysResult {
  /** Newest date first, then by employee code — the order the officer's page shows. */
  days: UnsettledDay[];
  /** The ids of the employed members with no working hours on `noWorkingHoursOn` (E-6). */
  noWorkingHours: Set<string>;
}

/** A (member, date) still in the running, with its stored row's status when it has one. */
export interface Candidate {
  employee: EmployeeDoc;
  workDate: Date;
  stored: AttendanceDayStatus | null;
}

/** The decision statuses that settle a day: in force, or waiting in HR's old-day queue. */
export const SETTLING_DECISION_STATUSES = ['applied', 'pendingHr'] as const;

/**
 * The stored statuses a day can still be unsettled with: the three `resolveDayStatus` re-derives,
 * and `noRecord`, which it shows as stored. Every other stored status is a conclusion drawn from
 * evidence — a punch, a leave, the calendar, a decision — and settles the day by itself.
 */
const OPEN_STORED_STATUSES: readonly AttendanceDayStatus[] = [
  'pending',
  'absent',
  'dayOff',
  'noRecord',
];

/**
 * And, while working times are off, two more: the sheet reads every unfrozen row live, and these
 * are the ones it can find empty. «Checked out only» may be the check-out of the night before,
 * which now holds it; «no schedule» is a gap nobody has once no hours are in force.
 */
const OPEN_WITHOUT_WORKING_TIMES: readonly AttendanceDayStatus[] = [
  ...OPEN_STORED_STATUSES,
  'checkedOut',
  'noSchedule',
];

/**
 * Above this many candidates on one past date, the date is checked live on its own. Only a missed
 * nightly compute leaves that many people's day without a concluded row; checked with the rest, it
 * would make the sparse batch load every member's punches across the whole range.
 */
export const DENSE_DATE_CANDIDATES = 200;

/**
 * The first day of the listing range (§0) as a date-only value: the 1st of the previous Cairo
 * month, for `today`, itself date-only. The officer's page, its write and HR's counts all start
 * here.
 */
export const listingFromOf = (today: Date): Date =>
  new Date(`${statusOfficerListingFrom(dateOnlyIso(today))}T00:00:00.000Z`);

const keyOf = (employeeId: Types.ObjectId | string, workDate: Date): string =>
  `${String(employeeId)}:${dateOnlyIso(workDate)}`;

/** Step 1 — every (member, date) in the range on which the member was employed. No I/O. */
export const employedPairs = (
  members: readonly EmployeeDoc[],
  from: Date,
  to: Date,
): { employee: EmployeeDoc; workDate: Date }[] => {
  const pairs: { employee: EmployeeDoc; workDate: Date }[] = [];
  for (const employee of members) {
    for (let d = toDateOnly(from); d.getTime() <= to.getTime(); d = addDays(d, 1)) {
      if (employedOn(employee, d)) pairs.push({ employee, workDate: d });
    }
  }
  return pairs;
};

/**
 * Step 2 — does the stored row settle the day by itself? A frozen day always does (payroll has
 * paid it); otherwise any status but the open ones does. No row settles nothing: a day the nightly
 * compute missed is still a candidate.
 */
export const storedRowSettles = (
  row: { status: AttendanceDayStatus; frozenAt: Date | null } | null,
  workingTimes = true,
): boolean =>
  row !== null &&
  (row.frozenAt !== null ||
    !(workingTimes ? OPEN_STORED_STATUSES : OPEN_WITHOUT_WORKING_TIMES).includes(row.status));

/** Step 3, rule 2 — the decisions that settle a candidate. A revoke settles nothing. */
export const settlingDecisionQuery = (
  employeeIds: readonly Types.ObjectId[],
  workDates: readonly Date[],
): Record<string, unknown> => ({
  employeeId: { $in: [...employeeIds] },
  workDate: { $in: [...workDates] },
  status: { $in: [...SETTLING_DECISION_STATUSES] },
  type: { $ne: 'revoke' },
  isDeleted: false,
});

/** Step 3, rule 3 — the leaves waiting for approval that overlap the range. */
export const pendingLeaveQuery = (
  employeeIds: readonly Types.ObjectId[],
  from: Date,
  to: Date,
): Record<string, unknown> => ({
  employeeId: { $in: [...employeeIds] },
  status: { $in: [...LEAVE_PENDING_STATUSES] },
  startDate: { $lte: to },
  endDate: { $gte: from },
  isDeleted: false,
});

/** One `loadDayInputs` call: its date span and the candidates it answers for. */
export interface LiveBatch<C> {
  from: Date;
  to: Date;
  candidates: C[];
}

/**
 * Step 4 — the live check's batches: today's candidates in one; each past date with more than
 * `DENSE_DATE_CANDIDATES` in one of its own; every other past candidate in one over their earliest
 * to latest date. `loadDayInputs` reads punches by employee over the whole span it is given, so
 * this keeps a dense day's whole roster out of the long span. Pure.
 */
export const liveCheckBatches = <C extends { workDate: Date }>(
  candidates: readonly C[],
  today: Date,
): LiveBatch<C>[] => {
  const todays: C[] = [];
  const pastByDate = new Map<string, C[]>();
  for (const candidate of candidates) {
    if (candidate.workDate.getTime() === today.getTime()) {
      todays.push(candidate);
      continue;
    }
    const key = dateOnlyIso(candidate.workDate);
    const list = pastByDate.get(key);
    if (list === undefined) pastByDate.set(key, [candidate]);
    else list.push(candidate);
  }

  const batches: LiveBatch<C>[] = [];
  if (todays.length > 0) batches.push({ from: today, to: today, candidates: todays });
  const sparse: C[] = [];
  for (const list of pastByDate.values()) {
    if (list.length > DENSE_DATE_CANDIDATES) {
      const [first] = list as [C, ...C[]];
      batches.push({ from: first.workDate, to: first.workDate, candidates: list });
    } else {
      sparse.push(...list);
    }
  }
  if (sparse.length > 0) {
    // A loop, not `Math.min(...times)`: the remainder can hold tens of thousands of candidates,
    // more than a call's arguments.
    let earliest = Infinity;
    let latest = -Infinity;
    for (const candidate of sparse) {
      earliest = Math.min(earliest, candidate.workDate.getTime());
      latest = Math.max(latest, candidate.workDate.getTime());
    }
    batches.push({ from: new Date(earliest), to: new Date(latest), candidates: sparse });
  }
  return batches;
};

const isUnsettledStatus = (status: AttendanceDayStatus | null): status is UnsettledStatus =>
  status === 'noRecord' || status === 'absent';

/** Each distinct employee among the candidates, once. */
const employeesOf = (candidates: readonly { employee: EmployeeDoc }[]): EmployeeDoc[] => [
  ...new Map(
    candidates.map((candidate) => [String(candidate.employee._id), candidate.employee]),
  ).values(),
];

/**
 * The unsettled days of `members` from `range.from` to `range.to` (date-only, both inclusive; a
 * day after today has not happened and is never unsettled), and — when `noWorkingHoursOn` is
 * given — which of them have no working hours that day.
 *
 * `now` is read once and used for every day, as the sheet does, so two days cannot be resolved
 * against different clocks.
 */
export const unsettledDays = async (
  members: readonly EmployeeDoc[],
  range: { from: Date; to: Date },
  options: { now?: Date; noWorkingHoursOn?: Date } = {},
): Promise<UnsettledDaysResult> => {
  const now = options.now ?? new Date();
  const today = cairoCalendarDate(now);
  const from = toDateOnly(range.from);
  const rangeTo = toDateOnly(range.to);
  const to = rangeTo.getTime() > today.getTime() ? today : rangeTo;

  const noWorkingHours = new Set<string>();
  const workingTimes = await workingTimesEnabled();
  // Nobody is LACKING hours while working times are switched off, so the gap is nobody's.
  if (options.noWorkingHoursOn !== undefined && workingTimes) {
    // Not a count of `noSchedule` days: `deriveDay` answers a weekend, a holiday or a leave before
    // it gets there, and a punch status even with no shift. The question is whether anybody said
    // when this person is due.
    const on = toDateOnly(options.noWorkingHoursOn);
    const expectations = await expectationsForDate(
      members
        .filter((member) => employedOn(member, on))
        .map((member) => ({
          id: String(member._id),
          branchId: String(member.employment.branchId),
          departmentId:
            member.employment.departmentId == null ? null : String(member.employment.departmentId),
        })),
      on,
    );
    for (const [employeeId, expectation] of expectations) {
      if (expectation === null) noWorkingHours.add(employeeId);
    }
  }

  // 1 — pairs.
  const pairs = from.getTime() > to.getTime() ? [] : employedPairs(members, from, to);
  if (pairs.length === 0) return { days: [], noWorkingHours };

  // 2 — stored rows, through `ux_employee_workDate`, projected to what decides a candidate.
  const memberIds = employeesOf(pairs).map((employee) => employee._id as Types.ObjectId);
  const storedRows = await AttendanceDayModel.find({
    employeeId: { $in: memberIds },
    workDate: { $gte: from, $lte: to },
    isDeleted: false,
  })
    .select({ employeeId: 1, workDate: 1, status: 1, frozenAt: 1 })
    .lean<
      {
        employeeId: Types.ObjectId;
        workDate: Date;
        status: AttendanceDayStatus;
        frozenAt: Date | null;
      }[]
    >()
    .exec();
  const storedByKey = new Map(
    storedRows.map((row) => [keyOf(row.employeeId, toDateOnly(row.workDate)), row]),
  );
  let candidates: Candidate[] = [];
  for (const pair of pairs) {
    const row = storedByKey.get(keyOf(pair.employee._id as Types.ObjectId, pair.workDate)) ?? null;
    if (storedRowSettles(row, workingTimes)) continue;
    candidates.push({ ...pair, stored: row === null ? null : row.status });
  }
  if (candidates.length === 0) return { days: [], noWorkingHours };

  // 3 — rules 2 and 3, both indexed and cheap, before the live check they shrink.
  const candidateIds = employeesOf(candidates).map((employee) => employee._id as Types.ObjectId);
  const candidateDates = [
    ...new Map(
      candidates.map((candidate) => [candidate.workDate.getTime(), candidate.workDate]),
    ).values(),
  ];
  const [decisionRows, leaveRows] = await Promise.all([
    AttendanceDecisionModel.find(settlingDecisionQuery(candidateIds, candidateDates))
      .select({ employeeId: 1, workDate: 1 })
      .lean<{ employeeId: Types.ObjectId; workDate: Date }[]>()
      .exec(),
    LeaveRequestModel.find(pendingLeaveQuery(candidateIds, from, to))
      .select({ employeeId: 1, startDate: 1, endDate: 1 })
      .lean<{ employeeId: Types.ObjectId; startDate: Date; endDate: Date }[]>()
      .exec(),
  ]);
  const answered = new Set(
    decisionRows.map((row) => keyOf(row.employeeId, toDateOnly(row.workDate))),
  );
  for (const leave of leaveRows) {
    // Only the part of the leave inside the range: the query matched on overlap alone.
    const first = new Date(Math.max(toDateOnly(leave.startDate).getTime(), from.getTime()));
    const last = new Date(Math.min(toDateOnly(leave.endDate).getTime(), to.getTime()));
    for (let d = first; d.getTime() <= last.getTime(); d = addDays(d, 1)) {
      answered.add(keyOf(leave.employeeId, d));
    }
  }
  candidates = candidates.filter(
    (candidate) =>
      !answered.has(keyOf(candidate.employee._id as Types.ObjectId, candidate.workDate)),
  );

  // 4 — the live check, in tiers, one batch at a time: a dense day costs the sheet's own load for
  // that day, and batches in parallel would put them all on the database at once.
  const days: UnsettledDay[] = [];
  for (const batch of liveCheckBatches(candidates, today)) {
    const inputs = await loadDayInputs(employeesOf(batch.candidates), batch.from, batch.to);
    for (const candidate of batch.candidates) {
      const assembled = inputs.assemble(candidate.employee, candidate.workDate, now);
      if (assembled === null) continue;
      const derived = deriveDay(assembled.input);
      const status = resolveDayStatus({
        stored: candidate.stored,
        derived: derived === null ? null : derived.status,
        // As the sheet reads it: no candidate is frozen (`storedRowSettles`).
        live: !inputs.workingTimes,
      });
      if (!isUnsettledStatus(status)) continue;
      days.push({
        employee: candidate.employee,
        workDate: candidate.workDate,
        status,
        expectation: assembled.expectation,
      });
    }
  }
  days.sort(
    (a, b) =>
      b.workDate.getTime() - a.workDate.getTime() || a.employee.code.localeCompare(b.employee.code),
  );
  return { days, noWorkingHours };
};
