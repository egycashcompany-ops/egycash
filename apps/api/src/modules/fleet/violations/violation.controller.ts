// Thin HTTP mapping only (ADR-003).
import { type Request, type Response } from 'express';
import {
  type FleetViolationDto,
  type FleetViolationRollupQuery,
  type FleetViolationsListMeta,
  type ListFleetViolationsQuery,
  type RecordFleetDriverViolation,
  type RecordFleetDriverViolations,
  type RecordFleetVehicleViolation,
  type SetFleetGrievance,
  type SetFleetViolationCollected,
  type MoveFleetViolations,
  type NameFleetViolationDriver,
  type SetRollupCollected,
  type UpdateFleetViolation,
} from '@ecms/contracts';
import { created, noContent, ok, validated } from '../../../platform/web';
import { authContext } from '../../../platform/auth';
import { toGrievanceDto, toViolationDto, vehicleIdsOf } from '../fleet.mappers';
import { fleetVehicleRepository } from '../vehicles/vehicle.repository';
import {
  assertCarReach,
  assertCarsWritable,
  confineQuery,
  fleetReadBranches,
  fleetWriteBranches,
} from '../fleet-reach';
import { fleetViolationService } from './violation.service';

type IdParam = { id: string };

export const listViolations = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { query } = validated<never, ListFleetViolationsQuery>(req);
  // FULL only for an organization-wide reader of the ledger. Everyone else is NARROW (owner,
  // 2026-12-21, R2–R4): `fleetViolation.view` at a branch or a department (its branch, A6), or
  // only `fleetViolation.nameDriver`. A narrow reader gets the «مجهول» drivers' fines on his cars
  // and the ones he named, whatever he asked; his reach is the view key's, or the nameDriver
  // key's when his view reaches no branch. That is a view he does not hold, or one at `own` or
  // `section` scope, which Fleet reads as no branch at all (fleet-reach). Such a reader is a
  // nameDriver-only reader, so he sees the fines his key lets him name.
  const full = ctx.permissions['fleetViolation.view'] === 'organization';
  const viewReach = fleetReadBranches(ctx, 'fleetViolation.view');
  const reach =
    viewReach !== 'all' && viewReach.length === 0
      ? fleetReadBranches(ctx, 'fleetViolation.nameDriver')
      : viewReach;
  // The reach is the PLACEMENT clause (A1): a fine by the car it was committed on, so one carried
  // onto another branch's statement stays its own branch's. «الفرع» is the statement car's, so it
  // is narrowed into the reach only when it was asked — folding the reach into it as well would
  // hide a carried fine from the very branch it belongs to. A «الفرع» outside the reach is still
  // an empty page (A3).
  const asked = query.branchIds === undefined ? query : confineQuery(query, reach);
  // The codes for the cars ON this page, in one read — a row kept from the old book for a car
  // the registry never had carries its own code and needs no lookup. The page block carries two
  // sums over the WHOLE confined filter beside it: every listed fine's amount, which the drivers'
  // footer prints (rev 1.35), and the owed part of it (D03). A narrow reader's sums are over his
  // narrow rows only; his screen does not show them.
  const { items, meta } = await fleetViolationService.listWithAmounts(
    asked,
    reach,
    full ? undefined : ctx.userId,
  );
  const codes = await fleetVehicleRepository.codesByIds(vehicleIdsOf(items));
  // «حددته أنت»: the rows this reader named carry the driver's name (he may not read drivers).
  const names = await fleetViolationService.namedDriversOf(items, ctx.userId);
  // «حدد السائق» only where the naming route would accept it: the list's reach can be wider than
  // the nameDriver key's (a full reader whose key reaches one branch).
  const nameable = await fleetViolationService.nameableOf(
    items,
    fleetWriteBranches(ctx, 'fleetViolation.nameDriver'),
  );
  ok<FleetViolationDto[], FleetViolationsListMeta>(
    res,
    items.map((doc) =>
      toViolationDto(doc, codes.get(String(doc.vehicleId)) ?? null, {
        userId: ctx.userId,
        names,
        nameable,
      }),
    ),
    meta,
  );
};

/**
 * «حدد السائق» (owner, 2026-12-14, B3): «مجهول» → a driver of the fine's car's branch, once. 404
 * unless the fine's car (home first) is in the nameDriver key's reach.
 */
