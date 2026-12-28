// The posting of a goods receipt, over real HTTP, real grants and a real database (P5 plan §4.4, §7.2,
// §7.7, §7.8, §9.3, §10, §12.2; P5.8a; ADR-050): the goods into the stock, what their order and its
// requests say of them; whom it is refused, and why; and what each posting leaves: its number, its names,
// its rows, its signals and its events. A draft whose order has ended, how a posted receipt is put right and
// who is told its prices are `administration-goods-receipt-corrections.spec.ts`'s, over the same world; two
// acts at once are `administration-goods-receipt-posting-races.spec.ts`'s.
//
// What a mocked spec cannot see: a receipt, its order, the requests and the ledger written together or not
// at all; a refusal that comes after half of them; and an attempt that the database undoes and that is run
// again.
import { mongo, Types } from 'mongoose';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { type AdministrationItemDto } from '@ecms/contracts';
import type * as SocketServer from '../../src/infrastructure/realtime/socket-server';
import { UserModel } from '../../src/platform/users/user.model';
import { EmployeeModel } from '../../src/modules/hr/employee-management/employees/employee.model';
import { PURGED_EMPLOYEE_NAME as GONE } from '../../src/modules/hr/employee-management/employees/employee-name-copies';
import { purchaseOrderApprovalType } from '../../src/modules/administration/shared/approvals';
import { cairoDayStart } from '../../src/modules/administration/shared/cairo-day';
import { AdministrationCounterModel } from '../../src/modules/administration/shared/counter.model';
import { setAdministrationHookForTests } from '../../src/modules/administration/shared/test-hooks';
import { administrationGoodsReceiptRepository as receipts } from '../../src/modules/administration/warehouses/goods-receipts/goods-receipt.repository';
import { AdministrationStockBalanceModel } from '../../src/modules/administration/warehouses/stock/stock-balance.model';
import { administrationStockMovementRepository as ledger } from '../../src/modules/administration/warehouses/stock/stock-movement.repository';
import { plantEmployee, stopAdministration } from './helpers/administration-fixtures';
import {
  at,
  attach,
  begun,
  came,
  change,
  got,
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
  untouched,
  type Receipt,
} from './helpers/goods-receipt-world';
import {
  APPROVE,
  BLOCKED,
  NOT_IN_STATUS,
  RECEIPTS,
  RECEIVE,
  STALE,
  VIEW,
  actsOf,
  allSince,
  answered,
  arrives,
  as,
  booksOf,
  bought,
  heardSoFar,
  leaves,
  need,
  ordered,
  progress,
  refused,
  roomsDue,
  roomsOf,
  signIn,
  stored,
  storedNeed,
  toldBy,
  trail,
  type Order,
  type Person,
} from './helpers/order-closing-world';
import {
  adjusted,
  alsoHolds,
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

const PAIR = 'ADMINISTRATION_SEPARATION_OF_DUTIES';
const POSTED = 'administration.goodsReceipt.posted';
const NO_LINE = 'lines:noLines:the goods receipt has no line';

let here: ReturnWorld;
/** The affairs manager, who approved every order of the world, with the key that receives. */
let approver: Person;
beforeAll(async () => {
  here = await bootReturns('goods-receipt-postings');
  approver = await alsoHolds(here.affairs, RECEIVE, 'organization');
}, 240_000);
afterEach(returnsHeldAfterEach);
afterAll(stopAdministration);

/** What every posting tells: of itself in its store's branch, of its order in its buyer's; then of the stock. */
const roomsOfGoods = (
  doc: { id: string; branchId: string },
  order: { id: string },
  moved = true,
): string[] => [
  ...roomsOf('goodsReceipt', doc, doc.branchId),
  ...roomsOf('purchaseOrder', order, here.atA.branchId),
  ...(moved ? roomsOf('stock', { id: doc.branchId }, doc.branchId) : []),
];
/** A posting, with each room that it told and each event. */
const postedIn = async (
  doc: Receipt,
  posts: () => Promise<Receipt> = () => posted(doc),
): Promise<{ doc: Receipt; rooms: string[]; events: unknown[] }> => {
  const from = heardSoFar();
  let done = doc;
  const rooms = await toldBy(async () => {
    done = await posts();
  });
  return { doc: done, rooms, events: allSince(from) };
};
/** The posting's own event. */
const eventOf = (doc: Receipt, order: Order, receiptStatus: string) => ({
  name: POSTED,
  payload: {
    ...{ goodsReceiptId: doc.id, number: doc.number, branchId: doc.branchId },
    ...{ lineCount: doc.lines.length, warehouseId: doc.warehouse.warehouseId },
    ...{ supplierId: order.supplier.supplierId, purchaseOrderId: order.id },
    ...{ purchaseOrderReceiptStatus: receiptStatus, at: doc.postedAt },
  },
});
/** What came into the store by a receipt, in the order that the ledger wrote it. */
const cameIn = async (doc: { id: string }): Promise<unknown[]> =>
  (await movementsOf(doc)).map(({ itemId, qty, moveSeq }) => [String(itemId), qty, moveSeq]);

describe('what a posted receipt does (P5 plan §7.2, §7.8, §10)', () => {
  it('an order for two stores comes on three receipts and closes with the last, its request with it: all that each one leaves', async () => {
    const { atA, atB, hala, karim, mona, paper, storeB, toner } = here;
    const keeperId = await plantEmployee(
      ...(['GR-K-1', 'نبيل حسن', atA.branchId, atA.departmentId, 'active'] as const),
    );
    const store = await storeOf({ responsibleEmployeeId: keeperId });
    const [whole, wider] = [
      await need([
        [paper, 8],
        [toner, 4],
      ]),
      await need([[paper, 9]]),
    ];
    const order = await ordered([
      {
        for: [
          [whole, 8],
          [wider, 2],
        ],
        store,
      },
      { for: [[whole, 4, 1]], store: storeB },
    ]);
    const asked = { orders: [], needs: [whole, wider] };
    const [said, open, requests, given] = [
      await trail('purchaseOrder', order),
      await trail('purchaseRequest', wider),
      await booksOf(asked),
      await numbersGiven(),
    ];

    // The first: a part of what goes to A, and one of it refused.
    const draft = await begun(
      order,
      [came(order, 0, 7, 6, { reasonCode: 'damaged', reason: 'مبتل', notes: 'رف 3' })],
      { deliveryNoteNo: 'DN-41' },
      store,
      mona,
    );
    const filed = got(await attach(mona, draft), 201);
    const asFiled = await rowOf(filed);
    const first = await postedIn(filed);
    const { doc } = first;
    // The record: what it was, now posted, with its signed copy to file and no price for its keeper.
    expect(doc).toEqual({
      ...filed,
      ...{ status: 'posted', version: filed.version + 1 },
      availableActions: [{ key: 'signedCopy', permission: RECEIVE, enabled: true, reason: null }],
      number: expect.stringMatching(/^GRN-\d{4}-\d{6}$/) as string,
      businessDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) as string,
      ...{ postedAt: expect.any(String) as string, postedByUserId: mona.id },
      ...{ purchaseOrderStatus: null, expectedDeliveryAt: null, mayPost: null },
      lines: filed.lines.map((line) => ({
        ...line,
        ...{ toComeQty: null, stockTracked: null },
        ...{ movedStock: true, returnedQty: 0, returnableQty: 6 },
      })),
    });
    expect(await shown(doc)).toEqual(doc);
    expect(doc.number?.slice(4, 8), 'its year is its day’s').toBe(doc.businessDate?.slice(0, 4));
    // The row: the names of that day beside it, which no record says, and nothing else moved of it.
    const row = await rowOf(doc);
    expect(row).toEqual({
      ...asFiled,
      ...{ status: 'posted', number: doc.number, __v: asFiled.__v + 1 },
      businessDate: new Date(`${doc.businessDate ?? ''}T00:00:00.000Z`),
      ...{ postedAt: new Date(doc.postedAt ?? ''), postedByUserId: new Types.ObjectId(mona.id) },
      ...{ postedByName: 'منى سالم', keeperEmployeeId: new Types.ObjectId(keeperId) },
      ...{ keeperName: 'نبيل حسن', updatedAt: row.updatedAt, updatedBy: row.postedByUserId },
      lines: asFiled.lines.map((line) => ({ ...line, movedStock: true })),
    });
    expect(JSON.stringify(doc)).not.toContain('نبيل');
    expect(await cameIn(doc)).toEqual([[paper.id, 6, 1]]);
    expect((await trail('goodsReceipt', doc)).at(-1)).toEqual({
      action: 'receive',
      by: mona.id,
      changes: [
        { field: 'status', old: 'draft', new: 'posted' },
        { field: 'number', old: null, new: doc.number },
        { field: 'warehouse', old: null, new: store.code },
        {
          field: 'purchaseOrder',
          old: null,
          new: { number: order.number, receiptStatus: 'partiallyReceived' },
        },
        {
          field: 'lines',
          old: null,
          new: [
            {
              ...{ poLineId: order.lines[0]?.lineId, itemCode: paper.code },
              ...{ deliveredQty: 7, acceptedQty: 6, rejectedQty: 1 },
              ...{ reasonCode: 'damaged', reason: 'مبتل' },
            },
          ],
        },
      ],
    });
    // The order's page is told once; nobody who asked for the goods is, while more is to come.
    expect(first.rooms).toEqual(roomsOfGoods(doc, order));
    expect(first.events).toEqual([eventOf(doc, order, 'partiallyReceived')]);
    expect(await progress(order)).toEqual(['issued', 'partiallyReceived', [6, 0], [0, 0]]);

    // The second: the rest of it, by another who keeps the store. B's is still to come.
    const second = await postedIn(await begun(order, [came(order, 0, 4)], {}, store, karim));
    expect(await cameIn(second.doc)).toEqual([[paper.id, 4, 2]]);
    expect(await onHand(store, paper)).toBe(10);
    expect(second.rooms).toEqual(roomsOfGoods(second.doc, order));
    expect(second.events).toEqual([eventOf(second.doc, order, 'partiallyReceived')]);
    expect(await progress(order)).toEqual(['issued', 'partiallyReceived', [10, 0], [0, 0]]);
    expect(await trail('purchaseOrder', order), 'an order left open takes no row').toEqual(said);
    expect(await booksOf(asked)).toEqual(requests);

    // The last, into B, asked for by an id in capitals: whoever keeps B opens no order, and closes it.
    const there = await onHand(storeB, toner);
    const rest = await begun(order, [came(order, 1, 4)], {}, storeB);
    const last = await postedIn(rest, async () =>
      got(await post(hala, { ...rest, id: rest.id.toUpperCase() })),
    );
    expect(await onHand(storeB, toner)).toBe(there + 4);
    expect(await progress(order)).toEqual(['closed', 'fullyReceived', [10, 0], [4, 0]]);
    const closedAt = new Date(last.doc.postedAt ?? '');
    const short = { closedByUserId: null, closeReason: null };
    expect(await stored(order), 'at the instant of the receipt').toMatchObject({
      ...{ closedAt, ...short },
    });
    expect(await trail('purchaseOrder', order)).toEqual([
      ...said,
      {
        action: 'complete',
        by: hala.id,
        changes: [
          { field: 'status', old: 'issued', new: 'closed' },
          { field: 'goodsReceipt', old: null, new: { id: rest.id, number: last.doc.number } },
        ],
      },
    ]);
    // The request it bought whole closes with it, and one that asks for more stays open.
    expect(await storedNeed(whole)).toMatchObject({ status: 'closed', closedAt });
    expect((await trail('purchaseRequest', whole)).at(-1)).toEqual({
      action: 'complete',
      by: hala.id,
      changes: [
        { field: 'status', old: 'approved', new: 'closed' },
        { field: 'purchaseOrder', old: null, new: { id: order.id, number: order.number } },
      ],
    });
    expect((await bought(wider))[0]).toBe('approved');
    expect(await trail('purchaseRequest', wider)).toEqual(open);
    expect(last.rooms).toEqual([
      ...roomsOfGoods(last.doc, order, false),
      // Nothing more is due at either store, and both requests say how far their orders have come.
      ...roomsDue(atA.branchId, atB.branchId),
      ...[whole, wider].flatMap((pr) => roomsOf('purchaseRequest', pr, atA.branchId)),
      ...roomsOf('stock', { id: atB.branchId }, atB.branchId),
    ]);
    expect(last.events).toEqual([
      eventOf(last.doc, order, 'fullyReceived'),
      {
        name: 'administration.purchaseOrder.closed',
        payload: {
          ...{ purchaseOrderId: order.id, number: order.number, branchId: atA.branchId },
          ...{ supplierId: order.supplier.supplierId, lineCount: 2, shortClosed: false },
          ...{ deliveryBranchIds: [atA.branchId, atB.branchId], receiptStatus: 'fullyReceived' },
        },
      },
      {
        name: 'administration.purchaseRequest.closed',
        payload: expect.objectContaining({
          ...{ purchaseRequestId: whole.id, number: whole.number, status: 'closed' },
        }) as unknown,
      },
    ]);
    expect(await numbersGiven()).toBe(given + 3);
  });

  it('goods all refused are posted under a number, move nothing and close nothing: the buyer is told, and nobody who asked for them', async () => {
    const { atB, storeB, toner } = here;
    // Bought by A and brought to B.
    const order = await orderOf([[toner, 4, storeB]]);
    const [was, there, said] = [
      await stored(order),
      await onHand(storeB, toner),
      await trail('purchaseOrder', order),
    ];
    const refusedWhole = came(order, 0, 4, 0, { reasonCode: 'offSpec' });
    const { doc, rooms, events } = await postedIn(await begun(order, [refusedWhole], {}, storeB));
    expect(doc).toMatchObject({ status: 'posted', number: expect.any(String) as string });
    expect(doc.lines).toMatchObject([{ movedStock: false, rejectedQty: 4, returnableQty: 0 }]);
    expect((await rowOf(doc)).lines.map(({ movedStock }) => movedStock)).toEqual([false]);
    expect([await cameIn(doc), await onHand(storeB, toner)]).toEqual([[], there]);
    expect(await progress(order)).toEqual(['issued', 'notReceived', [0, 0]]);
    // Its version rises all the same: an end of the order that was judged before this is refused.
    expect((await stored(order)).__v).toBe(was.__v + 1);
    expect(await trail('purchaseOrder', order)).toEqual(said);
    expect(doc.branchId).toBe(atB.branchId);
    expect(rooms).toEqual(roomsOfGoods(doc, order, false));
    expect(events).toEqual([eventOf(doc, order, 'notReceived')]);
  });

  it('takes a surplus, goods that no store keeps and a line refused whole on one receipt, and says of each line whether it moved', async () => {
    const { atA, glue, paper, pen, toner, visit } = here;
    const store = await storeOf();
    const order = await orderOf([
      [paper, 10, store],
      [toner, 3, store],
      [visit, 6, store],
      [pen, 5, store],
      [glue, 2, store],
    ]);
    const draft = await begun(
      order,
      [
        came(order, 2, 6),
        came(order, 1, 3, 0, { reasonCode: 'expired' }),
        came(order, 0, 12, 10, { reasonCode: 'surplus' }),
        came(order, 4, 2, 1, { reasonCode: 'other', reason: 'عبوة مفتوحة' }),
        came(order, 3, 5),
      ],
      {},
      store,
    );
    const { doc, rooms, events } = await postedIn(draft);
    const flags = [false, false, true, true, true];
    expect(doc.lines.map(({ movedStock }) => movedStock)).toEqual(flags);
    expect((await rowOf(doc)).lines.map(({ movedStock }) => movedStock)).toEqual(flags);
    // In the store, only what a store keeps, and of the surplus only what was ordered.
    expect((await cameIn(doc)).sort()).toEqual(
      [
        [paper.id, 10, 1],
        [pen.id, 5, 1],
        [glue.id, 1, 1],
      ].sort(),
    );
    const reasons = (await movementsOf(doc)).map(({ reasonCode, reason }) => [reasonCode, reason]);
    expect(reasons, 'why the rest was refused is the receipt’s to say').toEqual(
      reasons.map(() => [null, null]),
    );
    expect(
      await AdministrationStockBalanceModel.countDocuments({ warehouseId: store.id }),
      'no row is made of what does not come in',
    ).toBe(4);
    expect(await progress(order)).toEqual([
      ...['issued', 'partiallyReceived', [10, 0], [0, 0], [6, 0], [5, 0], [1, 0]],
    ]);
    expect(rooms, 'the stock is told once, whatever came').toEqual(roomsOfGoods(doc, order));
    expect(doc.branchId).toBe(atA.branchId);
    expect(events).toEqual([eventOf(doc, order, 'partiallyReceived')]);
    // The place of a line that is refused later is its own on the receipt, not among those that moved.
    const rest = await begun(
      order,
      [came(order, 1, 1, 0, { reasonCode: 'damaged' }), came(order, 4, 1)],
      {},
      store,
    );
    await plantItem(glue, { isActive: false });
    refused(await post(here.mona, rest), 422, 'ADMINISTRATION_ITEM_INACTIVE', [
      'lines.1.itemId:inactive',
    ]);
    await plantItem(glue, { isActive: true });
    expect((await posted(rest)).lines.map(({ movedStock }) => movedStock)).toEqual([false, true]);
  });

  it('goods that no store keeps alone move no stock and tell nobody of it, in a store that has retired too', async () => {
    const { visit } = here;
    const store = await storeOf();
    const order = await orderOf([[visit, 6, store]]);
    const doc = await begun(order, [came(order, 0, 6)], {}, store);
    // Written so: a store does not retire under a draft, nor under an order still to come.
    await plantStore(store, { isActive: false });
    const done = await postedIn(doc);
    expect(done.doc.lines).toMatchObject([{ movedStock: false, returnableQty: 6 }]);
    expect(await movementsOf(doc)).toEqual([]);
    expect(await progress(order)).toEqual(['closed', 'fullyReceived', [6, 0]]);
    expect(done.rooms.filter((one) => one.includes('administration.stock'))).toEqual([]);
    expect(done.rooms.slice(0, 4)).toEqual(roomsOfGoods(done.doc, order, false));
  });

  it('two lines of one item are two movements of one balance, one after the other', async () => {
    const { paper } = here;
    const store = await storeOf();
    const order = await orderOf([
      [paper, 5, store],
      [paper, 3, store],
    ]);
    const doc = await posted(await begun(order, [came(order, 1, 3), came(order, 0, 5)], {}, store));
    expect(await cameIn(doc)).toEqual([
      [paper.id, 3, 1],
      [paper.id, 5, 2],
    ]);
    expect(await onHand(store, paper)).toBe(8);
    expect(await progress(order)).toEqual(['closed', 'fullyReceived', [5, 0], [3, 0]]);
  });
});

