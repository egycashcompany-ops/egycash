// The receipts of one order, as its own page lists them (P5 plan §1.3, §4.1, §9.3, §10.1, §12.2; P5.8b),
// over real HTTP, real grants and a real database: for whoever reads or approves the order, who need no key
// of receipts; what each may open of them; whom it is refused; and that every act which changes the list
// tells the order's own rooms, where such a reader listens.
//
// What a mocked spec cannot see: receipts of two branches on one order, found by the order alone; which of
// them stand and in what order they were begun; each one's posted returns; and the 403, the 404 and the top
// bar's choice of the real middleware, the same here as on the order's record.
import { Types } from 'mongoose';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AdministrationOrderGoodsReceiptDto } from '@ecms/contracts';
import type * as SocketServer from '../../src/infrastructure/realtime/socket-server';
import { cairoDayStart, cairoYmd } from '../../src/modules/administration/shared/cairo-day';
import { AdministrationGoodsReceiptModel } from '../../src/modules/administration/warehouses/goods-receipts/goods-receipt.model';
import { AdministrationSupplierReturnModel } from '../../src/modules/administration/warehouses/supplier-returns/supplier-return.model';
import { refusal, stopAdministration } from './helpers/administration-fixtures';
import { commandsOn, explainFind } from './helpers/explain-plan';
import {
  BASE,
  begun,
  came,
  change,
  edit,
  got,
  letGo,
  nowhere,
  onDay,
  orderOf,
  plantReceipt,
  posted,
  type Receipt,
} from './helpers/goods-receipt-world';
import {
  APPROVE,
  RECEIPTS,
  RECEIVE,
  VIEW,
  answered,
  as,
  read,
  refused,
  roomsOf,
  signIn,
  toldBy,
  type Answer,
  type Order,
  type Person,
} from './helpers/order-closing-world';
import {
  RETURN,
  RETURNS,
  back,
  begun as returnBegun,
  bootReturns,
  posted as returnPosted,
  returnsHeldAfterEach,
  storeOf,
  type Arrived,
  type Return,
  type ReturnWorld,
} from './helpers/supplier-return-world';

// The realtime publisher's one way out is watched; everything still reaches the real emitter.
vi.mock('../../src/infrastructure/realtime/socket-server', async (importOriginal) => {
  const actual = await importOriginal<typeof SocketServer>();
  return { ...actual, emitToRoom: vi.fn(actual.emitToRoom) };
});

type Row = AdministrationOrderGoodsReceiptDto;

const ofOrder = (
  who: { token: string },
  { id }: { id: string },
  branch?: string,
): Promise<Answer> => as(who, branch).get(`${BASE}/of-order/${id}`);
const list = async (...asked: Parameters<typeof ofOrder>): Promise<Row[]> =>
  answered<Row[]>(await ofOrder(...asked));
/** A posted receipt, as a return of it is begun. */
const arrivedOf = (doc: Receipt, order: Order): Arrived => ({
  ...{ id: doc.id, number: doc.number ?? '', order, lines: doc.lines },
  storeId: doc.warehouse.warehouseId,
});

let here: ReturnWorld;
/** Bought in A, for A's store and for B's; and all that stands on it, each named by what became of it. */
let order: Order;
let there: Receipt;
let returned: Receipt;
let dropped: Receipt;
let draft: Receipt;
/** What went back of the one that was returned: goods, and then what was entered by mistake. */
let goods: Return;
let mistake: Return;
/** Who reads A's orders, and who only approves them: neither holds a key of receipts, nor one of returns. */
let buyer: Person;
let approver: Person;
/** Who reads the orders of the whole company, and of B alone. */
let whole: Person;
let ofB: Person;

