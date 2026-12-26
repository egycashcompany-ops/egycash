// A stock adjustment's pure rules (P5 plan §4.2, §4.4): what its lines may name, which store it may be
// written on, when its cancel needs a reason, which of its lines take stock out, and what its record
// offers each reader. No database and no clock: the service reads the facts, and these decide.
import {
  ErrorCodes,
  directionOf,
  type AdministrationAvailableActionDto,
  type AdministrationStockAdjustmentDraftProblem,
  type AdministrationStockAdjustmentKind,
  type AdministrationStockAdjustmentStatus,
  type AdministrationStockDocumentActionReason,
} from '@ecms/contracts';
import { AppError } from '../../../../shared/errors';
import { availableActions, findTransition } from '../../shared/lifecycle';
import {
  STOCK_ADJUSTMENT_ACTS,
  STOCK_ADJUSTMENT_ACT_KEYS,
  STOCK_ADJUSTMENT_TRANSITIONS,
} from './stock-adjustment-lifecycle';

/**
 * 422 `ADMINISTRATION_INVALID_TRANSITION`: the act is not defined from the adjustment's status. Ranked
 * above a stale version (design §5.15): a retry with a fresh version cannot help.
 */
export const invalidTransition = (status: AdministrationStockAdjustmentStatus): AppError => {
  const message = `a stock adjustment in ${status} cannot be changed this way`;
  return new AppError(ErrorCodes.ADMINISTRATION_INVALID_TRANSITION, 422, message, {
    details: [{ field: 'status', code: status, message }],
  });
};

/** 422 `ADMINISTRATION_REFERENCE_INACTIVE`, or null: no stock is put right in a retired store. */
export const retiredStoreRefusal = ({ isActive }: { isActive: boolean }): AppError | null => {
  if (isActive) return null;
  const message = 'a stock adjustment is not written on a retired store';
  return new AppError(ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE, 422, message, {
    details: [{ field: 'warehouseId', code: 'inactive', message }],
  });
};

/** What a line of a create or an edit is judged by. */
export interface SentAdjustmentLine {
  /** The stored line it says it keeps; undefined for a new one. */
  lineId?: string | undefined;
  /** Whether a store keeps its item at all (OD-08 A). */
  stockTracked: boolean;
}

/** One failed rule, typed by the contract's vocabulary: a code the web cannot read does not compile. */
interface AdjustmentProblem {
  field: string;
  code: AdministrationStockAdjustmentDraftProblem;
}

/**
 * 422 `ADMINISTRATION_TRANSITION_BLOCKED`, or null: why the lines a draft sends may not stand, every
 * failed rule at once. A line keeps a line of this draft, once, or is new; and it names an item that a
 * store keeps. One item on several lines is no fault, for one entry can put right several causes.
 */
export const draftRefusal = (
  lines: readonly SentAdjustmentLine[],
  storedLineIds: ReadonlySet<string>,
): AppError | null => {
  const kept = new Set<string>();
  const problems = lines.flatMap(({ lineId, stockTracked }, i): AdjustmentProblem[] => {
    const at = `lines.${String(i)}`;
    const found: AdjustmentProblem[] = [];
    if (lineId !== undefined) {
      if (!storedLineIds.has(lineId)) found.push({ field: `${at}.lineId`, code: 'unknownLine' });
      else if (kept.has(lineId)) found.push({ field: `${at}.lineId`, code: 'duplicateLine' });
      kept.add(lineId);
    }
    if (!stockTracked) found.push({ field: `${at}.itemId`, code: 'notStocked' });
    return found;
  });
  if (problems.length === 0) return null;
  const message = 'a stock adjustment names stock items, each line of it once';
  return new AppError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 422, message, {
    details: problems.map(({ field, code }) => ({ field, code, message })),
  });
};

/**
 * 422 `ADMINISTRATION_REASON_REQUIRED`, or null: an adjustment that took a number is ended with its
 * reason, a draft among them once it was returned; one that never did tells nobody.
 */
export const cancelReasonRefusal = (
  { status, number }: { status: AdministrationStockAdjustmentStatus; number: string | null },
  reason: string | undefined,
): AppError | null => {
  const row = findTransition(STOCK_ADJUSTMENT_TRANSITIONS, status, 'cancelled');
  if (reason !== undefined || (number === null && row?.requiresReason !== true)) return null;
  const message = 'a stock adjustment that took a number is cancelled with its reason';
  return new AppError(ErrorCodes.ADMINISTRATION_REASON_REQUIRED, 422, message, {
    details: [{ field: 'reason', code: 'required', message }],
  });
};

/** Whether a line of `kind` takes stock out of the store, by the ledger's own table. */
export const takesStockOut = (kind: AdministrationStockAdjustmentKind): boolean =>
  directionOf(kind, 'onHand') === 'out';

/**
 * What the record offers this reader now (P5 plan §4.4): each act its status allows and whose key they
 * hold, disabled with `outOfReach` when that key does not write to the store's branch.
 */
export const stockAdjustmentActions = (
  status: AdministrationStockAdjustmentStatus,
  { holds, reaches }: { holds: (key: string) => boolean; reaches: (key: string) => boolean },
): AdministrationAvailableActionDto[] =>
  availableActions(STOCK_ADJUSTMENT_ACTS, status, (act) => {
    const key = STOCK_ADJUSTMENT_ACT_KEYS[act];
    if (!holds(key)) return null;
    const reason: AdministrationStockDocumentActionReason | null = reaches(key)
      ? null
      : 'outOfReach';
    return { permission: key, enabled: reason === null, reason };
  });
