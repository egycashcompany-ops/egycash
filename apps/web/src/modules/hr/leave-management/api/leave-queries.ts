// TanStack Query hooks for the Leave app (ADR-013). Every request mutation invalidates the
// whole leave subtree — balances, queues and lists all shift together on lifecycle changes.
import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  type AdjustLeaveBalance,
  type AnswerLeaveSubstitute,
  type AssignLeaveSubstitute,
  type CancelLeaveRequest,
  type CreateHoliday,
  type CreateLeaveRequest,
  type DecideLeaveRequest,
  type HandLeaveToManager,
  type ReturnLeaveRequest,
  type UpdateHoliday,
  type UpdateLeaveSubstituteDepartment,
  type UpdateLeaveType,
} from '@ecms/contracts';
import { detailKey, listKey } from '../../../../shared/lib/query-keys';
import * as api from './leave-api';
import { type LeaveListParams } from './leave-api';

const MODULE = 'hr';
const FEATURE = 'leave';
const ROOT = [MODULE, FEATURE] as const;

/** The leave-type catalog, its key and fetch as one value: the offline prefetch reads it too. */
export const leaveTypesQuery = () =>
  queryOptions({ queryKey: listKey(MODULE, `${FEATURE}Types`, {}), queryFn: api.listLeaveTypes });

export const useLeaveTypes = () => useQuery({ ...leaveTypesQuery(), staleTime: 60_000 });

export const useLeaveRequests = (params: LeaveListParams, enabled = true) =>
  useQuery({
    queryKey: listKey(MODULE, FEATURE, params),
    queryFn: () => api.listLeaveRequests(params),
    placeholderData: (prev) => prev,
    enabled,
  });

export const useLeaveRequest = (id: string) =>
  useQuery({
    queryKey: detailKey(MODULE, FEATURE, id),
    queryFn: () => api.getLeaveRequest(id),
    enabled: id !== '',
  });

/** The first wait, and the longest, while a request's file is still being scanned. */
const SCAN_WAIT_FIRST_MS = 5_000;
const SCAN_WAIT_MAX_MS = 60_000;

/** The request's files; under the request's own key, so every leave mutation refreshes them. */
export const useLeaveAttachments = (id: string, enabled: boolean) =>
  useQuery({
    queryKey: [...detailKey(MODULE, FEATURE, id), 'attachments'],
    queryFn: () => api.listLeaveAttachments(id),
    enabled: enabled && id !== '',
    // While a file is still being scanned, read again: 5 s, then a little longer each time, up to
    // a minute; never while nothing is pending. The waits the purchase request and supplier pages
    // use, which this module cannot import.
    refetchInterval: (query) =>
      query.state.data?.some((file) => file.scanStatus === 'pending') === true
        ? Math.min(SCAN_WAIT_FIRST_MS * Math.max(1, query.state.dataUpdateCount), SCAN_WAIT_MAX_MS)
        : false,
  });

export const usePendingApprovals = () =>
  useQuery({ queryKey: [...ROOT, 'pendingApprovals'], queryFn: api.pendingLeaveApprovals });

/** The requests that wait for the reader's own answer as the substitute. */
export const useLeaveSubstituteAsks = () =>
  useQuery({ queryKey: [...ROOT, 'substituteAsks'], queryFn: api.leaveSubstituteAsks });

/** Who the manager may name; under the request's own key, so naming one refreshes it. */
export const useLeaveSubstituteCandidates = (id: string, enabled: boolean) =>
  useQuery({
    queryKey: [...detailKey(MODULE, FEATURE, id), 'substituteCandidates'],
    queryFn: () => api.leaveSubstituteCandidates(id),
    enabled,
    // Its dialog says why, a request decided meanwhile included: no toast says it again.
    meta: { pageShows: () => true },
  });

/** «البديل في الإجازات»: every department beside who names a substitute in it. */
const SUBSTITUTE_DEPARTMENTS = [...ROOT, 'substituteDepartments'] as const;

export const useLeaveSubstituteDepartments = () =>
  useQuery({ queryKey: SUBSTITUTE_DEPARTMENTS, queryFn: api.leaveSubstituteDepartments });

