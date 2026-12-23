// How many requests stand where, by branch, for the company-wide screens
// (docs/12-planning/executive-module-design.md §4). It lives in the feature because no file outside
// it reaches the requests' repository.
import { addDaysYmd, cairoDayStart, type CompanyFigureReading } from '@ecms/contracts';
import { branchCounts, type CompanyFiguresWindow } from '../../../../platform/company-figures';
import { administrationPurchaseRequestRepository as repository } from './purchase-request.repository';

export const purchaseRequestStanding = async (): Promise<CompanyFigureReading[]> => {
  const [awaiting, sourcing] = await Promise.all([
    repository.countBy('branchId', { status: 'pendingApproval' }),
    // The awaiting-sourcing queue: approved, and not ordered in full.
    repository.countBy('branchId', {
      status: 'approved',
      orderStatus: { $in: ['notOrdered', 'partiallyOrdered'] },
    }),
  ]);
  return [
    branchCounts('purchaseRequestsAwaiting', awaiting),
    branchCounts('purchaseRequestsSourcing', sourcing),
  ];
};

export const purchaseRequestsSubmitted = async ({
  from,
  to,
}: CompanyFiguresWindow): Promise<CompanyFigureReading[]> => [
  branchCounts(
    'purchaseRequestsSubmitted',
    await repository.countBy('branchId', {
      submittedAt: { $gte: cairoDayStart(from), $lt: cairoDayStart(addDaysYmd(to, 1)) },
    }),
  ),
];
