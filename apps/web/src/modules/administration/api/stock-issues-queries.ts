// TanStack Query hooks for the stock issues (ADR-013; P6 plan §9.4, §10). Every write re-reads the
// `stockIssues` subtree, the register and each record alike; the `materialRequests` subtree, whose record says
// how much of it was issued, and where a request's own issues are kept; the `stockReturns` subtree, whose
// drafts say what may still come back of an issue; and the `stock` subtree, which a posting moves. The branch
// signal of `administration.stockIssue` re-reads the first two's own for every other reader.
//
// An act refused because the issue moved on — a stale version (409 `STALE_DOCUMENT`), or a status that no
// longer allows it (422 `ADMINISTRATION_INVALID_TRANSITION`) — re-reads them too, so the record behind its
// dialog shows the issue as it now is. So does a save refused for what its request still gives (422
// `ADMINISTRATION_TRANSITION_BLOCKED`), which moves no version of the issue's; a posting refused for what its
// store holds or how its items are counted, no more than that; and an act no answer came to, which may have
// landed (`useAdministrationAct`).
//
// NO SIGNAL SAYS WHAT ELSE A DRAFT IS SHOWN WITH: what its store holds, and whether its request still takes
// one. So its record is read again on the return to the tab, and what is left to issue of its request with it;
// and so are a request's issues, for whoever holds the request's `.approve` and not its `.view` opens that
// page and joins no room.
import {
  isCancelledError,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import {
  ErrorCodes,
  type AdministrationStockIssueDetailDto,
  type CancelAdministrationStockDocument,
  type CreateAdministrationStockIssue,
  type PostAdministrationStockDocument,
  type UpdateAdministrationStockIssue,
} from '@ecms/contracts';
import {
  administrationKeys,
  issuableLinesKey,
  issueReturnableLinesKey,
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

/**
 * What is left to issue of a request, and what its store holds of it. No page is kept: another request's lines
 * must never show here. A new issue is filled from it once, and no signal says that the store holds less, so
 * what an earlier visit read is asked again at once.
 */
export const useIssuableLines = (materialRequestId: string, enabled: boolean) =>
  useQuery({
    queryKey: issuableLinesKey(materialRequestId),
    queryFn: () => api.getIssuableLines(materialRequestId),
    enabled,
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: true,
  });

/**
 * What may still come back of a posted issue. No page is kept: another issue's lines must never show here.
 * Whoever writes returns and opens no issue joins no room of it, so it is read again on the return to the tab.
 */
export const useIssueReturnableLines = (stockIssueId: string, enabled: boolean) =>
  useQuery({
    queryKey: issueReturnableLinesKey(stockIssueId),
    queryFn: () => api.getIssueReturnableLines(stockIssueId),
    enabled,
    retry: false,
    refetchOnWindowFocus: true,
  });

/**
 * The issue as it now is — what the editor rebases on after a stale save. A read dropped with none in its
 * place is asked again, as a receipt's (`rereadGoodsReceipt`); only a read that failed rejects.
 */
export const rereadStockIssue = (
  qc: QueryClient,
  id: string,
): Promise<AdministrationStockIssueDetailDto> =>
  qc
    .fetchQuery({
      queryKey: stockIssueKey(id),
      queryFn: () => api.getStockIssue(id),
      staleTime: 0,
    })
    .catch((error: unknown) =>
      isCancelledError(error) ? rereadStockIssue(qc, id) : Promise.reject(error),
    );

export const useRereadStockIssue = (): ((
  id: string,
) => Promise<AdministrationStockIssueDetailDto>) => {
  const qc = useQueryClient();
  return (id) => rereadStockIssue(qc, id);
};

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

/** What can refuse a save: a draft that moved on, or its request, of which others may have issued since. */
export const STOCK_ISSUE_SAVE_REREADS = [
  ...STOCK_ISSUE_ACT_REREADS,
  ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
] as const;

/** The same, and what can refuse a posting: what its store holds, an item's unit, the store itself. */
export const STOCK_ISSUE_POST_REREADS = [
  ...STOCK_ISSUE_SAVE_REREADS,
  ErrorCodes.ADMINISTRATION_INSUFFICIENT_STOCK,
  ErrorCodes.ADMINISTRATION_ITEM_UNIT_CHANGED,
  ErrorCodes.ADMINISTRATION_WAREHOUSE_INACTIVE,
] as const;

// Not `useStockDocumentSave`, which forgets what the item box found: an issue's lines are its request's.
export const useCreateStockIssue = () =>
  useAdministrationAct(
    (body: CreateAdministrationStockIssue) => api.createStockIssue(body),
    STOCK_ISSUE_SUBTREES,
    STOCK_ISSUE_SAVE_REREADS,
  );

export const useUpdateStockIssue = () =>
  useAdministrationAct(
    ({ id, body }: { id: string; body: UpdateAdministrationStockIssue }) =>
      api.updateStockIssue(id, body),
    STOCK_ISSUE_SUBTREES,
    STOCK_ISSUE_SAVE_REREADS,
  );

export const usePostStockIssue = () =>
  useAdministrationAct(
    ({ id, body }: { id: string; body: PostAdministrationStockDocument }) =>
      api.postStockIssue(id, body),
    STOCK_ISSUE_SUBTREES,
    STOCK_ISSUE_POST_REREADS,
  );

export const useCancelStockIssue = () =>
  useAdministrationAct(
    ({ id, body }: { id: string; body: CancelAdministrationStockDocument }) =>
      api.cancelStockIssue(id, body),
    STOCK_ISSUE_SUBTREES,
    STOCK_ISSUE_ACT_REREADS,
  );
