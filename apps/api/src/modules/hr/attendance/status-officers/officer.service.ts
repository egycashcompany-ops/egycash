// «تحديد موقف الموظفين» — the officer's reads and the officer's write (design §4.3, §4.5).
//
// THE KEY OPENS THE API; THE GROUPS DECIDE WHAT IS ON IT. Every request asks again whether the
// caller serves (§0 — the employee's status, not only the login's) and which employees their live,
// active groups cover, and never reads the key's scope. A grant left behind — an officer suspended
// since the last sync, with the login kept — therefore reads an empty page and is refused every
// write.
//
// The write is a decision like any other (`decisionService.createRecorded`, `source:
// 'statusOfficer'`): it lands `pendingHr` on a day older than the direct window, is audited as a
// decision, and HR revokes it from its decisions list. What this file adds are the officer's own
// refusals, in the order §4.5 gives them, each with a code of its own so the page can word it.
import {
  ErrorCodes,
  HrAttendanceSettingKeys,
  type AttendanceDecisionType,
  type ListStatusOfficerDaysQuery,
  type Paginated,
  type RecordStatusOfficerOutcome,
  type StatusOfficerDayDto,
  type StatusOfficerDecisionOutcome,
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
import { AttendanceDayModel } from '../day-records';
import {
  dayProblem,
  decideProblem,
  decisionService,
  landsPendingHr,
  toDecisionDto,
} from '../decisions';
import { type StatusOfficerGroupDoc } from './group.model';
import { statusOfficerGroupRepository } from './group.repository';
import { countMembers, groupsCovering, loadUnitCatalog, membersOfAll } from './members';
import { servingEmployeeOf } from './people';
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
 * managers' do (E-2) — so nothing here raises one today; the leave outcome (§4.6) will, with the
 * leave module's generic `DUPLICATE`, and the page words one answer for both.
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

/** The officer's own file — the employee their login acts for, which they never settle. */
const isOwnFile = (employee: EmployeeDoc, selfEmployeeId: string): boolean =>
  String(employee._id).toLowerCase() === selfEmployeeId;

class StatusOfficerService {
  /** The reader's live, active groups, for the page's group filter. None for a reader who does not serve. */
  async myGroups(ctx: AuthContext): Promise<StatusOfficerMyGroupDto[]> {
    const self = await servingEmployeeOf(ctx.userId);
    if (self === null) return [];
    const groups = await statusOfficerGroupRepository.activeForOfficer(self);
    if (groups.length === 0) return [];
    const units = await loadUnitCatalog();
    const out: StatusOfficerMyGroupDto[] = [];
    for (const group of groups) {
      out.push({
        id: String(group._id),
        name: group.name,
        memberCount: await countMembers(group, units),
      });
    }
    return out;
  }

  /**
   * One page of the unsettled days of the members the reader's groups cover (§4.3), never the
   * reader's own. The dates are CLAMPED to the listing range rather than refused; the order is
   * fixed, the newest date first and then the employee code.
   */
  async myDays(
    ctx: AuthContext,
    query: ListStatusOfficerDaysQuery,
  ): Promise<Paginated<StatusOfficerDayDto>> {
    const self = await servingEmployeeOf(ctx.userId);
    if (self === null) return emptyPage(query);
    const groups = await this.groupsNamed(self, query.groupId);
    if (groups.length === 0) return emptyPage(query);

    const now = new Date();
    const today = cairoCalendarDate(now);
    const listingFrom = listingFromOf(today);
    const askedFrom = query.from === undefined ? listingFrom : toDateOnly(query.from);
    const askedTo = query.to === undefined ? today : toDateOnly(query.to);
    const from = askedFrom.getTime() < listingFrom.getTime() ? listingFrom : askedFrom;
    const to = askedTo.getTime() > today.getTime() ? today : askedTo;
    if (from.getTime() > to.getTime()) return emptyPage(query);

    // The search and the reader's own file narrow the members BEFORE the range scan, so it only
    // pays for the people the page can show.
    const { members } = await membersOfAll(groups, await loadUnitCatalog());
    let subjects = members.filter((member) => !isOwnFile(member, self));
    if (query.search !== undefined) {
      // The employees list's own match — code, applicant code, normalised name — as the sheet's.
      const matching = new Set(await employeeRepository.idsMatchingSearchSystem(query.search));
      subjects = subjects.filter((member) => matching.has(String(member._id)));
    }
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
      items: page.map((day) => this.toDayDto(day, placements, windows, today)),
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
   * them; each refusal names its own code, and nothing is written until all six pass.
   */
  async record(
    ctx: AuthContext,
    input: RecordStatusOfficerOutcome,
  ): Promise<StatusOfficerOutcomeResultDto> {
    // 1 — the caller serves.
    const self = await servingEmployeeOf(ctx.userId);
    if (self === null) {
      throw refused(
        'STATUS_OFFICER_NOT_ELIGIBLE',
        'your login is not linked to a serving employee, so you cannot set statuses',
      );
    }

    // 2 — one of the caller's groups covers the employee. An id that names nobody is answered
    // the same, so the refusal does not say whether the employee exists.
    const groups = await statusOfficerGroupRepository.activeForOfficer(self);
    const covering =
      groups.length === 0
        ? []
        : await groupsCovering(input.employeeId, groups, await loadUnitCatalog());
    const subject =
      covering.length === 0 ? null : await employeeRepository.findById(input.employeeId);
    if (subject === null) {
      throw refused('STATUS_OFFICER_NOT_COVERED', 'this employee is not in your groups');
    }

    // 3 — nobody settles their own day: the manager's rule, in the manager's words.
    const ownDay = decideProblem({ canDecide: true, isSubject: isOwnFile(subject, self) });
    if (ownDay !== null) throw refused('STATUS_OFFICER_OWN_DAY', ownDay);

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
   * The reader's live, active groups (by the employee their login acts for), narrowed to the ids
   * asked for. An id that is not one of
   * theirs is refused rather than ignored: a page filtered by somebody else's group must not look
   * like a group with nothing waiting.
   */
  private async groupsNamed(
    employeeId: string,
    groupIds: readonly string[] | undefined,
  ): Promise<StatusOfficerGroupDoc[]> {
    const groups = await statusOfficerGroupRepository.activeForOfficer(employeeId);
    if (groupIds === undefined) return groups;
    const asked = new Set(groupIds.map((id) => id.toLowerCase()));
    const mine = new Set(groups.map((group) => String(group._id)));
    if ([...asked].some((id) => !mine.has(id))) {
      throw refused('STATUS_OFFICER_GROUP_NOT_YOURS', 'this group is not one of yours');
    }
    return groups.filter((group) => asked.has(String(group._id)));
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
    today: Date,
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
    };
  }
}

export const statusOfficerService = new StatusOfficerService();
