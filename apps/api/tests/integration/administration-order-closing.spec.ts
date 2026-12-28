// The acts that end a purchase order, and what closes a purchase request (P5.5; P5 plan §12.2; ADR-050)
// over the module's real routes, on real grants, against a real MongoDB replica set: every row of an
// issued order's machine with nothing received, with a draft goods receipt and with something received;
// the short-close, who may ask for it and in what order it is refused; the cancel of a part; the close of
// a request by each act that causes it; the register's filter by what has arrived; two acts at once; an
// order and requests stored before this slice; and an act undone whole.
//
// What a receipt and a return move of the order is `administration-order-receiving.spec.ts`, over the
// same world. The receipts here are begun, posted and cancelled by their own routes.
import { Types } from 'mongoose';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AdministrationEvents,
  AdministrationTemplates,
  type AdministrationGoodsReceiptDetailDto,
  type AdministrationPurchaseOrderDto,
  type AdministrationPurchaseRequestAwaitingSourcingDto,
  type AdministrationWarehouseDto,
} from '@ecms/contracts';
import type * as SocketServer from '../../src/infrastructure/realtime/socket-server';
import { administrationPurchaseRequestRepository } from '../../src/modules/administration/procurement/purchase-requests/purchase-request.repository';
import { setAdministrationHookForTests } from '../../src/modules/administration/shared/test-hooks';
import { NotificationModel } from '../../src/platform/notifications/notification.model';
import { stopAdministration } from './helpers/administration-fixtures';
import {
  BLOCKED,
  CLOSE,
  NOT_IN_STATUS,
  REASON,
  STALE,
  VIEW,
  answered,
  arrives,
  as,
  askedBy,
  bootOrderClosing,
  bought,
  cancel,
  close,
  closingHeldAfterEach,
  cut,
  cutNeed,
  draftSaid,
  drafted,
  endsOf,
  eventsSince,
  heardSoFar,
  leaves,
  need,
  ordered,
  plant,
  progress,
  read,
  readNeed,
  receiptsUnread,
  refused,
  roomsDue,
  roomsOf,
  sent,
  signIn,
  stored,
  storedNeed,
  toldBy,
  trail,
  versionOf,
  type ClosingWorld,
  type Named,
  type Need,
  type Order,
  type Person,
} from './helpers/order-closing-world';

// The realtime publisher's one way out is watched; everything still reaches the real emitter.
vi.mock('../../src/infrastructure/realtime/socket-server', async (importOriginal) => {
  const actual = await importOriginal<typeof SocketServer>();
  return { ...actual, emitToRoom: vi.fn(actual.emitToRoom) };
});

let here: ClosingWorld;
beforeAll(async () => {
  here = await bootOrderClosing('order-closing');
}, 240_000);
afterEach(closingHeldAfterEach);
afterAll(stopAdministration);

/**
 * An order of 10 reams for two requests, the older's 6 before the newer's 4, into A's store, and of the
 * older's 2 toners into B's.
 */
const shared = async (
  status?: Parameters<typeof ordered>[1],
): Promise<{ order: Order; older: Need; newer: Need }> => {
  const { paper, toner, storeB } = here;
  const older = await need([
    [paper, 6],
    [toner, 2],
  ]);
  const newer = await need([[paper, 4]]);
  const order = await ordered(
    [
      {
        for: [
          [older, 6],
          [newer, 4],
        ],
      },
      { for: [[older, 2, 1]], store: storeB },
    ],
    status,
  );
  return { order, older, newer };
};
/** One line of paper, bought for a request of its own. */
const alone = async (
  qty: number,
  status?: Parameters<typeof ordered>[1],
): Promise<{ order: Order; pr: Need }> => {
  const pr = await need([[here.paper, qty]]);
  return { order: await ordered([{ for: [[pr, qty]] }], status), pr };
};
/** A receipt that a store's keeper begins and leaves in draft: what a refusal says of it, and its cancel. */
const draftAt = async (
  order: { id: string },
  store: AdministrationWarehouseDto,
  keeper: Named,
): Promise<{ said: string; dropped: () => Promise<void> }> => {
  const { id, version, createdAt } = answered<AdministrationGoodsReceiptDetailDto>(
    await as(keeper).post('/goods-receipts', {
      ...{ purchaseOrderId: order.id, warehouseId: store.id, lines: [] },
    }),
    201,
  );
  return {
    said: `receipts:draft:${draftSaid(store, keeper, new Date(createdAt))}`,
    dropped: async () => {
      answered(await as(keeper).post(`/goods-receipts/${id}/cancel`, { version }));
    },
  };
};

