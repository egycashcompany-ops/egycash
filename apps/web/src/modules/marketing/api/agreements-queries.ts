// TanStack Query hooks for contracts and annexes (ADR-013). Every write re-reads the `contracts`
// subtree: the register, the document, its contract or its annexes, and the price tables. The answer is
// shown before anything is read again, so the next act carries the document's new version.
//
// A paper still being scanned is read again with backoff, as a client's is.
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import {
  ErrorCodes,
  type CreateMarketingAnnex,
  type CreateMarketingContract,
  type MarketingAgreementKind,
  type TerminateMarketingContract,
  type UpdateMarketingAnnex,
  type UpdateMarketingContract,
} from '@ecms/contracts';
import { useRecordWrite } from '../../../shared/lib/record-write';
import { nextScanWait, scanRecheckDelay, type ScanWait } from '../../../shared/lib/stored-file';
import * as api from './agreements-api';
import { type AgreementDetail, type AgreementRef } from './agreements-api';
import { type MarketingListParams } from './lists-api';
import { agreementKey, contractListKey, marketingKeys } from './marketing-keys';

export const useMarketingContracts = (params: MarketingListParams) =>
  useQuery({
    queryKey: contractListKey(params),
    queryFn: () => api.listContracts(params),
    placeholderData: (prev) => prev,
  });

/** Each cached record's scan wait, kept with its cache entry and dropped once none is pending. */
const scanWaits = new WeakMap<object, ScanWait>();

export const useAgreement = <K extends MarketingAgreementKind>(kind: K, id: string) =>
  useQuery({
    queryKey: agreementKey(kind, id),
    queryFn: () => api.getAgreement(kind, id),
    enabled: id !== '',
    retry: false,
    refetchInterval: (query) => {
      const papers = query.state.data?.papers.map((paper) => ({ ...paper, id: paper.paperId }));
      const now = Date.now();
      const wait = nextScanWait(papers, now, scanWaits.get(query));
      if (wait === undefined) {
        scanWaits.delete(query);
        return false;
      }
      scanWaits.set(query, wait);
      return scanRecheckDelay(papers, now - wait.since);
    },
  });

/** The document as it is now, after a write refused because it moved. */
export const useRereadAgreement = (): (<K extends MarketingAgreementKind>(
  kind: K,
  id: string,
) => Promise<AgreementDetail<K>>) => {
  const qc = useQueryClient();
  return (kind, id) =>
    qc.fetchQuery({
      queryKey: agreementKey(kind, id),
      queryFn: () => api.getAgreement(kind, id),
      staleTime: 0,
    });
};

export const AGREEMENT_SUBTREES = [marketingKeys.contracts] as const;

/** The refusals that say the document, or what it was copied from, is not as the page shows it. */
export const AGREEMENT_REREADS: readonly string[] = [
  ErrorCodes.STALE_DOCUMENT,
  ErrorCodes.MARKETING_INVALID_TRANSITION,
  ErrorCodes.MARKETING_APPROVAL_REFUSED,
  ErrorCodes.MARKETING_PRICE_TABLE_OUTDATED,
  ErrorCodes.MARKETING_PERIOD_TAKEN,
];

/** The document a write answered with, before anything is read again. */
export const showAgreement = <K extends MarketingAgreementKind>(
  qc: QueryClient,
  kind: K,
  document: AgreementDetail<K>,
): void => {
  qc.setQueryData(agreementKey(kind, document.id), document);
};

/** A write on one document, answered with the document as it now is. */
const useAgreementWrite = <K extends MarketingAgreementKind, TInput>(
  kind: K,
  write: (input: TInput) => Promise<AgreementDetail<K>>,
) => {
  const qc = useQueryClient();
  return useRecordWrite(
    async (input: TInput) => {
      const document = await write(input);
      showAgreement(qc, kind, document);
      return document;
    },
    AGREEMENT_SUBTREES,
    AGREEMENT_REREADS,
  );
};

export const useCreateContract = () =>
  useAgreementWrite('contract', (body: CreateMarketingContract) => api.createContract(body));

export const useUpdateContract = () =>
  useAgreementWrite('contract', ({ id, body }: { id: string; body: UpdateMarketingContract }) =>
    api.updateContract(id, body),
  );

export const useCreateAnnex = () =>
  useAgreementWrite(
    'annex',
    ({ contractId, body }: { contractId: string; body: CreateMarketingAnnex }) =>
      api.createAnnex(contractId, body),
  );

export const useUpdateAnnex = () =>
  useAgreementWrite('annex', ({ id, body }: { id: string; body: UpdateMarketingAnnex }) =>
    api.updateAnnex(id, body),
  );

/** What is done to a document whichever kind it is, one call each. */
export type AgreementAct =
  | { act: 'submit' | 'withdraw' | 'reopen' }
  | { act: 'decide'; decision: 'approved' | 'rejected'; comment: string | null }
  | { act: 'activate'; how: 'signing' | 'registration'; signedOn: string; file: File };

export const useAgreementAct = <K extends MarketingAgreementKind>(kind: K) =>
  useAgreementWrite(
    kind,
    ({ of, ...act }: AgreementAct & { of: AgreementRef<K> }): Promise<AgreementDetail<K>> => {
      switch (act.act) {
        case 'submit':
          return api.submitAgreement(of);
        case 'withdraw':
          return api.withdrawAgreement(of);
        case 'reopen':
          return api.reopenAgreement(of);
        case 'decide':
          return api.decideAgreement(of, { decision: act.decision, comment: act.comment });
        case 'activate':
          return api.activateAgreement(of, act);
      }
    },
  );

export const useTerminateContract = () =>
  useAgreementWrite('contract', ({ id, body }: { id: string; body: TerminateMarketingContract }) =>
    api.terminateContract(id, body),
  );

/** The document is gone once this answers, so nothing of it is kept to be shown. */
export const useDeleteAgreement = () => {
  const qc = useQueryClient();
  return useRecordWrite(
    async (of: AgreementRef) => {
      await api.deleteAgreement(of);
      qc.removeQueries({ queryKey: agreementKey(of.kind, of.id) });
    },
    AGREEMENT_SUBTREES,
    AGREEMENT_REREADS,
  );
};

export const useAddAgreementPaper = <K extends MarketingAgreementKind>(kind: K) =>
  useAgreementWrite(
    kind,
    ({
      of,
      ...paper
    }: {
      of: AgreementRef<K>;
      file: File;
      kindId: string;
      label: string;
    }): Promise<AgreementDetail<K>> => api.addAgreementPaper(of, paper),
  );

export const useRemoveAgreementPaper = <K extends MarketingAgreementKind>(kind: K) =>
  useAgreementWrite(
    kind,
    ({ of, paperId }: { of: AgreementRef<K>; paperId: string }): Promise<AgreementDetail<K>> =>
      api.removeAgreementPaper(of, paperId),
  );

/** The register as a file; it changes nothing, so nothing is read again. */
export const useExportContracts = () =>
  useMutation({
    mutationFn: ({ params, locale }: { params: MarketingListParams; locale: 'ar' | 'en' }) =>
      api.exportContracts(params, locale),
  });
