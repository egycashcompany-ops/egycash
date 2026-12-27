// The supplier returns' calls (ADR-013; P5 plan §4.1), one typed function per endpoint
// `apps/api/src/modules/administration/warehouses/supplier-returns/supplier-return.routes.ts` serves and a
// screen asks for: the register, the record, a draft written and edited, its posting and its cancel, its
// paper, its files, and the paper's signed copy. What a receipt has left to return is the receipts' own read
// (`goods-receipts-api.ts`). No return is deleted: each ends in a terminal status. Of the two DELETEs here
// one takes a file off a draft, and one the signed copy off a posted return.
//
// A write answers the return it wrote, with this reader's acts, so a screen that wrote it holds its new
// version — except to a caller who may write and not read: the API answers 204 with no body, which these
// calls hand back as `undefined`, those of the files and of the signed copy among them. The print alone
// answers its paper.
import {
  type AdministrationSupplierReturnDetailDto,
  type AdministrationSupplierReturnDto,
  type AdministrationSupplierReturnPaperDto,
  type CancelAdministrationStockDocument,
  type CreateAdministrationSupplierReturn,
  type Paginated,
  type PostAdministrationStockDocument,
  type UpdateAdministrationSupplierReturn,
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
export const listSupplierReturns = (
  params: AdministrationListParams,
): Promise<Paginated<AdministrationSupplierReturnDto>> =>
  getPage<AdministrationSupplierReturnDto>(`/administration/supplier-returns${buildQuery(params)}`);

/** One return's record, with the acts this reader sees on it. */
export const getSupplierReturn = (id: string): Promise<AdministrationSupplierReturnDetailDto> =>
  get<AdministrationSupplierReturnDetailDto>(`/administration/supplier-returns/${id}`);

/** A new draft, on one posted receipt. No body when its writer may not read it: a 204. */
export const createSupplierReturn = (
  body: CreateAdministrationSupplierReturn,
): Promise<AdministrationSupplierReturnDetailDto | undefined> =>
  post<AdministrationSupplierReturnDetailDto | undefined>('/administration/supplier-returns', body);

/** A draft's edit, with the version it was read at: a field left out is kept. No body for a 204. */
export const updateSupplierReturn = (
  id: string,
  body: UpdateAdministrationSupplierReturn,
): Promise<AdministrationSupplierReturnDetailDto | undefined> =>
  patch<AdministrationSupplierReturnDetailDto | undefined>(
    `/administration/supplier-returns/${id}`,
    body,
  );

/** The posting of a draft, which takes its lines off the stock and is never taken back. No body for a 204. */
export const postSupplierReturn = (
  id: string,
  body: PostAdministrationStockDocument,
): Promise<AdministrationSupplierReturnDetailDto | undefined> =>
  post<AdministrationSupplierReturnDetailDto | undefined>(
    `/administration/supplier-returns/${id}/post`,
    body,
  );

/** The cancel of a draft, final. No body for a 204. */
export const cancelSupplierReturn = (
  id: string,
  body: CancelAdministrationStockDocument,
): Promise<AdministrationSupplierReturnDetailDto | undefined> =>
  post<AdministrationSupplierReturnDetailDto | undefined>(
    `/administration/supplier-returns/${id}/cancel`,
    body,
  );

/** A posted return's paper, a form that nothing counts: a POST that writes nothing, as an RFQ's (`printRfq`). */
export const printSupplierReturn = (id: string): Promise<AdministrationSupplierReturnPaperDto> =>
  post<AdministrationSupplierReturnPaperDto>(`/administration/supplier-returns/${id}/print`, {});

// ── What shows why they go back ─────────────────────────────────────────────

/** What attaching a file sends: the file, what it is, and the version its reader was looking at. */
export interface AddSupplierReturnAttachmentInput {
  id: string;
  file: File;
  label: string;
  version: number;
}

/** Link a file to a draft; `undefined` as the cancel's. */
export const addSupplierReturnAttachment = ({
  id,
  file,
  label,
  version,
}: AddSupplierReturnAttachmentInput): Promise<
  AdministrationSupplierReturnDetailDto | undefined
> => {
  const form = new FormData();
  form.append('file', file);
  form.append('label', label);
  form.append('version', String(version));
  return upload<AdministrationSupplierReturnDetailDto | undefined>(
    `/administration/supplier-returns/${id}/attachments`,
    form,
  );
};

/** Take a file's link off — `?version=`, since a DELETE carries no body. The file stays in Files. */
export const removeSupplierReturnAttachment = ({
  id,
  attachmentId,
  version,
}: {
  id: string;
  attachmentId: string;
  version: number;
}): Promise<AdministrationSupplierReturnDetailDto | undefined> =>
  del<AdministrationSupplierReturnDetailDto | undefined>(
    `/administration/supplier-returns/${id}/attachments/${attachmentId}${buildQuery({ version })}`,
  );

/** A file's bytes, under the record's own read. */
export const fetchSupplierReturnAttachment = (id: string, attachmentId: string): Promise<Blob> =>
  fetchBlob(`/administration/supplier-returns/${id}/attachments/${attachmentId}`);

// ── Its paper once it is signed (P5.W6a) ────────────────────────────────────

/** The bytes of the signed copy, under the record's own read. */
export const fetchSupplierReturnSignedCopy = (id: string): Promise<Blob> =>
  fetchBlob(`/administration/supplier-returns/${id}/signed-copy`);

/** The signed copy filed, or put in the place of the one there; `undefined` as the cancel's. */
export const fileSupplierReturnSignedCopy = ({
  id,
  file,
  version,
}: {
  id: string;
  file: File;
  version: number;
}): Promise<AdministrationSupplierReturnDetailDto | undefined> => {
  const form = new FormData();
  form.append('file', file);
  form.append('version', String(version));
  return upload<AdministrationSupplierReturnDetailDto | undefined>(
    `/administration/supplier-returns/${id}/signed-copy`,
    form,
  );
};

/** The signed copy's link taken off — `?version=`, since a DELETE carries no body. */
export const removeSupplierReturnSignedCopy = ({
  id,
  version,
}: {
  id: string;
  version: number;
}): Promise<AdministrationSupplierReturnDetailDto | undefined> =>
  del<AdministrationSupplierReturnDetailDto | undefined>(
    `/administration/supplier-returns/${id}/signed-copy${buildQuery({ version })}`,
  );
