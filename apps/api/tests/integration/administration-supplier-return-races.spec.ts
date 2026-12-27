// Two acts at once around the posting of a supplier return, over real HTTP and a real database (P5 plan
// §7.7, §7.8, §7.9, §12.2; P5.7b; ADR-050): the same draft posted, edited and cancelled; two returns of one
// receipt; goods that go back beside a receipt put right; and what else writes the same order, the same
// store and the same balance. The posting itself is `administration-supplier-return-postings.spec.ts`'s,
// over the same world.
//
// A race run freely may end either way, so what is asserted is the set of its answers, and what every case
// is held to after it (`returnsHeldAfterEach`). Where one order of the two is the point, the hook of the
// posting holds it still, between its last question and its transaction, while the other act is done.
import { Types } from 'mongoose';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type * as SocketServer from '../../src/infrastructure/realtime/socket-server';
import { setAdministrationHookForTests } from '../../src/modules/administration/shared/test-hooks';
import { administrationGoodsReceiptRepository as receipts } from '../../src/modules/administration/warehouses/goods-receipts/goods-receipt.repository';
import { stopAdministration } from './helpers/administration-fixtures';
import {
  begun as receiptBegun,
  came,
  orderOf,
  posted as receiptPosted,
} from './helpers/goods-receipt-world';
import {
  NOT_IN_STATUS,
  answered,
  bought,
  close,
  need,
  ordered,
  progress,
  read,
  refused,
  type Answer,
  type Order,
} from './helpers/order-closing-world';
import {
  adjusted,
  arrived,
  back,
  begun,
  bootReturns,
  edit,
  got,
  letGo,
  movementsOf,
  numbersGiven,
  onHand,
  plantItem,
  plantReturn,
  plantStore,
  post,
  posted,
  received,
  returnsHeldAfterEach,
  rowOf,
  shown,
  storeOf,
  untouched,
  type Return,
  type ReturnWorld,
} from './helpers/supplier-return-world';

// The realtime publisher's one way out is watched; everything still reaches the real emitter.
vi.mock('../../src/infrastructure/realtime/socket-server', async (importOriginal) => {
  const actual = await importOriginal<typeof SocketServer>();
  return { ...actual, emitToRoom: vi.fn(actual.emitToRoom) };
});

let here: ReturnWorld;
beforeAll(async () => {
  here = await bootReturns('supplier-return-races');
}, 240_000);
afterEach(returnsHeldAfterEach);
afterAll(stopAdministration);

const BLOCKED = 'ADMINISTRATION_TRANSITION_BLOCKED';
const SHORT = 'ADMINISTRATION_INSUFFICIENT_STOCK';
const entryError = { reasonCode: 'entryError' };
const statuses = (all: readonly Answer[]): number[] => all.map(({ status }) => status).sort();
/** What is done while the next posting stands before its transaction. */
const meanwhile = (act: () => Promise<unknown>): void => {
  setAdministrationHookForTests('supplierReturn.post.beforeWrite', async () => {
    await act();
  });
};

