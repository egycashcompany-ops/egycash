// What the receipts' service answers and hands to its repository (P5 plan §4.2, §6.12), over mocked reads:
// each refusal of a create before the next thing is read, what a draft stores of its order and of what was
// sent, what an edit leaves alone, what a posting is refused with and what it hands to the order and to the
// ledger, why an act that missed is refused, what the record says beside the receipt and to whom, its prices
// among it, and what the register and its file are asked. A print of it is `goods-receipt-print.spec.ts`'s.
// The orders' own rules are the real ones. The same acts run through their routes, on a real database, in
// `administration-goods-receipts.spec.ts`.
import {
  ADMINISTRATION_PURCHASE_ORDER_STATUSES,
  PO_RECEIVABLE,
  type AdministrationPurchaseOrderStatus,
  type DataScope,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '../../../../shared/errors';
import type { AuthContext } from '../../../../shared/types';
import type { AdministrationGoodsReceiptDoc } from './goods-receipt.model';

const mocks = vi.hoisted(() => ({
  order: vi.fn(),
  store: vi.fn(),
  items: vi.fn(),
  names: vi.fn(),
  ready: vi.fn(),
  create: vi.fn(),
  updateById: vi.fn(),
  moveStatus: vi.fn(),
  findById: vi.fn(),
  list: vi.fn(),
  toExport: vi.fn(),
  draftsAt: vi.fn(),
  withNote: vi.fn(),
  returns: vi.fn(),
  created: vi.fn(),
  edited: vi.fn(),
  cancelled: vi.fn(),
  posted: vi.fn(),
  announced: vi.fn(),
  storeMovedStock: vi.fn(),
  ordersReady: vi.fn(),
  receive: vi.fn(),
  orderAudited: vi.fn(),
  orderAnnounced: vi.fn(),
  buyerTold: vi.fn(),
  requestersTold: vi.fn(),
  keeperName: vi.fn(),
  counter: vi.fn(),
  seq: vi.fn(),
  unit: vi.fn(),
  stockReady: vi.fn(),
  rows: vi.fn(),
  legs: vi.fn(),
  signalStock: vi.fn(),
}));
vi.mock('./goods-receipt.repository', () => ({
  administrationGoodsReceiptRepository: {
    ensureCollection: mocks.ready,
    create: mocks.create,
    updateById: mocks.updateById,
    moveStatus: mocks.moveStatus,
    findById: mocks.findById,
    list: mocks.list,
    toExport: mocks.toExport,
    draftsAt: mocks.draftsAt,
    withNote: mocks.withNote,
    storeMovedStock: mocks.storeMovedStock,
    highestNumber: async () => 0,
  },
}));
vi.mock('./goods-receipt-audit', () => ({
  auditGoodsReceiptCreated: mocks.created,
  auditGoodsReceiptEdited: mocks.edited,
  auditGoodsReceiptCancelled: mocks.cancelled,
  auditGoodsReceiptPosted: mocks.posted,
}));
vi.mock('./goods-receipt-events', () => ({ announceGoodsReceiptPosted: mocks.announced }));
vi.mock('./goods-receipt-notices', () => ({ notifyBuyerReceived: mocks.buyerTold }));
vi.mock('./goods-receipt-returns', () => ({ goodsReceiptReturnsOf: mocks.returns }));
vi.mock('../../procurement/purchase-orders/index', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  purchaseOrderForReceipt: mocks.order,
  purchaseOrdersReady: mocks.ordersReady,
  receivePurchaseOrderLines: mocks.receive,
  auditPurchaseOrderReceived: mocks.orderAudited,
  announcePurchaseOrderReceived: mocks.orderAnnounced,
  notifyRequestersReceived: mocks.requestersTold,
}));
vi.mock('../../people/index', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  administrationPeopleService: { nameOfKeeper: mocks.keeperName },
}));
vi.mock('../../shared/counter.model', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  ensureCounter: mocks.counter,
  nextNumber: mocks.seq,
}));
vi.mock('../stock/index', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  stockReady: mocks.stockReady,
  ensureStockRows: mocks.rows,
  postStockLegs: mocks.legs,
  signalStock: mocks.signalStock,
}));
vi.mock('../../../../platform/kernel/unit-of-work', () => ({ unitOfWork: mocks.unit }));
vi.mock('../../catalog/items/index', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  itemSnapsOf: mocks.items,
}));
vi.mock('../warehouses/index', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  warehouseToFileOn: mocks.store,
}));
vi.mock('../../../../platform/directory', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  directoryProfileService: { resolve: mocks.names },
}));

const { administrationGoodsReceiptService: service } = await import('./goods-receipt.service');
const { toAdministrationGoodsReceiptDetailDto } = await import('../../administration.mappers');

const VIEW = 'administrationGoodsReceipt.view';
const CREATE = 'administrationGoodsReceipt.create';
const EXPORT = 'administrationGoodsReceipt.export';
const id = (hex: string) => new Types.ObjectId(hex);
const [CAIRO_BRANCH, GIZA_BRANCH, BUYERS_BRANCH] = [
  '64a0000000000000000000b1',
  '64a0000000000000000000b2',
  '64a0000000000000000000b3',
];
const [CAIRO, GIZA, NOWHERE] = [
  '64a0000000000000000000d1',
  '64a0000000000000000000d2',
  '64a0000000000000000000d3',
];
const [PENS, PAPER, TONER] = [
  '64a0000000000000000000a1',
  '64a0000000000000000000a2',
  '64a0000000000000000000a3',
];
const [PEN, REAM, CARTRIDGE] = [
  '64a0000000000000000000c1',
  '64a0000000000000000000c2',
  '64a0000000000000000000c3',
];
const [PIECE, BOX] = ['64a0000000000000000000e1', '64a0000000000000000000e2'];
const ORDER = '64a0000000000000000000f1';
const RECEIPT = '64a0000000000000000000f2';
const [KEEPER, APPROVER, REFUSER] = [
  '64a000000000000000000011',
  '64a000000000000000000012',
  '64a000000000000000000013',
];

const caller = (
  permissions: Record<string, DataScope>,
  over: Partial<AuthContext> = {},
): AuthContext => ({
  userId: KEEPER,
  sessionId: 's',
  branchId: CAIRO_BRANCH,
  departmentId: null,
  sectionId: null,
  locale: 'ar',
  permissions,
  permissionVersion: 1,
  isPrivileged: false,
  ...over,
});
const keeper = (over: Partial<AuthContext> = {}) =>
  caller({ [VIEW]: 'branch', [CREATE]: 'branch' }, over);

const names = (ar: string) => ({ ar, en: ar });
/** A line of ten, of which six are still to come, at the store of Cairo. */
const ordered = (line: string, item: string, over: object = {}) => ({
  _id: id(line),
  itemId: id(item),
  itemCode: 'ITM-00001',
  itemName: names('كما في أمر الشراء'),
  unitId: id(PIECE),
  unitName: names('قطعة'),
  qty: 10,
  receivedQty: 3,
  cancelledQty: 1,
  unitPriceMinor: 18_550,
  deliveryWarehouseId: id(CAIRO),
  deliveryBranchId: id(CAIRO_BRANCH),
  ...over,
});
const entry = (deciderUserId: string, outcome: 'approved' | 'rejected') => ({
  deciderUserId: id(deciderUserId),
  outcome,
});
const supplier = {
  code: 'SUP-00001',
  name: names('النور'),
  taxNumber: null,
  commercialRegistry: null,
  address: null,
};
/** Bought by another branch, for two stores of two more, and approved once before it was returned. */
const order = (over: object = {}) => ({
  _id: id(ORDER),
  number: 'PO-2026-000004',
  status: 'issued' as AdministrationPurchaseOrderStatus,
  branchId: id(BUYERS_BRANCH),
  supplierId: id('64a0000000000000000000f9'),
  supplier,
  currency: 'EGP',
  expectedDeliveryAt: new Date('2026-12-30T00:00:00.000Z'),
  approvalRounds: [{ steps: [entry(APPROVER, 'approved')] }],
  approvalSteps: [entry(REFUSER, 'rejected')],
  lines: [
    ordered(PENS, PEN),
    ordered(PAPER, REAM),
    ordered(TONER, CARTRIDGE, {
      deliveryWarehouseId: id(GIZA),
      deliveryBranchId: id(GIZA_BRANCH),
    }),
  ],
  ...over,
});
const STORES: Record<string, string> = {
  [CAIRO]: CAIRO_BRANCH,
  [GIZA]: GIZA_BRANCH,
  [NOWHERE]: CAIRO_BRANCH,
};
const store = (warehouseId: string) => ({
  warehouseId: id(warehouseId),
  branchId: id(STORES[warehouseId.toLowerCase()] ?? CAIRO_BRANCH),
  branch: { code: 'CAI', name: names('القاهرة') },
  snap: { code: 'CAI-01', name: names('المخزن كما يسمى الآن'), branchName: names('القاهرة') },
  isActive: true,
});
/** The items as they are now: renamed, and counted in another unit than the order's. `unkept` in no store. */
const itemsNow = (retired: string[] = [], unkept: string[] = []) =>
  new Map(
    [PEN, REAM, CARTRIDGE].map((item) => [
      item,
      {
        item: { _id: id(item), unitId: id(BOX), isActive: !retired.includes(item) },
        snap: {
          itemCode: 'ITM-00001',
          itemName: names('كما يسمى الآن'),
          unitName: names('علبة'),
          stockTracked: !unkept.includes(item),
        },
      },
    ]),
  );

