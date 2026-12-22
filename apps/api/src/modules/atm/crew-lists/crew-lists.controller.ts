// Thin HTTP mapping only (ADR-003) — /atm/crew-lists (docs/12-planning/atm-crew-lists.md §5.2).
import { type Request, type Response } from 'express';
import {
  type AddAtmCrewLines,
  type CreateAtmCrewSector,
  type CreateAtmCrewType,
  type OrderAtmCrewLines,
  type OrderAtmCrewSectors,
  type OrderAtmCrewTypes,
  type UpdateAtmCrewLine,
  type UpdateAtmCrewSector,
  type UpdateAtmCrewType,
} from '@ecms/contracts';
import { authContext } from '../../../platform/auth';
import { created, noContent, ok, validated } from '../../../platform/web';
import { atmCrewListsService } from './crew-lists.service';

type IdParam = { id: string };

export const getAtmCrewLists = async (req: Request, res: Response): Promise<void> => {
  ok(res, await atmCrewListsService.lists(authContext(req)));
};

export const createAtmCrewSector = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<CreateAtmCrewSector>(req);
  created(res, await atmCrewListsService.createSector(body, authContext(req)));
};
export const orderAtmCrewSectors = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<OrderAtmCrewSectors>(req);
  await atmCrewListsService.orderSectors(body, authContext(req));
  noContent(res);
};
export const updateAtmCrewSector = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<UpdateAtmCrewSector, never, IdParam>(req);
  ok(res, await atmCrewListsService.updateSector(params.id, body, authContext(req)));
};

export const addAtmCrewLines = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<AddAtmCrewLines, never, IdParam>(req);
  created(res, await atmCrewListsService.addLines(params.id, body, authContext(req)));
};
export const orderAtmCrewLines = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<OrderAtmCrewLines, never, IdParam>(req);
  await atmCrewListsService.orderLines(params.id, body, authContext(req));
  noContent(res);
};
export const updateAtmCrewLine = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<UpdateAtmCrewLine, never, IdParam>(req);
  ok(res, await atmCrewListsService.updateLine(params.id, body, authContext(req)));
};

export const createAtmCrewType = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<CreateAtmCrewType>(req);
  created(res, await atmCrewListsService.createType(body, authContext(req)));
};
export const orderAtmCrewTypes = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<OrderAtmCrewTypes>(req);
  await atmCrewListsService.orderTypes(body, authContext(req));
  noContent(res);
};
export const updateAtmCrewType = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<UpdateAtmCrewType, never, IdParam>(req);
  ok(res, await atmCrewListsService.updateType(params.id, body, authContext(req)));
};
