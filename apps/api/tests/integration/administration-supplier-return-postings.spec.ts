// The posting of a supplier return, over real HTTP, real grants and a real database (P5 plan §7.2, §7.7,
// §7.9, §10, §12.2; P5.7b; ADR-050): the goods out of the stock, what its receipt says went back, what its
// order and its requests get back, whatever became of the order since; whom it is refused, and why; and
// what each posting leaves: its names, its rows, its signals and its event. Two acts at once are
// `administration-supplier-return-races.spec.ts`'s, over the same world.
//
// What a mocked spec cannot see: five documents and the ledger written together or not at all; a balance
// that no longer holds the goods; and an attempt that the database undoes and that is run again.
import { Types } from 'mongoose';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type * as SocketServer from '../../src/infrastructure/realtime/socket-server';
import { EmployeeModel } from '../../src/modules/hr/employee-management/employees/employee.model';
import { PURGED_EMPLOYEE_NAME as GONE } from '../../src/modules/hr/employee-management/employees/employee-name-copies';
import { cairoDayStart } from '../../src/modules/administration/shared/cairo-day';
import { AdministrationCounterModel } from '../../src/modules/administration/shared/counter.model';
import { administrationStockMovementRepository as ledger } from '../../src/modules/administration/warehouses/stock/stock-movement.repository';
import { administrationSupplierReturnRepository as returns } from '../../src/modules/administration/warehouses/supplier-returns/supplier-return.repository';
import { UserModel } from '../../src/platform/users/user.model';
import { plantEmployee, stopAdministration } from './helpers/administration-fixtures';
import { change, orderOf, rowOf as receiptRowOf } from './helpers/goods-receipt-world';
import {
  NOT_IN_STATUS,
  allSince,
  answered,
  as,
  booksOf,
  bought,
  close,
  heardSoFar,
  need,
  ordered,
  progress,
  read,
  refused,
  roomsDue,
  roomsOf,
  signIn,
  stored,
  toldBy,
  trail,
  type Need,
} from './helpers/order-closing-world';
import {
  RETURN,
  RETURNS,
  adjusted,
  arrived,
  at,
  attach,
  back,
  begun,
  bootReturns,
  changeItem,
  edit,
  got,
  movementsOf,
  numbersGiven,
  onHand,
  plantItem,
  plantReturn,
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
  here = await bootReturns('supplier-return-postings');
}, 240_000);
afterEach(returnsHeldAfterEach);
afterAll(stopAdministration);

const BLOCKED = 'ADMINISTRATION_TRANSITION_BLOCKED';
const SHORT = 'ADMINISTRATION_INSUFFICIENT_STOCK';
const NO_LINE = 'lines:noLines:the supplier return has no line';
const POSTED = 'administration.supplierReturn.posted';
const entryError = { reasonCode: 'entryError' };
/** What every posting tells of its receipt, and of the stock where any moved, in the store's branch. */
const roomsOfGoods = (receipt: { id: string }, branchId: string, moved = true): string[] => [
  ...(moved ? roomsOf('stock', { id: branchId }, branchId) : []),
  ...roomsOf('goodsReceipt', receipt, branchId),
];
/** A posting, with each room that it told. */
const postedIn = async (doc: Return): Promise<{ doc: Return; rooms: string[] }> => {
  let done = doc;
  const rooms = await toldBy(async () => {
    done = await posted(doc);
  });
  return { doc: done, rooms };
};
/** What left the store by a return, in the order that the ledger wrote it. */
const wentOut = async (doc: { id: string }): Promise<unknown[]> =>
  (await movementsOf(doc)).map(({ itemId, direction, qty }) => [String(itemId), direction, qty]);

