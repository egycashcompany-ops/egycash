// The requests for quotation's calls (ADR-013; P3 plan §4.1), one typed function per endpoint
// `apps/api/src/modules/administration/procurement/rfqs/rfq.routes.ts` serves for the register,
// the record, a draft and its acts, and the printed request. No RFQ is deleted: it ends in a
// terminal status.
//
// Every write answers the record, with this reader's acts, so a screen that wrote it holds the
// RFQ's new version and what it may do next — except to a caller who may write and not read, the
// create's included: the API answers 204 with no body, which these calls hand back as
// `undefined`. The print is a POST that writes nothing, so it always answers its paper.
import {
  type AdministrationRfqDetailDto,
  type AdministrationRfqDto,
  type AdministrationRfqRequestPaperDto,
  type CancelAdministrationRfq,
  type CloseAdministrationRfqBidding,
  type CreateAdministrationRfq,
  type IssueAdministrationRfq,
  type Paginated,
  type PrintAdministrationRfq,
  type UpdateAdministrationRfq,
} from '@ecms/contracts';
import { buildQuery, get, getPage, patch, post } from '../../../shared/lib/api-client';
import { type AdministrationListParams } from './catalog-api';

/** One page of the register — page, page size, status and search only, newest first. */
export const listRfqs = (
  params: AdministrationListParams,
): Promise<Paginated<AdministrationRfqDto>> =>
  getPage<AdministrationRfqDto>(`/administration/rfqs${buildQuery(params)}`);

/** One RFQ's record, with the acts this reader sees on it. */
export const getRfq = (id: string): Promise<AdministrationRfqDetailDto> =>
  get<AdministrationRfqDetailDto>(`/administration/rfqs/${id}`);

/** A draft on the caller's own branch; `undefined` when they may create but not read (204). */
export const createRfq = (
  body: CreateAdministrationRfq,
): Promise<AdministrationRfqDetailDto | undefined> =>
  post<AdministrationRfqDetailDto | undefined>('/administration/rfqs', body);

/** A draft's edit; `undefined` on the create's 204, for the same caller. */
export const updateRfq = (
  id: string,
  body: UpdateAdministrationRfq,
): Promise<AdministrationRfqDetailDto | undefined> =>
  patch<AdministrationRfqDetailDto | undefined>(`/administration/rfqs/${id}`, body);

/** The issue, where the RFQ takes its number; `undefined` on the same 204. */
export const issueRfq = (
  id: string,
  body: IssueAdministrationRfq,
): Promise<AdministrationRfqDetailDto | undefined> =>
  post<AdministrationRfqDetailDto | undefined>(`/administration/rfqs/${id}/issue`, body);

/** The bidding's close, once the response time has come; `undefined` on the same 204. */
export const closeRfqBidding = (
  id: string,
  body: CloseAdministrationRfqBidding,
): Promise<AdministrationRfqDetailDto | undefined> =>
  post<AdministrationRfqDetailDto | undefined>(`/administration/rfqs/${id}/close-bidding`, body);

/** The cancel, from a draft, an issued or an evaluated RFQ; `undefined` on the same 204. */
export const cancelRfq = (
  id: string,
  body: CancelAdministrationRfq,
): Promise<AdministrationRfqDetailDto | undefined> =>
  post<AdministrationRfqDetailDto | undefined>(`/administration/rfqs/${id}/cancel`, body);

/**
 * One invited supplier's copy of the request, under the record's own read (P3 plan §8.2): its fields
 * only, and nothing is written.
 */
export const printRfq = (
  id: string,
  body: Extract<PrintAdministrationRfq, { kind: 'request' }>,
): Promise<AdministrationRfqRequestPaperDto> =>
  post<AdministrationRfqRequestPaperDto>(`/administration/rfqs/${id}/print`, body);
