// Who opens an order (P4 plan §4.1): whoever holds `.view`, or `.approve`, where that key reaches.
// The record's read, and every list that names an order to a reader, ask it.
// And what the documents that move an order's goods ask of it beside their writes: who approved it (P5
// plan §7.12), for whoever did posts none of its goods receipts; who sees what it bought at (§9.3); and
// that its collections are ready before a posting opens its transaction (§7.7).
import { type AuthContext } from '../../../../shared/types';
import type { AdministrationApprovalEntrySub } from '../../shared/approval-trail';
import { findsBranchOf } from '../../shared/branch-scope';
import { administrationPurchaseRequestService } from '../purchase-requests/index';
import { administrationPurchaseOrderRepository as repository } from './purchase-order.repository';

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

/**
 * Whether `reader` sees, on a posted goods receipt or supplier return, what its order bought at (OD-73 A;
 * P5 plan §9.3): by `.view` alone, over the order's branch and never the store's.
 */
export const seesOrderPrices = (reader: AuthContext): ((orderBranchId: unknown) => boolean) =>
  findsBranchOf(reader, 'administrationPurchaseOrder.view');

/**
 * Awaited by a posting that moves an order, before it opens its transaction, where a first write may build
 * no collection: the orders', and that of the requests written with them.
 */
export const purchaseOrdersReady = async (): Promise<void> => {
  await repository.ensureCollection();
  await administrationPurchaseRequestService.ready();
};

/**
 * Who approved an order, each once (design §6.6, A2): whoever decided a rung for it, by an override or
 * for another person too, in the round that approved it and in every round before it.
 */
export const approversOf = ({
  approvalSteps,
  approvalRounds,
}: {
  approvalSteps: readonly Pick<AdministrationApprovalEntrySub, 'outcome' | 'deciderUserId'>[];
  approvalRounds: readonly {
    steps: readonly Pick<AdministrationApprovalEntrySub, 'outcome' | 'deciderUserId'>[];
  }[];
}): string[] => [
  ...new Set(
    [...approvalRounds.flatMap(({ steps }) => steps), ...approvalSteps].flatMap(
      ({ outcome, deciderUserId }) =>
        outcome === 'approved' && deciderUserId !== null ? [String(deciderUserId)] : [],
    ),
  ),
];