describe('what a posted return does (P5 plan §7.2, §7.9)', () => {
  it('goods that go back leave their store and are to come again on an order still waited for: all that one posting leaves', async () => {
    const { amira, atA, paper, toner, visit } = here;
    const keeperId = await plantEmployee(
      ...(['SR-K-1', 'نبيل حسن', atA.branchId, atA.departmentId, 'active'] as const),
    );
    const store = await storeOf({ responsibleEmployeeId: keeperId });
    const order = await orderOf([
      [paper, 10, store],
      [visit, 6, store],
      [toner, 4, store],
    ]);
    const receipt = await received(
      order,
      [
        [0, 8],
        [1, 6],
        [2, 4],
      ],
      { store },
    );
    const draft = await begun(receipt, [
      back(receipt, 1, 2),
      back(receipt, 2, 1, { reasonCode: 'expired' }),
      back(receipt, 0, 3, { reasonCode: 'other', reason: 'مقاس آخر', notes: 'رف 3' }),
    ]);
    const filed = got(await attach(amira, draft), 201);
    const [from, given, asItCame, said] = [
      heardSoFar(),
      await numbersGiven(),
      await receiptRowOf(receipt),
      await trail('purchaseOrder', order),
    ];
    const { doc, rooms } = await postedIn(filed);

    // The record: what it was, now posted, with its form to print and file signed, and no price for its keeper.
    expect(doc).toEqual({
      ...filed,
      ...{ status: 'posted', version: filed.version + 1, gaveBack: true },
      availableActions: [
        { key: 'print', permission: RETURNS, enabled: true, reason: null },
        { key: 'signedCopy', permission: RETURN, enabled: true, reason: null },
      ],
      number: expect.stringMatching(/^SRN-\d{4}-\d{6}$/) as string,
      businessDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) as string,
      ...{ postedAt: expect.any(String) as string, postedByUserId: amira.id },
      lines: filed.lines.map((line) => ({ ...line, returnableQty: null })),
    });
    expect(await shown(doc, amira)).toEqual(doc);
    expect(doc.number?.slice(4, 8), 'its year is its day’s').toBe(doc.businessDate?.slice(0, 4));
    expect(await numbersGiven()).toBe(given + 1);
    // The names of that day, which the paper prints and no record says.
    const row = await rowOf(doc);
    expect([row.postedByName, String(row.keeperEmployeeId), row.keeperName]).toEqual([
      ...['أميرة سالم', keeperId, 'نبيل حسن'],
    ]);
    expect(JSON.stringify(doc)).not.toContain('نبيل');

    // Its receipt says what went back of each line, and is as it was in all else.
    const now = await receiptRowOf(receipt);
    expect(now).toEqual({
      ...asItCame,
      ...{ __v: asItCame.__v + 1, updatedAt: now.updatedAt, updatedBy: row.updatedBy },
      lines: asItCame.lines.map((line, i) => ({ ...line, returnedQty: [3, 2, 1][i] })),
    });
    expect(await progress(order)).toEqual(['issued', 'partiallyReceived', [5, 0], [4, 0], [3, 0]]);
    // The visits are nowhere in the stock: only what came into it leaves it.
    expect(await wentOut(doc)).toEqual([
      [paper.id, 'out', 3],
      [toner.id, 'out', 1],
    ]);
    expect([await onHand(store, paper), await onHand(store, toner)]).toEqual([5, 3]);

    const summed = (place: number, over: object) => ({
      ...{ grnLineId: receipt.lines[place]?.lineId, reason: null, ...over },
    });
    expect((await trail('supplierReturn', doc)).at(-1)).toEqual({
      action: 'return',
      by: amira.id,
      changes: [
        { field: 'status', old: 'draft', new: 'posted' },
        { field: 'number', old: null, new: doc.number },
        { field: 'warehouse', old: null, new: store.code },
        { field: 'goodsReceipt', old: null, new: receipt.number },
        { field: 'gaveBack', old: null, new: true },
        {
          field: 'lines',
          old: null,
          new: [
            summed(1, { itemCode: visit.code, qty: 2, reasonCode: 'damaged' }),
            summed(2, { itemCode: toner.code, qty: 1, reasonCode: 'expired' }),
            summed(0, { itemCode: paper.code, qty: 3, reasonCode: 'other', reason: 'مقاس آخر' }),
          ],
        },
      ],
    });
    // Its order changed no status, so its trail says nothing, and an open page of it is read again.
    expect(await trail('purchaseOrder', order)).toEqual(said);
    expect(rooms).toEqual([
      ...roomsOf('supplierReturn', doc, atA.branchId),
      ...roomsOf('purchaseOrder', order, atA.branchId),
      ...roomsOfGoods(receipt, atA.branchId),
    ]);
    expect(allSince(from)).toEqual([
      {
        name: POSTED,
        payload: {
          ...{ supplierReturnId: doc.id, number: doc.number, branchId: atA.branchId },
          ...{ warehouseId: store.id, supplierId: order.supplier.supplierId, lineCount: 3 },
          ...{ goodsReceiptId: receipt.id, purchaseOrderId: order.id },
          ...{ reasonCodes: ['damaged', 'expired', 'other'], at: doc.postedAt },
        },
      },
    ]);
  });

  it('an entry error on an order still waited for does the same; each is told where its own record is', async () => {
    const { atA, atB, storeB, toner } = here;
    const order = await orderOf([[toner, 9, storeB]]);
    const receipt = await received(order, [[0, 7]], { store: storeB });
    const there = await onHand(storeB, toner);
    let left = 7;
    for (const over of [entryError, {}]) {
      const { doc, rooms } = await postedIn(await begun(receipt, [back(receipt, 0, 2, over)]));
      left -= 2;
      expect(doc.gaveBack).toBe(true);
      expect(await progress(order)).toEqual(['issued', 'partiallyReceived', [left, 0]]);
      expect(await onHand(storeB, toner)).toBe(there - 7 + left);
      // Bought by A and kept by B.
      expect(rooms).toEqual([
        ...roomsOf('supplierReturn', doc, atB.branchId),
        ...roomsOf('purchaseOrder', order, atA.branchId),
        ...roomsOfGoods(receipt, atB.branchId),
      ]);
    }
  });

  it('goods returned on an order that has closed leave the store and nothing else: the order and its requests are as they were', async () => {
    const { atA, paper } = here;
    const [whole, short] = [await orderOf([[paper, 5]]), await orderOf([[paper, 9]])];
    const requests = (await stored(whole)).lines.flatMap(({ sources }) =>
      sources.map(({ purchaseRequestId }) => ({ id: String(purchaseRequestId) })),
    );
    for (const [order, how] of [
      [whole, 'as its goods came'],
      [short, 'short'],
    ] as const) {
      const receipt = await received(order, [[0, 5]]);
      if (order === short) answered(await close(await read(order)));
      const books = { orders: [order], needs: requests };
      const [before, there] = [await booksOf(books), await onHand(here.storeA, paper)];
      const { doc, rooms } = await postedIn(await begun(receipt, [back(receipt, 0, 4)]));
      expect(doc.gaveBack, how).toBe(false);
      expect(await booksOf(books), how).toEqual(before);
      expect(await onHand(here.storeA, paper), how).toBe(there - 4);
      // Its order got nothing, and its page names the returns of its receipts: it alone hears of this one,
      // and neither the stores that it was to come to nor whoever asked for the goods.
      expect(rooms, how).toEqual([
        ...roomsOf('supplierReturn', doc, atA.branchId),
        ...roomsOf('purchaseOrder', order, atA.branchId),
        ...roomsOfGoods(receipt, atA.branchId),
      ]);
      expect((await trail('supplierReturn', doc)).at(-1)?.changes).toContainEqual({
        ...{ field: 'gaveBack', old: null, new: false },
      });
    }
  });

  it('an entry error opens again an order that closed as its goods came, its requests as they are, and the right goods may come', async () => {
    const { amira, atA, paper } = here;
    const [closed, open] = [await need([[paper, 6]]), await need([[paper, 9]])];
    const store = await storeOf();
    const order = await ordered([
      {
        for: [
          [closed, 6],
          [open, 2],
        ],
        store,
      },
    ]);
    const receipt = await received(order, [[0, 8]], { store });
    expect((await bought(closed))[0]).toBe('closed');
    const requests = await booksOf({ orders: [], needs: [closed, open] });

    const { doc, rooms } = await postedIn(await begun(receipt, [back(receipt, 0, 8, entryError)]));
    expect(doc.gaveBack).toBe(true);
    expect(await booksOf({ orders: [], needs: [closed, open] })).toEqual(requests);
    expect(await progress(order)).toEqual(['issued', 'notReceived', [0, 0]]);
    expect(await read(order)).toMatchObject({ closedAt: null, closedRequests: [closed.number] });
    expect(await onHand(store, paper)).toBe(0);
    expect((await trail('purchaseOrder', order)).at(-1)).toEqual({
      action: 'statusChange',
      by: amira.id,
      changes: [
        { field: 'status', old: 'closed', new: 'issued' },
        { field: 'supplierReturn', old: null, new: { id: doc.id, number: doc.number } },
      ],
    });
    // The return says no request: none got anything back.
    const { changes } = (await trail('supplierReturn', doc)).at(-1) ?? {};
    expect(JSON.stringify(changes)).not.toContain('givenBack');
    expect(rooms).toEqual([
      ...roomsOf('supplierReturn', doc, atA.branchId),
      // Its row says a change of status, which tells the company's room by itself; then its signal.
      `${order.id} topic:administration.purchaseOrder`,
      ...roomsOf('purchaseOrder', order, atA.branchId),
      // Its goods are due at its stores again, and its requests say how far their orders have come.
      ...roomsDue(atA.branchId),
      ...[closed, open].flatMap((pr) => roomsOf('purchaseRequest', pr, atA.branchId)),
      ...roomsOfGoods(receipt, atA.branchId),
    ]);

    // What was meant to be written comes on another receipt, and closes it again.
    await received(order, [[0, 8]], { store });
    expect(await progress(order)).toEqual(['closed', 'fullyReceived', [8, 0]]);
    expect(await onHand(store, paper)).toBe(8);
  });

  it('an entry error on an order that ended short goes back to its requests, the newest first, and leaves it ended', async () => {
    const { adel, atA, atB, paper, storeB, toner } = here;
    const [untold, second, third] = [
      await need([[paper, 4]]),
      await need([
        [paper, 3],
        [toner, 3],
      ]),
      await need([[paper, 5]]),
    ];
    const order = await ordered([
      {
        for: [
          [second, 3],
          [third, 2],
        ],
        store: storeB,
      },
      // Two lines of the order for one line of a request.
      { for: [[second, 2, 1]], store: storeB },
      { for: [[second, 1, 1]], store: storeB },
      { for: [[untold, 4]] },
    ]);
    const receipt = await received(
      order,
      [
        [0, 4],
        [1, 2],
        [2, 1],
      ],
      { store: storeB },
    );
    await received(order, [[3, 4]]);
    answered(await close(await read(order)));
    // The one that never came was the newest request's.
    expect(await bought(third)).toEqual(['approved', 'partiallyOrdered', [1, 0]]);
    expect(await bought(second)).toEqual(['closed', 'fullyOrdered', [3, 0], [3, 0]]);
    const [asItEnded, said, asItWas] = [
      await stored(order),
      await trail('purchaseOrder', order),
      await booksOf({ orders: [], needs: [untold] }),
    ];
    const there = [await onHand(storeB, paper), await onHand(storeB, toner)];

    const { doc, rooms } = await postedIn(
      await begun(receipt, [
        back(receipt, 2, 1, entryError),
        back(receipt, 0, 4, entryError),
        back(receipt, 1, 2, entryError),
      ]),
    );
    expect(doc).toMatchObject({ gaveBack: true, postedByUserId: adel.id });
    expect(await progress(order)).toEqual([
      ...['closed', 'fullyReceived', [0, 5], [0, 2], [0, 1], [4, 0]],
    ]);
    const { closedAt, closeReason, closedByUserId } = asItEnded;
    expect(await stored(order)).toMatchObject({ closedAt, closeReason, closedByUserId });
    // One is still open, to be bought again; the other had closed, and takes its own as cancelled.
    expect(await bought(third)).toEqual(['approved', 'notOrdered', [0, 0]]);
    expect(await bought(second)).toEqual(['closed', 'notOrdered', [0, 3], [0, 3]]);
    expect(await booksOf({ orders: [], needs: [untold] })).toEqual(asItWas);
    expect([await onHand(storeB, paper), await onHand(storeB, toner)]).toEqual([
      (there[0] ?? 0) - 4,
      (there[1] ?? 0) - 3,
    ]);

    // Line by line, which requests got it back; the order changed no status, and its trail says nothing.
    const took = (pr: Need, line: number, qty: number) => ({
      ...{ purchaseRequest: pr.number, prLineId: pr.lines[line]?.lineId, qty },
    });
    const { changes = [] } = (await trail('supplierReturn', doc)).at(-1) ?? {};
    expect(changes.at(-1)).toMatchObject({
      field: 'lines',
      new: [
        { itemCode: toner.code, qty: 1, givenBack: [took(second, 1, 1)] },
        { itemCode: paper.code, qty: 4, givenBack: [took(second, 0, 3), took(third, 0, 1)] },
        { itemCode: toner.code, qty: 2, givenBack: [took(second, 1, 2)] },
      ],
    });
    expect(await trail('purchaseOrder', order)).toEqual(said);
    expect(rooms).toEqual([
      ...roomsOf('supplierReturn', doc, atB.branchId),
      ...roomsOf('purchaseOrder', order, atA.branchId),
      // B's too, where nothing of the order is to come any more; and each request that it cites, one of
      // which got nothing back.
      ...roomsDue(...[atB.branchId, atA.branchId]),
      ...[untold, second, third].flatMap((pr) => roomsOf('purchaseRequest', pr, atA.branchId)),
      ...roomsOfGoods(receipt, atB.branchId),
    ]);
  });

  it('goods that no store kept when they came leave none, in a store that has retired too, and are given back all the same', async () => {
    const { amira, atA, visit } = here;
    const store = await storeOf();
    const receipt = await arrived([[visit, 6, store]]);
    // The stores keep it from now on, by its own route while nothing of it has moved, and this one held
    // some: neither is asked.
    expect(await changeItem(visit, { stockTracked: true })).toMatchObject({ stockTracked: true });
    await adjusted(store, visit, 6);
    await adjusted(store, visit, -6);
    await change('/warehouses', store, { isActive: false });

    const { doc, rooms } = await postedIn(await begun(receipt, [back(receipt, 0, 2, entryError)]));
    // Written so: an item that has moved keeps its kind for good.
    await plantItem(visit, { stockTracked: false });
    expect(doc).toMatchObject({ gaveBack: true, lines: [{ movedStock: false }] });
    expect(await movementsOf(doc)).toEqual([]);
    expect(await onHand(store, visit)).toBe(0);
    expect((await receiptRowOf(receipt)).lines[0]?.returnedQty).toBe(2);
    // The order waits for them again, though its store takes nothing in until it is active.
    expect(await read(receipt.order)).toMatchObject({
      status: 'issued',
      lines: [{ deliveryWarehouse: { warehouseId: store.id } }],
    });
    expect(rooms.filter((one) => one.includes('administration.stock'))).toEqual([]);
    expect(rooms.slice(-2)).toEqual(roomsOfGoods(receipt, atA.branchId, false));
    expect(doc.postedByUserId).toBe(amira.id);
  });

  it('is of what came in, whatever its item has become: one retired, and kept in no store, still goes out', async () => {
    const { pen } = here;
    const store = await storeOf();
    const receipt = await arrived([[pen, 5, store]]);
    // Written so: an item that has moved keeps its kind for good.
    await plantItem(pen, { isActive: false, stockTracked: false });
    const doc = await posted(await begun(receipt, [back(receipt, 0, 3)]));
    await plantItem(pen, { isActive: true, stockTracked: true });
    expect(await wentOut(doc)).toEqual([[pen.id, 'out', 3]]);
    expect(await onHand(store, pen)).toBe(2);
  });

  it('tells last that an item went down to its minimum, once, and nothing of one that was there already', async () => {
    const { atA, glue } = here;
    const { minQty } = await changeItem(glue, { minQty: 4 });
    expect(minQty).toBe(4);
    const store = await storeOf();
    const receipt = await arrived([[glue, 9, store]]);
    const heardOf = async (qty: number): Promise<{ number: string | null; events: unknown[] }> => {
      const from = heardSoFar();
      const { id, number } = await posted(await begun(receipt, [back(receipt, 0, qty)]));
      return { number, events: allSince(from).map((one) => (one.name === POSTED ? id : one)) };
    };
    expect((await heardOf(4)).events).toEqual([expect.any(String)]);
    const { events, number } = await heardOf(1);
    expect(events).toEqual([
      expect.any(String),
      {
        name: 'administration.item.belowMin',
        payload: {
          ...{ warehouseId: store.id, warehouseCode: store.code, branchId: atA.branchId },
          ...{ docType: 'supplierReturn', docId: events[0], number },
          items: [{ itemId: glue.id, itemCode: glue.code, onHandQty: 4, minQty: 4 }],
        },
      },
    ]);
    expect((await heardOf(1)).events).toHaveLength(1);
  });
});

