// What the module's reports ask of the receipts (P5 plan §6.12, §7.15): whom the goods came from, what each
// posted one should have moved, and the two counters it is one side of. The query itself is
// `report-read.spec.ts`'s; which rows it finds, the integration suite's.
import { Types, type ClientSession } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const repository = vi.hoisted(() => ({
  suppliersOf: vi.fn(),
  forReport: vi.fn(),
  acceptedOn: vi.fn(),
}));
vi.mock('./goods-receipt.repository', () => ({ administrationGoodsReceiptRepository: repository }));

const { acceptedOfOrders, postedReceiptLines, returnedCounters, suppliersOfGoodsReceipts } =
  await import('./goods-receipt-reports');

const id = (n: number): Types.ObjectId => new Types.ObjectId(n.toString(16).padStart(24, '0'));
const session = {} as ClientSession;
const line = (n: number, over: object = {}) => ({
  _id: id(n),
  itemId: id(20 + n),
  acceptedQty: 10,
  returnedQty: 0,
  movedStock: true,
  ...over,
});
const receipt = (lines: object[]) => ({
  _id: id(1),
  number: 'GRN-2026-000001',
  warehouseId: id(3),
  lines,
});

beforeEach(() => {
  for (const mock of Object.values(repository)) mock.mockReset();
});

it('whom a receipt’s goods came from is asked by its id', async () => {
  const from = { _id: id(1), supplierId: id(5), supplier: { code: 'SUP-1' } };
  repository.suppliersOf.mockResolvedValue([from]);
  expect([...(await suppliersOfGoodsReceipts([String(id(1))]))]).toEqual([[String(id(1)), from]]);
  expect(repository.suppliersOf).toHaveBeenCalledWith([String(id(1))]);
});

describe('what a posted receipt should have moved', () => {
  it('is what was accepted of what its store keeps: nothing of a service, and none of what was refused', async () => {
    repository.forReport.mockResolvedValue([
      receipt([
        line(1, { acceptedQty: 7 }),
        line(2, { movedStock: false }),
        line(3, { acceptedQty: 0, movedStock: false }),
        // Its posting says so of every line: one that does not is a fault, and is not passed over.
        line(4, { movedStock: null }),
      ]),
    ]);
    const [found] = await postedReceiptLines({ after: null });
    expect(found?.lines.map(({ kind, qty }) => [kind, qty])).toEqual([
      ['goodsReceipt', 7],
      ['goodsReceipt', 0],
      ['goodsReceipt', 0],
      ['goodsReceipt', 10],
    ]);
    expect(found).toMatchObject({ number: 'GRN-2026-000001', warehouseId: String(id(3)) });
  });

  it('is asked of the posted alone, of every store or of one', async () => {
    repository.forReport.mockResolvedValue([]);
    const again = { ids: [String(id(1))], session };
    await postedReceiptLines({ after: null });
    await postedReceiptLines(again, String(id(3)));
    expect(repository.forReport.mock.calls).toEqual([
      [{ after: null }, { status: { $in: ['posted'] } }],
      [again, { status: { $in: ['posted'] }, warehouseId: id(3) }],
    ]);
  });
});

it('what went back is asked of every receipt, whatever its status', async () => {
  repository.forReport.mockResolvedValue([receipt([line(1, { returnedQty: 4 }), line(2)])]);
  const [found] = await returnedCounters({ after: null });
  expect(found?.lines.map(({ counted }) => counted)).toEqual([4, 0]);
  expect(repository.forReport.mock.calls).toEqual([[{ after: null }]]);
});

it('what an order’s receipts accepted is asked in the transaction it is handed', async () => {
  const sums = new Map([[String(id(1)), 4]]);
  repository.acceptedOn.mockResolvedValue(sums);
  expect(await acceptedOfOrders([String(id(9))], session)).toBe(sums);
  expect(repository.acceptedOn).toHaveBeenCalledWith([String(id(9))], session);
});
