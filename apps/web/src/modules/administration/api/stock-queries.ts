// TanStack Query hooks for the stock (ADR-013; P5 plan §4.1): two reads under one subtree, `stock`, which
// the stock's own signal re-reads after every posting; the two cards are read under it too, by
// `reports-queries.ts`. An adjustment's editor asks the balances one item at a time, for the figure beside
// its line (P5.W1c). Nothing here writes. Whoever may read them joins the room that is told (§10.1), so
// none is read again on the return to the tab.
import { useQueries, useQuery } from '@tanstack/react-query';
import { stockBalanceListKey, stockMovementListKey } from './administration-keys';
import { type AdministrationListParams } from './catalog-api';
import * as api from './stock-api';

export const useStockBalances = (params: AdministrationListParams, enabled = true) =>
  useQuery({
    queryKey: stockBalanceListKey(params),
    queryFn: () => api.listStockBalances(params),
    placeholderData: (prev) => prev,
    enabled,
  });

/**
 * Off while the page's two days are no range the server takes. The page read before stays in `data`
 * meanwhile, so the page judges the range and not `data`.
 */
export const useStockMovements = (params: AdministrationListParams, enabled = true) =>
  useQuery({
    queryKey: stockMovementListKey(params),
    queryFn: () => api.listStockMovements(params),
    placeholderData: (prev) => prev,
    enabled,
  });

/**
 * What is on hand of each item in one store, by the item's id. An empty answer is `none` and not 0: it is
 * the same for an item that never moved in the store and for a store outside the reader's view of the
 * stock. An item not read yet is left out, and so is one whose read failed: the figure is a hint, so no
 * toast says so.
 */
export const useStockOnHand = (
  warehouseId: string,
  itemIds: readonly string[],
  enabled: boolean,
): ReadonlyMap<string, number | 'none'> => {
  const items = [...new Set(itemIds)];
  const reads = useQueries({
    queries: items.map((itemId) => {
      const params = { warehouseId, itemId, page: 1, pageSize: 1 };
      return {
        queryKey: stockBalanceListKey(params),
        queryFn: () => api.listStockBalances(params),
        enabled: enabled && warehouseId !== '',
        meta: { pageShows: () => true },
      };
    }),
  });
  return new Map(
    items.flatMap((itemId, i) => {
      const page = reads[i]?.data;
      return page === undefined ? [] : [[itemId, page.items[0]?.onHandQty ?? 'none'] as const];
    }),
  );
};
