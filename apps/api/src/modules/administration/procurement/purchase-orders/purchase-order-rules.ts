// A purchase order's pure rules (P4 plan §4.2, §4.4, §6.2): whether its creator has a place to draft
// it from, which award it may be written from, what its lines may take of that award and of the
// requests behind it, which warehouse, item and supplier it may name, what its money may be and when
// it stands above the quotation's, what it must hold to be submitted and who signs it, what prints of
// it, when its cancel needs a reason, what of it may be cancelled in part, what has arrived of it, what a
// goods receipt may add and what a supplier return would do to it, which act ends it, and what its record
// offers each reader. No database and no clock: the service reads the facts, and these decide.
import {
  ErrorCodes,
  PO_APPROVAL_PENDING,
  PO_CONTENT_EDITABLE,
  PO_PRINTS_RECORD,
  PO_RECEIVABLE,
  orderTotals,
  scaleMinorUnits,
  sumMinorUnits,
  type AdministrationAvailableActionDto,
  type AdministrationPurchaseOrderAction,
  type AdministrationPurchaseOrderActionReason,
  type AdministrationPurchaseOrderCancelProblem,
  type AdministrationPurchaseOrderCloseProblem,
  type AdministrationPurchaseOrderDraftProblem,
  type AdministrationPurchaseOrderPrintProblem,
  type AdministrationPurchaseOrderReceiptStatus,
  type AdministrationPurchaseOrderReceiveProblem,
  type AdministrationPurchaseOrderRemainderProblem,
  type AdministrationPurchaseOrderStatus,
  type AdministrationPurchaseOrderSubmitProblem,
  type AdministrationReturnOutcome,
  type AdministrationSignatoryRole,
  type ApiErrorDetail,
} from '@ecms/contracts';
import { AppError, InternalError } from '../../../../shared/errors';
import { placementRefusal, type PlacementProblem } from '../../people/index';
import { isExpired } from '../../shared/cairo-day';
import { judgeChainAct, type ViewerPlace } from '../../shared/chain-acts';
import { availableActions, findTransition } from '../../shared/lifecycle';
import type { PairFacts } from '../../shared/separation-of-duties';
import type { SourceableLine } from '../purchase-requests/index';
import {
  PURCHASE_ORDER_ACTS,
  PURCHASE_ORDER_ACT_KEYS,
  PURCHASE_ORDER_TRANSITIONS,
} from './purchase-order-lifecycle';
import type { PurchaseOrderReceipts } from './purchase-order-receipts';

/**
 * 422 `ADMINISTRATION_INVALID_TRANSITION`: the act is not defined from the order's status. Ranked
 * above a stale version (design §5.15): a retry with a fresh version cannot help.
 */
export const invalidTransition = (status: AdministrationPurchaseOrderStatus): AppError => {
  const message = `a purchase order in ${status} cannot be changed this way`;
  return new AppError(ErrorCodes.ADMINISTRATION_INVALID_TRANSITION, 422, message, {
    details: [{ field: 'status', code: status, message }],
  });
};

/** Why the caller may not draft an order: it belongs to the branch its creator works in. */
export const creatorRefusal = (problem: PlacementProblem): AppError =>
  placementRefusal(
    problem,
    'a purchase order is drafted by a current employee placed in an open department',
  );

/** One failed rule, typed by the contract's vocabulary: a code the web cannot read does not compile. */
export interface OrderProblem {
  field: string;
  code:
    | AdministrationPurchaseOrderDraftProblem
    | AdministrationPurchaseOrderSubmitProblem
    | AdministrationPurchaseOrderPrintProblem
    | AdministrationPurchaseOrderRemainderProblem
    | AdministrationPurchaseOrderCancelProblem
    | AdministrationPurchaseOrderCloseProblem
    | AdministrationPurchaseOrderReceiveProblem;
  /** What is left, on a limit that is passed: to the whole order, or of the one line it names. */
  left?: number;
  /** What the detail says in place of the act's own message: a document, or the act to take instead. */
  message?: string;
}

/** One detail per failed rule, which says `message` where the rule has nothing of its own to say. */
const detailsOf = (message: string, problems: readonly OrderProblem[]): ApiErrorDetail[] =>
  problems.map(({ field, code, left, message: said }) => ({
    field,
    code,
    message: said ?? (left === undefined ? message : String(left)),
  }));

