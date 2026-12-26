// The ledger's one event (P5 plan §10.3): a posting took items of a store down to their minimum, or
// under it. The document that posted emits it last, after its own, once whatever the number of items.
// Its payload is an object literal, one key per line, the form the platform's publisher scan reads its
// keys in (design §8.1).
import { AdministrationEvents } from '@ecms/contracts';
import { type Types } from 'mongoose';
import { emit } from '../../../../platform/kernel/event-bus';
import { type CrossedMinimum, type StockSource } from './stock-posting';

/** Nothing when the posting took nothing down to its minimum (`StockPosted.crossed`). */
export const announceItemsBelowMin = async (
  store: { warehouseId: Types.ObjectId; code: string; branchId: Types.ObjectId },
  source: StockSource,
  crossed: readonly CrossedMinimum[],
): Promise<void> => {
  if (crossed.length === 0) return;
  const items = crossed.map(({ itemId, itemCode, onHandQty, minQty }) => ({
    itemId,
    itemCode,
    onHandQty,
    minQty,
  }));
  await emit(AdministrationEvents.ItemBelowMin, {
    warehouseId: String(store.warehouseId),
    warehouseCode: store.code,
    branchId: String(store.branchId),
    docType: source.docType,
    docId: String(source.docId),
    number: source.docNumber,
    items,
  });
};
