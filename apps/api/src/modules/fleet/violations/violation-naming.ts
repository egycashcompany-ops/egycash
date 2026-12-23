// «حدد السائق» — the pure half of naming the driver of an «مجهول» fine (owner, 2026-12-14, B3).
//
// «مخالفات السائقين المجهول بس او اللى كان مجهول وهو عدله وميقدرش يعمل اى اكشن غير انه يغير اسمه
// السواق من مجهول لاى اسم». A branch user picks the driver from his branch's drivers only: the
// drivers of the fine's CAR's branch (`homeVehicleId ?? vehicleId`), by their HR branch, current or
// departed. The service reads the roster and the car's branch; these helpers only shape them, so a
// unit spec can hold the rule without a database.
import { isUnknownFleetDriver, type FleetViolationDriverChoiceDto } from '@ecms/contracts';
import { type DirectoryEmployee } from '../../../platform/directory';
import { branchInReach, type FleetBranches } from '../fleet-reach';
import { type FleetViolationDoc } from './violation.model';

/** The car a fine belongs to for the branch rule (A1): home first, then the car it is on. */
export const placementCarOf = (
  row: Pick<FleetViolationDoc, 'homeVehicleId' | 'vehicleId'>,
): string | null => {
  const car = row.homeVehicleId ?? row.vehicleId;
  return car === null || car === undefined ? null : String(car);
};

/**
 * The fines on a page that this reader may name now: «حدد السائق» on the row (B1, B5). It is the
 * naming route's own test. The fine is a «مجهول» driver fine, it has a car, and that car's branch
 * is inside the reader's `fleetViolation.nameDriver` reach. So the button never leads to a 404:
 * a full reader whose key reaches one branch gets it on that branch's fines only. Pure.
 */
export const nameableFineIds = (
  rows: readonly FleetViolationDoc[],
  branchOfCar: ReadonlyMap<string, string | null>,
  reach: FleetBranches,
): Set<string> => {
  const ids = new Set<string>();
  for (const row of rows) {
    if (row.kind !== 'driver') continue;
    const unknown = isUnknownFleetDriver({
      driverEmployeeId: row.driverEmployeeId === null ? null : String(row.driverEmployeeId),
      driverName: row.driverName ?? null,
    });
    const car = placementCarOf(row);
    if (!unknown || car === null) continue;
    const branch = branchOfCar.get(car) ?? null;
    if (branch !== null && branchInReach(reach, branch)) ids.add(String(row._id));
  }
  return ids;
};

/** The drivers of `branchId`, current or departed, by name and then code. Pure. */
export const driverChoicesFor = (
  roster: readonly DirectoryEmployee[],
  branchId: string,
): FleetViolationDriverChoiceDto[] =>
  roster
    .filter((employee) => employee.branchId === branchId)
    .map((employee) => ({
      employeeId: employee.employeeId,
      code: employee.code,
      fullNameAr: employee.fullNameAr,
      exited: employee.status === 'exited',
    }))
    .sort((a, b) => a.fullNameAr.localeCompare(b.fullNameAr, 'ar') || a.code.localeCompare(b.code));

/**
 * The name and code of each driver named on `rows`, by employee id — the «حددته أنت» rows carry
 * them, because their reader may not hold `fleetDriver.view`. A driver the roster no longer knows
 * is left out; the screen then falls back to what it has. Pure.
 */
export const namedDriverNames = (
  rows: readonly Pick<FleetViolationDoc, 'driverEmployeeId'>[],
  roster: readonly DirectoryEmployee[],
): Map<string, { fullNameAr: string; code: string }> => {
  const wanted = new Set(
    rows.flatMap((row) => (row.driverEmployeeId === null ? [] : [String(row.driverEmployeeId)])),
  );
  return new Map(
    roster
      .filter((employee) => wanted.has(employee.employeeId))
      .map((employee) => [
        employee.employeeId,
        { fullNameAr: employee.fullNameAr, code: employee.code },
      ]),
  );
};
