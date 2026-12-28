// Whom an item's card names as the other side of a movement (P5 plan §6.12, §7.13): each of the two documents
// that has a supplier is asked for all that the rows cite, once, and one that no row cites not at all. What
// each answers is `goods-receipt-reports.spec.ts`'s and `supplier-return-reports.spec.ts`'s.
import type { AdministrationStockDocumentKind } from '@ecms/contracts';
import { Types } from 'mongoose';
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ receipts: vi.fn(), returns: vi.fn() }));
vi.mock('../warehouses/goods-receipts/index', () => ({ suppliersOfGoodsReceipts: mocks.receipts }));
vi.mock('../warehouses/supplier-returns/index', () => ({
  suppliersOfSupplierReturns: mocks.returns,
}));

const { suppliersOnCard } = await import('./item-card');

const [R1, R2, SENT, ADJ, OPEN] = ['f1', 'f2', 'e1', 'd1', 'c1'].map(
  (end) => `64a0000000000000000000${end}`,
) as [string, string, string, string, string];
const from = (docType: AdministrationStockDocumentKind, docId: string) => ({
  source: {
    docType,
    docId: new Types.ObjectId(docId),
    docNumber: 'N',
    lineId: new Types.ObjectId(),
  },
});
const of = (ids: readonly string[]) => new Map(ids.map((id) => [id, { supplier: `of ${id}` }]));

beforeEach(() => {
  mocks.receipts.mockReset().mockImplementation(async (ids: string[]) => of(ids));
  mocks.returns.mockReset().mockImplementation(async (ids: string[]) => of(ids));
});

it('each document is asked for its own, once for all the rows, and each row’s supplier is found by it', async () => {
  const found = await suppliersOnCard([
    from('goodsReceipt', R1),
    from('supplierReturn', SENT),
    from('stockAdjustment', ADJ),
    from('goodsReceipt', R2),
    // Two lines of one receipt moved the item.
    from('goodsReceipt', R1),
    from('openingBalance', OPEN),
  ]);
  expect(mocks.receipts.mock.calls).toEqual([[[R1, R2]]]);
  expect(mocks.returns.mock.calls).toEqual([[[SENT]]]);
  expect(Object.fromEntries(found)).toEqual(Object.fromEntries(of([R1, R2, SENT])));
});

it('nobody is asked for a card of adjustments and openings, nor for one where nothing moved', async () => {
  for (const rows of [[], [from('stockAdjustment', ADJ), from('openingBalance', OPEN)]]) {
    expect((await suppliersOnCard(rows)).size).toBe(0);
  }
  for (const asked of [mocks.receipts, mocks.returns]) expect(asked).not.toHaveBeenCalled();
});

it('one kind alone is asked where the rows cite no other', async () => {
  await suppliersOnCard([from('supplierReturn', SENT)]);
  expect(mocks.receipts).not.toHaveBeenCalled();
  expect(mocks.returns).toHaveBeenCalledTimes(1);
});

it('a document that is gone names nobody, and one that cannot be read fails the card', async () => {
  mocks.receipts.mockResolvedValueOnce(of([R2]));
  const found = await suppliersOnCard([from('goodsReceipt', R1), from('goodsReceipt', R2)]);
  expect([found.has(R1), found.has(R2)]).toEqual([false, true]);
  mocks.returns.mockRejectedValueOnce(new Error('no primary'));
  await expect(suppliersOnCard([from('supplierReturn', SENT)])).rejects.toThrow('no primary');
});
