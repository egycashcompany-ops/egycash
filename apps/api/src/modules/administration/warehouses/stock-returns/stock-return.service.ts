// Stock returns (P6 plan §7.1, §7.2, §7.7): the register, the record, and a draft written on one posted issue,
// changed, posted or cancelled. The repository and the audit belong to this feature alone. It reads the issue,
// the stores and the people through their own indexes, and hands none of its own back: what the issue asks of
// it is registered (`stock-return-issue-answer.ts`).
//
// A DRAFT MOVES NOTHING AND HOLDS NOTHING. Two may together name more than may still come back of a line, and
// each is judged against what may come back now, on every save that sends its lines, and whole by the posting.
//
// THE POSTING PUTS EVERYTHING BACK ON THE BALANCE, damaged goods among them (OD-43 A): what is damaged leaves
// it by a write-off that somebody approves. The request behind the issue is neither read nor written, for what
// came back was given out all the same.
//
// WHOEVER WRITES IN A STORE'S BRANCH WRITES ITS DRAFTS. Any holder of `.create` that reaches the branch edits,
// posts, cancels and files on a draft that another person began (OD-10 A). The key need open no issue: the
// issue is found under the returns' own.
import {
  POSTING_CONTENT_EDITABLE,
  POSTING_IS_POSTED,
  formatAdministrationNumber,
  type AdministrationAvailableActionDto,
  type AdministrationStockReturnPaperDto,
  type AdministrationLineUnitDto,
  type AdministrationPostingGuardSet,
  type CancelAdministrationStockDocument,
  type CreateAdministrationStockReturn,
  type ListAdministrationStockReturnsQuery,
  type Paginated,
  type PostAdministrationStockDocument,
  type UpdateAdministrationStockReturn,
} from '@ecms/contracts';
import { Types, type ClientSession } from 'mongoose';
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
import { grantsOver } from '../../shared/branch-scope';
import { addDaysYmd, cairoDayStart } from '../../shared/cairo-day';
import { nextNumber } from '../../shared/counter.model';
import { documentNumberAt, seriesCounterOf } from '../../shared/document-number';
import { assertCurrentVersion, escapeRegExp } from '../../shared/master-data';
import { refuseIf } from '../../shared/refusals';
import { runAdministrationHook } from '../../shared/test-hooks';
import { ensureStockRows, postStockLegs, signalStock, stockReady } from '../stock/index';
import {
  returnableOf,
  returningProblems,
  signalStockIssueAndRequest,
  stockIssueForReturn,
  stockIssueWithin,
  stockIssuesReady,
  takeBackIssued,
  type AdministrationStockIssueDoc,
} from '../stock-issues/index';
import { warehouseToFileOn } from '../warehouses/index';
import {
  auditStockReturnCancelled,
  auditStockReturnCreated,
  auditStockReturnEdited,
  auditStockReturnPosted,
} from './stock-return-audit';
import { announceStockReturnPosted } from './stock-return-events';
import { CREATE, VIEW } from './stock-return-lifecycle';
import { stockReturnPaper } from './stock-return-paper';
import {
  comingBack,
  draftRefusal,
  invalidTransition,
  issueFactsOf,
  linesFrom,
  postingRefusal,
  printRefusal,
  returnLegsOf,
  returnSourceOf,
  stockReturnActions,
} from './stock-return-rules';
import { type AdministrationStockReturnDoc } from './stock-return.model';
import { administrationStockReturnRepository as repository } from './stock-return.repository';

/** The returns' yearly counters, each raised outside the transaction that takes a number. */
const ensureSeriesCounter = seriesCounterOf(repository);

/** This Cairo year's return counter, at every boot; each posting makes sure of its own year's. */
export const ensureStockReturnNumberCounter = async (at = new Date()): Promise<void> => {
  await ensureSeriesCounter(documentNumberAt('stockReturn', at).series);
};

/** What the record says beside the return: of a draft, as its issue and its items stand now; else nothing. */
export interface StockReturnRecord {
  /** What may still come back of each line of its issue, by that line's id. */
  returnable: ReadonlyMap<string, number> | null;
  /** The unit each item is counted in now. */
  units: ReadonlyMap<string, AdministrationLineUnitDto> | null;
}

type ReturnerCopy = Pick<
  AdministrationStockReturnDoc,
  'returnedByEmployeeId' | 'returnedByName' | 'returnedBy'
>;

