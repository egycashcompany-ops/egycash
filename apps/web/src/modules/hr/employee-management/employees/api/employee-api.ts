// Employees feature api/ surface (ADR-013). Endpoints match the backend contract exactly
// (`/hr/employees`). Employment terms are copied server-side from the accepted offer snapshot — the
// create call only supplies the offer reference + an optional hiring date. Reference/offer lookups
// reuse the Job Offer feature's endpoints (no new API is introduced).
import {
  type ActionOverlapDto,
  type ChangeEmployeeCode,
  type ChangeEmployeeCodeMeta,
  type DownloadTicketDto,
  type FileDto,
  type CancelEmployeeAction,
  type CompensationAction,
  type CreateEmployee,
  type CreateEmployeeLogin,
  type DirectRegisterEmployee,
  type RegisterExternalEmployee,
  type EmployeeActionDto,
  type EmployeeActionType,
  type AdminResetPasswordResultDto,
  type EmployeeDto,
  type EmployeesExportDto,
  type EmployeeLoginProvisionDto,
  type EmployeeLoginDto,
  type EmployeeTimelineItemDto,
  type EmploymentAction,
  type ExitAction,
  type ExitCorrection,
  type Paginated,
  type RehireAction,
  type RehireCheckResultDto,
  type EmployeeCodeCheckDto,
  type JobTitlePlacementDto,
  type LastEmployeeCodeDto,
  type UpdateEmployeeInsurance,
  type UpdateEmployeeOfficer,
  type RoleAssignmentDto,
  type RosterImportAction,
  type RosterImportReportDto,
  type UpdateEmployeePersonal,
  type UpdateUser,
  type UserDto,
  type PurgeEmployee,
  type EmployeePurgeReportDto,
  type ManagerReportsDto,
  type ReturningReportsDto,
} from '@ecms/contracts';
import { buildQuery, del, get, getPage, patch, patchWithMeta, post, upload,
  type DataWithMeta,
  type QueryParams,
} from '../../../../../shared/lib/api-client';

export type EmployeeListParams = QueryParams;

export const listEmployees = (params: EmployeeListParams): Promise<Paginated<EmployeeDto>> =>
  getPage<EmployeeDto>(`/hr/employees${buildQuery(params)}`);

/** Everybody the list's filters match, for its Excel file — unpaged, the national IDs whole. */
export const exportEmployees = (params: EmployeeListParams): Promise<EmployeesExportDto> =>
  get<EmployeesExportDto>(`/hr/employees/export${buildQuery(params)}`);

export const getEmployee = (id: string): Promise<EmployeeDto> => get<EmployeeDto>(`/hr/employees/${id}`);

/**
 * Upload the roster workbook — once to see what it would do, once to make it happen.
 *
 * The SAME file object is posted both times, so the preview a person agreed to and the run that
 * follows read identical bytes. Nothing is held on the server between the two: there is no token to
 * expire and no half-agreed import that can be resumed by accident.
 */
export const importEmployeeRoster = (
  file: File,
  apply: readonly RosterImportAction[],
): Promise<RosterImportReportDto> => {
  const form = new FormData();
  form.append('file', file);
  // Named one by one; an empty list is the preview. The server drops anything it does not
  // recognise rather than reading it as "all", so a malformed request previews.
  form.append('apply', apply.join(','));
  return upload<RosterImportReportDto>('/hr/employees/import', form);
};

/**
 * The caller's OWN file (ESS). No id: the server reads it off the token, which is what lets an
 * ordinary employee open their own profile without holding `employee.view` — the permission that
 * would otherwise hand them the whole registry.
 *
 * The same `EmployeeDto` as everywhere else, redacted by the caller's own permissions: an employee
 * gets `compensationVisible: false` and no salary in it.
 */
export const getMyEmployeeProfile = (): Promise<EmployeeDto> =>
  get<EmployeeDto>('/hr/employees/me');

export const createEmployee = (
  body: CreateEmployee,
): Promise<EmployeeDto & { provisionedLogin: EmployeeLoginProvisionDto | null }> =>
  post<EmployeeDto & { provisionedLogin: EmployeeLoginProvisionDto | null }>('/hr/employees', body);

/** Direct Registration (D4) — onboard without a recruitment pipeline. */
export const registerEmployeeDirect = (
  body: DirectRegisterEmployee,
): Promise<EmployeeDto & { provisionedLogin: EmployeeLoginProvisionDto | null }> =>
  post<EmployeeDto & { provisionedLogin: EmployeeLoginProvisionDto | null }>('/hr/employees/direct', body);

/**
 * An EXTERNAL person (تعيين خارجى) — a name, where they sit and what they do, so the company can
 * hand them custody. No login comes back because none is provisioned.
 */