const sent = (poLineId: string, deliveredQty: number, acceptedQty: number) => ({
  poLineId,
  deliveredQty,
  acceptedQty,
});
/** A draft on Cairo's store, of the pens alone. */
const receipt = (over: object = {}): AdministrationGoodsReceiptDoc =>
  ({
    _id: id(RECEIPT),
    __v: 2,
    number: null,
    businessDate: null,
    status: 'draft',
    warehouseId: id(CAIRO),
    warehouse: { code: 'CAI-01', name: names('المخزن'), branchName: null },
    branchId: id(CAIRO_BRANCH),
    branch: { code: 'CAI', name: names('القاهرة') },
    purchaseOrderId: id(ORDER),
    purchaseOrderNumber: 'PO-2026-000004',
    purchaseOrderBranchId: id(BUYERS_BRANCH),
    supplierId: id('64a0000000000000000000f9'),
    supplier,
    currency: 'EGP',
    deliveryNoteNo: '4471/ب',
    notes: null,
    lines: [
      {
        _id: id('64a0000000000000000000aa'),
        poLineId: id(PENS),
        itemId: id(PEN),
        itemCode: 'ITM-00001',
        itemName: names('كما في أمر الشراء'),
        unitId: id(PIECE),
        unitName: names('قطعة'),
        qty: 7,
        acceptedQty: 5,
        rejectedQty: 2,
        reasonCode: 'damaged',
        reason: null,
        notes: null,
        returnedQty: 0,
        unitPriceMinor: 18_550,
        movedStock: null,
      },
    ],
    attachments: [],
    signedCopy: null,
    printCount: 0,
    lastPrintedAt: null,
    postedAt: null,
    postedByUserId: null,
    cancelledAt: null,
    cancelledByUserId: null,
    createdAt: new Date('2026-12-25T22:30:00.000Z'),
    createdBy: id(KEEPER),
    ...over,
  }) as unknown as AdministrationGoodsReceiptDoc;

/** What an act is refused with: its status and code, then each `field · code`. */
const refusal = async (act: Promise<unknown>): Promise<string[]> => {
  const thrown: unknown = await act.then(
    () => null,
    (err: unknown) => err,
  );
  if (!(thrown instanceof AppError)) throw new Error(`not refused: ${String(thrown)}`);
  return [
    `${String(thrown.httpStatus)} ${thrown.code}`,
    ...(thrown.details ?? []).map(({ field, code }) => `${field ?? ''} · ${code}`),
  ];
};
const BLOCKED = '422 ADMINISTRATION_TRANSITION_BLOCKED';

beforeEach(() => {
  vi.resetAllMocks();
  mocks.order.mockResolvedValue(order());
  mocks.store.mockImplementation(async (warehouseId: string) => store(warehouseId));
  mocks.items.mockResolvedValue(itemsNow());
  mocks.names.mockResolvedValue(new Map());
  mocks.findById.mockResolvedValue(receipt());
  mocks.create.mockImplementation(async (row: object) => row);
  mocks.updateById.mockImplementation(async () => receipt({ __v: 3 }));
  mocks.draftsAt.mockResolvedValue([]);
  mocks.withNote.mockResolvedValue([]);
  mocks.returns.mockResolvedValue(new Map());
});

