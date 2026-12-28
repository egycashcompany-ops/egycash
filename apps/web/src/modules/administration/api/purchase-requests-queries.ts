// TanStack Query hooks for the purchase requests (ADR-013). Every write — a draft saved, a
// submission, a decision, a return, a cancel — re-reads the `purchaseRequests` subtree, the register
// and the record alike; a refusal for a moved `version` (409 `STALE_DOCUMENT`) re-reads it too, so
// the record behind a dialog shows the request as it now is and the dialog's next press carries
// the version it now has (`useAdministrationWrite`). An act's refusal for a status the request
// has left — a race lost to the decision that settled the chain (422
// `ADMINISTRATION_APPROVAL_NOT_PENDING`, P2 plan §8.3), or a submission or cancel after another
// act (422 `ADMINISTRATION_INVALID_TRANSITION`) — re-reads it as well: its words say to reload,
// and a reader outside the branch room (`.approve` without `.view`, P2 plan §10.1) gets no signal
// that would. So does an act that no answer came to, which may have landed (`useAdministrationAct`).
// The branch signal of `administration.purchaseRequest` refetches the same subtree for
// every reader in the branch room: the register, its grouped counts, the awaiting-decision list,
// the awaiting-sourcing list (P3.W1) and every record (P2.W2).
//
// A request's file still being scanned is not signalled when the scanner answers (no audit row, so
// no realtime signal, design §11.5), so the record reads itself again with the supplier papers'
// backoff while one is pending, and stops once none is (P2.W2).
import {
  isCancelledError,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import {
  ErrorCodes,
  type AdministrationPurchaseRequestDetailDto,
  type CancelAdministrationPurchaseRequest,
  type CancelAdministrationPurchaseRequestRemainder,
  type CreateAdministrationPurchaseRequest,
  type DecideAdministrationPurchaseRequest,
  type ReturnAdministrationPurchaseRequest,
  type SubmitAdministrationPurchaseRequest,
  type UpdateAdministrationPurchaseRequest,
} from '@ecms/contracts';
import {
  administrationKeys,
  awaitingDecisionKey,
  awaitingSourcingKey,
  purchaseRequestKey,
  purchaseRequestListKey,
  purchaseRequestSummaryKey,
} from './administration-keys';
import { nextScanWait, scanRecheckDelay, type ScanWait } from '../lib/supplier-view';
import {
  orMaybeStored,
  useAdministrationAct,
  useAdministrationWrite,
  writeCallbacks,
  type WriteCallbacks,
} from './catalog-queries';
import { type AdministrationListParams } from './catalog-api';
import * as api from './purchase-requests-api';

export const usePurchaseRequests = (params: AdministrationListParams, enabled = true) =>
  useQuery({
    queryKey: purchaseRequestListKey(params),
    queryFn: () => api.listPurchaseRequests(params),
    placeholderData: (prev) => prev,
    enabled,
  });

/** The register's grouped counts, under the same filters as its rows (P2.W2). */
export const usePurchaseRequestSummary = (params: AdministrationListParams, enabled = true) =>
  useQuery({
    queryKey: purchaseRequestSummaryKey(params),
    queryFn: () => api.getPurchaseRequestSummary(params),
    placeholderData: (prev) => prev,
    enabled,
  });

/** What awaits a decision within the reader's `.approve` reach — paging only (P2.W2). */
export const usePurchaseRequestsAwaitingDecision = (
  params: AdministrationListParams,
  enabled = true,
) =>
  useQuery({
    queryKey: awaitingDecisionKey(params),
    queryFn: () => api.listPurchaseRequestsAwaitingDecision(params),
    placeholderData: (prev) => prev,
    enabled,
  });

/** What the reader may still source — paging only (P3.W1); the queue page and the lines dialog. */
export const usePurchaseRequestsAwaitingSourcing = (
  params: AdministrationListParams,
  enabled = true,
) =>
  useQuery({
    queryKey: awaitingSourcingKey(params),
    queryFn: () => api.listPurchaseRequestsAwaitingSourcing(params),
    placeholderData: (prev) => prev,
    enabled,
  });

/** Each cached record's scan wait, kept with its cache entry and dropped once none is pending. */
const scanWaits = new WeakMap<object, ScanWait>();

export const usePurchaseRequest = (id: string) =>
  useQuery({
    queryKey: purchaseRequestKey(id),
    queryFn: () => api.getPurchaseRequest(id),
    enabled: id !== '',
    retry: false,
    refetchInterval: (query) => {
      const now = Date.now();
      const wait = nextScanWait(query.state.data?.attachments, now, scanWaits.get(query));
      if (wait === undefined) {
        scanWaits.delete(query);
        return false;
      }
      scanWaits.set(query, wait);
      return scanRecheckDelay(query.state.data?.attachments, now - wait.since);
    },
  });

/**
 * The request as it now is — what the editor rebases on after a stale save. The save's refusal has
 * already re-read the subtree, so this joins that fetch; a re-read of the subtree that lands
 * meanwhile (the branch signal, `cancelRefetch`) cancels it for its own, and this then waits for
 * that one rather than call the request unread. Only a read that failed rejects.
 */
export const rereadPurchaseRequest = (
  qc: QueryClient,
  id: string,
): Promise<AdministrationPurchaseRequestDetailDto> =>
  qc
    .fetchQuery({
      queryKey: purchaseRequestKey(id),
      queryFn: () => api.getPurchaseRequest(id),
      staleTime: 0,
    })
    .catch((error: unknown) =>
      isCancelledError(error) ? rereadPurchaseRequest(qc, id) : Promise.reject(error),
    );

export const useRereadPurchaseRequest = (): ((
  id: string,
) => Promise<AdministrationPurchaseRequestDetailDto>) => {
  const qc = useQueryClient();
  return (id) => rereadPurchaseRequest(qc, id);
};

/**
 * The requests alone. An RFQ names a request too, by the number it copied when it cited the line,
 * and no act changes that number.
 */
export const PURCHASE_REQUEST_SUBTREES = [administrationKeys.purchaseRequests] as const;

/** The refusals of an act on the record that mean the request moved on, so it is re-read. */
export const PURCHASE_REQUEST_ACT_REREADS = [
  ErrorCodes.STALE_DOCUMENT,
  ErrorCodes.ADMINISTRATION_APPROVAL_NOT_PENDING,
  ErrorCodes.ADMINISTRATION_INVALID_TRANSITION,
] as const;

export const useCreatePurchaseRequest = () =>
  useAdministrationWrite(
    (body: CreateAdministrationPurchaseRequest) => api.createPurchaseRequest(body),
    PURCHASE_REQUEST_SUBTREES,
  );

export const useUpdatePurchaseRequest = () =>
  useAdministrationWrite(
    ({ id, body }: { id: string; body: UpdateAdministrationPurchaseRequest }) =>
      api.updatePurchaseRequest(id, body),
    PURCHASE_REQUEST_SUBTREES,
  );

export const useSubmitPurchaseRequest = () =>
  useAdministrationAct(
    ({ id, body }: { id: string; body: SubmitAdministrationPurchaseRequest }) =>
      api.submitPurchaseRequest(id, body),
    PURCHASE_REQUEST_SUBTREES,
    PURCHASE_REQUEST_ACT_REREADS,
  );

export const useDecidePurchaseRequest = () =>
  useAdministrationAct(
    ({ id, body }: { id: string; body: DecideAdministrationPurchaseRequest }) =>
      api.decidePurchaseRequest(id, body),
    PURCHASE_REQUEST_SUBTREES,
    PURCHASE_REQUEST_ACT_REREADS,
  );

export const useReturnPurchaseRequest = () =>
  useAdministrationAct(
    ({ id, body }: { id: string; body: ReturnAdministrationPurchaseRequest }) =>
      api.returnPurchaseRequest(id, body),
    PURCHASE_REQUEST_SUBTREES,
    PURCHASE_REQUEST_ACT_REREADS,
  );

export const useCancelPurchaseRequest = () =>
  useAdministrationAct(
    ({ id, body }: { id: string; body: CancelAdministrationPurchaseRequest }) =>
      api.cancelPurchaseRequest(id, body),
    PURCHASE_REQUEST_SUBTREES,
    PURCHASE_REQUEST_ACT_REREADS,
  );

/**
 * The refusals of a cancel of what is left that mean the request moved on: an act's, and its own, for
 * an order may have taken since what no order held (422 `ADMINISTRATION_TRANSITION_BLOCKED`).
 */
export const PURCHASE_REQUEST_REMAINDER_REREADS = [
  ...PURCHASE_REQUEST_ACT_REREADS,
  ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
] as const;

/** What that cancel does once it is answered; one no answer came to may have landed, and re-reads. */
export const cancelPurchaseRequestRemainderCallbacks = (qc: QueryClient): WriteCallbacks =>
  orMaybeStored(writeCallbacks(qc, PURCHASE_REQUEST_SUBTREES, PURCHASE_REQUEST_REMAINDER_REREADS));

export const useCancelPurchaseRequestRemainder = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      body,
    }: {
      id: string;
      body: CancelAdministrationPurchaseRequestRemainder;
    }) => api.cancelPurchaseRequestRemainder(id, body),
    ...cancelPurchaseRequestRemainderCallbacks(qc),
  });
};

/**
 * A file linked to the draft, or its link removed (P2.6). A refusal because the draft was sent
 * meanwhile (422 `ADMINISTRATION_INVALID_TRANSITION`) re-reads the record, as an act's does, so
 * the card stops offering what the request no longer takes.
 */
export const useAddPurchaseRequestAttachment = () =>
  useAdministrationAct(
    (input: api.AddPurchaseRequestAttachmentInput) => api.addPurchaseRequestAttachment(input),
    PURCHASE_REQUEST_SUBTREES,
    PURCHASE_REQUEST_ACT_REREADS,
  );

export const useRemovePurchaseRequestAttachment = () =>
  useAdministrationAct(
    (input: { id: string; attachmentId: string; version: number }) =>
      api.removePurchaseRequestAttachment(input),
    PURCHASE_REQUEST_SUBTREES,
    PURCHASE_REQUEST_ACT_REREADS,
  );