export const registerEmployeeExternal = (body: RegisterExternalEmployee): Promise<EmployeeDto> =>
  post<EmployeeDto>('/hr/employees/external', body);

/** Post-hire personal-data edits — plain audited updates, not personnel actions. */
export const updateEmployeePersonal = (id: string, body: UpdateEmployeePersonal): Promise<EmployeeDto> =>
  patch<EmployeeDto>(`/hr/employees/${id}/personal`, body);

/** The social-insurance file — replaced whole, so clearing a field is expressible. */
export const updateEmployeeInsurance = (
  id: string,
  body: UpdateEmployeeInsurance,
): Promise<EmployeeDto> => patch<EmployeeDto>(`/hr/employees/${id}/insurance`, body);

/** The Employee Code, changed by hand — `meta` says whether the sign-in name followed it. */
export const changeEmployeeCode = (
  id: string,
  body: ChangeEmployeeCode,
): Promise<DataWithMeta<EmployeeDto, ChangeEmployeeCodeMeta>> =>
  patchWithMeta<EmployeeDto, ChangeEmployeeCodeMeta>(`/hr/employees/${id}/code`, body);

/**
 * «مسح نهائي» — erase the employee from the system, permanently.
 *
 * The code is typed back in the body: the server refuses unless it matches this employee's own,
 * so an id alone cannot erase somebody. There is no undo and no soft state afterwards — the
 * caller should leave the profile, because it will not be there.
 */
export const purgeEmployee = (
  id: string,
  body: PurgeEmployee,
): Promise<EmployeePurgeReportDto> =>
  del<EmployeePurgeReportDto>(`/hr/employees/${id}/purge`, body);

/** The officer / armed-security profile — replaced whole, same as the insurance file. */
export const updateEmployeeOfficer = (
  id: string,
  body: UpdateEmployeeOfficer,
): Promise<EmployeeDto> => patch<EmployeeDto>(`/hr/employees/${id}/officer`, body);

/** Exited-employee match for a national id (the Rehire prompt). */
export const rehireCheck = (nationalId: string): Promise<RehireCheckResultDto | null> =>
  get<RehireCheckResultDto | null>(`/hr/employees/rehire-check${buildQuery({ nationalId })}`);

/** The code holding the highest number, any branch — the register screen's hint. */
export const lastEmployeeCode = (): Promise<LastEmployeeCodeDto> =>
  get<LastEmployeeCodeDto>('/hr/employees/last-code');

/** «أخر كود كام للموظفين الخارجيين دول» — stated under the external dialog's code box. */
export const lastExternalEmployeeCode = (): Promise<LastEmployeeCodeDto> =>
  get<LastEmployeeCodeDto>('/hr/employees/external/last-code');

/** A typed code's branch (by its prefix) and whether its number is already held. */
export const checkEmployeeCode = (code: string): Promise<EmployeeCodeCheckDto> =>
  get<EmployeeCodeCheckDto>(`/hr/employees/code-check${buildQuery({ code })}`);

/** Per job title, the department and section most of a branch's staff with it work in. */
export const jobTitlePlacements = (branchId: string): Promise<JobTitlePlacementDto[]> =>
  get<JobTitlePlacementDto[]>(`/hr/employees/job-title-placements${buildQuery({ branchId })}`);

/** A short-lived signed URL for one file's bytes (the URL itself needs no session). */
export const fileDownloadTicket = (fileId: string): Promise<DownloadTicketDto> =>
  get<DownloadTicketDto>(`/platform/files/${fileId}/download?mode=ticket`);

/** The National-ID card images (front and back) carried over from the applicant file. */
export const getEmployeeNationalIdCard = (id: string): Promise<FileDto[]> =>
  get<FileDto[]>(`/hr/employees/${id}/national-id-card`);

/** Where an action would put an employee, as the action itself names it; `''` is «none». */
export type ManagerMove = {
  type: 'promotion' | 'transfer' | 'operatingBranchChange';
  jobTitleId?: string;
  branchId?: string;
  departmentId?: string;
  sectionId?: string;
  operatingBranchId?: string;
};

/**
 * Whom moving this employee concerns, or losing them when no move is given, and who else holds their
 * job (P-ORG-4). Not `buildQuery`, which leaves out an empty value: here it says «no section».
 */
export const getManagerReports = (
  id: string,
  move: ManagerMove | null,
): Promise<ManagerReportsDto> =>
  get<ManagerReportsDto>(
    `/hr/reporting-lines/employees/${id}/reports${
      move === null ? '' : `?${new URLSearchParams(move).toString()}`
    }`,
  );

const returningPath = (id: string): string => `/hr/reporting-lines/employees/${id}/returning`;

