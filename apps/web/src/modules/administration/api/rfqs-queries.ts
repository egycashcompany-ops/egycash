// TanStack Query hooks for the requests for quotation (ADR-013; P3 plan §9.4, §10). Every write —
// a draft created or saved, an issue, the bidding's close, a cancel — re-reads the `rfqs` subtree,
// the register and the record alike, and the `purchaseRequests` subtree with it: what awaits
// sourcing shows which RFQs cite a line and what is left of it, and both move with the RFQ. The
// branch signals of `administration.rfq` and `administration.purchaseRequest` re-read the same
// subtrees for every other reader.
//
// A refusal re-reads them only where it means the page behind is out of date, and which codes mean
// that differs by write (`rereadOn` replaces the default of `useAdministrationWrite`):
//   • a create holds no version; a line no longer sourceable, a quantity over what is left or a
//     retired item says the queue it was picked from has moved. One that left and met no answer may
//     have saved its draft (ADR-044 decision 2), so it re-reads them too: the queue then shows the
//     draft beside its lines, before anyone makes a second;
//   • an edit's stale version (409 `STALE_DOCUMENT`) says the record has;
//   • an act's says so too, and so does a status that no longer allows it (422
//     `ADMINISTRATION_INVALID_TRANSITION`) — a race lost to another act on the same RFQ.
import {
  isCancelledError,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import {
  ErrorCodes,
  type AdministrationRfqDetailDto,
  type CancelAdministrationRfq,
  type CloseAdministrationRfqBidding,
  type CreateAdministrationRfq,
  type IssueAdministrationRfq,
  type UpdateAdministrationRfq,
} from '@ecms/contracts';
import { unansweredAs } from '../../../shared/lib/api-client';
import { administrationKeys, rfqKey, rfqListKey } from './administration-keys';
import { useAdministrationWrite, writeCallbacks } from './catalog-queries';
import { type AdministrationListParams } from './catalog-api';
import { dueCameUnread, dueRecheckDelay } from '../lib/rfq-view';
import * as api from './rfqs-api';

export const useRfqs = (params: AdministrationListParams) =>
  useQuery({
    queryKey: rfqListKey(params),
    queryFn: () => api.listRfqs(params),
    placeholderData: (prev) => prev,
  });

/**
 * One RFQ's record. While its bidding cannot be closed for the response time alone, it reads itself
 * again when that time comes — and on the reader's return, if it came while the tab was hidden,
 * which asks for nothing. Nothing is written at that time, so no signal would say it.
 */
export const useRfq = (id: string) =>
  useQuery({
    queryKey: rfqKey(id),
    queryFn: () => api.getRfq(id),
    enabled: id !== '',
    retry: false,
    refetchInterval: (query) => dueRecheckDelay(query.state.data, Date.now()),
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: (query) => dueCameUnread(query.state.data, Date.now()),
  });

/**
 * The RFQ as it now is — what the editor rebases on after a stale save. The save's refusal has
 * already re-read the subtree, so this joins that fetch; a re-read of the subtree that lands
 * meanwhile (the branch signal, `cancelRefetch`) cancels it for its own, and this then waits for
 * that one rather than call the RFQ unread. Only a read that failed rejects.
 */
export const rereadRfq = (qc: QueryClient, id: string): Promise<AdministrationRfqDetailDto> =>
  qc
    .fetchQuery({ queryKey: rfqKey(id), queryFn: () => api.getRfq(id), staleTime: 0 })
    .catch((error: unknown) =>
      isCancelledError(error) ? rereadRfq(qc, id) : Promise.reject(error),
    );

export const useRereadRfq = (): ((id: string) => Promise<AdministrationRfqDetailDto>) => {
  const qc = useQueryClient();
  return (id) => rereadRfq(qc, id);
};

/** An RFQ is shown on its own screens, and beside the request lines it cites in the queue. */
export const RFQ_SUBTREES = [administrationKeys.rfqs, administrationKeys.purchaseRequests] as const;

/** The refusals of a create that mean the queue it was picked from has moved. */
const RFQ_CREATE_REREADS = [
  ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
  ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE,
] as const;

/** The refusals of an act on the record that mean the RFQ moved on, so it is re-read. */
export const RFQ_ACT_REREADS = [
  ErrorCodes.STALE_DOCUMENT,
  ErrorCodes.ADMINISTRATION_INVALID_TRANSITION,
] as const;

/** What a create does once it is answered; one whose answer was lost re-reads as a saved one does. */
export const createRfqCallbacks = (qc: QueryClient): ReturnType<typeof writeCallbacks> => {
  const { onSuccess, onError } = writeCallbacks(qc, RFQ_SUBTREES, RFQ_CREATE_REREADS);
  return {
    onSuccess,
    onError: (error) => {
      if (unansweredAs(error) === 'outcomeUnknown') onSuccess();
      else onError(error);
    },
  };
};

export const useCreateRfq = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateAdministrationRfq) => api.createRfq(body),
    ...createRfqCallbacks(qc),
  });
};

export const useUpdateRfq = () =>
  useAdministrationWrite(
    ({ id, body }: { id: string; body: UpdateAdministrationRfq }) => api.updateRfq(id, body),
    RFQ_SUBTREES,
  );

export const useIssueRfq = () =>
  useAdministrationWrite(
    ({ id, body }: { id: string; body: IssueAdministrationRfq }) => api.issueRfq(id, body),
    RFQ_SUBTREES,
    RFQ_ACT_REREADS,
  );

export const useCloseRfqBidding = () =>
  useAdministrationWrite(
    ({ id, body }: { id: string; body: CloseAdministrationRfqBidding }) =>
      api.closeRfqBidding(id, body),
    RFQ_SUBTREES,
    RFQ_ACT_REREADS,
  );

export const useCancelRfq = () =>
  useAdministrationWrite(
    ({ id, body }: { id: string; body: CancelAdministrationRfq }) => api.cancelRfq(id, body),
    RFQ_SUBTREES,
    RFQ_ACT_REREADS,
  );
