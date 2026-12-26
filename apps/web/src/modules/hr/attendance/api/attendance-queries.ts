// TanStack Query hooks for the Attendance screens (ADR-013). Assignment mutations invalidate the
// assignment lists only; the shifts catalog is its own small cache. A decision or an overtime
// approval invalidates BOTH the regularization caches and the day caches, because approving is
// what rewrites the day (ADR-027) — the screen must not keep showing the pre-approval numbers.
import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import {
  type ApproveOvertime,
  type CreateAttendanceRegularization,
  type CreateAttendanceDecision,
  type CreateShift,
  type CreateShiftAssignment,
  type DecideAttendanceDecision,
  type DecideAttendanceRegularization,
  type RevokeAttendanceDecision,
  type RetryAttendanceQuarantine,
  type DiscardAttendanceQuarantine,
  type CreateAttendanceEnrollment,
  type RecordStatusOfficerOutcome,
  type UpdateShift,
} from '@ecms/contracts';
import { ApiError } from '../../../../shared/lib/api-client';
import { listKey } from '../../../../shared/lib/query-keys';
import { SETTINGS_KEY } from '../../../../platform/settings/settings-api';
import { type PeriodRange } from '../components/period';
import * as api from './attendance-api';

const MODULE = 'hr';
const SHIFTS = 'attendanceShifts';
const ASSIGNMENTS = 'attendanceAssignments';
const DAYS = 'attendanceDays';
const SHEET = 'attendanceSheet';
const SHEET_SUMMARY = 'attendanceSheetSummary';
const DECISIONS = 'attendanceDecisions';
const DECISION_SIGNALS = 'attendanceDecisionSignals';
const EMPLOYEE_SUMMARY = 'attendanceEmployeeSummary';
const EMPLOYEE_PERIOD = 'attendanceEmployeePeriod';
const MY_DAYS = 'attendanceMyDays';
const REGULARIZATIONS = 'attendanceRegularizations';
const MY_REGULARIZATIONS = 'attendanceMyRegularizations';
const PENDING = 'attendancePendingRegularizations';
const UNMATCHED = 'attendanceUnmatchedIds';
const QUARANTINE = 'attendanceQuarantine';
const BACKFILLS = 'attendanceBackfills';
const DEVICES = 'attendanceDevices';
const STATUS_GROUPS = 'attendanceStatusGroups';
const STATUS_DAYS = 'attendanceStatusDays';
const STATUS_LEAVE_TYPES = 'attendanceStatusLeaveTypes';

export const useShifts = () =>
  useQuery({
    queryKey: listKey(MODULE, SHIFTS, {}),
    queryFn: api.listShifts,
    staleTime: 60_000,
  });

export const useCreateShift = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateShift) => api.createShift(body),
    onSuccess: () => void client.invalidateQueries({ queryKey: [MODULE, SHIFTS] }),
  });
};

export const useUpdateShift = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateShift }) => api.updateShift(id, body),
    onSuccess: () => void client.invalidateQueries({ queryKey: [MODULE, SHIFTS] }),
  });
};

export const useShiftAssignments = (params: Record<string, string | number>) =>
  useQuery({
    queryKey: listKey(MODULE, ASSIGNMENTS, params),
    queryFn: () => api.listShiftAssignments(params),
    placeholderData: (prev) => prev,
  });

export const useCreateShiftAssignment = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateShiftAssignment) => api.createShiftAssignment(body),
    onSuccess: () => void client.invalidateQueries({ queryKey: [MODULE, ASSIGNMENTS] }),
  });
};

export const useRemoveShiftAssignment = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.removeShiftAssignment(id),
    onSuccess: () => void client.invalidateQueries({ queryKey: [MODULE, ASSIGNMENTS] }),
  });
};

// ── AT-6 ────────────────────────────────────────────────────────────────────

/** A list filter (the daily sheet's branches, departments and sections, the queue's statuses) is an array. */
type Params = Record<string, string | number | readonly string[]>;

/** The daily sheet and the employee month read the same scoped endpoint, different filters. */
export const useAttendanceDays = (params: Params, enabled = true) =>
  useQuery({
    queryKey: listKey(MODULE, DAYS, params),
    queryFn: () => api.listAttendanceDays(params),
    placeholderData: (prev) => prev,
    enabled,
  });

/**
 * The daily sheet — one date, starting from the employees. Its own cache key, because its rows are
 * a different shape from the day list's and a no-show has no day row at all.
 */
