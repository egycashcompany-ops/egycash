// The opening balances' calls (ADR-013; P5 plan §4.1), one typed function per endpoint
// `apps/api/src/modules/administration/warehouses/opening-balances/opening-balance.routes.ts` serves: the
// register, the record, a draft's create and edit, its posting and its cancel, and its evidence. No
// opening is deleted: each ends in a terminal status, and the one DELETE here takes a file off a draft.
//
// A write answers the opening it wrote, with this reader's acts, so a screen that wrote it holds its new
// version — except to a caller who may write and not read: the API answers 204 with no body, which these
// calls hand back as `undefined`, the two of the files among them.
import {
  type AdministrationOpeningBalanceDetailDto,
  type AdministrationOpeningBalanceDto,
  type CancelAdministrationStockDocument,
  type CreateAdministrationOpeningBalance,
  type Paginated,
  type PostAdministrationStockDocument,
  type UpdateAdministrationOpeningBalance,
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
export const listOpeningBalances = (
  params: AdministrationListParams,
): Promise<Paginated<AdministrationOpeningBalanceDto>> =>
  getPage<AdministrationOpeningBalanceDto>(`/administration/opening-balances${buildQuery(params)}`);

/** One opening's record, with the acts this reader sees on it. */
export const getOpeningBalance = (id: string): Promise<AdministrationOpeningBalanceDetailDto> =>
  get<AdministrationOpeningBalanceDetailDto>(`/administration/opening-balances/${id}`);

/** A draft on the store it names for good, with or without lines; `undefined` as the posting's. */
export const createOpeningBalance = (
  body: CreateAdministrationOpeningBalance,
): Promise<AdministrationOpeningBalanceDetailDto | undefined> =>
  post<AdministrationOpeningBalanceDetailDto | undefined>('/administration/opening-balances', body);

/** A draft's edit: what it leaves out is kept, and `lines` replaces them all. */
export const updateOpeningBalance = (
  id: string,
  body: UpdateAdministrationOpeningBalance,
): Promise<AdministrationOpeningBalanceDetailDto | undefined> =>
  patch<AdministrationOpeningBalanceDetailDto | undefined>(
    `/administration/opening-balances/${id}`,
    body,
  );

/** The posting: it takes its number and moves the stock, and none undoes it. No body for a 204. */
export const postOpeningBalance = (
  id: string,
  body: PostAdministrationStockDocument,
): Promise<AdministrationOpeningBalanceDetailDto | undefined> =>
  post<AdministrationOpeningBalanceDetailDto | undefined>(
    `/administration/opening-balances/${id}/post`,
    body,
  );

/** The cancel of a draft, final; `undefined` as the posting's. */
export const cancelOpeningBalance = (
  id: string,
  body: CancelAdministrationStockDocument,
): Promise<AdministrationOpeningBalanceDetailDto | undefined> =>
  post<AdministrationOpeningBalanceDetailDto | undefined>(
    `/administration/opening-balances/${id}/cancel`,
    body,
  );

// ── The evidence, «المستندات المؤيدة» ───────────────────────────────────────

/** What attaching a file sends: the file, what it is, and the version its reader was looking at. */
export interface AddOpeningBalanceAttachmentInput {
  id: string;
  file: File;
  label: string;
  version: number;
}

/** Link a file to a draft. Whoever files one may still post the opening: it types no figure. */
export const addOpeningBalanceAttachment = ({
  id,
  file,
  label,
  version,
}: AddOpeningBalanceAttachmentInput): Promise<
  AdministrationOpeningBalanceDetailDto | undefined
> => {
  const form = new FormData();
  form.append('file', file);
  form.append('label', label);
  form.append('version', String(version));
  return upload<AdministrationOpeningBalanceDetailDto | undefined>(
    `/administration/opening-balances/${id}/attachments`,
    form,
  );
};

/** Take a file's link off — `?version=`, since a DELETE carries no body. The file stays in Files. */
export const removeOpeningBalanceAttachment = ({
  id,
  attachmentId,
  version,
}: {
  id: string;
  attachmentId: string;
  version: number;
}): Promise<AdministrationOpeningBalanceDetailDto | undefined> =>
  del<AdministrationOpeningBalanceDetailDto | undefined>(
    `/administration/opening-balances/${id}/attachments/${attachmentId}${buildQuery({ version })}`,
  );

/** A file's bytes, under the record's own read. */
export const fetchOpeningBalanceAttachment = (id: string, attachmentId: string): Promise<Blob> =>
  fetchBlob(`/administration/opening-balances/${id}/attachments/${attachmentId}`);
