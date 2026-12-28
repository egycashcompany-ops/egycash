// What a goods receipt and a supplier return move of a purchase order, and of the requests it bought for
// (P5.5; P5 plan §12.2; ADR-050), on a real MongoDB replica set. What is asked here is the two functions of
// the orders that both postings call, as a posting calls them: in a transaction that the caller opened,
// beside the caller's own row. The postings themselves are their documents' own suites'. Covered: a
// receipt of a part, of all of it and of nothing; what each status and each line refuses; the share each
// request is given back; the reopening; and a posting undone whole. After every case, whatever it was
// about, orders, requests, postings and stores agree.
//
// Several at once, and one against each act that ends an order or cuts it, are
// `administration-order-receiving-races.spec.ts`; the acts themselves are
// `administration-order-closing.spec.ts`. All three are over the same world.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type * as SocketServer from '../../src/infrastructure/realtime/socket-server';
import { administrationPurchaseRequestRepository } from '../../src/modules/administration/procurement/purchase-requests/purchase-request.repository';
import { stopAdministration } from './helpers/administration-fixtures';
import {
  BLOCKED,
  NOT_IN_STATUS,
  STALE,
  answered,
  bootOrderClosing,
  bought,
  cancel,
  close,
  closingHeldAfterEach,
  cut,
  drafted,
  endsOf,
  eventsSince,
  giveBack,
  heardSoFar,
  leaves,
  need,
  ordered,
  plant,
  progress,
  read,
  readNeed,
  receive,
  refused,
  several,
  stored,
  storedNeed,
  thrown,
  toldBy,
  trail,
  versionOf,
  type ClosingWorld,
  type Need,
  type Order,
} from './helpers/order-closing-world';

// The realtime publisher's one way out is watched; everything still reaches the real emitter.
vi.mock('../../src/infrastructure/realtime/socket-server', async (importOriginal) => {
  const actual = await importOriginal<typeof SocketServer>();
  return { ...actual, emitToRoom: vi.fn(actual.emitToRoom) };
});

let here: ClosingWorld;
beforeAll(async () => {
  here = await bootOrderClosing('order-receiving');
}, 240_000);
afterEach(closingHeldAfterEach);
afterAll(stopAdministration);

/** One line of `qty` reams, bought for a request of its own. */
const alone = async (qty: number): Promise<{ order: Order; pr: Need }> => {
  const pr = await need([[here.paper, qty]]);
  return { order: await ordered([{ for: [[pr, qty]] }]), pr };
};
/** An order of 10 reams for two requests, the older's 6 before the newer's 4. */
const shared = async (): Promise<{ order: Order; older: Need; newer: Need }> => {
  const [older, newer] = [await need([[here.paper, 6]]), await need([[here.paper, 4]])];
  const order = await ordered([
    {
      for: [
        [older, 6],
        [newer, 4],
      ],
    },
  ]);
  return { order, older, newer };
};
const NOT_RECEIVABLE = ['purchaseOrderId:notReceivable'];

