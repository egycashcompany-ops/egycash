// TanStack Query hooks for the supplier returns (ADR-013; P5 plan §9.4, §10). Every write re-reads the
// `supplierReturns` subtree, the register and each record alike; the `goodsReceipts` subtree, whose record
// names what went back of it, with what is left to return; the `stock` subtree, which a posting moves; and
// the `purchaseOrders` and `purchaseRequests` subtrees, for a posting may give the quantity back to either.
// The branch signal of `administration.supplierReturn` re-reads the returns, the receipts and the orders for
// every other reader, and a receipt's signal the returns too, for a draft says what is left of its receipt.
//
// An act refused because the return moved on — a stale version (409 `STALE_DOCUMENT`), or a status that no
// longer allows it (422 `ADMINISTRATION_INVALID_TRANSITION`) — re-reads them too, so the record behind its
// dialog shows the return as it now is. So does a save or a posting refused for what is left of its receipt,
// and a posting refused for what the store holds, for an item's unit or for its store: none of them raises
// the version. And so does an act no answer came to, which may have landed. A row of the stock not ready is
// asked for again as it stands, and re-reads nothing. The signed copy's two add 404 `NOT_FOUND`, for another
// reader may have taken it off already.
//
// No signal says that a file's scan has answered, so the record asks again on the module's scan wait
// while one of its files or its signed copy is pending, as a request's does.
//
// WHOEVER HOLDS `.create` ALONE JOINS NO ROOM (P5 plan §10.1), so no signal reaches them: a record is read
// again on the return to the tab.
import {
  isCancelledError,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import {
  ErrorCodes,
  type AdministrationSupplierReturnDetailDto,
  type CancelAdministrationStockDocument,
  type CreateAdministrationSupplierReturn,
  type PostAdministrationStockDocument,
  type UpdateAdministrationSupplierReturn,
} from '@ecms/contracts';
import {
  administrationKeys,
  supplierReturnKey,
  supplierReturnListKey,
} from './administration-keys';
import { useAdministrationAct } from './catalog-queries';
import { type AdministrationListParams } from './catalog-api';
import { documentScanDelay } from './rfqs-queries';
import * as api from './supplier-returns-api';

export const useSupplierReturns = (params: AdministrationListParams) =>
  useQuery({
    queryKey: supplierReturnListKey(params),
    queryFn: () => api.listSupplierReturns(params),
    placeholderData: (prev) => prev,
  });

/** One return's record; while a file or its signed copy is scanned, it asks again on the scan's own wait. */
export const useSupplierReturn = (id: string) =>
  useQuery({
    queryKey: supplierReturnKey(id),
    queryFn: () => api.getSupplierReturn(id),
    enabled: id !== '',
    retry: false,
    refetchInterval: (query) => documentScanDelay(query, Date.now()),
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  });

/**
 * The return as it now is — what the editor rebases on after a stale save. A read dropped with none in its
 * place is asked again, as a receipt's (`rereadGoodsReceipt`); only a read that failed rejects.
 */
export const rereadSupplierReturn = (
  qc: QueryClient,
  id: string,
): Promise<AdministrationSupplierReturnDetailDto> =>
  qc
    .fetchQuery({
      queryKey: supplierReturnKey(id),
      queryFn: () => api.getSupplierReturn(id),
      staleTime: 0,
    })
    .catch((error: unknown) =>
      isCancelledError(error) ? rereadSupplierReturn(qc, id) : Promise.reject(error),
    );

export const useRereadSupplierReturn = (): ((
  id: string,
) => Promise<AdministrationSupplierReturnDetailDto>) => {
  const qc = useQueryClient();
  return (id) => rereadSupplierReturn(qc, id);
};

/** What a return's write moves: the returns, their receipts, the stock, their order, and its requests. */
export const SUPPLIER_RETURN_SUBTREES = [
  administrationKeys.supplierReturns,
  administrationKeys.goodsReceipts,
  administrationKeys.stock,
  administrationKeys.purchaseOrders,
  administrationKeys.purchaseRequests,
] as const;

/** The refusals of an act that mean the return moved on, so it is re-read. */
export const SUPPLIER_RETURN_ACT_REREADS = [
  ErrorCodes.STALE_DOCUMENT,
  ErrorCodes.ADMINISTRATION_INVALID_TRANSITION,
] as const;

/** What can refuse a save: a draft that moved on, or its receipt, of which others may have returned since. */
export const SUPPLIER_RETURN_SAVE_REREADS = [
  ...SUPPLIER_RETURN_ACT_REREADS,
  ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
] as const;

/** The same, and what can refuse a posting: its receipt, what the store holds, an item's unit, its store. */
export const SUPPLIER_RETURN_POST_REREADS = [
  ...SUPPLIER_RETURN_ACT_REREADS,
  ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
  ErrorCodes.ADMINISTRATION_INSUFFICIENT_STOCK,
  ErrorCodes.ADMINISTRATION_ITEM_UNIT_CHANGED,
  ErrorCodes.ADMINISTRATION_WAREHOUSE_INACTIVE,
] as const;

/** The signed copy's: another reader may have taken it off already. */
export const SUPPLIER_RETURN_SIGNED_COPY_REREADS = [
  ...SUPPLIER_RETURN_ACT_REREADS,
  ErrorCodes.NOT_FOUND,
] as const;

// Not `useStockDocumentSave`, which forgets what the item box found: a return's lines are its receipt's.
export const useCreateSupplierReturn = () =>
  useAdministrationAct(
    (body: CreateAdministrationSupplierReturn) => api.createSupplierReturn(body),
    SUPPLIER_RETURN_SUBTREES,
    SUPPLIER_RETURN_SAVE_REREADS,
  );

export const useUpdateSupplierReturn = () =>
  useAdministrationAct(
    ({ id, body }: { id: string; body: UpdateAdministrationSupplierReturn }) =>
      api.updateSupplierReturn(id, body),
    SUPPLIER_RETURN_SUBTREES,
    SUPPLIER_RETURN_SAVE_REREADS,
  );

export const usePostSupplierReturn = () =>
  useAdministrationAct(
    ({ id, body }: { id: string; body: PostAdministrationStockDocument }) =>
      api.postSupplierReturn(id, body),
    SUPPLIER_RETURN_SUBTREES,
    SUPPLIER_RETURN_POST_REREADS,
  );

export const useCancelSupplierReturn = () =>
  useAdministrationAct(
    ({ id, body }: { id: string; body: CancelAdministrationStockDocument }) =>
      api.cancelSupplierReturn(id, body),
    SUPPLIER_RETURN_SUBTREES,
    SUPPLIER_RETURN_ACT_REREADS,
  );

export const useAddSupplierReturnAttachment = () =>
  useAdministrationAct(
    (input: api.AddSupplierReturnAttachmentInput) => api.addSupplierReturnAttachment(input),
    SUPPLIER_RETURN_SUBTREES,
    SUPPLIER_RETURN_ACT_REREADS,
  );

export const useRemoveSupplierReturnAttachment = () =>
  useAdministrationAct(
    (input: { id: string; attachmentId: string; version: number }) =>
      api.removeSupplierReturnAttachment(input),
    SUPPLIER_RETURN_SUBTREES,
    SUPPLIER_RETURN_ACT_REREADS,
  );

export const useFileSupplierReturnSignedCopy = () =>
  useAdministrationAct(
    (input: { id: string; file: File; version: number }) => api.fileSupplierReturnSignedCopy(input),
    SUPPLIER_RETURN_SUBTREES,
    SUPPLIER_RETURN_SIGNED_COPY_REREADS,
  );

export const useRemoveSupplierReturnSignedCopy = () =>
  useAdministrationAct(
    (input: { id: string; version: number }) => api.removeSupplierReturnSignedCopy(input),
    SUPPLIER_RETURN_SUBTREES,
    SUPPLIER_RETURN_SIGNED_COPY_REREADS,
  );
