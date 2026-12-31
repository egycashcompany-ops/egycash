// Leave Management api/ surface (ADR-013). Endpoints match the backend contract exactly
// (frozen design §7). Attachments upload as multipart through the shared client.
import {
  type AdjustLeaveBalance,
  type AnswerLeaveSubstitute,
  type AssignLeaveSubstitute,
  type CancelLeaveRequest,
  type CreateHoliday,
  type CreateLeaveRequest,
  type DecideLeaveRequest,
  type HandLeaveToManager,
  type HolidayDto,
  type LeaveAttachmentDto,
  type LeaveBalanceDto,
  type LeaveEligibilityDto,
  type LeaveRequestDto,
  type LeaveSubstituteCandidateDto,
  type LeaveSubstituteDepartmentsDto,
  type LeaveTypeDto,
  type Paginated,
  type ReturnLeaveRequest,
  type UnreconciledLeaveDto,
  type UpdateHoliday,
  type UpdateLeaveSubstituteDepartment,
  type UpdateLeaveType,
  type WorkCalendarDto,
} from '@ecms/contracts';
import { buildQuery, del, downloadBlob, get, getPage, patch, post, upload,
  put,
  type QueryParams,
} from '../../../../shared/lib/api-client';
import { type LeavePlanDto, type TeamLeavePlansDto } from '../lib/leave-plan';

export type LeaveListParams = QueryParams;

// ── «مقترح الإجازات السنوية»: a proposal, never a request ─────────────────────
export const myLeavePlan = (): Promise<LeavePlanDto> => get<LeavePlanDto>('/hr/leave-plans/me');
export const saveMyLeavePlan = (body: { dates: string[] }): Promise<LeavePlanDto> =>
  put<LeavePlanDto>('/hr/leave-plans/me', body);
export const teamLeavePlans = (): Promise<TeamLeavePlansDto> =>
  get<TeamLeavePlansDto>('/hr/leave-plans/team');

// ── Types catalog ───────────────────────────────────────────────────────────
// (Type CREATION stays an API/seed concern for now — the admin UI edits the seeded catalog.)
export const listLeaveTypes = (): Promise<LeaveTypeDto[]> => get<LeaveTypeDto[]>('/hr/leave-types');
export const updateLeaveType = (id: string, body: UpdateLeaveType): Promise<LeaveTypeDto> =>
  patch<LeaveTypeDto>(`/hr/leave-types/${id}`, body);

// ── «البديل في الإجازات» (leave design §17): who names a substitute ──────────
export const leaveSubstituteDepartments = (): Promise<LeaveSubstituteDepartmentsDto> =>
  get<LeaveSubstituteDepartmentsDto>('/hr/leave-substitute-departments');
export const saveLeaveSubstituteDepartment = (
  departmentCatalogId: string,
  body: UpdateLeaveSubstituteDepartment,
): Promise<LeaveSubstituteDepartmentsDto> =>
  put<LeaveSubstituteDepartmentsDto>(
    `/hr/leave-substitute-departments/${departmentCatalogId}`,
    body,
  );

// ── Work calendar: weekends + the holidays in force; HolidaysPage lists them all ─
export const getWorkCalendar = (from: string, to: string): Promise<WorkCalendarDto> =>
  get<WorkCalendarDto>(`/hr/work-calendar${buildQuery({ from, to })}`);
export const listHolidays = (from: string, to: string): Promise<HolidayDto[]> =>
  get<HolidayDto[]>(`/hr/holidays${buildQuery({ from, to })}`);
export const createHoliday = (body: CreateHoliday): Promise<HolidayDto> =>
  post<HolidayDto>('/hr/holidays', body);
export const updateHoliday = (id: string, body: UpdateHoliday): Promise<HolidayDto> =>
  patch<HolidayDto>(`/hr/holidays/${id}`, body);
export const deleteHoliday = (id: string): Promise<{ deleted: boolean }> =>
  del<{ deleted: boolean }>(`/hr/holidays/${id}`);

// ── Requests ────────────────────────────────────────────────────────────────
export const listLeaveRequests = (params: LeaveListParams): Promise<Paginated<LeaveRequestDto>> =>
  getPage<LeaveRequestDto>(`/hr/leave-requests${buildQuery(params)}`);
export const getLeaveRequest = (id: string): Promise<LeaveRequestDto> =>
  get<LeaveRequestDto>(`/hr/leave-requests/${id}`);
