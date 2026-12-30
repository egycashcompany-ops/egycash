// The HR manager's home page (docs/12-planning/hr-dashboard.md). It owns no data and no rule of its
// own: each figure is counted through the read that serves the list it opens, under that list's grant.
import { type Types } from 'mongoose';
import {
  EMPLOYEE_ATTENTION_FILTERS,
  EMPLOYEE_EXIT_TYPES,
  EMPLOYEE_SERVICE_BANDS,
  HR_DASHBOARD_MOVES,
  HR_DASHBOARD_MOVE_TYPES,
  addDaysYmd,
  cairoDayStart,
  cairoYmd,
  ymdOf,
  ymdToUtcDate,
  type EmployeeAttentionFilter,
  type HrDashboardMoveDto,
  type HrDashboardMoveType,
  type HrDashboardPeopleDto,
  type HrDashboardQuery,
  type HrDashboardRecruitmentDto,
  type HrDashboardTodayDto,
  type HrDashboardTurnoverDto,
  type HrDashboardUnknownFingerprintsDto,
  type HrDashboardWaitingDto,
  type HrDashboardWaitingKey,
  type LocalizedString,
} from '@ecms/contracts';
import { branchRepository, departmentRepository } from '../../../platform/organization';
import {
  hasPermission,
  scopeSelector,
  type AuthContext,
  type ScopeSelector,
} from '../../../shared/types';
import { dayRecordService, registeredToCheckIn } from '../attendance/day-records';
import { attendanceQuarantineService } from '../attendance/quarantine';
import { regularizationCallerFlags, regularizationService } from '../attendance/regularizations';
import {
  employeeActionRepository,
  type EmployeeActionDoc,
} from '../employee-management/employee-actions';
import { employeeRepository, resolvePlacements } from '../employee-management/employees';
import { employeeLoanRepository } from '../employee-loans';
import { leaveCallerFlags, leaveRequestService } from '../leave-management/leave-requests';
import { applicantService } from '../recruitment/applicants';
import { stageCountsService } from '../recruitment/counters';
import { jobOfferService } from '../recruitment/job-offers';
import { jobRequisitionRepository } from '../recruitment/job-requisitions';
import {
  correctedLeavings,
  lastMonths,
  lastMonthsPeriod,
  LEAVING_TYPES,
  monthLines,
  monthToDate,
  splitDay,
} from './dashboard-rules';

/** The company's own people: somebody else's staff working here are on no headcount. */
const OWN_PEOPLE = ['recruitment', 'direct'] as const;

const iso = (at: Date | null): string | null => (at === null ? null : at.toISOString());

const namesOf = (
  units: readonly { _id: Types.ObjectId; name: LocalizedString }[],
): Map<string, LocalizedString> =>
  new Map(units.map((unit) => [String(unit._id), { ar: unit.name.ar, en: unit.name.en }]));

const branchNames = async (ids: Iterable<string>): Promise<Map<string, LocalizedString>> =>
  namesOf(await branchRepository.findByIdsSystem([...new Set(ids)]));

const counted = (rows: readonly { id: string | null; count: number }[]): Map<string, number> =>
  new Map(rows.flatMap((row) => (row.id === null ? [] : [[row.id, row.count] as const])));

const sum = (counts: Map<string, number>): number =>
  [...counts.values()].reduce((total, count) => total + count, 0);

/** Where a transfer took somebody: from branch to branch, or else between departments. */
const placeChange = (
  action: EmployeeActionDoc,
): { unit: 'branch' | 'department'; from: string | null; to: string | null } | null => {
  for (const [field, unit] of [
    ['branchId', 'branch'],
    ['departmentId', 'department'],
  ] as const) {
    const change = action.changes.find((one) => one.field === field);
    if (change !== undefined) {
      const id = (value: unknown): string | null => (value == null ? null : String(value));
      return { unit, from: id(change.from), to: id(change.to) };
    }
  }
  return null;
};

class HrDashboardService {
  /** «الفروع اليوم», and the two attendance figures at the top: today's sheet, counted. */
  async today(query: HrDashboardQuery, scope: ScopeSelector): Promise<HrDashboardTodayDto> {
    const now = new Date();
    const date = cairoYmd(now);
    const [sheet, registered] = await Promise.all([
      dayRecordService.resolveSheetDay(
        { date: ymdToUtcDate(date), departmentId: query.departmentId },
        scope,
      ),
      registeredToCheckIn(),
    ]);
    const { total, byBranch } = splitDay(sheet.rows, registered);
    const names = await branchNames(byBranch.keys());
    return {
      date,
      asOf: now.toISOString(),
      stillExpected: sheet.rows.some((row) => row.status === 'pending'),
      measured: sheet.dayStart !== null,
      total,
      branches: [...byBranch].map(([branchId, day]) => ({
        branchId,
        name: names.get(branchId) ?? null,
        ...day,
      })),
    };
  }

