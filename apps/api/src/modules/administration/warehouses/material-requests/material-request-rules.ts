// A material request's pure rules (P6 plan §4.4): which store it may be written on, what its lines may
// name, whether it may be submitted, who may cancel it, and what its record offers each reader. What every
// request asks the same way is in `shared/` (P6.0). No database and no clock: the service reads the facts,
// and these decide.
import {
  ErrorCodes,
  MR_APPROVAL_PENDING,
  type AdministrationAvailableActionDto,
  type AdministrationMaterialRequestActionReason,
  type AdministrationMaterialRequestCancelProblem,
  type AdministrationMaterialRequestDraftProblem,
  type AdministrationMaterialRequestStatus,
  type AdministrationMaterialRequestSubmitProblem,
} from '@ecms/contracts';
import { AppError } from '../../../../shared/errors';
import { judgeChainAct, type ViewerPlace } from '../../shared/chain-acts';
import { availableActions, type ActJudgement } from '../../shared/lifecycle';
import { isRequester, stockLinesRefusal, type SentStockLine } from '../../shared/refusals';
import { type ChainAct, type PairFacts } from '../../shared/separation-of-duties';
import { beforeDecision, cancelRulesOf } from '../../shared/withdrawal';
import {
  MATERIAL_REQUEST_ACTS,
  MATERIAL_REQUEST_ACT_KEYS,
  MATERIAL_REQUEST_TRANSITIONS,
} from './material-request-lifecycle';

/**
 * 422 `ADMINISTRATION_INVALID_TRANSITION`: the act is not defined from the request's status. Ranked above a
 * stale version (design §5.15): a retry with a fresh version cannot help.
 */
export const invalidTransition = (status: AdministrationMaterialRequestStatus): AppError => {
  const message = `a material request in ${status} cannot be changed this way`;
  return new AppError(ErrorCodes.ADMINISTRATION_INVALID_TRANSITION, 422, message, {
    details: [{ field: 'status', code: status, message }],
  });
};

/** The rules of its cancel and of its requester's own withdrawal: every request's. */
export const { cancelAuthorityRefusal, cancelRuleRefusal } = cancelRulesOf({
  table: MATERIAL_REQUEST_TRANSITIONS,
  cancelled: 'cancelled',
  pending: MR_APPROVAL_PENDING,
  invalidTransition,
});

/**
 * 422 `ADMINISTRATION_TRANSITION_BLOCKED`, `warehouseId` · `otherBranch`, or null: a department is served by
 * a store of its own branch (P6 plan §4.2).
 */
export const otherBranchRefusal = (
  store: { branchId: unknown },
  branchId: string,
): AppError | null => {
  if (String(store.branchId) === branchId) return null;
  const code: AdministrationMaterialRequestDraftProblem = 'otherBranch';
  const message = 'a material request asks a store of its own branch';
  return new AppError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 422, message, {
    details: [{ field: 'warehouseId', code, message }],
  });
};

/** Why the lines a draft sends may not stand, every failed rule at once, or null. */
export const draftLinesRefusal = (
  lines: readonly SentStockLine[],
  storedLineIds: ReadonlySet<string>,
): AppError | null =>
  stockLinesRefusal(
    lines,
    storedLineIds,
    'a material request names stock items, each line of it once',
  );

/** What a submission reads of a line's item: null once the catalog has it no more. */
export interface SubmitLineFacts {
  item: { isActive: boolean; stockTracked: boolean } | null;
}

/**
 * 422 `ADMINISTRATION_TRANSITION_BLOCKED`, or null: what the draft still lacks for its approvers, every
 * failed rule at once (P6 plan §4.4). They decide on what the catalog offers today, so each item is judged
 * as if it were named now.
 */
export const submitProblem = (lines: readonly SubmitLineFacts[]): AppError | null => {
  const details: { field: string; code: AdministrationMaterialRequestSubmitProblem }[] = [];
  if (lines.length === 0) details.push({ field: 'lines', code: 'noLines' });
  lines.forEach(({ item }, i) => {
    const field = `lines.${String(i)}.itemId`;
    if (item === null) {
      details.push({ field, code: 'itemMissing' });
      return;
    }
    if (!item.isActive) details.push({ field, code: 'itemInactive' });
    if (!item.stockTracked) details.push({ field, code: 'notStocked' });
  });
  if (details.length === 0) return null;
  const message = 'this material request cannot be submitted as it stands';
  return new AppError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 422, message, {
    details: details.map((detail) => ({ ...detail, message })),
  });
};

