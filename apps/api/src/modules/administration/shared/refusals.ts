// Refusals every document of the module words the same way (P4 plan §1.4 item 7), moved here from the
// purchase request's and the RFQ's own files before a third document needed them. Shared, so it
// imports no feature.
import {
  ErrorCodes,
  type AdministrationMaterialRequestDraftProblem,
  type AdministrationStockAdjustmentDraftProblem,
  type ApprovalDecision,
} from '@ecms/contracts';
import { AppError } from '../../../shared/errors';

/** Throw what a rule answered, or go on when it answered nothing. */
export const refuseIf = (refusal: AppError | null): void => {
  if (refusal !== null) throw refusal;
};

/**
 * 422 `ADMINISTRATION_REASON_REQUIRED`, `comment` · `required`, or null: a rejection is final
 * (OD-72 B), and its comment is its reason (design §5.1.2 item 5), so a blank one is none. An
 * approval's comment stays optional.
 */
export const rejectionReasonRefusal = (input: {
  decision: ApprovalDecision;
  comment: string | null;
}): AppError | null => {
  if (input.decision !== 'rejected' || (input.comment ?? '').trim() !== '') return null;
  const message = 'a rejection gives its reason';
  return new AppError(ErrorCodes.ADMINISTRATION_REASON_REQUIRED, 422, message, {
    details: [{ field: 'comment', code: 'required', message }],
  });
};

// ── A request's draft ───────────────────────────────────────────────────────

/** Whether the caller is the request's requester — a draft is theirs alone (P2 plan §1.2 item 22). */
export const isRequester = (request: { requesterUserId: unknown }, userId: string): boolean =>
  String(request.requesterUserId) === userId;

/**
 * 422 for the edited lines whose `lineId` the document does not have, one detail each by its index
 * in the body, or null. A line is kept by its id and by nothing else, so an id from another
 * document, or from a line already removed, names nothing to keep.
 */
export const unknownLinesRefusal = (
  indexes: readonly number[],
  document: string,
): AppError | null => {
  if (indexes.length === 0) return null;
  const message = `an edited line names a line this ${document} does not have`;
  return new AppError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 422, message, {
    details: indexes.map((i) => ({
      field: `lines.${String(i)}.lineId`,
      code: 'unknownLine',
      message,
    })),
  });
};

/**
 * 422 for the lines that name a retired item anew, one detail each by its index in the body, or
 * null. A new line, or a kept line whose item changed, is a new reference (OD-70 A); a kept line
 * naming the same item keeps it, retired or not.
 */
export const inactiveItemsRefusal = (indexes: readonly number[]): AppError | null => {
  if (indexes.length === 0) return null;
  const message = 'a retired item cannot be named on a new line';
  return new AppError(ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE, 422, message, {
    details: indexes.map((i) => ({
      field: `lines.${String(i)}.itemId`,
      code: 'inactive',
      message,
    })),
  });
};

/**
 * 422 `ADMINISTRATION_REFERENCE_INACTIVE`, or null: nothing new is written on a retired store (OD-70 B).
 * `document` names it in the words, «a stock adjustment». A document that moves stock and was written
 * before the store retired meets the ledger's own refusal when it posts, under another code.
 */
export const retiredStoreRefusal = (
  { isActive }: { isActive: boolean },
  document: string,
): AppError | null => {
  if (isActive) return null;
  const message = `${document} is not written on a retired store`;
  return new AppError(ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE, 422, message, {
    details: [{ field: 'warehouseId', code: 'inactive', message }],
  });
};

// ── The lines of a document on a store ──────────────────────────────────────

/** The codes that both documents' contracts give these faults: one the web cannot read does not compile. */
type StockLineProblem = AdministrationStockAdjustmentDraftProblem &
  AdministrationMaterialRequestDraftProblem;

/** What a line of a create or an edit is judged by. */
export interface SentStockLine {
  /** The stored line it says it keeps; undefined for a new one. */
  lineId?: string | undefined;
  /** Whether a store keeps its item at all (OD-08 A). */
  stockTracked: boolean;
}

/**
 * 422 `ADMINISTRATION_TRANSITION_BLOCKED`, or null: why the lines a draft sends may not stand, every failed
 * rule at once. A line keeps a line of this draft, once, or is new; and it names an item that a store
 * keeps. One item on several lines is no fault. A stock adjustment's and a material request's.
 */
export const stockLinesRefusal = (
  lines: readonly SentStockLine[],
  storedLineIds: ReadonlySet<string>,
  message: string,
): AppError | null => {
  const kept = new Set<string>();
  const details = lines.flatMap(({ lineId, stockTracked }, i) => {
    const at = `lines.${String(i)}`;
    const found: { field: string; code: StockLineProblem; message: string }[] = [];
    if (lineId !== undefined) {
      if (!storedLineIds.has(lineId)) {
        found.push({ field: `${at}.lineId`, code: 'unknownLine', message });
      } else if (kept.has(lineId)) {
        found.push({ field: `${at}.lineId`, code: 'duplicateLine', message });
      }
      kept.add(lineId);
    }
    if (!stockTracked) found.push({ field: `${at}.itemId`, code: 'notStocked', message });
    return found;
  });
  return details.length === 0
    ? null
    : new AppError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 422, message, { details });
};