/** 422 `ADMINISTRATION_TRANSITION_BLOCKED`, one detail per failed rule. */
const blocked = (message: string, problems: readonly OrderProblem[]): AppError =>
  new AppError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 422, message, {
    details: detailsOf(message, problems),
  });

/** The RFQ has no award to order from: its bidding is not decided, or it was cancelled. */
export const notAwardedRefusal = (): AppError =>
  blocked('a purchase order is written from an awarded RFQ', [
    { field: 'rfqId', code: 'notAwarded' },
  ]);

/** The award chose no offer of this quotation. */
export const notSelectedRefusal = (): AppError =>
  blocked('a purchase order is written from a quotation the award chose', [
    { field: 'quotationId', code: 'notSelected' },
  ]);

/** A source as a line sends it. */
export interface SentSource {
  /** The purchase request and its line, as the database spells them. */
  key: string;
  qty: number;
  /** Whether the RFQ's line cites it: an order buys for the needs its award was asked for. */
  cited: boolean;
  /** The request's line as it is now, or null where the read finds none. */
  found: SourceableLine | null;
}

/** A line as a create or an edit sends it. */
export interface SentLine {
  /** The stored line it says it keeps; undefined for a new one. */
  lineId?: string | undefined;
  /** The award's line it buys, its price, and what the live orders left of it; null for no such line. */
  offer: { quotationLineId: string; leftQty: number; unitPriceMinor: number } | null;
  sources: readonly SentSource[];
}

const quantityOf = (sources: readonly { qty: number }[]): number =>
  sources.reduce((sum, { qty }) => sum + qty, 0);

/** What each key takes over the whole order. */
const sumsBy = (entries: readonly (readonly [string, number])[]): ReadonlyMap<string, number> => {
  const sums = new Map<string, number>();
  for (const [key, qty] of entries) sums.set(key, (sums.get(key) ?? 0) + qty);
  return sums;
};

/** Why a source may not be ordered from, whatever its quantity, or null. */
const sourceProblem = (
  source: SentSource,
  j: number,
  sources: readonly SentSource[],
): AdministrationPurchaseOrderDraftProblem | null => {
  if (!source.cited) return 'notSource';
  if (sources.findIndex(({ key }) => key === source.key) < j) return 'duplicateSource';
  return source.found?.sourceable === true ? null : 'notSourceable';
};

/** The sources of a line that may be ordered from, each with what is still to buy of it. */
const orderable = (sources: readonly SentSource[]): { key: string; qty: number }[] =>
  sources.filter((source, j) => sourceProblem(source, j, sources) === null);

/**
 * Why the lines a draft sends may not stand (P4 plan §4.4), every failed rule at once. A line is a
 * line the award gave this quotation; each source is one that line was asked for, once, of a
 * request still approved. Two limits hold over the whole order, since a line may be split by
 * warehouse: no more of a request's line than is still to buy, and no more of an offer than the live
 * orders left. Every place that shares a limit is named, with what is left.
 */
const lineProblems = (
  lines: readonly SentLine[],
  storedLineIds: ReadonlySet<string>,
): OrderProblem[] => {
  const ofSource = sumsBy(
    lines.flatMap((line) => orderable(line.sources).map(({ key, qty }) => [key, qty] as const)),
  );
  const ofOffer = sumsBy(
    lines.flatMap(({ offer, sources }) =>
      offer === null ? [] : [[offer.quotationLineId, quantityOf(sources)] as const],
    ),
  );
  const kept = new Set<string>();
  return lines.flatMap(({ lineId, offer, sources }, i): OrderProblem[] => {
    const at = `lines.${String(i)}`;
    const found: OrderProblem[] = [];
    if (lineId !== undefined) {
      if (!storedLineIds.has(lineId)) found.push({ field: `${at}.lineId`, code: 'unknownLine' });
      else if (kept.has(lineId)) found.push({ field: `${at}.lineId`, code: 'duplicateLine' });
      kept.add(lineId);
    }
    // Its sources are the award's line's, so without one there is nothing to judge them by.
    if (offer === null) {
      return [...found, { field: `${at}.quotationLineId`, code: 'notSelected' }];
    }
    sources.forEach((source, j) => {
      const field = `${at}.sources.${String(j)}`;
      const code = sourceProblem(source, j, sources);
      const left = source.found?.sourceableQty ?? 0;
      if (code !== null) found.push({ field, code });
      else if ((ofSource.get(source.key) ?? 0) > left) {
        found.push({ field: `${field}.qty`, code: 'qtyTooLarge', left });
      }
    });
    if ((ofOffer.get(offer.quotationLineId) ?? 0) > offer.leftQty) {
      found.push({ field: `${at}.qty`, code: 'overOffered', left: offer.leftQty });
    }
    return found;
  });
};