describe('a create (P5 plan §4.2)', () => {
  const create = (
    over: Partial<Parameters<typeof service.create>[0]> = {},
    ctx: AuthContext = keeper(),
  ) =>
    service.create(
      { purchaseOrderId: ORDER, warehouseId: CAIRO, lines: [sent(PENS, 7, 5)], ...over },
      ctx,
    );

  it('stores what the order says of its lines, what the store is, and the figures as they were sent', async () => {
    await create({
      warehouseId: CAIRO.toUpperCase(),
      deliveryNoteNo: '4471/ب',
      lines: [
        sent(PAPER.toUpperCase(), 6, 6),
        { ...sent(PENS, 9, 0), reasonCode: 'offSpec', notes: 'الرف 2' },
      ],
    });
    expect(mocks.create).toHaveBeenCalledTimes(1);
    const [row, by] = mocks.create.mock.calls[0] as [AdministrationGoodsReceiptDoc, object];
    const line = {
      _id: expect.any(Types.ObjectId) as Types.ObjectId,
      itemCode: 'ITM-00001',
      itemName: names('كما في أمر الشراء'),
      unitId: id(PIECE),
      unitName: names('قطعة'),
      reason: null,
      returnedQty: 0,
      unitPriceMinor: 18_550,
      movedStock: null,
    };
    expect(row).toEqual({
      status: 'draft',
      warehouseId: id(CAIRO),
      warehouse: store(CAIRO).snap,
      branchId: id(CAIRO_BRANCH),
      branch: { code: 'CAI', name: names('القاهرة') },
      purchaseOrderId: id(ORDER),
      purchaseOrderNumber: 'PO-2026-000004',
      purchaseOrderBranchId: id(BUYERS_BRANCH),
      supplierId: id('64a0000000000000000000f9'),
      supplier,
      currency: 'EGP',
      deliveryNoteNo: '4471/ب',
      notes: null,
      lines: [
        {
          ...line,
          poLineId: id(PAPER),
          itemId: id(REAM),
          qty: 6,
          acceptedQty: 6,
          rejectedQty: 0,
          reasonCode: null,
          notes: null,
        },
        {
          ...line,
          poLineId: id(PENS),
          itemId: id(PEN),
          qty: 9,
          acceptedQty: 0,
          rejectedQty: 9,
          reasonCode: 'offSpec',
          notes: 'الرف 2',
        },
      ],
    });
    expect(by).toEqual({ by: KEEPER });
    expect(mocks.ready.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.create.mock.invocationCallOrder[0] ?? 0,
    );
    expect(mocks.created).toHaveBeenCalledWith(row);
  });

  it('answers an order that is unknown, and one that sends nothing where the key reaches, alike, and reads no store', async () => {
    const answers: unknown[] = [];
    // One not found, and one whose line names no store yet.
    const nowhere = ordered(PENS, PEN, { deliveryWarehouseId: null, deliveryBranchId: null });
    for (const found of [null, order({ lines: [nowhere] })]) {
      mocks.order.mockResolvedValueOnce(found);
      answers.push(await create().catch((err: unknown) => String(err)));
    }
    for (const ctx of [
      keeper({ branchId: BUYERS_BRANCH }),
      caller({ [VIEW]: 'organization' }),
      // A branch is written in by a key that covers it whole.
      caller({ [CREATE]: 'department' }, { departmentId: KEEPER }),
    ]) {
      answers.push(await create({}, ctx).catch((err: unknown) => String(err)));
    }
    expect(new Set(answers)).toEqual(new Set(['NotFoundError: purchase order not found']));
    expect(mocks.store).not.toHaveBeenCalled();
  });

  it('refuses a store that no line goes to, a draft with no line among them, before it asks whose store it is', async () => {
    mocks.order.mockResolvedValue(order({ status: 'closed' }));
    for (const lines of [[], [sent(PENS, 7, 5)]]) {
      expect(await refusal(create({ warehouseId: NOWHERE, lines }))).toEqual([
        BLOCKED,
        'warehouseId · otherWarehouse',
      ]);
    }
    expect(mocks.store).not.toHaveBeenCalled();
  });

  it('then a store the key does not reach, then one the top bar leaves out, each before the order is judged', async () => {
    mocks.order.mockResolvedValue(order({ status: 'closed' }));
    expect(await refusal(create({ warehouseId: GIZA }))).toEqual(['403 FORBIDDEN']);
    const company = (activeBranchId: string) =>
      caller({ [CREATE]: 'organization' }, { activeBranchId });
    // The order itself is found whatever the top bar has chosen, or this would read as one that is not.
    for (const chosen of [GIZA_BRANCH, BUYERS_BRANCH]) {
      expect(await refusal(create({}, company(chosen))), chosen).toEqual([
        '400 VALIDATION_FAILED',
        'branchId · OUT_OF_REACH',
      ]);
    }
    expect(await refusal(create({}, company(CAIRO_BRANCH)))).toEqual([
      BLOCKED,
      'purchaseOrderId · notReceivable',
    ]);
    expect(mocks.items).not.toHaveBeenCalled();
  });

  it('is on an issued order alone, though it sends no line', async () => {
    for (const status of ADMINISTRATION_PURCHASE_ORDER_STATUSES) {
      mocks.order.mockResolvedValue(order({ status }));
      if (PO_RECEIVABLE[status]) await create({ lines: [] });
      else {
        expect(await refusal(create({ lines: [] })), status).toEqual([
          BLOCKED,
          'purchaseOrderId · notReceivable',
        ]);
      }
    }
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it('is told every line the order refuses in one answer, before an item is read', async () => {
    const lines = [
      sent('64a0000000000000000000a9', 1, 1),
      sent(PENS, 7, 7),
      sent(PENS.toUpperCase(), 1, 1),
      sent(TONER, 1, 1),
    ];
    expect(await refusal(create({ lines }))).toEqual([
      BLOCKED,
      'lines.0.poLineId · unknownLine',
      'lines.1.acceptedQty · qtyTooLarge',
      'lines.2.poLineId · duplicateLine',
      'lines.3.poLineId · otherWarehouse',
    ]);
    expect(mocks.items).not.toHaveBeenCalled();
  });

  it('takes in no retired item, nor one that is no longer on file, named at its line’s place, and refuses none whole (OD-70 A)', async () => {
    mocks.items.mockResolvedValue(itemsNow([REAM]));
    expect(await refusal(create({ lines: [sent(PENS, 7, 5), sent(PAPER, 7, 5)] }))).toEqual([
      '422 ADMINISTRATION_REFERENCE_INACTIVE',
      'lines.1.itemId · inactive',
    ]);
    mocks.items.mockResolvedValue(new Map());
    expect(await refusal(create())).toEqual([
      '422 ADMINISTRATION_REFERENCE_INACTIVE',
      'lines.0.itemId · inactive',
    ]);
    expect(mocks.create).not.toHaveBeenCalled();
    await create({ lines: [sent(PENS, 7, 0)] });
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });
});

describe('an edit (P5 plan §4.2)', () => {
  type Sent = Omit<Parameters<typeof service.update>[1], 'version'>;
  const edit = (input: Sent, ctx: AuthContext = keeper()) =>
    service.update(RECEIPT, { version: 2, ...input }, ctx);
  /** What it stored. */
  const set = () => mocks.updateById.mock.calls[0]?.[1] as Record<string, unknown>;
  const REFRESHED = { warehouse: store(CAIRO).snap, branch: store(CAIRO).branch };

  it('writes what was sent and the store as it is called now, and leaves the rest alone, its lines too', async () => {
    await edit({ notes: 'وصلت على دفعتين' });
    expect(set()).toEqual({ ...REFRESHED, notes: 'وصلت على دفعتين' });
    expect(mocks.updateById.mock.calls[0]?.[2]).toEqual({
      by: KEEPER,
      version: 2,
      scope: expect.objectContaining({ scope: 'branch', branchId: CAIRO_BRANCH }) as object,
    });
    expect(mocks.edited).toHaveBeenCalledWith(receipt(), receipt({ __v: 3 }));
  });

  it('clears what it sends as null, and all its lines when it sends none', async () => {
    await edit({ deliveryNoteNo: null, notes: null, lines: [] });
    expect(set()).toEqual({ ...REFRESHED, deliveryNoteNo: null, notes: null, lines: [] });
  });

  it('keeps a line by the order’s, and gives a new one its own id', async () => {
    await edit({ lines: [sent(PAPER, 2, 2), sent(PENS.toUpperCase(), 6, 6)] });
    const [paper, pens] = set().lines as { _id: Types.ObjectId; acceptedQty: number }[];
    expect(pens).toMatchObject({ _id: id('64a0000000000000000000aa'), acceptedQty: 6 });
    expect(String(paper?._id)).not.toBe('64a0000000000000000000aa');
  });

  it('judges its lines as a create does, at the store the receipt is written on', async () => {
    expect(await refusal(edit({ lines: [sent(PENS, 7, 7), sent(TONER, 1, 1)] }))).toEqual([
      BLOCKED,
      'lines.0.acceptedQty · qtyTooLarge',
      'lines.1.poLineId · otherWarehouse',
    ]);
    mocks.items.mockResolvedValue(itemsNow([PEN]));
    expect(await refusal(edit({ lines: [sent(PENS, 7, 5)] }))).toEqual([
      '422 ADMINISTRATION_REFERENCE_INACTIVE',
      'lines.0.itemId · inactive',
    ]);
    expect(mocks.updateById).not.toHaveBeenCalled();
  });

  it('judges no line that it leaves out, though its order awaits less by now and its item has retired', async () => {
    mocks.order.mockResolvedValue(order({ lines: [ordered(PENS, PEN, { receivedQty: 9 })] }));
    mocks.items.mockResolvedValue(itemsNow([PEN]));
    await edit({ notes: 'ملاحظة' });
    expect(set()).toEqual({ ...REFRESHED, notes: 'ملاحظة' });
  });

  it('is written on a store that has retired since, as a create is: only the posting refuses one', async () => {
    mocks.store.mockImplementation(async (one: string) => ({ ...store(one), isActive: false }));
    await service.create(
      { purchaseOrderId: ORDER, warehouseId: CAIRO, lines: [sent(PENS, 7, 5)] },
      keeper(),
    );
    await edit({ notes: 'ملاحظة' });
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(mocks.updateById).toHaveBeenCalledTimes(1);
  });

  it('is refused once the order receives no more, though it sends no line', async () => {
    mocks.order.mockResolvedValue(order({ status: 'closed' }));
    for (const input of [{ notes: 'ملاحظة' }, { lines: [] }]) {
      expect(await refusal(edit(input))).toEqual([BLOCKED, 'purchaseOrderId · notReceivable']);
    }
    expect(mocks.updateById).not.toHaveBeenCalled();
  });
});

describe('a posting (P5 plan §7.7, §7.8)', () => {
  const SESSION = { its: 'session' };
  const KEEPS = '64a0000000000000000000f5';
  const post = (ctx: AuthContext = keeper(), version = 2) =>
    service.post(RECEIPT, { version }, ctx);
  const NOT_RECEIVABLE = [BLOCKED, 'purchaseOrderId · notReceivable'];
  const POSTED = ['422 ADMINISTRATION_INVALID_TRANSITION', 'status · posted'];
  const line = (over: object) => ({ ...receipt().lines[0], ...over });
  const PAPER_LINE = '64a0000000000000000000ab';
  const lines = [
    line({ movedStock: null }),
    line({ _id: id(PAPER_LINE), poLineId: id(PAPER), itemId: id(REAM), qty: 1, acceptedQty: 0 }),
  ];
  const nothingWritten = () => {
    for (const write of [mocks.ready, mocks.counter, mocks.rows, mocks.unit, mocks.posted])
      expect(write).not.toHaveBeenCalled();
  };

  beforeEach(() => {
    mocks.store.mockImplementation(async (one: string) => ({
      ...store(one),
      responsibleEmployeeId: id(KEEPS),
    }));
    mocks.keeperName.mockResolvedValue('هالة سمير');
    mocks.seq.mockResolvedValue(12);
    mocks.unit.mockImplementation((run: (session: object) => Promise<unknown>) => run(SESSION));
    mocks.findById.mockResolvedValue(receipt({ lines }));
    mocks.moveStatus.mockImplementation(async (_id: string, _head: object, set: object) =>
      receipt({ lines, __v: 3, ...set }),
    );
    mocks.receive.mockResolvedValue({
      order: order({ receiptStatus: 'partiallyReceived' }),
      closed: false,
      closedRequests: [],
    });
    mocks.legs.mockResolvedValue({
      posted: new Set(['64a0000000000000000000aa']),
      branches: [CAIRO_BRANCH],
    });
  });

  it('is refused in one order: not found, out of reach, ended, stale, the order’s approver, then what stops it', async () => {
    const stopped = order({ status: 'closed' });
    mocks.order.mockResolvedValue(stopped);
    const reader = caller({ [CREATE]: 'department' }, { departmentId: KEEPER, userId: APPROVER });
    const approver = keeper({ userId: APPROVER });
    mocks.findById.mockResolvedValue(null);
    expect(await refusal(post(reader, 9))).toEqual(['404 NOT_FOUND']);
    mocks.findById.mockResolvedValue(receipt({ status: 'posted' }));
    expect(await refusal(post(reader, 9))).toEqual(['403 FORBIDDEN']);
    expect(await refusal(post(approver, 9))).toEqual(POSTED);
    mocks.findById.mockResolvedValue(receipt());
    expect(await refusal(post(approver, 9))).toEqual(['409 STALE_DOCUMENT']);
    // Not one of them waited for the order.
    expect(mocks.order).not.toHaveBeenCalled();
    expect(await refusal(post(approver))).toEqual([
      '403 ADMINISTRATION_SEPARATION_OF_DUTIES',
      'actor · A2',
    ]);
    // Who refused it approved nothing.
    for (const ctx of [keeper(), keeper({ userId: REFUSER })]) {
      expect(await refusal(post(ctx))).toEqual(NOT_RECEIVABLE);
    }
    nothingWritten();
  });

  it('is told at once what its order refuses and what the draft lacks, each at its line', async () => {
    const faults = [
      line({ acceptedQty: 7, rejectedQty: 0, reasonCode: null }),
      line({ poLineId: id(TONER), reasonCode: null }),
      line({ poLineId: id(PAPER), reasonCode: 'other', reason: null }),
    ];
    mocks.findById.mockResolvedValue(receipt({ lines: faults }));
    const itsOwn = ['lines.1.reasonCode · missing', 'lines.2.reason · required'];
    expect(await refusal(post())).toEqual([
      BLOCKED,
      'lines.0.acceptedQty · qtyTooLarge',
      'lines.1.poLineId · otherWarehouse',
      ...itsOwn,
    ]);
    // An order that ended, and one that cannot be read, hide none of the draft's own.
    for (const found of [order({ status: 'closed' }), null]) {
      mocks.order.mockResolvedValue(found);
      expect(await refusal(post())).toEqual([...NOT_RECEIVABLE, ...itsOwn]);
    }
    mocks.order.mockResolvedValue(order());
    mocks.findById.mockResolvedValue(receipt({ lines: [] }));
    expect(await refusal(post())).toEqual([BLOCKED, 'lines · noLines']);
    nothingWritten();
  });

  it('writes the names of whoever posts and of the store’s keeper, and answers with what moved', async () => {
    const identity = { displayName: names('منى سالم') } as NonNullable<AuthContext['identity']>;
    const after = await post(keeper({ identity }));
    const year = String(after.businessDate?.getUTCFullYear());
    const at = after.postedAt;
    expect(mocks.moveStatus.mock.calls).toEqual([
      [
        RECEIPT,
        { version: 2, from: { draft: true, posted: false, cancelled: false } },
        {
          status: 'posted',
          number: `GRN-${year}-000012`,
          businessDate: expect.any(Date) as Date,
          postedAt: expect.any(Date) as Date,
          postedByUserId: id(KEEPER),
          postedByName: 'منى سالم',
          keeperEmployeeId: id(KEEPS),
          keeperName: 'هالة سمير',
        },
        KEEPER,
        expect.objectContaining({ scope: 'branch', branchId: CAIRO_BRANCH }),
        SESSION,
      ],
    ]);
    // Every line to its order, and to the ledger what was accepted alone, at the attempt's one instant.
    expect(mocks.receive.mock.calls).toEqual([
      [
        {
          purchaseOrderId: ORDER,
          warehouseId: CAIRO,
          lines: [
            { index: 0, poLineId: PENS, acceptedQty: 5 },
            { index: 1, poLineId: PAPER, acceptedQty: 0 },
          ],
        },
        { userId: KEEPER, at },
        SESSION,
      ],
    ]);
    const [legs, source, by, session] = mocks.legs.mock.calls[0] as unknown[];
    expect(legs).toEqual([expect.objectContaining({ qty: 5, unitCostMinor: 18_550 })]);
    expect(source).toMatchObject({ docType: 'goodsReceipt', docNumber: `GRN-${year}-000012` });
    expect([by, session]).toEqual([{ at, byUserId: id(KEEPER) }, SESSION]);
    expect(mocks.storeMovedStock.mock.calls).toEqual([
      [RECEIPT, new Set(['64a0000000000000000000aa']), SESSION],
    ]);
    expect(after.lines.map(({ movedStock }) => movedStock)).toEqual([true, false]);
    expect(mocks.posted).toHaveBeenCalledWith(receipt({ lines }), after, 'partiallyReceived');
    expect(mocks.announced).toHaveBeenCalledWith(after, 'partiallyReceived');
    expect(mocks.signalStock.mock.calls).toEqual([[CAIRO_BRANCH]]);
  });

  it('makes ready all that it writes in before its transaction opens, with a row of the stock for what it takes in alone, and what cannot be made ready stops it', async () => {
    const { businessDate } = await post();
    const series = `goodsReceipt:${String(businessDate?.getUTCFullYear())}`;
    expect(mocks.counter.mock.calls).toEqual([[series, 0]]);
    expect(mocks.seq.mock.calls).toEqual([[series, SESSION]]);
    expect(mocks.rows.mock.calls).toEqual([[[{ warehouseId: CAIRO, itemId: PEN }]]]);
    const waits = [mocks.ready, mocks.ordersReady, mocks.counter, mocks.stockReady, mocks.rows];
    const opened = mocks.unit.mock.invocationCallOrder[0] ?? 0;
    for (const wait of waits) {
      expect(wait).toHaveBeenCalledTimes(1);
      expect(wait.mock.invocationCallOrder[0]).toBeLessThan(opened);
    }
    for (const wait of waits) {
      const failed = new Error('it is not ready');
      wait.mockRejectedValueOnce(failed);
      await expect(post()).rejects.toBe(failed);
    }
    expect(mocks.unit).toHaveBeenCalledTimes(1);
  });

  it('refuses neither a retired store nor a retired item itself: the ledger does, and only of what moves', async () => {
    mocks.store.mockImplementation(async (one: string) => ({ ...store(one), isActive: false }));
    mocks.items.mockResolvedValue(itemsNow([PEN, REAM]));
    expect((await post()).status).toBe('posted');
  });

  it('is refused where its store is not on file, before it asks for a number', async () => {
    mocks.store.mockResolvedValue(null);
    expect(await refusal(post())).toEqual(['404 NOT_FOUND']);
    for (const write of [mocks.counter, mocks.rows, mocks.unit]) {
      expect(write).not.toHaveBeenCalled();
    }
  });

  it('writes no keeper’s name of a store that nobody keeps, and signals no stock where none moved', async () => {
    mocks.store.mockImplementation(async (one: string) => ({
      ...store(one),
      responsibleEmployeeId: null,
    }));
    mocks.keeperName.mockImplementation(async (keeps: unknown) => (keeps === null ? null : 'هالة'));
    mocks.legs.mockResolvedValue({ posted: new Set(), branches: [] });
    const after = await post();
    expect([after.keeperEmployeeId, after.keeperName]).toEqual([null, null]);
    expect(after.lines.map(({ movedStock }) => movedStock)).toEqual([false, false]);
    expect(mocks.signalStock).not.toHaveBeenCalled();
  });

  it('tells its order’s buyer of one that accepted nothing too', async () => {
    const refused = [line({ acceptedQty: 0 })];
    mocks.findById.mockResolvedValue(receipt({ lines: refused }));
    mocks.moveStatus.mockImplementation(async (_id: string, _head: object, set: object) =>
      receipt({ lines: refused, __v: 3, ...set }),
    );
    await post();
    expect(mocks.buyerTold.mock.calls).toEqual([[order({ receiptStatus: 'partiallyReceived' })]]);
  });

  it('…and one that another act overtook as it wrote is told why, and tells nobody', async () => {
    mocks.moveStatus.mockResolvedValue(null);
    for (const [found, told] of [
      [null, ['404 NOT_FOUND']],
      [receipt({ status: 'posted', __v: 3 }), POSTED],
      [receipt({ __v: 3 }), ['409 STALE_DOCUMENT']],
    ] as const) {
      mocks.findById.mockResolvedValueOnce(receipt()).mockResolvedValueOnce(found);
      expect(await refusal(post())).toEqual(told);
    }
    for (const told of [mocks.receive, mocks.legs, mocks.posted, mocks.buyerTold, mocks.announced])
      expect(told).not.toHaveBeenCalled();
  });

  it('throws what its order or the ledger refuses there as it was said, writes nothing after it, and tells nobody', async () => {
    const said = () => new AppError('ADMINISTRATION_TRANSITION_BLOCKED', 422, 'overtaken');
    const [ofOrder, ofStock] = [said(), said()];
    mocks.receive.mockRejectedValueOnce(ofOrder);
    await expect(post()).rejects.toBe(ofOrder);
    expect(mocks.legs).not.toHaveBeenCalled();
    mocks.legs.mockRejectedValueOnce(ofStock);
    await expect(post()).rejects.toBe(ofStock);
    expect(mocks.storeMovedStock).not.toHaveBeenCalled();
    const { posted, orderAudited, signalStock, announced, orderAnnounced } = mocks;
    const { buyerTold, requestersTold } = mocks;
    for (const told of [
      ...[posted, orderAudited, signalStock],
      ...[buyerTold, requestersTold, announced, orderAnnounced],
    ])
      expect(told).not.toHaveBeenCalled();
  });

  describe('that the database runs again', () => {
    // The last tenth of a second of the year, by Cairo's clock, and one after it.
    const [first, second] = ['2026-12-31T21:59:59.900Z', '2026-12-31T22:00:00.100Z'].map(
      (at) => new Date(at),
    ) as [Date, Date];
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'], now: first });
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it('takes a number and an instant afresh, of the year it began in, and tells the last attempt alone, once it is committed', async () => {
      const told: string[] = [];
      for (const [name, tells] of [
        ['its row', mocks.posted],
        ['its order’s rows', mocks.orderAudited],
        ['the stock', mocks.signalStock],
        ['its order’s buyer', mocks.buyerTold],
        ['its order’s requesters', mocks.requestersTold],
        ['its event', mocks.announced],
        ['its order’s events', mocks.orderAnnounced],
      ] as const) {
        tells.mockImplementation(() => void told.push(name));
      }
      mocks.unit.mockImplementation(async (run: (session: object) => Promise<unknown>) => {
        await run(SESSION);
        vi.setSystemTime(second);
        const last = await run(SESSION);
        told.push('committed');
        return last;
      });
      // Time passes in an attempt too: whoever reads the clock again after its start reads another instant.
      let taken = 11;
      mocks.seq.mockImplementation(async () => {
        vi.setSystemTime(Date.now() + 40);
        return ++taken;
      });
      const [undone, received] = ['notReceived', 'partiallyReceived'].map((receiptStatus) => ({
        order: order({ receiptStatus }),
        closed: false,
        closedRequests: [],
      }));
      mocks.receive.mockResolvedValueOnce(undone).mockResolvedValueOnce(received);

      // As a hand may type it: the contract takes A-F too.
      const after = await service.post(RECEIPT.toUpperCase(), { version: 2 }, keeper());
      expect(after).toMatchObject({
        number: 'GRN-2026-000013',
        businessDate: new Date('2026-12-31T00:00:00.000Z'),
        postedAt: second,
      });
      const instants = [first, second];
      expect(mocks.receive.mock.calls.map(([, by]) => (by as { at: Date }).at)).toEqual(instants);
      expect(mocks.legs.mock.calls.map(([, , by]) => (by as { at: Date }).at)).toEqual(instants);
      expect(told).toEqual([
        'committed',
        'its row',
        'its order’s rows',
        'the stock',
        'its order’s buyer',
        'its order’s requesters',
        'its event',
        'its order’s events',
      ]);
      expect(mocks.posted.mock.calls).toEqual([[receipt({ lines }), after, 'partiallyReceived']]);
      // Its order's row names it as the database spells it.
      expect(mocks.orderAudited.mock.calls).toEqual([
        [received, { id: RECEIPT, number: 'GRN-2026-000013' }],
      ]);
      // Of the order as the last attempt left it, and with what each line accepted, none of it too.
      expect(mocks.buyerTold.mock.calls).toEqual([[received?.order]]);
      expect(mocks.requestersTold.mock.calls).toEqual([
        [
          received?.order,
          [
            { index: 0, poLineId: PENS, acceptedQty: 5 },
            { index: 1, poLineId: PAPER, acceptedQty: 0 },
          ],
        ],
      ]);
      expect(mocks.announced.mock.calls).toEqual([[after, 'partiallyReceived']]);
      expect(mocks.orderAnnounced.mock.calls).toEqual([[received]]);
    });
  });
});

describe('a draft that another act takes between its own read and its order’s (P5 plan §7.7)', () => {
  // What that act left of the order: the goods all came by it, or enough of them that these are too many.
  const taken = [
    order({ status: 'closed' }),
    order({ lines: [ordered(PENS, PEN, { receivedQty: 8 })] }),
  ];
  const acts = {
    posting: () => service.post(RECEIPT, { version: 2 }, keeper()),
    edit: () =>
      service.update(RECEIPT, { version: 2, lines: [sent(PENS.toUpperCase(), 7, 5)] }, keeper()),
  };

  it.each(['posting', 'edit'] as const)(
    'its %s is told what became of the draft, and not what its order says after it',
    async (act) => {
      for (const found of taken) {
        mocks.order.mockResolvedValue(found);
        for (const [now, told] of [
          [
            receipt({ status: 'posted', __v: 3 }),
            ['422 ADMINISTRATION_INVALID_TRANSITION', 'status · posted'],
          ],
          [receipt({ __v: 3 }), ['409 STALE_DOCUMENT']],
          [null, ['404 NOT_FOUND']],
        ] as const) {
          mocks.findById.mockResolvedValueOnce(receipt()).mockResolvedValueOnce(now);
          expect(await refusal(acts[act]())).toEqual(told);
        }
        // Still the draft that was read: the order's own word is the reason.
        expect((await refusal(acts[act]()))[0]).toBe(BLOCKED);
      }
      expect(mocks.updateById).not.toHaveBeenCalled();
      expect(mocks.unit).not.toHaveBeenCalled();
    },
  );
});

it('an edit, a posting and a cancel load the receipt under the key that writes, and never under the one that reads', async () => {
  mocks.findById.mockResolvedValue(null);
  const reader = caller({ [VIEW]: 'organization' });
  for (const act of [
    service.update(RECEIPT, { version: 2, notes: null }, reader),
    service.post(RECEIPT, { version: 2 }, reader),
    service.cancel(RECEIPT, { version: 2 }, reader),
  ]) {
    expect(await refusal(act)).toEqual(['404 NOT_FOUND']);
  }
  const own = [RECEIPT, expect.objectContaining({ scope: 'own' })];
  expect(mocks.findById.mock.calls).toEqual([own, own, own]);
});

describe('an edit and a cancel, by the state they find (P5 plan §4.2)', () => {
  const acts = (version: number, ctx: AuthContext = keeper()) => [
    service.update(RECEIPT, { version, notes: null }, ctx),
    service.cancel(RECEIPT, { version }, ctx),
  ];

  it('are refused in one order: not found, out of reach, ended, then stale', async () => {
    const refusals = async (version: number, ctx?: AuthContext) =>
      Promise.all(acts(version, ctx).map(refusal));
    const twice = (told: string[]) => [told, told];
    mocks.findById.mockResolvedValue(null);
    expect(await refusals(9)).toEqual(twice(['404 NOT_FOUND']));
    // Its reader finds it, and the key that writes covers no whole branch.
    mocks.findById.mockResolvedValue(receipt({ status: 'posted' }));
    const reader = caller({ [CREATE]: 'department' }, { departmentId: KEEPER });
    expect(await refusals(9, reader)).toEqual(twice(['403 FORBIDDEN']));
    for (const status of ['posted', 'cancelled']) {
      mocks.findById.mockResolvedValue(receipt({ status }));
      expect(await refusals(9), status).toEqual(
        twice(['422 ADMINISTRATION_INVALID_TRANSITION', `status · ${status}`]),
      );
    }
    mocks.findById.mockResolvedValue(receipt());
    expect(await refusals(9)).toEqual(twice(['409 STALE_DOCUMENT']));
    expect(mocks.updateById).not.toHaveBeenCalled();
    expect(mocks.moveStatus).not.toHaveBeenCalled();
  });

  it('a cancel moves a draft alone, whatever became of its order, and says who and when', async () => {
    mocks.order.mockResolvedValue(order({ status: 'closed' }));
    const after = receipt({ status: 'cancelled', __v: 3 });
    mocks.moveStatus.mockResolvedValue(after);
    expect(await service.cancel(RECEIPT, { version: 2 }, keeper())).toBe(after);
    expect(mocks.moveStatus.mock.calls).toEqual([
      [
        RECEIPT,
        { version: 2, from: { draft: true, posted: false, cancelled: false } },
        {
          status: 'cancelled',
          cancelledAt: expect.any(Date) as Date,
          cancelledByUserId: id(KEEPER),
        },
        KEEPER,
        expect.objectContaining({ scope: 'branch', branchId: CAIRO_BRANCH }),
      ],
    ]);
    expect(mocks.cancelled).toHaveBeenCalledWith(receipt(), after);
    expect(mocks.order).not.toHaveBeenCalled();
  });

  it('…and one that another act overtook is told why, and leaves no trail', async () => {
    mocks.moveStatus.mockResolvedValue(null);
    for (const [found, told] of [
      [null, ['404 NOT_FOUND']],
      [
        receipt({ status: 'cancelled', __v: 3 }),
        ['422 ADMINISTRATION_INVALID_TRANSITION', 'status · cancelled'],
      ],
      [receipt({ __v: 3 }), ['409 STALE_DOCUMENT']],
    ] as const) {
      mocks.findById.mockResolvedValueOnce(receipt()).mockResolvedValueOnce(found);
      expect(await refusal(service.cancel(RECEIPT, { version: 2 }, keeper()))).toEqual(told);
    }
    expect(mocks.cancelled).not.toHaveBeenCalled();
  });
});

describe('the record (P5 plan §6.12)', () => {
  const ref = (over: object = {}) => ({
    _id: new Types.ObjectId(),
    number: null,
    status: 'draft',
    branchId: id(CAIRO_BRANCH),
    warehouseId: id(CAIRO),
    purchaseOrderId: id(ORDER),
    postedAt: null,
    createdAt: new Date('2026-12-25T22:30:00.000Z'),
    createdBy: id(APPROVER),
    warehouse: { code: 'CAI-01' },
    ...over,
  });
  const opened = (doc = receipt(), ctx = keeper()) => service.recordOf(doc, ctx);

  it('of a draft says what its order still awaits, the unit each item is counted in now, and when the goods were to come', async () => {
    const { order: now, units, otherDrafts, sameNoteReceipts } = await opened();
    expect(now?.status).toBe('issued');
    expect(now?.expectedDeliveryAt).toEqual(new Date('2026-12-30T00:00:00.000Z'));
    // Ten ordered, three received and one cancelled.
    expect(now?.toCome.get(PENS)).toBe(6);
    expect(units?.get(PEN)).toEqual({ unitId: BOX, unitName: names('علبة') });
    expect([otherDrafts, sameNoteReceipts]).toEqual([[], []]);
  });

  it('of a draft says whether a store keeps each line’s item now, in the one read of its items, and nothing of an item that is gone', async () => {
    const [line] = receipt().lines;
    // Of the item, whatever was accepted of it: here none.
    const doc = receipt({
      lines: [REAM, PEN, CARTRIDGE].map((item) => ({ ...line, itemId: id(item), acceptedQty: 0 })),
    });
    const items = itemsNow([PEN], [REAM]);
    items.delete(CARTRIDGE);
    mocks.items.mockResolvedValue(items);
    const record = { ...(await opened(doc)), scanStates: new Map(), signedCopyScan: null };
    const { lines } = toAdministrationGoodsReceiptDetailDto(doc, record, []);
    // Retired is not unkept: its posting is refused for that, and says so itself.
    expect(lines.map(({ stockTracked }) => stockTracked)).toEqual([false, true, null]);
    expect(mocks.items.mock.calls).toEqual([[[REAM, PEN, CARTRIDGE]]]);
  });

  it('awaits nothing of an order that receives no more', async () => {
    mocks.order.mockResolvedValue(order({ status: 'closed' }));
    const { order: now } = await opened();
    expect([now?.status, now?.toCome.get(PENS)]).toEqual(['closed', 0]);
  });

  it('may be posted by whoever did not approve the order, in any round of it: one who refused it may (A2)', async () => {
    const mayPost = async (userId: string) =>
      (await opened(receipt(), keeper({ userId }))).order?.mayPost;
    expect([await mayPost(KEEPER), await mayPost(APPROVER), await mayPost(REFUSER)]).toEqual([
      true,
      false,
      true,
    ]);
  });

  it('offers each reader the posting as that says, crossed with what became of the order, and its cancel whatever became of it', async () => {
    const reasons = async (userId: string) => {
      const ctx = keeper({ userId });
      const acts = service.actionsFor(receipt(), await opened(receipt(), ctx), ctx);
      return Object.fromEntries(acts.map(({ key, reason }) => [key, reason]));
    };
    const free = { edit: null, post: null, cancel: null };
    expect(await reasons(KEEPER)).toEqual(free);
    expect(await reasons(APPROVER)).toEqual({ ...free, post: 'separationOfDuties' });
    expect(await reasons(REFUSER)).toEqual(free);
    const ended = { edit: 'notReceivable', post: 'notReceivable', cancel: null };
    mocks.order.mockResolvedValue(order({ status: 'closed' }));
    expect(await reasons(KEEPER)).toEqual(ended);
    expect(await reasons(APPROVER)).toEqual({ ...ended, post: 'separationOfDuties' });
    // An order that cannot be read names nobody, and takes nothing.
    mocks.order.mockResolvedValue(null);
    expect(await reasons(APPROVER)).toEqual(ended);
  });

  it('names the other drafts of its own store, and never itself', async () => {
    const [itself, another, elsewhere] = [
      ref({ _id: id(RECEIPT) }),
      ref(),
      ref({ warehouseId: id(GIZA) }),
    ];
    mocks.draftsAt.mockResolvedValue([itself, another, elsewhere]);
    const { otherDrafts } = await opened();
    expect(mocks.draftsAt).toHaveBeenCalledWith([ORDER]);
    expect(otherDrafts).toEqual([{ id: String(another._id), writtenBy: null, day: '2026-12-26' }]);
  });

  it('names whatever came under the same note’s number, and opens what the reader’s `.view` finds alone', async () => {
    const [here, there] = [
      ref({ status: 'posted', number: 'GRN-2026-000007' }),
      ref({ branchId: id(GIZA_BRANCH), warehouseId: id(GIZA) }),
    ];
    mocks.withNote.mockResolvedValue([here, there]);
    mocks.names.mockResolvedValue(new Map([[APPROVER, { displayName: names('منى سمير') }]]));
    const { sameNoteReceipts } = await opened();
    expect(mocks.withNote).toHaveBeenCalledWith(receipt().supplierId, '4471/ب', id(RECEIPT));
    expect(sameNoteReceipts).toEqual([
      {
        opens: true,
        id: String(here._id),
        number: 'GRN-2026-000007',
        status: 'posted',
        writtenBy: names('منى سمير'),
        day: '2026-12-26',
      },
      { opens: false, id: null, number: null, status: 'draft', writtenBy: null, day: null },
    ]);
    // By the key that reads, not by the one that writes.
    const writer = caller({ [VIEW]: 'own', [CREATE]: 'organization' });
    const seen = (await opened(receipt(), writer)).sameNoteReceipts;
    expect(seen.map(({ opens }) => opens)).toEqual([false, false]);
    // The writers of all of them are asked at once.
    expect(mocks.names).toHaveBeenCalledTimes(2);
  });

  it('looks for no paper of a receipt that names none', async () => {
    await opened(receipt({ deliveryNoteNo: null }));
    expect(mocks.withNote).not.toHaveBeenCalled();
  });

  it('says none of it once the receipt has ended, and reads none of it: of a posted one, what is left to return', async () => {
    const ended = {
      ...{ order: null, units: null, stockTracked: null },
      ...{ otherDrafts: [], sameNoteReceipts: [] },
    };
    const cancelled = { ...ended, returnable: null, returns: [], showsPrices: false };
    expect(await opened(receipt({ status: 'cancelled' }))).toEqual(cancelled);
    expect(mocks.returns).not.toHaveBeenCalled();
    const [line] = receipt().lines;
    expect(await opened(receipt({ status: 'posted' }))).toEqual({
      ...ended,
      returnable: new Map([[String(line?._id), 5]]),
      returns: [],
      showsPrices: false,
    });
    for (const read of [mocks.order, mocks.items, mocks.draftsAt, mocks.withNote, mocks.names]) {
      expect(read).not.toHaveBeenCalled();
    }
  });

  it('of a posted one names its returns, wherever they were posted, and opens what the key of returns finds alone', async () => {
    const returned = (number: string, over: object = {}) => ({
      id: String(new Types.ObjectId()),
      number,
      postedAt: new Date('2026-12-25T22:30:00.000Z'),
      branchId: CAIRO_BRANCH,
      gaveBack: true,
      reasonCodes: ['damaged', 'damaged'],
      ...over,
    });
    const [first, second] = [
      returned('SRN-2026-000001', { gaveBack: false }),
      returned('SRN-2026-000002', { reasonCodes: ['entryError'], branchId: GIZA_BRANCH }),
    ];
    mocks.returns.mockResolvedValue(
      new Map([
        [RECEIPT, [first, second]],
        [ORDER, [returned('SRN-2026-000009')]],
      ]),
    );
    const doc = receipt({
      status: 'posted',
      lines: [{ ...receipt().lines[0], returnedQty: 4, movedStock: false }],
    });
    const RETURN_VIEW = 'administrationSupplierReturn.view';
    const seen = async (permissions: Record<string, DataScope>) => {
      const record = await opened(doc, caller({ [VIEW]: 'organization', ...permissions }));
      const dto = toAdministrationGoodsReceiptDetailDto(
        doc,
        { ...record, scanStates: new Map(), signedCopyScan: null },
        [],
      );
      // What is left is the receipt's own, whoever opens its returns.
      expect(dto.lines).toEqual([
        expect.objectContaining({ movedStock: false, returnedQty: 4, returnableQty: 1 }),
      ]);
      // What its posting did is its own word, and not repeated as what its item is now.
      expect(dto.lines[0]?.stockTracked).toBeNull();
      return dto.returns;
    };
    const named = [
      { number: 'SRN-2026-000001', gaveBack: false, entryError: false, reasons: ['damaged'] },
      { number: 'SRN-2026-000002', gaveBack: true, entryError: true, reasons: ['entryError'] },
    ].map((one) => ({ ...one, day: '2026-12-26' }));
    const told = (...ids: (string | null)[]) =>
      named.map((one, i) => ({ ...one, opens: ids[i] !== null, id: ids[i] }));
    expect(await seen({ [RETURN_VIEW]: 'organization' })).toEqual(told(first.id, second.id));
    expect(await seen({ [RETURN_VIEW]: 'branch' })).toEqual(told(first.id, null));
    expect(await seen({ 'administrationSupplierReturn.create': 'organization' })).toEqual(
      told(null, null),
    );
    expect(mocks.returns).toHaveBeenCalledWith([RECEIPT]);
  });

  it('of a posted one says what the order bought at, to whoever sees the order’s prices, which its buyer’s branch says and never its store’s (P5 plan §9.3)', async () => {
    const ORDER_VIEW = 'administrationPurchaseOrder.view';
    const prices = async (
      status: string,
      permissions: Record<string, DataScope>,
      over: Partial<AuthContext> = {},
    ) => {
      const doc = receipt({ status });
      const ctx = caller({ [VIEW]: 'organization', ...permissions }, over);
      const record = {
        ...(await opened(doc, ctx)),
        scanStates: new Map(),
        signedCopyScan: null,
      };
      const { currency, lines } = toAdministrationGoodsReceiptDetailDto(doc, record, []);
      return [currency, lines[0]?.unitPrice, lines[0]?.lineValue];
    };
    const none = [null, null, null];
    const inOrdersBranch = { branchId: BUYERS_BRANCH };
    // Of the seven that came, what the five accepted cost.
    const shown = ['EGP', 185.5, 927.5];
    expect(await prices('posted', { [ORDER_VIEW]: 'organization' })).toEqual(shown);
    expect(await prices('posted', { [ORDER_VIEW]: 'branch' }, inOrdersBranch)).toEqual(shown);
    expect(await prices('posted', { [ORDER_VIEW]: 'branch' }), 'the store’s branch').toEqual(none);
    expect(
      await prices('posted', { 'administrationPurchaseOrder.approve': 'organization' }),
    ).toEqual(none);
    expect(await prices('posted', { [CREATE]: 'organization' }), 'its keeper').toEqual(none);
    // Before it is posted, and where it never was, there is nothing bought to say a price of.
    for (const status of ['draft', 'cancelled']) {
      expect(await prices(status, { [ORDER_VIEW]: 'organization' }), status).toEqual(none);
    }
  });

  it('of a posted one says each line’s value to the piaster, and a price of nought and one of a line refused whole as they are', async () => {
    const [line] = receipt().lines;
    const doc = receipt({
      status: 'posted',
      lines: [
        [18_555, 3],
        // An offer may ask nothing for an item: that is its price, and not one that is withheld.
        [0, 5],
        [18_550, 0],
      ].map(([unitPriceMinor, acceptedQty]) => ({ ...line, unitPriceMinor, acceptedQty })),
    });
    const ctx = caller({
      [VIEW]: 'organization',
      'administrationPurchaseOrder.view': 'organization',
    });
    const record = { ...(await opened(doc, ctx)), scanStates: new Map(), signedCopyScan: null };
    const { currency, lines } = toAdministrationGoodsReceiptDetailDto(doc, record, []);
    expect(currency).toBe('EGP');
    expect(lines.map(({ unitPrice, lineValue }) => [unitPrice, lineValue])).toEqual([
      [185.55, 556.65],
      [0, 0],
      [185.5, 0],
    ]);
  });

  it('fails where its returns cannot be read: goods that went back are never told as still there', async () => {
    mocks.returns.mockRejectedValue(new Error('the read failed'));
    await expect(opened(receipt({ status: 'posted' }))).rejects.toThrow('the read failed');
  });

  it('offers what its status allows to the key that writes there, and to a reader without it nothing', async () => {
    const offered = async (doc: AdministrationGoodsReceiptDoc, ctx: AuthContext) =>
      service
        .actionsFor(doc, await opened(doc, ctx), ctx)
        .map(({ key, enabled }) => [key, enabled]);
    expect(await offered(receipt(), keeper())).toEqual([
      ['edit', true],
      ['post', true],
      ['cancel', true],
    ]);
    expect(await offered(receipt({ branchId: id(GIZA_BRANCH) }), keeper())).toEqual([
      ['edit', false],
      ['post', false],
      ['cancel', false],
    ]);
    expect(await offered(receipt(), caller({ [VIEW]: 'organization' }))).toEqual([]);
    expect(await offered(receipt({ status: 'posted' }), keeper())).toEqual([['signedCopy', true]]);
    // A return of it is under another key, and reaches where that one does.
    const returns = caller({ 'administrationSupplierReturn.create': 'branch' });
    expect(await offered(receipt({ status: 'posted' }), returns)).toEqual([['return', true]]);
    const elsewhere = receipt({ status: 'posted', branchId: id(GIZA_BRANCH) });
    expect(await offered(elsewhere, returns)).toEqual([['return', false]]);
  });

  it('leaves whole, and says no price to a keeper: a draft with its order’s, and one that has ended with none of it', async () => {
    const paper = id('64a0000000000000000000ee');
    const leaves = async (doc: AdministrationGoodsReceiptDoc) =>
      toAdministrationGoodsReceiptDetailDto(
        doc,
        {
          ...(await opened(doc)),
          scanStates: new Map([[String(paper), 'clean' as const]]),
          signedCopyScan: 'pending',
        },
        [],
      );
    const at = '2026-12-26T08:00:00.000Z';
    const attachments = [
      {
        attachmentId: id('64a0000000000000000000ed'),
        fileId: paper,
        categoryKey: 'administration-delivery-documents',
        label: 'إذن التسليم',
        fileName: 'إذن.pdf',
        mime: 'application/pdf',
        size: 3,
        addedByUserId: id(KEEPER),
        addedAt: new Date(at),
      },
    ];
    const draft = {
      id: RECEIPT,
      number: null,
      status: 'draft',
      warehouse: { warehouseId: CAIRO, code: 'CAI-01', name: names('المخزن'), branchName: null },
      branchId: CAIRO_BRANCH,
      branchName: names('القاهرة'),
      purchaseOrderId: ORDER,
      purchaseOrderNumber: 'PO-2026-000004',
      supplier: {
        supplierId: '64a0000000000000000000f9',
        code: 'SUP-00001',
        name: names('النور'),
      },
      deliveryNoteNo: '4471/ب',
      lineCount: 1,
      hasRejected: true,
      postedAt: null,
      createdByUserId: KEEPER,
      createdAt: '2026-12-25T22:30:00.000Z',
      version: 2,
      businessDate: null,
      notes: null,
      currency: null,
      lines: [
        {
          lineId: '64a0000000000000000000aa',
          poLineId: PENS,
          itemId: PEN,
          itemCode: 'ITM-00001',
          itemName: names('كما في أمر الشراء'),
          unitId: PIECE,
          unitName: names('قطعة'),
          deliveredQty: 7,
          acceptedQty: 5,
          rejectedQty: 2,
          reasonCode: 'damaged',
          reason: null,
          notes: null,
          toComeQty: 6,
          unitNow: { unitId: BOX, unitName: names('علبة') },
          stockTracked: true,
          movedStock: null,
          returnedQty: null,
          returnableQty: null,
          unitPrice: null,
          lineValue: null,
        },
      ],
      purchaseOrderStatus: 'issued',
      expectedDeliveryAt: '2026-12-30',
      mayPost: true,
      otherDrafts: [],
      sameNoteReceipts: [],
      returns: [],
      attachments: [
        {
          attachmentId: '64a0000000000000000000ed',
          categoryKey: 'administration-delivery-documents',
          label: 'إذن التسليم',
          fileName: 'إذن.pdf',
          mime: 'application/pdf',
          size: 3,
          addedByUserId: KEEPER,
          addedAt: at,
          scanStatus: 'clean',
        },
      ],
      signedCopy: null,
      printCount: 0,
      lastPrintedAt: null,
      postedByUserId: null,
      cancelledAt: null,
      cancelledByUserId: null,
      availableActions: [],
    };
    expect(await leaves(receipt({ attachments }))).toEqual(draft);
    const ended = {
      ...draft,
      lines: draft.lines.map((line) => ({
        ...line,
        ...{ toComeQty: null, unitNow: null, stockTracked: null },
      })),
      purchaseOrderStatus: null,
      expectedDeliveryAt: null,
      mayPost: null,
    };
    const copy = {
      fileId: '64a0000000000000000000ef',
      fileName: 'إذن موقّع.pdf',
      mime: 'application/pdf',
      size: 5,
    };
    const cancelled = { cancelledAt: new Date(at), cancelledByUserId: id(APPROVER) };
    expect(await leaves(receipt({ attachments, status: 'cancelled', ...cancelled }))).toEqual({
      ...ended,
      status: 'cancelled',
      cancelledAt: at,
      cancelledByUserId: APPROVER,
    });
    const posted = {
      number: 'GRN-2026-000007',
      businessDate: new Date('2026-12-26T00:00:00.000Z'),
      postedAt: new Date(at),
      postedByUserId: id(KEEPER),
      signedCopy: { ...copy, fileId: id(copy.fileId), uploadedAt: new Date(at) },
      printCount: 2,
      lastPrintedAt: new Date('2026-12-27T09:30:00.000Z'),
    };
    expect(await leaves(receipt({ attachments, status: 'posted', ...posted }))).toEqual({
      ...ended,
      // What it says of its returns instead: nothing went back of the five that it accepted.
      lines: ended.lines.map((line) => ({ ...line, returnedQty: 0, returnableQty: 5 })),
      status: 'posted',
      number: 'GRN-2026-000007',
      businessDate: '2026-12-26',
      postedAt: at,
      postedByUserId: KEEPER,
      signedCopy: { ...copy, uploadedAt: at, scanStatus: 'pending' },
      printCount: 2,
      lastPrintedAt: '2026-12-27T09:30:00.000Z',
    });
  });
});

describe('the register (P5 plan §4.1)', () => {
  /** The filter and the reach a query is read with. */
  const asked = async (
    query: Partial<Parameters<typeof service.list>[0]>,
    ctx: AuthContext = keeper(),
  ) => {
    await service.list({ page: 1, pageSize: 25, ...query }, ctx);
    return mocks.list.mock.lastCall?.[0] as {
      filter: Record<string, unknown>;
      scope: object;
    };
  };

  it('is paged newest first, by when each was begun', async () => {
    expect(await asked({ page: 3, pageSize: 50 })).toMatchObject({
      filter: {},
      page: 3,
      pageSize: 50,
      sortBy: 'createdAt',
      sortDir: 'desc',
    });
  });

  it('is asked under the reader’s `.view`, by each filter at its own field, a line’s item among them', async () => {
    const { filter, scope } = await asked({
      status: ['draft', 'posted'],
      warehouseId: CAIRO,
      supplierId: GIZA,
      purchaseOrderId: ORDER,
      itemId: PEN,
    });
    expect(filter).toEqual({
      status: { $in: ['draft', 'posted'] },
      warehouseId: id(CAIRO),
      supplierId: id(GIZA),
      purchaseOrderId: id(ORDER),
      'lines.itemId': id(PEN),
    });
    expect(scope).toMatchObject({ scope: 'branch', branchId: CAIRO_BRANCH });
    expect((await asked({}, caller({ [CREATE]: 'organization' }))).scope).toMatchObject({
      scope: 'own',
    });
  });

  it('reads a day as Cairo’s, of the posting, both ends included', async () => {
    const { filter } = await asked({ from: '2026-12-01', to: '2026-12-24' });
    expect(filter).toEqual({
      postedAt: {
        $gte: new Date('2026-11-30T22:00:00.000Z'),
        $lt: new Date('2026-12-24T22:00:00.000Z'),
      },
    });
  });

  it('searches the start of the receipt’s number, of the order’s and of the note’s, as it was typed', async () => {
    const { filter } = await asked({ search: 'po-2026' });
    const clauses = filter.$or as Record<string, RegExp>[];
    expect(clauses.map((clause) => Object.keys(clause))).toEqual([
      ['number'],
      ['purchaseOrderNumber'],
      ['deliveryNoteNo'],
    ]);
    for (const clause of clauses) {
      const [start] = Object.values(clause);
      expect(start?.test('PO-2026-000004')).toBe(true);
      expect(start?.test('GRN PO-2026-000004')).toBe(false);
    }
    // A sign of a pattern is a letter like another: `.*` finds a note that says so, and no other.
    const typed = (await asked({ search: '44.*' })).filter.$or as { deliveryNoteNo: RegExp }[];
    const note = typed.at(-1)?.deliveryNoteNo;
    expect([note?.test('4471/ب'), note?.test('44.*/ب')]).toEqual([false, true]);
    expect((await asked({ search: '' })).filter).toEqual({});
  });
});

describe('the register’s file (P5 plan §8.3)', () => {
  const ORDER_VIEW = 'administrationPurchaseOrder.view';

  it('holds what the register’s own filters find, in the scope of `.export`, whatever `.view` reaches', async () => {
    mocks.toExport.mockReturnValue('the cursor');
    const query = {
      status: ['posted' as const],
      warehouseId: CAIRO,
      supplierId: GIZA,
      purchaseOrderId: ORDER,
      itemId: PEN,
      from: '2026-12-01',
      to: '2026-12-24',
      search: 'po-2026',
    };
    await service.list({ page: 1, pageSize: 25, ...query }, keeper());
    const { filter } = mocks.list.mock.lastCall?.[0] as { filter: Record<string, unknown> };
    expect(Object.keys(filter)).toHaveLength(7);

    const near = caller({ [VIEW]: 'organization', [EXPORT]: 'branch' });
    const file = service.toExport(query, near);
    // Nothing is read until its rows are wanted: a HEAD request wants none.
    expect(mocks.toExport).not.toHaveBeenCalled();
    expect(file.cursor()).toBe('the cursor');
    expect(mocks.toExport.mock.lastCall).toEqual([
      filter,
      expect.objectContaining({ scope: 'branch', branchId: CAIRO_BRANCH }),
    ]);

    // The top bar narrows a file as it does a list; and the other key opens none, whoever let it by.
    const reach = (ctx: AuthContext) => {
      service.toExport({}, ctx).cursor();
      return mocks.toExport.mock.lastCall;
    };
    expect(reach(caller({ [EXPORT]: 'organization' }, { activeBranchId: GIZA_BRANCH }))).toEqual([
      {},
      expect.objectContaining({ scope: 'branch', branchId: GIZA_BRANCH }),
    ]);
    expect(reach(caller({ [VIEW]: 'organization' }))?.[1]).toMatchObject({ scope: 'own' });
  });

  it('says a price by the orders’ `.view` alone, of the branches it reads: to one who lacks it there is no column (P5 plan §9.3)', () => {
    const sees = (permissions: Record<string, DataScope>, over: Partial<AuthContext> = {}) => {
      const { seesPricesOf } = service.toExport(
        {},
        caller({ [EXPORT]: 'organization', ...permissions }, over),
      );
      return (
        seesPricesOf && [BUYERS_BRANCH, CAIRO_BRANCH].map((branch) => seesPricesOf(id(branch)))
      );
    };
    expect(sees({ [ORDER_VIEW]: 'organization' })).toEqual([true, true]);
    expect(sees({ [ORDER_VIEW]: 'branch' })).toEqual([false, true]);
    expect(sees({ [ORDER_VIEW]: 'own' })).toEqual([false, false]);
    // With a branch chosen in the top bar, of its orders alone, as on a receipt's record.
    expect(sees({ [ORDER_VIEW]: 'organization' }, { activeBranchId: CAIRO_BRANCH })).toEqual([
      false,
      true,
    ]);
    expect(sees({})).toBeNull();
    expect(sees({ 'administrationPurchaseOrder.approve': 'organization' })).toBeNull();
    expect(sees({ [VIEW]: 'organization', [CREATE]: 'organization' })).toBeNull();
  });
});
