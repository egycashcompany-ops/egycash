// What the integrity report asks of the stock issues (P5 plan §7.15; P6 plan §7.11), of the whole company:
// what each posted one should have taken out of its store.
import { POSTING_IS_POSTED } from '@ecms/contracts';
import { asPosted, postedIn, type PostedDocument, type ReportRead } from '../../shared/report-read';
import { administrationStockIssueRepository as repository } from './stock-issue.repository';

/** What each posted issue should have moved: all of it, whatever came back since. */
export const postedStockIssueLines = async (
  read: ReportRead,
  warehouseId?: string,
): Promise<PostedDocument[]> =>
  asPosted(
    await repository.forReport(read, postedIn(POSTING_IS_POSTED, warehouseId)),
    ({ qty }) => ({ kind: 'issue', qty }),
  );
