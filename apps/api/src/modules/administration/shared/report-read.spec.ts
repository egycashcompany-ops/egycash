// How the integrity report reads a collection (P5 plan §7.15), read off the calls to it: a batch at a time
// and in one order, so that a walk meets each document once; those that are named again, in the transaction
// and all of them; and each within a minute, on the server's disk where its memory does not do. What each
// finds is the integration suite's.
import { POSTING_IS_POSTED } from '@ecms/contracts';
import { Types, type ClientSession, type Model } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { asCounted, asPosted, postedIn, readForReport, sumOfLines } from './report-read';

const id = (n: number): Types.ObjectId => new Types.ObjectId(n.toString(16).padStart(24, '0'));
const session = { id: 'the transaction' } as unknown as ClientSession;
const HELD = { maxTimeMS: 60_000, allowDiskUse: true };

/** A model that keeps what it was asked, and answers `rows`. */
const asked = (rows: unknown) => {
  const said: [string, ...unknown[]][] = [];
  const query: object = new Proxy(
    {},
    {
      get:
        (_, name: string) =>
        (...args: unknown[]) => {
          if (name === 'exec') return Promise.resolve(rows);
          said.push([name, ...args]);
          return query;
        },
    },
  );
  return { said, model: query as Model<unknown> };
};

describe('the documents of a collection', () => {
  const LIVE = { isDeleted: false };
  const read = async (of: Parameters<typeof readForReport>[2]) => {
    const { said, model } = asked(['a row']);
    expect(await readForReport(model, LIVE, of, ['number', 'lines._id'])).toEqual(['a row']);
    return said;
  };

  it('are walked from the first, five hundred at a time, each batch after the last one’s end', async () => {
    const rest = [
      ['select', ['number', 'lines._id']],
      ['sort', { _id: 1 }],
      ['limit', 500],
      ['session', null],
      ['setOptions', HELD],
      ['lean'],
    ];
    expect(await read({ after: null })).toEqual([['find', { $and: [LIVE, {}] }], ...rest]);
    expect(await read({ after: String(id(7)) })).toEqual([
      ['find', { $and: [LIVE, { _id: { $gt: id(7) } }] }],
      ...rest,
    ]);
  });

  it('are read again by their ids, all of them, in the transaction', async () => {
    expect(await read({ ids: [String(id(7)), String(id(8))], session })).toEqual([
      ['find', { $and: [LIVE, { _id: { $in: [id(7), id(8)] } }] }],
      ['select', ['number', 'lines._id']],
      ['sort', { _id: 1 }],
      ['limit', 0],
      ['session', session],
      ['setOptions', HELD],
      ['lean'],
    ]);
  });

  it('that are posted are found in every store, or in one', () => {
    expect(postedIn(POSTING_IS_POSTED)).toEqual({ status: { $in: ['posted'] } });
    expect(postedIn(POSTING_IS_POSTED, String(id(3)))).toEqual({
      status: { $in: ['posted'] },
      warehouseId: id(3),
    });
  });
});

it('a quantity of the lines is added up under the line it is of, in the transaction where there is one', async () => {
  const { said, model } = asked([
    { _id: id(1), qty: 5 },
    { _id: id(2), qty: 3 },
  ]);
  const sums = await sumOfLines(
    model,
    { status: 'posted' },
    { by: 'poLineId', qty: 'qty' },
    session,
  );
  expect([...sums]).toEqual([
    [String(id(1)), 5],
    [String(id(2)), 3],
  ]);
  expect(said).toEqual([
    [
      'aggregate',
      [
        { $match: { status: 'posted' } },
        { $unwind: '$lines' },
        { $group: { _id: '$lines.poLineId', qty: { $sum: '$lines.qty' } } },
      ],
    ],
    ['option', HELD],
    ['session', session],
  ]);
});

describe('what the report is handed', () => {
  const lines = [
    { _id: id(11), itemId: id(21), qty: 4, said: 1 },
    { _id: id(12), itemId: id(22), qty: 6, said: 2 },
  ];
  const row = { _id: id(1), number: 'GRN-2026-000001', warehouseId: id(3), lines };

  it('is a posted document with what each line moves', () => {
    expect(asPosted([row], ({ qty }) => ({ kind: 'goodsReceipt', qty }))).toEqual([
      {
        id: String(id(1)),
        number: 'GRN-2026-000001',
        warehouseId: String(id(3)),
        lines: [
          { lineId: String(id(11)), itemId: String(id(21)), kind: 'goodsReceipt', qty: 4 },
          { lineId: String(id(12)), itemId: String(id(22)), kind: 'goodsReceipt', qty: 6 },
        ],
      },
    ]);
  });

  it('or a document with what each line counts', () => {
    expect(asCounted([row], ({ said }) => said)).toEqual([
      {
        id: String(id(1)),
        number: 'GRN-2026-000001',
        lines: [
          { lineId: String(id(11)), itemId: String(id(21)), counted: 1 },
          { lineId: String(id(12)), itemId: String(id(22)), counted: 2 },
        ],
      },
    ]);
  });
});
