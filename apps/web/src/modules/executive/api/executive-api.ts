// Senior management — HTTP surface (docs/12-planning/executive-module-design.md §7).
//
// Everything the module shows comes from `/executive`. The figures are the owning modules' own,
// gathered on the server; a screen here never calls Fleet or HR itself.
import {
  type CreateExecutiveAppointment,
  type CreateExecutiveFollowUp,
  type DecideExecutiveDecision,
  type ExecutiveAppointmentDto,
  type ExecutiveDecisionDto,
  type ExecutiveDecisionNoteDto,
  type ExecutiveDiarySummaryDto,
  type ExecutiveFiguresDto,
  type ExecutiveFollowUpDto,
  type ExecutiveFollowUpView,
  type ExecutivePeriod,
  type ExecutiveShipmentTrendDto,
  type CompanyDepartment,
  type LocalizedString,
  type PageMeta,
  type Paginated,
  type UpdateExecutiveAppointment,
  type UpdateExecutiveFollowUp,
} from '@ecms/contracts';
import {
  buildQuery,
  del,
  get,
  getPage,
  getWithMeta,
  patch,
  post,
  type DataWithMeta,
} from '../../../shared/lib/api-client';

const BASE = '/executive';

export interface FiguresParams {
  period: ExecutivePeriod;
  department?: CompanyDepartment;
}

export const getFigures = ({ period, department }: FiguresParams): Promise<ExecutiveFiguresDto> =>
  get<ExecutiveFiguresDto>(`${BASE}/figures${buildQuery({ period, department })}`);

export const getShipmentTrend = (): Promise<ExecutiveShipmentTrendDto> =>
  get<ExecutiveShipmentTrendDto>(`${BASE}/figures/shipment-trend`);

/** `unavailable`: the kinds of request whose module could not be asked just now. */
export type DecisionsMeta = PageMeta & { unavailable: string[] };

export const listDecisions = (params: {
  page: number;
  pageSize: number;
}): Promise<DataWithMeta<ExecutiveDecisionDto[], DecisionsMeta>> =>
  getWithMeta<ExecutiveDecisionDto[], DecisionsMeta>(`${BASE}/decisions${buildQuery(params)}`);

/** Which request: its kind, as its own module registered it, and its id. */
export type DecisionRef = Pick<ExecutiveDecisionDto, 'requestType' | 'id'>;

const decisionPath = ({ requestType, id }: DecisionRef): string =>
  `${BASE}/decisions/${encodeURIComponent(requestType)}/${id}`;

export const decide = (ref: DecisionRef, body: DecideExecutiveDecision): Promise<void> =>
  post<void>(`${decisionPath(ref)}/decide`, body);

export const addDecisionNote = (
  ref: DecisionRef,
  note: string,
): Promise<ExecutiveDecisionNoteDto> =>
  post<ExecutiveDecisionNoteDto>(`${decisionPath(ref)}/notes`, { note });

export const listAppointments = (day: string): Promise<Paginated<ExecutiveAppointmentDto>> =>
  getPage<ExecutiveAppointmentDto>(`${BASE}/appointments${buildQuery({ day, pageSize: 100 })}`);

export const createAppointment = (
  body: CreateExecutiveAppointment,
): Promise<ExecutiveAppointmentDto> => post<ExecutiveAppointmentDto>(`${BASE}/appointments`, body);

export const updateAppointment = (
  id: string,
  body: UpdateExecutiveAppointment,
): Promise<ExecutiveAppointmentDto> =>
  patch<ExecutiveAppointmentDto>(`${BASE}/appointments/${id}`, body);

export const deleteAppointment = (id: string): Promise<void> =>
  del<void>(`${BASE}/appointments/${id}`);

export interface FollowUpsParams {
  page: number;
  pageSize: number;
  view?: ExecutiveFollowUpView;
  departmentIds?: string;
}

export const listFollowUps = (params: FollowUpsParams): Promise<Paginated<ExecutiveFollowUpDto>> =>
  getPage<ExecutiveFollowUpDto>(`${BASE}/follow-ups${buildQuery({ ...params })}`);

/** The company's departments, by their one name each (the department catalogue). */
export const listFollowUpDepartments = (): Promise<{ id: string; name: LocalizedString }[]> =>
  get<{ id: string; name: LocalizedString }[]>(`${BASE}/follow-ups/departments`);

export const createFollowUp = (body: CreateExecutiveFollowUp): Promise<ExecutiveFollowUpDto> =>
  post<ExecutiveFollowUpDto>(`${BASE}/follow-ups`, body);

export const updateFollowUp = (
  id: string,
  body: UpdateExecutiveFollowUp,
): Promise<ExecutiveFollowUpDto> => patch<ExecutiveFollowUpDto>(`${BASE}/follow-ups/${id}`, body);

export const deleteFollowUp = (id: string): Promise<void> => del<void>(`${BASE}/follow-ups/${id}`);

export const getDiarySummary = (): Promise<ExecutiveDiarySummaryDto> =>
  get<ExecutiveDiarySummaryDto>(`${BASE}/diary-summary`);
