// «تسجيل البصمات» — the page's calls. The server answers with the machines of the branches the
// reader's grant reaches, and accepts three requests: add a person, register a finger, and transfer the
// person's fingerprints to another of those machines.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  type CreateHrFpRequest,
  type CreateItFpTransfer,
  type HrFpMachineDto,
  type HrFpPersonDto,
  type HrFpRequestDto,
  type HrFpTransferDto,
  type HrFpTransferTargetsDto,
} from '@ecms/contracts';
import { buildQuery, get, post } from '../../../../shared/lib/api-client';
import { requestOpen, transferOpen } from './lib/registration';

const BASE = '/it/fingerprint-registration';
const KEY = ['hr', 'fingerprintRegistration'] as const;

/** Every 5 seconds: about as often as the branch servers report while the page is open. */
export const useRegistrationMachines = () =>
  useQuery({
    queryKey: [...KEY, 'machines'],
    queryFn: () => get<HrFpMachineDto[]>(`${BASE}/machines`),
    refetchInterval: 5_000,
  });

/** The people on one machine. No earlier machine's list is shown while this one loads. */
export const useRegistrationPeople = (machineKey: string, search: string) =>
  useQuery({
    queryKey: [...KEY, 'people', machineKey, search],
    queryFn: () =>
      get<HrFpPersonDto[]>(
        `${BASE}/machines/${encodeURIComponent(machineKey)}/people${buildQuery(search ? { search } : {})}`,
      ),
    refetchInterval: 10_000,
  });

export const useRecentRegistrations = () =>
  useQuery({
    queryKey: [...KEY, 'recent'],
    queryFn: () => get<HrFpRequestDto[]>(`${BASE}/requests`),
    refetchInterval: (q) => (q.state.data?.some(requestOpen) ? 2_000 : 10_000),
  });

/** One request, followed every 1.5 seconds until the machine has answered. */
export const useRegistration = (sent: HrFpRequestDto | null) =>
  useQuery({
    queryKey: [...KEY, 'request', sent?.id],
    queryFn: () => get<HrFpRequestDto>(`${BASE}/requests/${sent?.id ?? ''}`),
    enabled: sent !== null,
    refetchInterval: (q) =>
      q.state.data === undefined || requestOpen(q.state.data) ? 1_500 : false,
  });

export const useTransferTargets = (fromMachineKey: string, userId: string) =>
  useQuery({
    queryKey: [...KEY, 'transferTargets', fromMachineKey, userId],
    queryFn: () =>
      get<HrFpTransferTargetsDto>(
        `${BASE}/transfers/targets${buildQuery({ fromMachineKey, userId })}`,
      ),
    refetchInterval: 10_000,
  });

export const useTransfers = () =>
  useQuery({
    queryKey: [...KEY, 'transfers'],
    queryFn: () => get<HrFpTransferDto[]>(`${BASE}/transfers`),
    refetchInterval: (q) => (q.state.data?.some(transferOpen) ? 2_000 : 10_000),
  });

export const useTransfer = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateItFpTransfer) => post<HrFpTransferDto>(`${BASE}/transfers`, body),
    onSuccess: () => void qc.invalidateQueries({ queryKey: KEY }),
  });
};

/** A refusal is toasted by the app's own handler, in the reader's language. */
export const useRegister = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateHrFpRequest) => post<HrFpRequestDto>(`${BASE}/requests`, body),
    onSuccess: () => void qc.invalidateQueries({ queryKey: KEY }),
  });
};
