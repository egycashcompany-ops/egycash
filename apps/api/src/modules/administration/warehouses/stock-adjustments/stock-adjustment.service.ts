// The stock adjustment's service (P5 plan §4.2, §7.3): the register, the record and its form, and a draft
// written on one store, changed, submitted, decided, returned for amendment and cancelled.
//
// NOTHING MOVES BEFORE THE LAST APPROVAL, which posts it: the decision and what it moves are written
// together or not at all, so an adjustment is never approved and still to be posted. Until then it holds
// no quantity: what the store has of an item is shown beside the lines that take from it, a submission
// refuses nothing for it, and the approval that settles the chain asks it twice, before anything is
// decided and in the write itself (§7.6).
//
// WHOEVER WRITES IN A STORE'S BRANCH WRITES ITS DRAFTS. Any holder of `.create` that reaches the branch
// edits, cancels and files on a draft that another person began (OD-10 A).
import {
  ADJ_APPROVAL_PENDING,
  ADJ_CANCELLABLE,
  ADJ_CONTENT_EDITABLE,
  ADJ_TAKES_SIGNED_COPY,
  formatAdministrationNumber,
  type AdministrationAvailableActionDto,
  type AdministrationLineUnitDto,
  type AdministrationStockAdjustmentGuardSet,
  type AdministrationStockAdjustmentLineEdit,
  type AdministrationStockAdjustmentPaperDto,
  type AdministrationStockAdjustmentStatus,
  type ApprovalTrailDto,
  type CancelAdministrationStockAdjustment,
  type CreateAdministrationStockAdjustment,
  type DecideAdministrationStockAdjustment,
  type ListAdministrationStockAdjustmentsAwaitingDecisionQuery,
  type ListAdministrationStockAdjustmentsQuery,
  type Paginated,
  type ReturnAdministrationStockAdjustment,
  type SubmitAdministrationStockAdjustment,
  type UpdateAdministrationStockAdjustment,
} from '@ecms/contracts';
import { Types, type ClientSession } from 'mongoose';
import { fileService } from '../../../../platform/files';
import { unitOfWork } from '../../../../platform/kernel/unit-of-work';
import { narrowToBranch } from '../../../../shared/base/branch-scope';
import {
  ForbiddenError,
  NotFoundError,
  StaleDocumentError,
  type AppError,
} from '../../../../shared/errors';
import {
  hasPermission,
  keyReachesBranch,
  scopeSelector,
  type AuthContext,
  type ScopeSelector,
} from '../../../../shared/types';
import { itemCopyOf, itemSnapsOf, unitChangedRefusal, unitsNowOf } from '../../catalog/items/index';
import { administrationPeopleService } from '../../people/index';
import { deciderNameOf, storedEntriesOf } from '../../shared/approval-trail';
import {
  STOCK_ADJUSTMENT_APPROVAL_TYPE,
  approvalNotPending,
  approvalNotYourStep,
  chainForSubmission,
  decideOnChain,
  firstUnsettledRung,
  trailOnChain,
} from '../../shared/approvals';
import { findsBranchOf, grantsOver } from '../../shared/branch-scope';
import { addDaysYmd, cairoDayStart, cairoYmd } from '../../shared/cairo-day';
import { APPROVAL_OVERRIDE } from '../../shared/chain-acts';
import { nextNumber } from '../../shared/counter.model';
import { documentNumberAt, seriesCounterOf } from '../../shared/document-number';
import { shownScan } from '../../shared/file-store';
import { statusesWhere } from '../../shared/lifecycle';
import { assertCurrentVersion, escapeRegExp } from '../../shared/master-data';
import { refuseIf, rejectionReasonRefusal } from '../../shared/refusals';
import { barredFrom, separationOfDutiesRefusal } from '../../shared/separation-of-duties';
import { runAdministrationHook } from '../../shared/test-hooks';
import {
  announceItemsBelowMin,
  ensureStockRows,
  onHandOf,
  postStockLegs,
  signalStock,
  stockReady,
  stockShortageRefusal,
} from '../stock/index';
import { warehouseToFileOn, type FiledWarehouse } from '../warehouses/index';
import {
  stockAdjustmentApprovers,
  stockAdjustmentSubject,
  stockAdjustmentTrail,
  stockAdjustmentUnit,
} from './stock-adjustment-approval';
import {
  auditStockAdjustmentCancelled,
  auditStockAdjustmentCreated,
  auditStockAdjustmentDecided,
  auditStockAdjustmentEdited,
  auditStockAdjustmentReturned,
  auditStockAdjustmentSubmitted,
} from './stock-adjustment-audit';
import {
  announceStockAdjustmentCancelled,
  announceStockAdjustmentPosted,
  announceStockAdjustmentRejected,
  announceStockAdjustmentSubmitted,
} from './stock-adjustment-events';
import {
  notifyApproved,
  notifyAwaitingDecision,
  notifyCancelled,
  notifyRejected,
  notifyReturned,
  notifyStuck,
} from './stock-adjustment-notices';
import { stockAdjustmentPaper } from './stock-adjustment-paper';
import {
  cancelReasonRefusal,
  draftRefusal,
  invalidTransition,
  printRefusal,
  retiredStoreRefusal,
  stockAdjustmentActions,
  stockLegsOf,
  stockSourceOf,
  submissionRefusal,
  takesStockOut,
} from './stock-adjustment-rules';
import {
  type AdministrationStockAdjustmentDoc,
  type AdministrationStockAdjustmentLineSub,
} from './stock-adjustment.model';
import { administrationStockAdjustmentRepository as repository } from './stock-adjustment.repository';

