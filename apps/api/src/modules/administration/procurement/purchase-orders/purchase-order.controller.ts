// Thin HTTP mapping only (ADR-003). Every single-record answer is the record as its reader has it,
// with their acts, so the screen that wrote it holds the order's new version; a caller who may write
// an order and not open it is answered 204, with no body (P4 plan §4.2). A print answers its paper to
// whoever printed it, and the signed copy's bytes go out inline and are cached by nothing.
import { type Request, type Response } from 'express';
import {
  type AdministrationPurchaseOrderAwardQuery,
  type AdministrationPurchaseOrderDetailDto,
  type AdministrationPurchaseOrderSignedCopyVersion,
  type CancelAdministrationPurchaseOrder,
  type CancelAdministrationPurchaseOrderRemainder,
  type CloseAdministrationPurchaseOrder,
  type CreateAdministrationPurchaseOrder,
  type DecideAdministrationPurchaseOrder,
  type ExportAdministrationPurchaseOrdersQuery,
  type IssueAdministrationPurchaseOrder,
  type ListAdministrationPurchaseOrdersAwaitingDecisionQuery,
  type ListAdministrationPurchaseOrdersQuery,
  type ReturnAdministrationPurchaseOrder,
  type SubmitAdministrationPurchaseOrder,
  type UpdateAdministrationPurchaseOrder,
} from '@ecms/contracts';
import { created, noContent, ok, okPage, validated } from '../../../../platform/web';
import { authContext } from '../../../../platform/auth';
import { type AuthContext } from '../../../../shared/types';
import {
  toAdministrationPurchaseOrderAwaitingDecisionDto,
  toAdministrationPurchaseOrderAwardDto,
  toAdministrationPurchaseOrderDetailDto,
  toAdministrationPurchaseOrderDto,
} from '../../administration.mappers';
import { sendFile, uploadedFile } from '../../shared/file-http';
import { streamPurchaseOrderExport } from './purchase-order-export';
import { administrationPurchaseOrderFiles as files } from './purchase-order-files';
import { type AdministrationPurchaseOrderDoc } from './purchase-order.model';
import { administrationPurchaseOrderService as service } from './purchase-order.service';

type IdParam = { id: string };

const detail = async (
  doc: AdministrationPurchaseOrderDoc,
  ctx: AuthContext,
): Promise<AdministrationPurchaseOrderDetailDto> => {
  const [record, closing, trail, scan] = await Promise.all([
    service.recordOf(doc, ctx),
    service.closingOf(doc),
    service.trailFor(doc, ctx),
    files.signedCopyScan(doc),
  ]);
  return toAdministrationPurchaseOrderDetailDto(
    doc,
    { ...record, ...closing, scan },
    trail,
    await service.actionsFor(doc, ctx, trail),
  );
};

/** A write's answer: the record to a caller who may open it, and no body to one who may not. */
const answerWrite = async (
  res: Response,
  ctx: AuthContext,
  doc: AdministrationPurchaseOrderDoc,
  answer: (res: Response, dto: AdministrationPurchaseOrderDetailDto) => void = ok,
): Promise<void> => {
  if ((await service.readable(String(doc._id), ctx)) === null) {
    noContent(res);
    return;
  }
  answer(res, await detail(doc, ctx));
};

export const listAdministrationPurchaseOrders = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { query } = validated<never, ListAdministrationPurchaseOrdersQuery>(req);
  okPage(res, await service.list(query, authContext(req)), toAdministrationPurchaseOrderDto);
};

/** The register as a file, within the caller's `.export` reach. */
export const exportAdministrationPurchaseOrders = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { query } = validated<never, ExportAdministrationPurchaseOrdersQuery>(req);
  const ctx = authContext(req);
  await streamPurchaseOrderExport(res, service.toExport(query, ctx), query, ctx.locale);
};

/** What awaits a decision within the reader's `.approve` reach. */
export const listAdministrationPurchaseOrdersAwaitingDecision = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { query } = validated<never, ListAdministrationPurchaseOrdersAwaitingDecisionQuery>(req);
  okPage(
    res,
    await service.awaitingDecision(query, authContext(req)),
    toAdministrationPurchaseOrderAwaitingDecisionDto,
  );
};

export const getAdministrationPurchaseOrderAward = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { query } = validated<never, AdministrationPurchaseOrderAwardQuery>(req);
  ok(
    res,
    toAdministrationPurchaseOrderAwardDto(await service.awardToOrder(query, authContext(req))),
  );
};

export const getAdministrationPurchaseOrder = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  const ctx = authContext(req);
  ok(res, await detail(await service.get(params.id, ctx), ctx));
};

export const createAdministrationPurchaseOrder = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body } = validated<CreateAdministrationPurchaseOrder>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.create(body, ctx), created);
};

export const updateAdministrationPurchaseOrder = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<UpdateAdministrationPurchaseOrder, never, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.update(params.id, body, ctx));
};

export const submitAdministrationPurchaseOrder = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<SubmitAdministrationPurchaseOrder, never, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.submit(params.id, body, ctx));
};

export const decideAdministrationPurchaseOrder = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<DecideAdministrationPurchaseOrder, never, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.decide(params.id, body, ctx));
};

export const returnAdministrationPurchaseOrder = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<ReturnAdministrationPurchaseOrder, never, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.returnForAmendment(params.id, body, ctx));
};

/** Its paper: a preview, or a print of record, counted. */
export const printAdministrationPurchaseOrder = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  ok(res, await service.print(params.id, authContext(req)));
};

export const issueAdministrationPurchaseOrder = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<IssueAdministrationPurchaseOrder, never, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.issue(params.id, body, ctx));
};

export const fileAdministrationPurchaseOrderSignedCopy = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<AdministrationPurchaseOrderSignedCopyVersion, never, IdParam>(
    req,
  );
  const ctx = authContext(req);
  await answerWrite(res, ctx, await files.fileSignedCopy(ctx, params.id, body, uploadedFile(req)));
};

export const getAdministrationPurchaseOrderSignedCopy = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  sendFile(res, await files.readSignedCopy(authContext(req), params.id));
};

export const withdrawAdministrationPurchaseOrderSignedCopy = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { query, params } = validated<never, AdministrationPurchaseOrderSignedCopyVersion, IdParam>(
    req,
  );
  const ctx = authContext(req);
  await answerWrite(res, ctx, await files.withdrawSignedCopy(ctx, params.id, query));
};

export const cancelAdministrationPurchaseOrder = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<CancelAdministrationPurchaseOrder, never, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.cancel(params.id, body, ctx));
};

export const closeAdministrationPurchaseOrder = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<CloseAdministrationPurchaseOrder, never, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.close(params.id, body, ctx));
};

export const cancelAdministrationPurchaseOrderRemainder = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<CancelAdministrationPurchaseOrderRemainder, never, IdParam>(
    req,
  );
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.cancelRemainder(params.id, body, ctx));
};
