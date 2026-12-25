// An opening balance's pure rules (P5 plan §4.2, §4.4): which store and which items it may be written on,
// what a draft may say, what it still lacks when it is posted, who has prepared it, what it hands the
// ledger, and what its record offers each reader. No database and no clock: the service reads the facts,
// and these decide. What the ledger refuses of an item or a store is said there, once.
import {
  ErrorCodes,
  type AdministrationAvailableActionDto,
  type AdministrationOpeningBalanceDraftProblem,
  type AdministrationOpeningBalancePostProblem,
  type AdministrationPostingStatus,
  type AdministrationStockDocumentActionReason,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { AppError, InternalError } from '../../../../shared/errors';
import { availableActions } from '../../shared/lifecycle';
import { postingPairRefusal } from '../../shared/separation-of-duties';
// `import type`: the ledger's index and the model load the database, and nothing here asks it.
import type { StockLeg, StockSource } from '../stock/index';
import { OPEN, OPENING_BALANCE_ACTS } from './opening-balance-lifecycle';
import type { AdministrationOpeningBalanceDoc } from './opening-balance.model';

/**
 * 422 `ADMINISTRATION_INVALID_TRANSITION`: the act is not defined from the opening's status. Ranked above
 * a stale version (design §5.15): a retry with a fresh version cannot help.
 */
export const invalidTransition = (status: AdministrationPostingStatus): AppError => {
  const message = `an opening balance in ${status} cannot be changed this way`;
  return new AppError(ErrorCodes.ADMINISTRATION_INVALID_TRANSITION, 422, message, {
    details: [{ field: 'status', code: status, message }],
  });
};

/** 422 `ADMINISTRATION_REFERENCE_INACTIVE`, or null: a retired store takes nothing in (OD-70 B). */
export const retiredStoreRefusal = ({ isActive }: { isActive: boolean }): AppError | null => {
  if (isActive) return null;
  const message = 'an opening balance is not written on a retired store';
  return new AppError(ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE, 422, message, {
    details: [{ field: 'warehouseId', code: 'inactive', message }],
  });
};

/** What a line of a create or an edit is judged by. */
export interface SentOpeningLine {
  itemId: string;
  isActive: boolean;
  /** Whether a store keeps its item at all (OD-08 A). */
  stockTracked: boolean;
}

/** 422 `ADMINISTRATION_REFERENCE_INACTIVE`, a detail per line, or null: a retired item enters no store (OD-70 A). */
export const retiredItemsRefusal = (
  lines: readonly Pick<SentOpeningLine, 'isActive'>[],
): AppError | null => {
  const message = 'an opening balance names no retired item';
  const details = lines.flatMap(({ isActive }, i) =>
    isActive ? [] : [{ field: `lines.${String(i)}.itemId`, code: 'inactive', message }],
  );
  return details.length === 0
    ? null
    : new AppError(ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE, 422, message, { details });
};

/** One failed rule, typed by the contract's vocabulary: a code the web cannot read does not compile. */
interface OpeningProblem {
  field: string;
  code: AdministrationOpeningBalanceDraftProblem | AdministrationOpeningBalancePostProblem;
}

/** 422 `ADMINISTRATION_TRANSITION_BLOCKED`, a detail per failed rule, or null when none failed. */
const blockedBy = (problems: readonly OpeningProblem[], message: string): AppError | null =>
  problems.length === 0
    ? null
    : new AppError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 422, message, {
        details: problems.map(({ field, code }) => ({ field, code, message })),
      });

/**
 * 422 `ADMINISTRATION_TRANSITION_BLOCKED`, or null: why what a draft sends may not stand, every failed
 * rule at once. A count is of today at the latest, `today` being Cairo's; and each line names an item that
 * a store keeps, once, for a second line of it would be the item's second movement there.
 */
export const draftRefusal = (
  { asOfDate, lines }: { asOfDate?: string | undefined; lines: readonly SentOpeningLine[] },
  today: string,
): AppError | null => {
  const problems: OpeningProblem[] = [];
  if (asOfDate !== undefined && asOfDate > today) {
    problems.push({ field: 'asOfDate', code: 'future' });
  }
  const named = new Set<string>();
  lines.forEach(({ itemId, stockTracked }, i) => {
    const field = `lines.${String(i)}.itemId`;
    if (!stockTracked) problems.push({ field, code: 'notStocked' });
    if (named.has(itemId)) problems.push({ field, code: 'duplicateItem' });
    named.add(itemId);
  });
  return blockedBy(
    problems,
    'an opening balance is a count already taken, of stock items, each of them once',
  );
};

/** 422 `ADMINISTRATION_TRANSITION_BLOCKED`, or null: a draft that counts nothing has nothing to post. */
export const postingRefusal = (lines: readonly unknown[]): AppError | null =>
  blockedBy(
    lines.length === 0 ? [{ field: 'lines', code: 'noLines' }] : [],
    'the opening balance has no line',
  );

/** Whoever has prepared an opening once `userId` has edited it, each once, in the order they first did. */
export const preparersWith = (
  { preparedByUserIds }: Pick<AdministrationOpeningBalanceDoc, 'preparedByUserIds'>,
  userId: string,
): Types.ObjectId[] =>
  preparedByUserIds.some((id) => String(id) === userId)
    ? preparedByUserIds
    : [...preparedByUserIds, new Types.ObjectId(userId)];

/**
 * Its lines as the ledger takes them, each in the unit it was written in: an item counted in another since
 * then is refused there. A cost nobody knows names no currency either.
 */
export const openingLegsOf = ({
  warehouseId,
  currency,
  lines,
}: Pick<AdministrationOpeningBalanceDoc, 'warehouseId' | 'currency' | 'lines'>): StockLeg[] =>
  lines.map(({ _id, itemId, itemCode, unitId, qty, unitCostMinor }, index) => ({
    index,
    lineId: _id,
    warehouseId,
    itemId,
    itemCode,
    unitId,
    kind: 'openingBalance',
    qty,
    reasonCode: null,
    reason: null,
    unitCostMinor,
    currency: unitCostMinor === null ? null : currency,
  }));

/** The opening as its movements name it. Its number is taken in the transaction that posts it. */
export const openingSourceOf = ({
  _id,
  number,
}: Pick<AdministrationOpeningBalanceDoc, '_id' | 'number'>): StockSource => {
  if (number === null) {
    throw new InternalError(new Error(`opening balance ${String(_id)} is posted without a number`));
  }
  return { docType: 'openingBalance', docId: _id, docNumber: number };
};

/**
 * What the record offers this reader now (P5 plan §4.4): each act its status allows to a holder of the
 * key, disabled with `outOfReach` when the key does not write here, and the posting with
 * `separationOfDuties` to whoever wrote or edited it.
 */
export const openingBalanceActions = (
  {
    status,
    preparedByUserIds,
  }: Pick<AdministrationOpeningBalanceDoc, 'status' | 'preparedByUserIds'>,
  { userId, holds, writes }: { userId: string; holds: boolean; writes: boolean },
): AdministrationAvailableActionDto[] =>
  availableActions(OPENING_BALANCE_ACTS, status, (act) => {
    if (!holds) return null;
    let reason: AdministrationStockDocumentActionReason | null = null;
    if (!writes) reason = 'outOfReach';
    else if (act === 'post' && postingPairRefusal('OB1', preparedByUserIds, userId) !== null) {
      reason = 'separationOfDuties';
    }
    return { permission: OPEN, enabled: reason === null, reason };
  });
