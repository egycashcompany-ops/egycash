// Thin HTTP mapping only (ADR-003). Every single-record answer is the record as its reader has it, with
// their acts, so the screen that wrote it holds its new version; a caller who may write an adjustment
// and not open it is answered 204, with no body (P5 plan §4.2).
import { type Request, type Response } from 'express';
import {
  type AddAdministrationStockDocumentFile,
  type AdministrationStockAdjustmentDetailDto,
  type AdministrationStockDocumentFileVersion,
  type CancelAdministrationStockAdjustment,
  type CreateAdministrationStockAdjustment,
  type ListAdministrationStockAdjustmentsQuery,
  type UpdateAdministrationStockAdjustment,
} from '@ecms/contracts';
import { authContext } from '../../../../platform/auth';
import { created, noContent, ok, okPage, validated } from '../../../../platform/web';
import { type AuthContext } from '../../../../shared/types';
import {
  toAdministrationStockAdjustmentDetailDto,
  toAdministrationStockAdjustmentDto,
} from '../../administration.mappers';
import { sendFile, uploadedFile } from '../../shared/file-http';
import { administrationStockAdjustmentAttachments as attachments } from './stock-adjustment-files';
import { type AdministrationStockAdjustmentDoc } from './stock-adjustment.model';
import { administrationStockAdjustmentService as service } from './stock-adjustment.service';

type IdParam = { id: string };
type AttachmentParam = { id: string; attachmentId: string };

const detail = async (
  doc: AdministrationStockAdjustmentDoc,
  ctx: AuthContext,
): Promise<AdministrationStockAdjustmentDetailDto> => {
  const [record, scanStates] = await Promise.all([
    service.recordOf(doc),
    attachments.scanStates(ctx, doc),
  ]);
  return toAdministrationStockAdjustmentDetailDto(
    doc,
    { ...record, scanStates },
    service.actionsFor(doc, ctx),
  );
};

/** A write's answer: the record to a caller who may open it, and no body to one who may not. */
const answerWrite = async (
  res: Response,
  ctx: AuthContext,
  doc: AdministrationStockAdjustmentDoc,
  answer: (res: Response, dto: AdministrationStockAdjustmentDetailDto) => void = ok,
): Promise<void> => {
  if ((await service.readable(String(doc._id), ctx)) === null) {
    noContent(res);
    return;
  }
  answer(res, await detail(doc, ctx));
};

export const listAdministrationStockAdjustments = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { query } = validated<never, ListAdministrationStockAdjustmentsQuery>(req);
  okPage(res, await service.list(query, authContext(req)), toAdministrationStockAdjustmentDto);
};

export const getAdministrationStockAdjustment = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  const ctx = authContext(req);
  ok(res, await detail(await service.get(params.id, ctx), ctx));
};

export const createAdministrationStockAdjustment = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body } = validated<CreateAdministrationStockAdjustment>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.create(body, ctx), created);
};

export const updateAdministrationStockAdjustment = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<UpdateAdministrationStockAdjustment, never, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.update(params.id, body, ctx));
};

export const cancelAdministrationStockAdjustment = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<CancelAdministrationStockAdjustment, never, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.cancel(params.id, body, ctx));
};

// ── Its evidence ────────────────────────────────────────────────────────────

export const addAdministrationStockAdjustmentAttachment = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<AddAdministrationStockDocumentFile, never, IdParam>(req);
  const ctx = authContext(req);
  const doc = await attachments.add(ctx, params.id, body, uploadedFile(req));
  await answerWrite(res, ctx, doc, created);
};

export const getAdministrationStockAdjustmentAttachment = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { params } = validated<never, never, AttachmentParam>(req);
  sendFile(res, await attachments.read(authContext(req), params.id, params.attachmentId));
};

export const removeAdministrationStockAdjustmentAttachment = async (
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
