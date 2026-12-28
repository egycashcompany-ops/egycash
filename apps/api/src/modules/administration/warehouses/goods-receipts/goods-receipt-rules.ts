// A goods receipt's pure rules (P5 plan §4.2, §4.4, §7.8 to §7.10): the store it may be written on, the
// items it may take in, what its lines copy of the order, why a draft of it is not posted, what its posting
// hands to its order and to the stock ledger, what prints of it, what stands on an order, what is left to
// return of it and why it would refuse a return, and what its record offers each reader. No database and no
// clock: the service reads the facts, and these decide. What the order says of itself and of the lines is
// the orders' `receivingProblems`, said there once.
import {
  ErrorCodes,
  PO_RECEIVABLE,
  POSTING_CONTENT_EDITABLE,
  POSTING_IS_POSTED,
  type AdministrationAvailableActionDto,
  type AdministrationGoodsReceiptAction,
  type AdministrationGoodsReceiptDraftProblem,
  type AdministrationGoodsReceiptDraftRefDto,
  type AdministrationGoodsReceiptLine,
  type AdministrationGoodsReceiptNoteDto,
  type AdministrationGoodsReceiptPostProblem,
  type AdministrationGoodsReceiptReturnDto,
  type AdministrationOrderGoodsReceiptDto,
  type AdministrationPostingStatus,
  type AdministrationPurchaseOrderStatus,
  type AdministrationStockDocumentActionReason,
  type AdministrationStockDocumentPrintProblem,
  type AdministrationSupplierReturnDraftProblem,
  type ApiErrorDetail,
  type DirectoryProfileDto,
  type LocalizedString,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { AppError, InternalError } from '../../../../shared/errors';
import { cairoYmd } from '../../shared/cairo-day';
import { availableActions } from '../../shared/lifecycle';
// `import type`: the two indexes and the model load the database, and nothing here asks it.
import type {
  AdministrationPurchaseOrderDoc,
  PurchaseOrderReceipts,
  ReceivedLine,
} from '../../procurement/purchase-orders/index';
import type { StockLeg, StockSource } from '../stock/index';
import { GOODS_RECEIPT_ACTS, GOODS_RECEIPT_ACT_KEYS } from './goods-receipt-lifecycle';
import type { GoodsReceiptReturnRef } from './goods-receipt-returns';
import type {
  AdministrationGoodsReceiptDoc,
  AdministrationGoodsReceiptLineSub,
} from './goods-receipt.model';
import type { GoodsReceiptRef } from './goods-receipt.repository';

/**
 * 422 `ADMINISTRATION_INVALID_TRANSITION`: the act is not defined from the receipt's status. Ranked above
 * a stale version (design §5.15): a retry with a fresh version cannot help.
 */
export const invalidTransition = (status: AdministrationPostingStatus): AppError => {
  const message = `a goods receipt in ${status} cannot be changed this way`;
  return new AppError(ErrorCodes.ADMINISTRATION_INVALID_TRANSITION, 422, message, {
    details: [{ field: 'status', code: status, message }],
  });
};

/**
 * 422 `ADMINISTRATION_TRANSITION_BLOCKED`, or null: no line of the order goes to this store. Asked apart
 * from the lines, for a draft may hold none yet, and its store is for good.
 */
export const otherWarehouseRefusal = (
  { lines }: { lines: readonly { deliveryWarehouseId: unknown }[] },
  warehouseId: string,
): AppError | null => {
  if (lines.some((line) => String(line.deliveryWarehouseId) === warehouseId)) return null;
  const message = 'no line of the purchase order goes to this store';
  const code: AdministrationGoodsReceiptDraftProblem = 'otherWarehouse';
  return new AppError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 422, message, {
    details: [{ field: 'warehouseId', code, message }],
  });
};

/**
 * 422 `ADMINISTRATION_REFERENCE_INACTIVE`, a detail per line at its place in the body, or null: a retired
 * item enters no store (OD-70 A). A line that was refused whole takes none of it in.
 */
