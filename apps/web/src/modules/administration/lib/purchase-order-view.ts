// How the purchase-order screens read an order (P4 plan §6.2, §7.5, §9.4): pure, so a spec proves each
// rule without a browser, after `lib/rfq-view.ts`.
//
//   • THE ACTS COME FROM THE RECORD (design §13.4 rule 1), and a screen draws only those it can run:
//     a draft's edit, submission and cancel (P4.W1, P4.W2). The cancel of an order submitted since says
//     more to whoever presses it, so its dialog comes with the decisions'.
//   • WHAT EACH SOURCE OF A LINE STILL HOLDS is worked out here, as the server does (OD-25): what was
//     cancelled is taken off the newest request first. No figure of the record gives it.
//   • WHETHER A DRAFT CAN STILL BE SUBMITTED AS IT STANDS is two rules, the submission's own: an offer
//     has what its live orders left of it, and a request's line what is still to buy of it. Both sum
//     the whole order, since one offer may be split between warehouses. They only mark the lines: the
//     submission judges them again.
//   • THE BRANCH IS SHOWN to whoever reads more than one, by the reach of the key the register asks for
//     and the branch chosen in the top bar, as Fleet's boards do (`modules/fleet/lib/reader-branches.ts`).
import {
  PO_CONTENT_EDITABLE,
  PO_COUNTS_AS_ORDERED,
  fromMinorUnits,
  sumMinorUnits,
  toMinorUnits,
  type AdministrationAvailableActionDto,
  type AdministrationPurchaseOrderAction,
  type AdministrationPurchaseOrderAwardLineDto,
  type AdministrationPurchaseOrderAwardOfferDto,
  type AdministrationPurchaseOrderDetailDto,
  type AdministrationPurchaseOrderLineDto,
  type AdministrationPurchaseOrderStatus,
  type MeDto,
} from '@ecms/contracts';
import { type Tone } from '../../../shared/ui/Badge';

// ── Words and tones ─────────────────────────────────────────────────────────

/** Each status's pill. An order sent is still on its way, so it is not the green of one settled. */
export const PURCHASE_ORDER_STATUS_TONE: Readonly<Record<AdministrationPurchaseOrderStatus, Tone>> =
  {
    draft: 'neutral',
    pendingApproval: 'warning',
    approved: 'success',
    issued: 'info',
    closed: 'neutral',
    rejected: 'danger',
    cancelled: 'neutral',
  };

/**
 * The word an order without a number goes by: «مسودة» / "Draft" while it is one, and «بلا رقم» / "No
 * number" once it was cancelled as a draft, whose pill already says «ملغى».
 */
export const purchaseOrderUnnumberedKey = (status: AdministrationPurchaseOrderStatus): string =>
  status === 'draft'
    ? 'administration.purchaseOrders.unnumbered'
    : 'administration.purchaseOrders.noNumber';

/** Whether cancelling asks a reason: of an order that took a number, one returned to a draft too. */
export const purchaseOrderCancelNeedsReason = ({ number }: { number: string | null }): boolean =>
  number !== null;

/** What the register needs of an account to say whose branches it reads. */
export type BranchReader = Pick<MeDto, 'permissions' | 'branchId' | 'branchIds'>;

/** Whether the register may hold the orders of more than one branch, so a row says which. */
export const seesSeveralBranches = (
  me: BranchReader | null | undefined,
  activeBranch: string | null,
): boolean => {
  if (me == null) return false;
  if (me.permissions['administrationPurchaseOrder.view'] === 'organization') {
    return activeBranch === null;
  }
  const branches = new Set([...(me.branchId === null ? [] : [me.branchId]), ...me.branchIds]);
  return branches.size > 1 && !(activeBranch !== null && branches.has(activeBranch));
};

// ── The acts ────────────────────────────────────────────────────────────────

/** The acts the record's header draws, in the order the server lists them. */
export const PURCHASE_ORDER_RECORD_ACTS = [
  'edit',
  'submit',
  'cancel',
] as const satisfies readonly AdministrationPurchaseOrderAction[];

/** A listed act the header has a button for. */
export type PurchaseOrderAct = AdministrationAvailableActionDto & {
  key: (typeof PURCHASE_ORDER_RECORD_ACTS)[number];
};

