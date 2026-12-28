// TanStack Query hooks for the purchase orders (ADR-013; P4 plan §9.4, §10). Every write re-reads the
// `purchaseOrders` subtree, the register and each record alike; the `purchaseRequests` subtree, whose
// lines say how much of them is ordered and whose queue says on which order; the `rfqs` subtree,
// whose record lists its award's orders; and what waits on senior management (`executive/decisions`).
// The branch signal of `administration.purchaseOrder` re-reads the same four for every other reader.
//
// An act refused because the order moved on — a stale version (409 `STALE_DOCUMENT`), a status that no
// longer allows it (422 `ADMINISTRATION_INVALID_TRANSITION`), or a decision already settled (422
// `ADMINISTRATION_APPROVAL_NOT_PENDING`) — re-reads them too, so the record behind its dialog shows the
// order as it now is. So does a save, a submission or a cancel of a part refused for what the order
// asks or holds, and an order's end refused for a goods receipt: another act may have taken it, or a
// store recorded one, since. And so does an act no answer came to, which may have landed. The issue is
// such an act (P4.W4); the signed copy's two add 404 `NOT_FOUND`, for another reader may have taken it
// off already.
//
// THE PRINT IS A WRITE HERE, unlike the RFQ's: a paper of record is counted on the order, and the count
// and its day come from the record alone. So it re-reads as every write does, and on each refusal of
// its own too: no such paper now, no such order, or the key is out of its reach.
//
// No signal says that a file's scan has answered, so the record asks again on the module's scan wait
// while its signed copy is pending, as the RFQ's does.
//
// WHOEVER HOLDS `.approve` ALONE JOINS NO ROOM (P4 plan §10.1), so no signal reaches them: what awaits
// their decision and the record they decide on are read again on the return to the tab.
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
  type CancelAdministrationPurchaseOrderRemainder,
  type CloseAdministrationPurchaseOrder,
  type CreateAdministrationPurchaseOrder,
  type DecideAdministrationPurchaseOrder,
  type IssueAdministrationPurchaseOrder,
  type ReturnAdministrationPurchaseOrder,
  type SubmitAdministrationPurchaseOrder,
  type UpdateAdministrationPurchaseOrder,
} from '@ecms/contracts';
import {
  administrationKeys,
  purchaseOrderAwardKey,
  purchaseOrderKey,
  purchaseOrderListKey,
  purchaseOrdersAwaitingDecisionKey,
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
import { scanDelay } from './rfqs-queries';

export const usePurchaseOrders = (params: AdministrationListParams) =>
  useQuery({
    queryKey: purchaseOrderListKey(params),
    queryFn: () => api.listPurchaseOrders(params),
    placeholderData: (prev) => prev,
  });

/** What awaits a decision within the reader's `.approve` reach — paging only (P4.W3). */
export const usePurchaseOrdersAwaitingDecision = (
  params: AdministrationListParams,
  enabled = true,
) =>
  useQuery({
    queryKey: purchaseOrdersAwaitingDecisionKey(params),
    queryFn: () => api.listPurchaseOrdersAwaitingDecision(params),
    placeholderData: (prev) => prev,
    enabled,
    refetchOnWindowFocus: true,
  });

/** One order's record; while its signed copy is being scanned, it asks again on the scan's own wait. */
export const usePurchaseOrder = (id: string) =>
  useQuery({
    queryKey: purchaseOrderKey(id),
    queryFn: () => api.getPurchaseOrder(id),
    enabled: id !== '',
    retry: false,
    refetchInterval: (query) => {
      const copy = query.state.data?.signedCopy;
      return scanDelay(query, copy ? [copy] : [], Date.now());
    },
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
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

/**
 * What an order's write moves: the orders, the requests it buys for, its RFQ's record, what the stock's
 * lists say is on order, what a draft receipt says is still to come of it, and what waits on senior
 * management.
 */
export const PURCHASE_ORDER_SUBTREES = [
  administrationKeys.purchaseOrders,
  administrationKeys.purchaseRequests,
  administrationKeys.rfqs,
  administrationKeys.stock,
  administrationKeys.goodsReceipts,
  ['executive', 'decisions'],
] as const;

/** The refusals of an act that mean the order moved on, so it is re-read. */
export const PURCHASE_ORDER_ACT_REREADS = [
  ErrorCodes.STALE_DOCUMENT,
  ErrorCodes.ADMINISTRATION_APPROVAL_NOT_PENDING,
  ErrorCodes.ADMINISTRATION_INVALID_TRANSITION,
] as const;

/** The same, and what can refuse an order for what it asks or holds: what is left was taken. */
export const PURCHASE_ORDER_JUDGED_REREADS = [
  ...PURCHASE_ORDER_ACT_REREADS,
  ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
  ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE,
] as const;

/** The signed copy's: another reader may have taken it off already (P4.W4). */
export const PURCHASE_ORDER_SIGNED_COPY_REREADS = [
  ...PURCHASE_ORDER_ACT_REREADS,
  ErrorCodes.NOT_FOUND,
] as const;

/** The print's, which goes by no version: each says that what the record offers is out of date. */
export const PURCHASE_ORDER_PRINT_REREADS = [
  ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
  ErrorCodes.FORBIDDEN,
  ErrorCodes.NOT_FOUND,
] as const;

/** What a create does once it is answered; one that may have saved its draft re-reads as if it had. */
export const createPurchaseOrderCallbacks = (qc: QueryClient): WriteCallbacks =>
  orMaybeStored(writeCallbacks(qc, PURCHASE_ORDER_SUBTREES, PURCHASE_ORDER_JUDGED_REREADS));

/** The same of a submission. */
export const submitPurchaseOrderCallbacks = createPurchaseOrderCallbacks;

/** The same of the cancel of a part, which its lines' quantities can refuse. */
export const cancelPurchaseOrderRemainderCallbacks = createPurchaseOrderCallbacks;

/** The same of the two acts that end an order, which a goods receipt can refuse (P5.W5b). */
export const endPurchaseOrderCallbacks = createPurchaseOrderCallbacks;

/** What a decision, a return and an issue do once answered; one that may have landed re-reads too. */
export const actPurchaseOrderCallbacks = (qc: QueryClient): WriteCallbacks =>
  orMaybeStored(writeCallbacks(qc, PURCHASE_ORDER_SUBTREES, PURCHASE_ORDER_ACT_REREADS));

/** The same of the signed copy filed or taken off, by its own refusals (P4.W4). */
export const purchaseOrderSignedCopyCallbacks = (qc: QueryClient): WriteCallbacks =>
  orMaybeStored(writeCallbacks(qc, PURCHASE_ORDER_SUBTREES, PURCHASE_ORDER_SIGNED_COPY_REREADS));

/** The same of a print, which may have been counted though its paper never came (P4.W4). */
export const printPurchaseOrderCallbacks = (qc: QueryClient): WriteCallbacks =>
  orMaybeStored(writeCallbacks(qc, PURCHASE_ORDER_SUBTREES, PURCHASE_ORDER_PRINT_REREADS));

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

export const useDecidePurchaseOrder = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: DecideAdministrationPurchaseOrder }) =>
      api.decidePurchaseOrder(id, body),
    ...actPurchaseOrderCallbacks(qc),
  });
};

