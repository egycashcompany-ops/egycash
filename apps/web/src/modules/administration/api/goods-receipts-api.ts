// The goods receipts' calls (ADR-013; P5 plan §4.1), one typed function per endpoint
// `apps/api/src/modules/administration/warehouses/goods-receipts/goods-receipt.routes.ts` serves and a
// screen asks for: the register, what is due at the stores the reader receives in, the record, an order's
// receipts, what is left to return of a posted one, a draft written and edited, its posting and its cancel,
// its own paper, and the files that came with the goods. No receipt is deleted: each ends in a terminal
// status, and the one DELETE here takes a file off a draft.
//
// A write answers the receipt it wrote, with this reader's acts, so a screen that wrote it holds its new
// version — except to a caller who may write and not read: the API answers 204 with no body, which these
// calls hand back as `undefined`, the two of the files among them. The print alone answers its paper.
import {
  type AdministrationGoodsReceiptDetailDto,
  type AdministrationGoodsReceiptDto,
  type AdministrationGoodsReceiptPaperDto,
  type AdministrationOrderGoodsReceiptDto,
  type AdministrationReceivableOrderDto,
  type AdministrationReturnableLinesDto,
  type CancelAdministrationStockDocument,
  type CreateAdministrationGoodsReceipt,
  type Paginated,
  type PostAdministrationStockDocument,
  type UpdateAdministrationGoodsReceipt,
} from '@ecms/contracts';
import {
  buildQuery,
  del,
  fetchBlob,
  get,
  getPage,
  patch,
  post,
  upload,
} from '../../../shared/lib/api-client';
import { type AdministrationListParams } from './catalog-api';

/** One page of the register, newest first: the server's one order. */
export const listGoodsReceipts = (
  params: AdministrationListParams,
): Promise<Paginated<AdministrationGoodsReceiptDto>> =>
  getPage<AdministrationGoodsReceiptDto>(`/administration/goods-receipts${buildQuery(params)}`);

/** One page of what is due, a group for each issued order and store, the earliest delivery day first. */
export const listReceivable = (
  params: AdministrationListParams,
): Promise<Paginated<AdministrationReceivableOrderDto>> =>
  getPage<AdministrationReceivableOrderDto>(
    `/administration/goods-receipts/receivable${buildQuery(params)}`,
  );

/** One receipt's record, with the acts this reader sees on it. */
export const getGoodsReceipt = (id: string): Promise<AdministrationGoodsReceiptDetailDto> =>
  get<AdministrationGoodsReceiptDetailDto>(`/administration/goods-receipts/${id}`);

/**
 * An order's draft and posted receipts, for whoever reads or approves orders. The id is the ORDER's. One
 * that the reader may not open is among them, without its id.
 */
export const listOrderGoodsReceipts = (id: string): Promise<AdministrationOrderGoodsReceiptDto[]> =>
  get<AdministrationOrderGoodsReceiptDto[]>(`/administration/goods-receipts/of-order/${id}`);

/**
 * What is left to return of a posted receipt, and what a return would do to its order as it stands. The id
 * is the RECEIPT's.
 */
export const getReturnableLines = (
  goodsReceiptId: string,
): Promise<AdministrationReturnableLinesDto> =>
  get<AdministrationReturnableLinesDto>(
    `/administration/goods-receipts/returnable-lines${buildQuery({ goodsReceiptId })}`,
  );

/** A new draft, on one order at one store. No body when its writer may not read it: a 204. */
export const createGoodsReceipt = (
  body: CreateAdministrationGoodsReceipt,
): Promise<AdministrationGoodsReceiptDetailDto | undefined> =>
  post<AdministrationGoodsReceiptDetailDto | undefined>('/administration/goods-receipts', body);

/** A draft's edit, with the version it was read at: a field left out is kept. No body for a 204. */
export const updateGoodsReceipt = (
  id: string,
  body: UpdateAdministrationGoodsReceipt,
): Promise<AdministrationGoodsReceiptDetailDto | undefined> =>
  patch<AdministrationGoodsReceiptDetailDto | undefined>(
    `/administration/goods-receipts/${id}`,
    body,
  );

/** The posting of a draft, which adds what it accepted to the stock and is never taken back. No body for a 204. */
export const postGoodsReceipt = (
  id: string,
  body: PostAdministrationStockDocument,
): Promise<AdministrationGoodsReceiptDetailDto | undefined> =>
  post<AdministrationGoodsReceiptDetailDto | undefined>(
    `/administration/goods-receipts/${id}/post`,
    body,
  );

/** The cancel of a draft, final. No body for a 204. */
export const cancelGoodsReceipt = (
  id: string,
  body: CancelAdministrationStockDocument,
): Promise<AdministrationGoodsReceiptDetailDto | undefined> =>
  post<AdministrationGoodsReceiptDetailDto | undefined>(
    `/administration/goods-receipts/${id}/cancel`,
    body,
  );

/**
 * The receipt's paper. One route answers a draft's preview and a print of record, which the server counts:
 * the paper says which it is by its `printNumber`. Nothing is sent, for its version does not move.
 */
export const printGoodsReceipt = (id: string): Promise<AdministrationGoodsReceiptPaperDto> =>
  post<AdministrationGoodsReceiptPaperDto>(`/administration/goods-receipts/${id}/print`, {});

// ── What came with the goods, «مستندات التوريد» ─────────────────────────────

/** What attaching a file sends: the file, what it is, and the version its reader was looking at. */
export interface AddGoodsReceiptAttachmentInput {
  id: string;
  file: File;
  label: string;
  version: number;
}

/** Link a file to a draft; `undefined` as the cancel's. */
export const addGoodsReceiptAttachment = ({
  id,
  file,
  label,
  version,
}: AddGoodsReceiptAttachmentInput): Promise<AdministrationGoodsReceiptDetailDto | undefined> => {
  const form = new FormData();
  form.append('file', file);
  form.append('label', label);
  form.append('version', String(version));
  return upload<AdministrationGoodsReceiptDetailDto | undefined>(
    `/administration/goods-receipts/${id}/attachments`,
    form,
  );
};

/** Take a file's link off — `?version=`, since a DELETE carries no body. The file stays in Files. */
export const removeGoodsReceiptAttachment = ({
  id,
  attachmentId,
  version,
}: {
  id: string;
  attachmentId: string;
  version: number;
}): Promise<AdministrationGoodsReceiptDetailDto | undefined> =>
  del<AdministrationGoodsReceiptDetailDto | undefined>(
    `/administration/goods-receipts/${id}/attachments/${attachmentId}${buildQuery({ version })}`,
  );

/** A file's bytes, under the record's own read. */
export const fetchGoodsReceiptAttachment = (id: string, attachmentId: string): Promise<Blob> =>
  fetchBlob(`/administration/goods-receipts/${id}/attachments/${attachmentId}`);
