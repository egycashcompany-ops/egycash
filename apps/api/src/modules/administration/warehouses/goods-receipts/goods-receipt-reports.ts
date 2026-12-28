// What the module's reports ask of the receipts (P5 plan §6.12): whom the goods of one came from, which an
// item's card says of its movement, for the ledger names no supplier. And for the integrity report (§7.15),
// which is of the whole company: what each posted one should have moved, what was returned of its lines, and
// what was accepted of an order's.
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
import {
  administrationGoodsReceiptRepository as repository,
  type SuppliedGoodsReceipt,
} from './goods-receipt.repository';

/**
 * The suppliers of these receipts, by the receipt's id, as each receipt holds its own. NO SCOPE: the movement
 * that cites the receipt was found within the reader's, in the store that both are of.
 */
export const suppliersOfGoodsReceipts = async (
  ids: readonly string[],
): Promise<ReadonlyMap<string, SuppliedGoodsReceipt>> =>
  new Map((await repository.suppliersOf(ids)).map((receipt) => [String(receipt._id), receipt]));

/**
 * What each posted receipt should have moved: what was accepted, of an item that its store keeps. Its posting
 * says so of every line, so a line that says neither is held to have moved, and is not passed over.
 */
export const postedReceiptLines = async (
  read: ReportRead,
  warehouseId?: string,
): Promise<PostedDocument[]> =>
  asPosted(
    await repository.forReport(read, postedIn(POSTING_IS_POSTED, warehouseId)),
    ({ acceptedQty, movedStock }) => ({
      kind: 'goodsReceipt',
      qty: movedStock === false ? 0 : acceptedQty,
    }),
  );

/** What every receipt says was returned of its lines. */
export const returnedCounters = async (read: ReportRead): Promise<CountedDocument[]> =>
  asCounted(await repository.forReport(read), ({ returnedQty }) => returnedQty);

/** What the posted receipts accepted of these orders, by the order's line. */
export const acceptedOfOrders = (
  purchaseOrderIds: readonly string[],
  session: ClientSession | null,
): Promise<ReadonlyMap<string, number>> => repository.acceptedOn(purchaseOrderIds, session);
