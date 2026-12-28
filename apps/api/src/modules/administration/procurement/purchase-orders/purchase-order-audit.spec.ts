// An order's trail (P4 plan §10; P4.4's share): the literal ref the realtime registry scans for; a
// `create` row of the order's facts, its lines summarized and its money in minor units; an `update`
// row of what an edit changed, and nothing at all — no row, no signal — for a save that changed none;
// a `statusChange` row of a submission, with what it claimed; an `approvalDecision` row of a decision,
// a `statusChange` row of a return and a `cancel` row, a short-close's among them, each with its reason
// and with what went back to the requests; a `statusChange` row of an issue, an `administrationPrint`
// row of a print of record, and an `update` row of the signed copy; and after each row one `update`
// signal carrying the order's branch, which a branch buyer's room hears and the audit row alone never
// reaches, and one for each request that was written, on its own branch, and for the RFQ a submission
// touched, on its; and, of an order that was sent, one for each branch its goods were still to go to (P5
// plan §10.1); and what a posted goods receipt leaves on its order, a row only where it completed it, and
// a posted supplier return, which is a signal at the least, also where the order got nothing back. The
// RFQ's posture: the platform's audit and realtime mocked.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdministrationPurchaseOrderDoc } from './purchase-order.model';
import type { GivenBackOrder, ReceivedOrder } from './purchase-order-receiving';

const mocks = vi.hoisted(() => ({
  record: vi.fn(),
  publish: vi.fn(),
  closedRequest: vi.fn(),
  signalRequest: vi.fn(),
  signalRequests: vi.fn(),
  signalRfq: vi.fn(),
}));
vi.mock('../../../../platform/audit', () => ({ auditService: { record: mocks.record } }));
vi.mock('../../../../platform/realtime', () => ({ publishAuditedChange: mocks.publish }));
// Each index loads its whole feature; its signals, and the row of a request that closed, are all the trail
// asks of it.
vi.mock('../purchase-requests/index', () => ({
  auditPurchaseRequestClosed: mocks.closedRequest,
  signalPurchaseRequest: mocks.signalRequest,
  signalPurchaseRequests: mocks.signalRequests,
}));
vi.mock('../rfqs/index', () => ({ signalRfq: mocks.signalRfq }));

const {
  auditPurchaseOrderCancelled,
  auditPurchaseOrderCreated,
  auditPurchaseOrderDecided,
  auditPurchaseOrderEdited,
  auditPurchaseOrderIssued,
  auditPurchaseOrderPrinted,
  auditPurchaseOrderReceived,
  auditPurchaseOrderRemainderCancelled,
  auditPurchaseOrderReturned,
  auditPurchaseOrderShortClosed,
  auditPurchaseOrderSignedCopy,
  auditPurchaseOrderSubmitted,
  auditReceivedLinesGivenBack,
  purchaseOrderEntityRef,
  purchaseOrderSnapshot,
  signalDeliveries,
} = await import('./purchase-order-audit');

const HERE = dirname(fileURLToPath(import.meta.url));
const ORDER = '64a0000000000000000000d9';
const BRANCH = '64a0000000000000000000b1';
const RFQ = '64a0000000000000000000f9';
const PR_LINE = '64a000000000000000000011';
/** Where the goods go: a branch that need not be the buyer's. */
const [STORES, OTHERS] = ['64a0000000000000000000c1', '64a0000000000000000000c2'];