describe('one draft, and two acts on it', () => {
  it('posted three times together: posted once, under one number, and the others hear that it is posted', async () => {
    const { amira, company, paper } = here;
    const store = await storeOf();
    // All of it goes back, so that nothing is left for a second.
    const receipt = await arrived([[paper, 6, store]]);
    const doc = await begun(receipt, [back(receipt, 0, 6)]);
    const given = await numbersGiven();
    const all = await Promise.all([post(amira, doc), post(company, doc), post(amira, doc)]);
    expect(statuses(all)).toEqual([200, 422, 422]);
    for (const res of all) {
      if (res.status !== 200) refused(res, 422, NOT_IN_STATUS, ['status:posted']);
    }
    expect(await numbersGiven()).toBe(given + 1);
    expect(await movementsOf(doc)).toHaveLength(1);
    expect(await onHand(store, paper)).toBe(0);
  });

  it('a second press hears that it is posted wherever the first one came between, and never of a quantity its twin took', async () => {
    const { amira, company, paper } = here;
    const receipt = await arrived([[paper, 6]]);
    const between = async (doc: Return, first: (act: () => Promise<unknown>) => void) => {
      first(async () => got(await post(company, doc)));
      refused(await post(amira, doc), 422, NOT_IN_STATUS, ['status:posted']);
      expect((await rowOf(doc)).postedByUserId?.toString()).toBe(company.id);
    };
    // Between the reading of the return and that of its receipt, by which nothing is left of the line.
    await between(await begun(receipt, [back(receipt, 0, 4)]), (act) => {
      const find = receipts.findById.bind(receipts);
      vi.spyOn(receipts, 'findById').mockImplementationOnce(async (...asked) => {
        await act();
        return find(...asked);
      });
    });
    // And once every question was asked: the return is written before its receipt, and says it first.
    await between(await begun(receipt, [back(receipt, 0, 2)]), meanwhile);
  });

  it('a line refused while the return was changed: the change is told, and not the line', async () => {
    const { amira, paper } = here;
    const receipt = await arrived([[paper, 5]]);
    const doc = await begun(receipt, [back(receipt, 0, 4)]);
    const find = receipts.findById.bind(receipts);
    await posted(await begun(receipt, [back(receipt, 0, 3)]));
    vi.spyOn(receipts, 'findById').mockImplementationOnce(async (...asked) => {
      await plantReturn(doc, { __v: 1 });
      return find(...asked);
    });
    refused(await post(amira, doc), 409, 'STALE_DOCUMENT');
    refused(await post(amira, { ...doc, version: 1 }), 422, BLOCKED, ['lines.0.qty:qtyTooLarge:2']);
  });

  it('a posting that an edit or a cancel overtook writes nothing, and says what became of the draft', async () => {
    const { amira, company, paper } = here;
    const receipt = await arrived([[paper, 6]]);
    const edited = await begun(receipt, [back(receipt, 0, 2)]);
    meanwhile(async () => got(await edit(company, edited, { lines: [back(receipt, 0, 1)] })));
    refused(await post(amira, edited), 409, 'STALE_DOCUMENT');
    expect(await shown(edited)).toMatchObject({ status: 'draft', number: null, version: 1 });

    const ended = await begun(receipt, [back(receipt, 0, 2)]);
    meanwhile(async () => got(await letGo(company, ended)));
    refused(await post(amira, ended), 422, NOT_IN_STATUS, ['status:cancelled']);
    // As a write that counted no version: the posting holds the row to its status too.
    const planted = await begun(receipt, [back(receipt, 0, 2)]);
    meanwhile(() => plantReturn(planted, { status: 'cancelled', cancelledAt: new Date() }));
    refused(await post(amira, planted), 422, NOT_IN_STATUS, ['status:cancelled']);
    for (const doc of [edited, ended, planted]) expect(await movementsOf(doc)).toEqual([]);
  });

  it('a posting beside an edit, and beside a cancel: one of the two lands', async () => {
    const { amira, company, paper } = here;
    const receipt = await arrived([[paper, 6]]);
    const edited = await begun(receipt, [back(receipt, 0, 2)]);
    const [first, change] = await Promise.all([
      post(amira, edited),
      edit(company, edited, { notes: 'x' }),
    ]);
    if (first.status === 200) refused(change, 422, NOT_IN_STATUS, ['status:posted']);
    else {
      expect(change.status).toBe(200);
      refused(first, 409, 'STALE_DOCUMENT');
    }
    const ended = await begun(receipt, [back(receipt, 0, 2)]);
    const [second, cancelled] = await Promise.all([post(amira, ended), letGo(company, ended)]);
    if (second.status === 200) refused(cancelled, 422, NOT_IN_STATUS, ['status:posted']);
    else {
      expect(cancelled.status).toBe(200);
      refused(second, 422, NOT_IN_STATUS, ['status:cancelled']);
    }
  });
});