export const useAttendanceSheet = (params: Params, enabled = true) =>
  useQuery({
    queryKey: listKey(MODULE, SHEET, params),
    queryFn: () => api.listAttendanceSheet(params),
    placeholderData: (prev) => prev,
    // The hours may have been changed in another tab, from this page's own link to them.
    refetchOnWindowFocus: 'always',
    enabled,
  });

/**
 * Manager day decisions (stage 3). Every mutation invalidates BOTH the decision lists and the day
 * caches, because deciding a day is what rewrites it: the sheet behind the dialog must not keep
 * showing the status the decision just replaced.
 */
const invalidateDecisions = (client: ReturnType<typeof useQueryClient>): void => {
  void client.invalidateQueries({ queryKey: [MODULE, DECISIONS] });
  void client.invalidateQueries({ queryKey: [MODULE, DECISION_SIGNALS] });
  void client.invalidateQueries({ queryKey: [MODULE, DAYS] });
  void client.invalidateQueries({ queryKey: [MODULE, SHEET] });
  void client.invalidateQueries({ queryKey: [MODULE, SHEET_SUMMARY] });
  void client.invalidateQueries({ queryKey: [MODULE, MY_DAYS] });
  // The figures above the record are a reading of the same rows: deciding a day moves them.
  void client.invalidateQueries({ queryKey: [MODULE, EMPLOYEE_SUMMARY] });
};

export const useAttendanceDecisions = (params: Params, enabled = true) =>
  useQuery({
    queryKey: listKey(MODULE, DECISIONS, params),
    queryFn: () => api.listAttendanceDecisions(params),
    placeholderData: (prev) => prev,
    enabled,
  });

export const useAttendanceDecisionSignals = (params: Params, enabled = true) =>
  useQuery({
    queryKey: listKey(MODULE, DECISION_SIGNALS, params),
    queryFn: () => api.attendanceDecisionSignals(params),
    placeholderData: (prev) => prev,
    enabled,
  });

export const useCreateAttendanceDecision = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateAttendanceDecision) => api.createAttendanceDecision(body),
    onSuccess: () => invalidateDecisions(client),
  });
};

export const useDecideAttendanceDecision = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: DecideAttendanceDecision }) =>
      api.decideAttendanceDecision(id, body),
    onSuccess: () => invalidateDecisions(client),
  });
};

export const useRevokeAttendanceDecision = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: RevokeAttendanceDecision }) =>
      api.revokeAttendanceDecision(id, body),
    onSuccess: () => invalidateDecisions(client),
  });
};

/**
 * The band above the sheet. Its own query so the counts survive a page change — paging the table
 * must not blank the five numbers above it and then redraw them a moment later.
 */
export const useAttendanceSheetSummary = (params: Params, enabled = true) =>
  useQuery({
    queryKey: listKey(MODULE, SHEET_SUMMARY, params),
    queryFn: () => api.attendanceSheetSummary(params),
    placeholderData: (prev) => prev,
    // The hours may have been changed in another tab, from this page's own link to them.
    refetchOnWindowFocus: 'always',
    enabled,
  });

/**
 * One employee's period figures. Its own cache key, because it answers a different question from
 * the day list beside it and must survive that list being re-fetched.
 */
export const useAttendanceEmployeeSummary = (params: Params, enabled = true) =>
  useQuery({
    queryKey: listKey(MODULE, EMPLOYEE_SUMMARY, params),
    queryFn: () => api.attendanceEmployeeSummary(params),
    placeholderData: (prev) => prev,
    enabled,
  });

/**
 * The caller's own period figures (`/days/me/summary`), keyed with `me: 1` so HR's reads of the
 * same feature never share an entry. Its key and fetch are one value, shared with the offline
 * copy's prefetch (`modules/hr/offline.ts`), so the copy writes the very key this screen reads.
 */
export const myAttendanceSummaryQuery = (params: Params) =>
  queryOptions({
    queryKey: listKey(MODULE, EMPLOYEE_SUMMARY, { ...params, me: 1 }),
    queryFn: () => api.myAttendanceSummary(params),
  });

export const useMyAttendanceSummary = (params: Params) =>
  useQuery({
    ...myAttendanceSummaryQuery(params),
    placeholderData: (prev) => prev,
  });

/**
 * One employee's resolved period. Keyed apart from the summary because the two are read at
 * different rates — the figures are one small object the header draws, this is up to a year of
 * days the table and the calendar page through — and both come from the same resolution, so they
 * cannot disagree.
 */
