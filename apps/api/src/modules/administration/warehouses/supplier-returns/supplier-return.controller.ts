// Thin HTTP mapping only (ADR-003). Every single-record answer is the record as its reader has it, with
// their acts, so the screen that wrote it holds its new version; a caller who may write a return and not
// open it is answered 204, with no body (P5 plan §4.2).
import { type Request, type Response } from 'express';
import {
  type AddAdministrationStockDocumentFile,
  type AdministrationStockDocumentFileVersion,
  type AdministrationSupplierReturnDetailDto,
  type CancelAdministrationStockDocument,
  type CreateAdministrationSupplierReturn,
  type ListAdministrationSupplierReturnsQuery,
  type PostAdministrationStockDocument,
  type UpdateAdministrationSupplierReturn,
} from '@ecms/contracts';
import { authContext } from '../../../../platform/auth';
import { created, noContent, ok, okPage, validated } from '../../../../platform/web';
import { type AuthContext } from '../../../../shared/types';
import {
  toAdministrationSupplierReturnDetailDto,
  toAdministrationSupplierReturnDto,
} from '../../administration.mappers';
import { sendFile, uploadedFile } from '../../shared/file-http';
import {
  administrationSupplierReturnAttachments as attachments,
  administrationSupplierReturnSignedCopy as signedCopy,
} from './supplier-return-files';
import { type AdministrationSupplierReturnDoc } from './supplier-return.model';
import { administrationSupplierReturnService as service } from './supplier-return.service';

type IdParam = { id: string };
type AttachmentParam = { id: string; attachmentId: string };

const detail = async (
  doc: AdministrationSupplierReturnDoc,
  ctx: AuthContext,
): Promise<AdministrationSupplierReturnDetailDto> => {
  const [record, scanStates, signedCopyScan] = await Promise.all([
    service.recordOf(doc, ctx),
    attachments.scanStates(ctx, doc),
    signedCopy.scan(doc),
  ]);
  return toAdministrationSupplierReturnDetailDto(
    doc,
    { ...record, scanStates, signedCopyScan },
    service.actionsFor(doc, ctx),
  );
};

/** A write's answer: the record to a caller who may open it, and no body to one who may not. */
const answerWrite = async (
  res: Response,
  ctx: AuthContext,
  doc: AdministrationSupplierReturnDoc,
  answer: (res: Response, dto: AdministrationSupplierReturnDetailDto) => void = ok,
): Promise<void> => {
  if ((await service.readable(String(doc._id), ctx)) === null) {
    noContent(res);
    return;
  }
  answer(res, await detail(doc, ctx));
};

export const listAdministrationSupplierReturns = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { query } = validated<never, ListAdministrationSupplierReturnsQuery>(req);
  okPage(res, await service.list(query, authContext(req)), toAdministrationSupplierReturnDto);
};

export const getAdministrationSupplierReturn = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  const ctx = authContext(req);
  ok(res, await detail(await service.get(params.id, ctx), ctx));
};

export const createAdministrationSupplierReturn = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body } = validated<CreateAdministrationSupplierReturn>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.create(body, ctx), created);
};

export const updateAdministrationSupplierReturn = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<UpdateAdministrationSupplierReturn, never, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.update(params.id, body, ctx));
};

export const postAdministrationSupplierReturn = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<PostAdministrationStockDocument, never, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.post(params.id, body, ctx));
};

export const cancelAdministrationSupplierReturn = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<CancelAdministrationStockDocument, never, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.cancel(params.id, body, ctx));
};

/** Its form, which writes nothing. */
export const printAdministrationSupplierReturn = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  ok(res, await service.print(params.id, authContext(req)));
};

// ── Its evidence ────────────────────────────────────────────────────────────

export const addAdministrationSupplierReturnAttachment = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<AddAdministrationStockDocumentFile, never, IdParam>(req);
  const ctx = authContext(req);
  const doc = await attachments.add(ctx, params.id, body, uploadedFile(req));
  await answerWrite(res, ctx, doc, created);
};

export const getAdministrationSupplierReturnAttachment = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { params } = validated<never, never, AttachmentParam>(req);
  sendFile(res, await attachments.read(authContext(req), params.id, params.attachmentId));
};

export const removeAdministrationSupplierReturnAttachment = async (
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

export const fileAdministrationSupplierReturnSignedCopy = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<AdministrationStockDocumentFileVersion, never, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await signedCopy.file(ctx, params.id, body, uploadedFile(req)));
};

export const getAdministrationSupplierReturnSignedCopy = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  const ctx = authContext(req);
  sendFile(res, await signedCopy.content(ctx, await service.get(params.id, ctx)));
};

export const withdrawAdministrationSupplierReturnSignedCopy = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { query, params } = validated<never, AdministrationStockDocumentFileVersion, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await signedCopy.withdraw(ctx, params.id, query));
};
