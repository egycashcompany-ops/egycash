// IT › Fingerprint machines › Leavers check — the page's calls.
//
// THE CHECK IS A FRESH COMPUTATION, NOT A CACHED LIST, and that shapes everything here: it is
// fetched on demand («Check now»), never on an interval, and `staleTime: Infinity` keeps React
// Query from quietly refetching it under the person reading it. A list that re-sorted itself while
// somebody was ticking rows would be the one way to delete the wrong person from this screen.
//
// The QUEUE is the opposite: once a removal is on its way the page follows it every two seconds
// until nothing is open any more, so «waiting / saving the fingerprints / sent / done» moves by
// itself while the branch server does its work a few seconds at a time.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  type ItFpCheckDto,
  type ItFpLeaverPolicyDto,
  type ItFpRemovalDto,
  type ItFpRemovalOutcomeDto,
  type ItFpRemovalsDto,
  type ItFpSweepReportDto,
  type RemoveItFpLeavers,
  type UpdateItFpLeaverPolicy,
} from '@ecms/contracts';
import { buildQuery, del, get, post, put } from '../../../shared/lib/api-client';

const BASE = '/it/fingerprint-fleet';
const KEY = ['it', 'fingerprintLeavers'] as const;

export const getCheck = (): Promise<ItFpCheckDto> => get<ItFpCheckDto>(`${BASE}/leavers`);

export const getRemovals = (phase?: 'open' | 'history'): Promise<ItFpRemovalsDto> =>
  get<ItFpRemovalsDto>(`${BASE}/removals${buildQuery(phase === undefined ? { limit: 200 } : { phase, limit: 200 })}`);

export const putPolicy = (body: UpdateItFpLeaverPolicy): Promise<ItFpLeaverPolicyDto> =>
  put<ItFpLeaverPolicyDto>(`${BASE}/leavers/policy`, body);

/**
 * «Run a dry run now.» There is no flag to pass: the server decides this is dry, and no body this
 * page could send would make it anything else.
 */
export const runDryRun = (): Promise<ItFpSweepReportDto> => post<ItFpSweepReportDto>(`${BASE}/leavers/dry-run`, {});

export const postRemovals = (body: RemoveItFpLeavers): Promise<ItFpRemovalOutcomeDto[]> =>
  post<ItFpRemovalOutcomeDto[]>(`${BASE}/removals`, body);

const act = (id: string, what: 'retry' | 'approve' | 'restore'): Promise<ItFpRemovalDto> =>
  post<ItFpRemovalDto>(`${BASE}/removals/${encodeURIComponent(id)}/${what}`, {});

export const retryRemoval = (id: string): Promise<ItFpRemovalDto> => act(id, 'retry');
export const approveRemoval = (id: string): Promise<ItFpRemovalDto> => act(id, 'approve');
export const restoreRemoval = (id: string): Promise<ItFpRemovalDto> => act(id, 'restore');

export const skipRemoval = ({ id, on }: { id: string; on: boolean }): Promise<ItFpRemovalDto> =>
  post<ItFpRemovalDto>(`${BASE}/removals/${encodeURIComponent(id)}/skip`, { on });

export const deleteRemovalBackup = (id: string): Promise<ItFpRemovalDto> =>
  del<ItFpRemovalDto>(`${BASE}/removals/${encodeURIComponent(id)}/backup`);

/**
 * The check. `enabled` is the «Check now» press: nothing is computed until somebody asks, and the
 * answer then stays exactly as it was read until they ask again.
 */
export const useLeaversCheck = (enabled: boolean) =>
  useQuery({
    queryKey: [...KEY, 'check'],
    queryFn: getCheck,
    enabled,
    staleTime: Infinity,
    gcTime: 10 * 60_000,
    refetchOnWindowFocus: false,
    refetchOnMount: false,
  });

/** The queue and the history, followed every 2 seconds while anything is still on its way. */
export const useRemovals = (phase?: 'open' | 'history') =>
  useQuery({
    queryKey: [...KEY, 'removals', phase ?? 'all'],
    queryFn: () => getRemovals(phase),
    refetchInterval: (q) => {
      const open = (q.state.data?.removals ?? []).some((r) => ['waiting', 'backingUp', 'commanded'].includes(r.status));
      return open ? 2_000 : 15_000;
    },
  });

export const usePolicy = () =>
  useQuery({ queryKey: [...KEY, 'policy'], queryFn: () => get<ItFpLeaverPolicyDto>(`${BASE}/leavers/policy`) });

// The page owns these errors: each press catches and toasts the server's own sentence, so the
// global notifier is kept quiet (the same posture as `fingerprint-fleet-api.ts`).
const pageOwnsTheError = (): void => undefined;

const useAct = <A, R>(mutationFn: (arg: A) => Promise<R>) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn,
    onError: pageOwnsTheError,
    onSuccess: () => void qc.invalidateQueries({ queryKey: [...KEY, 'removals'] }),
  });
};

/**
 * «Remove selected». On its way back it refreshes the QUEUE, never the check — the rows the person
 * is looking at keep their place, and each one picks up its own progress from the queue instead.
 */
export const useRemoveLeavers = () => useAct(postRemovals);
export const useRetryRemoval = () => useAct(retryRemoval);
export const useApproveRemoval = () => useAct(approveRemoval);
export const useRestoreRemoval = () => useAct(restoreRemoval);
export const useSkipRemoval = () => useAct(skipRemoval);
export const useDeleteRemovalBackup = () => useAct(deleteRemovalBackup);

/** The rehearsal. It writes nothing, so nothing is invalidated: the report is the whole answer. */
export const useDryRun = () => useMutation({ mutationFn: runDryRun, onError: pageOwnsTheError });

export const useSetPolicy = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: putPolicy,
    onError: pageOwnsTheError,
    onSuccess: (policy) => {
      qc.setQueryData<ItFpLeaverPolicyDto>([...KEY, 'policy'], policy);
      qc.setQueryData<ItFpCheckDto>([...KEY, 'check'], (c) => (c === undefined ? c : { ...c, policy }));
    },
  });
};
