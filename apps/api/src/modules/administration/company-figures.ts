// What Administrative Affairs tells the company-wide screens (docs/12-planning/
// executive-module-design.md §4): how many of each, and no amount. A request of either kind holds none,
// nor does a stock adjustment; an order does, and no figure adds them up (P4 plan §11.4): one order's total
// is on management's list of what waits, for whoever may open it.
import { companyReading, registerCompanyFigures } from '../../platform/company-figures';
import { purchaseOrderStanding } from './procurement/purchase-orders/purchase-order-figures';
import {
  purchaseRequestsSubmitted,
  purchaseRequestStanding,
} from './procurement/purchase-requests/purchase-request-figures';
import { administrationSupplierRepository } from './procurement/suppliers/supplier.repository';
import { materialRequestStanding } from './warehouses/material-requests/material-request-figures';
import { stockAdjustmentStanding } from './warehouses/stock-adjustments/stock-adjustment-figures';

export const registerAdministrationCompanyFigures = (): void => {
  registerCompanyFigures({
    moduleId: 'administration',
    keys: [
      'purchaseRequestsAwaiting',
      'purchaseRequestsSourcing',
      'purchaseOrdersAwaiting',
      'stockAdjustmentsAwaiting',
      'materialRequestsAwaiting',
      'suppliersActive',
    ],
    read: async () => {
      const [requests, orders, adjustments, materials, suppliers] = await Promise.all([
        purchaseRequestStanding(),
        purchaseOrderStanding(),
        stockAdjustmentStanding(),
        materialRequestStanding(),
        administrationSupplierRepository.count({ isActive: true }),
      ]);
      return [
        ...requests,
        ...orders,
        ...adjustments,
        ...materials,
        companyReading('suppliersActive', suppliers),
      ];
    },
  });
  registerCompanyFigures({
    moduleId: 'administration',
    keys: ['purchaseRequestsSubmitted'],
    read: purchaseRequestsSubmitted,
  });
};
