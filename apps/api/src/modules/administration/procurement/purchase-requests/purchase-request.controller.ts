// Thin HTTP mapping only (ADR-003). Every single-record answer is the record (P2 plan §6.5), with
// this reader's acts, so the screen that wrote it holds the request's new version and what it may
// do next. The one exception is a caller who may not open the request they just wrote, by a decision,
// a return or a cancel of what is left of it: that is answered 204, with no body. A cancel never is:
// it loads the request under `.view`, the record's own first read, so whoever cancels it may open it.
import { type Request, type Response } from 'express';
import {
  type AddAdministrationPurchaseRequestAttachment,
  type AdministrationPurchaseRequestAttachmentVersionQuery,
  type AdministrationPurchaseRequestDetailDto,
  type AdministrationPurchaseRequestSummaryQuery,
  type CancelAdministrationPurchaseRequest,
  type CancelAdministrationPurchaseRequestRemainder,
  type CreateAdministrationPurchaseRequest,
  type DecideAdministrationPurchaseRequest,
  type ListAdministrationPurchaseRequestsAwaitingDecisionQuery,
  type ListAdministrationPurchaseRequestsAwaitingSourcingQuery,
  type ListAdministrationPurchaseRequestsQuery,
  type ReturnAdministrationPurchaseRequest,
  type SubmitAdministrationPurchaseRequest,
  type UpdateAdministrationPurchaseRequest,
} from '@ecms/contracts';
import { created, noContent, ok, okPage, validated } from '../../../../platform/web';
import { authContext } from '../../../../platform/auth';
import { ValidationError } from '../../../../shared/errors';
import { type AuthContext } from '../../../../shared/types';
import {
  toAdministrationPurchaseRequestAwaitingSourcingDto,
  toAdministrationPurchaseRequestDetailDto,
  toAdministrationPurchaseRequestDto,
} from '../../administration.mappers';
import { uploadedFileName } from '../../shared/file-upload';
import { administrationPurchaseRequestAttachments as attachments } from './purchase-request-files';
import { type AdministrationPurchaseRequestDoc } from './purchase-request.model';
import { administrationPurchaseRequestService as service } from './purchase-request.service';

type IdParam = { id: string };
type AttachmentParam = { id: string; attachmentId: string };

/**
 * The record this reader is answered with: the current round's trail as the engine reads it for
 * them (P2.4), the acts it offers them — read from that trail's flags and from whether `.view`'s
 * scope finds the request, the cancel's load (P2.5) — and each file's scan state read now (P2.6).
 * So it is awaited, and every handler that answers the record answers `await detailOf(…)`.
 */
const detailOf = async (
  ctx: AuthContext,
  doc: AdministrationPurchaseRequestDoc,
): Promise<AdministrationPurchaseRequestDetailDto> => {
  const [trail, viewReads, orders] = await Promise.all([
    service.trailFor(doc, ctx),
    service.viewReads(doc, ctx),
    service.ordersOf(doc, ctx),
  ]);
  return toAdministrationPurchaseRequestDetailDto(
    doc,
    service.actionsFor(doc, ctx, trail, viewReads),
    await attachments.scanStates(ctx, doc),
    trail,
    orders,
  );
};

export const listAdministrationPurchaseRequests = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { query } = validated<never, ListAdministrationPurchaseRequestsQuery>(req);
  const page = await service.list(query, authContext(req));
  okPage(res, page, toAdministrationPurchaseRequestDto);
};

/** The register's summary (P2.7): its set under the same filters and reach, counted. */
export const summarizeAdministrationPurchaseRequests = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { query } = validated<never, AdministrationPurchaseRequestSummaryQuery>(req);
  ok(res, await service.summary(query, authContext(req)));
};

/** The requests awaiting a decision within the reader's `.approve` reach (P2.4), as register rows. */
export const listAdministrationPurchaseRequestsAwaitingDecision = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { query } = validated<never, ListAdministrationPurchaseRequestsAwaitingDecisionQuery>(req);
  const page = await service.awaitingDecision(query, authContext(req));
  okPage(res, page, toAdministrationPurchaseRequestDto);
};

/** The awaiting-sourcing queue within the reader's `.view` reach (P3.1): what is still to buy. */
export const listAdministrationPurchaseRequestsAwaitingSourcing = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { query } = validated<never, ListAdministrationPurchaseRequestsAwaitingSourcingQuery>(req);
  const ctx = authContext(req);
  const page = await service.awaitingSourcing(query, ctx);
  const citations = await service.citationsByLine(page.items, ctx);
  okPage(res, page, (doc) => toAdministrationPurchaseRequestAwaitingSourcingDto(doc, citations));
};