  /** The headcount, this month's hires and leavers by branch, and «يحتاج متابعة». */
  async people(query: HrDashboardQuery, scope: ScopeSelector): Promise<HrDashboardPeopleDto> {
    const today = cairoYmd(new Date());
    const month = monthToDate(today);
    const everybody = { origin: OWN_PEOPLE, departmentId: query.departmentId };
    const employed = { ...everybody, employed: true };
    const byBranch = async (
      filter: Parameters<typeof employeeRepository.countMatchingBy>[1],
    ): Promise<Map<string, number>> =>
      counted(await employeeRepository.countMatchingBy('branchId', filter, scope));

    const [employees, hired, left, attention] = await Promise.all([
      byBranch(employed),
      byBranch({ ...everybody, joinedFrom: month.from, joinedTo: month.to }),
      byBranch({ ...everybody, leftFrom: month.from, leftTo: month.to }),
      Promise.all(
        EMPLOYEE_ATTENTION_FILTERS.map(
          async (state): Promise<[EmployeeAttentionFilter, number]> => [
            state,
            await employeeRepository.countMatching(
              { ...employed, attention: { states: [state], today } },
              scope,
            ),
          ],
        ),
      ),
    ]);
    const branchIds = [...new Set([...employees.keys(), ...hired.keys(), ...left.keys()])];
    const names = await branchNames(branchIds);
    return {
      month,
      employees: sum(employees),
      hired: sum(hired),
      left: sum(left),
      branches: branchIds.map((branchId) => ({
        branchId,
        name: names.get(branchId) ?? null,
        employees: employees.get(branchId) ?? 0,
        hired: hired.get(branchId) ?? 0,
        left: left.get(branchId) ?? 0,
      })),
      attention: Object.fromEntries(attention) as Record<EmployeeAttentionFilter, number>,
    };
  }

  /** Twelve months of who came and who left: by month, by reason, by length of service, by department. */
  async turnover(query: HrDashboardQuery, scope: ScopeSelector): Promise<HrDashboardTurnoverDto> {
    const today = cairoYmd(new Date());
    const period = lastMonthsPeriod(today);
    const everybody = { origin: OWN_PEOPLE, departmentId: query.departmentId };
    const leftInPeriod = { ...everybody, leftFrom: period.from, leftTo: period.to };
    const [movement, hired, employeesBy, leftBy] = await Promise.all([
      employeeRepository.movementCounts(everybody, period.from, period.to, scope),
      employeeRepository.countMatching(
        { ...everybody, joinedFrom: period.from, joinedTo: period.to },
        scope,
      ),
      employeeRepository.countMatchingBy('departmentId', { ...everybody, employed: true }, scope),
      employeeRepository.countMatchingBy('departmentId', leftInPeriod, scope),
    ]);
    const employees = counted(employeesBy);
    const left = counted(leftBy);
    return {
      period,
      months: monthLines(lastMonths(today), movement.hiredByMonth, movement.leftByMonth),
      hired,
      left: sum(left),
      employees: sum(employees),
      reasons: EMPLOYEE_EXIT_TYPES.flatMap((type) => {
        const people = movement.leftByReason.find((line) => line.id === type)?.people ?? 0;
        return people === 0 ? [] : [{ type, people }];
      }),
      service: EMPLOYEE_SERVICE_BANDS.map((band) => ({
        band,
        people: movement.leftByService.find((line) => line.id === band)?.people ?? 0,
      })),
      departments: [...new Set([...employees.keys(), ...left.keys()])].map((departmentId) => ({
        departmentId,
        employees: employees.get(departmentId) ?? 0,
        left: left.get(departmentId) ?? 0,
      })),
    };
  }

  /**
   * «في انتظار قرار». The two request queues are the reader's own — a manager's team as well as what
   * their grant reaches — so one with no grant still sees the row while somebody waits on them.
   */
  async waiting(ctx: AuthContext): Promise<HrDashboardWaitingDto> {
    const queue = async (
      key: HrDashboardWaitingKey,
      permission: string,
      read: Promise<{ createdAt: Date }[]>,
    ): Promise<HrDashboardWaitingDto['rows']> => {
      const waiting = await read;
      if (waiting.length === 0 && !hasPermission(ctx, permission)) return [];
      return [{ key, count: waiting.length, oldestAt: iso(waiting[0]?.createdAt ?? null) }];
    };
    const list = async (
      key: HrDashboardWaitingKey,
      permission: string,
      read: (scope: ScopeSelector) => Promise<{ count: number; oldestAt: Date | null }>,
    ): Promise<HrDashboardWaitingDto['rows']> => {
      if (!hasPermission(ctx, permission)) return [];
      const { count, oldestAt } = await read(scopeSelector(ctx, permission));
      return [{ key, count, oldestAt: iso(oldestAt) }];
    };
    const rows = await Promise.all([
      queue(
        'leaveRequests',
        'leave.approve',
        leaveRequestService.pendingApprovals(ctx, leaveCallerFlags(ctx)),
      ),
      list('jobOffers', 'jobOffer.view', (scope) => jobOfferService.waiting(scope)),
      queue(
        'regularizations',
        'attendance.decideRegularization',
        regularizationService.pendingDecisions(
          ctx,
          regularizationCallerFlags(ctx),
          scopeSelector(ctx, 'attendance.decideRegularization'),
        ),
      ),
      list('employeeLoans', 'employeeLoan.view', (scope) =>
        employeeLoanRepository.countWaiting({ status: 'pendingApproval' }, scope, 'submittedAt'),
      ),
      list('jobRequisitions', 'jobRequisition.view', (scope) =>
        jobRequisitionRepository.countWaiting(
          { status: { $in: ['pendingManager', 'pendingHr'] } },
          scope,
        ),
      ),
    ]);
    return { rows: rows.flat() };
  }

