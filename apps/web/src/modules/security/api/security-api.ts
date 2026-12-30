// Security Administration — HTTP surface.
//
// `/security/employees` (SEC-1b) is READ-ONLY and stays so: a person is changed in HR, never from
// the security screens (security-module-design §0). `/security/weapon-licenses` (SEC-3w) is the
// department's OWN register, so it reads and writes — four separate keys, because the company may
// well let more people read the register than file in it.
//
// The organization catalogues (branches, departments, job titles) are the PLATFORM's reference
// routes, readable by any authenticated user, which is why they are called directly rather than
// mirrored behind a security-owned endpoint.
import {
  type CreateSecurityWeapon,
  type HandOverSecurityWeapon,
  type ReturnSecurityWeapon,
  type SecurityWeaponDetailDto,
  type SecurityWeaponDto,
  type SecurityWeaponFilterOptionsDto,
  type UpdateSecurityWeapon,
  type WeaponCustodyState,
  type CreateSecurityWeaponLicense,
  type GenerateSecurityLicenceLetter,
  type LicenceImportDecisionDto,
  type LicenceImportRegister,
  type LicenceImportReportDto,
  type MoveSecurityProfessionalLicence,
  type OpenSecurityProfessionalLicence,
  type ProfessionalLicenceKind,
  type ProfessionalLicenceStatus,
  type SecurityProfessionalLicenceDto,
  type UpdateSecurityProfessionalLicence,
  type SecurityLicenceLetterDto,
  type SecurityLicenceLetterKind,
  type OrgUnitOptionDto,
  type Paginated,
  type CloseSecurityEquipmentMovement,
  type MoveSecurityIncident,
  type OpenSecurityIncident,
  type SecurityIncidentDto,
  type SecurityIncidentKind,
  type SecurityIncidentStatus,
  type UpdateSecurityIncident,
  type CloseSecurityVisitorVisit,
  type EquipmentDirection,
  type EquipmentExitReason,
  type OpenSecurityEquipmentMovement,
  type OpenSecurityVisitorVisit,
  type SaveSecurityLicenceRelatives,
  type SecurityEmployeeDocumentsDto,
  type EducationLevel,
  type MilitaryStatus,
  type SecurityEmployeeDto,
  type SecurityEmployeeFilterOptionsDto,
  type SecurityEquipmentMovementDto,
  type SecurityLicenceRelativesDto,
  type SecurityReportsDto,
  type SecurityVisitorVisitDto,
  type UpdateSecurityVisitorVisit,
  type SecurityWeaponLicenseDto,
  type UpdateSecurityWeaponLicense,
  type WeaponLicenseKind,
  type WeaponLicenseOwnership,
} from '@ecms/contracts';
import {
  buildQuery,
  del,
  get,
  getPage,
  getText,
  patch,
  post,
  put,
  upload,
} from '../../../shared/lib/api-client';

export interface SecurityEmployeeListParams {
  page: number;
  pageSize: number;
  sortBy: 'name' | 'code';
  sortDir: 'asc' | 'desc';
  search?: string | undefined;
  /** Three choices, one of which is «الجميع» — the one filter here that takes a single value. */
  status: 'employed' | 'exited' | 'all';
  /**
   * The lists the filter bar sends, each ORed within itself and ANDed with the others.
   * `departmentId` carries EVERY BRANCH COPY of the company departments the reader picked by name.
   */
  branchId?: string[] | undefined;
  departmentId?: string[] | undefined;
  jobTitleId?: string[] | undefined;
  educationLevel?: EducationLevel[] | undefined;
  militaryStatus?: MilitaryStatus[] | undefined;
}

/**
 * What the filter bar may offer — only what the register holds, under the reader's scope.
 *
 * Its own call rather than a corner of the list response: the lists do not change as the reader
 * filters (by design — options that shrank under a filter would take away the pick somebody is
 * reading), so asking for them once per screen is right, and asking for them on every page turn
 * would be the same answer twenty times.
 */
export const getSecurityEmployeeFilterOptions = (): Promise<SecurityEmployeeFilterOptionsDto> =>
  get<SecurityEmployeeFilterOptionsDto>('/security/employees/filter-options');

export const listSecurityEmployees = (
  params: SecurityEmployeeListParams,
): Promise<Paginated<SecurityEmployeeDto>> =>
  getPage<SecurityEmployeeDto>(`/security/employees${buildQuery({ ...params })}`);

