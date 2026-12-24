// What Fleet tells the company-wide screens (docs/12-planning/executive-module-design.md §4). Each
// figure is the Fleet dashboard's own rule, split by the branch the car stands under today.
import {
  FleetSettingKeys,
  addDaysYmd,
  cairoYmd,
  calendarDayBounds,
  ymdOf,
  ymdToUtcDate,
  type CompanyFigureKey,
  type CompanyFigureReading,
} from '@ecms/contracts';
import { branchReading, registerCompanyFigures } from '../../platform/company-figures';
import { settingsService } from '../../platform/settings';
import { fleetAccidentRepository } from './accidents/accident.repository';
import { vehicleAssignableOn } from './roster/roster-rules';
import { fleetVehicleRepository } from './vehicles/vehicle.repository';
import { fleetVehicleService } from './vehicles/vehicle.service';
import { fleetViolationRepository } from './violations/violation.repository';

/** Counts kept per car → counts per the car's branch. A record with no car is under no branch. */
const byCarBranch = async (
  key: CompanyFigureKey,
  rows: readonly { id: string | null; count: number }[],
): Promise<CompanyFigureReading> => {
  const branchOf = await fleetVehicleRepository.branchIdsByIds(
    rows.flatMap((row) => (row.id === null ? [] : [row.id])),
  );
  const counts = new Map<string | null, number>();
  for (const { id, count } of rows) {
    const branchId = id === null ? null : (branchOf.get(id) ?? null);
    counts.set(branchId, (counts.get(branchId) ?? 0) + count);
  }
  return branchReading(
    key,
    [...counts].map(([branchId, value]) => ({ branchId, value, of: null })),
  );
};

const readCars = async (now: Date): Promise<CompanyFigureReading[]> => {
  const today = cairoYmd(now);
  const [kept, active, warnDays] = await Promise.all([
    // A scrapped or sold car is history: it is not one of the cars a branch has.
    fleetVehicleRepository.countBy('branchId', { status: { $ne: 'disposed' } }),
    fleetVehicleRepository.activeLicenceFacts(),
    settingsService.resolve<number>(FleetSettingKeys.VehicleLicenseWarnDays, {
      userId: null,
      branchId: null,
    }),
  ]);
  const inWorkshop = await fleetVehicleService.openVisitVehicleIds(
    active.map((car) => String(car._id)),
    ymdToUtcDate(today),
  );
  const lastDue = addDaysYmd(today, warnDays);
  const rows = new Map(
    kept.map((row): [string | null, { available: number; due: number; all: number }] => [
      row.id,
      { available: 0, due: 0, all: row.count },
    ]),
  );
  for (const car of active) {
    const row = rows.get(car.branchId == null ? null : String(car.branchId));
    if (row === undefined) continue;
    if (vehicleAssignableOn(car, inWorkshop.has(String(car._id)), today)) row.available += 1;
    // Lapsed already, or lapsing inside the dashboard's own warning window.
    if (car.licenseExpiresAt != null && ymdOf(car.licenseExpiresAt) <= lastDue) row.due += 1;
  }
  return [
    branchReading(
      'vehiclesAvailable',
      [...rows].map(([branchId, row]) => ({ branchId, value: row.available, of: row.all })),
    ),
    branchReading(
      'vehicleLicencesDue',
      [...rows].map(([branchId, row]) => ({ branchId, value: row.due, of: null })),
    ),
  ];
};

export const registerFleetCompanyFigures = (): void => {
  registerCompanyFigures({
    moduleId: 'fleet',
    keys: ['vehiclesAvailable', 'vehicleLicencesDue'],
    read: ({ now }) => readCars(now),
  });
  registerCompanyFigures({
    moduleId: 'fleet',
    keys: ['accidents', 'trafficViolations'],
    read: async ({ from, to }) => {
      const days = calendarDayBounds(from, to);
      const range = { $gte: days.from, $lte: days.before };
      const [accidents, violations] = await Promise.all([
        fleetAccidentRepository.countBy('vehicleId', { occurredAt: range }),
        // The drivers' fines, which have a day. A car's yearly statement has only its year.
        fleetViolationRepository.countBy('vehicleId', { kind: 'driver', date: range }),
      ]);
      return Promise.all([
        byCarBranch('accidents', accidents),
        byCarBranch('trafficViolations', violations),
      ]);
    },
  });
};
