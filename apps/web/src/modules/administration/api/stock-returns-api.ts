// The stock returns' calls (ADR-013; P6 plan §4.1), one typed function per endpoint
// `apps/api/src/modules/administration/warehouses/stock-returns/stock-return.routes.ts` serves and a screen
// asks for (P6.W4a): the register, the record, its posting and its cancel, and its files. No return is
// deleted: each ends in a terminal status, and the DELETE here takes a file off a draft.
//
// A write answers the return it wrote, with this reader's acts, so a screen that wrote it holds its new version
// — except to a caller who may write and not read: the API answers 204 with no body, which these calls hand
// back as `undefined`, those of the files among them.
import {
  type AdministrationStockReturnDetailDto,
  type AdministrationStockReturnDto,
  type CancelAdministrationStockDocument,
  type Paginated,
  type PostAdministrationStockDocument,
} from '@ecms/contracts';
import {
  buildQuery,
  del,
  fetchBlob,
  get,
  getPage,
  post,
  upload,
} from '../../../shared/lib/api-client';
import { type AdministrationListParams } from './catalog-api';

/** One page of the register, newest first: the server's one order. */
export const listStockReturns = (
  params: AdministrationListParams,
): Promise<Paginated<AdministrationStockReturnDto>> =>
  getPage<AdministrationStockReturnDto>(`/administration/stock-returns${buildQuery(params)}`);

/** One return's record, with the acts this reader sees on it. */
export const getStockReturn = (id: string): Promise<AdministrationStockReturnDetailDto> =>
  get<AdministrationStockReturnDetailDto>(`/administration/stock-returns/${id}`);

/** The posting of a draft, which puts its lines on the stock and is never taken back. No body for a 204. */
export const postStockReturn = (
  id: string,
  body: PostAdministrationStockDocument,
): Promise<AdministrationStockReturnDetailDto | undefined> =>
  post<AdministrationStockReturnDetailDto | undefined>(
    `/administration/stock-returns/${id}/post`,
    body,
  );

/** The cancel of a draft, final. No body for a 204. */
export const cancelStockReturn = (
  id: string,
  body: CancelAdministrationStockDocument,
): Promise<AdministrationStockReturnDetailDto | undefined> =>
  post<AdministrationStockReturnDetailDto | undefined>(
    `/administration/stock-returns/${id}/cancel`,
    body,
  );

// ── What shows what came back ───────────────────────────────────────────────

/** What attaching a file sends: the file, what it is, and the version its reader was looking at. */
export interface AddStockReturnAttachmentInput {
  id: string;
  file: File;
  label: string;
  version: number;
}

/** Link a file to a draft; `undefined` as the cancel's. */
export const addStockReturnAttachment = ({
  id,
  file,
  label,
  version,
}: AddStockReturnAttachmentInput): Promise<AdministrationStockReturnDetailDto | undefined> => {
  const form = new FormData();
  form.append('file', file);
  form.append('label', label);
  form.append('version', String(version));
  return upload<AdministrationStockReturnDetailDto | undefined>(
    `/administration/stock-returns/${id}/attachments`,
    form,
  );
};

/** Take a file's link off — `?version=`, since a DELETE carries no body. The file stays in Files. */
export const removeStockReturnAttachment = ({
  id,
  attachmentId,
  version,
}: {
  id: string;
  attachmentId: string;
  version: number;
}): Promise<AdministrationStockReturnDetailDto | undefined> =>
  del<AdministrationStockReturnDetailDto | undefined>(
    `/administration/stock-returns/${id}/attachments/${attachmentId}${buildQuery({ version })}`,
  );

/** A file's bytes, under the record's own read. */
export const fetchStockReturnAttachment = (id: string, attachmentId: string): Promise<Blob> =>
  fetchBlob(`/administration/stock-returns/${id}/attachments/${attachmentId}`);
