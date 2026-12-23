// "Which RFQs cite this purchase request?" (OD-28.3; P3 plan §7.7, §7.8) — asked by the
// awaiting-sourcing queue, for the hint beside each line, and by the cancel of an approved request or
// of what is left of it, which an RFQ still holding it refuses.
//
// The question runs against the import direction: the RFQ feature imports this one (its sources, the
// branch snapshot), so this one never imports it back. It is inverted, as the item's unit lock and
// the warehouse's holds are (`item-unit-lock.ts`, `warehouse-holds.ts`): this file owns a small
// registry, and the RFQ feature registers its reader at module load.
//
// A CHECK BEFORE THE WRITE, NOT PART OF IT. An RFQ drafted between the cancel's check and its write
// cites a cancelled request; its issue then refuses that source, and P4's claim is the binding
// guard (P3 plan §7.8).
import { type AdministrationRfqStatus } from '@ecms/contracts';

/** One citation: a line of a request, and the RFQ whose line names it as a source. */
export interface RfqCitation {
  purchaseRequestId: string;
  prLineId: string;
  rfqId: string;
  /** Null until the RFQ is issued. */
  number: string | null;
  status: AdministrationRfqStatus;
  /** Whether the RFQ's award chose an offer for the line; false before an award. */
  awarded: boolean;
}

/**
 * The citations of these requests, in ANY status, oldest RFQ first: each question keeps the
 * statuses of its own guard set — the queue `RFQ_CITES_LINES`, the cancel `RFQ_HOLDS_PR`.
 */
export type RfqCitationReader = (purchaseRequestIds: readonly string[]) => Promise<RfqCitation[]>;

const readers: RfqCitationReader[] = [];

/** Called once, at module load, by the feature whose lines cite purchase requests. */
export const registerRfqCitationReader = (reader: RfqCitationReader): void => {
  readers.push(reader);
};

/**
 * Every citation of these requests: none, unasked, for no request. A reader that fails fails the
 * question — a cancel that could not ask must not go through as if nothing cited the request.
 */
export const rfqCitationsOf: RfqCitationReader = async (purchaseRequestIds) =>
  purchaseRequestIds.length === 0
    ? []
    : (await Promise.all(readers.map((reader) => reader(purchaseRequestIds)))).flat();
