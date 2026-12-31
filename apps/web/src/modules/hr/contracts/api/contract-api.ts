// Contracts api/ surface (ADR-013). Endpoints mirror the backend contract exactly
// (frozen design §3): contracts lifecycle, versioned templates, the types catalog and
// the server-owned variable catalog. Document HTML rides outside the JSON envelope.
import {
  HIRING_PAPER_SETTING_PLACEHOLDERS,
  type AddContractAttachment,
  type CandidateBulkPersonDto,
  type EmployeeBulkPersonDto,
  type RenderEmployeeBulk,
  type RenderEmployeeBulkDto,
  type CandidateCodeCheckDto,
  type CandidateDraftDto,
  type LastEmployeeCodeDto,
  type HireCandidateDto,
  type JobPapersDto,
  type UpdateJobPapers,
  type InsuranceJobTitlesDto,
  type UpdateInsuranceJobTitle,
  type RenderCandidateBulk,
  type RenderCandidateBulkDto,
  type RenderCandidatePapers,
  type RenderCandidatePapersDto,
  type UpdateCandidateDraft,
  type AmendOrRenewContract,
  type CloneContractTemplate,
  type ContractBrandingDto,
  type ContractDto,
  type ContractPreviewDto,
  type ContractTemplateDto,
  type ContractTypeDto,
  type ContractVariableDto,
  type ContractVariableIssueDto,
  type CreateContract,
  type CreateContractTemplate,
  type CreateContractType,
  type DecideContractApproval,
  type DownloadTicketDto,
  type EmployeePapersDto,
  type PreviewEmployeePaperDto,
  type UpdateEmployeePaperValues,
  type HiringPackDto,
  type PaperCopies,
  type HiringPaperSettingsDto,
  type Paginated,
  type PreviewContract,
  type SaveHiringPaperSettingsInput,
  type SignContractBlock,
  type TerminateContract,
  type UpdateContractBranding,
  type UpdateContractDraft,
  type UpdateContractTemplate,
  type UpdateContractType,
} from '@ecms/contracts';
import { api, buildQuery, get, getPage, getText, patch, post, put, upload,
  type QueryParams,
} from '../../../../shared/lib/api-client';

export type ContractListParams = QueryParams;

/** UI state keeps overrides as a record; the wire carries PAIRS (dotted keys would be
 *  stripped from a keyed record by the server's mongo-sanitize middleware). */
export const toOverridePairs = (record: Record<string, string>): { key: string; value: string }[] =>
  Object.entries(record).map(([key, value]) => ({ key, value }));

// ── Contracts ───────────────────────────────────────────────────────────────
export const listContracts = (params: ContractListParams): Promise<Paginated<ContractDto>> =>
  getPage<ContractDto>(`/hr/contracts${buildQuery(params)}`);
export const getContract = (id: string): Promise<ContractDto> => get<ContractDto>(`/hr/contracts/${id}`);
export const createContract = (body: CreateContract): Promise<ContractDto> =>
  post<ContractDto>('/hr/contracts', body);
export const previewContract = (body: PreviewContract): Promise<ContractPreviewDto> =>
  post<ContractPreviewDto>('/hr/contracts/preview', body);
export const updateContractDraft = (id: string, body: UpdateContractDraft): Promise<ContractDto> =>
  patch<ContractDto>(`/hr/contracts/${id}`, body);
export const deleteContractDraft = (id: string): Promise<void> =>
  api<void>(`/hr/contracts/${id}`, { method: 'DELETE' });
export const submitContract = (id: string, version: number): Promise<ContractDto> =>
  post<ContractDto>(`/hr/contracts/${id}/submit`, { version });
export const decideContractApproval = (id: string, body: DecideContractApproval): Promise<ContractDto> =>
  post<ContractDto>(`/hr/contracts/${id}/approval`, body);
export const generateContract = (id: string, version: number): Promise<ContractDto> =>
  post<ContractDto>(`/hr/contracts/${id}/generate`, { version });
export const retryContractPdf = (id: string, version: number): Promise<ContractDto> =>
  post<ContractDto>(`/hr/contracts/${id}/generate/retry`, { version });
export const signContractBlock = (id: string, body: SignContractBlock): Promise<ContractDto> =>
  post<ContractDto>(`/hr/contracts/${id}/sign`, body);
export const amendContract = (id: string, body: AmendOrRenewContract): Promise<ContractDto> =>
  post<ContractDto>(`/hr/contracts/${id}/amend`, body);
export const renewContract = (id: string, body: AmendOrRenewContract): Promise<ContractDto> =>
  post<ContractDto>(`/hr/contracts/${id}/renew`, body);
export const terminateContract = (id: string, body: TerminateContract): Promise<ContractDto> =>
  post<ContractDto>(`/hr/contracts/${id}/terminate`, body);
export const archiveContract = (id: string, version: number): Promise<ContractDto> =>
  post<ContractDto>(`/hr/contracts/${id}/archive`, { version });

