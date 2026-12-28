// What is due at a store (P5 plan §4.1, §9.3, §10.1, §12.2; P5.6b), over real HTTP, real grants and a real
// database: the lines still to come of the issued orders, by order and store, for whoever writes the
// receipts there; and who is told as an act of an order changes them. The world is the receipts' own.
//
// What a mocked spec cannot see: one order whose lines go to stores of two branches, each line found by
// where it goes and never by who bought it; what is left as receipts and cuts land on it; the order the
// groups come in, and their count; and a search by what an item is called now.
import request from 'supertest';
import { Types } from 'mongoose';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AdministrationReceivableOrderDto, AdministrationWarehouseDto } from '@ecms/contracts';
import type * as SocketServer from '../../src/infrastructure/realtime/socket-server';
import { AdministrationPurchaseOrderModel } from '../../src/modules/administration/procurement/purchase-orders/purchase-order.model';
import { administrationPurchaseOrderRepository as orders } from '../../src/modules/administration/procurement/purchase-orders/purchase-order.repository';
import {
  addDaysYmd,
  cairoDayStart,
  cairoYmd,
} from '../../src/modules/administration/shared/cairo-day';
import { stopAdministration } from './helpers/administration-fixtures';
import { commandsOn, explainAggregate } from './helpers/explain-plan';
import {
  BASE,
  begun,
  bootReceipts,
  came,
  change,
  draftOf,
  got,
  letGo,
  made,
  nowhere,
  orderOf,
  plantReceipt,
  receiptsHeldAfterEach,
  supplierOf,
  twoStores,
  write,
  type ReceiptWorld,
} from './helpers/goods-receipt-world';
import {
  APPROVE,
  RECEIVE,
  VIEW,
  answered,
  arrives,
  as,
  cancel,
  close,
  cut,
  giveBack,
  plant,
  read,
  refused,
  roomsDue,
  sent,
  signIn,
  stored,
  toldBy,
  type Answer,
  type Order,
  type Person,
} from './helpers/order-closing-world';

// The realtime publisher's one way out is watched; everything still reaches the real emitter.
vi.mock('../../src/infrastructure/realtime/socket-server', async (importOriginal) => {
  const actual = await importOriginal<typeof SocketServer>();
  return { ...actual, emitToRoom: vi.fn(actual.emitToRoom) };
});

type Group = AdministrationReceivableOrderDto;
type Query = Record<string, string>;

let here: ReceiptWorld;
beforeAll(async () => {
  here = await bootReceipts('goods-receipts-due');
}, 240_000);
afterEach(receiptsHeldAfterEach);
afterAll(stopAdministration);

const list = (who: { token: string }, query: Query = {}, branch?: string): Promise<Answer> =>
  as(who, branch).get(
    `${BASE}/receivable?${new URLSearchParams({ pageSize: '100', ...query }).toString()}`,
  );
const due = async (...asked: Parameters<typeof list>): Promise<Group[]> =>
  answered<Group[]>(await list(...asked));
/** A group as its store's code and what is to come of each line. */
const left = ({ warehouse, lines }: Group): string =>
  `${warehouse.code}: ${lines.map((line) => `${line.itemName.en} ${String(line.toComeQty)}`).join(', ')}`;
/** What is still due of one order, to the company unless the case says to whom. */
const leftOf = async (order: { id: string }, who: Person = here.company, query: Query = {}) =>
  (await due(who, { ...query, purchaseOrderId: order.id })).map(left);
const issue = (order: Pick<Order, 'id' | 'version'>): Promise<Answer> =>
  as(here.officer).post(`/purchase-orders/${order.id}/issue`, { version: order.version });

