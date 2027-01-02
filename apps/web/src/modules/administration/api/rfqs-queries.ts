// TanStack Query hooks for the requests for quotation (ADR-013; P3 plan §9.4, §10). Every write —
// a draft created or saved, an issue, the bidding's close, a cancel — re-reads the `rfqs` subtree,
// the register and the record alike, and the `purchaseRequests` subtree with it: what awaits
// sourcing shows which RFQs cite a line and what is left of it, and both move with the RFQ. The
// branch signals of `administration.rfq` and `administration.purchaseRequest` re-read the same
// subtrees for every other reader. So does every write on a quotation, the award and its signed copy
// (P3.W2): each raises the RFQ's version, and its topic, `administration.quotation`, reaches both.
//
// A refusal re-reads them only where it means the page behind is out of date, and which codes mean
// that differs by write (`rereadOn` replaces the default of `useAdministrationWrite`):
//   • a create holds no version; a line no longer sourceable, a quantity over what is left or a
//     retired item says the queue it was picked from has moved. One that left and met no answer, or
//     the server's own error, may have saved its draft (ADR-044 decision 2; `orMaybeStored`), so it
//     re-reads them too: the queue then shows the draft beside its lines, before anyone makes a
//     second;
//   • an edit's stale version (409 `STALE_DOCUMENT`) says the record has;
//   • an act's says so too, and so does a status that no longer allows it (422
//     `ADMINISTRATION_INVALID_TRANSITION`) — a race lost to another act on the same RFQ. One that no
//     answer came to may have landed, and re-reads too (`useAdministrationAct`);
//   • a recorded quotation holds no version either: a bidding closed since, a supplier or a file
//     already taken (409 `ADMINISTRATION_DUPLICATE`), or a line, a supplier or a file that does not
//     stand (422 `ADMINISTRATION_TRANSITION_BLOCKED`) each say the record or its list is behind, and
//     so may a recording that failed as that create did;
//   • a file's replacement and an award add `ADMINISTRATION_TRANSITION_BLOCKED` to an act's two: a
//     file archived or blocked, an offer that expired, a supplier retired or a band saved can refuse
//     them without the RFQ's version having moved. An award re-reads when it may have been stored
//     too, since it cannot be undone and must not be pressed again on a guess;
//   • the signed copy adds `NOT_FOUND`: another reader may have taken it off already.
//
// Two answers come with no signal: a file's scan, which its open list asks for on the module's
// growing wait and tells the comparison, and an offer's expiry at midnight, which nothing polls —
// the server judges it again at the award.
import {
  isCancelledError,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import {
  ErrorCodes,
  type AdministrationQuotationDto,
  type AdministrationQuotationFileDto,
  type AdministrationRfqDetailDto,
  type AdministrationStockDocumentFileDto,
  type AdministrationStockDocumentSignedCopyDto,
  type AwardAdministrationRfq,
  type CancelAdministrationRfq,
  type CloseAdministrationRfqBidding,
  type CreateAdministrationQuotation,
  type CreateAdministrationRfq,
  type IssueAdministrationRfq,
  type UpdateAdministrationQuotation,
  type UpdateAdministrationRfq,
} from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import {
  administrationKeys,
  rfqComparisonKey,
  rfqKey,
  rfqListKey,
  rfqQuotationsKey,
} from './administration-keys';
import {
  orMaybeStored,
  useAdministrationAct,
  useAdministrationWrite,
  writeCallbacks,
  type WriteCallbacks,
} from './catalog-queries';
import { type AdministrationListParams } from './catalog-api';
import { dueCameUnread, dueRecheckDelay, scanAnswered } from '../lib/rfq-view';
import { nextScanWait, scanRecheckDelay, type ScanWait } from '../lib/supplier-view';
import * as api from './rfqs-api';

export const useRfqs = (params: AdministrationListParams) =>
  useQuery({
    queryKey: rfqListKey(params),
    queryFn: () => api.listRfqs(params),
    placeholderData: (prev) => prev,
  });

/** Each cached read's scan wait, kept with its cache entry and dropped once no file is pending. */
const scanWaits = new WeakMap<object, ScanWait>();

/** How long a read that shows files waits before it asks again, while one is still being scanned. */
export const scanDelay = (
  query: object,
  files: readonly Pick<AdministrationQuotationFileDto, 'fileId' | 'scanStatus'>[],
  now: number,
): number | false => {
  const papers = files.map(({ fileId, scanStatus }) => ({ attachmentId: fileId, scanStatus }));
  const wait = nextScanWait(papers, now, scanWaits.get(query));
  if (wait === undefined) {
    scanWaits.delete(query);
    return false;
  }
  scanWaits.set(query, wait);
  return scanRecheckDelay(papers, now - wait.since);
};

/** What a stock document's record shows of its files. A material request has no paper to sign (P6.W1a). */
interface StockDocumentFiles {
  attachments: readonly AdministrationStockDocumentFileDto[];
  signedCopy?: AdministrationStockDocumentSignedCopyDto | null;
}

/** The same of a stock document's record: its files and the signed copy of its paper together (P5.W6a). */
export const documentScanDelay = (
  query: { state: { data: StockDocumentFiles | undefined } },
  now: number,
): number | false => {
  const { attachments = [], signedCopy = null } = query.state.data ?? {};
  const files = attachments.map(({ attachmentId, scanStatus }) => ({
    fileId: attachmentId,
    scanStatus,
  }));
  return scanDelay(query, signedCopy === null ? files : [...files, signedCopy], now);
};

/**
 * One RFQ's record. While its bidding cannot be closed for the response time alone, it reads itself
 * again when that time comes — and on the reader's return, if it came while the tab was hidden,
 * which asks for nothing. Nothing is written at that time, so no signal would say it. Nor does one
 * say that the signed copy's scan answered, so an awarded record asks on the module's scan wait
 * while it is pending; the first needs an issued RFQ and the second an awarded one.
 */
export const useRfq = (id: string) =>
  useQuery({
    queryKey: rfqKey(id),
    queryFn: () => api.getRfq(id),
    enabled: id !== '',
    retry: false,
    refetchInterval: (query) => {
      const now = Date.now();
      const copy = query.state.data?.awardSignedCopy;
      return scanDelay(query, copy ? [copy] : [], now) || dueRecheckDelay(query.state.data, now);
    },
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

// ── The quotations and their comparison (P3.W2) ─────────────────────────────

/**
 * The quotations as the server has them. A file whose scan answered since the page's own read moves
 * the comparison — what is valid, and how many — and nothing signals it, so it is asked for too.
 */
const readQuotations = async (
  qc: QueryClient,
  rfqId: string,
): Promise<AdministrationQuotationDto[]> => {
  const quotations = await api.listQuotations(rfqId);
  const held = qc.getQueryData<AdministrationQuotationDto[]>(rfqQuotationsKey(rfqId));
  if (scanAnswered(held, quotations)) {
    void qc.invalidateQueries({ queryKey: rfqComparisonKey(rfqId) });
  }
  return quotations;
};

/** Every quotation of an RFQ; it asks again on the scan's wait while one of their files is pending. */
export const useRfqQuotations = (rfqId: string, enabled = true) => {
  const qc = useQueryClient();
  return useQuery({
    queryKey: rfqQuotationsKey(rfqId),
    queryFn: () => readQuotations(qc, rfqId),
    enabled: enabled && rfqId !== '',
    retry: false,
    refetchInterval: (query) =>
      scanDelay(
        query,
        (query.state.data ?? []).map((quotation) => quotation.quotationFile),
        Date.now(),
      ),
  });
};

/**
 * The offers side by side. A dialog that must not go by a band read half a minute ago hands
 * `staleTime` or `refetchOnMount` of its own; the client's default is 30 seconds.
 */
export const useRfqComparison = (
  rfqId: string,
  enabled = true,
  options: { staleTime?: number; refetchOnMount?: 'always' } = {},
) =>
  useQuery({
    queryKey: rfqComparisonKey(rfqId),
    queryFn: () => api.getRfqComparison(rfqId),
    enabled: enabled && rfqId !== '',
    retry: false,
    ...options,
  });

const rereadQuotations = (qc: QueryClient, rfqId: string): Promise<AdministrationQuotationDto[]> =>
  qc
    .fetchQuery({
      queryKey: rfqQuotationsKey(rfqId),
      queryFn: () => readQuotations(qc, rfqId),
      staleTime: 0,
    })
    .catch((error: unknown) =>
      isCancelledError(error) ? rereadQuotations(qc, rfqId) : Promise.reject(error),
    );

/**
 * One quotation as it now is, for the editor after a stale save — found in its RFQ's list, the only
 * read that has it, joined and waited for as `rereadRfq` does. One no longer there rejects.
 */
export const rereadQuotation = async (
  qc: QueryClient,
  rfqId: string,
  quotationId: string,
): Promise<AdministrationQuotationDto> => {
  const quotations = await rereadQuotations(qc, rfqId);
  const found = quotations.find((quotation) => quotation.id === quotationId);
  if (found === undefined) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 'the quotation is not in its list', 404);
  }
  return found;
};

export const useRereadQuotation = (): ((
  rfqId: string,
  quotationId: string,
) => Promise<AdministrationQuotationDto>) => {
  const qc = useQueryClient();
  return (rfqId, quotationId) => rereadQuotation(qc, rfqId, quotationId);
};

// ── The writes ──────────────────────────────────────────────────────────────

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

/** The refusals of a recorded quotation that mean the record, or its list of quotations, is behind. */
const QUOTATION_RECORD_REREADS = [
  ErrorCodes.ADMINISTRATION_INVALID_TRANSITION,
  ErrorCodes.ADMINISTRATION_DUPLICATE,
  ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
] as const;

/** An act's refusals, and what can refuse it without the RFQ's version having moved. */
export const RFQ_JUDGED_REREADS = [
  ...RFQ_ACT_REREADS,
  ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
] as const;

/** The signed copy's: another reader may have taken it off already. */
export const RFQ_SIGNED_COPY_REREADS = [...RFQ_ACT_REREADS, ErrorCodes.NOT_FOUND] as const;

/** What a create does once it is answered; one that may have saved its draft re-reads as if it had. */
export const createRfqCallbacks = (qc: QueryClient): WriteCallbacks =>
  orMaybeStored(writeCallbacks(qc, RFQ_SUBTREES, RFQ_CREATE_REREADS));

/** The same of a recorded quotation, by its own refusals (P3.W2). */
export const recordQuotationCallbacks = (qc: QueryClient): WriteCallbacks =>
  orMaybeStored(writeCallbacks(qc, RFQ_SUBTREES, QUOTATION_RECORD_REREADS));

/** The same of the award (P3.W2). */
export const awardRfqCallbacks = (qc: QueryClient): WriteCallbacks =>
  orMaybeStored(writeCallbacks(qc, RFQ_SUBTREES, RFQ_JUDGED_REREADS));

/** The same of the signed award sheet filed or taken off (P4.W4). */
export const rfqSignedCopyCallbacks = (qc: QueryClient): WriteCallbacks =>
  orMaybeStored(writeCallbacks(qc, RFQ_SUBTREES, RFQ_SIGNED_COPY_REREADS));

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
  useAdministrationAct(
    ({ id, body }: { id: string; body: IssueAdministrationRfq }) => api.issueRfq(id, body),
    RFQ_SUBTREES,
    RFQ_ACT_REREADS,
  );

export const useCloseRfqBidding = () =>
  useAdministrationAct(
    ({ id, body }: { id: string; body: CloseAdministrationRfqBidding }) =>
      api.closeRfqBidding(id, body),
    RFQ_SUBTREES,
    RFQ_ACT_REREADS,
  );

export const useCancelRfq = () =>
  useAdministrationAct(
    ({ id, body }: { id: string; body: CancelAdministrationRfq }) => api.cancelRfq(id, body),
    RFQ_SUBTREES,
    RFQ_ACT_REREADS,
  );

// ── A quotation's writes, the award's and the signed copy's (P3.W2) ─────────

/**
 * A file sent before its quotation is recorded. Stored, it re-reads nothing: no screen shows a file
 * that no quotation names. Refused because the RFQ takes no more of them, it says the page is behind.
 */
export const useUploadQuotationFile = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ rfqId, file }: { rfqId: string; file: File }) =>
      api.uploadQuotationFile(rfqId, file),
    onError: writeCallbacks(qc, RFQ_SUBTREES, [ErrorCodes.ADMINISTRATION_INVALID_TRANSITION])
      .onError,
  });
};