export const getAdministrationPurchaseRequest = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  const ctx = authContext(req);
  ok(res, await detailOf(ctx, await service.get(params.id, ctx)));
};

export const createAdministrationPurchaseRequest = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body } = validated<CreateAdministrationPurchaseRequest>(req);
  const ctx = authContext(req);
  created(res, await detailOf(ctx, await service.create(body, ctx)));
};

export const updateAdministrationPurchaseRequest = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<UpdateAdministrationPurchaseRequest, never, IdParam>(req);
  const ctx = authContext(req);
  ok(res, await detailOf(ctx, await service.update(params.id, body, ctx)));
};

export const submitAdministrationPurchaseRequest = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<SubmitAdministrationPurchaseRequest, never, IdParam>(req);
  const ctx = authContext(req);
  ok(res, await detailOf(ctx, await service.submit(params.id, body, ctx)));
};

// ── Decisions and returns (P2.4) ────────────────────────────────────────────

/**
 * The answer to an act that does not itself load the request under a key that reads it: the record to
 * a caller who may open it, and no body to one who may not. `approval.override` decides through the
 * API but reads nothing (design §13.4 note ³), and a holder of `.cancel` may reach further with it
 * than with `.view`; the act's answer must not hand them the record the read refuses.
 */
const answerWithRecord = async (
  res: Response,
  ctx: AuthContext,
  doc: AdministrationPurchaseRequestDoc,
): Promise<void> => {
  if ((await service.readable(String(doc._id), ctx)) === null) {
    noContent(res);
    return;
  }
  ok(res, await detailOf(ctx, doc));
};

export const decideAdministrationPurchaseRequest = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<DecideAdministrationPurchaseRequest, never, IdParam>(req);
  const ctx = authContext(req);
  await answerWithRecord(res, ctx, await service.decide(params.id, body, ctx));
};

export const returnAdministrationPurchaseRequest = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<ReturnAdministrationPurchaseRequest, never, IdParam>(req);
  const ctx = authContext(req);
  await answerWithRecord(res, ctx, await service.returnForAmendment(params.id, body, ctx));
};

// ── The cancel and the withdrawal (P2.5) ────────────────────────────────────

export const cancelAdministrationPurchaseRequest = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<CancelAdministrationPurchaseRequest, never, IdParam>(req);
  const ctx = authContext(req);
  ok(res, await detailOf(ctx, await service.cancel(params.id, body, ctx)));
};

/** What is left of a request that is partly ordered (P4.3). */
export const cancelAdministrationPurchaseRequestRemainder = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<CancelAdministrationPurchaseRequestRemainder, never, IdParam>(
    req,
  );
  const ctx = authContext(req);
  await answerWithRecord(res, ctx, await service.cancelRemainder(params.id, body, ctx));
};

// ── A request's files (P2.6) ────────────────────────────────────────────────

export const addAdministrationPurchaseRequestAttachment = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<AddAdministrationPurchaseRequestAttachment, never, IdParam>(
    req,
  );
  const uploaded = req.file;
  if (uploaded === undefined) {
    throw new ValidationError([
      { field: 'file', code: 'REQUIRED', message: 'a file part named "file" is required' },
    ]);
  }
  const ctx = authContext(req);
  const doc = await attachments.add(ctx, params.id, body, {
    originalName: uploadedFileName(uploaded.originalname),
    mime: uploaded.mimetype,
    size: uploaded.size,
    buffer: uploaded.buffer,
  });
  created(res, await detailOf(ctx, doc));
};

export const removeAdministrationPurchaseRequestAttachment = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { query, params } = validated<
    never,
    AdministrationPurchaseRequestAttachmentVersionQuery,
    AttachmentParam
  >(req);
  const ctx = authContext(req);
  const doc = await attachments.remove(ctx, params.id, params.attachmentId, query.version);
  ok(res, await detailOf(ctx, doc));
};

/** The bytes inline, never cached by anything between the server and the reader (design §11.5). */
export const getAdministrationPurchaseRequestAttachment = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { params } = validated<never, never, AttachmentParam>(req);
  const file = await attachments.read(authContext(req), params.id, params.attachmentId);
  res.setHeader('Content-Type', file.mime);
  res.setHeader(
    'Content-Disposition',
    `inline; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
  );
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(file.buffer);
};
