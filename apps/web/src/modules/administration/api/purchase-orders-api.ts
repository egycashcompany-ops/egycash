// The purchase orders' calls (ADR-013; P4 plan §4.1), one typed function per endpoint
// `apps/api/src/modules/administration/procurement/purchase-orders/purchase-order.routes.ts` serves
// for the register, the record, what may still be ordered of an award and the cancel (P4.W1), for
// writing a draft, editing it and submitting it (P4.W2), for what awaits a decision, the decision, the
// return and the cancel of a part (P4.W3), for the paper, the issue to the supplier, the copy they
// sign and the register's file (P4.W4), and for the short-close, which ends an order that goods came on
// (P5.W5b). No order is deleted: each ends in a terminal status, and the one DELETE here takes off the
// signed copy's link.
//
// A write answers the order it wrote, with this reader's acts, so a screen that wrote it holds its new
// version — except to a caller who may write and not read: the API answers 204 with no body, which
// these calls hand back as `undefined`. The print counts itself on the order and still answers its
// paper, to whoever may print, a reader of the order or not.
import {
  cairoYmd,
  type AdministrationPurchaseOrderAwardDto,
  type AdministrationPurchaseOrderAwaitingDecisionDto,
  type AdministrationPurchaseOrderAwardQuery,
  type AdministrationPurchaseOrderDetailDto,
  type AdministrationPurchaseOrderDto,
  type AdministrationPurchaseOrderPaperDto,
  type CancelAdministrationPurchaseOrder,
  type CancelAdministrationPurchaseOrderRemainder,
  type CloseAdministrationPurchaseOrder,
  type CreateAdministrationPurchaseOrder,
  type DecideAdministrationPurchaseOrder,
  type IssueAdministrationPurchaseOrder,
  type Paginated,
  type ReturnAdministrationPurchaseOrder,
  type SubmitAdministrationPurchaseOrder,
  type UpdateAdministrationPurchaseOrder,
} from '@ecms/contracts';
import {
  buildQuery,
  del,
  downloadExport,
  fetchBlob,
  get,
  getPage,
  patch,
  post,
  upload,
} from '../../../shared/lib/api-client';
import { type AdministrationListParams } from './catalog-api';

/** One page of the register, newest first: the server's one order. */
export const listPurchaseOrders = (
  params: AdministrationListParams,
): Promise<Paginated<AdministrationPurchaseOrderDto>> =>
  getPage<AdministrationPurchaseOrderDto>(`/administration/purchase-orders${buildQuery(params)}`);

/**
 * Every order the register's filters find, written to a file by the server and named by the Cairo day
 * as it names it. The filters go without the list's page, which this query refuses.
 */
export const exportPurchaseOrders = (filters: AdministrationListParams): Promise<void> =>
  downloadExport(
    `/administration/purchase-orders/export${buildQuery(filters)}`,
    `purchase-orders-${cairoYmd(new Date())}.csv`,
  );

/**
 * What awaits a decision within the reader's `.approve` reach, oldest submission first: `page` and
 * `pageSize` only, as the list takes nothing else.
 */
export const listPurchaseOrdersAwaitingDecision = (
  params: AdministrationListParams,
): Promise<Paginated<AdministrationPurchaseOrderAwaitingDecisionDto>> =>
  getPage<AdministrationPurchaseOrderAwaitingDecisionDto>(
    `/administration/purchase-orders/awaiting-decision${buildQuery(params)}`,
  );

/** One order's record, with the acts this reader sees on it. */
export const getPurchaseOrder = (id: string): Promise<AdministrationPurchaseOrderDetailDto> =>
  get<AdministrationPurchaseOrderDetailDto>(`/administration/purchase-orders/${id}`);

/** What may be ordered of an award now, a supplier at a time; for a draft, of its own quotation alone. */
export const getPurchaseOrderAward = (
  query: AdministrationPurchaseOrderAwardQuery,
): Promise<AdministrationPurchaseOrderAwardDto> =>
  get<AdministrationPurchaseOrderAwardDto>(
    `/administration/purchase-orders/award${buildQuery(query)}`,
  );

/** A new draft, written from an award; `undefined` for a caller who may write and not read (204). */
export const createPurchaseOrder = (
  body: CreateAdministrationPurchaseOrder,
): Promise<AdministrationPurchaseOrderDetailDto | undefined> =>
  post<AdministrationPurchaseOrderDetailDto | undefined>('/administration/purchase-orders', body);