/** The people this employee's job left behind when it was vacated, who may come back to it (P-ORG-4). */
export const getReturningReports = (id: string): Promise<ReturningReportsDto> =>
  get<ReturningReportsDto>(returningPath(id));

/** Answers how many it was about: 0 when somebody else has answered meanwhile. */
export const answerReturningReports = (id: string, back: boolean): Promise<{ count: number }> =>
  post<{ count: number }>(returningPath(id), { back });

export const getEmployeeTimeline = (id: string): Promise<EmployeeTimelineItemDto[]> =>
  get<EmployeeTimelineItemDto[]>(`/hr/employees/${id}/timeline`);

// ── Personnel Actions engine (permission-grouped routes) ────────────────────
export const listEmployeeActions = (
  id: string,
  params: Record<string, string | number | undefined>,
): Promise<Paginated<EmployeeActionDto>> =>
  getPage<EmployeeActionDto>(`/hr/employees/${id}/actions${buildQuery(params)}`);

/**
 * The supporting document, uploaded BEFORE the action that will carry it (HR3-C).
 *
 * An action is immutable once written, so the file cannot be added afterwards — the id this
 * returns goes into the create body.
 */
export const attachActionDocument = (id: string, file: File): Promise<FileDto> => {
  const form = new FormData();
  form.append('file', file);
  return upload<FileDto>(`/hr/employees/${id}/actions/attachment`, form);
};

/** The overlap warning (C1) — what an action of this type would meet, before it is created. */
export const listActionOverlaps = (id: string, type: EmployeeActionType): Promise<ActionOverlapDto[]> =>
  get<ActionOverlapDto[]>(`/hr/employees/${id}/actions/overlaps${buildQuery({ type })}`);

export const createEmploymentAction = (id: string, body: EmploymentAction): Promise<EmployeeActionDto> =>
  post<EmployeeActionDto>(`/hr/employees/${id}/actions/employment`, body);

export const createCompensationAction = (id: string, body: CompensationAction): Promise<EmployeeActionDto> =>
  post<EmployeeActionDto>(`/hr/employees/${id}/actions/compensation`, body);

export const createExitAction = (id: string, body: ExitAction): Promise<EmployeeActionDto> =>
  post<EmployeeActionDto>(`/hr/employees/${id}/actions/exit`, body);

/** «تعديل» on «انتهاء الخدمة»: an exit already recorded. */
export const correctExit = (id: string, body: ExitCorrection): Promise<EmployeeActionDto> =>
  post<EmployeeActionDto>(`/hr/employees/${id}/actions/exit/correction`, body);

export const createRehireAction = (id: string, body: RehireAction): Promise<EmployeeActionDto> =>
  post<EmployeeActionDto>(`/hr/employees/${id}/actions/rehire`, body);

export const cancelEmployeeAction = (
  id: string,
  actionId: string,
  body: CancelEmployeeAction,
): Promise<EmployeeActionDto> =>
  post<EmployeeActionDto>(`/hr/employees/${id}/actions/${actionId}/cancel`, body);

// ── Platform Identity (ADR-017): create a login for an employee and read/update the linked
// account. All reuse existing platform endpoints — no new API surface. ──
export const createEmployeeLogin = (id: string, body: CreateEmployeeLogin): Promise<EmployeeLoginDto> =>
  post<EmployeeLoginDto>(`/hr/employees/${id}/login`, body);

export const getUser = (id: string): Promise<UserDto> => get<UserDto>(`/platform/users/${id}`);

export const updateUser = (id: string, body: UpdateUser): Promise<UserDto> =>
  patch<UserDto>(`/platform/users/${id}`, body);

// ── Account security administration (auth design 4.4/4.5) ──────────────────
export const resetUserPassword = (id: string): Promise<AdminResetPasswordResultDto> =>
  post<AdminResetPasswordResultDto>(`/platform/users/${id}/reset-password`, {});

/** Re-deliver credentials to a still-gated account (design §13 R13/R14) — no reset side effects. */
export const resendUserCredentials = (id: string): Promise<AdminResetPasswordResultDto> =>
  post<AdminResetPasswordResultDto>(`/platform/users/${id}/credentials/resend`, {});

export const resetUserTotp = (id: string): Promise<void> =>
  post<void>(`/platform/users/${id}/totp/reset`, {});

export const requireUserTotp = (id: string, required: boolean): Promise<void> =>
  post<void>(`/platform/users/${id}/totp/require`, { required });

export const listUserAssignments = (userId: string): Promise<Paginated<RoleAssignmentDto>> =>
  getPage<RoleAssignmentDto>(`/platform/role-assignments${buildQuery({ userId, pageSize: 50 })}`);
