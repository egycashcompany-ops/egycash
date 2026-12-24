// What Administrative Affairs tells the company-wide screens (docs/12-planning/
// executive-module-design.md §4): how many of each, and no amount. A purchase request holds none; an
// order does, and what the orders come to is told nowhere but on their own screens (P4 plan §11.4).
import { companyReading, registerCompanyFigures } from '../../platform/company-figures';
import { purchaseOrderStanding } from './procurement/purchase-orders/purchase-order-figures';
import {
  purchaseRequestsSubmitted,
  purchaseRequestStanding,
} from './procurement/purchase-requests/purchase-request-figures';
import { administrationSupplierRepository } from './procurement/suppliers/supplier.repository';

export const registerAdministrationCompanyFigures = (): void => {
  registerCompanyFigures({
    moduleId: 'administration',
    keys: [
      'purchaseRequestsAwaiting',
      'purchaseRequestsSourcing',
      'purchaseOrdersAwaiting',
      'suppliersActive',
    ],
    read: async () => {
      const [requests, orders, suppliers] = await Promise.all([
        purchaseRequestStanding(),
        purchaseOrderStanding(),
        administrationSupplierRepository.count({ isActive: true }),
      ]);
      return [...requests, ...orders, companyReading('suppliersActive', suppliers)];
    },
  });
  registerCompanyFigures({
    moduleId: 'administration',
    keys: ['purchaseRequestsSubmitted'],
    read: purchaseRequestsSubmitted,
  });
};
