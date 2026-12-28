// The HR home page's reads: one per panel, each asked for only by a reader who holds its key.
//
// THE KEYS NAME WHAT MOVES THEM (`invalidation-registry.ts`): the attendance of the day, the people
// on the books, the hiring stages and what waits for a decision. A change somebody else makes marks
// the figures it moves stale at once, and re-reads those on screen at most twice a minute. The unknown
// fingerprints are left to the clock: every punch could move them, and few do.
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import {
  type HrDashboardMoveDto,
  type HrDashboardPeopleDto,
  type HrDashboardRecruitmentDto,
  type HrDashboardTodayDto,
  type HrDashboardTurnoverDto,
  type HrDashboardUnknownFingerprintsDto,
  type HrDashboardWaitingDto,
} from '@ecms/contracts';
import { buildQuery, get } from '../../../../shared/lib/api-client';

/** The day moves by the clock as well (somebody due at nine is late at ten), so it is read again. */
const REFRESH_MS = 5 * 60_000;

/** Every branch copy of the department chosen; none for the whole company. */
export type DepartmentIds = readonly string[];

const usePanel = <T>(
  group: 'today' | 'people' | 'hiring' | 'waiting' | 'fingerprints',
  path: string,
  enabled: boolean,
  departmentIds: DepartmentIds = [],
): UseQueryResult<T> =>
  useQuery({
    queryKey: ['hr', 'dashboard', group, path, departmentIds.join(',')],
    queryFn: () =>
      get<T>(
        `/hr/dashboard/${path}${buildQuery(departmentIds.length === 0 ? {} : { departmentId: [...departmentIds] })}`,
      ),
    enabled,
    staleTime: 0,
    refetchInterval: REFRESH_MS,
    // Another department's figures stand, dimmed, until its own arrive (`HrDashboardPage`).
    placeholderData: (prev) => prev,
  });

export const useHrToday = (departmentIds: DepartmentIds, enabled: boolean) =>
  usePanel<HrDashboardTodayDto>('today', 'today', enabled, departmentIds);

export const useHrPeople = (departmentIds: DepartmentIds, enabled: boolean) =>
  usePanel<HrDashboardPeopleDto>('people', 'people', enabled, departmentIds);

export const useHrTurnover = (departmentIds: DepartmentIds, enabled: boolean) =>
  usePanel<HrDashboardTurnoverDto>('people', 'turnover', enabled, departmentIds);

export const useHrMoves = (departmentIds: DepartmentIds, enabled: boolean) =>
  usePanel<HrDashboardMoveDto[]>('people', 'moves', enabled, departmentIds);

export const useHrRecruitment = () =>
  usePanel<HrDashboardRecruitmentDto>('hiring', 'recruitment', true);

export const useHrWaiting = () => usePanel<HrDashboardWaitingDto>('waiting', 'waiting', true);

export const useHrUnknownFingerprints = (enabled: boolean) =>
  usePanel<HrDashboardUnknownFingerprintsDto>('fingerprints', 'unknown-fingerprints', enabled);
