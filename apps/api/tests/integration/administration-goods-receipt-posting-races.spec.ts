// Two acts at once around the posting of a goods receipt, over real HTTP and a real database (P5 plan §7.7,
// §7.8, §12.2; P5.8a; ADR-050): the same draft posted, edited and cancelled; two receipts at once; and what
// else writes the same item, the same store and the same balance. What ends the order of a receipt, or moves
// it or its requests, is `administration-goods-receipt-order-races.spec.ts`'s; the posting itself is
// `administration-goods-receipt-postings.spec.ts`'s, over the same world.
//
// A race run freely may end either way, so what is asserted is the set of its answers, and what every case
// is held to after it (`returnsHeldAfterEach`). Where one order of the two is the point, a hook holds one
// act still, between its last question and its transaction, while the other is done.
import { Types } from 'mongoose';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { type AdministrationItemDto } from '@ecms/contracts';
import type * as SocketServer from '../../src/infrastructure/realtime/socket-server';
import { administrationItemRepository as items } from '../../src/modules/administration/catalog/items/item.repository';
import { administrationPurchaseOrderRepository as orders } from '../../src/modules/administration/procurement/purchase-orders/purchase-order.repository';
import { cairoYmd } from '../../src/modules/administration/shared/cairo-day';
import { administrationGoodsReceiptRepository as receipts } from '../../src/modules/administration/warehouses/goods-receipts/goods-receipt.repository';
import { AdministrationStockBalanceModel as balances } from '../../src/modules/administration/warehouses/stock/stock-balance.model';
import { stopAdministration } from './helpers/administration-fixtures';
import {
  attach,
  begun,
  came,
  edit,
  got,
  letGo,
  made,
  movementsOf,
  numbersGiven,
  onHand,
  orderOf,
  plantReceipt,
  post,
  posted,
  rowOf,
  shown,
  type Read,
} from './helpers/goods-receipt-world';
import {
  IS_CANCELLED,
  IS_POSTED,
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
  STALE,
  answered,
  arrives,
  as,
  bought,
  eventsSince,
  heardSoFar,
  leaves,
  need,
  ordered,
  progress,
  refused,
  signIn,
  stored,
  trail,
  type Answer,
  type Award,
  type Need,
  type Order,
  type Person,
} from './helpers/order-closing-world';
import {
  adjusted,
  bootReturns,
  changeItem,
  plantItem,
  plantStore,
  returnsHeldAfterEach,
  storeOf,
  type ReturnWorld,
} from './helpers/supplier-return-world';

// The realtime publisher's one way out is watched; everything still reaches the real emitter.
vi.mock('../../src/infrastructure/realtime/socket-server', async (importOriginal) => {
  const actual = await importOriginal<typeof SocketServer>();
  return { ...actual, emitToRoom: vi.fn(actual.emitToRoom) };
});

let here: ReturnWorld;
/** Items that nothing has moved, each for one case alone, and the request and the award of them. */
let fresh: AdministrationItemDto[];
let supply: Need;
let award: Award;
/** Who counts a store as it begins, and who posts what the first of them counted. */
let clerk: Person;
let head: Person;
beforeAll(async () => {
  here = await bootReturns('goods-receipt-races');
  const { atA, paper } = here;
  const { categoryId, unitId } = paper;
  fresh = [];
  for (let i = 0; i < TIMES + 5; i += 1) {
    const name = { ar: `صنف ${String(i)}`, en: `Item ${String(i)}` };
    fresh.push(await made('/items', { name, categoryId, unitId, stockTracked: true }));
  }
  supply = await need(fresh.map((item) => [item, 9] as const));
  const lines = fresh.map((_, place) => ({ for: [[supply, 9, place] as const] }));
  award = await poolOf(paper, 2 * TIMES, lines);
  const opens = ['view', 'openBalance'].map((act) => `administrationStock.${act}`);
  clerk = await signIn('clerk', opens, 'organization', atA);
  head = await signIn('head', opens, 'organization', atA);
}, 240_000);
afterEach(returnsHeldAfterEach);
afterAll(stopAdministration);