// First, while nothing else is due: these cases read the whole of the list, and none of them writes.
describe('the list, over every order (P5 plan §4.1; design §7.10)', () => {
  /** Whose orders come of a supplier other than everybody's: only the id is ever asked. */
  const OTHER_SUPPLIER = new Types.ObjectId();
  const [EARLY, DAY] = ['2099-03-01', '2099-03-02'];
  /** A second store in A, whose code comes before the first's, and its name after. */
  let annex: AdministrationWarehouseDto;
  let board: Record<'undated' | 'first' | 'second' | 'wide' | 'there', Order>;
  const all = (): string[] => [
    'there · OC-ST-B: Toner 2',
    'first · OC-ST-A: Glue 2, Paper 1',
    'second · OC-ST-A: Paper 1',
    'wide · DUE-ANNEX: Pen 3',
    'wide · OC-ST-A: Paper 6, Glue 5',
    'wide · OC-ST-B: Toner 4',
    'undated · OC-ST-A: Pen 1',
  ];
  const but = (out: RegExp): string[] => all().filter((one) => !out.test(one));
  const only = (kept: RegExp): string[] => all().filter((one) => kept.test(one));
  const inA = (): string[] => but(/ST-B/);
  const seen = async (...asked: Parameters<typeof list>): Promise<string[]> =>
    (await due(...asked)).map((group) => {
      const [name] = Object.entries(board).find(([, { id }]) => id === group.purchaseOrderId) ?? [];
      return `${name ?? 'another'} · ${left(group)}`;
    });

  beforeAll(async () => {
    const { atA, glue, paper, pen, storeA, storeB, toner } = here;
    annex = await made('/warehouses', {
      code: 'DUE-ANNEX',
      name: { ar: 'مخزن ملحق', en: 'Zed annex' },
      branchId: atA.branchId,
      type: 'main',
    });
    // No submission leaves an order without its day; one that has none is written here.
    const undated = await orderOf([[pen, 1]]);
    await plant('order', undated, { $set: { expectedDeliveryAt: null } });
    // Numbered as they are sent, which is not as they were written.
    const later = await draftOf([[paper, 1]], DAY);
    // Its lines are not in the order of their items' codes.
    const first = await orderOf(
      [
        [glue, 2],
        [paper, 1],
      ],
      'issued',
      DAY,
    );
    const second = await sent(later);
    const wide = await orderOf(
      [
        [paper, 10],
        [toner, 4, storeB],
        [pen, 3, annex],
        [glue, 5, storeA],
      ],
      'issued',
      DAY,
    );
    await arrives(wide, [[0, 3]]);
    answered(await cut(await read(wide), [[0, 1]]));
    const there = await orderOf([[toner, 2, storeB]], 'issued', EARLY);
    await plant('order', there, { $set: { supplierId: OTHER_SUPPLIER } });
    board = { undated, first, second, wide, there };
  });

  it('shows each reader the lines that go where they receive, whoever bought them, the earliest day first and none last, then by number and store', async () => {
    const { atA, atB, blind, company, hala, mona, unit, world } = here;
    expect(await seen(company)).toEqual(all());
    // All of it was bought in A: B's keeper is shown what comes to B, and no more of the same order.
    expect(await seen(hala)).toEqual(only(/ST-B/));
    expect(await seen(mona)).toEqual(inA());
    expect(await seen(blind), 'the writing key alone').toEqual(inA());
    const two = await world.person('due-two', [RECEIVE], 'branch', atA, {
      branchIds: [atA.branchId, atB.branchId],
    });
    expect(await seen(two)).toEqual(all());
    // The top bar narrows whoever reaches the branch that it names, and no one else.
    expect(await seen(company, {}, atB.branchId)).toEqual(only(/ST-B/));
    expect(await seen(two, {}, atA.branchId)).toEqual(inA());
    expect(await seen(mona, {}, atB.branchId)).toEqual(inA());
    // A create is refused to a department's holder and to one of their own records: nothing is offered.
    expect(await seen(unit)).toEqual([]);
    expect(await seen(await signIn('due-own', [RECEIVE], 'own', atA))).toEqual([]);
  });

  it('shows whoever holds A whole and a department of B by delegation what comes to A alone, as their creates are answered', async () => {
    const { atA, atB, storeB, world } = here;
    const deputy = await world.person('due-deputy', [RECEIVE], 'branch', atA, {
      branchIds: [atA.branchId],
    });
    const granted = await request(world.app)
      .put(`/api/v1/platform/delegations/users/${deputy.id}/grants`)
      .set('Authorization', `Bearer ${world.adminToken}`)
      .send({ ...atB, permissionKeys: [RECEIVE] });
    expect(granted.status, JSON.stringify(granted.body)).toBe(200);
    deputy.token = await world.login(deputy.email);
    expect(await seen(deputy)).toEqual(inA());
    expect(await seen(deputy, {}, atB.branchId)).toEqual([]);
    expect(await seen(deputy, { warehouseId: storeB.id })).toEqual([]);
    refused(await write(deputy, board.there, storeB), 404, 'NOT_FOUND');
  });

  it('is asked under `.create`, and before a record, whose address it would else be read as', async () => {
    const { affairs, company, officer, reader, world } = here;
    // Neither whoever reads the receipts, nor whoever bought the goods or approved the order.
    for (const who of [reader, officer, affairs, { token: world.outsiderToken }]) {
      refused(await list(who), 403, 'FORBIDDEN');
    }
    expect((await list({ token: 'none' })).status).toBe(401);
    for (const query of [
      { warehouseId: 'OC-ST-A' },
      { status: 'issued' },
      { sortBy: 'number' },
      { branchId: here.atA.branchId },
      { page: '0' },
      { pageSize: '101' },
    ]) {
      refused(await list(company, query), 400, 'VALIDATION_FAILED');
    }
  });

  it('says of a group its order, its supplier, its day, its store and each line whole, and not a price', async () => {
    const { atA, atB, hala, mona, paper, glue, storeA } = here;
    const { wide } = board;
    const [group, ...others] = await due(mona, {
      purchaseOrderId: wide.id,
      warehouseId: storeA.id,
    });
    expect(others).toEqual([]);
    const line = (at: number, item: typeof paper, qtys: object) => ({
      ...{ poLineId: wide.lines[at]?.lineId, itemId: item.id, itemCode: item.code },
      ...{ itemName: item.name, unitId: item.unitId, unitName: { ar: 'رزمة', en: 'Ream' } },
      ...qtys,
    });
    expect(group).toEqual({
      purchaseOrderId: wide.id,
      purchaseOrderNumber: wide.number,
      supplier: supplierOf(wide),
      expectedDeliveryAt: DAY,
      isLate: false,
      warehouse: {
        warehouseId: storeA.id,
        code: 'OC-ST-A',
        name: storeA.name,
        branchName: { ar: 'فرع أ', en: 'Branch A' },
      },
      branchId: atA.branchId,
      lines: [
        line(0, paper, { orderedQty: 10, receivedQty: 3, cancelledQty: 1, toComeQty: 6 }),
        line(3, glue, { orderedQty: 5, receivedQty: 0, cancelledQty: 0, toComeQty: 5 }),
      ],
      drafts: [],
      mayPost: true,
    });
    // Of the same order at B's store: the branch is the store's, and not the buyer's.
    const [there] = await due(hala, { purchaseOrderId: wide.id });
    expect(there).toMatchObject({ warehouse: { code: 'OC-ST-B' }, branchId: atB.branchId });
    const [undated] = await due(mona, { purchaseOrderId: board.undated.id });
    expect(undated).toMatchObject({ expectedDeliveryAt: null, isLate: false });
  });

  it('pages by its groups, and counts them: neither the orders nor their lines', async () => {
    const paged = async (who: Person, page: number) => {
      const query = { page: String(page), pageSize: '3' };
      const { meta } = (await list(who, query)).body as { meta: unknown };
      return { groups: await seen(who, query), meta };
    };
    const { company, hala } = here;
    for (const [page, groups] of [
      [1, all().slice(0, 3)],
      [2, all().slice(3, 6)],
      [3, all().slice(6)],
      [4, []],
    ] as const) {
      expect(await paged(company, page)).toEqual({
        groups,
        meta: { page, pageSize: 3, totalItems: 7, totalPages: 3 },
      });
    }
    // What the home page of whoever receives in B reads.
    expect((await paged(hala, 1)).meta).toEqual({
      ...{ page: 1, pageSize: 3, totalItems: 2, totalPages: 1 },
    });
    const none = await list(company, { warehouseId: nowhere().id });
    expect((none.body as { meta: unknown }).meta).toEqual({
      ...{ page: 1, pageSize: 100, totalItems: 0, totalPages: 1 },
    });
  });

  it('is narrowed by store, supplier and order, within the reader’s reach', async () => {
    const { company, hala, mona, storeA, storeB } = here;
    const { first, there, wide } = board;
    for (const [who, query, found] of [
      [company, { warehouseId: storeA.id }, only(/ST-A/)],
      [company, { warehouseId: annex.id.toUpperCase() }, only(/ANNEX/)],
      [mona, { warehouseId: storeB.id }, []],
      [company, { warehouseId: nowhere().id }, []],
      [company, { supplierId: String(OTHER_SUPPLIER) }, only(/there/)],
      [company, { supplierId: wide.supplier.supplierId.toUpperCase() }, but(/there/)],
      [mona, { supplierId: String(OTHER_SUPPLIER) }, []],
      [company, { purchaseOrderId: wide.id }, only(/wide/)],
      [hala, { purchaseOrderId: wide.id.toUpperCase() }, only(/wide.*ST-B/)],
      [hala, { purchaseOrderId: first.id }, []],
      [company, { purchaseOrderId: nowhere().id }, []],
      [company, { purchaseOrderId: there.id, warehouseId: storeA.id }, []],
      [company, { purchaseOrderId: wide.id, warehouseId: storeB.id }, only(/wide.*ST-B/)],
    ] as const) {
      expect(await seen(who, query), JSON.stringify(query)).toEqual(found);
    }
  });

  it('is searched by the start of an order’s number, or by an item’s code or its name of now, and what is found is shown whole', async () => {
    const { company, hala, mona, paper, pen, storeA, toner } = here;
    const { wide } = board;
    // Renamed since it was ordered, with letters that are often written otherwise; and retired, though
    // what was ordered of it is still to come.
    here.pen = await change('/items', pen, {
      name: { ar: 'ممحاة إطارية', en: 'Eraser' },
      isActive: false,
    });
    for (const [who, search, found, query = {}] of [
      [company, wide.number, only(/wide/)],
      [company, ` ${wide.number.toLowerCase()} `, only(/wide/)],
      [company, wide.number.slice(0, 8), all()],
      [company, wide.number.slice(3), []],
      [hala, wide.number, only(/wide.*ST-B/)],
      [company, paper.code.toLowerCase(), only(/Paper/)],
      [company, toner.code.slice(1), only(/Toner/)],
      [company, 'صمغ', only(/Glue/)],
      [company, 'GLU', only(/Glue/)],
      [company, 'ممحاه', only(/Pen/)],
      [company, 'اطاري', only(/Pen/)],
      [company, 'eras', only(/Pen/)],
      // What the order still calls it.
      [company, 'قلم', []],
      // A group is found by its own lines: not by what the same order sends elsewhere.
      [mona, 'حبر', []],
      [company, 'حبر', [], { warehouseId: storeA.id }],
      [company, 'صمغ', only(/wide.*Glue/), { purchaseOrderId: wide.id }],
      [company, 'مكتبة النخيل', []],
      // As typed, and never as an expression.
      [company, '.*', []],
      [company, wide.number.replace(/^PO/, 'P.'), []],
      [company, '(', []],
      [company, '  ', all()],
    ] as [Person, string, string[], Query?][]) {
      expect(await seen(who, { ...query, search }), search).toEqual(found);
    }
    const page = await list(company, { search: 'glu', pageSize: '1' });
    expect((page.body as { meta: unknown }).meta).toMatchObject({ totalItems: 2, totalPages: 2 });
  });

  it('reads the orders of a branch by its stores’ index, and not every order there is', async () => {
    const { atB, company, mona } = here;
    const { collection } = AdministrationPurchaseOrderModel;
    for (const ask of [
      () => list(mona),
      () => list(mona, { search: 'ورق' }),
      () => list(company, {}, atB.branchId),
    ]) {
      const [asked] = (await commandsOn(collection.name, ask)).filter(
        ({ commandName }) => commandName === 'aggregate',
      );
      if (asked === undefined) throw new Error('what is due was not asked for');
      expect((await explainAggregate(collection, asked)).indexes).toEqual(['ix_delivery_receipt']);
    }
  });
});