const line = (over: object = {}) => ({
  _id: new Types.ObjectId(),
  itemId: new Types.ObjectId(),
  itemCode: 'ITM-00001',
  itemName: { ar: 'ورق تصوير', en: 'Copy paper' },
  qty: 5,
  unitPriceMinor: 5000,
  lineTotalMinor: 25_000,
  deliveryWarehouse: { code: 'WH-01', name: { ar: 'الرئيسي', en: 'Main' } },
  deliveryBranchId: new Types.ObjectId(STORES),
  receivedQty: 0,
  cancelledQty: 0,
  notes: null,
  sources: [
    {
      purchaseRequestId: new Types.ObjectId(),
      purchaseRequestNumber: 'PR-2026-000004',
      prLineId: new Types.ObjectId(PR_LINE),
      qty: 5,
    },
  ],
  ...over,
});
/** The fields an order's trail reads; the model's other fields never reach it. */
const order = (over: object = {}): AdministrationPurchaseOrderDoc =>
  ({
    _id: new Types.ObjectId(ORDER),
    number: null,
    status: 'draft',
    branchId: new Types.ObjectId(BRANCH),
    branch: { code: '80', name: { ar: 'فرع أ', en: 'Branch A' } },
    rfqId: new Types.ObjectId(RFQ),
    rfqNumber: 'RFQ-2026-000003',
    supplier: { code: 'SUP-00001', name: { ar: 'مكتبة النخيل', en: 'Palm Stationers' } },
    expectedDeliveryAt: new Date('2027-01-15T00:00:00.000Z'),
    deliveryTerms: 'خلال أسبوع',
    paymentTerms: null,
    notes: null,
    totalMinor: 25_000,
    adjustmentMinor: -500,
    adjustmentNote: 'خصم الكمية',
    taxMinor: 3430,
    finalTotalMinor: 27_930,
    expiredOfferNote: null,
    lines: [line()],
    cancelReason: null,
    ...over,
  }) as unknown as AdministrationPurchaseOrderDoc;

type Row = {
  entityRef: Record<string, string>;
  action: string;
  changes: { field: string; old: unknown; new: unknown }[];
};
// A mock's calls are untyped; each is the one entry, or the one change, it was handed.
const recorded = () => mocks.record.mock.calls.map(([entry]) => entry as Row);
const signals = () =>
  mocks.publish.mock.calls.map(([signal]) => {
    const { entityRef, action, branchId } = signal as Record<string, unknown>;
    return { entityRef, action, branchId };
  });
const rows = () =>
  recorded().map(({ action, changes }) => [
    action,
    ...changes.map((change) => [change.field, change.old, change.new]),
  ]);
const NOTHING = { held: [], requests: [] };
/** What two requests' lines hold of an order, one of them never numbered, and each request written. */
const MOVED = {
  held: [
    {
      purchaseRequestId: 'r1',
      purchaseRequestNumber: 'PR-2026-000004',
      prLineId: PR_LINE,
      itemCode: 'ITM-00001',
      qty: 5,
    },
    {
      purchaseRequestId: 'r2',
      purchaseRequestNumber: null,
      prLineId: PR_LINE,
      itemCode: 'ITM-00002',
      qty: 1,
    },
  ],
  requests: [
    { id: 'r1', branchId: 'b1' },
    { id: 'r2', branchId: 'b2' },
  ],
};
/** The same, as an act's row says it. */
const TOLD = [
  { purchaseRequest: 'PR-2026-000004', prLineId: PR_LINE, itemCode: 'ITM-00001', qty: 5 },
  { purchaseRequest: 'r2', prLineId: PR_LINE, itemCode: 'ITM-00002', qty: 1 },
];
const BOTH = [
  ['r1', 'b1'],
  ['r2', 'b2'],
];
const SIGNAL = { entityRef: purchaseOrderEntityRef(ORDER), action: 'update', branchId: BRANCH };
/** What a branch is told when what is due at its stores has changed: no receipt is named. */
const dueAt = (branchId: string) => ({
  entityRef: { moduleId: 'administration', entityType: 'goodsReceipt', entityId: branchId },
  action: 'update',
  branchId,
});

beforeEach(() => {
  vi.resetAllMocks();
  mocks.record.mockResolvedValue(undefined);
});

describe('the order’s entity ref', () => {
  it('is a literal pair — the realtime registry classifies `administration.purchaseOrder`', () => {
    expect(purchaseOrderEntityRef('x')).toEqual({
      moduleId: 'administration',
      entityType: 'purchaseOrder',
      entityId: 'x',
    });
    expect(readFileSync(join(HERE, 'purchase-order-audit.ts'), 'utf8')).toMatch(
      /moduleId: 'administration',\s*entityType: 'purchaseOrder',/,
    );
  });
});

