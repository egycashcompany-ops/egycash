// What IT tells the company-wide screens (docs/12-planning/executive-module-design.md §4).
import { type CompanyFigureKey, type CompanyFigureReading } from '@ecms/contracts';
import { branchCounts, registerCompanyFigures } from '../../platform/company-figures';
import { itAssetRepository } from './assets/asset.repository';
import { itTicketRepository } from './tickets/ticket.repository';

export const registerItCompanyFigures = (): void => {
  registerCompanyFigures({
    moduleId: 'it',
    keys: ['itTicketsOpen'],
    // The tickets screen's «مفتوحة»: whatever is not settled yet, one on hold included.
    read: async () => [
      branchCounts(
        'itTicketsOpen',
        await itTicketRepository.countBy('branchId', {
          status: { $in: ['open', 'inProgress', 'onHold'] },
        }),
      ),
    ],
  });
  registerCompanyFigures({
    moduleId: 'it',
    keys: ['itAssetsAssigned', 'itAssetsInStock', 'itAssetsUnderMaintenance'],
    read: () => {
      const inStatus = async (
        key: CompanyFigureKey,
        status: 'assigned' | 'inStock' | 'underMaintenance',
      ): Promise<CompanyFigureReading> =>
        branchCounts(key, await itAssetRepository.countBy('branchId', { status }));
      return Promise.all([
        inStatus('itAssetsAssigned', 'assigned'),
        inStatus('itAssetsInStock', 'inStock'),
        inStatus('itAssetsUnderMaintenance', 'underMaintenance'),
      ]);
    },
  });
};
