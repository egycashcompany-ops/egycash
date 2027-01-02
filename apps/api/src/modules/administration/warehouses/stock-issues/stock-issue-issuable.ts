// What is left to issue of one request (P6 plan §4.1): what an issue of it starts from, for whoever writes
// issues in its store's branch, whatever department asked. What the store holds is said beside each line, for
// the keeper decides by it what the shelf can give (§1.3 item 8).
import {
  MR_ISSUABLE,
  type AdministrationIssuableLinesDto,
  type AdministrationIssuableLinesQuery,
  type AdministrationStockIssueDraftRefDto,
} from '@ecms/contracts';
import { directoryProfileService } from '../../../../platform/directory';
import { NotFoundError } from '../../../../shared/errors';
import { type AuthContext } from '../../../../shared/types';
import { administrationPeopleService, peopleScopesOf } from '../../people/index';
import { grantsOver } from '../../shared/branch-scope';
import { draftRefOf } from '../../shared/draft-refs';
import {
  leftToIssueOf,
  materialRequestForIssue,
  type AdministrationMaterialRequestDoc,
} from '../material-requests/index';
import { onHandOf } from '../stock/index';
import { CREATE } from './stock-issue-lifecycle';
import { administrationStockIssueRepository as repository } from './stock-issue.repository';

type RequestLine = AdministrationMaterialRequestDoc['lines'][number];

/** What an issue of one request starts from. */
export interface IssuableRequest {
  request: AdministrationMaterialRequestDoc;
  /** Whom the recipient's box starts with. */
  requester: AdministrationIssuableLinesDto['requester'];
  /** The lines with something left, in the request's order; none when it is not to be issued now. */
  lines: { line: RequestLine; leftQty: number; onHandQty: number }[];
  drafts: AdministrationStockIssueDraftRefDto[];
}

/** Whoever asked, while they work here and the writer's own box would offer them. */
const requesterOffered = async (
  { requesterEmployeeId }: AdministrationMaterialRequestDoc,
  ctx: AuthContext,
): Promise<AdministrationIssuableLinesDto['requester']> => {
  const person = await administrationPeopleService.within(
    String(requesterEmployeeId),
    peopleScopesOf(ctx, 'stockIssue'),
  );
  return person === null || person.status === 'exited'
    ? null
    : { employeeId: person.employeeId, name: person.fullNameAr };
};

export const issuableLinesOf = async (
  { materialRequestId }: AdministrationIssuableLinesQuery,
  ctx: AuthContext,
): Promise<IssuableRequest> => {
  const request = await materialRequestForIssue(materialRequestId);
  // As an issue of it would be found: by the key over the store's branch, under the top bar's choice.
  if (request === null || !grantsOver(ctx, String(request.branchId)).reaches(CREATE)) {
    throw new NotFoundError('material request not found');
  }
  const left = leftToIssueOf(request);
  const open = request.lines.filter((line) => (left.get(String(line._id)) ?? 0) > 0);
  const [requester, onHand, drafts] = await Promise.all([
    requesterOffered(request, ctx),
    onHandOf(
      request.warehouseId,
      open.map(({ itemId }) => itemId),
    ),
    MR_ISSUABLE[request.status] ? repository.draftsOn(materialRequestId) : [],
  ]);
  const writers = await directoryProfileService.resolve(
    drafts.map(({ createdBy }) => String(createdBy)),
  );
  return {
    request,
    requester,
    lines: open.map((line) => ({
      line,
      leftQty: left.get(String(line._id)) ?? 0,
      onHandQty: onHand.get(String(line.itemId)) ?? 0,
    })),
    drafts: drafts.map((draft) => draftRefOf(draft, writers)),
  };
};
