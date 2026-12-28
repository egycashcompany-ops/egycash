// How the purchase-order screens read an order (P4 plan §6.2, §7.5, §9.4): pure, so a spec proves each
// rule without a browser, after `lib/rfq-view.ts`.
//
//   • THE ACTS COME FROM THE RECORD (design §13.4 rule 1), and a screen draws only those it can run:
//     the edit, the submission, the decisions, the print, the issue, the two cancels (P4.W1 to P4.W4)
//     and the short-close (P5.W5b); the signed copy's is its card's. A decision and a return stand in the
//     approval panel while it offers them, as a purchase request's do.
//   • WHICH ACT ENDS AN ORDER is the server's word too, by the one of the two it lists: the words that send
//     a reader to it go by that, and never by a quantity (P5.W5b).
//   • WHAT HAS ARRIVED OF AN ORDER is the server's word for it, said only of one that was sent to its
//     supplier; and whether it is late, which nobody sends, is the server's own test (P5.W5a).
//   • WHAT EACH SOURCE OF A LINE STILL HOLDS is worked out here, as the server does (OD-25): what was
//     cancelled is taken off the newest request first. No figure of the record gives it.
//   • WHETHER A DRAFT CAN STILL BE SUBMITTED AS IT STANDS is two rules, the submission's own: an offer
//     has what its live orders left of it, and a request's line what is still to buy of it. Both sum
//     the whole order, since one offer may be split between warehouses. They only mark the lines: the
//     submission judges them again.
//   • THE BRANCH IS SHOWN to whoever reads more than one, by the reach of the key the list asks for
//     and the branch chosen in the top bar, as Fleet's boards do (`modules/fleet/lib/reader-branches.ts`).
import {
  PO_COUNTS_AS_ORDERED,
  PO_TAKES_SIGNED_COPY,
  cairoYmd,
  daysBetweenYmd,
  fromMinorUnits,
  sumMinorUnits,
  toMinorUnits,
  type AdministrationAvailableActionDto,
  type AdministrationPurchaseOrderAction,
  type AdministrationPurchaseOrderAwardLineDto,
  type AdministrationPurchaseOrderAwardOfferDto,
  type AdministrationPurchaseOrderDetailDto,
  type AdministrationPurchaseOrderLineDto,
  type AdministrationPurchaseOrderReceiptStatus,
  type AdministrationPurchaseOrderStatus,
  type MeDto,
} from '@ecms/contracts';
import { type Tone } from '../../../shared/ui/Badge';
import { actOf, panelOffers } from './purchase-request-view';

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

/** What a list needs of an account to say whose branches it reads. */
export type BranchReader = Pick<MeDto, 'permissions' | 'branchId' | 'branchIds'>;

/** Whether an account holds `key` for the whole company, and not for its own branches alone. */
export const holdsOrgWide = (
  me: Pick<MeDto, 'permissions'> | null | undefined,
  key: string,
): boolean => me?.permissions[key] === 'organization';

/** The branches that an account's grants reach, where the key asked of is not held for the whole company. */
const ownBranches = ({ branchId, branchIds }: BranchReader): ReadonlySet<string> =>
  new Set([...(branchId === null ? [] : [branchId]), ...branchIds]);

/**
 * The branch chosen in the top bar, where it narrows what an account reads under `key`, else null: one that
 * the account does not reach, as another reader of the same computer left it, the server passes over.
 */
export const narrowingBranch = (
  me: BranchReader | null | undefined,
  activeBranch: string | null,
  key: string,
): string | null =>
  me != null &&
  activeBranch !== null &&
  (holdsOrgWide(me, key) || ownBranches(me).has(activeBranch))
    ? activeBranch
    : null;

/**
 * Whether a list may hold the documents of more than one branch, so a row says which: by the key the list
 * is read under, a register's `.view` or, of what awaits a decision, `.approve`. The stock's adjustments
 * ask it too (P5.W1b).
 */
export const seesSeveralBranches = (
  me: BranchReader | null | undefined,
  activeBranch: string | null,
  key = 'administrationPurchaseOrder.view',
): boolean => {
  if (me == null) return false;
  if (narrowingBranch(me, activeBranch, key) !== null) return false;
  return holdsOrgWide(me, key) || ownBranches(me).size > 1;
};

/**
 * How many days a document has waited, by the calendar in Cairo: one submitted last night has waited since
 * yesterday, whatever the hours between.
 */
export const waitedDays = (since: string, now: Date): number =>
  Math.max(0, daysBetweenYmd(cairoYmd(new Date(since)), cairoYmd(now)));

// ── What has arrived (P5.W5a) ───────────────────────────────────────────────

/**
 * Whether a screen says what has arrived of an order: once it was sent, and after it closed. The server
 * keeps `notReceived` on one that was never sent, where it would read as goods still awaited.
 */
export const showsSupply = ({ status }: { status: AdministrationPurchaseOrderStatus }): boolean =>
  status === 'issued' || status === 'closed';

/** The word for what has arrived of an order, or null: too early to say, or a row that does not tell. */
export const purchaseOrderSupplyKey = ({
  status,
  receiptStatus,
}: {
  status: AdministrationPurchaseOrderStatus;
  /** An RFQ's orders carry none. */
  receiptStatus?: AdministrationPurchaseOrderReceiptStatus;
}): string | null =>
  receiptStatus !== undefined && showsSupply({ status })
    ? `administration.purchaseOrders.receiptStatus.${receiptStatus}`
    : null;

/**
 * Whether an order's delivery day has passed, by the calendar in Cairo, with something still to come: once
 * all of it came, it has closed. The day itself is not late, as the server judges what is due at a store.
 */
