// TanStack Query hooks for the three short lists (ADR-013). A row is named elsewhere too: a paper
// kind on a client's papers, an area on the branches in it, and all three on contracts and their prices,
// so a write re-reads those as well, as its realtime signal does for everyone else.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  type CreateMarketingArea,
  type CreateMarketingListRow,
  type CreateMarketingService,
  type UpdateMarketingListRow,
} from '@ecms/contracts';
import { useRecordWrite } from '../../../shared/lib/record-write';
import * as api from './lists-api';
import { marketingKeys, rowListKey, wholeListKey, type MarketingList } from './marketing-keys';

export const useMarketingRows = (list: MarketingList, params: api.MarketingListParams) =>
  useQuery({
    queryKey: rowListKey(list, params),
    queryFn: () => api.listRows(list, params),
    placeholderData: (prev, query) =>
      // The page before is kept while the next one loads; another tab's rows are not this one's.
      (query?.queryKey[3] as { list?: string } | undefined)?.list === list ? prev : undefined,
  });

/** A list whole, retired rows too: a select offers the active ones and still names a retired one. */
export const useWholeList = (list: MarketingList, enabled = true) =>
  useQuery({
    queryKey: wholeListKey(list),
    queryFn: () => api.readWholeList(list),
    staleTime: 60_000,
    enabled,
  });

/** The subtrees each list's rows are named in. */
export const LIST_SUBTREES: Readonly<Record<MarketingList, readonly (readonly unknown[])[]>> = {
  services: [marketingKeys.lists, marketingKeys.contracts],
  areas: [marketingKeys.lists, marketingKeys.branchAreas, marketingKeys.contracts],
  paperKinds: [marketingKeys.lists, marketingKeys.clients, marketingKeys.contracts],
};

export const useCreateRow = (list: MarketingList) =>
  useRecordWrite(
    (body: CreateMarketingListRow | CreateMarketingService | CreateMarketingArea) =>
      api.createRow(list, body),
    LIST_SUBTREES[list],
  );

export const useUpdateRow = (list: MarketingList) =>
  useRecordWrite(
    ({ id, body }: { id: string; body: UpdateMarketingListRow }) => api.updateRow(list, id, body),
    LIST_SUBTREES[list],
  );

/**
 * A row as it now is, after a save refused for a moved `version`. The lists have no read by id, so it
 * is found in its list read whole; null when it is no longer there.
 */
export const useRereadRow = (
  list: MarketingList,
): ((id: string) => Promise<api.MarketingRow | null>) => {
  const qc = useQueryClient();
  return async (id) => {
    const rows = await qc.fetchQuery({
      queryKey: wholeListKey(list),
      queryFn: () => api.readWholeList(list),
      staleTime: 0,
    });
    return rows.find((row) => row.id === id) ?? null;
  };
};