/** Whoever hands the goods back, as HR has them now: 404 when nobody. One who has left is taken (OD-44 A). */
const returnerNow = async (employeeId: string): Promise<ReturnerCopy> => {
  const person = await administrationPeopleService.find(employeeId);
  if (person === null) throw new NotFoundError('employee not found');
  const { name, snap } = await personCopied(person);
  return {
    returnedByEmployeeId: new Types.ObjectId(employeeId),
    returnedByName: name,
    returnedBy: snap,
  };
};

class AdministrationStockReturnService {
  /** The register, newest first, within the reader's `.view` reach; a day asked for is of the posting. */
  async list(
    query: ListAdministrationStockReturnsQuery,
    ctx: AuthContext,
  ): Promise<Paginated<AdministrationStockReturnDoc>> {
    const filter: Record<string, unknown> = {};
    if (query.status !== undefined) filter.status = { $in: query.status };
    for (const [field, id] of [
      ['warehouseId', query.warehouseId],
      ['stockIssueId', query.stockIssueId],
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
      filter.$or = [{ number: start }, { stockIssueNumber: start }];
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

  async get(id: string, ctx: AuthContext): Promise<AdministrationStockReturnDoc> {
    const doc = await this.readable(id, ctx);
    if (doc === null) throw new NotFoundError('stock return not found');
    return doc;
  }

  /**
   * The return as `get` finds it for this reader, or null where it would 404. A write's answer asks it too:
   * a role may hold `.create` without `.view`, and the answer to a write must not be the read that gate
   * refuses. A key not held selects `own`, which reads no return.
   */
  async readable(id: string, ctx: AuthContext): Promise<AdministrationStockReturnDoc | null> {
    return repository.findById(id, scopeSelector(ctx, VIEW));
  }

  /**
   * Its form (P6 plan §8), to whoever reads the return, once it is posted. The signed copy is what proves
   * who brought the goods back, so a print of it is neither counted nor audited.
   */
  async print(id: string, ctx: AuthContext): Promise<AdministrationStockReturnPaperDto> {
    const doc = await this.get(id, ctx);
    if (!POSTING_IS_POSTED[doc.status]) throw printRefusal();
    return stockReturnPaper(doc);
  }

  /** What this reader may do with the return now (P6 plan §4.4). */
  actionsFor(
    doc: AdministrationStockReturnDoc,
    ctx: AuthContext,
  ): AdministrationAvailableActionDto[] {
    return stockReturnActions(doc.status, grantsOver(ctx, String(doc.branchId)));
  }

  /**
   * What the record says beside the return (P6 plan §6.6). Of a draft: what may still come back of its
   * issue's lines now, whether or not the reader may open the issue, and the unit each item is counted in
   * now. Once the return has ended nothing of that is said.
   */
  async recordOf(doc: AdministrationStockReturnDoc): Promise<StockReturnRecord> {
    if (!POSTING_CONTENT_EDITABLE[doc.status]) return { returnable: null, units: null };
    const [issue, items] = await Promise.all([
      stockIssueForReturn(String(doc.stockIssueId)),
      itemSnapsOf(doc.lines.map(({ itemId }) => String(itemId))),
    ]);
    return {
      returnable: issue === null ? new Map() : returnableOf(issue),
      units: unitsNowOf(items),
    };
  }

  /**
   * A draft on one posted issue (P6 plan §4.2). The issue is found where the returns' key reaches it, within
   * the top bar's choice (ADR-028), so one of another branch than the chosen one is answered as one that does
   * not exist. The store and the department are the issue's. A store or an item that has retired since
   * refuses nothing here: what went out may come back, and the store is asked at the posting.
   */
  async create(
    input: CreateAdministrationStockReturn,
    ctx: AuthContext,
  ): Promise<AdministrationStockReturnDoc> {
    const issue = await stockIssueWithin(input.stockIssueId, scopeSelector(ctx, CREATE));
    if (issue === null) throw new NotFoundError('stock issue not found');
    const branchId = String(issue.branchId);
    if (!keyReachesBranch(ctx, CREATE, branchId)) {
      throw new ForbiddenError(`${CREATE} does not reach this stock issue's branch`);
    }
    narrowToBranch(scopeSelector(ctx, CREATE), branchId, 'branchId');
    refuseIf(draftRefusal(returningProblems(issue, [])));
    const returner = await this.returnerNamed(input.returnedByEmployeeId, issue, ctx);
    refuseIf(draftRefusal(returningProblems(issue, input.lines)));
    const store = await warehouseToFileOn(String(issue.warehouseId));
    if (store === null) throw new NotFoundError('warehouse not found');

    await repository.ensureCollection();
    const doc = await repository.create(
      {
        status: 'draft',
        warehouseId: store.warehouseId,
        warehouse: store.snap,
        branchId: new Types.ObjectId(branchId),
        branch: store.branch,
        ...issueFactsOf(issue),
        ...returner,
        notes: input.notes ?? null,
        lines: linesFrom(issue, input.lines, []),
      },
      { by: ctx.userId },
    );
    await auditStockReturnCreated(doc);
    return doc;
  }

  /**
   * A draft's edit. The lines it sends are judged whole, as a create's, on the issue as it stands; lines it
   * leaves out are kept as they are, and judged again by the posting alone. The issue is the return's for
   * good, and with it the store, whose copy is refreshed. What the issue refuses is thrown only of a draft
   * that still stands: one posted meanwhile says that, and never that its own twin brought the goods back.
   */
  async update(
    id: string,
    input: UpdateAdministrationStockReturn,
    ctx: AuthContext,
  ): Promise<AdministrationStockReturnDoc> {
    const standing = () => this.loadFor(CREATE, POSTING_CONTENT_EDITABLE, id, input, ctx);
    const { before, scope } = await standing();
    const store = await warehouseToFileOn(String(before.warehouseId));
    if (store === null) throw new NotFoundError('warehouse not found');
    const issue = await stockIssueForReturn(String(before.stockIssueId));
    if (issue === null) throw new NotFoundError('stock issue not found');
    const returner =
      input.returnedByEmployeeId === undefined
        ? {}
        : await this.returnerNamed(input.returnedByEmployeeId, issue, ctx, before);
    const set: Partial<AdministrationStockReturnDoc> = {
      warehouse: store.snap,
      branch: store.branch,
      ...returner,
    };
    if (input.lines !== undefined) {
      const refused = draftRefusal(returningProblems(issue, input.lines));
      if (refused !== null) {
        await standing();
        throw refused;
      }
      set.lines = linesFrom(issue, input.lines, before.lines);
    }
    if (input.notes !== undefined) set.notes = input.notes;

    await repository.ensureCollection();
    const updated = await repository.updateById(id, set, {
      by: ctx.userId,
      version: input.version,
      scope,
    });
    await auditStockReturnEdited(before, updated);
    return updated;
  }

  /**
   * A return's posting (P6 plan §7.7), which cannot be undone. In one transaction: the number of its Cairo
   * year, the status, what may still come back of the issue, and the stock. All of it or nothing.
   *
   * The draft is judged whole first, on the issue as it stands, and that is thrown only of a draft that still
   * stands: one that was posted meanwhile says so, and not what its own twin left of the issue. Whatever is
   * thrown inside the transaction unwinds it, the number too.
   *
   * Whoever handed the goods back is read again and written as HR has them that day: 404 when nobody now.
   * Whether the store still works, and whether each item is still counted in its line's unit, the ledger asks.
   */
  async post(
    id: string,
    input: PostAdministrationStockDocument,
    ctx: AuthContext,
  ): Promise<AdministrationStockReturnDoc> {
    const standing = () => this.loadFor(CREATE, POSTING_CONTENT_EDITABLE, id, input, ctx);
    const { before, scope } = await standing();
    const returner = await returnerNow(String(before.returnedByEmployeeId));
    const refused = await this.refusalOf(before);
    if (refused !== null) {
      await standing();
      throw refused;
    }

    await repository.ensureCollection();
    await stockIssuesReady();
    const store = await warehouseToFileOn(String(before.warehouseId));
    if (store === null) throw new NotFoundError('warehouse not found');
    const { responsibleEmployeeId: keeperEmployeeId } = store;
    const keeperName = await administrationPeopleService.nameOfKeeper(keeperEmployeeId);
    const { businessDate, series } = documentNumberAt('stockReturn', new Date());
    await ensureSeriesCounter(series);
    const legs = returnLegsOf(before);
    await stockReady();
    await ensureStockRows(
      legs.map(({ warehouseId, itemId }) => ({
        warehouseId: String(warehouseId),
        itemId: String(itemId),
      })),
    );
    const by = new Types.ObjectId(ctx.userId);
    await runAdministrationHook('stockReturn.post.beforeWrite');
    const { after, issue, moved } = await unitOfWork(async (session) => {
      const at = new Date();
      const seq = await nextNumber(series.key, session);
      const posted = await repository.moveStatus(
        id,
        { version: input.version, from: POSTING_CONTENT_EDITABLE },
        {
          status: 'posted',
          number: formatAdministrationNumber(series.kind, series.year, seq),
          businessDate,
          ...returner,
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
      const stockIssueId = String(posted.stockIssueId);
      const issue = await takeBackIssued(
        stockIssueId,
        comingBack(posted.lines),
        { userId: ctx.userId },
        session,
      );
      if (issue === null) {
        throw (
          (await this.refusalOf(posted, session)) ??
          new InternalError(
            new Error(`stock issue ${stockIssueId} refused a return that it has room for`),
          )
        );
      }
      const moved = await postStockLegs(
        legs,
        returnSourceOf(posted),
        { at, byUserId: by },
        session,
      );
      return { after: posted, issue, moved };
    });

    await auditStockReturnPosted(before, after);
    for (const branchId of moved.branches) signalStock(branchId);
    signalStockIssueAndRequest(issue);
    await announceStockReturnPosted(after, issue);
    return after;
  }

  /** A draft's cancel, final. It has moved nothing and told nobody, so it gives no reason. */
  async cancel(
    id: string,
    input: CancelAdministrationStockDocument,
    ctx: AuthContext,
  ): Promise<AdministrationStockReturnDoc> {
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
    await auditStockReturnCancelled(before, after);
    return after;
  }

  /**
   * The return an act of `key` writes, from one of the statuses in `from`, held to the plan's order (§4.2):
   * 404, 403, 422, 409. Its evidence is judged by it too (`stock-return-files.ts`), but for the version,
   * which the list's own flow holds.
   */
  async loadFor(
    key: string,
    from: AdministrationPostingGuardSet,
    id: string,
    input: { version?: number },
    ctx: AuthContext,
  ): Promise<{ before: AdministrationStockReturnDoc; scope: ScopeSelector }> {
    const scope = scopeSelector(ctx, key);
    const before = await repository.findById(id, scope);
    if (before === null) throw new NotFoundError('stock return not found');
    if (!keyReachesBranch(ctx, key, String(before.branchId))) {
      throw new ForbiddenError(`${key} does not reach this stock return's branch`);
    }
    if (!from[before.status]) throw invalidTransition(before.status);
    if (input.version !== undefined) assertCurrentVersion(before, input.version);
    return { before, scope };
  }

  /**
   * Whoever a save names as handing the goods back, as HR has them now: 404 when nobody, or somebody the
   * writer's key does not reach. One who has left is taken, for their goods come back all the same (OD-44 A).
   * The reach is not asked of whoever received the goods, wherever they work, nor of `stored`, the draft's own
   * returner named again: another keeper chose them within theirs.
   */
  private async returnerNamed(
    employeeId: string,
    { recipientEmployeeId }: Pick<AdministrationStockIssueDoc, 'recipientEmployeeId'>,
    ctx: AuthContext,
    stored?: Pick<AdministrationStockReturnDoc, 'returnedByEmployeeId'>,
  ): Promise<ReturnerCopy> {
    const returner = await returnerNow(employeeId);
    const isKnown =
      recipientEmployeeId.equals(returner.returnedByEmployeeId) ||
      stored?.returnedByEmployeeId.equals(returner.returnedByEmployeeId) === true;
    if (!isKnown) {
      await administrationPeopleService.get(employeeId, peopleScopesOf(ctx, 'stockReturn'));
    }
    return returner;
  }

  /**
   * Why this draft cannot be posted, on its issue as it stands, or null. Asked before the posting, and again
   * on its session once the issue did not take the goods back: which line, and what is left of it.
   */
  private async refusalOf(
    { stockIssueId, lines }: Pick<AdministrationStockReturnDoc, 'stockIssueId' | 'lines'>,
    session?: ClientSession,
  ): Promise<AppError | null> {
    const issue = await stockIssueForReturn(String(stockIssueId), session);
    if (issue === null) throw new NotFoundError('stock issue not found');
    return postingRefusal(lines, returningProblems(issue, comingBack(lines)));
  }

  /**
   * Why an act's write matched nothing, read from the return as it stands: 404, then 422 once its status
   * no longer defines the act, else 409.
   */
  private async moveMiss(
    id: string,
    from: AdministrationPostingGuardSet,
    scope: ScopeSelector,
  ): Promise<AppError> {
    const current = await repository.findById(id, scope);
    if (current === null) return new NotFoundError('stock return not found');
    return from[current.status] ? new StaleDocumentError() : invalidTransition(current.status);
  }
}

export const administrationStockReturnService = new AdministrationStockReturnService();