export const nameViolationDriver = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body, params } = validated<NameFleetViolationDriver, never, IdParam>(req);
  const doc = await fleetViolationService.nameDriver(
    params.id,
    body,
    fleetWriteBranches(ctx, 'fleetViolation.nameDriver'),
    ctx.userId,
  );
  const codes = await fleetVehicleRepository.codesByIds(vehicleIdsOf([doc]));
  const names = await fleetViolationService.namedDriversOf([doc], ctx.userId);
  ok(
    res,
    toViolationDto(doc, codes.get(String(doc.vehicleId)) ?? null, { userId: ctx.userId, names }),
  );
};

/** The naming dialog's list: the drivers of the fine's car's branch. 404 outside the reach. */
export const violationDriverChoices = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { params } = validated<never, never, IdParam>(req);
  ok(
    res,
    await fleetViolationService.driverChoices(
      params.id,
      fleetReadBranches(ctx, 'fleetViolation.nameDriver'),
    ),
  );
};

export const getViolationRollup = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, FleetViolationRollupQuery>(req);
  // The statement board is per statement car: its «الفرع» narrowed to the reader's branches.
  const set = confineQuery(
    { typeIds: query.typeIds, operationIds: query.operationIds, branchIds: query.branchIds },
    fleetReadBranches(authContext(req), 'fleetViolation.view'),
  );
  ok(res, await fleetViolationService.rollup(query.year, query.vehicleId, query.vehicleCodes, set));
};

export const recordVehicleViolation = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body } = validated<RecordFleetVehicleViolation>(req);
  await assertCarReach(ctx, 'fleetViolation.record', 'write', body.vehicleId);
  const doc = await fleetViolationService.recordVehicle(body, ctx.userId);
  created(res, toViolationDto(doc));
};

export const recordDriverViolation = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body } = validated<RecordFleetDriverViolation>(req);
  await assertCarReach(ctx, 'fleetViolation.record', 'write', body.vehicleId);
  const doc = await fleetViolationService.recordDriver(body, ctx.userId);
  created(res, toViolationDto(doc));
};

export const recordDriverViolations = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body } = validated<RecordFleetDriverViolations>(req);
  await assertCarReach(ctx, 'fleetViolation.record', 'write', body.vehicleId);
  const docs = await fleetViolationService.recordDriverBatch(body, ctx.userId);
  created(
    res,
    docs.map((doc) => toViolationDto(doc)),
  );
};

/** Carry several driver fines onto one car's year-block — one act, one transaction. */
export const moveViolations = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body } = validated<MoveFleetViolations>(req);
  // Every fine's own car, and the car it is carried onto.
  await assertCarsWritable(ctx, 'fleetViolation.edit', [
    ...(await fleetViolationService.placementsOf(body.ids)),
    ...(body.vehicleId === undefined ? [] : [body.vehicleId]),
  ]);
  const moved = await fleetViolationService.move(body, ctx.userId);
  ok(res, { moved });
};

export const setRollupCollected = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body } = validated<SetRollupCollected>(req);
  await assertCarReach(ctx, 'fleetViolation.collect', 'write', body.vehicleId);
  const changed = await fleetViolationService.setCollectedForYear(body, ctx.userId);
  ok(res, { changed });
};

export const setViolationCollected = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body, params } = validated<SetFleetViolationCollected, never, IdParam>(req);
  const car = await fleetViolationService.placementOf(params.id);
  await assertCarReach(ctx, 'fleetViolation.collect', 'write', car);
  const doc = await fleetViolationService.setCollected(params.id, body, ctx.userId);
  ok(res, toViolationDto(doc));
};

export const updateViolation = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body, params } = validated<UpdateFleetViolation, never, IdParam>(req);
  await assertCarsWritable(ctx, 'fleetViolation.edit', [
    await fleetViolationService.placementOf(params.id),
    ...(body.vehicleId === undefined ? [] : [body.vehicleId]),
  ]);
  const doc = await fleetViolationService.update(params.id, body, ctx.userId);
  ok(res, toViolationDto(doc, null, { userId: ctx.userId }));
};

export const setGrievance = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body } = validated<SetFleetGrievance>(req);
  await assertCarReach(ctx, 'fleetViolation.grievance', 'write', body.vehicleId);
  const doc = await fleetViolationService.setGrievance(body, ctx.userId);
  ok(res, toGrievanceDto(doc));
};

export const deleteViolation = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { params } = validated<never, never, IdParam>(req);
  const car = await fleetViolationService.placementOf(params.id);
  await assertCarReach(ctx, 'fleetViolation.delete', 'write', car);
  await fleetViolationService.softDelete(params.id, ctx.userId);
  noContent(res);
};
