// How many adjustments await a decision, by the branch of the store each puts right, for the
// company-wide screens (docs/12-planning/executive-module-design.md §4; P5 plan §11.4). It lives in the
// feature because no file outside it reaches the adjustments' repository.
import { ADJ_APPROVAL_PENDING, type CompanyFigureReading } from '@ecms/contracts';
import { branchCounts } from '../../../../platform/company-figures';
import { statusesWhere } from '../../shared/lifecycle';
import { administrationStockAdjustmentRepository as repository } from './stock-adjustment.repository';

export const stockAdjustmentStanding = async (): Promise<CompanyFigureReading[]> => [
  branchCounts(
    'stockAdjustmentsAwaiting',
    await repository.countBy('branchId', { status: { $in: statusesWhere(ADJ_APPROVAL_PENDING) } }),
  ),
];
