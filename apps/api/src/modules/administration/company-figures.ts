// What Administrative Affairs tells the company-wide screens (docs/12-planning/
// executive-module-design.md §4). A purchase request holds no amount, so none is told.
import { companyReading, registerCompanyFigures } from '../../platform/company-figures';
import {
  purchaseRequestsSubmitted,
  purchaseRequestStanding,
} from './procurement/purchase-requests/purchase-request-figures';
import { administrationSupplierRepository } from './procurement/suppliers/supplier.repository';

export const registerAdministrationCompanyFigures = (): void => {
  registerCompanyFigures({
    moduleId: 'administration',
    keys: ['purchaseRequestsAwaiting', 'purchaseRequestsSourcing', 'suppliersActive'],
    read: async () => {
      const [requests, suppliers] = await Promise.all([
        purchaseRequestStanding(),
        administrationSupplierRepository.count({ isActive: true }),
      ]);
      return [...requests, companyReading('suppliersActive', suppliers)];
    },
  });
  registerCompanyFigures({
    moduleId: 'administration',
    keys: ['purchaseRequestsSubmitted'],
    read: purchaseRequestsSubmitted,
  });
};
