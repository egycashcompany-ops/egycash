// Thin HTTP mapping only (ADR-003).
import { type Request, type Response } from 'express';
import {
  type CreateFleetAccident,
  type FleetAccidentSummaryQuery,
  type FleetAccidentTransfersQuery,
  type ListFleetAccidentsQuery,
  type SetFleetAccidentStatus,
  type UpdateFleetAccident,
} from '@ecms/contracts';
import { created, noContent, ok, okPage, validated } from '../../../platform/web';
import { authContext } from '../../../platform/auth';
import { toAccidentDto, vehicleIdsOf } from '../fleet.mappers';
import { fleetVehicleRepository } from '../vehicles/vehicle.repository';
import {
  assertCarReach,
  assertCarsWritable,
  branchInReach,
  carBranches,
  confineQuery,
  fleetReadBranches,
} from '../fleet-reach';
import { fleetAccidentService } from './accident.service';
import { fleetAccidentRepository } from './accident.repository';

type IdParam = { id: string };
type TransferParam = { id: string; transferId: string };

export const listAccidents = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, ListFleetAccidentsQuery>(req);
  const reach = fleetReadBranches(authContext(req), 'fleetAccident.view');
  // The codes for the cars ON this page, in one read — a file kept from the old book for a car
  // the registry never had carries its own code and needs no lookup.
  const page = await fleetAccidentService.list(confineQuery(query, reach));
  const codes = await fleetVehicleRepository.codesByIds(vehicleIdsOf(page.items));
  // Which of these cars have a transfer on their log — the row's «السجل» button turns yellow.
  const withTransfers = await fleetAccidentRepository.carsWithTransfers(
    [...codes.keys()],
    [...codes.values()],
  );
  okPage(res, page, (doc) => {
    const code = codes.get(String(doc.vehicleId)) ?? null;
    const carHasTransfers =
      (doc.vehicleId != null && withTransfers.ids.has(String(doc.vehicleId))) ||
      (code !== null && withTransfers.codes.has(code)) ||
      (doc.vehicleCode != null && withTransfers.codes.has(doc.vehicleCode));
    return toAccidentDto(doc, code, carHasTransfers);
  });
};

export const accidentSummary = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, FleetAccidentSummaryQuery>(req);
  const reach = fleetReadBranches(authContext(req), 'fleetAccident.view');
  ok(res, await fleetAccidentService.summary(confineQuery(query, reach)));
};

export const createAccident = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<CreateFleetAccident>(req);
  const ctx = authContext(req);
  // The file's car, and every car it takes from, inside the writer's reach (A3).
  await assertCarsWritable(ctx, 'fleetAccident.create', [
    body.vehicleId,
    ...(body.transfer?.fromVehicleIds ?? []),
  ]);
  const doc = await fleetAccidentService.create(body, ctx.userId);
  created(res, toAccidentDto(doc));
};

export const updateAccident = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<UpdateFleetAccident, never, IdParam>(req);
  const ctx = authContext(req);
  // The file's car today, the car it moves to and every car it takes from (A3).
  await assertCarsWritable(ctx, 'fleetAccident.edit', [
    await fleetAccidentService.vehicleIdOf(params.id),
    ...(body.vehicleId === undefined ? [] : [body.vehicleId]),
    ...(body.transfer?.fromVehicleIds ?? []),
  ]);
  const doc = await fleetAccidentService.update(params.id, body, ctx.userId);
  ok(res, toAccidentDto(doc));
};

export const setAccidentStatus = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<SetFleetAccidentStatus, never, IdParam>(req);
  const ctx = authContext(req);
  await assertCarReach(
    ctx,
    'fleetAccident.close',
    'write',
    await fleetAccidentService.vehicleIdOf(params.id),
  );
  const doc = await fleetAccidentService.setStatus(params.id, body, ctx.userId);
  ok(res, toAccidentDto(doc));
};

export const deleteAccident = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  const ctx = authContext(req);
  await assertCarReach(
    ctx,
    'fleetAccident.delete',
    'write',
    await fleetAccidentService.vehicleIdOf(params.id),
  );
  await fleetAccidentService.softDelete(params.id, ctx.userId);
  noContent(res);
};

export const carTransfers = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, FleetAccidentTransfersQuery>(req);
  await assertCarReach(authContext(req), 'fleetAccident.view', 'read', query.vehicleId);
  ok(res, await fleetAccidentService.carTransfers(query.vehicleId));
};

export const carBalances = async (req: Request, res: Response): Promise<void> => {
  // «يجب كود السيارة المأخوذ منها» offers the reader's cars only (A1/A5).
  const reach = fleetReadBranches(authContext(req), 'fleetAccident.view');
  const rows = await fleetAccidentService.carBalances();
  if (reach === 'all') {
    ok(res, rows);
    return;
  }
  const of = await carBranches(rows.map((row) => row.vehicleId));
  ok(
    res,
    rows.filter((row) => branchInReach(reach, of.get(row.vehicleId) ?? null)),
  );
};

export const voidTransfer = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, TransferParam>(req);
  const ctx = authContext(req);
  await assertCarReach(
    ctx,
    'fleetAccident.edit',
    'write',
    await fleetAccidentService.vehicleIdOf(params.id),
  );
  await fleetAccidentService.voidTransfer(params.id, params.transferId, ctx.userId);
  noContent(res);
};