describe('what the trail compares', () => {
  it('is the order’s facts, by codes and in minor units, and no snapshot’s name', () => {
    const snapshot = purchaseOrderSnapshot(order());
    expect(snapshot).toEqual({
      number: null,
      status: 'draft',
      branchId: BRANCH,
      rfq: 'RFQ-2026-000003',
      supplier: 'SUP-00001',
      expectedDeliveryAt: '2027-01-15',
      deliveryTerms: 'خلال أسبوع',
      paymentTerms: null,
      notes: null,
      totalMinor: 25_000,
      adjustmentMinor: -500,
      adjustmentNote: 'خصم الكمية',
      taxMinor: 3430,
      finalTotalMinor: 27_930,
      expiredOfferNote: null,
      lines: [
        {
          itemCode: 'ITM-00001',
          qty: 5,
          unitPriceMinor: 5000,
          deliveryWarehouse: 'WH-01',
          notes: null,
          sources: [{ purchaseRequest: 'PR-2026-000004', prLineId: PR_LINE, qty: 5 }],
        },
      ],
    });
    for (const name of ['مكتبة النخيل', 'ورق تصوير', 'فرع أ', 'الرئيسي']) {
      expect(JSON.stringify(snapshot)).not.toContain(name);
    }
  });

  it('names a source or an RFQ by its id where it has no number, and no warehouse as none', () => {
    const request = new Types.ObjectId();
    const source = { purchaseRequestId: request, purchaseRequestNumber: null, qty: 5 };
    const doc = order({
      rfqNumber: null,
      expectedDeliveryAt: null,
      lines: [line({ deliveryWarehouse: null, sources: [{ ...source, prLineId: request }] })],
    });
    expect(purchaseOrderSnapshot(doc)).toMatchObject({
      rfq: RFQ,
      expectedDeliveryAt: null,
      lines: [{ deliveryWarehouse: null, sources: [{ purchaseRequest: String(request) }] }],
    });
    expect(purchaseOrderSnapshot(order({ rfqNumber: null, rfqId: null })).rfq).toBeNull();
  });
});

