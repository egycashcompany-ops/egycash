// Thin HTTP mapping only (ADR-003).
import { type Request, type Response } from 'express';
import {
  type CheckInFleetMaintenance,
  type CheckOutFleetMaintenance,
  type ListFleetMaintenanceQuery,
  type ReopenFleetMaintenance,
  type UpdateFleetMaintenance,
} from '@ecms/contracts';
import { created, noContent, ok, okPage, validated } from '../../../platform/web';
import { authContext } from '../../../platform/auth';
import { toMaintenanceVisitDto } from '../fleet.mappers';
import {
  assertCarReach,
  rowsInReach,
  confineQuery,
  fleetReadBranches,
  fleetReadBranchesAny,
  ODOMETER_OR_WORKSHOP_KEYS,
} from '../fleet-reach';
import { computeAlarms } from './maintenance-alarm';
import { fleetMaintenanceService } from './maintenance.service';

type IdParam = { id: string };

/**
 * The maintenance alarm projection (FR-3) — ONE handler, mounted on two routes.
 *
 * The alarm is a maintenance fact derived from odometer readings, so two audiences legitimately
 * ask for it: the odometer log (`GET /fleet/odometer/alarms`, `fleetOdometer.view`) and the
 * maintenance screens (`GET /fleet/maintenance/alarms`, `fleetMaintenance.view`). Those are two
 * PERMISSION boundaries over one answer, and the distinction matters: whoever runs the workshop
 * should see the state of the cycle without being handed the odometer log as well.
 *
 * It lives here, with `computeAlarms`, precisely so the second route cannot become a second
 * implementation. Both routes reference this function; there is nothing to keep in step, because
 * there is only one thing. `authorize(...)` is the only difference between them, which is the
 * entire point — the permission differs, the projection does not.
 */
export const listMaintenanceAlarms = async (req: Request, res: Response): Promise<void> => {
  // The reader's cars only (A1): each alarm row carries its car's branch today, and a row the reach
  // does not hold is dropped — the projection itself is the whole fleet's, as before.
  const reach = fleetReadBranchesAny(authContext(req), ODOMETER_OR_WORKSHOP_KEYS);
  ok(res, rowsInReach(await computeAlarms(), reach));
};

export const listMaintenanceVisits = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, ListFleetMaintenanceQuery>(req);
  const reach = fleetReadBranches(authContext(req), 'fleetMaintenance.view');
  const page = await fleetMaintenanceService.list(confineQuery(query, reach));
  okPage(res, page, (row) =>
    toMaintenanceVisitDto(row, {
      vehicleCode: page.codes.get(String(row.vehicleId)) ?? null,
      operationId: page.operations.get(String(row.vehicleId)) ?? null,
      branchId: page.branches.get(String(row.vehicleId)) ?? null,
    }),
  );
};

export const checkInMaintenance = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<CheckInFleetMaintenance>(req);
  const ctx = authContext(req);
  await assertCarReach(ctx, 'fleetMaintenance.checkIn', 'write', body.vehicleId);
  const { doc, ...joins } = await fleetMaintenanceService.checkIn(body, ctx.userId);
  created(res, toMaintenanceVisitDto(doc, joins));
};

export const checkOutMaintenance = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<CheckOutFleetMaintenance, never, IdParam>(req);
  const ctx = authContext(req);
  await assertCarReach(
    ctx,
    'fleetMaintenance.checkOut',
    'write',
    await fleetMaintenanceService.vehicleIdOf(params.id),
  );
  const { doc, ...joins } = await fleetMaintenanceService.checkOut(params.id, body, ctx.userId);
  ok(res, toMaintenanceVisitDto(doc, joins));
};

export const reopenMaintenance = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<ReopenFleetMaintenance, never, IdParam>(req);
  const ctx = authContext(req);
  await assertCarReach(
    ctx,
    'fleetMaintenance.checkOut',
    'write',
    await fleetMaintenanceService.vehicleIdOf(params.id),
  );
  const { doc, ...joins } = await fleetMaintenanceService.reopen(
    params.id,
    body.version,
    ctx.userId,
  );
  ok(res, toMaintenanceVisitDto(doc, joins));
};

export const updateMaintenance = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<UpdateFleetMaintenance, never, IdParam>(req);
  const ctx = authContext(req);
  await assertCarReach(
    ctx,
    'fleetMaintenance.edit',
    'write',
    await fleetMaintenanceService.vehicleIdOf(params.id),
  );
  const { doc, ...joins } = await fleetMaintenanceService.update(params.id, body, ctx.userId);
  ok(res, toMaintenanceVisitDto(doc, joins));
};

export const deleteMaintenance = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  const ctx = authContext(req);
  await assertCarReach(
    ctx,
    'fleetMaintenance.delete',
    'write',
    await fleetMaintenanceService.vehicleIdOf(params.id),
  );
  await fleetMaintenanceService.softDelete(params.id, ctx.userId);
  noContent(res);
};
