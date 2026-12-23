// The requests for quotation's calls (ADR-013; P3 plan §4.1), one typed function per endpoint
// `apps/api/src/modules/administration/procurement/rfqs/rfq.routes.ts` serves for the register,
// the record, a draft and its acts, the printed papers, the quotations (P3.W2), their comparison and
// its export, the award and its signed copy. No RFQ and no quotation is deleted: each ends in a terminal status.
//
// Every write answers the document it wrote, with this reader's acts, so a screen that wrote it
// holds its new version and what it may do next — except to a caller who may write and not read,
// the create's and the recording's included: the API answers 204 with no body, which these calls
// hand back as `undefined`. The print is a POST that writes nothing, so it always answers its
// paper; and an upload files a document no record shows yet, so it always answers the file.
import {
  type AdministrationQuotationDto,
  type AdministrationQuotationUploadDto,
  type AdministrationRfqComparisonDto,
  type AdministrationRfqDetailDto,
  type AdministrationRfqDto,
  type AdministrationRfqPaperDto,
  type AwardAdministrationRfq,
  type CancelAdministrationRfq,
  type CloseAdministrationRfqBidding,
  type CreateAdministrationQuotation,
  type CreateAdministrationRfq,
  type IssueAdministrationRfq,
  type Paginated,
  type PrintAdministrationRfq,
  type UpdateAdministrationQuotation,
  type UpdateAdministrationRfq,
  type WithdrawAdministrationQuotation,
} from '@ecms/contracts';
import {
  buildQuery,
  del,
  downloadExport,
  fetchBlob,
  get,
  getPage,
  patch,
  post,
  upload,
} from '../../../shared/lib/api-client';
import { type AdministrationListParams } from './catalog-api';

/** One page of the register — page, page size, status and search only, newest first. */
export const listRfqs = (
  params: AdministrationListParams,
): Promise<Paginated<AdministrationRfqDto>> =>
  getPage<AdministrationRfqDto>(`/administration/rfqs${buildQuery(params)}`);

/** One RFQ's record, with the acts this reader sees on it. */
export const getRfq = (id: string): Promise<AdministrationRfqDetailDto> =>
  get<AdministrationRfqDetailDto>(`/administration/rfqs/${id}`);

/** A draft on the caller's own branch; `undefined` when they may create but not read (204). */
export const createRfq = (
  body: CreateAdministrationRfq,
): Promise<AdministrationRfqDetailDto | undefined> =>
  post<AdministrationRfqDetailDto | undefined>('/administration/rfqs', body);

/** A draft's edit; `undefined` on the create's 204, for the same caller. */
export const updateRfq = (
  id: string,
  body: UpdateAdministrationRfq,
): Promise<AdministrationRfqDetailDto | undefined> =>
  patch<AdministrationRfqDetailDto | undefined>(`/administration/rfqs/${id}`, body);

/** The issue, where the RFQ takes its number; `undefined` on the same 204. */
export const issueRfq = (
  id: string,
  body: IssueAdministrationRfq,
): Promise<AdministrationRfqDetailDto | undefined> =>
  post<AdministrationRfqDetailDto | undefined>(`/administration/rfqs/${id}/issue`, body);

/** The bidding's close, once the response time has come; `undefined` on the same 204. */
export const closeRfqBidding = (
  id: string,
  body: CloseAdministrationRfqBidding,
): Promise<AdministrationRfqDetailDto | undefined> =>
  post<AdministrationRfqDetailDto | undefined>(`/administration/rfqs/${id}/close-bidding`, body);

/** The cancel, from a draft, an issued or an evaluated RFQ; `undefined` on the same 204. */
export const cancelRfq = (
  id: string,
  body: CancelAdministrationRfq,
): Promise<AdministrationRfqDetailDto | undefined> =>
  post<AdministrationRfqDetailDto | undefined>(`/administration/rfqs/${id}/cancel`, body);

/**
 * A paper by its kind, under the record's own read (P3 plan §8.2): one invited supplier's copy of
 * the request, or the award sheet. Its fields only, and nothing is written.
 */
export const printRfq = <TBody extends PrintAdministrationRfq>(
  id: string,
  body: TBody,
): Promise<Extract<AdministrationRfqPaperDto, { kind: TBody['kind'] }>> =>
  post<Extract<AdministrationRfqPaperDto, { kind: TBody['kind'] }>>(
    `/administration/rfqs/${id}/print`,
    body,
  );

// ── The quotations — «عروض الأسعار» (P3.W2; P3 plan §4.1, §4.3) ──────────────

/** Every quotation of an RFQ, the withdrawn ones too, oldest first; not paged. */
export const listQuotations = (rfqId: string): Promise<AdministrationQuotationDto[]> =>
  get<AdministrationQuotationDto[]>(`/administration/rfqs/${rfqId}/quotations`);

