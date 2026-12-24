// TanStack Query hooks for the client registry (ADR-013). Every write re-reads the `clients` subtree:
// the register, the record, and what waits to be linked.
//
// A paper still being scanned is not signalled when the scanner answers, so the record reads itself
// again with backoff while one is pending (`shared/lib/stored-file.ts`), and stops once none is.
import { useQuery } from '@tanstack/react-query';
import {
  ErrorCodes,
  type AddMarketingClientLink,
  type ClientSourceKey,
  type CreateMarketingClient,
  type UpdateMarketingClient,
} from '@ecms/contracts';
import { useRecordWrite } from '../../../shared/lib/record-write';
import { nextScanWait, scanRecheckDelay, type ScanWait } from '../../../shared/lib/stored-file';
import * as api from './clients-api';
import { type MarketingListParams } from './lists-api';
import { clientKey, clientListKey, marketingKeys, unlinkedRowsKey } from './marketing-keys';

export const useMarketingClients = (params: MarketingListParams, enabled = true) =>
  useQuery({
    queryKey: clientListKey(params),
    queryFn: () => api.listClients(params),
    placeholderData: (prev) => prev,
    enabled,
  });

/** What a client's picker answers at most. */
export const CLIENT_PICKER_ROWS = 8;

/** The clients in use whose code or name holds what was typed, a page of eight. */
export const useClientSearch = (search: string, enabled: boolean) =>
  useMarketingClients(
    {
      search: search.trim() === '' ? undefined : search.trim(),
      isActive: true,
      page: 1,
      pageSize: CLIENT_PICKER_ROWS,
    },
    enabled,
  );

/** Each cached record's scan wait, kept with its cache entry and dropped once none is pending. */
const scanWaits = new WeakMap<object, ScanWait>();

export const useMarketingClient = (id: string) =>
  useQuery({
    queryKey: clientKey(id),
    queryFn: () => api.getClient(id),
    enabled: id !== '',
    retry: false,
    refetchInterval: (query) => {
      const papers = query.state.data?.papers.map((paper) => ({ ...paper, id: paper.paperId }));
      const now = Date.now();
      const wait = nextScanWait(papers, now, scanWaits.get(query));
      if (wait === undefined) {
        scanWaits.delete(query);
        return false;
      }
      scanWaits.set(query, wait);
      return scanRecheckDelay(papers, now - wait.since);
    },
  });

export const useUnlinkedRows = (enabled = true) =>
  useQuery({ queryKey: unlinkedRowsKey(), queryFn: api.getUnlinkedRows, enabled });

const CLIENT_SUBTREES = [marketingKeys.clients] as const;

/** A row linked meanwhile, or gone from its list, means the waiting rows are behind too. */
const LINK_REREADS = [
  ErrorCodes.STALE_DOCUMENT,
  ErrorCodes.MARKETING_LINK_TAKEN,
  ErrorCodes.MARKETING_SOURCE_ROW_UNKNOWN,
];

export const useCreateClient = () =>
  useRecordWrite(
    (body: CreateMarketingClient) => api.createClient(body),
    CLIENT_SUBTREES,
    LINK_REREADS,
  );

export const useUpdateClient = () =>
  useRecordWrite(
    ({ id, body }: { id: string; body: UpdateMarketingClient }) => api.updateClient(id, body),
    CLIENT_SUBTREES,
  );

export const useAddClientLink = () =>
  useRecordWrite(
    ({ id, body }: { id: string; body: AddMarketingClientLink }) => api.addClientLink(id, body),
    CLIENT_SUBTREES,
    LINK_REREADS,
  );

export const useRemoveClientLink = () =>
  useRecordWrite(
    (input: { id: string; source: ClientSourceKey; sourceId: string; version: number }) =>
      api.removeClientLink(input),
    CLIENT_SUBTREES,
  );

export const useAddClientPaper = () =>
  useRecordWrite((input: api.AddClientPaperInput) => api.addClientPaper(input), CLIENT_SUBTREES);

export const useRemoveClientPaper = () =>
  useRecordWrite(
    (input: { id: string; paperId: string; version: number }) => api.removeClientPaper(input),
    CLIENT_SUBTREES,
  );
