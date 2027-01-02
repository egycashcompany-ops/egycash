// A material request's acts (P6 plan §4, §7.2): its draft, made, edited and submitted by its requester
// alone; its decisions and its return for amendment; its cancel, its requester's own withdrawal, and the
// cancel of what is left of it. Who may reach it is judged as on a purchase request, whose road it walks: the
// key's scope finds it, the key must cover its department, and a draft is its requester's own. What is left of
// it may be ended by its store too, under a key that reaches no department. What the store gives out of it is
// the stock issue's, which reads it and registers what stands on it (`material-request-issues.ts`).
//
// THE SUBMISSION IS ONE TRANSACTION. Its chain is read and its approvers found before it begins (OD-19 A);
// the number is its first write, and one conditional write on the draft's version moves the request, so a
// submission that loses its race gives its number back.
//
// A CANCEL PAST DRAFT IS ONE TOO, and so is the cancel of what is left. Its one write goes first, and then,
// where the request has ended, the stock issues are asked whether one of theirs is in draft; one that is takes
// the write back.
//
// A DECISION AND A RETURN ARE ONE CONDITIONAL WRITE EACH. The engine is asked once, outside any transaction,
// and writes nothing for this type (ADR-041 decision 7); the write holds the version the act was judged at
// and the round as it was read, so whichever act lands second misses, and is answered from the request as it
// then stands.
import {
  MR_APPROVAL_PENDING,
  MR_CANCELLABLE,
  MR_CONTENT_EDITABLE,
  MR_ISSUABLE,
  MR_SAYS_ISSUE,
  formatAdministrationNumber,
  type AdministrationAvailableActionDto,
  type AdministrationLineUnitDto,
  type AdministrationMaterialRequestLineEdit,
  type ApprovalTrailDto,
  type CancelAdministrationMaterialRequest,
  type CancelAdministrationRequestRemainder,
  type CreateAdministrationMaterialRequest,
  type DecideAdministrationMaterialRequest,
  type ListAdministrationMaterialRequestsAwaitingDecisionQuery,
  type ListAdministrationMaterialRequestsQuery,
  type Paginated,
  type ReturnAdministrationMaterialRequest,
  type SubmitAdministrationMaterialRequest,
  type UpdateAdministrationMaterialRequest,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { unitOfWork } from '../../../../platform/kernel/unit-of-work';
import {
  AppError,
  ForbiddenError,
  NotFoundError,
  StaleDocumentError,
} from '../../../../shared/errors';
import {
  hasPermission,
  keyCoversUnit,
  scopeSelector,
  selectorBranches,
  type AuthContext,
  type ScopeSelector,
} from '../../../../shared/types';
import {
  itemActiveFor,
  itemCopyOf,
  itemSnapsOf,
  unitChangedRefusal,
  unitsNowOf,
} from '../../catalog/items/index';
import { requesterNow, requesterOn } from '../../people/index';
import { deciderNameOf, storedEntriesOf } from '../../shared/approval-trail';
import {
  MATERIAL_REQUEST_APPROVAL_TYPE,
  approvalNotPending,
  approvalNotYourStep,
  approvalUnitOf,
  chainForSubmission,
  decideOnChain,
  trailOnChain,
} from '../../shared/approvals';
import { grantsOver } from '../../shared/branch-scope';
import { branchSnap } from '../../shared/branch-snap';
import { addDaysYmd, cairoDayStart } from '../../shared/cairo-day';
import { nextNumber } from '../../shared/counter.model';
import { loadOnChain, tellNextRung, type ChainDoor } from '../../shared/decision-steps';
import { documentNumberAt, seriesCounterOf } from '../../shared/document-number';
import { statusesWhere } from '../../shared/lifecycle';
import { cutsRefusal, foldCuts, linesAfterCuts, type Cut } from '../../shared/line-cuts';
import { type LineMove } from '../../shared/line-moves';
import { assertCurrentVersion, escapeRegExp } from '../../shared/master-data';
import {
  inactiveItemsRefusal,
  isRequester,
  refuseIf,
  rejectionReasonRefusal,
} from '../../shared/refusals';
import { pairA1Of, separationOfDutiesRefusal } from '../../shared/separation-of-duties';
import { runAdministrationHook } from '../../shared/test-hooks';
import { cancelAuthorityOf } from '../../shared/withdrawal';
import {
  materialRequestApprovers,
  materialRequestSubject,
  materialRequestTrail,
  requestTypeOf,
} from './material-request-approval';
import {
  auditMaterialRequestCancelled,
  auditMaterialRequestCreated,
  auditMaterialRequestDecided,
  auditMaterialRequestEdited,
  auditMaterialRequestRemainderCancelled,
  auditMaterialRequestReturned,
  auditMaterialRequestSubmitted,
} from './material-request-audit';
import {
  announceMaterialRequestApproved,
  announceMaterialRequestCancelled,
  announceMaterialRequestClosed,
  announceMaterialRequestRejected,
  announceMaterialRequestSubmitted,
} from './material-request-events';
import { draftIssuesOf } from './material-request-issues';
import { MATERIAL_REQUEST_REMAINDER_KEYS } from './material-request-lifecycle';
import {
  notifyApproved,
  notifyAwaitingDecision,
  notifyCancelled,
  notifyReadyToIssue,
  notifyRejected,
  notifyReturned,
  notifyStuck,
  notifyUnissuedCancelled,
} from './material-request-notices';
import { issueStatusOf } from './material-request-progress';
import {
  cancelAuthorityRefusal,
  cancelRuleRefusal,
  draftIssuesRefusal,
  draftLinesRefusal,
  invalidTransition,
  issuedRefusal,
  materialRequestActions,
  remainderDoorOf,
  remainderOf,
  remainderRefusal,
  submitProblem,
  type RequestReach,
} from './material-request-rules';
import { filingPlaceOf, storeToAsk } from './material-request-warehouses';
import {
  type AdministrationMaterialRequestDoc,
  type AdministrationMaterialRequestLineSub,
} from './material-request.model';
import {
  administrationMaterialRequestRepository as repository,
  type CancelSet,
  type DecisionSet,
  type RemainderSet,
} from './material-request.repository';

const VIEW = 'administrationMaterialRequest.view';
const CREATE = 'administrationMaterialRequest.create';
const EDIT = 'administrationMaterialRequest.edit';
const APPROVE = 'administrationMaterialRequest.approve';
const CANCEL = 'administrationMaterialRequest.cancel';

/** An id as the database spells it: the contract takes A-F too, and ids compare as strings. */
const canonicalId = (id: string): string => String(new Types.ObjectId(id));

/** What an act takes of its lines, as the write moves them. */
const movesOf = (cuts: readonly Cut[]): LineMove[] =>
  cuts.map(({ lineId, qty }) => ({ lineId: new Types.ObjectId(lineId), qty }));

/** How a decision and a return reach it. */
const ON_CHAIN: ChainDoor<
  AdministrationMaterialRequestDoc['status'],
  AdministrationMaterialRequestDoc
> = {
  name: 'material request',
  approve: APPROVE,
  pending: MR_APPROVAL_PENDING,
  find: (id, scope) => repository.findById(id, scope),
};

/** The requests' yearly counters, each raised outside the transaction that takes a number. */
const ensureSeriesCounter = seriesCounterOf(repository);

/** This Cairo year's request counter, at every boot; each submission makes sure of its own year's. */
export const ensureMaterialRequestNumberCounter = async (at = new Date()): Promise<void> => {
  await ensureSeriesCounter(documentNumberAt('materialRequest', at).series);
};

/** What a draft's record says of its items beside the request itself; null once it left draft. */
export interface MaterialRequestRecord {
  /** The unit each item is counted in now. */
  units: ReadonlyMap<string, AdministrationLineUnitDto> | null;
  /** The items that have retired since their lines were written. */
  retired: ReadonlySet<string> | null;
}

/** What `actionsFor` is told beside the request and its reader, each as the read of its name answered it. */
export interface MaterialRequestActionReads {
  trail: ApprovalTrailDto | null;
  viewReads: boolean;
  draftIssue: boolean;
}

class AdministrationMaterialRequestService {
  /** The register, newest first, within the reader's `.view` reach. */
  async list(
    query: ListAdministrationMaterialRequestsQuery,
    ctx: AuthContext,
  ): Promise<Paginated<AdministrationMaterialRequestDoc>> {
    const filter: Record<string, unknown> = {};
    if (query.status !== undefined) filter.status = { $in: query.status };
    if (query.issueStatus !== undefined) {
      // Only of those that say one: a draft is kept as not issued too, and is not what was asked for.
      filter.issueStatus = { $in: query.issueStatus };
      filter.status = {
        $in: statusesWhere(MR_SAYS_ISSUE).filter((one) => query.status?.includes(one) ?? true),
      };
    }
    if (query.warehouseId !== undefined) filter.warehouseId = new Types.ObjectId(query.warehouseId);
    if (query.departmentIds !== undefined) {
      filter.departmentId = { $in: query.departmentIds.map((id) => new Types.ObjectId(id)) };
    }
    if (query.mine === true) filter.requesterUserId = new Types.ObjectId(ctx.userId);
    if (query.from !== undefined || query.to !== undefined) {
      filter.createdAt = {
        ...(query.from === undefined ? {} : { $gte: cairoDayStart(query.from) }),
        ...(query.to === undefined ? {} : { $lt: cairoDayStart(addDaysYmd(query.to, 1)) }),
      };
    }
    // The start of a number as typed, without regard to case: a draft never submitted has none.
    if (query.search !== undefined && query.search !== '') {
      filter.number = new RegExp(`^${escapeRegExp(query.search)}`, 'i');
    }
    return repository.list({
      filter,
      page: query.page,
      pageSize: query.pageSize,
      sortBy: 'createdAt',
      sortDir: 'desc',
      sortableFields: ['createdAt'],
      scope: scopeSelector(ctx, VIEW),
    });
  }

  async get(id: string, ctx: AuthContext): Promise<AdministrationMaterialRequestDoc> {
    const doc = await this.readable(id, ctx);
    if (doc === null) throw new NotFoundError('material request not found');
    return doc;
  }

  /**
   * The request as `get` finds it for this reader, under `.view` and then `.approve`, each with its own
   * scope, or null where it would 404. A write's answer asks it too: a role may hold `.create`, or the
   * override that decides, without a key that reads, and the answer to a write must not be the read that
   * gate refuses.
   */
  async readable(id: string, ctx: AuthContext): Promise<AdministrationMaterialRequestDoc | null> {
    for (const key of [VIEW, APPROVE]) {
      if (!hasPermission(ctx, key)) continue;
      const doc = await repository.findById(id, scopeSelector(ctx, key));
      if (doc !== null) return doc;
    }
    return null;
  }

  /** The current round as this reader sees it, or null while it has none (`materialRequestTrail`). */
  async trailFor(
    doc: AdministrationMaterialRequestDoc,
    ctx: AuthContext,
  ): Promise<ApprovalTrailDto | null> {
    return materialRequestTrail(doc, ctx);
  }

  /** What awaits a decision within the reader's `.approve` reach, the oldest submission first. */
  async awaitingDecision(
    { page, pageSize }: ListAdministrationMaterialRequestsAwaitingDecisionQuery,
    ctx: AuthContext,
  ): Promise<Paginated<AdministrationMaterialRequestDoc>> {
    return repository.list({
      filter: { status: { $in: statusesWhere(MR_APPROVAL_PENDING) } },
      page,
      pageSize,
      sortBy: 'submittedAt',
      sortDir: 'asc',
      sortableFields: ['submittedAt'],
      scope: scopeSelector(ctx, APPROVE),
    });
  }

  /** Whom the request waits on now, or null once it waits on nobody (`material-request-desk.ts`). */
  async awaitedApprovers(id: string): Promise<string[] | null> {
    const doc = await repository.findById(id);
    if (doc === null || !MR_APPROVAL_PENDING[doc.status]) return null;
    return (await materialRequestApprovers(doc)) ?? [];
  }

  /**
   * Whether `.view`'s own scope finds the request: the cancel's route gate and its first read. Read, not
   * reckoned, for the record opens through `.approve` too; and asked only where a cancel or a withdrawal
   * could be offered.
   */
  async viewReads(doc: AdministrationMaterialRequestDoc, ctx: AuthContext): Promise<boolean> {
    if (!MR_CANCELLABLE[doc.status] || !hasPermission(ctx, VIEW)) return false;
    return (await repository.findById(String(doc._id), scopeSelector(ctx, VIEW))) !== null;
  }

  /**
   * What a draft's record says beside it: the unit each item is counted in now, which may have changed since
   * its line was written, and which of them have retired. A submission refuses both.
   */
  async recordOf(doc: AdministrationMaterialRequestDoc): Promise<MaterialRequestRecord> {
    if (!MR_CONTENT_EDITABLE[doc.status]) return { units: null, retired: null };
    const items = await itemSnapsOf(doc.lines.map(({ itemId }) => String(itemId)));
    const retired = [...items].filter(([, { item }]) => !itemActiveFor(item, 'newReference'));
    return { units: unitsNowOf(items), retired: new Set(retired.map(([id]) => id)) };
  }

  /**
   * Whether a stock issue of the request is in draft, which holds its cancel back (P6 plan §7.5). Asked of a
   * request that is to be issued alone: one that waits on its chain has none, and one that ended, whose cancel a
   * draft may have met, is not cancelled again.
   */
  async draftIssue(doc: AdministrationMaterialRequestDoc): Promise<boolean> {
    return MR_ISSUABLE[doc.status] && (await draftIssuesOf(String(doc._id))).length > 0;
  }

  /** What this reader may do with the request now (P6 plan §4.4). */
  actionsFor(
    doc: AdministrationMaterialRequestDoc,
    ctx: AuthContext,
    { trail, viewReads, draftIssue }: MaterialRequestActionReads,
  ): AdministrationAvailableActionDto[] {
    return materialRequestActions({
      status: doc.status,
      lines: doc.lines,
      requesterUserId: doc.requesterUserId,
      createdBy: doc.createdBy,
      submittedBy: doc.submittedBy,
      approvalSteps: doc.approvalSteps,
      userId: ctx.userId,
      holds: (key) => hasPermission(ctx, key),
      ...this.reachOver(doc, ctx),
      viewReads,
      draftIssue,
      trail,
    });
  }

  /** A draft of its caller, on a store of the branch they work in. */
  async create(
    input: CreateAdministrationMaterialRequest,
    ctx: AuthContext,
  ): Promise<AdministrationMaterialRequestDoc> {
    const { employee, copyId, branchId } = await filingPlaceOf(ctx);
    const store = await storeToAsk(input.warehouseId, branchId);
    const lines = await this.linesFrom(input.lines, []);
    const [requester, branch] = await Promise.all([
      requesterOn(employee, copyId),
      branchSnap(branchId),
    ]);

    await repository.ensureCollection();
    const doc = await repository.create(
      {
        number: null,
        status: 'draft',
        issueStatus: 'notIssued',
        branchId: new Types.ObjectId(branchId),
        departmentId: new Types.ObjectId(copyId),
        branch,
        requesterUserId: new Types.ObjectId(ctx.userId),
        requesterEmployeeId: new Types.ObjectId(employee.employeeId),
        ...requester,
        warehouseId: store.warehouseId,
        warehouse: { code: store.snap.code, name: store.snap.name },
        notes: input.notes ?? null,
        lines,
      },
      { by: ctx.userId },
    );
    await auditMaterialRequestCreated(doc);
    return doc;
  }

  /**
   * A draft's edit: the requester's own, at its version. The lines it sends are judged whole, as they are
   * named now; lines it leaves out are kept as they are, their items' names alone refreshed. So is the
   * store it asks when the edit names none: one that has retired since is refused either way.
   */
  async update(
    id: string,
    input: UpdateAdministrationMaterialRequest,
    ctx: AuthContext,
  ): Promise<AdministrationMaterialRequestDoc> {
    const { before, scope } = await this.ownDraft(EDIT, id, input, ctx);
    const branchId = String(before.branchId);
    const store = await storeToAsk(input.warehouseId ?? String(before.warehouseId), branchId);
    const lines =
      input.lines === undefined
        ? await this.linesNow(before.lines)
        : await this.linesFrom(input.lines, before.lines);
    const [requester, branch] = await Promise.all([requesterNow(before), branchSnap(branchId)]);

    // Never the branch, the department or the requester: a request stays filed where it was made.
    const set: Partial<AdministrationMaterialRequestDoc> = {
      warehouseId: store.warehouseId,
      warehouse: { code: store.snap.code, name: store.snap.name },
      lines,
      branch,
      ...requester,
    };
    if (input.notes !== undefined) set.notes = input.notes;

    await repository.ensureCollection();
    const updated = await repository.updateById(id, set, {
      by: ctx.userId,
      version: input.version,
      scope,
    });
    await auditMaterialRequestEdited(before, updated);
    return updated;
  }

  /**
   * A draft sent to its chain (row 2): asked again whether it may stand as it is stored, its store, then
   * its items, then the units they are counted in, and then whether anybody can decide it. It takes its
   * number at the first submission alone, and is stored with its chain as it was read here: one edited in
   * between applies to the next submission.
   */
  async submit(
    id: string,
    input: SubmitAdministrationMaterialRequest,
    ctx: AuthContext,
  ): Promise<AdministrationMaterialRequestDoc> {
    const { before, scope } = await this.ownDraft(CREATE, id, input, ctx);
    const branchId = String(before.branchId);
    const store = await storeToAsk(String(before.warehouseId), branchId);
    const lines = await this.linesToSubmit(before.lines);
    // Whoever submits it is its requester, so nobody the pairs bar is counted among its approvers.
    const { pin, approvers } = await chainForSubmission(
      MATERIAL_REQUEST_APPROVAL_TYPE,
      await approvalUnitOf(before),
      pairA1Of({ ...before, submittedBy: ctx.userId }),
    );
    const [requester, branch] = await Promise.all([requesterNow(before), branchSnap(branchId)]);

    // One instant for the stamp, the business date and the number's year (OD-57 A).
    const submittedAt = new Date();
    const numbering =
      before.number === null ? documentNumberAt('materialRequest', submittedAt) : null;
    await repository.ensureCollection();
    if (numbering !== null) await ensureSeriesCounter(numbering.series);
    await runAdministrationHook('materialRequest.submit.beforeWrite');
    const after = await unitOfWork(async (session) => {
      const taken: Partial<AdministrationMaterialRequestDoc> = {};
      if (numbering !== null) {
        const { kind, year, key } = numbering.series;
        taken.number = formatAdministrationNumber(kind, year, await nextNumber(key, session));
        taken.businessDate = numbering.businessDate;
      }
      return repository.updateById(
        id,
        {
          status: 'pendingApproval',
          ...taken,
          approvalRequestType: MATERIAL_REQUEST_APPROVAL_TYPE,
          approvalWorkflowId: new Types.ObjectId(pin.workflowId),
          approvalChainShape: [...pin.steps],
          approvalSteps: [],
          submittedAt,
          submittedBy: new Types.ObjectId(ctx.userId),
          warehouse: { code: store.snap.code, name: store.snap.name },
          lines,
          branch,
          ...requester,
        },
        { by: ctx.userId, version: input.version, scope, session },
      );
    });

    await auditMaterialRequestSubmitted(before, after);
    await notifyAwaitingDecision(after, approvers);
    await announceMaterialRequestSubmitted(after);
    return after;
  }

  /**
   * One decision on the rung the engine gives the caller (rows 3 and 4), with the cuts an approval may make:
   * they only lower a line, and never the whole of every line. A rung that leaves another to come keeps the
   * status.
   */
  async decide(
    id: string,
    input: DecideAdministrationMaterialRequest,
    ctx: AuthContext,
  ): Promise<AdministrationMaterialRequestDoc> {
    const { before, scope } = await loadOnChain(ON_CHAIN, id, input, ctx);
    refuseIf(separationOfDutiesRefusal(before, ctx.userId, 'decide'));
    const { decision: word, comment, cuts = [] } = input;
    refuseIf(rejectionReasonRefusal(input));
    refuseIf(cutsRefusal(before.lines, cuts));
    const subject = await materialRequestSubject(before);
    const decision = await decideOnChain(subject, ctx, { decision: word, comment }, before.status);

    const at = decision.entries.at(-1)?.decidedAt ?? new Date();
    const by = new Types.ObjectId(ctx.userId);
    const set: DecisionSet =
      decision.status === 'approved'
        ? { status: 'approved', approvedAt: at, approvedByUserId: by }
        : decision.status === 'rejected'
          ? { status: 'rejected', rejectedAt: at, rejectedByUserId: by }
          : {};

    await repository.ensureCollection();
    await runAdministrationHook('materialRequest.decide.beforeWrite');
    const after = await repository.appendDecision(
      id,
      { version: input.version, entries: before.approvalSteps.length },
      {
        set,
        entries: storedEntriesOf(before, decision, deciderNameOf(ctx)),
        cuts: movesOf(cuts),
      },
      ctx.userId,
      scope,
    );
    if (after === null) throw await this.chainMiss(id, scope);

    await auditMaterialRequestDecided(before, after, {
      auditChanges: decision.auditChanges,
      requestType: requestTypeOf(before),
      comment,
      cuts,
    });
    await this.tellAfterDecision(after);
    return after;
  }

  /**
   * A return for amendment (row 5): a draft again, under its number, for whoever stands on its chain or may
   * step into it. Its round is archived and its pin goes with it; what the approvers cut is folded into the
   * quantities, and a line cut to nothing is gone (PRQ-1). It is no event.
   */
  async returnForAmendment(
    id: string,
    { version, reason }: ReturnAdministrationMaterialRequest,
    ctx: AuthContext,
  ): Promise<AdministrationMaterialRequestDoc> {
    const { before, scope } = await loadOnChain(ON_CHAIN, id, { version }, ctx);
    refuseIf(separationOfDutiesRefusal(before, ctx.userId, 'return'));
    const trail = await trailOnChain(await materialRequestSubject(before), ctx);
    if (!trail.viewerMayDecide && !trail.viewerMayOverride) throw approvalNotYourStep();
    const { lines, folded } = foldCuts(before.lines);
    const at = new Date();
    const round = before.approvalRounds.length + 1;

    await repository.ensureCollection();
    await runAdministrationHook('materialRequest.return.beforeWrite');
    const after = await repository.archiveRound(
      id,
      { version, entries: before.approvalSteps.length },
      {
        set: {
          status: 'draft',
          lines,
          approvalWorkflowId: null,
          approvalChainShape: [],
          returnedAt: at,
          returnedByUserId: new Types.ObjectId(ctx.userId),
          returnReason: reason,
        },
        round: { round, endedBy: 'returned', at, steps: before.approvalSteps },
      },
      ctx.userId,
      scope,
    );
    if (after === null) throw await this.chainMiss(id, scope);

    await auditMaterialRequestReturned(before, after, { reason, round, folded });
    await notifyReturned(after);
    return after;
  }

  /**
   * A cancel, or the requester's own withdrawal (rows 6 to 8): the request is found under `.view`, and then
   * the caller either holds `.cancel` over its department or is its requester, who withdraws it before the
   * round's first decision. Something issued refuses it, and so does a stock issue of it that is in draft,
   * which its store lets go first. A draft's tells nobody and is no event; of any other, whoever it waited on
   * is told, and its requester when somebody else ended it.
   */
  async cancel(
    id: string,
    input: CancelAdministrationMaterialRequest,
    ctx: AuthContext,
  ): Promise<AdministrationMaterialRequestDoc> {
    const scope = scopeSelector(ctx, VIEW);
    const before = await repository.findById(id, scope);
    if (before === null) throw new NotFoundError('material request not found');
    const authority = cancelAuthorityOf({
      coversCancel: keyCoversUnit(
        ctx,
        CANCEL,
        String(before.branchId),
        String(before.departmentId),
      ),
      requester: isRequester(before, ctx.userId),
    });
    const refusal = cancelAuthorityRefusal(before.status, authority);
    // `cancelAuthorityRefusal` answers a null authority; the second half only tells the type system.
    if (refusal !== null || authority === null) {
      throw refusal ?? new ForbiddenError('material request not cancellable by this caller');
    }
    assertCurrentVersion(before, input.version);
    refuseIf(
      cancelRuleRefusal({
        status: before.status,
        authority,
        number: before.number,
        approvalSteps: before.approvalSteps,
        reason: input.reason,
      }),
    );
    refuseIf(issuedRefusal(before.lines));

    const set: CancelSet = {
      status: 'cancelled',
      cancelledAt: new Date(),
      cancelledByUserId: new Types.ObjectId(ctx.userId),
      cancelReason: input.reason ?? null,
    };
    await repository.ensureCollection();
    await runAdministrationHook('materialRequest.cancel.beforeWrite');
    const wasDraft = MR_CONTENT_EDITABLE[before.status];
    const after = wasDraft
      ? await this.cancelDraft(id, set, input.version, ctx, scope)
      : await this.cancelSubmitted(before, set, ctx, scope);

    await auditMaterialRequestCancelled(before, after);
    if (wasDraft) return after;
    if (MR_APPROVAL_PENDING[before.status]) {
      await notifyCancelled(after, await this.waitedOn(after));
    }
    await notifyUnissuedCancelled(after, ctx.userId);
    await announceMaterialRequestCancelled(after);
    return after;
  }

  /**
   * The cancel of what is left of an approved request once something of it was issued (P6 plan §7.5): the
   * chosen lines' quantity, or every line's, that is still to issue. The request is read by its id, and the
   * first of the act's two keys that reaches it says whose act it is; 404 when neither does. Then its status
   * (422), its version (409) and the act's rules (422). Nothing left closes it, which a stock issue of it in
   * draft refuses, as it does a cancel. After it, the `cancel` row, its requester told when somebody else
   * ended it, and the close's event.
   */
  async cancelRemainder(
    id: string,
    input: CancelAdministrationRequestRemainder,
    ctx: AuthContext,
  ): Promise<AdministrationMaterialRequestDoc> {
    const before = await repository.findById(id);
    const door = before === null ? null : remainderDoorOf(this.reachOver(before, ctx));
    if (before === null || door === null) throw new NotFoundError('material request not found');
    if (!MR_ISSUABLE[before.status]) throw invalidTransition(before.status);
    assertCurrentVersion(before, input.version);
    refuseIf(remainderRefusal(before.lines, input.lines));

    const cuts = remainderOf(before.lines, input.lines);
    const issueStatus = issueStatusOf(linesAfterCuts(before.lines, cuts));
    const closes = issueStatus === 'fullyIssued';
    const at = new Date();
    const set: RemainderSet = {
      issueStatus,
      remainderCancelledAt: at,
      remainderCancelledByUserId: new Types.ObjectId(ctx.userId),
      remainderCancelReason: input.reason,
      remainderCancelledAs: door,
      ...(closes && { status: 'closed' as const, closedAt: at }),
    };
    await repository.ensureCollection();
    await runAdministrationHook('materialRequest.cancelRemainder.beforeWrite');
    const after = await unitOfWork(async (session) => {
      const change = { set, cuts: movesOf(cuts) };
      const written = await repository.cancelRemainderWrite(
        id,
        input.version,
        change,
        ctx.userId,
        session,
      );
      if (written === null) throw await this.remainderMiss(id, input);
      if (closes) refuseIf(draftIssuesRefusal(await draftIssuesOf(id, session)));
      return written;
    });

    const permission = MATERIAL_REQUEST_REMAINDER_KEYS[door];
    await auditMaterialRequestRemainderCancelled(before, after, { permission, cuts });
    await notifyUnissuedCancelled(after, ctx.userId);
    if (closes) await announceMaterialRequestClosed(after);
    return after;
  }

  /** What this caller's keys reach of a request, for the acts its record offers and for the one under two keys. */
  private reachOver(doc: AdministrationMaterialRequestDoc, ctx: AuthContext): RequestReach {
    const branchId = String(doc.branchId);
    return {
      covers: (key) => keyCoversUnit(ctx, key, branchId, String(doc.departmentId)),
      // `keyCoversUnit` ignores the top bar's choice and the write's scoped load does not (ADR-028).
      loads: (key) => {
        const reach = selectorBranches(scopeSelector(ctx, key));
        return reach === 'all' || reach.includes(branchId);
      },
      // Its store is of its own branch (§4.2), and a key that reaches a store reaches a whole branch.
      reachesStore: grantsOver(ctx, branchId).reaches,
    };
  }

  /**
   * The caller's own draft, for its edit or its submission: found under the key's scope (404), within its
   * cover and theirs alone (403), still a draft (422), at the version they saw (409).
   */
  private async ownDraft(
    key: string,
    id: string,
    { version }: { version: number },
    ctx: AuthContext,
  ): Promise<{ before: AdministrationMaterialRequestDoc; scope: ScopeSelector }> {
    const scope = scopeSelector(ctx, key);
    const before = await repository.findById(id, scope);
    if (before === null) throw new NotFoundError('material request not found');
    if (!keyCoversUnit(ctx, key, String(before.branchId), String(before.departmentId))) {
      throw new ForbiddenError(`${key} does not cover this material request's department`);
    }
    if (!isRequester(before, ctx.userId)) {
      throw new ForbiddenError('a draft is edited and submitted by its requester alone');
    }
    if (!MR_CONTENT_EDITABLE[before.status]) throw invalidTransition(before.status);
    assertCurrentVersion(before, version);
    return { before, scope };
  }

  /**
   * A draft's cancel: the draft's own versioned update, under its draft condition. That condition is the
   * edit's and not the cancel's, so its miss is read again in the cancel's own words.
   */
  private async cancelDraft(
    id: string,
    set: CancelSet,
    version: number,
    ctx: AuthContext,
    scope: ScopeSelector,
  ): Promise<AdministrationMaterialRequestDoc> {
    try {
      return await repository.updateById(id, set, { by: ctx.userId, version, scope });
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      throw await this.cancelMiss(id, scope);
    }
  }

  /**
   * The cancel of a request past draft, in a transaction: its one write, and then whether a stock issue of it
   * is in draft. After the write, so that a request that ended or moved meanwhile is told that first (§4.2).
   */
  private async cancelSubmitted(
    before: AdministrationMaterialRequestDoc,
    set: CancelSet,
    ctx: AuthContext,
    scope: ScopeSelector,
  ): Promise<AdministrationMaterialRequestDoc> {
    const id = String(before._id);
    return unitOfWork(async (session) => {
      const written = await repository.cancelWrite(id, before.__v, set, ctx.userId, scope, session);
      if (written === null) throw await this.cancelMiss(id, scope);
      if (MR_ISSUABLE[before.status])
        refuseIf(draftIssuesRefusal(await draftIssuesOf(id, session)));
      return written;
    });
  }

  /**
   * Why a cancel's write matched nothing, from the request as it stands: 404 once the scope no longer finds
   * it, 422 once its status defines no cancel or something of it was issued, else 409.
   */
  private async cancelMiss(id: string, scope: ScopeSelector): Promise<AppError> {
    const current = await repository.findById(id, scope);
    if (current === null) return new NotFoundError('material request not found');
    if (!MR_CANCELLABLE[current.status]) return invalidTransition(current.status);
    return issuedRefusal(current.lines) ?? new StaleDocumentError();
  }

  /**
   * The same of what is left: 404, then 422 once it may not be issued, or on what its lines have left, for an
   * issue landed first and took it; else 409.
   */
  private async remainderMiss(
    id: string,
    { lines }: CancelAdministrationRequestRemainder,
  ): Promise<AppError> {
    const current = await repository.findById(id);
    if (current === null) return new NotFoundError('material request not found');
    if (!MR_ISSUABLE[current.status]) return invalidTransition(current.status);
    return remainderRefusal(current.lines, lines) ?? new StaleDocumentError();
  }

  /** The same of a decision's or a return's: 404, 422 once it awaits no decision, else 409. */
  private async chainMiss(id: string, scope: ScopeSelector): Promise<AppError> {
    const current = await repository.findById(id, scope);
    if (current === null) return new NotFoundError('material request not found');
    return MR_APPROVAL_PENDING[current.status]
      ? new StaleDocumentError()
      : approvalNotPending(current.status);
  }

  /** Whom a request that was just cancelled waited on; nobody when that cannot be read, for it is ended. */
  private async waitedOn(doc: AdministrationMaterialRequestDoc): Promise<string[]> {
    return (await materialRequestApprovers(doc).catch(() => null)) ?? [];
  }

  /**
   * Who hears of a decision, after its commit: once the chain settled it, its requester, and whoever gives it
   * out when it was approved; else the next rung.
   */
  private async tellAfterDecision(doc: AdministrationMaterialRequestDoc): Promise<void> {
    if (doc.status === 'approved') {
      await notifyApproved(doc);
      await notifyReadyToIssue(doc);
      await announceMaterialRequestApproved(doc);
      return;
    }
    if (doc.status === 'rejected') {
      await notifyRejected(doc);
      await announceMaterialRequestRejected(doc);
      return;
    }
    await tellNextRung(doc, {
      approversOf: materialRequestApprovers,
      awaiting: notifyAwaitingDecision,
      stuck: notifyStuck,
    });
  }

  /**
   * The lines a create or an edit sends, judged together, each with its item copied. A line keeps the id it
   * is sent with, and its counters with it. `stored` are the draft's lines, whose ids may be kept, and the
   * unit with them: a quantity stands in the unit its writer was shown (`itemCopyOf`). A new line names no
   * retired item; one that names the same item still may (OD-70 A).
   */
  private async linesFrom(
    sent: readonly AdministrationMaterialRequestLineEdit[],
    stored: readonly AdministrationMaterialRequestLineSub[],
  ): Promise<AdministrationMaterialRequestLineSub[]> {
    const items = await itemSnapsOf(sent.map(({ itemId }) => itemId));
    const wanted = sent.map((line, i) => {
      const named = items.get(canonicalId(line.itemId));
      if (named === undefined) throw new NotFoundError(`lines[${String(i)}]: item not found`);
      const lineId = line.lineId === undefined ? undefined : canonicalId(line.lineId);
      const kept = stored.find(({ _id }) => String(_id) === lineId);
      return { ...line, lineId, named, kept };
    });
    refuseIf(
      draftLinesRefusal(
        wanted.map(({ lineId, named }) => ({ lineId, stockTracked: named.snap.stockTracked })),
        new Set(stored.map(({ _id }) => String(_id))),
      ),
    );
    refuseIf(
      inactiveItemsRefusal(
        wanted.flatMap(({ named: { item }, kept }, i) => {
          const act = kept?.itemId.equals(item._id) ? 'existingReference' : 'newReference';
          return itemActiveFor(item, act) ? [] : [i];
        }),
      ),
    );
    const outdated: number[] = [];
    const lines = wanted.map(({ named, unitId, kept, qty, notes = null }, i) => {
      const copy = itemCopyOf(named, unitId, kept);
      if (copy === null) {
        outdated.push(i);
        return null;
      }
      const { _id = new Types.ObjectId(), issuedQty = 0, cancelledQty = 0 } = kept ?? {};
      return { _id, ...copy, qty, issuedQty, cancelledQty, notes };
    });
    refuseIf(unitChangedRefusal(outdated));
    return lines.filter((line) => line !== null);
  }

  /**
   * The lines as they go to the approvers: each item in use and kept by a store today, called what it is
   * called now, and still counted in the unit its quantity was written in.
   */
  private async linesToSubmit(
    stored: readonly AdministrationMaterialRequestLineSub[],
  ): Promise<AdministrationMaterialRequestLineSub[]> {
    const items = await itemSnapsOf(stored.map(({ itemId }) => String(itemId)));
    const wanted = stored.map((line) => ({ line, named: items.get(String(line.itemId)) }));
    refuseIf(
      submitProblem(
        wanted.map(({ named }) => ({
          item:
            named === undefined
              ? null
              : {
                  isActive: itemActiveFor(named.item, 'newReference'),
                  stockTracked: named.snap.stockTracked,
                },
        })),
      ),
    );
    const outdated: number[] = [];
    const lines = wanted.map(({ line, named }, i) => {
      const copy = named === undefined ? null : itemCopyOf(named, line.unitId);
      if (copy === null) outdated.push(i);
      return { ...line, ...copy };
    });
    refuseIf(unitChangedRefusal(outdated));
    return lines;
  }

  /** A draft's lines as they stand, each with its item as it is called now, in the unit it was written in. */
  private async linesNow(
    stored: readonly AdministrationMaterialRequestLineSub[],
  ): Promise<AdministrationMaterialRequestLineSub[]> {
    const items = await itemSnapsOf(stored.map(({ itemId }) => String(itemId)));
    return stored.map((line) => {
      const named = items.get(String(line.itemId));
      return named === undefined ? line : { ...line, ...itemCopyOf(named, line.unitId, line) };
    });
  }
}

export const administrationMaterialRequestService = new AdministrationMaterialRequestService();