export const getSecurityEmployee = (employeeId: string): Promise<SecurityEmployeeDto> =>
  get<SecurityEmployeeDto>(`/security/employees/${employeeId}`);

export const listBranchOptions = (): Promise<OrgUnitOptionDto[]> =>
  get<OrgUnitOptionDto[]>('/platform/branches/options');

export const listDepartmentOptions = (): Promise<OrgUnitOptionDto[]> =>
  get<OrgUnitOptionDto[]>('/platform/departments/options');

export const listJobTitleOptions = (): Promise<OrgUnitOptionDto[]> =>
  get<OrgUnitOptionDto[]>('/platform/job-titles/options');

// ── «عهدة السلاح» (SEC-7) ────────────────────────────────────────────────────

export interface WeaponListParams {
  page: number;
  pageSize: number;
  sortBy: 'serial' | 'model' | 'since';
  sortDir: 'asc' | 'desc';
  /** The serial as typed, partial. Never the holder's name — the contract says why. */
  search?: string | undefined;
  /** Lists, sent as comma strings the way every other register's filters are. */
  model?: string[] | undefined;
  branchId?: string[] | undefined;
  state?: WeaponCustodyState | undefined;
  holderEmployeeId?: string | undefined;
}

export const listWeapons = (params: WeaponListParams): Promise<Paginated<SecurityWeaponDto>> =>
  getPage<SecurityWeaponDto>(`/security/weapons${buildQuery({ ...params })}`);

/** What the register's filters may be set to — only the models and branches it holds. */
export const listWeaponFilterOptions = (): Promise<SecurityWeaponFilterOptionsDto> =>
  get<SecurityWeaponFilterOptionsDto>('/security/weapons/filter-options');

/** One weapon with its whole custody history. */
export const getWeapon = (id: string): Promise<SecurityWeaponDetailDto> =>
  get<SecurityWeaponDetailDto>(`/security/weapons/${id}`);

export const createWeapon = (body: CreateSecurityWeapon): Promise<SecurityWeaponDto> =>
  post<SecurityWeaponDto>('/security/weapons', body);

export const updateWeapon = (id: string, body: UpdateSecurityWeapon): Promise<SecurityWeaponDto> =>
  patch<SecurityWeaponDto>(`/security/weapons/${id}`, body);

/** Handing it over and taking it back are POSTs: each appends to the history, nothing is set. */
export const handOverWeapon = (
  id: string,
  body: HandOverSecurityWeapon,
): Promise<SecurityWeaponDto> => post<SecurityWeaponDto>(`/security/weapons/${id}/handover`, body);

export const returnWeapon = (id: string, body: ReturnSecurityWeapon): Promise<SecurityWeaponDto> =>
  post<SecurityWeaponDto>(`/security/weapons/${id}/return`, body);

export const deleteWeapon = (id: string): Promise<void> => del<void>(`/security/weapons/${id}`);

// ── «رخص السلاح» (SEC-3w) ────────────────────────────────────────────────────

export interface WeaponLicenceListParams {
  page: number;
  pageSize: number;
  sortBy: 'expiresAt' | 'createdAt';
  sortDir: 'asc' | 'desc';
  search?: string | undefined;
  ownership?: WeaponLicenseOwnership | undefined;
  kind?: WeaponLicenseKind | undefined;
  branchId?: string | undefined;
  /** The renewal queue: licences lapsing on or before this day. */
  expiringBefore?: string | undefined;
}

export const listWeaponLicences = (
  params: WeaponLicenceListParams,
): Promise<Paginated<SecurityWeaponLicenseDto>> =>
  getPage<SecurityWeaponLicenseDto>(`/security/weapon-licenses${buildQuery({ ...params })}`);

/** One holder's licences — the weapon section of their security file. */
export const listEmployeeWeaponLicences = (
  employeeId: string,
): Promise<SecurityWeaponLicenseDto[]> =>
  get<SecurityWeaponLicenseDto[]>(`/security/weapon-licenses/by-employee/${employeeId}`);

export const createWeaponLicence = (
  body: CreateSecurityWeaponLicense,
): Promise<SecurityWeaponLicenseDto> =>
  post<SecurityWeaponLicenseDto>('/security/weapon-licenses', body);

export const updateWeaponLicence = (
  id: string,
  body: UpdateSecurityWeaponLicense,
): Promise<SecurityWeaponLicenseDto> =>
  patch<SecurityWeaponLicenseDto>(`/security/weapon-licenses/${id}`, body);

