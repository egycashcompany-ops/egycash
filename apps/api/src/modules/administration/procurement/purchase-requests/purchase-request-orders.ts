// "Which orders buy for this purchase request?" (P4 plan §6.7, §7.7) — asked by the request's record,
// by the hint beside each line of the awaiting-sourcing queue, and by a cancel that something ordered
// refuses, which names the orders.
//
// The question runs against the import direction, so it is inverted as "which RFQs cite it?" is
// (`purchase-request-citations.ts`): this file owns a small registry, and the order feature registers
// its reader at module load. It informs; the claim in `purchase-request-progress.ts` binds.
import {
  PO_CONTENT_EDITABLE,
  type AdministrationAwardedLineOrderDto,
  type AdministrationPurchaseOrderRefDto,
  type AdministrationPurchaseOrderStatus,
} from '@ecms/contracts';
import { type AuthContext } from '../../../../shared/types';
import { type RfqCitation } from './purchase-request-citations';

/** One source of an order: a line of a request, and the order that names it. */
export interface PurchaseOrderCitation {
  purchaseRequestId: string;
  prLineId: string;
  orderId: string;
  /** Null until the order is submitted. */
  number: string | null;
  status: AdministrationPurchaseOrderStatus;
  /** The RFQ whose award it is written from, or null. */
  rfqId: string | null;
  /** What the order holds of the line: 0 on a draft, and on one that gave everything back. */
  heldQty: number;
  /** Whether the reader who asked may open the order. */
  opens: boolean;
}

/** The orders citing these requests, in ANY status, newest first, whoever `reader` is. */
export type PurchaseOrderCitationReader = (
  purchaseRequestIds: readonly string[],
  reader: AuthContext,
) => Promise<PurchaseOrderCitation[]>;

const readers: PurchaseOrderCitationReader[] = [];

/** Called once, at module load, by the feature whose lines buy for purchase requests. */
export const registerPurchaseOrderCitationReader = (reader: PurchaseOrderCitationReader): void => {
  readers.push(reader);
};

/** Every order citing these requests: none, unasked, for no request. A reader that fails, fails it. */
export const orderCitationsOf: PurchaseOrderCitationReader = async (purchaseRequestIds, reader) =>
  purchaseRequestIds.length === 0
    ? []
    : (await Promise.all(readers.map((read) => read(purchaseRequestIds, reader)))).flat();

/** The orders the reader may open, each once: its number and its status, never a price (OD-73 A). */
export const openOrdersOf = (
  citations: readonly PurchaseOrderCitation[],
): AdministrationPurchaseOrderRefDto[] => {
  const orders = new Map<string, AdministrationPurchaseOrderRefDto>();
  for (const { orderId, number, status, opens } of citations) {
    if (opens) orders.set(orderId, { id: orderId, number, status });
  }
  return [...orders.values()];
};

/** The numbers of the orders that hold something of the line, newest first, each once. */
export const holdersOf = (
  citations: readonly PurchaseOrderCitation[],
  prLineId: string,
): string[] => [
  ...new Set(
    citations.flatMap((order) =>
      order.prLineId === prLineId && order.heldQty > 0 && order.number !== null
        ? [order.number]
        : [],
    ),
  ),
];

/**
 * What became of the line under the award of an RFQ that cites it (P4 plan §7.7): ordered, by the
 * newest order that holds it; named by a draft; or neither yet. Null while the award chose no offer
 * for the line. A reader who may not open that order is told that one holds it, without its number.
 */
export const awardedLineOrder = (
  { awarded, rfqId, prLineId }: Pick<RfqCitation, 'awarded' | 'rfqId' | 'prLineId'>,
  citations: readonly PurchaseOrderCitation[],
): AdministrationAwardedLineOrderDto | null => {
  if (!awarded) return null;
  const orders = citations.filter((one) => one.rfqId === rfqId && one.prLineId === prLineId);
  const holder = orders.find((order) => order.heldQty > 0);
  if (holder !== undefined) {
    return { state: 'ordered', number: holder.opens ? holder.number : null };
  }
  const drafted = orders.some((order) => PO_CONTENT_EDITABLE[order.status]);
  return { state: drafted ? 'drafted' : 'notOrdered', number: null };
};