describe('one row and one signal per act', () => {
  it('a create: a `create` row of every fact that has a value', async () => {
    await auditPurchaseOrderCreated(order());
    const [row, ...rest] = recorded();
    expect(rest).toEqual([]);
    expect(row).toMatchObject({ entityRef: purchaseOrderEntityRef(ORDER), action: 'create' });
    expect(row?.changes.map(({ field }) => field)).toEqual(
      expect.arrayContaining(['status', 'supplier', 'rfq', 'finalTotalMinor', 'lines']),
    );
    expect(signals()).toEqual([SIGNAL]);
  });

  it('an edit: an `update` row of what changed, with what it was', async () => {
    await auditPurchaseOrderEdited(order(), order({ taxMinor: 3500, finalTotalMinor: 28_000 }));
    expect(recorded().map(({ action }) => action)).toEqual(['update']);
    expect(recorded()[0]?.changes.map((change) => [change.field, change.old, change.new])).toEqual([
      ['taxMinor', 3430, 3500],
      ['finalTotalMinor', 27_930, 28_000],
    ]);
    expect(signals()).toEqual([SIGNAL]);
  });

  it('a save that changed no fact: no row and no signal, its snapshots refreshed alone', async () => {
    const renamed = order({
      supplier: { code: 'SUP-00001', name: { ar: 'مكتبة النخيل الجديدة', en: 'New Palm' } },
    });
    await auditPurchaseOrderEdited(order(), renamed);
    expect(recorded()).toEqual([]);
    expect(signals()).toEqual([]);
  });

  it('a cancel: a `cancel` row of the status’s move and the reason, where one was given', async () => {
    const [was, ended] = ['draft', 'cancelled'];
    await auditPurchaseOrderCancelled(order(), order({ status: ended }), NOTHING);
    await auditPurchaseOrderCancelled(
      order(),
      order({ status: ended, cancelReason: 'اعتذر' }),
      NOTHING,
    );
    expect(rows()).toEqual([
      ['cancel', ['status', was, ended]],
      ['cancel', ['status', was, ended], ['reason', null, 'اعتذر']],
    ]);
    expect(signals()).toEqual([SIGNAL, SIGNAL]);
    expect(mocks.signalRequest).not.toHaveBeenCalled();
  });

  it('a cancel of what is left: a `cancel` row that says its scope, each line cut, why, and what went back', async () => {
    const issued = order({ status: 'issued' });
    await auditPurchaseOrderRemainderCancelled(
      issued,
      issued,
      {
        reason: 'اعتذر عن الباقي',
        cuts: [
          // The line's id is not written: the trail names a line by its item and its store.
          { lineId: PR_LINE, itemCode: 'ITM-00001', deliveryWarehouse: 'WH-01', qty: 5 },
          { lineId: PR_LINE, itemCode: 'ITM-00001', deliveryWarehouse: 'WH-02', qty: 1 },
        ] as never,
      },
      MOVED,
    );
    // No status: the order stays where it is, and one search for a remainder finds this one act.
    expect(rows()).toEqual([
      [
        'cancel',
        ['scope', null, 'remainder'],
        [
          'lines',
          null,
          [
            { itemCode: 'ITM-00001', deliveryWarehouse: 'WH-01', qty: 5 },
            { itemCode: 'ITM-00001', deliveryWarehouse: 'WH-02', qty: 1 },
          ],
        ],
        ['reason', null, 'اعتذر عن الباقي'],
        ['givenBack', null, TOLD],
      ],
    ]);
    expect(signals()).toEqual([SIGNAL, dueAt(STORES)]);
    expect(mocks.signalRequest.mock.calls).toEqual(BOTH);
    expect(mocks.signalRfq).not.toHaveBeenCalled();
  });

  it('a short-close: the same row, which says that it ended the order, and signals no request (P5 plan §10.2)', async () => {
    await auditPurchaseOrderShortClosed(
      order({ status: 'issued' }),
      order({ status: 'closed', closeReason: 'توقف المورد' }),
      {
        reason: 'توقف المورد',
        cuts: [
          { lineId: PR_LINE, itemCode: 'ITM-00001', deliveryWarehouse: 'WH-01', qty: 5 },
          { lineId: PR_LINE, itemCode: 'ITM-00002', deliveryWarehouse: null, qty: 1 },
        ] as never,
      },
      MOVED.held,
    );
    expect(rows()).toEqual([
      [
        'cancel',
        ['scope', null, 'remainder'],
        ['shortClosed', null, true],
        ['status', 'issued', 'closed'],
        [
          'lines',
          null,
          [
            { itemCode: 'ITM-00001', deliveryWarehouse: 'WH-01', qty: 5 },
            { itemCode: 'ITM-00002', deliveryWarehouse: null, qty: 1 },
          ],
        ],
        ['reason', null, 'توقف المورد'],
        ['givenBack', null, TOLD],
      ],
    ]);
    expect(signals()).toEqual([SIGNAL, dueAt(STORES)]);
    // Its act signals every request the order cites, and not those alone that something went back to.
    expect(mocks.signalRequest).not.toHaveBeenCalled();
  });

  it('a submission: a `statusChange` row of its number, its band’s type, its totals and what it claimed', async () => {
    const type = 'administration.purchase-order.band-1';
    const waits = order({
      status: 'pendingApproval',
      number: 'PO-2026-000001',
      approvalRequestType: type,
    });
    await auditPurchaseOrderSubmitted(order(), waits, MOVED, 'b3');
    const facts = [
      ['requestType', null, type],
      ['totalMinor', null, 25_000],
      ['finalTotalMinor', null, 27_930],
    ];
    expect(rows()).toEqual([
      [
        'statusChange',
        ['status', 'draft', 'pendingApproval'],
        ['number', null, 'PO-2026-000001'],
        ...facts,
        ['claimed', null, TOLD],
      ],
    ]);
    expect(signals()).toEqual([SIGNAL]);
    expect(mocks.signalRequest.mock.calls).toEqual(BOTH);
    // The RFQ, whose version the submission raised, on its own branch.
    expect(mocks.signalRfq.mock.calls).toEqual([[RFQ, 'b3']]);
  });

  it('a submission of an expired offer says what was said of it, and one after a return keeps its number', async () => {
    const [NUMBER, NOTE] = ['PO-2026-000001', 'أكد المورد السعر'];
    await auditPurchaseOrderSubmitted(
      order({ number: NUMBER }),
      order({ status: 'pendingApproval', number: NUMBER, expiredOfferNote: NOTE }),
      MOVED,
      'b3',
    );
    const told = rows()[0];
    expect(told).toContainEqual(['number', NUMBER, NUMBER]);
    expect(told).toContainEqual(['expiredOfferNote', null, NOTE]);
  });

  it('a decision: an `approvalDecision` row of the engine’s changes, the band’s type and the comment', async () => {
    const engine = [{ field: 'step 1', old: null, new: 'approved' }];
    const pending = order({
      status: 'pendingApproval',
      approvalRequestType: 'administration.purchase-order.band-1',
    });
    const decided = { auditChanges: engine, comment: null };
    // A rung that does not settle moves no status.
    await auditPurchaseOrderDecided(pending, pending, decided, NOTHING);
    await auditPurchaseOrderDecided(pending, order({ status: 'approved' }), decided, NOTHING);
    const type = ['requestType', null, 'administration.purchase-order.band-1'];
    const step = ['step 1', null, 'approved'];
    expect(rows()).toEqual([
      ['approvalDecision', step, type, ['comment', null, null]],
      [
        'approvalDecision',
        ['status', 'pendingApproval', 'approved'],
        step,
        type,
        ['comment', null, null],
      ],
    ]);
    expect(signals()).toEqual([SIGNAL, SIGNAL]);
  });

  it('a return: a `statusChange` row of why, and of the round it ended', async () => {
    const pending = order({ status: 'pendingApproval' });
    await auditPurchaseOrderReturned(
      pending,
      order(),
      { reason: 'راجع الكميات', round: 2 },
      NOTHING,
    );
    expect(rows()).toEqual([
      [
        'statusChange',
        ['status', 'pendingApproval', 'draft'],
        ['reason', null, 'راجع الكميات'],
        ['round', null, 2],
      ],
    ]);
    expect(signals()).toEqual([SIGNAL]);
  });

  it('an issue: a `statusChange` row of the move and when it was sent, and no request’s signal', async () => {
    const issuedAt = new Date('2026-12-20T09:30:00.000Z');
    await auditPurchaseOrderIssued(
      order({ status: 'approved', issuedAt: null }),
      order({ status: 'issued', issuedAt }),
    );
    expect(rows()).toEqual([
      [
        'statusChange',
        ['status', 'approved', 'issued'],
        ['issuedAt', null, '2026-12-20T09:30:00.000Z'],
      ],
    ]);
    expect(signals()).toEqual([SIGNAL, dueAt(STORES)]);
    expect(mocks.signalRequest).not.toHaveBeenCalled();
    expect(mocks.signalRfq).not.toHaveBeenCalled();
  });

  it('a print of record: an `administrationPrint` row of the paper and its number (design §10.3)', async () => {
    await auditPurchaseOrderPrinted(order({ status: 'issued', printCount: 2 }));
    expect(rows()).toEqual([
      ['administrationPrint', ['paper', null, 'purchaseOrder'], ['printNumber', null, 2]],
    ]);
    // The record shows how often it was printed.
    expect(signals()).toEqual([SIGNAL]);
  });

  it('a signed copy filed, replaced and withdrawn: an `update` row of its file, old and new', async () => {
    const [first, second] = [new Types.ObjectId(), new Types.ObjectId()];
    const holding = (fileId: Types.ObjectId | null) =>
      order({ status: 'issued', signedCopy: fileId === null ? null : { fileId } });
    await auditPurchaseOrderSignedCopy(holding(null), holding(first));
    await auditPurchaseOrderSignedCopy(holding(first), holding(second));
    await auditPurchaseOrderSignedCopy(holding(second), holding(null));
    expect(rows()).toEqual([
      ['update', ['signedCopy', null, String(first)]],
      ['update', ['signedCopy', String(first), String(second)]],
      ['update', ['signedCopy', String(second), null]],
    ]);
    expect(signals()).toEqual([SIGNAL, SIGNAL, SIGNAL]);
  });

  it('each says what went back, by request, and signals each request written, on its own branch', async () => {
    const pending = order({ status: 'pendingApproval' });
    const told = { field: 'givenBack', old: null, new: TOLD };
    await auditPurchaseOrderDecided(
      pending,
      order({ status: 'rejected' }),
      { auditChanges: [], comment: 'السعر أعلى' },
      MOVED,
    );
    await auditPurchaseOrderReturned(pending, order(), { reason: 'راجع', round: 1 }, MOVED);
    await auditPurchaseOrderCancelled(pending, order({ status: 'cancelled' }), MOVED);
    expect(recorded().map(({ changes }) => changes.at(-1))).toEqual([told, told, told]);
    expect(signals()).toEqual([SIGNAL, SIGNAL, SIGNAL]);
    expect(mocks.signalRequest.mock.calls).toEqual([...BOTH, ...BOTH, ...BOTH]);
    // None of the three writes the RFQ.
    expect(mocks.signalRfq).not.toHaveBeenCalled();
  });
});