/** An item that nothing ever moved: 5 of it on their way to a store of their own, and the draft of them. */
const unmoved = async () => {
  const item = fresh.shift();
  if (item === undefined) throw new Error('there is an item for each case');
  const store = await storeOf();
  const place = supply.lines.findIndex(({ itemId }) => itemId === item.id);
  const order = await ordered([{ for: [[supply, 5, place]], store }], 'issued', award);
  return { item, store, order, doc: await begun(order, [came(order, 0, 5)], {}, store) };
};

/** What is done between the next act's reading of its draft and that of the draft's order. */
const betweenReads = (act: () => Promise<unknown>): void => {
  const find = orders.forReceiving.bind(orders);
  vi.spyOn(orders, 'forReceiving').mockImplementationOnce(async (id) => {
    await act();
    return find(id);
  });
};
/** What is done just before the next edit or cancel of a draft writes. */
const beforeItWrites = (act: () => Promise<unknown>): void => {
  vi.spyOn(receipts, 'ensureCollection').mockImplementationOnce(async () => {
    await act();
  });
};

describe('one draft, and two acts on it', () => {
  it('posted three times together as it completes its order: posted once, under one number, and the others hear that it is posted', async () => {
    const { karim, mona, paper } = here;
    for (const pr of requests(TIMES)) {
      const store = await storeOf();
      const order = await orderFor([[pr, 8]], { store });
      const doc = await begun(order, [came(order, 0, 8)], {}, store);
      const [given, from] = [await numbersGiven(), heardSoFar()];
      const all = await Promise.all([post(mona, doc), post(karim, doc), post(mona, doc)]);
      expect(statuses(all)).toEqual([200, 422, 422]);
      for (const res of all) {
        if (res.status !== 200) refused(res, ...IS_POSTED);
      }
      expect(await numbersGiven()).toBe(given + 1);
      expect(await movementsOf(doc)).toHaveLength(1);
      expect(await onHand(store, paper)).toBe(8);
      expect((await stored(order)).__v).toBe(order.version + 1);
      expect(eventsSince(from, order, pr).map(({ name }) => name)).toEqual([
        'administration.goodsReceipt.posted',
        'administration.purchaseOrder.closed',
        'administration.purchaseRequest.closed',
      ]);
      expect((await trail('goodsReceipt', doc)).map(({ action }) => action)).toEqual([
        ...['create', 'receive'],
      ]);
    }
  });

  it('a second press hears that it is posted wherever the first one came between, and never what its twin did to their order', async () => {
    const { karim, mona, paper } = here;
    // Its twin took all that was to come, and the order has closed; or left less than it asks for.
    for (const qty of [5, 8]) {
      for (const first of [betweenReads, meanwhile]) {
        const order = await orderOf([[paper, qty]]);
        const doc = await begun(order, [came(order, 0, 5)]);
        first(async () => got(await post(karim, doc)));
        refused(await post(mona, doc), ...IS_POSTED);
        expect((await rowOf(doc)).postedByUserId?.toString()).toBe(karim.id);
        expect(await movementsOf(doc)).toHaveLength(1);
      }
    }
  });

  it('lines refused while the draft was changed, or let go of: that is told, and not the lines', async () => {
    const { karim, mona, paper } = here;
    const order = await orderOf([[paper, 9]]);
    const [changed, ended] = [
      await begun(order, [came(order, 0, 5)]),
      await begun(order, [came(order, 0, 4)]),
    ];
    await arrives(order, [[0, 6]]);
    betweenReads(async () => got(await edit(karim, changed, { lines: [came(order, 0, 3)] })));
    refused(await post(mona, changed), 409, STALE);
    betweenReads(async () => got(await letGo(karim, ended)));
    refused(await post(mona, ended), ...IS_CANCELLED);
    expect((await posted(await shown(changed))).lines).toMatchObject([{ acceptedQty: 3 }]);
  });

  it('a posting that an edit, a paper or a cancel overtook writes nothing, and says what became of the draft', async () => {
    const { karim, mona, paper } = here;
    const order = await orderOf([[paper, 9]]);
    const overtaken = async (
      act: (doc: Read) => Promise<unknown>,
      ...hears: Refusal
    ): Promise<void> => {
      const doc = await begun(order, [came(order, 0, 2)]);
      const given = await numbersGiven();
      await leaves({ orders: [order] }, async () => {
        meanwhile(() => act(doc));
        refused(await post(mona, doc), ...hears);
      });
      expect([await movementsOf(doc), await numbersGiven()]).toEqual([[], given]);
    };
    await overtaken(async (doc) => got(await edit(karim, doc, { notes: 'x' })), 409, STALE);
    await overtaken(async (doc) => got(await attach(karim, doc), 201), 409, STALE);
    await overtaken(async (doc) => got(await letGo(karim, doc)), ...IS_CANCELLED);
    // As a write that counted no version: the posting holds the row to its status too.
    await overtaken(
      (doc) => plantReceipt(doc, { status: 'cancelled', cancelledAt: new Date() }),
      ...IS_CANCELLED,
    );
  });

  it('an edit or a cancel that a posting overtook writes nothing, and hears that it is posted, not that the order is full', async () => {
    const { karim, mona, paper } = here;
    const lands = async (
      first: (act: () => Promise<unknown>) => void,
      act: (doc: Read, order: Order) => Promise<Answer>,
    ): Promise<void> => {
      const order = await orderOf([[paper, 5]]);
      const doc = await begun(order, [came(order, 0, 5)]);
      first(async () => got(await post(karim, doc)));
      refused(await act(doc, order), ...IS_POSTED);
      expect(await rowOf(doc)).toMatchObject({ __v: 1, lines: [{ acceptedQty: 5 }] });
    };
    const shortens = (doc: Read, order: Order): Promise<Answer> =>
      edit(mona, doc, { lines: [came(order, 0, 4)] });
    await lands(betweenReads, shortens);
    await lands(beforeItWrites, shortens);
    await lands(beforeItWrites, (doc) => letGo(mona, doc));
  });

  it('a posting beside an edit, and beside a cancel: one of the two lands', async () => {
    const { karim, mona, paper } = here;
    for (let i = 0; i < TIMES; i += 1) {
      const order = await orderOf([[paper, 5]]);
      const doc = await begun(order, [came(order, 0, 5)]);
      const [first, change] = await Promise.all([
        post(mona, doc),
        edit(karim, doc, { lines: [came(order, 0, 5)] }),
      ]);
      if (first.status === 200) refused(change, ...IS_POSTED);
      else {
        expect(change.status).toBe(200);
        refused(first, 409, STALE);
      }
      const other = await orderOf([[paper, 5]]);
      const ended = await begun(other, [came(other, 0, 5)]);
      const [second, cancelled] = await Promise.all([post(mona, ended), letGo(karim, ended)]);
      if (second.status === 200) refused(cancelled, ...IS_POSTED);
      else {
        expect(cancelled.status).toBe(200);
        refused(second, ...IS_CANCELLED);
      }
    }
  });
});

