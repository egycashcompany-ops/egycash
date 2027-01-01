// A material request's pure rules (P6 plan §4.4): which store it may be written on, what its lines may
// name, who may cancel it, and what its record offers each reader. What every request asks the same way is
// in `shared/` (P6.0). No database and no clock: the service reads the facts, and these decide.
import {
  ErrorCodes,
  MR_APPROVAL_PENDING,
  type AdministrationAvailableActionDto,
  type AdministrationMaterialRequestActionReason,
  type AdministrationMaterialRequestDraftProblem,
  type AdministrationMaterialRequestStatus,
} from '@ecms/contracts';
import { AppError } from '../../../../shared/errors';
import { availableActions, type ActJudgement } from '../../shared/lifecycle';
import { isRequester, stockLinesRefusal, type SentStockLine } from '../../shared/refusals';
import { cancelRulesOf } from '../../shared/withdrawal';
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

// ── What the record offers (P6 plan §4.4) ───────────────────────────────────

/** Everything the record's acts are judged on, for one reader. */
export interface ActionFacts {
  requesterUserId: unknown;
  status: AdministrationMaterialRequestStatus;
  userId: string;
  /** Whether the reader holds the key at all. */
  holds: (key: string) => boolean;
  /** Whether the reader's key covers the request's department (`keyCoversUnit`). */
  covers: (key: string) => boolean;
  /** Whether the key's own scope, as the top bar narrows it (ADR-028), still reaches its branch. */
  loads: (key: string) => boolean;
  /** Whether `.view`'s own scope finds the request: the cancel's route gate and its first read. */
  viewReads: boolean;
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
  return availableActions(MATERIAL_REQUEST_ACTS, facts.status, (key) => {
    const permission = MATERIAL_REQUEST_ACT_KEYS[key];
    switch (key) {
      case 'edit':
        if (!facts.holds(permission)) return null;
        // A department the key covers but its narrowed scope no longer reads is a 404 to the route.
        if (!facts.covers(permission) || !facts.loads(permission)) {
          return disabled(permission, 'outOfReach');
        }
        return requester ? enabled(permission) : disabled(permission, 'notRequester');
      case 'cancel':
        if (!facts.holds(permission)) return null;
        // The key's cover is its authority; `.view`'s scope is what loads the request.
        return facts.viewReads && facts.covers(permission)
          ? enabled(permission)
          : disabled(permission, 'outOfReach');
      case 'withdraw':
        if (!requester || !facts.holds(permission)) return null;
        return facts.viewReads ? enabled(permission) : disabled(permission, 'outOfReach');
    }
  });
};
