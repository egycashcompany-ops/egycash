// TanStack Query hooks for the goods receipts (ADR-013; P5 plan §9.4, §10). Every write re-reads the
// `goodsReceipts` subtree, the register, each record and what is due alike; the `purchaseOrders` subtree,
// whose record says which receipts stand on it; the `supplierReturns` subtree, whose drafts say what is left
// to return of a receipt; and the `stock` and `purchaseRequests` subtrees, which a posting moves. The branch
// signal of `administration.goodsReceipt` re-reads the first three for every other reader, and an order's
// signal the receipts too, for a draft says what is still to come of it.
//
// An act refused because the receipt moved on — a stale version (409 `STALE_DOCUMENT`), or a status that no
// longer allows it (422 `ADMINISTRATION_INVALID_TRANSITION`) — re-reads them too, so the record behind its
// dialog shows the receipt as it now is. A save refused for its order, its store or an item retired since
// re-reads them for another cause: what is still to come, which its form judged by, is not what the server
// just judged by. So does a posting refused for its order, for whoever approved it, for one of its items or
// for its store: none of them raises the version. And so does an act no answer came to, which may have
// landed. A row of the stock not ready is asked for again as it stands, and re-reads nothing. A print goes by
// no version, and what refuses it says that the button offered was out of date. The signed copy's two add
// 404 `NOT_FOUND`, for another reader may have taken it off already.
//
// No signal says that a file's scan has answered, so the record asks again on the module's scan wait
// while one of its files or its signed copy is pending, as a request's does.
//
// WHOEVER HOLDS `.create` ALONE JOINS NO ROOM (P5 plan §10.1), so no signal reaches them: what is due at
// their stores is read again on the return to the tab. So is a record, whose draft says what is still to
// come. So are an order's receipts, on the order's own page: whoever holds the order's `.approve` and not
// its `.view` opens that page and joins no room either. And so is what is left to return of a receipt, for
// whoever holds the returns' `.create` alone.
import {
  isCancelledError,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import {
  ErrorCodes,
  type AdministrationGoodsReceiptDetailDto,
  type CancelAdministrationStockDocument,
  type CreateAdministrationGoodsReceipt,
  type PostAdministrationStockDocument,
  type UpdateAdministrationGoodsReceipt,
} from '@ecms/contracts';
import {
  administrationKeys,
  goodsReceiptKey,
  goodsReceiptListKey,
  orderGoodsReceiptsKey,
  receivableKey,
  returnableLinesKey,
} from './administration-keys';
import { useAdministrationAct } from './catalog-queries';
import { type AdministrationListParams } from './catalog-api';
import { documentScanDelay } from './rfqs-queries';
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

/** An order's receipts, once the order was sent. No page is kept: another order's must never show here. */
export const useOrderGoodsReceipts = (id: string, enabled: boolean) =>
  useQuery({
    queryKey: orderGoodsReceiptsKey(id),
    queryFn: () => api.listOrderGoodsReceipts(id),
    enabled,
    retry: false,
    refetchOnWindowFocus: true,
  });

/**
 * What is left to return of a posted receipt, and what a return would do to its order. No page is kept:
 * another receipt's lines must never show here.
 */
export const useReturnableLines = (goodsReceiptId: string, enabled: boolean) =>
  useQuery({
    queryKey: returnableLinesKey(goodsReceiptId),
    queryFn: () => api.getReturnableLines(goodsReceiptId),
    enabled,
    retry: false,
    refetchOnWindowFocus: true,
  });

/** One receipt's record; while a file or its signed copy is scanned, it asks again on the scan's own wait. */
export const useGoodsReceipt = (id: string) =>
  useQuery({
    queryKey: goodsReceiptKey(id),
    queryFn: () => api.getGoodsReceipt(id),
    enabled: id !== '',
    retry: false,
    refetchInterval: (query) => documentScanDelay(query, Date.now()),
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  });

/**
 * The receipt as it now is — what the editor rebases on after a stale save. A read dropped with none in its
 * place is asked again, as an order's (`rereadPurchaseOrder`); only a read that failed rejects.
 */
export const rereadGoodsReceipt = (
  qc: QueryClient,
  id: string,
): Promise<AdministrationGoodsReceiptDetailDto> =>
  qc
    .fetchQuery({
      queryKey: goodsReceiptKey(id),
      queryFn: () => api.getGoodsReceipt(id),
      staleTime: 0,
    })
    .catch((error: unknown) =>
      isCancelledError(error) ? rereadGoodsReceipt(qc, id) : Promise.reject(error),
    );

export const useRereadGoodsReceipt = (): ((
  id: string,
) => Promise<AdministrationGoodsReceiptDetailDto>) => {
  const qc = useQueryClient();
  return (id) => rereadGoodsReceipt(qc, id);
};

/** What a receipt's write moves: the receipts, the stock, its order, the requests it buys for, its returns. */
export const GOODS_RECEIPT_SUBTREES = [
  administrationKeys.goodsReceipts,
  administrationKeys.stock,
  administrationKeys.purchaseOrders,
  administrationKeys.purchaseRequests,
  administrationKeys.supplierReturns,
] as const;

/** The refusals of an act that mean the receipt moved on, so it is re-read. */
export const GOODS_RECEIPT_ACT_REREADS = [
  ErrorCodes.STALE_DOCUMENT,
  ErrorCodes.ADMINISTRATION_INVALID_TRANSITION,
] as const;

/** What can refuse a save: a draft that moved on, its order or its store, or an item retired since. */
export const GOODS_RECEIPT_SAVE_REREADS = [
  ...GOODS_RECEIPT_ACT_REREADS,
  ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
  ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE,
] as const;

/** What can refuse a posting: its order, whoever approved it, its items as the stock takes them, its store. */
export const GOODS_RECEIPT_POST_REREADS = [
  ...GOODS_RECEIPT_ACT_REREADS,
  ErrorCodes.ADMINISTRATION_SEPARATION_OF_DUTIES,
  ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
  ErrorCodes.ADMINISTRATION_ITEM_INACTIVE,
  ErrorCodes.ADMINISTRATION_ITEM_UNIT_CHANGED,
  ErrorCodes.ADMINISTRATION_WAREHOUSE_INACTIVE,
] as const;

/** The print's, which goes by no version: each says that what the record offers is out of date. */
export const GOODS_RECEIPT_PRINT_REREADS = [
  ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
  ErrorCodes.FORBIDDEN,
  ErrorCodes.NOT_FOUND,
] as const;

/** The signed copy's: another reader may have taken it off already. */
export const GOODS_RECEIPT_SIGNED_COPY_REREADS = [
  ...GOODS_RECEIPT_ACT_REREADS,
  ErrorCodes.NOT_FOUND,
] as const;

// Not `useStockDocumentSave`, which forgets what the item box found: a receipt's lines are its order's.
export const useCreateGoodsReceipt = () =>
  useAdministrationAct(
    (body: CreateAdministrationGoodsReceipt) => api.createGoodsReceipt(body),
    GOODS_RECEIPT_SUBTREES,
    GOODS_RECEIPT_SAVE_REREADS,
  );

export const useUpdateGoodsReceipt = () =>
  useAdministrationAct(
    ({ id, body }: { id: string; body: UpdateAdministrationGoodsReceipt }) =>
      api.updateGoodsReceipt(id, body),
    GOODS_RECEIPT_SUBTREES,
    GOODS_RECEIPT_SAVE_REREADS,
  );

export const usePostGoodsReceipt = () =>
  useAdministrationAct(
    ({ id, body }: { id: string; body: PostAdministrationStockDocument }) =>
      api.postGoodsReceipt(id, body),
    GOODS_RECEIPT_SUBTREES,
    GOODS_RECEIPT_POST_REREADS,
  );

export const useCancelGoodsReceipt = () =>
  useAdministrationAct(
    ({ id, body }: { id: string; body: CancelAdministrationStockDocument }) =>
      api.cancelGoodsReceipt(id, body),
    GOODS_RECEIPT_SUBTREES,
    GOODS_RECEIPT_ACT_REREADS,
  );

/** A print of record is counted on the record, though its paper never came; a preview reads it again too. */
export const usePrintGoodsReceipt = () =>
  useAdministrationAct(
    (id: string) => api.printGoodsReceipt(id),
    GOODS_RECEIPT_SUBTREES,
    GOODS_RECEIPT_PRINT_REREADS,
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

export const useFileGoodsReceiptSignedCopy = () =>
  useAdministrationAct(
    (input: { id: string; file: File; version: number }) => api.fileGoodsReceiptSignedCopy(input),
    GOODS_RECEIPT_SUBTREES,
    GOODS_RECEIPT_SIGNED_COPY_REREADS,
  );

export const useRemoveGoodsReceiptSignedCopy = () =>
  useAdministrationAct(
    (input: { id: string; version: number }) => api.removeGoodsReceiptSignedCopy(input),
    GOODS_RECEIPT_SUBTREES,
    GOODS_RECEIPT_SIGNED_COPY_REREADS,
  );