describe('what ends an order, by what stands on it (P5 plan §4.4, §7.10)', () => {
  it.each(['pendingApproval', 'approved'] as const)(
    'one that is %s has only its cancel, which asks for no receipt',
    async (status) => {
      const { order } = await shared(status);
      expect(endsOf(await read(order))).toEqual(
        status === 'approved' ? ['cancel:on', 'cancelRemainder:on'] : ['cancel:on'],
      );
      refused(await close(order), 422, NOT_IN_STATUS, [`status:${status}`]);
      expect(
        await askedBy(order, async () => {
          expect(answered(await cancel(order)).status).toBe('cancelled');
        }),
      ).toEqual([]);
      refused(await close(await read(order)), 422, NOT_IN_STATUS, ['status:cancelled']);
    },
  );

  it('nor has a draft, or an order that was rejected, a close', async () => {
    const pr = await need([[here.paper, 5]]);
    const draft = await drafted([{ for: [[pr, 5]] }]);
    refused(await close(draft), 422, NOT_IN_STATUS, ['status:draft']);
    const waiting = await sent(draft, 'pendingApproval');
    const rejected = answered(
      await as(here.affairs).post(`/purchase-orders/${waiting.id}/decide`, {
        version: waiting.version,
        decision: 'rejected',
        comment: 'السعر مرتفع',
      }),
    );
    expect(endsOf(await read(rejected))).toEqual([]);
    refused(await close(rejected), 422, NOT_IN_STATUS, ['status:rejected']);
  });

  it('issued, with no receipt on it, it is cancelled and never closed; the receipts are asked in the transaction', async () => {
    const { order, older, newer } = await shared();
    expect(await read(order)).toMatchObject({
      receiptStatus: 'notReceived',
      closedAt: null,
      closedByUserId: null,
      closedByName: null,
      closeReason: null,
      closedRequests: [],
    });
    expect(endsOf(await read(order))).toEqual(['cancel:on', 'cancelRemainder:on']);
    await leaves({ orders: [order], needs: [older, newer] }, async () => {
      refused(await close(order), 422, BLOCKED, ['receipts:none']);
    });
    expect(
      // The write's question, then the record's, which its answer no longer asks of one that ended.
      await askedBy(order, async () => {
        expect(answered(await cancel(order))).toMatchObject({
          status: 'cancelled',
          cancelReason: REASON,
          closedAt: null,
        });
      }),
    ).toEqual([true]);
    expect(await progress(order)).toEqual(['cancelled', 'notReceived', [0, 0], [0, 0]]);
    expect(await bought(older)).toEqual(['approved', 'notOrdered', [0, 0], [0, 0]]);
    expect(await bought(newer)).toEqual(['approved', 'notOrdered', [0, 0]]);
  });

  it('a draft receipt stops both ends and names its store, its writer and its day; a part is still cancelled', async () => {
    const { order } = await shared();
    const begun = [
      await draftAt(order, here.storeA, here.mona),
      await draftAt(order, here.storeB, here.hala),
    ];
    const drafts = begun.map(({ said }) => said);
    expect(endsOf(await read(order))).toEqual(['cancel:draftReceipt', 'cancelRemainder:on']);
    refused(await cancel(order), 422, BLOCKED, drafts);
    refused(await close(order), 422, BLOCKED, ['receipts:none', ...drafts]);
    // All of it is what the cancel does, whatever stands on the order.
    refused(
      await cut(order, [
        [0, 10],
        [1, 2],
      ]),
      422,
      BLOCKED,
      ['lines:nothingLeft:cancel'],
    );
    const less = answered(await cut(order, [[0, 3]]));
    expect(await progress(order)).toEqual(['issued', 'notReceived', [0, 3], [0, 0]]);
    for (const { dropped } of begun) await dropped();
    expect(answered(await cancel(less)).status).toBe('cancelled');
  });

  it('once a receipt was posted it is closed and never cancelled, and a draft beside it stops the close', async () => {
    const { order } = await shared();
    const { number } = await arrives(order, [[0, 7]]);
    const posted = `receipts:posted:${number}`;
    let now = await read(order);
    expect(now).toMatchObject({ status: 'issued', receiptStatus: 'partiallyReceived' });
    expect(endsOf(now)).toEqual(['close:on', 'cancelRemainder:on']);
    refused(await cancel(now), 422, BLOCKED, [posted]);

    const draft = await draftAt(order, here.storeB, here.hala);
    expect(endsOf(await read(order))).toEqual(['close:draftReceipt', 'cancelRemainder:on']);
    refused(await cancel(now), 422, BLOCKED, [posted, draft.said]);
    refused(await close(now), 422, BLOCKED, [draft.said]);
    now = answered(await cut(now, [[0, 1]]));
    await draft.dropped();
    expect(answered(await close(now)).status).toBe('closed');
    expect(await progress(order)).toEqual(['closed', 'fullyReceived', [7, 3], [0, 2]]);

    now = await read(order);
    expect(endsOf(now)).toEqual([]);
    refused(await cancel(now), 422, NOT_IN_STATUS, ['status:closed']);
    refused(await close(now), 422, NOT_IN_STATUS, ['status:closed']);
    refused(await cut(now, [[0, 1]]), 422, NOT_IN_STATUS, ['status:closed']);
  });

  it('a receipt that accepted nothing is a receipt: the order is closed, whole, with nothing on its lines', async () => {
    const { order, pr } = await alone(5);
    const { number } = await arrives(order, [[0, 0]]);
    const now = await read(order);
    expect(now).toMatchObject({ receiptStatus: 'notReceived', version: order.version + 1 });
    expect(endsOf(now)).toEqual(['close:on', 'cancelRemainder:on']);
    refused(await cancel(now), 422, BLOCKED, [`receipts:posted:${number}`]);
    expect(answered(await close(now))).toMatchObject({
      status: 'closed',
      receiptStatus: 'fullyReceived',
    });
    expect(await progress(order)).toEqual(['closed', 'fullyReceived', [0, 5]]);
    // Nothing of it was bought, so it is still to be.
    expect(await bought(pr)).toEqual(['approved', 'notOrdered', [0, 0]]);
  });
});