/**
 * 422 `ADMINISTRATION_REFERENCE_INACTIVE`, or null: what a new order would name and is retired — a
 * line's warehouse (OD-70 B) or its item, by the line's place, and the supplier.
 */
export const inactiveReferencesRefusal = (retired: {
  warehouses: readonly number[];
  items: readonly number[];
  supplier: boolean;
}): AppError | null => {
  const fields = [
    ...retired.warehouses.map((i) => `lines.${String(i)}.deliveryWarehouseId`),
    ...retired.items.map((i) => `lines.${String(i)}.itemId`),
    ...(retired.supplier ? ['supplierId'] : []),
  ];
  if (fields.length === 0) return null;
  const message = 'a purchase order names no retired warehouse, item or supplier';
  return new AppError(ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE, 422, message, {
    details: fields.map((field) => ({ field, code: 'inactive', message })),
  });
};

/** An order's figures as it stores them, in piasters. */
export interface OrderMoney {
  lineTotalsMinor: number[];
  totalMinor: number;
  finalTotalMinor: number;
}

/** What an order carries beside its lines. */
export interface OrderCharges {
  adjustmentMinor: number;
  adjustmentNote: string | null;
  taxMinor: number;
}

/** A draft's figures, or the one refusal that names everything wrong with it. */
type Judged = { money: OrderMoney; refusal: null } | { money: null; refusal: AppError };
const judged = (money: OrderMoney, problems: readonly OrderProblem[]): Judged =>
  problems.length === 0
    ? { money, refusal: null }
    : {
        money: null,
        refusal: blocked(
          'a purchase order buys what the award chose and is still to buy, says why it adds or takes off an amount, stays in range, and is complete when it is submitted',
          problems,
        ),
      };

/** Why an adjustment may not stand: it is without the word that explains it. */
const noteProblems = ({ adjustmentMinor, adjustmentNote }: OrderCharges): OrderProblem[] =>
  adjustmentMinor !== 0 && (adjustmentNote ?? '').trim() === ''
    ? [{ field: 'adjustmentNote', code: 'required' }]
    : [];

/**
 * What an order's lines, adjustment and tax make (P4 plan §6.2), and why the sum may not stand: it is
 * out of range, or a discount is above all the rest.
 */
const figuresOf = (
  lines: readonly { qty: number; unitPriceMinor: number }[],
  { adjustmentMinor, taxMinor }: OrderCharges,
): { money: OrderMoney; problems: OrderProblem[] } => {
  const { lineTotalsMinor, netTotalMinor, finalTotalMinor } = orderTotals({
    lines,
    adjustmentMinor,
    taxMinor,
  });
  return {
    money: {
      lineTotalsMinor: lineTotalsMinor.flatMap((total) => (total === null ? [] : [total])),
      totalMinor: netTotalMinor ?? 0,
      finalTotalMinor: finalTotalMinor ?? 0,
    },
    problems:
      finalTotalMinor === null || finalTotalMinor < 0
        ? [{ field: 'finalTotal', code: finalTotalMinor === null ? 'tooLarge' : 'negative' }]
        : [],
  };
};

/** The figures of an edit that sends no line: what is stored is not judged again (P4 plan §7.3). */
export const moneyOf = (
  lines: readonly { qty: number; unitPriceMinor: number }[],
  charges: OrderCharges,
): Judged => {
  const { money, problems } = figuresOf(lines, charges);
  return judged(money, [...noteProblems(charges), ...problems]);
};

/**
 * The figures of the lines a create, an edit or a submission sends, or everything wrong with them and
 * with what the order carries beside them, in one answer (P4 plan §4.2 step 6): `beside` is what the
 * act itself asks more. A line that names no line of the award has no price, so until each has one the
 * sum is not judged.
 */
