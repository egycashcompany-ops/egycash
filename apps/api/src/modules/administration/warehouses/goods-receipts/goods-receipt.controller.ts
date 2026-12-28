// Thin HTTP mapping only (ADR-003). Every single-record answer is the record as its reader has it, with
// their acts, so the screen that wrote it holds its new version; a caller who may write a receipt and
// not open it is answered 204, with no body (P5 plan §4.2). A print answers its paper to whoever printed it.
import { type Request, type Response } from 'express';
import {
  type AddAdministrationStockDocumentFile,
  type AdministrationGoodsReceiptDetailDto,
  type AdministrationReturnableLinesQuery,
  type AdministrationStockDocumentFileVersion,
  type CancelAdministrationStockDocument,
  type CreateAdministrationGoodsReceipt,
  type ExportAdministrationGoodsReceiptsQuery,
  type ListAdministrationGoodsReceiptsQuery,
  type ListAdministrationReceivableQuery,
  type PostAdministrationStockDocument,
  type UpdateAdministrationGoodsReceipt,
} from '@ecms/contracts';
import { authContext } from '../../../../platform/auth';
import { created, noContent, ok, okPage, validated } from '../../../../platform/web';
import { type AuthContext } from '../../../../shared/types';
import {
  toAdministrationGoodsReceiptDetailDto,
  toAdministrationGoodsReceiptDto,
  toAdministrationReceivableOrderDto,
  toAdministrationReturnableLinesDto,
} from '../../administration.mappers';
import { sendFile, uploadedFile } from '../../shared/file-http';
import { streamGoodsReceiptExport } from './goods-receipt-export';
import {
  administrationGoodsReceiptAttachments as attachments,
  administrationGoodsReceiptSignedCopy as signedCopy,
} from './goods-receipt-files';
import { receiptsOfOrder } from './goods-receipt-of-order';
import { receivableOf } from './goods-receipt-receivable';
import { returnableLinesOf } from './goods-receipt-returnable';
import { type AdministrationGoodsReceiptDoc } from './goods-receipt.model';
import { administrationGoodsReceiptService as service } from './goods-receipt.service';

type IdParam = { id: string };
type AttachmentParam = { id: string; attachmentId: string };

const detail = async (
  doc: AdministrationGoodsReceiptDoc,
  ctx: AuthContext,
): Promise<AdministrationGoodsReceiptDetailDto> => {
  const [record, scanStates, signedCopyScan] = await Promise.all([
    service.recordOf(doc, ctx),
    attachments.scanStates(ctx, doc),
    signedCopy.scan(doc),
  ]);
  return toAdministrationGoodsReceiptDetailDto(
    doc,
    { ...record, scanStates, signedCopyScan },
    service.actionsFor(doc, record, ctx),
  );
};

/** A write's answer: the record to a caller who may open it, and no body to one who may not. */
const answerWrite = async (
  res: Response,
  ctx: AuthContext,
  doc: AdministrationGoodsReceiptDoc,
  answer: (res: Response, dto: AdministrationGoodsReceiptDetailDto) => void = ok,
): Promise<void> => {
  if ((await service.readable(String(doc._id), ctx)) === null) {
    noContent(res);
    return;
  }
  answer(res, await detail(doc, ctx));
};

export const listAdministrationGoodsReceipts = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { query } = validated<never, ListAdministrationGoodsReceiptsQuery>(req);
  okPage(res, await service.list(query, authContext(req)), toAdministrationGoodsReceiptDto);
};

/** The register as a file, within the caller's `.export` reach. */
export const exportAdministrationGoodsReceipts = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { query } = validated<never, ExportAdministrationGoodsReceiptsQuery>(req);
  const ctx = authContext(req);
  await streamGoodsReceiptExport(res, service.toExport(query, ctx), query, ctx.locale);
};

export const listAdministrationReceivable = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, ListAdministrationReceivableQuery>(req);
  okPage(res, await receivableOf(query, authContext(req)), toAdministrationReceivableOrderDto);
};

export const listAdministrationReturnableLines = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { query } = validated<never, AdministrationReturnableLinesQuery>(req);
  ok(res, toAdministrationReturnableLinesDto(await returnableLinesOf(query, authContext(req))));
};

export const listAdministrationOrderGoodsReceipts = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  ok(res, await receiptsOfOrder(params.id, authContext(req)));
};

export const getAdministrationGoodsReceipt = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  const ctx = authContext(req);
  ok(res, await detail(await service.get(params.id, ctx), ctx));
};

export const createAdministrationGoodsReceipt = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body } = validated<CreateAdministrationGoodsReceipt>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.create(body, ctx), created);
};

export const updateAdministrationGoodsReceipt = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<UpdateAdministrationGoodsReceipt, never, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.update(params.id, body, ctx));
};

export const postAdministrationGoodsReceipt = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<PostAdministrationStockDocument, never, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.post(params.id, body, ctx));
};

export const cancelAdministrationGoodsReceipt = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<CancelAdministrationStockDocument, never, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.cancel(params.id, body, ctx));
};

/** Its paper: a draft's preview, or a print of record, counted. */
export const printAdministrationGoodsReceipt = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  ok(res, await service.print(params.id, authContext(req)));
};

// ── What came with the goods ────────────────────────────────────────────────

export const addAdministrationGoodsReceiptAttachment = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<AddAdministrationStockDocumentFile, never, IdParam>(req);
  const ctx = authContext(req);
  const doc = await attachments.add(ctx, params.id, body, uploadedFile(req));
  await answerWrite(res, ctx, doc, created);
};

export const getAdministrationGoodsReceiptAttachment = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { params } = validated<never, never, AttachmentParam>(req);
  sendFile(res, await attachments.read(authContext(req), params.id, params.attachmentId));
};

export const removeAdministrationGoodsReceiptAttachment = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { query, params } = validated<
    never,
    AdministrationStockDocumentFileVersion,
    AttachmentParam
  >(req);
  const ctx = authContext(req);
  const doc = await attachments.remove(ctx, params.id, params.attachmentId, query.version);
  await answerWrite(res, ctx, doc);
};

// ── Its signed copy ─────────────────────────────────────────────────────────

export const fileAdministrationGoodsReceiptSignedCopy = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<AdministrationStockDocumentFileVersion, never, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await signedCopy.file(ctx, params.id, body, uploadedFile(req)));
};

export const getAdministrationGoodsReceiptSignedCopy = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  const ctx = authContext(req);
  sendFile(res, await signedCopy.content(ctx, await service.get(params.id, ctx)));
};

export const withdrawAdministrationGoodsReceiptSignedCopy = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { query, params } = validated<never, AdministrationStockDocumentFileVersion, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await signedCopy.withdraw(ctx, params.id, query));
};