describe('two receipts at once', () => {
  it('of one order, that both fit: both are posted, under two numbers, and one of them closes it', async () => {
    const { karim, mona, paper } = here;
    for (const pr of requests(TIMES)) {
      // Nothing was ever in the store, so the two make its one row of the item as well.
      const store = await storeOf();
      const order = await orderFor([[pr, 8]], { store });
      const docs = [
        await begun(order, [came(order, 0, 3)], {}, store),
        await begun(order, [came(order, 0, 5)], {}, store),
      ] as const;
      const [given, from] = [await numbersGiven(), heardSoFar()];
      const both = await Promise.all([post(mona, docs[0]), post(karim, docs[1])]);
      expect(statuses(both)).toEqual([200, 200]);
      expect(await numbersGiven()).toBe(given + 2);
      expect(await progress(order)).toEqual(['closed', 'fullyReceived', [8, 0]]);
      expect((await stored(order)).__v).toBe(order.version + 2);
      expect(await bought(pr)).toEqual(['closed', 'fullyOrdered', [8, 0]]);
      const moves = [...(await movementsOf(docs[0])), ...(await movementsOf(docs[1]))];
      expect(moves.map(({ moveSeq }) => moveSeq).sort()).toEqual([1, 2]);
      expect(await onHand(store, paper)).toBe(8);
      expect(eventsSince(from, order, pr).filter(({ name }) => /closed$/.test(name))).toHaveLength(
        2,
      );
    }
  });

  it.each([
    ['of which either leaves some of it', 5, 6],
    ['of which one is all of it', 8, 3],
  ])(
    'of one order, over what is to come, %s: one is posted, and the other hears what is left and stays a draft',
    async (_, ...asked) => {
      const { karim, mona, paper } = here;
      const over = async (race: (docs: readonly [Read, Read]) => Promise<[Answer, Answer]>) => {
        const order = await orderOf([[paper, 8]]);
        const docs = [
          await begun(order, [came(order, 0, asked[0])]),
          await begun(order, [came(order, 0, asked[1])]),
        ] as const;
        const given = await numbersGiven();
        const both = await race(docs);
        expect(statuses(both)).toEqual([200, 422]);
        const [won, lost] = both[0].status === 200 ? ([0, 1] as const) : ([1, 0] as const);
        const left = 8 - asked[won];
        if (left === 0) expect(told(both[lost])).toBe('422 purchaseOrderId:notReceivable');
        else {
          const said = `lines.0.acceptedQty:qtyTooLarge:${String(left)}`;
          refused(both[lost], 422, BLOCKED, [said]);
        }
        expect(await numbersGiven()).toBe(given + 1);
        const stays = { status: 'draft', number: null, version: 0 };
        expect(await shown(docs[lost])).toMatchObject(stays);
        expect(await movementsOf(docs[lost])).toEqual([]);
        expect((await stored(order)).__v).toBe(order.version + 1);
      };
      for (let i = 0; i < TIMES; i += 1) {
        await over(([one, other]) => Promise.all([post(mona, one), post(karim, other)]));
      }
      // Each held in its turn, once every question was asked: the order itself says what is left.
      for (const held of [0, 1] as const) {
        await over(async (docs) => {
          let other: Answer | undefined;
          meanwhile(async () => {
            other = await post(karim, docs[held === 0 ? 1 : 0]);
            got(other);
          });
          const late = await post(mona, docs[held]);
          if (other === undefined) throw new Error('the other was posted meanwhile');
          return held === 0 ? [late, other] : [other, late];
        });
      }
    },
  );

  it('goods that were all refused, beside the last receipt of their order: posted before it, or told that nothing more is received', async () => {
    const { karim, mona, paper } = here;
    const beside = async (race: (none: Read, last: Read) => Promise<Answer>): Promise<string> => {
      const order = await orderOf([[paper, 8]]);
      const none = await begun(order, [came(order, 0, 8, 0, { reasonCode: 'damaged' })]);
      const last = await begun(order, [came(order, 0, 8)]);
      const res = await race(none, last);
      expect((await rowOf(last)).status).toBe('posted');
      expect(await progress(order)).toEqual(['closed', 'fullyReceived', [8, 0]]);
      return told(res);
    };
    const ended = '422 purchaseOrderId:notReceivable';
    for (let i = 0; i < TIMES; i += 1) {
      const heard = await beside(async (none, last) => {
        const both = await Promise.all([post(mona, none), post(karim, last)]);
        return both[0];
      });
      expect(['', ended]).toContain(heard);
    }
    // They ask for no room on the order, so its status alone refuses them.
    const held = await beside((none, last) => {
      meanwhile(async () => got(await post(karim, last)));
      return post(mona, none);
    });
    expect(held).toBe(ended);
  });

  it('ten of ten orders at once take ten numbers in a row, and are ten movements of one balance', async () => {
    const { karim, mona, paper } = here;
    const store = await storeOf();
    const docs = [];
    for (let i = 0; i < 10; i += 1) {
      const order = await orderOf([[paper, 2, store]]);
      docs.push(await begun(order, [came(order, 0, 2)], {}, store));
    }
    const given = await numbersGiven();
    const all = await Promise.all(docs.map((doc, i) => post(i % 2 === 0 ? mona : karim, doc)));
    const numbers = all.map((res) => got(res).number);
    expect(new Set(numbers).size).toBe(10);
    // That no year's series has a gap is held after every case.
    expect(await numbersGiven()).toBe(given + 10);
    const moves = (await Promise.all(docs.map(movementsOf))).flat();
    expect(moves.map(({ moveSeq }) => moveSeq).sort((one, other) => one - other)).toEqual(
      docs.map((_, i) => i + 1),
    );
    expect(await onHand(store, paper)).toBe(20);
  });
});