/** A draft's edit: what changed since it was read, and the version it was read at. */
export const updatePurchaseOrder = (
  id: string,
  body: UpdateAdministrationPurchaseOrder,
): Promise<AdministrationPurchaseOrderDetailDto | undefined> =>
  patch<AdministrationPurchaseOrderDetailDto | undefined>(
    `/administration/purchase-orders/${id}`,
    body,
  );

/** A draft sent to its approval chain, which takes its quantities of the requests behind it. */
export const submitPurchaseOrder = (
  id: string,
  body: SubmitAdministrationPurchaseOrder,
): Promise<AdministrationPurchaseOrderDetailDto | undefined> =>
  post<AdministrationPurchaseOrderDetailDto | undefined>(
    `/administration/purchase-orders/${id}/submit`,
    body,
  );

/** A decision on a step; `undefined` for a caller who may decide and not read the order (204). */
export const decidePurchaseOrder = (
  id: string,
  body: DecideAdministrationPurchaseOrder,
): Promise<AdministrationPurchaseOrderDetailDto | undefined> =>
  post<AdministrationPurchaseOrderDetailDto | undefined>(
    `/administration/purchase-orders/${id}/decide`,
    body,
  );

/** A return for amendment: a draft again under its number; `undefined` as the decision's. */
export const returnPurchaseOrder = (
  id: string,
  body: ReturnAdministrationPurchaseOrder,
): Promise<AdministrationPurchaseOrderDetailDto | undefined> =>
  post<AdministrationPurchaseOrderDetailDto | undefined>(
    `/administration/purchase-orders/${id}/return`,
    body,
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

/** The short-close, which cancels all that is still to come; `undefined` as the cancel's. */
export const closePurchaseOrder = (
  id: string,
  body: CloseAdministrationPurchaseOrder,
): Promise<AdministrationPurchaseOrderDetailDto | undefined> =>
  post<AdministrationPurchaseOrderDetailDto | undefined>(
    `/administration/purchase-orders/${id}/close`,
    body,
  );

/** The cancel of a part of what is still to come: the order stays, and so do its approved totals. */
export const cancelPurchaseOrderRemainder = (
  id: string,
  body: CancelAdministrationPurchaseOrderRemainder,
): Promise<AdministrationPurchaseOrderDetailDto | undefined> =>
  post<AdministrationPurchaseOrderDetailDto | undefined>(
    `/administration/purchase-orders/${id}/cancel-remainder`,
    body,
  );

// ── The paper, the issue and the signed copy (P4.W4; P4 plan §8) ────────────

/**
 * The order's paper. One route answers a preview and a print of record, which the order's status
 * decides and the server counts: the paper says which it is by its `printNumber`. Nothing is sent, for
 * an order has one paper and its version does not move.
 */
export const printPurchaseOrder = (id: string): Promise<AdministrationPurchaseOrderPaperDto> =>
  post<AdministrationPurchaseOrderPaperDto>(`/administration/purchase-orders/${id}/print`, {});

/** The issue to the supplier; `undefined` for a caller who may issue and not read the order (204). */
export const issuePurchaseOrder = (
  id: string,
  body: IssueAdministrationPurchaseOrder,
): Promise<AdministrationPurchaseOrderDetailDto | undefined> =>
  post<AdministrationPurchaseOrderDetailDto | undefined>(
    `/administration/purchase-orders/${id}/issue`,
    body,
  );

/** The bytes of the copy the supplier signed, under the record's own read. */
export const fetchPurchaseOrderSignedCopy = (id: string): Promise<Blob> =>
  fetchBlob(`/administration/purchase-orders/${id}/signed-copy`);

/** The signed copy filed, or put in the place of the one there; `undefined` on the 204. */
export const filePurchaseOrderSignedCopy = ({
  id,
  file,
  version,
}: {
  id: string;
  file: File;
  version: number;
}): Promise<AdministrationPurchaseOrderDetailDto | undefined> => {
  const form = new FormData();
  form.append('file', file);
  form.append('version', String(version));
  return upload<AdministrationPurchaseOrderDetailDto | undefined>(
    `/administration/purchase-orders/${id}/signed-copy`,
    form,
  );
};

/** The signed copy's link taken off — `?version=`, since a DELETE carries no body. */
export const removePurchaseOrderSignedCopy = ({
  id,
  version,
}: {
  id: string;
  version: number;
}): Promise<AdministrationPurchaseOrderDetailDto | undefined> =>
  del<AdministrationPurchaseOrderDetailDto | undefined>(
    `/administration/purchase-orders/${id}/signed-copy${buildQuery({ version })}`,
  );
