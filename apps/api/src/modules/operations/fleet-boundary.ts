// The ONE place Operations touches Fleet — the frozen §9.4 boundary made a single, reviewable
// import surface (fleet-module-design.md §9.4: "OPS reads `fleet_duty_assignments` by date and
// attaches work orders to `assignmentId`; mission-type catalog is Fleet-owned, OPS-readable.
// Fleet never knows what the mission did.").
//
// READ-ONLY by contract: Operations resolves duty rows and vehicle codes through these exports
// and never writes a Fleet collection. Anything Operations needs beyond a read goes through a
// Fleet-owned service, never around it.
//
// Which car runs as cash, and the walk of Fleet's active cars, are Fleet's own answers, exported once
// for both crew boards by `fleet/vehicles/vehicle-kinds.ts` (docs/12-planning/atm-crew-board.md
// §5.1). This file re-exports them, and its two vehicle reads below are wrappers over them, with
// their answers unchanged.
import { type LocalizedString } from '@ecms/contracts';
import { fleetVehicleService } from '../fleet/vehicles/vehicle.service';
import { fleetVehicleRepository } from '../fleet/vehicles/vehicle.repository';
import { fleetVehicleTypeRepository } from '../fleet/vehicle-types/vehicle-type.repository';
import { fleetKindActiveVehicles, fleetVehicleFactsByIds } from '../fleet/vehicles/vehicle-kinds';

export { fleetDutyAssignmentRepository } from '../fleet/roster/duty-assignment.repository';
export { fleetVehicleRepository };
export {
  fleetKindActiveVehicles,
  fleetOperationIdsOfKind,
  fleetVehicleFactsByIds,
  type FleetKind,
  type FleetKindVehicle,
} from '../fleet/vehicles/vehicle-kinds';

/**
 * One car of the fleet as Operations offers it: its id and its code — and (Round 32) its plate and
 * its type, which name a car whose code names nothing («0», «00» …).
 */
export interface FleetVehicleOption {
  vehicleId: string;
  vehicleCode: string;
  plateNumber: string;
  typeId: string;
  /** Fleet's branch for the car — none on a row older than the rule. */
  branchId: string | null;
  /** «التشغيل» — none on a car nobody classified. */
  operationId: string | null;
}

/**
 * Round 24 — «مكان بدون سيارة دا لما ادوس عليه يجيب كل السيارات اللى مش عليها طاقم»: EVERY ACTIVE car
 * of the fleet — Fleet's own status `active` and not deleted, so never one out of service or
 * disposed (vehicle-status.ts: Fleet's three statuses). Walks Fleet's own registry list a full page
 * at a time with no scope (the crew board is organization-wide, as the roster is) — Fleet's one
 * walker (`fleetKindActiveVehicles`), mapped to the board's names. A fleet is a few hundred cars: a
 * page or three.
 */
export const fleetActiveVehicles = async (): Promise<FleetVehicleOption[]> =>
  (await fleetKindActiveVehicles()).map((car) => ({
    vehicleId: car.vehicleId,
    vehicleCode: car.code,
    plateNumber: car.plateNumber,
    typeId: car.typeId,
    branchId: car.branchId,
    operationId: car.operationId,
  }));

/**
 * Round 32 — the makes' names by id: Fleet's vehicle types («النوع»), every live one, archived
 * included (a car keeps a retired type). What names a car whose code names nothing, beside its
 * plate. A handful of rows, read once per board.
 */
export const fleetVehicleTypeNames = async (): Promise<Map<string, LocalizedString>> => {
  const types = await fleetVehicleTypeRepository.listAll();
  return new Map(types.map((type) => [String(type._id), type.name] as const));
};

/**
 * Round 24 — of these cars, the ones Fleet holds as ACTIVE (status `active`, not deleted), with
 * their codes: what the crew-board save asks of a van the roster does not have that day. A car
 * missing, deleted, out of service or disposed is simply absent from the answer. Fleet's facts
 * reader (`fleetVehicleFactsByIds`), kept where `active`.
 */
export const fleetActiveVehiclesByIds = async (
  vehicleIds: readonly string[],
): Promise<Map<string, string>> => {
  const cars = await fleetVehicleFactsByIds(vehicleIds);
  return new Map(
    [...cars.values()].filter((car) => car.active).map((car) => [car.vehicleId, car.code] as const),
  );
};

/**
 * «صيانة» on the crew board (Round 20) — which of these vehicles Fleet's workshop holds on `day`.
 *
 * A READ PORT onto Fleet's own answer, not a second derivation of it: `openVisitVehicleIds` is "the
 * single source of a vehicle's assignability" (vehicle.service.ts, owner FL-5 point 2) — the seam
 * Fleet's roster itself asks with the plan date (FR-5). A visit counts when it is open and began by
 * the end of `day`. Only this one function is exported, so Operations reads the workshop through
 * the seam and reaches nothing else of the vehicle service.
 */
export const fleetVehiclesInWorkshop = (
  vehicleIds: readonly string[],
  day: Date,
): Promise<ReadonlySet<string>> => fleetVehicleService.openVisitVehicleIds(vehicleIds, day);