export const purchaseOrderIsLate = (
  {
    status,
    expectedDeliveryAt,
  }: Pick<AdministrationPurchaseOrderDetailDto, 'expectedDeliveryAt' | 'status'>,
  now: Date,
): boolean =>
  status === 'issued' && expectedDeliveryAt !== null && expectedDeliveryAt < cairoYmd(now);

// ── The acts ────────────────────────────────────────────────────────────────

/** The acts the record draws, in the order the server lists them. Its card draws the signed copy's. */
export const PURCHASE_ORDER_RECORD_ACTS = [
  'edit',
  'submit',
  'decide',
  'return',
  'print',
  'issue',
  'cancel',
  'close',
  'cancelRemainder',
] as const satisfies readonly AdministrationPurchaseOrderAction[];

/** A listed act the record has a button for. */
export type PurchaseOrderAct = AdministrationAvailableActionDto & {
  key: (typeof PURCHASE_ORDER_RECORD_ACTS)[number];
};

/** Where the record draws each listed act. */
export interface PurchaseOrderActs {
  header: PurchaseOrderAct[];
  /** The decision and the return, while the approval panel offers them. */
  panel: PurchaseOrderAct[];
}

/**
 * The record's buttons: what the server listed, of the acts drawn here. A decision or a return listed
 * while the panel offers none comes up to the header, so each is drawn once.
 */
export const purchaseOrderActs = ({
  availableActions,
  approvalTrail,
}: Pick<
  AdministrationPurchaseOrderDetailDto,
  'approvalTrail' | 'availableActions'
>): PurchaseOrderActs => {
  const acts = PURCHASE_ORDER_RECORD_ACTS.flatMap((key) =>
    availableActions.flatMap((act): PurchaseOrderAct[] =>
      act.key === key ? [{ ...act, key }] : [],
    ),
  );
  const offers = panelOffers(approvalTrail);
  const inPanel = ({ key }: PurchaseOrderAct): boolean =>
    offers && (key === 'decide' || key === 'return');
  return { header: acts.filter((act) => !inPanel(act)), panel: acts.filter(inPanel) };
};

/**
 * The act that ends an order: its short-close where the record lists it, held or not, else its cancel.
 * Never by what was received: after a receipt that accepted nothing that is nothing, and the order is
 * ended short all the same.
 */
export const endingActOf = (
  order: Pick<AdministrationPurchaseOrderDetailDto, 'availableActions'>,
): 'cancel' | 'close' => (actOf(order, 'close') === undefined ? 'cancel' : 'close');

/**
 * The key that words why an act is held. That one unit is all that is to come has two wordings, since it
 * sends the reader to the act that ends the order.
 */
export const purchaseOrderReasonKey = (
  order: Pick<AdministrationPurchaseOrderDetailDto, 'availableActions'>,
  reason: string,
): string =>
  `administration.purchaseOrders.reasons.${
    reason === 'nothingLeft' && endingActOf(order) === 'close' ? 'nothingLeftClose' : reason
  }`;

// ── The issue and the signed copy (P4.W4) ───────────────────────────────────

/**
 * What to say to whoever issues an order about the paper they hand over, or null: none was printed
 * since the approval, for a preview is not counted; or the last one was printed before a part of the
 * order was cancelled, so it does not say what was. Neither ever holds the issue.
 */
export const issueWarning = ({
  printCount,
  lastPrintedAt,
  remainderCancelledAt,
}: Pick<
  AdministrationPurchaseOrderDetailDto,
  'lastPrintedAt' | 'printCount' | 'remainderCancelledAt'
>): 'notPrinted' | 'printedBeforeCut' | null => {
  if (printCount === 0) return 'notPrinted';
  // Both are the server's ISO instants in UTC, so they compare as they are written.
  return lastPrintedAt !== null &&
    remainderCancelledAt !== null &&
    lastPrintedAt < remainderCancelledAt
    ? 'printedBeforeCut'
    : null;
};

/**
 * Whether the record has a card for the supplier's signed copy: while the order takes one, filed or
 * not, and after that for the one it kept. A cancelled order with none is not one that still waits.
 */
export const showsSignedCopy = ({
  status,
  signedCopy,
}: Pick<AdministrationPurchaseOrderDetailDto, 'signedCopy' | 'status'>): boolean =>
  PO_TAKES_SIGNED_COPY[status] || signedCopy !== null;

// ── An act no answer came to ────────────────────────────────────────────────

/**
 * Whether this reader decided a step of the round on the page. Nobody decides twice in a round
 * (rule B1), so a step in their name is the decision they pressed. One still waiting names nobody.
 */
export const decidedByReader = (
  { approvalTrail }: Pick<AdministrationPurchaseOrderDetailDto, 'approvalTrail'>,
  readerId: string | undefined,
): boolean =>
  readerId !== undefined &&
  (approvalTrail?.steps ?? []).some(({ decidedBy }) => decidedBy?.id === readerId);

/** Whether this reader returned the order since the press made on `pressed`. */
export const returnedByReaderSince = (
  order: Pick<AdministrationPurchaseOrderDetailDto, 'returnedAt' | 'returnedByUserId'>,
  pressed: Pick<AdministrationPurchaseOrderDetailDto, 'returnedAt'>,
  readerId: string | undefined,
): boolean =>
  readerId !== undefined &&
  order.returnedByUserId === readerId &&
  order.returnedAt !== pressed.returnedAt;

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

/**
 * What the order comes to after what was cancelled of it, before tax: the approved net total less that. What
 * has come of it is in it still.
 */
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
