// «تصدير الإضافي» — the period's count per driver, folded from the database's (driver, «التمام»)
// groups. Pure, so the order and the arithmetic are pinned without a database.
import { type FleetDriverExtraSummaryRowDto } from '@ecms/contracts';

/** One `$group` row: how many extra shifts one driver worked under one «التمام». */
export interface DriverExtraGroup {
  employeeId: string;
  dutyId: string;
  count: number;
}

/** Ids compared as strings — the tie-break, so the same period exports in the same order. */
const idOrder = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * One row per driver who had at least one: the total, and the split by «التمام». A driver with no
 * extra shift in the period has no group and so no row — the export lists who worked one.
 */
export const foldDriverExtraGroups = (
  groups: readonly DriverExtraGroup[],
): { total: number; rows: FleetDriverExtraSummaryRowDto[] } => {
  const drivers = new Map<string, Map<string, number>>();
  let total = 0;
  for (const group of groups) {
    const duties = drivers.get(group.employeeId) ?? new Map<string, number>();
    duties.set(group.dutyId, (duties.get(group.dutyId) ?? 0) + group.count);
    drivers.set(group.employeeId, duties);
    total += group.count;
  }
  const rows = [...drivers].map(([employeeId, duties]) => {
    const byDuty = [...duties]
      .map(([dutyId, count]) => ({ dutyId, count }))
      .sort((a, b) => b.count - a.count || idOrder(a.dutyId, b.dutyId));
    return { employeeId, count: byDuty.reduce((sum, duty) => sum + duty.count, 0), byDuty };
  });
  return {
    total,
    rows: rows.sort((a, b) => b.count - a.count || idOrder(a.employeeId, b.employeeId)),
  };
};
