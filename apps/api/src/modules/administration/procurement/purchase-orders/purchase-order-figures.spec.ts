// The orders awaiting a decision, as the company-wide screens count them (P4 plan §11.4): those on a
// chain alone, by the branch each belongs to, and no amount.
import { expect, it, vi } from 'vitest';

const countBy = vi.hoisted(() => vi.fn());
vi.mock('./purchase-order.repository', () => ({
  administrationPurchaseOrderRepository: { countBy },
}));

const { purchaseOrderStanding } = await import('./purchase-order-figures');

it('counts the orders on a chain, by branch', async () => {
  const branch = '64a0000000000000000000b1';
  countBy.mockResolvedValue([{ id: branch, count: 3 }]);
  const readings = await purchaseOrderStanding();
  expect(countBy).toHaveBeenCalledWith('branchId', { status: { $in: ['pendingApproval'] } });
  expect(readings).toEqual([
    {
      key: 'purchaseOrdersAwaiting',
      total: { value: 3, of: null },
      byBranch: [{ branchId: branch, value: 3, of: null }],
      money: [],
      filedUnder: [],
    },
  ]);
});
