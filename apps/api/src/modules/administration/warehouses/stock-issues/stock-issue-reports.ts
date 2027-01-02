// What the module's reports ask of the stock issues (P6 plan §7.11): which department asked for the goods of
// one, which an item's card and the movements' file say of its movement. And for the integrity report (P5 plan
// §7.15), which is of the whole company: what each posted one should have taken out of its store, what came
// back of its lines, and what was issued of a request's.
import { POSTING_IS_POSTED } from '@ecms/contracts';
import { type ClientSession } from 'mongoose';
import {
  asCounted,
  asPosted,
  postedIn,
  type CountedDocument,
  type PostedDocument,
  type ReportRead,
} from '../../shared/report-read';
import { registerMovementDepartmentReader } from '../stock/index';
import { administrationStockIssueRepository as repository } from './stock-issue.repository';

// As this file loads, with the feature.
registerMovementDepartmentReader('stockIssue', (ids) => repository.departmentsOf(ids));

/** What each posted issue should have moved: all of it, whatever came back since. */
export const postedStockIssueLines = async (
  read: ReportRead,
  warehouseId?: string,
): Promise<PostedDocument[]> =>
  asPosted(
    await repository.forReport(read, postedIn(POSTING_IS_POSTED, warehouseId)),
    ({ qty }) => ({ kind: 'issue', qty }),
  );

/** What every issue says came back of its lines. */
export const returnedOfIssueCounters = async (read: ReportRead): Promise<CountedDocument[]> =>
  asCounted(await repository.forReport(read), ({ returnedQty }) => returnedQty);

/** What the posted issues gave out of these requests, by the request's line. */
export const issuedOfRequests = (
  materialRequestIds: readonly string[],
  session: ClientSession | null,
): Promise<ReadonlyMap<string, number>> => repository.issuedOn(materialRequestIds, session);