export const useAttendanceEmployeePeriod = (params: Params, enabled = true) =>
  useQuery({
    queryKey: listKey(MODULE, EMPLOYEE_PERIOD, params),
    queryFn: () => api.attendanceEmployeePeriod(params),
    // Another period of the same person keeps the old days while it loads. Another person's never
    // do: the scan log carries where they were, and it would open under the wrong name.
    placeholderData: (prev, prevQuery) =>
      (prevQuery?.queryKey[3] as Params | undefined)?.employeeId === params.employeeId
        ? prev
        : undefined,
    enabled,
  });

/** The caller's own resolved period (`/days/me/period`), shared with the offline prefetch. */
export const myAttendancePeriodQuery = (params: Params) =>
  queryOptions({
    queryKey: listKey(MODULE, EMPLOYEE_PERIOD, { ...params, me: 1 }),
    queryFn: () => api.myAttendancePeriod(params),
  });

export const useMyAttendancePeriod = (params: Params) =>
  useQuery({
    ...myAttendancePeriodQuery(params),
    placeholderData: (prev) => prev,
  });

/** `{from, to, me: 1}`, and nothing besides: the key of one of my own periods. */
const isMyPeriodParams = (value: unknown): value is { from: string; to: string; me: 1 } => {
  if (typeof value !== 'object' || value === null) return false;
  const params = value as Record<string, unknown>;
  return (
    Object.keys(params).length === 3 &&
    typeof params.from === 'string' &&
    typeof params.to === 'string' &&
    params.me === 1
  );
};

/**
 * The periods of my own attendance the cache holds whole, the days and the figures both: what My
 * Attendance offers while the offline copy is open, under their cached keys (offline-mode design
 * §3.6). `thisMonth` ends today, so yesterday's and today's can both be held; the latest of each
 * month is kept. Newest month first.
 */
export const cachedMyPeriods = (client: QueryClient): PeriodRange[] => {
  const byMonth = new Map<string, PeriodRange>();
  const held = client.getQueryCache().findAll({ queryKey: listKey(MODULE, EMPLOYEE_PERIOD) });
  for (const query of held) {
    const params = query.queryKey[3];
    if (query.state.data === undefined || !isMyPeriodParams(params)) continue;
    const range: PeriodRange = { from: params.from, to: params.to };
    if (client.getQueryData(myAttendanceSummaryQuery({ ...range }).queryKey) === undefined)
      continue;
    const month = range.from.slice(0, 7);
    const kept = byMonth.get(month);
    if (kept === undefined || range.to > kept.to) byMonth.set(month, range);
  }
  return [...byMonth.values()].sort((a, b) => b.from.localeCompare(a.from));
};

export const useMyAttendanceDays = (params: Params) =>
  useQuery({
    queryKey: listKey(MODULE, MY_DAYS, params),
    queryFn: () => api.listMyAttendanceDays(params),
    placeholderData: (prev) => prev,
  });

export const useRegularizations = (params: Params, enabled = true) =>
  useQuery({
    queryKey: listKey(MODULE, REGULARIZATIONS, params),
    queryFn: () => api.listRegularizations(params),
    placeholderData: (prev) => prev,
    enabled,
  });

/** The caller's own regularizations (`/regularizations/me`), shared with the offline prefetch. */
export const myRegularizationsQuery = (params: Params) =>
  queryOptions({
    queryKey: listKey(MODULE, MY_REGULARIZATIONS, params),
    queryFn: () => api.listMyRegularizations(params),
  });

export const useMyRegularizations = (params: Params) =>
  useQuery({
    ...myRegularizationsQuery(params),
    placeholderData: (prev) => prev,
  });

export const usePendingRegularizations = (enabled = true) =>
  useQuery({
    queryKey: listKey(MODULE, PENDING, {}),
    queryFn: api.listPendingRegularizations,
    enabled,
  });

/**
 * Everything a regularization write can move: the queues, my list, and the day rows. The phone's
 * send queue makes the same keys stale when it sends a queued filing (`modules/hr/offline.ts`, whose
 * `invalidates` is this list).
 */
export const REGULARIZATION_WRITE_KEYS: readonly (readonly [string, string])[] = [
  REGULARIZATIONS,
  MY_REGULARIZATIONS,
  PENDING,
  DAYS,
  MY_DAYS,
  EMPLOYEE_SUMMARY,
].map((key) => [MODULE, key] as const);

const invalidateAttendance = (client: ReturnType<typeof useQueryClient>): void => {
  for (const queryKey of REGULARIZATION_WRITE_KEYS) {
    void client.invalidateQueries({ queryKey: [...queryKey] });
  }
};