beforeAll(async () => {
  here = await bootReturns('goods-receipts-of-order');
  const { atA, atB, hala, karim, mona, paper, pen, storeA, storeB, toner } = here;
  order = await orderOf([
    [paper, 10],
    [toner, 4, storeB],
    [pen, 6],
  ]);
  /** Begun as a Cairo day had: still the day before in UTC. */
  const on = (ymd: string, begins: () => Promise<Receipt>) => onDay(cairoDayStart(ymd), begins);
  // The last begun is the first written; and the first begun is the last posted.
  draft = await on('2026-05-07', () => begun(order, [came(order, 0, 2)], {}, storeA, karim));
  // Whoever saved it last did not begin it, nor on that day.
  draft = await on('2026-05-08', async () => got(await edit(mona, draft, { notes: 'x' })));
  there = await on('2026-05-01', () => begun(order, [came(order, 1, 3)], {}, storeB, hala));
  dropped = await on('2026-05-02', () => begun(order, [came(order, 0, 1)]));
  got(await letGo(mona, dropped));
  returned = await on('2026-05-02', () => begun(order, [came(order, 0, 5), came(order, 2, 4)]));
  returned = await posted(returned, cairoDayStart('2026-05-03'));
  const receipt = arrivedOf(returned, order);
  const sends = async (ymd: string, lines: Record<string, unknown>[]): Promise<Return> =>
    returnPosted(await returnBegun(receipt, lines), cairoDayStart(ymd));
  const expired = { reasonCode: 'expired' };
  goods = await sends('2026-05-04', [
    back(receipt, 1, 1, expired),
    back(receipt, 0, 1, { reasonCode: 'damaged' }),
  ]);
  mistake = await sends('2026-05-05', [back(receipt, 0, 2, { reasonCode: 'entryError' })]);
  // One that is still a draft went nowhere yet.
  await returnBegun(receipt, [back(receipt, 1, 1, expired)]);
  there = await posted(there, cairoDayStart('2026-05-06'));

  buyer = await signIn('of-buyer', [VIEW], 'branch', atA);
  approver = await signIn('of-approver', [APPROVE], 'branch', atA);
  whole = await signIn('of-whole', [VIEW], 'organization', atA);
  ofB = await signIn('of-b', [VIEW, APPROVE], 'branch', atB);
}, 300_000);
afterEach(returnsHeldAfterEach);
afterAll(stopAdministration);

/** The whole answer to a reader who may open `opened` of the receipts and the returns, and no other. */
const told = (...opened: readonly { id: string }[]): Row[] => {
  const { hala, karim, mona, storeA, storeB } = here;
  const own = ({ id }: { id: string }) =>
    opened.some((one) => one.id === id) ? { opens: true, id } : { opens: false, id: null };
  const inStore = ({ id, code, name }: typeof storeA, ar: string, en: string) => ({
    ...{ warehouseId: id, code, name, branchName: { ar, en } },
  });
  const [a, b] = [inStore(storeA, 'فرع أ', 'Branch A'), inStore(storeB, 'فرع ب', 'Branch B')];
  return [
    {
      ...{ ...own(there), number: there.number, status: 'posted', warehouse: b },
      ...{ writtenBy: hala.name, day: '2026-05-06', returns: [] },
    },
    {
      ...{ ...own(returned), number: returned.number, status: 'posted', warehouse: a },
      ...{ writtenBy: mona.name, day: '2026-05-03' },
      returns: [
        {
          ...{ ...own(goods), number: goods.number ?? '', day: '2026-05-04', gaveBack: true },
          ...{ entryError: false, reasons: ['expired', 'damaged'] },
        },
        {
          ...{ ...own(mistake), number: mistake.number ?? '', day: '2026-05-05', gaveBack: true },
          ...{ entryError: true, reasons: ['entryError'] },
        },
      ],
    },
    {
      ...{ ...own(draft), number: null, status: 'draft', warehouse: a },
      ...{ writtenBy: karim.name, day: '2026-05-07', returns: [] },
    },
  ];
};

