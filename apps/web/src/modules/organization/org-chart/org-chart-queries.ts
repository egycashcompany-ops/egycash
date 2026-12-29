// TanStack Query hooks for the org chart (P-ORG-3 §6.1). The chart and the job form read and write
// the same rows, so each side's writes refresh the other's queries: a section write puts the fresh
// chart straight into its key and refreshes the sections and departments lists; a job write patches
// the job's version and places into the chart (so the next gesture carries the current version) and
// refreshes the chart, the job pages and the job pickers.
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import {
  type AddChartSection,
  type JobPlaceInput,
  type OrderChartColumn,
  type JobTitleDto,
  type OrgChartDto,
  type PreviewReportingLine,
  type RenameChartSection,
  type SetReportingLine,
  type StopChartSection,
} from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { retryRead } from '../../../shared/lib/query-client';
import { featureKey } from '../../../shared/lib/query-keys';
import { ORG_MODULE } from '../shared/org-unit-resource';
import { updateJobTitle } from '../job-titles/job-title-api';
import * as api from './org-chart-api';

export const ORG_CHART_KEY = [ORG_MODULE, 'org-chart'] as const;

export const useOrgChart = () => useQuery({ queryKey: ORG_CHART_KEY, queryFn: api.getOrgChart });

const afterSectionWrite = (qc: QueryClient, chart: OrgChartDto): void => {
  qc.setQueryData(ORG_CHART_KEY, chart);
  void qc.invalidateQueries({ queryKey: featureKey(ORG_MODULE, 'sections') });
  void qc.invalidateQueries({ queryKey: featureKey(ORG_MODULE, 'departments') });
};

/** After any job write, from the chart or the job form: the places changed in both views (§6.1). */
export const refreshAfterJobWrite = (qc: QueryClient, job?: JobTitleDto): void => {
  if (job !== undefined) {
    qc.setQueryData<OrgChartDto>(ORG_CHART_KEY, (chart) =>
      chart === undefined
        ? chart
        : {
            ...chart,
            jobs: chart.jobs.map((entry) =>
              entry.id !== job.id
                ? entry
                : {
                    ...entry,
                    version: job.version,
                    places: job.places.map((place) => {
                      const sectionCatalogId = place.section?.sectionCatalogId ?? null;
                      // The box is the same one (P-ORG-4 §4.1) even when it moved to another section:
                      // the job's DTO carries neither its line nor its position, and dropping them
                      // here would blank «يتبع» and shuffle the column until the refetch. A box that
                      // moved goes to the end of its new column (§5.7).
                      const kept = entry.places.find((old) => old.id === place.id);
                      return {
                        id: place.id,
                        // Unsaid while the company has one structure (§12).
                        structure: place.structure ?? 'branches',
                        departmentCatalogId: place.department.departmentCatalogId,
                        sectionCatalogId,
                        shown: place.shown,
                        position:
                          kept?.sectionCatalogId === sectionCatalogId ? kept.position : null,
                        reporting: kept?.reporting ?? null,
                      };
                    }),
                  },
            ),
          },
    );
  }
  void qc.invalidateQueries({ queryKey: ORG_CHART_KEY });
  void qc.invalidateQueries({ queryKey: featureKey(ORG_MODULE, 'jobTitles') });
  void qc.invalidateQueries({ queryKey: featureKey(ORG_MODULE, 'job-titles') });
};

export const useAddChartSection = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: AddChartSection) => api.addChartSection(body),
    onSuccess: (chart) => afterSectionWrite(qc, chart),
  });
};

export const useRenameChartSection = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: RenameChartSection }) =>
      api.renameChartSection(id, body),
    onSuccess: (chart) => afterSectionWrite(qc, chart),
  });
};

export const useStopChartSection = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: StopChartSection }) =>
      api.stopChartSection(id, body),
    onSuccess: (chart) => afterSectionWrite(qc, chart),
  });
};

/** One change of a job's places from the chart: the job's whole set, through the job's own update. */
export const useChangeJobPlaces = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      version,
      places,
    }: {
      id: string;
      version: number;
      places: JobPlaceInput[];
    }) => updateJobTitle(id, { version, places }),
    onSuccess: (job) => refreshAfterJobWrite(qc, job),
  });
};

/** A column's jobs in a new order (§5.7): the fresh chart goes straight into its key. */
export const useOrderChartColumn = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: OrderChartColumn) => api.orderChartColumn(body),
    onSuccess: (chart) => qc.setQueryData(ORG_CHART_KEY, chart),
  });
};

/**
 * How far the lines are from complete, for whoever sets them. Under the chart's key, so whatever
 * refreshes the chart — a line, a job moved, somebody else's save — refreshes the count with it.
 */
export const useReportingState = (enabled: boolean) =>
  useQuery({
    queryKey: [...ORG_CHART_KEY, 'reporting-state'],
    queryFn: api.getReportingState,
    enabled,
    // Somebody else may have turned the switch, and settings announce a change only to who may read them.
    refetchOnWindowFocus: true,
  });

/** The switch: who manages whom changes for the whole company at once. */
export const useSetReportingState = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (active: boolean) => api.setReportingState(active),
    onSuccess: (state) => {
      qc.setQueryData([...ORG_CHART_KEY, 'reporting-state'], state);
      void qc.invalidateQueries({ queryKey: featureKey('hr', 'employees') });
    },
  });
};

/**
 * Did the server judge the line and refuse it? Not when it could not answer: too many requests, a time
 * limit or a failure of its own say nothing about the line, and must not stop the save.
 */
export const isRefusal = (error: unknown): error is ApiError =>
  error instanceof ApiError &&
  error.status >= 400 &&
  error.status < 500 &&
  ![408, 429].includes(error.status);

/** Who the box's people would answer to; the last answer stays while the next is worked out. */
export const useReportingPreview = (draft: PreviewReportingLine | null) =>
  useQuery({
    queryKey: [...ORG_CHART_KEY, 'reporting-preview', draft],
    queryFn: () => {
      if (draft === null) throw new Error('nothing to preview');
      return api.previewReportingLine(draft);
    },
    enabled: draft !== null,
    placeholderData: keepPreviousData,
    // A refusal is the answer: asking again would not change it.
    retry: (failures, error) => !isRefusal(error) && retryRead(failures, error),
    // The window says it where the managers are named; a toast would say it twice.
    meta: { pageShows: () => true },
  });

/** One box's line. Every profile under it now names another manager. */
export const useSetReportingLine = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ placeId, body }: { placeId: string; body: SetReportingLine }) =>
      api.setReportingLine(placeId, body),
    onSuccess: (chart) => {
      qc.setQueryData(ORG_CHART_KEY, chart);
      // Another box's managers are worked out through this line too.
      void qc.invalidateQueries({ queryKey: [...ORG_CHART_KEY, 'reporting-state'] });
      void qc.invalidateQueries({ queryKey: [...ORG_CHART_KEY, 'reporting-preview'] });
      void qc.invalidateQueries({ queryKey: featureKey('hr', 'employees') });
    },
  });
};

/** The box's people back under the chart: every profile and preview they are in names them anew. */
export const useClearPersonalLines = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (placeId: string) => api.clearPersonalLines(placeId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: [...ORG_CHART_KEY, 'reporting-preview'] });
      void qc.invalidateQueries({ queryKey: [...ORG_CHART_KEY, 'reporting-state'] });
      void qc.invalidateQueries({ queryKey: featureKey('hr', 'employees') });
    },
  });
};
