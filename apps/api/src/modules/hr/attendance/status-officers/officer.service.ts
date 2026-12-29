// «تحديد موقف الموظفين» — the officer's reads and the officer's write (design §4.3, §4.5).
//
// THE KEY OPENS THE API; THE GROUPS AND THE ORG CHART DECIDE WHAT IS ON IT. Every request asks again
// whether the caller serves (§0 — the employee's status, not only the login's) and whose days are
// theirs to settle (`settlers.ts`): the members of their live, active groups, and, while the
// reporting lines are in use, whoever they decide for and no group covers (P-ORG-4 §4.7). The key's
// scope is never read. A grant left behind — an officer suspended since the last sync, with the login
// kept — therefore reads an empty page and is refused every write.
//
// The write is a decision like any other (`decisionService.createRecorded`, `source:
// 'statusOfficer'`): it lands `pendingHr` on a day older than the direct window, is audited as a
// decision, and HR revokes it from its decisions list. «إجازة» is the exception: a leave request
// the officer approves in the same call (`leaveRequestService.recordOnBehalf`, §4.6), recorded
// only inside the direct window and final once recorded (E-8). A MANAGER's «إجازة», on somebody no
// group covers, stops at HR's step instead (Q-RL-2): the day waits with it. What this file adds are the
// officer's own refusals, in the order §4.5 gives them, each with a code of its own so the page
// can word it.
import {
  ErrorCodes,
  HrAttendanceSettingKeys,
  type AttendanceDecisionType,
  type ListStatusOfficerDaysQuery,
  type Paginated,
  type RecordStatusOfficerOutcome,
  type StatusOfficerDayDto,
  type StatusOfficerDecisionOutcome,
  type StatusOfficerLeaveResultDto,
  type StatusOfficerLeaveTypeDto,
  type StatusOfficerMyGroupDto,
  type StatusOfficerOutcomeResultDto,
} from '@ecms/contracts';
import { settingsService } from '../../../../platform/settings';
import { AppError, BusinessRuleError, ConflictError } from '../../../../shared/errors';
import { type AuthContext } from '../../../../shared/types';
import { cairoCalendarDate, dateOnlyIso, toDateOnly } from '../../shared/business-date';
import {
  employeeRepository,
  resolvePlacements,
  type EmployeeDoc,
  type PlacementLookup,
} from '../../employee-management/employees';
import {
  leaveRequestService,
  officerLeaveTypeProblem,
} from '../../leave-management/leave-requests';
import { leaveTypeService } from '../../leave-management/leave-types';
import { AttendanceDayModel } from '../day-records';
import {
  dayProblem,
  decideProblem,
  decisionService,
  landsPendingHr,
  toDecisionDto,
} from '../decisions';
import { servingEmployeeOf } from './people';
import { type Settlers } from './settlers';
import { loadSettlers } from './settlers.load';
import { listingFromOf, unsettledDays, type UnsettledDay } from './unsettled';

/**
 * Which decision each outcome is recorded as. Server-side only: the page names the outcome, never
 * the type. Typed over the decision outcomes, so «إجازة» — recorded as a leave — cannot slip in.
 */
const DECISION_TYPE_OF = {
  present: 'markPresent',
  absent: 'markAbsent',
  rest: 'markRest',
  substitute: 'markSubstitute',
  mission: 'markMission',
  other: 'markOther',
} as const satisfies Record<StatusOfficerDecisionOutcome, AttendanceDecisionType>;

/** A 403 with the officer's own code — `ForbiddenError` takes none. */
const refused = (
  code:
    | 'STATUS_OFFICER_NOT_ELIGIBLE'
    | 'STATUS_OFFICER_NOT_COVERED'
    | 'STATUS_OFFICER_GROUP_NOT_YOURS'
    | 'STATUS_OFFICER_OWN_DAY',
  message: string,
): AppError => new AppError(ErrorCodes[code], 403, message);

