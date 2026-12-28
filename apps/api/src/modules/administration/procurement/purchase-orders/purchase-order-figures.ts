// How many orders await a decision, by the branch each belongs to, for the company-wide screens
// (docs/12-planning/executive-module-design.md §4; P4 plan §11.4). It lives in the feature because no
// file outside it reaches the orders' repository.
import { PO_APPROVAL_PENDING, type CompanyFigureReading } from '@ecms/contracts';
import { branchCounts } from '../../../../platform/company-figures';
import { statusesWhere } from '../../shared/lifecycle';
import { administrationPurchaseOrderRepository as repository } from './purchase-order.repository';

export const purchaseOrderStanding = async (): Promise<CompanyFigureReading[]> => [
  branchCounts(
    'purchaseOrdersAwaiting',
    await repository.countBy('branchId', { status: { $in: statusesWhere(PO_APPROVAL_PENDING) } }),
  ),
];
