// The module's one door to the platform's approval engine (design §5.2, §5.16; P2 plan §8): the
// request types it registers, the Unit each document is decided at, the subject the engine is
// handed, OD-19 A's refusals at submission; a decision asked once, with the engine's refusals in
// the module's words; the trail a reader sees, offering nothing once the document leaves the
// pending set; and, after a decision, the live rung's eligible approvers and the round's first
// unsettled rung (P2.4). A document's service owns everything else — its status, its trail's
// append, the pairs and every effect — and reaches the engine only through here, so every
// document reads it one way.
//
// THE AUDIT IS THE HOST'S (ADR-041 decision 7). The type registers with `{ audit: 'host' }`: the
// engine's `decide` then writes no row of its own and hands its changes back, and the document
// records its decision on itself after its own commit, so a decision the document refused leaves
// no orphan row keyed `<type>:<step>` behind (R5).
//
// THE UNIT IS THE DOCUMENT'S, READ AT EVERY CALL (design §7.6). A purchase request is filed for good
// on the department copy it was raised in and that copy's branch, so moving the requester never
// moves the request; the copy's company department is read again each time, because a copy linked
// to one after the submission gains the rungs and grants that match on it (ADR-041 decision 4
// keeps staffing current). A copy that no longer lies in the request's branch gives no Unit to
// decide at. A stock adjustment is filed on its store's department, which the store may not name: its
// feature gives that Unit, since here a document without a department has lost it.
//
// Shared, so it imports no feature (`administration-isolation.spec.ts`): a document hands in what
// this file reads of it, and whom its own pairs keep off a decision (`separation-of-duties.ts`).
import {
  ADMINISTRATION_POLICY_MAX_BANDS,
  ErrorCodes,
  type AdministrationApprovalChainProblem,
  type AdministrationApprovalUnitProblem,
  type ApprovalDecision,
  type ApprovalTrailDto,
  type AuditChange,
} from '@ecms/contracts';
import { type Types } from 'mongoose';
import {
  approvalService,
  pinOf,
  registerApprovalRequestType,
  type ApprovalChainPin,
  type ApprovalSubject,
  type ChainStatus,
  type DecidedEntry,
  type Unit,
} from '../../../platform/approvals';
import { approvalSubjectOf, eligibleAmong } from '../../../platform/approval-subjects';
import { departmentRepository } from '../../../platform/organization';
import { AppError, BusinessRuleError } from '../../../shared/errors';
import { type AuthContext } from '../../../shared/types';

/** The purchase request's type on the engine (design §6.4): one key, a desk per level. */
export const PURCHASE_REQUEST_APPROVAL_TYPE = 'administration.purchaseRequest';

// At module load, beside the permissions (`request-type.registry.ts`; leave's precedent): every
// rung of a purchase-request chain names `.approve`, and what differs from rung to rung is the
// level it is held at — at most four desks (OD-71 A).
registerApprovalRequestType(
  {
    key: PURCHASE_REQUEST_APPROVAL_TYPE,
    moduleId: 'administration',
    name: { ar: 'طلبات الشراء', en: 'Purchase requests' },
    permissionKeys: ['administrationPurchaseRequest.approve'],
  },
  { audit: 'host' },
);

/** The approval numbers a band of the procurement policy may have (P4 plan §6.4). */
const APPROVAL_BANDS = Array.from({ length: ADMINISTRATION_POLICY_MAX_BANDS }, (_, i) => i + 1);

/** The purchase order's type for the policy's band of that approval number (design §6.4; OD-18 A). */
export const purchaseOrderApprovalType = (band: number): string =>
  `administration.purchaseOrder.band${band}`;

/** The approval number a purchase order's type is for, or null for any other type. */
export const purchaseOrderBandOf = (requestType: string): number | null =>
  APPROVAL_BANDS.find((band) => purchaseOrderApprovalType(band) === requestType) ?? null;

// One type per band, so that each band's chain is a row of its own on the platform's screen; all ten
// up front, since a band is added on the policy's page and a type is registered in code. They share
// one key: which band a role may approve is its chain's to say, by the level of its rungs (OD-71 A).
for (const band of APPROVAL_BANDS) {
  registerApprovalRequestType(
    {
      key: purchaseOrderApprovalType(band),
      moduleId: 'administration',
      name: { ar: `أوامر الشراء، مسار ${band}`, en: `Purchase orders, chain ${band}` },
      permissionKeys: ['administrationPurchaseOrder.approve'],
    },
    { audit: 'host' },
  );
}

/** The stock adjustment's type (P5 plan §7.3): one key, held at the level each rung names. */
export const STOCK_ADJUSTMENT_APPROVAL_TYPE = 'administration.stockAdjustment';

// The host's audit is what lets the last approval post: a decision that a short line undoes leaves no
// row behind it (ADR-050).
registerApprovalRequestType(
  {
    key: STOCK_ADJUSTMENT_APPROVAL_TYPE,
    moduleId: 'administration',
    name: { ar: 'التسويات المخزنية', en: 'Stock adjustments' },
    permissionKeys: ['administrationStockAdjustment.approve'],
  },
  { audit: 'host' },
);