describe('what a posted receipt adds to its order (P5 plan §7.8)', () => {
  it('adds what it accepted, store by store, and the last of it closes the order and its requests', async () => {
    const { paper, toner, storeB, keeper } = here;
    const pr = await need([
      [paper, 5],
      [toner, 3],
    ]);
    const order = await ordered([{ for: [[pr, 5]] }, { for: [[pr, 3, 1]], store: storeB }]);
    const [from, version] = [heardSoFar(), await versionOf(pr)];

    const first = await receive(order, [[0, 2]]);
    expect(first).toMatchObject({ closed: false, requests: [], closedRequests: [] });
    expect(first.order).toMatchObject({ receiptStatus: 'partiallyReceived', status: 'issued' });
    expect(await progress(order)).toEqual(['issued', 'partiallyReceived', [2, 0], [0, 0]]);
    await receive(order, [[1, 3]], { store: storeB });
    expect(await progress(order)).toEqual(['issued', 'partiallyReceived', [2, 0], [3, 0]]);
    // Nothing was given back, so the request was not touched.
    expect(await versionOf(pr)).toBe(version);
    expect(await read(order)).toMatchObject({ version: order.version + 2, closedAt: null });

    const at = new Date('2026-12-20T09:15:00.000Z');
    let last: Awaited<ReturnType<typeof receive>> | undefined;
    // Its caller tells of it, once its own transaction is committed.
    const rooms = await toldBy(async () => {
      last = await receive(order, [[0, 3]], { at });
    });
    expect(last).toMatchObject({
      closed: true,
      order: { status: 'closed', receiptStatus: 'fullyReceived', closedAt: at },
      requests: [{ id: pr.id, branchId: here.atA.branchId }],
      closedRequests: [{ number: pr.number, status: 'closed', closedAt: at }],
    });
    expect([rooms, eventsSince(from, order, pr)]).toEqual([[], []]);
    expect((await trail('purchaseRequest', pr)).map(({ action }) => action)).toEqual(['create']);

    expect(await progress(order)).toEqual(['closed', 'fullyReceived', [5, 0], [3, 0]]);
    expect((await stored(order)).updatedBy?.toHexString()).toBe(keeper.id);
    // Nobody ended it, and no reason was given: the goods did.
    expect(await read(order)).toMatchObject({
      version: order.version + 3,
      closedAt: at.toISOString(),
      closedByUserId: null,
      closedByName: null,
      closeReason: null,
    });
    expect(await bought(pr)).toEqual(['closed', 'fullyOrdered', [5, 0], [3, 0]]);
    expect(await readNeed(pr)).toMatchObject({ version: version + 1, closedAt: at.toISOString() });
  });

  it('is complete once what was not cancelled has come, and closes no request that is not all bought', async () => {
    const pr = await need([[here.paper, 9]]);
    const order = await ordered([{ for: [[pr, 7]] }]);
    const now = answered(await cut(order, [[0, 3]]));
    await thrown(receive(now, [[0, 5]]), 422, BLOCKED, ['lines.0.acceptedQty:qtyTooLarge:4']);
    const { closed, requests, closedRequests } = await receive(now, [[0, 4]]);
    expect({ closed, requests, closedRequests }).toEqual({
      closed: true,
      requests: [{ id: pr.id, branchId: here.atA.branchId }],
      closedRequests: [],
    });
    expect(await progress(order)).toEqual(['closed', 'fullyReceived', [4, 3]]);
    expect(await bought(pr)).toEqual(['approved', 'partiallyOrdered', [4, 0]]);
  });

  it('leaves open a request, all of it ordered, while another order still waits for its goods', async () => {
    const pr = await need([[here.paper, 8]]);
    const [one, other] = [await ordered([{ for: [[pr, 5]] }]), await ordered([{ for: [[pr, 3]] }])];
    expect(await receive(one, [[0, 5]])).toMatchObject({ closed: true, closedRequests: [] });
    expect(await bought(pr)).toEqual(['approved', 'fullyOrdered', [8, 0]]);
    expect((await receive(other, [[0, 3]])).closedRequests).toHaveLength(1);
    expect(await bought(pr)).toEqual(['closed', 'fullyOrdered', [8, 0]]);
  });

  it('writes the requests by their id, whichever is the older, so that two orders meet on the same one first', async () => {
    const [one, two] = [await need([[here.paper, 3]]), await need([[here.paper, 3]])];
    await plant('need', two, { $set: { approvedAt: new Date('2026-01-05T08:00:00.000Z') } });
    const order = await ordered([
      {
        for: [
          [one, 3],
          [two, 3],
        ],
      },
    ]);
    // The order names the older first, which came second.
    const named = order.lines[0]?.sources.map(({ purchaseRequestId }) => purchaseRequestId);
    expect(named).toEqual([two.id, one.id]);
    const { requests } = await receive(order, [[0, 6]]);
    expect(requests.map(({ id }) => id)).toEqual([one.id, two.id]);
  });

  it('counts even when it accepted nothing: whoever read the order before it is out of date', async () => {
    const { order, pr } = await alone(5);
    const { closed } = await receive(order, [[0, 0]]);
    expect(closed).toBe(false);
    expect(await progress(order)).toEqual(['issued', 'notReceived', [0, 0]]);
    expect((await stored(order)).__v).toBe(order.version + 1);
    refused(await cut(order, [[0, 1]]), 409, STALE);
    expect(await bought(pr)).toEqual(['approved', 'fullyOrdered', [5, 0]]);
  });

  it('answers every line it cannot take, by its place on the receipt, and takes none of the others', async () => {
    const { paper, toner, storeA, storeB } = here;
    const pr = await need([
      [paper, 5],
      [toner, 3],
    ]);
    const order = await ordered([{ for: [[pr, 5]] }, { for: [[pr, 3, 1]], store: storeB }]);
    await receive(order, [[0, 1]]);
    await leaves({ orders: [order], needs: [pr] }, async () => {
      await thrown(
        receive(order, [
          [0, 5, 0],
          [1, 1, 2],
          [7, 1, 3],
          [0, 1, 5],
        ]),
        422,
        BLOCKED,
        [
          'lines.0.acceptedQty:qtyTooLarge:4',
          'lines.2.poLineId:otherWarehouse',
          'lines.3.poLineId:unknownLine',
          'lines.5.poLineId:duplicateLine',
        ],
      );
      // One line that fits does not land beside one that does not.
      await thrown(
        receive(
          order,
          [
            [1, 4, 0],
            [0, 1, 1],
          ],
          { store: storeB },
        ),
        422,
        BLOCKED,
        ['lines.0.acceptedQty:qtyTooLarge:3', 'lines.1.poLineId:otherWarehouse'],
      );
      // A line it refused whole is the order's and the store's too.
      await thrown(
        receive(order, [
          [0, 1],
          [1, 0],
        ]),
        422,
        BLOCKED,
        ['lines.1.poLineId:otherWarehouse'],
      );
      await thrown(receive(order, [[7, 0]], { store: storeA }), 422, BLOCKED, [
        'lines.0.poLineId:unknownLine',
      ]);
    });
  });

  it('is taken by an issued order alone', async () => {
    const { needs, from } = await several(1, 30);
    const lines = needs.map((pr) => ({ for: [[pr, 5]] as const }));
    const draft = await drafted(lines, from);
    await thrown(receive(draft, [[0, 1]]), 422, BLOCKED, NOT_RECEIVABLE);
    for (const status of ['pendingApproval', 'approved'] as const) {
      const order = await ordered(lines, status, from);
      await thrown(receive(order, [[0, 1]]), 422, BLOCKED, NOT_RECEIVABLE);
    }
    const cancelled = await ordered(lines, 'issued', from);
    answered(await cancel(cancelled));
    const whole = await ordered(lines, 'issued', from);
    await receive(whole, [[0, 5]]);
    const short = await ordered(lines, 'issued', from);
    await receive(short, [[0, 1]]);
    answered(await close(await read(short)));
    await leaves({ orders: [cancelled, whole, short] }, async () => {
      for (const order of [cancelled, whole, short]) {
        for (const qty of [1, 0]) {
          await thrown(receive(order, [[0, qty]]), 422, BLOCKED, NOT_RECEIVABLE);
        }
      }
    });
    const nowhere = { ...whole, id: 'f'.repeat(24) };
    await thrown(receive(nowhere, [[0, 1]]), 422, BLOCKED, NOT_RECEIVABLE);
  });
});

