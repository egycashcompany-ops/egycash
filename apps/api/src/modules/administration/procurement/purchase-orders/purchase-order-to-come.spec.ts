// Who is told what is on order (P5 plan §7.14): the orders a reader's own `.view` reaches are counted,
// and whoever sees no order is told nothing, which is not the zero of nothing coming. And what is due at
// the stores of whoever receives there (§4.1), handed on with who approved each order and none of its
// decisions. The reads themselves run on a real database: the count's in `administration-stock.spec.ts`,
// the lines' in `administration-goods-receipts-due.spec.ts`.
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { scopeSelector, type AuthContext } from '../../../../shared/types';
import { type PurchaseOrderLinesDueRow } from './purchase-order.repository';

const mocks = vi.hoisted(() => ({ toCome: vi.fn(), linesDue: vi.fn() }));
vi.mock('./purchase-order.repository', () => ({
  administrationPurchaseOrderRepository: { toCome: mocks.toCome, linesDue: mocks.linesDue },
}));

const { purchaseOrderLinesDue, purchaseOrdersToCome } = await import('./purchase-order-to-come');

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
  mocks.linesDue.mockReset();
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

describe('what is due where a receiver receives', () => {
  const [FIRST, SECOND, REFUSER] = [
    '64a0000000000000000000a1',
    '64a0000000000000000000a2',
    '64a0000000000000000000a3',
  ];
  const step = (deciderUserId: string, outcome: 'approved' | 'rejected' = 'approved') => ({
    outcome,
    deciderUserId: new Types.ObjectId(deciderUserId),
  });
  const due = {
    purchaseOrderId: new Types.ObjectId(),
    number: 'PO-2026-000004',
    supplierId: new Types.ObjectId(),
    supplier: { code: 'SUP-00001', name: { ar: 'النور', en: 'Al Nour' } },
    expectedDeliveryAt: null,
    warehouseId: new Types.ObjectId(),
    warehouse: { code: 'CAI-01', name: { ar: 'القاهرة', en: 'Cairo' }, branchName: null },
    branchId: new Types.ObjectId(BRANCH),
    lines: [],
  } satisfies Partial<PurchaseOrderLinesDueRow>;

  it('is one page as it was read, each order with whoever approved it, in any round, and never its decisions', async () => {
    const meta = { page: 2, pageSize: 1, totalItems: 4, totalPages: 4 };
    mocks.linesDue.mockResolvedValue({
      items: [
        {
          ...due,
          approvalRounds: [{ steps: [step(FIRST), step(REFUSER, 'rejected')] }],
          approvalSteps: [step(SECOND)],
        },
      ],
      meta,
    });
    const ctx = reader({ 'administrationGoodsReceipt.create': 'branch' });
    const query = { page: 2, pageSize: 1, search: 'قلم' };
    const reach = {
      scope: scopeSelector(ctx, 'administrationGoodsReceipt.create'),
      branches: [BRANCH],
    };
    expect(await purchaseOrderLinesDue(query, reach)).toEqual({
      items: [{ ...due, approverUserIds: [FIRST, SECOND] }],
      meta,
    });
    // Whoever asks need hold no key to an order: the reach is the receipts' own, and is handed on whole.
    expect(mocks.linesDue.mock.calls).toEqual([[query, reach]]);
  });
});
