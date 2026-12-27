// Goods receipts of one purchase order at once, and one against each act that ends the order or cuts it, on
// a real MongoDB replica set (P5.5; P5 plan §7.8, §7.11, §12.2; ADR-050): the two that fit and the two that
// do not; a receipt or a draft that lands just before a cancel, a close or the cancel of a part writes; and
// the last receipts beside another order's, a close, or the cancel of what is left of a request that they
// share. After every case orders, requests, postings and stores agree.
//
// What one receipt or one return moves by itself is `administration-order-receiving.spec.ts`, over the same
// world, and it says too why the orders' own functions are asked here. In one file the two took over a
// minute.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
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
  bootOrderClosing,
  bought,
  cancel,
  close,
  closingHeldAfterEach,
  cut,
  cutNeed,
  draftReceipt,
  eventsSince,
  heardSoFar,
  need,
  ordered,
  progress,
  read,
  readNeed,
  receive,
  refused,
  several,
  stored,
  thrown,
  versionOf,
  type Answer,
  type ClosingWorld,
  type Need,
  type Order,
} from './helpers/order-closing-world';

let here: ClosingWorld;
beforeAll(async () => {
  here = await bootOrderClosing('order-receiving-races');
}, 240_000);
afterEach(closingHeldAfterEach);
afterAll(stopAdministration);

/** One line of `qty` reams, bought for a request of its own. */
const alone = async (qty: number): Promise<{ order: Order; pr: Need }> => {
  const pr = await need([[here.paper, qty]]);
  return { order: await ordered([{ for: [[pr, qty]] }]), pr };
};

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