export const useReturnPurchaseOrder = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: ReturnAdministrationPurchaseOrder }) =>
      api.returnPurchaseOrder(id, body),
    ...actPurchaseOrderCallbacks(qc),
  });
};

export const useIssuePurchaseOrder = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: IssueAdministrationPurchaseOrder }) =>
      api.issuePurchaseOrder(id, body),
    ...actPurchaseOrderCallbacks(qc),
  });
};

export const useCancelPurchaseOrder = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: CancelAdministrationPurchaseOrder }) =>
      api.cancelPurchaseOrder(id, body),
    ...endPurchaseOrderCallbacks(qc),
  });
};

export const useClosePurchaseOrder = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: CloseAdministrationPurchaseOrder }) =>
      api.closePurchaseOrder(id, body),
    ...endPurchaseOrderCallbacks(qc),
  });
};

export const useCancelPurchaseOrderRemainder = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: CancelAdministrationPurchaseOrderRemainder }) =>
      api.cancelPurchaseOrderRemainder(id, body),
    ...cancelPurchaseOrderRemainderCallbacks(qc),
  });
};

// ── The paper and the signed copy (P4.W4) ───────────────────────────────────

/** A print. A preview is not counted, so its re-read finds the record as it was. */
export const usePrintPurchaseOrder = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.printPurchaseOrder(id),
    ...printPurchaseOrderCallbacks(qc),
  });
};

export const useFilePurchaseOrderSignedCopy = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.filePurchaseOrderSignedCopy,
    ...purchaseOrderSignedCopyCallbacks(qc),
  });
};

export const useRemovePurchaseOrderSignedCopy = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.removePurchaseOrderSignedCopy,
    ...purchaseOrderSignedCopyCallbacks(qc),
  });
};
