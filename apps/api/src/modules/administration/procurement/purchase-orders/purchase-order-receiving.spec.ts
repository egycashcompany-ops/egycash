// What goods receipts move of an order (P5 plan §7.8, §7.9, §12.1): what a posted receipt asks of the
// database, field by field, and why it is refused when that misses; when it closes the order, and that
// the requests are settled only then; and what goods that go back do to an order that still receives,
// to one that a receipt closed and to one that ended short. And the order as a receipt's draft reads it,
// whole and under nobody's scope. The filters run against a real database,
// in real transactions, in `tests/integration/administration-order-closing.spec.ts`.
import {
  ADMINISTRATION_PURCHASE_ORDER_STATUSES,
  type AdministrationPurchaseOrderStatus,
} from '@ecms/contracts';
import { Types, type ClientSession } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InternalError } from '../../../../shared/errors';

const mocks = vi.hoisted(() => ({
  moveReceived: vi.fn(),
  storeReceipt: vi.fn(),
  inTransaction: vi.fn(),
  forReceiving: vi.fn(),
  settle: vi.fn(),
  giveBack: vi.fn(),
  openClaimsOf: vi.fn(),
}));
vi.mock('./purchase-order.repository', () => ({
  administrationPurchaseOrderRepository: {
    moveReceived: mocks.moveReceived,
    storeReceipt: mocks.storeReceipt,
    inTransaction: mocks.inTransaction,
    forReceiving: mocks.forReceiving,
  },
}));
vi.mock('../purchase-requests/index', () => ({
  settlePurchaseRequests: mocks.settle,
  giveBackPurchaseRequestLines: mocks.giveBack,
}));
vi.mock('./purchase-order-citations', () => ({ openClaimsOf: mocks.openClaimsOf }));

const { giveBackReceivedLines, purchaseOrderForReceipt, receivePurchaseOrderLines } =
  await import('./purchase-order-receiving');
const { returnOutcomeOf } = await import('./purchase-order-rules');

const ORDER = '64a0000000000000000000c1';
const [PENS, PAPER] = ['64a0000000000000000000a1', '64a0000000000000000000a2'];
const [STORE, ELSEWHERE] = ['64a0000000000000000000d1', '64a0000000000000000000d2'];
const [EARLY, LATE] = ['64a0000000000000000000f1', '64a0000000000000000000f2'];
const [EARLY_LINE, LATE_LINE] = ['64a0000000000000000000e1', '64a0000000000000000000e2'];
const by = { userId: '64a0000000000000000000b1', at: new Date('2026-12-26T10:00:00.000Z') };
const session = { id: 'the receipt’s own' } as unknown as ClientSession;
const id = (hex: string) => new Types.ObjectId(hex);

/** A line of 5 for two requests, the newer need last, unless it is said otherwise. */
const line = (over: Record<string, unknown> = {}) => ({
  _id: id(PENS),
  qty: 5,
  cancelledQty: 0,
  receivedQty: 0,
  deliveryWarehouseId: id(STORE),
  sources: [
    { purchaseRequestId: id(EARLY), prLineId: id(EARLY_LINE), qty: 3 },
    { purchaseRequestId: id(LATE), prLineId: id(LATE_LINE), qty: 2 },
  ],
  ...over,
});
const order = (status: AdministrationPurchaseOrderStatus, ...lines: ReturnType<typeof line>[]) => ({
  _id: id(ORDER),
  number: 'PO-2026-000001',
  status,
  receiptStatus: 'notReceived',
  closeReason: null as string | null,
  lines,
});
const text = (value: unknown): unknown => JSON.parse(JSON.stringify(value));
/** The order each write of the order and of its requests was made in. */
const inOrder = (...calls: ReturnType<typeof vi.fn>[]): boolean => {
  const at = calls.map((call) => call.mock.invocationCallOrder[0] ?? 0);
  return at.every((place, i) => place > (at[i - 1] ?? 0));
};

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.settle.mockResolvedValue({ written: [], closed: [] });
  mocks.giveBack.mockResolvedValue([]);
});

