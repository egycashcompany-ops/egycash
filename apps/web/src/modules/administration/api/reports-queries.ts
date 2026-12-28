// TanStack Query hooks for the stock's reports (ADR-013; P5 plan §4.1). The two cards stand under the `stock`
// subtree, so what re-reads the balances and the movements re-reads the cards of them (`stock-queries.ts`).
// The integrity report stands under a key of its own, which nothing re-reads: it reads the whole ledger, so
// only a press runs it.
//
// THE ANSWER BEFORE STAYS ONLY FROM PAGE TO PAGE OF ONE CARD. Its rows do not name the item or the store
// they are of, so another card's balances would stand under this one's name while it is read. The rule is
// written inside each hook, over its own `params`: TanStack asks a placeholder's function again only where
// it is another function, so one lifted out or memoised would leave the first card's page under the second.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { itemCardKey, stockIntegrityKey, warehouseCardKey } from './administration-keys';
import { type AdministrationListParams } from './catalog-api';
import * as api from './reports-api';

/** What a card's key asks for, whichever page of it. */
const question = (key: readonly unknown[] | undefined): string =>
  JSON.stringify(key ?? null, (name, value: unknown) =>
    name === 'page' || name === 'pageSize' ? undefined : value,
  );

/** Off while no item is asked for, or while its days are none that the server takes. */
export const useItemCard = (params: AdministrationListParams, enabled: boolean) =>
  useQuery({
    queryKey: itemCardKey(params),
    queryFn: () => api.getItemCard(params),
    placeholderData: (prev, before) =>
      question(before?.queryKey) === question(itemCardKey(params)) ? prev : undefined,
    enabled,
  });

/** Off while no store is asked for, or while its days are no range that the server takes. */
export const useWarehouseCard = (params: AdministrationListParams, enabled: boolean) =>
  useQuery({
    queryKey: warehouseCardKey(params),
    queryFn: () => api.getWarehouseCard(params),
    placeholderData: (prev, before) =>
      question(before?.queryKey) === question(warehouseCardKey(params)) ? prev : undefined,
    enabled,
  });

/** Longer than the client's own five minutes: an answer that took a minute to read outlasts a look elsewhere. */
const INTEGRITY_KEPT_MS = 10 * 60_000;

/**
 * The integrity report of one store, or of all of them: the last answer a press brought, and the press.
 *
 * `run` IS A FETCH OF ITS OWN AND NEVER `refetch()`: with an answer held and no connection that one waits and
 * says nothing, then reads the whole ledger by itself once the server answers again
 * (`shared/lib/query-client.ts`). Its own `staleTime` is what makes a second press read a second time.
 *
 * A failure is tried once, since the client's own second try would read it all again; and it is the page's to
 * say, so no toast says it too. An answer read before is kept beside it, and the page chooses which to draw.
 */
export const useStockIntegrity = (warehouseId: string | null) => {
  const client = useQueryClient();
  const read = {
    queryKey: stockIntegrityKey(warehouseId),
    queryFn: () => api.getStockIntegrity(warehouseId),
    retry: false,
    gcTime: INTEGRITY_KEPT_MS,
    meta: { pageShows: () => true },
  };
  const { data, error, isFetching } = useQuery({ ...read, enabled: false, staleTime: Infinity });
  const run = (): void => {
    client.fetchQuery({ ...read, staleTime: 0 }).catch(() => undefined);
  };
  return { data, error, isFetching, run };
};