const VIEW = 'administrationStockAdjustment.view';
const CREATE = 'administrationStockAdjustment.create';
const APPROVE = 'administrationStockAdjustment.approve';

/** An id as the database spells it: the contract takes A-F too, and ids compare as strings. */
const canonicalId = (id: string): string => String(new Types.ObjectId(id));

/** The adjustments' yearly counters, each raised outside the transaction that takes a number. */
const ensureSeriesCounter = seriesCounterOf(repository);

/** This Cairo year's adjustment counter, at every boot; each submission makes sure of its own year's. */
export const ensureStockAdjustmentNumberCounter = async (at = new Date()): Promise<void> => {
  await ensureSeriesCounter(documentNumberAt('stockAdjustment', at).series);
};

/** What the record says beside the adjustment itself (P5 plan §6.12). */
export interface StockAdjustmentRecord {
  /** What the store holds now of each item that a line takes out; null once the adjustment has ended. */
  onHand: ReadonlyMap<string, number> | null;
  /** The unit each item is counted in now; null once the adjustment has ended. */
  units: ReadonlyMap<string, AdministrationLineUnitDto> | null;
}

class AdministrationStockAdjustmentService {
  /** The register, newest first, within the reader's `.view` reach. */
  async list(
    query: ListAdministrationStockAdjustmentsQuery,
    ctx: AuthContext,
  ): Promise<Paginated<AdministrationStockAdjustmentDoc>> {
    const filter: Record<string, unknown> = {};
    if (query.status !== undefined) filter.status = { $in: query.status };
    if (query.warehouseId !== undefined) filter.warehouseId = new Types.ObjectId(query.warehouseId);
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

  async get(id: string, ctx: AuthContext): Promise<AdministrationStockAdjustmentDoc> {
    const doc = await this.readable(id, ctx);
    if (doc === null) throw new NotFoundError('stock adjustment not found');
    return doc;
  }

  /**
   * The adjustment as `get` finds it for this reader, or null where it would 404: whoever decides it sees
   * all of it. A write's answer asks it too: a role may hold `.create` without a key that reads, and the
   * answer to a write must not be the read that gate refuses.
   */
  async readable(id: string, ctx: AuthContext): Promise<AdministrationStockAdjustmentDoc | null> {
    for (const key of [VIEW, APPROVE]) {
      if (!hasPermission(ctx, key)) continue;
      const doc = await repository.findById(id, scopeSelector(ctx, key));
      if (doc !== null) return doc;
    }
    return null;
  }

  /** The current round as this reader sees it, or null while the adjustment holds no pin. */
  readonly trailFor = stockAdjustmentTrail;

  /** What this reader may do with the adjustment now (P5 plan §4.4), `trail` being theirs of it. */
  actionsFor(
    doc: AdministrationStockAdjustmentDoc,
    ctx: AuthContext,
    trail: ApprovalTrailDto | null,
  ): AdministrationAvailableActionDto[] {
    return stockAdjustmentActions(doc, {
      userId: ctx.userId,
      ...grantsOver(ctx, String(doc.branchId)),
      loads: (key) => findsBranchOf(ctx, key)(doc.branchId),
      place: trail,
    });
  }

  /**
   * What awaits a decision within the reader's `.approve` reach, the oldest submission first. Not "mine
   * to decide now": whoever stands on a later rung may decide early (ADR-041 decision 3), and the record
   * says who may.
   */
  async awaitingDecision(
    query: ListAdministrationStockAdjustmentsAwaitingDecisionQuery,
    ctx: AuthContext,
  ): Promise<Paginated<AdministrationStockAdjustmentDoc>> {
    return repository.list({
      filter: { status: { $in: statusesWhere(ADJ_APPROVAL_PENDING) } },
      page: query.page,
      pageSize: query.pageSize,
      sortBy: 'submittedAt',
      sortDir: 'asc',
      sortableFields: ['submittedAt'],
      scope: scopeSelector(ctx, APPROVE),
    });
  }

  /** Whom the adjustment waits on now, or null once it waits on nobody (`stock-adjustment-desk.ts`). */
  async awaitedApprovers(id: string): Promise<string[] | null> {
    const doc = await repository.findById(id);
    if (doc === null || !ADJ_APPROVAL_PENDING[doc.status]) return null;
    return (await stockAdjustmentApprovers(doc)) ?? [];
  }

  /**
   * What the record says beside it: until it ends, what is on hand of what its lines take out, and the
   * unit each item is counted in, which may have changed since its line was written.
   */
  async recordOf(doc: AdministrationStockAdjustmentDoc): Promise<StockAdjustmentRecord> {
    if (!ADJ_CANCELLABLE[doc.status]) return { onHand: null, units: null };
    const taken = doc.lines.filter(({ kind }) => takesStockOut(kind)).map(({ itemId }) => itemId);
    const [onHand, items] = await Promise.all([
      taken.length === 0 ? new Map<string, number>() : onHandOf(doc.warehouseId, taken),
      itemSnapsOf(doc.lines.map(({ itemId }) => String(itemId))),
    ]);
    return { onHand, units: unitsNowOf(items) };
  }

  /**
   * Its form (P5 plan §8.1), of one that awaits its decision or is posted, under `.view` alone: whoever
   * only decides it reads the record and prints nothing. It writes nothing, and is neither counted nor
   * audited (OD-59 A).
   */
  async print(id: string, ctx: AuthContext): Promise<AdministrationStockAdjustmentPaperDto> {
    const doc = await repository.findById(id, scopeSelector(ctx, VIEW));
    if (doc === null) throw new NotFoundError('stock adjustment not found');
    if (!ADJ_TAKES_SIGNED_COPY[doc.status]) throw printRefusal();
    return stockAdjustmentPaper(doc);
  }

  /**
   * A draft on a store. The key must reach the store's branch, and the top bar's choice still files it
   * there (ADR-028), as an order's create asks of its creator's.
   */
  async create(
    input: CreateAdministrationStockAdjustment,
    ctx: AuthContext,
  ): Promise<AdministrationStockAdjustmentDoc> {
    const store = await warehouseToFileOn(input.warehouseId);
    if (store === null) throw new NotFoundError('warehouse not found');
    const branchId = String(store.branchId);
    if (!keyReachesBranch(ctx, CREATE, branchId)) {
      throw new ForbiddenError(`${CREATE} does not reach this store's branch`);
    }
    narrowToBranch(scopeSelector(ctx, CREATE), branchId, 'branchId');
    refuseIf(retiredStoreRefusal(store));
    const lines = await this.linesFrom(input.lines, []);

    await repository.ensureCollection();
    const doc = await repository.create(
      {
        status: 'draft',
        warehouseId: store.warehouseId,
        warehouse: store.snap,
        branchId: new Types.ObjectId(branchId),
        branch: store.branch,
        departmentId: store.departmentId,
        notes: input.notes ?? null,
        lines,
      },
      { by: ctx.userId },
    );
    await auditStockAdjustmentCreated(doc);
    return doc;
  }

  /**
   * A draft's edit. The lines it sends are judged whole, as they are named now; lines it leaves out are
   * kept as they are, their items' names alone refreshed. The store is the adjustment's for good, and
   * its copy is refreshed too.
   */
  async update(
    id: string,
    input: UpdateAdministrationStockAdjustment,
    ctx: AuthContext,
  ): Promise<AdministrationStockAdjustmentDoc> {
    const { before, scope } = await this.loadFor(CREATE, ADJ_CONTENT_EDITABLE, id, input, ctx);
    const store = await warehouseToFileOn(String(before.warehouseId));
    if (store === null) throw new NotFoundError('warehouse not found');
    refuseIf(retiredStoreRefusal(store));
    const set: Partial<AdministrationStockAdjustmentDoc> = {
      warehouse: store.snap,
      branch: store.branch,
      lines:
        input.lines === undefined
          ? await this.linesNow(before.lines)
          : await this.linesFrom(input.lines, before.lines),
    };
    if (input.notes !== undefined) set.notes = input.notes;

    await repository.ensureCollection();
    const updated = await repository.updateById(id, set, {
      by: ctx.userId,
      version: input.version,
      scope,
    });
    await auditStockAdjustmentEdited(before, updated);
    return updated;
  }

  /**
   * A draft sent to its chain (row 2; §4.2): judged whole again, then numbered and its chain pinned, both
   * or neither. A returned one keeps its number and its business date. It is filed as its store now
   * stands: the department its Unit is read from, and whoever keeps the store, whose name its paper
   * prints. A line's copy of its item is left as the draft's last save made it, in the unit the item is
   * counted in: one that changes after this is said beside the line, and refused as it is posted.
   *
   * The chain is read before the write: an edit of it that lands meanwhile applies to the next
   * submission.
   */
  async submit(
    id: string,
    input: SubmitAdministrationStockAdjustment,
    ctx: AuthContext,
  ): Promise<AdministrationStockAdjustmentDoc> {
    const { before, scope } = await this.loadFor(CREATE, ADJ_CONTENT_EDITABLE, id, input, ctx);
    // One instant for the stamp and for the number's year (OD-57 A).
    const submittedAt = new Date();
    const store = await this.toSubmit(before);
    const { departmentId, responsibleEmployeeId: keeperEmployeeId } = store;
    const { pin, approvers } = await chainForSubmission(
      STOCK_ADJUSTMENT_APPROVAL_TYPE,
      await stockAdjustmentUnit({ branchId: before.branchId, departmentId }),
      barredFrom({ ...before, submittedBy: ctx.userId }, 'decide'),
    );
    const content: Partial<AdministrationStockAdjustmentDoc> = {
      status: 'pendingApproval',
      warehouse: store.snap,
      branch: store.branch,
      departmentId,
      keeperEmployeeId,
      keeperName: await administrationPeopleService.nameOfKeeper(keeperEmployeeId),
      approvalRequestType: STOCK_ADJUSTMENT_APPROVAL_TYPE,
      approvalWorkflowId: new Types.ObjectId(pin.workflowId),
      approvalChainShape: [...pin.steps],
      submittedAt,
      submittedBy: new Types.ObjectId(ctx.userId),
      submittedByName: deciderNameOf(ctx),
    };
    const numbering =
      before.number === null ? documentNumberAt('stockAdjustment', submittedAt) : null;

    await repository.ensureCollection();
    if (numbering !== null) await ensureSeriesCounter(numbering.series);
    await runAdministrationHook('stockAdjustment.submit.beforeWrite');
    const after = await unitOfWork(async (session) => {
      const numbered: Partial<AdministrationStockAdjustmentDoc> = {};
      if (numbering !== null) {
        const { kind, year, key } = numbering.series;
        numbered.number = formatAdministrationNumber(kind, year, await nextNumber(key, session));
        numbered.businessDate = numbering.businessDate;
      }
      const after = await repository.moveStatus(
        id,
        { version: input.version, from: ADJ_CONTENT_EDITABLE },
        { ...content, ...numbered },
        ctx.userId,
        scope,
        session,
      );
      if (after === null) throw await this.moveMiss(id, ADJ_CONTENT_EDITABLE, scope);
      return after;
    });
    await auditStockAdjustmentSubmitted(before, after);
    await notifyAwaitingDecision(after, approvers);
    await announceStockAdjustmentSubmitted(after);
    return after;
  }

  /**
   * One decision on the rung the engine gives the caller (rows 3 and 4; ADR-041). The engine is asked once,
   * before any write, and writes nothing. Its answer says what is written: a rejection and a rung that does
   * not settle are the adjustment's own; the approval that settles the chain is the posting.
   */
  async decide(
    id: string,
    input: DecideAdministrationStockAdjustment,
    ctx: AuthContext,
  ): Promise<AdministrationStockAdjustmentDoc> {
    const { before, scope } = await this.loadOnChain(id, input, ctx);
    refuseIf(separationOfDutiesRefusal(before, ctx.userId, 'decide'));
    refuseIf(rejectionReasonRefusal(input));
    const { decision: word, comment } = input;
    const subject = await stockAdjustmentSubject(before);
    const decision = await decideOnChain(subject, ctx, { decision: word, comment }, before.status);

    await repository.ensureCollection();
    const entries = storedEntriesOf(before, decision, deciderNameOf(ctx));
    const by = new Types.ObjectId(ctx.userId);
    const append = async (
      set: Partial<AdministrationStockAdjustmentDoc>,
      session?: ClientSession,
    ): Promise<AdministrationStockAdjustmentDoc> => {
      const read = { version: input.version, entries: before.approvalSteps.length };
      const after = await repository.appendDecision(
        id,
        read,
        { set, entries },
        ctx.userId,
        scope,
        session,
      );
      if (after !== null) return after;
      throw await this.moveMiss(id, ADJ_APPROVAL_PENDING, scope, approvalNotPending);
    };
    if (decision.status === 'approved') {
      return this.post(before, by, append, { ...decision, comment }, () =>
        this.loadOnChain(id, input, ctx),
      );
    }

    await runAdministrationHook('stockAdjustment.decide.beforeWrite');
    const after = await append(
      decision.status === 'rejected'
        ? {
            status: 'rejected',
            rejectedAt: decision.entries.at(-1)?.decidedAt ?? new Date(),
            rejectedByUserId: by,
          }
        : {},
    );
    await auditStockAdjustmentDecided(before, after, { ...decision, comment });
    if (after.status === 'rejected') {
      await notifyRejected(after);
      await announceStockAdjustmentRejected(after);
    } else {
      await this.tellNextRung(after);
    }
    return after;
  }

  /**
   * What follows a rung that leaves another to come, after its commit: the next one's approvers, or,
   * with nobody left to decide it, those who may step in. A failed read of who to tell tells nobody:
   * the decision stands.
   */
  private async tellNextRung(doc: AdministrationStockAdjustmentDoc): Promise<void> {
    const approvers = await stockAdjustmentApprovers(doc).catch(() => null);
    if (approvers === null) return;
    if (approvers.length > 0) {
      await notifyAwaitingDecision(doc, approvers);
      return;
    }
    const firstUnsettled = firstUnsettledRung(doc.approvalSteps);
    await notifyStuck(doc, { firstUnsettled, cairoDay: cairoYmd(new Date()) });
  }

  /**
   * The approval that settles the chain, with what it moves, in one transaction (§7.3 row 3; ADR-050).
   * What is on hand is asked first, so that an approver is told of a short line before anything is
   * decided; the write asks it again and is the guard. Whatever the ledger refuses undoes the decision
   * with it: the adjustment waits as it did, at the same version, and nothing is on record. A short line
   * is told of only while the adjustment still `waits`: another's approval of it, landed since it was
   * read, may be what took the stock.
   *
   * The attempt's one instant, read inside it, is both `postedAt` and its movements' `at` (OD-74 A).
   */
  private async post(
    before: AdministrationStockAdjustmentDoc,
    by: Types.ObjectId,
    append: (
      set: Partial<AdministrationStockAdjustmentDoc>,
      session: ClientSession,
    ) => Promise<AdministrationStockAdjustmentDoc>,
    decision: Parameters<typeof auditStockAdjustmentDecided>[2],
    waits: () => Promise<unknown>,
  ): Promise<AdministrationStockAdjustmentDoc> {
    const legs = stockLegsOf(before);
    const short = await stockShortageRefusal(legs);
    if (short !== null) {
      await waits();
      throw short;
    }

    await stockReady();
    await ensureStockRows(
      legs.map(({ warehouseId, itemId }) => ({
        warehouseId: String(warehouseId),
        itemId: String(itemId),
      })),
    );
    await runAdministrationHook('stockAdjustment.decide.beforeWrite');
    const source = stockSourceOf(before);
    const { after, moved } = await unitOfWork(async (session) => {
      const at = new Date();
      const posted = await append({ status: 'posted', postedAt: at, postedByUserId: by }, session);
      return {
        after: posted,
        moved: await postStockLegs(legs, source, { at, byUserId: by }, session),
      };
    });
    await auditStockAdjustmentDecided(before, after, decision);
    for (const branchId of moved.branches) signalStock(branchId);
    await notifyApproved(after);
    await announceStockAdjustmentPosted(after);
    const { warehouseId, warehouse, branchId } = after;
    await announceItemsBelowMin(
      { warehouseId, code: warehouse.code, branchId },
      source,
      moved.crossed,
    );
    return after;
  }

  /**
   * A return for amendment (row 5; OD-72 B): a draft again under its number, its round archived and its
   * pin cleared for the next submission to pick anew. Asked of whoever may decide it now, or step in. Its
   * submission's stamp is kept, by which a signed copy is judged to be older than the next one.
   */
  async returnForAmendment(
    id: string,
    input: ReturnAdministrationStockAdjustment,
    ctx: AuthContext,
  ): Promise<AdministrationStockAdjustmentDoc> {
    const { before, scope } = await this.loadOnChain(id, input, ctx);
    refuseIf(separationOfDutiesRefusal(before, ctx.userId, 'return'));
    const trail = await trailOnChain(await stockAdjustmentSubject(before), ctx);
    if (!trail.viewerMayDecide && !trail.viewerMayOverride) throw approvalNotYourStep();

    const at = new Date();
    const round = before.approvalRounds.length + 1;
    await repository.ensureCollection();
    await runAdministrationHook('stockAdjustment.return.beforeWrite');
    const after = await repository.archiveRound(
      id,
      { version: input.version, entries: before.approvalSteps.length },
      {
        set: {
          status: 'draft',
          approvalRequestType: null,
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
    if (after === null) {
      throw await this.moveMiss(id, ADJ_APPROVAL_PENDING, scope, approvalNotPending);
    }
    await auditStockAdjustmentReturned(before, after, { reason: input.reason, round });
    await notifyReturned(after);
    return after;
  }

  /**
   * A cancel, final (rows 6 and 7). It moves nothing: an adjustment touches the stock only as it is
   * posted. One that awaited its decision keeps its round, to be read; and it alone is told, to whom it
   * waited on, and is an event.
   */
  async cancel(
    id: string,
    input: CancelAdministrationStockAdjustment,
    ctx: AuthContext,
  ): Promise<AdministrationStockAdjustmentDoc> {
    const { before, scope } = await this.loadFor(CREATE, ADJ_CANCELLABLE, id, input, ctx);
    refuseIf(cancelReasonRefusal(before, input.reason));

    const set = {
      status: 'cancelled',
      cancelledAt: new Date(),
      cancelledByUserId: new Types.ObjectId(ctx.userId),
      cancelReason: input.reason ?? null,
    } as const;
    await repository.ensureCollection();
    await runAdministrationHook('stockAdjustment.cancel.beforeWrite');
    const after = await repository.moveStatus(
      id,
      { version: input.version, from: ADJ_CANCELLABLE },
      set,
      ctx.userId,
      scope,
    );
    if (after === null) throw await this.moveMiss(id, ADJ_CANCELLABLE, scope);
    await auditStockAdjustmentCancelled(before, after);
    if (ADJ_APPROVAL_PENDING[before.status]) {
      await notifyCancelled(after, (await stockAdjustmentApprovers(after).catch(() => null)) ?? []);
      await announceStockAdjustmentCancelled(after);
    }
    return after;
  }

  /**
   * The adjustment a decision or a return is asked of: under `.approve`'s scope, then the override's, for
   * a rung may be held below the branch, so neither key is asked to write to it (§4.2, step 2). Then
   * whether it waits on a decision, and its version.
   */
  private async loadOnChain(
    id: string,
    { version }: { version: number },
    ctx: AuthContext,
  ): Promise<{ before: AdministrationStockAdjustmentDoc; scope: ScopeSelector }> {
    for (const key of [APPROVE, APPROVAL_OVERRIDE]) {
      if (!hasPermission(ctx, key)) continue;
      const scope = scopeSelector(ctx, key);
      const before = await repository.findById(id, scope);
      if (before === null) continue;
      if (!ADJ_APPROVAL_PENDING[before.status]) throw approvalNotPending(before.status);
      assertCurrentVersion(before, version);
      return { before, scope };
    }
    throw new NotFoundError('stock adjustment not found');
  }

  /**
   * The adjustment an act of `key` writes, from one of the statuses in `from`, held to the plan's order
   * (§4.2): 404, 403, 422, 409. Its files are judged by it too (`stock-adjustment-files.ts`), its
   * evidence but for the version, which the list's own flow holds.
   */
  async loadFor(
    key: string,
    from: AdministrationStockAdjustmentGuardSet,
    id: string,
    input: { version?: number },
    ctx: AuthContext,
  ): Promise<{ before: AdministrationStockAdjustmentDoc; scope: ScopeSelector }> {
    const scope = scopeSelector(ctx, key);
    const before = await repository.findById(id, scope);
    if (before === null) throw new NotFoundError('stock adjustment not found');
    if (!keyReachesBranch(ctx, key, String(before.branchId))) {
      throw new ForbiddenError(`${key} does not reach this stock adjustment's branch`);
    }
    if (!from[before.status]) throw invalidTransition(before.status);
    if (input.version !== undefined) assertCurrentVersion(before, input.version);
    return { before, scope };
  }

  /**
   * Why an act's write matched nothing, read from the adjustment as it stands: 404, then 422 once its
   * status no longer defines the act, in the act's own words, else 409.
   */
  private async moveMiss(
    id: string,
    from: AdministrationStockAdjustmentGuardSet,
    scope: ScopeSelector,
    ended: (status: AdministrationStockAdjustmentStatus) => AppError = invalidTransition,
  ): Promise<AppError> {
    const current = await repository.findById(id, scope);
    if (current === null) return new NotFoundError('stock adjustment not found');
    return from[current.status] ? new StaleDocumentError() : ended(current.status);
  }

  /**
   * What a submission is judged on: the store as it stands, which it is filed as, and the draft's own
   * rules, over its items and its files as they are now. The files' states are read of themselves, since
   * whoever submits it need not hold the key that opens them.
   */
  private async toSubmit({
    warehouseId,
    lines,
    attachments,
  }: AdministrationStockAdjustmentDoc): Promise<FiledWarehouse> {
    const fileIds = attachments.map(({ fileId }) => String(fileId));
    const [store, items, states] = await Promise.all([
      warehouseToFileOn(String(warehouseId)),
      itemSnapsOf(lines.map(({ itemId }) => String(itemId))),
      fileService.statesOf(fileIds),
    ]);
    if (store === null) throw new NotFoundError('warehouse not found');
    refuseIf(retiredStoreRefusal(store));
    refuseIf(
      submissionRefusal(
        lines.map(({ kind, reasonCode, reason, itemId, unitId }) => {
          const named = items.get(String(itemId));
          return {
            kind,
            reasonCode,
            reason,
            stockTracked: named?.snap.stockTracked === true,
            unitChanged: named !== undefined && !named.item.unitId.equals(unitId),
          };
        }),
        fileIds.map((fileId) => shownScan(states.get(fileId))),
      ),
    );
    return store;
  }

  /**
   * The lines a create or an edit sends, judged together, each with its item copied. A line keeps the id
   * it is sent with. `stored` are the draft's lines, whose ids may be kept, and the unit with them: a
   * quantity stands in the unit its writer was shown (`itemCopyOf`).
   *
   * A retired item may be named: what is left of it in a store must still be put right (OD-70 A).
   */
  private async linesFrom(
    sent: readonly AdministrationStockAdjustmentLineEdit[],
    stored: readonly AdministrationStockAdjustmentLineSub[],
  ): Promise<AdministrationStockAdjustmentLineSub[]> {
    const items = await itemSnapsOf(sent.map(({ itemId }) => itemId));
    const wanted = sent.map((line, i) => {
      const named = items.get(canonicalId(line.itemId));
      if (named === undefined) throw new NotFoundError(`lines[${String(i)}]: item not found`);
      return {
        ...line,
        lineId: line.lineId === undefined ? undefined : canonicalId(line.lineId),
        named,
      };
    });
    refuseIf(
      draftRefusal(
        wanted.map(({ lineId, named }) => ({ lineId, stockTracked: named.snap.stockTracked })),
        new Set(stored.map(({ _id }) => String(_id))),
      ),
    );
    const outdated: number[] = [];
    const lines = wanted.map(({ lineId, unitId, named, ...line }, i) => {
      const kept = stored.find(({ _id }) => String(_id) === lineId);
      const copy = itemCopyOf(named, unitId, kept);
      if (copy === null) {
        outdated.push(i);
        return null;
      }
      const { kind, qty, reasonCode, reason = null, notes = null } = line;
      return { _id: new Types.ObjectId(lineId), kind, ...copy, qty, reasonCode, reason, notes };
    });
    refuseIf(unitChangedRefusal(outdated));
    return lines.filter((line) => line !== null);
  }

  /** A draft's lines as they stand, each with its item as it is called now, in the unit it was written in. */
  private async linesNow(
    stored: readonly AdministrationStockAdjustmentLineSub[],
  ): Promise<AdministrationStockAdjustmentLineSub[]> {
    const items = await itemSnapsOf(stored.map(({ itemId }) => String(itemId)));
    return stored.map((line) => {
      const named = items.get(String(line.itemId));
      return named === undefined ? line : { ...line, ...itemCopyOf(named, line.unitId, line) };
    });
  }
}

export const administrationStockAdjustmentService = new AdministrationStockAdjustmentService();