export const deleteWeaponLicence = (id: string): Promise<void> =>
  del<void>(`/security/weapon-licenses/${id}`);

// ── «أوراق ترخيص مزاولة المهنة» (SEC-2a) ────────────────────────────────────────────────────────
//
// Generating one needs TWO grants — the letter's own `generate` and
// `securityEmployee.viewSensitive`, because the paper prints the national ID in full. The web does
// not police that (the server does); it hides the button from a reader who holds neither, so the
// refusal is not something a clerk discovers by pressing it.

export interface LicenceLetterListParams {
  page: number;
  pageSize: number;
  kind?: SecurityLicenceLetterKind | undefined;
  employeeId?: string | undefined;
}

export const listLicenceLetters = (
  params: LicenceLetterListParams,
): Promise<Paginated<SecurityLicenceLetterDto>> =>
  getPage<SecurityLicenceLetterDto>(`/security/licence-letters${buildQuery({ ...params })}`);

export const generateLicenceLetter = (
  body: GenerateSecurityLicenceLetter,
): Promise<SecurityLicenceLetterDto> =>
  post<SecurityLicenceLetterDto>('/security/licence-letters', body);

/**
 * The letter as a printable page.
 *
 * Fetched rather than linked: the endpoint is authenticated, and an `<a href>` carries no token.
 * The caller opens the tab first and writes this into it (`openPrintWindow` + `writePrintWindow`),
 * so the browser does not take the popup for one nobody asked for.
 */
export const getLicenceLetterHtml = (id: string): Promise<string> =>
  getText(`/security/licence-letters/${id}/print`);

// ── «رخص مزاولة المهنة» (SEC-2) ──────────────────────────────────────────────────────────────────

export interface ProfessionalLicenceListParams {
  page: number;
  pageSize: number;
  sortBy?: 'code' | 'expiresAt' | 'status' | undefined;
  sortDir?: 'asc' | 'desc' | undefined;
  search?: string | undefined;
  status?: ProfessionalLicenceStatus | undefined;
  kind?: ProfessionalLicenceKind | undefined;
  branchId?: string | undefined;
  /** The renewal queue: cycles lapsing on or before this Cairo day. */
  expiringBefore?: string | undefined;
}

export const listProfessionalLicences = (
  params: ProfessionalLicenceListParams,
): Promise<Paginated<SecurityProfessionalLicenceDto>> =>
  getPage<SecurityProfessionalLicenceDto>(
    `/security/professional-licences${buildQuery({ ...params })}`,
  );

/** One person's cycles, newest first — their file, and the history behind it. */
export const listEmployeeProfessionalLicences = (
  employeeId: string,
): Promise<SecurityProfessionalLicenceDto[]> =>
  get<SecurityProfessionalLicenceDto[]>(
    `/security/professional-licences/by-employee/${employeeId}`,
  );

export const openProfessionalLicence = (
  body: OpenSecurityProfessionalLicence,
): Promise<SecurityProfessionalLicenceDto> =>
  post<SecurityProfessionalLicenceDto>('/security/professional-licences', body);

export const updateProfessionalLicence = (
  id: string,
  body: UpdateSecurityProfessionalLicence,
): Promise<SecurityProfessionalLicenceDto> =>
  patch<SecurityProfessionalLicenceDto>(`/security/professional-licences/${id}`, body);

/** One step along the chain — the server checks it against the transition map. */
export const moveProfessionalLicence = (
  id: string,
  body: MoveSecurityProfessionalLicence,
): Promise<SecurityProfessionalLicenceDto> =>
  post<SecurityProfessionalLicenceDto>(`/security/professional-licences/${id}/move`, body);

// ── «مستندات الموظف» (SEC-4) ─────────────────────────────────────────────────────────────────────
//
// HR's hiring documents, read through the platform seam — there is no security-side store, which
// is the owner's decision D2 and the whole reason this surface is two calls and no list endpoint.
// A paper belongs to a PERSON, so both are addressed by employee id; the type key in the form says
// which paper.

export const getEmployeeDocuments = (employeeId: string): Promise<SecurityEmployeeDocumentsDto> =>
  get<SecurityEmployeeDocumentsDto>(`/security/employee-documents/${employeeId}`);

/**
 * File one missing paper.
 *
 * `FormData` and not JSON: the bytes travel with it. The server answers with the whole set as it
 * now stands, so the screen redraws from the response rather than refetching — and never holds a
 * stale `completed`, which decides whether the button is there at all.
 */
