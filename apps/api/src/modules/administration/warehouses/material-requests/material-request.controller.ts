// Thin HTTP mapping only (ADR-003). Every single-record answer is the record as its reader has it, with
// their acts, so the screen that wrote it holds its new version; a caller who may write a request or decide
// it, and not open it, is answered 204, with no body, as on a stock adjustment.
import { type Request, type Response } from 'express';
import {
  type AddAdministrationStockDocumentFile,
  type AdministrationMaterialRequestDetailDto,
  type AdministrationStockDocumentFileVersion,
  type CancelAdministrationMaterialRequest,
  type CancelAdministrationRequestRemainder,
  type CreateAdministrationMaterialRequest,
  type DecideAdministrationMaterialRequest,
  type ListAdministrationMaterialRequestsAwaitingDecisionQuery,
  type ListAdministrationMaterialRequestsQuery,
  type ListAdministrationRequestableWarehousesQuery,
  type ReturnAdministrationMaterialRequest,
  type SubmitAdministrationMaterialRequest,
  type UpdateAdministrationMaterialRequest,
} from '@ecms/contracts';
import { authContext } from '../../../../platform/auth';
import { created, noContent, ok, okPage, validated } from '../../../../platform/web';
import { type AuthContext } from '../../../../shared/types';
import {
  toAdministrationMaterialRequestAwaitingDecisionDto,
  toAdministrationMaterialRequestDetailDto,
  toAdministrationMaterialRequestDto,
} from '../../administration.mappers';
import { sendFile, uploadedFile } from '../../shared/file-http';
import { administrationMaterialRequestAttachments as attachments } from './material-request-files';
import { requestableWarehouses } from './material-request-warehouses';
import { type AdministrationMaterialRequestDoc } from './material-request.model';
import { administrationMaterialRequestService as service } from './material-request.service';

type IdParam = { id: string };
type AttachmentParam = { id: string; attachmentId: string };

const detail = async (
  doc: AdministrationMaterialRequestDoc,
  ctx: AuthContext,
): Promise<AdministrationMaterialRequestDetailDto> => {
  const [record, scanStates, trail, viewReads, draftIssue] = await Promise.all([
    service.recordOf(doc),
    attachments.scanStates(ctx, doc),
    service.trailFor(doc, ctx),
    service.viewReads(doc, ctx),
    service.draftIssue(doc),
  ]);
  const actions = service.actionsFor(doc, ctx, { trail, viewReads, draftIssue });
  return toAdministrationMaterialRequestDetailDto(doc, { ...record, scanStates, trail }, actions);
};

/** A write's answer: the record to a caller who may open it, and no body to one who may not. */
const answerWrite = async (
  res: Response,
  ctx: AuthContext,
  doc: AdministrationMaterialRequestDoc,
  answer: (res: Response, dto: AdministrationMaterialRequestDetailDto) => void = ok,
): Promise<void> => {
  if ((await service.readable(String(doc._id), ctx)) === null) {
    noContent(res);
    return;
  }
  answer(res, await detail(doc, ctx));
};

export const listAdministrationMaterialRequests = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { query } = validated<never, ListAdministrationMaterialRequestsQuery>(req);
  okPage(res, await service.list(query, authContext(req)), toAdministrationMaterialRequestDto);
};

/** What awaits a decision within the reader's `.approve` reach. */
export const listAdministrationMaterialRequestsAwaitingDecision = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { query } = validated<never, ListAdministrationMaterialRequestsAwaitingDecisionQuery>(req);
  const page = await service.awaitingDecision(query, authContext(req));
  okPage(res, page, toAdministrationMaterialRequestAwaitingDecisionDto);
};

/** The stores that the box of a request offers. */
export const listAdministrationRequestableWarehouses = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { query } = validated<never, ListAdministrationRequestableWarehousesQuery>(req);
  ok(res, await requestableWarehouses(query, authContext(req)));
};

export const getAdministrationMaterialRequest = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  const ctx = authContext(req);
  ok(res, await detail(await service.get(params.id, ctx), ctx));
};

export const createAdministrationMaterialRequest = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body } = validated<CreateAdministrationMaterialRequest>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.create(body, ctx), created);
};

export const updateAdministrationMaterialRequest = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<UpdateAdministrationMaterialRequest, never, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.update(params.id, body, ctx));
};

export const submitAdministrationMaterialRequest = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<SubmitAdministrationMaterialRequest, never, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.submit(params.id, body, ctx));
};

export const decideAdministrationMaterialRequest = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<DecideAdministrationMaterialRequest, never, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.decide(params.id, body, ctx));
};

export const returnAdministrationMaterialRequest = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<ReturnAdministrationMaterialRequest, never, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.returnForAmendment(params.id, body, ctx));
};

export const cancelAdministrationMaterialRequest = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<CancelAdministrationMaterialRequest, never, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.cancel(params.id, body, ctx));
};

/** What is left of a request that is partly issued. */
export const cancelAdministrationMaterialRequestRemainder = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<CancelAdministrationRequestRemainder, never, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.cancelRemainder(params.id, body, ctx));
};

// ── Its files ──

export const addAdministrationMaterialRequestAttachment = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<AddAdministrationStockDocumentFile, never, IdParam>(req);
  const ctx = authContext(req);
  const doc = await attachments.add(ctx, params.id, body, uploadedFile(req));
  await answerWrite(res, ctx, doc, created);
};

export const removeAdministrationMaterialRequestAttachment = async (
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

export const getAdministrationMaterialRequestAttachment = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { params } = validated<never, never, AttachmentParam>(req);
  sendFile(res, await attachments.read(authContext(req), params.id, params.attachmentId));
};
