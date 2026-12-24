// A write's answer, put into the profile the page is showing.
//
// Every write answers with the whole employee but one thing: `reporting`, the manager, is worked out
// company-wide and only the profile's own reads pay for it (P-ORG-4). None of the writes here changes
// where somebody is placed, so the manager already on the page stays; a profile nobody has opened yet
// is stored as already stale, and is read when it is opened.
import { type QueryClient } from '@tanstack/react-query';
import { type EmployeeDto } from '@ecms/contracts';
import { detailKey } from '../../../../../shared/lib/query-keys';

export const putProfile = (qc: QueryClient, employee: EmployeeDto): void => {
  const key = detailKey('hr', 'employees', employee.id);
  const held = qc.getQueryData<EmployeeDto>(key);
  if (held === undefined) qc.setQueryData(key, employee, { updatedAt: 0 });
  else qc.setQueryData(key, { ...employee, reporting: held.reporting });
};
