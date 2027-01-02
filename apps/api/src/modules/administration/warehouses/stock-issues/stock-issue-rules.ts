// A stock issue's pure rules (P6 plan §4.2, §4.4, §7.3, §7.6, §7.7): who may receive its goods, what its lines
// copy of the request, why a draft of it is neither saved nor posted, what its posting hands to the request and
// to the ledger, what prints of it, what may still come back of it and why it refuses a return, what its
// request's page is told of it, and what its record offers each reader. No database and no clock: the service
// reads the facts, and these decide. What the request refuses of the lines is the requests'
// `issuingProblems`, said there once.
import {
  ErrorCodes,
  POSTING_CONTENT_EDITABLE,
  POSTING_IS_POSTED,
  type AdministrationAvailableActionDto,
  type AdministrationPersonStatus,
  type AdministrationPostingStatus,
  type AdministrationRequestStockIssueDto,
  type AdministrationStockDocumentActionReason,
  type AdministrationStockDocumentPrintProblem,
  type AdministrationStockIssueAction,
  type AdministrationStockIssueLine,
  type AdministrationStockIssuePostProblem,
  type AdministrationStockIssueReturnDto,
  type AdministrationStockReturnDraftProblem,
  type ApiErrorDetail,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { AppError, InternalError } from '../../../../shared/errors';
import { cairoYmd } from '../../shared/cairo-day';
import { writerOf, type Writers } from '../../shared/draft-refs';
import { availableActions } from '../../shared/lifecycle';
// `import type`: the requests' index, the stock's and the model load the database, and nothing here asks it.
import type { AdministrationMaterialRequestDoc } from '../material-requests/index';
import type { StockLeg, StockSource } from '../stock/index';
import { STOCK_ISSUE_ACTS, STOCK_ISSUE_ACT_KEYS } from './stock-issue-lifecycle';
import type { StockIssueReturnRef } from './stock-issue-returns';
import type {
  AdministrationStockIssueDoc,
  AdministrationStockIssueLineSub,
} from './stock-issue.model';
import type { StockIssueRef } from './stock-issue.repository';

/**
 * 422 `ADMINISTRATION_INVALID_TRANSITION`: the act is not defined from the issue's status. Ranked above a
 * stale version (design §5.15): a retry with a fresh version cannot help.
 */
export const invalidTransition = (status: AdministrationPostingStatus): AppError => {
  const message = `a stock issue in ${status} cannot be changed this way`;
  return new AppError(ErrorCodes.ADMINISTRATION_INVALID_TRANSITION, 422, message, {
    details: [{ field: 'status', code: status, message }],
  });
};

/** 422 `ADMINISTRATION_EMPLOYEE_EXITED`, or null: goods are handed to somebody who works here. */
export const recipientRefusal = (person: {
  status: AdministrationPersonStatus;
}): AppError | null => {
  if (person.status !== 'exited') return null;
  const message = 'goods are issued to a current employee';
  return new AppError(ErrorCodes.ADMINISTRATION_EMPLOYEE_EXITED, 422, message, {
    details: [{ field: 'recipientEmployeeId', code: 'exited', message }],
  });
};

/** 422 `ADMINISTRATION_TRANSITION_BLOCKED` with `details`, or null when there is none. */
const blockedBy = (details: ApiErrorDetail[], message: string): AppError | null =>
  details.length === 0
    ? null
    : new AppError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 422, message, { details });

/** 422 `ADMINISTRATION_TRANSITION_BLOCKED`, everything the request refuses of a save at once, or null. */
export const draftRefusal = (ofRequest: readonly ApiErrorDetail[]): AppError | null =>
  blockedBy([...ofRequest], 'this stock issue cannot be saved as it is');

/**
 * 422 `ADMINISTRATION_TRANSITION_BLOCKED`, every rule a posting fails at once (P6 plan §4.4), or null: an issue
 * with no line, and what the request refuses of it as it stands.
 */
export const postingRefusal = (
  lines: readonly unknown[],
  ofRequest: readonly ApiErrorDetail[],
): AppError | null => {
  const code: AdministrationStockIssuePostProblem = 'noLines';
  return blockedBy(
    [
      ...(lines.length === 0
        ? [{ field: 'lines', code, message: 'the stock issue has no line' }]
        : []),
      ...ofRequest,
    ],
    'this stock issue cannot be posted as it is',
  );
};

