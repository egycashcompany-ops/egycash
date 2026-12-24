// The purchase requests' calls (ADR-013; P2 plan §4.1), one typed function per endpoint
// `apps/api/src/modules/administration/procurement/purchase-requests/purchase-request.routes.ts`
// serves for the register, the record and its acts, from P2.W2 the awaiting-decision list, the
// register's grouped counts and the request's files, from P3.W1 the awaiting-sourcing list, and from
// P4.W3 the cancel of what is left to buy. No request is deleted: it ends in a terminal status; the one
// DELETE removes a file's link (P2 plan §4.1).
//
// Every single-request answer is the record, with this reader's acts, so a screen that wrote it
// holds the request's new version and what it may do next. The one exception is a decision, a return
// or a cancel of what is left by a caller who may act but not read the request: the API answers 204
// with no body (design §22, P2.4 built), which these calls hand back as `undefined`.
import {
  type AdministrationPurchaseRequestAwaitingSourcingDto,
  type AdministrationPurchaseRequestDetailDto,
  type AdministrationPurchaseRequestDto,
  type AdministrationPurchaseRequestSummaryDto,
  type CancelAdministrationPurchaseRequest,
  type CancelAdministrationPurchaseRequestRemainder,
  type CreateAdministrationPurchaseRequest,
  type DecideAdministrationPurchaseRequest,
  type Paginated,
  type ReturnAdministrationPurchaseRequest,
  type SubmitAdministrationPurchaseRequest,
  type UpdateAdministrationPurchaseRequest,
} from '@ecms/contracts';
import {
  buildQuery,
  del,
  fetchBlob,
  get,
  getPage,
  patch,
  post,
  upload,
} from '../../../shared/lib/api-client';
import { type AdministrationListParams } from './catalog-api';

export const listPurchaseRequests = (
  params: AdministrationListParams,
): Promise<Paginated<AdministrationPurchaseRequestDto>> =>
  getPage<AdministrationPurchaseRequestDto>(
    `/administration/purchase-requests${buildQuery(params)}`,
  );

/**
 * The register's grouped counts under its own filters, no page and no order (P2.7): the total is
 * the register's `totalItems` under the same filters.
 */
export const getPurchaseRequestSummary = (
  params: AdministrationListParams,
): Promise<AdministrationPurchaseRequestSummaryDto> =>
  get<AdministrationPurchaseRequestSummaryDto>(
    `/administration/purchase-requests/summary${buildQuery(params)}`,
  );

/**
 * What awaits a decision within the reader's `.approve` reach, oldest submission first — `page`
 * and `pageSize` only, as the list takes nothing else (P2.4 built).
 */
export const listPurchaseRequestsAwaitingDecision = (
  params: AdministrationListParams,
): Promise<Paginated<AdministrationPurchaseRequestDto>> =>
  getPage<AdministrationPurchaseRequestDto>(
    `/administration/purchase-requests/awaiting-decision${buildQuery(params)}`,
  );

/**
 * The approved lines the reader may still source, each under its request (P3.1): every line of the
 * page's requests with something left to buy, and the RFQs that already cite it. `page` and
 * `pageSize` only, as the list takes nothing else.
 */
export const listPurchaseRequestsAwaitingSourcing = (
  params: AdministrationListParams,
): Promise<Paginated<AdministrationPurchaseRequestAwaitingSourcingDto>> =>
  getPage<AdministrationPurchaseRequestAwaitingSourcingDto>(
    `/administration/purchase-requests/awaiting-sourcing${buildQuery(params)}`,
  );

/** One request's record — under `.view` or `.approve`, each with its own scope. */
export const getPurchaseRequest = (id: string): Promise<AdministrationPurchaseRequestDetailDto> =>
  get<AdministrationPurchaseRequestDetailDto>(`/administration/purchase-requests/${id}`);

export const createPurchaseRequest = (
  body: CreateAdministrationPurchaseRequest,
): Promise<AdministrationPurchaseRequestDetailDto> =>
  post<AdministrationPurchaseRequestDetailDto>('/administration/purchase-requests', body);