const settled = (): ConflictError =>
  new ConflictError('this day already has a status', ErrorCodes.STATUS_OFFICER_DAY_SETTLED);

/**
 * A write that lost a race to another answer for the same day reads as any settled day does. The
 * decision insert keeps no unique key — two decisions saved in the same instant both land, as two
 * managers' do (E-2) — so only «إجازة» raises one: a leave that lost the leave module's
 * insert-then-recheck to another for the same day, or found its request already decided, answers
 * the generic `DUPLICATE` (§4.6), and the page words one answer for all of them.
 */
const settledOnDuplicate = async <T>(write: () => Promise<T>): Promise<T> => {
  try {
    return await write();
  } catch (error) {
    if (error instanceof AppError && error.code === ErrorCodes.DUPLICATE) throw settled();
    throw error;
  }
};

const emptyPage = (query: ListStatusOfficerDaysQuery): Paginated<StatusOfficerDayDto> => ({
  items: [],
  meta: { page: query.page, pageSize: query.pageSize, totalItems: 0, totalPages: 1 },
});

class StatusOfficerService {
  /** The reader's live, active groups, for the page's group filter. None for a reader who does not serve. */
  async myGroups(ctx: AuthContext): Promise<StatusOfficerMyGroupDto[]> {
    const self = await servingEmployeeOf(ctx.userId);
    if (self === null) return [];
    const { groups, settlers } = await loadSettlers();
    const mine = settlers.groupsOf(self);
    return groups.flatMap((group) => {
      const id = String(group._id);
      const members = mine.get(id);
      return members === undefined ? [] : [{ id, name: group.name, memberCount: members.length }];
    });
  }

  /**
   * One page of the unsettled days of the employees the reader answers for (§4.3), never their own.
   * The dates are CLAMPED to the listing range rather than refused; the order is fixed, the newest
   * date first and then the employee code.
   */
  async myDays(
    ctx: AuthContext,
    query: ListStatusOfficerDaysQuery,
  ): Promise<Paginated<StatusOfficerDayDto>> {
    const self = await servingEmployeeOf(ctx.userId);
    if (self === null) return emptyPage(query);
    const { settlers } = await loadSettlers();
    const theirs = this.answeredFor(settlers, self, query.groupId);
    if (theirs.size === 0) return emptyPage(query);

    const now = new Date();
    const today = cairoCalendarDate(now);
    const listingFrom = listingFromOf(today);
    const askedFrom = query.from === undefined ? listingFrom : toDateOnly(query.from);
    const askedTo = query.to === undefined ? today : toDateOnly(query.to);
    const from = askedFrom.getTime() < listingFrom.getTime() ? listingFrom : askedFrom;
    const to = askedTo.getTime() > today.getTime() ? today : askedTo;
    if (from.getTime() > to.getTime()) return emptyPage(query);

    // The search narrows the people BEFORE the range scan, so it only pays for the ones the page can
    // show.
    let ids = [...theirs.keys()];
    if (query.search !== undefined) {
      // The employees list's own match — code, applicant code, normalised name — as the sheet's.
      const matching = new Set(await employeeRepository.idsMatchingSearchSystem(query.search));
      ids = ids.filter((id) => matching.has(id));
    }
    const subjects = await employeeRepository.findByIdsSystem(ids);
    const { days } = await unsettledDays(subjects, { from, to }, { now });

    const start = (query.page - 1) * query.pageSize;
    const page = days.slice(start, start + query.pageSize);
    const [placements, windows] = await Promise.all([
      resolvePlacements([
        ...new Map(page.map((day) => [String(day.employee._id), day.employee])).values(),
      ]),
      this.directWindows(page.map((day) => day.employee)),
    ]);
    return {
      items: page.map((day) =>
        this.toDayDto(day, placements, windows, {
          today,
          leaveNeedsHr: theirs.get(String(day.employee._id)) === 'line',
        }),
      ),
      meta: {
        page: query.page,
        pageSize: query.pageSize,
        totalItems: days.length,
        totalPages: Math.max(1, Math.ceil(days.length / query.pageSize)),
      },
    };
  }

