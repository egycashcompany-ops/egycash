// The counters of a document's lines (line-moves.ts), at the level that needs no database: what one write
// moves, and the condition its filter holds, for each counter against each bound it is used with. The
// database's own answer to them is the orders', the requests' and the receipts' integration files'.
import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { counterMoves, everyLineHasRoom, everyLineHolds } from './line-moves';

const PEN = new Types.ObjectId();
const PAPER = new Types.ObjectId();
const moves = [
  { lineId: PEN, qty: 3 },
  { lineId: PAPER, qty: 2 },
];

describe('counterMoves', () => {
  it('finds each line by its id, never by its place', () => {
    for (const counter of ['orderedQty', 'cancelledQty', 'receivedQty', 'returnedQty'] as const) {
      expect(counterMoves(counter, moves)).toEqual({
        inc: { [`lines.$[line0].${counter}`]: 3, [`lines.$[line1].${counter}`]: 2 },
        arrayFilters: [{ 'line0._id': PEN }, { 'line1._id': PAPER }],
      });
    }
  });

  it('moves two counters of the same lines in one write, each its own way', () => {
    // What never came of an order that was ended short, and what a closed request can no longer order.
    expect(counterMoves({ receivedQty: -1, cancelledQty: 1 }, moves)).toEqual({
      inc: {
        'lines.$[line0].receivedQty': -3,
        'lines.$[line0].cancelledQty': 3,
        'lines.$[line1].receivedQty': -2,
        'lines.$[line1].cancelledQty': 2,
      },
      arrayFilters: [{ 'line0._id': PEN }, { 'line1._id': PAPER }],
    });
    expect(counterMoves({ orderedQty: -1, cancelledQty: 1 }, moves.slice(0, 1)).inc).toEqual({
      'lines.$[line0].orderedQty': -3,
      'lines.$[line0].cancelledQty': 3,
    });
  });

  it('moves a line named twice once, by both: two filters on one line would be a conflict', () => {
    const twice = [...moves, { lineId: new Types.ObjectId(String(PEN)), qty: 4 }];
    expect(counterMoves('receivedQty', twice)).toEqual({
      inc: { 'lines.$[line0].receivedQty': 7, 'lines.$[line1].receivedQty': 2 },
      arrayFilters: [{ 'line0._id': PEN }, { 'line1._id': PAPER }],
    });
  });

  it('writes a plain nought for a line that does not move, up or down', () => {
    const still = [{ lineId: PEN, qty: 0 }];
    const { inc } = counterMoves({ receivedQty: -1, cancelledQty: 1 }, still);
    for (const value of Object.values(inc)) expect(Object.is(value, 0)).toBe(true);
  });
});

/** The condition of one line, as `everyLineHasRoom` writes it. */
const lineWith = (lineId: Types.ObjectId, passes: object) => ({
  $eq: [
    {
      $size: {
        $filter: {
          input: '$lines',
          as: 'line',
          cond: { $and: [{ $eq: ['$$line._id', lineId] }, passes] },
        },
      },
    },
    1,
  ],
});

describe('everyLineHasRoom', () => {
  it.each([
    ['an order’s claim of a request', 'orderedQty', 'cancelledQty'],
    ['the cancel of an order’s remainder', 'cancelledQty', 'receivedQty'],
    ['a receipt of an order', 'receivedQty', 'cancelledQty'],
  ] as const)(
    '%s: the counter rises within the quantity less what is taken',
    (_, counter, taken) => {
      expect(everyLineHasRoom(moves, counter, taken)).toEqual({
        $expr: {
          $and: moves.map(({ lineId, qty }) =>
            lineWith(lineId, {
              $lte: [
                { $add: [`$$line.${counter}`, qty] },
                { $subtract: ['$$line.qty', `$$line.${taken}`] },
              ],
            }),
          ),
        },
      });
    },
  );

  it('a return of a receipt: it gives back no more than the line accepted', () => {
    expect(everyLineHasRoom(moves.slice(0, 1), 'returnedQty', null, 'acceptedQty')).toEqual({
      $expr: {
        $and: [
          lineWith(PEN, { $lte: [{ $add: ['$$line.returnedQty', 3] }, '$$line.acceptedQty'] }),
        ],
      },
    });
  });

  it('asks a line named twice for both, not for each alone', () => {
    const twice = [moves[0], { lineId: PEN, qty: 4 }] as typeof moves;
    expect(everyLineHasRoom(twice, 'receivedQty', 'cancelledQty')).toEqual(
      everyLineHasRoom([{ lineId: PEN, qty: 7 }], 'receivedQty', 'cancelledQty'),
    );
  });
});

describe('everyLineHolds', () => {
  it('asks each line, by its id, for at least what is taken back off it', () => {
    for (const counter of ['orderedQty', 'receivedQty'] as const) {
      expect(everyLineHolds(moves, counter)).toEqual({
        $and: [
          { lines: { $elemMatch: { _id: PEN, [counter]: { $gte: 3 } } } },
          { lines: { $elemMatch: { _id: PAPER, [counter]: { $gte: 2 } } } },
        ],
      });
    }
    expect(everyLineHolds([...moves, ...moves], 'orderedQty')).toEqual(
      everyLineHolds(
        moves.map(({ lineId, qty }) => ({ lineId, qty: qty * 2 })),
        'orderedQty',
      ),
    );
  });
});