describe('what is left of an order (P5 plan §7.8, §7.10)', () => {
  it('is due once it is sent, less what was accepted and what was cancelled, line by line, until nothing is', async () => {
    const { glue, hala, mona, paper, storeB, toner } = here;
    const order = await orderOf(
      [
        [paper, 10],
        [toner, 4, storeB],
        [glue, 3],
      ],
      'approved',
    );
    expect(await leftOf(order)).toEqual([]);
    answered(await issue(order));
    expect(await leftOf(order)).toEqual(['OC-ST-A: Paper 10, Glue 3', 'OC-ST-B: Toner 4']);
    // Goods that were all refused came, and are still to come.
    await arrives(order, [
      [0, 4],
      [2, 0],
    ]);
    expect(await leftOf(order, mona)).toEqual(['OC-ST-A: Paper 6, Glue 3']);
    answered(await cut(await read(order), [[0, 1]]));
    expect(await leftOf(order, mona)).toEqual(['OC-ST-A: Paper 5, Glue 3']);
    await arrives(order, [[2, 3]]);
    expect(await leftOf(order, mona)).toEqual(['OC-ST-A: Paper 5']);
    expect(await leftOf(order, mona, { search: 'صمغ' }), 'not by a line that has come').toEqual([]);
    await arrives(order, [[1, 4]], { store: storeB });
    expect(await leftOf(order, hala)).toEqual([]);
    expect(await leftOf(order)).toEqual(['OC-ST-A: Paper 5']);
    await arrives(order, [[0, 5]]);
    expect(await leftOf(order)).toEqual([]);
    // Received by an error of entry, since undone: the order receives again, and two are due.
    await giveBack(order, [[0, 2]], true);
    expect(await leftOf(order)).toEqual(['OC-ST-A: Paper 2']);
  });

  it('is nothing before its approval, nor of a line cut whole, nor once it was cancelled or closed short', async () => {
    const [waits, sentOut, short] = [
      await twoStores('pendingApproval'),
      await twoStores(),
      await twoStores(),
    ];
    expect(await leftOf(waits)).toEqual([]);
    const now = answered(await cut(sentOut, [[1, 4]]));
    expect(await leftOf(now)).toEqual(['OC-ST-A: Paper 10']);
    expect(await leftOf(now, here.hala)).toEqual([]);
    answered(await cancel(now));
    expect(await leftOf(now)).toEqual([]);
    await arrives(short, [[0, 1]]);
    answered(await close(await read(short)));
    expect(await leftOf(short)).toEqual([]);
  });
});

