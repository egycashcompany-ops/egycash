// IT › Fingerprint machines — the dashboard's calls. Every figure is what the branch servers last
// reported; an action is queued here and carried out by the machine's branch server on its next
// report (a few seconds while this page is open).
import { useCallback, useEffect, useRef, useState } from 'react';
import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  type CreateItFpCommand,
  type CreateItFpMachine,
  type CreateItFpTransfer,
  type ItFpCommandDto,
  type ItFpFleetDto,
  type ItFpMachineDetailDto,
  type ItFpMachineDto,
  type ItFpPersonHitDto,
  type ItFpRecordsDto,
  type ItFpServerDto,
  type ItFpSyncRequestDto,
  type ItFpTransferDto,
  type UpdateItFpSchedule,
  IT_FP_FINAL_STATUSES,
} from '@ecms/contracts';
import { buildQuery, del, get, post, put } from '../../../shared/lib/api-client';
import { laterSync, syncBlocked, syncOpen } from '../lib/fp-sync';
import { latestAdminChanges } from '../lib/fp-leaver-admin';

const BASE = '/it/fingerprint-fleet';
const KEY = ['it', 'fingerprintFleet'] as const;

// An API from before sync times, clocks and a sync's stage were reported sends none of these fields.
// Read a missing one as «not known yet» (null), so this page also works while the website is updated
// ahead of the API.
const withServer = (s: ItFpServerDto): ItFpServerDto => ({ ...s, schedule: s.schedule ?? null });
const withMachine = (m: ItFpMachineDto): ItFpMachineDto => ({ ...m, clock: m.clock ?? null, syncRequest: m.syncRequest ?? null });

export const getFleet = async (): Promise<ItFpFleetDto> => {
  const fleet = await get<ItFpFleetDto>(`${BASE}/machines`);
  return { ...fleet, servers: fleet.servers.map(withServer), machines: fleet.machines.map(withMachine) };
};

export const getMachinePeople = (key: string, search: string): Promise<ItFpPersonHitDto[]> =>
  get<ItFpPersonHitDto[]>(`${BASE}/machines/${encodeURIComponent(key)}/people${buildQuery(search ? { search } : {})}`);

export const searchPeople = (search: string): Promise<ItFpPersonHitDto[]> =>
  get<ItFpPersonHitDto[]>(`${BASE}/people${buildQuery({ search })}`);

export const getActivity = (machineKey?: string, limit = 30): Promise<{ commands: ItFpCommandDto[]; transfers: ItFpTransferDto[] }> =>
  get(`${BASE}/activity${buildQuery(machineKey ? { machineKey, limit } : { limit })}`);

export const createCommand = (body: CreateItFpCommand): Promise<ItFpCommandDto> => post<ItFpCommandDto>(`${BASE}/commands`, body);

export const createTransfer = (body: CreateItFpTransfer): Promise<ItFpTransferDto> => post<ItFpTransferDto>(`${BASE}/transfers`, body);

/** The machines refresh every 5 seconds — the branch servers report about as often while it's open. */
export const useFleet = () => useQuery({ queryKey: [...KEY, 'machines'], queryFn: getFleet, refetchInterval: 5_000 });

/**
 * One machine's people. Read again every 10 seconds while shown: a delete or an add is carried out by
 * the branch server a few seconds AFTER it is pressed, so the list read at the press still has them.
 */
export const useMachinePeople = (key: string | null, search: string) =>
  useQuery({
    queryKey: [...KEY, 'people', key, search],
    queryFn: () => getMachinePeople(key as string, search),
    enabled: key !== null,
    placeholderData: (prev) => prev,
    refetchInterval: 10_000,
  });

const PERSON_KINDS = ['add_person', 'delete_person', 'rename_person', 'make_admin', 'remove_admin'];

