// What the returns' service answers and hands to its repository (P5 plan §4.2, §6.12), over mocked reads:
// each refusal of a create before the next thing is read, what a draft stores of its receipt and of what
// was sent, what an edit leaves alone, what a posting is refused for, writes and tells, why an act that
// missed is refused, what the record says beside the return and who sees a price on it, whom its form is
// for, and what the register is asked. The receipts' own rules are the real ones. The same acts run through
// their routes, on a real database, in the four `administration-supplier-return*.spec.ts` suites.
import {
  ADMINISTRATION_POSTING_STATUSES,
  type AdministrationSupplierReturnReason,
  type DataScope,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError, ConflictError, InternalError } from '../../../../shared/errors';
import type { AuthContext } from '../../../../shared/types';
import type { AdministrationGoodsReceiptDoc } from '../goods-receipts/index';
import type { AdministrationSupplierReturnDoc } from './supplier-return.model';

const mocks = vi.hoisted(() => ({
  within: vi.fn(),
  receipt: vi.fn(),
  store: vi.fn(),
  ready: vi.fn(),
  create: vi.fn(),
  updateById: vi.fn(),
  moveStatus: vi.fn(),
  findById: vi.fn(),
  list: vi.fn(),
  created: vi.fn(),
  edited: vi.fn(),
  cancelled: vi.fn(),
  posted: vi.fn(),
  storeGaveBack: vi.fn(),
  highestNumber: vi.fn(),
  ensureCounter: vi.fn(),
  nextNumber: vi.fn(),
  nameOfKeeper: vi.fn(),
  receiptsReady: vi.fn(),
  takeBack: vi.fn(),
  signalReceipt: vi.fn(),
  ordersReady: vi.fn(),
  giveBack: vi.fn(),
  orderTold: vi.fn(),
  buyerTold: vi.fn(),
  requestersTold: vi.fn(),
  stockReady: vi.fn(),
  ensureRows: vi.fn(),
  postLegs: vi.fn(),
  signalStock: vi.fn(),
  belowMin: vi.fn(),
  announced: vi.fn(),
  hook: vi.fn(),
  unitOfWork: vi.fn(),
}));
vi.mock('../../../../platform/kernel/unit-of-work', () => ({ unitOfWork: mocks.unitOfWork }));
vi.mock('../../shared/counter.model', () => ({
  ensureCounter: mocks.ensureCounter,
  nextNumber: mocks.nextNumber,
}));
vi.mock('../../shared/test-hooks', () => ({ runAdministrationHook: mocks.hook }));
vi.mock('./supplier-return-events', () => ({ announceSupplierReturnPosted: mocks.announced }));
vi.mock('./supplier-return-notices', () => ({ notifyBuyerReturned: mocks.buyerTold }));
vi.mock('./supplier-return.repository', () => ({
  administrationSupplierReturnRepository: {
    highestNumber: mocks.highestNumber,
    storeGaveBack: mocks.storeGaveBack,
    ensureCollection: mocks.ready,
    create: mocks.create,
    updateById: mocks.updateById,
    moveStatus: mocks.moveStatus,
    findById: mocks.findById,
    list: mocks.list,
  },
}));
vi.mock('./supplier-return-audit', () => ({
  auditSupplierReturnCreated: mocks.created,
  auditSupplierReturnEdited: mocks.edited,
  auditSupplierReturnCancelled: mocks.cancelled,
  auditSupplierReturnPosted: mocks.posted,
}));
vi.mock('../goods-receipts/index', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  goodsReceiptWithin: mocks.within,
  goodsReceiptForReturn: mocks.receipt,
  goodsReceiptsReady: mocks.receiptsReady,
  takeBackReturned: mocks.takeBack,
  signalGoodsReceipt: mocks.signalReceipt,
}));
vi.mock('../stock/index', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  stockReady: mocks.stockReady,
  ensureStockRows: mocks.ensureRows,
  postStockLegs: mocks.postLegs,
  signalStock: mocks.signalStock,
  announceItemsBelowMin: mocks.belowMin,
}));
vi.mock('../../people/index', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  administrationPeopleService: { nameOfKeeper: mocks.nameOfKeeper },
}));
vi.mock('../../procurement/purchase-orders/index', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  purchaseOrdersReady: mocks.ordersReady,
  giveBackReceivedLines: mocks.giveBack,
  auditReceivedLinesGivenBack: mocks.orderTold,
  notifyRequestersGivenBack: mocks.requestersTold,
}));
vi.mock('../warehouses/index', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  warehouseToFileOn: mocks.store,
}));

const { administrationSupplierReturnService: service } = await import('./supplier-return.service');
const { toAdministrationSupplierReturnDetailDto } = await import('../../administration.mappers');

const VIEW = 'administrationSupplierReturn.view';
const CREATE = 'administrationSupplierReturn.create';
const ORDER_VIEW = 'administrationPurchaseOrder.view';
const id = (hex: string) => new Types.ObjectId(hex);
const [CAIRO_BRANCH, GIZA_BRANCH, BUYERS_BRANCH] = [
  '64a0000000000000000000b1',
  '64a0000000000000000000b2',
  '64a0000000000000000000b3',
];
const CAIRO = '64a0000000000000000000d1';
const [PENS, PAPER, TONER] = [
  '64a0000000000000000000a1',
  '64a0000000000000000000a2',
  '64a0000000000000000000a3',
];
const [ORDER, RECEIPT, RETURN] = [
  '64a0000000000000000000f1',
  '64a0000000000000000000f2',
  '64a0000000000000000000f3',
];
const SUPPLIER = '64a0000000000000000000f9';
const PIECE = '64a0000000000000000000e1';
const KEPT_LINE = '64a0000000000000000000aa';
const KEEPER = '64a000000000000000000011';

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
const supplier = {
  code: 'SUP-00001',
  name: names('النور'),
  taxNumber: null,
  commercialRegistry: null,
  address: null,
};
/** A line that took in seven, of which two went back since. */
const received = (line: string, over: object = {}) => ({
  _id: id(line),
  poLineId: id(`${line.slice(0, 22)}ee`),
  itemId: id(`${line.slice(0, 22)}ff`),
  itemCode: 'ITM-00001',
  itemName: names('كما في إذن الإضافة'),
  unitId: id(PIECE),
  unitName: names('قطعة'),
  qty: 9,
  acceptedQty: 7,
  rejectedQty: 2,
  reasonCode: 'damaged',
  reason: null,
  notes: null,
  returnedQty: 2,
  unitPriceMinor: 18_550,
  movedStock: true,
  ...over,
});
/** Posted at Cairo's store, on an order that another branch bought. */
const receipt = (over: object = {}): AdministrationGoodsReceiptDoc =>
  ({
    _id: id(RECEIPT),
    number: 'GRN-2026-000007',
    status: 'posted',
    warehouseId: id(CAIRO),
    warehouse: { code: 'CAI-01', name: names('كما كان يسمى'), branchName: null },
    branchId: id(CAIRO_BRANCH),
    purchaseOrderId: id(ORDER),
    purchaseOrderNumber: 'PO-2026-000004',
    purchaseOrderBranchId: id(BUYERS_BRANCH),
    supplierId: id(SUPPLIER),
    supplier,
    currency: 'EGP',
    lines: [received(PENS), received(PAPER, { movedStock: false }), received(TONER)],
    ...over,
  }) as unknown as AdministrationGoodsReceiptDoc;
