// A purchase request's pure rules (P2 plan §4.2, §4.4, §7.3, §7.4, §8.4): who may raise one, what
// a draft's edit may say of its lines, whose draft it is, what its record offers each reader, and —
// from P2.4 — the pairs' refusals, an approver's cuts, a return's fold and who hears of a request
// nobody can decide; from P2.5, who may cancel it and on what terms. No database and no clock: the
// service reads the facts — the caller's employee as the directory answers, the department copy,
// the items, the caller's grants, the engine's trail — and these decide.
import {
  APPROVAL_PENDING,
  ErrorCodes,
  RFQ_HOLDS_PR,
  type AdministrationAvailableActionDto,
  type AdministrationPurchaseRequestActionReason,
  type AdministrationPurchaseRequestCancelProblem,
  type AdministrationPurchaseRequestDecisionProblem,
  type AdministrationPurchaseRequestStatus,
  type AdministrationSeparationOfDutiesPair,
  type ApprovalDecision,
  type ApprovalLevel,
} from '@ecms/contracts';
import { AppError, ForbiddenError } from '../../../../shared/errors';
import type { PlacementProblem } from '../../people/index';
import {
  availableActions,
  findTransition,
  type ActJudgement,
  type TransitionDef,
} from '../../shared/lifecycle';
import type { RfqCitation } from './purchase-request-citations';
import {
  APPROVAL_OVERRIDE,
  PURCHASE_REQUEST_ACTS,
  PURCHASE_REQUEST_ACT_KEYS,
  PURCHASE_REQUEST_TRANSITIONS,
  openQty,
  reasonRequired,
  type LineCounters,
  type PurchaseRequestAction,
} from './purchase-request-lifecycle';

/**
 * 422 `ADMINISTRATION_INVALID_TRANSITION`: the act is not defined from the request's status — a
 * draft's edit of a request that left draft. Ranked above a stale version (design §5.15): a retry
 * with a fresh version cannot help.
 */
export const invalidTransition = (status: AdministrationPurchaseRequestStatus): AppError => {
  const message = `a purchase request in ${status} cannot be changed this way`;
  return new AppError(ErrorCodes.ADMINISTRATION_INVALID_TRANSITION, 422, message, {
    details: [{ field: 'status', code: status, message }],
  });
};

const blocked = (field: string, code: string, message: string): AppError =>
  new AppError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 422, message, {
    details: [{ field, code, message }],
  });

/**
 * Why the caller may not raise a request (OD-16 A; P2 plan §4.2): what their placement lacks, in
 * this document's words.
 */
export const requesterRefusal = (problem: PlacementProblem): AppError => {
  switch (problem) {
    case 'noEmployee':
      return blocked('requester', problem, 'the login names no employee to raise a request');
    case 'unplaced':
      return blocked(
        'requester',
        problem,
        'the employee has no branch or no department, or only a closed one',
      );
    case 'exited': {
      const message = 'a purchase request is raised by a current employee';
      return new AppError(ErrorCodes.ADMINISTRATION_EMPLOYEE_EXITED, 422, message, {
        details: [{ field: 'requester', code: problem, message }],
      });
    }
    case 'placementMismatch':
      return blocked(
        'requester',
        problem,
        'the employee’s branch is not the branch of their department',
      );
  }
};

/** Whether the caller is the request's requester — a draft is theirs alone (P2 plan §1.2 item 22). */
export const isRequester = (request: { requesterUserId: unknown }, userId: string): boolean =>
  String(request.requesterUserId) === userId;

/**
 * 422 for the edited lines whose `lineId` the request does not have, one detail each by its index
 * in the body, or null. A line is kept by its id and by nothing else, so an id from another
 * request, or from a line already removed, names nothing to keep.
 */
