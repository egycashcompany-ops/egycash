// The posting of a goods receipt beside another act on its order or on a request of it, over real HTTP and a
// real database (P5 plan §7.10, §7.11, §12.2; P5.8a): the order cancelled, closed short or cut in part; the
// first draft of it being born; the request cut, or bought by another order; and goods that go back. What
// meets the receipt itself, its store or its balance is `administration-goods-receipt-posting-races.spec.ts`'s,
// which says how a race is asserted; what a return meets is `administration-supplier-return-races.spec.ts`'s.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type * as SocketServer from '../../src/infrastructure/realtime/socket-server';
import { type AdministrationHookPoint } from '../../src/modules/administration/shared/test-hooks';
import { stopAdministration } from './helpers/administration-fixtures';
import {
  begun,
  came,
  edit,
  got,
  letGo,
  movementsOf,
  numbersGiven,
  orderOf,
  post,
  posted,
  rowOf,
  write,
  type Read,
} from './helpers/goods-receipt-world';
import {
  TIMES,
  meanwhile,
  orderFor,
  poolOf,
  requests,
  statuses,
  told,
  type Refusal,
} from './helpers/goods-receipt-races-world';
import {
  BLOCKED,
  NOT_IN_STATUS,
  STALE,
  answered,
  arrives,
  bought,
  cancel,
  close,
  cut,
  cutNeed,
  draftSaid,
  eventsSince,
  heardSoFar,
  progress,
  read,
  readNeed,
  refused,
  trail,
  versionOf,
  type Answer,
  type Need,
  type Order,
} from './helpers/order-closing-world';
import {
  back,
  begun as begunReturn,
  bootReturns,
  post as postReturn,
  received,
  returnsHeldAfterEach,
  type ReturnWorld,
} from './helpers/supplier-return-world';

// The realtime publisher's one way out is watched; everything still reaches the real emitter.
vi.mock('../../src/infrastructure/realtime/socket-server', async (importOriginal) => {
  const actual = await importOriginal<typeof SocketServer>();
  return { ...actual, emitToRoom: vi.fn(actual.emitToRoom) };
});

let here: ReturnWorld;
beforeAll(async () => {
  here = await bootReturns('receipt-order-races');
  await poolOf(here.paper, 4 * TIMES + 1);
}, 240_000);
afterEach(returnsHeldAfterEach);
afterAll(stopAdministration);