const STORE = {
  warehouseId: id(CAIRO),
  branchId: id(CAIRO_BRANCH),
  branch: { code: 'CAI', name: names('القاهرة') },
  snap: { code: 'CAI-01', name: names('المخزن كما يسمى الآن'), branchName: names('القاهرة') },
  isActive: true,
  responsibleEmployeeId: id('64a000000000000000000012'),
};

const sent = (
  grnLineId: string,
  qty: number,
  reasonCode: AdministrationSupplierReturnReason = 'damaged',
) => ({ grnLineId, qty, reasonCode });
/** What a line stores of the receipt's, whatever was sent beside it. */
const copied = (line: string, over: object = {}) => ({
  _id: expect.any(Types.ObjectId) as Types.ObjectId,
  grnLineId: id(line),
  poLineId: id(`${line.slice(0, 22)}ee`),
  itemId: id(`${line.slice(0, 22)}ff`),
  itemCode: 'ITM-00001',
  itemName: names('كما في إذن الإضافة'),
  unitId: id(PIECE),
  unitName: names('قطعة'),
  reason: null,
  notes: null,
  unitPriceMinor: 18_550,
  movedStock: true,
  ...over,
});
/** A draft that gives back three of the pens. */
const supplierReturn = (over: object = {}): AdministrationSupplierReturnDoc =>
  ({
    _id: id(RETURN),
    __v: 2,
    number: null,
    businessDate: null,
    status: 'draft',
    warehouseId: id(CAIRO),
    warehouse: { code: 'CAI-01', name: names('المخزن'), branchName: null },
    branchId: id(CAIRO_BRANCH),
    branch: { code: 'CAI', name: names('القاهرة') },
    goodsReceiptId: id(RECEIPT),
    goodsReceiptNumber: 'GRN-2026-000007',
    purchaseOrderId: id(ORDER),
    purchaseOrderNumber: 'PO-2026-000004',
    purchaseOrderBranchId: id(BUYERS_BRANCH),
    supplierId: id(SUPPLIER),
    supplier,
    currency: 'EGP',
    notes: null,
    lines: [{ ...copied(PENS), _id: id(KEPT_LINE), qty: 3, reasonCode: 'damaged' }],
    attachments: [],
    signedCopy: null,
    gaveBack: null,
    postedAt: null,
    postedByUserId: null,
    cancelledAt: null,
    cancelledByUserId: null,
    createdAt: new Date('2026-12-25T22:30:00.000Z'),
    createdBy: id(KEEPER),
    ...over,
  }) as unknown as AdministrationSupplierReturnDoc;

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
  mocks.within.mockResolvedValue(receipt());
  mocks.receipt.mockResolvedValue(receipt());
  mocks.store.mockResolvedValue(STORE);
  mocks.findById.mockResolvedValue(supplierReturn());
  mocks.create.mockImplementation(async (row: object) => row);
  mocks.updateById.mockImplementation(async () => supplierReturn({ __v: 3 }));
});