describe('what a return gives back to the order its goods came on (P5 plan §7.9)', () => {
  it.each([false, true])(
    'an order still issued waits for them again, whatever the return says it is (an entry error: %s)',
    async (entryError) => {
      const { order, pr } = await alone(8);
      await receive(order, [[0, 5]]);
      const versions = [(await stored(order)).__v, await versionOf(pr)];
      const back = await giveBack(order, [[0, 2]], entryError);
      expect(back).toMatchObject({ gaveBack: true, reopened: false, sources: [], requests: [] });
      expect(back.order).toMatchObject({ status: 'issued', receiptStatus: 'partiallyReceived' });
      expect(await progress(order)).toEqual(['issued', 'partiallyReceived', [3, 0]]);
      // The same line twice on the return is their sum.
      await giveBack(
        order,
        [
          [0, 1],
          [0, 2],
        ],
        entryError,
      );
      expect(await progress(order)).toEqual(['issued', 'notReceived', [0, 0]]);
      expect([(await stored(order)).__v, await versionOf(pr)]).toEqual([
        (versions[0] ?? 0) + 2,
        versions[1],
      ]);
      // A receipt was posted on it all the same, so it is never cancelled.
      expect(endsOf(await read(order))).toEqual(['close:on', 'cancelRemainder:on']);
      expect((await receive(order, [[0, 8]])).closed).toBe(true);
    },
  );

  it.each(['by its last receipt', 'short'])(
    'an order that was closed %s is not given back real goods',
    async (how) => {
      const { order, pr } = await alone(8);
      await receive(order, [[0, how === 'short' ? 5 : 8]]);
      if (how === 'short') answered(await close(await read(order)));
      await leaves({ orders: [order], needs: [pr] }, async () => {
        expect(await giveBack(order, [[0, 4]], false)).toMatchObject({
          order: { status: 'closed', receiptStatus: 'fullyReceived' },
          ...{ gaveBack: false, reopened: false, sources: [], requests: [] },
        });
      });
    },
  );

  it('an entry error on a completed order issues it again, its closed requests as they are, until it is complete', async () => {
    const pr = await need([[here.paper, 8]]);
    const open = await need([[here.paper, 5]]);
    const order = await ordered([
      {
        for: [
          [pr, 8],
          [open, 2],
        ],
      },
    ]);
    await receive(order, [[0, 10]]);
    expect(await bought(pr)).toEqual(['closed', 'fullyOrdered', [8, 0]]);
    expect(await bought(open)).toEqual(['approved', 'partiallyOrdered', [2, 0]]);
    expect(await read(order)).toMatchObject({ closedRequests: [] });

    const requests = [await storedNeed(pr), await storedNeed(open)];
    const back = await giveBack(order, [[0, 3]], true);
    expect(back).toMatchObject({ gaveBack: true, reopened: true, sources: [], requests: [] });
    expect(back.order).toMatchObject({
      status: 'issued',
      receiptStatus: 'partiallyReceived',
      closedAt: null,
    });
    expect([await storedNeed(pr), await storedNeed(open)]).toEqual(requests);
    const now = await read(order);
    expect(now).toMatchObject({
      status: 'issued',
      receiptStatus: 'partiallyReceived',
      closedAt: null,
      closedRequests: [pr.number],
    });
    expect(endsOf(now)).toEqual(['close:on', 'cancelRemainder:on']);

    // Complete again, it settles the request that is open, and leaves alone the one that is not.
    const version = await versionOf(pr);
    const again = await receive(order, [[0, 3]]);
    expect(again).toMatchObject({ closed: true, closedRequests: [] });
    expect(again.requests.map(({ id }) => id)).toEqual([open.id]);
    expect(await versionOf(pr)).toBe(version);
    expect(await progress(order)).toEqual(['closed', 'fullyReceived', [10, 0]]);
    expect((await read(order)).closedRequests).toEqual([]);
  });

  it('an entry error of all that came reopens the order as one that nothing has come of', async () => {
    const { order } = await alone(4);
    await receive(order, [[0, 4]]);
    await giveBack(order, [[0, 4]], true);
    expect(await progress(order)).toEqual(['issued', 'notReceived', [0, 0]]);
    expect(endsOf(await read(order))).toEqual(['close:on', 'cancelRemainder:on']);
  });

  it('what a reopened order then cancels is cancelled on a request that has closed, and not bought again', async () => {
    const [older, newer] = [await need([[here.paper, 6]]), await need([[here.paper, 9]])];
    const order = await ordered([
      {
        for: [
          [older, 6],
          [newer, 4],
        ],
      },
    ]);
    await receive(order, [[0, 10]]);
    await giveBack(order, [[0, 8]], true);
    // The newer is approved still, and is asked for again; the older has closed.
    const now = answered(await cut(await read(order), [[0, 5]]));
    expect(await bought(newer)).toEqual(['approved', 'notOrdered', [0, 0]]);
    expect(await bought(older)).toEqual(['closed', 'fullyOrdered', [5, 1]]);
    expect(now.closedRequests).toEqual([older.number]);
    const from = heardSoFar();
    answered(await close(now));
    expect(await progress(order)).toEqual(['closed', 'fullyReceived', [2, 8]]);
    expect(await bought(older)).toEqual(['closed', 'fullyOrdered', [2, 4]]);
    // It had closed before, so its close is neither told nor written again.
    expect(eventsSince(from, older)).toEqual([]);
    expect((await trail('purchaseRequest', older)).map(({ action }) => action)).toEqual(['create']);
    expect((await trail('purchaseOrder', order)).at(-1)?.changes.at(-1)).toMatchObject({
      field: 'givenBack',
      new: [{ purchaseRequest: older.number, qty: 3 }],
    });
  });

  it('an entry error on an order that ended short leaves it ended, and gives the goods back to its requests, the newest first', async () => {
    const [first, second, third] = [
      await need([
        [here.paper, 4],
        [here.toner, 3],
      ]),
      await need([[here.paper, 3]]),
      await need([[here.paper, 5]]),
    ];
    const order = await ordered([
      {
        for: [
          [first, 4],
          [second, 3],
          [third, 2],
        ],
      },
      { for: [[first, 3, 1]] },
    ]);
    await receive(order, [
      [0, 8],
      [1, 3],
    ]);
    answered(await close(await read(order)));
    // The ream that never came was the third's, which now has one of the two asked of its five.
    expect(await bought(third)).toEqual(['approved', 'partiallyOrdered', [1, 0]]);
    expect(await bought(second)).toEqual(['closed', 'fullyOrdered', [3, 0]]);
    expect(await bought(first)).toEqual(['closed', 'fullyOrdered', [4, 0], [3, 0]]);
    const { closedAt, closeReason } = await stored(order);

    const back = await giveBack(
      order,
      [
        [0, 5],
        [1, 2],
      ],
      true,
    );
    expect(back).toMatchObject({ gaveBack: true, reopened: false });
    expect(back.order).toMatchObject({ status: 'closed', receiptStatus: 'fullyReceived' });
    expect(
      back.sources.map(({ purchaseRequestNumber, itemCode, qty }) => [
        purchaseRequestNumber,
        itemCode,
        qty,
      ]),
    ).toEqual([
      [first.number, here.paper.code, 1],
      [second.number, here.paper.code, 3],
      [third.number, here.paper.code, 1],
      [first.number, here.toner.code, 2],
    ]);
    const ids = [first.id, second.id, third.id].sort();
    expect(back.requests).toEqual(ids.map((id) => ({ id, branchId: here.atA.branchId })));
    expect(await progress(order)).toEqual(['closed', 'fullyReceived', [3, 6], [1, 2]]);
    expect(await stored(order)).toMatchObject({ closedAt, closeReason });
    // The third is still open to be bought again; the two that closed take theirs as cancelled.
    expect(await bought(third)).toEqual(['approved', 'notOrdered', [0, 0]]);
    expect(await bought(second)).toEqual(['closed', 'notOrdered', [0, 3]]);
    expect(await bought(first)).toEqual(['closed', 'fullyOrdered', [3, 1], [1, 2]]);
    refused(await close(await read(order)), 422, NOT_IN_STATUS, ['status:closed']);
  });

  it('never gives back more than came, nor to an order that received nothing', async () => {
    const { needs, from } = await several(1, 32);
    const lines = needs.map((pr) => ({ for: [[pr, 8]] as const }));
    const order = await ordered(lines, 'issued', from);
    await receive(order, [[0, 5]]);
    const short = await ordered(lines, 'issued', from);
    await receive(short, [[0, 5]]);
    answered(await close(await read(short)));
    const approved = await ordered(lines, 'approved', from);
    const cancelled = await ordered(lines, 'issued', from);
    answered(await cancel(cancelled));
    const orders = [order, short, approved, cancelled];
    await leaves({ orders, needs }, async () => {
      for (const [one, qty] of [
        [order, 6],
        [short, 6],
        [approved, 1],
        [cancelled, 1],
        [{ ...order, id: 'f'.repeat(24) }, 1],
      ] as const) {
        await thrown(giveBack(one, [[0, qty]], true), 500, 'INTERNAL');
      }
      // Of two returns that would each fit, the second has nothing left to take.
      await thrown(
        giveBack(
          order,
          [
            [0, 3],
            [0, 3],
          ],
          false,
        ),
        500,
        'INTERNAL',
      );
    });
  });
});

