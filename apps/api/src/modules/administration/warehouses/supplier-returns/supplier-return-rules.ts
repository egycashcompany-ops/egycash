// A supplier return's pure rules (P5 plan §4.2, §4.4, §7.9): what it copies of the receipt it cites, why a
// draft of it is refused or not posted, what its posting hands to its receipt, its order and the stock
// ledger, that it has no paper, what its receipt is told of it, and what its record offers each reader. No
// database and no clock: the service reads the facts, and these decide. What the receipt refuses of its
// lines is the receipts' `returningProblems`, said there once.
import {
  ErrorCodes,
  POSTING_IS_POSTED,
  type AdministrationAvailableActionDto,
  type AdministrationPostingStatus,
  type AdministrationStockDocumentActionReason,
  type AdministrationStockDocumentPrintProblem,
  type AdministrationSupplierReturnDraftProblem,
  type AdministrationSupplierReturnLine,
  type AdministrationSupplierReturnPostProblem,
  type ApiErrorDetail,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { AppError, InternalError } from '../../../../shared/errors';
import { availableActions } from '../../shared/lifecycle';
// `import type`: the two indexes and the model load the database, and nothing here asks it.
import type { AdministrationGoodsReceiptDoc, GoodsReceiptReturnRef } from '../goods-receipts/index';
import type { StockLeg, StockSource } from '../stock/index';
import { SUPPLIER_RETURN_ACTS, SUPPLIER_RETURN_ACT_KEYS } from './supplier-return-lifecycle';
import type {
  AdministrationSupplierReturnDoc,
  AdministrationSupplierReturnLineSub,
} from './supplier-return.model';
import type { SupplierReturnRef } from './supplier-return.repository';

/**
 * 422 `ADMINISTRATION_INVALID_TRANSITION`: the act is not defined from the return's status. Ranked above a
 * stale version (design §5.15): a retry with a fresh version cannot help.
 */
export const invalidTransition = (status: AdministrationPostingStatus): AppError => {
  const message = `a supplier return in ${status} cannot be changed this way`;
  return new AppError(ErrorCodes.ADMINISTRATION_INVALID_TRANSITION, 422, message, {
    details: [{ field: 'status', code: status, message }],
  });
};

/** Whether every line corrects what the receipt says came, so that the return sends no goods back (OD-84 B). */
export const correctsReceipt = (
  lines: readonly Pick<AdministrationSupplierReturnLine, 'reasonCode'>[],
): boolean => lines.every(({ reasonCode }) => reasonCode === 'entryError');

/**
 * `mixed`, on each line that corrects the receipt beside one that sends goods back (OD-84 B): the two do
 * different things to an order that has ended, and one return does one thing.
 */
export const mixedProblems = (
  lines: readonly Pick<AdministrationSupplierReturnLine, 'reasonCode'>[],
): ApiErrorDetail[] => {
  if (correctsReceipt(lines)) return [];
  const code: AdministrationSupplierReturnDraftProblem = 'mixed';
  return lines.flatMap(({ reasonCode }, i) =>
    reasonCode === 'entryError'
      ? [
          {
            field: `lines.${String(i)}.reasonCode`,
            code,
            message: 'a correction of the receipt stands on every line of its return or on none',
          },
        ]
      : [],
  );
};

/** 422 `ADMINISTRATION_TRANSITION_BLOCKED` with every failed rule, or null when none failed. */
const blockedBy = (details: ApiErrorDetail[], message: string): AppError | null =>
  details.length === 0
    ? null
    : new AppError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 422, message, { details });

/**
 * 422 `ADMINISTRATION_TRANSITION_BLOCKED`, every failed rule of a save at once (P5 plan §4.2), or null: what
 * its receipt refuses of it, and what the return refuses itself. Of a receipt that is not posted nothing
 * else is said, for it has no line to give back.
 */
export const draftRefusal = (
  { status }: Pick<AdministrationGoodsReceiptDoc, 'status'>,
  ofReceipt: readonly ApiErrorDetail[],
  lines: readonly Pick<AdministrationSupplierReturnLine, 'reasonCode'>[],
): AppError | null =>
  blockedBy(
    [...ofReceipt, ...(POSTING_IS_POSTED[status] ? mixedProblems(lines) : [])],
    'this supplier return cannot be saved as it is',
  );

