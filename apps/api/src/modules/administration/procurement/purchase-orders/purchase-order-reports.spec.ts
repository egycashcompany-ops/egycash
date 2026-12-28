// What the integrity report asks of the orders (P5 plan §7.15): what each says it received, and what those
// that count hold of a request, as an order that ends gives it back. Which rows a query finds is the
// integration suite's.
import type { AdministrationPurchaseOrderStatus } from '@ecms/contracts';
import { Types, type ClientSession } from 'mongoose';
import { afterEach, expect, it, vi } from 'vitest';
import { heldOfRequests, receivedCounters } from './purchase-order-reports';
import { administrationPurchaseOrderRepository as repository } from './purchase-order.repository';

const id = (n: number): Types.ObjectId => new Types.ObjectId(n.toString(16).padStart(24, '0'));
const [FIRST, SECOND, OTHER] = [String(id(11)), String(id(12)), String(id(21))];
const session = {} as ClientSession;
const HELD = { maxTimeMS: 60_000, allowDiskUse: true };

const line = (
  cancelledQty: number,
  ...sources: [request: number, line: number, qty: number][]
) => ({
  itemCode: 'ITM-1',
  cancelledQty,
  sources: sources.map(([request, at, qty]) => ({
    ...{ purchaseRequestId: id(request), purchaseRequestNumber: `PR-${String(request)}` },
    ...{ prLineId: id(at), qty },
  })),
});
const order = (status: AdministrationPurchaseOrderStatus, ...lines: object[]) => ({
  status,
  lines,
});
const citing = (...orders: object[]) =>
  vi.spyOn(repository, 'citing').mockResolvedValue(orders as never);

afterEach(() => {
  vi.restoreAllMocks();
});

it('what an order received is what each of its lines says, whatever its status', async () => {
  const forReport = vi.spyOn(repository, 'forReport').mockResolvedValue([
    {
      ...{ _id: id(1), number: 'PO-2026-000001' },
      lines: [
        { _id: id(11), itemId: id(31), receivedQty: 6 },
        { _id: id(12), itemId: id(32), receivedQty: 0 },
      ],
    },
  ]);
  const [found] = await receivedCounters({ after: null });
  expect(found?.lines.map(({ lineId, counted }) => [lineId, counted])).toEqual([
    [FIRST, 6],
    [SECOND, 0],
  ]);
  expect(forReport.mock.calls).toEqual([[{ after: null }]]);
});

it('what the orders hold of a request’s line is the sum of those that count', async () => {
  citing(
    order('issued', line(0, [1, 11, 5], [2, 21, 3]), line(0, [1, 12, 4])),
    order('closed', line(0, [1, 11, 2])),
    // Neither took anything of the request that it still holds.
    order('draft', line(0, [1, 11, 100])),
    order('cancelled', line(0, [1, 11, 100])),
  );
  const held = await heldOfRequests([String(id(1)), String(id(2))], null);
  expect(Object.fromEntries(held)).toEqual({ [FIRST]: 7, [SECOND]: 4, [OTHER]: 3 });
});

it('what was cancelled of an order’s line leaves the newest of its requests first', async () => {
  citing(order('issued', line(4, [1, 11, 5], [2, 21, 3])));
  const held = await heldOfRequests([String(id(1))], null);
  expect([held.get(FIRST), held.get(OTHER) ?? 0]).toEqual([4, 0]);
});

it('the orders are read within the report’s limits, in the transaction where there is one', async () => {
  const read = citing();
  await heldOfRequests([String(id(1))], null);
  await heldOfRequests([String(id(1))], session);
  expect(read.mock.calls).toEqual([
    [[String(id(1))], undefined, HELD],
    [[String(id(1))], session, HELD],
  ]);
});