describe('its number, and the names of its day (P5 plan §6.9, §7.7)', () => {
  it('gives one series over the company, none to a posting that is refused, by Cairo’s calendar, and goes on above what a lost counter gave', async () => {
    const { mona, paper, storeB, toner } = here;
    const order = await orderOf([
      [paper, 50],
      [toner, 50, storeB],
    ]);
    const midnight = cairoDayStart('2022-01-01').getTime();
    const took: unknown[] = [];
    for (const [minutes, inB] of [
      [-1, false],
      [1, true],
      [2, false],
      [3, true],
    ] as const) {
      const doc = inB
        ? await begun(order, [came(order, 1, 1)], {}, storeB)
        : await begun(order, [came(order, 0, 1)]);
      if (minutes === 2) {
        // Refused before its number, and after it.
        const empty = await begun(order);
        refused(await post(mona, empty), 422, BLOCKED, [NO_LINE]);
        await plantItem(paper, { isActive: false });
        refused(await post(mona, doc), 422, 'ADMINISTRATION_ITEM_INACTIVE');
        await plantItem(paper, { isActive: true });
      }
      if (minutes === 3) await AdministrationCounterModel.deleteOne({ key: 'goodsReceipt:2022' });
      const { number, businessDate } = await posted(doc, new Date(midnight + minutes * 60_000));
      took.push([number, businessDate]);
    }
    expect(took).toEqual([
      ['GRN-2021-000001', '2021-12-31'],
      ['GRN-2022-000001', '2022-01-01'],
      ['GRN-2022-000002', '2022-01-01'],
      ['GRN-2022-000003', '2022-01-01'],
    ]);
  });

  it('keeps who posted it and who kept the store that day, or that nobody did; an employee erased from the files is named on none', async () => {
    const { atA, company, paper, world } = here;
    const admin = as({ token: world.adminToken });
    const employeeId = await plantEmployee(
      ...(['GR-K-2', 'فريد كامل', atA.branchId, atA.departmentId, 'active'] as const),
    );
    const store = await storeOf({ responsibleEmployeeId: employeeId });
    const leaver = await signIn('receipts-leaver', [RECEIVE, RECEIPTS], 'branch', atA);
    const account = await EmployeeModel.findOne({ userId: leaver.id }).lean().exec();
    await UserModel.updateOne({ _id: leaver.id }, { $set: { employeeId: account?._id } }).exec();
    const order = await orderOf([[paper, 9, store]]);
    const by = async (who: Person): Promise<Receipt> => {
      const doc = await begun(order, [came(order, 0, 1)], {}, store);
      expect((await post(who, doc)).status).toBe(who === leaver ? 200 : 204);
      return doc;
    };
    const named = async (doc: Receipt) => {
      const { postedByName, keeperName, keeperEmployeeId } = await rowOf(doc);
      return [
        postedByName,
        keeperName,
        keeperEmployeeId === null ? null : String(keeperEmployeeId),
      ];
    };
    const other = await alsoHolds(company, RECEIVE, 'organization');
    const [theirs, others] = [await by(leaver), await by(other)];
    const [name, ofOther] = [(await named(theirs))[0], (await named(others))[0]];
    expect([name, ofOther].every((one) => typeof one === 'string' && one !== '')).toBe(true);
    // Then an id that HR names nobody by, which no route enters; and nobody at all.
    const unnamed = new Types.ObjectId();
    await plantStore(store, { responsibleEmployeeId: unnamed });
    expect(await named(await by(other))).toEqual([ofOther, null, String(unnamed)]);
    const { version } = answered<{ version: number }>(await admin.get(`/warehouses/${store.id}`));
    await change('/warehouses', { ...store, version }, { responsibleEmployeeId: null });
    expect(await named(await by(other))).toEqual([ofOther, null, null]);
    expect(await named(theirs), 'a posted receipt keeps its own').toEqual([
      ...[name, 'فريد كامل', employeeId],
    ]);

    const hr = await signIn('receipts-hr', ['employee.purge'], 'organization', atA);
    const erased = async (id: string): Promise<void> => {
      const row = await EmployeeModel.findById(id).lean().exec();
      const res = await request(world.app)
        .delete(`/api/v1/hr/employees/${id}/purge`)
        .set('Authorization', `Bearer ${hr.token}`)
        .send({ confirmCode: row?.code });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
    };
    await erased(String(account?._id));
    expect(await named(theirs)).toEqual([GONE, 'فريد كامل', employeeId]);
    await erased(employeeId);
    expect(await named(theirs)).toEqual([GONE, GONE, employeeId]);
    expect(await named(others)).toEqual([ofOther, GONE, employeeId]);
  });
});

