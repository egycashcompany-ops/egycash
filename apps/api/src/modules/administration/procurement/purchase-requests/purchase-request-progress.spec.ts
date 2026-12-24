// How far a request has been bought (P4 plan §7.5, §12.1; P4.3): what one claim and one give-back ask
// of the database, field by field — the condition each line must meet, what is raised or lowered, one
// update per request in ascending id, the order status stored from the lines the update answered —
// and what each does when the condition fails. The filters run against a real database, in real
// transactions, in `tests/integration/administration-purchase-requests.spec.ts`.
import { ErrorCodes } from '@ecms/contracts';
import { type ClientSession } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InternalError, StaleDocumentError } from '../../../../shared/errors';

const mocks = vi.hoisted(() => ({ moveOrdered: vi.fn(), storeOrderStatus: vi.fn() }));

vi.mock('./purchase-request.repository', () => ({
  administrationPurchaseRequestRepository: mocks,
}));

const { PurchaseRequestClaimMissed, claimPurchaseRequestLines, giveBackPurchaseRequestLines } =
  await import('./purchase-request-progress');

const FIRST = '64a0000000000000000000f1';
const SECOND = '64a0000000000000000000f2';
const PEN = '64a0000000000000000000a1';
const PAPER = '64a0000000000000000000a2';
const BRANCH = '64a0000000000000000000b1';
const session = { id: 'the order’s own' } as unknown as ClientSession;

/** What a move was asked, with the ids as text. */
const moves = () =>
  mocks.moveOrdered.mock.calls.map(([id, condition, lines, on]) => ({
    id: id as string,
    condition: JSON.parse(JSON.stringify(condition)) as unknown,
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
      [FIRST, 'partiallyOrdered', session],
      [SECOND, 'fullyOrdered', session],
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

describe('a give-back', () => {
  it('asks only that each line still holds what comes back — whatever the request’s status — and lowers it', async () => {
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
        condition: {
          $and: [
            { lines: { $elemMatch: { _id: PEN, orderedQty: { $gte: 3 } } } },
            { lines: { $elemMatch: { _id: PAPER, orderedQty: { $gte: 2 } } } },
          ],
        },
        lines: [`${PEN}:-3`, `${PAPER}:-2`],
        on: session,
      },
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
    expect(mocks.storeOrderStatus.mock.calls).toEqual([[FIRST, 'notOrdered', session]]);
  });

  it('a miss is a broken invariant, not a caller’s mistake: an internal error', async () => {
    mocks.moveOrdered.mockResolvedValueOnce(null);
    await expect(
      giveBackPurchaseRequestLines([{ purchaseRequestId: FIRST, prLineId: PEN, qty: 3 }], session),
    ).rejects.toBeInstanceOf(InternalError);
    expect(mocks.storeOrderStatus).not.toHaveBeenCalled();
  });
});
