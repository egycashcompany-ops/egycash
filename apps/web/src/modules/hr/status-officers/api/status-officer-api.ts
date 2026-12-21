// The «مسؤولو المواقف» settings endpoints, typed from the contracts (design §4.1).
import {
  type CreateStatusOfficerGroup,
  type Paginated,
  type PreviewStatusOfficerGroup,
  type StatusOfficerGroupDto,
  type StatusOfficerGroupPreviewDto,
  type StatusOfficerJobHoldingDto,
  type StatusOfficerNamedEmployeeDto,
  type StatusOfficerOfficerDto,
  type StatusOfficerPersonDto,
  type UpdateStatusOfficerGroup,
} from '@ecms/contracts';
import { buildQuery, del, get, getPage, patch, post } from '../../../../shared/lib/api-client';

const BASE = '/hr/attendance/status-officers';

export const statusOfficerKeys = {
  all: ['status-officers'] as const,
  groups: ['status-officers', 'groups'] as const,
  people: (search: string) => ['status-officers', 'people', search] as const,
  officers: (search: string) => ['status-officers', 'officers', search] as const,
  employees: (search: string) => ['status-officers', 'employees', search] as const,
  preview: (draft: PreviewStatusOfficerGroup) => ['status-officers', 'preview', draft] as const,
  jobHoldings: ['status-officers', 'job-holdings'] as const,
};

export const listStatusOfficerGroups = (): Promise<StatusOfficerGroupDto[]> =>
  get<StatusOfficerGroupDto[]>(`${BASE}/groups`);

/** Where employed people hold each job — the editor offers a branch only the jobs it has. */
export const listStatusOfficerJobHoldings = (): Promise<StatusOfficerJobHoldingDto[]> =>
  get<StatusOfficerJobHoldingDto[]>(`${BASE}/job-holdings`);

/** Who a draft would select, without saving it — the same rule the officer's page reads. */
export const previewStatusOfficerGroup = (
  draft: PreviewStatusOfficerGroup,
): Promise<StatusOfficerGroupPreviewDto> =>
  post<StatusOfficerGroupPreviewDto>(`${BASE}/groups/preview`, draft);

export const createStatusOfficerGroup = (
  input: CreateStatusOfficerGroup,
): Promise<StatusOfficerGroupDto> => post<StatusOfficerGroupDto>(`${BASE}/groups`, input);

export const updateStatusOfficerGroup = (
  id: string,
  input: UpdateStatusOfficerGroup,
): Promise<StatusOfficerGroupDto> => patch<StatusOfficerGroupDto>(`${BASE}/groups/${id}`, input);

export const deleteStatusOfficerGroup = (id: string): Promise<void> =>
  del<void>(`${BASE}/groups/${id}`);

/**
 * Serving employees, with or without an account, searched on the server: the officers picker. Each
 * says whether the login linked to them is active (§4.1).
 */
export const searchStatusOfficerOfficers = (
  search: string,
): Promise<Paginated<StatusOfficerOfficerDto>> =>
  getPage<StatusOfficerOfficerDto>(`${BASE}/officers${buildQuery({ search, pageSize: 20 })}`);

/** Active employee logins, searched on the server: the managers picker. */
export const searchStatusOfficerPeople = (
  search: string,
): Promise<Paginated<StatusOfficerPersonDto>> =>
  getPage<StatusOfficerPersonDto>(`${BASE}/people${buildQuery({ search, pageSize: 20 })}`);

/** Employed staff, company-wide, searched on the server: the include and exclude pickers. */
export const searchStatusOfficerEmployees = (
  search: string,
): Promise<Paginated<StatusOfficerNamedEmployeeDto>> =>
  getPage<StatusOfficerNamedEmployeeDto>(
    `${BASE}/employees${buildQuery({ search, pageSize: 20 })}`,
  );
