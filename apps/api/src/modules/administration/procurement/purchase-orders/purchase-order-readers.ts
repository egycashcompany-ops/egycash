// Who opens an order (P4 plan §4.1): whoever holds `.view`, or `.approve`, where that key reaches.
// The record's read, and every list that names an order to a reader, ask it.
import { branchScopeBranches } from '../../../../shared/base/branch-scope';
import { hasPermission, scopeSelector, type AuthContext } from '../../../../shared/types';

/** One record serves whoever views orders and whoever decides them. */
export const PURCHASE_ORDER_READ_KEYS = [
  'administrationPurchaseOrder.view',
  'administrationPurchaseOrder.approve',
] as const;

/** Whether `reader` may open an order of a branch, as the record's own read would find it. */
export const opensOrdersOf = (reader: AuthContext): ((branchId: unknown) => boolean) => {
  const reaches = PURCHASE_ORDER_READ_KEYS.filter((key) => hasPermission(reader, key)).map((key) =>
    branchScopeBranches(scopeSelector(reader, key)),
  );
  return (branchId) =>
    reaches.some((branches) => branches === 'all' || branches.includes(String(branchId)));
};
