// How far a request has been bought (P4 plan §7.5, §12.1; P4.3): what one claim and one give-back ask
// of the database, field by field — the condition each line must meet, what is raised or lowered, one
// update per request in ascending id, the order status stored from the lines the update answered —
// and what each does when the condition fails; and what an order that closes settles of its requests
// (P5 plan §7.11). The filters run against a real database, in real transactions, in
// `tests/integration/administration-purchase-requests.spec.ts`.
import { ErrorCodes, type AdministrationPurchaseRequestStatus } from '@ecms/contracts';
import { type ClientSession } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InternalError, StaleDocumentError } from '../../../../shared/errors';

const mocks = vi.hoisted(() => ({ moveOrdered: vi.fn(), storeOrderStatus: vi.fn() }));

vi.mock('./purchase-request.repository', () => ({
  administrationPurchaseRequestRepository: mocks,
}));

const {
  PurchaseRequestClaimMissed,
  claimPurchaseRequestLines,
  giveBackPurchaseRequestLines,
  settlePurchaseRequests,
} = await import('./purchase-request-progress');

const FIRST = '64a0000000000000000000f1';
const SECOND = '64a0000000000000000000f2';
const PEN = '64a0000000000000000000a1';
const PAPER = '64a0000000000000000000a2';
const BRANCH = '64a0000000000000000000b1';
const session = { id: 'the order’s own' } as unknown as ClientSession;

/** What a move was asked, with the ids as text. */
const moves = () =>
  mocks.moveOrdered.mock.calls.map(([id, condition, counters, lines, on]) => ({
    id: id as string,
    condition: JSON.parse(JSON.stringify(condition)) as unknown,
    counters: counters as unknown,
    lines: (lines as { lineId: unknown; qty: number }[]).map(
      ({ lineId, qty }) => `${String(lineId)}:${String(qty)}`,
    ),
    on: on as unknown,
  }));

