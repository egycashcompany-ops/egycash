// The cancel of a request and its requester's own withdrawal (OD-28 A, OD-28.4 (i); P2 plan §7.4), the
// same of a purchase request and of a material request (P6 plan §7.2 rows 6 to 8): one act under two
// rights, a holder of the cancel key whose key covers the request's Unit, or the requester alone while
// nobody has decided. Moved here from the purchase request before a second document needed it. PURE, and
// shared, so it imports no feature: each document gives its own table, its own statuses and its own
// refusal of an act its status does not allow.
import { ErrorCodes } from '@ecms/contracts';
import { AppError, ForbiddenError } from '../../../shared/errors';
import { findTransition, type TransitionDef, type TransitionTable } from './lifecycle';

/**
 * By what right the caller ends the request: `cancel`, a holder of the cancel key whose key covers
 * the request's Unit (`keyCoversUnit`), on rows 6 to 8; or `withdrawal`, its requester, on rows 6
 * and 7 alone. A caller who is both cancels as the key's holder, the wider right, so a requester who
 * holds the key is never refused what any other holder may do.
 */
export type CancelAuthority = 'cancel' | 'withdrawal';

export const cancelAuthorityOf = (facts: {
  coversCancel: boolean;
  requester: boolean;
}): CancelAuthority | null =>
  facts.coversCancel ? 'cancel' : facts.requester ? 'withdrawal' : null;

/**
 * Whether the act on this row needs a reason (design §5.1.2 item 5): every row that always does,
 * and a draft's cancel once the draft carries a number — a returned request, whose number the
 * register still lists. An unnumbered draft's cancel ended nothing anybody saw.
 */
export const reasonRequired = <S extends string, A extends string>(
  row: TransitionDef<S, A>,
  request: { number: string | null },
): boolean =>
  row.requiresReason === true ||
  (row.action === 'cancel' && row.from === 'draft' && request.number !== null);

/**
 * "Before a decision" (P2 plan §7.4): before the current round's first entry. Row 7 is already
 * before the decision that settles the chain, so the words would add nothing if they meant that
 * one; a return starts a new round empty, so its requester may withdraw it again.
 */
export const beforeDecision = (request: { approvalSteps: readonly unknown[] }): boolean =>
  request.approvalSteps.length === 0;

/** What a cancel is judged on, once its version is current. */
export interface CancelFacts<S extends string> {
  status: S;
  authority: CancelAuthority;
  number: string | null;
  approvalSteps: readonly unknown[];
  reason: string | undefined;
}

/** The rules of one document's cancel, over its own table. */
export const cancelRulesOf = <S extends string, A extends string>(document: {
  table: TransitionTable<S, A>;
  /** The status a cancel ends in. */
  cancelled: S;
  /** The statuses a request awaits its approvers in. */
  pending: Readonly<Record<S, boolean>>;
  invalidTransition: (status: S) => AppError;
}) => {
  const { table, cancelled, pending, invalidTransition } = document;

  /** The table's cancel from this status — rows 6 to 8 — or null where none is defined. */
  const cancelRowOf = (status: S): TransitionDef<S, A> | null => {
    const row = findTransition(table, status, cancelled);
    return row?.action === 'cancel' ? row : null;
  };

  /**
   * Whether the caller may cancel at all, before the version or any rule is asked (P2 plan §4.2,
   * §7.4), or null. In order: 403 to a caller who is neither a holder of the cancel key over the
   * Unit nor the requester; 422 `ADMINISTRATION_INVALID_TRANSITION` where the status defines no
   * cancel — rejected, cancelled, closed; and 403 to the requester on an approved request, which
   * only the key's holder ends (row 8 is no withdrawal).
   */
  const cancelAuthorityRefusal = (
    status: S,
    authority: CancelAuthority | null,
  ): AppError | null => {
    if (authority === null) {
      return new ForbiddenError('a holder of the cancel key cancels a request, or its requester');
    }
    const row = cancelRowOf(status);
    if (row === null) return invalidTransition(status);
    if (authority === 'withdrawal' && row.ownWithdrawal !== true) {
      return new ForbiddenError('an approved request is cancelled by a holder of the cancel key');
    }
    return null;
  };

  /**
   * Why a cancel the caller may make is refused as sent (P2 plan §7.4), or null, once its version
   * is current: 422 `ADMINISTRATION_TRANSITION_BLOCKED`, `approvalSteps` · `decided`, to a
   * requester withdrawing a request whose round has had its first entry — a holder of the cancel
   * key may still end it; then 422 `ADMINISTRATION_REASON_REQUIRED`, `reason` · `required`, where
   * the row needs a reason — every cancel past draft, and a draft that carries a number — and none
   * was given.
   */
  const cancelRuleRefusal = (facts: CancelFacts<S>): AppError | null => {
    const row = cancelRowOf(facts.status);
    if (row === null) return invalidTransition(facts.status);
    if (facts.authority === 'withdrawal' && pending[facts.status] && !beforeDecision(facts)) {
      const message = 'a requester withdraws a request only before its round’s first decision';
      return new AppError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 422, message, {
        details: [{ field: 'approvalSteps', code: 'decided', message }],
      });
    }
    if (reasonRequired(row, facts) && (facts.reason ?? '').trim() === '') {
      const message = 'a request that carries a number is cancelled with its reason';
      return new AppError(ErrorCodes.ADMINISTRATION_REASON_REQUIRED, 422, message, {
        details: [{ field: 'reason', code: 'required', message }],
      });
    }
    return null;
  };

  return { cancelRowOf, cancelAuthorityRefusal, cancelRuleRefusal };
};
