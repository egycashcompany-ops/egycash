// One counter of a document's lines moved in one write (P4 plan §7.5): what an order claims and gives
// back of a request, and what a cancel of a remainder cuts, of a request or of an order. Each line is
// found by its id, never by its place, and the write's own filter can hold that it has the room.
import type { Types } from 'mongoose';

/** How far one line's counter moves. */
export interface LineMove {
  lineId: Types.ObjectId;
  qty: number;
}

/**
 * A counter moved on some of a document's lines, each found by its id through an array filter of its
 * own, so no line is written by its place. `moves` names a line once.
 */
export const counterMoves = (
  counter: 'orderedQty' | 'cancelledQty',
  moves: readonly LineMove[],
) => ({
  inc: Object.fromEntries(moves.map(({ qty }, i) => [`lines.$[line${String(i)}].${counter}`, qty])),
  arrayFilters: moves.map(({ lineId }, i) => ({ [`line${String(i)}._id`]: lineId })),
});

/**
 * That each line exists, and that `counter` may rise by its move within the line's quantity less
 * `taken`. An `$expr` that finds the line by its id, since `$elemMatch` cannot compare two fields of
 * one element; it counts the lines that pass, so a line that is not there fails too, where a comparison
 * with a missing value would let it by.
 */
export const everyLineHasRoom = (
  moves: readonly LineMove[],
  counter: 'orderedQty' | 'cancelledQty',
  taken: 'cancelledQty' | 'receivedQty',
) => ({
  $expr: {
    $and: moves.map(({ lineId, qty }) => ({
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
                      { $subtract: ['$$line.qty', `$$line.${taken}`] },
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
