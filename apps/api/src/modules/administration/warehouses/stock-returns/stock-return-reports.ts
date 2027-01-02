// What the integrity report asks of the stock returns (P5 plan §7.15; P6 plan §7.11), of the whole company:
// what each posted one should have put back into its store.
import { POSTING_IS_POSTED } from '@ecms/contracts';
import { asPosted, postedIn, type PostedDocument, type ReportRead } from '../../shared/report-read';
import { administrationStockReturnRepository as repository } from './stock-return.repository';

/** What each posted return should have moved: all of it, whatever condition it came back in. */
export const postedStockReturnLines = async (
  read: ReportRead,
  warehouseId?: string,
): Promise<PostedDocument[]> =>
  asPosted(
    await repository.forReport(read, postedIn(POSTING_IS_POSTED, warehouseId)),
    ({ qty }) => ({ kind: 'issueReturn', qty }),
  );