// Attachments (bytes via the platform Files service; multipart on the module route).
export const addContractAttachment = (id: string, body: AddContractAttachment & { version: number }): Promise<ContractDto> =>
  post<ContractDto>(`/hr/contracts/${id}/attachments`, body);
export const uploadContractAttachment = (
  id: string,
  fields: { category: string; label: string; version: number },
  file: File,
): Promise<ContractDto> => {
  const form = new FormData();
  form.append('category', fields.category);
  form.append('label', fields.label);
  form.append('version', String(fields.version));
  form.append('file', file);
  return upload<ContractDto>(`/hr/contracts/${id}/attachments/upload`, form);
};
export const removeContractAttachment = (id: string, attachmentId: string, version: number): Promise<ContractDto> =>
  api<ContractDto>(`/hr/contracts/${id}/attachments/${attachmentId}`, {
    method: 'DELETE',
    body: JSON.stringify({ version }),
  });

// Exports (audited server-side under contract.print).
export const contractDocumentHtml = (id: string): Promise<string> => getText(`/hr/contracts/${id}/document`);
/**
 * «مستندات التعيين» (A27): the employee's contract (made if missing) and every form for the job.
 * `approve` — «اعتماد وطباعة»: the contract is approved on the way.
 */
export const hiringPack = (
  employeeId: string,
  keys?: string[],
  copies: PaperCopies = [],
  approve = false,
): Promise<HiringPackDto> =>
  post<HiringPackDto>(
    '/hr/contracts/hiring-pack',
    keys === undefined ? { employeeId } : { employeeId, keys, copies, ...(approve ? { approve } : {}) },
  );
/** A28 — the employee's «طباعة العقد والمستندات» tab: their job's papers and their contract. */
export const employeePapers = (employeeId: string): Promise<EmployeePapersDto> =>
  get<EmployeePapersDto>(`/hr/contracts/employee-papers/${employeeId}`);
/** «تعديل» — the values typed in for the employee's papers, the whole list each time. */
export const saveEmployeePaperValues = (employeeId: string, body: UpdateEmployeePaperValues): Promise<EmployeePapersDto> =>
  patch<EmployeePapersDto>(`/hr/contracts/employee-papers/${employeeId}/values`, body);
/** One of the employee's papers as it would print now. */
export const previewEmployeePaper = (employeeId: string, key: string): Promise<PreviewEmployeePaperDto> =>
  post<PreviewEmployeePaperDto>(`/hr/contracts/employee-papers/${employeeId}/preview`, { key });

// ── A28 — «عقد جديد» for a candidate, before the hire ─────────────────────────
export const openCandidate = (offerId: string): Promise<CandidateDraftDto> =>
  post<CandidateDraftDto>(`/hr/contracts/candidates/${offerId}/open`, {});
export const lastEmployeeCode = (): Promise<LastEmployeeCodeDto> =>
  get<LastEmployeeCodeDto>('/hr/contracts/candidates/last-code');
export const checkCandidateCode = (offerId: string, code: string): Promise<CandidateCodeCheckDto> =>
  get<CandidateCodeCheckDto>(`/hr/contracts/candidates/${offerId}/code-check?code=${encodeURIComponent(code)}`);
export const updateCandidate = (offerId: string, body: UpdateCandidateDraft): Promise<CandidateDraftDto> =>
  patch<CandidateDraftDto>(`/hr/contracts/candidates/${offerId}`, body);
export const renderCandidate = (offerId: string, body: RenderCandidatePapers): Promise<RenderCandidatePapersDto> =>
  post<RenderCandidatePapersDto>(`/hr/contracts/candidates/${offerId}/render`, body);
export const bulkOpenCandidates = (offerIds: string[]): Promise<CandidateBulkPersonDto[]> =>
  post<CandidateBulkPersonDto[]>('/hr/contracts/candidates/bulk/open', { offerIds });
export const bulkRenderCandidates = (body: RenderCandidateBulk): Promise<RenderCandidateBulkDto> =>
  post<RenderCandidateBulkDto>('/hr/contracts/candidates/bulk/render', body);
/** «المعينون» — the same «طباعة لكل المحدد», for people already employed. */
export const bulkOpenEmployees = (employeeIds: string[]): Promise<EmployeeBulkPersonDto[]> =>
  post<EmployeeBulkPersonDto[]>('/hr/contracts/employees/bulk/open', { employeeIds });
export const bulkRenderEmployees = (body: RenderEmployeeBulk): Promise<RenderEmployeeBulkDto> =>
  post<RenderEmployeeBulkDto>('/hr/contracts/employees/bulk/render', body);
export const getInsuranceJobTitles = (): Promise<InsuranceJobTitlesDto> =>
  get<InsuranceJobTitlesDto>('/hr/contracts/insurance-job-titles');
export const saveInsuranceJobTitle = (jobTitleId: string, body: UpdateInsuranceJobTitle): Promise<InsuranceJobTitlesDto> =>
  patch<InsuranceJobTitlesDto>(`/hr/contracts/insurance-job-titles/${jobTitleId}`, body);