export const unknownLinesRefusal = (indexes: readonly number[]): AppError | null => {
  if (indexes.length === 0) return null;
  const message = 'an edited line names a line this purchase request does not have';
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

// ── The separation-of-duties pairs, as the record's acts read them (OD-21 B) ─

/** What the pairs read of a request: the three roles of pair A1, and the current round. */
export interface PairFacts {
  requesterUserId: unknown;
  createdBy: unknown;
  submittedBy: unknown;
  approvalSteps: readonly { deciderUserId: unknown }[];
}

/**
 * Pair A1's set (design §6.6): the request's requester, creator and submitter, each once — whom
 * no rung of its chain counts as an approver. On a purchase request the three are one person,
 * since only the requester creates, edits and submits it (P2 plan §1.2 item 22).
 */
export const pairA1Of = (
  request: Pick<PairFacts, 'requesterUserId' | 'createdBy' | 'submittedBy'>,
): string[] => [
  ...new Set(
    [request.requesterUserId, request.createdBy, request.submittedBy].flatMap((id) =>
      id === null || id === undefined ? [] : [String(id)],
    ),
  ),
];

/** Pair A1 (design §6.6): the request's requester, creator or submitter never decides or returns it. */
export const inPairA1 = (request: PairFacts, userId: string): boolean =>
  pairA1Of(request).includes(userId);

/** Pair B1 (design §6.6): one person decides one rung per round — the current round only. */
export const inPairB1 = (request: PairFacts, userId: string): boolean =>
  request.approvalSteps.some(
    (entry) => entry.deciderUserId !== null && String(entry.deciderUserId) === userId,
  );

/**
 * 403 `ADMINISTRATION_SEPARATION_OF_DUTIES`, `actor` · the pair, or null (design §6.6, OD-21 B):
 * A1 on every decision and every return, B1 on a decision only — a return decides no rung. Asked
 * of the caller's login id, whatever key, override or delegation they act under, so the pairs bind
 * override holders and delegates too. B1 reads the current round alone: a return archives the
 * round, and the next one starts with nobody barred by it.
 */
export const separationOfDutiesRefusal = (
  request: PairFacts,
  userId: string,
  act: { pairB1: boolean },
): AppError | null => {
  const pair: AdministrationSeparationOfDutiesPair | null = inPairA1(request, userId)
    ? 'A1'
    : act.pairB1 && inPairB1(request, userId)
      ? 'B1'
      : null;
  if (pair === null) return null;
  const message =
    pair === 'A1'
      ? 'the requester, creator or submitter of a request never decides or returns it'
      : 'one person decides one rung of a round';
  return new AppError(ErrorCodes.ADMINISTRATION_SEPARATION_OF_DUTIES, 403, message, {
    details: [{ field: 'actor', code: pair, message }],
  });
};

// ── A decision's own rules (P2 plan §7.2, §7.3) ─────────────────────────────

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

/** A line as a cut reads it: its id and its counters. */
export interface CutLine extends LineCounters {
  _id: unknown;
}

/** One cut as the body sends it: a line's id, and the amount it removes (OD-17 (ii)). */
export interface Cut {
  lineId: string;
  qty: number;
}

/** The lines as the cuts leave them: each cut added to its line's `cancelledQty`. */
export const linesAfterCuts = <L extends CutLine>(
  lines: readonly L[],
  cuts: readonly Cut[],
): L[] => {
  const cutOf = new Map(cuts.map((cut) => [cut.lineId.toLowerCase(), cut.qty]));
  return lines.map((line) => {
    const cut = cutOf.get(String(line._id)) ?? 0;
    return cut === 0 ? line : { ...line, cancelledQty: line.cancelledQty + cut };
  });
};

/**
 * Why an approver's cuts are refused (P2 plan §7.3), or null: 422
 * `ADMINISTRATION_TRANSITION_BLOCKED`, one detail per failed cut — `cuts.<i>.lineId` ·
 * `unknownLine`, a line the request does not have; `cuts.<i>.qty` · `cutTooLarge`, more than the
 * line's open quantity, so a cut only lowers a line — and, once every cut names a line it may
 * lower, `cuts` · `nothingLeft` when no line would keep any open quantity: such a request could
 * never be sourced, and would wait approved for ever, so the approver rejects it instead. The
 * contract has already bounded each amount, the list, and one cut per line.
 */
export const cutsRefusal = (lines: readonly CutLine[], cuts: readonly Cut[]): AppError | null => {
  if (cuts.length === 0) return null;
  const byId = new Map(lines.map((line) => [String(line._id), line]));
  const details: { field: string; code: AdministrationPurchaseRequestDecisionProblem }[] = [];
  cuts.forEach((cut, i) => {
    const line = byId.get(cut.lineId.toLowerCase());
    if (line === undefined) {
      details.push({ field: `cuts.${String(i)}.lineId`, code: 'unknownLine' });
    } else if (cut.qty > openQty(line)) {
      details.push({ field: `cuts.${String(i)}.qty`, code: 'cutTooLarge' });
    }
  });
  if (details.length === 0 && linesAfterCuts(lines, cuts).every((line) => openQty(line) === 0)) {
    details.push({ field: 'cuts', code: 'nothingLeft' });
  }
  if (details.length === 0) return null;
  const message = 'an approver lowers a line by no more than it still asks for';
  return new AppError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 422, message, {
    details: details.map((detail) => ({ ...detail, message })),
  });
};

