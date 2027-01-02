// Stock issues (P6 plan §7.1–§7.3, §7.6): the register, the record, and a draft written on one approved request,
// changed, posted or cancelled. The repository and the audit belong to this feature alone. It reads the request,
// the stores and the people through their own indexes, and hands none of its own back: what the request asks of
// it is registered (`stock-issue-request-answer.ts`), and what a stock return reads of an issue is
// `stock-issue-returning.ts`'s.
//
// A DRAFT MOVES NOTHING AND HOLDS NOTHING. Several may stand on one request, and a line on two of them, for
// each store window is its own: what is left is asked of the request whenever lines are saved, and again by the
// posting.
//
// THE POSTING IS THE HAND-OVER. In one act the goods leave the balance and are counted on their request, which
// closes when nothing of it is left to issue. Nothing takes it back: goods that come back are a return's.
//
// Who may write one is a question of its STORE: the key reaches a whole branch, and the request it answers is
// read whatever department asked.
import { Types, type ClientSession } from 'mongoose';
import {
  MR_ISSUABLE,
  POSTING_CONTENT_EDITABLE,
  POSTING_IS_POSTED,
  formatAdministrationNumber,
  type AdministrationAvailableActionDto,
  type AdministrationStockIssuePaperDto,
  type AdministrationLineUnitDto,
  type AdministrationPostingGuardSet,
  type AdministrationStockIssueDraftRefDto,
  type AdministrationStockIssueReturnDto,
  type CancelAdministrationStockDocument,
  type CreateAdministrationStockIssue,
  type ListAdministrationStockIssuesQuery,
  type Paginated,
  type PostAdministrationStockDocument,
  type UpdateAdministrationStockIssue,
} from '@ecms/contracts';
import { directoryProfileService, type DirectoryEmployee } from '../../../../platform/directory';
import { unitOfWork } from '../../../../platform/kernel/unit-of-work';
import { narrowToBranch } from '../../../../shared/base/branch-scope';
import {
  ForbiddenError,
  InternalError,
  NotFoundError,
  StaleDocumentError,
  type AppError,
} from '../../../../shared/errors';
import {
  keyReachesBranch,
  scopeSelector,
  type AuthContext,
  type ScopeSelector,
} from '../../../../shared/types';
import { itemSnapsOf, unitsNowOf } from '../../catalog/items/index';
import { administrationPeopleService, peopleScopesOf, personCopied } from '../../people/index';
import { deciderNameOf } from '../../shared/approval-trail';
import { findsBranchOf, grantsOver } from '../../shared/branch-scope';
import { addDaysYmd, cairoDayStart } from '../../shared/cairo-day';
import { nextNumber } from '../../shared/counter.model';
import { documentNumberAt, seriesCounterOf } from '../../shared/document-number';
import { draftRefOf } from '../../shared/draft-refs';
import { assertCurrentVersion, escapeRegExp } from '../../shared/master-data';
import { refuseIf } from '../../shared/refusals';
import { runAdministrationHook } from '../../shared/test-hooks';
import {
  announceMaterialRequestClosed,
  auditMaterialRequestIssued,
  issueMaterialRequestLines,
  issuingProblems,
  leftToIssueOf,
  materialRequestForIssue,
  materialRequestsReady,
  notifyIssued,
} from '../material-requests/index';
import {
  announceItemsBelowMin,
  ensureStockRows,
  onHandOf,
  postStockLegs,
  signalStock,
  stockReady,
  stockShortageRefusal,
} from '../stock/index';
import { warehouseToFileOn } from '../warehouses/index';
import {
  auditStockIssueCancelled,
  auditStockIssueCreated,
  auditStockIssueEdited,
  auditStockIssuePosted,
  auditStockIssuePrinted,
} from './stock-issue-audit';
import { announceStockIssuePosted } from './stock-issue-events';
import { CREATE, PRINT, RETURN_VIEW, VIEW } from './stock-issue-lifecycle';
import { stockIssuePaper } from './stock-issue-paper';
import { stockIssueReturnsOf } from './stock-issue-returns';
import {
  draftRefusal,
  goingOut,
  invalidTransition,
  issueLegsOf,
  issueSourceOf,
  linesFrom,
  postingRefusal,
  printRefusal,
  printsAs,
  recipientRefusal,
  requestFactsOf,
  returnOf,
  returnableOf,
  stockIssueActions,
} from './stock-issue-rules';
import { type AdministrationStockIssueDoc } from './stock-issue.model';
import { administrationStockIssueRepository as repository } from './stock-issue.repository';

