// The receipts of one order (P5 plan §4.1, §9.3, §12.1), over mocked reads: that the order is found first,
// by its own reader, and nothing is read of one that it does not find; that no key of receipts is asked,
// and what is told all the same of a receipt that the reader may not open; which key opens a receipt and
// which a return of it; one read of the returns and one of the names, for any number of receipts; and that
// the answer says no price. Who finds the order is `purchase-order.service.spec.ts`'s, and how one receipt
// is told `goods-receipt-rules.spec.ts`'s.
import { type DataScope } from '@ecms/contracts';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type AuthContext } from '../../../../shared/types';
import { type GoodsReceiptReturnRef } from './goods-receipt-returns';
import { type GoodsReceiptRef } from './goods-receipt.repository';

const mocks = vi.hoisted(() => ({
  order: vi.fn(),
  standingOn: vi.fn(),
  returns: vi.fn(),
  names: vi.fn(),
}));
vi.mock('../../procurement/purchase-orders/index', () => ({ purchaseOrderWithin: mocks.order }));
vi.mock('./goods-receipt.repository', () => ({
  administrationGoodsReceiptRepository: { standingOn: mocks.standingOn },
}));
vi.mock('./goods-receipt-returns', () => ({ goodsReceiptReturnsOf: mocks.returns }));
vi.mock('../../../../platform/directory', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  directoryProfileService: { resolve: mocks.names },
}));

const { receiptsOfOrder } = await import('./goods-receipt-of-order');

const ORDERS = 'administrationPurchaseOrder.view';
const VIEW = 'administrationGoodsReceipt.view';
const CREATE = 'administrationGoodsReceipt.create';
const RETURNS = 'administrationSupplierReturn.view';
const id = (hex: string) => new Types.ObjectId(hex);
const ORDER = '64a0000000000000000000f1';
const [CAIRO, GIZA] = ['64a0000000000000000000b1', '64a0000000000000000000b2'];
const [STORE, ANNEX] = ['64a0000000000000000000d1', '64a0000000000000000000d2'];
const [FIRST, SECOND] = ['64a0000000000000000000a1', '64a0000000000000000000a2'];
const [MONA, HALA] = ['64a000000000000000000012', '64a000000000000000000013'];
const names = (ar: string, en = ar) => ({ ar, en });

/** Whoever reads the orders of Cairo, with these keys beside it. */
const reader = (
  permissions: Record<string, DataScope> = {},
  over: Partial<AuthContext> = {},
): AuthContext => ({
  userId: '64a000000000000000000011',
  sessionId: 's',
  branchId: CAIRO,
  departmentId: null,
  sectionId: null,
  locale: 'ar',
  permissions: { [ORDERS]: 'branch', ...permissions },
  permissionVersion: 1,
  isPrivileged: false,
  ...over,
});
/** A draft of MONA's in Cairo, with what the read does not ask for beside it: its prices, and who saved it. */
const receipt = (over: Partial<GoodsReceiptRef> = {}) => ({
  _id: new Types.ObjectId(),
  number: null,
  status: 'draft' as const,
  branchId: id(CAIRO),
  warehouseId: id(STORE),
  warehouse: {
    code: 'CAI-01',
    name: names('الرئيسي', 'Main'),
    branchName: names('القاهرة', 'Cairo'),
  },
  purchaseOrderId: id(ORDER),
  postedAt: null,
  createdAt: new Date('2026-12-20T09:00:00.000Z'),
  createdBy: id(MONA),
  updatedBy: id(HALA),
  currency: 'EGP',
  lines: [{ acceptedQty: 5, unitPriceMinor: 18_550 }],
  ...over,
});
/** One posted in Giza's store by HALA. */
const posted = (number: string, over: Partial<GoodsReceiptRef> = {}) =>
  receipt({
    number,
    status: 'posted',
    postedAt: new Date('2026-12-25T10:00:00.000Z'),
    createdBy: id(HALA),
    branchId: id(GIZA),
    warehouseId: id(ANNEX),
    warehouse: {
      code: 'GIZ-02',
      name: names('الملحق', 'Annex'),
      branchName: names('الجيزة', 'Giza'),
    },
    ...over,
  });
