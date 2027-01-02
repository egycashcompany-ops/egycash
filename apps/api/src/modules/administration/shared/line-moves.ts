// The counters of a document's lines, moved in one write (P4 plan §7.5; P5 plan §7.8, §7.9, §7.11; P6 plan
// §7.4, §7.7): what an order claims and gives back of a request, what a cancel of a remainder cuts, of a
// request or of an order, what arrives of an order, what goes back of a receipt, what is issued of a material
// request and what comes back of an issue. Each line is found by its id, never by its place, and the write's
// own filter can hold that it has the room, or holds so much.
import type { Types } from 'mongoose';

/** What a line of any document counts of its own quantity. */
export type LineCounter =
  'orderedQty' | 'cancelledQty' | 'receivedQty' | 'issuedQty' | 'returnedQty';

/** How far one line's counter moves. */
export interface LineMove {
  lineId: Types.ObjectId;
  qty: number;
}

/** One move a line: a line named twice moves once, by both. In the order each was first named. */
const oncePerLine = (moves: readonly LineMove[]): LineMove[] => {
  const lines = new Map<string, LineMove>();
  for (const { lineId, qty } of moves) {
    const known = lines.get(String(lineId));
    lines.set(String(lineId), { lineId, qty: (known?.qty ?? 0) + qty });
  }
  return [...lines.values()];
};

/**
 * A counter moved on some of a document's lines, each found by its id through an array filter of its
 * own, so no line is written by its place. Several counters of the same lines move in one write, each
 * up or down by the line's move: `{ receivedQty: -1, cancelledQty: 1 }` is what never came of an order
 * that was ended short.
 */
export const counterMoves = (
  counter: LineCounter | Readonly<Partial<Record<LineCounter, 1 | -1>>>,
  moves: readonly LineMove[],
) => {
  const lines = oncePerLine(moves);
  const counters = Object.entries(typeof counter === 'string' ? { [counter]: 1 } : counter);
  return {
    inc: Object.fromEntries(
      lines.flatMap(({ qty }, i) =>
        // `0 - 0` and not `-0`, which the database would store as a fraction's type.
        counters.map(([name, sign]) => [
          `lines.$[line${String(i)}].${name}`,
          sign === 1 ? qty : 0 - qty,
        ]),
      ),
    ),
    arrayFilters: lines.map(({ lineId }, i) => ({ [`line${String(i)}._id`]: lineId })),
  };
};

/**
 * That each line exists, and that `counter` may rise by its move within the line's `limit` less
 * `taken`: an order's line, and a material request's, takes no more than its quantity less what was
 * cancelled of it, and the cancel of what is left of a material request no more than its quantity less what
 * was issued; a receipt's gives back no more than it accepted. An `$expr` that finds the line by its id,
 * since `$elemMatch` cannot compare two fields of one element; it counts the lines that pass, so a line that
 * is not there fails too, where a comparison with a missing value would let it by.
 */
export const everyLineHasRoom = (
  moves: readonly LineMove[],
  counter: LineCounter,
  taken: 'cancelledQty' | 'receivedQty' | 'issuedQty' | null,
  limit: 'qty' | 'acceptedQty' = 'qty',
) => ({
  $expr: {
    $and: oncePerLine(moves).map(({ lineId, qty }) => ({
      $eq: [
        {
          $size: {
            $filter: {
              input: '$lines',
              as: 'line',
              cond: {
                $and: [
                  { $eq: ['$$line._id', lineId] },
                  {
                    $lte: [
                      { $add: [`$$line.${counter}`, qty] },
                      taken === null
                        ? `$$line.${limit}`
                        : { $subtract: [`$$line.${limit}`, `$$line.${taken}`] },
                    ],
                  },
                ],
              },
            },
          },
        },
        1,
      ],
    })),
  },
});

/** That each line exists, and that `counter` holds at least what is taken back off it. */
export const everyLineHolds = (moves: readonly LineMove[], counter: LineCounter) => ({
  $and: oncePerLine(moves).map(({ lineId, qty }) => ({
    lines: { $elemMatch: { _id: lineId, [counter]: { $gte: qty } } },
  })),
});
