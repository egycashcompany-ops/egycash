// Thin HTTP mapping only (ADR-003).
import { type Request, type Response } from 'express';
import { z } from 'zod';
import {
  type AtmOpenBoardQuery,
  type AtmOperationFacetsQuery,
  type AtmOperationIds,
  type AtmReplenishmentBoardDto,
  type BulkUpdateAtmReplenishments,
  type ListAtmDoneOperationsQuery,
  type ListAtmOpenOperationsQuery,
  type OpenAtmReplenishments,
  type UpdateAtmReplenishment,
  type AtmDoneRangeQuery,
  type AtmReplenishmentDoneChunkDto,
  integer,
  zod3Number,
} from '@ecms/contracts';
import { ok, okPage, validated } from '../../../platform/web';
import { authContext } from '../../../platform/auth';
import { toAtmReplenishmentDto } from '../atm.mappers';
import { atmReplenishmentService } from './replenishment.service';
import { formatDoneRangeCursor } from '../shared/operation-log.repository';

type IdParam = { id: string };

export const ReopenBodySchema = z
  .object({ version: zod3Number().check(integer()).min(0) })
  .strict();
type ReopenBody = z.infer<typeof ReopenBodySchema>;

export const listOpenReplenishments = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, ListAtmOpenOperationsQuery>(req);
  okPage(
    res,
    await atmReplenishmentService.listOpen(query, authContext(req)),
    toAtmReplenishmentDto,
  );
};

export const replenishmentBoard = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, AtmOpenBoardQuery>(req);
  const board = await atmReplenishmentService.board(query, authContext(req));
  const body: AtmReplenishmentBoardDto = {
    items: board.items.map(toAtmReplenishmentDto),
    truncated: board.truncated,
    totalItems: board.totalItems,
  };
  ok(res, body);
};

export const replenishmentFacets = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, AtmOperationFacetsQuery>(req);
  ok(res, await atmReplenishmentService.facets(authContext(req), query.banks ?? []));
};

export const listDoneReplenishments = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, ListAtmDoneOperationsQuery>(req);
  okPage(
    res,
    await atmReplenishmentService.listDone(query, authContext(req)),
    toAtmReplenishmentDto,
  );
};

/** One chunk of a done range and the cursor of the next (`GET /atm/replenishments/done/range`). */
export const doneReplenishmentRange = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, AtmDoneRangeQuery>(req);
  const chunk = await atmReplenishmentService.doneRange(query, authContext(req));
  const body: AtmReplenishmentDoneChunkDto = {
    items: chunk.items.map(toAtmReplenishmentDto),
    next: chunk.next === null ? null : formatDoneRangeCursor(chunk.next),
  };
  ok(res, body);
};

export const openReplenishments = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<OpenAtmReplenishments>(req);
  const result = await atmReplenishmentService.open(body, authContext(req));
  ok(res, {
    opened: result.opened.map(toAtmReplenishmentDto),
    unknownCodes: result.unknownCodes,
    alreadyOpenCodes: result.alreadyOpenCodes,
  });
};

export const closeReplenishments = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<AtmOperationIds>(req);
  const rows = await atmReplenishmentService.close(body.ids, authContext(req));
  ok(res, rows.map(toAtmReplenishmentDto));
};

export const reopenReplenishment = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<ReopenBody, never, IdParam>(req);
  const doc = await atmReplenishmentService.reopen(params.id, body.version, authContext(req));
  ok(res, toAtmReplenishmentDto(doc));
};

export const updateReplenishment = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<UpdateAtmReplenishment, never, IdParam>(req);
  const doc = await atmReplenishmentService.update(params.id, body, authContext(req));
  ok(res, toAtmReplenishmentDto(doc));
};

export const bulkUpdateReplenishments = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<BulkUpdateAtmReplenishments>(req);
  const rows = await atmReplenishmentService.bulkUpdate(body, authContext(req));
  ok(res, rows.map(toAtmReplenishmentDto));
};

export const deleteReplenishments = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<AtmOperationIds>(req);
  ok(res, { removed: await atmReplenishmentService.remove(body.ids, authContext(req)) });
};
