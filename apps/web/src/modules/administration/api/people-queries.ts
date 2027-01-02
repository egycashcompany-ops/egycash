// The people's search (ADR-019 rule 5): the server is asked for what was typed, and the browser never
// holds the staff list. Asked only once something is typed and the reader may open it. One search for each
// document: two boxes on one screen, each of its own reach, never share an answer.
import { type AdministrationPeopleDocument } from '@ecms/contracts';
import { useQuery } from '@tanstack/react-query';
import { peopleSearchKey } from './administration-keys';
import * as api from './people-api';

const usePeopleSearch = (of: AdministrationPeopleDocument, search: string, enabled: boolean) =>
  useQuery({
    queryKey: peopleSearchKey(of, search),
    queryFn: () => api.searchPeople(of, search),
    enabled: enabled && search.trim() !== '',
    staleTime: 30_000,
  });

/** The search of one document's box. */
export const peopleSearchFor = (of: AdministrationPeopleDocument) => {
  const useSearch = (search: string, enabled: boolean) => usePeopleSearch(of, search, enabled);
  return useSearch;
};