describe('beside an act that ends its order, or a part of it (P5 plan §7.10, §7.11)', () => {
  interface Overtaken {
    act: (order: Order) => Promise<Answer>;
    point: AdministrationHookPoint;
    /** What had come as the act was asked for, and what the receipt that overtakes it accepts. */
    before: number;
    lands: number;
    hears: Refusal;
    /** What it hears when it is asked again of the order as it then stands; or how far that one comes. */
    again: ((number: string) => Refusal) | unknown[];
  }
  const cancels = { act: cancel, point: 'purchaseOrder.cancel.beforeWrite', before: 0 } as const;
  const closes = { act: close, point: 'purchaseOrder.close.beforeWrite', before: 2 } as const;
  const cuts = {
    act: (order: Order) => cut(order, [[0, 3]]),
    ...({ point: 'purchaseOrder.cancelRemainder.beforeWrite', before: 0 } as const),
  };
  const closed: Refusal = [422, NOT_IN_STATUS, ['status:closed']];
  const wasPosted = (number: string): Refusal => [422, BLOCKED, [`receipts:posted:${number}`]];
  const over: Refusal = [422, BLOCKED, ['lines.0.qty:qtyTooLarge:2']];
  const none: Refusal = [422, BLOCKED, ['lines:nothingLeft:close']];
  it.each<[string, Overtaken]>([
    ['a cancel, by a part', { ...cancels, lands: 2, hears: [409, STALE], again: wasPosted }],
    [
      'a cancel, by goods that were all refused',
      { ...cancels, lands: 0, hears: [409, STALE], again: wasPosted },
    ],
    ['a cancel, by all of it', { ...cancels, lands: 8, hears: closed, again: () => closed }],
    [
      'a close, by one more',
      {
        ...{ ...closes, lands: 3, hears: [409, STALE] },
        again: ['closed', 'fullyReceived', [5, 3]],
      },
    ],
    ['a close, by the last', { ...closes, lands: 6, hears: closed, again: () => closed }],
    [
      'the cancel of a part, by one that leaves room for it',
      {
        ...{ ...cuts, lands: 2, hears: [409, STALE] },
        again: ['issued', 'partiallyReceived', [2, 3]],
      },
    ],
    [
      'the cancel of a part, by one that took some of it',
      { ...cuts, lands: 6, hears: over, again: () => over },
    ],
    [
      'the cancel of a part, by one that left no more than it',
      { ...cuts, lands: 5, hears: none, again: () => none },
    ],
    [
      'the cancel of a part, by the last',
      { ...cuts, lands: 8, hears: closed, again: () => closed },
    ],
  ])(
    'a receipt overtakes %s, which is judged again',
    async (_, { act, point, before, lands, hears, again }) => {
      const { paper, storeA } = here;
      const order = await orderOf([[paper, 8]]);
      if (before > 0) await arrives(order, [[0, before]]);
      const now = await read(order);
      let number = '';
      meanwhile(async () => {
        ({ number } = await arrives(order, [[0, lands]], { store: storeA }));
      }, point);
      refused(await act(now), ...hears);
      expect((await progress(order)).at(-1)).toEqual([before + lands, 0]);
      const res = await act(await read(order));
      if (typeof again === 'function') refused(res, ...again(number));
      else {
        answered(res);
        expect(await progress(order)).toEqual(again);
      }
    },
  );

  it.each([
    ['a cancel', cancel, 0],
    ['a close', close, 1],
  ] as const)(
    'left to themselves, a receipt lands beside %s, which its draft holds before and its goods after',
    async (_, act, before) => {
      const { mona, paper } = here;
      for (let i = 0; i < TIMES; i += 1) {
        const order = await orderOf([[paper, 8]]);
        if (before > 0) await arrives(order, [[0, before]]);
        const doc = await begun(order, [came(order, 0, 5)]);
        const now = await read(order);
        const [receipt, ended] = await Promise.all([post(mona, doc), act(now)]);
        got(receipt);
        expect(['409 STALE_DOCUMENT', '422 receipts:draft']).toContain(told(ended));
        expect(await progress(order)).toEqual(['issued', 'partiallyReceived', [before + 5, 0]]);
      }
    },
  );

  it('left to themselves, of a receipt and the cancel of a part that do not fit together one lands', async () => {
    const { mona, paper } = here;
    for (let i = 0; i < TIMES; i += 1) {
      const order = await orderOf([[paper, 8]]);
      const doc = await begun(order, [came(order, 0, 5)]);
      const [receipt, part] = await Promise.all([post(mona, doc), cut(order, [[0, 4]])]);
      if (receipt.status === 200) {
        expect(['409 STALE_DOCUMENT', '422 lines.0.qty:qtyTooLarge']).toContain(told(part));
        expect(await progress(order)).toEqual(['issued', 'partiallyReceived', [5, 0]]);
      } else {
        refused(receipt, 422, BLOCKED, ['lines.0.acceptedQty:qtyTooLarge:4']);
        answered(part);
        expect(await progress(order)).toEqual(['issued', 'notReceived', [0, 4]]);
        expect(await movementsOf(doc)).toEqual([]);
      }
    }
  });

  it('a draft that is being posted holds its order from its cancel and its close, and not a part of what is to come', async () => {
    const { mona, paper, storeA } = here;
    for (const [act, before] of [
      [cancel, 0],
      [close, 1],
    ] as const) {
      const order = await orderOf([[paper, 8]]);
      if (before > 0) await arrives(order, [[0, before]]);
      const doc = await begun(order, [came(order, 0, 4)]);
      const { createdAt } = await rowOf(doc);
      const now = await read(order);
      meanwhile(async () => {
        refused(await act(now), 422, BLOCKED, [
          `receipts:draft:${draftSaid(storeA, mona, createdAt)}`,
        ]);
      });
      got(await post(mona, doc));
      expect(await progress(order)).toEqual(['issued', 'partiallyReceived', [before + 4, 0]]);
    }
    const [fits, not] = [await orderOf([[paper, 8]]), await orderOf([[paper, 8]])];
    const doc = await begun(fits, [came(fits, 0, 5)]);
    meanwhile(async () => answered(await cut(fits, [[0, 3]])));
    got(await post(mona, doc));
    expect(await progress(fits)).toEqual(['closed', 'fullyReceived', [5, 3]]);

    const other = await begun(not, [came(not, 0, 5)]);
    const given = await numbersGiven();
    meanwhile(async () => answered(await cut(not, [[0, 4]])));
    refused(await post(mona, other), 422, BLOCKED, ['lines.0.acceptedQty:qtyTooLarge:4']);
    expect([await numbersGiven(), await movementsOf(other)]).toEqual([given, []]);
    const less = got(await edit(mona, other, { lines: [came(not, 0, 4)] }));
    got(await post(mona, less));
    expect(await progress(not)).toEqual(['closed', 'fullyReceived', [4, 4]]);
  });

  it.each([
    ['cancelled', cancel, 'purchaseOrder.cancel.beforeWrite', 0],
    ['closed short', close, 'purchaseOrder.close.beforeWrite', 1],
  ] as const)(
    'an order %s beside the birth of its first draft: the draft holds it, or stays on it and brings nothing',
    async (_, act, point, before) => {
      const { mona, paper, storeA } = here;
      const born = async (): Promise<[order: Order, now: Order]> => {
        const order = await orderOf([[paper, 8]]);
        if (before > 0) await arrives(order, [[0, before]]);
        return [order, await read(order)];
      };
      const holds = async (res: Answer, doc: { id: string }): Promise<void> => {
        const { createdAt } = await rowOf(doc);
        refused(res, 422, BLOCKED, [`receipts:draft:${draftSaid(storeA, mona, createdAt)}`]);
      };
      for (let i = 0; i < TIMES; i += 1) {
        const [order, now] = await born();
        const [draft, ended] = await Promise.all([
          write(mona, order, storeA, [came(order, 0, 2)]),
          act(now),
        ]);
        if (ended.status !== 200) {
          const doc = got(draft, 201);
          await holds(ended, doc);
          got(await post(mona, doc));
        } else if (draft.status === 201) {
          const doc = got(draft, 201);
          const given = await numbersGiven();
          expect(told(await post(mona, doc))).toBe('422 purchaseOrderId:notReceivable');
          expect([await movementsOf(doc), await numbersGiven()]).toEqual([[], given]);
          got(await letGo(mona, doc));
        } else {
          refused(draft, 422, BLOCKED, ['purchaseOrderId:notReceivable']);
        }
      }
      // Saved once the act had asked everything but this, which it asks where it writes.
      const [order, now] = await born();
      let doc: Read = { id: '', version: 0 };
      meanwhile(async () => {
        doc = await begun(order, [came(order, 0, 2)]);
      }, point);
      await holds(await act(now), doc);
      got(await post(mona, doc));
    },
  );

  it('a close that gives back to the newer of two requests, beside the last receipt of another order of both: both land', async () => {
    const { mona } = here;
    for (let i = 0; i < TIMES; i += 1) {
      const [older, newer] = requests(2) as [Need, Need];
      const both = (qty: number): Promise<Order> =>
        orderFor([
          [older, qty],
          [newer, qty],
        ]);
      const [short, whole] = [await both(5), await both(3)];
      await arrives(short, [[0, 6]]);
      const last = await begun(whole, [came(whole, 0, 6)]);
      const now = await read(short);
      const versions = [await versionOf(older), await versionOf(newer)];
      const from = heardSoFar();
      const [closing, receipt] = await Promise.all([close(now), post(mona, last)]);
      expect(answered(closing).status).toBe('closed');
      got(receipt);
      // The older kept its 5 and its 3 and is all bought; of the newer's 5, one came.
      expect(await bought(older)).toEqual(['closed', 'fullyOrdered', [8, 0]]);
      expect(await bought(newer)).toEqual(['approved', 'partiallyOrdered', [4, 0]]);
      expect([await versionOf(older), await versionOf(newer)]).toEqual(versions.map((v) => v + 2));
      expect(eventsSince(from, older, newer)).toHaveLength(1);
    }
  });

  it('a request’s own cancel of what is left beside its last receipt closes it once, whichever came first', async () => {
    const { mona } = here;
    const [held, ...free] = requests(1 + TIMES) as [Need, ...Need[]];
    const last = async (pr: Need) => {
      const order = await orderFor([[pr, 5]]);
      return { doc: await begun(order, [came(order, 0, 5)]), seen: await readNeed(pr) };
    };
    const closedOnce = async (pr: Need, from: number): Promise<void> => {
      expect(await bought(pr)).toEqual(['closed', 'fullyOrdered', [5, 3]]);
      expect(eventsSince(from, pr)).toHaveLength(1);
    };
    const { doc, seen } = await last(held);
    const since = heardSoFar();
    meanwhile(() => posted(doc), 'purchaseRequest.cancelRemainder.beforeWrite');
    // The receipt wrote the request, though it gave nothing back to it.
    refused(await cutNeed(seen), 409, STALE);
    expect(await bought(held)).toEqual(['approved', 'partiallyOrdered', [5, 0]]);
    answered(await cutNeed(await readNeed(held)));
    await closedOnce(held, since);

    for (const pr of free) {
      const one = await last(pr);
      const from = heardSoFar();
      const [receipt, cutting] = await Promise.all([post(mona, one.doc), cutNeed(one.seen)]);
      got(receipt);
      if (cutting.status === 409) {
        refused(cutting, 409, STALE);
        answered(await cutNeed(await readNeed(pr)));
      } else answered(cutting);
      await closedOnce(pr, from);
    }
  });
});

