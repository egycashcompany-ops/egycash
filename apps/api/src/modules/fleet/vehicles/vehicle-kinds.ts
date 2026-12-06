// Fleet's export for the crew boards (docs/12-planning/atm-crew-board.md §5.1, R-3): which cars run
// as cash and which as ATM, by Fleet's «التشغيل», and the ONE walker of Fleet's active cars and the
// ONE reader of named cars' facts that both boards use. Operations reads it through
// `operations/fleet-boundary.ts`; neither board copies the rule.
//
// «التشغيل» is `vehicle.operationId` (nullable), pointing at a Fleet catalog item of kind
// `operation`. Which items are cash and which ATM is Fleet's own name test (`operationKind`,
// dashboard-kinds.ts) — the test Fleet's dashboard already counts cash and ATM vans with. It is a
// SUBSTRING test, and its over-inclusion is Fleet's as it stands: «نقل موظفين» reads as cash, «نقل
// ATM» as cash too («نقل» is tested before «ATM»), English "Treatment" as ATM.
//
// READ functions only, and no data scope: the boards decide which branches a caller reaches; this
// file answers facts about the fleet, the way `it/fleet-boundary.ts` walks the same list.
import { MAX_PAGE_SIZE } from '@ecms/contracts';
import { Types, type FilterQuery } from 'mongoose';
import { fleetCatalogItemRepository } from '../catalogs/catalog-item.repository';
import { idsOfKind, operationKind, type FleetKind } from '../dashboard/dashboard-kinds';
import { type FleetVehicleDoc } from './vehicle.model';
import { fleetVehicleRepository } from './vehicle.repository';

export type { FleetKind } from '../dashboard/dashboard-kinds';

/** One car as the boards read it. */
export interface FleetKindVehicle {
  vehicleId: string;
  code: string;
  plateNumber: string;
  typeId: string;
  /** Required on create; a row older than the rule may still hold none. */
  branchId: string | null;
  /** «التشغيل» — none on a car nobody classified. */
  operationId: string | null;
  /** Fleet's status `active` and not deleted. */
  active: boolean;
}

const toKindVehicle = (car: FleetVehicleDoc): FleetKindVehicle => ({
  vehicleId: String(car._id),
  code: car.code,
  plateNumber: car.plateNumber,
  typeId: String(car.typeId),
  // `== null`, not `=== null`: a `.lean()` row hands an absent field back as `undefined`.
  branchId: car.branchId == null ? null : String(car.branchId),
  operationId: car.operationId == null ? null : String(car.operationId),
  active: car.status === 'active' && !car.isDeleted,
});

/** Ids as the query takes them; an id that is not one names no car. */
const objectIds = (ids: readonly string[]): Types.ObjectId[] =>
  ids.filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id));

/**
 * The «التشغيل» items Fleet counts as `kind`: `operationKind` over every live item of kind
 * `operation` (`listKind`), ARCHIVED items included — a car keeps a retired operation, and an
 * archived operation still says what the car runs as.
 */
export const fleetOperationIdsOfKind = async (kind: FleetKind): Promise<string[]> => {
  const operations = await fleetCatalogItemRepository.listKind('operation');
  return idsOfKind(operations, kind, operationKind);
};

/**
 * THE walker: every active, non-deleted car, in Fleet's code order (`listVehicles` with `sortBy:
 * 'code'`), a full page at a time. `operationIds` / `branchIds` narrow it in the query
 * (`ix_operation`); an empty list of either matches no car, so it answers [] without a read.
 */
export const fleetKindActiveVehicles = async (
  filter: { operationIds?: readonly string[]; branchIds?: readonly string[] } = {},
): Promise<FleetKindVehicle[]> => {
  const where: FilterQuery<FleetVehicleDoc> = { status: 'active' };
  if (filter.operationIds !== undefined) {
    const ids = objectIds(filter.operationIds);
    if (ids.length === 0) return [];
    where.operationId = { $in: ids };
  }
  if (filter.branchIds !== undefined) {
    const ids = objectIds(filter.branchIds);
    if (ids.length === 0) return [];
    where.branchId = { $in: ids };
  }
  const cars: FleetKindVehicle[] = [];
  let page = 1;
  let totalPages = 1;
  do {
    const result = await fleetVehicleRepository.listVehicles({
      filter: where,
      page,
      pageSize: MAX_PAGE_SIZE,
      sortBy: 'code',
      sortDir: 'asc',
    });
    for (const car of result.items) cars.push(toKindVehicle(car));
    totalPages = result.meta.totalPages;
    page += 1;
  } while (page <= totalPages);
  return cars;
};

/**
 * These cars' facts in ONE read (`findByIdsSystem`), deleted and inactive ones included (`active:
 * false`) — what a save asks of the vans it is sent. An id Fleet does not know is absent.
 */
export const fleetVehicleFactsByIds = async (
  vehicleIds: readonly string[],
): Promise<Map<string, FleetKindVehicle>> => {
  const cars = await fleetVehicleRepository.findByIdsSystem(vehicleIds);
  return new Map(cars.map((car) => [String(car._id), toKindVehicle(car)] as const));
};
