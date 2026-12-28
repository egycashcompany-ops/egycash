// The HR home page's rules, as plain functions: where a figure leads, and how the answers are put
// together for the panels.
//
// EVERY FIGURE OPENS THE LIST IT COUNTS, narrowed the way it was counted. Never a bare address: a
// list opens on the view its reader left behind (`useRememberedFilters`), which would show another
// number than the one pressed.
import {
  addDaysYmd,
  cairoYmd,
  daysBetweenYmd,
  joinNameList,
  type AttendanceRegistration,
  type EmployeeAttentionFilter,
  type HrDashboardDayDto,
  type HrDashboardPeopleDto,
  type HrDashboardPeriodDto,
  type HrDashboardStageDto,
  type HrDashboardTodayDto,
  type HrDashboardTurnoverDto,
  type HrDashboardWaitingKey,
  type HrDashboardWaitingRowDto,
  type LocalizedString,
  type OrgUnitOptionDto,
} from '@ecms/contracts';
import { type SheetPick } from '../../attendance/sheet-buckets';
import {
  NO_MOVEMENT,
  movementParams,
  type MovementFilters,
} from '../../employee-management/employees/lib/follow-up-filters';
import {
  groupKeyOf,
  type UnitGroup,
} from '../../employee-management/employees/lib/placement-filters';

/** Red once a decision has waited longer than this. */
export const WAITING_LATE_DAYS = 7;
/** A hiring stage is slow once somebody has waited in it longer than this. */
export const STAGE_SLOW_DAYS = 14;
export const TOP_DEPARTMENTS = 6;

const href = (path: string, params: Record<string, string | null | undefined>): string => {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== null && value !== undefined && value !== '') query.set(key, value);
  }
  return `${path}?${query.toString()}`;
};

/** What a figure is of: a branch, a department, or everybody. */
export interface FigureOf {
  branchId?: string | undefined;
  department?: Pick<UnitGroup, 'key' | 'ids'> | null | undefined;
}

/** The company's own people, as the headcount is: somebody else's staff working here are not on it. */
const OWN_PEOPLE = 'recruitment,direct';

export const employeesLink = (
  { branchId, department }: FigureOf,
  only: { attention?: EmployeeAttentionFilter; movement?: Partial<MovementFilters> } = {},
): string =>
  href('/employees', {
    // Somebody hired who has left since, or who left and came back, is on neither view by itself.
    view: only.movement === undefined ? null : 'all',
    origin: OWN_PEOPLE,
    branch: branchId,
    dept: department == null ? null : joinNameList([department.key]),
    attention: only.attention,
    ...(only.movement === undefined ? {} : movementParams({ ...NO_MOVEMENT, ...only.movement })),
  });

export const sheetLink = (
  { branchId, department }: FigureOf,
  show: SheetPick,
  registered?: AttendanceRegistration,
): string =>
  href('/attendance/daily', {
    show,
    registered,
    branch: branchId,
    department: department?.ids.join(','),
  });

export const WAITING_LINK: Record<HrDashboardWaitingKey, string> = {
  leaveRequests: '/leave/approvals',
  jobOffers: '/job-offers?status=waiting',
  regularizations: '/attendance/regularizations?tab=queue',
  employeeLoans: '/payroll/employee-loans?tab=queue',
  jobRequisitions: '/job-requisitions?status=pendingManager,pendingHr',
};

/** The stage's own queue, at the people waiting in it. */
export const stageLink = ({ kind, route }: Pick<HrDashboardStageDto, 'kind' | 'route'>): string => {
  if (kind === 'applicants') return `${route}?status=new`;
  // Ready to hire is a list of nobody else, so it has no such filter: the empty one says «everybody».
  return kind === 'employeesReady' ? `${route}?branch=` : `${route}?status=waiting`;
};

export const applicantsLink = ({ from }: HrDashboardPeriodDto): string =>
  href('/applicants', { cf: from });

/** The days of one month the figures cover: this one ends today. */
export const monthDays = (month: string, { to }: HrDashboardPeriodDto): HrDashboardPeriodDto => {
  const from = `${month}-01`;
  const last = addDaysYmd(`${addDaysYmd(from, 31).slice(0, 7)}-01`, -1);
  return { from, to: last < to ? last : to };
};

export const hiredIn = ({ from, to }: HrDashboardPeriodDto): Partial<MovementFilters> => ({
  hiredFrom: from,
  hiredTo: to,
});
export const leftIn = ({ from, to }: HrDashboardPeriodDto): Partial<MovementFilters> => ({
  leftFrom: from,
  leftTo: to,
});

