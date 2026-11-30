// Query hooks for the Security module. The register keeps the previous page while the next one
// loads (`placeholderData`), so typing in the search box does not blank the table; the
// organization catalogues are cached for five minutes, as every other module caches them.
import { useQuery } from '@tanstack/react-query';
import { detailKey, listKey } from '../../../shared/lib/query-keys';
import * as api from './security-api';
import { type SecurityEmployeeListParams } from './security-api';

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
