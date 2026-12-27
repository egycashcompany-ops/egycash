// What the issued orders still bring, as two readers ask it.
//
// What is on order, «قيد التوريد», as a reader of the stock sees it beside what a store holds (P5 plan
// §7.14): of the orders their own `.view` reaches, whichever stores those are delivered to. Whoever sees
// no order is told nothing, which is not the same as being told that nothing is coming.
//
// The lines due at the stores of whoever receives there (§4.1), who need no key to an order: whoever
// bought them, by the branches the goods go to, and with no price.
import { type ListAdministrationReceivableQuery, type Paginated } from '@ecms/contracts';
import { branchScopeBranches } from '../../../../shared/base/branch-scope';
import { scopeSelector, type AuthContext } from '../../../../shared/types';
import { approversOf } from './purchase-order-readers';
import {
  administrationPurchaseOrderRepository as repository,
  type PurchaseOrderLinesDueReach,
  type PurchaseOrderLinesDueRow,
  type PurchaseOrderToCome,
  type PurchaseOrderToComeOf,
} from './purchase-order.repository';

const VIEW = 'administrationPurchaseOrder.view';

/** What is still to come of `of`'s items to its stores, or null for a reader who sees no order. */
export const purchaseOrdersToCome = async (
  of: PurchaseOrderToComeOf,
  reader: AuthContext,
): Promise<readonly PurchaseOrderToCome[] | null> => {
  // Judged by what the key reaches and not by holding it: one that reaches no branch sees no order.
  const scope = scopeSelector(reader, VIEW);
  const reached = branchScopeBranches(scope);
  if (reached !== 'all' && reached.length === 0) return null;
  if (of.warehouses.length === 0 || of.itemIds.length === 0) return [];
  return repository.toCome(of, scope);
};

/** What one issued order still brings to one store, and whoever approved the order. */
export type PurchaseOrderLinesDue = Omit<
  PurchaseOrderLinesDueRow,
  'approvalSteps' | 'approvalRounds'
> & { approverUserIds: string[] };

/** One page of what is due within a receiver's reach, by order and store (P5 plan §4.1). */
export const purchaseOrderLinesDue = async (
  query: ListAdministrationReceivableQuery,
  reach: PurchaseOrderLinesDueReach,
): Promise<Paginated<PurchaseOrderLinesDue>> => {
  const { items, meta } = await repository.linesDue(query, reach);
  return {
    items: items.map(({ approvalSteps, approvalRounds, ...due }) => ({
      ...due,
      approverUserIds: approversOf({ approvalSteps, approvalRounds }),
    })),
    meta,
  };
};