export const draftOf = (
  lines: readonly SentLine[],
  storedLineIds: ReadonlySet<string>,
  charges: OrderCharges,
  beside: readonly OrderProblem[] = [],
): Judged => {
  const priced = lines.flatMap(({ offer, sources }) =>
    offer === null ? [] : [{ qty: quantityOf(sources), unitPriceMinor: offer.unitPriceMinor }],
  );
  const { money, problems } = figuresOf(priced, charges);
  return judged(money, [
    ...lineProblems(lines, storedLineIds),
    ...noteProblems(charges),
    ...(priced.length === lines.length ? problems : []),
    ...beside,
  ]);
};

/** What a submission asks of a draft beside its lines and their money. */
export interface SubmittedDraft {
  lines: readonly { deliveryWarehouseId: unknown }[];
  /** A Cairo day, stored at UTC midnight. */
  expectedDeliveryAt: Date | null;
  expiredOfferNote: string | null;
}

/**
 * What a draft still lacks on the Cairo day it is submitted (P4 plan §4.4): a line, and a warehouse on
 * each, else nobody could say later where the goods were due; the day they are due, not yet past; and,
 * where the offer's last day is, the word that the supplier still holds its price (P4Q-5).
 */
export const submissionProblems = (
  { lines, expectedDeliveryAt, expiredOfferNote }: SubmittedDraft,
  offerValidUntil: Date,
  today: string,
): OrderProblem[] => {
  const problems: OrderProblem[] =
    lines.length === 0
      ? [{ field: 'lines', code: 'noLines' }]
      : lines.flatMap(({ deliveryWarehouseId }, i): OrderProblem[] =>
          deliveryWarehouseId === null
            ? [{ field: `lines.${String(i)}.deliveryWarehouseId`, code: 'missing' }]
            : [],
        );
  if (expectedDeliveryAt === null) {
    problems.push({ field: 'expectedDeliveryAt', code: 'missing' });
  } else if (isExpired(expectedDeliveryAt, today)) {
    problems.push({ field: 'expectedDeliveryAt', code: 'past' });
  }
  if (isExpired(offerValidUntil, today) && (expiredOfferNote ?? '').trim() === '') {
    problems.push({ field: 'expiredOfferNote', code: 'required' });
  }
  return problems;
};

/** Who signs an order for the company, in the order they sign (P4Q-6); the supplier signs after them. */
export const PURCHASE_ORDER_SIGNATORIES: readonly AdministrationSignatoryRole[] = [
  'procurementOfficer',
  'procurementManager',
];

/** What a quotation's lines came to, all of them, and what it asked beside them. */
export interface QuotationMoney {
  linesTotalMinor: number;
  adjustmentMinor: number;
  taxMinor: number;
}

/** A line at its price, less what was cancelled of it. */
interface PricedLine {
  qty: number;
  cancelledQty: number;
  unitPriceMinor: number;
}

/**
 * Whether these lines together take the whole of the quotation (P4 plan §6.2): at its prices they
 * come to its lines total. The mark below, the award's reading and the form's first figures ask this
 * one test.
 */
export const takesWholeQuotation = (
  lines: readonly PricedLine[],
  { linesTotalMinor }: QuotationMoney,
): boolean =>
  sumMinorUnits(
    lines.map(({ qty, cancelledQty, unitPriceMinor }) =>
      scaleMinorUnits(unitPriceMinor, qty - cancelledQty),
    ),
  ) === linesTotalMinor;

/**
 * Whether the orders of one quotation carry together more than it said (P4 plan §6.2, P4-R3): more
 * tax; or a charge above its own, or, once they take all of a quotation that gives a discount, less
 * of that discount. A first part of the quotation that carries no discount yet is not marked.
 */
export const aboveQuotation = (
  orders: readonly { adjustmentMinor: number; taxMinor: number; lines: readonly PricedLine[] }[],
  quotation: QuotationMoney,
): { adjustment: boolean; tax: boolean } => {
  const tax = sumMinorUnits(orders.map(({ taxMinor }) => taxMinor));
  const adjustment = sumMinorUnits(orders.map(({ adjustmentMinor }) => adjustmentMinor));
  const lostDiscount =
    quotation.adjustmentMinor < 0 &&
    takesWholeQuotation(
      orders.flatMap(({ lines }) => lines),
      quotation,
    );
  return {
    adjustment: adjustment > quotation.adjustmentMinor && (adjustment > 0 || lostDiscount),
    tax: tax > quotation.taxMinor,
  };
};