/** The one condition an open line meets: found by its id, and `qty` more fits under what it asks. */
const open = (lineId: string, qty: number) => ({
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
                  { $add: ['$$line.orderedQty', qty] },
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

beforeEach(() => {
  mocks.moveOrdered.mockReset();
  mocks.storeOrderStatus.mockReset();
  mocks.moveOrdered.mockResolvedValue({
    branchId: BRANCH,
    lines: [{ qty: 5, orderedQty: 3, cancelledQty: 0 }],
  });
});

describe('a claim', () => {
  it('asks for a request that still buys and every line with that much open, and raises each line', async () => {
    const claimed = await claimPurchaseRequestLines(
      [
        { purchaseRequestId: FIRST, prLineId: PEN, qty: 3 },
        { purchaseRequestId: FIRST, prLineId: PAPER, qty: 2 },
      ],
      session,
    );
    expect(moves()).toEqual([
      {
        id: FIRST,
        condition: {
          status: { $in: ['approved'] },
          $expr: { $and: [open(PEN, 3), open(PAPER, 2)] },
        },
        counters: 'orderedQty',
        lines: [`${PEN}:3`, `${PAPER}:2`],
        on: session,
      },
    ]);
    expect(claimed).toEqual([{ id: FIRST, branchId: BRANCH }]);
  });

  it('writes a request once, in ascending id, its quantities of one line added up', async () => {
    const claimed = await claimPurchaseRequestLines(
      [
        { purchaseRequestId: SECOND, prLineId: PAPER, qty: 4 },
        { purchaseRequestId: FIRST, prLineId: PEN, qty: 1 },
        // The same line under two lines of the order, its ids as a body may spell them.
        { purchaseRequestId: FIRST.toUpperCase(), prLineId: PEN.toUpperCase(), qty: 2 },
      ],
      session,
    );
    expect(moves().map(({ id, lines }) => [id, lines])).toEqual([
      [FIRST, [`${PEN}:3`]],
      [SECOND, [`${PAPER}:4`]],
    ]);
    expect(claimed.map((request) => request.id)).toEqual([FIRST, SECOND]);
  });

  it('stores the order status the update’s own lines give, on the same session', async () => {
    const full = { qty: 5, orderedQty: 4, cancelledQty: 1 };
    const untouched = { qty: 5, orderedQty: 0, cancelledQty: 0 };
    mocks.moveOrdered.mockResolvedValueOnce({ branchId: BRANCH, lines: [full, untouched] });
    mocks.moveOrdered.mockResolvedValueOnce({ branchId: BRANCH, lines: [full] });
    await claimPurchaseRequestLines(
      [
        { purchaseRequestId: FIRST, prLineId: PEN, qty: 1 },
        { purchaseRequestId: SECOND, prLineId: PEN, qty: 1 },
      ],
      session,
    );
    expect(mocks.storeOrderStatus.mock.calls).toEqual([
      [FIRST, { orderStatus: 'partiallyOrdered' }, session],
      [SECOND, { orderStatus: 'fullyOrdered' }, session],
    ]);
  });

  it('asks nothing for a source that takes nothing, and nothing at all for none', async () => {
    expect(
      await claimPurchaseRequestLines(
        [
          { purchaseRequestId: FIRST, prLineId: PEN, qty: 0 },
          { purchaseRequestId: SECOND, prLineId: PEN, qty: 1 },
        ],
        session,
      ),
    ).toEqual([{ id: SECOND, branchId: BRANCH }]);
    expect(moves().map(({ id }) => id)).toEqual([SECOND]);
    expect(await claimPurchaseRequestLines([], session)).toEqual([]);
  });

  it('throws at the first request that does not match, a 409 whoever submits can tell apart', async () => {
    mocks.moveOrdered.mockResolvedValueOnce(null);
    const claim = claimPurchaseRequestLines(
      [
        { purchaseRequestId: FIRST, prLineId: PEN, qty: 1 },
        { purchaseRequestId: SECOND, prLineId: PEN, qty: 1 },
      ],
      session,
    );
    const error: unknown = await claim.catch((thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(PurchaseRequestClaimMissed);
    expect(error).toBeInstanceOf(StaleDocumentError);
    expect(error).toMatchObject({ code: ErrorCodes.STALE_DOCUMENT, httpStatus: 409 });
    expect(moves()).toHaveLength(1);
    expect(mocks.storeOrderStatus).not.toHaveBeenCalled();
  });
});

/** Each line still holds what comes back to it. */
const holding = (...lines: [lineId: string, qty: number][]) => ({
  $and: lines.map(([_id, qty]) => ({
    lines: { $elemMatch: { _id, orderedQty: { $gte: qty } } },
  })),
});

describe('a give-back', () => {
  it('asks an approved request that each line still holds what comes back, and lowers it', async () => {
    const returned = await giveBackPurchaseRequestLines(
      [
        { purchaseRequestId: FIRST, prLineId: PEN, qty: 3 },
        { purchaseRequestId: FIRST, prLineId: PAPER, qty: 2 },
      ],
      session,
    );
    expect(moves()).toEqual([
      {
        id: FIRST,
        condition: { status: { $in: ['approved'] }, ...holding([PEN, 3], [PAPER, 2]) },
        counters: { orderedQty: -1 },
        lines: [`${PEN}:3`, `${PAPER}:2`],
        on: session,
      },
    ]);
    expect(returned).toEqual([{ id: FIRST, branchId: BRANCH }]);
  });

  it('to a request that has closed counts as cancelled there: it is not bought again (P5 plan §7.11)', async () => {
    mocks.moveOrdered.mockResolvedValueOnce(null).mockResolvedValueOnce({
      branchId: BRANCH,
      status: 'closed',
      lines: [{ qty: 5, orderedQty: 2, cancelledQty: 3 }],
    });
    const returned = await giveBackPurchaseRequestLines(
      [{ purchaseRequestId: FIRST, prLineId: PEN, qty: 3 }],
      session,
    );
    expect(moves()).toEqual([
      expect.objectContaining({
        condition: expect.objectContaining({ status: expect.anything() }),
      }),
      {
        id: FIRST,
        condition: { status: 'closed', ...holding([PEN, 3]) },
        counters: { orderedQty: -1, cancelledQty: 1 },
        lines: [`${PEN}:3`],
        on: session,
      },
    ]);
    // Its order status is stored again, and never its status: a closed request stays closed.
    expect(mocks.storeOrderStatus.mock.calls).toEqual([
      [FIRST, { orderStatus: 'fullyOrdered' }, session],
    ]);
    expect(returned).toEqual([{ id: FIRST, branchId: BRANCH }]);
  });

  it('stores the order status after it: nothing ordered again reads notOrdered', async () => {
    mocks.moveOrdered.mockResolvedValueOnce({
      branchId: BRANCH,
      lines: [{ qty: 5, orderedQty: 0, cancelledQty: 1 }],
    });
    await giveBackPurchaseRequestLines(
      [{ purchaseRequestId: FIRST, prLineId: PEN, qty: 3 }],
      session,
    );
    expect(mocks.storeOrderStatus.mock.calls).toEqual([
      [FIRST, { orderStatus: 'notOrdered' }, session],
    ]);
  });

  it('a miss of both is a broken invariant, not a caller’s mistake: an internal error', async () => {
    mocks.moveOrdered.mockResolvedValue(null);
    await expect(
      giveBackPurchaseRequestLines([{ purchaseRequestId: FIRST, prLineId: PEN, qty: 3 }], session),
    ).rejects.toBeInstanceOf(InternalError);
    expect(moves()).toHaveLength(2);
    expect(mocks.storeOrderStatus).not.toHaveBeenCalled();
  });
});

describe('the settlement of an order that closes (P5 plan §7.11)', () => {
  const at = new Date('2026-12-26T10:00:00.000Z');
  const BOUGHT = { qty: 5, orderedQty: 5, cancelledQty: 0 };
  const OPEN = { qty: 5, orderedQty: 3, cancelledQty: 0 };
  type Lines = (typeof BOUGHT)[];
  const answers = (
    requests: Record<string, [AdministrationPurchaseRequestStatus, ...Lines]>,
  ): void => {
    mocks.moveOrdered.mockImplementation((id: string, condition: { status: unknown }) => {
      const [status, ...lines] = requests[id] ?? ['cancelled' as const];
      const asked = condition.status === 'closed' ? 'closed' : 'approved';
      return Promise.resolve(
        status === asked ? { _id: id, number: id, branchId: BRANCH, status, lines } : null,
      );
    });
  };
  const settle = async (
    held: string[],
    givenBack: { purchaseRequestId: string; prLineId: string; qty: number }[] = [],
    claimed: string[] = [],
  ) => {
    const stillClaimed = vi.fn(() => Promise.resolve(new Set(claimed)));
    const settled = await settlePurchaseRequests(
      { held: held.map((purchaseRequestId) => ({ purchaseRequestId })), givenBack },
      { stillClaimed, at },
      session,
    );
    return { ...settled, stillClaimed };
  };

  it('closes a request whose last claim that was, with the act’s own instant, and writes it even with nothing to give back', async () => {
    answers({ [FIRST]: ['approved', BOUGHT] });
    const { written, closed, stillClaimed } = await settle([FIRST]);
    // No line moves, so none is asked about: the version alone is raised, and the two orders meet.
    expect(moves()).toEqual([
      {
        id: FIRST,
        condition: { status: { $in: ['approved'] } },
        counters: { orderedQty: -1 },
        lines: [],
        on: session,
      },
    ]);
    expect(stillClaimed).toHaveBeenCalledExactlyOnceWith([FIRST], session);
    const set = { orderStatus: 'fullyOrdered', status: 'closed', closedAt: at };
    expect(mocks.storeOrderStatus.mock.calls).toEqual([[FIRST, set, session]]);
    expect(written).toEqual([{ id: FIRST, branchId: BRANCH }]);
    expect(closed).toEqual([
      { _id: FIRST, number: FIRST, branchId: BRANCH, lines: [BOUGHT], ...set },
    ]);
  });

  it('leaves open one that another order still claims, and one with something left to buy, whose claims it never asks', async () => {
    answers({ [FIRST]: ['approved', BOUGHT], [SECOND]: ['approved', BOUGHT, OPEN] });
    const { written, closed, stillClaimed } = await settle([FIRST, SECOND], [], [FIRST]);
    expect(stillClaimed).toHaveBeenCalledExactlyOnceWith([FIRST], session);
    expect(mocks.storeOrderStatus.mock.calls).toEqual([
      [FIRST, { orderStatus: 'fullyOrdered' }, session],
      [SECOND, { orderStatus: 'partiallyOrdered' }, session],
    ]);
    expect(written.map(({ id }) => id)).toEqual([FIRST, SECOND]);
    expect(closed).toEqual([]);
  });

  it('asks nobody about claims while none of them is bought', async () => {
    answers({ [FIRST]: ['approved', OPEN] });
    expect((await settle([FIRST])).stillClaimed).not.toHaveBeenCalled();
  });

  it('takes each request once, in ascending id, whatever the order cites twice or spells in capitals, with what comes back to it', async () => {
    answers({ [FIRST]: ['approved', BOUGHT], [SECOND]: ['approved', OPEN] });
    const { written, closed } = await settle(
      [SECOND, FIRST.toUpperCase(), SECOND, FIRST],
      [{ purchaseRequestId: SECOND.toUpperCase(), prLineId: PEN, qty: 2 }],
    );
    expect(moves().map(({ id, condition, lines }) => [id, condition, lines])).toEqual([
      [FIRST, { status: { $in: ['approved'] } }, []],
      [SECOND, { status: { $in: ['approved'] }, ...holding([PEN, 2]) }, [`${PEN}:2`]],
    ]);
    expect(written.map(({ id }) => id)).toEqual([FIRST, SECOND]);
    expect(closed.map(({ number }) => number)).toEqual([FIRST]);
  });

  it('passes over one that has closed since, and says of it neither that it was written nor that it closed', async () => {
    answers({ [FIRST]: ['closed', BOUGHT], [SECOND]: ['approved', BOUGHT] });
    const { written, closed, stillClaimed } = await settle([FIRST, SECOND]);
    expect(moves()).toHaveLength(2);
    expect(stillClaimed).toHaveBeenCalledExactlyOnceWith([SECOND], session);
    expect(mocks.storeOrderStatus.mock.calls.map(([id]) => id as string)).toEqual([SECOND]);
    expect(written.map(({ id }) => id)).toEqual([SECOND]);
    expect(closed.map(({ number }) => number)).toEqual([SECOND]);
  });

  it('gives back to a closed one as cancelled, and never closes it twice', async () => {
    answers({ [FIRST]: ['closed', { qty: 5, orderedQty: 3, cancelledQty: 2 }] });
    const { written, closed, stillClaimed } = await settle(
      [FIRST],
      [{ purchaseRequestId: FIRST, prLineId: PEN, qty: 2 }],
    );
    expect(moves()[1]).toMatchObject({
      condition: { status: 'closed', ...holding([PEN, 2]) },
      counters: { orderedQty: -1, cancelledQty: 1 },
    });
    expect(stillClaimed).not.toHaveBeenCalled();
    expect(mocks.storeOrderStatus.mock.calls).toEqual([
      [FIRST, { orderStatus: 'fullyOrdered' }, session],
    ]);
    expect([written.map(({ id }) => id), closed]).toEqual([[FIRST], []]);
  });

  it('throws where a request does not hold what comes back, and stores nothing', async () => {
    answers({ [FIRST]: ['approved', BOUGHT] });
    await expect(
      settle([FIRST], [{ purchaseRequestId: SECOND, prLineId: PEN, qty: 1 }]),
    ).rejects.toBeInstanceOf(InternalError);
    expect(mocks.storeOrderStatus).not.toHaveBeenCalled();
  });
});
