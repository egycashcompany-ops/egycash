// Evaluation-batches feature api/ surface (ADR-013). Every backend call in one place, through the
// shared api-client; the hooks in evaluation-batch-queries.ts wrap these in TanStack Query.
// Endpoints match the backend contract exactly (/hr/evaluation-batches).
import {
  type AddBatchItems,
  type BatchCandidateDto,
  type BulkBatchItems,
  type BulkWorkflowResultDto,
  type BulkEvaluationBatches,
  type CancelEvaluationBatch,
  type CloseEvaluationBatch,
  type ReopenEvaluationBatch,
  type CreateEvaluationBatch,
  type DecideBatchItem,
  type BatchManualEntryActivityDto,
  type BatchMissingCardsDto,
  type EvaluationBatchDto,
  type EvaluationBatchSummaryDto,
  type IssueEvaluationBatch,
  type Paginated,
  type SetBatchItemAddress,
  type SetBatchItemMotherName,
  type UpdateEvaluationBatch,
  type VoidBatchItem,
  type WorkflowEnvelopeDto,
} from '@ecms/contracts';
import {
  api,
  buildQuery,
  del,
  fetchBlob,
  get,
  getPage,
  patch,
  patchWorkflow,
  post,
  postWorkflow,
  upload,
  type QueryParams,
} from '../../../../../shared/lib/api-client';

export type BatchListParams = QueryParams;

/**
 * I6 — the acts that name ONE candidate answer with the workflow envelope. The batch-LEVEL acts
 * (create, add/remove members, issue, upload results, close, cancel) span every candidate in the
 * batch, so there is no single workflow state to report and they answer with the batch alone.
 */
type BatchItemEnvelope = Promise<WorkflowEnvelopeDto<EvaluationBatchDto>>;

export const listEvaluationBatches = (
  params: BatchListParams,
): Promise<Paginated<EvaluationBatchSummaryDto>> =>
  getPage<EvaluationBatchSummaryDto>(`/hr/evaluation-batches${buildQuery(params)}`);

export const getEvaluationBatch = (id: string): Promise<EvaluationBatchDto> =>
  get<EvaluationBatchDto>(`/hr/evaluation-batches/${id}`);

/**
 * «معاينة الكشف» — the list or cards PDF as it would print NOW. Null when the part has nothing to
 * print (204). The bytes only ever reach the view-only preview; they are never saved.
 */
export const fetchEvaluationBatchPreview = async (
  id: string,
  part: 'list' | 'cards',
): Promise<ArrayBuffer | null> => {
  const blob = await fetchBlob(`/hr/evaluation-batches/${id}/preview?part=${part}`);
  return blob.size === 0 ? null : blob.arrayBuffer();
};

/**
 * The selection pool for "Generate batch" — applicants waiting at the phase, not already batched,
 * newest first; with a range, only those who started waiting inside it (ISO instants).
 */
export const listBatchCandidates = (
  phaseId: string,
  branchId?: string,
  range: { createdFrom?: string; createdTo?: string } = {},
): Promise<BatchCandidateDto[]> =>
  get<BatchCandidateDto[]>(
    `/hr/evaluation-batches/candidates${buildQuery({
      phaseId,
      branchId,
      createdFrom: range.createdFrom,
      createdTo: range.createdTo,
      limit: 500,
    })}`,
  );

export const createEvaluationBatch = (body: CreateEvaluationBatch): Promise<EvaluationBatchDto> =>
  post<EvaluationBatchDto>('/hr/evaluation-batches', body);

export const updateEvaluationBatch = (
  id: string,
  body: UpdateEvaluationBatch,
): Promise<EvaluationBatchDto> => patch<EvaluationBatchDto>(`/hr/evaluation-batches/${id}`, body);

export const addBatchItems = (id: string, body: AddBatchItems): Promise<EvaluationBatchDto> =>
  post<EvaluationBatchDto>(`/hr/evaluation-batches/${id}/items`, body);

export const removeBatchItem = (
  id: string,
  applicantId: string,
  version: number,
): Promise<EvaluationBatchDto> =>
  api<EvaluationBatchDto>(`/hr/evaluation-batches/${id}/items/${applicantId}`, {
    method: 'DELETE',
    body: JSON.stringify({ version }),
  });

/** The mother's name on ONE member's security-check form; the applicant record is not changed. */
export const setBatchItemMotherName = (
  id: string,
  applicantId: string,
  body: SetBatchItemMotherName,
): Promise<EvaluationBatchDto> =>
  patch<EvaluationBatchDto>(`/hr/evaluation-batches/${id}/items/${applicantId}/mother-name`, body);

/** «بيانات ناقصة» — a member's address, saved on the applicant file and this batch item. */
export const setBatchItemAddress = (
  id: string,
  applicantId: string,
  body: SetBatchItemAddress,
): Promise<EvaluationBatchDto> =>
  patch<EvaluationBatchDto>(
    '/hr/evaluation-batches/' + id + '/items/' + applicantId + '/address',
    body,
  );

export const issueEvaluationBatch = (
  id: string,
  body: IssueEvaluationBatch,
): Promise<EvaluationBatchDto> =>
  post<EvaluationBatchDto>(`/hr/evaluation-batches/${id}/issue`, body);