/** The material request's type (P6 plan §7.2; OD-39 A): one key, held at the level each rung names. */
export const MATERIAL_REQUEST_APPROVAL_TYPE = 'administration.materialRequest';

registerApprovalRequestType(
  {
    key: MATERIAL_REQUEST_APPROVAL_TYPE,
    moduleId: 'administration',
    name: { ar: 'طلبات الصرف', en: 'Material requests' },
    permissionKeys: ['administrationMaterialRequest.approve'],
  },
  { audit: 'host' },
);

// ── The Unit ────────────────────────────────────────────────────────────────

/** Where a document is filed: its branch, and the department copy it was raised in. */
export interface FiledOn {
  branchId: Types.ObjectId;
  departmentId: Types.ObjectId | null;
}

/**
 * 422 `ADMINISTRATION_TRANSITION_BLOCKED`, `departmentId` · `copyMoved`: the document's copy no
 * longer lies in its branch — or is no longer on file at all — so no Unit of that branch can be
 * read from it. Only an operator's data fix or the org-catalog merge rewrites a copy's branch or a
 * document's `departmentId` (design §7.7); refusing keeps such a document from being decided on
 * another branch's chain.
 */
const copyMoved = (): AppError => {
  const message = 'the department this document was raised in no longer lies in its branch';
  return new AppError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 422, message, {
    details: [
      {
        field: 'departmentId',
        code: 'copyMoved' satisfies AdministrationApprovalUnitProblem,
        message,
      },
    ],
  });
};

/** The Unit a document is decided at (ADR-041 Context), as the engine reads it. */
export type ApprovalUnit = Unit;

/**
 * The approval Unit of a filed document (design §7.6): its own branch and copy, and the company
 * department the copy is linked to now, or null while it is uncataloged — so only the chains and
 * grants that name no company department, or name the copy itself, apply to it. Null when the
 * copy no longer lies in the document's branch, or is no longer on file: a read that must still
 * answer, the record's, shows no chain then.
 */
export const approvalUnitIfFiled = async (filed: FiledOn): Promise<Unit | null> => {
  const copy = await departmentRepository.findById(String(filed.departmentId));
  if (copy === null || String(copy.branchId) !== String(filed.branchId)) return null;
  return {
    branchId: String(filed.branchId),
    departmentId: String(filed.departmentId),
    // A copy written before the catalog existed may lack the field altogether (a lean read applies
    // no default): unlinked all the same.
    departmentCatalogId: copy.catalogId == null ? null : String(copy.catalogId),
  };
};

/** The approval Unit an act on a filed document needs, or 422 `copyMoved` when it has none. */
export const approvalUnitOf = async (filed: FiledOn): Promise<Unit> => {
  const unit = await approvalUnitIfFiled(filed);
  if (unit === null) throw copyMoved();
  return unit;
};

// ── The subject ─────────────────────────────────────────────────────────────

export {
  approvalSubjectOf,
  decidedEntriesOf,
  eligibleAmong,
  firstUnsettledRung,
  settledTrail,
  type ApprovalHost,
  type StoredApprovalEntry,
} from '../../../platform/approval-subjects';

// ── OD-19 A: nobody to decide it, refused at submission ─────────────────────

/**
 * 422 `ADMINISTRATION_APPROVAL_CHAIN_MISSING`, `approval` · the reason (OD-19 A). A purchase order's
 * names its band by its approval number: a buyer reads no policy, and says to whoever sets the chains
 * which one is missing (P4 plan §4.4).
 */
const chainMissing = (requestType: string, code: AdministrationApprovalChainProblem): AppError => {
  const message = 'nobody can decide this document on its approval chain';
  const band = purchaseOrderBandOf(requestType);
  return new AppError(ErrorCodes.ADMINISTRATION_APPROVAL_CHAIN_MISSING, 422, message, {
    details: [{ field: 'approval', code, message: band === null ? message : String(band) }],
  });
};

/**
 * Why a chain's answer before anybody decides refuses a submission (ADR-041 decisions 2 and 3), or
 * null: no chain applies, or nobody holds any of its rungs. The engine reads neither as approved,
 * and the module's policy for both is to refuse (OD-19 A).
 */
export const chainStatusRefusal = (requestType: string, status: ChainStatus): AppError | null =>
  status === 'noChain' || status === 'unstaffed' ? chainMissing(requestType, status) : null;

/**
 * What a submission pins and tells (P2 plan §8.2 steps 3–5): the chain that applies to the Unit
 * now, refused when there is none or nobody holds a rung of it; its pin, the chain's row and its
 * rungs as `pinOf` gives them; and the live rung's eligible approvers, refused when none is left
 * once those the pairs bar are taken off it — a live rung held only by the requester, the creator or
 * the submitter, or of an order by its awarder too, counts as unstaffed (design §6.4 item 5), even
 * when a staffed rung above it could decide early.
 *
 * Only the live rung can be checked: the engine names no other rung's holders, so a later rung held
 * only by the barred passes here and is met after the decision before it (design §5.2).
 */