  /**
   * Record an outcome for one unsettled day (§4.5). The checks run in the order a caller meets
   * them; each refusal names its own code, and nothing is written until all six pass — and, for
   * «إجازة», the two of `recordLeave`.
   */
  async record(
    ctx: AuthContext,
    input: RecordStatusOfficerOutcome,
  ): Promise<StatusOfficerOutcomeResultDto> {
    // 1 to 3 — the caller serves, answers for the employee and is not them.
    const { subject, by } = await this.coveredSubject(ctx, input.employeeId);

    // 4 — the day is one the page lists: not in the future, not before the listing range.
    const now = new Date();
    const today = cairoCalendarDate(now);
    const workDate = toDateOnly(input.workDate);
    if (
      workDate.getTime() > today.getTime() ||
      workDate.getTime() < listingFromOf(today).getTime()
    ) {
      throw new BusinessRuleError(
        'this day is outside the period you can settle',
        ErrorCodes.STATUS_OFFICER_DAY_OUT_OF_RANGE,
      );
    }

    // 5 — payroll has not frozen it. The future half of `dayProblem` was refused above.
    const stored = await AttendanceDayModel.findOne({
      employeeId: subject._id,
      workDate,
      isDeleted: false,
    })
      .select({ frozenAt: 1 })
      .lean<{ frozenAt: Date | null }>()
      .exec();
    const frozen = dayProblem({
      workDate,
      today,
      frozen: stored !== null && stored.frozenAt !== null,
    });
    if (frozen !== null) {
      throw new BusinessRuleError(frozen, ErrorCodes.STATUS_OFFICER_DAY_FROZEN);
    }

    // 6 — still unsettled, by the rule the page listed it with: a punch, a leave or a decision
    // that arrived since the page loaded — another officer's outcome included — refuses it here.
    const { days } = await unsettledDays([subject], { from: workDate, to: workDate }, { now });
    if (days.length === 0) throw settled();

    const outcome = input.outcome;
    if (outcome === 'leave') return this.recordLeave(ctx, subject, input, { workDate, today, by });
    const doc = await settledOnDuplicate(() =>
      decisionService.createRecorded(ctx, subject, {
        workDate,
        type: DECISION_TYPE_OF[outcome],
        reason: input.reason,
        ...(input.inAt === undefined ? {} : { inAt: input.inAt }),
        ...(input.outAt === undefined ? {} : { outAt: input.outAt }),
        ...(input.substituteFor === undefined ? {} : { substituteFor: input.substituteFor }),
        source: 'statusOfficer',
      }),
    );
    return { outcome, decision: toDecisionDto(doc) };
  }

  /**
   * The leave types the dialog may offer for one employee on one day (§4.3, E-9). Asked as the
   * write asks — the caller serves, covers the employee and is not them — and none for a day on
   * which «إجازة» is not offered: outside the listing range or the direct window (E-5).
   */
  async leaveTypes(
    ctx: AuthContext,
    employeeId: string,
    date: Date,
  ): Promise<StatusOfficerLeaveTypeDto[]> {
    const { subject } = await this.coveredSubject(ctx, employeeId);
    const today = cairoCalendarDate(new Date());
    const day = toDateOnly(date);
    if (
      day.getTime() < listingFromOf(today).getTime() ||
      !(await this.insideDirectWindow(subject, day, today))
    ) {
      return [];
    }
    const types = await leaveRequestService.typesRecordableFor(subject);
    return types.map((type) => ({
      id: String(type._id),
      code: type.code,
      name: { ar: type.name.ar, en: type.name.en },
    }));
  }

