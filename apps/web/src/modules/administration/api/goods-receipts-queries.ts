// TanStack Query hooks for the goods receipts (ADR-013; P5 plan §9.4, §10). Every write re-reads the
// `goodsReceipts` subtree, the register, each record and what is due alike; the `purchaseOrders` subtree,
// whose record says which receipts stand on it; and the `stock` and `purchaseRequests` subtrees, which a
// posting moves. A draft moves neither: they are here for the posting that comes on these same hooks
// (P5.W4). The branch signal of `administration.goodsReceipt` re-reads the first two for every other
// reader, and an order's signal the receipts too, for a draft says what is still to come of it.
//
// An act refused because the receipt moved on — a stale version (409 `STALE_DOCUMENT`), or a status that no
// longer allows it (422 `ADMINISTRATION_INVALID_TRANSITION`) — re-reads them too, so the record behind its
// dialog shows the receipt as it now is. And so does an act no answer came to, which may have landed.
//
// No signal says that a file's scan has answered, so the record asks again on the module's scan wait
// while one of its files is pending, as a request's does.
//
// WHOEVER HOLDS `.create` ALONE JOINS NO ROOM (P5 plan §10.1), so no signal reaches them: what is due at
// their stores is read again on the return to the tab. So is a record, whose draft says what is still to
// come.
import { useQuery } from '@tanstack/react-query';
import { ErrorCodes, type CancelAdministrationStockDocument } from '@ecms/contracts';
import {
  administrationKeys,
  goodsReceiptKey,
  goodsReceiptListKey,
  receivableKey,
} from './administration-keys';
import { useAdministrationAct } from './catalog-queries';
import { type AdministrationListParams } from './catalog-api';
import { scanDelay } from './rfqs-queries';
import * as api from './goods-receipts-api';

export const useGoodsReceipts = (params: AdministrationListParams) =>
  useQuery({
    queryKey: goodsReceiptListKey(params),
    queryFn: () => api.listGoodsReceipts(params),
    placeholderData: (prev) => prev,
  });

/** What is due within the reader's `.create` reach: the list's page, and the home's count. */
export const useReceivable = (params: AdministrationListParams, enabled = true) =>
  useQuery({
    queryKey: receivableKey(params),
    queryFn: () => api.listReceivable(params),
    placeholderData: (prev) => prev,
    enabled,
    refetchOnWindowFocus: true,
  });

/** One receipt's record; while a file of it is being scanned, it asks again on the scan's own wait. */
export const useGoodsReceipt = (id: string) =>
  useQuery({
    queryKey: goodsReceiptKey(id),
    queryFn: () => api.getGoodsReceipt(id),
    enabled: id !== '',
    retry: false,
    refetchInterval: (query) =>
      scanDelay(
        query,
        (query.state.data?.attachments ?? []).map(({ attachmentId, scanStatus }) => ({
          fileId: attachmentId,
          scanStatus,
        })),
        Date.now(),
      ),
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  });

/** What a receipt's write moves: the receipts, the stock, its order, and the requests it buys for. */
export const GOODS_RECEIPT_SUBTREES = [
  administrationKeys.goodsReceipts,
  administrationKeys.stock,
  administrationKeys.purchaseOrders,
  administrationKeys.purchaseRequests,
] as const;

/** The refusals of an act that mean the receipt moved on, so it is re-read. */
export const GOODS_RECEIPT_ACT_REREADS = [
  ErrorCodes.STALE_DOCUMENT,
  ErrorCodes.ADMINISTRATION_INVALID_TRANSITION,
] as const;

export const useCancelGoodsReceipt = () =>
  useAdministrationAct(
    ({ id, body }: { id: string; body: CancelAdministrationStockDocument }) =>
      api.cancelGoodsReceipt(id, body),
    GOODS_RECEIPT_SUBTREES,
    GOODS_RECEIPT_ACT_REREADS,
  );

export const useAddGoodsReceiptAttachment = () =>
  useAdministrationAct(
    (input: api.AddGoodsReceiptAttachmentInput) => api.addGoodsReceiptAttachment(input),
    GOODS_RECEIPT_SUBTREES,
    GOODS_RECEIPT_ACT_REREADS,
  );

export const useRemoveGoodsReceiptAttachment = () =>
  useAdministrationAct(
    (input: { id: string; attachmentId: string; version: number }) =>
      api.removeGoodsReceiptAttachment(input),
    GOODS_RECEIPT_SUBTREES,
    GOODS_RECEIPT_ACT_REREADS,
  );