export const useLeaveCalendar = (from: string, to: string) =>
  useQuery({
    queryKey: [...ROOT, 'calendar', from, to],
    queryFn: () => api.leaveCalendar(from, to),
    placeholderData: (prev) => prev,
  });

const MY_PLAN = [...ROOT, 'plan', 'me'];

/** The caller's own proposal for the leave year. */
export const useMyLeavePlan = (enabled = true) =>
  useQuery({ queryKey: MY_PLAN, queryFn: api.myLeavePlan, enabled });

/** The proposals of the people the caller decides leave for; nobody's when they decide for nobody. */
export const useTeamLeavePlans = () =>
  useQuery({ queryKey: [...ROOT, 'plan', 'team'], queryFn: api.teamLeavePlans });

export const useSaveLeavePlan = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.saveMyLeavePlan,
    // A refusal means the calendar on screen is out of date: a leave filed or a holiday added since.
    // `onSettled`, because an `onError` here would silence the message that says so. Not awaited: with
    // the connection gone the reads wait for it, and the dialog would stay locked with them.
    onSettled: (saved) => {
      if (saved === undefined) void qc.invalidateQueries({ queryKey: ROOT });
      else qc.setQueryData(MY_PLAN, saved);
    },
  });
};

export const useUnreconciledLeave = (enabled: boolean) =>
  useQuery({
    queryKey: [...ROOT, 'unreconciled'],
    queryFn: api.unreconciledLeave,
    enabled,
  });

export const useWorkCalendar = (from: string, to: string, enabled = true) =>
  useQuery({
    queryKey: [...ROOT, 'workCalendar', from, to],
    queryFn: () => api.getWorkCalendar(from, to),
    enabled,
    staleTime: 5 * 60_000,
  });

/** Every holiday of the range, the ones switched off included. */
export const useHolidays = (from: string, to: string) =>
  useQuery({
    queryKey: [...ROOT, 'holidays', from, to],
    queryFn: () => api.listHolidays(from, to),
  });

/** One employee's balances, shared with the offline prefetch (the caller's own, current year). */
export const employeeLeaveBalancesQuery = (employeeId: string, year?: number) =>
  queryOptions({
    queryKey: [...ROOT, 'balances', employeeId, year ?? 'current'],
    queryFn: () => api.employeeLeaveBalances(employeeId, year),
  });

export const useEmployeeLeaveBalances = (employeeId: string, year?: number) =>
  useQuery({
    ...employeeLeaveBalancesQuery(employeeId, year),
    enabled: employeeId !== '',
  });

export const useLeaveEligibility = (employeeId: string, params: LeaveListParams, enabled: boolean) =>
  useQuery({
    queryKey: [...ROOT, 'eligibility', employeeId, params],
    queryFn: () => api.leaveEligibility(employeeId, params),
    enabled: enabled && employeeId !== '',
    staleTime: 10_000,
    retry: false,
  });

/** Every HR read again. A dialog that shows a refusal calls it as it closes, not over the refusal. */
export const useLeaveInvalidation = () => {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: [MODULE] });
  };
};

export const useSubmitLeaveRequest = () => {
  const invalidate = useLeaveInvalidation();
  return useMutation({
    mutationFn: (body: CreateLeaveRequest) => api.submitLeaveRequest(body),
    onSuccess: invalidate,
    // The form says the refusal itself, once, in place of the toast; what it checked is asked again.
    onError: invalidate,
  });
};

export const useDecideLeaveRequest = () => {
  const invalidate = useLeaveInvalidation();
  return useMutation({
    mutationFn: (vars: { id: string; verdict: 'approve' | 'reject'; body: DecideLeaveRequest }) =>
      vars.verdict === 'approve'
        ? api.approveLeaveRequest(vars.id, vars.body)
        : api.rejectLeaveRequest(vars.id, vars.body),
    // Refused too: somebody moved the request since the page was opened, so it is read again.
    onSettled: invalidate,
    // Said in the dialog, in place of the toast.
    onError: () => undefined,
  });
};

