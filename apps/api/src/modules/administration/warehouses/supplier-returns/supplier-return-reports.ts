// What the module's reports ask of the returns (P5 plan §6.12): whom the goods of one went back to, which an
// item's card says of its movement, for the ledger names no supplier. And for the integrity report (§7.15),
// which is of the whole company: what each posted one should have moved, and what went back of an order's
// lines and of a receipt's.
import { POSTING_IS_POSTED } from '@ecms/contracts';
import { type ClientSession } from 'mongoose';
import { asPosted, postedIn, type PostedDocument, type ReportRead } from '../../shared/report-read';
import {
  administrationSupplierReturnRepository as repository,
  type SuppliedReturn,
} from './supplier-return.repository';

/**
 * The suppliers of these returns, by the return's id, as each return holds its own. NO SCOPE: the movement
 * that cites the return was found within the reader's, in the store that both are of.
 */
export const suppliersOfSupplierReturns = async (
  ids: readonly string[],
): Promise<ReadonlyMap<string, SuppliedReturn>> =>
  new Map((await repository.suppliersOf(ids)).map((sent) => [String(sent._id), sent]));

/** What each posted return should have moved: what its receipt had put into the stock. */
export const postedReturnLines = async (
  read: ReportRead,
  warehouseId?: string,
): Promise<PostedDocument[]> =>
  asPosted(
    await repository.forReport(read, postedIn(POSTING_IS_POSTED, warehouseId)),
    ({ qty, movedStock }) => ({ kind: 'supplierReturn', qty: movedStock ? qty : 0 }),
  );

/** What the posted returns gave back to these orders, by the order's line. */
export const givenBackOfOrders = (
  purchaseOrderIds: readonly string[],
  session: ClientSession | null,
): Promise<ReadonlyMap<string, number>> => repository.givenBackOn(purchaseOrderIds, session);

/** What the posted returns took of these receipts, by the receipt's line. */
export const returnedOfReceipts = (
  goodsReceiptIds: readonly string[],
  session: ClientSession | null,
): Promise<ReadonlyMap<string, number>> => repository.returnedOn(goodsReceiptIds, session);
