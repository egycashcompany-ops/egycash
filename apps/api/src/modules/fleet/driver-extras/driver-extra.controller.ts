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
import { fleetReadBranches, fleetWriteBranches } from '../fleet-reach';
import { fleetDriverExtraService } from './driver-extra.service';

type IdParam = { id: string };

export const listDriverExtras = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, ListFleetDriverExtrasQuery>(req);
  const reach = fleetReadBranches(authContext(req), 'fleetDriverExtra.view');
  okPage(res, await fleetDriverExtraService.list(query, reach), toDriverExtraDto);
};

export const driverExtraSummary = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, FleetDriverExtraSummaryQuery>(req);
  const reach = fleetReadBranches(authContext(req), 'fleetDriverExtra.view');
  ok(res, await fleetDriverExtraService.summary(query, reach));
};

export const createDriverExtra = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<CreateFleetDriverExtra>(req);
  const ctx = authContext(req);
  const doc = await fleetDriverExtraService.create(
    body,
    ctx.userId,
    fleetWriteBranches(ctx, 'fleetDriverExtra.create'),
  );
  created(res, toDriverExtraDto(doc));
};

export const updateDriverExtra = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<UpdateFleetDriverExtra, never, IdParam>(req);
  const ctx = authContext(req);
  const doc = await fleetDriverExtraService.update(
    params.id,
    body,
    ctx.userId,
    fleetWriteBranches(ctx, 'fleetDriverExtra.edit'),
  );
  ok(res, toDriverExtraDto(doc));
};

export const deleteDriverExtra = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  const ctx = authContext(req);
  await fleetDriverExtraService.remove(
    params.id,
    ctx.userId,
    fleetWriteBranches(ctx, 'fleetDriverExtra.delete'),
  );
  noContent(res);
};