describe('the branches an order’s goods go to (P5 plan §10.1)', () => {
  const to = (branchId: string | null, over: object = {}) =>
    line({ deliveryBranchId: branchId === null ? null : new Types.ObjectId(branchId), ...over });
  const cuts = { reason: 'اعتذر', cuts: [] };
  /** Each act that changes what an order is still to bring, from the order it read to the one it left. */
  const ACTS: [string, (before: object, after: object) => Promise<void>][] = [
    ['an issue', (before, after) => auditPurchaseOrderIssued(order(before), order(after))],
    [
      'a cancel of a part',
      (before, after) =>
        auditPurchaseOrderRemainderCancelled(order(before), order(after), cuts, NOTHING),
    ],
    [
      'a short-close',
      (before, after) => auditPurchaseOrderShortClosed(order(before), order(after), cuts, []),
    ],
    [
      'a cancel',
      (before, after) => auditPurchaseOrderCancelled(order(before), order(after), NOTHING),
    ],
  ];

  it.each(ACTS)(
    '%s signals each of them once, after the order, by the lines as they were before it',
    async (name, act) => {
      const status = name === 'an issue' ? 'approved' : 'issued';
      const before = [
        to(OTHERS),
        to(STORES, { receivedQty: 5 }),
        // Cancelled whole before the act: it was to bring nothing any more, there or anywhere.
        to('64a0000000000000000000c3', { cancelledQty: 5 }),
        to(OTHERS, { cancelledQty: 4 }),
        to(null),
      ];
      const after = before.map((one) => ({ ...one, cancelledQty: one.qty - one.receivedQty }));
      await act({ status, lines: before }, { status, lines: after });
      expect(signals()).toEqual([SIGNAL, dueAt(OTHERS), dueAt(STORES)]);
      expect(mocks.publish.mock.calls.at(-1)?.[0]).toMatchObject({
        at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/) as string,
      });
    },
  );

  it('are told nothing of an order that was never sent, whose goods were not due', async () => {
    for (const [name, act] of ACTS.filter(([one]) => /^a cancel/.test(one))) {
      for (const status of ['draft', 'pendingApproval', 'approved']) {
        mocks.publish.mockClear();
        // Its status after it says nothing of that.
        await act({ status }, { status: name === 'a cancel' ? 'cancelled' : status });
        expect(signals(), `${name} · ${status}`).toEqual([SIGNAL]);
      }
    }
  });

  it('may be signalled by an act on an order that has ended: whether anything is due is its caller’s to ask', () => {
    signalDeliveries(order({ status: 'closed', lines: [to(STORES), to(OTHERS)] }));
    expect(signals()).toEqual([dueAt(STORES), dueAt(OTHERS)]);
    mocks.publish.mockClear();
    signalDeliveries(order({ status: 'issued', lines: [to(STORES, { cancelledQty: 5 })] }));
    expect(signals()).toEqual([]);
  });

  it('are signalled on the goods receipts’ topic by a literal pair, which the realtime registry classifies', () => {
    expect(readFileSync(join(HERE, 'purchase-order-audit.ts'), 'utf8')).toMatch(
      /entityRef: \{ moduleId: 'administration', entityType: 'goodsReceipt', entityId: branchId \}/,
    );
  });
});

