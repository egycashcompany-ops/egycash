// TanStack Query hook backing the dynamic sidebar. The effective navigation changes rarely within a
// session, so it is cached; the sidebar re-fetches on retry after an error.
import { queryOptions, useQuery } from '@tanstack/react-query';
import { getMyApplications } from './me-applications-api';

/** The key and fetch as one value: the offline copy's prefetch reads it too. */
export const myApplicationsQuery = () =>
  queryOptions({
    queryKey: ['me', 'applications'],
    queryFn: getMyApplications,
  });

export const useMyApplications = () =>
  useQuery({
    ...myApplicationsQuery(),
    staleTime: 5 * 60_000,
  });
