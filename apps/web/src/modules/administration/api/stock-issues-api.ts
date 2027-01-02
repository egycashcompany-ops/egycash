// The stock issues' calls (ADR-013; P6 plan §4.1), one typed function per endpoint
// `apps/api/src/modules/administration/warehouses/stock-issues/stock-issue.routes.ts` serves and a screen asks
// for: the register, the record, the issues of a request, and a draft's cancel (P6.W3a). No issue is deleted:
// each ends in a terminal status.
//
// A write answers the issue it wrote, with this reader's acts, so a screen that wrote it holds its new version
// — except to a caller who may write and not read: the API answers 204 with no body, which these calls hand
// back as `undefined`.
import {
  type AdministrationRequestStockIssueDto,
  type AdministrationStockIssueDetailDto,
  type AdministrationStockIssueDto,
  type CancelAdministrationStockDocument,
  type Paginated,
} from '@ecms/contracts';
import { buildQuery, get, getPage, post } from '../../../shared/lib/api-client';
import { type AdministrationListParams } from './catalog-api';

/** One page of the register, newest first: the server's one order. */
export const listStockIssues = (
  params: AdministrationListParams,
): Promise<Paginated<AdministrationStockIssueDto>> =>
  getPage<AdministrationStockIssueDto>(`/administration/stock-issues${buildQuery(params)}`);

/** One issue's record, with the acts this reader sees on it. */
export const getStockIssue = (id: string): Promise<AdministrationStockIssueDetailDto> =>
  get<AdministrationStockIssueDetailDto>(`/administration/stock-issues/${id}`);

/**
 * A request's draft and posted issues, for whoever reads or approves requests. The id is the REQUEST's. One
 * that the reader may not open is among them, without its id.
 */
export const listRequestStockIssues = (id: string): Promise<AdministrationRequestStockIssueDto[]> =>
  get<AdministrationRequestStockIssueDto[]>(`/administration/stock-issues/of-request/${id}`);

/** The cancel of a draft, final. No body for a 204. */
export const cancelStockIssue = (
  id: string,
  body: CancelAdministrationStockDocument,
): Promise<AdministrationStockIssueDetailDto | undefined> =>
  post<AdministrationStockIssueDetailDto | undefined>(
    `/administration/stock-issues/${id}/cancel`,
    body,
  );
