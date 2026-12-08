// Round 32 — the van pickers and the cars whose Fleet code names nothing.
//
// THE OWNER, on «لوحة التشغيلة»'s «بدون سيارة» and «الطاقم الثابت»'s «إضافة سيارة», both opening on
// «0», «00», «000», «0000», «00000»: «دى مشكلة بيظهر عربيات ايه الاصفار دى».
//
// Those codes were typed by hand in Fleet's registry for cars that had no Fleet code yet (no legacy
// export the go-live import read holds one — see `operations-vehicle-codes.ts` in the contracts for
// the evidence), each one zero longer because the last was taken. Fleet requires a plate, unique, on
// every car, so such a car is named by its PLATE: the lists put it last, under its own heading, by
// its plate and its make. One whose plate names nothing either cannot be told from the next: left
// out of the lists and counted, to be put right in «الحركة» → «السيارات». Fleet's data is never
// written here.
//
// `NamedVehicle`, `uncodedOf` and `isUnidentified` moved unchanged to `@ecms/contracts`
// (operations-vehicle-codes.ts, beside `vehicleCodeNamesNothing`) so the ATM crew board names its
// cars alike (docs/12-planning/atm-crew-board.md §8.3); they are re-exported here, so their callers
// read them where they always did.
import {
  compareVehicleCodesNaturally,
  compareVehiclesForPicker,
  type OperationsUncodedVehicleDto,
} from '@ecms/contracts';

export { isUnidentified, uncodedOf, type NamedVehicle } from '@ecms/contracts';

/** Codes naturally — 61, 101, 150 … — a code that names nothing last (the contracts' rule). */
export const byVehicleCodeNaturally = (a: string, b: string): number =>
  compareVehicleCodesNaturally(a, b);

/**
 * Round 32 critic — two cars as a picker lists them: by code naturally, and two whose codes both
 * name nothing by their PLATE (`compareVehiclesForPicker`) — never by their count of zeros.
 */
export const byCarForPicker = (
  a: { vehicleCode: string; uncoded: OperationsUncodedVehicleDto | null },
  b: { vehicleCode: string; uncoded: OperationsUncodedVehicleDto | null },
): number =>
  compareVehiclesForPicker(
    { vehicleCode: a.vehicleCode, plateNumber: a.uncoded?.plateNumber ?? null },
    { vehicleCode: b.vehicleCode, plateNumber: b.uncoded?.plateNumber ?? null },
  );
