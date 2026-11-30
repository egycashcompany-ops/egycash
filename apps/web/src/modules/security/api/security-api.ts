// Security Administration — HTTP surface (SEC-1b).
//
// One endpoint pair so far, and both are READS: `/security/employees` is the security
// department's view of HR's people, under the department's own grant. Nothing here writes — a
// person is changed in HR, never from the security screens (security-module-design §0).
//
// The organization catalogues (branches, departments, job titles) are the PLATFORM's reference
// routes, readable by any authenticated user, which is why they are called directly rather than
// mirrored behind a security-owned endpoint.
import {
  type OrgUnitOptionDto,
  type Paginated,
  type SecurityEmployeeDto,
} from '@ecms/contracts';
import { buildQuery, get, getPage } from '../../../shared/lib/api-client';

export interface SecurityEmployeeListParams {
  page: number;
  pageSize: number;
  sortBy: 'name' | 'code';
  sortDir: 'asc' | 'desc';
  search?: string | undefined;
  status: 'employed' | 'exited' | 'all';
  branchId?: string | undefined;
}

export const listSecurityEmployees = (
  params: SecurityEmployeeListParams,
): Promise<Paginated<SecurityEmployeeDto>> =>
  getPage<SecurityEmployeeDto>(`/security/employees${buildQuery({ ...params })}`);

export const getSecurityEmployee = (employeeId: string): Promise<SecurityEmployeeDto> =>
  get<SecurityEmployeeDto>(`/security/employees/${employeeId}`);

export const listBranchOptions = (): Promise<OrgUnitOptionDto[]> =>
  get<OrgUnitOptionDto[]>('/platform/branches/options');

export const listDepartmentOptions = (): Promise<OrgUnitOptionDto[]> =>
  get<OrgUnitOptionDto[]>('/platform/departments/options');

export const listJobTitleOptions = (): Promise<OrgUnitOptionDto[]> =>
  get<OrgUnitOptionDto[]>('/platform/job-titles/options');
