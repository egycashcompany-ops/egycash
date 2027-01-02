// A stock return's pure rules (P6 plan §4.2, §4.4, §7.7): what it copies of the issue it cites, why a draft of
// it is not saved and not posted, what its posting moves, why it has no paper yet, what its issue is told of
// it, and what its record offers each reader. No database and no clock: the service reads the facts, and these
// decide. What the issue refuses of the lines is the issues' `returningProblems`, said there once.
import {
  ErrorCodes,
  type AdministrationAvailableActionDto,
  type AdministrationPostingStatus,
  type AdministrationStockDocumentActionReason,
  type AdministrationStockDocumentPrintProblem,
  type AdministrationStockReturnLine,
  type AdministrationStockReturnPostProblem,
  type ApiErrorDetail,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { AppError, InternalError } from '../../../../shared/errors';
import { availableActions } from '../../shared/lifecycle';
// `import type`: the issues' index and the model load the database, and nothing here asks it.
import type { StockLeg, StockSource } from '../stock/index';
import type { AdministrationStockIssueDoc, StockIssueReturnRef } from '../stock-issues/index';
import { STOCK_RETURN_ACTS, STOCK_RETURN_ACT_KEYS } from './stock-return-lifecycle';
import type {
  AdministrationStockReturnDoc,
  AdministrationStockReturnLineSub,
} from './stock-return.model';
import type { StockReturnRef } from './stock-return.repository';

/**
 * 422 `ADMINISTRATION_INVALID_TRANSITION`: the act is not defined from the return's status. Ranked above a
 * stale version (design §5.15): a retry with a fresh version cannot help.
 */
export const invalidTransition = (status: AdministrationPostingStatus): AppError => {
  const message = `a stock return in ${status} cannot be changed this way`;
  return new AppError(ErrorCodes.ADMINISTRATION_INVALID_TRANSITION, 422, message, {
    details: [{ field: 'status', code: status, message }],
  });
};

/** 422 `ADMINISTRATION_TRANSITION_BLOCKED`: it is not posted, and has no paper (P6 plan §8). */
export const printRefusal = (): AppError => {
  const message = 'this stock return has no paper';
  const code: AdministrationStockDocumentPrintProblem = 'notAvailable';
  return new AppError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 422, message, {
    details: [{ field: 'status', code, message }],
  });
};

const blockedBy = (details: ApiErrorDetail[], message: string): AppError | null =>
  details.length === 0
    ? null
    : new AppError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 422, message, { details });

/** 422 `ADMINISTRATION_TRANSITION_BLOCKED`, everything the issue refuses of a save at once, or null. */
export const draftRefusal = (ofIssue: readonly ApiErrorDetail[]): AppError | null =>
  blockedBy([...ofIssue], 'this stock return cannot be saved as it is');

/**
 * 422 `ADMINISTRATION_TRANSITION_BLOCKED`, every rule a posting fails at once (P6 plan §4.4), or null: a
 * return with no line, a reason `other` without its words, and what the issue refuses of it as it stands.
 */
export const postingRefusal = (
  lines: readonly Pick<AdministrationStockReturnLineSub, 'reasonCode' | 'reason'>[],
  ofIssue: readonly ApiErrorDetail[],
): AppError | null => {
  const problem = (
    field: string,
    code: AdministrationStockReturnPostProblem,
    message: string,
  ): ApiErrorDetail[] => [{ field, code, message }];
  return blockedBy(
    [
      ...(lines.length === 0 ? problem('lines', 'noLines', 'the stock return has no line') : []),
      ...lines.flatMap(({ reasonCode, reason }, i) =>
        reasonCode === 'other' && reason === null
          ? problem(`lines.${String(i)}.reason`, 'required', 'another reason is said in words')
          : [],
      ),
      ...ofIssue,
    ],
    'this stock return cannot be posted as it is',
  );
};

/** Whether some of what came back is damaged. */
export const hasDamaged = (
  lines: readonly Pick<AdministrationStockReturnLineSub, 'condition'>[],
): boolean => lines.some(({ condition }) => condition === 'damaged');

/** What a return keeps of its issue from the create on: which one, and of which department. */
export const issueFactsOf = ({
  _id,
  number,
  department,
}: Pick<AdministrationStockIssueDoc, '_id' | 'number' | 'department'>): Pick<
  AdministrationStockReturnDoc,
  'stockIssueId' | 'stockIssueNumber' | 'department'