describe('a create (P5 plan §4.2)', () => {
  const create = (
    over: Partial<Parameters<typeof service.create>[0]> = {},
    ctx: AuthContext = keeper(),
  ) => service.create({ goodsReceiptId: RECEIPT, lines: [sent(PENS, 3)], ...over }, ctx);

  it('stores what the receipt says of itself and of its lines, what the store is, and what was sent', async () => {
    await create({
      notes: 'أُعيد مع مندوب المورد',
      lines: [
        sent(PAPER.toUpperCase(), 5, 'expired'),
        { ...sent(PENS, 1, 'other'), reason: 'لون غير المتفق عليه', notes: 'الرف 2' },
      ],
    });
    expect(mocks.create).toHaveBeenCalledTimes(1);
    const [row, by] = mocks.create.mock.calls[0] as [AdministrationSupplierReturnDoc, object];
    expect(row).toEqual({
      status: 'draft',
      warehouseId: id(CAIRO),
      warehouse: STORE.snap,
      branchId: id(CAIRO_BRANCH),
      branch: STORE.branch,
      goodsReceiptId: id(RECEIPT),
      goodsReceiptNumber: 'GRN-2026-000007',
      purchaseOrderId: id(ORDER),
      purchaseOrderNumber: 'PO-2026-000004',
      purchaseOrderBranchId: id(BUYERS_BRANCH),
      supplierId: id(SUPPLIER),
      supplier,
      currency: 'EGP',
      notes: 'أُعيد مع مندوب المورد',
      lines: [
        copied(PAPER, { qty: 5, reasonCode: 'expired', movedStock: false }),
        copied(PENS, {
          qty: 1,
          reasonCode: 'other',
          reason: 'لون غير المتفق عليه',
          notes: 'الرف 2',
        }),
      ],
    });
    expect(by).toEqual({ by: KEEPER });
    expect(mocks.ready.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.create.mock.invocationCallOrder[0] ?? 0,
    );
    expect(mocks.created).toHaveBeenCalledWith(row);
  });

  it('looks for the receipt under the returns’ own key, and answers one that it does not find as unknown', async () => {
    mocks.within.mockResolvedValue(null);
    // The receipts' own key, over the whole company, lends this one nothing.
    const reader = caller({ 'administrationGoodsReceipt.view': 'organization' });
    const chosen = caller({ [CREATE]: 'organization' }, { activeBranchId: GIZA_BRANCH });
    for (const ctx of [keeper(), reader, chosen]) {
      expect(await refusal(create({}, ctx))).toEqual(['404 NOT_FOUND']);
    }
    expect(mocks.within.mock.calls).toEqual([
      [RECEIPT, expect.objectContaining({ scope: 'branch', branchId: CAIRO_BRANCH })],
      [RECEIPT, expect.objectContaining({ scope: 'own' })],
      [RECEIPT, expect.objectContaining({ scope: 'branch', branchId: GIZA_BRANCH })],
    ]);
    expect(mocks.store).not.toHaveBeenCalled();
  });

  it('then a branch that the key does not cover whole, then one the top bar leaves out, each before the receipt is judged', async () => {
    mocks.within.mockResolvedValue(receipt({ status: 'draft' }));
    const department = caller({ [CREATE]: 'department' }, { departmentId: KEEPER });
    expect(await refusal(create({}, department))).toEqual(['403 FORBIDDEN']);
    const company = (activeBranchId: string) =>
      caller({ [CREATE]: 'organization' }, { activeBranchId });
    expect(await refusal(create({}, company(GIZA_BRANCH)))).toEqual([
      '400 VALIDATION_FAILED',
      'branchId · OUT_OF_REACH',
    ]);
    expect(await refusal(create({}, company(CAIRO_BRANCH)))).toEqual([
      BLOCKED,
      'goodsReceiptId · notPosted',
    ]);
  });

  it('is on a posted receipt alone, though it sends no line, and of another says that one thing', async () => {
    for (const status of ADMINISTRATION_POSTING_STATUSES) {
      mocks.within.mockResolvedValue(receipt({ status }));
      for (const lines of [[], [sent(PENS, 99), sent(PENS, 1, 'entryError')]]) {
        if (status === 'posted') continue;
        expect(await refusal(create({ lines })), status).toEqual([
          BLOCKED,
          'goodsReceiptId · notPosted',
        ]);
      }
    }
    mocks.within.mockResolvedValue(receipt());
    await create({ lines: [] });
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it('is told everything its receipt refuses and it refuses itself in one answer, and stores nothing', async () => {
    const lines = [
      sent('64a0000000000000000000a9', 1),
      // Seven came and two went back: five are left.
      sent(PENS, 6),
      sent(PENS.toUpperCase(), 1),
      sent(TONER, 5, 'entryError'),
    ];
    const act = create({ lines });
    expect(await refusal(act)).toEqual([
      BLOCKED,
      'lines.0.grnLineId · unknownLine',
      'lines.1.qty · qtyTooLarge',
      'lines.2.grnLineId · duplicateLine',
      'lines.3.reasonCode · mixed',
    ]);
    await expect(act).rejects.toMatchObject({
      details: expect.arrayContaining([
        expect.objectContaining({ code: 'qtyTooLarge', message: '5' }),
      ]) as unknown,
    });
    expect(mocks.create).not.toHaveBeenCalled();
    await create({ lines: [sent(PENS, 5)] });
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it('is written on a store that has retired since: what came in may go back', async () => {
    mocks.store.mockResolvedValue({ ...STORE, isActive: false });
    await create();
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it('is our own fault of a receipt that does not say whether a line moved stock, and stores nothing', async () => {
    mocks.within.mockResolvedValue(receipt({ lines: [received(PENS, { movedStock: null })] }));
    await expect(create()).rejects.toBeInstanceOf(InternalError);
    expect(mocks.create).not.toHaveBeenCalled();
  });
});

describe('an edit (P5 plan §4.2)', () => {
  type Sent = Omit<Parameters<typeof service.update>[1], 'version'>;
  const edit = (input: Sent, ctx: AuthContext = keeper()) =>
    service.update(RETURN, { version: 2, ...input }, ctx);
  /** What it stored. */
  const set = () => mocks.updateById.mock.calls[0]?.[1] as Record<string, unknown>;
  const REFRESHED = { warehouse: STORE.snap, branch: STORE.branch };

  it('writes what was sent and the store as it is called now, and leaves the rest alone, its lines too', async () => {
    await edit({ notes: 'أُعيد مع مندوب المورد' });
    expect(set()).toEqual({ ...REFRESHED, notes: 'أُعيد مع مندوب المورد' });
    expect(mocks.updateById.mock.calls[0]?.[2]).toEqual({
      by: KEEPER,
      version: 2,
      scope: expect.objectContaining({ scope: 'branch', branchId: CAIRO_BRANCH }) as object,
    });
    expect(mocks.edited).toHaveBeenCalledWith(supplierReturn(), supplierReturn({ __v: 3 }));
  });

  it('clears what it sends as null, and all its lines when it sends none', async () => {
    await edit({ notes: null, lines: [] });
    expect(set()).toEqual({ ...REFRESHED, notes: null, lines: [] });
  });

  it('keeps a line by the receipt’s, gives a new one its own id, and leaves the notes it was not sent', async () => {
    await edit({ lines: [sent(PAPER, 2), sent(PENS.toUpperCase(), 1)] });
    expect(Object.keys(set()).sort()).toEqual(['branch', 'lines', 'warehouse']);
    const [paper, pens] = set().lines as { _id: Types.ObjectId; qty: number }[];
    expect(pens).toMatchObject({ _id: id(KEPT_LINE), qty: 1 });
    expect(String(paper?._id)).not.toBe(KEPT_LINE);
  });

  it('judges its lines as a create does, on the receipt as it stands now', async () => {
    // Another return took all but one of the pens meanwhile.
    mocks.receipt.mockResolvedValue(receipt({ lines: [received(PENS, { returnedQty: 6 })] }));
    const lines = [sent(PENS, 3), sent(TONER, 1, 'entryError')];
    expect(await refusal(edit({ lines }))).toEqual([
      BLOCKED,
      'lines.0.qty · qtyTooLarge',
      'lines.1.grnLineId · unknownLine',
      'lines.1.reasonCode · mixed',
    ]);
    expect(mocks.receipt).toHaveBeenCalledWith(RECEIPT);
    expect(mocks.updateById).not.toHaveBeenCalled();
  });

  it('judges no line that it leaves out, though less is left of its receipt by now', async () => {
    mocks.receipt.mockResolvedValue(receipt({ lines: [received(PENS, { returnedQty: 7 })] }));
    await edit({ notes: 'ملاحظة' });
    expect(set()).toEqual({ ...REFRESHED, notes: 'ملاحظة' });
  });
});

describe('an edit, a posting and a cancel, by the state they find (P5 plan §4.2)', () => {
  const acts = (version: number, ctx: AuthContext = keeper()) => [
    service.update(RETURN, { version, notes: null }, ctx),
    service.post(RETURN, { version }, ctx),
    service.cancel(RETURN, { version }, ctx),
  ];

  it('are refused in one order: not found, out of reach, ended, then stale', async () => {
    const refusals = async (version: number, ctx?: AuthContext) =>
      Promise.all(acts(version, ctx).map(refusal));
    const each = (told: string[]) => [told, told, told];
    mocks.findById.mockResolvedValue(null);
    expect(await refusals(9)).toEqual(each(['404 NOT_FOUND']));
    // It is found, and the key that writes covers no whole branch.
    mocks.findById.mockResolvedValue(supplierReturn({ status: 'posted' }));
    const department = caller({ [CREATE]: 'department' }, { departmentId: KEEPER });
    expect(await refusals(9, department)).toEqual(each(['403 FORBIDDEN']));
    for (const status of ['posted', 'cancelled']) {
      mocks.findById.mockResolvedValue(supplierReturn({ status }));
      expect(await refusals(9), status).toEqual(
        each(['422 ADMINISTRATION_INVALID_TRANSITION', `status · ${status}`]),
      );
    }
    mocks.findById.mockResolvedValue(supplierReturn());
    expect(await refusals(9)).toEqual(each(['409 STALE_DOCUMENT']));
    // Each before its receipt is read at all.
    for (const next of [mocks.updateById, mocks.moveStatus, mocks.receipt]) {
      expect(next).not.toHaveBeenCalled();
    }
  });

  it('are loaded under the key that writes, and never under the one that reads', async () => {
    const reader = caller({ [VIEW]: 'organization' });
    mocks.findById.mockResolvedValue(null);
    await Promise.all(acts(2, reader).map(refusal));
    const asked = [RETURN, expect.objectContaining({ scope: 'own' })];
    expect(mocks.findById.mock.calls).toEqual([asked, asked, asked]);
  });

  it('a cancel moves a draft alone, whatever became of its receipt, and says who and when', async () => {
    const after = supplierReturn({ status: 'cancelled', __v: 3 });
    mocks.moveStatus.mockResolvedValue(after);
    expect(await service.cancel(RETURN, { version: 2 }, keeper())).toBe(after);
    expect(mocks.moveStatus.mock.calls).toEqual([
      [
        RETURN,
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
    expect(mocks.cancelled).toHaveBeenCalledWith(supplierReturn(), after);
    expect(mocks.receipt).not.toHaveBeenCalled();
  });

  it('…and one that another act overtook is told why, and leaves no trail', async () => {
    mocks.moveStatus.mockResolvedValue(null);
    for (const [found, told] of [
      [null, ['404 NOT_FOUND']],
      [
        supplierReturn({ status: 'cancelled', __v: 3 }),
        ['422 ADMINISTRATION_INVALID_TRANSITION', 'status · cancelled'],
      ],
      [supplierReturn({ __v: 3 }), ['409 STALE_DOCUMENT']],
    ] as const) {
      mocks.findById.mockResolvedValueOnce(supplierReturn()).mockResolvedValueOnce(found);
      expect(await refusal(service.cancel(RETURN, { version: 2 }, keeper()))).toEqual(told);
    }
    expect(mocks.cancelled).not.toHaveBeenCalled();
  });
});

describe('a posting (P5 plan §7.7, §7.9)', () => {
  const SESSION = { its: 'transaction' };
  const NUMBER = 'SRN-2026-000042';
  const [AT, INSIDE] = [
    new Date('2026-12-26T08:00:00.000Z'),
    expect.objectContaining({ scope: 'branch', branchId: CAIRO_BRANCH }) as object,
  ];
  const [BY, KEPT_BY] = [id(KEEPER), STORE.responsibleEmployeeId];
  /** The pens, which moved stock when they came, and the paper, which moved none. */
  const lines = [
    { ...copied(PAPER, { movedStock: false }), qty: 1, reasonCode: 'expired' },
    { ...copied(PENS), _id: id(KEPT_LINE), qty: 3, reasonCode: 'damaged' },
  ];
  const draft = () => supplierReturn({ lines });
  const given = (over: object = {}) => ({
    order: { number: 'PO-2026-000003' },
    gaveBack: true,
    reopened: false,
    sources: [],
    ...over,
  });
  const CROSSED = [{ itemCode: 'ITM-00001' }];
  const goods = [
    { grnLineId: PAPER, poLineId: `${PAPER.slice(0, 22)}ee`, qty: 1 },
    { grnLineId: PENS, poLineId: `${PENS.slice(0, 22)}ee`, qty: 3 },
  ];
  const ctx = (over: Partial<AuthContext> = {}) =>
    keeper({
      identity: { displayName: names(' أمين المخزن ') } as NonNullable<AuthContext['identity']>,
      ...over,
    });
  const post = (who: AuthContext = ctx()) => service.post(RETURN, { version: 2 }, who);

  beforeEach(() => {
    vi.useFakeTimers({ now: AT, toFake: ['Date'] });
    mocks.findById.mockImplementation(async () => draft());
    mocks.unitOfWork.mockImplementation(async (work: (session: object) => Promise<unknown>) =>
      work(SESSION),
    );
    mocks.highestNumber.mockResolvedValue(41);
    mocks.nextNumber.mockResolvedValue(42);
    mocks.nameOfKeeper.mockResolvedValue('نبيل حسن');
    mocks.moveStatus.mockImplementation(async (_id, _move, set: object) => ({
      ...draft(),
      ...set,
      __v: 3,
    }));
    mocks.takeBack.mockResolvedValue(receipt());
    mocks.giveBack.mockResolvedValue(given());
    mocks.postLegs.mockResolvedValue({
      branches: [CAIRO_BRANCH],
      crossed: CROSSED,
      posted: new Set(),
    });
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  /** That nothing was written, and nobody told. */
  const silent = (): void => {
    for (const next of [mocks.posted, mocks.orderTold, mocks.signalStock, mocks.signalReceipt]) {
      expect(next).not.toHaveBeenCalled();
    }
    for (const next of [
      ...[mocks.buyerTold, mocks.requestersTold],
      ...[mocks.announced, mocks.belowMin],
    ]) {
      expect(next).not.toHaveBeenCalled();
    }
  };

  it('writes its number, its day and the two names of it, and answers with what its order got', async () => {
    const after = await post();
    expect(mocks.moveStatus.mock.calls).toEqual([
      [
        RETURN,
        { version: 2, from: { draft: true, posted: false, cancelled: false } },
        {
          status: 'posted',
          number: NUMBER,
          businessDate: new Date('2026-12-26T00:00:00.000Z'),
          postedAt: AT,
          postedByUserId: BY,
          postedByName: 'أمين المخزن',
          keeperEmployeeId: KEPT_BY,
          keeperName: 'نبيل حسن',
        },
        KEEPER,
        INSIDE,
        SESSION,
      ],
    ]);
    // The row that step wrote says null of it; the answer does not.
    expect(after).toMatchObject({ status: 'posted', number: NUMBER, gaveBack: true });
    expect(mocks.storeGaveBack.mock.calls).toEqual([[RETURN, true, SESSION]]);
    expect(mocks.ensureCounter.mock.calls).toEqual([['supplierReturn:2026', 41]]);
    expect(mocks.nextNumber.mock.calls).toEqual([['supplierReturn:2026', SESSION]]);
    expect(mocks.nameOfKeeper).toHaveBeenCalledWith(KEPT_BY);
  });

  it('takes the number and the day of Cairo’s calendar, in the first hours of its year too', async () => {
    vi.setSystemTime(new Date('2026-12-31T22:30:00.000Z'));
    await post();
    expect(mocks.nextNumber.mock.calls).toEqual([['supplierReturn:2027', SESSION]]);
    expect(mocks.moveStatus.mock.calls[0]?.[2]).toMatchObject({
      number: 'SRN-2027-000042',
      businessDate: new Date('2027-01-01T00:00:00.000Z'),
      postedAt: new Date('2026-12-31T22:30:00.000Z'),
    });
  });

  it('names no keeper of a store that has none, not even in use, and nobody whose session says no name', async () => {
    mocks.store.mockResolvedValue({ ...STORE, isActive: false, responsibleEmployeeId: null });
    mocks.nameOfKeeper.mockResolvedValue(null);
    await post(keeper());
    expect(mocks.moveStatus.mock.calls[0]?.[2]).toMatchObject({
      ...{ postedByUserId: BY, postedByName: null, keeperEmployeeId: null, keeperName: null },
    });
  });

  it('keeps the id of a keeper whom the directory no longer names, beside no name', async () => {
    mocks.nameOfKeeper.mockResolvedValue(null);
    await post();
    expect(mocks.moveStatus.mock.calls[0]?.[2]).toMatchObject({
      ...{ keeperEmployeeId: KEPT_BY, keeperName: null },
    });
  });

  it('gives every line back to its receipt and its order, and to the stock what came into it, at one instant and in one transaction', async () => {
    await post();
    const act = { userId: KEEPER, at: AT };
    expect(mocks.takeBack.mock.calls).toEqual([[RECEIPT, goods, act, SESSION]]);
    expect(mocks.giveBack.mock.calls).toEqual([
      [{ purchaseOrderId: ORDER, lines: goods, entryError: false }, act, SESSION],
    ]);
    expect(mocks.ensureRows.mock.calls).toEqual([
      [[{ warehouseId: CAIRO, itemId: `${PENS.slice(0, 22)}ff` }]],
    ]);
    expect(mocks.postLegs.mock.calls).toEqual([
      [
        [expect.objectContaining({ index: 1, lineId: id(KEPT_LINE), qty: 3 })],
        { docType: 'supplierReturn', docId: id(RETURN), docNumber: NUMBER },
        { at: AT, byUserId: BY },
        SESSION,
      ],
    ]);
  });

  it('is an entry error to its order where each of its lines is one', async () => {
    mocks.findById.mockResolvedValue(
      supplierReturn({ lines: lines.map((line) => ({ ...line, reasonCode: 'entryError' })) }),
    );
    mocks.moveStatus.mockImplementation(async (_id, _move, set: object) => ({
      ...supplierReturn({ lines: lines.map((line) => ({ ...line, reasonCode: 'entryError' })) }),
      ...set,
    }));
    await post();
    expect(mocks.giveBack.mock.calls[0]?.[0]).toMatchObject({ entryError: true });
  });

  it('tells all of it after its commit: its row, its order, its rooms, its order’s people, its event, and last what is running out', async () => {
    const back = given({ sources: [{ poLineId: 'x' }] });
    mocks.giveBack.mockResolvedValue(back);
    // The URL may spell the id in capitals: the order's trail names the return as it is stored.
    expect(RETURN.toUpperCase()).not.toBe(RETURN);
    const after = await service.post(RETURN.toUpperCase(), { version: 2 }, ctx());
    expect(mocks.posted.mock.calls).toEqual([[draft(), after, back.sources]]);
    expect(mocks.orderTold.mock.calls).toEqual([[back, { id: RETURN, number: NUMBER }]]);
    expect(mocks.signalStock.mock.calls).toEqual([[CAIRO_BRANCH]]);
    expect(mocks.signalReceipt.mock.calls).toEqual([[RECEIPT, CAIRO_BRANCH]]);
    expect(mocks.buyerTold.mock.calls).toEqual([[back.order]]);
    expect(mocks.requestersTold.mock.calls).toEqual([[back]]);
    expect(mocks.announced.mock.calls).toEqual([[after]]);
    const { posted, orderTold, signalReceipt, buyerTold, requestersTold, announced } = mocks;
    const turns = [posted, orderTold, signalReceipt, buyerTold, requestersTold, announced].map(
      ({ mock }) => mock.invocationCallOrder[0] ?? 0,
    );
    expect(turns).toEqual([...turns].sort((a, b) => a - b));
    expect(mocks.belowMin.mock.calls).toEqual([
      [
        { warehouseId: id(CAIRO), code: 'CAI-01', branchId: id(CAIRO_BRANCH) },
        { docType: 'supplierReturn', docId: id(RETURN), docNumber: NUMBER },
        CROSSED,
      ],
    ]);
    // Nothing of the stock where nothing moved; its order and its receipt are told of it all the same, though
    // the order got nothing back either.
    mocks.postLegs.mockResolvedValue({ branches: [], crossed: [], posted: new Set() });
    mocks.giveBack.mockResolvedValue(given({ gaveBack: false }));
    await post();
    expect(mocks.signalStock).toHaveBeenCalledTimes(1);
    for (const told of [mocks.orderTold, mocks.signalReceipt]) {
      expect(told).toHaveBeenCalledTimes(2);
    }
  });

  it('tells its order of it, and its buyer, though it gave nothing back to it: that order’s page names its returns', async () => {
    const none = given({ gaveBack: false });
    mocks.giveBack.mockResolvedValue(none);
    expect((await post()).gaveBack).toBe(false);
    expect(mocks.orderTold.mock.calls).toEqual([[none, { id: RETURN, number: NUMBER }]]);
    expect(mocks.buyerTold.mock.calls).toEqual([[none.order]]);
    // And the other rooms as any other posting does.
    expect(mocks.signalStock.mock.calls).toEqual([[CAIRO_BRANCH]]);
    expect(mocks.signalReceipt.mock.calls).toEqual([[RECEIPT, CAIRO_BRANCH]]);
  });

  it('one whose transaction the database runs again answers with the attempt that stood, and tells once', async () => {
    mocks.unitOfWork.mockImplementation(async (work: (session: object) => Promise<unknown>) => {
      await work(SESSION);
      return work(SESSION);
    });
    mocks.nextNumber.mockResolvedValueOnce(42).mockResolvedValueOnce(43);
    mocks.giveBack.mockResolvedValueOnce(given()).mockResolvedValueOnce(given({ gaveBack: false }));
    const after = await post();
    expect(after).toMatchObject({ number: 'SRN-2026-000043', gaveBack: false });
    for (const told of [
      ...[mocks.posted, mocks.orderTold, mocks.signalStock, mocks.signalReceipt],
      ...[mocks.buyerTold, mocks.requestersTold],
    ]) {
      expect(told).toHaveBeenCalledTimes(1);
    }
    expect(mocks.posted).toHaveBeenCalledWith(draft(), after, []);
    expect(mocks.announced.mock.calls).toEqual([[after]]);
    expect(mocks.belowMin).toHaveBeenCalledTimes(1);
  });

  it('is refused by its lines and its receipt at once, before anything is waited for', async () => {
    const other = { ...lines[0], reasonCode: 'other', reason: null };
    mocks.findById.mockResolvedValue(supplierReturn({ lines: [other, { ...lines[1], qty: 6 }] }));
    expect(await refusal(post())).toEqual([
      BLOCKED,
      'lines.0.reason · required',
      'lines.1.qty · qtyTooLarge',
    ]);
    mocks.findById.mockResolvedValue(supplierReturn({ lines: [] }));
    expect(await refusal(post())).toEqual([BLOCKED, 'lines · noLines']);
    expect(mocks.ensureCounter).not.toHaveBeenCalled();
    expect(mocks.unitOfWork).not.toHaveBeenCalled();
    silent();
  });

  it('a second press hears that the return is posted, not that its lines ask for what its twin took', async () => {
    const nothingLeft = receipt({ lines: [received(PENS, { returnedQty: 7 })] });
    mocks.receipt.mockResolvedValue(nothingLeft);
    for (const [now, told] of [
      [
        supplierReturn({ status: 'posted', __v: 3 }),
        ['422 ADMINISTRATION_INVALID_TRANSITION', 'status · posted'],
      ],
      [supplierReturn({ __v: 3 }), ['409 STALE_DOCUMENT']],
      [null, ['404 NOT_FOUND']],
      // The draft that it was: the lines are the answer.
      [supplierReturn(), [BLOCKED, 'lines.0.qty · qtyTooLarge']],
    ] as const) {
      mocks.findById.mockReset();
      mocks.findById.mockResolvedValueOnce(supplierReturn()).mockResolvedValueOnce(now);
      expect(await refusal(post())).toEqual(told);
      expect(mocks.findById.mock.calls).toEqual([
        [RETURN, INSIDE],
        [RETURN, INSIDE],
      ]);
    }
    expect(mocks.unitOfWork).not.toHaveBeenCalled();
  });

  it('one that another act overtook is told what became of it, and touches neither its receipt nor its order', async () => {
    mocks.moveStatus.mockResolvedValue(null);
    for (const [now, told] of [
      [
        supplierReturn({ status: 'posted', __v: 3 }),
        ['422 ADMINISTRATION_INVALID_TRANSITION', 'status · posted'],
      ],
      [supplierReturn({ __v: 3 }), ['409 STALE_DOCUMENT']],
      [null, ['404 NOT_FOUND']],
    ] as const) {
      mocks.findById.mockResolvedValueOnce(draft()).mockResolvedValueOnce(now);
      expect(await refusal(post())).toEqual(told);
    }
    for (const next of [mocks.takeBack, mocks.giveBack, mocks.postLegs, mocks.storeGaveBack]) {
      expect(next).not.toHaveBeenCalled();
    }
    silent();
  });

  it('a receipt that has no room any more says what is left, read again in the transaction; one that has room is our own fault', async () => {
    mocks.takeBack.mockResolvedValue(null);
    mocks.receipt
      .mockResolvedValueOnce(receipt())
      .mockResolvedValueOnce(
        receipt({ lines: [received(PAPER), received(PENS, { returnedQty: 6 })] }),
      );
    const act = post();
    expect(await refusal(act)).toEqual([BLOCKED, 'lines.1.qty · qtyTooLarge']);
    await expect(act).rejects.toMatchObject({ details: [{ message: '1' }] });
    expect(mocks.receipt.mock.calls).toEqual([
      [RECEIPT, undefined],
      [RECEIPT, SESSION],
    ]);
    await expect(post()).rejects.toBeInstanceOf(InternalError);
    expect(mocks.giveBack).not.toHaveBeenCalled();
    silent();
  });

  it('throws on whatever its order or the ledger refuses, stores nothing after it, and tells nobody', async () => {
    const short = new ConflictError('the stock row of this item is not ready yet, try again');
    mocks.postLegs.mockRejectedValueOnce(short);
    await expect(post()).rejects.toBe(short);
    mocks.giveBack.mockRejectedValueOnce(short);
    await expect(post()).rejects.toBe(short);
    expect(mocks.postLegs).toHaveBeenCalledTimes(1);
    expect(mocks.storeGaveBack).not.toHaveBeenCalled();
    silent();
  });
});

describe('the record (P5 plan §6.12)', () => {
  const posted = {
    status: 'posted',
    number: 'SRN-2026-000001',
    businessDate: new Date('2026-12-26T00:00:00.000Z'),
    postedAt: new Date('2026-12-26T08:00:00.000Z'),
    postedByUserId: id(KEEPER),
    gaveBack: false,
  };
  const cancelled = {
    status: 'cancelled',
    cancelledAt: new Date('2026-12-26T08:00:00.000Z'),
    cancelledByUserId: id(KEEPER),
  };
  /** Whoever opens the return and, over `branchId`, the orders. */
  const buyer = (branchId: string) => caller({ [ORDER_VIEW]: 'branch' }, { branchId });

  it('of a draft says what is left of its receipt’s lines now, whoever reads it, and of one that ended reads nothing', async () => {
    const { returnable } = await service.recordOf(supplierReturn(), caller({}));
    expect(returnable).toEqual(
      new Map([
        [PENS, 5],
        [PAPER, 5],
        [TONER, 5],
      ]),
    );
    expect(mocks.receipt.mock.calls).toEqual([[RECEIPT]]);
    for (const ended of [posted, cancelled]) {
      const record = await service.recordOf(supplierReturn(ended), keeper());
      expect(record.returnable, ended.status).toBeNull();
    }
    expect(mocks.receipt).toHaveBeenCalledTimes(1);
  });

  it('shows a price on a posted one alone, to whoever opens its order by the buyer’s branch, and never by the store’s (OD-73 A)', async () => {
    const shows = async (over: object, ctx: AuthContext) =>
      (await service.recordOf(supplierReturn(over), ctx)).showsPrices;
    expect(await shows(posted, buyer(BUYERS_BRANCH))).toBe(true);
    expect(await shows(posted, buyer(CAIRO_BRANCH)), 'the store’s branch').toBe(false);
    expect(await shows(posted, keeper({ branchId: BUYERS_BRANCH })), 'no key of orders').toBe(
      false,
    );
    const company = caller({ [ORDER_VIEW]: 'organization' });
    for (const over of [{}, cancelled]) expect(await shows(over, company)).toBe(false);
    expect(await shows(posted, company)).toBe(true);
    const elsewhere = caller({ [ORDER_VIEW]: 'organization' }, { activeBranchId: CAIRO_BRANCH });
    expect(await shows(posted, elsewhere), 'the top bar').toBe(false);
  });

  it('offers what its status allows to the key that writes there, and to a reader without it nothing', () => {
    const offered = (doc: AdministrationSupplierReturnDoc, ctx: AuthContext) =>
      service.actionsFor(doc, ctx).map(({ key, enabled }) => [key, enabled]);
    expect(offered(supplierReturn(), keeper())).toEqual([
      ['edit', true],
      ['post', true],
      ['cancel', true],
    ]);
    expect(offered(supplierReturn({ branchId: id(GIZA_BRANCH) }), keeper())).toEqual([
      ['edit', false],
      ['post', false],
      ['cancel', false],
    ]);
    expect(offered(supplierReturn(), caller({ [VIEW]: 'organization' }))).toEqual([]);
    // Once it is posted its form is left, for whoever reads it, a department's reader too; and the signed
    // copy of it, for whoever writes there.
    expect(offered(supplierReturn(posted), keeper())).toEqual([
      ['print', true],
      ['signedCopy', true],
    ]);
    expect(offered(supplierReturn(posted), caller({ [VIEW]: 'department' }))).toEqual([
      ['print', true],
    ]);
    expect(offered(supplierReturn(posted), caller({ [CREATE]: 'organization' }))).toEqual([
      ['signedCopy', true],
    ]);
  });

  it('prints the form of a posted one to whoever finds it, a department’s reader too, and writes nothing', async () => {
    const keeperName = 'أمين المخزن';
    mocks.findById.mockResolvedValue(supplierReturn({ ...posted, keeperName, postedByName: null }));
    const paper = await service.print(RETURN, caller({ [VIEW]: 'department' }));
    expect([paper.number, paper.keeperName]).toEqual(['SRN-2026-000001', keeperName]);
    // Found under the key that reads, whatever other key the reader holds.
    mocks.findById.mockClear();
    await service.print(RETURN, caller({ [VIEW]: 'branch', [CREATE]: 'organization' }));
    expect(mocks.findById.mock.calls).toMatchObject([[RETURN, { scope: 'branch' }]]);
    for (const write of [mocks.ready, mocks.create, mocks.updateById, mocks.moveStatus]) {
      expect(write).not.toHaveBeenCalled();
    }
  });

  it('has no form of a draft nor of a cancelled one, and none of a return that is not found', async () => {
    for (const over of [{}, cancelled]) {
      mocks.findById.mockResolvedValue(supplierReturn(over));
      expect(await refusal(service.print(RETURN, keeper()))).toEqual([
        BLOCKED,
        'status · notAvailable',
      ]);
    }
    mocks.findById.mockResolvedValue(null);
    expect(await refusal(service.print(RETURN, keeper()))).toEqual(['404 NOT_FOUND']);
  });

  it('leaves whole, a draft with what is left to return and no price, and a posted one with its price and none of the first', async () => {
    const photo = id('64a0000000000000000000ee');
    const leaves = async (over: object, ctx: AuthContext) => {
      const doc = supplierReturn(over);
      const record = await service.recordOf(doc, ctx);
      const scanStates = new Map([[String(photo), 'clean' as const]]);
      const read = { ...record, scanStates, signedCopyScan: 'pending' as const };
      return toAdministrationSupplierReturnDetailDto(doc, read, []);
    };
    const at = '2026-12-26T08:00:00.000Z';
    const attachments = [
      {
        attachmentId: id('64a0000000000000000000ed'),
        fileId: photo,
        categoryKey: 'administration-evidence',
        label: 'صورة العبوة التالفة',
        fileName: 'صورة.jpg',
        mime: 'image/jpeg',
        size: 3,
        addedByUserId: id(KEEPER),
        addedAt: new Date(at),
      },
    ];
    const line = {
      lineId: KEPT_LINE,
      grnLineId: PENS,
      poLineId: `${PENS.slice(0, 22)}ee`,
      itemId: `${PENS.slice(0, 22)}ff`,
      itemCode: 'ITM-00001',
      itemName: names('كما في إذن الإضافة'),
      unitId: PIECE,
      unitName: names('قطعة'),
      qty: 3,
      reasonCode: 'damaged',
      reason: null,
      notes: null,
      movedStock: true,
    };
    const draft = {
      id: RETURN,
      number: null,
      status: 'draft',
      warehouse: { warehouseId: CAIRO, code: 'CAI-01', name: names('المخزن'), branchName: null },
      branchId: CAIRO_BRANCH,
      branchName: names('القاهرة'),
      goodsReceiptId: RECEIPT,
      goodsReceiptNumber: 'GRN-2026-000007',
      supplier: { supplierId: SUPPLIER, code: 'SUP-00001', name: names('النور') },
      reasons: ['damaged'],
      lineCount: 1,
      postedAt: null,
      createdByUserId: KEEPER,
      createdAt: '2026-12-25T22:30:00.000Z',
      version: 2,
      businessDate: null,
      notes: null,
      purchaseOrderId: ORDER,
      purchaseOrderNumber: 'PO-2026-000004',
      gaveBack: null,
      currency: null,
      lines: [{ ...line, returnableQty: 5, unitPrice: null, lineValue: null }],
      attachments: [
        {
          attachmentId: '64a0000000000000000000ed',
          categoryKey: 'administration-evidence',
          label: 'صورة العبوة التالفة',
          fileName: 'صورة.jpg',
          mime: 'image/jpeg',
          size: 3,
          addedByUserId: KEEPER,
          addedAt: at,
          scanStatus: 'clean',
        },
      ],
      signedCopy: null,
      postedByUserId: null,
      cancelledAt: null,
      cancelledByUserId: null,
      availableActions: [],
    };
    const company = caller({ [ORDER_VIEW]: 'organization' });
    expect(await leaves({ attachments }, company)).toEqual(draft);
    const ended = [{ ...line, returnableQty: null, unitPrice: null, lineValue: null }];
    expect(await leaves({ attachments, ...cancelled }, company)).toEqual({
      ...draft,
      status: 'cancelled',
      lines: ended,
      cancelledAt: at,
      cancelledByUserId: KEEPER,
    });
    const copy = {
      fileId: '64a0000000000000000000ef',
      fileName: 'مرتجع موقّع.pdf',
      mime: 'application/pdf',
      size: 5,
    };
    const signedCopy = { ...copy, fileId: id(copy.fileId), uploadedAt: new Date(at) };
    const said = {
      ...draft,
      status: 'posted',
      number: 'SRN-2026-000001',
      businessDate: '2026-12-26',
      postedAt: at,
      postedByUserId: KEEPER,
      gaveBack: false,
      lines: ended,
      signedCopy: { ...copy, uploadedAt: at, scanStatus: 'pending' },
    };
    expect(await leaves({ attachments, ...posted, signedCopy }, keeper())).toEqual(said);
    expect(await leaves({ attachments, ...posted, signedCopy }, company)).toEqual({
      ...said,
      currency: 'EGP',
      lines: [{ ...line, returnableQty: null, unitPrice: 185.5, lineValue: 556.5 }],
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

  it('is asked under the reader’s `.view`, by each filter at its own field', async () => {
    const { filter, scope } = await asked({
      status: ['draft', 'posted'],
      warehouseId: CAIRO,
      supplierId: SUPPLIER,
      goodsReceiptId: RECEIPT,
    });
    expect(filter).toEqual({
      status: { $in: ['draft', 'posted'] },
      warehouseId: id(CAIRO),
      supplierId: id(SUPPLIER),
      goodsReceiptId: id(RECEIPT),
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
    expect((await asked({ from: '2026-12-01' })).filter).toEqual({
      postedAt: { $gte: new Date('2026-11-30T22:00:00.000Z') },
    });
  });

  it('searches the start of the return’s number and of its receipt’s, as it was typed', async () => {
    const { filter } = await asked({ search: 'grn-2026' });
    const clauses = filter.$or as Record<string, RegExp>[];
    expect(clauses.map((clause) => Object.keys(clause))).toEqual([
      ['number'],
      ['goodsReceiptNumber'],
    ]);
    for (const clause of clauses) {
      const [start] = Object.values(clause);
      expect(start?.test('GRN-2026-000007')).toBe(true);
      expect(start?.test('SRN GRN-2026-000007')).toBe(false);
    }
    // A sign of a pattern is a letter like another.
    const [typed] = (await asked({ search: '.*' })).filter.$or as { number: RegExp }[];
    expect(typed?.number.test('SRN-2026-000001')).toBe(false);
    expect((await asked({ search: '' })).filter).toEqual({});
  });
});
