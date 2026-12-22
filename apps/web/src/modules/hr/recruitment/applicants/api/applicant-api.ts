// Applicants feature api/ surface (ADR-013): every backend call in one place. Uses the shared
// api-client (typed REST + multipart + silent refresh); the hooks in applicant-queries.ts wrap
// these in TanStack Query.
//
// I6 — the WORKFLOW acts (register, verify, withdraw, restore, move, reassign, return-to-stage)
// answer with the whole envelope. The ordinary audited edit (`PATCH /:id`), the attachments, the
// OCR call and the export are not workflow acts and are unchanged.
import {
  type ReassignPlacement,
  type ApplicantDto,
  type ApplicantSourceDto,
  type BulkApplicants,
  type BulkWorkflowResultDto,
  type ConfirmApplicantIdentity,
  type DownloadTicketDto,
  type FileCategoryDto,
  type FileDto,
  type OcrExtractNationalId,
  type OcrExtractionDto,
  type Paginated,
  type RegisterApplicant,
  type MoveApplicantToOffer,
  type RestoreApplicant,
  type ReturnToStage,
  type ReturnToStagePreviewDto,
  type ReturnToStageResultDto,
  type StageRef,
  type UpdateApplicant,
  type WithdrawApplicant,
  type WorkflowEnvelopeDto,
  type PurgeApplicant,
  type ApplicantPurgeReportDto,
} from '@ecms/contracts';
import {
  buildQuery,
  del,
  downloadBlob,
  downloadExport,
  fetchBlob,
  get,
  getPage,
  patch,
  post,
  postWorkflow,
  upload,
  type QueryParams,
} from '../../../../../shared/lib/api-client';

export type ApplicantListParams = QueryParams;

type ApplicantEnvelope = Promise<WorkflowEnvelopeDto<ApplicantDto>>;

export const listApplicants = (params: ApplicantListParams): Promise<Paginated<ApplicantDto>> =>
  getPage<ApplicantDto>(`/hr/applicants${buildQuery(params)}`);

export const getApplicant = (id: string): Promise<ApplicantDto> => get<ApplicantDto>(`/hr/applicants/${id}`);

export const registerApplicant = (body: RegisterApplicant): ApplicantEnvelope =>
  postWorkflow<ApplicantDto>('/hr/applicants', body);

export const updateApplicant = (id: string, body: UpdateApplicant): Promise<ApplicantDto> =>
  patch<ApplicantDto>(`/hr/applicants/${id}`, body);

export const verifyApplicantIdentity = (id: string, body: ConfirmApplicantIdentity): ApplicantEnvelope =>
  postWorkflow<ApplicantDto>(`/hr/applicants/${id}/verify-identity`, body);

export const withdrawApplicant = (id: string, body: WithdrawApplicant): ApplicantEnvelope =>
  postWorkflow<ApplicantDto>(`/hr/applicants/${id}/withdraw`, body);

/** Explicit HR move to the Job Offer stage (offer eligibility is never automatic). */
export const moveApplicantToOffer = (id: string, body: MoveApplicantToOffer): ApplicantEnvelope =>
  postWorkflow<ApplicantDto>(`/hr/applicants/${id}/move-to-offer`, body);

export const restoreApplicant = (id: string, body: RestoreApplicant): ApplicantEnvelope =>
  postWorkflow<ApplicantDto>(`/hr/applicants/${id}/restore`, body);

/**
 * «مسح نهائي» — erase the candidate from the recruitment cycle, permanently.
 *
 * NOT a workflow call, unlike everything around it: there is no envelope to come back to, because
 * the candidate whose state it would describe no longer exists. The code is typed back in the
 * body and the server refuses unless it matches, so an id alone cannot erase somebody.
 */
export const purgeApplicant = (
  id: string,
  body: PurgeApplicant,
): Promise<ApplicantPurgeReportDto> =>
  del<ApplicantPurgeReportDto>(`/hr/applicants/${id}/purge`, body);

/** RW2 — reassign Position and/or Branch (audited, reason mandatory). */
export const reassignApplicant = (id: string, body: ReassignPlacement): ApplicantEnvelope =>
  postWorkflow<ApplicantDto>(`/hr/applicants/${id}/reassign`, body);

export const bulkApplicants = (body: BulkApplicants): Promise<BulkWorkflowResultDto> =>
  post<BulkWorkflowResultDto>('/hr/applicants/bulk', body);

// ── Return to an earlier stage (RW13) ────────────────────────────────────────
// Two calls, deliberately: the preview answers "what would this do?" with the SAME resolution the
// act uses, so the confirmation dialog can never promise something different from what happens.

