// The request as others read it (P6 plan §4.1, §4.2): the stock issue that gives it out, whose writer needs no
// key of requests, and the list of its issues, which is for whoever reads the request.
import { type ClientSession } from 'mongoose';
import { type AuthContext } from '../../../../shared/types';
import { type AdministrationMaterialRequestDoc } from './material-request.model';
import { administrationMaterialRequestRepository as repository } from './material-request.repository';
import { administrationMaterialRequestService } from './material-request.service';

/**
 * The request by its id, whoever asks and whatever its department: the issue then holds its own key to the
 * store. As the issue's own transaction sees it, when it is asked with one.
 */
export const materialRequestForIssue = async (
  id: string,
  session?: ClientSession,
): Promise<AdministrationMaterialRequestDoc | null> =>
  session === undefined ? repository.findById(id) : repository.inTransaction(id, session);

/** The request as its own record finds it for `reader`, or null where that would 404. */
export const materialRequestWithin = async (
  id: string,
  reader: AuthContext,
): Promise<AdministrationMaterialRequestDoc | null> =>
  administrationMaterialRequestService.readable(id, reader);
