// Thin HTTP mapping only (ADR-003). Every single-record answer is the record as `.view` reads it,
// with this reader's acts, so the screen that wrote it holds the RFQ's new version; a caller who may
// write an RFQ and not open it is answered 204, with no body (P3 plan §4.2). A quotation's writes
// answer the quotation the same way; a file's bytes go out inline and are cached by nothing.
import { type Request, type Response } from 'express';
import {
  type AdministrationQuotationDto,
  type AdministrationRfqDetailDto,
  type AdministrationRfqSignedCopyVersion,
  type AwardAdministrationRfq,
  type CancelAdministrationRfq,
  type CloseAdministrationRfqBidding,
  type CreateAdministrationQuotation,
  type CreateAdministrationRfq,
  type IssueAdministrationRfq,
  type ListAdministrationRfqsQuery,
  type PrintAdministrationRfq,
  type ReplaceAdministrationQuotationFile,
  type UpdateAdministrationQuotation,
  type UpdateAdministrationRfq,
  type WithdrawAdministrationQuotation,
} from '@ecms/contracts';
import { created, noContent, ok, okPage, validated } from '../../../../platform/web';
import { authContext } from '../../../../platform/auth';
import { type UploadedBinary } from '../../../../platform/files';
import { ValidationError } from '../../../../shared/errors';
import { type AuthContext } from '../../../../shared/types';
import {
  toAdministrationQuotationDto,
  toAdministrationRfqDetailDto,
  toAdministrationRfqDto,
} from '../../administration.mappers';
import { uploadedFileName } from '../../shared/file-upload';
import { type LinkedFileContent } from '../../shared/file-store';
import { type AdministrationQuotationDoc } from '../quotations/index';
import { sendRfqExport } from './rfq-export';
import { administrationRfqFiles as files } from './rfq-files';
import { ordersOfRfq } from './rfq-orders';
import { papersOf } from './rfq-papers';
import { type AdministrationRfqDoc } from './rfq.model';
import { administrationRfqService as service } from './rfq.service';

type IdParam = { id: string };
type QuotationParam = IdParam & { quotationId: string };

/** The record as this reader has it: its papers, its signed copy, its orders, and their acts. */
const detail = async (
  doc: AdministrationRfqDoc,
  ctx: AuthContext,
): Promise<AdministrationRfqDetailDto> => {
  const [scan, orders] = await Promise.all([
    files.signedCopyScan(doc),
    ordersOfRfq(String(doc._id), ctx),
  ]);
  const actions = service.actionsFor(doc, ctx);
  return toAdministrationRfqDetailDto(doc, { papers: papersOf(doc), scan, orders }, actions);
};

/** A write's answer: the record to a caller who may open it, and no body to one who may not. */
const answerWrite = async (
  res: Response,
  ctx: AuthContext,
  doc: AdministrationRfqDoc,
  answer: (res: Response, dto: AdministrationRfqDetailDto) => void = ok,
): Promise<void> => {
  if ((await service.readable(String(doc._id), ctx)) === null) {
    noContent(res);
    return;
  }
  answer(res, await detail(doc, ctx));
};

export const listAdministrationRfqs = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, ListAdministrationRfqsQuery>(req);
  okPage(res, await service.list(query, authContext(req)), toAdministrationRfqDto);
};

export const getAdministrationRfq = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  const ctx = authContext(req);
  ok(res, await detail(await service.get(params.id, ctx), ctx));
};

export const createAdministrationRfq = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<CreateAdministrationRfq>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.create(body, ctx), created);
};

export const updateAdministrationRfq = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<UpdateAdministrationRfq, never, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.update(params.id, body, ctx));
};

export const issueAdministrationRfq = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<IssueAdministrationRfq, never, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.issue(params.id, body, ctx));
};

export const closeAdministrationRfqBidding = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<CloseAdministrationRfqBidding, never, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.closeBidding(params.id, body, ctx));
};

export const cancelAdministrationRfq = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<CancelAdministrationRfq, never, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.cancel(params.id, body, ctx));
};

export const printAdministrationRfq = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<PrintAdministrationRfq, never, IdParam>(req);
  ok(res, await service.print(params.id, body, authContext(req)));
};

// ── Its suppliers' quotations (P3.4) ────────────────────────────────────────

