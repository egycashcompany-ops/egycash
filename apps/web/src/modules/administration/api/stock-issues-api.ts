// The stock issues' calls (ADR-013; P6 plan §4.1), one typed function per endpoint
// `apps/api/src/modules/administration/warehouses/stock-issues/stock-issue.routes.ts` serves and a screen asks
// for: the register, the record, the issues of a request, and a draft's cancel (P6.W3a); what is left to
// issue of a request, a draft's create and its edit (P6.W3b); what may still come back of a posted one
// (P6.W4b); and a draft's posting (P6.W5a). No issue is deleted: each ends in a terminal status.
//
// A write answers the issue it wrote, with this reader's acts, so a screen that wrote it holds its new version
// — except to a caller who may write and not read: the API answers 204 with no body, which these calls hand
// back as `undefined`.
import {
  type AdministrationIssuableLinesDto,
  type AdministrationIssueReturnableLinesDto,
  type AdministrationRequestStockIssueDto,
  type AdministrationStockIssueDetailDto,
  type AdministrationStockIssueDto,
  type CancelAdministrationStockDocument,
  type CreateAdministrationStockIssue,
  type Paginated,
  type PostAdministrationStockDocument,
  type UpdateAdministrationStockIssue,
} from '@ecms/contracts';
import { buildQuery, get, getPage, patch, post } from '../../../shared/lib/api-client';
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

/**
 * What an issue of one request starts from: whom its recipient's box names first, what is left of each line and
 * what the store holds of its item, and the request's other drafts. For whoever writes issues at its store.
 */
export const getIssuableLines = (
  materialRequestId: string,
): Promise<AdministrationIssuableLinesDto> =>
  get<AdministrationIssuableLinesDto>(
    `/administration/stock-issues/issuable-lines${buildQuery({ materialRequestId })}`,
  );

/**
 * What a return of one posted issue starts from: who received the goods, and what may still come back of each
 * line. For whoever reads issues or writes returns at its store.
 */
export const getIssueReturnableLines = (
  stockIssueId: string,
): Promise<AdministrationIssueReturnableLinesDto> =>
  get<AdministrationIssueReturnableLinesDto>(
    `/administration/stock-issues/returnable-lines${buildQuery({ stockIssueId })}`,
  );

/** A new draft, on one request. No body when its writer may not read it: a 204. */
export const createStockIssue = (
  body: CreateAdministrationStockIssue,
): Promise<AdministrationStockIssueDetailDto | undefined> =>
  post<AdministrationStockIssueDetailDto | undefined>('/administration/stock-issues', body);

/** An edit of a draft: only what changed, on the version it was read at. No body for a 204. */
export const updateStockIssue = (
  id: string,
  body: UpdateAdministrationStockIssue,
): Promise<AdministrationStockIssueDetailDto | undefined> =>
  patch<AdministrationStockIssueDetailDto | undefined>(`/administration/stock-issues/${id}`, body);

/** The posting of a draft, which takes its lines off the stock and is never taken back. No body for a 204. */
export const postStockIssue = (
  id: string,
  body: PostAdministrationStockDocument,
): Promise<AdministrationStockIssueDetailDto | undefined> =>
  post<AdministrationStockIssueDetailDto | undefined>(
    `/administration/stock-issues/${id}/post`,
    body,
  );

/** The cancel of a draft, final. No body for a 204. */
export const cancelStockIssue = (
  id: string,
  body: CancelAdministrationStockDocument,
): Promise<AdministrationStockIssueDetailDto | undefined> =>
  post<AdministrationStockIssueDetailDto | undefined>(
    `/administration/stock-issues/${id}/cancel`,
    body,
  );