/** The issues' yearly counters, each raised outside the transaction that takes a number. */
const ensureSeriesCounter = seriesCounterOf(repository);

/** This Cairo year's issue counter, at every boot; each posting makes sure of its own year's. */
export const ensureStockIssueNumberCounter = async (at = new Date()): Promise<void> => {
  await ensureSeriesCounter(documentNumberAt('stockIssue', at).series);
};

/**
 * What the record says beside the issue: of a draft, as its request and the store stand now; of a posted one,
 * what came back of it; of one cancelled, nothing.
 */
export interface StockIssueRecord {
  /** Whether its request takes it now. */
  issuable: boolean | null;
  /** What is left to issue of each line of the request, by that line's id. */
  left: ReadonlyMap<string, number> | null;
  /** What the store holds of each item, for whoever may edit the draft; an item with no row is absent. */
  onHand: ReadonlyMap<string, number> | null;
  /** The unit each item is counted in now. */
  units: ReadonlyMap<string, AdministrationLineUnitDto> | null;
  otherDrafts: AdministrationStockIssueDraftRefDto[];
  /** Of a posted one: what may still come back of each line, by its id. */
  returnable: ReadonlyMap<string, number> | null;
  returns: AdministrationStockIssueReturnDto[];
}

/** A cancelled issue's: what it holds is what was. */
const ENDED: StockIssueRecord = {
  issuable: null,
  left: null,
  onHand: null,
  units: null,
  otherDrafts: [],
  returnable: null,
  returns: [],
};

type RecipientCopy = Pick<
  AdministrationStockIssueDoc,
  'recipientEmployeeId' | 'recipientName' | 'recipient'
>;

/** Whoever takes the goods, as HR has them now: 404 when nobody. */
const recipientNow = async (employeeId: string): Promise<DirectoryEmployee> => {
  const person = await administrationPeopleService.find(employeeId);
  if (person === null) throw new NotFoundError('employee not found');
  return person;
};

/** What the issue keeps of them: who, and how HR calls and places them. */
const recipientCopied = async (person: DirectoryEmployee): Promise<RecipientCopy> => {
  const { name, snap } = await personCopied(person);
  return {
    recipientEmployeeId: new Types.ObjectId(person.employeeId),
    recipientName: name,
    recipient: snap,
  };
};