export const retiredItemsRefusal = (
  lines: readonly { acceptedQty: number; isActive: boolean }[],
): AppError | null => {
  const message = 'a goods receipt accepts no retired item';
  const details = lines.flatMap(({ acceptedQty, isActive }, i) =>
    isActive || acceptedQty === 0
      ? []
      : [{ field: `lines.${String(i)}.itemId`, code: 'inactive', message }],
  );
  return details.length === 0
    ? null
    : new AppError(ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE, 422, message, { details });
};

/** What a receipt keeps of its order from the create on: which one, whose, and of whom it buys. */
export const orderFactsOf = ({
  _id,
  number,
  branchId,
  supplierId,
  supplier,
  currency,
}: Pick<
  AdministrationPurchaseOrderDoc,
  '_id' | 'number' | 'branchId' | 'supplierId' | 'supplier' | 'currency'
>): Pick<
  AdministrationGoodsReceiptDoc,
  | 'purchaseOrderId'
  | 'purchaseOrderNumber'
  | 'purchaseOrderBranchId'
  | 'supplierId'
  | 'supplier'
  | 'currency'
> => {
  if (number === null) {
    throw new InternalError(
      new Error(`purchase order ${String(_id)} is received without a number`),
    );
  }
  return {
    purchaseOrderId: _id,
    purchaseOrderNumber: number,
    purchaseOrderBranchId: branchId,
    supplierId,
    supplier,
    currency,
  };
};

/**
 * The lines a save stores, as they were sent and in that order: what each names is the ORDER'S line, its
 * item, its unit and its price, and what was refused is the difference. A line of the order stands once on
 * a receipt, so one of `stored` that is sent again keeps its id. What the order refuses is asked first.
 */
export const linesFrom = (
  order: Pick<AdministrationPurchaseOrderDoc, '_id' | 'lines'>,
  sent: readonly AdministrationGoodsReceiptLine[],
  stored: readonly Pick<AdministrationGoodsReceiptLineSub, '_id' | 'poLineId'>[],
): AdministrationGoodsReceiptLineSub[] => {
  const ordered = new Map(order.lines.map((line) => [String(line._id), line]));
  const kept = new Map(stored.map(({ _id, poLineId }) => [String(poLineId), _id]));
  return sent.map(({ poLineId, deliveredQty, acceptedQty, reasonCode, reason, notes }) => {
    const id = poLineId.toLowerCase();
    const line = ordered.get(id);
    if (line === undefined) {
      throw new InternalError(new Error(`purchase order ${String(order._id)} has no line ${id}`));
    }
    return {
      _id: kept.get(id) ?? new Types.ObjectId(),
      poLineId: line._id,
      itemId: line.itemId,
      itemCode: line.itemCode,
      itemName: line.itemName,
      unitId: line.unitId,
      unitName: line.unitName ?? null,
      qty: deliveredQty,
      acceptedQty,
      rejectedQty: deliveredQty - acceptedQty,
      reasonCode: reasonCode ?? null,
      reason: reason ?? null,
      notes: notes ?? null,
      returnedQty: 0,
      unitPriceMinor: line.unitPriceMinor,
      movedStock: null,
    };
  });
};

/** What the receipt accepted, as its order is asked of it and takes it: every line, at its place. */
export const receivedOf = ({
  warehouseId,
  lines,
}: {
  warehouseId: unknown;
  lines: readonly Pick<AdministrationGoodsReceiptLineSub, 'poLineId' | 'acceptedQty'>[];
}): { warehouseId: string; lines: ReceivedLine[] } => ({
  warehouseId: String(warehouseId),
  lines: lines.map(({ poLineId, acceptedQty }, index) => ({
    index,
    poLineId: String(poLineId),
    acceptedQty,
  })),
});

/**
 * 422 `ADMINISTRATION_TRANSITION_BLOCKED`, every rule a posting fails at once (P5 plan §4.4), or null: what
 * its order refuses of it, `ofOrder`, and what the draft itself still lacks, a line, or why the goods it
 * refused were refused, which a save does not ask.
 */
