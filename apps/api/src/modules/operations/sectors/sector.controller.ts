// Thin HTTP mapping only (ADR-003).
import { type Request, type Response } from 'express';
import {
  type CreateOperationsSector,
  type ListOperationsReferenceQuery,
  type OrderOperationsSectors,
  type UpdateOperationsSector,
} from '@ecms/contracts';
import { created, noContent, ok, okPage, validated } from '../../../platform/web';
import { authContext } from '../../../platform/auth';
import { toSectorDto } from '../operations.mappers';
import { operationsSectorService } from './sector.service';

type IdParam = { id: string };

export const listSectors = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, ListOperationsReferenceQuery>(req);
  okPage(res, await operationsSectorService.list(query), toSectorDto);
};

export const createSector = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<CreateOperationsSector>(req);
  const doc = await operationsSectorService.create(body, authContext(req).userId);
  created(res, toSectorDto(doc));
};

export const updateSector = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<UpdateOperationsSector, never, IdParam>(req);
  const doc = await operationsSectorService.update(params.id, body, authContext(req).userId);
  ok(res, toSectorDto(doc));
};

/** The catalog's dragged order; 204, the shift types' answer. */
export const orderSectors = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<OrderOperationsSectors>(req);
  await operationsSectorService.order(body, authContext(req).userId);
  noContent(res);
};
