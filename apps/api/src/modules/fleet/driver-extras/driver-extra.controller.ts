// Thin HTTP mapping only (ADR-003).
import { type Request, type Response } from 'express';
import {
  type CreateFleetDriverExtra,
  type FleetDriverExtraSummaryQuery,
  type ListFleetDriverExtrasQuery,
  type UpdateFleetDriverExtra,
} from '@ecms/contracts';
import { created, noContent, ok, okPage, validated } from '../../../platform/web';
import { authContext } from '../../../platform/auth';
import { toDriverExtraDto } from '../fleet.mappers';
import { fleetDriverExtraService } from './driver-extra.service';

type IdParam = { id: string };

export const listDriverExtras = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, ListFleetDriverExtrasQuery>(req);
  okPage(res, await fleetDriverExtraService.list(query), toDriverExtraDto);
};

export const driverExtraSummary = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, FleetDriverExtraSummaryQuery>(req);
  ok(res, await fleetDriverExtraService.summary(query));
};

export const createDriverExtra = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<CreateFleetDriverExtra>(req);
  const doc = await fleetDriverExtraService.create(body, authContext(req).userId);
  created(res, toDriverExtraDto(doc));
};

export const updateDriverExtra = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<UpdateFleetDriverExtra, never, IdParam>(req);
  const doc = await fleetDriverExtraService.update(params.id, body, authContext(req).userId);
  ok(res, toDriverExtraDto(doc));
};

export const deleteDriverExtra = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  await fleetDriverExtraService.remove(params.id, authContext(req).userId);
  noContent(res);
};