export const useRecordQuotation = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ rfqId, body }: { rfqId: string; body: CreateAdministrationQuotation }) =>
      api.recordQuotation(rfqId, body),
    ...recordQuotationCallbacks(qc),
  });
};

export const useUpdateQuotation = () =>
  useAdministrationWrite(
    ({
      rfqId,
      quotationId,
      body,
    }: {
      rfqId: string;
      quotationId: string;
      body: UpdateAdministrationQuotation;
    }) => api.updateQuotation(rfqId, quotationId, body),
    RFQ_SUBTREES,
    RFQ_ACT_REREADS,
  );

export const useReplaceQuotationFile = () =>
  useAdministrationAct(api.replaceQuotationFile, RFQ_SUBTREES, RFQ_JUDGED_REREADS);

export const useWithdrawQuotation = () =>
  useAdministrationAct(api.withdrawQuotation, RFQ_SUBTREES, RFQ_ACT_REREADS);

export const useAwardRfq = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: AwardAdministrationRfq }) =>
      api.awardRfq(id, body),
    ...awardRfqCallbacks(qc),
  });
};

export const useFileRfqSignedCopy = () => {
  const qc = useQueryClient();
  return useMutation({ mutationFn: api.fileRfqSignedCopy, ...rfqSignedCopyCallbacks(qc) });
};

export const useRemoveRfqSignedCopy = () => {
  const qc = useQueryClient();
  return useMutation({ mutationFn: api.removeRfqSignedCopy, ...rfqSignedCopyCallbacks(qc) });
};
