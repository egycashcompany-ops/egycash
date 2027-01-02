// What a posting asks of the items it moves (P5 plan §7.6), and what it writes on one the first time
// (§1.3 item 6). Inside the posting's own transaction, on its session: a figure read before it could be
// another by the time the stock moves. What is read before one, with no session, is a hint and binds nobody. Owned here, since the ledger may reach an item through this
// feature's index alone.
import { type ClientSession, type Types } from 'mongoose';
import { administrationItemRepository as repository } from './item.repository';

/** What decides whether a line of an item may move stock, and what is told of it once it has. */
export interface ItemPostingFacts {
  /** The unit its stock is counted in, which a line's own must still be. */
  unitId: Types.ObjectId;
  /** False: a service, or a good no store keeps (OD-14 C). */
  stockTracked: boolean;
  isActive: boolean;
  /** The level under which it is reported, or null when none is set (OD-09). */
  minQty: number | null;
}

/** The facts of the items `itemIds` name, by id, as the transaction reads them, if any. One missing is absent. */
export const itemPostingFactsOf = async (
  itemIds: readonly string[],
  session: ClientSession | null,
): Promise<ReadonlyMap<string, ItemPostingFacts>> => {
  const items = await repository.postingFacts(itemIds, session);
  return new Map(
    items.map((item) => [
      String(item._id),
      {
        unitId: item.unitId,
        // A row written before the field existed is a stock item, as every item was then (P2.1).
        stockTracked: item.stockTracked ?? true,
        isActive: item.isActive,
        minQty: item.minQty,
      },
    ]),
  );
};

/**
 * Raise the version of each item that moved for the first time in a store, in the posting's own
 * transaction. An edit of the item's unit or kind asks the ledger before it writes, so one that was
 * asked before this movement now meets a row that has changed, and is judged again.
 */
export const markItemsFirstMoved = (
  itemIds: readonly string[],
  session: ClientSession,
): Promise<void> => repository.markFirstMoved(itemIds, session);
