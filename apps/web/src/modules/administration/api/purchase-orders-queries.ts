// TanStack Query hooks for the purchase orders (ADR-013; P4 plan §9.4, §10). Every write re-reads the
// `purchaseOrders` subtree, the register and each record alike; the `purchaseRequests` subtree, whose
// lines say how much of them is ordered and whose queue says on which order; and the `rfqs` subtree,
// whose record lists its award's orders. The branch signal of `administration.purchaseOrder` re-reads
// the same three for every other reader.
//
// An act refused because the order moved on — a stale version (409 `STALE_DOCUMENT`), or a status that
// no longer allows it (422 `ADMINISTRATION_INVALID_TRANSITION`) — re-reads them too, so the record
// behind its dialog shows the order as it now is. So does a save or a submission refused for what the
// order asks: another order may have taken it since, and the award's reading says what is left.
import {
  isCancelledError,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import {
  ErrorCodes,
  type AdministrationPurchaseOrderDetailDto,
  type CancelAdministrationPurchaseOrder,
  type CreateAdministrationPurchaseOrder,
  type SubmitAdministrationPurchaseOrder,
  type UpdateAdministrationPurchaseOrder,
} from '@ecms/contracts';
import {
  administrationKeys,
  purchaseOrderAwardKey,
  purchaseOrderKey,
  purchaseOrderListKey,
} from './administration-keys';
import { draftMoved } from '../lib/refusals';
import {
  orMaybeStored,
  useAdministrationWrite,
  writeCallbacks,
  type WriteCallbacks,
} from './catalog-queries';
import { type AdministrationListParams } from './catalog-api';
import * as api from './purchase-orders-api';

export const usePurchaseOrders = (params: AdministrationListParams) =>
  useQuery({
    queryKey: purchaseOrderListKey(params),
    queryFn: () => api.listPurchaseOrders(params),
    placeholderData: (prev) => prev,
  });

export const usePurchaseOrder = (id: string) =>
  useQuery({
    queryKey: purchaseOrderKey(id),
    queryFn: () => api.getPurchaseOrder(id),
    enabled: id !== '',
    retry: false,
  });

/**
 * The order as it now is — what the editor rebases on after a stale save. The save's refusal has already
 * begun a re-read of the subtree, which the app's client cancels for this one, for the order is held
 * (`EcmsQueryClient.fetchQuery`). A re-read of the subtree that lands meanwhile (the branch signal)
 * replaces this one, which its answer settles; a read dropped with none in its place is asked again,
 * rather than call the order unread. Only a read that failed rejects.
 */
export const rereadPurchaseOrder = (
  qc: QueryClient,
  id: string,
): Promise<AdministrationPurchaseOrderDetailDto> =>
  qc
    .fetchQuery({
      queryKey: purchaseOrderKey(id),
      queryFn: () => api.getPurchaseOrder(id),
      staleTime: 0,
    })
    .catch((error: unknown) =>
      isCancelledError(error) ? rereadPurchaseOrder(qc, id) : Promise.reject(error),
    );

export const useRereadPurchaseOrder = (): ((
  id: string,
) => Promise<AdministrationPurchaseOrderDetailDto>) => {
  const qc = useQueryClient();
  return (id) => rereadPurchaseOrder(qc, id);
};

/**
 * What may still be ordered of an award: for a new order (`purchaseOrderId` null), of every supplier it
 * chose; for a draft, of its own quotation alone. The API finds the draft for whoever may edit it: it refuses
 * an account with neither the create nor the edit, answers a 404 where the edit does not reach the
 * draft, and a 422 for an order that is no longer one. So the record asks only of a draft it lists the
 * edit on. It is asked again with the order after every write and signal, so the reader who cancels a
 * draft is refused here in the same moment: the page reads the order instead, and nothing is toasted.
 */
export const usePurchaseOrderAward = (
  rfqId: string,
  purchaseOrderId: string | null,
  enabled: boolean,
) =>
  useQuery({
    queryKey: purchaseOrderAwardKey(rfqId, purchaseOrderId),
    queryFn: () =>
      api.getPurchaseOrderAward({
        rfqId,
        ...(purchaseOrderId === null ? {} : { purchaseOrderId }),
      }),
    enabled,
    retry: false,
    meta: { pageShows: draftMoved },
  });

/** What an order's write moves: the orders, the requests it buys for, and its RFQ's record. */
export const PURCHASE_ORDER_SUBTREES = [
  administrationKeys.purchaseOrders,
  administrationKeys.purchaseRequests,
  administrationKeys.rfqs,
] as const;

/** The refusals of an act that mean the order moved on, so it is re-read. */
export const PURCHASE_ORDER_ACT_REREADS = [
  ErrorCodes.STALE_DOCUMENT,
  ErrorCodes.ADMINISTRATION_INVALID_TRANSITION,
] as const;

/** The same, and what can refuse a draft without its version having moved: what is left was taken. */
export const PURCHASE_ORDER_JUDGED_REREADS = [
  ...PURCHASE_ORDER_ACT_REREADS,
  ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
  ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE,
] as const;

/** What a create does once it is answered; one that may have saved its draft re-reads as if it had. */
export const createPurchaseOrderCallbacks = (qc: QueryClient): WriteCallbacks =>
  orMaybeStored(writeCallbacks(qc, PURCHASE_ORDER_SUBTREES, PURCHASE_ORDER_JUDGED_REREADS));

/** The same of a submission. */
export const submitPurchaseOrderCallbacks = createPurchaseOrderCallbacks;

export const useCreatePurchaseOrder = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateAdministrationPurchaseOrder) => api.createPurchaseOrder(body),
    ...createPurchaseOrderCallbacks(qc),
  });
};

export const useUpdatePurchaseOrder = () =>
  useAdministrationWrite(
    ({ id, body }: { id: string; body: UpdateAdministrationPurchaseOrder }) =>
      api.updatePurchaseOrder(id, body),
    PURCHASE_ORDER_SUBTREES,
    PURCHASE_ORDER_JUDGED_REREADS,
  );

export const useSubmitPurchaseOrder = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: SubmitAdministrationPurchaseOrder }) =>
      api.submitPurchaseOrder(id, body),
    ...submitPurchaseOrderCallbacks(qc),
  });
};

export const useCancelPurchaseOrder = () =>
  useAdministrationWrite(
    ({ id, body }: { id: string; body: CancelAdministrationPurchaseOrder }) =>
      api.cancelPurchaseOrder(id, body),
    PURCHASE_ORDER_SUBTREES,
    PURCHASE_ORDER_ACT_REREADS,
  );