export const getJobPapers = (): Promise<JobPapersDto> => get<JobPapersDto>('/hr/contracts/job-papers');
export const saveJobPapers = (body: UpdateJobPapers): Promise<JobPapersDto> =>
  patch<JobPapersDto>('/hr/contracts/job-papers', body);
export const hireCandidate = (offerId: string, version: number): Promise<HireCandidateDto> =>
  post<HireCandidateDto>(`/hr/contracts/candidates/${offerId}/hire`, { version });
export const contractPdfTicket = (id: string): Promise<{ ready: boolean; ticket: DownloadTicketDto | null }> =>
  get<{ ready: boolean; ticket: DownloadTicketDto | null }>(`/hr/contracts/${id}/pdf`);

// ── Variable catalog (D5) ───────────────────────────────────────────────────
export const listContractVariables = (): Promise<ContractVariableDto[]> =>
  get<ContractVariableDto[]>('/hr/contracts/variables');

// ── Types catalog ───────────────────────────────────────────────────────────
export const listContractTypes = (): Promise<ContractTypeDto[]> => get<ContractTypeDto[]>('/hr/contract-types');
export const createContractType = (body: CreateContractType): Promise<ContractTypeDto> =>
  post<ContractTypeDto>('/hr/contract-types', body);
export const updateContractType = (id: string, body: UpdateContractType): Promise<ContractTypeDto> =>
  patch<ContractTypeDto>(`/hr/contract-types/${id}`, body);

// ── Templates (latest per key; the version chain via /keys/:key/versions) ───
export const listContractTemplates = (): Promise<ContractTemplateDto[]> =>
  get<ContractTemplateDto[]>('/hr/contract-templates');
export const listTemplateVersions = (key: string): Promise<ContractTemplateDto[]> =>
  get<ContractTemplateDto[]>(`/hr/contract-templates/keys/${key}/versions`);
export const getContractTemplate = (id: string): Promise<ContractTemplateDto> =>
  get<ContractTemplateDto>(`/hr/contract-templates/${id}`);
export const createContractTemplate = (body: CreateContractTemplate): Promise<ContractTemplateDto> =>
  post<ContractTemplateDto>('/hr/contract-templates', body);
export const updateContractTemplate = (id: string, body: UpdateContractTemplate): Promise<ContractTemplateDto> =>
  patch<ContractTemplateDto>(`/hr/contract-templates/${id}`, body);
export const publishContractTemplate = (id: string, version: number): Promise<ContractTemplateDto> =>
  post<ContractTemplateDto>(`/hr/contract-templates/${id}/publish`, { version });
export const cloneContractTemplate = (id: string, body: CloneContractTemplate): Promise<ContractTemplateDto> =>
  post<ContractTemplateDto>(`/hr/contract-templates/${id}/clone`, body);
export const archiveContractTemplate = (id: string, version: number): Promise<ContractTemplateDto> =>
  post<ContractTemplateDto>(`/hr/contract-templates/${id}/archive`, { version });

// ── Branding profile (A24) ──────────────────────────────────────────────────
export const getContractBranding = (): Promise<ContractBrandingDto> =>
  get<ContractBrandingDto>('/hr/contract-templates/branding');
export const updateContractBranding = (body: UpdateContractBranding): Promise<ContractBrandingDto> =>
  patch<ContractBrandingDto>('/hr/contract-templates/branding', body);
export const uploadContractBrandingLogo = (file: File): Promise<ContractBrandingDto> => {
  const form = new FormData();
  form.append('file', file);
  return upload<ContractBrandingDto>('/hr/contract-templates/branding/logo', form);
};

// ── «بيانات الشركة في أوراق التعيين» (A29) ──────────────────────────────────
export const HIRING_PAPER_SETTINGS_PATH = '/hr/contract-templates/hiring-paper-settings';
export const getHiringPaperSettings = (): Promise<HiringPaperSettingsDto> =>
  get<HiringPaperSettingsDto>(HIRING_PAPER_SETTINGS_PATH);
/** The whole set, with the version the card read (none before the first save). */
export const saveHiringPaperSettings = (body: SaveHiringPaperSettingsInput): Promise<HiringPaperSettingsDto> =>
  put<HiringPaperSettingsDto>(HIRING_PAPER_SETTINGS_PATH, body);

/**
 * A29 — one of the company's facts (`source: 'company'`, all `company.*`): never typed per person,
 * so no screen offers it among the values to type. The prefix answers before the catalog loads.
 */
export const isCompanyVariable = (key: string, catalog?: readonly ContractVariableDto[]): boolean =>
  key.startsWith('company.') || catalog?.find((entry) => entry.key === key)?.source === 'company';

/** A29 — an issue about a fact kept in «بيانات الشركة في أوراق التعيين» (shown in its own words). */
export const isPaperSettingIssue = (issue: Pick<ContractVariableIssueDto, 'placeholder'>): boolean =>
  HIRING_PAPER_SETTING_PLACEHOLDERS.includes(issue.placeholder);
