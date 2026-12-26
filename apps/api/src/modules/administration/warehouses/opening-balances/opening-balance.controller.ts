// Thin HTTP mapping only (ADR-003). Every single-record answer is the record as its reader has it, with
// their acts, so the screen that wrote it holds its new version; a caller who may write an opening and
// not open it is answered 204, with no body (P5 plan §4.2).
import { type Request, type Response } from 'express';
import {
  type AddAdministrationStockDocumentFile,
  type AdministrationOpeningBalanceDetailDto,
  type AdministrationStockDocumentFileVersion,
  type CancelAdministrationStockDocument,
  type CreateAdministrationOpeningBalance,
  type ListAdministrationOpeningBalancesQuery,
  type PostAdministrationStockDocument,
  type UpdateAdministrationOpeningBalance,
} from '@ecms/contracts';
import { authContext } from '../../../../platform/auth';
import { created, noContent, ok, okPage, validated } from '../../../../platform/web';
import { type AuthContext } from '../../../../shared/types';
import {
  toAdministrationOpeningBalanceDetailDto,
  toAdministrationOpeningBalanceDto,
} from '../../administration.mappers';
import { sendFile, uploadedFile } from '../../shared/file-http';
import { administrationOpeningBalanceAttachments as attachments } from './opening-balance-files';
import { type AdministrationOpeningBalanceDoc } from './opening-balance.model';
import { administrationOpeningBalanceService as service } from './opening-balance.service';

type IdParam = { id: string };
type AttachmentParam = { id: string; attachmentId: string };

const detail = async (
  doc: AdministrationOpeningBalanceDoc,
  ctx: AuthContext,
): Promise<AdministrationOpeningBalanceDetailDto> => {
  const [record, scanStates] = await Promise.all([
    service.recordOf(doc, ctx),
    attachments.scanStates(ctx, doc),
  ]);
  return toAdministrationOpeningBalanceDetailDto(
    doc,
    { ...record, scanStates },
    service.actionsFor(doc, ctx),
  );
};

/** A write's answer: the record to a caller who may open it, and no body to one who may not. */
const answerWrite = async (
  res: Response,
  ctx: AuthContext,
  doc: AdministrationOpeningBalanceDoc,
  answer: (res: Response, dto: AdministrationOpeningBalanceDetailDto) => void = ok,
): Promise<void> => {
  if ((await service.readable(String(doc._id), ctx)) === null) {
    noContent(res);
    return;
  }
  answer(res, await detail(doc, ctx));
};

export const listAdministrationOpeningBalances = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { query } = validated<never, ListAdministrationOpeningBalancesQuery>(req);
  okPage(res, await service.list(query, authContext(req)), toAdministrationOpeningBalanceDto);
};

export const getAdministrationOpeningBalance = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  const ctx = authContext(req);
  ok(res, await detail(await service.get(params.id, ctx), ctx));
};

export const createAdministrationOpeningBalance = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body } = validated<CreateAdministrationOpeningBalance>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.create(body, ctx), created);
};

export const updateAdministrationOpeningBalance = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<UpdateAdministrationOpeningBalance, never, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.update(params.id, body, ctx));
};

export const postAdministrationOpeningBalance = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<PostAdministrationStockDocument, never, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.post(params.id, body, ctx));
};

export const cancelAdministrationOpeningBalance = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<CancelAdministrationStockDocument, never, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.cancel(params.id, body, ctx));
};

// ── Its evidence ────────────────────────────────────────────────────────────

export const addAdministrationOpeningBalanceAttachment = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<AddAdministrationStockDocumentFile, never, IdParam>(req);
  const ctx = authContext(req);
  const doc = await attachments.add(ctx, params.id, body, uploadedFile(req));
  await answerWrite(res, ctx, doc, created);
};

export const getAdministrationOpeningBalanceAttachment = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { params } = validated<never, never, AttachmentParam>(req);
  sendFile(res, await attachments.read(authContext(req), params.id, params.attachmentId));
};

export const removeAdministrationOpeningBalanceAttachment = async (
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
