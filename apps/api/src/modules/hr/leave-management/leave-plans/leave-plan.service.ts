// «مقترح الإجازات السنوية» (leave design §19): the days of the running leave year an employee proposes
// to take, and what whoever decides their leave reads of it.
//
// A PROPOSAL AND NO MORE. Nothing here reserves a day, files a request or tells anybody: the balance
// is read, never written. A day that passed, that a leave was filed on since, or that became a holiday
// is left out when the proposal is read, so what is left after it never counts a day twice.
import {
  ANNUAL_LEAVE_CODE,
  ErrorCodes,
  ymdOf,
  ymdToUtcDate,
  type LeavePlanDto,
  type SaveLeavePlan,
  type TeamLeavePlansDto,
} from '@ecms/contracts';
import { BusinessRuleError } from '../../../../shared/errors';
import { type AuthContext } from '../../../../shared/types';
import { auditService } from '../../../../platform/audit';
import { employeeRepository, resolvePlacements } from '../../employee-management/employees';
import { workCalendarService } from '../../work-calendar';
import {
  cairoToday,
  dateOnlyIso,
  leaveYearEnd,
  leaveYearOf,
  leaveYearStart,
} from '../../shared/business-date';
import { leaveBalanceService } from '../leave-balances';
import {
  leaveRequestRepository,
  leaveRequestService,
  loadLeaveDeciders,
  type LeaveSpanTaken,
} from '../leave-requests';
import { leaveTypeRepository } from '../leave-types';
import { filedDays, isOpenDay, type PlanCalendar } from './leave-plan.days';
import { leavePlanRepository } from './leave-plan.repository';

/** What the team page prints of a person, and nothing more. */
const PERSON_FIELDS =
  'code personal.fullNameAr operatingBranchId employment.branchId employment.jobTitleId';

interface PersonPlan extends Pick<LeavePlanDto, 'available' | 'dates' | 'taken'> {
  proposedAt: string | null;
}

interface Reading {
  year: number;
  calendar: PlanCalendar;
  of: (employeeId: string) => PersonPlan;
}

const planRef = (employeeId: string) => ({
  moduleId: 'hr',
  entityType: 'leavePlan',
  entityId: employeeId,
});

class LeavePlanService {
  /** The running leave year for these people: one read of each thing, however many they are. */
  private async read(employeeIds: readonly string[]): Promise<Reading> {
    const today = cairoToday();
    const year = leaveYearOf(today);
    const [from, to] = [leaveYearStart(year), leaveYearEnd(year)];
    const [work, annual, spans, plans] = await Promise.all([
      workCalendarService.calendar(from, to),
      leaveTypeRepository.findByCode(ANNUAL_LEAVE_CODE),
      leaveRequestRepository.spansTaking(employeeIds, from, to),
      leavePlanRepository.findFor(employeeIds, year),
    ]);
    const available =
      annual === null
        ? new Map<string, number>()
        : await leaveBalanceService.availableForEach(employeeIds, String(annual._id), year);

    const spansOf = new Map<string, LeaveSpanTaken[]>();
    for (const span of spans) {
      const id = String(span.employeeId);
      spansOf.set(id, [...(spansOf.get(id) ?? []), span]);
    }
    const planOf = new Map(plans.map((plan) => [String(plan.employeeId), plan]));
    const calendar: PlanCalendar = {
      from: dateOnlyIso(from),
      to: dateOnlyIso(to),
      today: dateOnlyIso(today),
      weekendDays: work.weekendDays,
      holidays: new Set(work.holidays.map((holiday) => holiday.date)),
    };
    return {
      year,
      calendar,
      of: (employeeId) => {
        const plan = planOf.get(employeeId);
        const taken = filedDays(calendar, spansOf.get(employeeId) ?? []);
        const filed = new Set(taken);
        return {
          available: available.get(employeeId) ?? 0,
          dates: (plan?.dates ?? []).map(ymdOf).filter((day) => isOpenDay(calendar, filed, day)),
          taken,
          proposedAt: plan?.updatedAt.toISOString() ?? null,
        };
      },
    };
  }

  /** The caller's own proposal, with what their calendar needs to be drawn. */
  async mine(ctx: AuthContext): Promise<LeavePlanDto> {
    const employee = await leaveRequestService.ownEmployee(ctx);
    const { calendar, of } = await this.read([String(employee._id)]);
    const { available, dates, taken } = of(String(employee._id));
    return { from: calendar.from, to: calendar.to, available, dates, taken };
  }

  async saveMine(ctx: AuthContext, input: SaveLeavePlan): Promise<LeavePlanDto> {
    const employeeId = String((await leaveRequestService.ownEmployee(ctx))._id);
    const { year, calendar, of } = await this.read([employeeId]);
    const before = of(employeeId);
    const dates = [...new Set(input.dates)].sort();

    const filed = new Set(before.taken);
    const closed = dates.filter((day) => !isOpenDay(calendar, filed, day));
    if (closed.length > 0) {
      throw new BusinessRuleError(
        'some of these days can no longer be proposed',
        ErrorCodes.LEAVE_PLAN_DAY_CLOSED,
        closed.map((day) => ({ field: 'body.dates', code: 'CLOSED', message: day })),
      );
    }
    // Withdrawing is always open, whatever the balance has become.
    if (dates.length > 0 && dates.length > before.available) {
      throw new BusinessRuleError(
        'the proposal is more than what is left of the annual balance',
        ErrorCodes.LEAVE_PLAN_OVER_BALANCE,
      );
    }

    if (dates.length === 0) await leavePlanRepository.remove(employeeId, year);
    else await leavePlanRepository.save(employeeId, year, dates.map(ymdToUtcDate));
    if (dates.join() !== before.dates.join()) {
      await auditService.record({
        entityRef: planRef(employeeId),
        action: 'update',
        changes: [{ field: 'dates', old: before.dates, new: dates }],
      });
    }
    return {
      from: calendar.from,
      to: calendar.to,
      available: before.available,
      dates,
      taken: before.taken,
    };
  }

  /** Whoever leaves takes their proposal with them: hired again, they start without one. */
  async onEmployeeExited(employeeId: string): Promise<void> {
    await leavePlanRepository.removeAll(employeeId);
  }

  /**
   * The people whose leave the caller decides now, each with what they propose: the answer every leave
   * question about «the manager» gets (`loadLeaveDeciders`), so whoever a group covers is on its
   * officers' page and off their manager's.
   */
  async team(ctx: AuthContext): Promise<TeamLeavePlansDto> {
    const deciders = await loadLeaveDeciders();
    const employees = await employeeRepository.findLabelsByIdsSystem(
      await deciders.decidedBy(ctx.userId),
      PERSON_FIELDS,
    );
    const [placements, { calendar, of }] = await Promise.all([
      resolvePlacements(employees),
      this.read(employees.map((employee) => String(employee._id))),
    ]);
    return {
      from: calendar.from,
      to: calendar.to,
      people: employees
        .map((employee) => {
          const { jobTitle, operatingBranch } = placements.for(employee);
          return {
            employeeId: String(employee._id),
            employeeCode: employee.code,
            employeeName: employee.personal.fullNameAr,
            jobTitle: jobTitle?.name ?? null,
            branch: operatingBranch?.name ?? null,
            ...of(String(employee._id)),
          };
        })
        .sort((a, b) => a.employeeName.localeCompare(b.employeeName, 'ar')),
    };
  }
}

export const leavePlanService = new LeavePlanService();