describe('whom a posting is refused, and why (P5 plan §4.4, §5.1, §9.2)', () => {
  it('asks its key over the store’s branch, as the top bar narrows it, and gives the record to whoever may read one', async () => {
    const { atA, atB, hala, mona, paper } = here;
    const both = [RECEIPTS, RECEIVE];
    const company = await signIn('receipts-company', both, 'organization', atB);
    const unit = await signIn('receipts-unit', both, 'department', atA);
    const blind = await signIn('receipts-blind', [RECEIVE], 'branch', atA);
    const reader = await signIn('receipts-reader', [RECEIPTS], 'branch', atA);
    const order = await orderOf([[paper, 5]]);
    const doc = await begun(order, [came(order, 0, 2)]);
    await untouched(doc, async () => {
      expect((await as({ token: '' }).post(`${at(doc)}/post`, { version: 0 })).status).toBe(401);
      refused(await post(reader, doc), 403, 'FORBIDDEN');
      refused(await post(hala, doc), 404, 'NOT_FOUND');
      refused(await post(company, doc, atB.branchId), 404, 'NOT_FOUND');
      // A store is the branch's: a department's key, which names one, opens none.
      refused(await post(unit, doc), 403, 'FORBIDDEN');
      refused(await post(mona, { id: String(new Types.ObjectId()), version: 0 }), 404, 'NOT_FOUND');
      const wrong = await as(mona).post(`${at(doc)}/post`, { version: 0, lines: [] });
      refused(wrong, 400, 'VALIDATION_FAILED');
    });
    // Out of reach by the time it is written: the store's branch is its own for good, so it is planted.
    const moves = (branchId: string) =>
      plantReceipt(doc, { branchId: new Types.ObjectId(branchId) });
    const was = await rowOf(doc);
    setAdministrationHookForTests('goodsReceipt.post.beforeWrite', () => moves(atB.branchId));
    refused(await post(mona, doc), 404, 'NOT_FOUND');
    await moves(atA.branchId);
    expect(await rowOf(doc)).toEqual(was);
    const done = await post(blind, doc);
    expect([done.status, done.body]).toEqual([204, {}]);
    expect(await shown(doc)).toMatchObject({ status: 'posted', postedByUserId: blind.id });
    const other = await begun(order, [came(order, 0, 1)]);
    expect(got(await post(company, other, atA.branchId))).toMatchObject({ status: 'posted' });
  });

  it('whoever approved the order posts none of its receipts, in a round before the last or by an override too; whoever sent it back may', async () => {
    const { atA, mona, officer, paper, world } = here;
    const platform = (req: request.Test) =>
      req.set('Authorization', `Bearer ${world.adminToken}`).then(({ body }) => {
        expect(body, JSON.stringify(body)).toMatchObject({ success: true });
        return (body as { data: unknown }).data;
      });
    const chains = '/api/v1/platform/approvals';
    type Chain = { [K in 'id' | 'requestType']: string } & { version: number; steps: object[] };
    const chain = async () => {
      const all = (await platform(request(world.app).get(chains))) as (Chain & {
        department: { id: string } | null;
      })[];
      const one = all.find(({ requestType }) => requestType === purchaseOrderApprovalType(1));
      if (one?.department == null) throw new Error('the world has its chain');
      return { ...one, department: one.department };
    };
    const { steps, department } = await chain();
    const rungs = async (now: object[]) => {
      const { id, version } = await chain();
      await platform(
        request(world.app)
          .put(chains)
          .send({
            ...{ requestType: purchaseOrderApprovalType(1), departmentCatalogId: department.id },
            ...{ branchId: null, steps: now, isActive: true, basedOn: { id, version } },
          }),
      );
    };
    let desk = await world.person('gr-desk', [APPROVE], 'department', atA, {
      ...{ departmentCatalogId: department.id, branchIds: [] },
    });
    for (const key of [RECEIPTS, RECEIVE]) desk = await alsoHolds(desk, key, 'organization');
    const overrides = ['approval.override', VIEW, RECEIPTS, RECEIVE];
    const above = await signIn('receipts-override', overrides, 'organization', atA);
    let order = {} as Order;
    const act = async (who: Person, name: string, body: object = {}): Promise<void> => {
      order = answered(
        await as(who).post(`/purchase-orders/${order.id}/${name}`, {
          version: order.version,
          ...body,
        }),
      );
    };
    try {
      await rungs([{ permissionKey: APPROVE, level: 'unit', label: null }, ...steps]);
      order = await orderOf([[paper, 6]], 'pendingApproval');
      await act(desk, 'decide', { decision: 'approved' });
      await act(approver, 'return', { reason: 'السعر مرتفع' });
    } finally {
      await rungs(steps);
    }
    await act(officer, 'submit');
    await act(above, 'decide', { decision: 'approved' });
    await act(officer, 'issue');
    const doc = await begun(order, [came(order, 0, 2)]);
    // The record says beforehand what the posting answers.
    const may = async (who: Person) => (await shown(doc, who)).mayPost;
    await untouched(doc, async () => {
      for (const who of [desk, above]) {
        expect(await may(who)).toBe(false);
        refused(await post(who, doc), 403, PAIR, ['actor:A2']);
      }
    });
    expect(await may(approver), 'who sent it back approved nothing').toBe(true);
    expect(got(await post(approver, doc)).postedByUserId).toBe(approver.id);
    // And one who approved the only round there is.
    const plain = await orderOf([[paper, 1]]);
    const draft = await begun(plain, [came(plain, 0, 1)]);
    expect(actsOf(await shown(draft, approver))).toEqual([
      ...['edit:on', 'post:separationOfDuties', 'cancel:on'],
    ]);
    refused(await post(approver, draft), 403, PAIR, ['actor:A2']);
    expect(got(await post(mona, draft)).status).toBe('posted');
  });

  it('says each thing that a draft is refused for in its own words, and all of them in one answer', async () => {
    const { mona, paper, pen, storeB, toner } = here;
    const order = await orderOf([
      [paper, 9],
      [toner, 4],
      [pen, 5],
      [pen, 2, storeB],
    ]);
    const late = await begun(order, [came(order, 0, 7)]);
    const many = await begun(order, [
      came(order, 1, 6, 4),
      came(order, 0, 3, 2, { reasonCode: 'other' }),
      came(order, 2, 1),
    ]);
    // What came meanwhile, on a receipt of its own.
    await arrives(order, [
      [0, 3],
      [1, 1],
    ]);
    const why = async (doc: Receipt, set: Record<string, unknown>, said: string[]) => {
      const { lines } = await rowOf(doc);
      // No route leaves a line of another order's, of another store's, or twice: it is planted.
      if (Object.keys(set).length > 0) await plantReceipt(doc, set);
      await untouched(doc, async () => {
        refused(await post(mona, doc), 422, BLOCKED, said);
      });
      await plantReceipt(doc, { lines });
    };
    const line = (place: number) => new Types.ObjectId(order.lines[place]?.lineId);
    const [no, missing, required] = [
      ':this purchase order does not take the goods receipt as it stands',
      ':goods that were refused say why',
      ':another reason is said in words',
    ];
    await why(await begun(order), {}, [NO_LINE]);
    await why(late, {}, ['lines.0.acceptedQty:qtyTooLarge:6']);
    // A line that took nothing in is asked all the same.
    const none = came(order, 1, 1, 0, { reasonCode: 'damaged' });
    const two = await begun(order, [came(order, 0, 1), none]);
    for (const [poLineId, code] of [
      [new Types.ObjectId(), 'unknownLine'],
      [line(0), 'duplicateLine'],
      [line(3), 'otherWarehouse'],
    ] as const) {
      await why(two, { 'lines.1.poLineId': poLineId }, [`lines.1.poLineId:${code}${no}`]);
    }
    await why(await begun(order, [came(order, 0, 1), came(order, 1, 3, 2)]), {}, [
      `lines.1.reasonCode:missing${missing}`,
    ]);
    await why(await begun(order, [came(order, 1, 3, 2, { reasonCode: 'other' })]), {}, [
      `lines.0.reason:required${required}`,
    ]);
    await why(many, { 'lines.1.poLineId': line(3), 'lines.2.poLineId': line(1) }, [
      'lines.0.acceptedQty:qtyTooLarge:3',
      `lines.1.poLineId:otherWarehouse${no}`,
      `lines.2.poLineId:duplicateLine${no}`,
      `lines.0.reasonCode:missing${missing}`,
      `lines.1.reason:required${required}`,
    ]);
    // Its own lines are for whoever wrote them to mend, so nothing is held.
    expect(actsOf(await shown(many))).toEqual(['edit:on', 'post:on', 'cancel:on']);
  });

  it('is refused for one thing at a time: its status, its version, who approved, its lines, its items, their units, its store', async () => {
    const { glue, mona, paper, pen } = here;
    const store = await storeOf();
    const order = await orderOf([
      [paper, 5, store],
      [pen, 3, store],
      [glue, 4, store],
    ]);
    const doc = await begun(
      order,
      [came(order, 0, 5, 3), came(order, 1, 3), came(order, 2, 4)],
      {},
      store,
    );
    // All that a posting may be refused for, at once; and then each mended in its turn. An item is retired
    // by its own route, while its goods are on their way; no route changes the unit of one that has moved,
    // nor retires a store under a draft.
    await changeItem(glue, { isActive: false });
    await plantItem(pen, { unitId: new Types.ObjectId() });
    await plantStore(store, { isActive: false });
    await untouched(doc, async () => {
      refused(await post(approver, { ...doc, version: 9 }), 409, STALE);
      refused(await post(approver, doc), 403, PAIR, ['actor:A2']);
      refused(await post(mona, doc), 422, BLOCKED, [
        'lines.0.reasonCode:missing:goods that were refused say why',
      ]);
    });
    await plantReceipt(doc, { 'lines.0.reasonCode': 'damaged' });
    // From here on the receipt has its number and its order its goods when the ledger refuses the line.
    await untouched(doc, async () => {
      refused(await post(mona, doc), 422, 'ADMINISTRATION_ITEM_INACTIVE', [
        'lines.2.itemId:inactive',
      ]);
    });
    await changeItem(glue, { isActive: true });
    await untouched(doc, async () => {
      refused(await post(mona, doc), 409, 'ADMINISTRATION_ITEM_UNIT_CHANGED', [
        'lines.1.itemId:unitChanged',
      ]);
    });
    await plantItem(pen, { unitId: new Types.ObjectId(pen.unitId) });
    await untouched(doc, async () => {
      refused(await post(mona, doc), 422, 'ADMINISTRATION_WAREHOUSE_INACTIVE', [
        'warehouseId:inactive',
      ]);
    });
    await plantStore(store, { isActive: true });
    expect((await posted(doc)).status).toBe('posted');
    await untouched(doc, async () => {
      for (const version of [doc.version, doc.version + 1, 9]) {
        refused(await post(approver, { ...doc, version }), 422, NOT_IN_STATUS, ['status:posted']);
      }
    });
  });

  it('an item is what it is as its goods come: one that a store keeps by now goes in, and one that none keeps any more does not', async () => {
    const { paper } = here;
    const { categoryId, unitId } = paper;
    const item = (ar: string, en: string, stockTracked: boolean): Promise<AdministrationItemDto> =>
      made('/items', { name: { ar, en }, categoryId, unitId, stockTracked });
    const [kept, not] = [await item('كشاف', 'Torch', true), await item('لافتة', 'Banner', false)];
    const pr = await need([
      [kept, 2],
      [not, 3],
    ]);
    const store = await storeOf();
    const order = await ordered([
      { for: [[pr, 2]], store },
      { for: [[pr, 3, 1]], store },
    ]);
    const doc = await begun(order, [came(order, 0, 2), came(order, 1, 3)], {}, store);
    await changeItem(kept, { stockTracked: false });
    await changeItem(not, { stockTracked: true });
    expect((await posted(doc)).lines.map(({ movedStock }) => movedStock)).toEqual([false, true]);
    expect(await cameIn(doc)).toEqual([[not.id, 3, 1]]);
    expect(await onHand(store, kept)).toBe(0);
  });
});

