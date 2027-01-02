// TanStack Query hooks for the stock issues (ADR-013; P6 plan §9.4, §10). Every write re-reads the
// `stockIssues` subtree, the register and each record alike; the `materialRequests` subtree, whose record says
// how much of it was issued, and where a request's own issues are kept; the `stockReturns` subtree, whose drafts say what may
// still come back of an issue; and the `stock` subtree, which a posting moves. The branch signal of
// `administration.stockIssue` re-reads the first two's own for every other reader.
//
// An act refused because the issue moved on — a stale version (409 `STALE_DOCUMENT`), or a status that no
// longer allows it (422 `ADMINISTRATION_INVALID_TRANSITION`) — re-reads them too, so the record behind its
// dialog shows the issue as it now is. So does an act no answer came to, which may have landed
// (`useAdministrationAct`).
//
// NO SIGNAL SAYS WHAT ELSE A DRAFT IS SHOWN WITH: what its store holds, and whether its request still takes
// one. So its record is read again on the return to the tab; and so are a request's issues, for whoever holds
// the request's `.approve` and not its `.view` opens that page and joins no room.
import { useQuery } from '@tanstack/react-query';
import { ErrorCodes, type CancelAdministrationStockDocument } from '@ecms/contracts';
import {
  administrationKeys,
  requestStockIssuesKey,
  stockIssueKey,
  stockIssueListKey,
} from './administration-keys';
import { useAdministrationAct } from './catalog-queries';
import { type AdministrationListParams } from './catalog-api';
import * as api from './stock-issues-api';

export const useStockIssues = (params: AdministrationListParams, enabled = true) =>
  useQuery({
    queryKey: stockIssueListKey(params),
    queryFn: () => api.listStockIssues(params),
    placeholderData: (prev) => prev,
    enabled,
  });

/** One issue's record. */
export const useStockIssue = (id: string) =>
  useQuery({
    queryKey: stockIssueKey(id),
    queryFn: () => api.getStockIssue(id),
    enabled: id !== '',
    retry: false,
    refetchOnWindowFocus: true,
  });

/** A request's issues, once it was approved. No page is kept: another request's must never show here. */
export const useRequestStockIssues = (id: string, enabled: boolean) =>
  useQuery({
    queryKey: requestStockIssuesKey(id),
    queryFn: () => api.listRequestStockIssues(id),
    enabled,
    retry: false,
    refetchOnWindowFocus: true,
  });

/** What an issue's write moves: the issues, their requests, what may come back of them, and the stock. */
export const STOCK_ISSUE_SUBTREES = [
  administrationKeys.stockIssues,
  administrationKeys.materialRequests,
  administrationKeys.stockReturns,
  administrationKeys.stock,
] as const;

/** The refusals of an act that mean the issue moved on, so it is re-read. */
export const STOCK_ISSUE_ACT_REREADS = [
  ErrorCodes.STALE_DOCUMENT,
  ErrorCodes.ADMINISTRATION_INVALID_TRANSITION,
] as const;

export const useCancelStockIssue = () =>
  useAdministrationAct(
    ({ id, body }: { id: string; body: CancelAdministrationStockDocument }) =>
      api.cancelStockIssue(id, body),
    STOCK_ISSUE_SUBTREES,
    STOCK_ISSUE_ACT_REREADS,
  );