describe('two returns of one receipt', () => {
  it('that ask for more of a line than there is: one is posted, and the other is told what is left and stays a draft', async () => {
    const { amira, company, paper, storeA, toner } = here;
    const order = await orderOf([
      [toner, 3],
      [paper, 5],
    ]);
    // A fourth toner was delivered and refused at the door, so it never was the store's to give back.
    const { id, number, lines } = await receiptPosted(
      await receiptBegun(order, [
        came(order, 0, 4, 3, { reasonCode: 'damaged' }),
        came(order, 1, 5),
      ]),
    );
    const receipt = { id, number: String(number), order, storeId: storeA.id, lines };
    const docs = [
      await begun(receipt, [back(receipt, 0, 1), back(receipt, 1, 4)]),
      await begun(receipt, [back(receipt, 0, 1), back(receipt, 1, 3)]),
    ] as const;
    const given = await numbersGiven();
    const both = await Promise.all([post(amira, docs[0]), post(company, docs[1])]);
    expect(statuses(both)).toEqual([200, 422]);
    const lost = both[0].status === 200 ? 1 : 0;
    refused(both[lost], 422, BLOCKED, [`lines.1.qty:qtyTooLarge:${lost === 1 ? '1' : '2'}`]);
    expect(await numbersGiven()).toBe(given + 1);
    expect(await shown(docs[lost])).toMatchObject({ status: 'draft', number: null, version: 0 });

    // The same once every question was asked: inside, the receipt says what is left as it then stands.
    const [late, other] = [
      await begun(receipt, [back(receipt, 0, 2)]),
      await begun(receipt, [back(receipt, 0, 1)]),
    ];
    meanwhile(() => posted(late));
    refused(await post(amira, other), 422, BLOCKED, ['lines.0.qty:qtyTooLarge:0']);
    expect(await movementsOf(other)).toEqual([]);
  });

  it('that both fit are both posted, under two numbers in a row', async () => {
    const { amira, company, paper } = here;
    const store = await storeOf();
    const receipt = await arrived([[paper, 5, store]]);
    const docs = [
      await begun(receipt, [back(receipt, 0, 2)]),
      await begun(receipt, [back(receipt, 0, 3)]),
    ] as const;
    const given = await numbersGiven();
    const both = await Promise.all([post(amira, docs[0]), post(company, docs[1])]);
    expect(statuses(both)).toEqual([200, 200]);
    expect(await numbersGiven()).toBe(given + 2);
    expect(await onHand(store, paper)).toBe(0);
  });

  /** An order that closed as its goods came, on one receipt or on two; and a return of each kind. */
  const beside = async (
    on: number,
  ): Promise<{ order: Order; goods: Return; correction: Return }> => {
    const { paper, toner } = here;
    const order = await orderOf([
      [paper, 6],
      [toner, 6],
    ]);
    const all = [
      [0, 6],
      [1, 6],
    ] as const;
    const first = on === 1 ? await received(order, all) : await received(order, [all[0]]);
    const other = on === 1 ? first : await received(order, [all[1]]);
    return {
      order,
      goods: await begun(first, [back(first, 0, 2)]),
      correction: await begun(other, [back(other, on === 1 ? 1 : 0, 3, entryError)]),
    };
  };
  /** Goods come again once the order waits for goods, so not where it was closed still as they went. */
  const ends = (gaveBack: boolean) => [
    ...['issued', 'partiallyReceived', [gaveBack ? 4 : 6, 0], [3, 0]],
  ];

  it.each([
    ['one receipt', 1],
    ['two receipts of one order', 2],
  ])(
    'goods that go back beside an entry error, on %s: both are posted, and the order says which came first',
    async (_, on) => {
      const { amira, company } = here;
      const { order, goods, correction } = await beside(on);
      expect(await progress(order)).toEqual(['closed', 'fullyReceived', [6, 0], [6, 0]]);
      const both = await Promise.all([post(amira, goods), post(company, correction)]);
      const [ofGoods, ofError] = [got(both[0]), got(both[1])];
      expect(ofError.gaveBack).toBe(true);
      expect(await progress(order)).toEqual(ends(ofGoods.gaveBack === true));

      const held = await beside(on);
      meanwhile(async () => got(await post(company, held.correction)));
      expect(got(await post(amira, held.goods)).gaveBack, 'the order was open again').toBe(true);
      expect(await progress(held.order)).toEqual(ends(true));
      const last = await beside(on);
      meanwhile(async () => got(await post(amira, last.goods)));
      got(await post(company, last.correction));
      expect((await rowOf(last.goods)).gaveBack, 'it was closed still').toBe(false);
      expect(await progress(last.order)).toEqual(ends(false));
    },
  );

  it('twenty at once take twenty numbers in a row, and all of it is gone', async () => {
    const { amira, company, paper } = here;
    const store = await storeOf();
    const receipt = await arrived([[paper, 20, store]]);
    const docs: Return[] = [];
    for (let i = 0; i < 20; i += 1) docs.push(await begun(receipt, [back(receipt, 0, 1)]));
    const given = await numbersGiven();
    const all = await Promise.all(docs.map((doc, i) => post(i % 2 === 0 ? amira : company, doc)));
    expect(new Set(statuses(all))).toEqual(new Set([200]));
    expect(await numbersGiven()).toBe(given + 20);
    expect(await onHand(store, paper)).toBe(0);
  });
});

