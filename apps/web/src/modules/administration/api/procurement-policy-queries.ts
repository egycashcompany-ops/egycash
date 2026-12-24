// TanStack Query hooks for the procurement policy (ADR-013; P3 plan §4.1, §10). One read serves both
// cards of its page. Either write re-reads the policy and the RFQs, whose comparison shows its bands
// (P3.W2), and the organization-wide signal of `administration.procurementPolicy` re-reads the same two
// for every other holder of its key.
//
// The bands' stale save (409 `STALE_DOCUMENT`) re-reads it too, the default of
// `useAdministrationWrite`. The signatories' save has no version and stores its values one by one, so
// one cut short has changed something whatever it answers: its card reads the policy again after any
// failure, by the same re-read the bands' card rebases on.
import {
  isCancelledError,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import {
  type AdministrationProcurementPolicyDto,
  type UpdateAdministrationProcurementPolicy,
  type UpdateAdministrationSignatories,
} from '@ecms/contracts';
import { administrationKeys, procurementPolicyKey } from './administration-keys';
import { useAdministrationWrite } from './catalog-queries';
import * as api from './procurement-policy-api';

/**
 * Read again on the return to the tab: a chain set for a band's orders is the platform's change, and
 * its signal reaches the holders of `approval.configure` alone (P4 plan §6.4), so whoever asked them
 * for one would go on reading that there is none.
 */
export const useProcurementPolicy = () =>
  useQuery({
    queryKey: procurementPolicyKey(),
    queryFn: () => api.getProcurementPolicy(),
    retry: false,
    refetchOnWindowFocus: true,
  });

/**
 * The policy as it now is. It joins the fetch a refusal has already started, and one that a sweep of
 * the subtree cancels for its own is waited for rather than called unread (`rereadPurchaseRequest`).
 * Only a read that failed rejects, so each card catches it.
 */
export const rereadProcurementPolicy = (
  qc: QueryClient,
): Promise<AdministrationProcurementPolicyDto> =>
  qc
    .fetchQuery({
      queryKey: procurementPolicyKey(),
      queryFn: () => api.getProcurementPolicy(),
      staleTime: 0,
    })
    .catch((error: unknown) =>
      isCancelledError(error) ? rereadProcurementPolicy(qc) : Promise.reject(error),
    );

export const useRereadProcurementPolicy =
  (): (() => Promise<AdministrationProcurementPolicyDto>) => {
    const qc = useQueryClient();
    return () => rereadProcurementPolicy(qc);
  };

/**
 * What a save of the policy moves, as its signal does: its own page, and the RFQs, for each comparison
 * holds the bands it was read with (P3.W2). The signatories' names are on neither an RFQ nor its
 * comparison, and their save sends the same signal, so the two saves share the one list.
 */
export const PROCUREMENT_POLICY_SUBTREES = [
  administrationKeys.procurementPolicy,
  administrationKeys.rfqs,
] as const;

export const useUpdateProcurementPolicy = () =>
  useAdministrationWrite(
    (body: UpdateAdministrationProcurementPolicy) => api.updateProcurementPolicy(body),
    PROCUREMENT_POLICY_SUBTREES,
  );

export const useSaveSignatories = () =>
  useAdministrationWrite(
    (body: UpdateAdministrationSignatories) => api.updateSignatories(body),
    PROCUREMENT_POLICY_SUBTREES,
  );