export const postingRefusal = (
  {
    lines,
  }: {
    lines: readonly Pick<
      AdministrationGoodsReceiptLineSub,
      'rejectedQty' | 'reasonCode' | 'reason'
    >[];
  },
  ofOrder: readonly ApiErrorDetail[],
): AppError | null => {
  const problem = (
    field: string,
    code: AdministrationGoodsReceiptPostProblem,
    message: string,
  ): ApiErrorDetail[] => [{ field, code, message }];
  const details = [
    ...ofOrder,
    ...(lines.length === 0 ? problem('lines', 'noLines', 'the goods receipt has no line') : []),
    ...lines.flatMap(({ rejectedQty, reasonCode, reason }, i) => {
      if (rejectedQty === 0) return [];
      const at = `lines.${String(i)}`;
      if (reasonCode === null) {
        return problem(`${at}.reasonCode`, 'missing', 'goods that were refused say why');
      }
      return reasonCode === 'other' && (reason ?? '').trim() === ''
        ? problem(`${at}.reason`, 'required', 'another reason is said in words')
        : [];
    }),
  ];
  return details.length === 0
    ? null
    : new AppError(
        ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
        422,
        'this goods receipt cannot be posted as it stands',
        { details },
      );
};

/**
 * Its lines as the ledger takes them, each at its place in the receipt and at the order's price: those
 * alone that accepted something. Whether a store keeps the item is the ledger's to ask.
 */
export const receiptLegsOf = ({
  warehouseId,
  currency,
  lines,
}: Pick<AdministrationGoodsReceiptDoc, 'warehouseId' | 'currency' | 'lines'>): StockLeg[] =>
  lines
    .map(({ _id, itemId, itemCode, unitId, acceptedQty, unitPriceMinor }, index): StockLeg => ({
      index,
      lineId: _id,
      warehouseId,
      itemId,
      itemCode,
      unitId,
      kind: 'goodsReceipt',
      qty: acceptedQty,
      // Why the rest was refused is the receipt's to say: what never came in moves nothing.
      reasonCode: null,
      reason: null,
      unitCostMinor: unitPriceMinor,
      currency,
    }))
    .filter(({ qty }) => qty > 0);

/** The receipt as its movements name it. Its number is taken in the transaction that posts it. */
export const receiptSourceOf = ({
  _id,
  number,
}: Pick<AdministrationGoodsReceiptDoc, '_id' | 'number'>): StockSource => {
  if (number === null) {
    throw new InternalError(new Error(`goods receipt ${String(_id)} is posted without a number`));
  }
  return { docType: 'goodsReceipt', docId: _id, docNumber: number };
};

/**
 * What prints of a receipt now (P5 plan §8.1): a preview of a draft, which nothing counts; the paper of
 * record once it is posted; and nothing of a cancelled one, which never came to be.
 */
export const printsAs = (status: AdministrationPostingStatus): 'preview' | 'record' | null => {
  if (POSTING_CONTENT_EDITABLE[status]) return 'preview';
  return POSTING_IS_POSTED[status] ? 'record' : null;
};

/** 422 `ADMINISTRATION_TRANSITION_BLOCKED`: the receipt has no paper. */
export const printRefusal = (): AppError => {
  const message = 'this goods receipt has no paper';
  const code: AdministrationStockDocumentPrintProblem = 'notAvailable';
  return new AppError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 422, message, {
    details: [{ field: 'status', code, message }],
  });
};

/** Whoever wrote receipts, as the directory names them now. Nobody whose account is gone is among them. */
type Writers = ReadonlyMap<string, Pick<DirectoryProfileDto, 'displayName'>>;

/** Whoever began a receipt, by name: null once their account is gone. */
const writerOf = (
  { createdBy }: Pick<GoodsReceiptRef, 'createdBy'>,
  writers: Writers,
): LocalizedString | null => writers.get(String(createdBy))?.displayName ?? null;

