// What the integrity report asks of the openings (P5 plan §7.15), whatever store they are of.
import { POSTING_IS_POSTED } from '@ecms/contracts';
import { asPosted, postedIn, type PostedDocument, type ReportRead } from '../../shared/report-read';
import { administrationOpeningBalanceRepository as repository } from './opening-balance.repository';

/** What each posted opening should have moved: all it counted. */
export const postedOpeningLines = async (
  read: ReportRead,
  warehouseId?: string,
): Promise<PostedDocument[]> =>
  asPosted(
    await repository.forReport(read, postedIn(POSTING_IS_POSTED, warehouseId)),
    ({ qty }) => ({ kind: 'openingBalance', qty }),
  );
