// Thin HTTP mapping only (ADR-003). All arithmetic — km, expected reading, alarms — is the
// service's; nothing here computes (owner FL-4 point 3).
import { type Request, type Response } from 'express';
import {
  type CorrectFleetOdometer,
  type FleetOdometerBracketQuery,
  type FleetOdometerListMetaDto,
  type FleetOdometerLogDto,
  type FleetOdometerSummaryQuery,
  type FleetVehicleIdQuery,
  type ListFleetOdometerQuery,
  type RecordFleetOdometer,
} from '@ecms/contracts';
import { created, noContent, ok, validated } from '../../../platform/web';
import { authContext } from '../../../platform/auth';
import { NotFoundError } from '../../../shared/errors';
import { toOdometerLogDto } from '../fleet.mappers';
import {
  assertCarReach,
  carInReach,
  confineQuery,
  fleetReadBranches,
  fleetReadBranchesAny,
  ODOMETER_OR_WORKSHOP_KEYS,
} from '../fleet-reach';
import { fleetOdometerService } from './odometer.service';
import { type FleetOdometerLogDoc } from './odometer.model';

type IdParam = { id: string };

/**
 * A row as every odometer answer sends it: the mapper's DTO plus the row's «فارق عداد الصيانة»,
 * which the service computed for it (D1/D7), AND the car's «الفرع» today, which the service joined
 * off the registry. The mapper's own `serviceGapKm: null` and `branchId: null` are only its
 * defaults — the list, a recorded reading and a corrected one all carry the joined values.
 */
const withJoins = (
  doc: FleetOdometerLogDoc,
  vehicleCode: string | null,
  serviceGapKm: number | null,
  branchId: string | null,
): FleetOdometerLogDto => ({ ...toOdometerLogDto(doc, vehicleCode), serviceGapKm, branchId });

export const listOdometerLogs = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, ListFleetOdometerQuery>(req);
  // A1 — the readings of the reader's cars only: «الفرع» narrowed to the key's reach (the top bar
  // folded in), so the page, the alarm column carried with it and its total cover the same cars.
  const reach = fleetReadBranches(authContext(req), 'fleetOdometer.view');
  const page = await fleetOdometerService.list(confineQuery(query, reach));
  // The page block, and what the request computed anyway for the screen beside it — see
  // `FleetOdometerListMetaDto`. On a plain request `carried` is empty and the meta is the page's.
  ok<FleetOdometerLogDto[], FleetOdometerListMetaDto>(
    res,
    page.items.map((doc) =>
      withJoins(
        doc,
        page.codes.get(String(doc.vehicleId)) ?? null,
        page.gaps.get(String(doc._id)) ?? null,
        page.branches.get(String(doc.vehicleId)) ?? null,
      ),
    ),
    { ...page.meta, ...page.carried },
  );
};

/**
 * «إجمالي الكيلومترات» and «قراءات تحتاج مراجعة» over the register's own filters (R-14) — the same
 * filters the list takes, without its paging, so the total describes every row the list pages.
 */
export const odometerSummary = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, FleetOdometerSummaryQuery>(req);
  const reach = fleetReadBranches(authContext(req), 'fleetOdometer.view');
  ok(res, await fleetOdometerService.summary(confineQuery(query, reach)));
};

export const recordOdometer = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<RecordFleetOdometer>(req);
  const ctx = authContext(req);
  await assertCarReach(ctx, 'fleetOdometer.record', 'write', body.vehicleId);
  const { doc, vehicleCode, serviceGapKm, branchId } = await fleetOdometerService.record(
    body,
    ctx.userId,
  );
  created(res, withJoins(doc, vehicleCode, serviceGapKm, branchId));
};

export const expectedOdometerReading = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, FleetVehicleIdQuery>(req);
  await assertCarReach(authContext(req), 'fleetOdometer.view', 'read', query.vehicleId);
  const expected = await fleetOdometerService.expectedReading(query.vehicleId);
  ok(res, {
    vehicleId: query.vehicleId,
    expectedReading: expected.reading,
    asOf: expected.asOf === null ? null : expected.asOf.toISOString(),
  });
};

/**
 * Every registry car's last reading (any status) — the car card's «آخر قراءة عداد». One answer
 * behind both the odometer's and the workshop's permission (`authorizeAny` on the route).
 */
export const listLatestReadings = async (req: Request, res: Response): Promise<void> => {
  // The reader's cars only — the union of the two keys the route opens on, over the ones he holds.
  const reach = fleetReadBranchesAny(authContext(req), ODOMETER_OR_WORKSHOP_KEYS);
  ok(res, await fleetOdometerService.latestReadingsOfFleet(reach));
};

/**
 * The bracket for one vehicle on one date.
 *
 * Exported from the ODOMETER module because the chain is what it answers about, and mounted on
 * two routers — the same two-doors-one-handler shape the alarm projection has. Its real audience
 * is the workshop:
 * the three maintenance dialogs ask it while somebody types a counter, and they must be able to
 * ask it under a maintenance permission rather than an odometer one, or the warning silently
 * disappears for exactly the people who type the number.
 */
export const odometerBracket = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, FleetOdometerBracketQuery>(req);
  // One car named by the query: 404 outside the reach of the keys this door opens on (A3).
  const reach = fleetReadBranchesAny(authContext(req), ODOMETER_OR_WORKSHOP_KEYS);
  if (!(await carInReach(reach, query.vehicleId))) throw new NotFoundError();
  const bracket = await fleetOdometerService.bracket(query.vehicleId, query.on);
  ok(res, {
    vehicleId: query.vehicleId,
    on: query.on.toISOString(),
    lowerBound: bracket.lowerBound,
    lowerBoundAt: bracket.lowerBoundAt === null ? null : bracket.lowerBoundAt.toISOString(),
    upperBound: bracket.upperBound,
    upperBoundAt: bracket.upperBoundAt === null ? null : bracket.upperBoundAt.toISOString(),
  });
};

export const correctOdometer = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<CorrectFleetOdometer, never, IdParam>(req);
  const ctx = authContext(req);
  await assertCarReach(
    ctx,
    'fleetOdometer.correct',
    'write',
    await fleetOdometerService.vehicleIdOf(params.id),
  );
  const { doc, vehicleCode, serviceGapKm, branchId } = await fleetOdometerService.correct(
    params.id,
    body,
    ctx.userId,
  );
  ok(res, withJoins(doc, vehicleCode, serviceGapKm, branchId));
};

export const deleteOdometer = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  const ctx = authContext(req);
  await assertCarReach(
    ctx,
    'fleetOdometer.delete',
    'write',
    await fleetOdometerService.vehicleIdOf(params.id),
  );
  await fleetOdometerService.softDelete(params.id, ctx.userId);
  noContent(res);
};