export const useHandLeaveToManager = () => {
  const invalidate = useLeaveInvalidation();
  return useMutation({
    mutationFn: (vars: { id: string; body: HandLeaveToManager }) =>
      api.handLeaveToManager(vars.id, vars.body),
    onSuccess: invalidate,
    // Said in the dialog, in place of the toast; the page is read again when the dialog closes.
    onError: () => undefined,
  });
};

export const useAnswerLeaveSubstitute = () => {
  const invalidate = useLeaveInvalidation();
  return useMutation({
    mutationFn: (vars: { id: string; body: AnswerLeaveSubstitute }) =>
      api.answerLeaveSubstitute(vars.id, vars.body),
    onSuccess: invalidate,
    // Said in the dialog, in place of the toast. The page is read again when the dialog closes: a
    // colleague replaced meanwhile can open it no longer, and would lose the answer with it.
    onError: () => undefined,
  });
};

export const useAssignLeaveSubstitute = () => {
  const invalidate = useLeaveInvalidation();
  return useMutation({
    mutationFn: (vars: { id: string; body: AssignLeaveSubstitute }) =>
      api.assignLeaveSubstitute(vars.id, vars.body),
    onSuccess: invalidate,
    // Said in the dialog, in place of the toast; the page is read again when the dialog closes.
    onError: () => undefined,
  });
};

export const useSaveLeaveSubstituteDepartment = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { departmentCatalogId: string; body: UpdateLeaveSubstituteDepartment }) =>
      api.saveLeaveSubstituteDepartment(vars.departmentCatalogId, vars.body),
    onSuccess: (saved) => qc.setQueryData(SUBSTITUTE_DEPARTMENTS, saved),
  });
};

export const useCancelLeaveRequest = () => {
  const invalidate = useLeaveInvalidation();
  return useMutation({
    mutationFn: (vars: { id: string; body: CancelLeaveRequest }) =>
      api.cancelLeaveRequest(vars.id, vars.body),
    onSettled: invalidate,
    // Said in the dialog, in place of the toast.
    onError: () => undefined,
  });
};

export const useReturnLeaveRequest = () => {
  const invalidate = useLeaveInvalidation();
  return useMutation({
    mutationFn: (vars: { id: string; body: ReturnLeaveRequest }) =>
      api.returnLeaveRequest(vars.id, vars.body),
    onSuccess: invalidate,
    // Said in the dialog, in place of the toast; the page is read again when the dialog closes.
    onError: () => undefined,
  });
};

export const useAttachToLeaveRequest = () => {
  const invalidate = useLeaveInvalidation();
  return useMutation({
    mutationFn: (vars: { id: string; file: File }) => api.attachToLeaveRequest(vars.id, vars.file),
    onSuccess: invalidate,
    // Said on the request's page, and by the form that files a request with its document.
    onError: () => undefined,
  });
};

export const useAdjustLeaveBalance = () => {
  const invalidate = useLeaveInvalidation();
  return useMutation({
    mutationFn: (vars: { employeeId: string; body: AdjustLeaveBalance }) =>
      api.adjustLeaveBalance(vars.employeeId, vars.body),
    onSuccess: invalidate,
  });
};

export const useUpdateLeaveType = () => {
  const invalidate = useLeaveInvalidation();
  return useMutation({
    mutationFn: (vars: { id: string; body: UpdateLeaveType }) => api.updateLeaveType(vars.id, vars.body),
    onSuccess: invalidate,
  });
};

export const useCreateHoliday = () => {
  const invalidate = useLeaveInvalidation();
  return useMutation({ mutationFn: (body: CreateHoliday) => api.createHoliday(body), onSuccess: invalidate });
};

export const useUpdateHoliday = () => {
  const invalidate = useLeaveInvalidation();
  return useMutation({
    mutationFn: (vars: { id: string; body: UpdateHoliday }) =>
      api.updateHoliday(vars.id, vars.body),
    onSuccess: invalidate,
  });
};

export const useDeleteHoliday = () => {
  const invalidate = useLeaveInvalidation();
  return useMutation({ mutationFn: (id: string) => api.deleteHoliday(id), onSuccess: invalidate });
};