describe('the short-close (OD-28 A; P5 plan §7.10, §7.11)', () => {
  it('cuts what is still to come of every line, the newest request first, and keeps what was agreed', async () => {
    const { order, older, newer } = await shared();
    let now = answered(await cut(order, [[0, 1]]));
    const agreed = await read(order);
    await arrives(order, [[0, 7]]);
    await arrives(order, [[1, 1]], { store: here.storeB });
    now = await read(order);
    const before = await stored(order);
    const [versions, from] = [[await versionOf(older), await versionOf(newer)], heardSoFar()];

    let closed: Order | undefined;
    const rooms = await toldBy(async () => {
      closed = answered(await close(now));
    });
    const after = await stored(order);
    expect(closed).toMatchObject({
      status: 'closed',
      receiptStatus: 'fullyReceived',
      version: now.version + 1,
      closedAt: after.closedAt?.toISOString(),
      closedByUserId: here.manager.id,
      closedByName: { ar: 'م م', en: 'T T' },
      closeReason: REASON,
      closedRequests: [],
      netTotal: agreed.netTotal,
      finalTotal: agreed.finalTotal,
      // A ream and a toner at 50, and the ream cut before.
      cancelledTotal: 200,
      // The act before it, as it was.
      remainderCancelledAt: before.remainderCancelledAt?.toISOString(),
      remainderCancelReason: REASON,
      cancelledAt: null,
      cancelReason: null,
    });
    expect(await progress(order)).toEqual(['closed', 'fullyReceived', [7, 3], [1, 1]]);
    // Two reams more off the newer, which had lost one; and the toner off the only request it was for.
    expect(await bought(newer)).toEqual(['approved', 'partiallyOrdered', [1, 0]]);
    expect(await bought(older)).toEqual(['approved', 'partiallyOrdered', [6, 0], [1, 0]]);
    expect([await versionOf(older), await versionOf(newer)]).toEqual(versions.map((v) => v + 1));

    expect((await trail('purchaseOrder', order)).at(-1)).toEqual({
      action: 'cancel',
      by: here.manager.id,
      changes: [
        { field: 'scope', old: null, new: 'remainder' },
        { field: 'shortClosed', old: null, new: true },
        { field: 'status', old: 'issued', new: 'closed' },
        {
          field: 'lines',
          old: null,
          new: [
            { itemCode: here.paper.code, deliveryWarehouse: here.storeA.code, qty: 2 },
            { itemCode: here.toner.code, deliveryWarehouse: here.storeB.code, qty: 1 },
          ],
        },
        { field: 'reason', old: null, new: REASON },
        {
          field: 'givenBack',
          old: null,
          new: [
            {
              purchaseRequest: newer.number,
              prLineId: newer.lines[0]?.lineId,
              itemCode: here.paper.code,
              qty: 2,
            },
            {
              purchaseRequest: older.number,
              prLineId: older.lines[1]?.lineId,
              itemCode: here.toner.code,
              qty: 1,
            },
          ],
        },
      ],
    });
    expect(eventsSince(from, order, older, newer)).toEqual([
      {
        name: AdministrationEvents.PurchaseOrderClosed,
        payload: {
          purchaseOrderId: order.id,
          number: order.number,
          branchId: here.atA.branchId,
          lineCount: 2,
          supplierId: order.supplier.supplierId,
          deliveryBranchIds: [here.atA.branchId, here.atB.branchId],
          receiptStatus: 'fullyReceived',
          shortClosed: true,
        },
      },
    ]);
    expect(rooms).toEqual(
      [
        roomsOf('purchaseOrder', order, here.atA.branchId),
        // Both branches' keepers: what was to come to their stores will not.
        roomsDue(here.atA.branchId, here.atB.branchId),
        roomsOf('purchaseRequest', older, here.atA.branchId),
        roomsOf('purchaseRequest', newer, here.atA.branchId),
      ].flat(),
    );
  });

  it('tells of the branches the goods were to go to, and not of one whose lines were cancelled before it', async () => {
    for (const [cutBefore, branches] of [
      // Nothing came to B, and it is the close itself that says nothing will.
      [false, [here.atA.branchId, here.atB.branchId]],
      [true, [here.atA.branchId]],
    ] as const) {
      const { order } = await shared();
      if (cutBefore) answered(await cut(order, [[1, 2]]));
      await arrives(order, [[0, 7]]);
      const from = heardSoFar();
      answered(await close(await read(order)));
      expect(eventsSince(from, order)).toMatchObject([
        { payload: { deliveryBranchIds: branches } },
      ]);
    }
  });

  it('closes a request it leaves with nothing to buy, and tells of it after the order', async () => {
    const { order, older, newer } = await shared();
    await arrives(order, [[0, 7]]);
    await arrives(order, [[1, 2]], { store: here.storeB });
    const from = heardSoFar();
    let closed: Order | undefined;
    const rooms = await toldBy(async () => {
      closed = answered(await close(await read(order)));
    });
    // The older had all it asked for; of the newer's 4, one came and three are to be bought again.
    expect(await bought(older)).toEqual(['closed', 'fullyOrdered', [6, 0], [2, 0]]);
    expect(await bought(newer)).toEqual(['approved', 'partiallyOrdered', [1, 0]]);
    expect(closed?.closedRequests).toEqual([]);
    const { closedAt } = await stored(order);
    expect(await readNeed(older)).toMatchObject({
      status: 'closed',
      closedAt: closedAt?.toISOString(),
      orders: [{ id: order.id, status: 'closed', receiptStatus: 'fullyReceived' }],
    });
    expect(await readNeed(newer)).toMatchObject({ status: 'approved', closedAt: null });
    expect((await trail('purchaseRequest', older)).at(-1)).toEqual({
      action: 'complete',
      by: here.manager.id,
      changes: [
        { field: 'status', old: 'approved', new: 'closed' },
        { field: 'purchaseOrder', old: null, new: { id: order.id, number: order.number } },
      ],
    });
    expect((await trail('purchaseRequest', newer)).map(({ action }) => action)).toEqual(['create']);
    expect(eventsSince(from, order, older, newer)).toMatchObject([
      { name: AdministrationEvents.PurchaseOrderClosed },
      {
        name: AdministrationEvents.PurchaseRequestClosed,
        payload: {
          purchaseRequestId: older.id,
          number: older.number,
          branchId: here.atA.branchId,
          lineCount: 2,
          departmentId: here.atA.departmentId,
          requesterUserId: here.focalA.id,
          status: 'closed',
          orderStatus: 'fullyOrdered',
        },
      },
    ]);
    // Each is told of, the one that nothing went back to as well.
    expect(rooms).toEqual(
      [
        roomsOf('purchaseOrder', order, here.atA.branchId),
        // B's too, to whose store nothing more was to come.
        roomsDue(here.atA.branchId, here.atB.branchId),
        roomsOf('purchaseRequest', older, here.atA.branchId),
        roomsOf('purchaseRequest', newer, here.atA.branchId),
      ].flat(),
    );
  });

  it('leaves open a request that another order still holds, for that one to close', async () => {
    const pr = await need([[here.paper, 8]]);
    const first = await ordered([{ for: [[pr, 5]] }]);
    const second = await ordered([{ for: [[pr, 3]] }]);
    await arrives(first, [[0, 4]]);
    answered(await close(await read(first)));
    expect(await bought(pr)).toEqual(['approved', 'partiallyOrdered', [7, 0]]);
    // The one it gave back is cancelled on the request, which the other order keeps open.
    answered(await cutNeed(await readNeed(pr)));
    expect(await bought(pr)).toEqual(['approved', 'fullyOrdered', [7, 1]]);
    await arrives(second, [[0, 3]]);
    expect(await bought(pr)).toEqual(['closed', 'fullyOrdered', [7, 1]]);
  });

  it('an order that has given back all it had for a request neither holds it open nor names it as closed, and still tells of it', async () => {
    const { order, older, newer } = await shared();
    // The newer's whole share, which another order then buys.
    const now = answered(await cut(order, [[0, 4]]));
    const other = await ordered([{ for: [[newer, 4]] }]);
    await arrives(other, [[0, 4]]);
    expect(await bought(newer)).toEqual(['closed', 'fullyOrdered', [4, 0]]);
    // What it still gives back is the older's alone, and that is bought again.
    expect((await read(now)).closedRequests).toEqual([]);
    await arrives(order, [[0, 2]]);
    const version = await versionOf(newer);
    const rooms = await toldBy(async () => {
      answered(await close(await read(order)));
    });
    expect(await versionOf(newer)).toBe(version);
    expect(await bought(older)).toEqual(['approved', 'partiallyOrdered', [2, 0], [0, 0]]);
    // Its record names the order, whose status has changed on it.
    expect(rooms).toEqual(
      [
        roomsOf('purchaseOrder', order, here.atA.branchId),
        roomsDue(here.atA.branchId, here.atB.branchId),
        roomsOf('purchaseRequest', older, here.atA.branchId),
        roomsOf('purchaseRequest', newer, here.atA.branchId),
      ].flat(),
    );
  });
});