/** The record's buttons: what the server listed on a draft, of the acts drawn here. */
export const purchaseOrderActs = ({
  status,
  availableActions,
}: Pick<
  AdministrationPurchaseOrderDetailDto,
  'availableActions' | 'status'
>): PurchaseOrderAct[] =>
  PO_CONTENT_EDITABLE[status]
    ? PURCHASE_ORDER_RECORD_ACTS.flatMap((key) =>
        availableActions.flatMap((act) => (act.key === key ? [{ ...act, key }] : [])),
      )
    : [];

// ── What an order holds ─────────────────────────────────────────────────────

/** Whether an order still has its quantities ordered: from its submission until it ends. */
export const stillOrdered = ({
  status,
}: Pick<AdministrationPurchaseOrderDetailDto, 'status'>): boolean => PO_COUNTS_AS_ORDERED[status];

/** What each source of a line still holds, in the sources' order: the newest loses first (OD-25). */
export const heldBySource = ({
  sources,
  cancelledQty,
}: Pick<AdministrationPurchaseOrderLineDto, 'cancelledQty'> & {
  sources: readonly { qty: number }[];
}): number[] => {
  let cancelled = cancelledQty;
  return [...sources]
    .reverse()
    .map(({ qty }) => {
      const taken = Math.min(qty, cancelled);
      cancelled -= taken;
      return qty - taken;
    })
    .reverse();
};

/** What is still on order, before tax: the approved net total less what was cancelled since. */
export const remainingTotal = ({
  netTotal,
  cancelledTotal,
}: Pick<AdministrationPurchaseOrderDetailDto, 'cancelledTotal' | 'netTotal'>): number =>
  fromMinorUnits(sumMinorUnits([toMinorUnits(netTotal), -toMinorUnits(cancelledTotal)]));

// ── What may still be ordered, and what a draft can no longer take ──────────

/** Whether something of what the award gave a supplier is left to order. */
export const stillToOrder = ({
  lines,
}: Pick<AdministrationPurchaseOrderAwardOfferDto, 'lines'>): boolean =>
  lines.some(({ orderableQty }) => orderableQty > 0);

/** What is left of what a draft asks too much of; a key absent has enough. */
export interface TakenSince {
  /** By quotation line: what the live orders left of the offer. */
  offers: ReadonlyMap<string, number>;
  /** By purchase-request line: what is still to buy of it. */
  sources: ReadonlyMap<string, number>;
}

/** Sums `qty` by `key`, leaving out what has none. */
const totalsBy = <T extends { qty: number }>(
  rows: readonly T[],
  key: (row: T) => string | null,
): Map<string, number> => {
  const totals = new Map<string, number>();
  for (const row of rows) {
    const id = key(row);
    if (id !== null) totals.set(id, (totals.get(id) ?? 0) + row.qty);
  }
  return totals;
};

/**
 * What lines ask for beyond what is left, by the submission's own two rules: a draft's as it was saved
 * (what was taken of it since), or the editor's as they are typed (P4.W2).
 */
export const takenSince = (
  lines: readonly (Pick<AdministrationPurchaseOrderLineDto, 'qty' | 'quotationLineId'> & {
    sources: readonly { prLineId: string; qty: number }[];
  })[],
  offered: readonly Pick<
    AdministrationPurchaseOrderAwardLineDto,
    'offeredQty' | 'orderedQty' | 'quotationLineId' | 'sources'
  >[],
): TakenSince => {
  const asked = totalsBy(lines, ({ quotationLineId }) => quotationLineId);
  const wanted = totalsBy(
    lines.flatMap(({ sources }) => sources),
    ({ prLineId }) => prLineId,
  );
  const short = (left: number, qty: number | undefined): boolean => qty !== undefined && qty > left;
  return {
    offers: new Map(
      offered.flatMap(({ quotationLineId, offeredQty, orderedQty }) => {
        const left = Math.max(0, offeredQty - orderedQty);
        return short(left, asked.get(quotationLineId)) ? [[quotationLineId, left] as const] : [];
      }),
    ),
    sources: new Map(
      offered
        .flatMap(({ sources }) => sources)
        .flatMap(({ prLineId, openQty }) =>
          short(openQty, wanted.get(prLineId)) ? [[prLineId, openQty] as const] : [],
        ),
    ),
  };
};
