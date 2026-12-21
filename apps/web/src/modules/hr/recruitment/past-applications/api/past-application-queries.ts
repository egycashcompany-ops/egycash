// TanStack Query hooks for past applications (ADR-013).
//
// What is known about PEOPLE (the marks and the history card) sits under its own key, apart from
// the sheet's own list: a decision on any applicant can change another's history, and none of them
// changes the sheet.
import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type ApplicationHistorySummaryDto } from '@ecms/contracts';
import { useCan } from '../../../../../platform/rbac/Can';
import { type QueryParams } from '../../../../../shared/lib/api-client';
import * as api from './past-application-api';

const ROOT = ['hr', 'pastApplications'] as const;
const PEOPLE = [...ROOT, 'people'] as const;
const historyKey = (applicantId: string) => [...PEOPLE, 'history', applicantId] as const;
/** The most applicants the server answers for in one request. */
const SUMMARIES_AT_ONCE = 100;

export const usePastApplications = (params: QueryParams) =>
  useQuery({
    queryKey: [...ROOT, 'list', params],
    queryFn: () => api.listPastApplications(params),
    placeholderData: (prev) => prev,
  });

/** The «applied before» mark of each row on a page, by applicant. */
export const useHistorySummaries = (
  applicantIds: readonly string[],
): ReadonlyMap<string, ApplicationHistorySummaryDto> => {
  const can = useCan();
  const ids = [...new Set(applicantIds)].slice(0, SUMMARIES_AT_ONCE);
  const { data } = useQuery({
    queryKey: [...PEOPLE, 'summaries', ids],
    queryFn: () => api.getHistorySummaries(ids),
    enabled: ids.length > 0 && can('applicant.view'),
  });
  return useMemo(() => new Map((data ?? []).map((s) => [s.applicantId, s])), [data]);
};

export const useApplicationHistory = (applicantId: string) => {
  const can = useCan();
  return useQuery({
    queryKey: historyKey(applicantId),
    queryFn: () => api.getApplicationHistory(applicantId),
    enabled: applicantId !== '' && can('applicant.view'),
  });
};

export const useDecidePastApplication = (applicantId: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ recordId, samePerson }: { recordId: string; samePerson: boolean | null }) =>
      api.decidePastApplication(recordId, { applicantId, samePerson }),
    onSuccess: (history) => {
      qc.setQueryData(historyKey(applicantId), history);
      void qc.invalidateQueries({ queryKey: PEOPLE });
    },
  });
};

// Both answer in the upload window, which words the failure itself: `onError` here keeps the global
// toast from saying it a second time.
export const usePreviewPastApplications = () =>
  useMutation({ mutationFn: api.previewPastApplications, onError: () => undefined });

export const useImportPastApplications = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.importPastApplications,
    onSuccess: () => qc.invalidateQueries({ queryKey: ROOT }),
    onError: () => undefined,
  });
};
