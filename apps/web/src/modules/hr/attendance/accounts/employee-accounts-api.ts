// «الحسابات والبصمة»: its one read (ADR-013). There is no write here to match: the page only shows.
import { useQuery } from '@tanstack/react-query';
import { type EmployeeAccountsDto } from '@ecms/contracts';
import { buildQuery, get, type QueryParams } from '../../../../shared/lib/api-client';
import { listKey } from '../../../../shared/lib/query-keys';

const MODULE = 'hr';
/** Swept with the attendance days (`invalidation-registry.ts`): a punch changes its figures. */
export const EMPLOYEE_ACCOUNTS = 'attendanceAccounts';

export const listEmployeeAccounts = (params: QueryParams): Promise<EmployeeAccountsDto> =>
  get<EmployeeAccountsDto>(`/hr/attendance/accounts${buildQuery(params)}`);

export const useEmployeeAccounts = (params: QueryParams) =>
  useQuery({
    queryKey: listKey(MODULE, EMPLOYEE_ACCOUNTS, params),
    queryFn: () => listEmployeeAccounts(params),
    // The last answer stays up while a filter or a page loads, but never across a change of DAY:
    // yesterday's punches under today's date would be read as today's.
    placeholderData: (previous, previousQuery) =>
      (previousQuery?.queryKey[3] as QueryParams | undefined)?.day === params.day
        ? previous
        : undefined,
  });