describe('who may close it, and what refuses first (P4 plan §4.2, §9.3)', () => {
  it('whoever holds the close, where it reaches the order, whether or not they may open it', async () => {
    const { order } = await alone(5);
    await arrives(order, [[0, 2]]);
    const now = await read(order);
    const closerOfB = await signIn('closer-b', [VIEW, CLOSE], 'branch', here.atB);
    const closerOfUnit = await signIn('closer-unit', [VIEW, CLOSE], 'department', here.atA);
    const blind = await signIn('closer-blind', [CLOSE], 'organization', here.atA);
    await leaves({ orders: [order] }, async () => {
      for (const who of [here.officer, here.affairs, here.auditor, here.keeper]) {
        refused(await close(now, who), 403, 'FORBIDDEN');
      }
      refused(await close(now, closerOfB), 404, 'NOT_FOUND');
      refused(await close(now, here.manager, here.atB.branchId), 404, 'NOT_FOUND');
      refused(await close(now, closerOfUnit), 403, 'FORBIDDEN');
    });
    expect(endsOf(await read(order, here.officer))).toEqual([]);
    // The receipts are read for whoever may end the order alone.
    expect(await askedBy(order, () => read(order, here.officer))).toEqual([]);
    expect(endsOf(await read(order, closerOfUnit))).toEqual([
      'close:outOfReach',
      'cancelRemainder:outOfReach',
    ]);
    // Out of reach is said before the draft that would stop them anyway.
    const draft = await draftAt(order, here.storeA, here.mona);
    expect(endsOf(await read(order, closerOfUnit))[0]).toBe('close:outOfReach');
    await draft.dropped();

    const res = await close(now, blind);
    expect([res.status, res.text]).toEqual([204, '']);
    expect((await stored(order)).closedByUserId?.toHexString()).toBe(blind.id);
  });

  it('the body, the order, its branch, its status, its version, then its receipts', async () => {
    const { order } = await alone(5);
    const post = (id: string, body: Record<string, unknown>, who: Person = here.manager) =>
      as(who).post(`/purchase-orders/${id}/close`, body);
    const nowhere = String(new Types.ObjectId());
    const { version } = order;
    for (const [body, field] of [
      [{ version }, 'reason'],
      [{ version, reason: '  ' }, 'reason'],
      [{ reason: REASON }, 'version'],
    ] as const) {
      const res = await post(nowhere, body);
      refused(res, 400, 'VALIDATION_FAILED');
      expect(JSON.stringify(res.body)).toContain(`"field":"body.${field}"`);
    }
    refused(await post(order.id, { version, reason: REASON, lines: [] }), 400, 'VALIDATION_FAILED');
    refused(await post(nowhere, { version, reason: REASON }), 404, 'NOT_FOUND');
    // Neither a stale version nor a receipt is looked at before the status, nor a receipt before the version.
    const { order: waiting } = await alone(5, 'approved');
    refused(await post(waiting.id, { version: 99, reason: REASON }), 422, NOT_IN_STATUS);
    const unitCloser = await signIn('closer-unit-2', [VIEW, CLOSE], 'department', here.atA);
    refused(await post(waiting.id, { version: 99, reason: REASON }, unitCloser), 403, 'FORBIDDEN');
    expect(
      await askedBy(order, async () => {
        refused(await post(order.id, { version: 99, reason: REASON }), 409, STALE);
      }),
    ).toEqual([]);
    expect(
      await askedBy(order, async () => {
        refused(await post(order.id, { version, reason: REASON }), 422, BLOCKED, ['receipts:none']);
      }),
    ).toEqual([true]);
  });
});