describe('beside another act on its order, its store or its stock', () => {
  it('another return, of another receipt, out of the same balance: one takes what is there, and the other is told what is left and stays a draft', async () => {
    const { amira, company, glue } = here;
    const store = await storeOf();
    const [one, other] = [await arrived([[glue, 5, store]]), await arrived([[glue, 5, store]])];
    // Each receipt still has all of its own to give back, and the store no longer holds that much.
    await adjusted(store, glue, -4);
    const docs = [
      await begun(one, [back(one, 0, 5)]),
      await begun(other, [back(other, 0, 4)]),
    ] as const;
    const both = await Promise.all([post(amira, docs[0]), post(company, docs[1])]);
    expect(statuses(both)).toEqual([200, 422]);
    const lost = both[0].status === 200 ? 1 : 0;
    const there = lost === 1 ? 1 : 2;
    refused(both[lost], 422, SHORT, [`lines.0.qty:insufficientStock:${String(there)}`]);
    expect(await onHand(store, glue)).toBe(there);
    expect(await shown(docs[lost])).toMatchObject({ status: 'draft', number: null, version: 0 });
  });

  it('goods that the store gives out meanwhile: refused as the balance then stands, and without a number', async () => {
    const { amira, glue } = here;
    const store = await storeOf();
    const receipt = await arrived([[glue, 5, store]]);
    const doc = await begun(receipt, [back(receipt, 0, 5)]);
    meanwhile(() => adjusted(store, glue, -4));
    refused(await post(amira, doc), 422, SHORT, ['lines.0.qty:insufficientStock:1']);
    expect((await rowOf(doc)).number).toBeNull();
  });

  it('the order closed short meanwhile: goods are not to come again on it, and what was entered in error goes back to its request', async () => {
    const { amira, paper } = here;
    const pr = await need([[paper, 20]]);
    const orders = [];
    for (let i = 0; i < 3; i += 1) orders.push(await ordered([{ for: [[pr, 6]] }]));
    const [first, second, third] = orders as [Order, Order, Order];
    const draftOn = async (order: Order, over: object) => {
      const receipt = await received(order, [[0, 4]]);
      return begun(receipt, [back(receipt, 0, 3, { ...over })]);
    };
    const closes = async (order: Order) => answered(await close(await read(order)));

    const goods = await draftOn(first, {});
    meanwhile(() => closes(first));
    expect(got(await post(amira, goods)).gaveBack).toBe(false);
    expect(await progress(first)).toEqual(['closed', 'fullyReceived', [4, 2]]);
    const correction = await draftOn(second, entryError);
    meanwhile(() => closes(second));
    expect(got(await post(amira, correction)).gaveBack).toBe(true);
    expect(await progress(second)).toEqual(['closed', 'fullyReceived', [1, 5]]);

    // Freely. The close first: the three are to come again on no order. The return first: the close is
    // stale, and they are to come again on this one.
    const free = await draftOn(third, entryError);
    const order = await read(third);
    const [res, closed] = await Promise.all([post(amira, free), close(order)]);
    expect(got(res).gaveBack).toBe(true);
    if (closed.status === 200) {
      expect(await progress(third)).toEqual(['closed', 'fullyReceived', [1, 5]]);
      expect(await bought(pr)).toEqual(['approved', 'partiallyOrdered', [4 + 1 + 1, 0]]);
    } else {
      refused(closed, 409, 'STALE_DOCUMENT');
      expect(await progress(third)).toEqual(['issued', 'partiallyReceived', [1, 0]]);
    }
  });

  it('its store retired or its item counted anew meanwhile, which no route does while the draft is there: refused as they then stand', async () => {
    const { amira, paper } = here;
    const store = await storeOf();
    const receipt = await arrived([[paper, 5, store]]);
    const doc = await begun(receipt, [back(receipt, 0, 2)]);
    await untouched(doc, async () => {
      meanwhile(() => plantStore(store, { isActive: false }));
      refused(await post(amira, doc), 422, 'ADMINISTRATION_WAREHOUSE_INACTIVE', [
        'warehouseId:inactive',
      ]);
    });
    await plantStore(store, { isActive: true });
    await untouched(doc, async () => {
      meanwhile(() => plantItem(paper, { unitId: new Types.ObjectId() }));
      refused(await post(amira, doc), 409, 'ADMINISTRATION_ITEM_UNIT_CHANGED', [
        'lines.0.itemId:unitChanged',
      ]);
    });
    await plantItem(paper, { unitId: new Types.ObjectId(paper.unitId) });
    expect((await posted(doc)).status).toBe('posted');
  });
});
