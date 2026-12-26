// TanStack Query hooks for the stock adjustments (ADR-013; P5 plan §9.4, §10). Every write re-reads the
// `stockAdjustments` subtree, the register and each record alike; the `stock` subtree, for the approval
// that settles one moves its stock; and what waits on senior management (`executive/decisions`). The
// branch signal of `administration.stockAdjustment` re-reads the first for every other reader, and the
// stock topic, which a posting raises too, the second.
//
// An act refused because the adjustment moved on — a stale version (409 `STALE_DOCUMENT`), a status that
// no longer allows it (422 `ADMINISTRATION_INVALID_TRANSITION`), or a decision already settled (422
// `ADMINISTRATION_APPROVAL_NOT_PENDING`) — re-reads them too, so the record behind its dialog shows the
// adjustment as it now is. So does a submission refused for what the draft holds, and a decision or a
// return refused for what the store has or where the department lies: neither raises the version. And so
// does an act no answer came to, which may have landed: a create and an edit too, whose editor keeps what
// it sent for the next save to settle. The files' two add nothing: a file taken off already has raised the
// version, which the server judges first.
//
// A create and an edit re-read the items too: one refused for an item, of another unit or no longer
// stocked, sends its writer back to the item box, which must not offer what it read before.
//
// No signal says that a file's scan has answered, so the record asks again on the module's scan wait
// while one of its files is pending, as a request's does.
//
// WHOEVER HOLDS `.approve` ALONE JOINS NO ROOM (P5 plan §10.1), so no signal reaches them: what awaits
// their decision and the record they decide on are read again on the return to the tab.
import {
  isCancelledError,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import {
  ErrorCodes,
  type AdministrationStockAdjustmentDetailDto,
  type CancelAdministrationStockAdjustment,
  type CreateAdministrationStockAdjustment,
  type DecideAdministrationStockAdjustment,
  type ReturnAdministrationStockAdjustment,
  type SubmitAdministrationStockAdjustment,
  type UpdateAdministrationStockAdjustment,
} from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import {
  administrationKeys,
  stockAdjustmentKey,
  stockAdjustmentListKey,
  stockAdjustmentsAwaitingDecisionKey,
} from './administration-keys';
import { useAdministrationAct } from './catalog-queries';
import { type AdministrationListParams } from './catalog-api';
import { scanDelay } from './rfqs-queries';
import * as api from './stock-adjustments-api';

export const useStockAdjustments = (params: AdministrationListParams) =>
  useQuery({
    queryKey: stockAdjustmentListKey(params),
    queryFn: () => api.listStockAdjustments(params),
    placeholderData: (prev) => prev,
  });

/** What awaits a decision within the reader's `.approve` reach — paging only. */
export const useStockAdjustmentsAwaitingDecision = (
  params: AdministrationListParams,
  enabled = true,
) =>
  useQuery({
    queryKey: stockAdjustmentsAwaitingDecisionKey(params),
    queryFn: () => api.listStockAdjustmentsAwaitingDecision(params),
    placeholderData: (prev) => prev,
    enabled,
    refetchOnWindowFocus: true,
  });

/** One adjustment's record; while a file of it is being scanned, it asks again on the scan's own wait. */
export const useStockAdjustment = (id: string) =>
  useQuery({
    queryKey: stockAdjustmentKey(id),
    queryFn: () => api.getStockAdjustment(id),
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
 * The adjustment as it now is — what the editor rebases on after a stale save. A read dropped with none in
 * its place is asked again, as an order's (`rereadPurchaseOrder`); only a read that failed rejects.
 */
export const rereadStockAdjustment = (
  qc: QueryClient,
  id: string,
): Promise<AdministrationStockAdjustmentDetailDto> =>
  qc
    .fetchQuery({
      queryKey: stockAdjustmentKey(id),
      queryFn: () => api.getStockAdjustment(id),
      staleTime: 0,
    })
    .catch((error: unknown) =>
      isCancelledError(error) ? rereadStockAdjustment(qc, id) : Promise.reject(error),
    );

export const useRereadStockAdjustment = (): ((
  id: string,
) => Promise<AdministrationStockAdjustmentDetailDto>) => {
  const qc = useQueryClient();
  return (id) => rereadStockAdjustment(qc, id);
};

/** What an adjustment's write moves: the adjustments, the stock, and what waits on senior management. */
export const STOCK_ADJUSTMENT_SUBTREES = [
  administrationKeys.stockAdjustments,
  administrationKeys.stock,
  ['executive', 'decisions'],
] as const;

/** The refusals of an act that mean the adjustment moved on, so it is re-read. */
export const STOCK_ADJUSTMENT_ACT_REREADS = [
  ErrorCodes.STALE_DOCUMENT,
  ErrorCodes.ADMINISTRATION_APPROVAL_NOT_PENDING,
  ErrorCodes.ADMINISTRATION_INVALID_TRANSITION,
] as const;

/** The same, and what can refuse a draft for what it holds: an item, a file or its store since. */
export const STOCK_ADJUSTMENT_JUDGED_REREADS = [
  ...STOCK_ADJUSTMENT_ACT_REREADS,
  ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
  ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE,
] as const;

/** The same, and what can refuse a decision: the store no longer holds what a line takes out. */
export const STOCK_ADJUSTMENT_DECISION_REREADS = [
  ...STOCK_ADJUSTMENT_ACT_REREADS,
  ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
  ErrorCodes.ADMINISTRATION_INSUFFICIENT_STOCK,
] as const;

/** What a create or an edit moves, and what it may be refused for having read before. */
export const STOCK_ADJUSTMENT_SAVE_SUBTREES = [
  ...STOCK_ADJUSTMENT_SUBTREES,
  administrationKeys.items,
] as const;

/** What a submission is refused for, and a unit that is no longer the item's. */
export const STOCK_ADJUSTMENT_SAVE_REREADS = [
  ...STOCK_ADJUSTMENT_JUDGED_REREADS,
  ErrorCodes.ADMINISTRATION_ITEM_UNIT_CHANGED,
] as const;

/**
 * A save, and what a unit that changed since makes of it: the reader is told to pick the item again, so
 * what the items' boxes found before goes whole. Kept while it is read again, it would offer the old unit.
 */
const useStockAdjustmentSave = <TInput>(
  save: (input: TInput) => Promise<AdministrationStockAdjustmentDetailDto | undefined>,
) => {
  const qc = useQueryClient();
  return useAdministrationAct(
    (input: TInput) =>
      save(input).catch((error: unknown) => {
        if (
          error instanceof ApiError &&
          error.code === ErrorCodes.ADMINISTRATION_ITEM_UNIT_CHANGED
        ) {
          qc.removeQueries({ queryKey: administrationKeys.items, type: 'inactive' });
        }
        throw error;
      }),
    STOCK_ADJUSTMENT_SAVE_SUBTREES,
    STOCK_ADJUSTMENT_SAVE_REREADS,
  );
};

export const useCreateStockAdjustment = () =>
  useStockAdjustmentSave((body: CreateAdministrationStockAdjustment) =>
    api.createStockAdjustment(body),
  );

export const useUpdateStockAdjustment = () =>
  useStockAdjustmentSave(
    ({ id, body }: { id: string; body: UpdateAdministrationStockAdjustment }) =>
      api.updateStockAdjustment(id, body),
  );

export const useSubmitStockAdjustment = () =>
  useAdministrationAct(
    ({ id, body }: { id: string; body: SubmitAdministrationStockAdjustment }) =>
      api.submitStockAdjustment(id, body),
    STOCK_ADJUSTMENT_SUBTREES,
    STOCK_ADJUSTMENT_JUDGED_REREADS,
  );

export const useDecideStockAdjustment = () =>
  useAdministrationAct(
    ({ id, body }: { id: string; body: DecideAdministrationStockAdjustment }) =>
      api.decideStockAdjustment(id, body),
    STOCK_ADJUSTMENT_SUBTREES,
    STOCK_ADJUSTMENT_DECISION_REREADS,
  );

export const useReturnStockAdjustment = () =>
  useAdministrationAct(
    ({ id, body }: { id: string; body: ReturnAdministrationStockAdjustment }) =>
      api.returnStockAdjustment(id, body),
    STOCK_ADJUSTMENT_SUBTREES,
    STOCK_ADJUSTMENT_DECISION_REREADS,
  );

export const useCancelStockAdjustment = () =>
  useAdministrationAct(
    ({ id, body }: { id: string; body: CancelAdministrationStockAdjustment }) =>
      api.cancelStockAdjustment(id, body),
    STOCK_ADJUSTMENT_SUBTREES,
    STOCK_ADJUSTMENT_ACT_REREADS,
  );

export const useAddStockAdjustmentAttachment = () =>
  useAdministrationAct(
    (input: api.AddStockAdjustmentAttachmentInput) => api.addStockAdjustmentAttachment(input),
    STOCK_ADJUSTMENT_SUBTREES,
    STOCK_ADJUSTMENT_ACT_REREADS,
  );

export const useRemoveStockAdjustmentAttachment = () =>
  useAdministrationAct(
    (input: { id: string; attachmentId: string; version: number }) =>
      api.removeStockAdjustmentAttachment(input),
    STOCK_ADJUSTMENT_SUBTREES,
    STOCK_ADJUSTMENT_ACT_REREADS,
  );
