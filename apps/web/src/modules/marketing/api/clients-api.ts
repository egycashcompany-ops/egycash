// The client registry's calls (ADR-013), one per endpoint of
// `apps/api/src/modules/marketing/clients/client.routes.ts`. No client is deleted: `isActive: false`
// retires one. Every write on one client answers its whole detail, papers and links included.
import {
  type AddMarketingClientLink,
  type ClientSourceKey,
  type CreateMarketingClient,
  type MarketingClientDetailDto,
  type MarketingClientDto,
  type MarketingUnlinkedRowsDto,
  type Paginated,
  type UpdateMarketingClient,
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
import { type MarketingListParams } from './lists-api';

export const listClients = (params: MarketingListParams): Promise<Paginated<MarketingClientDto>> =>
  getPage<MarketingClientDto>(`/marketing/clients${buildQuery(params)}`);

export const getClient = (id: string): Promise<MarketingClientDetailDto> =>
  get<MarketingClientDetailDto>(`/marketing/clients/${id}`);

export const createClient = (body: CreateMarketingClient): Promise<MarketingClientDetailDto> =>
  post<MarketingClientDetailDto>('/marketing/clients', body);

export const updateClient = (
  id: string,
  body: UpdateMarketingClient,
): Promise<MarketingClientDetailDto> =>
  patch<MarketingClientDetailDto>(`/marketing/clients/${id}`, body);

/** What no client holds in the three lists, and the lists that did not answer. */
export const getUnlinkedRows = (): Promise<MarketingUnlinkedRowsDto> =>
  get<MarketingUnlinkedRowsDto>('/marketing/client-sources/unlinked');

export const addClientLink = (
  id: string,
  body: AddMarketingClientLink,
): Promise<MarketingClientDetailDto> =>
  post<MarketingClientDetailDto>(`/marketing/clients/${id}/links`, body);

/** `?version=`, since a DELETE carries no body. */
export const removeClientLink = ({
  id,
  source,
  sourceId,
  version,
}: {
  id: string;
  source: ClientSourceKey;
  sourceId: string;
  version: number;
}): Promise<MarketingClientDetailDto> =>
  del<MarketingClientDetailDto>(
    `/marketing/clients/${id}/links/${source}/${sourceId}${buildQuery({ version })}`,
  );

export interface AddClientPaperInput {
  id: string;
  file: File;
  kindId: string;
  label: string;
  version: number;
}

/** Multipart: the file part named `file`, with the text fields the contract reads beside it. */
export const addClientPaper = ({
  id,
  file,
  kindId,
  label,
  version,
}: AddClientPaperInput): Promise<MarketingClientDetailDto> => {
  const form = new FormData();
  form.append('file', file);
  form.append('kindId', kindId);
  form.append('label', label);
  form.append('version', String(version));
  return upload<MarketingClientDetailDto>(`/marketing/clients/${id}/papers`, form);
};

export const removeClientPaper = ({
  id,
  paperId,
  version,
}: {
  id: string;
  paperId: string;
  version: number;
}): Promise<MarketingClientDetailDto> =>
  del<MarketingClientDetailDto>(
    `/marketing/clients/${id}/papers/${paperId}${buildQuery({ version })}`,
  );

/** A paper's bytes, under the client's read key. */
export const fetchClientPaper = (id: string, paperId: string): Promise<Blob> =>
  fetchBlob(`/marketing/clients/${id}/papers/${paperId}`);
