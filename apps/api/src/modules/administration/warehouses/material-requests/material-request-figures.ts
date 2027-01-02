// How many material requests await a decision, by branch, for the company-wide screens (docs/12-planning/
// executive-module-design.md §4; P6 plan §11.3). It lives in the feature because no file outside it reaches
// the requests' repository.
import { MR_APPROVAL_PENDING, type CompanyFigureReading } from '@ecms/contracts';
import { branchCounts } from '../../../../platform/company-figures';
import { statusesWhere } from '../../shared/lifecycle';
import { administrationMaterialRequestRepository as repository } from './material-request.repository';

export const materialRequestStanding = async (): Promise<CompanyFigureReading[]> => [
  branchCounts(
    'materialRequestsAwaiting',
    await repository.countBy('branchId', { status: { $in: statusesWhere(MR_APPROVAL_PENDING) } }),
  ),
];
