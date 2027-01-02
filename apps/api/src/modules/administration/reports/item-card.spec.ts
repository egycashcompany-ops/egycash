// Whom an item's card names as the other side of a movement (P5 plan §6.12, §7.13; P6 plan §7.11): each of the
// two documents that has a supplier is asked for all that the rows cite, once, and one that no row cites not
// at all; the departments are asked for the issues and the returns, of whatever rows there are. What each
// answers is `goods-receipt-reports.spec.ts`'s, `supplier-return-reports.spec.ts`'s and
// `movement-departments.spec.ts`'s.
import type { AdministrationStockDocumentKind } from '@ecms/contracts';
import { Types } from 'mongoose';
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ receipts: vi.fn(), returns: vi.fn(), departments: vi.fn() }));
vi.mock('../warehouses/goods-receipts/index', () => ({ suppliersOfGoodsReceipts: mocks.receipts }));
vi.mock('../warehouses/supplier-returns/index', () => ({
  suppliersOfSupplierReturns: mocks.returns,
}));
vi.mock('../warehouses/stock/index', () => ({ departmentsOfMovements: mocks.departments }));

const { otherSideOf } = await import('./item-card');

const [R1, R2, SENT, ADJ, OPEN, GIVEN, BACK] = ['f1', 'f2', 'e1', 'd1', 'c1', 'b1', 'b2'].map(
  (end) => `64a0000000000000000000${end}`,
) as [string, string, string, string, string, string, string];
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
  mocks.departments.mockReset().mockResolvedValue(new Map());
});

it('each document is asked for its own, once for all the rows, and each row’s other side is found by it', async () => {
  const office = { ar: 'الشئون الإدارية', en: 'Administration' };
  mocks.departments.mockResolvedValue(new Map([[GIVEN, office]]));
  const { suppliers, departments } = await otherSideOf([
    from('goodsReceipt', R1),
    from('supplierReturn', SENT),
    from('stockAdjustment', ADJ),
    from('goodsReceipt', R2),
    // Two lines of one receipt moved the item.
    from('goodsReceipt', R1),
    from('openingBalance', OPEN),
    from('stockIssue', GIVEN),
    from('stockReturn', BACK),
    from('stockIssue', GIVEN),
  ]);
  expect(mocks.receipts.mock.calls).toEqual([[[R1, R2]]]);
  expect(mocks.returns.mock.calls).toEqual([[[SENT]]]);
  expect(mocks.departments.mock.calls).toEqual([[{ stockIssue: [GIVEN], stockReturn: [BACK] }]]);
  expect(Object.fromEntries(suppliers)).toEqual(Object.fromEntries(of([R1, R2, SENT])));
  expect([...departments]).toEqual([[GIVEN, office]]);
});

it('nobody is asked for a card of adjustments and openings, nor for one where nothing moved', async () => {
  for (const rows of [[], [from('stockAdjustment', ADJ), from('openingBalance', OPEN)]]) {
    const { suppliers, departments } = await otherSideOf(rows);
    expect([suppliers.size, departments.size]).toEqual([0, 0]);
  }
  for (const asked of [mocks.receipts, mocks.returns]) expect(asked).not.toHaveBeenCalled();
});

it('one kind alone is asked where the rows cite no other', async () => {
  await otherSideOf([from('supplierReturn', SENT)]);
  expect(mocks.receipts).not.toHaveBeenCalled();
  expect(mocks.returns).toHaveBeenCalledTimes(1);
});

it('a document that is gone names nobody, and one that cannot be read fails the card', async () => {
  mocks.receipts.mockResolvedValueOnce(of([R2]));
  const { suppliers } = await otherSideOf([from('goodsReceipt', R1), from('goodsReceipt', R2)]);
  expect([suppliers.has(R1), suppliers.has(R2)]).toEqual([false, true]);
  mocks.returns.mockRejectedValueOnce(new Error('no primary'));
  await expect(otherSideOf([from('supplierReturn', SENT)])).rejects.toThrow('no primary');
  mocks.departments.mockRejectedValueOnce(new Error('no primary'));
  await expect(otherSideOf([from('stockIssue', GIVEN)])).rejects.toThrow('no primary');
});