/** One supplier's quotation, naming a file uploaded before it; `undefined` on the create's 204. */
export const recordQuotation = (
  rfqId: string,
  body: CreateAdministrationQuotation,
): Promise<AdministrationQuotationDto | undefined> =>
  post<AdministrationQuotationDto | undefined>(`/administration/rfqs/${rfqId}/quotations`, body);

/**
 * A quotation's file, before its quotation is recorded. The file part alone: the route's fields are
 * strict and none, so a second field is refused.
 */
export const uploadQuotationFile = (
  rfqId: string,
  file: File,
): Promise<AdministrationQuotationUploadDto> => {
  const form = new FormData();
  form.append('file', file);
  return upload<AdministrationQuotationUploadDto>(
    `/administration/rfqs/${rfqId}/quotations/file`,
    form,
  );
};

/** A quotation's edit, while bidding is open; `undefined` on the same 204. */
export const updateQuotation = (
  rfqId: string,
  quotationId: string,
  body: UpdateAdministrationQuotation,
): Promise<AdministrationQuotationDto | undefined> =>
  patch<AdministrationQuotationDto | undefined>(
    `/administration/rfqs/${rfqId}/quotations/${quotationId}`,
    body,
  );

export interface ReplaceQuotationFileInput {
  rfqId: string;
  quotationId: string;
  file: File;
  version: number;
}

/** Another file in the quotation's place, with the quotation's version; `undefined` on the 204. */
export const replaceQuotationFile = ({
  rfqId,
  quotationId,
  file,
  version,
}: ReplaceQuotationFileInput): Promise<AdministrationQuotationDto | undefined> => {
  const form = new FormData();
  form.append('file', file);
  form.append('version', String(version));
  return upload<AdministrationQuotationDto | undefined>(
    `/administration/rfqs/${rfqId}/quotations/${quotationId}/file`,
    form,
  );
};

/** A quotation's file, under the record's own read; opening it writes nothing (P3Q-6). */
export const fetchQuotationFile = (rfqId: string, quotationId: string): Promise<Blob> =>
  fetchBlob(`/administration/rfqs/${rfqId}/quotations/${quotationId}/file`);

/** A withdrawal with its reason: final, and the quotation stays listed; `undefined` on the 204. */
export const withdrawQuotation = ({
  rfqId,
  quotationId,
  body,
}: {
  rfqId: string;
  quotationId: string;
  body: WithdrawAdministrationQuotation;
}): Promise<AdministrationQuotationDto | undefined> =>
  post<AdministrationQuotationDto | undefined>(
    `/administration/rfqs/${rfqId}/quotations/${quotationId}/withdraw`,
    body,
  );

// ── The comparison, the award and the signed copy (P3.W2; P3 plan §7.5, §7.6, §8) ──

/** The offers side by side, worked out at each read; answered in every status. */
export const getRfqComparison = (rfqId: string): Promise<AdministrationRfqComparisonDto> =>
  get<AdministrationRfqComparisonDto>(`/administration/rfqs/${rfqId}/comparison`);

/**
 * The comparison as the server writes it to a file, saved under the server's own name; read under the
 * top bar's branch, as the record is.
 */
export const exportRfqComparison = (id: string, number: string | null): Promise<void> =>
  downloadExport(
    `/administration/rfqs/${id}/comparison/export`,
    `rfq-comparison-${number ?? 'draft'}.csv`,
  );

/** The award, with the version the COMPARISON answered; `undefined` on the record's 204. */
export const awardRfq = (
  id: string,
  body: AwardAdministrationRfq,
): Promise<AdministrationRfqDetailDto | undefined> =>
  post<AdministrationRfqDetailDto | undefined>(`/administration/rfqs/${id}/award`, body);

/** The signed award sheet's bytes, under the record's own read. */
export const fetchRfqSignedCopy = (id: string): Promise<Blob> =>
  fetchBlob(`/administration/rfqs/${id}/award-signed-copy`);

/** The signed award sheet filed, or put in the place of the one there; `undefined` on the 204. */
export const fileRfqSignedCopy = ({
  id,
  file,
  version,
}: {
  id: string;
  file: File;
  version: number;
}): Promise<AdministrationRfqDetailDto | undefined> => {
  const form = new FormData();
  form.append('file', file);
  form.append('version', String(version));
  return upload<AdministrationRfqDetailDto | undefined>(
    `/administration/rfqs/${id}/award-signed-copy`,
    form,
  );
};

/** The signed copy's link taken off — `?version=`, since a DELETE carries no body. */
export const removeRfqSignedCopy = ({
  id,
  version,
}: {
  id: string;
  version: number;
}): Promise<AdministrationRfqDetailDto | undefined> =>
  del<AdministrationRfqDetailDto | undefined>(
    `/administration/rfqs/${id}/award-signed-copy${buildQuery({ version })}`,
  );
