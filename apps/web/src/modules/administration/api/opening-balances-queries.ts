// TanStack Query hooks for the opening balances (ADR-013; P5 plan §9.4, §10). Every write re-reads the
// `openingBalances` subtree, the register and each record alike, and the `stock` subtree, for a posting
// moves it. The branch signal of `administration.openingBalance` re-reads the first for every other
// reader, and the stock topic, which a posting raises too, the second.
//
// An act refused because the opening moved on — a stale version (409 `STALE_DOCUMENT`), or a status that no
// longer allows it (422 `ADMINISTRATION_INVALID_TRANSITION`) — re-reads them too, so the record behind its
// dialog shows the opening as it now is. So does a posting refused for its items, its store or whoever
// presses it: none of the three raises the version. And so does an act no answer came to, which may have
// landed. A row of the stock not ready is asked for again as it stands, and re-reads nothing.
//
// A create and an edit re-read the items too: one refused for an item sends its writer back to the item
// box, which must not offer what it read before.
//
// No signal says that a file's scan has answered, so the record asks again on the module's scan wait
// while one of its files is pending, as a request's does.
import {
  isCancelledError,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import {
  ErrorCodes,
  type AdministrationOpeningBalanceDetailDto,
  type CancelAdministrationStockDocument,
  type CreateAdministrationOpeningBalance,
  type PostAdministrationStockDocument,
  type UpdateAdministrationOpeningBalance,
} from '@ecms/contracts';
import {
  administrationKeys,
  openingBalanceKey,
  openingBalanceListKey,
} from './administration-keys';
import { useAdministrationAct, useStockDocumentSave } from './catalog-queries';
import { type AdministrationListParams } from './catalog-api';
import { scanDelay } from './rfqs-queries';
import * as api from './opening-balances-api';

export const useOpeningBalances = (params: AdministrationListParams) =>
  useQuery({
    queryKey: openingBalanceListKey(params),
    queryFn: () => api.listOpeningBalances(params),
    placeholderData: (prev) => prev,
  });

/** One opening's record; while a file of it is being scanned, it asks again on the scan's own wait. */
export const useOpeningBalance = (id: string) =>
  useQuery({
    queryKey: openingBalanceKey(id),
    queryFn: () => api.getOpeningBalance(id),
    enabled: id !== '',
    retry: false,
    refetchInterval: (query) =>
      scanDelay(
        query,
        (query.state.data?.attachments ?? []).map(({ attachmentId, scanStatus }) => ({
          fileId: attachmentId,
          scanStatus,
        })),
        Date.now(),
      ),
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  });

/**
 * The opening as it now is — what the editor rebases on after a stale save. A read dropped with none in
 * its place is asked again, as an order's (`rereadPurchaseOrder`); only a read that failed rejects.
 */
export const rereadOpeningBalance = (
  qc: QueryClient,
  id: string,
): Promise<AdministrationOpeningBalanceDetailDto> =>
  qc
    .fetchQuery({
      queryKey: openingBalanceKey(id),
      queryFn: () => api.getOpeningBalance(id),
      staleTime: 0,
    })
    .catch((error: unknown) =>
      isCancelledError(error) ? rereadOpeningBalance(qc, id) : Promise.reject(error),
    );

export const useRereadOpeningBalance = (): ((
  id: string,
) => Promise<AdministrationOpeningBalanceDetailDto>) => {
  const qc = useQueryClient();
  return (id) => rereadOpeningBalance(qc, id);
};

/** What an opening's write moves: the openings, and the stock. Nothing of one waits on management. */
export const OPENING_BALANCE_SUBTREES = [
  administrationKeys.openingBalances,
  administrationKeys.stock,
] as const;

/** The refusals of an act that mean the opening moved on, so it is re-read. */
export const OPENING_BALANCE_ACT_REREADS = [
  ErrorCodes.STALE_DOCUMENT,
  ErrorCodes.ADMINISTRATION_INVALID_TRANSITION,
] as const;

/** The same, and what can refuse a posting: its items, its store, or that its poster prepared it. */
export const OPENING_BALANCE_POST_REREADS = [
  ...OPENING_BALANCE_ACT_REREADS,
  ErrorCodes.ADMINISTRATION_SEPARATION_OF_DUTIES,
  ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
  ErrorCodes.ADMINISTRATION_ITEM_INACTIVE,
  ErrorCodes.ADMINISTRATION_ITEM_UNIT_CHANGED,
  ErrorCodes.ADMINISTRATION_WAREHOUSE_INACTIVE,
  ErrorCodes.ADMINISTRATION_OPENING_BALANCE_NOT_FIRST,
] as const;

/** What a create or an edit moves, and what it may be refused for having read before. */
export const OPENING_BALANCE_SAVE_SUBTREES = [
  ...OPENING_BALANCE_SUBTREES,
  administrationKeys.items,
] as const;

/** What can refuse a save: a draft that moved on, its store, or an item that cannot stand in it. */
export const OPENING_BALANCE_SAVE_REREADS = [
  ...OPENING_BALANCE_ACT_REREADS,
  ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
  ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE,
  ErrorCodes.ADMINISTRATION_ITEM_UNIT_CHANGED,
  ErrorCodes.ADMINISTRATION_OPENING_BALANCE_NOT_FIRST,
] as const;

export const useCreateOpeningBalance = () =>
  useStockDocumentSave(
    (body: CreateAdministrationOpeningBalance) => api.createOpeningBalance(body),
    OPENING_BALANCE_SAVE_SUBTREES,
    OPENING_BALANCE_SAVE_REREADS,
  );

export const useUpdateOpeningBalance = () =>
  useStockDocumentSave(
    ({ id, body }: { id: string; body: UpdateAdministrationOpeningBalance }) =>
      api.updateOpeningBalance(id, body),
    OPENING_BALANCE_SAVE_SUBTREES,
    OPENING_BALANCE_SAVE_REREADS,
  );

export const usePostOpeningBalance = () =>
  useAdministrationAct(
    ({ id, body }: { id: string; body: PostAdministrationStockDocument }) =>
      api.postOpeningBalance(id, body),
    OPENING_BALANCE_SUBTREES,
    OPENING_BALANCE_POST_REREADS,
  );

export const useCancelOpeningBalance = () =>
  useAdministrationAct(
    ({ id, body }: { id: string; body: CancelAdministrationStockDocument }) =>
      api.cancelOpeningBalance(id, body),
    OPENING_BALANCE_SUBTREES,
    OPENING_BALANCE_ACT_REREADS,
  );

export const useAddOpeningBalanceAttachment = () =>
  useAdministrationAct(
    (input: api.AddOpeningBalanceAttachmentInput) => api.addOpeningBalanceAttachment(input),
    OPENING_BALANCE_SUBTREES,
    OPENING_BALANCE_ACT_REREADS,
  );

export const useRemoveOpeningBalanceAttachment = () =>
  useAdministrationAct(
    (input: { id: string; attachmentId: string; version: number }) =>
      api.removeOpeningBalanceAttachment(input),
    OPENING_BALANCE_SUBTREES,
    OPENING_BALANCE_ACT_REREADS,
  );
