// Who is told what is on order (P5 plan §7.14): the orders a reader's own `.view` reaches are counted,
// and whoever sees no order is told nothing, which is not the zero of nothing coming. The count itself
// runs on a real database in `administration-stock.spec.ts`.
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type AuthContext } from '../../../../shared/types';

const mocks = vi.hoisted(() => ({ toCome: vi.fn() }));
vi.mock('./purchase-order.repository', () => ({
  administrationPurchaseOrderRepository: { toCome: mocks.toCome },
}));

const { purchaseOrdersToCome } = await import('./purchase-order-to-come');

const BRANCH = '64a0000000000000000000a1';
const of = {
  warehouses: [{ id: new Types.ObjectId(), branchId: new Types.ObjectId() }],
  itemIds: [new Types.ObjectId()],
};
const reader = (
  permissions: AuthContext['permissions'],
  branchId: string | null = BRANCH,
): AuthContext => ({
  userId: '64a0000000000000000000f1',
  sessionId: 's',
  branchId,
  departmentId: null,
  sectionId: null,
  locale: 'ar',
  permissions,
  permissionVersion: 1,
  isPrivileged: false,
});

beforeEach(() => {
  mocks.toCome.mockReset().mockResolvedValue([{ qty: 3 }]);
});

describe('what is still to come of the orders', () => {
  it('is counted over the orders the reader’s own key reaches, whichever stores are asked of', async () => {
    const ctx = reader({ 'administrationPurchaseOrder.view': 'branch' });
    expect(await purchaseOrdersToCome(of, ctx)).toEqual([{ qty: 3 }]);
    expect(mocks.toCome).toHaveBeenCalledWith(
      of,
      expect.objectContaining({ scope: 'branch', branchId: BRANCH }),
    );
  });

  it('is not told to whoever sees no order: without the key, or where it reaches no branch', async () => {
    const orders = 'administrationPurchaseOrder.view';
    for (const [why, ctx] of [
      ['the stock’s key alone', reader({ 'administrationStock.view': 'organization' })],
      ['a key over their own rows', reader({ [orders]: 'own' })],
      ['a branch key with no branch', reader({ [orders]: 'branch' }, null)],
    ] as const) {
      expect(await purchaseOrdersToCome(of, ctx), why).toBe(null);
    }
    expect(mocks.toCome).not.toHaveBeenCalled();
  });

  it('is asked of nothing when no store or no item is', async () => {
    const ctx = reader({ 'administrationPurchaseOrder.view': 'organization' });
    expect(await purchaseOrdersToCome({ ...of, warehouses: [] }, ctx)).toEqual([]);
    expect(await purchaseOrdersToCome({ ...of, itemIds: [] }, ctx)).toEqual([]);
    expect(mocks.toCome).not.toHaveBeenCalled();
  });
});
