// What the receipts answer an order that is to be ended (P5 plan §7.10, §12.1): that their reader is the
// one the orders ask, from the moment its file loads; that it reads on the session of the act that asks;
// and that a read which fails, fails the act, and is never told as "none". The shape of the answer is
// `standingOnOrder`'s (`goods-receipt-rules.spec.ts`). The repository and the directory mocked.
import { Types, type ClientSession } from 'mongoose';
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ standingOn: vi.fn(), names: vi.fn(), register: vi.fn() }));
vi.mock('./goods-receipt.repository', () => ({
  administrationGoodsReceiptRepository: { standingOn: mocks.standingOn },
}));
vi.mock('../../../../platform/directory', () => ({
  directoryProfileService: { resolve: mocks.names },
}));
vi.mock('../../procurement/purchase-orders/index', () => ({
  registerPurchaseOrderReceiptReader: mocks.register,
}));

const { goodsReceiptsOnOrder } = await import('./goods-receipt-order-answer');
/** Whoever registered as the file loaded, before any case cleared the mocks. */
const registered = mocks.register.mock.calls.map(([reader]) => reader as unknown);

const ORDER = '64a0000000000000000000c1';
const [MONA, HALA] = ['64a0000000000000000000f1', '64a0000000000000000000f2'];
const session = { id: 'the act’s own' } as unknown as ClientSession;
const ref = (createdBy: string, over: object = {}) => ({
  _id: new Types.ObjectId(),
  number: null,
  status: 'draft',
  postedAt: null,
  createdAt: new Date('2026-12-26T09:00:00.000Z'),
  createdBy: new Types.ObjectId(createdBy),
  warehouse: { code: 'CAI-01' },
  ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  mocks.names.mockResolvedValue(
    new Map([[MONA, { displayName: { ar: 'منى سمير', en: 'Mona Samir' } }]]),
  );
});

it('registers itself, once, as its file loads', () => {
  expect(registered).toEqual([goodsReceiptsOnOrder]);
});

it('reads what stands on the order on the session it is handed, or on none, and names whoever began it', async () => {
  const at = { number: 'GRN-2026-000007', postedAt: new Date('2026-12-26T10:00:00.000Z') };
  mocks.standingOn.mockResolvedValue([ref(MONA), ref(HALA, { status: 'posted', ...at })]);
  const told = {
    posted: 'GRN-2026-000007',
    drafts: [{ warehouseCode: 'CAI-01', writtenBy: 'منى سمير', day: '2026-12-26' }],
  };
  expect(await goodsReceiptsOnOrder(ORDER, session)).toEqual(told);
  expect(await goodsReceiptsOnOrder(ORDER)).toEqual(told);
  expect(mocks.standingOn.mock.calls).toEqual([
    [ORDER, session],
    [ORDER, undefined],
  ]);
  expect(mocks.names).toHaveBeenCalledWith([MONA, HALA]);
});

it('is told as none only where nothing stands', async () => {
  mocks.standingOn.mockResolvedValue([]);
  expect(await goodsReceiptsOnOrder(ORDER)).toEqual({ posted: null, drafts: [] });
});

it('fails when its read fails: an order is not cancelled over goods that are in the store', async () => {
  mocks.standingOn.mockRejectedValue(new Error('the read failed'));
  await expect(goodsReceiptsOnOrder(ORDER, session)).rejects.toThrow('the read failed');
});