/** What says whether an order prints, and as what. */
interface PrintFacts {
  status: AdministrationPurchaseOrderStatus;
  approvedAt: Date | null;
}

/**
 * What prints of an order now (P4 plan §8.3): a preview, which nothing counts, until its chain settles;
 * the paper of record from its approval on, whatever became of it since, a cancelled one's as the
 * notice to its supplier; and nothing of one rejected, or cancelled before it was approved, which no
 * supplier ever held.
 */
export const printsAs = ({ status, approvedAt }: PrintFacts): 'preview' | 'record' | null => {
  if (PO_CONTENT_EDITABLE[status] || PO_APPROVAL_PENDING[status]) return 'preview';
  return PO_PRINTS_RECORD[status] && approvedAt !== null ? 'record' : null;
};

/** The order has no paper. */
export const printRefusal = (): AppError =>
  blocked('this purchase order has no paper', [{ field: 'status', code: 'notAvailable' }]);

/**
 * 422 `ADMINISTRATION_REASON_REQUIRED`, or null: an order that took a number is ended with its reason,
 * a draft among them once it was returned; one that never did tells nobody.
 */
export const cancelReasonRefusal = (
  { status, number }: { status: AdministrationPurchaseOrderStatus; number: string | null },
  reason: string | undefined,
): AppError | null => {
  const row = findTransition(PURCHASE_ORDER_TRANSITIONS, status, 'cancelled');
  if (reason !== undefined || (number === null && row?.requiresReason !== true)) return null;
  const message = 'a purchase order that took a number is cancelled with its reason';
  return new AppError(ErrorCodes.ADMINISTRATION_REASON_REQUIRED, 422, message, {
    details: [{ field: 'reason', code: 'required', message }],
  });
};

/** How far a line has come: what was ordered, what arrived, and what was cancelled of it. */
interface LineProgress {
  qty: number;
  receivedQty: number;
  cancelledQty: number;
}

/** The same, of the line a cancel of a remainder names. */
interface RemainderLine extends LineProgress {
  _id: unknown;
}

/** What is still to come of a line: ordered, and neither received nor cancelled. */
export const toCome = ({ qty, receivedQty, cancelledQty }: LineProgress): number =>
  qty - receivedQty - cancelledQty;

const allToCome = (lines: readonly LineProgress[]): number =>
  lines.reduce((sum, line) => sum + toCome(line), 0);

/**
 * What has arrived of an order (design §5.12; P5 plan §7.4). That nothing is to come is asked first: an
 * order that ended short may have received nothing at all, and expects nothing more.
 */
export const receiptStatusOf = (
  lines: readonly LineProgress[],
): AdministrationPurchaseOrderReceiptStatus => {
  if (lines.every((line) => toCome(line) <= 0)) return 'fullyReceived';
  return lines.every(({ receivedQty }) => receivedQty === 0) ? 'notReceived' : 'partiallyReceived';
};

/** Whether an order ended short: a reason was given, where one that a goods receipt closed has none. */
export const endedShort = ({ closeReason }: { closeReason?: string | null }): boolean =>
  (closeReason ?? null) !== null;

/**
 * What a posted return would do to an order as it stands (P5 plan §7.9), of goods sent back and of a
 * correction of the receipt: `giveBackReceivedLines` does it, and this says it before it is done. An order
 * that received goods is issued or closed; it is never cancelled.
 */
export const returnOutcomeOf = (order: {
  status: AdministrationPurchaseOrderStatus;
  closeReason?: string | null;
}): { goods: AdministrationReturnOutcome; correction: AdministrationReturnOutcome } => {
  if (PO_RECEIVABLE[order.status]) return { goods: 'comesAgain', correction: 'comesAgain' };
  if (order.status !== 'closed') {
    throw new InternalError(
      new Error(`a purchase order in ${order.status} has received nothing that could go back`),
    );
  }
  return {
    goods: 'orderUnchanged',
    correction: endedShort(order) ? 'backToRequests' : 'reopensOrder',
  };
};

/** Whether part of an order may be cancelled: more than one unit is to come, so something would stay. */
export const hasRemainder = (lines: readonly LineProgress[]): boolean => allToCome(lines) > 1;