/** A line a return folded (design §10.2): its item's code, its quantity before and after. */
export interface FoldedLine {
  itemCode: string;
  from: number;
  to: number;
}

/**
 * A returned draft's lines (PRQ-1, option 1; P2 plan §7.3): each line's quantity becomes what the
 * approvers left of it and its cut 0, and a line cut to nothing is removed — a draft line asks for
 * 1 or more (design §2.1, Quantities), and `nothingLeft` has kept at least one. The requester
 * starts from what the approvers accepted, and asks for more only by raising a quantity on
 * purpose, which the whole chain then decides again. `folded` names each line that had a cut, `to`
 * 0 for one removed, for the return's audit row.
 */
export const foldCuts = <L extends LineCounters & { itemCode: string }>(
  lines: readonly L[],
): { lines: L[]; folded: FoldedLine[] } => ({
  lines: lines.flatMap((line) =>
    line.cancelledQty === 0
      ? [line]
      : openQty(line) === 0
        ? []
        : [{ ...line, qty: openQty(line), cancelledQty: 0 }],
  ),
  folded: lines
    .filter((line) => line.cancelledQty > 0)
    .map((line) => ({ itemCode: line.itemCode, from: line.qty, to: openQty(line) })),
});

// ── Nobody to decide it (PRQ-2 (b); P2 plan §8.6, §11.1) ────────────────────

/** Where the stuck notice's readers are looked for: the request's branch, or the organization. */
export type StuckAudience = { scope: 'branch'; branchId: string } | { scope: 'organization' };

/**
 * Who hears of a request nobody can decide (PRQ-2 (b), the owner's answer of 2026-11-25): the
 * `approval.override` holders who reach every rung left, from the round's first unsettled rung to
 * the last pinned one. An override reaches a rung by its level (ADR-041 decision 6): held over a
 * branch it reaches that branch's `unit` and `branch` rungs, and a `department` or `organization`
 * rung needs the organization — a company department spans branches, which no branch audience
 * addresses. So the branch audience, which counts the organization's holders too, when every rung
 * left is a `unit` or `branch` rung, else the organization's. The daily sweep counts the same way
 * (P2.7), since it acts for nobody and cannot ask the trail where a request stopped.
 */
export const stuckAudienceOf = (request: {
  branchId: unknown;
  chain: readonly { level: ApprovalLevel }[];
  firstUnsettled: number;
}): StuckAudience =>
  request.chain
    .slice(request.firstUnsettled)
    .every((rung) => rung.level === 'unit' || rung.level === 'branch')
    ? { scope: 'branch', branchId: String(request.branchId) }
    : { scope: 'organization' };

// ── A cancel and the requester's withdrawal (OD-28 A, OD-28.4 (i); P2 plan §7.4) ──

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

type CancelRow = TransitionDef<AdministrationPurchaseRequestStatus, PurchaseRequestAction>;

/** The table's cancel from this status — rows 6 to 8 — or null where none is defined. */
export const cancelRowOf = (status: AdministrationPurchaseRequestStatus): CancelRow | null => {
  const row = findTransition(PURCHASE_REQUEST_TRANSITIONS, status, 'cancelled');
  return row?.action === 'cancel' ? row : null;
};

/**
 * Whether the caller may cancel at all, before the version or any rule is asked (P2 plan §4.2,
 * §7.4), or null. In order: 403 to a caller who is neither a holder of the cancel key over the Unit
 * nor the requester; 422 `ADMINISTRATION_INVALID_TRANSITION` where the status defines no cancel —
 * rejected, cancelled, closed; and 403 to the requester on an approved request, which only the
 * key's holder ends (row 8 is no withdrawal).
 */