/**
 * The person commands on one machine still on their way (by person ID → kind), and the people list
 * read again the moment one of them ends — so a removed person leaves the table as soon as the
 * machine has removed them, not on the next refresh.
 */
export const usePeopleInFlight = (machineKey: string): Map<string, string> => {
  const qc = useQueryClient();
  const activity = useActivity(machineKey);
  const cmds = (activity.data?.commands ?? []).filter((c) => c.machineKey === machineKey && c.userId !== null && PERSON_KINDS.includes(c.kind));
  const open = new Map<string, string>();
  for (const c of cmds) if (['waiting', 'sent', 'queued', 'running'].includes(c.status)) open.set(c.userId as string, c.kind);
  const finished = cmds
    .filter((c) => c.status === 'succeeded')
    .map((c) => c.id)
    .join(',');
  const seen = useRef<string | null>(null);
  useEffect(() => {
    if (seen.current !== null && seen.current !== finished) void qc.invalidateQueries({ queryKey: [...KEY, 'people', machineKey] });
    seen.current = finished;
  }, [finished, machineKey, qc]);
  return open;
};

export const usePeopleSearch = (search: string) =>
  useQuery({
    queryKey: [...KEY, 'search', search],
    queryFn: () => searchPeople(search),
    enabled: search.trim().length >= 2,
    placeholderData: (prev) => prev,
  });

/** Faster while something is on its way, so the outcome shows as soon as the machine answers. */
export const useActivity = (machineKey?: string) =>
  useQuery({
    queryKey: [...KEY, 'activity', machineKey ?? null],
    queryFn: () => getActivity(machineKey),
    refetchInterval: (q) => {
      const data = q.state.data;
      const open =
        data?.commands.some((c) => ['waiting', 'sent', 'queued', 'running'].includes(c.status)) ||
        data?.transfers.some((t) => t.status === 'exporting' || t.status === 'importing');
      return open ? 2_000 : 10_000;
    },
  });

/**
 * The last change of admin role for each person (by `machineKey|personId`), for the leavers page: it
 * takes the role off in place and follows the machine's answer there. Every 2 seconds while one is on
 * its way. Reads the longest list the API gives, so a busy morning's syncs do not push one out of it.
 */
export const useAdminChanges = (enabled: boolean): ReadonlyMap<string, ItFpCommandDto> | undefined =>
  useQuery({
    queryKey: [...KEY, 'activity', 'adminChanges'],
    queryFn: () => getActivity(undefined, 100),
    select: adminChangesOf,
    enabled,
    refetchInterval: (q) => {
      const open = q.state.data?.commands.some((c) => c.kind === 'remove_admin' && !IT_FP_FINAL_STATUSES.includes(c.status));
      return open ? 2_000 : 15_000;
    },
  }).data;
// Named once, so React Query does not work the list out again on every render.
const adminChangesOf = (d: { commands: ItFpCommandDto[] }): ReadonlyMap<string, ItFpCommandDto> => latestAdminChanges(d.commands);

/** One machine as it is now, read when a dialog asks about it: its admins, and whether it answers. */
export const useMachineNow = (key: string | null) =>
  useQuery({ queryKey: [...KEY, 'machine', key], queryFn: () => getMachine(key as string), enabled: key !== null, staleTime: 0 });

/** A sync just asked for, written into what the pages hold, so its button is off and its bar shows at once. */
export const withSync = (m: ItFpMachineDto, c: ItFpCommandDto): ItFpMachineDto =>
  m.key !== c.machineKey || m.syncRequest?.id === c.id
    ? m
    : { ...m, busy: Math.max(m.busy, 1), syncRequest: { id: c.id, status: c.status, message: c.message, createdAt: c.createdAt, finishedAt: c.finishedAt } };

// THE PAGES OWN THESE ERRORS: each press's catch toasts it (`toastFailure`: «not yet» with the seconds
// left, in the reader's language). Declaring `onError` keeps the global notifier quiet
// (shared/lib/query-client.ts), which would toast the server's English sentence beside it.
const pageOwnsTheError = (): void => undefined;