describe('who posts one, and what it is refused for (P5 plan §4.2, §4.4)', () => {
  it('anybody who writes in its store’s branch, whoever wrote it; one who may not read is answered with no body', async () => {
    const { blind, company, paper } = here;
    const receipt = await arrived([[paper, 5]]);
    const doc = await begun(receipt, [back(receipt, 0, 1)]);
    const res = await post(blind, doc);
    expect([res.status, res.text]).toEqual([204, '']);
    expect(await shown(doc)).toMatchObject({ status: 'posted', postedByUserId: blind.id });
    const other = await begun(receipt, [back(receipt, 0, 1)]);
    expect(got(await post(company, other)).postedByUserId).toBe(company.id);
  });

  it('is asked whether it is there, the key’s reach, its status, its version, and then its lines', async () => {
    const { adel, amira, company, paper, unit } = here;
    const receipt = await arrived([[paper, 5]]);
    const done = await posted(await begun(receipt, [back(receipt, 0, 4)]));
    const doc = await begun(receipt);
    await untouched(doc, async () => {
      refused(await post(adel, { ...done, version: 9 }), 404, 'NOT_FOUND');
      refused(await post(unit, { ...done, version: 9 }), 403, 'FORBIDDEN');
      refused(await post(company, { ...done, version: 9 }), 422, NOT_IN_STATUS, ['status:posted']);
      refused(await post(company, { ...doc, version: 9 }), 409, 'STALE_DOCUMENT');
      refused(await post(company, doc), 422, BLOCKED, [NO_LINE]);
      for (const body of [
        {},
        { version: 0, lines: [] },
        { version: 0, number: 'SRN-1' },
        { version: 0, reason: 'x' },
      ]) {
        expect((await as(amira).post(`${at(doc)}/post`, body)).status).toBe(400);
      }
    });
  });

  it('every line that it cannot be posted with, each at its place, in one answer', async () => {
    const { amira, paper, pen, toner } = here;
    const receipt = await arrived([
      [paper, 5],
      [toner, 4],
      [pen, 3],
    ]);
    const doc = await begun(receipt, [
      back(receipt, 1, 1),
      back(receipt, 0, 4),
      back(receipt, 2, 3, { reasonCode: 'other' }),
    ]);
    await posted(await begun(receipt, [back(receipt, 0, 3), back(receipt, 2, 1)]));
    await untouched(doc, async () => {
      refused(await post(amira, doc), 422, BLOCKED, [
        'lines.2.reason:required:another reason is said in words',
        'lines.1.qty:qtyTooLarge:2',
        'lines.2.qty:qtyTooLarge:2',
      ]);
    });
    // Written so: no save stores a line of another receipt, nor one of its own twice.
    const [, second] = (await rowOf(doc)).lines;
    await plantReturn(doc, {
      'lines.0.grnLineId': new Types.ObjectId(),
      'lines.2.grnLineId': second?.grnLineId,
    });
    refused(await post(amira, doc), 422, BLOCKED, [
      'lines.2.reason:required:another reason is said in words',
      'lines.0.grnLineId:unknownLine:the goods receipt has no such line',
      'lines.1.qty:qtyTooLarge:2',
      'lines.2.grnLineId:duplicateLine:a line of the receipt stands once on a return',
    ]);
    await plantReturn(doc, {
      ...{ 'lines.0.grnLineId': new Types.ObjectId(receipt.lines[1]?.lineId) },
      'lines.2.grnLineId': new Types.ObjectId(receipt.lines[2]?.lineId),
    });
    const lines = [back(receipt, 0, 2), back(receipt, 2, 2, { reasonCode: 'other', reason: 'x' })];
    expect((await posted(got(await edit(amira, doc, { lines })))).lineCount).toBe(2);
  });

  it('what its store no longer holds: every short line by its place and what is there; nothing is written, and no number is lost', async () => {
    const { amira, paper, toner, visit } = here;
    const store = await storeOf();
    const receipt = await arrived([
      [visit, 3, store],
      [paper, 5, store],
      [toner, 4, store],
    ]);
    // Given out since they came.
    await adjusted(store, paper, -2);
    await adjusted(store, toner, -3);
    const asked = (papers: number, toners: number) => [
      ...[back(receipt, 0, 1), back(receipt, 1, papers), back(receipt, 2, toners)],
    ];
    const doc = await begun(receipt, asked(3, 2));
    // The paper is there, and leaves before the toner is found short: it is back in its store.
    await untouched(doc, async () => {
      refused(await post(amira, doc), 422, SHORT, ['lines.2.qty:insufficientStock:1']);
    });
    const more = got(await edit(amira, doc, { lines: asked(4, 2) }));
    await untouched(doc, async () => {
      refused(await post(amira, more), 422, SHORT, [
        ...['lines.1.qty:insufficientStock:3', 'lines.2.qty:insufficientStock:1'],
      ]);
    });
    const less = await posted(got(await edit(amira, more, { lines: asked(3, 1) })));
    expect(await wentOut(less)).toHaveLength(2);
    expect([await onHand(store, paper), await onHand(store, toner)]).toEqual([0, 0]);
  });

  it('an item counted in another unit since, which no route allows of one that has moved', async () => {
    const { amira, pen, paper } = here;
    const receipt = await arrived([
      [paper, 2],
      [pen, 3],
    ]);
    const doc = await begun(receipt, [back(receipt, 0, 1), back(receipt, 1, 1)]);
    await plantItem(pen, { unitId: new Types.ObjectId() });
    await untouched(doc, async () => {
      refused(await post(amira, doc), 409, 'ADMINISTRATION_ITEM_UNIT_CHANGED', [
        'lines.1.itemId:unitChanged',
      ]);
    });
    await plantItem(pen, { unitId: new Types.ObjectId(pen.unitId) });
    expect((await posted(doc)).status).toBe('posted');
  });
});

