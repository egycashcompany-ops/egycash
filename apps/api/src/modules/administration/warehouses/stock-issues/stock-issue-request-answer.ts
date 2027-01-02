// The issues' answer to their request: "is one of yours in draft?" (P6 plan §1.3 item 3, §7.5). A request is
// not cancelled over a draft that somebody at the store may still hand out.
//
// A READ THAT FAILS, FAILS THE ACT that asked: "none" would let the request end under the keeper's hands.
import { directoryProfileService } from '../../../../platform/directory';
import { draftSaid } from '../../shared/draft-refs';
import {
  registerMaterialRequestIssueReader,
  type MaterialRequestIssueReader,
} from '../material-requests/index';
import { administrationStockIssueRepository as repository } from './stock-issue.repository';

/**
 * The drafts of a request now, the oldest first, read on the caller's session when an act asks inside its
 * transaction. The names are read outside it, for nothing is decided on a name. Exported for the tests.
 */
export const draftIssuesOnRequest: MaterialRequestIssueReader = async (
  materialRequestId,
  session,
) => {
  const refs = await repository.draftsOn(materialRequestId, session);
  const writers = await directoryProfileService.resolve(
    refs.map(({ createdBy }) => String(createdBy)),
  );
  return refs.map((ref) => draftSaid(ref, writers));
};

registerMaterialRequestIssueReader(draftIssuesOnRequest);
