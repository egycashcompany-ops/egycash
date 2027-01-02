// What the integrity report asks of the requests (P5 plan §7.15, check 6; §7.11): what each says was ordered
// of it, which of the approved have nothing left to buy, and which of those should have closed. Which rows a
// query finds is the integration suite's.
import { Types, type ClientSession } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ forReport: vi.fn(), openClaimsOf: vi.fn() }));
vi.mock('./purchase-request.repository', () => ({
  administrationPurchaseRequestRepository: { forReport: mocks.forReport },
}));
vi.mock('./purchase-request-orders', () => ({ openClaimsOf: mocks.openClaimsOf }));

const { approvedRequests, orderedCounters, requestsLeftOpen } =
  await import('./purchase-request-reports');

const id = (n: number): Types.ObjectId => new Types.ObjectId(n.toString(16).padStart(24, '0'));
const session = {} as ClientSession;
const APPROVED = { status: { $in: ['approved'] } };

/** A request by its number, and its lines as [asked for, ordered, cancelled]. */
const request = (
  n: number,
  ...lines: [qty: number, orderedQty: number, cancelledQty: number][]
) => ({
  _id: id(n),
  number: `PR-2026-00000${String(n)}`,
  lines: lines.map(([qty, orderedQty, cancelledQty], at) => ({
    ...{ _id: id(n * 10 + at), itemId: id(90 + at) },
    ...{ qty, orderedQty, cancelledQty },
  })),
});

beforeEach(() => {
  mocks.forReport.mockReset();
  mocks.openClaimsOf.mockReset();
});

it('what was ordered is asked of every request, whatever its status', async () => {
  mocks.forReport.mockResolvedValue([request(1, [5, 5, 0], [4, 1, 3])]);
  const [found] = await orderedCounters({ after: null });
  expect(found?.lines.map(({ counted }) => counted)).toEqual([5, 1]);
  expect(mocks.forReport.mock.calls).toEqual([[{ after: null }]]);
});

describe('an approved request', () => {
  it('has nothing left to buy when each line is ordered or cut, and one cut whole has not either', async () => {
    mocks.forReport.mockResolvedValue([
      request(1, [5, 5, 0], [4, 1, 3]),
      request(2, [5, 5, 0], [4, 1, 2]),
      // Its `orderStatus` reads `notOrdered`.
      request(3, [8, 0, 8]),
      request(4, [8, 0, 0]),
    ]);
    expect(await approvedRequests({ after: null })).toEqual([
      { id: String(id(1)), served: true },
      { id: String(id(2)), served: false },
      { id: String(id(3)), served: true },
      { id: String(id(4)), served: false },
    ]);
    expect(mocks.forReport.mock.calls).toEqual([[{ after: null }, APPROVED]]);
    expect(mocks.openClaimsOf).not.toHaveBeenCalled();
  });

  it('should have closed unless an order still holds some of it, as one transaction sees both', async () => {
    const ids = [1, 2, 3].map((n) => String(id(n)));
    mocks.openClaimsOf.mockResolvedValue(new Set([ids[1]]));
    mocks.forReport.mockResolvedValue([
      request(1, [5, 5, 0]),
      request(2, [5, 5, 0]),
      // An order gave back some of it since the first read.
      request(3, [5, 4, 0]),
    ]);
    expect(await requestsLeftOpen(ids, session)).toEqual([
      { id: ids[0], number: 'PR-2026-000001' },
    ]);
    expect(mocks.openClaimsOf).toHaveBeenCalledWith(ids, session);
    expect(mocks.forReport.mock.calls).toEqual([[{ ids, session }, APPROVED]]);
  });
});