describe('its number, and the names of its day (P5 plan §6.9, §7.7)', () => {
  it('takes its number and its date from Cairo’s calendar, at the turn of the year, and goes on above what a lost counter gave', async () => {
    const { paper } = here;
    const receipt = await arrived([[paper, 5]]);
    const midnight = cairoDayStart('2022-01-01').getTime();
    const took: unknown[] = [];
    for (const minutes of [-1, 1, 2, 3]) {
      if (minutes === 3) await AdministrationCounterModel.deleteOne({ key: 'supplierReturn:2022' });
      const doc = await begun(receipt, [back(receipt, 0, 1)]);
      const { number, businessDate } = await posted(doc, new Date(midnight + minutes * 60_000));
      took.push([number, businessDate]);
    }
    expect(took).toEqual([
      ['SRN-2021-000001', '2021-12-31'],
      ['SRN-2022-000001', '2022-01-01'],
      ['SRN-2022-000002', '2022-01-01'],
      ['SRN-2022-000003', '2022-01-01'],
    ]);
  });

  it('keeps who posted it and who kept the store that day, or that nobody did; an employee erased from the files is named on none', async () => {
    const { atA, company, paper, world } = here;
    const admin = as({ token: world.adminToken });
    const employeeId = await plantEmployee(
      ...(['SR-K-2', 'فريد كامل', atA.branchId, atA.departmentId, 'active'] as const),
    );
    const store = await storeOf({ responsibleEmployeeId: employeeId });
    const leaver = await signIn('returns-leaver', [RETURN, RETURNS], 'branch', atA);
    const account = await EmployeeModel.findOne({ userId: leaver.id }).lean().exec();
    await UserModel.updateOne({ _id: leaver.id }, { $set: { employeeId: account?._id } }).exec();
    const receipt = await arrived([[paper, 9, store]]);
    const by = async (who: { token: string }): Promise<Return> => {
      const doc = await begun(receipt, [back(receipt, 0, 1)]);
      got(await post(who, doc));
      return doc;
    };
    const named = async (doc: Return) => {
      const { postedByName, keeperName, keeperEmployeeId } = await rowOf(doc);
      return [
        postedByName,
        keeperName,
        keeperEmployeeId === null ? null : String(keeperEmployeeId),
      ];
    };
    const [theirs, other] = [await by(leaver), await by(company)];
    const [name, ofCompany] = [(await named(theirs))[0], (await named(other))[0]];
    expect([name, ofCompany].every((one) => typeof one === 'string' && one !== '')).toBe(true);
    // Another keeps it from here on, and then nobody: a posted return keeps its own.
    const { version } = answered<{ version: number }>(await admin.get(`/warehouses/${store.id}`));
    await change('/warehouses', { ...store, version }, { responsibleEmployeeId: null });
    expect(await named(await by(company))).toEqual([ofCompany, null, null]);
    expect(await named(theirs)).toEqual([name, 'فريد كامل', employeeId]);

    const hr = await signIn('returns-hr', ['employee.purge'], 'organization', atA);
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
    expect(await named(other)).toEqual([ofCompany, GONE, employeeId]);
  });
});