describe('what a posted goods receipt leaves on its order (P5 plan §10.1, §10.2)', () => {
  const goodsReceipt = { id: '64a0000000000000000000f2', number: 'GRN-2026-000001' };
  const [EARLY, LATE] = ['64a0000000000000000000e1', '64a0000000000000000000e2'];
  /** A line that came whole, for a store of `branchId`, bought for the request of each id. */
  const came = (branchId: string, requests: string[], over: object = {}) =>
    line({
      deliveryBranchId: new Types.ObjectId(branchId),
      receivedQty: 5,
      sources: requests.map((id) => ({
        purchaseRequestId: new Types.ObjectId(id),
        purchaseRequestNumber: null,
        prLineId: new Types.ObjectId(PR_LINE),
        qty: 5,
      })),
      ...over,
    });
  const received = (over: object, closedIds: string[] = []): ReceivedOrder => {
    const doc = order({
      number: 'PO-2026-000004',
      status: 'issued',
      lines: [came(STORES, [EARLY]), came(OTHERS, [LATE, EARLY])],
      ...over,
    });
    const closedRequests = closedIds.map((id) => ({ _id: new Types.ObjectId(id) }));
    return {
      order: doc,
      closed: doc.status === 'closed',
      requests: closedIds.map((id) => ({ id, branchId: 'b1' })),
      closedRequests: closedRequests as unknown as ReceivedOrder['closedRequests'],
    };
  };

  it('is the signal alone of an order with more to come, once: its status did not change, and the receipt’s own row says what came', async () => {
    await auditPurchaseOrderReceived(received({}), goodsReceipt);
    expect(recorded()).toEqual([]);
    expect(signals()).toEqual([SIGNAL]);
    expect(mocks.closedRequest).not.toHaveBeenCalled();
    expect(mocks.signalRequests).not.toHaveBeenCalled();
  });

  it('is one `complete` row of an order that it completed, with the receipt’s id and number, then one of each request that closed, then every branch and every request it was for', async () => {
    const all = received({ status: 'closed' }, [LATE]);
    await auditPurchaseOrderReceived(all, goodsReceipt);
    expect(recorded().map(({ entityRef }) => entityRef)).toEqual([purchaseOrderEntityRef(ORDER)]);
    expect(rows()).toEqual([
      ['complete', ['status', 'issued', 'closed'], ['goodsReceipt', null, goodsReceipt]],
    ]);
    expect(mocks.closedRequest.mock.calls).toEqual([
      [all.closedRequests[0], { purchaseOrder: { id: ORDER, number: 'PO-2026-000004' } }],
    ]);
    // The order once, by its row; and a request that has more to come elsewhere shows how far it came.
    expect(signals()).toEqual([SIGNAL, dueAt(STORES), dueAt(OTHERS)]);
    expect(mocks.signalRequests.mock.calls).toEqual([[[EARLY, LATE]]]);
    expect(mocks.signalRequest).not.toHaveBeenCalled();
    const [row, request, told] = [mocks.record, mocks.closedRequest, mocks.signalRequests].map(
      (mock) => mock.mock.invocationCallOrder[0] ?? 0,
    ) as [number, number, number];
    expect(row).toBeLessThan(request);
    expect(request).toBeLessThan(told);
  });

  it('is a row of every request that closed with the order, each named with it, and not of the first alone', async () => {
    const all = received({ status: 'closed' }, [EARLY, LATE]);
    await auditPurchaseOrderReceived(all, goodsReceipt);
    const purchaseOrder = { id: ORDER, number: 'PO-2026-000004' };
    expect(all.closedRequests).toHaveLength(2);
    expect(mocks.closedRequest.mock.calls).toEqual(
      all.closedRequests.map((request) => [request, { purchaseOrder }]),
    );
  });

  it('tells of its close a branch whose lines were all cancelled before it too: a draft may stand there, begun before the cut', async () => {
    const cut = { receivedQty: 0, cancelledQty: 5 };
    const lines = [
      came(STORES, [EARLY]),
      came(OTHERS, [LATE], cut),
      came(OTHERS, [EARLY], cut),
      came(OTHERS, [LATE], { ...cut, deliveryBranchId: null }),
    ];
    await auditPurchaseOrderReceived(received({ status: 'closed', lines }), goodsReceipt);
    expect(signals()).toEqual([SIGNAL, dueAt(STORES), dueAt(OTHERS)]);
  });

  it('says no price and no quantity: what came is the receipt’s to say', async () => {
    await auditPurchaseOrderReceived(received({ status: 'closed' }, [EARLY]), goodsReceipt);
    expect(JSON.stringify([mocks.record.mock.calls, mocks.publish.mock.calls])).not.toMatch(
      /Minor|[Pp]rice|[Qq]ty/,
    );
  });
});