export const cancelAuthorityRefusal = (
  status: AdministrationPurchaseRequestStatus,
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
 * "Before a decision" (P2 plan §7.4): before the current round's first entry. Row 7 is already
 * before the decision that settles the chain, so the words would add nothing if they meant that
 * one; a return starts a new round empty, so its requester may withdraw it again.
 */
export const beforeDecision = (request: { approvalSteps: readonly unknown[] }): boolean =>
  request.approvalSteps.length === 0;

/**
 * Why a cancel the caller may make is refused as sent (P2 plan §7.4), or null, once its version
 * is current: 422 `ADMINISTRATION_TRANSITION_BLOCKED`, `approvalSteps` · `decided`, to a requester
 * withdrawing a request whose round has had its first entry — a holder of the cancel key may still
 * end it; then 422 `ADMINISTRATION_REASON_REQUIRED`, `reason` · `required`, where the row needs a
 * reason — every cancel past draft, and a draft that carries a number — and none was given.
 */
export const cancelRuleRefusal = (facts: {
  status: AdministrationPurchaseRequestStatus;
  authority: CancelAuthority;
  number: string | null;
  approvalSteps: readonly unknown[];
  reason: string | undefined;
}): AppError | null => {
  const row = cancelRowOf(facts.status);
  if (row === null) return invalidTransition(facts.status);
  if (
    facts.authority === 'withdrawal' &&
    APPROVAL_PENDING[facts.status] &&
    !beforeDecision(facts)
  ) {
    const message = 'a requester withdraws a request only before its round’s first decision';
    const code: AdministrationPurchaseRequestCancelProblem = 'decided';
    return new AppError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 422, message, {
      details: [{ field: 'approvalSteps', code, message }],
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

// ── What the record offers (P2 plan §4.4) ───────────────────────────────────

/** Everything the record's acts are judged on, for one reader. */
export interface ActionFacts extends PairFacts {
  status: AdministrationPurchaseRequestStatus;
  userId: string;
  /** Whether the reader holds the key at all. */
  holds: (key: string) => boolean;
  /** Whether the reader's key covers the request's Unit (`keyCoversUnit`). */
  covers: (key: string) => boolean;
  /**
   * Whether the key's own scope, as the top bar narrows it today (ADR-028), still reaches the
   * request's branch — what the act's route loads it through before anything else is said of it.
   * A branch is all it asks: enough beside the key's cover or the engine's flags, which ask the
   * Unit itself, and not enough for `.view`, whose cover no act asks (`viewReads`).
   */
  loads: (key: string) => boolean;
  /**
   * Whether `.view`'s own scope, as the top bar narrows it, finds the request: the cancel's route
   * gate and its first read (P2 plan §7.4). False when the reader does not hold `.view`. Read, not
   * reckoned from branches: a department copy, `own` and a `section` grant filter finer than a
   * branch, and a reader who opened the record through `.approve` may hold a `.view` that misses it.
   */
  viewReads: boolean;
  /**
   * The reader's place on the current chain, from the engine's trail — null when the request holds
   * no pin (every draft), so nobody may decide it; off `pendingApproval` both flags are false.
   */
  trail: { viewerMayDecide: boolean; viewerMayOverride: boolean } | null;
}

const enabled = (permission: string): ActJudgement => ({ permission, enabled: true, reason: null });

const disabled = (
  permission: string,
  reason: AdministrationPurchaseRequestActionReason,
): ActJudgement => ({ permission, enabled: false, reason });

/**
 * The acts this reader's record offers (P2 plan §4.4), from the whole table: each act whose row
 * starts at the request's status and whose key the reader holds, enabled or with the reason it is
 * not. The reasons are asked in the order the act's own route refuses them, so a button's words
 * say what pressing it would answer: reach before ownership or the pairs, the pairs before the
 * rung.
 */
export const purchaseRequestActions = (facts: ActionFacts): AdministrationAvailableActionDto[] => {
  const requester = isRequester(facts, facts.userId);
  const ownDraft = (key: string): ActJudgement => {
    if (!facts.holds(key)) return null;
    // A Unit the key covers but its narrowed scope no longer reads is a 404 to the route: out of
    // reach all the same.
    if (!facts.covers(key) || !facts.loads(key)) return disabled(key, 'outOfReach');
    return requester ? enabled(key) : disabled(key, 'notRequester');
  };
  // The cancel's route is gated by `.view` and loads the request under `.view`'s scope, which the
  // top bar narrows (P2 plan §7.4): a reader who opened the record through `.approve` alone, or
  // whose `.view` does not find it, meets a 403 or a 404 there, whatever else they hold.
  const viewLoads = facts.viewReads;
  const onChain = (withPairB1: boolean): ActJudgement => {
    const holdsApprove = facts.holds(PURCHASE_REQUEST_ACT_KEYS.decide);
    if (!holdsApprove && !facts.holds(APPROVAL_OVERRIDE)) return null;
    const mayDecide = facts.trail?.viewerMayDecide === true;
    const mayOverride = facts.trail?.viewerMayOverride === true;
    const permission =
      mayDecide || !facts.holds(APPROVAL_OVERRIDE)
        ? PURCHASE_REQUEST_ACT_KEYS.decide
        : APPROVAL_OVERRIDE;
    // The route loads the request under `.approve`'s scope, then the override's, before anything
    // else is said of it (P2 plan §8.3 step 1). The top bar narrows both (ADR-028) and the engine's
    // flags never look at it, so a request neither key's scope still reads is out of reach — the
    // route's 404 — whatever the trail says.
    const reachable = [PURCHASE_REQUEST_ACT_KEYS.decide, APPROVAL_OVERRIDE].some(
      (key) => facts.holds(key) && facts.loads(key),
    );
    if (!reachable) return disabled(permission, 'outOfReach');
    const barred = inPairA1(facts, facts.userId) || (withPairB1 && inPairB1(facts, facts.userId));
    if (barred) return disabled(permission, 'separationOfDuties');
    if (!mayDecide && !mayOverride) return disabled(permission, 'notYourStep');
    return enabled(permission);
  };
  return availableActions(PURCHASE_REQUEST_ACTS, facts.status, (key) => {
    switch (key) {
      case 'edit':
      case 'submit':
        return ownDraft(PURCHASE_REQUEST_ACT_KEYS[key]);
      case 'decide':
        return onChain(true);
      case 'return':
        // A return decides no rung, so pair B1 does not bind it (design §6.6).
        return onChain(false);
      case 'cancel': {
        // The key's cover is its authority; its own scope is never what loads the request.
        const cancel = PURCHASE_REQUEST_ACT_KEYS.cancel;
        if (!facts.holds(cancel)) return null;
        return viewLoads && facts.covers(cancel) ? enabled(cancel) : disabled(cancel, 'outOfReach');
      }
      case 'withdraw': {
        const view = PURCHASE_REQUEST_ACT_KEYS.withdraw;
        if (!requester || !facts.holds(view)) return null;
        if (!viewLoads) return disabled(view, 'outOfReach');
        // Before a decision: before the current round's first entry (P2 plan §7.4).
        if (APPROVAL_PENDING[facts.status] && !beforeDecision(facts)) {
          return disabled(view, 'decided');
        }
        return enabled(view);
      }
    }
  });
};

/**
 * 422 `ADMINISTRATION_TRANSITION_BLOCKED` for a request RFQs still hold, or null (OD-28.3; P3 plan
 * §7.8): `rfqs.<rfqId>` · `cited`, once per RFQ in `RFQ_HOLDS_PR` whichever of its lines cite the
 * request, `message` naming it — its number, or `draft` for one that has none — so whoever cancels
 * knows which to end first. An awarded RFQ holds nothing: what its award left unselected is free.
 */
export const citedRefusal = (
  citations: readonly Pick<RfqCitation, 'rfqId' | 'number' | 'status'>[],
): AppError | null => {
  const code: AdministrationPurchaseRequestCancelProblem = 'cited';
  const holding = new Map(
    citations
      .filter((citation) => RFQ_HOLDS_PR[citation.status])
      .map((citation) => [citation.rfqId, citation.number ?? 'draft']),
  );
  if (holding.size === 0) return null;
  const message = 'a purchase request that an RFQ still cites cannot be cancelled';
  return new AppError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 422, message, {
    details: [...holding].map(([rfqId, name]) => ({
      field: `rfqs.${rfqId}`,
      code,
      message: name,
    })),
  });
};