describe('the cancel of a part, once goods have arrived (OD-26 A; P5 plan §4.4)', () => {
  it('takes no more than is to come, and never all of it, which it leaves to the close', async () => {
    const { order } = await shared();
    await arrives(order, [[0, 6]]);
    await arrives(order, [[1, 1]], { store: here.storeB });
    let now = await read(order);
    refused(
      await cut(now, [
        [0, 5],
        [1, 2],
      ]),
      422,
      BLOCKED,
      ['lines.0.qty:qtyTooLarge:4', 'lines.1.qty:qtyTooLarge:1'],
    );
    // The receipts are asked only where the answer names an act, and outside any transaction.
    expect(
      await askedBy(order, async () => {
        refused(
          await cut(now, [
            [0, 4],
            [1, 1],
          ]),
          422,
          BLOCKED,
          ['lines:nothingLeft:close'],
        );
      }),
    ).toEqual([false]);
    // Of one that leaves something, they are asked for its answer's acts and nothing else.
    expect(
      await askedBy(order, async () => {
        now = answered(await cut(now, [[0, 4]]));
      }),
    ).toEqual([false]);
    expect(await progress(order)).toEqual(['issued', 'partiallyReceived', [6, 4], [1, 0]]);
    // One unit is all that is to come: there is no part of it to cancel.
    expect(endsOf(await read(order))).toEqual(['close:on', 'cancelRemainder:nothingLeft']);
    refused(await cut(now, [[1, 1]]), 422, BLOCKED, ['lines:nothingLeft:close']);
  });

  it('of an order approved and not sent asks for no receipt, and names the cancel', async () => {
    const { order } = await alone(3, 'approved');
    expect(
      await askedBy(order, async () => {
        refused(await cut(order, [[0, 3]]), 422, BLOCKED, ['lines:nothingLeft:cancel']);
      }),
    ).toEqual([]);
  });
});