/** What goes back of each line, by the line of its receipt and that of its order, which it moves both. */
export const goingBack = (
  lines: readonly Pick<AdministrationSupplierReturnLineSub, 'grnLineId' | 'poLineId' | 'qty'>[],
): { grnLineId: string; poLineId: string; qty: number }[] =>
  lines.map(({ grnLineId, poLineId, qty }) => ({
    grnLineId: String(grnLineId),
    poLineId: String(poLineId),
    qty,
  }));

/**
 * 422 `ADMINISTRATION_TRANSITION_BLOCKED`, every rule a posting fails at once (P5 plan §4.4), or null: a
 * return with no line, a reason `other` without its words, and what the receipt refuses of it as it stands.
 * `mixed` is not asked again, for no save stores such lines.
 */
export const postingRefusal = (
  lines: readonly Pick<AdministrationSupplierReturnLineSub, 'reasonCode' | 'reason'>[],
  ofReceipt: readonly ApiErrorDetail[],
): AppError | null => {
  const problem = (
    field: string,
    code: AdministrationSupplierReturnPostProblem,
    message: string,
  ): ApiErrorDetail[] => [{ field, code, message }];
  return blockedBy(
    [
      ...(lines.length === 0 ? problem('lines', 'noLines', 'the supplier return has no line') : []),
      ...lines.flatMap(({ reasonCode, reason }, i) =>
        reasonCode === 'other' && reason === null
          ? problem(`lines.${String(i)}.reason`, 'required', 'another reason is said in words')
          : [],
      ),
      ...ofReceipt,
    ],
    'this supplier return cannot be posted as it is',
  );
};

/** What a return keeps of its receipt from the create on: which one, of which order, and of whom it bought. */
export const receiptFactsOf = ({
  _id,
  number,
  purchaseOrderId,
  purchaseOrderNumber,
  purchaseOrderBranchId,
  supplierId,
  supplier,
  currency,
}: Pick<
  AdministrationGoodsReceiptDoc,
  | '_id'
  | 'number'
  | 'purchaseOrderId'
  | 'purchaseOrderNumber'
  | 'purchaseOrderBranchId'
  | 'supplierId'
  | 'supplier'
  | 'currency'
>): Pick<
  AdministrationSupplierReturnDoc,
  | 'goodsReceiptId'
  | 'goodsReceiptNumber'
  | 'purchaseOrderId'
  | 'purchaseOrderNumber'
  | 'purchaseOrderBranchId'
  | 'supplierId'
  | 'supplier'
  | 'currency'
> => {
  if (number === null) {
    throw new InternalError(new Error(`goods receipt ${String(_id)} is posted without a number`));
  }
  return {
    goodsReceiptId: _id,
    goodsReceiptNumber: number,
    purchaseOrderId,
    purchaseOrderNumber,
    purchaseOrderBranchId,
    supplierId,
    supplier,
    currency,
  };
};

/**
 * The lines a save stores, as they were sent and in that order: what each names is the RECEIPT'S line, its
 * item, its unit, its price and whether it moved stock. A line of the receipt stands once on a return, so
 * one of `stored` that is sent again keeps its id. What the receipt refuses is asked first.
 */
export const linesFrom = (
  receipt: Pick<AdministrationGoodsReceiptDoc, '_id' | 'lines'>,
  sent: readonly AdministrationSupplierReturnLine[],
  stored: readonly Pick<AdministrationSupplierReturnLineSub, '_id' | 'grnLineId'>[],
): AdministrationSupplierReturnLineSub[] => {
  const received = new Map(receipt.lines.map((line) => [String(line._id), line]));
  const kept = new Map(stored.map(({ _id, grnLineId }) => [String(grnLineId), _id]));
  return sent.map(({ grnLineId, qty, reasonCode, reason, notes }) => {
    const id = grnLineId.toLowerCase();
    const line = received.get(id);
    if (line === undefined) {
      throw new InternalError(new Error(`goods receipt ${String(receipt._id)} has no line ${id}`));
    }
    if (line.movedStock === null) {
      // Never "it moved none": the goods would leave the store and stay in its stock.
      throw new InternalError(
        new Error(
          `goods receipt ${String(receipt._id)} does not say whether line ${id} moved stock`,
        ),
      );
    }
    return {
      _id: kept.get(id) ?? new Types.ObjectId(),
      grnLineId: line._id,
      poLineId: line.poLineId,
      itemId: line.itemId,
      itemCode: line.itemCode,
      itemName: line.itemName,
      unitId: line.unitId,
      unitName: line.unitName ?? null,
      qty,
      reasonCode,
      reason: reason ?? null,
      notes: notes ?? null,
      unitPriceMinor: line.unitPriceMinor,
      movedStock: line.movedStock,
    };
  });
};