/** The quantities a cancel of a remainder names, by the order's line. */
export const remainderCuts = (
  sent: readonly { lineId: string; qty: number }[],
): Map<string, number> => new Map(sent.map(({ lineId, qty }) => [lineId.toLowerCase(), qty]));

/** All that is still to come of an order, by its line: what ending it short cancels. */
export const cutsToEnd = (lines: readonly RemainderLine[]): Map<string, number> =>
  new Map(
    lines.flatMap((line) => (toCome(line) > 0 ? [[String(line._id), toCome(line)] as const] : [])),
  );

/** Whether these cuts would leave nothing to come: the order then ends, by an act that says so. */
export const leavesNothingToCome = (
  lines: readonly LineProgress[],
  sent: readonly { qty: number }[],
): boolean => allToCome(lines) - quantityOf(sent) <= 0;

/**
 * Why what is left of an order may not be cancelled as sent (OD-26 A; P4 plan §4.4), or null: every
 * line that is not the order's, is sent twice, or is cut by more than is still to come of it, in one
 * answer; then, of cuts that all fit, that they would leave nothing to come, with `endsBy`, the act that
 * ends the order: its cancel or, once a goods receipt was posted on it, its short-close.
 */
export const remainderRefusal = (
  lines: readonly RemainderLine[],
  sent: readonly { lineId: string; qty: number }[],
  endsBy: 'cancel' | 'close',
): AppError | null => {
  const byId = new Map(lines.map((line) => [String(line._id), line]));
  const seen = new Set<string>();
  const problems: OrderProblem[] = sent.flatMap(({ lineId, qty }, i): OrderProblem[] => {
    const id = lineId.toLowerCase();
    const line = byId.get(id);
    const at = `lines.${String(i)}`;
    if (line === undefined) return [{ field: `${at}.lineId`, code: 'unknownLine' }];
    if (seen.has(id)) return [{ field: `${at}.lineId`, code: 'duplicateLine' }];
    seen.add(id);
    return qty > toCome(line)
      ? [{ field: `${at}.qty`, code: 'qtyTooLarge', left: toCome(line) }]
      : [];
  });
  if (problems.length === 0 && leavesNothingToCome(lines, sent)) {
    problems.push({ field: 'lines', code: 'nothingLeft', message: endsBy });
  }
  return problems.length === 0
    ? null
    : blocked('what is left of this purchase order cannot be cancelled as sent', problems);
};

/**
 * Why an issued order may not be ended by this act (P5 plan §4.4, §7.10), or null: the cancel is for one
 * on which no goods receipt was ever posted, the short-close for the others, and neither while a draft
 * stands on it, which is posted or cancelled first.
 */
export const endRefusal = (
  act: 'cancel' | 'close',
  { posted, drafts }: PurchaseOrderReceipts,
): AppError | null => {
  const problems: OrderProblem[] = drafts.map(({ warehouseCode, writtenBy, day }) => ({
    field: 'receipts',
    code: 'draft',
    message: `${warehouseCode} · ${writtenBy} · ${day}`,
  }));
  if (act === 'cancel' && posted !== null) {
    problems.unshift({ field: 'receipts', code: 'posted', message: posted });
  }
  if (act === 'close' && posted === null) problems.unshift({ field: 'receipts', code: 'none' });
  return problems.length === 0
    ? null
    : blocked(`the goods receipts of this purchase order do not allow its ${act}`, problems);
};

/** An order as a goods receipt is judged against it. */
interface ReceivingOrder {
  status: AdministrationPurchaseOrderStatus;
  lines: readonly (RemainderLine & { deliveryWarehouseId: unknown })[];
}

/** What a receipt accepted into its store, each line named by its place in the receipt. */
interface ReceivedGoods {
  warehouseId: string;
  lines: readonly { index: number; poLineId: string; acceptedQty: number }[];
}

const receives = (order: ReceivingOrder | null): order is ReceivingOrder =>
  order !== null && PO_RECEIVABLE[order.status];

/** What the two refusals of an order say, and each of their details that has no figure of its own. */
const NOT_ISSUED = 'goods are received only on an issued purchase order';
const NOT_TAKEN = 'this purchase order does not take the goods receipt as it stands';