/** The quotations as this reader has them: each file's scan state, and the acts they may take. */
const quotationDtos = async (
  rfq: AdministrationRfqDoc,
  quotations: readonly AdministrationQuotationDoc[],
  ctx: AuthContext,
): Promise<AdministrationQuotationDto[]> => {
  const scans = await files.scanStates(quotations);
  const now = new Date();
  return quotations.map((quotation) => {
    const scan = scans.get(String(quotation.quotationFile.fileId)) ?? null;
    const actions = service.quotationActionsFor(rfq, quotation, scan, ctx);
    return toAdministrationQuotationDto(quotation, scan, actions, now);
  });
};

/** A quotation write's answer: the quotation to a caller who may open its RFQ, else no body. */
const answerQuotation = async (
  res: Response,
  ctx: AuthContext,
  doc: AdministrationQuotationDoc,
  answer: (res: Response, dto: AdministrationQuotationDto) => void = ok,
): Promise<void> => {
  const rfq = await service.readable(String(doc.rfqId), ctx);
  const [dto] = rfq === null ? [] : await quotationDtos(rfq, [doc], ctx);
  if (dto === undefined) noContent(res);
  else answer(res, dto);
};

/** The one file of a multipart body, or 400: `file` is the part's name. */
const uploadedFile = (req: Request): UploadedBinary => {
  const uploaded = req.file;
  if (uploaded === undefined) {
    throw new ValidationError([
      { field: 'file', code: 'REQUIRED', message: 'a file part named "file" is required' },
    ]);
  }
  return {
    originalName: uploadedFileName(uploaded.originalname),
    mime: uploaded.mimetype,
    size: uploaded.size,
    buffer: uploaded.buffer,
  };
};

export const listAdministrationQuotations = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  const ctx = authContext(req);
  const { rfq, quotations } = await service.quotationsOf(params.id, ctx);
  ok(res, await quotationDtos(rfq, quotations, ctx));
};

export const uploadAdministrationQuotationFile = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  created(res, await files.upload(authContext(req), params.id, uploadedFile(req)));
};

export const recordAdministrationQuotation = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<CreateAdministrationQuotation, never, IdParam>(req);
  const ctx = authContext(req);
  await answerQuotation(res, ctx, await service.recordQuotation(params.id, body, ctx), created);
};

export const updateAdministrationQuotation = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<UpdateAdministrationQuotation, never, QuotationParam>(req);
  const ctx = authContext(req);
  const doc = await service.updateQuotation(params.id, params.quotationId, body, ctx);
  await answerQuotation(res, ctx, doc);
};

export const replaceAdministrationQuotationFile = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<ReplaceAdministrationQuotationFile, never, QuotationParam>(
    req,
  );
  const ctx = authContext(req);
  const doc = await files.replace(ctx, params.id, params.quotationId, body, uploadedFile(req));
  await answerQuotation(res, ctx, doc);
};

/** The bytes inline, never cached by anything between the server and the reader (design §11.5). */
const sendFile = (res: Response, file: LinkedFileContent): void => {
  res.setHeader('Content-Type', file.mime);
  res.setHeader(
    'Content-Disposition',
    `inline; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
  );
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(file.buffer);
};

export const getAdministrationQuotationFile = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { params } = validated<never, never, QuotationParam>(req);
  sendFile(res, await files.read(authContext(req), params.id, params.quotationId));
};

export const withdrawAdministrationQuotation = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<WithdrawAdministrationQuotation, never, QuotationParam>(req);
  const ctx = authContext(req);
  const doc = await service.withdrawQuotation(params.id, params.quotationId, body, ctx);
  await answerQuotation(res, ctx, doc);
};

// ── The comparison, its file (P3.7) and the award (P3.6) ─────────────────────────────────────

export const compareAdministrationRfq = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  ok(res, await service.comparison(params.id, authContext(req)));
};

/** The comparison is read whole before a header is sent, so a refusal is still answered as one. */
export const exportAdministrationRfqComparison = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  const ctx = authContext(req);
  await sendRfqExport(res, await service.comparisonToExport(params.id, ctx), ctx.locale);
};

export const awardAdministrationRfq = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<AwardAdministrationRfq, never, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.award(params.id, body, ctx));
};

export const fileAdministrationRfqSignedCopy = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<AdministrationRfqSignedCopyVersion, never, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await files.fileSignedCopy(ctx, params.id, body, uploadedFile(req)));
};

export const getAdministrationRfqSignedCopy = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  sendFile(res, await files.readSignedCopy(authContext(req), params.id));
};

export const withdrawAdministrationRfqSignedCopy = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { query, params } = validated<never, AdministrationRfqSignedCopyVersion, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await files.withdrawSignedCopy(ctx, params.id, query));
};
