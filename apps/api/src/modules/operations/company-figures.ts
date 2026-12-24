// What Operations tells the company-wide screens (docs/12-planning/executive-module-design.md §4).
//
// A SHIPMENT'S BRANCH IS ITS CAR'S. A shipment names bank branches only, never one of ours, so it
// is counted under the branch of the car that carries it (owner, 2026-12-23: «احسب الشحنة على فرع
// السيارة») — the car's branch as it stands today, which is the only one a car has on file. The car
// is the one the day board prints on the row (`crewLegOf`). A shipment with no car yet is counted
// in the company's total and under no branch.
import {
  addDaysYmd,
  isOperationsShipmentDeliveredToBank,
  ymdOf,
  ymdToUtcDate,
  type CompanyFigureBranch,
} from '@ecms/contracts';
import {
  branchReading,
  companyReading,
  registerCompanyFigureSeries,
  registerCompanyFigures,
  type CompanyFigureDay,
  type CompanyFiguresWindow,
} from '../../platform/company-figures';
import { fleetVehicleRepository } from './fleet-boundary';
import { operationsReportService } from './reports/report.service';
import { legDeliveredAt } from './shipments/delivered';
import { crewLegOf, deliveryLegOf } from './shipments/secured-stage';
import { operationsShipmentAssignmentRepository } from './shipments/shipment-assignment.repository';
import {
  operationsShipmentRepository,
  type OperationsShipmentFacts,
} from './shipments/shipment.repository';

interface CountedShipment {
  /** The board day it stands on. */
  day: string;
  branchId: string | null;
  hasVehicle: boolean;
  delivered: boolean;
}

/** The day whose board a shipment is on: a daily run's collection, a secured one's delivery. */
const boardDayOf = (shipment: OperationsShipmentFacts): string =>
  ymdOf(
    shipment.shipmentType === 'secured'
      ? (shipment.deliveryDate ?? shipment.collectionDate)
      : shipment.collectionDate,
  );

/** The day boards' rows over the period, each with its car's branch and whether it arrived. */
const countedShipments = async (window: CompanyFiguresWindow): Promise<CountedShipment[]> => {
  const shipments = await operationsShipmentRepository.boardFactsInRange(
    ymdToUtcDate(window.from),
    ymdToUtcDate(addDaysYmd(window.to, 1)),
  );
  const legs = new Map(
    (
      await operationsShipmentAssignmentRepository.findByShipments(
        shipments.map((shipment) => String(shipment._id)),
      )
    ).map((leg) => [`${String(leg.shipmentId)}:${leg.leg}`, leg]),
  );
  const vehicleOf = (shipment: OperationsShipmentFacts): string | null => {
    const leg = legs.get(
      `${String(shipment._id)}:${crewLegOf(shipment.shipmentType, shipment.status)}`,
    );
    return leg?.vehicleId == null ? null : String(leg.vehicleId);
  };
  const vehicleIds = new Set(shipments.map(vehicleOf).filter((id) => id !== null));
  const branchOf = await fleetVehicleRepository.branchIdsByIds([...vehicleIds]);

  return shipments.map((shipment) => {
    const vehicleId = vehicleOf(shipment);
    // The day board's own «تم التسليم»: the desk closed it, or its captain delivered it.
    const captainDeliveredAt = legDeliveredAt(
      legs.get(`${String(shipment._id)}:${deliveryLegOf(shipment.shipmentType)}`),
    );
    return {
      day: boardDayOf(shipment),
      branchId: vehicleId === null ? null : (branchOf.get(vehicleId) ?? null),
      hasVehicle: vehicleId !== null,
      delivered:
        shipment.status === 'completed' ||
        isOperationsShipmentDeliveredToBank({
          shipmentType: shipment.shipmentType,
          status: shipment.status,
          captainDeliveredAt,
        }),
    };
  });
};

/** Pure: planned and delivered per branch. */
export const deliveredByBranch = (
  rows: readonly Pick<CountedShipment, 'branchId' | 'delivered'>[],
): CompanyFigureBranch[] => {
  const byBranch = new Map<string | null, { value: number; of: number }>();
  for (const row of rows) {
    const at = byBranch.get(row.branchId) ?? { value: 0, of: 0 };
    byBranch.set(row.branchId, { value: at.value + (row.delivered ? 1 : 0), of: at.of + 1 });
  }
  return [...byBranch].map(([branchId, counts]) => ({ branchId, ...counts }));
};

/** Pure: delivered per board day and branch, every day of the window present. */
export const deliveredByDay = (
  rows: readonly CountedShipment[],
  window: Pick<CompanyFiguresWindow, 'from' | 'to'>,
): CompanyFigureDay[] => {
  const days = new Map<string, Map<string | null, number>>();
  for (let day = window.from; day <= window.to; day = addDaysYmd(day, 1)) days.set(day, new Map());
  for (const row of rows) {
    const day = days.get(row.day);
    if (day === undefined || !row.delivered) continue;
    day.set(row.branchId, (day.get(row.branchId) ?? 0) + 1);
  }
  return [...days].map(([day, branches]) => ({
    day,
    byBranch: [...branches].map(([branchId, value]) => ({ branchId, value })),
  }));
};

export const registerOperationsCompanyFigures = (): void => {
  registerCompanyFigures({
    moduleId: 'operations',
    keys: ['shipmentsDelivered', 'shipmentsWithoutVehicle'],
    read: async (window) => {
      const rows = await countedShipments(window);
      return [
        branchReading('shipmentsDelivered', deliveredByBranch(rows)),
        companyReading('shipmentsWithoutVehicle', rows.filter((row) => !row.hasVehicle).length),
      ];
    },
  });
  registerCompanyFigureSeries('shipmentsDelivered', async (window) =>
    deliveredByDay(await countedShipments(window), window),
  );
  registerCompanyFigures({
    moduleId: 'operations',
    keys: ['vaultShipments', 'vaultHeld'],
    // «تقرير الخزينة»'s own total, so the figure and the report behind it are one number.
    read: async ({ now }) => {
      const { grandTotal } = await operationsReportService.vaultHeldReport(now);
      return [
        companyReading('vaultShipments', grandTotal.shipmentCount),
        {
          ...companyReading('vaultHeld', grandTotal.shipmentCount),
          money: grandTotal.currencies
            .map(({ currencyName, amount }) => ({ currency: currencyName, amount }))
            .sort((a, b) => b.amount - a.amount),
        },
      ];
    },
  });
};