export const uploadEmployeeDocument = (
  employeeId: string,
  form: FormData,
): Promise<SecurityEmployeeDocumentsDto> =>
  upload<SecurityEmployeeDocumentsDto>(`/security/employee-documents/${employeeId}`, form);

// ── «نموذج اقارب طالب الترخيص» (SEC-2b) ──────────────────────────────────────────────────────────
//
// One form per person, so both calls are addressed by employee id and there is no list endpoint:
// a register of whose families the company holds is not a screen anybody asked for, and §4.1's
// posture is that this data is reached one licence applicant at a time.
//
// The national IDs arrive MASKED unless the reader holds `licenceRelatives.viewSensitive`. The web
// never unmasks anything — it prints what it was handed and the DTO says which it got.

export const getLicenceRelatives = (employeeId: string): Promise<SecurityLicenceRelativesDto> =>
  get<SecurityLicenceRelativesDto>(`/security/licence-relatives/${employeeId}`);

export const saveLicenceRelatives = (
  employeeId: string,
  body: SaveSecurityLicenceRelatives,
  licenceId?: string,
): Promise<SecurityLicenceRelativesDto> =>
  put<SecurityLicenceRelativesDto>(
    `/security/licence-relatives/${employeeId}${buildQuery(
      licenceId === undefined ? {} : { licenceId },
    )}`,
    body,
  );

/**
 * The form as a printable page.
 *
 * Fetched rather than linked, as the licence letters are: the endpoint is authenticated and an
 * `<a href>` carries no token. It also demands the sensitive key, so the button is hidden from a
 * reader who holds neither — a refusal is not something a clerk should discover by pressing.
 */
export const getLicenceRelativesHtml = (employeeId: string): Promise<string> =>
  getText(`/security/licence-relatives/${employeeId}/print`);

// ── The gate logs (SEC-5) ────────────────────────────────────────────────────────────────────────
//
// One row per movement, opened and closed — so the exit is a POST to the row that was opened, not
// a second create. `inside` and `out` are the two filters the owner's decisions turned into
// queries: «من بالداخل الآن» and «تحت الإصلاح» (§9 Q4, Q5).

export interface VisitorVisitListParams {
  page: number;
  pageSize: number;
  search?: string | undefined;
  branchId?: string | undefined;
  departmentId?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
  inside?: boolean | undefined;
  cardHeld?: boolean | undefined;
  sortBy?: 'serial' | 'enteredAt' | 'visitorName' | undefined;
  sortDir?: 'asc' | 'desc' | undefined;
}

export const listVisitorVisits = (
  params: VisitorVisitListParams,
): Promise<Paginated<SecurityVisitorVisitDto>> =>
  getPage<SecurityVisitorVisitDto>(`/security/visitor-visits${buildQuery({ ...params })}`);

export const openVisitorVisit = (
  body: OpenSecurityVisitorVisit,
): Promise<SecurityVisitorVisitDto> =>
  post<SecurityVisitorVisitDto>('/security/visitor-visits', body);

/** The second write of the one row — the visitor went out (§5.4). */
export const exitVisitorVisit = (
  id: string,
  body: CloseSecurityVisitorVisit,
): Promise<SecurityVisitorVisitDto> =>
  post<SecurityVisitorVisitDto>(`/security/visitor-visits/${id}/exit`, body);

export const updateVisitorVisit = (
  id: string,
  body: UpdateSecurityVisitorVisit,
): Promise<SecurityVisitorVisitDto> =>
  patch<SecurityVisitorVisitDto>(`/security/visitor-visits/${id}`, body);

export interface EquipmentMovementListParams {
  page: number;
  pageSize: number;
  search?: string | undefined;
  branchId?: string | undefined;
  departmentId?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
  direction?: EquipmentDirection | undefined;
  exitReason?: EquipmentExitReason | undefined;
  /** With `exitReason: 'repair'`, this IS «تحت الإصلاح» (§9 Q5). */
  out?: boolean | undefined;
  sortBy?: 'serial' | 'movedAt' | 'equipmentName' | undefined;
  sortDir?: 'asc' | 'desc' | undefined;
}

export const listEquipmentMovements = (
  params: EquipmentMovementListParams,
): Promise<Paginated<SecurityEquipmentMovementDto>> =>
  getPage<SecurityEquipmentMovementDto>(
    `/security/equipment-movements${buildQuery({ ...params })}`,
  );