/** Another draft as a record names it: it has no number, so whoever wrote it and the day say which. */
export const draftRefOf = (
  ref: GoodsReceiptRef,
  writers: Writers,
): AdministrationGoodsReceiptDraftRefDto => ({
  id: String(ref._id),
  writtenBy: writerOf(ref, writers),
  day: cairoYmd(ref.createdAt),
});

/**
 * Another receipt under the same note's number. The warning is the whole company's; what is told of one
 * that the reader may not open is its number and its status, and nothing of who, when or where.
 */
export const noteOf = (
  ref: GoodsReceiptRef,
  writers: Writers,
  opens: boolean,
): AdministrationGoodsReceiptNoteDto => ({
  opens,
  number: ref.number,
  status: ref.status,
  ...(opens ? draftRefOf(ref, writers) : { id: null, writtenBy: null, day: null }),
});

const postedLast = (a: GoodsReceiptRef, b: GoodsReceiptRef): number =>
  (b.postedAt?.getTime() ?? 0) - (a.postedAt?.getTime() ?? 0) ||
  String(b._id).localeCompare(String(a._id));

/**
 * What stands on an order, as the acts that end it are told (P5 plan §7.10): the number of the latest
 * receipt posted on it, one reversed since among them, for what it brought was here; and each draft by its
 * store's code, whoever wrote it, and the Cairo day it was begun, in the order they were read.
 */
export const standingOnOrder = (
  refs: readonly GoodsReceiptRef[],
  writers: Writers,
): PurchaseOrderReceipts => {
  const [latest] = refs.filter(({ status }) => POSTING_IS_POSTED[status]).sort(postedLast);
  if (latest?.number === null) {
    // Never "none was posted": the order would be cancelled over goods that are in the store.
    throw new InternalError(
      new Error(`goods receipt ${String(latest._id)} is posted without a number`),
    );
  }
  return {
    posted: latest?.number ?? null,
    drafts: refs
      .filter(({ status }) => POSTING_CONTENT_EDITABLE[status])
      .map((ref) => {
        const name = writerOf(ref, writers);
        return {
          warehouseCode: ref.warehouse.code,
          writtenBy: [name?.ar, name?.en].find((text) => text !== undefined && text !== '') ?? '—',
          day: cairoYmd(ref.createdAt),
        };
      }),
  };
};

/** A receipt as its returns are judged by it: where it stands, and what each line took in and gave back. */
interface ReturningReceipt {
  status: AdministrationPostingStatus;
  lines: readonly Pick<AdministrationGoodsReceiptLineSub, '_id' | 'acceptedQty' | 'returnedQty'>[];
}

/** What is left to return of each line of a posted receipt, by the line's id: accepted, less what went back. */
export const returnableOf = ({ lines }: Pick<ReturningReceipt, 'lines'>): Map<string, number> =>
  new Map(
    lines.map(({ _id, acceptedQty, returnedQty }) => [String(_id), acceptedQty - returnedQty]),
  );

/**
 * Why a receipt does not take back what a return names (P5 plan §4.4), as the details of the return's one
 * refusal, or none: it is not posted; else every line that is not the receipt's, is named twice, or gives
 * back more than is left of it, at its place in the return. A line that is not the receipt's, or is named
 * again, is not asked its quantity.
 */
export const returningProblems = (
  receipt: ReturningReceipt,
  lines: readonly { grnLineId: string; qty: number }[],
): ApiErrorDetail[] => {
  const problem = (
    field: string,
    code: AdministrationSupplierReturnDraftProblem,
    message: string,
  ): ApiErrorDetail[] => [{ field, code, message }];
  if (!POSTING_IS_POSTED[receipt.status]) {
    return problem('goodsReceiptId', 'notPosted', 'goods go back of a posted goods receipt alone');
  }
  const left = returnableOf(receipt);
  const seen = new Set<string>();
  return lines.flatMap(({ grnLineId, qty }, i) => {
    const id = grnLineId.toLowerCase();
    const at = `lines.${String(i)}`;
    const returnable = left.get(id);
    if (returnable === undefined) {
      return problem(`${at}.grnLineId`, 'unknownLine', 'the goods receipt has no such line');
    }
    if (seen.has(id)) {
      return problem(
        `${at}.grnLineId`,
        'duplicateLine',
        'a line of the receipt stands once on a return',
      );
    }
    seen.add(id);
    return qty > returnable ? problem(`${at}.qty`, 'qtyTooLarge', String(returnable)) : [];
  });
};

