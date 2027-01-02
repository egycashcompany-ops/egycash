// Thin HTTP mapping only (ADR-003). Every single-record answer is the record as its reader has it, with
// their acts, so the screen that wrote it holds its new version; a caller who may write an issue and not open
// it is answered 204, with no body (P5 plan §4.2). A print answers its paper to whoever printed it.
import { type Request, type Response } from 'express';
import {
  type AdministrationIssuableLinesQuery,
  type AdministrationIssueReturnableLinesQuery,
  type AdministrationStockDocumentFileVersion,
  type AdministrationStockIssueDetailDto,
  type CancelAdministrationStockDocument,
  type CreateAdministrationStockIssue,
  type ListAdministrationStockIssuesQuery,
  type PostAdministrationStockDocument,
  type UpdateAdministrationStockIssue,
} from '@ecms/contracts';
import { authContext } from '../../../../platform/auth';
import { created, noContent, ok, okPage, validated } from '../../../../platform/web';
import { type AuthContext } from '../../../../shared/types';
import {
  toAdministrationIssuableLinesDto,
  toAdministrationIssueReturnableLinesDto,
  toAdministrationStockIssueDetailDto,
  toAdministrationStockIssueDto,
} from '../../administration.mappers';
import { sendFile, uploadedFile } from '../../shared/file-http';
import { administrationStockIssueSignedCopy as signedCopy } from './stock-issue-files';
import { issuableLinesOf } from './stock-issue-issuable';
import { issuesOfRequest } from './stock-issue-of-request';
import { returnableLinesOf } from './stock-issue-returnable';
import { type AdministrationStockIssueDoc } from './stock-issue.model';
import { administrationStockIssueService as service } from './stock-issue.service';

type IdParam = { id: string };

const detail = async (
  doc: AdministrationStockIssueDoc,
  ctx: AuthContext,
): Promise<AdministrationStockIssueDetailDto> => {
  const [record, signedCopyScan] = await Promise.all([
    service.recordOf(doc, ctx),
    signedCopy.scan(doc),
  ]);
  return toAdministrationStockIssueDetailDto(
    doc,
    { ...record, signedCopyScan },
    service.actionsFor(doc, record, ctx),
  );
};

/** A write's answer: the record to a caller who may open it, and no body to one who may not. */
const answerWrite = async (
  res: Response,
  ctx: AuthContext,
  doc: AdministrationStockIssueDoc,
  answer: (res: Response, dto: AdministrationStockIssueDetailDto) => void = ok,
): Promise<void> => {
  if ((await service.readable(String(doc._id), ctx)) === null) {
    noContent(res);
    return;
  }
  answer(res, await detail(doc, ctx));
};

export const listAdministrationStockIssues = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, ListAdministrationStockIssuesQuery>(req);
  okPage(res, await service.list(query, authContext(req)), toAdministrationStockIssueDto);
};

export const listAdministrationIssuableLines = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { query } = validated<never, AdministrationIssuableLinesQuery>(req);
  ok(res, toAdministrationIssuableLinesDto(await issuableLinesOf(query, authContext(req))));
};

export const listAdministrationIssueReturnableLines = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { query } = validated<never, AdministrationIssueReturnableLinesQuery>(req);
  ok(
    res,
    toAdministrationIssueReturnableLinesDto(await returnableLinesOf(query, authContext(req))),
  );
};

export const listAdministrationRequestStockIssues = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  ok(res, await issuesOfRequest(params.id, authContext(req)));
};

export const getAdministrationStockIssue = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  const ctx = authContext(req);
  ok(res, await detail(await service.get(params.id, ctx), ctx));
};

export const createAdministrationStockIssue = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body } = validated<CreateAdministrationStockIssue>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.create(body, ctx), created);
};

export const updateAdministrationStockIssue = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<UpdateAdministrationStockIssue, never, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.update(params.id, body, ctx));
};

export const postAdministrationStockIssue = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<PostAdministrationStockDocument, never, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.post(params.id, body, ctx));
};

export const cancelAdministrationStockIssue = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<CancelAdministrationStockDocument, never, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.cancel(params.id, body, ctx));
};

/** Its paper: a draft's preview, or a print of record, counted. */
export const printAdministrationStockIssue = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  ok(res, await service.print(params.id, authContext(req)));
};

// ── Its signed copy ─────────────────────────────────────────────────────────

export const fileAdministrationStockIssueSignedCopy = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<AdministrationStockDocumentFileVersion, never, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await signedCopy.file(ctx, params.id, body, uploadedFile(req)));
};

export const getAdministrationStockIssueSignedCopy = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  const ctx = authContext(req);
  sendFile(res, await signedCopy.content(ctx, await service.get(params.id, ctx)));
};

export const withdrawAdministrationStockIssueSignedCopy = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { query, params } = validated<never, AdministrationStockDocumentFileVersion, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await signedCopy.withdraw(ctx, params.id, query));
};