describe('the close of a request by its own cancel of what is left (P5 plan §7.11)', () => {
  const notices = (pr: Need): Promise<number> =>
    NotificationModel.countDocuments({
      templateKey: AdministrationTemplates.PurchaseRequestRemainderCancelled,
      'entityRef.entityId': pr.id,
      recipientUserId: new Types.ObjectId(here.focalA.id),
    }).exec();
  const awaiting = async (): Promise<string[]> =>
    answered<AdministrationPurchaseRequestAwaitingSourcingDto[]>(
      await as(here.officer).get('/purchase-requests/awaiting-sourcing?pageSize=100'),
    ).map(({ id }) => id);

  it('leaves it approved while an order still holds some of it', async () => {
    const pr = await need([[here.paper, 8]]);
    const order = await ordered([{ for: [[pr, 5]] }]);
    await arrives(order, [[0, 2]]);
    const from = heardSoFar();
    let now = await readNeed(pr);
    expect(
      await askedBy(pr, async () => {
        now = answered(await cutNeed(now, [[0, 1]]));
      }),
    ).toEqual([]);
    expect(await awaiting()).toContain(pr.id);
    // Only the cancel that leaves nothing to buy asks the orders, in the transaction that writes.
    expect(
      await askedBy(pr, async () => {
        now = answered(await cutNeed(now));
      }),
    ).toEqual([true]);
    expect(now).toMatchObject({ status: 'approved', orderStatus: 'fullyOrdered', closedAt: null });
    expect(await bought(pr)).toEqual(['approved', 'fullyOrdered', [5, 3]]);
    expect(eventsSince(from, pr)).toEqual([]);
    expect(await notices(pr)).toBe(2);
    // The last of the order is then what closes it.
    await arrives(order, [[0, 3]]);
    expect(await bought(pr)).toEqual(['closed', 'fullyOrdered', [5, 3]]);
  });

  it('closes it once no order does: in its own row, told once, and out of the queue', async () => {
    const pr = await need([[here.paper, 8]]);
    const order = await ordered([{ for: [[pr, 5]] }]);
    await arrives(order, [[0, 5]]);
    expect(await bought(pr)).toEqual(['approved', 'partiallyOrdered', [5, 0]]);
    expect(await awaiting()).toContain(pr.id);
    const from = heardSoFar();
    const closed = answered<Need>(await cutNeed(await readNeed(pr)));
    const { closedAt } = await storedNeed(pr);
    expect(closed).toMatchObject({
      status: 'closed',
      orderStatus: 'fullyOrdered',
      closedAt: closedAt?.toISOString(),
      remainderCancelledAt: closedAt?.toISOString(),
    });
    expect(await bought(pr)).toEqual(['closed', 'fullyOrdered', [5, 3]]);
    expect(await awaiting()).not.toContain(pr.id);
    expect((await trail('purchaseRequest', pr)).at(-1)).toMatchObject({
      action: 'cancel',
      by: here.manager.id,
      changes: [
        { field: 'scope', new: 'remainder' },
        { field: 'lines', new: [{ itemCode: here.paper.code, qty: 3 }] },
        { field: 'status', old: 'approved', new: 'closed' },
        { field: 'orderStatus', old: 'partiallyOrdered', new: 'fullyOrdered' },
        { field: 'reason' },
      ],
    });
    expect(eventsSince(from, pr)).toMatchObject([
      {
        name: AdministrationEvents.PurchaseRequestClosed,
        payload: { purchaseRequestId: pr.id, status: 'closed', orderStatus: 'fullyOrdered' },
      },
    ]);
    expect(await notices(pr)).toBe(1);
    refused(await cutNeed(closed), 422, NOT_IN_STATUS, ['status:closed']);
  });

  it('is asked again when the last claim on it ended just before', async () => {
    const pr = await need([[here.paper, 8]]);
    const order = await ordered([{ for: [[pr, 5]] }]);
    const seen = await readNeed(pr);
    setAdministrationHookForTests('purchaseRequest.cancelRemainder.beforeWrite', async () => {
      await arrives(order, [[0, 5]]);
    });
    // The receipt wrote the request, though it gave nothing back to it.
    refused(await cutNeed(seen), 409, STALE);
    expect(await bought(pr)).toEqual(['approved', 'partiallyOrdered', [5, 0]]);
    answered(await cutNeed(await readNeed(pr)));
    expect(await bought(pr)).toEqual(['closed', 'fullyOrdered', [5, 3]]);
  });
});