/**
 * Why an order does not take what a receipt accepted into its store (P5 plan §4.4), as the details of one
 * refusal, or none: it is not issued, or there is none; else every line that is not the order's, is named
 * twice, goes to another store, or accepts more than is still to come of it. A receipt's posting tells
 * them beside what the draft itself lacks.
 */
export const receivingProblems = (
  order: ReceivingOrder | null,
  received: ReceivedGoods,
): ApiErrorDetail[] => {
  if (!receives(order)) {
    return detailsOf(NOT_ISSUED, [{ field: 'purchaseOrderId', code: 'notReceivable' }]);
  }
  const byId = new Map(order.lines.map((line) => [String(line._id), line]));
  const warehouse = received.warehouseId.toLowerCase();
  const seen = new Set<string>();
  const problems = received.lines.flatMap(({ index, poLineId, acceptedQty }): OrderProblem[] => {
    const id = poLineId.toLowerCase();
    const line = byId.get(id);
    const at = `lines.${String(index)}`;
    if (line === undefined) return [{ field: `${at}.poLineId`, code: 'unknownLine' }];
    if (seen.has(id)) return [{ field: `${at}.poLineId`, code: 'duplicateLine' }];
    seen.add(id);
    if (String(line.deliveryWarehouseId) !== warehouse) {
      return [{ field: `${at}.poLineId`, code: 'otherWarehouse' }];
    }
    return acceptedQty > toCome(line)
      ? [{ field: `${at}.acceptedQty`, code: 'qtyTooLarge', left: toCome(line) }]
      : [];
  });
  return detailsOf(NOT_TAKEN, problems);
};

/** 422 `ADMINISTRATION_TRANSITION_BLOCKED` with every one of `receivingProblems`, or null with none. */
export const receivingRefusal = (
  order: ReceivingOrder | null,
  received: ReceivedGoods,
): AppError | null => {
  const details = receivingProblems(order, received);
  return details.length === 0
    ? null
    : new AppError(
        ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
        422,
        receives(order) ? NOT_TAKEN : NOT_ISSUED,
        { details },
      );
};

/** Whether the act ends an issued order that has, or never had, a goods receipt posted on it. */
const endsAnother = (
  act: AdministrationPurchaseOrderAction,
  status: AdministrationPurchaseOrderStatus,
  { posted }: PurchaseOrderReceipts,
): boolean =>
  (act === 'cancel' && PO_RECEIVABLE[status] && posted !== null) ||
  (act === 'close' && posted === null);

/**
 * What the record offers this reader now (P4 plan §4.4): each act its status allows and whose key
 * they hold, disabled with `outOfReach` when that key does not write to the order's branch. A decision
 * and a return ask instead that the key read the order, since a rung may be held below the branch. A
 * print is offered only of an order that has a paper. Of the two acts that end an issued order one is
 * offered, disabled with `draftReceipt` while a draft goods receipt stands on it; and the cancel of a
 * remainder is disabled with `nothingLeft` once one unit is all that is to come, which that act takes.
 */
export const purchaseOrderActions = (
  document: PairFacts & PrintFacts & { lines: readonly LineProgress[] },
  facts: {
    userId: string;
    holds: (key: string) => boolean;
    reaches: (key: string) => boolean;
    loads: (key: string) => boolean;
    /** The reader's place on the chain; null while the order holds no pin. */
    place: ViewerPlace | null;
    /** What stands on an issued order, for whoever may end it. */
    receipts: PurchaseOrderReceipts;
  },
): AdministrationAvailableActionDto[] =>
  availableActions(PURCHASE_ORDER_ACTS, document.status, (act) => {
    const key = PURCHASE_ORDER_ACT_KEYS[act];
    if (act === 'decide' || act === 'return') {
      return judgeChainAct(act, { document, approve: key, ...facts });
    }
    if (!facts.holds(key) || (act === 'print' && printsAs(document) === null)) return null;
    if (endsAnother(act, document.status, facts.receipts)) return null;
    const drafted = (act === 'cancel' || act === 'close') && facts.receipts.drafts.length > 0;
    const whole = act === 'cancelRemainder' && !hasRemainder(document.lines);
    let reason: AdministrationPurchaseOrderActionReason | null = null;
    if (!facts.reaches(key)) reason = 'outOfReach';
    else if (drafted) reason = 'draftReceipt';
    else if (whole) reason = 'nothingLeft';
    return { permission: key, enabled: reason === null, reason };
  });