describe('a posting undone whole (P5 plan §7.8)', () => {
  it('a receipt whose later step fails leaves no trace: not its row, the order, nor the request it closed', async () => {
    const { order, pr } = await alone(5);
    await leaves({ orders: [order], needs: [pr] }, async () => {
      const failed = receive(order, [[0, 5]], { fail: new Error('the stock was not written') });
      await expect(failed).rejects.toThrow('the stock was not written');
    });
    // No receipt stands on it, so it is still cancelled and not closed.
    expect(endsOf(await read(order))).toEqual(['cancel:on', 'cancelRemainder:on']);
  });

  it('nor does one whose requests cannot be written, a return of an entry error among them', async () => {
    const { order, older, newer } = await shared();
    const needs = [older, newer];
    const { storeOrderStatus: write } = administrationPurchaseRequestRepository;
    // The second request's: the order and the first are written by then.
    const failsOnTheSecond = (): void => {
      vi.spyOn(administrationPurchaseRequestRepository, 'storeOrderStatus')
        .mockImplementationOnce(write)
        .mockRejectedValueOnce(new Error('the disk is full'));
    };
    failsOnTheSecond();
    await leaves({ orders: [order], needs }, async () => {
      await expect(receive(order, [[0, 10]])).rejects.toThrow('the disk is full');
    });
    await receive(order, [[0, 9]]);
    answered(await close(await read(order)));
    failsOnTheSecond();
    await leaves({ orders: [order], needs }, async () => {
      await expect(giveBack(order, [[0, 5]], true)).rejects.toThrow('the disk is full');
    });
  });
});