  /**
   * The first three checks of every officer request about one employee (§4.5): the caller serves, the
   * employee is not them, and they are one of the people who answer for the employee's days. With
   * the way they answer, which decides whether a «إجازة» is theirs to finish.
   */
  private async coveredSubject(
    ctx: AuthContext,
    employeeId: string,
  ): Promise<{ subject: EmployeeDoc; by: 'group' | 'line' }> {
    // 1 — the caller serves.
    const self = await servingEmployeeOf(ctx.userId);
    if (self === null) {
      throw refused(
        'STATUS_OFFICER_NOT_ELIGIBLE',
        'your login is not linked to a serving employee, so you cannot set statuses',
      );
    }

    // 2 — nobody settles their own day: the manager's rule, in the manager's words.
    const id = employeeId.toLowerCase();
    const ownDay = decideProblem({ canDecide: true, isSubject: id === self });
    if (ownDay !== null) throw refused('STATUS_OFFICER_OWN_DAY', ownDay);

    // 3 — the caller is one of those who answer for them. An id that names nobody is answered the
    // same, so the refusal does not say whether the employee exists.
    const { by, officers } = (await loadSettlers()).settlers.of(id);
    const subject =
      by !== 'nobody' && officers.includes(self) ? await employeeRepository.findById(id) : null;
    if (subject === null || by === 'nobody') {
      throw refused(
        'STATUS_OFFICER_NOT_COVERED',
        'this employee is not one of the people whose days you settle',
      );
    }
    return { subject, by };
  }

  /**
   * «إجازة» (§4.6): a leave the officer records and approves in one call, through the leave
   * module — or, by a manager on the org chart, records and sends to HR (Q-RL-2). After the six checks every outcome meets come two of the officer's own: the day is
   * inside the direct window (E-5), and the type is one the dialog is offered for this employee
   * (E-9). A refusal of the leave rules themselves — the balance, an overlapping leave, the yearly
   * maximum — is the leave module's 422, whose details name each rule broken.
   */
  private async recordLeave(
    ctx: AuthContext,
    subject: EmployeeDoc,
    input: RecordStatusOfficerOutcome,
    { workDate, today, by }: { workDate: Date; today: Date; by: 'group' | 'line' },
  ): Promise<StatusOfficerLeaveResultDto> {
    // 7 — only where an answer takes effect at once. An older day is HR's or the employee's to
    // file on the leave form.
    if (!(await this.insideDirectWindow(subject, workDate, today))) {
      throw new BusinessRuleError(
        'leave cannot be recorded for this day: it is further back than you may decide alone',
        ErrorCodes.STATUS_OFFICER_LEAVE_OUTSIDE_WINDOW,
      );
    }

    // 8 — a type the leave-types read offers this employee, by the function that read lists them
    // with, so the write never refuses what the dialog offered.
    const typeId = input.leaveTypeId?.toLowerCase();
    const offered = await leaveRequestService.typesRecordableFor(subject);
    if (typeId === undefined || !offered.some((type) => String(type._id) === typeId)) {
      throw await this.leaveTypeNotOffered(subject, typeId);
    }

    const doc = await settledOnDuplicate(() =>
      leaveRequestService.recordOnBehalf(ctx, {
        employeeId: String(subject._id),
        typeId,
        date: workDate,
        reason: input.reason,
        recordedBy: by === 'line' ? 'manager' : 'statusOfficer',
      }),
    );
    return {
      outcome: 'leave',
      leaveRequestId: String(doc._id),
      awaitsHr: doc.status === 'pendingHr',
    };
  }

  /**
   * The refusal of a leave type the officer is not offered. Its details name the reason
   * `officerLeaveTypeProblem` finds, when the id names a type; one that names none has nothing to
   * name. The reason tells nothing the leave-types list does not: a type missing from it for this
   * employee is missing for one of these reasons.
   */
  private async leaveTypeNotOffered(
    subject: EmployeeDoc,
    typeId: string | undefined,
  ): Promise<BusinessRuleError> {
    const type = (await leaveTypeService.list()).find(
      (candidate) => String(candidate._id) === typeId,
    );
    const problem =
      type === undefined ? null : officerLeaveTypeProblem(type, subject.personal.gender);
    return new BusinessRuleError(
      'this leave type cannot be recorded here',
      ErrorCodes.STATUS_OFFICER_LEAVE_TYPE_NOT_OFFERED,
      problem === null ? undefined : [{ code: problem, message: problem }],
    );
  }