const sentBack = (over: Partial<GoodsReceiptReturnRef> = {}): GoodsReceiptReturnRef => ({
  id: '64a0000000000000000000e1',
  number: 'SRN-2026-000001',
  postedAt: new Date('2026-12-26T10:00:00.000Z'),
  branchId: GIZA,
  gaveBack: true,
  reasonCodes: ['damaged'],
  ...over,
});
const of = (ctx: AuthContext) => receiptsOfOrder(ORDER, ctx);

beforeEach(() => {
  vi.resetAllMocks();
  mocks.order.mockResolvedValue({ _id: id(ORDER) });
  mocks.standingOn.mockResolvedValue([]);
  mocks.returns.mockResolvedValue(new Map());
  mocks.names.mockResolvedValue(
    new Map([
      [MONA, { displayName: names('منى', 'Mona') }],
      [HALA, { displayName: names('هالة', 'Hala') }],
    ]),
  );
});

describe('the order, before its receipts', () => {
  it('is found by its own reader, for whoever asks, and has none until one is written', async () => {
    const ctx = reader();
    expect(await of(ctx)).toEqual([]);
    expect(mocks.order.mock.calls).toEqual([[ORDER, ctx]]);
    expect(mocks.standingOn.mock.calls).toEqual([[ORDER]]);
  });

  it('is answered as one that does not exist where that reader does not find it, whatever else is held, and nothing is read of it', async () => {
    mocks.order.mockResolvedValue(null);
    for (const ctx of [reader(), reader({ [VIEW]: 'organization', [RETURNS]: 'organization' })]) {
      await expect(of(ctx)).rejects.toMatchObject({
        httpStatus: 404,
        code: 'NOT_FOUND',
        message: 'purchase order not found',
      });
    }
    for (const read of [mocks.standingOn, mocks.returns, mocks.names]) {
      expect(read).not.toHaveBeenCalled();
    }
  });
});

describe('what is told of its receipts (P5 plan §4.1)', () => {
  it('is each one’s store, writer, day and own returns, to a reader who may open none of them, and no price', async () => {
    mocks.standingOn.mockResolvedValue([
      posted('GRN-2026-000007', { _id: id(FIRST) }),
      receipt({ _id: id(SECOND) }),
    ]);
    mocks.returns.mockResolvedValue(
      new Map([
        [
          FIRST,
          [
            sentBack({ gaveBack: false }),
            sentBack({ number: 'SRN-2026-000002', reasonCodes: ['entryError', 'entryError'] }),
          ],
        ],
      ]),
    );
    const told = await of(reader());
    expect(told).toEqual([
      {
        opens: false,
        id: null,
        number: 'GRN-2026-000007',
        status: 'posted',
        warehouse: {
          warehouseId: ANNEX,
          code: 'GIZ-02',
          name: names('الملحق', 'Annex'),
          branchName: names('الجيزة', 'Giza'),
        },
        writtenBy: names('هالة', 'Hala'),
        day: '2026-12-25',
        returns: [
          {
            opens: false,
            id: null,
            number: 'SRN-2026-000001',
            day: '2026-12-26',
            gaveBack: false,
            entryError: false,
            reasons: ['damaged'],
          },
          {
            opens: false,
            id: null,
            number: 'SRN-2026-000002',
            day: '2026-12-26',
            gaveBack: true,
            entryError: true,
            reasons: ['entryError'],
          },
        ],
      },
      {
        opens: false,
        id: null,
        number: null,
        status: 'draft',
        warehouse: {
          warehouseId: STORE,
          code: 'CAI-01',
          name: names('الرئيسي', 'Main'),
          branchName: names('القاهرة', 'Cairo'),
        },
        writtenBy: names('منى', 'Mona'),
        day: '2026-12-20',
        returns: [],
      },
    ]);
    // Nor to a reader who sees the order's prices everywhere, and may open them all.
    const whole = await of(
      reader({ [ORDERS]: 'organization', [VIEW]: 'organization', [RETURNS]: 'organization' }),
    );
    expect(whole.map(({ opens }) => opens)).toEqual([true, true]);
    for (const answer of [told, whole]) {
      expect(JSON.stringify(answer)).not.toMatch(
        /"[a-z]*(price|cost|value|currency|total|line)[a-z]*":|18550|185\.5/i,
      );
    }
  });

  it('is the drafts and the posted ones together, as the read has them, whatever their numbers and days', async () => {
    mocks.standingOn.mockResolvedValue([
      posted('GRN-2026-000009', { postedAt: new Date('2026-12-26T10:00:00.000Z') }),
      receipt(),
      posted('GRN-2026-000004', { postedAt: new Date('2026-12-21T10:00:00.000Z') }),
    ]);
    expect((await of(reader())).map(({ number, day }) => [number, day])).toEqual([
      ['GRN-2026-000009', '2026-12-26'],
      [null, '2026-12-20'],
      ['GRN-2026-000004', '2026-12-21'],
    ]);
  });

  it('is of one posted at half past eleven at night in Cairo that day, not when it was begun nor the next', async () => {
    mocks.standingOn.mockResolvedValue([
      posted('GRN-2026-000007', { postedAt: new Date('2026-12-25T21:30:00.000Z') }),
    ]);
    expect(await of(reader())).toMatchObject([{ day: '2026-12-25' }]);
  });
});