export const updatePurchaseRequest = (
  id: string,
  body: UpdateAdministrationPurchaseRequest,
): Promise<AdministrationPurchaseRequestDetailDto> =>
  patch<AdministrationPurchaseRequestDetailDto>(`/administration/purchase-requests/${id}`, body);

export const submitPurchaseRequest = (
  id: string,
  body: SubmitAdministrationPurchaseRequest,
): Promise<AdministrationPurchaseRequestDetailDto> =>
  post<AdministrationPurchaseRequestDetailDto>(
    `/administration/purchase-requests/${id}/submit`,
    body,
  );

/** A decision on a rung; `undefined` when the caller may decide but not read the request (204). */
export const decidePurchaseRequest = (
  id: string,
  body: DecideAdministrationPurchaseRequest,
): Promise<AdministrationPurchaseRequestDetailDto | undefined> =>
  post<AdministrationPurchaseRequestDetailDto | undefined>(
    `/administration/purchase-requests/${id}/decide`,
    body,
  );

/** A return for amendment; `undefined` on the decision's 204, for the same caller. */
export const returnPurchaseRequest = (
  id: string,
  body: ReturnAdministrationPurchaseRequest,
): Promise<AdministrationPurchaseRequestDetailDto | undefined> =>
  post<AdministrationPurchaseRequestDetailDto | undefined>(
    `/administration/purchase-requests/${id}/return`,
    body,
  );

/** A cancel, or the requester's own withdrawal: one route, the server picks the act (§7.4). */
export const cancelPurchaseRequest = (
  id: string,
  body: CancelAdministrationPurchaseRequest,
): Promise<AdministrationPurchaseRequestDetailDto> =>
  post<AdministrationPurchaseRequestDetailDto>(
    `/administration/purchase-requests/${id}/cancel`,
    body,
  );

/** The cancel of what no order holds, once something is ordered: the request stays approved. */
export const cancelPurchaseRequestRemainder = (
  id: string,
  body: CancelAdministrationPurchaseRequestRemainder,
): Promise<AdministrationPurchaseRequestDetailDto | undefined> =>
  post<AdministrationPurchaseRequestDetailDto | undefined>(
    `/administration/purchase-requests/${id}/cancel-remainder`,
    body,
  );

/** What linking a file sends: the file, what it is, and the version the requester was looking at. */
export interface AddPurchaseRequestAttachmentInput {
  id: string;
  file: File;
  label: string;
  version: number;
}

/**
 * Link a file to a draft (P2.6). Multipart: the file part named `file`, with the text fields the
 * contract reads beside it — `label` and the request's `version`, because a file's link is an edit
 * of the draft (a moved version answers 409 `STALE_DOCUMENT`).
 */
export const addPurchaseRequestAttachment = ({
  id,
  file,
  label,
  version,
}: AddPurchaseRequestAttachmentInput): Promise<AdministrationPurchaseRequestDetailDto> => {
  const form = new FormData();
  form.append('file', file);
  form.append('label', label);
  form.append('version', String(version));
  return upload<AdministrationPurchaseRequestDetailDto>(
    `/administration/purchase-requests/${id}/attachments`,
    form,
  );
};

/** Remove a file's link — `?version=`, since a DELETE carries no body. The file stays in Files. */
export const removePurchaseRequestAttachment = ({
  id,
  attachmentId,
  version,
}: {
  id: string;
  attachmentId: string;
  version: number;
}): Promise<AdministrationPurchaseRequestDetailDto> =>
  del<AdministrationPurchaseRequestDetailDto>(
    `/administration/purchase-requests/${id}/attachments/${attachmentId}${buildQuery({ version })}`,
  );

/** A file's bytes, under the record's own read — an approver's included (design §11.5). */
export const fetchPurchaseRequestAttachment = (id: string, attachmentId: string): Promise<Blob> =>
  fetchBlob(`/administration/purchase-requests/${id}/attachments/${attachmentId}`);