/** Re-request the package build after a failure (RW8b — retryable from the UI). */
export const retryBatchPackage = (id: string): Promise<EvaluationBatchDto> =>
  post<EvaluationBatchDto>(`/hr/evaluation-batches/${id}/package/retry`, {});

export const uploadBatchResult = (
  id: string,
  file: File,
  version: number,
  opts: { note?: string; applicantId?: string } = {},
): Promise<EvaluationBatchDto> => {
  const form = new FormData();
  form.append('file', file);
  form.append('version', String(version));
  if (opts.note !== undefined && opts.note.trim() !== '') form.append('note', opts.note.trim());
  if (opts.applicantId !== undefined) form.append('applicantId', opts.applicantId);
  return upload<EvaluationBatchDto>(`/hr/evaluation-batches/${id}/results`, form);
};

export const decideBatchItem = (
  id: string,
  applicantId: string,
  body: DecideBatchItem,
): BatchItemEnvelope =>
  patchWorkflow<EvaluationBatchDto>(
    `/hr/evaluation-batches/${id}/items/${applicantId}/decision`,
    body,
  );

export const voidBatchItem = (
  id: string,
  applicantId: string,
  body: VoidBatchItem,
): BatchItemEnvelope =>
  postWorkflow<EvaluationBatchDto>(`/hr/evaluation-batches/${id}/items/${applicantId}/void`, body);

export const bulkBatchItems = (id: string, body: BulkBatchItems): Promise<BulkWorkflowResultDto> =>
  post<BulkWorkflowResultDto>(`/hr/evaluation-batches/${id}/items/bulk`, body);

export const closeEvaluationBatch = (
  id: string,
  body: CloseEvaluationBatch,
): Promise<EvaluationBatchDto> =>
  post<EvaluationBatchDto>(`/hr/evaluation-batches/${id}/close`, body);

/** «إرجاع إلى مسودة» — an issued batch back to draft (Super Admin only). */
export const reopenEvaluationBatch = (
  id: string,
  body: ReopenEvaluationBatch,
): Promise<EvaluationBatchDto> =>
  post<EvaluationBatchDto>(`/hr/evaluation-batches/${id}/reopen`, body);

export const cancelEvaluationBatch = (
  id: string,
  body: CancelEvaluationBatch,
): Promise<EvaluationBatchDto> =>
  post<EvaluationBatchDto>(`/hr/evaluation-batches/${id}/cancel`, body);

export const bulkEvaluationBatches = (
  body: BulkEvaluationBatches,
): Promise<BulkWorkflowResultDto> =>
  post<BulkWorkflowResultDto>('/hr/evaluation-batches/bulk', body);

/** The fields of a person added by hand to one security-check list. */
export interface ManualEntryInput {
  name: string;
  position: string;
  nationalId: string;
  address: string;
  motherName: string;
}

/** Add a person to THIS list only (multipart: `file` = the front of their national-ID card). */
export const addBatchManualEntry = (
  id: string,
  input: ManualEntryInput,
  card: File | null,
  version: number,
): Promise<EvaluationBatchDto> => {
  const form = new FormData();
  form.append('name', input.name.trim());
  if (input.position.trim() !== '') form.append('position', input.position.trim());
  form.append('nationalId', input.nationalId.trim());
  form.append('address', input.address.trim());
  form.append('motherName', input.motherName.trim());
  form.append('version', String(version));
  if (card !== null) form.append('file', card);
  return upload<EvaluationBatchDto>(`/hr/evaluation-batches/${id}/manual-entries`, form);
};

export const removeBatchManualEntry = (
  id: string,
  entryId: string,
  version: number,
): Promise<EvaluationBatchDto> =>
  del<EvaluationBatchDto>(`/hr/evaluation-batches/${id}/manual-entries/${entryId}`, { version });

/** «السجل» of the hand-added list: who added, removed or opened the card of whom, newest first. */
export const getBatchManualEntryActivity = (id: string): Promise<BatchManualEntryActivityDto[]> =>
  get<BatchManualEntryActivityDto[]>(`/hr/evaluation-batches/${id}/manual-entries/activity`);

/** «بيانات ناقصة» on a security check: the members with no National-ID card front on file. */
export const getBatchMissingCards = (id: string): Promise<BatchMissingCardsDto> =>
  get<BatchMissingCardsDto>(`/hr/evaluation-batches/${id}/missing-cards`);

/** «تصحيح الصورة»: what the reader made of the card photo picked in «إضافة شخص للكشف». */
export type BatchCardCutAnswer =
  | { status: 'found'; imageBase64: string; side: 'front' | 'back'; notWhole: boolean }
  | { status: 'notFound' | 'unavailable' };

/** Sends the picked card photo to be cut out and stood upright. Nothing is saved on the server. */
export const cutBatchManualCard = (id: string, card: File): Promise<BatchCardCutAnswer> => {
  const form = new FormData();
  form.append('file', card);
  return upload<BatchCardCutAnswer>(`/hr/evaluation-batches/${id}/manual-entries/card-cut`, form);
};