describe('the register, by what has arrived (P5 plan §4.1)', () => {
  let ofThese: string;
  let orders: Order[];
  beforeEach(async () => {
    const pr = await need([[here.paper, 9]]);
    const three = [];
    for (let i = 0; i < 3; i += 1) three.push(await ordered([{ for: [[pr, 3]] }]));
    orders = three;
    const [, some, all] = orders;
    if (some === undefined || all === undefined) throw new Error('there are three');
    await arrives(some, [[0, 1]]);
    await arrives(all, [[0, 3]]);
    ofThese = `purchaseRequestId=${pr.id}`;
  });

  it('answers one receipt status or several, on the screen and in the file, and refuses another word', async () => {
    const [none, some, all] = orders.map(({ number }) => number);
    const listed = async (query: string): Promise<(string | null)[]> =>
      answered<AdministrationPurchaseOrderDto[]>(
        await as(here.officer).get(`/purchase-orders?${ofThese}${query}`),
      ).map(({ number }) => number);
    const filed = async (query: string): Promise<string[]> => {
      const res = await as(here.auditor).get(`/purchase-orders/export?${ofThese}${query}`);
      expect(res.status, res.text).toBe(200);
      return orders.flatMap(({ number }) => (res.text.includes(number) ? [number] : []));
    };
    for (const [statuses, found] of [
      ['', [all, some, none]],
      ['notReceived', [none]],
      ['partiallyReceived', [some]],
      ['fullyReceived', [all]],
      ['fullyReceived,notReceived', [all, none]],
    ] as const) {
      const query = statuses === '' ? '' : `&receiptStatus=${statuses}`;
      expect(await listed(query), statuses).toEqual(found);
      expect(await filed(query), statuses).toEqual([...found].reverse());
    }
    expect(await listed('&status=closed&receiptStatus=partiallyReceived')).toEqual([]);
    for (const path of ['', '/export']) {
      refused(
        await as(here.auditor).get(`/purchase-orders${path}?receiptStatus=received`),
        400,
        'VALIDATION_FAILED',
      );
    }
    // The trail says which file was taken.
    await vi.waitFor(async () => {
      expect(JSON.stringify(await trail('purchaseOrder', { id: 'export' }))).toContain(
        String.raw`\"receiptStatus\":[\"partiallyReceived\"]`,
      );
    });
  });
});