export const previewReturnToStage = (
  id: string,
  target: StageRef,
): Promise<ReturnToStagePreviewDto> =>
  get<ReturnToStagePreviewDto>(
    `/hr/applicants/${id}/return-to-stage/preview${buildQuery({
      kind: target.kind,
      refId: target.refId,
    })}`,
  );

/**
 * RW13 — the act itself. Its `data` is the PLAN (what it superseded, which attempt re-opened) with
 * the moved candidate inside it, so it is typed for what the server actually answers rather than
 * pretending to be an ordinary applicant response.
 */
export const returnApplicantToStage = (
  id: string,
  body: ReturnToStage,
): Promise<WorkflowEnvelopeDto<ReturnToStageResultDto>> =>
  postWorkflow<ReturnToStageResultDto>(`/hr/applicants/${id}/return-to-stage`, body);

export const ocrExtractNationalId = (body: OcrExtractNationalId): Promise<OcrExtractionDto> =>
  post<OcrExtractionDto>('/hr/applicants/ocr/national-id', body);

// Attachments (bytes via the applicant endpoints, which wire the Files service server-side).
export const listApplicantAttachments = (id: string): Promise<FileDto[]> =>
  get<FileDto[]>(`/hr/applicants/${id}/attachments`);

export const addApplicantAttachment = (id: string, form: FormData): Promise<FileDto> =>
  upload<FileDto>(`/hr/applicants/${id}/attachments`, form);

export const removeApplicantAttachment = (id: string, fileId: string): Promise<void> =>
  del<void>(`/hr/applicants/${id}/attachments/${fileId}`);

/** A URL for an attachment's bytes, usable by <img>, a new tab or a download link. */
export const fileDownloadTicket = async (fileId: string): Promise<DownloadTicketDto> => {
  // Read through HR (`/hr/recruitment-files`), not the platform-wide `file.download` that HR
  // roles do not hold. The bytes become a same-origin object URL, which an <img>, a new tab and a
  // download link all accept exactly as they accepted the signed link.
  const blob = await fetchBlob(`/hr/recruitment-files/${fileId}/content`);
  return { url: URL.createObjectURL(blob), expiresAt: new Date(Date.now() + 3_600_000).toISOString() };
};

/**
 * SAVE a recruitment file, one press, no new tab — for the files a person wants on their disk
 * rather than on their screen (a batch's official list, its export archive).
 *
 * NOT `fileDownloadTicket` + `window.open`, which is what the batch screen did and why neither
 * button appeared to do anything. Two independent reasons, both already paid for elsewhere in this
 * codebase: a window opened AFTER the bytes arrive no longer follows the press that asked for it,
 * so a pop-up blocker refuses it (`compliance/components/file-bits.tsx`); and `window.open` with
 * `noopener` returns `null` whether or not it was refused, so the refusal cannot even be detected
 * (`it/components/useAssetLabels.ts`). Nothing throws in either case, so the screen's own «تعذّر
 * فتح الملف» never showed and the press was silent.
 *
 * A download anchor needs no window and no surviving gesture, so neither failure is reachable from
 * here: whatever the browser's pop-up setting, the file is saved.
 */
export const downloadRecruitmentFile = (fileId: string, filename: string): Promise<void> =>
  downloadBlob(`/hr/recruitment-files/${fileId}/content`, filename);

// Reference data.
export const listApplicantSources = (): Promise<Paginated<ApplicantSourceDto>> =>
  getPage<ApplicantSourceDto>(`/hr/applicant-sources${buildQuery({ active: true, pageSize: 100 })}`);

export const listFileCategories = (): Promise<Paginated<FileCategoryDto>> =>
  getPage<FileCategoryDto>(`/platform/file-categories${buildQuery({ pageSize: 100 })}`);

/** Upload a raw file to the platform Files service (used by the OCR flow to obtain a fileId). */
/**
 * One National-ID card photograph, filed by HR's own endpoint.
 *
 * NOT `POST /platform/files`, which needs `file.create`, and no category id in the body, because
 * finding the category needed `file.view`. An HR role holds neither — so the generic route gave
 * them an empty category list and the screen blamed a missing category. This route needs only
 * `applicant.create`, the same key registering an applicant needs, and resolves the category
 * server-side.
 */
export const uploadNationalIdCardScan = (form: FormData): Promise<{ fileId: string }> =>
  upload<{ fileId: string }>('/hr/applicants/national-id-card/upload', form);

/** Export the current filtered set as CSV (paging/search are ignored server-side). */
export const exportApplicantsCsv = (params: ApplicantListParams): Promise<void> =>
  downloadExport(
    `/hr/applicants/export${buildQuery(params)}`,
    `applicants-${new Date().toISOString().slice(0, 10)}.csv`,
  );