/**
 * File a regularization. A self-service filing carries the `clientRequestId` its dialog made when
 * it opened (offline-mode design §3.7, §3.11), online too: a send repeated after a lost reply is
 * answered with the request it already filed (200), never a second one. HR's direct edit
 * (`employeeId`) never carries one: the contract refuses the two together.
 */
export const useCreateRegularization = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateAttendanceRegularization) => api.createRegularization(body),
    onSuccess: () => invalidateAttendance(client),
  });
};

export const useDecideRegularization = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: DecideAttendanceRegularization }) =>
      api.decideRegularization(id, body),
    onSuccess: () => invalidateAttendance(client),
  });
};

export const useCancelRegularization = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, version }: { id: string; version: number }) =>
      api.cancelRegularization(id, version),
    onSuccess: () => invalidateAttendance(client),
  });
};

export const useApproveOvertime = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: ApproveOvertime }) =>
      api.approveOvertime(id, body),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: [MODULE, DAYS] });
      void client.invalidateQueries({ queryKey: [MODULE, MY_DAYS] });
      void client.invalidateQueries({ queryKey: [MODULE, EMPLOYEE_SUMMARY] });
    },
  });
};

// ── Status officers (attendance-status-officers-design.md §4.9, §6) ────────────

/** The reader's groups: a handful, changed only on HR's settings tab. */
export const useMyStatusOfficerGroups = () =>
  useQuery({
    queryKey: listKey(MODULE, STATUS_GROUPS, {}),
    queryFn: api.listMyStatusOfficerGroups,
    staleTime: 60_000,
  });

/**
 * The officer's worklist. No realtime room carries it (§6): an officer joins none, so the list is
 * kept fresh by asking — every minute while the tab is shown, and when the window comes back into
 * focus, which the app's default leaves off and this page needs. A row someone else settled in
 * between is refused by the server (409), never settled twice.
 */
export const useMyStatusOfficerDays = (params: Params) =>
  useQuery({
    queryKey: listKey(MODULE, STATUS_DAYS, params),
    queryFn: () => api.listMyStatusOfficerDays(params),
    placeholderData: (prev) => prev,
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  });

/** The types «إجازة» may record for one member on one day — read only once «إجازة» is chosen. */
export const useStatusOfficerLeaveTypes = (employeeId: string, date: string, enabled: boolean) =>
  useQuery({
    queryKey: listKey(MODULE, STATUS_LEAVE_TYPES, { employeeId, date }),
    queryFn: () => api.listStatusOfficerLeaveTypes(employeeId, date),
    enabled,
  });

/**
 * Record an outcome. It rewrites the day, so every day cache moves with it, and a «إجازة» moves the
 * leave caches (the request, the balance, the calendar). A 409 is a day somebody else settled since
 * the list was read: the list is read again, so that row leaves it too. Having its own `onError`
 * also keeps the global toast away — the dialog says the refusal itself, once.
 */
export const useRecordStatusOfficerOutcome = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: RecordStatusOfficerOutcome) => api.recordStatusOfficerOutcome(body),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: [MODULE, STATUS_DAYS] });
      invalidateDecisions(client);
      void client.invalidateQueries({ queryKey: [MODULE, EMPLOYEE_PERIOD] });
      void client.invalidateQueries({ queryKey: [MODULE, 'leave'] });
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) {
        void client.invalidateQueries({ queryKey: [MODULE, STATUS_DAYS] });
      }
    },
  });
};

// ── AT-D4: device health ──────────────────────────────────────────────────────

export const useAttendanceUnmatchedIds = (params: Params, enabled = true) =>
  useQuery({
    queryKey: listKey(MODULE, UNMATCHED, params),
    queryFn: () => api.attendanceUnmatchedIds(params),
    placeholderData: (prev) => prev,
    enabled,
  });

export const useAttendanceQuarantine = (params: Params, enabled = true) =>
  useQuery({
    queryKey: listKey(MODULE, QUARANTINE, params),
    queryFn: () => api.attendanceQuarantine(params),
    placeholderData: (prev) => prev,
    enabled,
  });

/**
 * The backfill runs. Polled while one is running, because progress is the question the card
 * answers — and NOT polled otherwise, so a finished run costs nothing to look at. The established
 * pattern (`refetchIntervalInBackground: false`): a tab nobody is looking at asks for nothing.
 */
