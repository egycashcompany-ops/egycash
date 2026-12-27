// What a goods receipt and a supplier return move of a purchase order, and of the requests it bought for
// (P5.5; P5 plan §12.2; ADR-050), on a real MongoDB replica set. What is asked here is the two functions of
// the orders that both postings call, as a posting calls them: in a transaction that the caller opened,
// beside the caller's own row. The postings themselves are their documents' own suites'. Covered: a
// receipt of a part, of all of it and of nothing; what each status and each line refuses; several at once,
// and one against each act that ends an order or cuts it; the share each request is given back; the
// reopening; and a posting undone whole. After every case, whatever it was about, orders, requests,
// postings and stores agree.
//
// The acts themselves are `administration-order-closing.spec.ts`, over the same world.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type * as SocketServer from '../../src/infrastructure/realtime/socket-server';
import { administrationPurchaseRequestRepository } from '../../src/modules/administration/procurement/purchase-requests/purchase-request.repository';
import {
  setAdministrationHookForTests,
  type AdministrationHookPoint,
} from '../../src/modules/administration/shared/test-hooks';
import { AppError } from '../../src/shared/errors';
import { stopAdministration } from './helpers/administration-fixtures';
import {
  BLOCKED,
  NOT_IN_STATUS,
  STALE,
  answered,
  awarded,
  bootOrderClosing,
  bought,
  cancel,
  close,
  closingHeldAfterEach,
  cut,
  cutNeed,
  draftReceipt,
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
  stored,
  storedNeed,
  thrown,
  toldBy,
  trail,
  versionOf,
  type Answer,
  type Award,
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
/**
 * `n` requests of `qty` reams, and an award for all of them: the award is the slow part of an order, and
 * a race is run several times.
 */
const several = async (n: number, qty: number): Promise<{ needs: Need[]; from: Award }> => {
  const needs: Need[] = [];
  for (let i = 0; i < n; i += 1) needs.push(await need([[here.paper, qty]]));
  return { needs, from: await awarded([{ for: needs.map((pr) => [pr, qty] as const) }]) };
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

describe('a receipt beside another, and beside an act on its order', () => {
  /** What each of several acts came to: `done`, or why not. */
  const outcomes = async (...acts: Promise<unknown>[]): Promise<string[]> =>
    (await Promise.allSettled(acts)).map((one) => {
      if (one.status === 'fulfilled') return 'done';
      const error: unknown = one.reason;
      if (!(error instanceof AppError)) throw error;
      const said = (error.details ?? []).map(({ code }) => code);
      return [String(error.httpStatus), ...said].join(' ');
    });
  /** The same, of an act over HTTP. */
  const asOutcome = async (act: Promise<Answer>): Promise<void> => {
    const res = await act;
    if (res.status === 200) return;
    const { error } = res.body as { error: { details?: { field: string; code: string }[] } };
    throw new AppError('INTERNAL', res.status, 'refused', {
      details: (error.details ?? []).map((one) => ({ ...one, message: '' })),
    });
  };

  it('two that fit both land, in any order, and one of them closes the order', async () => {
    const { order, pr } = await alone(10);
    const landed = await Promise.all([receive(order, [[0, 4]]), receive(order, [[0, 6]])]);
    expect(landed.map(({ closed }) => closed).sort()).toEqual([false, true]);
    expect(await progress(order)).toEqual(['closed', 'fullyReceived', [10, 0]]);
    expect((await stored(order)).__v).toBe(order.version + 2);
    expect(await bought(pr)).toEqual(['closed', 'fullyOrdered', [10, 0]]);
  });

  it('of two that do not fit together one lands, and the other is told what is left', async () => {
    const { order } = await alone(10);
    expect((await outcomes(receive(order, [[0, 6]]), receive(order, [[0, 6]]))).sort()).toEqual([
      '422 qtyTooLarge',
      'done',
    ]);
    expect(await progress(order)).toEqual(['issued', 'partiallyReceived', [6, 0]]);
    await thrown(receive(order, [[0, 6]]), 422, BLOCKED, ['lines.0.acceptedQty:qtyTooLarge:4']);
  });

  /** What lands just before an act writes, and what the act then hears. */
  interface Overtaken {
    act: (order: Order) => Promise<Answer>;
    point: AdministrationHookPoint;
    /** What had come as the act was asked for, and what the receipt that overtakes it brings. */
    before?: number;
    lands: number;
    /** Whether another is in draft all the while: it cannot be posted on an order that has closed. */
    draft?: true;
    hears: [status: number, code: string, details?: string[]];
  }
  const overtaken: Record<'cancel' | 'close' | 'part', Pick<Overtaken, 'act' | 'point'>> = {
    cancel: { act: cancel, point: 'purchaseOrder.cancel.beforeWrite' },
    close: { act: close, point: 'purchaseOrder.close.beforeWrite' },
    part: {
      act: (order) => cut(order, [[0, 3]]),
      point: 'purchaseOrder.cancelRemainder.beforeWrite',
    },
  };
  const closed = ['status:closed'];
  it.each<[string, Overtaken]>([
    ['a cancel, for a receipt', { ...overtaken.cancel, lands: 2, hears: [409, STALE] }],
    [
      'a cancel, for a receipt that accepted nothing',
      { ...overtaken.cancel, lands: 0, hears: [409, STALE] },
    ],
    [
      'a cancel, for a receipt of all of it',
      { ...overtaken.cancel, lands: 10, hears: [422, NOT_IN_STATUS, closed] },
    ],
    [
      'a close, for one receipt more',
      { ...overtaken.close, before: 2, lands: 3, hears: [409, STALE] },
    ],
    [
      'a close, for the last receipt',
      { ...overtaken.close, before: 2, lands: 8, hears: [422, NOT_IN_STATUS, closed] },
    ],
    [
      'a close, for the last receipt, while another is in draft',
      { ...overtaken.close, before: 2, lands: 8, draft: true, hears: [422, NOT_IN_STATUS, closed] },
    ],
    [
      'the cancel of a part, for a receipt that leaves room for it',
      { ...overtaken.part, lands: 2, hears: [409, STALE] },
    ],
    [
      'the cancel of a part, for a receipt that took some of it',
      {
        ...overtaken.part,
        lands: 8,
        hears: [422, BLOCKED, ['lines.0.qty:qtyTooLarge:2']],
      },
    ],
    [
      'the cancel of a part, for a receipt that left no more than it',
      { ...overtaken.part, lands: 7, hears: [422, BLOCKED, ['lines:nothingLeft:close']] },
    ],
    [
      'the cancel of a part, for the last receipt',
      { ...overtaken.part, lands: 10, hears: [422, NOT_IN_STATUS, closed] },
    ],
  ])(
    'refuses %s: it lands just before the write',
    async (_, { act, point, before = 0, lands, draft, hears }) => {
      const { order, pr } = await alone(10);
      if (before > 0) await receive(order, [[0, before]]);
      if (draft) await draftReceipt(order, here.storeA, here.mona);
      const now = await read(order);
      setAdministrationHookForTests(point, async () => {
        await receive(order, [[0, lands]]);
      });
      refused(await act(now), ...hears);
      expect((await progress(order)).at(-1)).toEqual([before + lands, 0]);
      expect((await bought(pr)).at(-1)).toEqual([10, 0]);
    },
  );

  it('a draft written before the cancel or the close writes stops it as well', async () => {
    const { order } = await alone(5);
    let draft = '';
    const drafts = async (): Promise<void> => {
      draft = await draftReceipt(order, here.storeA, here.mona);
    };
    setAdministrationHookForTests('purchaseOrder.cancel.beforeWrite', drafts);
    refused(await cancel(order), 422, BLOCKED, [`receipts:draft:${draft}`]);
    const { order: other } = await alone(5);
    await receive(other, [[0, 1]]);
    setAdministrationHookForTests('purchaseOrder.close.beforeWrite', async () => {
      draft = await draftReceipt(other, here.storeA, here.hala);
    });
    refused(await close(await read(other)), 422, BLOCKED, [`receipts:draft:${draft}`]);
  });

  it.each<[string, (order: Order) => Promise<Answer>, number]>([
    ['a cancel', cancel, 0],
    ['a close', close, 1],
    ['the cancel of a part', (order) => cut(order, [[0, 4]]), 0],
  ])(
    'left to themselves, a receipt and %s land one before the other, and never both',
    async (_, act, before) => {
      const { needs, from } = await several(4, 6);
      for (const pr of needs) {
        const order = await ordered([{ for: [[pr, 6]] }], 'issued', from);
        if (before > 0) await receive(order, [[0, before]]);
        const now = await read(order);
        const [receipt, ended] = await outcomes(receive(order, [[0, 3]]), asOutcome(act(now)));
        if (receipt === 'done') {
          expect(ended).toMatch(/^(409|422 posted|422 qtyTooLarge)$/);
          expect(await progress(order)).toEqual(['issued', 'partiallyReceived', [before + 3, 0]]);
        } else {
          expect([receipt, ended]).toEqual([
            expect.stringMatching(/^422 (notReceivable|qtyTooLarge)$/),
            'done',
          ]);
          expect((await stored(order)).lines[0]?.receivedQty).toBe(before);
        }
      }
    },
  );

  it('the last receipts of two orders close the request they share once', async () => {
    const { needs, from } = await several(4, 7);
    for (const pr of needs) {
      const [one, other] = [
        await ordered([{ for: [[pr, 3]] }], 'issued', from),
        await ordered([{ for: [[pr, 4]] }], 'issued', from),
      ];
      const version = await versionOf(pr);
      const last = await Promise.all([receive(one, [[0, 3]]), receive(other, [[0, 4]])]);
      expect(last.map(({ closed }) => closed)).toEqual([true, true]);
      expect(last.flatMap(({ closedRequests }) => closedRequests)).toHaveLength(1);
      expect(await bought(pr)).toEqual(['closed', 'fullyOrdered', [7, 0]]);
      // Each wrote it, so that the second saw the first.
      expect(await versionOf(pr)).toBe(version + 2);
    }
  });

  it('a close and the last receipt of another order take the requests they share in one order', async () => {
    const { needs, from } = await several(20, 8);
    for (let i = 0; i < needs.length; i += 2) {
      const [older, newer] = needs.slice(i, i + 2);
      if (older === undefined || newer === undefined) throw new Error('they go in pairs');
      const both = (qty: number): Promise<Order> =>
        ordered(
          [
            {
              for: [
                [older, qty],
                [newer, qty],
              ],
            },
          ],
          'issued',
          from,
        );
      const [short, whole] = [await both(5), await both(3)];
      await receive(short, [[0, 6]]);
      const now = await read(short);
      const versions = [await versionOf(older), await versionOf(newer)];
      const [closed, last] = await Promise.all([close(now), receive(whole, [[0, 6]])]);
      expect(answered(closed).status).toBe('closed');
      expect(last.closed).toBe(true);
      // The older kept its 5 and its 3 and is all bought; of the newer's 5, one came.
      expect(await bought(older)).toEqual(['closed', 'fullyOrdered', [8, 0]]);
      expect(await bought(newer)).toEqual(['approved', 'partiallyOrdered', [4, 0]]);
      expect([await versionOf(older), await versionOf(newer)]).toEqual(versions.map((v) => v + 2));
    }
  });

  it('a request’s own cancel beside the last receipt closes it once, whichever came first', async () => {
    const { needs, from: award } = await several(4, 8);
    for (const pr of needs) {
      const order = await ordered([{ for: [[pr, 5]] }], 'issued', award);
      const seen = await readNeed(pr);
      const from = heardSoFar();
      const [answer, last] = await Promise.all([cutNeed(seen), receive(order, [[0, 5]])]);
      expect(last.closed).toBe(true);
      if (answer.status === 409) answered(await cutNeed(await readNeed(pr)));
      else answered(answer);
      expect(await bought(pr)).toEqual(['closed', 'fullyOrdered', [5, 3]]);
      // Told by whichever closed it: the cancel here, or the receipt's own caller.
      expect(eventsSince(from, pr)).toHaveLength(1 - last.closedRequests.length);
    }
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