  /** Who waits at each hiring stage the reader may open, and for how long. */
  async recruitment(ctx: AuthContext): Promise<HrDashboardRecruitmentDto> {
    const month = monthToDate(cairoYmd(new Date()));
    const [{ stages }, oldest, newApplicants] = await Promise.all([
      stageCountsService.list(ctx, {}),
      stageCountsService.oldestWaiting(ctx),
      hasPermission(ctx, 'applicant.view')
        ? applicantService.countSince(
            cairoDayStart(month.from),
            scopeSelector(ctx, 'applicant.view'),
          )
        : null,
    ]);
    return {
      month,
      newApplicants,
      stages: stages.map(({ key, kind, refId, name, route, count }) => ({
        key,
        kind,
        refId,
        name,
        route,
        count,
        oldestAt: iso(oldest.get(key) ?? null),
      })),
    };
  }

  /** «آخر الحركات»: the latest to take effect, whoever they are about. */
  async moves(query: HrDashboardQuery, scope: ScopeSelector): Promise<HrDashboardMoveDto[]> {
    const employeeIds = await employeeRepository.idsMatching(
      { origin: OWN_PEOPLE, departmentId: query.departmentId },
      scope,
    );
    // An action saved without a date takes effect at that instant, not at the day's midnight.
    const before = ymdToUtcDate(addDaysYmd(cairoYmd(new Date()), 1));
    // A corrected leaving takes its place by its own day, not by the day it was first recorded with.
    const corrected = correctedLeavings(
      await employeeActionRepository.ofCorrectedExits(employeeIds, [
        ...LEAVING_TYPES,
        'rehire',
        'exitCorrection',
      ]),
    );
    const others = await employeeActionRepository.latestApplied({
      employeeIds,
      types: HR_DASHBOARD_MOVE_TYPES,
      before,
      limit: HR_DASHBOARD_MOVES,
      except: { employeeIds: corrected.map((one) => one.employeeId), types: LEAVING_TYPES },
    });
    const actions = [...others, ...corrected.filter((one) => one.effectiveDate < before)]
      .sort((a, b) => b.effectiveDate.getTime() - a.effectiveDate.getTime())
      .slice(0, HR_DASHBOARD_MOVES);
    const places = actions.map(placeChange);
    const idsOf = (unit: 'branch' | 'department'): string[] =>
      places.flatMap((place) =>
        place?.unit === unit ? [place.from, place.to].filter((id) => id !== null) : [],
      );
    const people = await employeeRepository.findByIdsSystem(
      actions.map((action) => String(action.employeeId)),
    );
    const [placements, branches, departments] = await Promise.all([
      resolvePlacements(people),
      branchNames(idsOf('branch')),
      departmentRepository.findByIdsSystem([...new Set(idsOf('department'))]).then(namesOf),
    ]);
    return actions.flatMap((action, index) => {
      const employee = people.find((one) => String(one._id) === String(action.employeeId));
      if (employee === undefined) return [];
      const placement = placements.for(employee);
      const place = action.type === 'transfer' ? (places[index] ?? null) : null;
      const units = place?.unit === 'department' ? departments : branches;
      return [
        {
          id: String(action._id),
          type: action.type as HrDashboardMoveType,
          employeeId: String(employee._id),
          code: employee.code,
          fullNameAr: employee.personal.fullNameAr,
          date: ymdOf(action.effectiveDate),
          jobTitle: placement.jobTitle?.name ?? null,
          branch: placement.branch?.name ?? null,
          moved:
            place === null
              ? null
              : {
                  from: place.from === null ? null : (units.get(place.from) ?? null),
                  to: place.to === null ? null : (units.get(place.to) ?? null),
                },
        },
      ];
    });
  }

  async unknownFingerprints(): Promise<HrDashboardUnknownFingerprintsDto> {
    return { count: await attendanceQuarantineService.countUnmatched() };
  }
}

export const hrDashboardService = new HrDashboardService();
