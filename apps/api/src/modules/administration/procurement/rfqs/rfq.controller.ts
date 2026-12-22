// Thin HTTP mapping only (ADR-003). Every single-record answer is the record as `.view` reads it,
// with this reader's acts, so the screen that wrote it holds the RFQ's new version; a caller who may
// write an RFQ and not open it is answered 204, with no body (P3 plan §4.2).
import { type Request, type Response } from 'express';
import {
  type AdministrationRfqDetailDto,
  type CancelAdministrationRfq,
  type CreateAdministrationRfq,
  type ListAdministrationRfqsQuery,
  type UpdateAdministrationRfq,
} from '@ecms/contracts';
import { created, noContent, ok, okPage, validated } from '../../../../platform/web';
import { authContext } from '../../../../platform/auth';
import { type AuthContext } from '../../../../shared/types';
import { toAdministrationRfqDetailDto, toAdministrationRfqDto } from '../../administration.mappers';
import { type AdministrationRfqDoc } from './rfq.model';
import { administrationRfqService as service } from './rfq.service';

type IdParam = { id: string };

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
  answer(res, toAdministrationRfqDetailDto(doc, service.actionsFor(doc, ctx)));
};

export const listAdministrationRfqs = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, ListAdministrationRfqsQuery>(req);
  okPage(res, await service.list(query, authContext(req)), toAdministrationRfqDto);
};

export const getAdministrationRfq = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  const ctx = authContext(req);
  const doc = await service.get(params.id, ctx);
  ok(res, toAdministrationRfqDetailDto(doc, service.actionsFor(doc, ctx)));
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

export const cancelAdministrationRfq = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<CancelAdministrationRfq, never, IdParam>(req);
  const ctx = authContext(req);
  await answerWrite(res, ctx, await service.cancel(params.id, body, ctx));
};
