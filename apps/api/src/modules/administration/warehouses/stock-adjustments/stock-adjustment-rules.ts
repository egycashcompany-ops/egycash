// A stock adjustment's pure rules (P5 plan §4.2, §4.4): what its lines may name, which store it may be
// written on, what a draft still lacks when it is submitted, when its cancel needs a reason, that it has no
// paper, which of its lines take stock out, what it hands the ledger, and what its record says and offers
// each reader. No database and no clock: the service reads the facts, and these decide.
import {
  ErrorCodes,
  directionOf,
  type AdministrationAvailableActionDto,
  type AdministrationStockAdjustmentDraftProblem,
  type AdministrationStockAdjustmentKind,
  type AdministrationStockAdjustmentReason,
  type AdministrationStockAdjustmentStatus,
  type AdministrationStockAdjustmentSubmitProblem,
  type AdministrationStockDocumentActionReason,
  type AdministrationStockDocumentPrintProblem,
  type ScanStatus,
} from '@ecms/contracts';
import { AppError, InternalError } from '../../../../shared/errors';
import { judgeChainAct, type ViewerPlace } from '../../shared/chain-acts';
import { availableActions, findTransition } from '../../shared/lifecycle';
import { type PairFacts } from '../../shared/separation-of-duties';
// `import type`: the ledger's index and the model load the database, and nothing here asks it.
import type { StockLeg, StockSource } from '../stock/index';
import {
  STOCK_ADJUSTMENT_ACTS,
  STOCK_ADJUSTMENT_ACT_KEYS,
  STOCK_ADJUSTMENT_TRANSITIONS,
} from './stock-adjustment-lifecycle';
import type { AdministrationStockAdjustmentDoc } from './stock-adjustment.model';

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
  code: AdministrationStockAdjustmentDraftProblem | AdministrationStockAdjustmentSubmitProblem;
}

/** 422 `ADMINISTRATION_TRANSITION_BLOCKED`, a detail per failed rule, or null when none failed. */
const blockedBy = (problems: readonly AdjustmentProblem[], message: string): AppError | null =>
  problems.length === 0
    ? null
    : new AppError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 422, message, {
        details: problems.map(({ field, code }) => ({ field, code, message })),
      });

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
  return blockedBy(problems, 'a stock adjustment names stock items, each line of it once');
};

/** What a line is judged by when its draft is submitted. */
export interface SubmittedAdjustmentLine {
  kind: AdministrationStockAdjustmentKind;
  reasonCode: AdministrationStockAdjustmentReason;
  reason: string | null;
  /** Whether a store keeps its item now: it may have stopped since the line was written. */
  stockTracked: boolean;
  /** Whether its item is counted in another unit now than the quantity was written in. */
  unitChanged: boolean;
}

/**
 * Whether what is written off has nothing to show for it (OD-76 A). A file that waits for its scan is
 * one, since an approver sees its state beside it; one found infected is none, and neither is one that
 * Files no longer gives, which nobody can open.
 */
const evidenceIsMissing = (
  lines: readonly Pick<SubmittedAdjustmentLine, 'kind'>[],
  scans: readonly (ScanStatus | null)[],
): boolean =>
  lines.some(({ kind }) => kind === 'writeOff') &&
  !scans.some((scan) => scan !== null && scan !== 'blocked');

/**
 * 422 `ADMINISTRATION_TRANSITION_BLOCKED`, or null: what a draft lacks to be decided on, every failed
 * rule at once. Too little in the store is none of them: the record says it beside the line, and the
 * stock may have come before the last approval asks.
 */