> => {
  if (number === null) {
    throw new InternalError(new Error(`stock issue ${String(_id)} is posted without a number`));
  }
  return {
    stockIssueId: _id,
    stockIssueNumber: number,
    department: {
      departmentId: department.departmentId,
      departmentName: department.departmentName ?? null,
    },
  };
};

/**
 * The lines a save stores, as they were sent and in that order: what each names is the ISSUE'S line, its item
 * and its unit. A line of the issue stands once on a return, so one of `stored` that is sent again keeps its
 * id. What the issue refuses is asked first.
 */
export const linesFrom = (
  issue: Pick<AdministrationStockIssueDoc, '_id' | 'lines'>,
  sent: readonly AdministrationStockReturnLine[],
  stored: readonly Pick<AdministrationStockReturnLineSub, '_id' | 'issueLineId'>[],
): AdministrationStockReturnLineSub[] => {
  const issued = new Map(issue.lines.map((line) => [String(line._id), line]));
  const kept = new Map(stored.map(({ _id, issueLineId }) => [String(issueLineId), _id]));
  return sent.map(({ issueLineId, qty, condition, reasonCode, reason, notes }) => {
    const id = issueLineId.toLowerCase();
    const line = issued.get(id);
    if (line === undefined) {
      throw new InternalError(new Error(`stock issue ${String(issue._id)} has no line ${id}`));
    }
    return {
      _id: kept.get(id) ?? new Types.ObjectId(),
      issueLineId: line._id,
      itemId: line.itemId,
      itemCode: line.itemCode,
      itemName: line.itemName,
      unitId: line.unitId,
      unitName: line.unitName ?? null,
      qty,
      condition,
      reasonCode,
      reason: reason ?? null,
      notes: notes ?? null,
    };
  });
};

/** What comes back of each line, by the line of its issue, which it moves. */
export const comingBack = (
  lines: readonly Pick<AdministrationStockReturnLineSub, 'issueLineId' | 'qty'>[],
): { issueLineId: string; qty: number }[] =>
  lines.map(({ issueLineId, qty }) => ({ issueLineId: String(issueLineId), qty }));

/**
 * What the posting puts back into the stock, a leg for each line, damaged goods among them (OD-43 A): only
 * goods of a stock item went out. The ledger keeps why they came back and no cost; in what condition they came
 * stays on the return.
 */
export const returnLegsOf = ({
  warehouseId,
  lines,
}: Pick<AdministrationStockReturnDoc, 'warehouseId' | 'lines'>): StockLeg[] =>
  lines.map(({ _id, itemId, itemCode, unitId, qty, reasonCode, reason }, index) => ({
    index,
    lineId: _id,
    warehouseId,
    itemId,
    itemCode,
    unitId,
    kind: 'issueReturn',
    qty,
    reasonCode,
    reason,
    unitCostMinor: null,
    currency: null,
  }));

/** The return as its movements name it. Its number is taken in the transaction that posts it. */
export const returnSourceOf = ({
  _id,
  number,
}: Pick<AdministrationStockReturnDoc, '_id' | 'number'>): StockSource => {
  if (number === null) {
    throw new InternalError(new Error(`stock return ${String(_id)} is posted without a number`));
  }
  return { docType: 'stockReturn', docId: _id, docNumber: number };
};

/** A posted return as its issue asks after it. */
export const returnRefOf = ({
  _id,
  number,
  postedAt,
  branchId,
  lines,
}: StockReturnRef): StockIssueReturnRef => {
  if (number === null || postedAt === null) {
    throw new InternalError(
      new Error(`stock return ${String(_id)} is posted without its number or its instant`),
    );
  }
  return {
    id: String(_id),
    number,
    postedAt,
    branchId: String(branchId),
    hasDamaged: hasDamaged(lines),
  };
};

/**
 * What the record offers this reader now (P6 plan §4.4): each act its status allows to a holder of its key,
 * disabled with `outOfReach` when that key does not write in its store's branch. The form writes nothing:
 * whoever opened the record prints it.
 */
export const stockReturnActions = (
  status: AdministrationPostingStatus,
  { holds, reaches }: { holds: (key: string) => boolean; reaches: (key: string) => boolean },
): AdministrationAvailableActionDto[] =>
  availableActions(STOCK_RETURN_ACTS, status, (act) => {
    const key = STOCK_RETURN_ACT_KEYS[act];
    if (!holds(key)) return null;
    const reason: AdministrationStockDocumentActionReason | null =
      act === 'print' || reaches(key) ? null : 'outOfReach';
    return { permission: key, enabled: reason === null, reason };
  });