describe('what an order’s page is told of its receipts (P5 plan §4.1, §9.3)', () => {
  it('a buyer of its branch who holds no key of receipts: the drafts and the posted together, the oldest first, of both stores, and none to open', async () => {
    const { atA, atB } = here;
    const says = await list(buyer, order);
    expect(says).toEqual(told());
    // Nothing of the one that was let go of, and no id that this reader would be refused.
    for (const { id } of [dropped, there, returned, draft, goods, mistake]) {
      expect(JSON.stringify(says)).not.toContain(id);
    }
    // Their key is their branch’s, and the top bar takes nothing of it away.
    for (const branch of [atA.branchId, atB.branchId]) {
      expect(await list(buyer, order, branch)).toEqual(told());
    }
  });

  it('whoever holds the approving key alone, and a reader of the company’s orders, no less and no more', async () => {
    expect(await list(approver, order)).toEqual(told());
    expect(await list(whole, order)).toEqual(told());
    // An id that is asked for in capitals is the same order's.
    expect(await list(approver, { id: order.id.toUpperCase() })).toEqual(told());
  });

  it('the affairs manager, who opens every one, and under the top bar’s branch those of its stores', async () => {
    const { affairs, atA } = here;
    const inA = [returned, goods, mistake, draft];
    expect(await list(affairs, order)).toEqual(told(there, ...inA));
    expect(await list(affairs, order, atA.branchId)).toEqual(told(...inA));
  });

  it('each may open what their own keys reach: a receipt by the key that reads one, a return by its own', async () => {
    const { atA, atB, world } = here;
    const reads = async (...keys: string[]): Promise<Row[]> =>
      list(
        await signIn(`of-${String(keys.length)}-${String(keys[1])}`, keys, 'branch', atA),
        order,
      );
    expect(await reads(VIEW, RECEIPTS)).toEqual(told(returned, draft));
    expect(await reads(VIEW, RETURNS)).toEqual(told(goods, mistake));
    // A key that writes opens nothing.
    expect(await reads(VIEW, RECEIVE, RETURN)).toEqual(told());
    const both = await world.person('of-both', [VIEW, RECEIPTS], 'branch', atA, {
      branchIds: [atA.branchId, atB.branchId],
    });
    expect(await list(both, order)).toEqual(told(there, returned, draft));
  });

  it('no price to anybody, not to whoever sees the order’s', async () => {
    const { affairs, officer } = here;
    const priced = /"[a-z]*(price|cost|value|currency|total|minor)[a-z]*":/i;
    for (const who of [buyer, approver, officer, affairs]) {
      expect(JSON.stringify(await read(order, who))).toContain('"unitPrice":50');
      const says = JSON.stringify(await list(who, order));
      expect(says).toContain(returned.number);
      expect(says).not.toMatch(priced);
      expect(says).not.toContain('EGP');
    }
  });

  it('nothing of an order that none stands on, nor of another’s; and no name of a writer whose account is gone', async () => {
    const { mona, paper } = here;
    const store = await storeOf();
    const [none, other] = [await orderOf([[paper, 5, store]]), await orderOf([[paper, 5, store]])];
    expect(await list(buyer, none)).toEqual([]);
    got(await letGo(mona, await begun(none, [came(none, 0, 1)], {}, store)));
    expect(await list(buyer, none)).toEqual([]);

    const [first, second] = [
      await posted(await begun(other, [came(other, 0, 2)], {}, store)),
      await begun(other, [], {}, store),
    ];
    expect(await list(buyer, none)).toEqual([]);
    // Its store has another name since: a posted one says what it was called.
    const renamed = { ar: 'مخزن الدور الثاني', en: 'Second floor' };
    await change('/warehouses', store, { name: renamed });
    got(await as(mona).patch(`${BASE}/${second.id}`, { version: second.version, notes: 'x' }));
    // The account of whoever began it is gone.
    await plantReceipt(first, { createdBy: new Types.ObjectId() });
    const today = cairoYmd(new Date(first.postedAt ?? 0));
    expect(await list(buyer, other)).toMatchObject([
      { number: first.number, warehouse: { name: store.name }, writtenBy: null, day: today },
      { number: null, warehouse: { name: renamed }, writtenBy: mona.name },
    ]);
  });

  it('by one read of the order’s receipts and one of what went back of them, however many there are', async () => {
    const [receipts, returns] = [
      AdministrationGoodsReceiptModel.collection,
      AdministrationSupplierReturnModel.collection,
    ];
    for (const [collection, index] of [
      [receipts, 'ix_po'],
      [returns, 'ix_receipt'],
    ] as const) {
      const [asked, ...more] = await commandsOn(collection.name, () => list(buyer, order));
      if (asked === undefined) throw new Error(`${collection.name} was not asked`);
      expect([asked.commandName, more], collection.name).toEqual(['find', []]);
      expect((await explainFind(collection, asked)).indexes).toEqual([index]);
    }
  });
});

