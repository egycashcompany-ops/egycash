// What the integrity report asks of the adjustments (P5 plan §7.15), whatever store they are of.
import { ADJ_IS_POSTED } from '@ecms/contracts';
import { asPosted, postedIn, type PostedDocument, type ReportRead } from '../../shared/report-read';
import { administrationStockAdjustmentRepository as repository } from './stock-adjustment.repository';

/** What each posted adjustment should have moved: every line, in or out by its kind. */
export const postedAdjustmentLines = async (
  read: ReportRead,
  warehouseId?: string,
): Promise<PostedDocument[]> =>
  asPosted(
    await repository.forReport(read, postedIn(ADJ_IS_POSTED, warehouseId)),
    ({ kind, qty }) => ({ kind, qty }),
  );
