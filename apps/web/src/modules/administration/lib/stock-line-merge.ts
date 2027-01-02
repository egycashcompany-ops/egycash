// The lines of a stock document's form after a stale save (design §13.6 E), where its draft knows each line by
// an id: the reader's own changes laid box by box over the draft as it now is, so the next Save never undoes
// the other one. Lifted out of the adjustment's form (P5.W1c) for the material request's (P6.W2), which adds
// no box of its own.
//
// The other save's lines come first, in its order, then the lines added here. A line either side took off
// stays off, for its id would be refused.
//
// THE OTHER SAVE MAY BE THIS READER'S OWN, stored though its answer never came, with the lines it added under
// ids the form never learned: each is known by what it says, and keeps its card.
import { mergedBox, saidText } from './quotation-form';
import { boxesIn, itemOf, saidQty, type StockLineForm } from './stock-line-form';

/** A line of a draft that names its lines: by the id it is stored under, null for one added here. */
export interface NamedStockLine extends StockLineForm {
  lineId: string | null;
}

/** One value of a line, as `saidOf` tells it, where the two saves meet. */
type MergedLine<Line> = (saidOf: (line: Line) => string) => Line;

const idOf = ({ lineId, key }: NamedStockLine): string => lineId ?? key;
/** A quantity and its unit are one value, as an item and its names are. */
const saidIn = ({ qty, unitId }: NamedStockLine): string => `${saidQty(qty)} ${unitId}`;

export const mergedStockLines = <Line extends NamedStockLine>(
  {
    opened,
    typed,
    fresh,
    unanswered,
  }: {
    opened: readonly Line[];
    typed: readonly Line[];
    fresh: readonly Line[];
    /** What this reader's unanswered saves sent. */
    unanswered: readonly Line[];
  },
  /** What a save says of a line, without its id. */
  said: (line: Line) => string,
  /** The boxes the document has beside every stock line's. */
  own: (box: MergedLine<Line>) => Omit<Line, keyof NamedStockLine>,
): Line[] => {
  /** The added lines that a stored one answers for, by key: none is asked for twice. */
  const stored = new Set<string>();
  const sentAs = (line: Line): Line | undefined => {
    // As it was written: an item counted in another unit since has its box empty here.
    const { was } = line;
    const written = said(was === null ? line : { ...line, qty: was.qty, unitId: was.unitId });
    const sent = unanswered.find(
      (one) => one.lineId === null && !stored.has(one.key) && said(one) === written,
    );
    if (sent !== undefined) stored.add(sent.key);
    return sent;
  };
  return [
    ...fresh.flatMap((line): Line[] => {
      const before = opened.find((one) => idOf(one) === idOf(line)) ?? sentAs(line);
      if (before === undefined) return [line];
      const held = typed.find((one) => idOf(one) === idOf(before));
      if (held === undefined) return [];
      const copies = unanswered.filter((one) => idOf(one) === idOf(before));
      const box: MergedLine<Line> = (saidOf) => mergedBox(saidOf, before, held, line, copies);
      const picked = box(({ itemId }) => itemId);
      // An item both sides hold is named, and counted, as the draft has it now.
      const item = itemOf(picked.itemId === line.itemId ? line : picked);
      const counted = box(saidIn);
      return [
        {
          ...line,
          ...own(box),
          key: held.key,
          ...item,
          ...boxesIn(item.unitId, { qty: counted.qty }, counted),
          notes: box(({ notes }) => saidText(notes)).notes,
        },
      ];
    }),
    ...typed.filter((line) => line.lineId === null && !stored.has(line.key)),
  ];
};