/** Cairo days since then: 0 for today. */
export const daysSince = (at: string, now: Date): number =>
  Math.max(0, daysBetweenYmd(cairoYmd(new Date(at)), cairoYmd(now)));

/** `null` when there is nothing it is a share of. */
export const share = (part: number, whole: number): number | null =>
  whole <= 0 ? null : (part * 100) / whole;

/** Those who came, of those who were due: somebody with no fingerprint is due like anybody else. */
export const attendanceRate = (day: HrDashboardDayDto): number | null =>
  share(day.came, day.came + day.notCome + day.unregistered);

export const waitingTotal = (
  rows: readonly HrDashboardWaitingRowDto[],
): { count: number; oldestAt: string | null } => ({
  count: rows.reduce((sum, row) => sum + row.count, 0),
  oldestAt: rows.reduce<string | null>(
    (oldest, { oldestAt }) =>
      oldestAt !== null && (oldest === null || oldestAt < oldest) ? oldestAt : oldest,
    null,
  ),
});

export interface BranchFigures {
  /** `null` for the whole company. */
  branchId: string | null;
  name: LocalizedString | null;
  /** Absent where the reader may not see it. */
  day?: HrDashboardDayDto;
  people?: Pick<HrDashboardPeopleDto, 'employees' | 'hired' | 'left'>;
}

const NOBODY: HrDashboardDayDto = {
  came: 0,
  late: 0,
  notCome: 0,
  unregistered: 0,
  off: 0,
  onLeave: 0,
  noSchedule: 0,
};

/** The two answers about the branches as one table, the largest branch first, and the company's line. */
export const branchFigures = (
  today: HrDashboardTodayDto | undefined,
  people: HrDashboardPeopleDto | undefined,
): { branches: BranchFigures[]; whole: BranchFigures } => {
  const days = new Map(today?.branches.map((branch) => [branch.branchId, branch]));
  const books = new Map(people?.branches.map((branch) => [branch.branchId, branch]));
  const figures = (
    day: HrDashboardDayDto | undefined,
    book: BranchFigures['people'],
  ): Pick<BranchFigures, 'day' | 'people'> => ({
    ...(today === undefined ? {} : { day: day ?? NOBODY }),
    ...(people === undefined ? {} : { people: book ?? { employees: 0, hired: 0, left: 0 } }),
  });
  const size = ({ day, people: book }: BranchFigures): number =>
    book?.employees ??
    (day === undefined ? 0 : day.came + day.notCome + day.unregistered + day.off + day.noSchedule);
  return {
    branches: [...new Set([...books.keys(), ...days.keys()])]
      .map((branchId) => ({
        branchId,
        name: books.get(branchId)?.name ?? days.get(branchId)?.name ?? null,
        ...figures(days.get(branchId), books.get(branchId)),
      }))
      .sort((a, b) => size(b) - size(a)),
    whole: { branchId: null, name: null, ...figures(today?.total, people) },
  };
};

export interface DepartmentFigures {
  key: string;
  name: LocalizedString;
  employees: number;
  left: number;
  /** The department the lists are narrowed to; `null` when they cannot be, a copy of it being closed. */
  listed: Pick<UnitGroup, 'key' | 'ids'> | null;
}

/**
 * The departments most people left, each once whatever its branches («الأمن», not «الأمن» seven
 * times). `named` holds the closed ones too: people left those as well.
 */
export const departmentFigures = (
  departments: HrDashboardTurnoverDto['departments'],
  named: readonly OrgUnitOptionDto[],
  active: readonly OrgUnitOptionDto[],
): DepartmentFigures[] => {
  const units = new Map(named.map((unit) => [unit.id, unit]));
  const open = new Set(active.map((unit) => unit.id));
  const groups = new Map<string, DepartmentFigures>();
  for (const { departmentId, employees, left } of departments) {
    const unit = units.get(departmentId);
    if (unit === undefined) continue;
    const key = groupKeyOf(unit);
    const group: DepartmentFigures = groups.get(key) ?? {
      key,
      name: unit.name,
      employees: 0,
      left: 0,
      listed: { key, ids: [] },
    };
    groups.set(key, group);
    group.employees += employees;
    group.left += left;
    if (!open.has(departmentId)) group.listed = null;
    else group.listed?.ids.push(departmentId);
  }
  return [...groups.values()]
    .filter((group) => group.left > 0)
    .sort((a, b) => b.left - a.left || a.employees - b.employees)
    .slice(0, TOP_DEPARTMENTS);
};