export const useAttendanceBackfills = (params: Params, enabled = true) =>
  useQuery({
    queryKey: listKey(MODULE, BACKFILLS, params),
    queryFn: () => api.attendanceBackfills(params),
    placeholderData: (prev) => prev,
    enabled,
    refetchInterval: (query) =>
      (query.state.data ?? []).some((run) => run.status === 'running') ? 5_000 : false,
    refetchIntervalInBackground: false,
  });

export const useAttendanceDevices = (params: Params, enabled = true) =>
  useQuery({
    queryKey: listKey(MODULE, DEVICES, params),
    queryFn: () => api.attendanceDevices(params),
    placeholderData: (prev) => prev,
    enabled,
  });

/**
 * Linking a machine id, then retrying its held scans.
 *
 * Both caches are invalidated, and so are the DAY caches: a retry turns held rows into punches,
 * which rewrites those days — a screen still showing the pre-link numbers would be telling the
 * person who just did the linking that nothing happened.
 */
export const useLinkAttendanceEnrollment = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateAttendanceEnrollment) => api.createAttendanceEnrollment(body),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: [MODULE, UNMATCHED] }),
        qc.invalidateQueries({ queryKey: [MODULE, QUARANTINE] }),
        qc.invalidateQueries({ queryKey: [MODULE, DAYS] }),
        qc.invalidateQueries({ queryKey: [MODULE, SHEET] }),
        qc.invalidateQueries({ queryKey: [MODULE, SHEET_SUMMARY] }),
        qc.invalidateQueries({ queryKey: [MODULE, EMPLOYEE_PERIOD] }),
      ]);
    },
  });
};

export const useRetryAttendanceQuarantine = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: RetryAttendanceQuarantine) => api.retryAttendanceQuarantine(body),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: [MODULE, UNMATCHED] }),
        qc.invalidateQueries({ queryKey: [MODULE, QUARANTINE] }),
        qc.invalidateQueries({ queryKey: [MODULE, DAYS] }),
        qc.invalidateQueries({ queryKey: [MODULE, SHEET] }),
        qc.invalidateQueries({ queryKey: [MODULE, SHEET_SUMMARY] }),
        qc.invalidateQueries({ queryKey: [MODULE, EMPLOYEE_PERIOD] }),
      ]);
    },
  });
};

export const useDiscardAttendanceQuarantine = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: DiscardAttendanceQuarantine) => api.discardAttendanceQuarantine(body),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: [MODULE, UNMATCHED] }),
        qc.invalidateQueries({ queryKey: [MODULE, QUARANTINE] }),
        qc.invalidateQueries({ queryKey: [MODULE, SHEET_SUMMARY] }),
      ]);
    },
  });
};

export const useCancelAttendanceBackfill = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.cancelAttendanceBackfill(id),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: [MODULE, BACKFILLS] });
    },
  });
};

export const useResumeAttendanceBackfill = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.resumeAttendanceBackfill(id),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: [MODULE, BACKFILLS] });
    },
  });
};

export const useWorkingHours = () =>
  useQuery({ queryKey: [MODULE, 'workingHours'], queryFn: api.getWorkingHours, staleTime: 30_000 });

/** The answer to «are working times in force?», kept with the settings: a saved setting asks again. */
export const useWorkingTimes = () =>
  useQuery({ queryKey: [...SETTINGS_KEY, 'workingTimes'], queryFn: api.getWorkingTimes, staleTime: 60_000 });

/**
 * Are working times in force (`hr.attendance.workingTimesEnabled`)? Off, a day is a check-in and a
 * check-out, and no screen speaks of lateness, a shortfall or an expected hour. FALSE until it is
 * known, and when it cannot be asked: off is how the product ships, and the figures of a day that
 * was measured are drawn either way.
 */
export const useWorkingTimesInForce = (): boolean => useWorkingTimes().data?.enabled ?? false;

export const useWorkingHoursHistory = () =>
  useQuery({ queryKey: [MODULE, 'workingHoursHistory'], queryFn: api.getWorkingHoursHistory, staleTime: 30_000 });

export const useSaveWorkingHours = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (departments: Parameters<typeof api.saveWorkingHours>[0]) => api.saveWorkingHours(departments),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: [MODULE, 'workingHours'] });
      void client.invalidateQueries({ queryKey: [MODULE] });
      // The audit row behind the change log is written through a queue, a moment after the save.
      setTimeout(() => void client.invalidateQueries({ queryKey: [MODULE, 'workingHoursHistory'] }), 1500);
    },
  });
};
