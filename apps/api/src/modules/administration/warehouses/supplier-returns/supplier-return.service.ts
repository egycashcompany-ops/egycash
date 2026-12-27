// The supplier return's service (P5 plan §4.2, §7.2, §7.7, §7.9): the register, the record and its form, and
// a draft written on one posted receipt, changed, posted or cancelled. Until it is posted it moves no stock,
// no receipt and no order: a draft is what its writer means to give back so far, and the posting judges it
// whole again.
//
// THE RECEIPT'S STORE, WHOEVER BOUGHT. The receipt is found under the returns' own key, which need open no
// receipt, and the return is written in that receipt's branch.
//
// NOTHING HELD. Two drafts may together name more than is left of a line, and each is judged against what
// is left of the receipt now, on every save that sends its lines.
//
// WHOEVER WRITES IN A STORE'S BRANCH WRITES ITS DRAFTS. Any holder of `.create` that reaches the branch
// edits, posts, cancels and files on a draft that another person began (OD-10 A). And one person alone may
// write a return and post it: no pair names it (OD-21 B).
import {
  POSTING_CONTENT_EDITABLE,
  POSTING_IS_POSTED,
  formatAdministrationNumber,
  type AdministrationAvailableActionDto,
  type AdministrationPostingGuardSet,
  type AdministrationSupplierReturnLine,
  type AdministrationSupplierReturnPaperDto,
  type CancelAdministrationStockDocument,
  type CreateAdministrationSupplierReturn,
  type ListAdministrationSupplierReturnsQuery,
  type Paginated,
  type PostAdministrationStockDocument,
  type UpdateAdministrationSupplierReturn,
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
import { administrationPeopleService } from '../../people/index';
import {
  auditReceivedLinesGivenBack,
  giveBackReceivedLines,
  notifyRequestersGivenBack,
  purchaseOrdersReady,
  seesOrderPrices,
} from '../../procurement/purchase-orders/index';
import { deciderNameOf } from '../../shared/approval-trail';
import { grantsOver } from '../../shared/branch-scope';
import { addDaysYmd, cairoDayStart } from '../../shared/cairo-day';
import { nextNumber } from '../../shared/counter.model';
import { documentNumberAt, seriesCounterOf } from '../../shared/document-number';
import { assertCurrentVersion, escapeRegExp } from '../../shared/master-data';
import { refuseIf } from '../../shared/refusals';
import { runAdministrationHook } from '../../shared/test-hooks';
import {
  goodsReceiptForReturn,
  goodsReceiptWithin,
  goodsReceiptsReady,
  returnableOf,
  returningProblems,
  signalGoodsReceipt,
  takeBackReturned,
  type AdministrationGoodsReceiptDoc,
} from '../goods-receipts/index';
import {
  announceItemsBelowMin,
  ensureStockRows,
  postStockLegs,
  signalStock,
  stockReady,
} from '../stock/index';
import { warehouseToFileOn } from '../warehouses/index';
import {
  auditSupplierReturnCancelled,
  auditSupplierReturnCreated,
  auditSupplierReturnEdited,
  auditSupplierReturnPosted,
} from './supplier-return-audit';
import { announceSupplierReturnPosted } from './supplier-return-events';
import { CREATE, VIEW } from './supplier-return-lifecycle';
import { notifyBuyerReturned } from './supplier-return-notices';
import { supplierReturnPaper } from './supplier-return-paper';
import {
  correctsReceipt,
  draftRefusal,
  goingBack,
  invalidTransition,
  linesFrom,
  postingRefusal,
  printRefusal,
  receiptFactsOf,
  returnLegsOf,
  returnSourceOf,
  supplierReturnActions,
} from './supplier-return-rules';
import {
  type AdministrationSupplierReturnDoc,
  type AdministrationSupplierReturnLineSub,
} from './supplier-return.model';
import { administrationSupplierReturnRepository as repository } from './supplier-return.repository';

/** The returns' yearly counters, each raised outside the transaction that takes a number. */
const ensureSeriesCounter = seriesCounterOf(repository);

/** This Cairo year's return counter, at every boot; each posting makes sure of its own year's. */
export const ensureSupplierReturnNumberCounter = async (at = new Date()): Promise<void> => {
  await ensureSeriesCounter(documentNumberAt('supplierReturn', at).series);
};

/** What the record says beside the return itself. */
export interface SupplierReturnRecord {
  /** Of a draft: what is left to return of each line of its receipt now, by that line's id. Null once it ended. */
  returnable: ReadonlyMap<string, number> | null;
  /** Of a posted one: whether this reader sees what the order bought at. */
  showsPrices: boolean;
}

/**
 * The lines a create or an edit sends, judged together by the receipt they go back of and by the return
 * itself, each at its place in the body; no line at all still asks whether the receipt is posted. Then each
 * copies its line of the receipt.
 */
const linesJudged = (
  receipt: AdministrationGoodsReceiptDoc,
  sent: readonly AdministrationSupplierReturnLine[],
  stored: readonly AdministrationSupplierReturnLineSub[],
): AdministrationSupplierReturnLineSub[] => {
  refuseIf(draftRefusal(receipt, returningProblems(receipt, sent), sent));
  return linesFrom(receipt, sent, stored);
};

class AdministrationSupplierReturnService {
  /** The register, newest first, within the reader's `.view` reach; a day asked for is of the posting. */
  async list(
    query: ListAdministrationSupplierReturnsQuery,
    ctx: AuthContext,
  ): Promise<Paginated<AdministrationSupplierReturnDoc>> {
    const filter: Record<string, unknown> = {};
    if (query.status !== undefined) filter.status = { $in: query.status };
    for (const [field, id] of [
      ['warehouseId', query.warehouseId],
      ['supplierId', query.supplierId],
      ['goodsReceiptId', query.goodsReceiptId],
    ] as const) {
      if (id !== undefined) filter[field] = new Types.ObjectId(id);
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
      filter.$or = [{ number: start }, { goodsReceiptNumber: start }];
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

  async get(id: string, ctx: AuthContext): Promise<AdministrationSupplierReturnDoc> {
    const doc = await this.readable(id, ctx);
    if (doc === null) throw new NotFoundError('supplier return not found');
    return doc;
  }

  /**
   * The return as `get` finds it for this reader, or null where it would 404. A write's answer asks it
   * too: a role may hold `.create` without `.view`, and the answer to a write must not be the read that
   * gate refuses. A key not held selects `own`, which reads no return.
   */
  async readable(id: string, ctx: AuthContext): Promise<AdministrationSupplierReturnDoc | null> {
    return repository.findById(id, scopeSelector(ctx, VIEW));
  }

  /** What this reader may do with the return now (P5 plan §4.4). */
  actionsFor(
    doc: AdministrationSupplierReturnDoc,
    ctx: AuthContext,
  ): AdministrationAvailableActionDto[] {
    return supplierReturnActions(doc.status, grantsOver(ctx, String(doc.branchId)));
  }

  /**
   * What the record says beside the return (P5 plan §6.12). Of a draft: what is left of its receipt's
   * lines now, whether or not the reader may open the receipt. Of a posted one: its prices, to whoever
   * sees its order's (§9.3), which its buyer's branch says and never its store's.
   */
  async recordOf(
    doc: AdministrationSupplierReturnDoc,
    ctx: AuthContext,
  ): Promise<SupplierReturnRecord> {
    const receipt = POSTING_CONTENT_EDITABLE[doc.status]
      ? await goodsReceiptForReturn(String(doc.goodsReceiptId))
      : null;
    return {
      returnable: receipt === null ? null : returnableOf(receipt),
      showsPrices: POSTING_IS_POSTED[doc.status] && seesOrderPrices(ctx)(doc.purchaseOrderBranchId),
    };
  }

  /**
   * Its form (P5 plan §8.1), of a posted return, to whoever may open it. It writes nothing, and is neither
   * counted nor audited (OD-59 A).
   */
  async print(id: string, ctx: AuthContext): Promise<AdministrationSupplierReturnPaperDto> {
    const doc = await this.get(id, ctx);
    if (!POSTING_IS_POSTED[doc.status]) throw printRefusal();
    return supplierReturnPaper(doc);
  }

  /**
   * A draft on one posted receipt (P5 plan §4.2). The receipt is found where the returns' key reaches it,
   * within the top bar's choice (ADR-028), so one of another branch than the chosen one is answered as one
   * that does not exist. A store or an item that has retired since refuses nothing here: what came in may
   * go back.
   */
  async create(
    input: CreateAdministrationSupplierReturn,
    ctx: AuthContext,
  ): Promise<AdministrationSupplierReturnDoc> {
    const receipt = await goodsReceiptWithin(input.goodsReceiptId, scopeSelector(ctx, CREATE));
    if (receipt === null) throw new NotFoundError('goods receipt not found');
    const branchId = String(receipt.branchId);
    if (!keyReachesBranch(ctx, CREATE, branchId)) {
      throw new ForbiddenError(`${CREATE} does not reach this goods receipt's branch`);
    }
    narrowToBranch(scopeSelector(ctx, CREATE), branchId, 'branchId');
    const lines = linesJudged(receipt, input.lines, []);
    const store = await warehouseToFileOn(String(receipt.warehouseId));
    if (store === null) throw new NotFoundError('warehouse not found');

    await repository.ensureCollection();
    const doc = await repository.create(
      {
        status: 'draft',
        warehouseId: store.warehouseId,
        warehouse: store.snap,
        branchId: new Types.ObjectId(branchId),
        branch: store.branch,
        ...receiptFactsOf(receipt),
        notes: input.notes ?? null,
        lines,
      },
      { by: ctx.userId },
    );
    await auditSupplierReturnCreated(doc);
    return doc;
  }

  /**
   * A draft's edit. The lines it sends are judged whole, as a create's, on the receipt as it stands; lines
   * it leaves out are kept as they are, and judged again by the posting alone. The receipt is the return's
   * for good, and with it the store, whose copy is refreshed.
   */
  async update(
    id: string,
    input: UpdateAdministrationSupplierReturn,
    ctx: AuthContext,
  ): Promise<AdministrationSupplierReturnDoc> {
    const { before, scope } = await this.loadFor(CREATE, POSTING_CONTENT_EDITABLE, id, input, ctx);
    const store = await warehouseToFileOn(String(before.warehouseId));
    if (store === null) throw new NotFoundError('warehouse not found');
    const set: Partial<AdministrationSupplierReturnDoc> = {
      warehouse: store.snap,
      branch: store.branch,
    };
    if (input.lines !== undefined) {
      const receipt = await goodsReceiptForReturn(String(before.goodsReceiptId));
      if (receipt === null) throw new NotFoundError('goods receipt not found');
      set.lines = linesJudged(receipt, input.lines, before.lines);
    }
    if (input.notes !== undefined) set.notes = input.notes;

    await repository.ensureCollection();
    const updated = await repository.updateById(id, set, {
      by: ctx.userId,
      version: input.version,
      scope,
    });
    await auditSupplierReturnEdited(before, updated);
    return updated;
  }

  /**
   * The posting (§7.7, §7.9; ADR-050): its number, its status, what its receipt's lines gave back, what its
   * order gets back and its requests with it, and the goods out of the stock, in one transaction. What its
   * items and its store allow is the ledger's to ask, there, and whatever is refused leaves the draft as it
   * was, without a number.
   *
   * ITS OWN STATUS IS TOLD FIRST. Of one draft posted twice the later meets a posted return, and never the
   * quantity that its own twin took: inside, the status is written before the lines, and a refusal of the
   * lines outside is thrown only of a return that is still the draft it was.
   *
   * The attempt's one instant, read inside it, is both `postedAt` and its movements' `at` (OD-74 A).
   */
  async post(
    id: string,
    input: PostAdministrationStockDocument,
    ctx: AuthContext,
  ): Promise<AdministrationSupplierReturnDoc> {
    const { before, scope } = await this.loadFor(CREATE, POSTING_CONTENT_EDITABLE, id, input, ctx);
    const refused = await this.refusalOf(before);
    if (refused !== null) {
      await this.loadFor(CREATE, POSTING_CONTENT_EDITABLE, id, input, ctx);
      throw refused;
    }

    await repository.ensureCollection();
    await goodsReceiptsReady();
    await purchaseOrdersReady();
    const store = await warehouseToFileOn(String(before.warehouseId));
    if (store === null) throw new NotFoundError('warehouse not found');
    const { responsibleEmployeeId: keeperEmployeeId } = store;
    const keeperName = await administrationPeopleService.nameOfKeeper(keeperEmployeeId);
    const { businessDate, series } = documentNumberAt('supplierReturn', new Date());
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
    const lines = goingBack(before.lines);
    await runAdministrationHook('supplierReturn.post.beforeWrite');
    const { after, given, moved } = await unitOfWork(async (session) => {
      const at = new Date();
      const act = { userId: ctx.userId, at };
      const seq = await nextNumber(series.key, session);
      const posted = await repository.moveStatus(
        id,
        { version: input.version, from: POSTING_CONTENT_EDITABLE },
        {
          status: 'posted',
          number: formatAdministrationNumber(series.kind, series.year, seq),
          businessDate,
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
      const goodsReceiptId = String(posted.goodsReceiptId);
      if ((await takeBackReturned(goodsReceiptId, lines, act, session)) === null) {
        throw (
          (await this.refusalOf(posted, session)) ??
          new InternalError(
            new Error(`goods receipt ${goodsReceiptId} refused a return that it has room for`),
          )
        );
      }
      const given = await giveBackReceivedLines(
        {
          purchaseOrderId: String(posted.purchaseOrderId),
          lines,
          entryError: correctsReceipt(posted.lines),
        },
        act,
        session,
      );
      const moved = await postStockLegs(
        legs,
        returnSourceOf(posted),
        { at, byUserId: by },
        session,
      );
      await repository.storeGaveBack(id, given.gaveBack, session);
      return { after: { ...posted, gaveBack: given.gaveBack }, given, moved };
    });

    await auditSupplierReturnPosted(before, after, given.sources);
    const source = returnSourceOf(after);
    // The id as it is stored: the URL's may be typed in capitals.
    await auditReceivedLinesGivenBack(given, { id: String(after._id), number: source.docNumber });
    for (const branchId of moved.branches) signalStock(branchId);
    signalGoodsReceipt(String(after.goodsReceiptId), String(after.branchId));
    await notifyBuyerReturned(given.order);
    await notifyRequestersGivenBack(given);
    await announceSupplierReturnPosted(after);
    const { warehouseId, warehouse, branchId } = after;
    await announceItemsBelowMin(
      { warehouseId, code: warehouse.code, branchId },
      source,
      moved.crossed,
    );
    return after;
  }

  /** A draft's cancel, final. It has moved nothing and told nobody, so it gives no reason. */
  async cancel(
    id: string,
    input: CancelAdministrationStockDocument,
    ctx: AuthContext,
  ): Promise<AdministrationSupplierReturnDoc> {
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
    await auditSupplierReturnCancelled(before, after);
    return after;
  }

  /**
   * The return an act of `key` writes, from one of the statuses in `from`, held to the plan's order
   * (§4.2): 404, 403, 422, 409. Its files are judged by it too (`supplier-return-files.ts`), its evidence
   * but for the version, which the list's own flow holds.
   */
  async loadFor(
    key: string,
    from: AdministrationPostingGuardSet,
    id: string,
    input: { version?: number },
    ctx: AuthContext,
  ): Promise<{ before: AdministrationSupplierReturnDoc; scope: ScopeSelector }> {
    const scope = scopeSelector(ctx, key);
    const before = await repository.findById(id, scope);
    if (before === null) throw new NotFoundError('supplier return not found');
    if (!keyReachesBranch(ctx, key, String(before.branchId))) {
      throw new ForbiddenError(`${key} does not reach this supplier return's branch`);
    }
    if (!from[before.status]) throw invalidTransition(before.status);
    if (input.version !== undefined) assertCurrentVersion(before, input.version);
    return { before, scope };
  }

  /**
   * Why a return cannot be posted, by its own lines and by its receipt as it stands: now, or as the
   * posting's own transaction sees it.
   */
  private async refusalOf(
    { goodsReceiptId, lines }: AdministrationSupplierReturnDoc,
    session?: ClientSession,
  ): Promise<AppError | null> {
    const receipt = await goodsReceiptForReturn(String(goodsReceiptId), session);
    if (receipt === null) throw new NotFoundError('goods receipt not found');
    return postingRefusal(lines, returningProblems(receipt, goingBack(lines)));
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
    if (current === null) return new NotFoundError('supplier return not found');
    return from[current.status] ? new StaleDocumentError() : invalidTransition(current.status);
  }
}

export const administrationSupplierReturnService = new AdministrationSupplierReturnService();