describe('who is refused it (P5 plan §4.1; ADR-028)', () => {
  it('whoever keeps a store and holds no key of orders: 403, before it is said whether there is such an order', async () => {
    const { amira, blind, company, hala, mona, reader, world } = here;
    const outsider = { token: world.outsiderToken };
    const receives = await signIn('of-keys', [RECEIPTS, RECEIVE, RETURNS, RETURN], 'organization', {
      ...here.atA,
    });
    for (const who of [mona, hala, amira, company, blind, reader, receives, outsider]) {
      for (const one of [order, nowhere()]) {
        refused(await ofOrder(who, one), 403, 'FORBIDDEN');
      }
    }
    expect((await ofOrder({ token: 'none' }, order)).status).toBe(401);
    refused(await ofOrder(buyer, { id: String(order.number) }), 400, 'VALIDATION_FAILED');
  });

  it('a reader of another branch, by the top bar too: 404, as of an order that does not exist', async () => {
    const { affairs, atB } = here;
    /** All that an answer says of its refusal, but which request it was. */
    const said = (res: Answer) => ({ ...refusal(res), requestId: null });
    const unknown = await ofOrder(buyer, nowhere());
    refused(unknown, 404, 'NOT_FOUND');
    for (const res of [
      await ofOrder(ofB, order),
      await ofOrder(whole, order, atB.branchId),
      await ofOrder(affairs, order, atB.branchId),
      // The id is the order's, and a receipt has another.
      await ofOrder(affairs, returned),
    ]) {
      refused(res, 404, 'NOT_FOUND');
      expect(said(res)).toEqual(said(unknown));
    }
  });

  it('finds the order for each reader just where its own record does, whatever the top bar has chosen', async () => {
    const { affairs, atA, atB, auditor, officer } = here;
    const [ofUnit, own] = [
      await signIn('of-unit', [VIEW], 'department', atA),
      await signIn('of-own', [VIEW], 'own', atA),
    ];
    const found = async (asks: (branch?: string) => Promise<Answer>): Promise<number[]> => [
      (await asks()).status,
      (await asks(atA.branchId)).status,
      (await asks(atB.branchId)).status,
    ];
    const answers: string[] = [];
    for (const who of [buyer, approver, whole, ofB, ofUnit, own, affairs, officer, auditor]) {
      const here = await found((branch) => ofOrder(who, order, branch));
      expect(here, who.email).toEqual(
        await found((branch) => as(who, branch).get(`/purchase-orders/${order.id}`)),
      );
      answers.push(here.join(' '));
    }
    expect([...new Set(answers)].sort()).toEqual(['200 200 200', '200 200 404', '404 404 404']);
  });
});

describe('who is told that it changed (P5 plan §10.1)', () => {
  it('the order’s own rooms, at each act that changes the list: a return that gave nothing back among them', async () => {
    const { adel, atA, hala, storeB, toner } = here;
    // Bought in A and kept in B: its reader is in no room of the receipt, of the return or of the stock.
    const bought = await orderOf([[toner, 3, storeB]]);
    const rooms = roomsOf('purchaseOrder', bought, atA.branchId);
    let doc = {} as Receipt;
    let sent = {} as Return;
    const states = async (): Promise<unknown[]> =>
      (await list(buyer, bought)).map(({ status, returns }) => [
        status,
        ...returns.map(({ gaveBack, entryError }) => [gaveBack, entryError]),
      ]);
    for (const [act, now] of [
      [async () => (doc = await begun(bought, [came(bought, 0, 1)], {}, storeB)), [['draft']]],
      [async () => got(await letGo(hala, doc)), []],
      [async () => (doc = await begun(bought, [came(bought, 0, 3)], {}, storeB)), [['draft']]],
      [async () => (doc = await posted(doc)), [['posted']]],
    ] as const) {
      const heard = await toldBy(act);
      expect(heard.filter((room) => room.startsWith(bought.id))).toEqual(rooms);
      expect(await states()).toEqual(now);
    }
    // The order closed as its goods came, so what goes back of them is not to come again.
    expect((await read(bought)).status).toBe('closed');
    const receipt = arrivedOf(doc, bought);
    const began = await returnBegun(receipt, [back(receipt, 0, 1)], {}, adel);
    expect(await states(), 'a draft of a return has taken nothing back').toEqual([['posted']]);
    const heard = await toldBy(async () => (sent = await returnPosted(began)));
    expect(sent.gaveBack).toBe(false);
    expect(heard.filter((room) => room.startsWith(bought.id))).toEqual(rooms);
    expect(await states()).toEqual([['posted', [false, false]]]);
  });
});
