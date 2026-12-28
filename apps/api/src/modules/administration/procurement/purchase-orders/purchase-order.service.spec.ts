// The order as its own reader finds it, for the features that list what stands on it (P5 plan §4.1): by
// either key that reads one, each within its own reach and under the top bar's choice, and by no other key;
// and always where its record's own read and the lists' links do. The repository mocked: it finds what the
// shared scope over a branch covers. What the service writes runs on a real database.
import { type DataScope } from '@ecms/contracts';
import { beforeEach, expect, it, vi } from 'vitest';
import { branchScopeBranches } from '../../../../shared/base/branch-scope';
import { scopeSelector, type AuthContext, type ScopeSelector } from '../../../../shared/types';
import { opensOrdersOf } from './purchase-order-readers';

const mocks = vi.hoisted(() => ({ findById: vi.fn() }));
vi.mock('./purchase-order.repository', () => ({
  administrationPurchaseOrderRepository: { findById: mocks.findById },
}));

const { administrationPurchaseOrderService, purchaseOrderWithin } =
  await import('./purchase-order.service');

const VIEW = 'administrationPurchaseOrder.view';
const APPROVE = 'administrationPurchaseOrder.approve';
const ORDER = '64a0000000000000000000f1';
const [HERE, THERE] = ['64a0000000000000000000b1', '64a0000000000000000000b2'];
const order = { _id: ORDER, branchId: HERE };

const caller = (
  permissions: Record<string, DataScope>,
  over: Partial<AuthContext> = {},
): AuthContext => ({
  userId: '64a000000000000000000011',
  sessionId: 's',
  branchId: HERE,
  departmentId: null,
  sectionId: null,
  locale: 'ar',
  permissions,
  permissionVersion: 1,
  isPrivileged: false,
  ...over,
});
const away = { branchId: THERE };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.findById.mockImplementation(async (_id: string, scope: ScopeSelector) => {
    const branches = branchScopeBranches(scope);
    return branches === 'all' || branches.includes(order.branchId) ? order : null;
  });
});

it.each<[string, AuthContext, boolean]>([
  ['a reader of its branch', caller({ [VIEW]: 'branch' }), true],
  ['whoever approves there, and reads by no other key', caller({ [APPROVE]: 'branch' }), true],
  [
    'a reader of the whole company, placed elsewhere',
    caller({ [VIEW]: 'organization' }, away),
    true,
  ],
  ['one of another branch', caller({ [VIEW]: 'branch', [APPROVE]: 'branch' }, away), false],
  [
    'the second key where the first does not reach it',
    caller({ [VIEW]: 'branch', [APPROVE]: 'organization' }, away),
    true,
  ],
  [
    'the whole company’s, under the top bar’s choice of its branch',
    caller({ [VIEW]: 'organization' }, { activeBranchId: HERE }),
    true,
  ],
  [
    '…and of another',
    caller({ [VIEW]: 'organization', [APPROVE]: 'organization' }, { activeBranchId: THERE }),
    false,
  ],
  ['a grant over their own documents', caller({ [VIEW]: 'own' }), false],
])('%s: found or not as its record is', async (_, ctx, found) => {
  expect(await purchaseOrderWithin(ORDER, ctx)).toBe(found ? order : null);
  expect(opensOrdersOf(ctx)(order.branchId)).toBe(found);
  const record = administrationPurchaseOrderService.get(ORDER, ctx);
  if (found) expect(await record).toBe(order);
  else await expect(record).rejects.toMatchObject({ code: 'NOT_FOUND' });
});

it('is asked by each key that is held, on that key’s own reach, and by no key of anything else', async () => {
  const both = caller({ [VIEW]: 'branch', [APPROVE]: 'department' }, away);
  await purchaseOrderWithin(ORDER, both);
  expect(mocks.findById.mock.calls).toEqual([
    [ORDER, scopeSelector(both, VIEW)],
    [ORDER, scopeSelector(both, APPROVE)],
  ]);
  mocks.findById.mockClear();
  const keeper = caller({
    'administrationGoodsReceipt.view': 'organization',
    'administrationGoodsReceipt.create': 'organization',
    'administrationPurchaseOrder.edit': 'organization',
  });
  expect(await purchaseOrderWithin(ORDER, keeper)).toBeNull();
  expect(mocks.findById).not.toHaveBeenCalled();
});
