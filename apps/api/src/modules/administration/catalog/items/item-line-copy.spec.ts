import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { itemCopyOf, unitChangedRefusal, unitsNowOf, type NamedItem } from './item-line-copy';

const ITEM = new Types.ObjectId('64a0000000000000000000a1');
const REAM = new Types.ObjectId('64a0000000000000000000e1');
const BOX = new Types.ObjectId('64a0000000000000000000e2');
const PALLET = String(new Types.ObjectId('64a0000000000000000000e3'));
const ream = { ar: 'رزمة', en: 'Ream' };
const box = { ar: 'علبة', en: 'Box' };

/** The item as it is counted now: in boxes. */
const paper = {
  item: { _id: ITEM, unitId: BOX },
  snap: { itemCode: 'ITM-00001', itemName: { ar: 'ورق تصوير', en: 'Copy paper' }, unitName: box },
};
const called = { itemId: ITEM, itemCode: 'ITM-00001', itemName: paper.snap.itemName };
const inBoxes = { ...called, unitId: BOX, unitName: box };
/** A line that was written while it was counted in reams. */
const stored = { itemId: new Types.ObjectId(String(ITEM)), unitId: REAM, unitName: ream };
const inReams = { ...called, unitId: REAM, unitName: ream };

describe('what a line copies of its item', () => {
  it('a new line stands in the item’s unit, and one shown in any other is refused', () => {
    expect(itemCopyOf(paper, String(BOX))).toEqual(inBoxes);
    expect(itemCopyOf(paper, String(REAM))).toBeNull();
  });

  it('a stored line keeps the unit its quantity was written in, and its item’s names are the new ones', () => {
    expect(itemCopyOf(paper, String(REAM), stored)).toEqual(inReams);
    expect(itemCopyOf(paper, stored.unitId, stored)).toEqual(inReams);
  });

  it('takes the new unit once its quantity was written in it, and never one that is neither', () => {
    expect(itemCopyOf(paper, String(BOX), stored)).toEqual(inBoxes);
    expect(itemCopyOf(paper, PALLET, stored)).toBeNull();
  });

  it('a line whose item was replaced has nothing left of the old one', () => {
    const other = { ...stored, itemId: new Types.ObjectId() };
    expect(itemCopyOf(paper, String(BOX), other)).toEqual(inBoxes);
    expect(itemCopyOf(paper, String(REAM), other)).toBeNull();
  });

  it('names a unit that was renamed as it is called now', () => {
    const renamed = { ar: 'كرتونة', en: 'Carton' };
    const now = { ...paper, snap: { ...paper.snap, unitName: renamed } };
    expect(itemCopyOf(now, BOX, { ...stored, unitId: BOX, unitName: box })).toEqual({
      ...inBoxes,
      unitName: renamed,
    });
  });
});

describe('the unit of each item now', () => {
  it('is its own, with the unit’s name as it is, or none', () => {
    const unnamed = { item: paper.item, snap: { ...paper.snap, unitName: null } };
    expect([
      ...unitsNowOf(
        new Map<string, NamedItem>([
          ['a', paper],
          ['b', unnamed],
        ]),
      ),
    ]).toEqual([
      ['a', { unitId: String(BOX), unitName: box }],
      ['b', { unitId: String(BOX), unitName: null }],
    ]);
  });
});

describe('the refusal', () => {
  it('names every such line at its place in the body, and is none for none', () => {
    expect(unitChangedRefusal([])).toBeNull();
    expect(unitChangedRefusal([0, 3])).toMatchObject({
      httpStatus: 409,
      code: 'ADMINISTRATION_ITEM_UNIT_CHANGED',
      details: [
        { field: 'lines.0.itemId', code: 'unitChanged' },
        { field: 'lines.3.itemId', code: 'unitChanged' },
      ],
    });
  });
});