export const useFleetCommand = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: createCommand,
    onError: pageOwnsTheError,
    onSuccess: (c) => {
      if (c.kind === 'sync') {
        qc.setQueryData<ItFpFleetDto>([...KEY, 'machines'], (f) => (f ? { ...f, machines: f.machines.map((m) => withSync(m, c)) } : f));
        qc.setQueryData<ItFpMachineDetailDto>([...KEY, 'machine', c.machineKey], (d) => (d ? { ...d, machine: withSync(d.machine, c) } : d));
      }
      void qc.invalidateQueries({ queryKey: KEY });
    },
  });
};

export const useFleetTransfer = () => {
  const qc = useQueryClient();
  return useMutation({ mutationFn: createTransfer, onSuccess: () => void qc.invalidateQueries({ queryKey: KEY }) });
};

// ── One machine's own page ──────────────────────────────────────────────────────────────────────

export const getMachine = async (key: string): Promise<ItFpMachineDetailDto> => {
  const detail = await get<ItFpMachineDetailDto>(`${BASE}/machines/${encodeURIComponent(key)}`);
  return { ...detail, machine: withMachine(detail.machine), server: withServer(detail.server) };
};

export const getMachineRecords = (key: string, date: string): Promise<ItFpRecordsDto> =>
  get<ItFpRecordsDto>(`${BASE}/machines/${encodeURIComponent(key)}/records${buildQuery({ date })}`);

export const createMachine = (body: CreateItFpMachine): Promise<ItFpCommandDto> => post<ItFpCommandDto>(`${BASE}/machines`, body);

export const assignServerBranch = ({ serverId, branchId }: { serverId: string; branchId: string | null }): Promise<ItFpServerDto> =>
  put<ItFpServerDto>(`${BASE}/servers/${encodeURIComponent(serverId)}/branch`, { branchId });

/** What the network page already holds about a machine, so its own page opens with it at once. */
const machineFromFleet = (fleet: ItFpFleetDto | undefined, key: string): ItFpMachineDetailDto | undefined => {
  const machine = fleet?.machines.find((m) => m.key === key);
  const server = fleet?.servers.find((s) => s.serverId === machine?.serverId);
  return fleet && machine && server ? { machine, server, transfersAvailable: fleet.transfersAvailable } : undefined;
};

/** The machine and its server, every 4 seconds while its page is open. */
export const useMachine = (key: string) => {
  const qc = useQueryClient();
  return useQuery({
    queryKey: [...KEY, 'machine', key],
    queryFn: () => getMachine(key),
    refetchInterval: 4_000,
    placeholderData: () => machineFromFleet(qc.getQueryData<ItFpFleetDto>([...KEY, 'machines']), key),
  });
};

/**
 * One machine's open sync, followed every 2 seconds until it has ended, then left alone. `open` is
 * what the page already knows (the network's or the machine's own reading); the machine itself is
 * read, since its reading carries the sync and how many actions are still open on it.
 */
export const syncFollowOptions = (key: string, open: boolean) =>
  queryOptions({
    queryKey: [...KEY, 'machine', key],
    queryFn: () => getMachine(key),
    enabled: open,
    // A reading cached a moment ago (the machine's page was open) may predate this sync: read it
    // again as soon as the follow starts, so the 2-second rhythm starts from the sync itself.
    staleTime: 0,
    refetchInterval: (q) => {
      const r = q.state.data?.machine.syncRequest;
      return syncOpen(r) ? 2_000 : false;
    },
  });

export const useSyncFollow = (key: string, open: boolean) => useQuery(syncFollowOptions(key, open));

/**
 * The presses still on their way to the API, each by `kind:machineKey`. A page sends all of them
 * through one mutation, whose own `variables` name only the latest: a second press (another machine,
 * «Set clock») would turn the first one's button back on before its answer is in.
 */