describe('what a group says beside its lines', () => {
  it('each draft of the order at that store, by whoever began it and the Cairo day, the oldest first, and holds none of the lines back', async () => {
    const { company, hala, karim, mona, storeA, storeB } = here;
    const [order, another] = [await twoStores(), await twoStores()];
    const first = await begun(order, [came(order, 0, 10)]);
    const second = await begun(order, [], {}, storeA, karim);
    // Begun as a Cairo day had: still the day before in UTC.
    await plantReceipt(second, { createdAt: cairoDayStart('2026-05-02') });
    const there = await begun(order, [came(order, 1, 4)], {}, storeB);
    // Neither one that was let go of, one that was posted, nor another order's.
    got(await letGo(mona, await begun(order)));
    await arrives(order, [[0, 1]]);
    const elsewhere = await begun(another);
    const dayOf = ({ createdAt }: { createdAt: string }) => cairoYmd(new Date(createdAt));
    const atA = [
      { id: second.id, writtenBy: karim.name, day: '2026-05-02' },
      { id: first.id, writtenBy: mona.name, day: dayOf(first) },
    ];
    const atB = [{ id: there.id, writtenBy: hala.name, day: dayOf(there) }];
    const drafts = async (of: { id: string }, who: Person) =>
      (await due(who, { purchaseOrderId: of.id })).map((group) => group.drafts);
    expect(await drafts(order, company)).toEqual([atA, atB]);
    expect(await drafts(order, hala)).toEqual([atB]);
    expect(await drafts(another, company)).toEqual([
      [{ id: elsewhere.id, writtenBy: mona.name, day: dayOf(elsewhere) }],
      [],
    ]);
    expect(await leftOf(order)).toEqual(['OC-ST-A: Paper 9', 'OC-ST-B: Toner 4']);
  });

  it('whether the reader may post a receipt of it, which nobody may who approved the order, in whatever round (A2)', async () => {
    const { atA, company, mona } = here;
    const head = await signIn('due-head', [APPROVE, VIEW, RECEIVE], 'organization', atA);
    const waits = await twoStores('pendingApproval');
    const approved = answered(
      await as(head).post(`/purchase-orders/${waits.id}/decide`, {
        version: waits.version,
        decision: 'approved',
      }),
    );
    const theirs = answered(await issue(approved));
    const other = await twoStores();
    const may = async (order: Order, ...who: Person[]) =>
      Promise.all(
        who.map(async (one) => (await due(one, { purchaseOrderId: order.id }))[0]?.mayPost),
      );
    expect(await may(theirs, head, company, mona)).toEqual([false, true, true]);
    expect(await may(other, head, company, mona)).toEqual([true, true, true]);
    // A chain of one rung ends no round that somebody approved in, and rejects no order that is sent.
    const [step] = (await stored(other)).approvalSteps;
    const by = (who: Person, outcome: string) => ({
      ...{ ...step, outcome, deciderUserId: new Types.ObjectId(who.id) },
    });
    const steps = [by(company, 'approved'), by(mona, 'rejected')];
    await plant('order', other, {
      $set: { approvalRounds: [{ round: 1, endedBy: 'returned', at: new Date(), steps }] },
    });
    expect(await may(other, head, company, mona)).toEqual([true, false, true]);
  });

  it('that it is late from Cairo’s midnight after its day', async () => {
    const { mona, paper, world } = here;
    const day = addDaysYmd(cairoYmd(new Date()), 1);
    const order = await orderOf([[paper, 1]], 'issued', day);
    const midnight = cairoDayStart(addDaysYmd(day, 1)).getTime();
    vi.useFakeTimers({ toFake: ['Date'], now: midnight - 1 });
    try {
      // The sessions of today have ended by then.
      const later = { ...mona, token: await world.login(mona.email) };
      const late = async () => (await due(later, { purchaseOrderId: order.id }))[0]?.isLate;
      expect(await late()).toBe(false);
      vi.setSystemTime(midnight);
      expect(await late()).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('no price to anybody, not to whoever sees the order’s, nor who approved it', async () => {
    const { affairs, atA, company, mona } = here;
    const buyer = await signIn('due-buyer', [RECEIVE, VIEW], 'organization', atA);
    const order = await twoStores();
    expect(JSON.stringify(await read(order, buyer))).toContain('"unitPrice":50');
    const asked = vi.spyOn(orders, 'linesDue');
    const says = JSON.stringify([await due(buyer), await due(company), await due(mona)]);
    const [handed] = await Promise.all(asked.mock.results.map(({ value }) => value as unknown));
    const priced = /"[a-z]*(price|cost|value|currency|total|minor)[a-z]*":/i;
    expect(says).not.toMatch(priced);
    expect(says).not.toContain(affairs.id);
    // Nor does the orders' own read hand one on, for a later screen to show.
    const { items } = handed as { items: unknown[] };
    expect(JSON.stringify(items)).toContain(affairs.id);
    expect(JSON.stringify(items)).not.toMatch(priced);
  });
});

describe('who is told that it changed (P5 plan §10.1)', () => {
  const dueTold = async (one: () => Promise<unknown>): Promise<string[]> =>
    (await toldBy(one)).filter((room) => room.includes('administration.goodsReceipt'));

  it('each branch the goods were still to go to: when they are sent for, cut, and closed short', async () => {
    const { atA, atB } = here;
    let order: Order | undefined;
    // Nothing is due of an order while it is drafted, submitted and approved.
    expect(await dueTold(async () => (order = await twoStores('approved')))).toEqual([]);
    const now = async (): Promise<Order> => read(order ?? nowhere());
    const both = roomsDue(atA.branchId, atB.branchId);
    const ends = [
      [issue, both],
      // B's one line goes, and B is told of it; of what is cut or closed after that, A alone.
      [(one: Order) => cut(one, [[1, 4]]), both],
      [(one: Order) => cut(one, [[0, 2]]), roomsDue(atA.branchId)],
    ] as const;
    for (const [act, rooms] of ends) {
      const from = await now();
      expect(await dueTold(async () => answered(await act(from)))).toEqual(rooms);
    }
    await arrives(await now(), [[0, 3]]);
    const from = await now();
    expect(await dueTold(async () => answered(await close(from)))).toEqual(roomsDue(atA.branchId));
    // Nothing had come to B: its whole line goes with the close, and B is told of that.
    const short = await twoStores();
    await arrives(short, [[0, 3]]);
    const open = await read(short);
    expect(await dueTold(async () => answered(await close(open)))).toEqual(both);
  });

  it('and when an order that was sent is cancelled; of one that never was, nobody', async () => {
    const { atA, atB, storeB, toner } = here;
    const approved = await twoStores('approved');
    expect(
      await dueTold(async () => {
        const now = answered(await cut(approved, [[0, 1]]));
        answered(await cancel(now));
        answered(await cancel(await twoStores('pendingApproval')));
      }),
    ).toEqual([]);
    const order = await twoStores();
    expect(await dueTold(async () => answered(await cancel(order)))).toEqual(
      roomsDue(atA.branchId, atB.branchId),
    );
    // The buyer's branch is told of the order, and not of goods that were never to come to it.
    const there = await orderOf([[toner, 1, storeB]]);
    expect(await dueTold(async () => answered(await cancel(there)))).toEqual(
      roomsDue(atB.branchId),
    );
  });
});