describe('what a posted supplier return leaves on its order (P5 plan §10.1, §10.2)', () => {
  const supplierReturn = { id: '64a0000000000000000000f1', number: 'SRN-2026-000001' };
  const [EARLY, LATE] = ['64a0000000000000000000e1', '64a0000000000000000000e2'];
  /** A line that came whole, for a store of `branchId`, bought for the request of each id. */
  const came = (branchId: string, requests: string[], over: object = {}) =>
    line({
      deliveryBranchId: new Types.ObjectId(branchId),
      receivedQty: 5,
      sources: requests.map((id) => ({
        purchaseRequestId: new Types.ObjectId(id),
        purchaseRequestNumber: null,
        prLineId: new Types.ObjectId(PR_LINE),
        qty: 5,
      })),
      ...over,
    });
  const lines = [came(STORES, [EARLY]), came(OTHERS, [LATE, EARLY])];
  const given = (before: object, after: object, over: object = {}): GivenBackOrder => ({
    before: order({ lines, ...before }),
    order: order({ lines, ...after }),
    gaveBack: true,
    reopened: false,
    sources: [],
    requests: [],
    ...over,
  });
  const cited = [[[EARLY, LATE]]];

  it('is the order’s signal alone where it got nothing back, however it ended, on its own branch: its page names the return', async () => {
    for (const closeReason of [null, 'توقف المورد']) {
      mocks.publish.mockClear();
      const ended = { status: 'closed', closeReason };
      await auditReceivedLinesGivenBack(given(ended, ended, { gaveBack: false }), supplierReturn);
      // No branch that its goods went to, and no request: nothing is due there, and none has moved.
      expect(signals(), String(closeReason)).toEqual([SIGNAL]);
    }
    expect(recorded()).toEqual([]);
    expect(mocks.signalRequest).not.toHaveBeenCalled();
    expect(mocks.signalRequests).not.toHaveBeenCalled();
  });

  it('is the signal of an issued order alone, whose status did not change: the return’s own row says the rest', async () => {
    await auditReceivedLinesGivenBack(
      given({ status: 'issued' }, { status: 'issued' }),
      supplierReturn,
    );
    expect(recorded()).toEqual([]);
    expect(signals()).toEqual([SIGNAL]);
    expect(mocks.signalRequests).not.toHaveBeenCalled();
  });

  it('is one `statusChange` row of an order issued again, with the return’s id and number, and then every branch and every request it was for', async () => {
    await auditReceivedLinesGivenBack(
      given({ status: 'closed' }, { status: 'issued' }, { reopened: true }),
      supplierReturn,
    );
    expect(recorded().map(({ entityRef }) => entityRef)).toEqual([purchaseOrderEntityRef(ORDER)]);
    expect(rows()).toEqual([
      ['statusChange', ['status', 'closed', 'issued'], ['supplierReturn', null, supplierReturn]],
    ]);
    // The order once, by its row; and none of its requests was written, yet each shows how far it came.
    expect(signals()).toEqual([SIGNAL, dueAt(STORES), dueAt(OTHERS)]);
    expect(mocks.signalRequests.mock.calls).toEqual(cited);
  });

  it('tells of the reopening a branch whose lines were all cancelled before it too: a draft that stands there may be changed again', async () => {
    const cut = [lines[0], { ...lines[1], receivedQty: 0, cancelledQty: 5 }];
    await auditReceivedLinesGivenBack(
      given({ status: 'closed', lines: cut }, { status: 'issued', lines: cut }, { reopened: true }),
      supplierReturn,
    );
    expect(signals()).toEqual([SIGNAL, dueAt(STORES), dueAt(OTHERS)]);
  });

  it('is no row of an order that stays ended short, and tells the store whose line was corrected whole, and a request that nothing went back to', async () => {
    const ended = { status: 'closed', closeReason: 'توقف المورد' };
    // The second line alone was entered wrongly, all of it, for a store that nothing else goes to.
    const after = [lines[0], { ...lines[1], receivedQty: 0, cancelledQty: 5 }];
    await auditReceivedLinesGivenBack(
      given(ended, { ...ended, lines: after }, { requests: [{ id: LATE, branchId: 'b2' }] }),
      supplierReturn,
    );
    expect(recorded()).toEqual([]);
    expect(signals()).toEqual([SIGNAL, dueAt(STORES), dueAt(OTHERS)]);
    // Once each, through the one function, and not again for the one that was written.
    expect(mocks.signalRequests.mock.calls).toEqual(cited);
    expect(mocks.signalRequest).not.toHaveBeenCalled();
  });
});