export const usePresses = (): {
  pressing: (key: string) => boolean;
  press: <R>(key: string, send: () => Promise<R>) => Promise<R>;
} => {
  const [held, setHeld] = useState<ReadonlySet<string>>(() => new Set());
  const press = useCallback(async <R,>(key: string, send: () => Promise<R>): Promise<R> => {
    setHeld((s) => new Set(s).add(key));
    try {
      return await send();
    } finally {
      setHeld((s) => {
        const next = new Set(s);
        next.delete(key);
        return next;
      });
    }
  }, []);
  return { pressing: (key) => held.has(key), press };
};

/**
 * What a sync button and its bar show for one machine: its latest sync — the fresher of the page's
 * own reading and the one followed every 2 seconds — and whether the button is off (`syncBlocked`).
 */
export const useMachineSync = (m: ItFpMachineDto, pressing: boolean): { request: ItFpSyncRequestDto | null; blocked: boolean } => {
  const qc = useQueryClient();
  const follow = useSyncFollow(m.key, syncOpen(m.syncRequest));
  const followed = follow.data?.machine;
  // Which sync is the page's reading (patched at the press); the follow only brings it along.
  const request =
    m.syncRequest == null ? null : laterSync(m.syncRequest, followed?.key === m.key ? followed.syncRequest : null);
  // The sync ended under this button: the network's reading, and its count of what is still open on
  // the machine, are refreshed now rather than in up to five seconds, so the button comes back at once.
  const open = syncOpen(request);
  const wasOpen = useRef(open);
  useEffect(() => {
    if (open) wasOpen.current = true;
    else if (wasOpen.current) {
      wasOpen.current = false;
      void qc.invalidateQueries({ queryKey: [...KEY, 'machines'] });
    }
  }, [open, qc]);
  return { request, blocked: syncBlocked({ busy: m.busy, syncRequest: request }, pressing) };
};

/**
 * One day of that machine's scans. While the branch server is fetching a fresh copy (`pending`),
 * ask again every 3 seconds; after that, every 30 seconds while the tab stays open.
 */
export const useMachineRecords = (key: string, date: string, enabled: boolean) =>
  useQuery({
    queryKey: [...KEY, 'records', key, date],
    queryFn: () => getMachineRecords(key, date),
    enabled,
    placeholderData: (prev) => (prev?.date === date ? prev : undefined),
    refetchInterval: (q) => (q.state.data?.pending ? 3_000 : 30_000),
  });

export const useAddMachine = () => {
  const qc = useQueryClient();
  return useMutation({ mutationFn: createMachine, onSuccess: () => void qc.invalidateQueries({ queryKey: KEY }) });
};

export const useAssignServerBranch = () => {
  const qc = useQueryClient();
  return useMutation({ mutationFn: assignServerBranch, onSuccess: () => void qc.invalidateQueries({ queryKey: KEY }) });
};

/** New automatic-sync times for a branch server; it takes them on its next report. */
export const setServerSchedule = ({ serverId, ...body }: { serverId: string } & UpdateItFpSchedule): Promise<ItFpCommandDto> =>
  put<ItFpCommandDto>(`${BASE}/servers/${encodeURIComponent(serverId)}/schedule`, body);

export const useSetServerSchedule = () => {
  const qc = useQueryClient();
  return useMutation({ mutationFn: setServerSchedule, onSuccess: () => void qc.invalidateQueries({ queryKey: KEY }) });
};

/** Forget a machine whose branch server is offline (ECMS only). */
export const forgetMachine = (key: string): Promise<void> => del<void>(`${BASE}/machines/${encodeURIComponent(key)}`);

export const useForgetMachine = () => {
  const qc = useQueryClient();
  return useMutation({ mutationFn: forgetMachine, onSuccess: () => void qc.invalidateQueries({ queryKey: KEY }) });
};
