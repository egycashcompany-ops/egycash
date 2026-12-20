// Thin HTTP mapping only (ADR-003). Every read and write is confined to the reader's drivers — their
// HR branch inside the key's reach (`fleet-reach.ts`, A1/A3).
import { type Request, type Response } from 'express';
import {
  type CreateFleetUnavailability,
  type ListFleetUnavailabilityQuery,
  type UpdateFleetUnavailability,
} from '@ecms/contracts';
import { created, noContent, ok, okPage, validated } from '../../../platform/web';
import { authContext } from '../../../platform/auth';
import { toUnavailabilityDto } from '../fleet.mappers';
import { fleetReadBranches, fleetWriteBranches } from '../fleet-reach';
import { fleetUnavailabilityService } from './unavailability.service';

type IdParam = { id: string };

export const listUnavailability = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, ListFleetUnavailabilityQuery>(req);
  const reach = fleetReadBranches(authContext(req), 'fleetAvailability.view');
  okPage(res, await fleetUnavailabilityService.list(query, reach), toUnavailabilityDto);
};

export const createUnavailability = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<CreateFleetUnavailability>(req);
  const ctx = authContext(req);
  const doc = await fleetUnavailabilityService.create(
    body,
    ctx.userId,
    fleetWriteBranches(ctx, 'fleetAvailability.record'),
  );
  created(res, toUnavailabilityDto(doc));
};

export const updateUnavailability = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<UpdateFleetUnavailability, never, IdParam>(req);
  const ctx = authContext(req);
  const doc = await fleetUnavailabilityService.update(
    params.id,
    body,
    ctx.userId,
    fleetWriteBranches(ctx, 'fleetAvailability.edit'),
  );
  ok(res, toUnavailabilityDto(doc));
};

export const cancelUnavailability = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  const ctx = authContext(req);
  await fleetUnavailabilityService.cancel(
    params.id,
    ctx.userId,
    fleetWriteBranches(ctx, 'fleetAvailability.edit'),
  );
  noContent(res);
};
