// What is due at the stores a reader receives in (P5 plan §4.1; design §7.10): the lines still to come of
// the issued orders, by order and store, whoever bought the goods. A receipt is begun from it, so it lists
// what a create would take: the lines that go to a branch `.create` reaches whole, under the top bar's
// choice (ADR-028). A key held over a department reaches no whole branch, and is shown nothing.
//
// It says no price, whatever else the reader may open (§9.3), and of whoever approved an order only
// whether this reader is among them.
import {
  type AdministrationGoodsReceiptDraftRefDto,
  type ListAdministrationReceivableQuery,
  type Paginated,
} from '@ecms/contracts';
import { directoryProfileService } from '../../../../platform/directory';
import { branchScopeBranches, writableBranches } from '../../../../shared/base/branch-scope';
import { scopeSelector, type AuthContext } from '../../../../shared/types';
import {
  purchaseOrderLinesDue,
  type PurchaseOrderLinesDue,
} from '../../procurement/purchase-orders/index';
import { activeBranchIds } from '../../shared/branch-scope';
import { cairoYmd, isExpired } from '../../shared/cairo-day';
import { draftRefOf } from '../../shared/draft-refs';
import { CREATE } from './goods-receipt-lifecycle';
import { administrationGoodsReceiptRepository as repository } from './goods-receipt.repository';

/** What one order still brings to one store, as whoever receives there is told of it. */
export type ReceivableOrder = Omit<PurchaseOrderLinesDue, 'approverUserIds'> & {
  /** Whether the day it was to come has passed. */
  isLate: boolean;
  /** The drafts of the order at that store, oldest first. They hold none of its lines back. */
  drafts: AdministrationGoodsReceiptDraftRefDto[];
  /** Whether this reader may post a receipt of it: nobody who approved the order does (A2). */
  mayPost: boolean;
};

/** One page of what is due to this reader. */
export const receivableOf = async (
  query: ListAdministrationReceivableQuery,
  ctx: AuthContext,
): Promise<Paginated<ReceivableOrder>> => {
  const scope = scopeSelector(ctx, CREATE);
  // The selector also covers the branch of a department that the key is held over, where a create is
  // refused.
  const branches = await writableBranches(ctx, CREATE, branchScopeBranches(scope), activeBranchIds);
  if (branches !== 'all' && branches.length === 0) {
    const { page, pageSize } = query;
    return { items: [], meta: { page, pageSize, totalItems: 0, totalPages: 1 } };
  }
  const { items, meta } = await purchaseOrderLinesDue(query, { scope, branches });

  const drafts = await repository.draftsAt([
    ...new Set(items.map(({ purchaseOrderId }) => String(purchaseOrderId))),
  ]);
  const beside = items.map(({ purchaseOrderId, warehouseId }) =>
    drafts.filter(
      (draft) =>
        draft.purchaseOrderId.equals(purchaseOrderId) && draft.warehouseId.equals(warehouseId),
    ),
  );
  // One read of the names, for the whole page.
  const writers = await directoryProfileService.resolve(
    beside.flat().map(({ createdBy }) => String(createdBy)),
  );
  const today = cairoYmd(new Date());
  return {
    items: items.map(({ approverUserIds, ...due }, i) => ({
      ...due,
      isLate: due.expectedDeliveryAt !== null && isExpired(due.expectedDeliveryAt, today),
      drafts: (beside[i] ?? []).map((draft) => draftRefOf(draft, writers)),
      mayPost: !approverUserIds.includes(ctx.userId),
    })),
    meta,
  };
};
