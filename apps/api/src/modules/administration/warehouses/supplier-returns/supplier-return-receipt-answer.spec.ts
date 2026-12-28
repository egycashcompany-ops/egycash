// What the returns answer a receipt that asks what was posted of it (P5 plan §6.12, §12.1): that their
// reader is the one the receipts ask, from the moment its file loads; that it asks after every receipt in
// one read; and that a read which fails, fails the record that asked, and is never told as "none". The
// shape of the answer is `returnsByReceipt`'s (`supplier-return-rules.spec.ts`). The repository mocked.
import { Types } from 'mongoose';
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ postedOn: vi.fn(), register: vi.fn() }));
vi.mock('./supplier-return.repository', () => ({
  administrationSupplierReturnRepository: { postedOn: mocks.postedOn },
}));
vi.mock('../goods-receipts/index', () => ({
  registerGoodsReceiptReturnReader: mocks.register,
}));

const { supplierReturnsOfReceipts } = await import('./supplier-return-receipt-answer');
/** Whoever registered as the file loaded, before any case cleared the mocks. */
const registered = mocks.register.mock.calls.map(([reader]) => reader as unknown);

const [ONE, OTHER, NONE] = [
  '64a0000000000000000000f1',
  '64a0000000000000000000f2',
  '64a0000000000000000000f3',
];
const posted = (goodsReceiptId: string, number: string) => ({
  _id: new Types.ObjectId(),
  number,
  branchId: new Types.ObjectId(),
  goodsReceiptId: new Types.ObjectId(goodsReceiptId),
  gaveBack: true,
  postedAt: new Date('2026-12-26T10:00:00.000Z'),
  lines: [{ reasonCode: 'damaged' }],
});

beforeEach(() => {
  vi.resetAllMocks();
});

it('registers itself, once, as its file loads', () => {
  expect(registered).toEqual([supplierReturnsOfReceipts]);
});

it('reads what was posted of every receipt at once, and tells each its own', async () => {
  mocks.postedOn.mockResolvedValue([
    posted(ONE, 'SRN-2026-000001'),
    posted(OTHER, 'SRN-2026-000002'),
    posted(ONE, 'SRN-2026-000003'),
  ]);
  const answer = await supplierReturnsOfReceipts([ONE, OTHER, NONE]);
  expect(mocks.postedOn.mock.calls).toEqual([[[ONE, OTHER, NONE]]]);
  const numbers = (receipt: string) => answer.get(receipt)?.map(({ number }) => number);
  expect([ONE, OTHER, NONE].map(numbers)).toEqual([
    ['SRN-2026-000001', 'SRN-2026-000003'],
    ['SRN-2026-000002'],
    undefined,
  ]);
});

it('fails when its read fails: goods that went back are never told as still there', async () => {
  mocks.postedOn.mockRejectedValue(new Error('the read failed'));
  await expect(supplierReturnsOfReceipts([ONE])).rejects.toThrow('the read failed');
});