describe('a posting undone whole, or run again (P5 plan §7.7)', () => {
  it('leaves the draft, its order, its request, the store and the series as they were when a later step cannot be written', async () => {
    const { mona, paper, toner } = here;
    const store = await storeOf();
    const pr = await need([
      [paper, 5],
      [toner, 3],
    ]);
    const order = await ordered([
      { for: [[pr, 5]], store },
      { for: [[pr, 3, 1]], store },
    ]);
    // All that is still to come: posted, it closes its order, and the order its request.
    const doc = await begun(order, [came(order, 0, 5), came(order, 1, 3)], {}, store);
    const disk = new Error('the disk is full');
    const steps: [fails: () => { mock: { calls: unknown[] } } | null, status: number][] = [
      // The last leg finds no row to move, once the paper has moved.
      [
        () => {
          setAdministrationHookForTests('goodsReceipt.post.beforeWrite', async () => {
            await AdministrationStockBalanceModel.deleteOne({
              ...{ warehouseId: store.id, itemId: toner.id, moveSeq: 0 },
            });
          });
          return null;
        },
        409,
      ],
      [() => vi.spyOn(ledger, 'insertLegs').mockRejectedValueOnce(disk), 500],
      [() => vi.spyOn(receipts, 'storeMovedStock').mockRejectedValueOnce(disk), 500],
    ];
    for (const [fails, status] of steps) {
      const spy = fails();
      await leaves({ orders: [order], needs: [pr] }, () =>
        untouched(doc, async () => {
          expect((await post(mona, doc)).status).toBe(status);
        }),
      );
      expect(spy?.mock.calls.length ?? 1).toBe(1);
    }
    expect((await posted(doc)).status).toBe('posted');
    expect([(await bought(pr))[0], await onHand(store, toner)]).toEqual(['closed', 3]);
  });

  /** When the first attempt was undone. */
  let undoneAt = 0;
  /** The first attempt of the next posting undone by the database, which has it run again. */
  const undone = {
    // Of the item more comes in after the attempt began, so its own write of the balance conflicts.
    'at the stock': (store: { id: string }): void => {
      const move = receipts.moveStatus.bind(receipts);
      vi.spyOn(receipts, 'moveStatus').mockImplementationOnce(async (...asked) => {
        await adjusted(store, here.glue, 1);
        undoneAt = Date.now();
        return move(...asked);
      });
    },
    // Once all of it is written. No case can have the server do so by itself.
    'as it commits': (): void => {
      setAdministrationHookForTests('goodsReceipt.post.beforeWrite', () => {
        vi.spyOn(mongo.ClientSession.prototype, 'commitTransaction').mockImplementationOnce(
          async function (this: mongo.ClientSession) {
            await this.abortTransaction();
            undoneAt = Date.now();
            const error = new mongo.MongoServerError({ message: 'the attempt is undone' });
            error.addErrorLabel(mongo.MongoErrorLabel.TransientTransactionError);
            throw error;
          },
        );
        return Promise.resolve();
      });
    },
  };
  it.each([
    ['at the stock', 1],
    ['as it commits', 0],
  ] as const)(
    'is run again whole when the database undoes an attempt %s: one number, one movement, and each thing told once, at one instant',
    async (when, beside) => {
      const { atA, glue } = here;
      const store = await storeOf();
      const pr = await need([[glue, 9]]);
      const order = await ordered([{ for: [[pr, 9]], store }]);
      const draft = await begun(order, [came(order, 0, 9)], {}, store);
      const [given, rows] = [await numbersGiven(), (await trail('purchaseOrder', order)).length];
      undoneAt = Infinity;
      undone[when](store);
      const attempts = vi.spyOn(receipts, 'storeMovedStock');
      const { doc, rooms, events } = await postedIn(draft);
      expect(attempts).toHaveBeenCalledTimes(2 - beside);
      expect(await numbersGiven()).toBe(given + 1);
      const at = new Date(doc.postedAt ?? '');
      expect(at.getTime(), 'of the attempt that stood').toBeGreaterThanOrEqual(undoneAt);
      expect((await movementsOf(doc)).map((one) => [one.qty, one.moveSeq, one.at])).toEqual([
        [9, beside + 1, at],
      ]);
      expect(await onHand(store, glue)).toBe(9 + beside);
      expect(await stored(order)).toMatchObject({ status: 'closed', closedAt: at });
      expect(await storedNeed(pr)).toMatchObject({ status: 'closed', closedAt: at });
      expect((await trail('goodsReceipt', doc)).map(({ action }) => action)).toEqual([
        ...['create', 'receive'],
      ]);
      expect(await trail('purchaseOrder', order)).toHaveLength(rows + 1);
      expect(rooms).toEqual([
        ...roomsOfGoods(doc, order, false),
        ...roomsDue(atA.branchId),
        ...roomsOf('purchaseRequest', pr, atA.branchId),
        ...roomsOf('stock', { id: atA.branchId }, atA.branchId),
      ]);
      expect((events as { name: string }[]).map(({ name }) => name)).toEqual([
        ...[POSTED, 'administration.purchaseOrder.closed', 'administration.purchaseRequest.closed'],
      ]);
    },
  );
});