export const openEquipmentMovement = (
  body: OpenSecurityEquipmentMovement,
): Promise<SecurityEquipmentMovementDto> =>
  post<SecurityEquipmentMovementDto>('/security/equipment-movements', body);

/** The machine came back — the same row, closed. */
export const returnEquipmentMovement = (
  id: string,
  body: CloseSecurityEquipmentMovement,
): Promise<SecurityEquipmentMovementDto> =>
  post<SecurityEquipmentMovementDto>(`/security/equipment-movements/${id}/return`, body);

// ── «المواقف الأمنية» (SEC-5b) ───────────────────────────────────────────────────────────────────
//
// The log that gave the seventh report a source (§9 Q2). The period filter reads WHEN IT HAPPENED,
// not when it was filed, which is why `from`/`to` are Cairo days over `occurredAt`.

export interface SecurityIncidentListParams {
  page: number;
  pageSize: number;
  search?: string | undefined;
  branchId?: string | undefined;
  kind?: SecurityIncidentKind | undefined;
  status?: SecurityIncidentStatus | undefined;
  from?: string | undefined;
  to?: string | undefined;
  sortBy?: 'serial' | 'occurredAt' | 'status' | undefined;
  sortDir?: 'asc' | 'desc' | undefined;
}

export const listSecurityIncidents = (
  params: SecurityIncidentListParams,
): Promise<Paginated<SecurityIncidentDto>> =>
  getPage<SecurityIncidentDto>(`/security/incidents${buildQuery({ ...params })}`);

export const openSecurityIncident = (body: OpenSecurityIncident): Promise<SecurityIncidentDto> =>
  post<SecurityIncidentDto>('/security/incidents', body);

export const updateSecurityIncident = (
  id: string,
  body: UpdateSecurityIncident,
): Promise<SecurityIncidentDto> => patch<SecurityIncidentDto>(`/security/incidents/${id}`, body);

/** One step along the three states — the server checks it against the transition map. */
export const moveSecurityIncident = (
  id: string,
  body: MoveSecurityIncident,
): Promise<SecurityIncidentDto> =>
  post<SecurityIncidentDto>(`/security/incidents/${id}/move`, body);

// ── «التقارير ولوحة المتابعة» (SEC-6) ────────────────────────────────────────────────────────────
//
// ONE CALL FOR THE WHOLE SCREEN. The owner's seven reports plus what the dashboard adds to them
// are ten counts over five collections, read together under one period and one scope — seven
// endpoints would be seven round trips to draw one page, and seven chances for the scope to be
// built differently on one of them.

export interface SecurityReportsParams {
  /** Cairo day. Both ends optional: a reader who names neither gets everything. */
  from?: string | undefined;
  to?: string | undefined;
  branchId?: string | undefined;
}

export const getSecurityReports = (params: SecurityReportsParams): Promise<SecurityReportsDto> =>
  get<SecurityReportsDto>(`/security/reports${buildQuery({ ...params })}`);

/** Each register's own import, because each has its own permission key. */
const IMPORT_PATH: Record<LicenceImportRegister, string> = {
  weapon: '/security/weapon-licenses/import',
  practice: '/security/professional-licences/import',
};

/**
 * Upload the ministry's sheets — as a preview, or for real.
 *
 * THE SAME `File` OBJECTS GO BOTH TIMES. The screen holds them between the preview and the apply
 * and posts them again rather than asking the server to keep them, so the run cannot differ from
 * the preview somebody agreed to and nothing of the sheet sits on the server in between.
 *
 * `decisions` is the operator's answers for the rows the matcher could not settle — what they
 * ticked. `branch` is the branch a sheet whose file name names none belongs to.
 */
export const importLicenceSheets = (
  register: LicenceImportRegister,
  files: readonly File[],
  opts: {
    apply: boolean;
    branch?: string | null;
    decisions?: readonly LicenceImportDecisionDto[];
  },
): Promise<LicenceImportReportDto> => {
  const form = new FormData();
  for (const file of files) form.append('files', file);
  // The harmless value is the default on the server too: only this exact word writes.
  if (opts.apply) form.append('apply', 'apply');
  if (opts.branch !== undefined && opts.branch !== null && opts.branch !== '') {
    form.append('branch', opts.branch);
  }
  if (opts.decisions !== undefined && opts.decisions.length > 0) {
    form.append('decisions', JSON.stringify(opts.decisions));
  }
  return upload<LicenceImportReportDto>(IMPORT_PATH[register], form);
};