export const chainForSubmission = async (
  requestType: string,
  unit: Unit,
  barred: readonly string[],
): Promise<{ pin: ApprovalChainPin; approvers: string[] }> => {
  const chain = await approvalService.chainFor(requestType, unit);
  const refusal = chainStatusRefusal(requestType, chain.status);
  if (refusal !== null) throw refusal;
  // After the status check `pinOf` always pins: a chain that is pending has a row and rungs.
  const pin = pinOf(chain);
  if (pin === null) throw chainMissing(requestType, 'noChain');
  // A new round: no entries yet, and the pin this submission is about to store.
  const holders = await approvalService.currentApprovers({
    ...approvalSubjectOf(requestType, unit, { approvalSteps: [] }),
    pin,
  });
  const approvers = eligibleAmong(holders, [], barred);
  if (approvers.length === 0) throw chainMissing(requestType, 'noEligibleApprover');
  return { pin, approvers };
};

// ── The engine's refusals, in the module's words (design §5.15) ─────────────

/**
 * 422 `ADMINISTRATION_APPROVAL_NOT_PENDING`, `status` · the document's status: it awaits no
 * decision — its status has left the pending set, or the engine finds its chain decided or empty.
 * A retry with a fresh version cannot help, so it ranks above a stale version.
 */
export const approvalNotPending = (status: string): AppError => {
  const message = `a document in ${status} is not awaiting a decision`;
  return new AppError(ErrorCodes.ADMINISTRATION_APPROVAL_NOT_PENDING, 422, message, {
    details: [{ field: 'status', code: status, message }],
  });
};

/**
 * 422 `ADMINISTRATION_APPROVAL_NOT_YOUR_STEP`: the caller stands on no rung the document waits on,
 * and no override of theirs reaches the rung to decide.
 */
export const approvalNotYourStep = (): AppError =>
  new AppError(
    ErrorCodes.ADMINISTRATION_APPROVAL_NOT_YOUR_STEP,
    422,
    'the caller stands on no rung this document waits on, and no override of theirs reaches it',
  );

/**
 * An error the engine threw at a decision, as the module answers it: `approvals.alreadyDecided`
 * and `approvals.nothingToDecide` are 422 `ADMINISTRATION_APPROVAL_NOT_PENDING` with the
 * document's status, and `approvals.notYourStep` is 422 `ADMINISTRATION_APPROVAL_NOT_YOUR_STEP`
 * (ADR-041 decision 3). The engine throws each as a `BusinessRuleError` whose message is its key,
 * and has no codes of its own, so the key is what is read. Anything else passes through unchanged.
 */
export const remapEngineRefusal = (error: unknown, status: string): unknown => {
  if (!(error instanceof BusinessRuleError)) return error;
  switch (error.message) {
    case 'approvals.alreadyDecided':
    case 'approvals.nothingToDecide':
      return approvalNotPending(status);
    case 'approvals.notYourStep':
      return approvalNotYourStep();
    default:
      return error;
  }
};

// ── A decision, and the chain as a reader sees it (P2 plan §8.3, §8.6) ──────

/** What the engine answers a decision with: the entries to append, the chain's word, the audit. */
export interface ChainDecision {
  entries: DecidedEntry[];
  status: ChainStatus;
  stepIndex: number;
  auditChanges: AuditChange[];
}

/**
 * One decision on the rung the engine gives the actor (ADR-041 decisions 2, 3 and 6): their own
 * rung, one of theirs above it — which covers the rungs between — or, with an override within
 * reach, the rung to decide. Asked ONCE and outside any transaction (design §5.16 spec 12); the
 * engine writes nothing for a `{ audit: 'host' }` type, so a write the document then refuses
 * leaves no row behind (ADR-041 decision 7). Its refusals come back in the module's words, read
 * against the status the document was loaded in.
 */
export const decideOnChain = async (
  subject: ApprovalSubject,
  actor: AuthContext,
  input: { decision: ApprovalDecision; comment: string | null },
  status: string,
): Promise<ChainDecision> => {
  try {
    return await approvalService.decide(subject, actor, input);
  } catch (error) {
    throw remapEngineRefusal(error, status);
  }
};

/** The current round as this reader sees it: each rung's fate, the rung to decide, their place. */
export const trailOnChain = (
  subject: ApprovalSubject,
  viewer: AuthContext,
): Promise<ApprovalTrailDto> => approvalService.trailFor(subject, viewer);

/**
 * The live rung's eligible approvers now (P2 plan, Terms; §8.3 step 7): its holders as the engine
 * reads them on the pinned chain, less the barred and the round's deciders. Empty on an `unstaffed`
 * chain, which has no live rung, and on a live rung held only by those the pairs bar — either way,
 * nobody the document can wait on.
 */
export const eligibleApproversOf = async (
  subject: ApprovalSubject,
  barred: readonly string[],
): Promise<string[]> =>
  eligibleAmong(await approvalService.currentApprovers(subject), subject.decisions, barred);
