// TanStack Query hooks for the purchase orders (ADR-013; P4 plan §9.4, §10). Every write re-reads the
// `purchaseOrders` subtree, the register and each record alike; the `purchaseRequests` subtree, whose
// lines say how much of them is ordered and whose queue says on which order; and the `rfqs` subtree,
// whose record lists its award's orders. The branch signal of `administration.purchaseOrder` re-reads
// the same three for every other reader.
//
// An act refused because the order moved on — a stale version (409 `STALE_DOCUMENT`), or a status that
// no longer allows it (422 `ADMINISTRATION_INVALID_TRANSITION`) — re-reads them too, so the record
// behind its dialog shows the order as it now is.
import { useQuery } from '@tanstack/react-query';
import { ErrorCodes, type CancelAdministrationPurchaseOrder } from '@ecms/contracts';
import {
  administrationKeys,
  purchaseOrderAwardKey,
  purchaseOrderKey,
  purchaseOrderListKey,
} from './administration-keys';
import { draftMoved } from '../lib/refusals';
import { useAdministrationWrite } from './catalog-queries';
import { type AdministrationListParams } from './catalog-api';
import * as api from './purchase-orders-api';

export const usePurchaseOrders = (params: AdministrationListParams) =>
  useQuery({
    queryKey: purchaseOrderListKey(params),
    queryFn: () => api.listPurchaseOrders(params),
    placeholderData: (prev) => prev,
  });

export const usePurchaseOrder = (id: string) =>
  useQuery({
    queryKey: purchaseOrderKey(id),
    queryFn: () => api.getPurchaseOrder(id),
    enabled: id !== '',
    retry: false,
  });

/**
 * What a draft may still take of its award. The API finds the draft for whoever may edit it: it refuses
 * an account with neither the create nor the edit, answers a 404 where the edit does not reach the
 * draft, and a 422 for an order that is no longer one. So the record asks only of a draft it lists the
 * edit on. It is asked again with the order after every write and signal, so the reader who cancels a
 * draft is refused here in the same moment: the page reads the order instead, and nothing is toasted.
 */
export const usePurchaseOrderAward = (rfqId: string, purchaseOrderId: string, enabled: boolean) =>
  useQuery({
    queryKey: purchaseOrderAwardKey(rfqId, purchaseOrderId),
    queryFn: () => api.getPurchaseOrderAward({ rfqId, purchaseOrderId }),
    enabled,
    retry: false,
    meta: { pageShows: draftMoved },
  });

/** What an order's write moves: the orders, the requests it buys for, and its RFQ's record. */
export const PURCHASE_ORDER_SUBTREES = [
  administrationKeys.purchaseOrders,
  administrationKeys.purchaseRequests,
  administrationKeys.rfqs,
] as const;

/** The refusals of an act that mean the order moved on, so it is re-read. */
export const PURCHASE_ORDER_ACT_REREADS = [
  ErrorCodes.STALE_DOCUMENT,
  ErrorCodes.ADMINISTRATION_INVALID_TRANSITION,
] as const;

export const useCancelPurchaseOrder = () =>
  useAdministrationWrite(
    ({ id, body }: { id: string; body: CancelAdministrationPurchaseOrder }) =>
      api.cancelPurchaseOrder(id, body),
    PURCHASE_ORDER_SUBTREES,
    PURCHASE_ORDER_ACT_REREADS,
  );
