// The stock adjustment's service (P5 plan §4.2, §7.3): the register, the record, and a draft written on
// one store, changed and cancelled. A draft moves nothing and holds no quantity: what a store has of an
// item is shown beside the lines that take from it, and only the posting asks it (P5.3b).
//
// WHOEVER WRITES IN A STORE'S BRANCH WRITES ITS DRAFTS. Any holder of `.create` that reaches the branch
// edits, cancels and files on a draft that another person began (OD-10 A).
import {
  ADJ_CANCELLABLE,
  ADJ_CONTENT_EDITABLE,
  type AdministrationAvailableActionDto,
  type AdministrationStockAdjustmentGuardSet,
  type AdministrationStockAdjustmentLineEdit,
  type CancelAdministrationStockAdjustment,
  type CreateAdministrationStockAdjustment,
  type ListAdministrationStockAdjustmentsQuery,
  type Paginated,
  type UpdateAdministrationStockAdjustment,
} from '@ecms/contracts';
import { Types } from 'mongoose';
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
import { itemSnapsOf } from '../../catalog/items/index';
import { grantsOver } from '../../shared/branch-scope';
import { addDaysYmd, cairoDayStart } from '../../shared/cairo-day';
import { documentNumberAt, seriesCounterOf } from '../../shared/document-number';
import { assertCurrentVersion, escapeRegExp } from '../../shared/master-data';
import { refuseIf } from '../../shared/refusals';
import { runAdministrationHook } from '../../shared/test-hooks';
import { onHandOf } from '../stock/index';
import { warehouseToFileOn } from '../warehouses/index';
import {
  auditStockAdjustmentCancelled,
  auditStockAdjustmentCreated,
  auditStockAdjustmentEdited,
} from './stock-adjustment-audit';
import {
  cancelReasonRefusal,
  draftRefusal,
  invalidTransition,
  retiredStoreRefusal,
  stockAdjustmentActions,
  takesStockOut,
} from './stock-adjustment-rules';
import {
  type AdministrationStockAdjustmentDoc,
  type AdministrationStockAdjustmentLineSub,
} from './stock-adjustment.model';
import { administrationStockAdjustmentRepository as repository } from './stock-adjustment.repository';

const VIEW = 'administrationStockAdjustment.view';
const CREATE = 'administrationStockAdjustment.create';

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
   * The adjustment as `get` finds it for this reader, or null where it would 404. A write's answer asks
   * it too: a role may hold `.create` without the key that reads, and the answer to a write must not be
   * the read that gate refuses.
   */
  async readable(id: string, ctx: AuthContext): Promise<AdministrationStockAdjustmentDoc | null> {
    if (!hasPermission(ctx, VIEW)) return null;
    return repository.findById(id, scopeSelector(ctx, VIEW));
  }

  /** What this reader may do with the adjustment now (P5 plan §4.4). */
  actionsFor(
    doc: AdministrationStockAdjustmentDoc,
    ctx: AuthContext,
  ): AdministrationAvailableActionDto[] {
    return stockAdjustmentActions(doc.status, grantsOver(ctx, String(doc.branchId)));
  }

  /** What the record says beside it: until it ends, what is on hand of what its lines take out. */
  async recordOf(doc: AdministrationStockAdjustmentDoc): Promise<StockAdjustmentRecord> {
    if (!ADJ_CANCELLABLE[doc.status]) return { onHand: null };
    const taken = doc.lines.filter(({ kind }) => takesStockOut(kind)).map(({ itemId }) => itemId);
    return { onHand: taken.length === 0 ? new Map() : await onHandOf(doc.warehouseId, taken) };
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
   * kept as they are, their items' copies alone refreshed. The store is the adjustment's for good, and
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
   * A cancel, final (rows 6 and 7). It moves nothing: an adjustment touches the stock only as it is
   * posted. Nothing is submitted before P5.3b, which adds whom a submitted one's cancel tells.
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
    return after;
  }

  /**
   * The adjustment an act of `key` writes, from one of the statuses in `from`, held to the plan's order
   * (§4.2): 404, 403, 422, 409. Its evidence is judged by it too (`stock-adjustment-files.ts`), but for
   * the version, which the list's own flow holds.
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
   * status no longer defines the act, else 409.
   */
  private async moveMiss(
    id: string,
    from: AdministrationStockAdjustmentGuardSet,
    scope: ScopeSelector,
  ): Promise<AppError> {
    const current = await repository.findById(id, scope);
    if (current === null) return new NotFoundError('stock adjustment not found');
    return from[current.status] ? new StaleDocumentError() : invalidTransition(current.status);
  }

  /**
   * The lines a create or an edit sends, judged together, each with its item copied. A line keeps the id
   * it is sent with. `stored` are the draft's lines, whose ids may be kept.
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
    return wanted.map(({ lineId, named, kind, qty, reasonCode, reason, notes }) => ({
      _id: new Types.ObjectId(lineId),
      kind,
      ...itemCopyOf(named),
      qty,
      reasonCode,
      reason: reason ?? null,
      notes: notes ?? null,
    }));
  }

  /** A draft's lines as they stand, each with its item as it is called and counted now. */
  private async linesNow(
    stored: readonly AdministrationStockAdjustmentLineSub[],
  ): Promise<AdministrationStockAdjustmentLineSub[]> {
    const items = await itemSnapsOf(stored.map(({ itemId }) => String(itemId)));
    return stored.map((line) => {
      const named = items.get(String(line.itemId));
      return named === undefined ? line : { ...line, ...itemCopyOf(named) };
    });
  }
}

/** What a line copies of its item; its unit is the item's own (OD-07). */
const itemCopyOf = ({
  item,
  snap,
}: NonNullable<ReturnType<Awaited<ReturnType<typeof itemSnapsOf>>['get']>>): Pick<
  AdministrationStockAdjustmentLineSub,
  'itemId' | 'itemCode' | 'itemName' | 'unitId' | 'unitName'
> => ({
  itemId: item._id,
  itemCode: snap.itemCode,
  itemName: snap.itemName,
  unitId: item.unitId,
  unitName: snap.unitName,
});

export const administrationStockAdjustmentService = new AdministrationStockAdjustmentService();
