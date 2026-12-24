// What may be ordered of an award now (P4 plan §7.5, §7.8) — PURE: each winning quotation's lines as
// they stand between what was offered, what the live orders already took and what is still to buy of
// the requests behind them. Stored nowhere: the submission counts it again, and binds.
import type { SourceableLine } from '../purchase-requests/index';
import type { AwardedLine, RfqAwardView, WinningQuotation } from '../rfqs/index';
import {
  defaultSplit,
  holdingsOf,
  oldestFirst,
  type OrderOfAward,
} from './purchase-order-progress';
import { takesWholeQuotation } from './purchase-order-rules';

/** One request's line behind a won line. */
export interface OrderableSource {
  source: AwardedLine['sources'][number];
  /** The request as it is now, or null when it can no longer be read. */
  found: SourceableLine | null;
  /** What is still to buy of it: nothing of a request no longer approved. */
  openQty: number;
  /** What a new draft takes of it before the buyer changes anything. */
  defaultQty: number;
}

export interface OrderableLine {
  line: AwardedLine;
  /** What the live orders hold of the offer. */
  orderedQty: number;
  /** What a draft may take of it: no more than the offer has left, nor than is still to buy. */
  orderableQty: number;
  sources: OrderableSource[];
}

export interface OrderableOffer {
  quotation: WinningQuotation;
  /** Whether a new draft, as it comes filled in, takes the whole quotation (P4Q-4). */
  takesWhole: boolean;
  lines: OrderableLine[];
}

/** What is still to buy of a request's line. */
const openOf = (found: SourceableLine | null): number =>
  found?.sourceable === true ? found.sourceableQty : 0;

/** A source by the request and the line it names, as the database spells them. */
const keyOf = ({ purchaseRequestId, prLineId }: OrderableSource['source']): string =>
  `${String(purchaseRequestId)}:${String(prLineId)}`;

const sumOf = (quantities: readonly number[]): number =>
  quantities.reduce((sum, qty) => sum + qty, 0);

/**
 * The award's offers as a new order may take them. `foundOf` answers each source's request line, and
 * `orders` are every order of the award, whoever may open them.
 */
export const orderableOffers = (
  award: RfqAwardView,
  foundOf: (source: AwardedLine['sources'][number]) => SourceableLine | null,
  orders: readonly OrderOfAward[],
): OrderableOffer[] => {
  const holdings = holdingsOf(orders);
  const orderableLine = (line: AwardedLine): OrderableLine => {
    const orderedQty = holdings.ofOffer(String(line.quotationLineId));
    const leftQty = Math.max(0, line.offeredQty - orderedQty);
    const sources = line.sources
      .map((source) => {
        const found = foundOf(source);
        return { source, found, approvedAt: found?.approvedAt ?? null, key: keyOf(source) };
      })
      .sort(oldestFirst);
    const split = defaultSplit(
      leftQty,
      sources.map(({ source, found }) => ({
        openQty: openOf(found),
        citedQty: source.qty,
        heldQty: holdings.ofSource(String(source.prLineId)),
      })),
    );
    return {
      line,
      orderedQty,
      orderableQty: Math.min(leftQty, sumOf(sources.map(({ found }) => openOf(found)))),
      sources: sources.map(({ source, found }, i) => ({
        source,
        found,
        openQty: openOf(found),
        defaultQty: split[i] ?? 0,
      })),
    };
  };
  return award.quotations.map((quotation) => {
    const lines = quotation.lines.map(orderableLine);
    const asFilled = lines.map(({ line, sources }) => ({
      qty: sumOf(sources.map(({ defaultQty }) => defaultQty)),
      cancelledQty: 0,
      unitPriceMinor: line.unitPriceMinor,
    }));
    return { quotation, takesWhole: takesWholeQuotation(asFilled, quotation), lines };
  });
};