export const submitLeaveRequest = (body: CreateLeaveRequest): Promise<LeaveRequestDto> =>
  post<LeaveRequestDto>('/hr/leave-requests', body);
export const pendingLeaveApprovals = (): Promise<LeaveRequestDto[]> =>
  get<LeaveRequestDto[]>('/hr/leave-requests/pending-approvals');
/** The requests that wait for the caller's own answer as the substitute. */
export const leaveSubstituteAsks = (): Promise<LeaveRequestDto[]> =>
  get<LeaveRequestDto[]>('/hr/leave-requests/substitute-asks');
export const leaveSubstituteCandidates = (id: string): Promise<LeaveSubstituteCandidateDto[]> =>
  get<LeaveSubstituteCandidateDto[]>(`/hr/leave-requests/${id}/substitute-candidates`);
export const answerLeaveSubstitute = (
  id: string,
  body: AnswerLeaveSubstitute,
): Promise<LeaveRequestDto> =>
  post<LeaveRequestDto>(`/hr/leave-requests/${id}/substitute/answer`, body);
export const assignLeaveSubstitute = (
  id: string,
  body: AssignLeaveSubstitute,
): Promise<LeaveRequestDto> => put<LeaveRequestDto>(`/hr/leave-requests/${id}/substitute`, body);
export const approveLeaveRequest = (id: string, body: DecideLeaveRequest): Promise<LeaveRequestDto> =>
  post<LeaveRequestDto>(`/hr/leave-requests/${id}/approve`, body);
export const rejectLeaveRequest = (id: string, body: DecideLeaveRequest): Promise<LeaveRequestDto> =>
  post<LeaveRequestDto>(`/hr/leave-requests/${id}/reject`, body);
export const handLeaveToManager = (
  id: string,
  body: HandLeaveToManager,
): Promise<LeaveRequestDto> =>
  post<LeaveRequestDto>(`/hr/leave-requests/${id}/hand-to-manager`, body);
export const cancelLeaveRequest = (id: string, body: CancelLeaveRequest): Promise<LeaveRequestDto> =>
  post<LeaveRequestDto>(`/hr/leave-requests/${id}/cancel`, body);
export const returnLeaveRequest = (id: string, body: ReturnLeaveRequest): Promise<LeaveRequestDto> =>
  post<LeaveRequestDto>(`/hr/leave-requests/${id}/return`, body);
export const attachToLeaveRequest = (id: string, file: File): Promise<LeaveRequestDto> => {
  const form = new FormData();
  form.append('file', file);
  return upload<LeaveRequestDto>(`/hr/leave-requests/${id}/attachments`, form);
};
export const listLeaveAttachments = (id: string): Promise<LeaveAttachmentDto[]> =>
  get<LeaveAttachmentDto[]>(`/hr/leave-requests/${id}/attachments`);
/** The file's bytes, with the session (they are guarded), saved under its own name. */
export const downloadLeaveAttachment = (id: string, file: LeaveAttachmentDto): Promise<void> =>
  downloadBlob(`/hr/leave-requests/${id}/attachments/${file.id}`, file.name);
export const leaveCalendar = (from: string, to: string): Promise<LeaveRequestDto[]> =>
  get<LeaveRequestDto[]>(`/hr/leave-calendar${buildQuery({ from, to })}`);
export const unreconciledLeave = (): Promise<UnreconciledLeaveDto[]> =>
  get<UnreconciledLeaveDto[]>('/hr/leave-requests/unreconciled');

// ── Balances + eligibility (employee-keyed; the ledger endpoint is API/audit-facing) ─
export const employeeLeaveBalances = (employeeId: string, year?: number): Promise<LeaveBalanceDto[]> =>
  get<LeaveBalanceDto[]>(`/hr/employees/${employeeId}/leave-balances${buildQuery({ year })}`);
export const adjustLeaveBalance = (
  employeeId: string,
  body: AdjustLeaveBalance,
): Promise<LeaveBalanceDto[]> =>
  post<LeaveBalanceDto[]>(`/hr/employees/${employeeId}/leave-balances/adjust`, body);
export const leaveEligibility = (
  employeeId: string,
  params: LeaveListParams,
): Promise<LeaveEligibilityDto> =>
  get<LeaveEligibilityDto>(`/hr/employees/${employeeId}/leave-eligibility${buildQuery(params)}`);