/**
 * Its lines as the ledger takes them, each at its place in the return: those alone that their receipt put
 * into the stock, whatever their items are now. A movement keeps why the goods left, and no cost.
 */
export const returnLegsOf = ({
  warehouseId,
  lines,
}: Pick<AdministrationSupplierReturnDoc, 'warehouseId' | 'lines'>): StockLeg[] =>
  lines.flatMap(
    ({ _id, itemId, itemCode, unitId, qty, reasonCode, reason, movedStock }, index): StockLeg[] =>
      movedStock
        ? [
            {
              index,
              lineId: _id,
              warehouseId,
              itemId,
              itemCode,
              unitId,
              kind: 'supplierReturn',
              qty,
              reasonCode,
              reason,
              unitCostMinor: null,
              currency: null,
            },
          ]
        : [],
  );

/** The return as its movements name it. Its number is taken in the transaction that posts it. */
export const returnSourceOf = ({
  _id,
  number,
}: Pick<AdministrationSupplierReturnDoc, '_id' | 'number'>): StockSource => {
  if (number === null) {
    throw new InternalError(new Error(`supplier return ${String(_id)} is posted without a number`));
  }
  return { docType: 'supplierReturn', docId: _id, docNumber: number };
};

/** 422 `ADMINISTRATION_TRANSITION_BLOCKED`: a return that is not posted has no paper. */
export const printRefusal = (): AppError => {
  const message = 'this supplier return has no paper';
  const code: AdministrationStockDocumentPrintProblem = 'notAvailable';
  return new AppError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 422, message, {
    details: [{ field: 'status', code, message }],
  });
};

/** Posted returns as each receipt's record names them, by the receipt's id, in the order they were read. */
export const returnsByReceipt = (
  refs: readonly SupplierReturnRef[],
): Map<string, GoodsReceiptReturnRef[]> => {
  const byReceipt = new Map<string, GoodsReceiptReturnRef[]>();
  for (const { _id, number, branchId, goodsReceiptId, gaveBack, postedAt, lines } of refs) {
    if (number === null || postedAt === null || gaveBack === null) {
      throw new InternalError(
        new Error(`supplier return ${String(_id)} is posted without what its posting writes`),
      );
    }
    const key = String(goodsReceiptId);
    byReceipt.set(key, [
      ...(byReceipt.get(key) ?? []),
      {
        id: String(_id),
        number,
        postedAt,
        branchId: String(branchId),
        gaveBack,
        reasonCodes: lines.map(({ reasonCode }) => reasonCode),
      },
    ]);
  }
  return byReceipt;
};

/**
 * What the record offers this reader now (P5 plan §4.4): each act its status allows to a holder of its key,
 * disabled with `outOfReach` when that key does not write in its store's branch. The form writes nothing:
 * whoever opened the record prints it.
 */
export const supplierReturnActions = (
  status: AdministrationPostingStatus,
  { holds, reaches }: { holds: (key: string) => boolean; reaches: (key: string) => boolean },
): AdministrationAvailableActionDto[] =>
  availableActions(SUPPLIER_RETURN_ACTS, status, (act) => {
    const key = SUPPLIER_RETURN_ACT_KEYS[act];
    if (!holds(key)) return null;
    const reason: AdministrationStockDocumentActionReason | null =
      act === 'print' || reaches(key) ? null : 'outOfReach';
    return { permission: key, enabled: reason === null, reason };
  });