class AdministrationStockIssueService {
  /** The register, newest first, within the reader's `.view` reach; a day asked for is of the posting. */
  async list(
    query: ListAdministrationStockIssuesQuery,
    ctx: AuthContext,
  ): Promise<Paginated<AdministrationStockIssueDoc>> {
    const filter: Record<string, unknown> = {};
    if (query.status !== undefined) filter.status = { $in: query.status };
    for (const [field, id] of [
      ['warehouseId', query.warehouseId],
      ['materialRequestId', query.materialRequestId],
      ['recipientEmployeeId', query.recipientEmployeeId],
      ['lines.itemId', query.itemId],
    ] as const) {
      if (id !== undefined) filter[field] = new Types.ObjectId(id);
    }
    if (query.departmentIds !== undefined) {
      filter['department.departmentId'] = {
        $in: query.departmentIds.map((id) => new Types.ObjectId(id)),
      };
    }
    if (query.from !== undefined || query.to !== undefined) {
      filter.postedAt = {
        ...(query.from === undefined ? {} : { $gte: cairoDayStart(query.from) }),
        ...(query.to === undefined ? {} : { $lt: cairoDayStart(addDaysYmd(query.to, 1)) }),
      };
    }
    // The start of either number the paper in hand may say, as typed, without regard to case.
    if (query.search !== undefined && query.search !== '') {
      const start = new RegExp(`^${escapeRegExp(query.search)}`, 'i');
      filter.$or = [{ number: start }, { materialRequestNumber: start }];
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

  async get(id: string, ctx: AuthContext): Promise<AdministrationStockIssueDoc> {
    const doc = await this.readable(id, ctx);
    if (doc === null) throw new NotFoundError('stock issue not found');
    return doc;
  }

  /**
   * The issue as `get` finds it for this reader, or null where it would 404. A write's answer asks it too: a
   * role may hold `.create` without `.view`, and the answer to a write must not be the read that gate
   * refuses. A key not held selects `own`, which reads no issue.
   */
  async readable(id: string, ctx: AuthContext): Promise<AdministrationStockIssueDoc | null> {
    return repository.findById(id, scopeSelector(ctx, VIEW));
  }

  /** What this reader may do with the issue now (P6 plan §4.4), its request as the record just read it. */
  actionsFor(
    doc: AdministrationStockIssueDoc,
    { issuable }: Pick<StockIssueRecord, 'issuable'>,
    ctx: AuthContext,
  ): AdministrationAvailableActionDto[] {
    return stockIssueActions(doc, issuable, grantsOver(ctx, String(doc.branchId)));
  }

  /**
   * What the record says beside the issue (P6 plan §6.6). Of a draft: whether its request takes it now, what
   * is left of each line there, the unit each item is counted in now, and the other drafts of the request;
   * and what the store holds of each item, which is the stock's to tell, to whoever may edit the draft alone
   * (§1.3 item 8). Once the issue has ended nothing of that is said, and of a posted one what may still come
   * back, and the returns posted of it, whichever of them this reader may open.
   */
  async recordOf(doc: AdministrationStockIssueDoc, ctx: AuthContext): Promise<StockIssueRecord> {
    if (POSTING_IS_POSTED[doc.status]) {
      const opens = findsBranchOf(ctx, RETURN_VIEW);
      const returns = await stockIssueReturnsOf(String(doc._id));
      return {
        ...ENDED,
        returnable: returnableOf(doc),
        returns: returns.map((ref) => returnOf(ref, opens(ref.branchId))),
      };
    }
    if (!POSTING_CONTENT_EDITABLE[doc.status]) return ENDED;
    const requestId = String(doc.materialRequestId);
    const { holds, reaches } = grantsOver(ctx, String(doc.branchId));
    const itemIds = doc.lines.map(({ itemId }) => itemId);
    const [request, items, drafts, onHand] = await Promise.all([
      materialRequestForIssue(requestId),
      itemSnapsOf(itemIds.map(String)),
      repository.draftsOn(requestId),
      holds(CREATE) && reaches(CREATE) ? onHandOf(doc.warehouseId, itemIds) : null,
    ]);
    const others = drafts.filter((draft) => !draft._id.equals(doc._id));
    const writers = await directoryProfileService.resolve(
      others.map(({ createdBy }) => String(createdBy)),
    );
    return {
      issuable: request !== null && MR_ISSUABLE[request.status],
      left: request === null ? new Map() : leftToIssueOf(request),
      onHand,
      units: unitsNowOf(items),
      otherDrafts: others.map((draft) => draftRefOf(draft, writers)),
      returnable: null,
      returns: [],
    };
  }

  /**
   * A draft on an approved request (P6 plan §4.2). The request is found by whoever writes issues in its
   * store's branch, whatever department asked; that branch is then held to the top bar's choice (ADR-028),
   * which could not be told from a request out of reach if both were asked at once. The store and the
   * department are the request's. A store that has retired since is not refused here: its posting is.
   */
  async create(
    input: CreateAdministrationStockIssue,
    ctx: AuthContext,
  ): Promise<AdministrationStockIssueDoc> {
    const request = await materialRequestForIssue(input.materialRequestId);
    if (request === null) throw new NotFoundError('material request not found');
    const branchId = String(request.branchId);
    if (!keyReachesBranch(ctx, CREATE, branchId)) {
      throw new NotFoundError('material request not found');
    }
    narrowToBranch(scopeSelector(ctx, CREATE), branchId, 'branchId');
    refuseIf(draftRefusal(issuingProblems(request, [])));
    const recipient = await this.recipientNamed(input.recipientEmployeeId, ctx);
    refuseIf(draftRefusal(issuingProblems(request, input.lines)));
    const store = await warehouseToFileOn(String(request.warehouseId));
    if (store === null) throw new NotFoundError('warehouse not found');

    await repository.ensureCollection();
    const doc = await repository.create(
      {
        status: 'draft',
        warehouseId: store.warehouseId,
        warehouse: store.snap,
        branchId: new Types.ObjectId(branchId),
        branch: store.branch,
        ...requestFactsOf(request),
        ...recipient,
        notes: input.notes ?? null,
        lines: linesFrom(request, input.lines, []),
      },
      { by: ctx.userId },
    );
    await auditStockIssueCreated(doc);
    return doc;
  }

  /**
   * A draft's edit, on a request that still gives out. The lines it sends are judged whole, as a create's;
   * lines it leaves out are kept as they are, and judged again by the posting alone. The request and the
   * store are the issue's for good, and the store's copy is refreshed. A refusal of what the request gives is
   * thrown only of a draft that still stands: one posted meanwhile says that, and never that its own twin
   * took what was left.
   */
  async update(
    id: string,
    input: UpdateAdministrationStockIssue,
    ctx: AuthContext,
  ): Promise<AdministrationStockIssueDoc> {
    const standing = () => this.loadFor(CREATE, POSTING_CONTENT_EDITABLE, id, input, ctx);
    const { before, scope } = await standing();
    const store = await warehouseToFileOn(String(before.warehouseId));
    if (store === null) throw new NotFoundError('warehouse not found');
    const request = await materialRequestForIssue(String(before.materialRequestId));
    if (request === null) throw new NotFoundError('material request not found');
    const judge = async (lines: CreateAdministrationStockIssue['lines']): Promise<void> => {
      const refused = draftRefusal(issuingProblems(request, lines));
      if (refused === null) return;
      await standing();
      throw refused;
    };
    await judge([]);
    const recipient =
      input.recipientEmployeeId === undefined
        ? {}
        : await this.recipientNamed(input.recipientEmployeeId, ctx, before);
    if (input.lines !== undefined) await judge(input.lines);
    const set: Partial<AdministrationStockIssueDoc> = {
      warehouse: store.snap,
      branch: store.branch,
      ...recipient,
    };
    if (input.lines !== undefined) set.lines = linesFrom(request, input.lines, before.lines);
    if (input.notes !== undefined) set.notes = input.notes;

    await repository.ensureCollection();
    const updated = await repository.updateById(id, set, {
      by: ctx.userId,
      version: input.version,
      scope,
    });
    await auditStockIssueEdited(before, updated);
    return updated;
  }

  /**
   * The posting: the goods are handed over (P6 plan §7.6). What the draft is refused for now is said before the
   * transaction, each rule only of a draft that still stands, so that a second press is told that it was posted.
   * Then, all of it or none: the number, the issue posted, each line counted on its request, which closes when
   * nothing of it is left, and a movement out for every line. Whoever asked is told, and last, of the items that
   * it took down to their minimum, whoever listens for that.
   */
  async post(
    id: string,
    input: PostAdministrationStockDocument,
    ctx: AuthContext,
  ): Promise<AdministrationStockIssueDoc> {
    const standing = () => this.loadFor(CREATE, POSTING_CONTENT_EDITABLE, id, input, ctx);
    const { before, scope } = await standing();
    const legs = issueLegsOf(before);
    const person = await recipientNow(String(before.recipientEmployeeId));
    const refused =
      recipientRefusal(person) ??
      (await this.refusalOf(before)) ??
      (await stockShortageRefusal(legs));
    if (refused !== null) {
      await standing();
      throw refused;
    }

    await repository.ensureCollection();
    await materialRequestsReady();
    const store = await warehouseToFileOn(String(before.warehouseId));
    if (store === null) throw new NotFoundError('warehouse not found');
    const { responsibleEmployeeId: keeperEmployeeId } = store;
    const keeperName = await administrationPeopleService.nameOfKeeper(keeperEmployeeId);
    const recipient = await recipientCopied(person);
    const { businessDate, series } = documentNumberAt('stockIssue', new Date());
    await ensureSeriesCounter(series);
    await stockReady();
    await ensureStockRows(
      legs.map(({ warehouseId, itemId }) => ({
        warehouseId: String(warehouseId),
        itemId: String(itemId),
      })),
    );
    const by = new Types.ObjectId(ctx.userId);
    await runAdministrationHook('stockIssue.post.beforeWrite');
    const { after, issued, moved } = await unitOfWork(async (session) => {
      const at = new Date();
      const seq = await nextNumber(series.key, session);
      const posted = await repository.moveStatus(
        id,
        { version: input.version, from: POSTING_CONTENT_EDITABLE },
        {
          status: 'posted',
          number: formatAdministrationNumber(series.kind, series.year, seq),
          businessDate,
          ...recipient,
          postedAt: at,
          postedByUserId: by,
          postedByName: deciderNameOf(ctx),
          keeperEmployeeId,
          keeperName,
        },
        ctx.userId,
        scope,
        session,
      );
      if (posted === null) throw await this.moveMiss(id, POSTING_CONTENT_EDITABLE, scope);
      const materialRequestId = String(posted.materialRequestId);
      const issued = await issueMaterialRequestLines(
        { materialRequestId, warehouseId: posted.warehouseId, lines: goingOut(posted.lines) },
        { userId: ctx.userId, at },
        session,
      );
      if (issued === null) {
        throw (
          (await this.refusalOf(posted, session)) ??
          new InternalError(
            new Error(
              `material request ${materialRequestId} refused an issue that it has room for`,
            ),
          )
        );
      }
      const moved = await postStockLegs(legs, issueSourceOf(posted), { at, byUserId: by }, session);
      return { after: posted, issued, moved };
    });

    const source = issueSourceOf(after);
    await auditStockIssuePosted(before, after, issued.request);
    await auditMaterialRequestIssued(issued, {
      id: String(source.docId),
      number: source.docNumber,
    });
    for (const branchId of moved.branches) signalStock(branchId);
    await notifyIssued(issued.request);
    if (issued.closed) await announceMaterialRequestClosed(issued.request);
    await announceStockIssuePosted(after);
    const { warehouseId, warehouse, branchId } = after;
    await announceItemsBelowMin(
      { warehouseId, code: warehouse.code, branchId },
      source,
      moved.crossed,
    );
    return after;
  }

  /**
   * A draft's cancel, final, whatever became of its request: a request is not cancelled while a draft stands
   * on it, so this is how it is let go. It has moved nothing and told nobody, so it gives no reason.
   */
  async cancel(
    id: string,
    input: CancelAdministrationStockDocument,
    ctx: AuthContext,
  ): Promise<AdministrationStockIssueDoc> {
    const { before, scope } = await this.loadFor(CREATE, POSTING_CONTENT_EDITABLE, id, input, ctx);

    await repository.ensureCollection();
    const after = await repository.moveStatus(
      id,
      { version: input.version, from: POSTING_CONTENT_EDITABLE },
      {
        status: 'cancelled',
        cancelledAt: new Date(),
        cancelledByUserId: new Types.ObjectId(ctx.userId),
      },
      ctx.userId,
      scope,
    );
    if (after === null) throw await this.moveMiss(id, POSTING_CONTENT_EDITABLE, scope);
    await auditStockIssueCancelled(before, after);
    return after;
  }

  /**
   * Its paper (P6 plan §8): a preview of a draft, which writes nothing; the paper of record once it is
   * posted, each print counted and audited; 422 `notAvailable` of a cancelled one.
   */
  async print(id: string, ctx: AuthContext): Promise<AdministrationStockIssuePaperDto> {
    const { before, scope } = await this.reached(PRINT, id, ctx);
    const kind = printsAs(before.status);
    if (kind === null) throw printRefusal();
    if (kind === 'preview') return stockIssuePaper(before, null);
    await repository.ensureCollection();
    await runAdministrationHook('stockIssue.print.beforeWrite');
    const printed = await repository.recordPrint(id, new Date(), scope);
    // Nothing leaves `posted`, so a miss is an issue no longer there.
    if (printed === null) throw new NotFoundError('stock issue not found');
    await auditStockIssuePrinted(printed);
    return stockIssuePaper(printed, printed.printCount);
  }

  /**
   * Whoever a save names to take the goods, as HR has them now (P6 plan §1.3 item 9): 404 when nobody, or
   * somebody the writer's key does not reach; 422 once they have left. Of `stored`, the draft's own
   * recipient named again, the reach is not asked a second time: another keeper chose them within theirs.
   */
  private async recipientNamed(
    employeeId: string,
    ctx: AuthContext,
    stored?: Pick<AdministrationStockIssueDoc, 'recipientEmployeeId'>,
  ): Promise<RecipientCopy> {
    const person = await recipientNow(employeeId);
    if (stored?.recipientEmployeeId.equals(person.employeeId) !== true) {
      await administrationPeopleService.get(employeeId, peopleScopesOf(ctx, 'stockIssue'));
    }
    refuseIf(recipientRefusal(person));
    return recipientCopied(person);
  }

  /**
   * Why this draft cannot be posted, on its request as it stands, or null. Asked before the posting, and again
   * on its session once the request did not give the goods: which line, and what is left of it.
   */
  private async refusalOf(
    { materialRequestId, lines }: Pick<AdministrationStockIssueDoc, 'materialRequestId' | 'lines'>,
    session?: ClientSession,
  ): Promise<AppError | null> {
    const request = await materialRequestForIssue(String(materialRequestId), session);
    if (request === null) throw new NotFoundError('material request not found');
    return postingRefusal(lines, issuingProblems(request, goingOut(lines)));
  }

  /** The issue `key` is asked over, and the scope that found it: 404, then 403 (P6 plan §4.2). */
  private async reached(
    key: string,
    id: string,
    ctx: AuthContext,
  ): Promise<{ before: AdministrationStockIssueDoc; scope: ScopeSelector }> {
    const scope = scopeSelector(ctx, key);
    const before = await repository.findById(id, scope);
    if (before === null) throw new NotFoundError('stock issue not found');
    if (!keyReachesBranch(ctx, key, String(before.branchId))) {
      throw new ForbiddenError(`${key} does not reach this stock issue's branch`);
    }
    return { before, scope };
  }

  /**
   * The issue an act of `key` writes, from one of the statuses in `from`, held to the plan's order (§4.2):
   * 404, 403, 422, 409. Its signed copy is judged by it too (`stock-issue-files.ts`).
   */
  async loadFor(
    key: string,
    from: AdministrationPostingGuardSet,
    id: string,
    input: { version: number },
    ctx: AuthContext,
  ): Promise<{ before: AdministrationStockIssueDoc; scope: ScopeSelector }> {
    const { before, scope } = await this.reached(key, id, ctx);
    if (!from[before.status]) throw invalidTransition(before.status);
    assertCurrentVersion(before, input.version);
    return { before, scope };
  }

  /**
   * Why an act's write matched nothing, read from the issue as it stands: 404, then 422 once its status no
   * longer defines the act, else 409.
   */
  private async moveMiss(
    id: string,
    from: AdministrationPostingGuardSet,
    scope: ScopeSelector,
  ): Promise<AppError> {
    const current = await repository.findById(id, scope);
    if (current === null) return new NotFoundError('stock issue not found');
    return from[current.status] ? new StaleDocumentError() : invalidTransition(current.status);
  }
}

export const administrationStockIssueService = new AdministrationStockIssueService();