const receive = (...lines: [index: number, poLineId: string, acceptedQty: number][]) =>
  receivePurchaseOrderLines(
    {
      purchaseOrderId: ORDER,
      warehouseId: STORE,
      lines: lines.map(([index, poLineId, acceptedQty]) => ({ index, poLineId, acceptedQty })),
    },
    by,
    session,
  );

it('a draft reads the order whole, whatever its status, or none: whom to tell of it is the receipt’s to ask', async () => {
  for (const found of [order('issued', line()), order('cancelled'), null]) {
    mocks.forReceiving.mockResolvedValue(found);
    expect(await purchaseOrderForReceipt(ORDER)).toBe(found);
  }
  expect(mocks.forReceiving).toHaveBeenCalledWith(ORDER);
});

describe('a posted receipt', () => {
  /** The one condition a line of the order meets to take `qty` more. */
  const room = (lineId: string, qty: number) => ({
    $eq: [
      {
        $size: {
          $filter: {
            input: '$lines',
            as: 'line',
            cond: {
              $and: [
                { $eq: ['$$line._id', lineId] },
                {
                  $lte: [
                    { $add: ['$$line.receivedQty', qty] },
                    { $subtract: ['$$line.qty', '$$line.cancelledQty'] },
                  ],
                },
              ],
            },
          },
        },
      },
      1,
    ],
  });

  it('asks for an issued order, each line at the receipt’s store and with the room, and raises each in one write, a line it refused whole among them', async () => {
    mocks.moveReceived.mockResolvedValue(
      order('issued', line({ receivedQty: 3 }), line({ _id: id(PAPER) })),
    );
    await receive([0, PENS, 3], [1, PAPER, 0]);
    const [call] = mocks.moveReceived.mock.calls;
    expect(text(call?.slice(0, 5))).toEqual([
      ORDER,
      {
        status: { $in: ['issued'] },
        $and: [
          { lines: { $elemMatch: { _id: PENS, deliveryWarehouseId: STORE } } },
          { lines: { $elemMatch: { _id: PAPER, deliveryWarehouseId: STORE } } },
        ],
        $expr: { $and: [room(PENS, 3), room(PAPER, 0)] },
      },
      'receivedQty',
      [
        { lineId: PENS, qty: 3 },
        { lineId: PAPER, qty: 0 },
      ],
      by.userId,
    ]);
    expect(call?.[5]).toBe(session);
    // An id sent as text would match nothing, for the database keeps its own type.
    const [, condition] = call as [string, { $and: { lines: { $elemMatch: object } }[] }];
    expect(Object.values(condition.$and[0]?.lines.$elemMatch ?? {})).toEqual([id(PENS), id(STORE)]);
  });

  it('leaves the order open while something is to come: what arrived is stored, and no request is written', async () => {
    const arrived = order('issued', line({ receivedQty: 3 }));
    mocks.moveReceived.mockResolvedValue(arrived);
    expect(await receive([0, PENS, 3])).toEqual({
      order: { ...arrived, receiptStatus: 'partiallyReceived' },
      closed: false,
      requests: [],
      closedRequests: [],
    });
    expect(mocks.storeReceipt.mock.calls).toEqual([
      [ORDER, { receiptStatus: 'partiallyReceived' }, session],
    ]);
    expect(mocks.settle).not.toHaveBeenCalled();
  });

  it('writes the order even when every line was refused whole: what was judged before it is then refused', async () => {
    mocks.moveReceived.mockResolvedValue(order('issued', line()));
    expect(await receive([0, PENS, 0])).toMatchObject({
      order: { status: 'issued', receiptStatus: 'notReceived' },
      closed: false,
    });
    expect(mocks.moveReceived).toHaveBeenCalledTimes(1);
    expect(mocks.storeReceipt.mock.calls).toEqual([
      [ORDER, { receiptStatus: 'notReceived' }, session],
    ]);
  });

  it('closes the order when nothing is left to come, with the posting’s own instant, and only then settles what it held', async () => {
    const written = [{ id: EARLY, branchId: 'b' }];
    const closed = [{ _id: id(EARLY), status: 'closed' }];
    mocks.settle.mockResolvedValue({ written, closed });
    // One unit was cancelled, from the newest need.
    const arrived = order('issued', line({ receivedQty: 4, cancelledQty: 1 }));
    mocks.moveReceived.mockResolvedValue(arrived);
    const ends = { receiptStatus: 'fullyReceived', status: 'closed', closedAt: by.at };
    expect(await receive([0, PENS, 1])).toEqual({
      order: { ...arrived, ...ends },
      closed: true,
      requests: written,
      closedRequests: closed,
    });
    expect(mocks.storeReceipt.mock.calls).toEqual([[ORDER, ends, session]]);
    expect(mocks.settle).toHaveBeenCalledExactlyOnceWith(
      {
        held: [
          { purchaseRequestId: EARLY, prLineId: EARLY_LINE, qty: 3 },
          { purchaseRequestId: LATE, prLineId: LATE_LINE, qty: 1 },
        ],
        // Goods that came are bought: nothing goes back to be bought again.
        givenBack: [],
      },
      { stillClaimed: mocks.openClaimsOf, at: by.at },
      session,
    );
    expect(inOrder(mocks.moveReceived, mocks.storeReceipt, mocks.settle)).toBe(true);
  });

  it('says why nothing matched, from the order in the same transaction, each line at its place in the receipt', async () => {
    mocks.moveReceived.mockResolvedValue(null);
    mocks.inTransaction.mockResolvedValue(
      order(
        'issued',
        line({ receivedQty: 4 }),
        line({ _id: id(PAPER), deliveryWarehouseId: id(ELSEWHERE) }),
      ),
    );
    await expect(receive([0, PENS, 1], [3, PENS, 2], [4, PAPER, 1])).rejects.toMatchObject({
      code: 'ADMINISTRATION_TRANSITION_BLOCKED',
      details: [
        { field: 'lines.3.poLineId', code: 'duplicateLine' },
        { field: 'lines.4.poLineId', code: 'otherWarehouse' },
      ],
    });
    expect(mocks.inTransaction).toHaveBeenCalledExactlyOnceWith(ORDER, session);
    expect(mocks.storeReceipt).not.toHaveBeenCalled();
  });

  it('refuses an order that ended meanwhile, or that is not there, by the order alone', async () => {
    mocks.moveReceived.mockResolvedValue(null);
    for (const current of [order('closed', line()), order('cancelled', line()), null]) {
      mocks.inTransaction.mockResolvedValue(current);
      await expect(receive([0, PENS, 9])).rejects.toMatchObject({
        details: [{ field: 'purchaseOrderId', code: 'notReceivable' }],
      });
    }
  });

  it('is no refusal of its keeper’s when the order had the room: an internal error, and nothing is stored', async () => {
    mocks.moveReceived.mockResolvedValue(null);
    mocks.inTransaction.mockResolvedValue(order('issued', line()));
    await expect(receive([0, PENS, 1])).rejects.toBeInstanceOf(InternalError);
    expect(mocks.storeReceipt).not.toHaveBeenCalled();
    expect(mocks.settle).not.toHaveBeenCalled();
  });
});

