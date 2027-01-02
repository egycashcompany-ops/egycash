// What the module's reports ask of the stock returns (P6 plan §7.11): which department had asked for the goods
// of one, which an item's card and the movements' file say of its movement. And for the integrity report (P5
// plan §7.15), which is of the whole company: what each posted one should have put back into its store, and
// what came back of an issue's lines.
import { POSTING_IS_POSTED } from '@ecms/contracts';
import { type ClientSession } from 'mongoose';
import { asPosted, postedIn, type PostedDocument, type ReportRead } from '../../shared/report-read';
import { registerMovementDepartmentReader } from '../stock/index';
import { administrationStockReturnRepository as repository } from './stock-return.repository';

// As this file loads, with the feature.
registerMovementDepartmentReader('stockReturn', (ids) => repository.departmentsOf(ids));

/** What each posted return should have moved: all of it, whatever condition it came back in. */
export const postedStockReturnLines = async (
  read: ReportRead,
  warehouseId?: string,
): Promise<PostedDocument[]> =>
  asPosted(
    await repository.forReport(read, postedIn(POSTING_IS_POSTED, warehouseId)),
    ({ qty }) => ({ kind: 'issueReturn', qty }),
  );

/** What the posted returns brought back of these issues, by the issue's line. */
export const returnedOfIssues = (
  stockIssueIds: readonly string[],
  session: ClientSession | null,
): Promise<ReadonlyMap<string, number>> => repository.returnedOn(stockIssueIds, session);
