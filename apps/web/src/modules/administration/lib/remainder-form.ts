// The cancel of a part, of a purchase order or of a request of either kind (P4 plan §7.7, §9.4; P4.W3; P6
// plan §7.5; P6.W5a): what each line has left, what the boxes say, and the body they send. Pure, so a spec
// proves each rule without a browser. The server judges every cancel again (`remainderRefusal`, one for each
// document).
//
//   • WHAT IS LEFT IS NOT THE SAME THING ON THE THREE. An order's line has what is still to come of it, so
//     what was received stays; a purchase request's has what no order holds yet; and a material request's
//     what its store has still to give (`leftToIssue`), so what was issued stays.
//   • ONLY WHAT THE READER TYPED IS KEPT. A request's boxes open filled with all that is left, so an
//     untouched box follows the record when it is read again, and one typed in stays as it was typed.
//   • A CANCEL THAT WOULD LEAVE NOTHING TO COME ON AN ORDER is not one of a part, whatever came of it
//     before: the act is the one that ends the order (`endingActOf`). A request has no such rule, since
//     what its orders hold stays.
//   • THE BODY NAMES ITS LINES ALWAYS, though a request's need not, so a refusal of one finds it again.
import {
  type AdministrationPurchaseOrderDetailDto,
  type AdministrationPurchaseOrderLineDto,
  type AdministrationPurchaseRequestLineDto,
  type CancelAdministrationPurchaseOrderRemainder,
} from '@ecms/contracts';

/** A line, and how much of it may still be cancelled. */
export interface RemainderLine {
  lineId: string;
  left: number;
}

/** What the reader typed, by line: a line they did not touch has no key. */
export type TypedRemainder = Readonly<Record<string, string>>;

type OrderLine = Pick<AdministrationPurchaseOrderLineDto, 'cancelledQty' | 'qty' | 'receivedQty'>;

/** What is still to come of an order's line. */
export const orderLineLeft = ({ qty, receivedQty, cancelledQty }: OrderLine): number =>
  Math.max(0, qty - receivedQty - cancelledQty);

/**
 * Of an order's requests that have closed already, those that a cut may still take from: one whose lines
 * have all come loses nothing. One that no line names is kept, since nothing says that it loses nothing.
 */
export const closedRequestsToLose = ({
  closedRequests,
  lines,
}: Pick<AdministrationPurchaseOrderDetailDto, 'closedRequests' | 'lines'>): string[] =>
  closedRequests.filter((number) => {
    const its = lines.filter(({ sources }) =>
      sources.some(({ purchaseRequestNumber }) => purchaseRequestNumber === number),
    );
    return its.length === 0 || its.some((line) => orderLineLeft(line) > 0);
  });

/** What no order holds yet of a request's line. */
export const requestLineLeft = ({
  qty,
  cancelledQty,
  orderedQty,
}: Pick<AdministrationPurchaseRequestLineDto, 'cancelledQty' | 'orderedQty' | 'qty'>): number =>
  Math.max(0, qty - cancelledQty - orderedQty);

/** What a line's box holds: as typed, or else, where `all` is offered, everything left of it. */
export const remainderValue = (
  { lineId, left }: RemainderLine,
  typed: TypedRemainder,
  all: boolean,
): string => typed[lineId] ?? (all && left > 0 ? String(left) : '');

/** Whether a box asks for more than is left of its line; an empty one asks for nothing. */
export const remainderTooLarge = ({ left }: RemainderLine, value: string): boolean =>
  Number(value) > left;

/** What the boxes cancel, in the lines' order: an empty box and a zero cancel nothing. */
export const remainderCuts = (
  lines: readonly RemainderLine[],
  typed: TypedRemainder,
  all: boolean,
): { lineId: string; qty: number }[] =>
  lines.flatMap((line) => {
    const qty = Number(remainderValue(line, typed, all));
    return qty > 0 ? [{ lineId: line.lineId, qty }] : [];
  });

/** Whether cuts that all fit their lines would leave nothing to come on the order, as the server asks. */
export const remainderLeavesNothing = (
  lines: readonly (OrderLine & { lineId: string })[],
  cuts: readonly { lineId: string; qty: number }[],
): boolean => {
  const left = new Map(lines.map((line) => [line.lineId, orderLineLeft(line)]));
  if (cuts.length === 0 || cuts.some(({ lineId, qty }) => qty > (left.get(lineId) ?? 0))) {
    return false;
  }
  const toCome = lines.reduce((sum, line) => sum + orderLineLeft(line), 0);
  return toCome - cuts.reduce((sum, { qty }) => sum + qty, 0) <= 0;
};

/** What a press sent of a line, and what was cancelled of it when it was pressed. */
export interface SentCut {
  lineId: string;
  qty: number;
  before: number;
}

/**
 * Whether every line has since lost what a press sent of it: a press no answer came to is one of a part,
 * and the reader may have cancelled another part, here or elsewhere, that the record shows in their name.
 */
export const remainderHeld = (
  sent: readonly SentCut[],
  lines: readonly { lineId: string; cancelled: number }[],
): boolean => {
  const cancelled = new Map(lines.map((line) => [line.lineId, line.cancelled]));
  return sent.every(({ lineId, qty, before }) => (cancelled.get(lineId) ?? 0) >= before + qty);
};

/** The body each document's act takes; null while a box asks for too much, or none cancels any. */
export const remainderBody = (
  version: number,
  reason: string,
  lines: readonly RemainderLine[],
  typed: TypedRemainder,
  all: boolean,
): CancelAdministrationPurchaseOrderRemainder | null => {
  const cuts = remainderCuts(lines, typed, all);
  if (
    cuts.length === 0 ||
    lines.some((line) => remainderTooLarge(line, remainderValue(line, typed, all)))
  ) {
    return null;
  }
  return { version, reason: reason.trim(), lines: cuts };
};
