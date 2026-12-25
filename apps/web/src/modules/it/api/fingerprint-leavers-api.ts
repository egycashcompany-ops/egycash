// IT › Fingerprint machines › Leavers check — the page's calls.
//
// THE CHECK IS A FRESH COMPUTATION, NOT A CACHED LIST, and that shapes everything here: it is
// fetched on demand («Check now»), never on an interval, and `staleTime: Infinity` keeps React
// Query from quietly refetching it under the person reading it. A list that re-sorted itself while
// somebody was ticking rows would be the one way to delete the wrong person from this screen.
//
// The QUEUE is the opposite: once a removal is on its way the page follows it every few seconds
// until nothing is open any more, so «waiting / saving the fingerprints / sent / done» moves by
// itself while the branch server does its work a few seconds at a time. It asks for what CHANGED
// since it last asked, and keeps the rest: five hundred people are followed, not the newest two
// hundred, and none of it is lost on a refresh, because the work is the server's.
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  type ItFpCheckDto,
  type ItFpLeaverPolicyDto,
  type ItFpMachineQueueDto,
  type ItFpRemovalDto,
  type ItFpRemovalOutcomeDto,
  type ItFpRemovalsDto,
  type ItFpRemovalsLiveDto,
  type ItFpRemovalsRetryDto,
  type ItFpRemovalsStoppedDto,
  type ItFpSweepReportDto,
  type RemoveItFpLeavers,
  type RetryItFpRemovals,
  type StopItFpRemovals,
  type UpdateItFpLeaverPolicy,
} from '@ecms/contracts';
import { buildQuery, del, get, post, put } from '../../../shared/lib/api-client';

const BASE = '/it/fingerprint-fleet';
const KEY = ['it', 'fingerprintLeavers'] as const;

export const getCheck = (): Promise<ItFpCheckDto> => get<ItFpCheckDto>(`${BASE}/leavers`);

export const getRemovals = (query: { phase?: 'open' | 'history'; search?: string }): Promise<ItFpRemovalsDto> =>
  get<ItFpRemovalsDto>(`${BASE}/removals${buildQuery({ ...query, limit: 500 })}`);

export const getRemovalsLive = (since: string): Promise<ItFpRemovalsLiveDto> =>
  get<ItFpRemovalsLiveDto>(`${BASE}/removals/live${buildQuery({ since })}`);

export const putPolicy = (body: UpdateItFpLeaverPolicy): Promise<ItFpLeaverPolicyDto> =>
  put<ItFpLeaverPolicyDto>(`${BASE}/leavers/policy`, body);

/**
 * «Run a dry run now.» There is no flag to pass: the server decides this is dry, and no body this
 * page could send would make it anything else.
 */
export const runDryRun = (): Promise<ItFpSweepReportDto> => post<ItFpSweepReportDto>(`${BASE}/leavers/dry-run`, {});

export const postRemovals = (body: RemoveItFpLeavers): Promise<ItFpRemovalOutcomeDto[]> =>
  post<ItFpRemovalOutcomeDto[]>(`${BASE}/removals`, body);

export const retryFailedRemovals = (body: RetryItFpRemovals): Promise<ItFpRemovalsRetryDto> =>
  post<ItFpRemovalsRetryDto>(`${BASE}/removals/retry-failed`, body);

export const stopRemovals = (body: StopItFpRemovals): Promise<ItFpRemovalsStoppedDto> =>
  post<ItFpRemovalsStoppedDto>(`${BASE}/removals/stop`, body);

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

/** The newest of the queue. What moves meanwhile comes through `useRemovalsLive`. */
export const useOpenRemovals = () =>
  useQuery({
    queryKey: [...KEY, 'removals', 'open'],
    queryFn: () => getRemovals({ phase: 'open' }),
    refetchInterval: 15_000,
  });

/** The newest of the history, read once with each check: what is added after it comes the same way. */
export const usePastRemovals = (checkedAt: string | undefined) =>
  useQuery({
    queryKey: [...KEY, 'removals', 'history', checkedAt],
    queryFn: () => getRemovals({ phase: 'history' }),
    enabled: checkedAt !== undefined,
    placeholderData: keepPreviousData,
  });

/** One person's removals, however old: the lists above hold the newest five hundred each. */
export const useFoundRemovals = (search: string, checkedAt: string | undefined) =>
  useQuery({
    queryKey: [...KEY, 'removals', 'found', search, checkedAt],
    queryFn: () => getRemovals({ search }),
    enabled: search !== '',
    placeholderData: keepPreviousData,
  });

/** Every machine's progress, and every removal that changed since the check was read, by id. */
export interface LiveRemovals {
  machines: ItFpMachineQueueDto[];
  changed: Record<string, ItFpRemovalDto>;
  at: string;
}

/** What one more answer adds to what the page already knew. */
export const mergeLive = (had: LiveRemovals | undefined, next: ItFpRemovalsLiveDto): LiveRemovals => ({
  machines: next.machines,
  changed: { ...had?.changed, ...Object.fromEntries(next.changed.map((r) => [r.id, r])) },
  at: next.at,
});

/** Followed from the moment the check was read: a new check starts it again from there. */
export const useRemovalsLive = (checkedAt: string | undefined) => {
  const qc = useQueryClient();
  const queryKey = [...KEY, 'live', checkedAt];
  return useQuery({
    queryKey,
    queryFn: async (): Promise<LiveRemovals> => {
      const had = qc.getQueryData<LiveRemovals>(queryKey);
      return mergeLive(had, await getRemovalsLive(had?.at ?? checkedAt ?? new Date().toISOString()));
    },
    enabled: checkedAt !== undefined,
    // A new check starts a new list: what is on screen stays until its first answer.
    placeholderData: keepPreviousData,
    // Quick while something moves. A paused machine moves when its branch is back, which can wait.
    refetchInterval: (q) =>
      (q.state.data?.machines ?? []).some((m) => m.waiting + m.inProgress > 0 && m.paused === null) ? 2_500 : 15_000,
  });
};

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
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: [...KEY, 'removals'] });
      void qc.invalidateQueries({ queryKey: [...KEY, 'live'] });
    },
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
export const useStopRemovals = () => useAct(stopRemovals);
export const useRetryFailed = () => useAct(retryFailedRemovals);
/** «How many would be tried again?» It writes nothing, so nothing is read again after it. */
export const useRetryPreview = () =>
  useMutation({
    mutationFn: (ids: string[]) => retryFailedRemovals({ ids, preview: true }),
    onError: pageOwnsTheError,
  });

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