describe('a posting undone whole, or run again (P5 plan §7.7)', () => {
  it('leaves the draft, its receipt, its order, its store and its series as they were when a later step cannot be written', async () => {
    const { amira, paper } = here;
    const receipt = await arrived([[paper, 5]]);
    const doc = await begun(receipt, [back(receipt, 0, 2, entryError)]);
    for (const fails of [
      () => vi.spyOn(ledger, 'insertLegs').mockRejectedValueOnce(new Error('the disk is full')),
      () => vi.spyOn(returns, 'storeGaveBack').mockRejectedValueOnce(new Error('the disk is full')),
    ]) {
      const spy = fails();
      await untouched(doc, async () => {
        expect((await post(amira, doc)).status).toBe(500);
      });
      expect(spy).toHaveBeenCalledTimes(1);
      spy.mockRestore();
    }
    expect((await posted(doc)).gaveBack).toBe(true);
  });

  it('is run again whole when the database undoes an attempt: one number, one movement, one instant', async () => {
    const { amira, glue } = here;
    const store = await storeOf();
    const receipt = await arrived([[glue, 9, store]]);
    const doc = await begun(receipt, [back(receipt, 0, 2)]);
    const given = await numbersGiven();
    const move = returns.moveStatus.bind(returns);
    let met = 0;
    const spy = vi.spyOn(returns, 'moveStatus').mockImplementationOnce(async (...asked) => {
      // More of it comes in after this attempt began, so its own write of the balance conflicts.
      await adjusted(store, glue, 1);
      met = Date.now();
      return move(...asked);
    });
    const done = got(await post(amira, doc));
    expect(spy).toHaveBeenCalledTimes(2);
    expect(await numbersGiven()).toBe(given + 1);
    // The instant is of the attempt that stood.
    expect(Date.parse(done.postedAt ?? '')).toBeGreaterThanOrEqual(met);
    expect(await wentOut(doc)).toEqual([[glue.id, 'out', 2]]);
    expect(await onHand(store, glue)).toBe(9 + 1 - 2);
    expect((await receiptRowOf(receipt)).lines[0]?.returnedQty).toBe(2);
  });
});