describe('beside what else moves its order, or a request of it', () => {
  it('the last of two orders of one request close it once, and tell it once', async () => {
    const { karim, mona } = here;
    for (const pr of requests(TIMES)) {
      const [one, other] = [await orderFor([[pr, 3]]), await orderFor([[pr, 5]])];
      const docs = [
        await begun(one, [came(one, 0, 3)]),
        await begun(other, [came(other, 0, 5)]),
      ] as const;
      const [version, from] = [await versionOf(pr), heardSoFar()];
      const both = await Promise.all([post(mona, docs[0]), post(karim, docs[1])]);
      expect(statuses(both)).toEqual([200, 200]);
      expect(await bought(pr)).toEqual(['closed', 'fullyOrdered', [8, 0]]);
      // Each wrote it, so that the second saw the first.
      expect(await versionOf(pr)).toBe(version + 2);
      expect(eventsSince(from, pr)).toHaveLength(1);
      expect((await trail('purchaseRequest', pr)).map(({ action }) => action)).toEqual([
        ...['create', 'complete'],
      ]);
    }
  });

  it('the last receipt of an order and a return of what came before: the return gives back to the order only while it is open', async () => {
    const { amira, mona, paper } = here;
    const beside = async (race: (receipt: Read, goods: Read) => Promise<unknown>) => {
      const order = await orderOf([[paper, 8]]);
      const first = await received(order, [[0, 5]]);
      const doc = await begun(order, [came(order, 0, 3)]);
      const goods = await begunReturn(first, [back(first, 0, 2)]);
      await race(doc, goods);
      expect((await rowOf(doc)).status).toBe('posted');
      return progress(order);
    };
    const [open, ended] = [
      ['issued', 'partiallyReceived', [6, 0]],
      ['closed', 'fullyReceived', [8, 0]],
    ];
    for (let i = 0; i < TIMES; i += 1) {
      const ends = await beside(async (doc, goods) => {
        const both = await Promise.all([post(mona, doc), postReturn(amira, goods)]);
        expect(statuses(both)).toEqual([200, 200]);
      });
      expect([open, ended]).toContainEqual(ends);
    }
    expect(
      await beside(async (doc, goods) => {
        meanwhile(async () => answered(await postReturn(amira, goods)));
        got(await post(mona, doc));
      }),
    ).toEqual(open);
    expect(
      await beside(async (doc, goods) => {
        meanwhile(async () => got(await post(mona, doc)), 'supplierReturn.post.beforeWrite');
        answered(await postReturn(amira, goods));
      }),
    ).toEqual(ended);
  });

  it('an order that an entry error opens again beside a draft that waits on it: the draft is posted, or hears that it is not open yet', async () => {
    const { amira, mona, paper } = here;
    for (let i = 0; i < TIMES; i += 1) {
      const order = await orderOf([[paper, 8]]);
      const doc = await begun(order, [came(order, 0, 3)]);
      const wrong = await received(order, [[0, 8]]);
      const error = await begunReturn(wrong, [back(wrong, 0, 3, { reasonCode: 'entryError' })]);
      const [receipt, corrected] = await Promise.all([post(mona, doc), postReturn(amira, error)]);
      expect(answered<{ gaveBack: boolean | null }>(corrected).gaveBack).toBe(true);
      if (receipt.status !== 200) {
        expect(told(receipt)).toBe('422 purchaseOrderId:notReceivable');
        got(await post(mona, doc));
      }
      expect(await progress(order)).toEqual(['closed', 'fullyReceived', [8, 0]]);
    }
  });
});
