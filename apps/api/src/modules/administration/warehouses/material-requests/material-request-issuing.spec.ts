// What a posted stock issue moves of its request (P6 plan §7.4, §12.1): what it asks of the database, field by
// field, what it says when that misses, and when it closes the request. The filters run against a real
// database, in real transactions, in `tests/integration/administration-stock-issue-postings.spec.ts`.
import { Types, type ClientSession } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  moveIssued: vi.fn(),
  storeIssued: vi.fn(),
  ensureCollection: vi.fn(),
}));
vi.mock('./material-request.repository', () => ({
  administrationMaterialRequestRepository: {
    moveIssued: mocks.moveIssued,
    storeIssued: mocks.storeIssued,
    ensureCollection: mocks.ensureCollection,
  },
}));

const { issueMaterialRequestLines, materialRequestsReady } =
  await import('./material-request-issuing');

const REQUEST = '64a0000000000000000000f1';
const STORE = new Types.ObjectId('64a0000000000000000000d1');
const [PENS, PAPER] = ['64a0000000000000000000a1', '64a0000000000000000000a2'];
const by = { userId: '64a0000000000000000000b1', at: new Date('2027-01-02T10:00:00.000Z') };
const session = { id: 'the issue’s own' } as unknown as ClientSession;
const id = (hex: string) => new Types.ObjectId(hex);

const line = (lineId: string, over: object = {}) => ({
  _id: id(lineId),
  ...{ qty: 9, cancelledQty: 1, issuedQty: 0 },
  ...over,
});
/** The request as the first write leaves it. */
const written = (...lines: ReturnType<typeof line>[]) => ({
  _id: id(REQUEST),
  number: 'MR-2027-000001',
  status: 'approved',
  issueStatus: 'notIssued',
  closedAt: null,
  lines,
});
const issue = (...lines: [mrLineId: string, qty: number][]) =>
  issueMaterialRequestLines(
    {
      materialRequestId: REQUEST,
      warehouseId: STORE,
      lines: lines.map(([mrLineId, qty]) => ({ mrLineId, qty })),
    },
    by,
    session,
  );
const text = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

beforeEach(() => {
  vi.resetAllMocks();
});

/** The one condition a line of the request meets to give `qty` more. */
const room = (lineId: string, qty: number) => ({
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
                  { $add: ['$$line.issuedQty', qty] },
                  { $subtract: ['$$line.qty', '$$line.cancelledQty'] },
                ],
              },
            ],
          },
        },
      },
    },
    1,
  ],
});

describe('what it asks of the request', () => {
  it('approved, to the issue’s own store, with that much left of every line, all in one write', async () => {
    mocks.moveIssued.mockResolvedValue(
      written(line(PENS, { issuedQty: 3 }), line(PAPER, { issuedQty: 2 })),
    );
    await issue([PENS, 3], [PAPER, 2]);
    expect(mocks.moveIssued).toHaveBeenCalledTimes(1);
    const [requestId, condition, moves, writer, asked] = mocks.moveIssued.mock.calls[0] as [
      string,
      { $expr: unknown; status: unknown; warehouseId: unknown },
      unknown,
      string,
      unknown,
    ];
    expect([requestId, writer]).toEqual([REQUEST, by.userId]);
    expect(asked).toBe(session);
    expect(Object.keys(condition).sort()).toEqual(['$expr', 'status', 'warehouseId']);
    expect(condition.status).toEqual({ $in: ['approved'] });
    expect(condition.warehouseId).toBe(STORE);
    expect(text(condition.$expr)).toEqual({ $and: [room(PENS, 3), room(PAPER, 2)] });
    expect(text(moves)).toEqual([
      { lineId: PENS, qty: 3 },
      { lineId: PAPER, qty: 2 },
    ]);
  });

  it('and when that matches nothing it writes no more, and says so: why is the issue’s to ask', async () => {
    mocks.moveIssued.mockResolvedValue(null);
    expect(await issue([PENS, 3])).toBeNull();
    expect(mocks.storeIssued).not.toHaveBeenCalled();
  });
});

describe('what it leaves of it', () => {
  it('something still to issue: its progress, and it stays open', async () => {
    const after = written(line(PENS, { issuedQty: 8 }), line(PAPER, { issuedQty: 2 }));
    mocks.moveIssued.mockResolvedValue(after);
    expect(await issue([PAPER, 2])).toEqual({
      request: { ...after, issueStatus: 'partiallyIssued' },
      closed: false,
    });
    expect(mocks.storeIssued.mock.calls).toEqual([
      [REQUEST, { issueStatus: 'partiallyIssued' }, session],
    ]);
  });

  it('nothing to issue: it is closed, at the instant of the posting', async () => {
    const after = written(line(PENS, { issuedQty: 8 }), line(PAPER, { issuedQty: 8 }));
    mocks.moveIssued.mockResolvedValue(after);
    const set = { issueStatus: 'fullyIssued', status: 'closed', closedAt: by.at };
    expect(await issue([PAPER, 6])).toEqual({ request: { ...after, ...set }, closed: true });
    expect(mocks.storeIssued.mock.calls).toEqual([[REQUEST, set, session]]);
  });
});

it('is made ready by its collection alone', async () => {
  await materialRequestsReady();
  expect(mocks.ensureCollection).toHaveBeenCalledTimes(1);
});
