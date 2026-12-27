// Who opens an order (P4 plan §4.1): whoever holds `.view`, or `.approve`, where that key reaches.
// The record's read, and every list that names an order to a reader, ask it.
// And who approved one (P5 plan §7.12), which its goods receipts ask: whoever did posts none of them.
import { type AuthContext } from '../../../../shared/types';
import type { AdministrationApprovalEntrySub } from '../../shared/approval-trail';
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
