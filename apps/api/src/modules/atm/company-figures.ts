// What ATM tells the company-wide screens (docs/12-planning/executive-module-design.md §4).
//
// Every row is counted under the branch ATM files it as: a branch linked to another («أكتوبر» works
// as «المهندسين») is counted with the one it works as, its older rows included, and said to be.
import { type QueryFilter } from 'mongoose';
import {
  type CompanyFigureBranch,
  type CompanyFigureKey,
  type CompanyFigureReading,
} from '@ecms/contracts';
import {
  branchReading,
  registerCompanyFigures,
  type CompanyFiguresWindow,
} from '../../platform/company-figures';
import { atmMachineRepository } from './machines/machine.repository';
import { atmMaintenanceRepository } from './maintenances/maintenance.repository';
import { atmReplenishmentRepository } from './replenishments/replenishment.repository';
import { linkedBranchOf, loadAtmBranchLinks } from './shared/atm-context';
import { cairoDayRange } from './shared/cairo-time';
import {
  openBoardPredicate,
  type AtmOperationLogFields,
  type AtmOperationLogRepository,
} from './shared/operation-log.repository';

type Counts = { id: string | null; count: number }[];
type Links = ReadonlyMap<string, string>;

/** Pure: counts folded onto the branch each is filed as; `of` given makes the figure a rate. */
export const foldedReading = (
  key: CompanyFigureKey,
  links: Links,
  counts: Counts,
  of?: Counts,
): CompanyFigureReading => {
  const at = new Map<string | null, CompanyFigureBranch>();
  const row = (id: string | null): CompanyFigureBranch => {
    const branchId = id === null ? null : linkedBranchOf(links, id);
    const found = at.get(branchId) ?? { branchId, value: 0, of: of === undefined ? null : 0 };
    at.set(branchId, found);
    return found;
  };
  for (const { id, count } of counts) row(id).value += count;
  for (const { id, count } of of ?? []) {
    const branch = row(id);
    branch.of = (branch.of ?? 0) + count;
  }
  return {
    ...branchReading(key, [...at.values()]),
    filedUnder: [...links].map(([branchId, into]) => ({ branchId, into })),
  };
};

/**
 * Opened in the period, and how many of those are closed — the daily report's definition
 * (`countsByBankForDay`), split by branch instead of by bank.
 */
const doneOfOpened = async <T extends AtmOperationLogFields>(
  key: CompanyFigureKey,
  repository: AtmOperationLogRepository<T>,
  links: Links,
  { from, to }: CompanyFiguresWindow,
): Promise<CompanyFigureReading> => {
  const openedAt = { $gte: cairoDayRange(from).start, $lt: cairoDayRange(to).end };
  const [opened, closed] = await Promise.all([
    repository.countBy('branchId', { openedAt } as QueryFilter<T>),
    repository.countBy('branchId', { openedAt, closedAt: { $ne: null } } as QueryFilter<T>),
  ]);
  return foldedReading(key, links, closed, opened);
};

export const registerAtmCompanyFigures = (): void => {
  registerCompanyFigures({
    moduleId: 'atm',
    keys: ['atmReplenished', 'atmMaintenanceDone'],
    read: async (window) => {
      const links = await loadAtmBranchLinks();
      return Promise.all([
        doneOfOpened('atmReplenished', atmReplenishmentRepository, links, window),
        doneOfOpened('atmMaintenanceDone', atmMaintenanceRepository, links, window),
      ]);
    },
  });
  registerCompanyFigures({
    moduleId: 'atm',
    keys: ['atmMaintenanceOpen', 'atmMachines'],
    read: async ({ now }) => {
      const links = await loadAtmBranchLinks();
      const [open, machines] = await Promise.all([
        // The open board's own rows, not every row never closed: the board leaves the old ones out.
        atmMaintenanceRepository.countBy('branchId', openBoardPredicate(now)),
        atmMachineRepository.countBy('branchId', { isActive: true }),
      ]);
      return [
        foldedReading('atmMaintenanceOpen', links, open),
        foldedReading('atmMachines', links, machines),
      ];
    },
  });
};
