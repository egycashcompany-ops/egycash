// TanStack Query hooks for the stock returns (ADR-013; P6 plan §9.4, §10). Every write re-reads the
// `stockReturns` subtree, the register and each record alike; the `stockIssues` subtree, whose record names
// what came back of it, with what may still come back of each line; the `materialRequests` subtree, whose page
// says it of the request's issues; and the `stock` subtree, which a posting moves. The branch signal of
// `administration.stockReturn` re-reads the first three for every other reader.
//
// An act refused because the return moved on — a stale version (409 `STALE_DOCUMENT`), or a status that no
// longer allows it (422 `ADMINISTRATION_INVALID_TRANSITION`) — re-reads them too, so the record behind its
// dialog shows the return as it now is. So does a posting refused for what may still come back of its issue,
// for an item's unit or for its store: none of them raises the version. And so does an act no answer came to,
// which may have landed. A row of the stock not ready is asked for again as it stands, and re-reads nothing.
//
// No signal says that a file's scan has answered, so the record asks again on the module's scan wait while one
// of its files is pending, as a request's does.
import { useQuery } from '@tanstack/react-query';
import {
  ErrorCodes,
  type CancelAdministrationStockDocument,
  type PostAdministrationStockDocument,
} from '@ecms/contracts';
import { administrationKeys, stockReturnKey, stockReturnListKey } from './administration-keys';
import { useAdministrationAct } from './catalog-queries';
import { type AdministrationListParams } from './catalog-api';
import { documentScanDelay } from './rfqs-queries';
import * as api from './stock-returns-api';

export const useStockReturns = (params: AdministrationListParams, enabled: boolean) =>
  useQuery({
    queryKey: stockReturnListKey(params),
    queryFn: () => api.listStockReturns(params),
    placeholderData: (prev) => prev,
    enabled,
  });

/** One return's record; while a file is scanned, it asks again on the scan's own wait. */
export const useStockReturn = (id: string) =>
  useQuery({
    queryKey: stockReturnKey(id),
    queryFn: () => api.getStockReturn(id),
    enabled: id !== '',
    retry: false,
    refetchInterval: (query) => documentScanDelay(query, Date.now()),
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  });

/** What a return's write moves: the returns, their issues, the requests of those, and the stock. */
export const STOCK_RETURN_SUBTREES = [
  administrationKeys.stockReturns,
  administrationKeys.stockIssues,
  administrationKeys.materialRequests,
  administrationKeys.stock,
] as const;

/** The refusals of an act that mean the return moved on, so it is re-read. */
export const STOCK_RETURN_ACT_REREADS = [
  ErrorCodes.STALE_DOCUMENT,
  ErrorCodes.ADMINISTRATION_INVALID_TRANSITION,
] as const;

/** The same, and what can refuse a posting: its issue, an item's unit, its store. It takes nothing out. */
export const STOCK_RETURN_POST_REREADS = [
  ...STOCK_RETURN_ACT_REREADS,
  ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
  ErrorCodes.ADMINISTRATION_ITEM_UNIT_CHANGED,
  ErrorCodes.ADMINISTRATION_WAREHOUSE_INACTIVE,
] as const;

export const usePostStockReturn = () =>
  useAdministrationAct(
    ({ id, body }: { id: string; body: PostAdministrationStockDocument }) =>
      api.postStockReturn(id, body),
    STOCK_RETURN_SUBTREES,
    STOCK_RETURN_POST_REREADS,
  );

export const useCancelStockReturn = () =>
  useAdministrationAct(
    ({ id, body }: { id: string; body: CancelAdministrationStockDocument }) =>
      api.cancelStockReturn(id, body),
    STOCK_RETURN_SUBTREES,
    STOCK_RETURN_ACT_REREADS,
  );

export const useAddStockReturnAttachment = () =>
  useAdministrationAct(
    (input: api.AddStockReturnAttachmentInput) => api.addStockReturnAttachment(input),
    STOCK_RETURN_SUBTREES,
    STOCK_RETURN_ACT_REREADS,
  );

export const useRemoveStockReturnAttachment = () =>
  useAdministrationAct(
    (input: { id: string; attachmentId: string; version: number }) =>
      api.removeStockReturnAttachment(input),
    STOCK_RETURN_SUBTREES,
    STOCK_RETURN_ACT_REREADS,
  );
