// A purchase request's pure rules (P2 plan §4.2, §4.4, §7.4; P4 plan §4.4): what its record offers each
// reader, who may cancel it and what an RFQ still holds of it, and what is left of one that may be
// cancelled. What a material request asks the same way is in `shared/` (P6.0): an approver's cuts and a
// return's fold (`line-cuts.ts`), the cancel's and the withdrawal's rules (`withdrawal.ts`), whose draft
// it is and what an edit may say of its lines (`refusals.ts`); and who may raise one is in `people/`.
// The pairs, a rejection's reason and who hears of a request nobody can decide are every document's, in
// `shared/` too (P4.1). No database and no clock: the service reads the facts, and these decide.
import {
  APPROVAL_PENDING,
  ErrorCodes,
  RFQ_HOLDS_PR,
  type AdministrationAvailableActionDto,
  type AdministrationPurchaseRequestActionReason,
  type AdministrationPurchaseRequestRemainderProblem,
  type AdministrationPurchaseRequestStatus,
} from '@ecms/contracts';
import { AppError } from '../../../../shared/errors';
import { judgeChainAct, type ViewerPlace } from '../../shared/chain-acts';
import { availableActions, type ActJudgement } from '../../shared/lifecycle';
import {
  remainderOf as takenOf,
  remainderRefusal as refusedRemainder,
  type Cut,
} from '../../shared/line-cuts';
import { isRequester } from '../../shared/refusals';
import { type ChainAct, type PairFacts } from '../../shared/separation-of-duties';
import { beforeDecision, cancelRulesOf } from '../../shared/withdrawal';
import type { RfqCitation } from './purchase-request-citations';
import {
  PURCHASE_REQUEST_ACTS,
  PURCHASE_REQUEST_ACT_KEYS,
  PURCHASE_REQUEST_TRANSITIONS,
  sourceableQty,
  type LineCounters,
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

/** The rules of its cancel and of its requester's own withdrawal (P2 plan §7.4): every request's. */
export const { cancelRowOf, cancelAuthorityRefusal, cancelRuleRefusal } = cancelRulesOf({
  table: PURCHASE_REQUEST_TRANSITIONS,
  cancelled: 'cancelled',
  pending: APPROVAL_PENDING,
  invalidTransition,
});

// ── What RFQs still hold ─────────────────────────────────────────────────────

/** An RFQ that cites a request, as a cancel's refusal names it. */
type CitingRfq = Pick<RfqCitation, 'rfqId' | 'number' | 'status'>;
/** The same, with the line of the request it cites. */
type HoldingCitation = CitingRfq & Pick<RfqCitation, 'prLineId'>;

/**
 * What still holds a request, or some of its lines (OD-28.3; P3 plan §7.8): `rfqs.<rfqId>` · `cited`,
 * once per RFQ in `RFQ_HOLDS_PR` among `citations`. `message` names the RFQ — its number, or `draft`
 * for one that has none — so whoever cancels knows which to end first. An awarded RFQ holds nothing:
 * what its award left unselected is free.
 */
const citedDetails = (
  citations: readonly CitingRfq[],
): { field: string; code: 'cited'; message: string }[] => {
  const holding = new Map(
    citations
      .filter((citation) => RFQ_HOLDS_PR[citation.status])
      .map((citation) => [citation.rfqId, citation.number ?? 'draft']),
  );
  return [...holding].map(([rfqId, name]) => ({
    field: `rfqs.${rfqId}`,
    code: 'cited',
    message: name,
  }));
};

// ── The cancel of what is left (OD-28 A; P4 plan §4.4, §7.7) ─────────────────

/** A line as the cancel of what is left reads it: its id and its counters. */
type OpenLine = LineCounters & { _id: unknown };

const orderedOf = (line: LineCounters): number => line.orderedQty;

/** What a remainder's cancel takes, line by line: what the body names, or all that is left to buy. */
export const remainderOf = (lines: readonly OpenLine[], sent: readonly Cut[] | undefined): Cut[] =>
  takenOf(lines, sent, orderedOf);

/**
 * Why what is left may not be cancelled as sent (P4 plan §4.4), or null: every request's rule, with
 * this document's own word while nothing on it is ordered, `lines` · `nothingOrdered`, and every RFQ
 * among `citations` that holds a line it takes (`citedDetails`; OD-28.3).
 */
export const remainderRefusal = (
  lines: readonly OpenLine[],
  sent: readonly Cut[] | undefined,
  citations: readonly HoldingCitation[],
): AppError | null =>
  refusedRemainder<OpenLine, AdministrationPurchaseRequestRemainderProblem>(lines, sent, {
    servedOf: orderedOf,
    nothingServed: 'nothingOrdered',
    message: 'what is left of this purchase request cannot be cancelled as sent',
    heldBy: (taken) => citedDetails(citations.filter(({ prLineId }) => taken.has(prLineId))),
  });

// ── What the record offers (P2 plan §4.4) ───────────────────────────────────

/** Everything the record's acts are judged on, for one reader. */
export interface ActionFacts extends PairFacts {
  requesterUserId: unknown;
  status: AdministrationPurchaseRequestStatus;
  /** The lines' counters: which of the two cancels an approved request offers, if either. */
  lines: readonly LineCounters[];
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
  trail: ViewerPlace | null;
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
  const ordered = facts.lines.some((line) => line.orderedQty > 0);
  const onChain = (act: ChainAct): ActJudgement =>
    judgeChainAct(act, {
      document: facts,
      userId: facts.userId,
      approve: PURCHASE_REQUEST_ACT_KEYS.decide,
      holds: facts.holds,
      loads: facts.loads,
      place: facts.trail,
    });
  return availableActions(PURCHASE_REQUEST_ACTS, facts.status, (key) => {
    switch (key) {
      case 'edit':
      case 'submit':
        return ownDraft(PURCHASE_REQUEST_ACT_KEYS[key]);
      case 'decide':
      case 'return':
        return onChain(key);
      case 'cancel': {
        // The key's cover is its authority; its own scope is never what loads the request. Once
        // something is ordered the act is the remainder's, below (OD-28 A).
        const cancel = PURCHASE_REQUEST_ACT_KEYS.cancel;
        if (ordered || !facts.holds(cancel)) return null;
        return viewLoads && facts.covers(cancel) ? enabled(cancel) : disabled(cancel, 'outOfReach');
      }
      case 'cancelRemainder': {
        const cancel = PURCHASE_REQUEST_ACT_KEYS.cancelRemainder;
        const open = facts.lines.some((line) => sourceableQty(line) > 0);
        if (!ordered || !open || !facts.holds(cancel)) return null;
        // This act's route loads the request under the key's own scope (P4 plan §4.2).
        return facts.covers(cancel) && facts.loads(cancel)
          ? enabled(cancel)
          : disabled(cancel, 'outOfReach');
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
 * §7.8): one detail per RFQ that holds it (`citedDetails`).
 */
export const citedRefusal = (citations: readonly CitingRfq[]): AppError | null => {
  const details = citedDetails(citations);
  if (details.length === 0) return null;
  const message = 'a purchase request an RFQ still cites cannot be cancelled';
  return new AppError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 422, message, { details });
};