/** A posted return as its receipt's record names it, without its id to a reader who may not open it. */
export const returnOf = (
  { id, number, postedAt, gaveBack, reasonCodes }: GoodsReceiptReturnRef,
  opens: boolean,
): AdministrationGoodsReceiptReturnDto => ({
  opens,
  id: opens ? id : null,
  number,
  day: cairoYmd(postedAt),
  gaveBack,
  // It stands on every line of a return or on none (OD-84 B).
  entryError: reasonCodes.includes('entryError'),
  reasons: [...new Set(reasonCodes)],
});

/**
 * A receipt as whoever reads its order is told of it (P5 plan §4.1): its store, whoever began it, and the
 * day of its posting, or of its beginning while it is a draft, whether or not they may open it. Only its id
 * waits on that.
 */
export const receiptOnOrderOf = (
  ref: GoodsReceiptRef,
  writers: Writers,
  opens: boolean,
  returns: AdministrationGoodsReceiptReturnDto[],
): AdministrationOrderGoodsReceiptDto => ({
  opens,
  id: opens ? String(ref._id) : null,
  number: ref.number,
  status: ref.status,
  warehouse: {
    warehouseId: String(ref.warehouseId),
    code: ref.warehouse.code,
    name: ref.warehouse.name,
    branchName: ref.warehouse.branchName ?? null,
  },
  writtenBy: writerOf(ref, writers),
  day: cairoYmd(ref.postedAt ?? ref.createdAt),
  returns,
});

/** What a draft's order says of its acts: null once the receipt has ended, and where the order cannot be read. */
type OrderOfDraft = { status: AdministrationPurchaseOrderStatus; mayPost: boolean } | null;

/**
 * Why the order of a draft holds one of its acts back, or null: whoever approved it never posts its receipt
 * (A2), and once it takes no more goods the draft is neither changed nor posted. Its cancel is how it is
 * let go, whatever became of the order.
 */
const heldByOrder = (
  act: AdministrationGoodsReceiptAction,
  order: OrderOfDraft,
): AdministrationStockDocumentActionReason | null => {
  if (act === 'post' && order?.mayPost === false) return 'separationOfDuties';
  return (act === 'edit' || act === 'post') && (order === null || !PO_RECEIVABLE[order.status])
    ? 'notReceivable'
    : null;
};

/**
 * What the record offers this reader now (P5 plan §4.4): each act its status allows to a holder of its key,
 * disabled with `outOfReach` when that key does not write in its store's branch, and else by what its
 * order says, in the order in which the act itself would refuse. A posting is offered of a draft whose
 * lines would be refused, for the refusal says what they lack. A print and a signed copy ask nothing of the
 * order. A return is offered while something is left to give back.
 */
export const goodsReceiptActions = (
  receipt: ReturningReceipt,
  order: OrderOfDraft,
  { holds, reaches }: { holds: (key: string) => boolean; reaches: (key: string) => boolean },
): AdministrationAvailableActionDto[] =>
  availableActions(GOODS_RECEIPT_ACTS, receipt.status, (act) => {
    const key = GOODS_RECEIPT_ACT_KEYS[act];
    if (!holds(key)) return null;
    if (act === 'return' && [...returnableOf(receipt).values()].every((qty) => qty <= 0)) {
      return null;
    }
    const reason = reaches(key) ? heldByOrder(act, order) : 'outOfReach';
    return { permission: key, enabled: reason === null, reason };
  });