export const submissionRefusal = (
  lines: readonly SubmittedAdjustmentLine[],
  scans: readonly (ScanStatus | null)[],
): AppError | null => {
  const problems: AdjustmentProblem[] = [];
  if (lines.length === 0) problems.push({ field: 'lines', code: 'noLines' });
  lines.forEach(({ reasonCode, reason, stockTracked, unitChanged }, i) => {
    const at = `lines.${String(i)}`;
    if (!stockTracked) problems.push({ field: `${at}.itemId`, code: 'notStocked' });
    if (unitChanged) problems.push({ field: `${at}.itemId`, code: 'unitChanged' });
    if (reasonCode === 'other' && reason === null) {
      problems.push({ field: `${at}.reason`, code: 'required' });
    }
  });
  if (evidenceIsMissing(lines, scans)) {
    problems.push({ field: 'attachments', code: 'evidenceMissing' });
  }
  return blockedBy(problems, 'the stock adjustment is not complete');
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

/**
 * 422 `ADMINISTRATION_TRANSITION_BLOCKED`: an adjustment that neither awaits its decision nor is posted has
 * no paper.
 */
export const printRefusal = (): AppError => {
  const message = 'this stock adjustment has no paper';
  const code: AdministrationStockDocumentPrintProblem = 'notAvailable';
  return new AppError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 422, message, {
    details: [{ field: 'status', code, message }],
  });
};

/** Whether a line of `kind` takes stock out of the store, by the ledger's own table. */
export const takesStockOut = (kind: AdministrationStockAdjustmentKind): boolean =>
  directionOf(kind, 'onHand') === 'out';

/**
 * Its lines as the ledger takes them, each in the unit it was written and approved in: an item counted in
 * another since then is refused there. Nothing here says what a unit cost.
 */
export const stockLegsOf = ({
  warehouseId,
  lines,
}: Pick<AdministrationStockAdjustmentDoc, 'warehouseId' | 'lines'>): StockLeg[] =>
  lines.map(({ _id, itemId, itemCode, unitId, kind, qty, reasonCode, reason }, index) => ({
    index,
    lineId: _id,
    warehouseId,
    itemId,
    itemCode,
    unitId,
    kind,
    qty,
    reasonCode,
    reason,
    unitCostMinor: null,
    currency: null,
  }));

/** The adjustment as its movements name it. Its number is as old as its first submission. */
export const stockSourceOf = ({
  _id,
  number,
}: Pick<AdministrationStockAdjustmentDoc, '_id' | 'number'>): StockSource => {
  if (number === null) {
    throw new InternalError(
      new Error(`stock adjustment ${String(_id)} is posted without a number`),
    );
  }
  return { docType: 'stockAdjustment', docId: _id, docNumber: number };
};

/**
 * Whether its signed copy was filed before the latest submission, so that what was signed is not what is
 * decided on (P5 plan §4.3). It is told and holds nothing back.
 */
export const signedCopyIsStale = ({
  signedCopy,
  submittedAt,
}: Pick<AdministrationStockAdjustmentDoc, 'signedCopy' | 'submittedAt'>): boolean =>
  signedCopy !== null && submittedAt !== null && signedCopy.uploadedAt < submittedAt;

/**
 * What the record offers this reader now (P5 plan §4.4): each act its status allows and whose key they
 * hold, disabled with `outOfReach` when that key does not write to the store's branch. A decision and a
 * return ask instead that the key read the adjustment, since a rung may be held below the branch; and so
 * does its form, which writes nothing.
 */
export const stockAdjustmentActions = (
  document: PairFacts & { status: AdministrationStockAdjustmentStatus },
  facts: {
    userId: string;
    holds: (key: string) => boolean;
    reaches: (key: string) => boolean;
    loads: (key: string) => boolean;
    /** The reader's place on the chain; null while the adjustment holds no pin. */
    place: ViewerPlace | null;
  },
): AdministrationAvailableActionDto[] =>
  availableActions(STOCK_ADJUSTMENT_ACTS, document.status, (act) => {
    const key = STOCK_ADJUSTMENT_ACT_KEYS[act];
    if (act === 'decide' || act === 'return') {
      return judgeChainAct(act, { document, approve: key, ...facts });
    }
    if (!facts.holds(key)) return null;
    const allowed = act === 'print' ? facts.loads(key) : facts.reaches(key);
    const reason: AdministrationStockDocumentActionReason | null = allowed ? null : 'outOfReach';
    return { permission: key, enabled: reason === null, reason };
  });
