// Thin HTTP mapping only (ADR-003). Every single-record answer is the record as its reader has it, with
// their acts, so the screen that wrote it holds its new version; a caller who may write a return and not
// open it is answered 204, with no body (P5 plan §4.2). A print answers its form to whoever reads it.
import { type Request, type Response } from 'express';
import {
  type AddAdministrationStockDocumentFile,
  type AdministrationStockDocumentFileVersion,
  type AdministrationStockReturnDetailDto,
  type CancelAdministrationStockDocument,
  type CreateAdministrationStockReturn,
  type ListAdministrationStockReturnsQuery,
  type PostAdministrationStockDocument,
  type UpdateAdministrationStockReturn,
} from '@ecms/contracts';
import { authContext } from '../../../../platform/auth';
import { created, noContent, ok, okPage, validated } from '../../../../platform/web';
import { type AuthContext } from '../../../../shared/types';
import {
  toAdministrationStockReturnDetailDto,
  toAdministrationStockReturnDto,
} from '../../administration.mappers';
import { sendFile, uploadedFile } from '../../shared/file-http';
import {
  administrationStockReturnAttachments as attachments,
  administrationStockReturnSignedCopy as signedCopy,
} from './stock-return-files';
import { type AdministrationStockReturnDoc } from './stock-return.model';
import { administrationStockReturnService as service } from './stock-return.service';

type IdParam = { id: string };
type AttachmentParam = { id: string; attachmentId: string };

const detail = async (
  doc: AdministrationStockReturnDoc,
  ctx: AuthContext,
): Promise<AdministrationStockReturnDetailDto> => {
  const [record, scanStates, signedCopyScan] = await Promise.all([
    service.recordOf(doc),
    attachments.scanStates(ctx, doc),
    signedCopy.scan(doc),
  ]);
  return toAdministrationStockReturnDetailDto(
    doc,
    { ...record, scanStates, signedCopyScan },
    service.actionsFor(doc, ctx),
  );
};

/** A write's answer: the record to a caller who may open it, and no body to one who may not. */
const answerWrite = async (
  res: Response,
  ctx: AuthContext,
  doc: AdministrationStockReturnDoc,
  answer: (res: Response, dto: AdministrationStockReturnDetailDto) => void = ok,
): Promise<void> => {
  if ((await service.readable(String(doc._id), ctx)) === null) {
    noContent(res);
    return;
  }
  answer(res, await detail(doc, ctx));
};

export const listAdministrationStockReturns = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { query } = validated<never, ListAdministrationStockReturnsQuery>(req);
  okPage(res, await service.list(query, authContext(req)), toAdministrationStockReturnDto);
};

export const getAdministrationStockReturn = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  const ctx = authContext(req);
  ok(res, await detail(await service.get(params.id, ctx), ctx));
};

export const createAdministrationStockReturn = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body } = validated<CreateAdministrationStockReturn>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.create(body, ctx), created);
};

export const updateAdministrationStockReturn = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<UpdateAdministrationStockReturn, never, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.update(params.id, body, ctx));
};

export const postAdministrationStockReturn = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<PostAdministrationStockDocument, never, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.post(params.id, body, ctx));
};

export const cancelAdministrationStockReturn = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<CancelAdministrationStockDocument, never, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.cancel(params.id, body, ctx));
};

// ── Its evidence ────────────────────────────────────────────────────────────

export const addAdministrationStockReturnAttachment = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<AddAdministrationStockDocumentFile, never, IdParam>(req);
  const ctx = authContext(req);
  const doc = await attachments.add(ctx, params.id, body, uploadedFile(req));
  await answerWrite(res, ctx, doc, created);
};

export const getAdministrationStockReturnAttachment = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { params } = validated<never, never, AttachmentParam>(req);
  sendFile(res, await attachments.read(authContext(req), params.id, params.attachmentId));
};

export const removeAdministrationStockReturnAttachment = async (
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

/** Its form, to whoever reads the return, once it is posted. */
export const printAdministrationStockReturn = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  ok(res, await service.print(params.id, authContext(req)));
};

// ── Its signed copy ─────────────────────────────────────────────────────────

export const fileAdministrationStockReturnSignedCopy = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<AdministrationStockDocumentFileVersion, never, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await signedCopy.file(ctx, params.id, body, uploadedFile(req)));
};

export const getAdministrationStockReturnSignedCopy = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  const ctx = authContext(req);
  sendFile(res, await signedCopy.content(ctx, await service.get(params.id, ctx)));
};

export const withdrawAdministrationStockReturnSignedCopy = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { query, params } = validated<never, AdministrationStockDocumentFileVersion, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await signedCopy.withdraw(ctx, params.id, query));
};
