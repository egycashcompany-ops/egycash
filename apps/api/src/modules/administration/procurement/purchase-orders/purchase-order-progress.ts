// What orders take of what they name (P4 plan §7.5) — PURE: how much of a line each of its sources
// still holds, what the live orders of an award hold of each offer and of each request's line, what an
// order gives back as it ends or as part of it is cancelled, whose goods a receipt brought, and how a new
// draft shares a quantity out between its sources; and where what an order holds is to go. The claims
// themselves move on the purchase requests, in the submission's transaction
// (`purchase-request-progress.ts`); this counts them.
import { PO_COUNTS_AS_ORDERED, type AdministrationPurchaseOrderStatus } from '@ecms/contracts';
import type { AdministrationPurchaseOrderDoc } from './purchase-order.model';

/** A line's quantity as its sources add up to it, and what was cancelled of it since. */
export interface SourcedLine {
  /** In their stored order, the oldest request first. */
  sources: readonly { qty: number }[];
  cancelledQty: number;
}

/**
 * What each source of a line still holds, in the sources' order (OD-25): what was cancelled is taken
 * off the newest request first, so the oldest need is the last to lose what was ordered for it.
 */
export const heldBySource = ({ sources, cancelledQty }: SourcedLine): number[] => {
  let cancelled = cancelledQty;
  const held: number[] = [];
  for (const { qty } of [...sources].reverse()) {
    const taken = Math.min(qty, cancelled);
    cancelled -= taken;
    held.unshift(qty - taken);
  }
  return held;
};

/** What one source of an order holds of a request's line, named as its paper names it. */
export interface HeldSource {
  purchaseRequestId: string;
  purchaseRequestNumber: string | null;
  prLineId: string;
  itemCode: string;
  qty: number;
}

/** A line with what each of its sources is, as an order keeps them. */
interface CitingLine extends SourcedLine {
  itemCode: string;
  sources: readonly {
    purchaseRequestId: unknown;
    purchaseRequestNumber: string | null;
    prLineId: unknown;
    qty: number;
  }[];
}

/** A line's sources with a quantity of each, those of none left out. */
const sourcesWith = (
  { itemCode, sources }: CitingLine,
  quantities: readonly number[],
): HeldSource[] =>
  sources.flatMap((source, i) => {
    const qty = quantities[i] ?? 0;
    return qty === 0
      ? []
      : [
          {
            purchaseRequestId: String(source.purchaseRequestId),
            purchaseRequestNumber: source.purchaseRequestNumber,
            prLineId: String(source.prLineId),
            itemCode,
            qty,
          },
        ];
  });

/** What an order gives back as it ends: what each of its sources still holds, and a draft nothing. */
export const heldSourcesOf = ({
  status,
  lines,
}: {
  status: AdministrationPurchaseOrderStatus;
  lines: readonly CitingLine[];
}): HeldSource[] =>
  !PO_COUNTS_AS_ORDERED[status]
    ? []
    : lines.flatMap((line) => sourcesWith(line, heldBySource(line)));

/**
 * What a cancel of part of its lines gives back, `cuts` by line id: what each source holds before it
 * less what it holds after, so it leaves the newest request first (OD-25), and two cancels one after
 * the other give back what one of both would.
 */
export const releasedSourcesOf = (
  lines: readonly (CitingLine & { _id: unknown })[],
  cuts: ReadonlyMap<string, number>,
): HeldSource[] =>
  lines.flatMap((line) => {
    const after = heldBySource({
      ...line,
      cancelledQty: line.cancelledQty + (cuts.get(String(line._id)) ?? 0),
    });
    return sourcesWith(
      line,
      heldBySource(line).map((qty, i) => qty - (after[i] ?? 0)),
    );
  });

/** How far a line has come: what of its quantity arrived. */
interface ReceivedOfLine {
  _id: unknown;
  qty: number;
  receivedQty: number;
  sources: readonly { purchaseRequestId: unknown; qty: number }[];
}

/**
 * The requests a receipt brought goods for, each once: `lines` as the receipt left them, and what it
 * `accepted` of each by its id. What has arrived of a line goes to its sources in their order, the oldest
 * request first (OD-25 A), so one gained where its share of all that arrived grew.
 */
export const requestsReceivedFor = (
  lines: readonly ReceivedOfLine[],
  accepted: ReadonlyMap<string, number>,
): string[] => [
  ...new Set(
    lines.flatMap(({ _id, qty, receivedQty, sources }) => {
      // What has not arrived is taken off the newest first, as what is cancelled is.
      const shares = (received: number) => heldBySource({ sources, cancelledQty: qty - received });
      const before = shares(receivedQty - (accepted.get(String(_id)) ?? 0));
      const after = shares(receivedQty);
      return sources.flatMap(({ purchaseRequestId }, i) =>
        (after[i] ?? 0) > (before[i] ?? 0) ? [String(purchaseRequestId)] : [],
      );
    }),
  ),
];

