// What a stock document's line copies of its item, and the unit its quantity stands in (P5 plan §4.4).
// An item's unit is free to change until something locks it, so a draft may hold a figure counted in one
// that the item no longer has. The figure is never carried over to the new unit unasked: 40 pieces would
// be 40 boxes. Pure.
import { ErrorCodes, type AdministrationLineUnitDto, type LocalizedString } from '@ecms/contracts';
import type { Types } from 'mongoose';
import { AppError } from '../../../../shared/errors';
import type { AdministrationItemSnap } from './item.service';

export interface ItemLineCopy {
  itemId: Types.ObjectId;
  itemCode: string;
  itemName: LocalizedString;
  unitId: Types.ObjectId;
  unitName: LocalizedString | null;
}

/** An item as it stands, with the snapshot of it (`itemSnapsOf`). */
export interface NamedItem {
  item: { _id: Types.ObjectId; unitId: Types.ObjectId };
  snap: Pick<AdministrationItemSnap, 'itemCode' | 'itemName' | 'unitName'>;
}

/**
 * A line's copy of its item: its code and its names as they are now, and a unit that is the item's own
 * (OD-07) or the one the line is stored in. `shown` is the unit the writer saw beside the quantity. Null
 * where it is neither: the item was counted in it when the form was opened and no longer is.
 */
export const itemCopyOf = (
  { item, snap }: NamedItem,
  shown: Types.ObjectId | string,
  stored?: Pick<ItemLineCopy, 'itemId' | 'unitId' | 'unitName'>,
): ItemLineCopy | null => {
  const called = { itemId: item._id, itemCode: snap.itemCode, itemName: snap.itemName };
  if (item.unitId.equals(shown)) return { ...called, unitId: item.unitId, unitName: snap.unitName };
  return stored?.itemId.equals(item._id) === true && stored.unitId.equals(shown)
    ? { ...called, unitId: stored.unitId, unitName: stored.unitName }
    : null;
};

/** The unit each of these items is counted in now, by the item's id: what a record says a line has lost. */
export const unitsNowOf = (
  items: ReadonlyMap<string, NamedItem>,
): ReadonlyMap<string, AdministrationLineUnitDto> =>
  new Map(
    [...items].map(([id, { item, snap }]) => [
      id,
      { unitId: String(item.unitId), unitName: snap.unitName },
    ]),
  );

/**
 * 409 `ADMINISTRATION_ITEM_UNIT_CHANGED`, or null: the lines, by their places in the body, whose quantity
 * was shown in a unit that is neither the item's now nor the one they are stored in.
 */
export const unitChangedRefusal = (places: readonly number[]): AppError | null => {
  if (places.length === 0) return null;
  const message = 'the item is no longer counted in the unit this line was written in';
  return new AppError(ErrorCodes.ADMINISTRATION_ITEM_UNIT_CHANGED, 409, message, {
    details: places.map((i) => ({
      field: `lines.${String(i)}.itemId`,
      code: 'unitChanged',
      message,
    })),
  });
};