/** What an issue keeps of its request from the create on: which one, and of which department. */
export const requestFactsOf = ({
  _id,
  number,
  departmentId,
  requester,
}: Pick<AdministrationMaterialRequestDoc, '_id' | 'number' | 'departmentId' | 'requester'>): Pick<
  AdministrationStockIssueDoc,
  'materialRequestId' | 'materialRequestNumber' | 'department'
> => {
  if (number === null) {
    throw new InternalError(
      new Error(`material request ${String(_id)} is approved without a number`),
    );
  }
  return {
    materialRequestId: _id,
    materialRequestNumber: number,
    department: { departmentId, departmentName: requester.departmentName ?? null },
  };
};

/**
 * The lines a save stores, as they were sent and in that order: what each names is the REQUEST'S line, its
 * item and its unit. A line of the request stands once on an issue, so one of `stored` that is sent again
 * keeps its id. What the request refuses is asked first.
 */
export const linesFrom = (
  request: Pick<AdministrationMaterialRequestDoc, '_id' | 'lines'>,
  sent: readonly AdministrationStockIssueLine[],
  stored: readonly Pick<AdministrationStockIssueLineSub, '_id' | 'mrLineId'>[],
): AdministrationStockIssueLineSub[] => {
  const asked = new Map(request.lines.map((line) => [String(line._id), line]));
  const kept = new Map(stored.map(({ _id, mrLineId }) => [String(mrLineId), _id]));
  return sent.map(({ mrLineId, qty, notes }) => {
    const id = mrLineId.toLowerCase();
    const line = asked.get(id);
    if (line === undefined) {
      throw new InternalError(
        new Error(`material request ${String(request._id)} has no line ${id}`),
      );
    }
    return {
      _id: kept.get(id) ?? new Types.ObjectId(),
      mrLineId: line._id,
      itemId: line.itemId,
      itemCode: line.itemCode,
      itemName: line.itemName,
      unitId: line.unitId,
      unitName: line.unitName ?? null,
      qty,
      returnedQty: 0,
      notes: notes ?? null,
    };
  });
};

/** What goes out of each line, by the line of its request, which it moves. */
export const goingOut = (
  lines: readonly Pick<AdministrationStockIssueLineSub, 'mrLineId' | 'qty'>[],
): { mrLineId: string; qty: number }[] =>
  lines.map(({ mrLineId, qty }) => ({ mrLineId: String(mrLineId), qty }));

/**
 * What the posting takes off the stock, a leg for each line. Why goods were asked for is the request's, and
 * what they cost is no issue's to say, so the ledger keeps neither.
 */
export const issueLegsOf = ({
  warehouseId,
  lines,
}: Pick<AdministrationStockIssueDoc, 'warehouseId' | 'lines'>): StockLeg[] =>
  lines.map(({ _id, itemId, itemCode, unitId, qty }, index) => ({
    index,
    lineId: _id,
    warehouseId,
    itemId,
    itemCode,
    unitId,
    kind: 'issue',
    qty,
    reasonCode: null,
    reason: null,
    unitCostMinor: null,
    currency: null,
  }));

/** The issue as its movements name it. Its number is taken in the transaction that posts it. */
export const issueSourceOf = ({
  _id,
  number,
}: Pick<AdministrationStockIssueDoc, '_id' | 'number'>): StockSource => {
  if (number === null) {
    throw new InternalError(new Error(`stock issue ${String(_id)} is posted without a number`));
  }
  return { docType: 'stockIssue', docId: _id, docNumber: number };
};

/**
 * What prints of an issue now (P6 plan §8): a preview of a draft, which nothing counts; the paper of record
 * once it is posted; and nothing of a cancelled one, which never came to be.
 */
export const printsAs = (status: AdministrationPostingStatus): 'preview' | 'record' | null => {
  if (POSTING_CONTENT_EDITABLE[status]) return 'preview';
  return POSTING_IS_POSTED[status] ? 'record' : null;
};

/** 422 `ADMINISTRATION_TRANSITION_BLOCKED`: the issue has no paper. */
export const printRefusal = (): AppError => {
  const message = 'this stock issue has no paper';
  const code: AdministrationStockDocumentPrintProblem = 'notAvailable';
  return new AppError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 422, message, {
    details: [{ field: 'status', code, message }],
  });
};

/** An issue as its returns are judged by it: where it stands, and what each line gave out and had back. */
interface ReturningIssue {
  status: AdministrationPostingStatus;
  lines: readonly Pick<AdministrationStockIssueLineSub, '_id' | 'qty' | 'returnedQty'>[];
}