/** The purchase requests an order buys for, each once, those it holds nothing of any more among them. */
export const citedRequestIds = (
  lines: readonly { sources: readonly { purchaseRequestId: unknown }[] }[],
): string[] => [
  ...new Set(
    lines.flatMap(({ sources }) =>
      sources.map(({ purchaseRequestId }) => String(purchaseRequestId)),
    ),
  ),
];

/**
 * Where an order's goods are to go: the warehouses its lines name, or their branches, each once. A
 * line cancelled in full before then brings nothing anywhere.
 */
export const deliveredTo = (
  { lines }: Pick<AdministrationPurchaseOrderDoc, 'lines'>,
  field: 'deliveryWarehouseId' | 'deliveryBranchId',
): string[] => [
  ...new Set(
    lines.flatMap(({ [field]: id, qty, cancelledQty }) =>
      id === null || cancelledQty >= qty ? [] : [String(id)],
    ),
  ),
];

/** An order as its award counts it. */
export interface OrderOfAward {
  status: AdministrationPurchaseOrderStatus;
  lines: readonly {
    quotationLineId: unknown;
    qty: number;
    cancelledQty: number;
    sources: readonly { prLineId: unknown; qty: number }[];
  }[];
}

/** What the live orders of one award hold, by the offer's line and by the request's. */
export interface Holdings {
  ofOffer: (quotationLineId: string) => number;
  ofSource: (prLineId: string) => number;
}

/** What `orders`, those of one award, hold together: a draft nothing, nor one that gave it back. */
export const holdingsOf = (orders: readonly OrderOfAward[]): Holdings => {
  const byOffer = new Map<string, number>();
  const bySource = new Map<string, number>();
  const add = (sums: Map<string, number>, id: unknown, qty: number): void => {
    sums.set(String(id), (sums.get(String(id)) ?? 0) + qty);
  };
  for (const line of orders
    .filter(({ status }) => PO_COUNTS_AS_ORDERED[status])
    .flatMap(({ lines }) => lines)) {
    add(byOffer, line.quotationLineId, line.qty - line.cancelledQty);
    const held = heldBySource(line);
    line.sources.forEach(({ prLineId }, i) => {
      add(bySource, prLineId, held[i] ?? 0);
    });
  }
  return {
    ofOffer: (id) => byOffer.get(id) ?? 0,
    ofSource: (id) => bySource.get(id) ?? 0,
  };
};

/**
 * Whether the live orders of an award hold more of an offer that `order` buys than its quotation has
 * (P4 plan §7.5). A submission asks it after it wrote its own order, so what they hold is counted with
 * that order among them, and all of an offer may be held.
 */
export const holdsMoreThanOffered = (
  order: { lines: readonly { quotationLineId: unknown }[] },
  offers: readonly { quotationLineId: unknown; offeredQty: number }[],
  orders: readonly OrderOfAward[],
): boolean => {
  const bought = new Set(order.lines.map(({ quotationLineId }) => String(quotationLineId)));
  const holdings = holdingsOf(orders);
  return offers.some(({ quotationLineId, offeredQty }) => {
    const id = String(quotationLineId);
    return bought.has(id) && holdings.ofOffer(id) > offeredQty;
  });
};

/** Where one request's line stands in the order needs are met (OD-25). */
interface Placed {
  approvedAt: Date | null;
  /** The request's id, then the line's, as the database spells them. */
  key: string;
}

/**
 * The oldest request first: by when each was approved, then by its id, then by the line's. One whose
 * request can no longer be read comes last.
 */
export const oldestFirst = (a: Placed, b: Placed): number => {
  const at = (placed: Placed): number => placed.approvedAt?.getTime() ?? Number.POSITIVE_INFINITY;
  if (at(a) !== at(b)) return at(a) < at(b) ? -1 : 1;
  return a.key < b.key ? -1 : Number(a.key > b.key);
};

/** A source as a new draft may take it. */
export interface SourceToFill {
  /** What is still to buy of it. */
  openQty: number;
  /** What the RFQ cited of it, and what the live orders of this award already hold of that. */
  citedQty: number;
  heldQty: number;
}

/**
 * How a new draft shares out what is left of an offer: the sources filled in turn, oldest first, each
 * up to what is still to buy of it and to what this award was asked for it. The buyer may change it.
 */
export const defaultSplit = (left: number, sources: readonly SourceToFill[]): number[] => {
  let remaining = Math.max(0, left);
  return sources.map(({ openQty, citedQty, heldQty }) => {
    const qty = Math.max(0, Math.min(openQty, citedQty - heldQty, remaining));
    remaining -= qty;
    return qty;
  });
};
