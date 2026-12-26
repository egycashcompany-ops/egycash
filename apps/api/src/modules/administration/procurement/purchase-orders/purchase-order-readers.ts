// Who opens an order (P4 plan §4.1): whoever holds `.view`, or `.approve`, where that key reaches.
// The record's read, and every list that names an order to a reader, ask it.
import { type AuthContext } from '../../../../shared/types';
import { findsBranchOf } from '../../shared/branch-scope';

/** One record serves whoever views orders and whoever decides them. */
export const PURCHASE_ORDER_READ_KEYS = [
  'administrationPurchaseOrder.view',
  'administrationPurchaseOrder.approve',
] as const;

/** Whether `reader` may open an order of a branch, as the record's own read would find it. */
export const opensOrdersOf = (reader: AuthContext): ((branchId: unknown) => boolean) => {
  const reads = PURCHASE_ORDER_READ_KEYS.map((key) => findsBranchOf(reader, key));
  return (branchId) => reads.some((finds) => finds(branchId));
};
