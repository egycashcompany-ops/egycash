// A material request's pure rules (P6 plan §4.4): which store it may be written on, what its lines may
// name, whether it may be submitted, who may cancel it, what a stock issue may take of it, and what its
// record offers each reader. What every request asks the same way is in `shared/` (P6.0). No database and no
// clock: the service reads the facts, and these decide.
import {
  ADMINISTRATION_MATERIAL_REQUEST_REMAINDER_DOORS,
  ErrorCodes,
  MR_APPROVAL_PENDING,
  MR_ISSUABLE,
  type AdministrationAvailableActionDto,
  type AdministrationMaterialRequestActionReason,
  type AdministrationMaterialRequestCancelProblem,
  type AdministrationMaterialRequestDraftProblem,
  type AdministrationMaterialRequestRemainderDoor,
  type AdministrationMaterialRequestRemainderProblem,
  type AdministrationMaterialRequestStatus,
  type AdministrationMaterialRequestSubmitProblem,
  type AdministrationStockIssueDraftProblem,
  type ApiErrorDetail,
} from '@ecms/contracts';
import { AppError } from '../../../../shared/errors';
import { judgeChainAct, type ViewerPlace } from '../../shared/chain-acts';
import { availableActions, type ActJudgement } from '../../shared/lifecycle';
import {
  leftOf,
  remainderOf as takenOf,
  remainderRefusal as refusedRemainder,
  type Cut,
  type RequestLineCounters,
} from '../../shared/line-cuts';
import { isRequester, stockLinesRefusal, type SentStockLine } from '../../shared/refusals';
import { type ChainAct, type PairFacts } from '../../shared/separation-of-duties';
import { beforeDecision, cancelRulesOf } from '../../shared/withdrawal';
import { type MaterialRequestDraftIssue } from './material-request-issues';
import {
  MATERIAL_REQUEST_ACTS,
  MATERIAL_REQUEST_ACT_KEYS,
  MATERIAL_REQUEST_REMAINDER_KEYS,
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

/**
 * 422 `ADMINISTRATION_TRANSITION_BLOCKED`, `issues` · `draft`, one detail each by whoever wrote it and the day,
 * or null: a request is not ended over a stock issue that somebody may still hand out. Asked of an approved
 * request alone, for nothing is issued of any other.
 */
export const draftIssuesRefusal = (
  drafts: readonly MaterialRequestDraftIssue[],
): AppError | null => {
  const code: AdministrationMaterialRequestCancelProblem = 'draft';
  return drafts.length === 0
    ? null
    : new AppError(
        ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
        422,
        'a stock issue of this material request is in draft',
        {
          details: drafts.map(({ writtenBy, day }) => ({
            field: 'issues',
            code,
            message: `${writtenBy} · ${day}`,
          })),
        },
      );
};

/** A line of it: what was asked, what was cancelled of that, and what the store gave out. */
type IssuedLine = RequestLineCounters & { _id: unknown; issuedQty: number };

const issuedOf = ({ issuedQty }: { issuedQty: number }): number => issuedQty;

// ── The cancel of what is left (P6 plan §7.5) ───────────────────────────────

/** What the cancel of what is left takes, line by line: what the body names, or all that is left to issue. */
export const remainderOf = (
  lines: readonly IssuedLine[],
  sent: readonly Cut[] | undefined,
): Cut[] => takenOf(lines, sent, issuedOf);

/**
 * Why what is left may not be cancelled as sent, or null: every request's rule, with this document's own word
 * while nothing of it was issued, `lines` · `nothingIssued`. That a stock issue of it is in draft is asked
 * apart, and only where nothing would be left.
 */
export const remainderRefusal = (
  lines: readonly IssuedLine[],
  sent: readonly Cut[] | undefined,
): AppError | null =>
  refusedRemainder<IssuedLine, AdministrationMaterialRequestRemainderProblem>(lines, sent, {
    servedOf: issuedOf,
    nothingServed: 'nothingIssued',
    message: 'what is left of this material request cannot be cancelled as sent',
  });

/** What a reader's keys reach of a request, as its own routes ask them. */
export interface RequestReach {
  /** Whether the reader's key covers the request's department (`keyCoversUnit`). */
  covers: (key: string) => boolean;
  /** Whether the key's own scope, as the top bar narrows it (ADR-028), still reaches its branch. */
  loads: (key: string) => boolean;
  /** Whether the reader's key, as the top bar narrows it, writes in the branch of its store (`grantsOver`). */
  reachesStore: (key: string) => boolean;
}

/**
 * On whose behalf this reader ends what is left of a request, or null: the first of the two keys that reaches
 * it, each by its own rule and never by the other's. One held over a department alone keeps no store.
 */
export const remainderDoorOf = ({
  covers,
  loads,
  reachesStore,
}: RequestReach): AdministrationMaterialRequestRemainderDoor | null => {
  const { department, keeper } = MATERIAL_REQUEST_REMAINDER_KEYS;
  if (covers(department) && loads(department)) return 'department';
  return reachesStore(keeper) ? 'keeper' : null;
};

// ── What a stock issue may take of it (P6 plan §4.4, §7.4) ──────────────────

/** A request as an issue is judged by it: where it stands, and its lines. */
interface IssuingRequest {
  status: AdministrationMaterialRequestStatus;
  lines: readonly IssuedLine[];
}

/** What is left to issue of each line, by its id: nothing at all of a request that is not to be issued. */
export const leftToIssueOf = ({ status, lines }: IssuingRequest): Map<string, number> =>
  new Map(
    lines.map((line) => [String(line._id), MR_ISSUABLE[status] ? leftOf(line, issuedOf) : 0]),
  );

/**
 * Why a request does not give out what an issue names, as the details of the issue's one refusal, or none: it
 * is not to be issued now; else every line that is not the request's, is named twice, or takes more than is
 * left of it, at its place in the issue. A line that is not the request's, or is named again, is not asked its
 * quantity. What the store holds is not asked: the posting does (§7.6).
 */
export const issuingProblems = (
  request: IssuingRequest,
  lines: readonly { mrLineId: string; qty: number }[],
): ApiErrorDetail[] => {
  const problem = (
    field: string,
    code: AdministrationStockIssueDraftProblem,
    message: string,
  ): ApiErrorDetail[] => [{ field, code, message }];
  if (!MR_ISSUABLE[request.status]) {
    return problem(
      'materialRequestId',
      'notIssuable',
      'goods are issued of an approved material request alone',
    );
  }
  const left = leftToIssueOf(request);
  const seen = new Set<string>();
  return lines.flatMap(({ mrLineId, qty }, i) => {
    const id = mrLineId.toLowerCase();
    const at = `lines.${String(i)}`;
    const issuable = left.get(id);
    if (issuable === undefined) {
      return problem(`${at}.mrLineId`, 'unknownLine', 'the material request has no such line');
    }
    if (seen.has(id)) {
      return problem(
        `${at}.mrLineId`,
        'duplicateLine',
        'a line of the request stands once on an issue',
      );
    }
    seen.add(id);
    return qty > issuable ? problem(`${at}.qty`, 'qtyTooLarge', String(issuable)) : [];
  });
};

// ── What the record offers (P6 plan §4.4) ───────────────────────────────────

/** Everything the record's acts are judged on, for one reader. */
export interface ActionFacts extends PairFacts, RequestReach {
  requesterUserId: unknown;
  status: AdministrationMaterialRequestStatus;
  lines: readonly { issuedQty: number }[];
  userId: string;
  /** Whether the reader holds the key at all. */
  holds: (key: string) => boolean;
  /**
   * Whether `.view`'s own scope finds the request: the cancel's route gate and its first read. The record
   * opens through `.approve` too, so having opened it says nothing of `.view`.
   */
  viewReads: boolean;
  /** Whether a stock issue of it is in draft. */
  draftIssue: boolean;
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
  const endsWhatIsLeft = (): ActJudgement => {
    const door = remainderDoorOf(facts);
    if (door === null) {
      const held = ADMINISTRATION_MATERIAL_REQUEST_REMAINDER_DOORS.map(
        (one) => MATERIAL_REQUEST_REMAINDER_KEYS[one],
      ).find(facts.holds);
      return issued && held !== undefined ? disabled(held, 'outOfReach') : null;
    }
    const permission = MATERIAL_REQUEST_REMAINDER_KEYS[door];
    if (issued) return enabled(permission);
    // Until then whoever may cancel the request has its cancel, and its store is told that it is theirs to end.
    return door === 'keeper' ? disabled(permission, 'nothingIssued') : null;
  };
  return availableActions(MATERIAL_REQUEST_ACTS, facts.status, (key) => {
    if (key === 'cancelRemainder') return endsWhatIsLeft();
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
        if (!facts.viewReads || !facts.covers(permission)) {
          return disabled(permission, 'outOfReach');
        }
        return facts.draftIssue ? disabled(permission, 'draftIssue') : enabled(permission);
      case 'withdraw':
        if (!requester || !facts.holds(permission)) return null;
        if (!facts.viewReads) return disabled(permission, 'outOfReach');
        return MR_APPROVAL_PENDING[facts.status] && !beforeDecision(facts)
          ? disabled(permission, 'decided')
          : enabled(permission);
      case 'issue':
        // It opens the form of a stock issue, so it asks that form's own key, and the store's branch of it.
        if (!facts.holds(permission)) return null;
        return facts.reachesStore(permission)
          ? enabled(permission)
          : disabled(permission, 'outOfReach');
    }
  });
};
