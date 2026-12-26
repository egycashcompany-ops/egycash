// TanStack Query hooks for the stock (ADR-013; P5 plan §4.1): two reads under one subtree, `stock`, which
// the stock's own signal re-reads after every posting. Nothing here writes. Whoever may read them joins
// the room that is told (§10.1), so neither is read again on the return to the tab.
import { useQuery } from '@tanstack/react-query';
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