describe('goods that go back', () => {
  const giveBack = (entryError: boolean, ...lines: [poLineId: string, qty: number][]) =>
    giveBackReceivedLines(
      {
        purchaseOrderId: ORDER,
        lines: lines.map(([poLineId, qty]) => ({ poLineId, qty })),
        entryError,
      },
      by,
      session,
    );
  const holds = (status: string, ...lines: [lineId: string, qty: number][]) => ({
    status,
    $and: lines.map(([_id, qty]) => ({
      lines: { $elemMatch: { _id, receivedQty: { $gte: qty } } },
    })),
  });
  /** The writes of the order's lines, each made on the return's own session. */
  const moved = () => {
    for (const call of mocks.moveReceived.mock.calls) expect(call[5]).toBe(session);
    return text(mocks.moveReceived.mock.calls.map((call) => call.slice(0, 5)));
  };
  /** The order as it was read, and as the write left it. */
  const stands = (before: ReturnType<typeof order>, ...after: ReturnType<typeof line>[]) => {
    mocks.inTransaction.mockResolvedValue(before);
    mocks.moveReceived.mockResolvedValue({ ...before, lines: after });
  };

  it.each([
    ['goods returned to the supplier', false],
    ['a receipt entered in error', true],
  ])('of an issued order are to come again: %s', async (_name, entryError) => {
    const before = order('issued', line({ receivedQty: 4 }), line({ _id: id(PAPER) }));
    stands(before, line({ receivedQty: 1 }), line({ _id: id(PAPER) }));
    const back = await giveBack(entryError, [PENS.toUpperCase(), 1], [PENS, 2]);
    expect(moved()).toEqual([
      [
        ORDER,
        holds('issued', [PENS, 3]),
        { receivedQty: -1 },
        [{ lineId: PENS, qty: 3 }],
        by.userId,
      ],
    ]);
    expect(mocks.storeReceipt.mock.calls).toEqual([
      [ORDER, { receiptStatus: 'partiallyReceived' }, session],
    ]);
    expect(back.before).toBe(before);
    expect(back).toMatchObject({
      order: { status: 'issued', receiptStatus: 'partiallyReceived' },
      gaveBack: true,
      reopened: false,
      sources: [],
      requests: [],
    });
    expect(mocks.giveBack).not.toHaveBeenCalled();
  });

  it('of an order that ended leave it as it stands, however it ended: real goods are not to come again (OD-36 A)', async () => {
    for (const closeReason of [null, 'توقف المورد']) {
      const before = { ...order('closed', line({ receivedQty: 5 })), closeReason };
      stands(before);
      expect(await giveBack(false, [PENS, 2])).toEqual({
        before,
        order: before,
        gaveBack: false,
        reopened: false,
        sources: [],
        requests: [],
      });
    }
    for (const write of [mocks.moveReceived, mocks.storeReceipt, mocks.giveBack]) {
      expect(write).not.toHaveBeenCalled();
    }
  });

  it('after a receipt entered in error, issue again the order that it closed, and write no request (OD-84 B)', async () => {
    const before = order('closed', line({ receivedQty: 5 }));
    stands(before, line({ receivedQty: 0 }));
    const back = await giveBack(true, [PENS, 5]);
    expect(moved()).toEqual([
      [
        ORDER,
        holds('closed', [PENS, 5]),
        { receivedQty: -1 },
        [{ lineId: PENS, qty: 5 }],
        by.userId,
      ],
    ]);
    const set = { receiptStatus: 'notReceived', status: 'issued', closedAt: null };
    expect(mocks.storeReceipt.mock.calls).toEqual([[ORDER, set, session]]);
    expect(back).toEqual({
      before,
      order: { ...before, lines: [line({ receivedQty: 0 })], ...set },
      gaveBack: true,
      reopened: true,
      sources: [],
      requests: [],
    });
    expect(mocks.giveBack).not.toHaveBeenCalled();
    expect(mocks.settle).not.toHaveBeenCalled();
  });

  it('after a receipt entered in error, count as cancelled on an order that ended short, and go back to its requests, the newest need first', async () => {
    const written = [{ id: LATE, branchId: 'b' }];
    mocks.giveBack.mockResolvedValue(written);
    // Four of the five came; the fifth was cut as it ended, from the newest need.
    const before = {
      ...order('closed', line({ receivedQty: 4, cancelledQty: 1 })),
      closeReason: 'توقف المورد',
    };
    stands(before, line({ receivedQty: 2, cancelledQty: 3 }));
    const back = await giveBack(true, [PENS, 2]);
    expect(moved()).toEqual([
      [
        ORDER,
        holds('closed', [PENS, 2]),
        { receivedQty: -1, cancelledQty: 1 },
        [{ lineId: PENS, qty: 2 }],
        by.userId,
      ],
    ]);
    const sources = [
      { purchaseRequestId: EARLY, prLineId: EARLY_LINE, qty: 1, poLineId: PENS },
      { purchaseRequestId: LATE, prLineId: LATE_LINE, qty: 1, poLineId: PENS },
    ];
    expect(mocks.giveBack).toHaveBeenCalledExactlyOnceWith(sources, session);
    // It stays ended, and nothing is to come of it still: neither status is written.
    expect(mocks.storeReceipt).not.toHaveBeenCalled();
    expect(back.before, 'the order as it stood').toBe(before);
    expect(back).toMatchObject({
      order: { status: 'closed', closeReason: 'توقف المورد' },
      gaveBack: true,
      reopened: false,
      sources,
      requests: written,
    });
    expect(inOrder(mocks.inTransaction, mocks.moveReceived, mocks.giveBack)).toBe(true);
  });

  it('are told by the line of the order they came on, where two of its lines buy one item for one line of a request', async () => {
    const need = (qty: number) => [{ purchaseRequestId: id(EARLY), prLineId: id(EARLY_LINE), qty }];
    // One item for two stores: the request's line is the same, and so is the item.
    const pens = (over: object = {}) => line({ sources: need(5), ...over });
    const elsewhere = (over: object = {}) =>
      pens({ _id: id(PAPER), deliveryWarehouseId: id(ELSEWHERE), ...over });
    const before = {
      ...order('closed', pens({ receivedQty: 5 }), elsewhere({ receivedQty: 4, cancelledQty: 1 })),
      closeReason: 'توقف المورد',
    };
    stands(
      before,
      pens({ receivedQty: 3, cancelledQty: 2 }),
      elsewhere({ receivedQty: 3, cancelledQty: 2 }),
    );
    const { sources } = await giveBack(true, [PAPER, 1], [PENS, 2]);
    expect(sources).toEqual([
      { purchaseRequestId: EARLY, prLineId: EARLY_LINE, qty: 2, poLineId: PENS },
      { purchaseRequestId: EARLY, prLineId: EARLY_LINE, qty: 1, poLineId: PAPER },
    ]);
    expect(mocks.giveBack).toHaveBeenCalledExactlyOnceWith(sources, session);
  });

  it('do what the draft of the return was told they would, of every order they may come from (P5 plan §6.12)', async () => {
    const outcomes: string[] = [];
    for (const [status, closeReason] of [
      ['issued', null],
      ['closed', null],
      ['closed', 'توقف المورد'],
    ] as const) {
      const before = { ...order(status, line({ receivedQty: 3, cancelledQty: 2 })), closeReason };
      const told = returnOutcomeOf(before);
      for (const [entryError, foretold] of [
        [false, told.goods],
        [true, told.correction],
      ] as const) {
        mocks.giveBack.mockClear();
        stands(before, line({ receivedQty: 2, cancelledQty: 2 }));
        const back = await giveBack(entryError, [PENS, 1]);
        const did = {
          comesAgain: back.gaveBack && !back.reopened && back.order.status === 'issued',
          reopensOrder: back.gaveBack && back.reopened && back.order.status === 'issued',
          backToRequests: mocks.giveBack.mock.calls.length === 1 && back.order.status === 'closed',
          orderUnchanged: !back.gaveBack && back.order === before,
        };
        const done = Object.entries(did).flatMap(([outcome, was]) => (was ? [outcome] : []));
        expect(done, `${status} · ${String(closeReason)} · ${String(entryError)}`).toEqual([
          foretold,
        ]);
        outcomes.push(foretold);
      }
    }
    expect(new Set(outcomes).size, 'each of the four is met').toBe(4);
  });

  it('never come from an order that received nothing: another status, or none, is an internal error', async () => {
    const receives: string[] = [];
    for (const status of ADMINISTRATION_PURCHASE_ORDER_STATUSES) {
      stands(order(status, line({ receivedQty: 5 })), line({ receivedQty: 4 }));
      const back = await giveBack(true, [PENS, 1]).catch((thrown: unknown) => thrown);
      if (!(back instanceof InternalError)) receives.push(status);
    }
    expect(receives).toEqual(['issued', 'closed']);
    mocks.inTransaction.mockResolvedValue(null);
    await expect(giveBack(true, [PENS, 1])).rejects.toBeInstanceOf(InternalError);
  });

  it('nor more than arrived: a miss is an internal error, and nothing is stored or given back', async () => {
    for (const closeReason of [null, 'توقف المورد']) {
      mocks.inTransaction.mockResolvedValue({
        ...order('closed', line({ receivedQty: 1 })),
        closeReason,
      });
      mocks.moveReceived.mockResolvedValue(null);
      await expect(giveBack(true, [PENS, 2])).rejects.toBeInstanceOf(InternalError);
    }
    expect(mocks.storeReceipt).not.toHaveBeenCalled();
    expect(mocks.giveBack).not.toHaveBeenCalled();
  });
});
