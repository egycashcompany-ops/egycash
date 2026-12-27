// The adjustments awaiting a decision, as the company-wide screens count them (P5 plan §11.4; P5.11a):
// those on a chain alone, by the branch of the store each puts right, and no amount.
import { expect, it, vi } from 'vitest';

const countBy = vi.hoisted(() => vi.fn());
vi.mock('./stock-adjustment.repository', () => ({
  administrationStockAdjustmentRepository: { countBy },
}));

const { stockAdjustmentStanding } = await import('./stock-adjustment-figures');

it('counts the adjustments on a chain, by branch', async () => {
  const [one, other] = ['64a0000000000000000000b1', '64a0000000000000000000b2'];
  countBy.mockResolvedValue([
    { id: one, count: 3 },
    { id: other, count: 2 },
  ]);
  const readings = await stockAdjustmentStanding();
  expect(countBy.mock.calls).toEqual([['branchId', { status: { $in: ['pendingApproval'] } }]]);
  expect(readings).toEqual([
    {
      key: 'stockAdjustmentsAwaiting',
      total: { value: 5, of: null },
      byBranch: [
        { branchId: one, value: 3, of: null },
        { branchId: other, value: 2, of: null },
      ],
      money: [],
      filedUnder: [],
    },
  ]);
});
