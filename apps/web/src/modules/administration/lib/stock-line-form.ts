// What a line of a stock document's form is, whichever document it is on (P5 plan §4.2, §9.4): its item, and
// the figures written on it in that item's unit. Lifted out of the adjustment's form (P5.W1c) for the opening
// balance's (P5.W2); each keeps its own boxes and bodies. The merge of a draft's lines that have ids, an
// adjustment's and a material request's, is `stock-line-merge.ts`; an opening balance keeps its own.
//
// A FIGURE STANDS IN THE UNIT IT WAS WRITTEN IN. Where the item is counted in another, changed since or
// picked anew, the boxes that are said of one unit are emptied together and the line keeps what was written:
// 40 pieces never become 40 boxes, nor what a piece cost the cost of a box.
import { type AdministrationItemDto, type LocalizedString } from '@ecms/contracts';
import { qtyOk } from './purchase-request-form';

/** Figures as they were written in a unit that is not their item's, until the line is saved. */
export type WrittenIn<Box extends string> = Record<Box, string> & {
  unitId: string;
  unitName: LocalizedString | null;
};

/** An item as a line's chip names it: the line's own copy, or the row just picked. */
export interface LineItem {
  itemId: string;
  itemCode: string;
  itemName: LocalizedString | null;
  /** The unit its figures are written in, '' until an item is first chosen. */
  unitId: string;
  unitName: LocalizedString | null;
}

/** The boxes that every stock document's line has. `Box` names those written in the item's unit. */
export interface StockLineForm<Box extends string = 'qty'> extends LineItem {
  /** React's key: the line's id when it was stored, a local one when it was added here. */
  key: string;
  qty: string;
  was: WrittenIn<Box> | null;
  notes: string;
}

/** What a line added here starts with, keyed `new-<n>` so two added lines never share a key. */
export const newStockLine = (n: number): StockLineForm & { was: null } => ({
  key: `new-${String(n)}`,
  itemId: '',
  itemCode: '',
  itemName: null,
  unitId: '',
  unitName: null,
  qty: '',
  was: null,
  notes: '',
});

type Boxes<Box extends string> = Record<Box, string>;
type Placed<Box extends string> = Boxes<Box> & { was: WrittenIn<Box> | null };

/** The same boxes, each as `say` has it. */
const each = <Box extends string>(
  boxes: Boxes<Box>,
  say: (text: string, box: Box) => string,
): Boxes<Box> =>
  Object.fromEntries(
    Object.entries<string>(boxes).map(([box, text]) => [box, say(text, box as Box)]),
  ) as Boxes<Box>;

/** Whether none of these boxes says anything. */
export const unwritten = (boxes: Record<string, string>): boolean =>
  Object.values(boxes).every((text) => text.trim() === '');

/**
 * A line's figures for an item counted in `unitId`: written in another unit, they are asked for again, and
 * they come back with their own unit, as when the item is picked again after a slip.
 */
export const boxesIn = <Box extends string>(
  unitId: string,
  boxes: Boxes<Box>,
  line: Pick<LineItem, 'unitId' | 'unitName'> & { was: WrittenIn<Box> | null },
): Placed<Box> => {
  const { was, unitName } = line;
  if (unwritten(boxes)) {
    return was?.unitId === unitId
      ? { ...each(boxes, (_, box) => was[box]), was: null }
      : { ...boxes, was };
  }
  return [unitId, ''].includes(line.unitId)
    ? { ...boxes, was }
    : {
        ...each(boxes, () => ''),
        was: { ...each(boxes, (text) => text.trim()), unitId: line.unitId, unitName },
      };
};

/** A stored line's item and figures: its unit is its item's now, where that has changed since. */
export const storedLineItem = <Box extends string>(
  line: LineItem & { unitNow: Pick<LineItem, 'unitId' | 'unitName'> | null },
  boxes: Boxes<Box>,
): LineItem & Placed<Box> => {
  const unit = line.unitNow ?? line;
  return {
    ...itemOf(line),
    unitId: unit.unitId,
    unitName: unit.unitName,
    ...boxesIn(unit.unitId, boxes, { ...line, was: null }),
  };
};

/** What a pick changes on a line, or the clearing of one, which leaves the figures and their unit there. */
export const pickedItem = <Box extends string>(
  line: LineItem & { was: WrittenIn<Box> | null },
  boxes: Boxes<Box>,
  item: AdministrationItemDto | null,
): Pick<LineItem, 'itemId' | 'itemCode' | 'itemName'> | (LineItem & Placed<Box>) =>
  item === null
    ? { itemId: '', itemCode: '', itemName: null }
    : {
        itemId: item.id,
        itemCode: item.code,
        itemName: item.name,
        unitId: item.unitId,
        unitName: item.unitName,
        ...boxesIn(item.unitId, boxes, line),
      };

/** A line's item with its names and its unit, one value wherever two saves meet. */
export const itemOf = ({ itemId, itemCode, itemName, unitId, unitName }: LineItem): LineItem => ({
  itemId,
  itemCode,
  itemName,
  unitId,
  unitName,
});

/** What a quantity's box says, for telling a change from the same thing typed again. */
export const saidQty = (qty: string): string =>
  qtyOk(qty) ? String(Number(qty.trim())) : qty.trim();