/**
 * 422 `ADMINISTRATION_TRANSITION_BLOCKED`, `lines.<i>.issuedQty` · `issued`, or null: once the store gave
 * out some of it, only what is left may be cancelled. The binding guard is the cancel's own filter.
 */
export const issuedRefusal = (lines: readonly { issuedQty: number }[]): AppError | null => {
  const code: AdministrationMaterialRequestCancelProblem = 'issued';
  const message = 'a material request with something issued is ended by what is left of it only';
  const details = lines.flatMap(({ issuedQty }, i) =>
    issuedQty === 0 ? [] : [{ field: `lines.${String(i)}.issuedQty`, code, message }],
  );
  return details.length === 0
    ? null
    : new AppError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 422, message, { details });
};

// ── What the record offers (P6 plan §4.4) ───────────────────────────────────

/** Everything the record's acts are judged on, for one reader. */
export interface ActionFacts extends PairFacts {
  requesterUserId: unknown;
  status: AdministrationMaterialRequestStatus;
  lines: readonly { issuedQty: number }[];
  userId: string;
  /** Whether the reader holds the key at all. */
  holds: (key: string) => boolean;
  /** Whether the reader's key covers the request's department (`keyCoversUnit`). */
  covers: (key: string) => boolean;
  /** Whether the key's own scope, as the top bar narrows it (ADR-028), still reaches its branch. */
  loads: (key: string) => boolean;
  /**
   * Whether `.view`'s own scope finds the request: the cancel's route gate and its first read. The record
   * opens through `.approve` too, so having opened it says nothing of `.view`.
   */
  viewReads: boolean;
  /** The reader's place on the current round, as the engine gives it; null while it holds no pin. */
  trail: ViewerPlace | null;
}

const enabled = (permission: string): ActJudgement => ({ permission, enabled: true, reason: null });

const disabled = (
  permission: string,
  reason: AdministrationMaterialRequestActionReason,
): ActJudgement => ({ permission, enabled: false, reason });

/**
 * The acts this reader's record offers: each whose status is the request's and whose key they hold, enabled
 * or with the reason it is not. The reasons are asked in the order the act's own route refuses them, so a
 * button's words say what pressing it would answer.
 */
export const materialRequestActions = (facts: ActionFacts): AdministrationAvailableActionDto[] => {
  const requester = isRequester(facts, facts.userId);
  const issued = facts.lines.some(({ issuedQty }) => issuedQty > 0);
  const onChain = (act: ChainAct): ActJudgement =>
    judgeChainAct(act, {
      document: facts,
      userId: facts.userId,
      approve: MATERIAL_REQUEST_ACT_KEYS.decide,
      holds: facts.holds,
      loads: facts.loads,
      place: facts.trail,
    });
  return availableActions(MATERIAL_REQUEST_ACTS, facts.status, (key) => {
    const permission = MATERIAL_REQUEST_ACT_KEYS[key];
    switch (key) {
      case 'edit':
      case 'submit':
        if (!facts.holds(permission)) return null;
        // A department the key covers but its narrowed scope no longer reads is a 404 to the route.
        if (!facts.covers(permission) || !facts.loads(permission)) {
          return disabled(permission, 'outOfReach');
        }
        return requester ? enabled(permission) : disabled(permission, 'notRequester');
      case 'decide':
      case 'return':
        return onChain(key);
      case 'cancel':
        // Once something was issued, the act is the cancel of what is left.
        if (issued || !facts.holds(permission)) return null;
        // The key's cover is its authority; `.view`'s scope is what loads the request.
        return facts.viewReads && facts.covers(permission)
          ? enabled(permission)
          : disabled(permission, 'outOfReach');
      case 'withdraw':
        if (!requester || !facts.holds(permission)) return null;
        if (!facts.viewReads) return disabled(permission, 'outOfReach');
        return MR_APPROVAL_PENDING[facts.status] && !beforeDecision(facts)
          ? disabled(permission, 'decided')
          : enabled(permission);
    }
  });
};