describe('what was stored before these acts were', () => {
  it('an order without their fields says none of them, receives, and is closed or cancelled as any', async () => {
    const before = async (order: Order): Promise<Order> => {
      const fields = { closedAt: '', closedByUserId: '', closeReason: '' };
      await plant('order', order, { $unset: fields });
      const now = await read(order);
      expect(now).toMatchObject({
        closedAt: null,
        closedByUserId: null,
        closedByName: null,
        closeReason: null,
        closedRequests: [],
      });
      return now;
    };
    const [{ order: one, pr }, { order: other }, { order: third }] = [
      await alone(5),
      await alone(5),
      await alone(5),
    ];
    await plant('need', pr, { $unset: { closedAt: '' } });
    expect((await readNeed(pr)).closedAt).toBeNull();
    await before(one);
    await arrives(one, [[0, 5]]);
    expect(await progress(one)).toEqual(['closed', 'fullyReceived', [5, 0]]);
    expect(await bought(pr)).toEqual(['closed', 'fullyOrdered', [5, 0]]);

    await before(other);
    await arrives(other, [[0, 2]]);
    expect(answered(await close(await read(other)))).toMatchObject({ closeReason: REASON });
    expect(answered(await cancel(await before(third))).status).toBe('cancelled');
  });
});

describe('two acts at once, and one that fails', () => {
  it('of two closes one ends the order, and the other finds it ended', async () => {
    const { order, pr } = await alone(6);
    await arrives(order, [[0, 2]]);
    const now = await read(order);
    const answers = await Promise.all([close(now), close(now)]);
    const [won, lost] = answers.sort((a, b) => a.status - b.status);
    if (won === undefined || lost === undefined) throw new Error('both answer');
    expect(answered(won).status).toBe('closed');
    // A stale version is what it hears when the other had not yet landed as it read.
    if (lost.status === 409) refused(lost, 409, STALE);
    else refused(lost, 422, NOT_IN_STATUS, ['status:closed']);
    expect(await progress(order)).toEqual(['closed', 'fullyReceived', [2, 4]]);
    expect(await bought(pr)).toEqual(['approved', 'partiallyOrdered', [2, 0]]);
    expect(
      (await trail('purchaseOrder', order)).filter(({ action }) => action === 'cancel'),
    ).toHaveLength(1);
  });

  it.each([
    ['a part cancelled', 'cancelRemainder', 409, STALE, []],
    ['a close', 'close', 422, NOT_IN_STATUS, ['status:closed']],
  ] as const)(
    'a close is refused by %s that landed first',
    async (_, first, status, code, said) => {
      const { order } = await alone(6);
      await arrives(order, [[0, 2]]);
      const now = await read(order);
      setAdministrationHookForTests('purchaseOrder.close.beforeWrite', async () => {
        setAdministrationHookForTests('purchaseOrder.close.beforeWrite', null);
        answered(await (first === 'close' ? close(now) : cut(now, [[0, 1]])));
      });
      refused(await close(now), status, code, [...said]);
    },
  );

  it('a part is not cancelled of an order that a close ended first', async () => {
    const { order } = await alone(6);
    await arrives(order, [[0, 2]]);
    const now = await read(order);
    setAdministrationHookForTests('purchaseOrder.cancelRemainder.beforeWrite', async () => {
      answered(await close(now));
    });
    refused(await cut(now, [[0, 1]]), 422, NOT_IN_STATUS, ['status:closed']);
    expect(await progress(order)).toEqual(['closed', 'fullyReceived', [2, 4]]);
  });

  it('a close whose requests cannot be written leaves the order, them and the trail as they were', async () => {
    const { order, older, newer } = await shared();
    await arrives(order, [[0, 7]]);
    const now = await read(order);
    // The second request's: the order and the first are written by then.
    const write = administrationPurchaseRequestRepository.storeOrderStatus.bind(
      administrationPurchaseRequestRepository,
    );
    vi.spyOn(administrationPurchaseRequestRepository, 'storeOrderStatus')
      .mockImplementationOnce(write)
      .mockRejectedValueOnce(new Error('the disk is full'));
    await leaves({ orders: [order], needs: [older, newer] }, async () => {
      expect(await toldBy(async () => refused(await close(now), 500, 'INTERNAL'))).toEqual([]);
    });
    expect(answered(await close(now)).status).toBe('closed');
  });

  it('receipts that cannot be read stop an act, and are never taken for none', async () => {
    const { order, pr } = await alone(6);
    receiptsUnread(new Error('the receipts are gone'));
    await leaves({ orders: [order], needs: [pr] }, async () => {
      refused(await cancel(order), 500, 'INTERNAL');
      refused(await close(order), 500, 'INTERNAL');
      refused(await cut(order, [[0, 6]]), 500, 'INTERNAL');
    });
  });
});
