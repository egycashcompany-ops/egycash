// Purchase requests (P2 plan §4; design §5.4, §7.3, §7.5): the register, the record, the create
// and a draft's edit — P2.2 — the submission to the approval chain — P2.3 — the decisions, the
// return and the awaiting-decision list — P2.4 — the cancel and the requester's withdrawal — P2.5
// — the register's summary — P2.7 — and what is still to buy, as a queue and by line — P3.1, with
// the RFQs that cite each line, which also hold their requests from a cancel — P3.2 — and the
// cancel of what is left of one that is partly ordered — P4.3 — which closes the request when it
// settles the last of it — P5.5. A request's files are
// `purchase-request-files.ts`'s (P2.6), its daily sweep `purchase-request-sweeps.ts`'s (P2.7), and
// what orders claim of its lines `purchase-request-progress.ts`'s (P4.3). Nothing is deleted: a
// request ends in a terminal status.
//
// THE REQUESTER IS THE CALLER (OD-16 A, design §7.3). The create reads the caller's own employee
// through the directory, never a body field, and files the request on that employee's department
// copy and the branch the copy lies in (design §7.5). A draft is its requester's alone: an edit by
// anyone else is a 403, so pair A1 — the requester, the creator, the submitter — stays one person
// in every round (P2 plan §1.2 item 22).
//
// SCOPED READS, ONE KEY AT A TIME. Every read loads through the selector of the key its route
// authorized: the register and its summary (P2.7) under `.view`, through one filter builder, so
// the two count one set, and the awaiting-sourcing queue (P3.1) under it too; the record under
// `.view`, then `.approve`, each with its own scope, the first that finds the request winning —
// never the widest of the two (design §11.3). A miss under every key is a 404.
//
// THE ORDER OF A WRITE'S CHECKS (P2 plan §4.2). A request is not master data: it is loaded (404),
// the act's key must cover its Unit (403), the act must be the requester's own (403), its status
// must allow the act (422), its version must be current (409), and only then are the act's rules
// judged (422) — the base repository's "never writable" before "someone else wrote it first",
// applied before the write too. Every write is followed, after commit, by its audit row and the
// branch signal, then its notices and its event.
//
// THE SUBMISSION IS ONE TRANSACTION (design §5.1.3, T). The chain is read and the approvers found
// before it begins (OD-19 A); the number is its first write, and one conditional write on the
// draft's status and version moves the request, so a submission that loses its race aborts and
// gives its number back — the series has no gap (OD-58 A).
//
// A DECISION AND A RETURN ARE ONE CONDITIONAL WRITE EACH (design §5.1.3, A; P2 plan §8.3, §8.5).
// The engine is asked once, outside any transaction, and writes nothing for this type (ADR-041
// decision 7); the write holds the version the act was judged at and the round as it was read, so
// an act that lands first makes this one miss, and the miss is answered from the request as it
// stands — 422 once it left `pendingApproval`, else 409. The pairs (OD-21 B) are the host's,
// asked of the caller's login before the engine is: the engine has no requester rule.
import {
  ADMINISTRATION_PURCHASE_REQUEST_SORTS,
  ADMINISTRATION_PURCHASE_REQUEST_STATUSES,
  APPROVAL_PENDING,
  CONTENT_EDITABLE,
  PR_CANCELLABLE,
  PR_SOURCEABLE,
  RFQ_CITES_LINES,
  formatAdministrationNumber,
  ymdToUtcDate,
  type ApprovalTrailDto,
  type CancelAdministrationPurchaseRequest,
  type CancelAdministrationPurchaseRequestRemainder,
  type CreateAdministrationPurchaseRequest,
  type DecideAdministrationPurchaseRequest,
  type ListAdministrationPurchaseRequestsAwaitingDecisionQuery,
  type ListAdministrationPurchaseRequestsAwaitingSourcingQuery,
  type ListAdministrationPurchaseRequestsQuery,
  type Paginated,
  type ReturnAdministrationPurchaseRequest,
  type SubmitAdministrationPurchaseRequest,
  type UpdateAdministrationPurchaseRequest,
  type AdministrationAvailableActionDto,
  type AdministrationPurchaseRequestLineEdit,
  type AdministrationPurchaseRequestLineRfqDto,
  type AdministrationPurchaseRequestOrderDto,
  type AdministrationPurchaseRequestSummaryDto,
  type AdministrationPurchaseRequestSummaryQuery,
  type LocalizedString,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { unitOfWork } from '../../../../platform/kernel/unit-of-work';
import { departmentRepository } from '../../../../platform/organization';
import { narrowToBranch } from '../../../../shared/base/branch-scope';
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
import { itemActiveFor, itemSnapsOf } from '../../catalog/items/index';
import { administrationPeopleService, creatorPlacement } from '../../people/index';
import { deciderNameOf, storedEntriesOf, stuckAudienceOf } from '../../shared/approval-trail';
import {
  PURCHASE_REQUEST_APPROVAL_TYPE,
  approvalNotPending,
  approvalNotYourStep,
  approvalSubjectOf,
  approvalUnitIfFiled,
  approvalUnitOf,
  chainForSubmission,
  decideOnChain,
  eligibleApproversOf,
  firstUnsettledRung,
  settledTrail,
  trailOnChain,
  type ApprovalUnit,
} from '../../shared/approvals';
import { addDaysYmd, cairoDayStart, cairoYmd } from '../../shared/cairo-day';
import { nextNumber } from '../../shared/counter.model';
import { APPROVAL_OVERRIDE } from '../../shared/chain-acts';
import { documentNumberAt, seriesCounterOf } from '../../shared/document-number';
import { findTransition, statusesWhere } from '../../shared/lifecycle';
import { assertCurrentVersion, escapeRegExp } from '../../shared/master-data';
import { refuseIf, rejectionReasonRefusal } from '../../shared/refusals';
import { pairA1Of, separationOfDutiesRefusal } from '../../shared/separation-of-duties';
import { runAdministrationHook } from '../../shared/test-hooks';
import {
  auditPurchaseRequestCancelled,
  auditPurchaseRequestCreated,
  auditPurchaseRequestDecided,
  auditPurchaseRequestEdited,
  auditPurchaseRequestRemainderCancelled,
  auditPurchaseRequestReturned,
  auditPurchaseRequestSubmitted,
  signalPurchaseRequest,
} from './purchase-request-audit';
import { rfqCitationsOf } from './purchase-request-citations';
import {
  announcePurchaseRequestApproved,
  announcePurchaseRequestCancelled,
  announcePurchaseRequestClosed,
  announcePurchaseRequestRejected,
  announcePurchaseRequestSubmitted,
} from './purchase-request-events';
import {
  PURCHASE_REQUEST_TRANSITIONS,
  cancelProblem,
  closeCondition,
  decisionTransition,
  orderStatusOf,
  sourceableQty,
  submitProblem,
} from './purchase-request-lifecycle';
import {
  notifyApproved,
  notifyAwaitingDecision,
  notifyCancelled,
  notifyRejected,
  notifyRemainderCancelled,
  notifyReturned,
  notifyStuck,
} from './purchase-request-notices';
import {
  awardedLineOrder,
  holdersOf,
  openClaimsOf,
  openOrdersOf,
  orderCitationsOf,
} from './purchase-request-orders';
import {
  cancelAuthorityOf,
  cancelAuthorityRefusal,
  cancelRuleRefusal,
  citedRefusal,
  cutsRefusal,
  foldCuts,
  inactiveItemsRefusal,
  invalidTransition,
  isRequester,
  purchaseRequestActions,
  remainderOf,
  remainderRefusal,
  requesterRefusal,
  unknownLinesRefusal,
} from './purchase-request-rules';
import { branchSnap } from './purchase-request-snapshots';
import {
  type AdministrationPurchaseRequestDoc,
  type AdministrationPurchaseRequestLineSub,
} from './purchase-request.model';
import {
  administrationPurchaseRequestRepository as repository,
  type CancelSet,
  type DecisionSet,
} from './purchase-request.repository';

const VIEW = 'administrationPurchaseRequest.view';
const CREATE = 'administrationPurchaseRequest.create';
const EDIT = 'administrationPurchaseRequest.edit';
const APPROVE = 'administrationPurchaseRequest.approve';
const CANCEL = 'administrationPurchaseRequest.cancel';

/** An id as the database spells it: the contract takes A-F too, and ids compare as strings. */
const canonicalId = (id: string): string => String(new Types.ObjectId(id));

/** A line as the create or an edit sends it. */
type SentLine = Pick<AdministrationPurchaseRequestLineEdit, 'lineId' | 'itemId' | 'qty' | 'notes'>;

/** A person as the directory answers them, through the module's one door to people. */
type DirectoryPerson = Parameters<typeof administrationPeopleService.resolvePerson>[0];

/** The request's yearly counters, each raised outside the transaction that takes a number. */
const ensureSeriesCounter = seriesCounterOf(repository);

/** This Cairo year's series, at every boot — and each first submission raises its own again. */
export const ensurePurchaseRequestNumberCounter = async (at = new Date()): Promise<void> => {
  await ensureSeriesCounter(documentNumberAt('purchaseRequest', at).series);
};

/** The type a request is decided under: the one its submission stamped. */
const requestTypeOf = (doc: AdministrationPurchaseRequestDoc): string =>
  doc.approvalRequestType ?? PURCHASE_REQUEST_APPROVAL_TYPE;

/**
 * The register's filters as one query (P2 plan §4.1), read by the register and its summary alike,
 * so the two count one set; each only narrows the reader's reach.
 */
const registerFilter = (
  query: AdministrationPurchaseRequestSummaryQuery,
): Record<string, unknown> => {
  const filter: Record<string, unknown> = {};
  if (query.status !== undefined) filter.status = { $in: query.status };
  if (query.orderStatus !== undefined) filter.orderStatus = { $in: query.orderStatus };
  // A copy outside the reach adds no row: the scope is its own `$and` clause in the repository's
  // filter, so this only narrows it.
  if (query.departmentIds !== undefined) {
    filter.departmentId = { $in: query.departmentIds.map((id) => new Types.ObjectId(id)) };
  }
  if (query.requesterUserId !== undefined) {
    filter.requesterUserId = new Types.ObjectId(query.requesterUserId);
  }
  // Cairo days, both inclusive: from the start of `from` to before the start of the day after
  // `to`, so a request made at 23:30 in Cairo counts on its own day.
  const created: Record<string, Date> = {};
  if (query.from !== undefined) created.$gte = cairoDayStart(query.from);
  if (query.to !== undefined) created.$lt = cairoDayStart(addDaysYmd(query.to, 1));
  if (Object.keys(created).length > 0) filter.createdAt = created;
  // The start of a number as typed, without regard to case: «pr-2026-00» finds every number that
  // begins so. A draft has no number, so a search never finds one.
  if (query.search !== undefined && query.search !== '') {
    filter.number = new RegExp(`^${escapeRegExp(query.search)}`, 'i');
  }
  return filter;
};

/** Whether the request's status allows its submission — the table's row 2, from `draft`. */
const assertSubmittable = (doc: AdministrationPurchaseRequestDoc): void => {
  if (
    findTransition(PURCHASE_REQUEST_TRANSITIONS, doc.status, 'pendingApproval')?.action !== 'submit'
  ) {
    throw invalidTransition(doc.status);
  }
};

class AdministrationPurchaseRequestService {
  /** Awaited by an order before the transaction that claims or gives back (P4.3). */
  readonly ready = repository.ensureCollection;

  /** The register, within the reader's `.view` reach; every filter only narrows it. */
  async list(
    query: ListAdministrationPurchaseRequestsQuery,
    ctx: AuthContext,
  ): Promise<Paginated<AdministrationPurchaseRequestDoc>> {
    const scope = scopeSelector(ctx, VIEW);
    return repository.list({
      filter: registerFilter(query),
      page: query.page,
      pageSize: query.pageSize,
      sortBy: query.sortBy,
      sortDir: query.sortDir,
      sortableFields: ADMINISTRATION_PURCHASE_REQUEST_SORTS,
      scope,
    });
  }

  /**
   * The register's summary (P2 plan §6.5; P2.7): the register's own set — its filters, and the
   * reader's `.view` reach as the top bar narrows it — counted by status in the statuses' order,
   * by department copy, most first, and by Cairo month, oldest first, so `total` is what the
   * register's `totalItems` reads. Each copy is named as the organization names it now.
   */
  async summary(
    query: AdministrationPurchaseRequestSummaryQuery,
    ctx: AuthContext,
  ): Promise<AdministrationPurchaseRequestSummaryDto> {
    const scope = scopeSelector(ctx, VIEW);
    const counts = await repository.summarize(registerFilter(query), scope);
    const copies = await departmentRepository.findByIdsSystem(
      counts.byDepartment.map((row) => String(row._id)),
    );
    const names = new Map(
      copies.map((copy) => [String(copy._id), { ar: copy.name.ar, en: copy.name.en }]),
    );
    const order = ADMINISTRATION_PURCHASE_REQUEST_STATUSES;
    return {
      total: counts.total,
      byStatus: [...counts.byStatus]
        .sort((a, b) => order.indexOf(a._id) - order.indexOf(b._id))
        .map((row) => ({ status: row._id, count: row.count })),
      byDepartment: counts.byDepartment
        .map((row) => ({
          departmentId: String(row._id),
          name: names.get(String(row._id)) ?? null,
          count: row.count,
        }))
        .sort((a, b) => b.count - a.count || a.departmentId.localeCompare(b.departmentId)),
      byMonth: [...counts.byMonth]
        .sort((a, b) => a._id.localeCompare(b._id))
        .map((row) => ({ month: row._id, count: row.count })),
    };
  }

  /**
   * One request, under the first of `.view` and `.approve` the reader holds whose own scope finds
   * it (design §11.3): an approver who holds `.approve` alone opens what they decide. Else a 404.
   */
  async get(id: string, ctx: AuthContext): Promise<AdministrationPurchaseRequestDoc> {
    const doc = await this.readable(id, ctx);
    if (doc === null) throw new NotFoundError('purchase request not found');
    return doc;
  }

  /**
   * The request as `get` would find it for this reader, or null where it would 404. A decision's
   * and a return's answer ask it: an `approval.override` holder acts on a request they may not
   * open (design §13.4 note ³), and the write's answer must not be the read that gate refuses.
   */
  async readable(id: string, ctx: AuthContext): Promise<AdministrationPurchaseRequestDoc | null> {
    for (const key of [VIEW, APPROVE]) {
      if (!hasPermission(ctx, key)) continue;
      const doc = await repository.findById(id, scopeSelector(ctx, key));
      if (doc !== null) return doc;
    }
    return null;
  }

  /**
   * The current round as this reader sees it (P2 plan §8.6), or null while the request holds no
   * pin: every draft, a returned one included — with no pin the engine would read the chain live
   * and offer a returned draft's approvers a decision (ADR-041 decision 4). Off `pendingApproval`
   * the trail marks no rung and offers nobody anything. A copy no longer in the request's branch
   * gives no Unit to read the chain at (design §7.6): the record still opens, with no trail, and a
   * decision or a return on it is refused `copyMoved`.
   */
  async trailFor(
    doc: AdministrationPurchaseRequestDoc,
    ctx: AuthContext,
  ): Promise<ApprovalTrailDto | null> {
    if (doc.approvalWorkflowId === null || doc.approvalWorkflowId === undefined) return null;
    const unit = await approvalUnitIfFiled(doc);
    if (unit === null) return null;
    const trail = await trailOnChain(approvalSubjectOf(requestTypeOf(doc), unit, doc), ctx);
    return APPROVAL_PENDING[doc.status] ? trail : settledTrail(trail);
  }

  /**
   * Whether `.view`'s own scope, as the top bar narrows it (ADR-028), finds the request: the
   * cancel's route gate and its first read (P2 plan §7.4). Read, not reckoned: a department copy,
   * `own` and a `section` grant filter finer than the branches a selector names, and the record
   * also opens through `.approve`, so the read that found it says nothing of `.view`'s. Asked only
   * where a cancel or a withdrawal could be offered.
   */
  async viewReads(doc: AdministrationPurchaseRequestDoc, ctx: AuthContext): Promise<boolean> {
    if (!PR_CANCELLABLE[doc.status] || !hasPermission(ctx, VIEW)) return false;
    return (await repository.findById(String(doc._id), scopeSelector(ctx, VIEW))) !== null;
  }

  /**
   * What this reader may do with the request now (P2 plan §4.4), from the whole lifecycle table,
   * the pairs and the trail's two flags — `trail` as `trailFor` answered it for this reader, and
   * `viewReads` as the method of that name read it.
   */
  actionsFor(
    doc: AdministrationPurchaseRequestDoc,
    ctx: AuthContext,
    trail: ApprovalTrailDto | null,
    viewReads: boolean,
  ): AdministrationAvailableActionDto[] {
    const branchId = String(doc.branchId);
    const departmentId = String(doc.departmentId);
    return purchaseRequestActions({
      status: doc.status,
      lines: doc.lines,
      userId: ctx.userId,
      requesterUserId: doc.requesterUserId,
      createdBy: doc.createdBy,
      submittedBy: doc.submittedBy,
      approvalSteps: doc.approvalSteps,
      holds: (key) => hasPermission(ctx, key),
      covers: (key) => keyCoversUnit(ctx, key, branchId, departmentId),
      // The branches the key's own selector reads today: `keyCoversUnit` ignores the top bar, the
      // write's scoped load does not (ADR-028), and a button must not promise what then 404s.
      loads: (key) => {
        const reach = selectorBranches(scopeSelector(ctx, key));
        return reach === 'all' || reach.includes(branchId);
      },
      viewReads,
      trail:
        trail === null
          ? null
          : { viewerMayDecide: trail.viewerMayDecide, viewerMayOverride: trail.viewerMayOverride },
    });
  }

  /**
   * The requests awaiting a decision within the reader's `.approve` reach (P2 plan §4.1): every one
   * in the pending set that key's scope selector reads, oldest submission first. Not "mine to
   * decide now": a holder whose rung is settled still sees the request, as does a holder of a
   * higher rung, who may decide early (ADR-041 decision 3); the record's trail says who may.
   */
  async awaitingDecision(
    query: ListAdministrationPurchaseRequestsAwaitingDecisionQuery,
    ctx: AuthContext,
  ): Promise<Paginated<AdministrationPurchaseRequestDoc>> {
    return repository.list({
      filter: { status: { $in: statusesWhere(APPROVAL_PENDING) } },
      page: query.page,
      pageSize: query.pageSize,
      sortBy: 'submittedAt',
      sortDir: 'asc',
      sortableFields: ['submittedAt'],
      scope: scopeSelector(ctx, APPROVE),
    });
  }

  /**
   * Who the request waits on now — the live rung's approvers its requester's pairs leave — or null
   * once it waits on nobody (`purchase-request-desk.ts`).
   */
  async awaitedApprovers(id: string): Promise<string[] | null> {
    const doc = await repository.findById(id);
    if (doc === null || !APPROVAL_PENDING[doc.status]) return null;
    const unit = await approvalUnitIfFiled(doc);
    if (unit === null) return [];
    return eligibleApproversOf(approvalSubjectOf(requestTypeOf(doc), unit, doc), pairA1Of(doc));
  }

  /**
   * The awaiting-sourcing queue (P3 plan §7.7; P3.1): the approved requests within the reader's
   * `.view` reach that orders have not claimed in full, oldest approval first. Derived, never stored
   * (design §4.2.3): a request leaves it once every line is ordered, or once it is cancelled. The
   * mapper keeps the lines still to buy, each with its citations (`citationsByLine`).
   */
  async awaitingSourcing(
    query: ListAdministrationPurchaseRequestsAwaitingSourcingQuery,
    ctx: AuthContext,
  ): Promise<Paginated<AdministrationPurchaseRequestDoc>> {
    return repository.list({
      filter: {
        status: { $in: statusesWhere(PR_SOURCEABLE) },
        orderStatus: { $in: ['notOrdered', 'partiallyOrdered'] },
      },
      page: query.page,
      pageSize: query.pageSize,
      sortBy: 'approvedAt',
      sortDir: 'asc',
      sortableFields: ['approvedAt'],
      scope: scopeSelector(ctx, VIEW),
    });
  }

  /**
   * The RFQs citing these requests' lines, by line, oldest first (P3 plan §7.7; P3.2): the queue's
   * hint, so a buyer sees who already asks prices for a line, whether an award chose it, and whether
   * that award is ordered yet (P4 plan §7.7). It blocks nothing. A cancelled RFQ says nothing of a
   * line and is left out.
   */
  async citationsByLine(
    docs: readonly AdministrationPurchaseRequestDoc[],
    ctx: AuthContext,
  ): Promise<ReadonlyMap<string, readonly AdministrationPurchaseRequestLineRfqDto[]>> {
    const ids = docs.map((doc) => String(doc._id));
    const [rfqs, orders] = await Promise.all([rfqCitationsOf(ids), orderCitationsOf(ids, ctx)]);
    const byLine = new Map<string, AdministrationPurchaseRequestLineRfqDto[]>();
    for (const citation of rfqs) {
      if (!RFQ_CITES_LINES[citation.status]) continue;
      const { rfqId, number, status, awarded, prLineId } = citation;
      const order = awardedLineOrder(citation, orders);
      const cited = byLine.get(prLineId) ?? [];
      byLine.set(prLineId, [...cited, { rfqId, number, status, awarded, order }]);
    }
    return byLine;
  }

  /** The orders that buy for the request and that this reader may open, newest first (P4.4). */
  async ordersOf(
    doc: AdministrationPurchaseRequestDoc,
    ctx: AuthContext,
  ): Promise<AdministrationPurchaseRequestOrderDto[]> {
    return openOrdersOf(await orderCitationsOf([String(doc._id)], ctx));
  }

  async create(
    input: CreateAdministrationPurchaseRequest,
    ctx: AuthContext,
  ): Promise<AdministrationPurchaseRequestDoc> {
    // The requester is the caller's own employee, and the request is filed on their copy.
    const placement = await creatorPlacement(ctx.userId);
    if (placement.problem !== null) throw requesterRefusal(placement.problem);
    const { employee, copyId, branchId } = placement;
    // The scope that hides another department's requests from the caller must not let them file
    // one there — and a key that covers the Unit still files under the top bar's choice (ADR-028):
    // another branch is 400 OUT_OF_REACH, so a narrowed holder never makes a draft their own
    // register then hides (P2 plan §1.2 item 9).
    if (!keyCoversUnit(ctx, CREATE, branchId, copyId)) {
      throw new ForbiddenError(`${CREATE} does not cover this department`);
    }
    narrowToBranch(scopeSelector(ctx, CREATE), branchId, 'branchId');
    const lines = await this.linesFor(input.lines, []);
    const [requester, branch] = await Promise.all([
      this.requesterOn(employee, copyId),
      branchSnap(branchId),
    ]);

    await repository.ensureCollection();
    const doc = await repository.create(
      {
        number: null,
        status: 'draft',
        orderStatus: 'notOrdered',
        branchId: new Types.ObjectId(branchId),
        departmentId: new Types.ObjectId(copyId),
        requesterUserId: new Types.ObjectId(ctx.userId),
        requesterEmployeeId: new Types.ObjectId(employee.employeeId),
        ...requester,
        branch,
        neededBy: input.neededBy === undefined ? null : ymdToUtcDate(input.neededBy),
        justification: input.justification ?? null,
        notes: input.notes ?? null,
        lines,
      },
      { by: ctx.userId },
    );
    await auditPurchaseRequestCreated(doc);
    return doc;
  }

  /** A draft's edit: the requester's own, in draft, at its version (P2 plan §4.2). */
  async update(
    id: string,
    input: UpdateAdministrationPurchaseRequest,
    ctx: AuthContext,
  ): Promise<AdministrationPurchaseRequestDoc> {
    const scope = scopeSelector(ctx, EDIT);
    const before = await repository.findById(id, scope);
    if (before === null) throw new NotFoundError('purchase request not found');
    if (!keyCoversUnit(ctx, EDIT, String(before.branchId), String(before.departmentId))) {
      throw new ForbiddenError(`${EDIT} does not cover this purchase request's department`);
    }
    if (!isRequester(before, ctx.userId)) {
      throw new ForbiddenError('a draft is edited by its requester alone');
    }
    if (!CONTENT_EDITABLE[before.status]) throw invalidTransition(before.status);
    assertCurrentVersion(before, input.version);
    const lines = await this.linesFor(input.lines ?? null, before.lines);
    const [requester, branch] = await Promise.all([
      this.requesterNow(before),
      branchSnap(String(before.branchId)),
    ]);

    // Never the branch, the department or the requester: a request stays filed where it was made.
    const set: Partial<AdministrationPurchaseRequestDoc> = { lines, branch, ...requester };
    if (input.neededBy !== undefined) {
      set.neededBy = input.neededBy === null ? null : ymdToUtcDate(input.neededBy);
    }
    if (input.justification !== undefined) set.justification = input.justification;
    if (input.notes !== undefined) set.notes = input.notes;

    await repository.ensureCollection();
    const updated = await repository.updateById(id, set, {
      by: ctx.userId,
      version: input.version,
      scope,
    });
    await auditPurchaseRequestEdited(before, updated);
    return updated;
  }

  /**
   * A draft sent to its approval chain (P2 plan §8.2; design §5.4 row 2). Loaded under `.create`'s
   * scope; the key must cover its Unit and the caller be its requester (403); then its status (422)
   * and its version (409); then the rules — its lines (`submitProblem`), its Unit, and OD-19 A's
   * chain with an eligible approver on its live rung (422). Only then the transaction: the number
   * on the first submission (a returned request keeps its own), and one conditional write that
   * pins the chain read here, stamps the submission and rewrites the snapshots one last time.
   *
   * The chain is read before the transaction, so an edit of it between the read and the commit
   * applies to the next submission: the request is decided on the pin it stored (ADR-041 decision
   * 4). After the commit: the audit row and the signal, the approvers' notice, the event.
   */
  async submit(
    id: string,
    input: SubmitAdministrationPurchaseRequest,
    ctx: AuthContext,
  ): Promise<AdministrationPurchaseRequestDoc> {
    const scope = scopeSelector(ctx, CREATE);
    const before = await repository.findById(id, scope);
    if (before === null) throw new NotFoundError('purchase request not found');
    if (!keyCoversUnit(ctx, CREATE, String(before.branchId), String(before.departmentId))) {
      throw new ForbiddenError(`${CREATE} does not cover this purchase request's department`);
    }
    if (!isRequester(before, ctx.userId)) {
      throw new ForbiddenError('a draft is submitted by its requester alone');
    }
    assertSubmittable(before);
    assertCurrentVersion(before, input.version);

    // Every line's item, judged as a new reference: the approvers decide on what the catalog
    // offers today, so a line whose item was retired since its draft was saved is refused here.
    const items = await itemSnapsOf(before.lines.map((line) => String(line.itemId)));
    refuseIf(
      submitProblem(
        before.lines.map((line) => {
          const named = items.get(String(line.itemId));
          return {
            qty: line.qty,
            item:
              named === undefined ? null : { isActive: itemActiveFor(named.item, 'newReference') },
          };
        }),
      ),
    );
    const unit = await approvalUnitOf(before);
    // Pair A1 with this caller as the submitter: a live rung they alone hold has nobody to decide.
    const { pin, approvers } = await chainForSubmission(
      PURCHASE_REQUEST_APPROVAL_TYPE,
      unit,
      pairA1Of({ ...before, submittedBy: ctx.userId }),
    );
    const [lines, requester, branch] = await Promise.all([
      this.linesFor(null, before.lines),
      this.requesterNow(before),
      branchSnap(String(before.branchId)),
    ]);

    // One instant for the submission's stamp, its business date and its number's year, read once
    // (OD-57 A; RK-13), so the stored date and the counter key never fall on two sides of Cairo's
    // midnight. A returned request keeps its number and its business date, and takes neither.
    const submittedAt = new Date();
    const numbering =
      before.number === null ? documentNumberAt('purchaseRequest', submittedAt) : null;
    await repository.ensureCollection();
    if (numbering !== null) await ensureSeriesCounter(numbering.series);

    // The repository's conditional write: `{ _id, __v }` with its draft condition and `.create`'s
    // scope. A miss is answered inside the transaction, so it aborts and the number it took goes
    // back: the request re-read as it stands, 404 when the scope no longer finds it, 422 when its
    // status moved, else 409.
    const after = await unitOfWork(async (session) => {
      const taken =
        numbering === null
          ? {}
          : {
              number: formatAdministrationNumber(
                numbering.series.kind,
                numbering.series.year,
                await nextNumber(numbering.series.key, session),
              ),
              businessDate: numbering.businessDate,
            };
      return repository.updateById(
        id,
        {
          status: 'pendingApproval',
          ...taken,
          approvalRequestType: PURCHASE_REQUEST_APPROVAL_TYPE,
          // The pin, whole, from the one `pinOf` above: the fields' own check that an id comes with
          // its rungs runs at create and save only, never in an update (P2 plan §1.2 item 28), so
          // this write is what keeps the two together.
          approvalWorkflowId: new Types.ObjectId(pin.workflowId),
          approvalChainShape: [...pin.steps],
          approvalSteps: [],
          submittedAt,
          submittedBy: new Types.ObjectId(ctx.userId),
          lines,
          branch,
          ...requester,
        },
        { by: ctx.userId, version: input.version, scope, session },
      );
    });

    await auditPurchaseRequestSubmitted(before, after);
    await notifyAwaitingDecision(after, approvers);
    await announcePurchaseRequestSubmitted(after);
    return after;
  }

  /**
   * A decision on the request's chain (P2 plan §8.3; design §5.4 rows 3 and 4, and an intermediate
   * rung's in-state decision). Loaded under `.approve`'s scope, then `approval.override`'s (404);
   * the pending set (422) and the version (409); pairs A1 and B1 (403); a rejection's reason and an
   * approval's cuts (422); the Unit; then the engine, once, whose refusals come back in the
   * module's words. One conditional append writes the entries it returned, the cuts and, on the
   * settling rung, the status and its stamp. After the commit: the `approvalDecision` row and the
   * signal, then by where the chain stands — still waiting, its next eligible approvers told, or
   * with none the stuck notice; approved, the requester and procurement told and `.approved`
   * announced; rejected, the requester told and `.rejected` announced.
   */
  async decide(
    id: string,
    input: DecideAdministrationPurchaseRequest,
    ctx: AuthContext,
  ): Promise<AdministrationPurchaseRequestDoc> {
    const { doc: before, scope } = await this.loadOnChain(id, ctx);
    if (!APPROVAL_PENDING[before.status]) throw approvalNotPending(before.status);
    assertCurrentVersion(before, input.version);
    refuseIf(separationOfDutiesRefusal(before, ctx.userId, 'decide'));
    const cuts = input.cuts ?? [];
    refuseIf(rejectionReasonRefusal(input));
    refuseIf(cutsRefusal(before.lines, cuts));
    const unit = await approvalUnitOf(before);
    const requestType = requestTypeOf(before);
    const decision = await decideOnChain(
      approvalSubjectOf(requestType, unit, before),
      ctx,
      { decision: input.decision, comment: input.comment },
      before.status,
    );

    // The settling rung takes row 3 or 4 and its stamp; any other decision keeps the status.
    const row =
      decision.status === 'approved' || decision.status === 'rejected'
        ? decisionTransition(decision.status)
        : null;
    const at = decision.entries.at(-1)?.decidedAt ?? new Date();
    const by = new Types.ObjectId(ctx.userId);
    const set: DecisionSet =
      row === null
        ? {}
        : row.to === 'approved'
          ? { status: row.to, approvedAt: at, approvedByUserId: by }
          : { status: row.to, rejectedAt: at, rejectedByUserId: by };
    const lineOf = new Map(before.lines.map((line) => [String(line._id), line]));

    await repository.ensureCollection();
    await runAdministrationHook('purchaseRequest.decide.beforeWrite');
    const after = await repository.appendDecision(
      id,
      { version: input.version, entries: before.approvalSteps.length },
      {
        set,
        entries: storedEntriesOf(before, decision, deciderNameOf(ctx)),
        cuts: cuts.map((cut) => ({ lineId: new Types.ObjectId(cut.lineId), qty: cut.qty })),
      },
      ctx.userId,
      scope,
    );
    if (after === null) throw await this.chainMiss(id, scope);

    await auditPurchaseRequestDecided(before, after, {
      auditChanges: decision.auditChanges,
      requestType,
      comment: input.comment,
      cuts: cuts.map((cut) => ({
        itemCode: lineOf.get(cut.lineId.toLowerCase())?.itemCode ?? '',
        qty: cut.qty,
      })),
    });
    await this.tellAfterDecision(after, unit);
    return after;
  }

  /**
   * A return for amendment (OD-72 B; P2 plan §8.5; design §5.4 row 5), gated as the decision is.
   * Loaded as the decision is; the pending set (422) and the version (409); pair A1 — not B1, since
   * a return decides no rung (403); the Unit; then the reader must stand on the chain or step into
   * it — the trail's `viewerMayDecide` or `viewerMayOverride` (design §5.2) — else 422. One
   * conditional write, the decision's filter, so whichever of the two lands first makes the other
   * miss: back to draft with its number, the round archived, the pin cleared, the cuts folded into
   * the quantities (PRQ-1) and the return stamped. After the commit: the `statusChange` row and the
   * signal, and the requester told. No event: a return emits nothing (design §8.2).
   */
  async returnForAmendment(
    id: string,
    input: ReturnAdministrationPurchaseRequest,
    ctx: AuthContext,
  ): Promise<AdministrationPurchaseRequestDoc> {
    const { doc: before, scope } = await this.loadOnChain(id, ctx);
    if (!APPROVAL_PENDING[before.status]) throw approvalNotPending(before.status);
    assertCurrentVersion(before, input.version);
    refuseIf(separationOfDutiesRefusal(before, ctx.userId, 'return'));
    const unit = await approvalUnitOf(before);
    const trail = await trailOnChain(approvalSubjectOf(requestTypeOf(before), unit, before), ctx);
    if (!trail.viewerMayDecide && !trail.viewerMayOverride) throw approvalNotYourStep();

    const row = findTransition(PURCHASE_REQUEST_TRANSITIONS, before.status, 'draft');
    if (row?.action !== 'return') throw approvalNotPending(before.status);
    const { lines, folded } = foldCuts(before.lines);
    const at = new Date();
    const round = before.approvalRounds.length + 1;

    await repository.ensureCollection();
    await runAdministrationHook('purchaseRequest.return.beforeWrite');
    const after = await repository.archiveRound(
      id,
      { version: input.version, entries: before.approvalSteps.length },
      {
        set: {
          status: row.to,
          lines,
          // The pin goes with the round, for the next submission to stamp again (ADR-041
          // decision 4); the number and the business date stay.
          approvalWorkflowId: null,
          approvalChainShape: [],
          returnedAt: at,
          returnedByUserId: new Types.ObjectId(ctx.userId),
          returnReason: input.reason,
        },
        round: { round, endedBy: 'returned', at, steps: before.approvalSteps },
      },
      ctx.userId,
      scope,
    );
    if (after === null) throw await this.chainMiss(id, scope);

    await auditPurchaseRequestReturned(before, after, { reason: input.reason, round, folded });
    await notifyReturned(after);
    return after;
  }

  /**
   * A cancel, or its requester's own withdrawal (OD-28 A, OD-28.4 (i); P2 plan §7.4; design §5.4
   * rows 6 to 8). The route reads under `.view`, and the request is loaded under `.view`'s scope,
   * which the top bar narrows (404). Then the caller's right to end it: as a holder of `.cancel`
   * whose key covers its Unit — `keyCoversUnit`, which the top bar does not narrow — else as its
   * requester, else none (403); its status must define a cancel (422), and an approved request is
   * the key holder's alone (403); then its version (409); then the act's rules (422): a withdrawal
   * before the round's first entry, a reason where the row needs one, nothing ordered.
   *
   * A draft's cancel is the draft's own versioned update (V), under its draft condition; one past
   * draft is one conditional write on the version, the cancellable set and nothing ordered (C), so
   * a submission, a decision or a return that lands first makes it miss, and either miss is
   * answered from the request as it stands (`cancelMiss`). After the commit: the `cancel` row and
   * the signal; on row 7, the live rung's eligible approvers told, so nobody keeps waiting to decide
   * it; on rows 7 and 8, the event. A draft's cancel tells nobody and announces nothing.
   */
  async cancel(
    id: string,
    input: CancelAdministrationPurchaseRequest,
    ctx: AuthContext,
  ): Promise<AdministrationPurchaseRequestDoc> {
    const scope = scopeSelector(ctx, VIEW);
    const before = await repository.findById(id, scope);
    if (before === null) throw new NotFoundError('purchase request not found');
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
      throw refusal ?? new ForbiddenError('purchase request not cancellable by this caller');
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
    refuseIf(await this.orderedRefusal(before, ctx));
    // Only an approved request can be cited, so only its cancel asks (P3 plan §7.8; OD-28.3).
    if (PR_SOURCEABLE[before.status]) {
      refuseIf(citedRefusal(await rfqCitationsOf([String(before._id)])));
    }

    const set: CancelSet = {
      status: 'cancelled',
      cancelledAt: new Date(),
      cancelledByUserId: new Types.ObjectId(ctx.userId),
      cancelReason: input.reason ?? null,
    };
    await repository.ensureCollection();
    const after = CONTENT_EDITABLE[before.status]
      ? await this.cancelDraft(id, set, input, ctx, scope)
      : await repository.cancelWrite(id, input.version, set, ctx.userId, scope);
    if (after === null) throw await this.cancelMiss(id, scope, ctx);

    await auditPurchaseRequestCancelled(before, after);
    // Nothing that happens to a draft is an event (design §8.1), and nobody waits on one.
    if (CONTENT_EDITABLE[before.status]) return after;
    if (APPROVAL_PENDING[before.status]) {
      await notifyCancelled(after, await this.waitingApproversOf(after));
    }
    await announcePurchaseRequestCancelled(after);
    return after;
  }

  /**
   * A draft's cancel (V): the draft's own versioned update, under its draft condition. That
   * condition is the edit's, not the cancel's: a draft a submission moved on is still cancellable
   * (row 7), so the update's own answer to its miss — the edit's 422 — is not this act's. The miss
   * is read again as a past-draft cancel's is, and a status that still defines a cancel is 409
   * (design §5.1.3, V; P2 plan §4.4).
   */
  private async cancelDraft(
    id: string,
    set: CancelSet,
    input: CancelAdministrationPurchaseRequest,
    ctx: AuthContext,
    scope: ScopeSelector,
  ): Promise<AdministrationPurchaseRequestDoc> {
    try {
      return await repository.updateById(id, set, {
        by: ctx.userId,
        version: input.version,
        scope,
      });
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      throw await this.cancelMiss(id, scope, ctx);
    }
  }

  /** Why something ordered refuses the cancel, each line with the numbers of the orders holding it. */
  private async orderedRefusal(
    { _id, lines }: AdministrationPurchaseRequestDoc,
    ctx: AuthContext,
  ): Promise<AppError | null> {
    if (cancelProblem(lines) === null) return null;
    const orders = await orderCitationsOf([String(_id)], ctx);
    return cancelProblem(lines, (line) => holdersOf(orders, String(line._id)));
  }

  /**
   * Why a cancel's write matched nothing, read from the request as it stands, in P2 plan §4.2's
   * order: 404 once `.view`'s scope no longer finds it; 422 once its status defines no cancel — a
   * rejecting decision or another cancel landed first — or a line is ordered; else 409, an edit, a
   * submission, a decision or a return that left it cancellable landed first.
   */
  private async cancelMiss(id: string, scope: ScopeSelector, ctx: AuthContext): Promise<AppError> {
    const current = await repository.findById(id, scope);
    if (current === null) return new NotFoundError('purchase request not found');
    if (!PR_CANCELLABLE[current.status]) return invalidTransition(current.status);
    return (await this.orderedRefusal(current, ctx)) ?? new StaleDocumentError();
  }

  /**
   * The cancel of what is left of an approved request once something on it is ordered (OD-28 A; P4
   * plan §4.2, §7.7): the chosen lines' open quantity, or every line's, moves to `cancelledQty`. The
   * request stays approved while an order that holds some of it is still open; when nothing is left to
   * buy and no order has, this closes it (P5 plan §7.11). It is loaded under the cancel key's scope
   * (404), which must cover its Unit (403); then its status (422), its version (409) and the act's
   * rules (422), what an RFQ still holds of a chosen line among them (OD-28.3). One conditional write,
   * in the transaction that asked the orders: an order that ends meanwhile writes the request too, so
   * this misses, and the miss is answered from the request as it stands. After it, the `cancel` row and
   * the signal, the requester told, and the close's event.
   */
  async cancelRemainder(
    id: string,
    input: CancelAdministrationPurchaseRequestRemainder,
    ctx: AuthContext,
  ): Promise<AdministrationPurchaseRequestDoc> {
    const scope = scopeSelector(ctx, CANCEL);
    const before = await repository.findById(id, scope);
    if (before === null) throw new NotFoundError('purchase request not found');
    if (!keyCoversUnit(ctx, CANCEL, String(before.branchId), String(before.departmentId))) {
      throw new ForbiddenError('the cancel key does not cover this purchase request');
    }
    if (!PR_SOURCEABLE[before.status]) throw invalidTransition(before.status);
    assertCurrentVersion(before, input.version);
    const citations = await rfqCitationsOf([String(before._id)]);
    refuseIf(remainderRefusal(before.lines, input.lines, citations));
    const cancelled = new Map(
      remainderOf(before.lines, input.lines).map(({ lineId, qty }) => [lineId, qty]),
    );

    const cuts = before.lines.flatMap((line) => {
      const qty = cancelled.get(String(line._id));
      return qty === undefined ? [] : [{ lineId: line._id, itemCode: line.itemCode, qty }];
    });
    const left = before.lines.map((line) => ({
      ...line,
      cancelledQty: line.cancelledQty + (cancelled.get(String(line._id)) ?? 0),
    }));
    const requestId = String(before._id);
    const bought = closeCondition({ lines: left, hasOpenClaim: false });
    await repository.ensureCollection();
    await runAdministrationHook('purchaseRequest.cancelRemainder.beforeWrite');
    const after = await unitOfWork(async (session) => {
      const at = new Date();
      const closes = bought && !(await openClaimsOf([requestId], session)).has(requestId);
      const written = await repository.cancelRemainderWrite(
        id,
        input.version,
        {
          set: {
            orderStatus: orderStatusOf(left),
            remainderCancelledAt: at,
            remainderCancelledByUserId: new Types.ObjectId(ctx.userId),
            remainderCancelReason: input.reason,
            ...(closes && { status: 'closed' as const, closedAt: at }),
          },
          cuts,
        },
        ctx.userId,
        scope,
        session,
      );
      if (written === null) throw await this.remainderMiss(id, input, scope);
      return written;
    });

    await auditPurchaseRequestRemainderCancelled(before, after, { reason: input.reason, cuts });
    await notifyRemainderCancelled(after);
    if (after.status === 'closed') await announcePurchaseRequestClosed(after);
    return after;
  }

  /**
   * Why a remainder's cancel matched nothing, read from the request as it stands: 404, then 422 on
   * its status or on what its lines have left — an order landed first and took it — else 409.
   */
  private async remainderMiss(
    id: string,
    input: CancelAdministrationPurchaseRequestRemainder,
    scope: ScopeSelector,
  ): Promise<AppError> {
    const current = await repository.findById(id, scope);
    if (current === null) return new NotFoundError('purchase request not found');
    if (!PR_SOURCEABLE[current.status]) return invalidTransition(current.status);
    return remainderRefusal(current.lines, input.lines, []) ?? new StaleDocumentError();
  }

  /**
   * The live rung's eligible approvers of a request that waited on its chain, as the engine reads
   * the pin it kept — or nobody, when its copy no longer gives a Unit or the read fails: a notice
   * never undoes the act it follows.
   */
  private async waitingApproversOf(doc: AdministrationPurchaseRequestDoc): Promise<string[]> {
    try {
      const unit = await approvalUnitIfFiled(doc);
      if (unit === null) return [];
      return await eligibleApproversOf(
        approvalSubjectOf(requestTypeOf(doc), unit, doc),
        pairA1Of(doc),
      );
    } catch {
      return [];
    }
  }

  /**
   * A request a decision or a return acts on: under `.approve`'s scope, then, when that finds
   * nothing, `approval.override`'s — each only if the caller holds it; a miss under both is 404
   * (P2 plan §8.3 step 1). The key that found it decides nothing else: the engine judges the
   * caller's rungs and override reach from the Unit, and the pairs the caller's login. Its scope
   * is the write's own filter.
   */
  private async loadOnChain(
    id: string,
    ctx: AuthContext,
  ): Promise<{ doc: AdministrationPurchaseRequestDoc; scope: ScopeSelector }> {
    for (const key of [APPROVE, APPROVAL_OVERRIDE]) {
      if (!hasPermission(ctx, key)) continue;
      const scope = scopeSelector(ctx, key);
      const doc = await repository.findById(id, scope);
      if (doc !== null) return { doc, scope };
    }
    throw new NotFoundError('purchase request not found');
  }

  /**
   * Why a decision's or a return's conditional write matched nothing, read from the request as it
   * stands, in P2 plan §4.2's order: 404 once the scope no longer finds it; 422 once it left
   * `pendingApproval`, whatever its version — a settling decision or a return landed first; else
   * 409, a decision that kept it waiting landed first.
   */
  private async chainMiss(id: string, scope: ScopeSelector): Promise<AppError> {
    const current = await repository.findById(id, scope);
    if (current === null) return new NotFoundError('purchase request not found');
    if (!APPROVAL_PENDING[current.status]) return approvalNotPending(current.status);
    return new StaleDocumentError();
  }

  /**
   * Who hears of a decision, after its commit (P2 plan §8.3 step 7): the settled chain's requester
   * and procurement, or the requester alone, each with the event; on a chain still waiting, the
   * live rung's eligible approvers — or, with none left, the readers of the stuck notice, chosen by
   * the rungs left from the round's first unsettled one (PRQ-2 (b)). A failed read of who to tell
   * tells nobody: the decision stands.
   */
  private async tellAfterDecision(
    doc: AdministrationPurchaseRequestDoc,
    unit: ApprovalUnit,
  ): Promise<void> {
    if (doc.status === 'approved') {
      await notifyApproved(doc);
      await announcePurchaseRequestApproved(doc);
      return;
    }
    if (doc.status === 'rejected') {
      await notifyRejected(doc);
      await announcePurchaseRequestRejected(doc);
      return;
    }
    let approvers: string[];
    try {
      approvers = await eligibleApproversOf(
        approvalSubjectOf(requestTypeOf(doc), unit, doc),
        pairA1Of(doc),
      );
    } catch {
      return;
    }
    if (approvers.length > 0) {
      await notifyAwaitingDecision(doc, approvers);
      return;
    }
    const firstUnsettled = firstUnsettledRung(doc.approvalSteps);
    await notifyStuck(
      doc,
      stuckAudienceOf({ branchId: doc.branchId, chain: doc.approvalChainShape, firstUnsettled }),
      { firstUnsettled, cairoDay: cairoYmd(new Date()) },
    );
  }

  /**
   * The lines a write leaves the request with, every snapshot read again from its item (design
   * §2.1, Snapshots), and the unit always the item's (OD-07). `sent` null keeps the stored lines;
   * a list replaces them — a line with a `lineId` the request has keeps that line's id and
   * counters, one without is new, and one with an id the request does not have is refused. An item
   * that does not exist is a 404; a retired one is refused to a new reference — a new line, or a
   * kept line whose item changed — and kept by a kept line that still names it (OD-70 A).
   */
  private async linesFor(
    sent: readonly SentLine[] | null,
    stored: readonly AdministrationPurchaseRequestLineSub[],
  ): Promise<AdministrationPurchaseRequestLineSub[]> {
    const storedById = new Map(stored.map((line) => [String(line._id), line]));
    const wanted: { sent: SentLine | null; kept: AdministrationPurchaseRequestLineSub | null }[] =
      sent === null
        ? stored.map((line) => ({ sent: null, kept: line }))
        : sent.map((line) => ({
            sent: line,
            kept:
              line.lineId === undefined ? null : (storedById.get(canonicalId(line.lineId)) ?? null),
          }));
    refuseIf(
      unknownLinesRefusal(
        wanted.flatMap((line, i) =>
          line.sent?.lineId !== undefined && line.kept === null ? [i] : [],
        ),
      ),
    );

    const itemIdOf = (line: (typeof wanted)[number]): string =>
      line.sent === null ? String(line.kept?.itemId) : canonicalId(line.sent.itemId);
    const items = await itemSnapsOf(wanted.map(itemIdOf));
    const inactive: number[] = [];
    const lines = wanted.map((line, i) => {
      const itemId = itemIdOf(line);
      const named = items.get(itemId);
      const isNewReference = line.kept === null || String(line.kept.itemId) !== itemId;
      if (named === undefined) {
        // A kept line naming the same item keeps what it copied, and still takes the edit's
        // quantity and notes; any other is a 404.
        if (!isNewReference && line.kept !== null) {
          return {
            ...line.kept,
            qty: line.sent?.qty ?? line.kept.qty,
            notes: line.sent === null ? line.kept.notes : (line.sent.notes ?? null),
          };
        }
        throw new NotFoundError(`lines[${String(i)}]: item not found`);
      }
      if (!itemActiveFor(named.item, isNewReference ? 'newReference' : 'existingReference')) {
        inactive.push(i);
      }
      return {
        _id: line.kept?._id ?? new Types.ObjectId(),
        itemId: new Types.ObjectId(itemId),
        ...named.snap,
        unitId: named.item.unitId,
        qty: line.sent?.qty ?? line.kept?.qty ?? 0,
        orderedQty: line.kept?.orderedQty ?? 0,
        cancelledQty: line.kept?.cancelledQty ?? 0,
        notes: line.sent === null ? (line.kept?.notes ?? null) : (line.sent.notes ?? null),
      };
    });
    refuseIf(inactiveItemsRefusal(inactive));
    return lines;
  }

  /**
   * The requester as the request stores them (design §2.1, D-22): the directory's name, code and
   * job title, beside the department the request is FILED on. At the create the two departments
   * are one; once HR moves the person they part, and the request stays filed where it was made
   * (P2 plan §4.2), so its snapshot keeps naming that copy — never a copy the request does not lie
   * in, and never HR's 'null' for a department lost since — and the register's department and the
   * record's agree (§6.5).
   */
  private async requesterOn(
    employee: DirectoryPerson,
    copyId: string,
  ): Promise<Pick<AdministrationPurchaseRequestDoc, 'requesterName' | 'requester'>> {
    const person = await administrationPeopleService.resolvePerson({
      ...employee,
      departmentId: copyId,
    });
    return {
      requesterName: person.name,
      requester: { ...person.snap, departmentId: new Types.ObjectId(copyId) },
    };
  }

  /**
   * The requester as the directory answers now, for the snapshot a draft's save rewrites — or
   * null when it cannot say (no HR source, a person it no longer knows), and the stored copy stays.
   */
  private async requesterNow(
    doc: AdministrationPurchaseRequestDoc,
  ): Promise<Pick<AdministrationPurchaseRequestDoc, 'requesterName' | 'requester'> | null> {
    const employee = await administrationPeopleService.find(String(doc.requesterEmployeeId));
    return employee === null ? null : this.requesterOn(employee, String(doc.departmentId));
  }
}

export const administrationPurchaseRequestService = new AdministrationPurchaseRequestService();

/** A source: the one line of a purchase request that an RFQ line cites (P3 plan, Terms). */
export interface PurchaseRequestSource {
  purchaseRequestId: string;
  prLineId: string;
}

/** What an RFQ, and an order bought from its award, read of a source (P3 plan §7.7; P4 plan §7.8). */
export interface SourceableLine {
  /** Null on a request that never left draft. */
  number: string | null;
  itemId: string;
  unitId: string;
  sourceableQty: number;
  /** Whether its request may be cited now; how much of the line is left is `sourceableQty`. */
  sourceable: boolean;
  /** When its request was approved: an order fills the oldest first (OD-25). */
  approvedAt: Date | null;
  /** Whose need it is, for the buyer who shares a quantity out between requests (P4 plan §7.8). */
  requesterName: string;
  branchName: LocalizedString;
}

/**
 * The lines an RFQ's or an order's sources name, each answered in its source's place (P3 plan §7.7;
 * P3.1). A
 * source named anew is read as the queue reads for `reader`: under `.view`'s scope, and not at all
 * without that key, for which a selector would answer the reader's own requests. A null `reader`
 * reads without a scope the sources an RFQ or its award already cites. Null where the read finds no
 * such request
 * or the request has no such line.
 */
export const sourceableLines = async (
  sources: readonly PurchaseRequestSource[],
  reader: AuthContext | null,
): Promise<(SourceableLine | null)[]> => {
  if (reader !== null && !hasPermission(reader, VIEW)) return sources.map(() => null);
  const docs = await repository.findByIds(
    [...new Set(sources.map((source) => canonicalId(source.purchaseRequestId)))],
    reader === null ? undefined : scopeSelector(reader, VIEW),
  );
  const requests = new Map(docs.map((doc) => [String(doc._id), doc]));
  return sources.map((source) => {
    const request = requests.get(canonicalId(source.purchaseRequestId));
    const lineId = canonicalId(source.prLineId);
    const line = request?.lines.find((entry) => String(entry._id) === lineId);
    if (request === undefined || line === undefined) return null;
    return {
      number: request.number,
      itemId: String(line.itemId),
      unitId: String(line.unitId),
      sourceableQty: sourceableQty(line),
      sourceable: PR_SOURCEABLE[request.status],
      approvedAt: request.approvedAt,
      requesterName: request.requesterName,
      branchName: request.branch.name,
    };
  });
};

/** The numbers of those of these requests that have closed, for the record of an order that cites them. */
export const closedRequestNumbers = async (ids: readonly string[]): Promise<string[]> =>
  (await repository.findByIds(ids))
    .flatMap(({ status, number }) => (status === 'closed' && number !== null ? [number] : []))
    .sort();

/**
 * The signal of every request an order cites, each with its own branch, after the act that ended the
 * order: its record shows how far the order has come. Best-effort, for the act is committed.
 */
export const signalPurchaseRequests = async (ids: readonly string[]): Promise<void> => {
  const docs = await repository.findByIds(ids).catch(() => []);
  for (const doc of docs) signalPurchaseRequest(String(doc._id), String(doc.branchId));
};