describe('beside whatever else writes its item, its store or its balance', () => {
  it.each<
    [string, (item: AdministrationItemDto, store: { id: string }) => Promise<unknown>, string]
  >([
    // No route changes the unit of an item that an order names, nor retires a store under a draft.
    [
      'its item counted anew',
      (item) => plantItem(item, { unitId: new Types.ObjectId() }),
      '409 lines.0.itemId:unitChanged',
    ],
    [
      'its item retired',
      (item) => changeItem(item, { isActive: false }),
      '422 lines.0.itemId:inactive',
    ],
    [
      'its store retired',
      (_, store) => plantStore(store, { isActive: false }),
      '422 warehouseId:inactive',
    ],
  ])(
    '%s once it had asked everything: refused as it then stands, and nothing is kept',
    async (_, act, hears) => {
      const { mona } = here;
      const { item, store, order, doc } = await unmoved();
      const [row, given] = [await rowOf(doc), await numbersGiven()];
      await leaves({ orders: [order], needs: [supply] }, async () => {
        meanwhile(() => act(item, store));
        expect(told(await post(mona, doc))).toBe(hears);
      });
      expect([await rowOf(doc), await numbersGiven()]).toEqual([row, given]);
      expect([await movementsOf(doc), await onHand(store, item)]).toEqual([[], 0]);
    },
  );

  it('its item no longer kept in stores: the goods move as the item is by then, or its edit finds that they moved', async () => {
    const { mona, world } = here;
    const unkept = ({ id }: AdministrationItemDto, version: number): Promise<Answer> =>
      as({ token: world.adminToken }).patch(`/items/${id}`, { version, stockTracked: false });
    const first = await unmoved();
    meanwhile(async () => answered(await unkept(first.item, first.item.version)));
    expect(got(await post(mona, first.doc)).lines).toMatchObject([{ movedStock: false }]);
    expect(await movementsOf(first.doc)).toEqual([]);

    // The edit had found that nothing holds the item's kind: the first movement of it raised its version.
    const { item, doc, store } = await unmoved();
    vi.spyOn(items, 'ensureCollection').mockImplementationOnce(async () => {
      await posted(doc);
    });
    refused(await unkept(item, item.version), 409, STALE);
    const locked = ['stockTracked:stockMovement'];
    refused(
      await unkept(item, item.version + 1),
      ...[422, 'ADMINISTRATION_ITEM_KIND_LOCKED', locked],
    );
    expect(await onHand(store, item)).toBe(5);

    for (let i = 0; i < TIMES; i += 1) {
      const one = await unmoved();
      const [receipt, edited] = await Promise.all([
        post(mona, one.doc),
        unkept(one.item, one.item.version),
      ]);
      const moved = got(receipt).lines[0]?.movedStock;
      if (edited.status === 200) expect(moved).toBe(false);
      else {
        expect(['409 STALE_DOCUMENT', `422 ${locked[0]}`]).toContain(told(edited));
        expect(moved).toBe(true);
      }
      expect(await movementsOf(one.doc)).toHaveLength(moved === true ? 1 : 0);
    }
  });

  it('its store is not retired at any instant of a posting that ends all that names it: its documents hold it, and then its goods', async () => {
    const { mona, paper, world } = here;
    const coming = async () => {
      const store = await storeOf();
      const order = await orderOf([[paper, 5, store]]);
      const doc = await begun(order, [came(order, 0, 5)], {}, store);
      const retire = (): Promise<Answer> =>
        as({ token: world.adminToken }).patch(`/warehouses/${store.id}`, {
          version: store.version,
          isActive: false,
        });
      return { doc, retire };
    };
    const [documents, goods] = ['isActive:openDocument', 'isActive:holdsStock'];
    const both = `422 ${goods} ${documents}`;
    // Asked over and over until it has landed, and once more.
    for (let i = 0; i < TIMES; i += 1) {
      const { doc, retire } = await coming();
      const posting = { landed: false };
      const landing = post(mona, doc).then((res) => {
        posting.landed = true;
        return res;
      });
      while (!posting.landed) {
        expect([`422 ${documents}`, both, `422 ${goods}`]).toContain(told(await retire()));
      }
      got(await landing);
      expect(told(await retire())).toBe(`422 ${goods}`);
    }
    // Between its two questions, the documents' and the stock's; and after both.
    const between = await coming();
    const names = orders.namesWarehouse.bind(orders);
    vi.spyOn(orders, 'namesWarehouse').mockImplementationOnce(async (id) => {
      const held = await names(id);
      await posted(between.doc);
      return held;
    });
    expect(told(await between.retire())).toBe(both);
    const after = await coming();
    const holds = balances.exists.bind(balances);
    vi.spyOn(balances, 'exists').mockImplementationOnce(
      (of) =>
        ({
          exec: async () => {
            const held = await holds(of).exec();
            await posted(after.doc);
            return held;
          },
        }) as ReturnType<typeof holds>,
    );
    expect(told(await after.retire())).toBe(`422 ${documents}`);
    expect(told(await after.retire())).toBe(`422 ${goods}`);
  });

  it('an opening of the same item in its store: it opens before the goods come, or not at all', async () => {
    const { mona, paper } = here;
    const NOT_FIRST = 'ADMINISTRATION_OPENING_BALANCE_NOT_FIRST';
    const coming = async () => {
      const store = await storeOf();
      const order = await orderOf([[paper, 5, store]]);
      const opening = answered<Read>(
        await as(clerk).post('/opening-balances', {
          ...{ warehouseId: store.id, asOfDate: cairoYmd(new Date()) },
          lines: [{ itemId: paper.id, unitId: paper.unitId, qty: 7 }],
        }),
        201,
      );
      return {
        store,
        doc: await begun(order, [came(order, 0, 5)], {}, store),
        opens: (): Promise<Answer> =>
          as(head).post(`/opening-balances/${opening.id}/post`, { version: opening.version }),
      };
    };
    const { store, doc, opens } = await coming();
    meanwhile(() => posted(doc), 'openingBalance.post.beforeWrite');
    refused(await opens(), 422, NOT_FIRST, ['lines.0.itemId:alreadyMoved']);
    expect(await onHand(store, paper)).toBe(5);
    for (let i = 0; i < TIMES; i += 1) {
      const one = await coming();
      const [receipt, opened] = await Promise.all([post(mona, one.doc), one.opens()]);
      // A receipt asks no first place, so it always lands.
      got(receipt);
      const [moved] = await movementsOf(one.doc);
      if (opened.status === 200) expect(moved?.moveSeq).toBe(2);
      else {
        refused(opened, 422, NOT_FIRST, ['lines.0.itemId:alreadyMoved']);
        expect(moved?.moveSeq).toBe(1);
      }
      expect(await onHand(one.store, paper)).toBe(opened.status === 200 ? 12 : 5);
    }
  });

  it('adjustments of its own balance at once: each lands, one after the other', async () => {
    const { glue, mona } = here;
    const store = await storeOf();
    await adjusted(store, glue, 3);
    const order = await orderOf([[glue, 5, store]]);
    const doc = await begun(order, [came(order, 0, 5)], {}, store);
    const [receipt] = await Promise.all([
      post(mona, doc),
      adjusted(store, glue, -2),
      adjusted(store, glue, 4),
    ]);
    got(receipt);
    expect(await onHand(store, glue)).toBe(3 + 5 - 2 + 4);
    expect([2, 3, 4]).toContain((await movementsOf(doc))[0]?.moveSeq);
  });
});
