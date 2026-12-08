// The ONE place ATM touches Fleet (docs/12-planning/atm-crew-board.md §5.3, §2.3). The crew board
// «لوحة تشغيلة الصراف الآلي» needs Fleet's ATM vans — A4 «العربيات اللى تظهر اللى هى متعينه ATM
// فقط» — and the day's roster, workshop and van names; nothing else of Fleet's.
//
// READ functions only, built on Fleet's own exports — no repository is exported, so ATM holds no
// Fleet write method at all (the IT shape, it/fleet-boundary.ts). Which car runs as ATM is Fleet's
// answer (`vehicle-kinds.ts`, Q-class «مش الحركة فى داتا بتاعت العربيات كلها واقدر افلتر نقل اموال
// ولا ATM»), never a copy of its rule. An ESLint `no-restricted-imports` block makes this file the
// only one under `modules/atm/` that may import from `modules/fleet`.
//
// No function applies a data scope: the board decides which branches a caller reaches
// (crew/crew-branch.ts) and passes them in.
import { type LocalizedString } from '@ecms/contracts';
import { fleetDutyAssignmentRepository } from '../fleet/roster/duty-assignment.repository';
import { fleetVehicleTypeRepository } from '../fleet/vehicle-types/vehicle-type.repository';
import { fleetVehicleService } from '../fleet/vehicles/vehicle.service';
import {
  fleetKindActiveVehicles,
  fleetOperationIdsOfKind,
  fleetVehicleFactsByIds,
  type FleetKindVehicle,
} from '../fleet/vehicles/vehicle-kinds';

export type { FleetKindVehicle };

/** The «التشغيل» items Fleet reads as ATM (D8) — archived ones included. */
export const atmOperationIds = (): Promise<string[]> => fleetOperationIdsOfKind('atm');

/** The active vans of these branches running these operations, in Fleet's code order. */
export const atmVans = (
  branchIds: readonly string[],
  operationIds: readonly string[],
): Promise<FleetKindVehicle[]> => fleetKindActiveVehicles({ operationIds, branchIds });

/** These cars' facts in one read — deleted and inactive ones included (`active: false`). */
export const vanFacts = (ids: readonly string[]): Promise<Map<string, FleetKindVehicle>> =>
  fleetVehicleFactsByIds(ids);

/** One duty row of Fleet's roster («تعيين السيارات») — plain values, never the document. */
export interface AtmDutyRow {
  vehicleId: string;
  dutyAssignmentId: string;
  driverEmployeeIds: string[];
}

/**
 * Fleet's roster for one day (`day` = the Cairo date at UTC midnight, the stamp the roster writes).
 * `!= null`: a `.lean()` row hands an absent driver back as `undefined`.
 */
export const dutyRowsOn = async (day: Date): Promise<AtmDutyRow[]> =>
  (await fleetDutyAssignmentRepository.findForDate(day)).map((duty) => ({
    vehicleId: String(duty.vehicleId),
    dutyAssignmentId: String(duty._id),
    driverEmployeeIds: [duty.driver1EmployeeId, duty.driver2EmployeeId]
      .filter((id) => id != null)
      .map(String),
  }));

/** Which of these vans Fleet's workshop holds on `day` — Fleet's own seam (`openVisitVehicleIds`). */
export const vansInWorkshop = (ids: readonly string[], day: Date): Promise<ReadonlySet<string>> =>
  fleetVehicleService.openVisitVehicleIds(ids, day);

/** Fleet's vehicle types («النوع») by id, archived included — what names an uncoded van. */
export const vehicleTypeNames = async (): Promise<Map<string, LocalizedString>> =>
  new Map(
    (await fleetVehicleTypeRepository.listAll()).map(
      (type) => [String(type._id), type.name] as const,
    ),
  );
