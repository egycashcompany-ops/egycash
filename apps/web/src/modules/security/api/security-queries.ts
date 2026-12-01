// Query hooks for the Security module. The register keeps the previous page while the next one
// loads (`placeholderData`), so typing in the search box does not blank the table; the
// organization catalogues are cached for five minutes, as every other module caches them.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  type CreateSecurityWeaponLicense,
  type GenerateSecurityLicenceLetter,
  type MoveSecurityProfessionalLicence,
  type OpenSecurityProfessionalLicence,
  type UpdateSecurityProfessionalLicence,
  type UpdateSecurityWeaponLicense,
} from '@ecms/contracts';
import { detailKey, listKey } from '../../../shared/lib/query-keys';
import * as api from './security-api';
import { type SecurityEmployeeListParams, type WeaponLicenceListParams } from './security-api';

const MODULE = 'security';

export const useSecurityEmployees = (params: SecurityEmployeeListParams, enabled = true) =>
  useQuery({
    queryKey: listKey(MODULE, 'employees', params),
    queryFn: () => api.listSecurityEmployees(params),
    placeholderData: (prev) => prev,
    enabled,
  });

export const useSecurityEmployee = (employeeId: string, enabled = true) =>
  useQuery({
    queryKey: detailKey(MODULE, 'employees', employeeId),
    queryFn: () => api.getSecurityEmployee(employeeId),
    enabled: enabled && employeeId !== '',
    staleTime: 60_000,
  });

export const useSecurityBranchOptions = () =>
  useQuery({
    queryKey: listKey(MODULE, 'branchOptions'),
    queryFn: api.listBranchOptions,
    staleTime: 5 * 60_000,
  });

export const useSecurityDepartmentOptions = () =>
  useQuery({
    queryKey: listKey(MODULE, 'departmentOptions'),
    queryFn: api.listDepartmentOptions,
    staleTime: 5 * 60_000,
  });

export const useSecurityJobTitleOptions = () =>
  useQuery({
    queryKey: listKey(MODULE, 'jobTitleOptions'),
    queryFn: api.listJobTitleOptions,
    staleTime: 5 * 60_000,
  });

// ── «رخص السلاح» (SEC-3w) ────────────────────────────────────────────────────

/** The key prefix the realtime invalidation registry names for `security.weaponLicense`. */
const WEAPON_LICENCES = [MODULE, 'weaponLicenses'] as const;

export const useWeaponLicences = (params: WeaponLicenceListParams, enabled = true) =>
  useQuery({
    queryKey: listKey(MODULE, 'weaponLicenses', params),
    queryFn: () => api.listWeaponLicences(params),
    placeholderData: (prev) => prev,
    enabled,
  });

export const useEmployeeWeaponLicences = (employeeId: string, enabled = true) =>
  useQuery({
    queryKey: listKey(MODULE, 'weaponLicenses', { employeeId }),
    queryFn: () => api.listEmployeeWeaponLicences(employeeId),
    enabled: enabled && employeeId !== '',
  });

/**
 * Every weapon-licence write invalidates the whole register, not one row: a filed licence moves
 * the renewal queue and the counts, and the register is a page the server cut.
 */
const useWeaponLicenceMutation = <TInput>(mutationFn: (input: TInput) => Promise<unknown>) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: WEAPON_LICENCES });
    },
  });
};

export const useCreateWeaponLicence = () =>
  useWeaponLicenceMutation((body: CreateSecurityWeaponLicense) => api.createWeaponLicence(body));

export const useUpdateWeaponLicence = () =>
  useWeaponLicenceMutation(({ id, body }: { id: string; body: UpdateSecurityWeaponLicense }) =>
    api.updateWeaponLicence(id, body),
  );

export const useDeleteWeaponLicence = () =>
  useWeaponLicenceMutation((id: string) => api.deleteWeaponLicence(id));

// ── «أوراق ترخيص مزاولة المهنة» (SEC-2a) ────────────────────────────────────────────────────────

const LICENCE_LETTERS = [MODULE, 'licenceLetters'] as const;

export const useLicenceLetters = (params: api.LicenceLetterListParams, enabled = true) =>
  useQuery({
    queryKey: listKey(MODULE, 'licenceLetters', params),
    queryFn: () => api.listLicenceLetters(params),
    placeholderData: (prev) => prev,
    enabled,
  });

/**
 * Generating a letter adds a row to the register, so the register is invalidated — and nothing
 * else is: a letter is written once and changes no employee, no licence and no count elsewhere.
 */
export const useGenerateLicenceLetter = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: GenerateSecurityLicenceLetter) => api.generateLicenceLetter(body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: LICENCE_LETTERS });
    },
  });
};

// ── «رخص مزاولة المهنة» (SEC-2) ──────────────────────────────────────────────────────────────────

/** The key prefix the realtime invalidation registry names for `security.professionalLicence`. */
const PROFESSIONAL_LICENCES = [MODULE, 'professionalLicences'] as const;

export const useProfessionalLicences = (
  params: api.ProfessionalLicenceListParams,
  enabled = true,
) =>
  useQuery({
    queryKey: listKey(MODULE, 'professionalLicences', params),
    queryFn: () => api.listProfessionalLicences(params),
    placeholderData: (prev) => prev,
    enabled,
  });

export const useEmployeeProfessionalLicences = (employeeId: string, enabled = true) =>
  useQuery({
    queryKey: listKey(MODULE, 'professionalLicences', { employeeId }),
    queryFn: () => api.listEmployeeProfessionalLicences(employeeId),
    enabled: enabled && employeeId !== '',
  });

/**
 * Every write invalidates the whole register, not one row: a step taken moves the stage counts and
 * the renewal queue, and the register is a page the server cut.
 */
const useLicenceMutation = <TInput>(mutationFn: (input: TInput) => Promise<unknown>) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: PROFESSIONAL_LICENCES });
    },
  });
};

export const useOpenProfessionalLicence = () =>
  useLicenceMutation((body: OpenSecurityProfessionalLicence) => api.openProfessionalLicence(body));

export const useUpdateProfessionalLicence = () =>
  useLicenceMutation(({ id, body }: { id: string; body: UpdateSecurityProfessionalLicence }) =>
    api.updateProfessionalLicence(id, body),
  );

export const useMoveProfessionalLicence = () =>
  useLicenceMutation(({ id, body }: { id: string; body: MoveSecurityProfessionalLicence }) =>
    api.moveProfessionalLicence(id, body),
  );
