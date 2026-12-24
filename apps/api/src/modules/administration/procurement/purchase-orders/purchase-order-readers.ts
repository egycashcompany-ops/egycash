// Who opens an order (P4 plan §4.1): whoever holds `.view`, or `.approve`, where that key reaches.
// The record's read, and every list that names an order to a reader, ask it.
import { branchScopeBranches } from '../../../../shared/base/branch-scope';
import { hasPermission, scopeSelector, type AuthContext } from '../../../../shared/types';

/** One record serves whoever views orders and whoever decides them. */
export const PURCHASE_ORDER_READ_KEYS = [
  'administrationPurchaseOrder.view',
  'administrationPurchaseOrder.approve',
] as const;

/** Whether `key`, as the reader holds it now, finds an order of a branch: what its route loads by. */
export const findsOrdersOf = (
  reader: AuthContext,
  key: string,
): ((branchId: unknown) => boolean) => {
  if (!hasPermission(reader, key)) return () => false;
  const branches = branchScopeBranches(scopeSelector(reader, key));
  return (branchId) => branches === 'all' || branches.includes(String(branchId));
};

/** Whether `reader` may open an order of a branch, as the record's own read would find it. */
export const opensOrdersOf = (reader: AuthContext): ((branchId: unknown) => boolean) => {
  const reads = PURCHASE_ORDER_READ_KEYS.map((key) => findsOrdersOf(reader, key));
  return (branchId) => reads.some((finds) => finds(branchId));
};
