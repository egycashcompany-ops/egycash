// Past applications api/ surface (ADR-013): every backend call in one place.
import {
  type ApplicationHistoryDto,
  type ApplicationHistorySummaryDto,
  type DecidePastApplication,
  type Paginated,
  type PastApplicationDto,
  type PastApplicationsImportPreviewDto,
  type PastApplicationsImportResultDto,
} from '@ecms/contracts';
import {
  buildQuery,
  get,
  getPage,
  post,
  upload,
  type QueryParams,
} from '../../../../../shared/lib/api-client';

const BASE = '/hr/past-applications';

/** The sheet, and the day its people were examined when one is typed. */
export interface SheetUpload {
  file: File;
  examinedOn: string;
}

const sheetForm = ({ file, examinedOn }: SheetUpload): FormData => {
  const form = new FormData();
  if (examinedOn !== '') form.append('examinedOn', examinedOn);
  form.append('file', file);
  return form;
};

export const listPastApplications = (params: QueryParams): Promise<Paginated<PastApplicationDto>> =>
  getPage<PastApplicationDto>(`${BASE}${buildQuery(params)}`);

/** Reads the sheet and says what it holds. Writes nothing. */
export const previewPastApplications = (
  sheet: SheetUpload,
): Promise<PastApplicationsImportPreviewDto> =>
  upload<PastApplicationsImportPreviewDto>(`${BASE}/import/preview`, sheetForm(sheet));

export const importPastApplications = (
  sheet: SheetUpload,
): Promise<PastApplicationsImportResultDto> =>
  upload<PastApplicationsImportResultDto>(`${BASE}/import`, sheetForm(sheet));

export const getApplicationHistory = (applicantId: string): Promise<ApplicationHistoryDto> =>
  get<ApplicationHistoryDto>(`${BASE}/applicants/${applicantId}`);

export const getHistorySummaries = (
  applicantIds: readonly string[],
): Promise<ApplicationHistorySummaryDto[]> =>
  get<ApplicationHistorySummaryDto[]>(
    `${BASE}/summaries${buildQuery({ applicantIds: [...applicantIds] })}`,
  );

export const decidePastApplication = (
  recordId: string,
  body: DecidePastApplication,
): Promise<ApplicationHistoryDto> =>
  post<ApplicationHistoryDto>(`${BASE}/${recordId}/decision`, body);
