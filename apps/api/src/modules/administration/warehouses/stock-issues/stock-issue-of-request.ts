// The issues of one request, as its own page lists them (P6 plan §4.1, §6.6): for whoever reads or decides the
// request, who need no key of issues. The request is found as its record finds it, and is otherwise answered
// as one that does not exist.
//
// AN ISSUE OUT OF REACH TELLS MORE HERE THAN ELSEWHERE. The register leaves it out. Whoever reads a request is
// owed what became of it, so here an issue says who wrote it, for whom, what of each line and its day, and
// holds back its id alone. What the store holds is told to nobody by it (§1.3 item 8).
import type { AdministrationRequestStockIssueDto } from '@ecms/contracts';
import { directoryProfileService } from '../../../../platform/directory';
import { NotFoundError } from '../../../../shared/errors';
import type { AuthContext } from '../../../../shared/types';
import { findsBranchOf } from '../../shared/branch-scope';
import { materialRequestWithin } from '../material-requests/index';
import { VIEW } from './stock-issue-lifecycle';
import { issueOnRequestOf } from './stock-issue-rules';
import { administrationStockIssueRepository as repository } from './stock-issue.repository';

/** The drafts and the posted issues of a request, the first begun first; none of those cancelled. */
export const issuesOfRequest = async (
  materialRequestId: string,
  ctx: AuthContext,
): Promise<AdministrationRequestStockIssueDto[]> => {
  if ((await materialRequestWithin(materialRequestId, ctx)) === null) {
    throw new NotFoundError('material request not found');
  }
  const refs = await repository.standingOn(materialRequestId);
  const writers = await directoryProfileService.resolve(
    refs.map(({ createdBy }) => String(createdBy)),
  );
  const opens = findsBranchOf(ctx, VIEW);
  return refs.map((ref) => issueOnRequestOf(ref, writers, opens(ref.branchId)));
};
