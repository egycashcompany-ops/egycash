// IT › Fingerprint machines — the dashboard's calls. Every figure is what the branch servers last
// reported; an action is queued here and carried out by the machine's branch server on its next
// report (a few seconds while this page is open).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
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
  type ItFpTransferDto,
  type UpdateItFpSchedule,
} from '@ecms/contracts';
import { buildQuery, del, get, post, put } from '../../../shared/lib/api-client';

const BASE = '/it/fingerprint-fleet';
const KEY = ['it', 'fingerprintFleet'] as const;

// An API from before sync times and clocks were reported sends neither field. Read a missing one as
// «not known yet» (null), so this page also works while the website is updated ahead of the API.
const withServer = (s: ItFpServerDto): ItFpServerDto => ({ ...s, schedule: s.schedule ?? null });
const withMachine = (m: ItFpMachineDto): ItFpMachineDto => ({ ...m, clock: m.clock ?? null });

export const getFleet = async (): Promise<ItFpFleetDto> => {
  const fleet = await get<ItFpFleetDto>(`${BASE}/machines`);
  return { ...fleet, servers: fleet.servers.map(withServer), machines: fleet.machines.map(withMachine) };
};

export const getMachinePeople = (key: string, search: string): Promise<ItFpPersonHitDto[]> =>
  get<ItFpPersonHitDto[]>(`${BASE}/machines/${encodeURIComponent(key)}/people${buildQuery(search ? { search } : {})}`);

export const searchPeople = (search: string): Promise<ItFpPersonHitDto[]> =>
  get<ItFpPersonHitDto[]>(`${BASE}/people${buildQuery({ search })}`);

export const getActivity = (machineKey?: string): Promise<{ commands: ItFpCommandDto[]; transfers: ItFpTransferDto[] }> =>
  get(`${BASE}/activity${buildQuery(machineKey ? { machineKey, limit: 30 } : { limit: 30 })}`);

export const createCommand = (body: CreateItFpCommand): Promise<ItFpCommandDto> => post<ItFpCommandDto>(`${BASE}/commands`, body);

export const createTransfer = (body: CreateItFpTransfer): Promise<ItFpTransferDto> => post<ItFpTransferDto>(`${BASE}/transfers`, body);

/** The machines refresh every 5 seconds — the branch servers report about as often while it's open. */
export const useFleet = () => useQuery({ queryKey: [...KEY, 'machines'], queryFn: getFleet, refetchInterval: 5_000 });

export const useMachinePeople = (key: string | null, search: string) =>
  useQuery({
    queryKey: [...KEY, 'people', key, search],
    queryFn: () => getMachinePeople(key as string, search),
    enabled: key !== null,
    placeholderData: (prev) => prev,
  });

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

export const useFleetCommand = () => {
  const qc = useQueryClient();
  return useMutation({ mutationFn: createCommand, onSuccess: () => void qc.invalidateQueries({ queryKey: KEY }) });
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

/** The machine and its server, every 4 seconds while its page is open. */
export const useMachine = (key: string) =>
  useQuery({ queryKey: [...KEY, 'machine', key], queryFn: () => getMachine(key), refetchInterval: 4_000 });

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
