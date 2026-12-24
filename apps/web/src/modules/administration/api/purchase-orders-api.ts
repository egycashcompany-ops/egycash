// The purchase orders' calls (ADR-013; P4 plan §4.1), one typed function per endpoint
// `apps/api/src/modules/administration/procurement/purchase-orders/purchase-order.routes.ts` serves
// for the register, the record, what a draft may still take of its award, and its cancel (P4.W1). The
// other acts' calls come with their screens. No order is deleted: each ends in a terminal status.
//
// A write answers the order it wrote, with this reader's acts, so a screen that wrote it holds its new
// version — except to a caller who may write and not read: the API answers 204 with no body, which
// these calls hand back as `undefined`.
import {
  type AdministrationPurchaseOrderAwardDto,
  type AdministrationPurchaseOrderAwardQuery,
  type AdministrationPurchaseOrderDetailDto,
  type AdministrationPurchaseOrderDto,
  type CancelAdministrationPurchaseOrder,
  type Paginated,
} from '@ecms/contracts';
import { buildQuery, get, getPage, post } from '../../../shared/lib/api-client';
import { type AdministrationListParams } from './catalog-api';

/** One page of the register, newest first: the server's one order. */
export const listPurchaseOrders = (
  params: AdministrationListParams,
): Promise<Paginated<AdministrationPurchaseOrderDto>> =>
  getPage<AdministrationPurchaseOrderDto>(`/administration/purchase-orders${buildQuery(params)}`);

/** One order's record, with the acts this reader sees on it. */
export const getPurchaseOrder = (id: string): Promise<AdministrationPurchaseOrderDetailDto> =>
  get<AdministrationPurchaseOrderDetailDto>(`/administration/purchase-orders/${id}`);

/** What may be ordered of an award now; for a draft, of its own quotation alone. */
export const getPurchaseOrderAward = (
  query: AdministrationPurchaseOrderAwardQuery,
): Promise<AdministrationPurchaseOrderAwardDto> =>
  get<AdministrationPurchaseOrderAwardDto>(
    `/administration/purchase-orders/award${buildQuery(query)}`,
  );

/** The cancel, from a draft on; `undefined` for a caller who may cancel and not read (204). */
export const cancelPurchaseOrder = (
  id: string,
  body: CancelAdministrationPurchaseOrder,
): Promise<AdministrationPurchaseOrderDetailDto | undefined> =>
  post<AdministrationPurchaseOrderDetailDto | undefined>(
    `/administration/purchase-orders/${id}/cancel`,
    body,
  );
