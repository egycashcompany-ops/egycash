// What a stock return reads and takes back of its issue (P6 plan §4.2, §7.7, §12.1): the issue under the scope
// it is asked with, or under none, and inside a posting on that posting's session; and the one write of
// `returnedQty`, as it is handed to the database, field by field. The repository is the real one over a model
// that is not: which issues the filter matches, and what the write leaves of them, is asked of a real database
// by the returns' own suites.
import { Types, type ClientSession } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdministrationStockIssueModel as Model } from './stock-issue.model';
import { stockIssueForReturn, stockIssueWithin, takeBackIssued } from './stock-issue-returning';
import { administrationStockIssueRepository as repository } from './stock-issue.repository';

const ISSUE = '64a0000000000000000000f3';
const [PENS, PAPER] = ['64a0000000000000000000a1', '64a0000000000000000000a2'];
const by = { userId: '64a000000000000000000011' };
const session = { id: 'the return’s own' } as unknown as ClientSession;
const id = (hex: string) => new Types.ObjectId(hex);
const issue = { _id: id(ISSUE), status: 'posted' };

const write = vi.spyOn(Model, 'findOneAndUpdate');
const read = vi.spyOn(Model, 'findOne');
const find = vi.spyOn(repository, 'findById');
/** What the database answers a query with, and the session it was asked on. */
const asked = vi.fn();
const answers = (found: unknown): never => {
  const query = {
    session: (on: unknown) => {
      asked(on);
      return query;
    },
    lean: () => query,
    exec: () => Promise.resolve(found),
  };
  return query as never;
};

beforeEach(() => {
  for (const mock of [write, read, find, asked]) mock.mockReset();
});

describe('the issue a return cites', () => {
  it('is found within the reach it is asked with, and by its id alone for a return that is already written', async () => {
    find.mockResolvedValue(issue as never);
    const scope = { scope: 'branch' } as never;
    expect(await stockIssueWithin(ISSUE, scope)).toBe(issue);
    expect(await stockIssueForReturn(ISSUE)).toBe(issue);
    expect(find.mock.calls).toEqual([[ISSUE, scope], [ISSUE]]);
    expect(read).not.toHaveBeenCalled();
  });

  it('is read on the session of the posting that asks, whatever the branch, or is none', async () => {
    for (const found of [issue, null]) {
      read.mockReturnValue(answers(found));
      expect(await stockIssueForReturn(ISSUE, session)).toBe(found);
    }
    expect(read).toHaveBeenLastCalledWith({ $and: [{ isDeleted: false }, { _id: id(ISSUE) }] });
    expect(asked.mock.calls).toEqual([[session], [session]]);
    expect(
      find,
      'a read outside the transaction would not see what it wrote',
    ).not.toHaveBeenCalled();
  });
});

describe('what a posted return brings back', () => {
  /** The one condition a line of the issue meets to take `qty` more back: what it GAVE OUT holds it. */
  const room = (lineId: string, qty: number) => ({
    $eq: [
      {
        $size: {
          $filter: {
            input: '$lines',
            as: 'line',
            cond: {
              $and: [
                { $eq: ['$$line._id', id(lineId)] },
                { $lte: [{ $add: ['$$line.returnedQty', qty] }, '$$line.qty'] },
              ],
            },
          },
        },
      },
      1,
    ],
  });

  it('asks for a posted issue with that much out on each line, and raises each in one write, by its id, and the version once', async () => {
    write.mockReturnValue(answers(issue));
    const taken = await takeBackIssued(
      ISSUE,
      [
        { issueLineId: PENS.toUpperCase(), qty: 3 },
        { issueLineId: PAPER, qty: 1 },
      ],
      by,
      session,
    );
    expect(taken).toBe(issue);
    expect(write).toHaveBeenCalledExactlyOnceWith(
      {
        $and: [
          { isDeleted: false },
          {
            _id: id(ISSUE),
            status: { $in: ['posted'] },
            $expr: { $and: [room(PENS, 3), room(PAPER, 1)] },
          },
        ],
      },
      {
        $set: { updatedBy: id(by.userId) },
        $inc: { 'lines.$[line0].returnedQty': 3, 'lines.$[line1].returnedQty': 1, __v: 1 },
      },
      {
        returnDocument: 'after',
        arrayFilters: [{ 'line0._id': id(PENS) }, { 'line1._id': id(PAPER) }],
        session,
      },
    );
  });

  it('is null when nothing matched, and the return says why: nothing is refused here', async () => {
    write.mockReturnValue(answers(null));
    expect(await takeBackIssued(ISSUE, [{ issueLineId: PENS, qty: 9 }], by, session)).toBeNull();
    expect(read).not.toHaveBeenCalled();
  });
});