  /**
   * Whether an outcome for this day takes effect at once (E-5): not after today, and no older
   * than the direct window of the employee's branch.
   */
  private async insideDirectWindow(
    employee: EmployeeDoc,
    workDate: Date,
    today: Date,
  ): Promise<boolean> {
    if (workDate.getTime() > today.getTime()) return false;
    const approvalAfterDays = (await this.directWindows([employee])).get(
      String(employee.employment.branchId),
    );
    return (
      approvalAfterDays !== undefined && !landsPendingHr({ workDate, today, approvalAfterDays })
    );
  }

  /**
   * The employees this officer answers for, each with the way, narrowed to the groups asked for. An
   * id that is not one of their groups is refused rather than ignored: a page filtered by somebody
   * else's group must not look like a group with nothing waiting.
   */
  private answeredFor(
    settlers: Settlers,
    officerId: string,
    groupIds: readonly string[] | undefined,
  ): Map<string, 'group' | 'line'> {
    const theirs = settlers.settledBy(officerId);
    if (groupIds === undefined)
      return new Map(theirs.map(({ employeeId, by }) => [employeeId, by]));
    const asked = new Set(groupIds.map((id) => id.toLowerCase()));
    const mine = settlers.groupsOf(officerId);
    if ([...asked].some((id) => !mine.has(id))) {
      throw refused('STATUS_OFFICER_GROUP_NOT_YOURS', 'this group is not one of yours');
    }
    return new Map(
      theirs
        .filter((entry) => entry.groupIds.some((id) => asked.has(id)))
        .map(({ employeeId, by }) => [employeeId, by]),
    );
  }

  /** The direct window of each branch these employees are in — one settings read per branch. */
  private async directWindows(employees: readonly EmployeeDoc[]): Promise<Map<string, number>> {
    const branchIds = [
      ...new Set(employees.map((employee) => String(employee.employment.branchId))),
    ];
    const windows = new Map<string, number>();
    for (const branchId of branchIds) {
      windows.set(
        branchId,
        await settingsService.resolve<number>(HrAttendanceSettingKeys.DecisionApprovalAfterDays, {
          userId: null,
          branchId,
        }),
      );
    }
    return windows;
  }

  /**
   * One row of the page: who, where they sit and what was expected of them — never a punch, a
   * balance or anything else from the employee file (§6).
   */
  private toDayDto(
    day: UnsettledDay,
    placements: PlacementLookup,
    windows: ReadonlyMap<string, number>,
    { today, leaveNeedsHr }: { today: Date; leaveNeedsHr: boolean },
  ): StatusOfficerDayDto {
    const placement = placements.for(day.employee);
    const approvalAfterDays = windows.get(String(day.employee.employment.branchId));
    return {
      employeeId: String(day.employee._id),
      employeeCode: day.employee.code,
      employeeName: day.employee.personal.fullNameAr,
      employeeBranch: placement.branch?.name ?? null,
      employeeDepartment: placement.department?.name ?? null,
      employeeSection: placement.section?.name ?? null,
      employeeJobTitle: placement.jobTitle?.name ?? null,
      date: dateOnlyIso(day.workDate),
      status: day.status,
      expectedStartAt: day.expectation === null ? null : day.expectation.start.toISOString(),
      expectedEndAt: day.expectation === null ? null : day.expectation.end.toISOString(),
      landsPendingHr:
        approvalAfterDays !== undefined &&
        landsPendingHr({ workDate: day.workDate, today, approvalAfterDays }),
      leaveNeedsHr,
    };
  }
}

export const statusOfficerService = new StatusOfficerService();
