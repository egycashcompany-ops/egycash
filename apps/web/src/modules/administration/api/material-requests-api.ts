// The material requests' calls (ADR-013; P6 plan §4.1), one typed function per endpoint
// `apps/api/src/modules/administration/warehouses/material-requests/material-request.routes.ts` serves
// for the register, the record, what awaits a decision, the files of a draft (P6.W1a), the acts of a
// request (P6.W1b), a draft's create and edit with the stores it may ask (P6.W2), and the cancel of what is
// left to issue of one (P6.W5a).
//
// A write answers the request it wrote, with this reader's acts, so a screen that wrote it holds its new
// version — except to a caller who may write and not read: the API answers 204 with no body, which these
// calls hand back as `undefined`.
import {
  type AdministrationMaterialRequestAwaitingDecisionDto,
  type AdministrationMaterialRequestDetailDto,
  type AdministrationMaterialRequestDto,
  type AdministrationRequestableWarehouseDto,
  type CancelAdministrationMaterialRequest,
  type CancelAdministrationRequestRemainder,
  type CreateAdministrationMaterialRequest,
  type DecideAdministrationMaterialRequest,
  type Paginated,
  type ReturnAdministrationMaterialRequest,
  type SubmitAdministrationMaterialRequest,
  type UpdateAdministrationMaterialRequest,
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

/** One page of the register, newest first: the server's one order. */
export const listMaterialRequests = (
  params: AdministrationListParams,
): Promise<Paginated<AdministrationMaterialRequestDto>> =>
  getPage<AdministrationMaterialRequestDto>(
    `/administration/material-requests${buildQuery(params)}`,
  );

/**
 * What awaits a decision within the reader's `.approve` reach, oldest submission first: `page` and
 * `pageSize` only, as the list takes nothing else.
 */
export const listMaterialRequestsAwaitingDecision = (
  params: AdministrationListParams,
): Promise<Paginated<AdministrationMaterialRequestAwaitingDecisionDto>> =>
  getPage<AdministrationMaterialRequestAwaitingDecisionDto>(
    `/administration/material-requests/awaiting-decision${buildQuery(params)}`,
  );

/** One request's record, with the acts this reader sees on it. */
export const getMaterialRequest = (id: string): Promise<AdministrationMaterialRequestDetailDto> =>
  get<AdministrationMaterialRequestDetailDto>(`/administration/material-requests/${id}`);

/**
 * The stores in use that a request may ask, by code: of the branch the caller works in, or of the branch a
 * draft was filed in. A caller who may begin no request is refused here, for what its create is refused for.
 */
export const listRequestableWarehouses = (
  materialRequestId?: string,
): Promise<AdministrationRequestableWarehouseDto[]> =>
  get<AdministrationRequestableWarehouseDto[]>(
    `/administration/material-requests/warehouses${buildQuery({ materialRequestId })}`,
  );

/** What a write answers: the request as it then is, or nothing to a caller who may not read it. */
type Acted = Promise<AdministrationMaterialRequestDetailDto | undefined>;

/** A new draft, filed in the department and the branch its requester works in. */
export const createMaterialRequest = (body: CreateAdministrationMaterialRequest): Acted =>
  post<AdministrationMaterialRequestDetailDto | undefined>(
    '/administration/material-requests',
    body,
  );

/** A draft's edit: what the body names, with the version it was read at. */
export const updateMaterialRequest = (
  id: string,
  body: UpdateAdministrationMaterialRequest,
): Acted =>
  patch<AdministrationMaterialRequestDetailDto | undefined>(
    `/administration/material-requests/${id}`,
    body,
  );

const act = (id: string, name: string, body: unknown): Acted =>
  post<AdministrationMaterialRequestDetailDto | undefined>(
    `/administration/material-requests/${id}/${name}`,
    body,
  );

export const submitMaterialRequest = (
  id: string,
  body: SubmitAdministrationMaterialRequest,
): Acted => act(id, 'submit', body);

export const decideMaterialRequest = (
  id: string,
  body: DecideAdministrationMaterialRequest,
): Acted => act(id, 'decide', body);

export const returnMaterialRequest = (
  id: string,
  body: ReturnAdministrationMaterialRequest,
): Acted => act(id, 'return', body);

/** The cancel, or the requester's own withdrawal: the one route. */
export const cancelMaterialRequest = (
  id: string,
  body: CancelAdministrationMaterialRequest,
): Acted => act(id, 'cancel', body);

/** The cancel of what is left to issue, whole or in part, under either of its two keys: the one route. */
export const cancelMaterialRequestRemainder = (
  id: string,
  body: CancelAdministrationRequestRemainder,
): Acted => act(id, 'cancel-remainder', body);

/** What attaching a file sends: the file, what it is, and the version its reader was looking at. */
export interface AddMaterialRequestAttachmentInput {
  id: string;
  file: File;
  label: string;
  version: number;
}

/** Link a file to a draft, as a purchase request's (`addPurchaseRequestAttachment`): it is an edit of it. */
export const addMaterialRequestAttachment = ({
  id,
  file,
  label,
  version,
}: AddMaterialRequestAttachmentInput): Promise<
  AdministrationMaterialRequestDetailDto | undefined
> => {
  const form = new FormData();
  form.append('file', file);
  form.append('label', label);
  form.append('version', String(version));
  return upload<AdministrationMaterialRequestDetailDto | undefined>(
    `/administration/material-requests/${id}/attachments`,
    form,
  );
};

/** Take a file's link off — `?version=`, since a DELETE carries no body. The file stays in Files. */
export const removeMaterialRequestAttachment = ({
  id,
  attachmentId,
  version,
}: {
  id: string;
  attachmentId: string;
  version: number;
}): Promise<AdministrationMaterialRequestDetailDto | undefined> =>
  del<AdministrationMaterialRequestDetailDto | undefined>(
    `/administration/material-requests/${id}/attachments/${attachmentId}${buildQuery({ version })}`,
  );

/** A file's bytes, under the record's own read — an approver's included (design §11.5). */
export const fetchMaterialRequestAttachment = (id: string, attachmentId: string): Promise<Blob> =>
  fetchBlob(`/administration/material-requests/${id}/attachments/${attachmentId}`);