/** What may still come back of each line of a posted issue, by the line's id: given out, less what came back. */
export const returnableOf = ({ lines }: Pick<ReturningIssue, 'lines'>): Map<string, number> =>
  new Map(lines.map(({ _id, qty, returnedQty }) => [String(_id), qty - returnedQty]));

/**
 * Why an issue does not take back what a return names (P6 plan §4.4), as the details of the return's one
 * refusal, or none: it is not posted; else every line that is not the issue's, is named twice, or brings back
 * more than may still come of it, at its place in the return. A line that is not the issue's, or is named
 * again, is not asked its quantity.
 */
export const returningProblems = (
  issue: ReturningIssue,
  lines: readonly { issueLineId: string; qty: number }[],
): ApiErrorDetail[] => {
  const problem = (
    field: string,
    code: AdministrationStockReturnDraftProblem,
    message: string,
  ): ApiErrorDetail[] => [{ field, code, message }];
  if (!POSTING_IS_POSTED[issue.status]) {
    return problem('stockIssueId', 'notPosted', 'goods come back of a posted stock issue alone');
  }
  const left = returnableOf(issue);
  const seen = new Set<string>();
  return lines.flatMap(({ issueLineId, qty }, i) => {
    const id = issueLineId.toLowerCase();
    const at = `lines.${String(i)}`;
    const returnable = left.get(id);
    if (returnable === undefined) {
      return problem(`${at}.issueLineId`, 'unknownLine', 'the stock issue has no such line');
    }
    if (seen.has(id)) {
      return problem(
        `${at}.issueLineId`,
        'duplicateLine',
        'a line of the issue stands once on a return',
      );
    }
    seen.add(id);
    return qty > returnable ? problem(`${at}.qty`, 'qtyTooLarge', String(returnable)) : [];
  });
};

/** A posted return as its issue's record names it, without its id to a reader who may not open it. */
export const returnOf = (
  { id, number, postedAt, hasDamaged }: StockIssueReturnRef,
  opens: boolean,
): AdministrationStockIssueReturnDto => ({
  opens,
  id: opens ? id : null,
  number,
  day: cairoYmd(postedAt),
  hasDamaged,
});

/**
 * An issue as whoever reads its request is told of it (P6 plan §4.1): whoever began it, for whom, what of each
 * line, and the day of its posting, or of its beginning while it is a draft, whether or not they may open it.
 * Only its id waits on that.
 */
export const issueOnRequestOf = (
  ref: StockIssueRef,
  writers: Writers,
  opens: boolean,
): AdministrationRequestStockIssueDto => ({
  opens,
  id: opens ? String(ref._id) : null,
  number: ref.number,
  status: ref.status,
  writtenBy: writerOf(ref, writers),
  day: cairoYmd(ref.postedAt ?? ref.createdAt),
  recipientName: ref.recipientName,
  lines: ref.lines.map(({ mrLineId, qty, returnedQty }) => ({
    mrLineId: String(mrLineId),
    qty,
    returnedQty,
  })),
});

/**
 * What the record offers this reader now (P6 plan §4.4): each act its status allows to a holder of its key,
 * disabled with `outOfReach` when that key does not write in its store's branch, and else, of an edit and of a
 * posting, with `notIssuable` once its request takes no issue. A cancel is how the draft is then let go, so
 * nothing of the request holds it back, and a print and a signed copy ask nothing of it. `issuable` is what the
 * record just read: null once the issue has ended. A return is offered while something may still come back.
 */
export const stockIssueActions = (
  issue: ReturningIssue,
  issuable: boolean | null,
  { holds, reaches }: { holds: (key: string) => boolean; reaches: (key: string) => boolean },
): AdministrationAvailableActionDto[] => {
  const heldBack = (
    act: AdministrationStockIssueAction,
  ): AdministrationStockDocumentActionReason | null => {
    if (!reaches(STOCK_ISSUE_ACT_KEYS[act])) return 'outOfReach';
    return (act === 'edit' || act === 'post') && issuable !== true ? 'notIssuable' : null;
  };
  return availableActions(STOCK_ISSUE_ACTS, issue.status, (act) => {
    const key = STOCK_ISSUE_ACT_KEYS[act];
    if (!holds(key)) return null;
    if (act === 'return' && [...returnableOf(issue).values()].every((qty) => qty <= 0)) {
      return null;
    }
    const reason = heldBack(act);
    return { permission: key, enabled: reason === null, reason };
  });
};