describe('what the reader may open of them', () => {
  const twoStores = () => [receipt({ _id: id(FIRST) }), posted('GRN-1', { _id: id(SECOND) })];

  it.each<[string, AuthContext, [boolean, boolean]]>([
    ['none, by the order’s key alone', reader({ [ORDERS]: 'organization' }), [false, false]],
    ['their branch’s, by a key of receipts over it', reader({ [VIEW]: 'branch' }), [true, false]],
    ['all, by one over the company', reader({ [VIEW]: 'organization' }), [true, true]],
    [
      'the top bar’s branch’s alone, by the same',
      reader({ [VIEW]: 'organization' }, { activeBranchId: GIZA }),
      [false, true],
    ],
    ['none, by a grant over their own documents', reader({ [VIEW]: 'own' }), [false, false]],
    [
      'none, by the key that writes them, nor by the returns’',
      reader({ [CREATE]: 'organization', [RETURNS]: 'organization' }),
      [false, false],
    ],
  ])('%s', async (_, ctx, [here, there]) => {
    mocks.standingOn.mockResolvedValue(twoStores());
    // The id says which, so it is told of none that the reader may not open.
    expect((await of(ctx)).map((told) => [told.opens, told.id])).toEqual([
      [here, here ? FIRST : null],
      [there, there ? SECOND : null],
    ]);
  });

  it('a return by the key of returns, where it was posted, whatever opens its receipt', async () => {
    mocks.standingOn.mockResolvedValue(twoStores());
    const [near, far] = ['64a0000000000000000000e1', '64a0000000000000000000e2'];
    mocks.returns.mockResolvedValue(
      new Map([
        [FIRST, [sentBack({ id: near, branchId: CAIRO })]],
        [SECOND, [sentBack({ id: far })]],
      ]),
    );
    const seen = async (keys: Record<string, DataScope>, over: Partial<AuthContext> = {}) =>
      (await of(reader(keys, over))).map((told) => [
        told.opens,
        ...told.returns.map((back) => (back.opens ? back.id : null)),
      ]);
    expect(await seen({ [VIEW]: 'organization' })).toEqual([
      [true, null],
      [true, null],
    ]);
    expect(await seen({ [RETURNS]: 'branch' })).toEqual([
      [false, near],
      [false, null],
    ]);
    expect(
      await seen({ [VIEW]: 'branch', [RETURNS]: 'organization' }, { activeBranchId: GIZA }),
    ).toEqual([
      [true, null],
      [false, far],
    ]);
  });
});

describe('its reads', () => {
  it('are one of the returns and one of the writers, for any number of receipts', async () => {
    for (const refs of [[receipt()], [posted('GRN-1'), receipt(), receipt(), posted('GRN-2')]]) {
      for (const read of [mocks.standingOn, mocks.returns, mocks.names]) read.mockClear();
      mocks.standingOn.mockResolvedValue(refs);
      expect(await of(reader())).toHaveLength(refs.length);
      expect(mocks.standingOn).toHaveBeenCalledTimes(1);
      expect(mocks.returns.mock.calls).toEqual([[refs.map(({ _id }) => String(_id))]]);
      expect(mocks.names.mock.calls).toEqual([[refs.map(({ createdBy }) => String(createdBy))]]);
    }
  });

  it('fail the list when one of them fails: a receipt whose returns were not read never says it has none', async () => {
    mocks.standingOn.mockResolvedValue([posted('GRN-1')]);
    for (const read of [mocks.standingOn, mocks.returns, mocks.names]) {
      read.mockRejectedValueOnce(new Error('the read failed'));
      await expect(of(reader())).rejects.toThrow('the read failed');
    }
  });
});
