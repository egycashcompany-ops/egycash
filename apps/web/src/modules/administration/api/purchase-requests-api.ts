// The purchase requests' calls (ADR-013; P2 plan §4.1), one typed function per endpoint
// `apps/api/src/modules/administration/procurement/purchase-requests/purchase-request.routes.ts`
// serves for the register, the record and its acts. No request is deleted: it ends in a terminal
// status (P2 plan §4.1). The awaiting-decision list, the request's files and the summary (served
// since P2.7, the register's figures) are P2.W2's.
//
// Every single-request answer is the record, with this reader's acts, so a screen that wrote it
// holds the request's new version and what it may do next. The one exception is a decision or a
// return by a caller who may act but not read the request: the API answers 204 with no body
// (design §22, P2.4 built), which these calls hand back as `undefined`.
import {
  type AdministrationPurchaseRequestDetailDto,
  type AdministrationPurchaseRequestDto,
  type CancelAdministrationPurchaseRequest,
  type CreateAdministrationPurchaseRequest,
  type DecideAdministrationPurchaseRequest,
  type Paginated,
  type ReturnAdministrationPurchaseRequest,
  type SubmitAdministrationPurchaseRequest,
  type UpdateAdministrationPurchaseRequest,
} from '@ecms/contracts';
import { buildQuery, get, getPage, patch, post } from '../../../shared/lib/api-client';
import { type AdministrationListParams } from './catalog-api';

export const listPurchaseRequests = (
  params: AdministrationListParams,
): Promise<Paginated<AdministrationPurchaseRequestDto>> =>
  getPage<AdministrationPurchaseRequestDto>(
    `/administration/purchase-requests${buildQuery(params)}`,
  );

/** One request's record — under `.view` or `.approve`, each with its own scope. */
export const getPurchaseRequest = (id: string): Promise<AdministrationPurchaseRequestDetailDto> =>
  get<AdministrationPurchaseRequestDetailDto>(`/administration/purchase-requests/${id}`);

export const createPurchaseRequest = (
  body: CreateAdministrationPurchaseRequest,
): Promise<AdministrationPurchaseRequestDetailDto> =>
  post<AdministrationPurchaseRequestDetailDto>('/administration/purchase-requests', body);

export const updatePurchaseRequest = (
  id: string,
  body: UpdateAdministrationPurchaseRequest,
): Promise<AdministrationPurchaseRequestDetailDto> =>
  patch<AdministrationPurchaseRequestDetailDto>(`/administration/purchase-requests/${id}`, body);

export const submitPurchaseRequest = (
  id: string,
  body: SubmitAdministrationPurchaseRequest,
): Promise<AdministrationPurchaseRequestDetailDto> =>
  post<AdministrationPurchaseRequestDetailDto>(
    `/administration/purchase-requests/${id}/submit`,
    body,
  );

/** A decision on a rung; `undefined` when the caller may decide but not read the request (204). */
export const decidePurchaseRequest = (
  id: string,
  body: DecideAdministrationPurchaseRequest,
): Promise<AdministrationPurchaseRequestDetailDto | undefined> =>
  post<AdministrationPurchaseRequestDetailDto | undefined>(
    `/administration/purchase-requests/${id}/decide`,
    body,
  );

/** A return for amendment; `undefined` on the decision's 204, for the same caller. */
export const returnPurchaseRequest = (
  id: string,
  body: ReturnAdministrationPurchaseRequest,
): Promise<AdministrationPurchaseRequestDetailDto | undefined> =>
  post<AdministrationPurchaseRequestDetailDto | undefined>(
    `/administration/purchase-requests/${id}/return`,
    body,
  );

/** A cancel, or the requester's own withdrawal: one route, the server picks the act (§7.4). */
export const cancelPurchaseRequest = (
  id: string,
  body: CancelAdministrationPurchaseRequest,
): Promise<AdministrationPurchaseRequestDetailDto> =>
  post<AdministrationPurchaseRequestDetailDto>(
    `/administration/purchase-requests/${id}/cancel`,
    body,
  );
