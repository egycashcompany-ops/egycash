// The goods receipt's service (P5 plan §4.2, §7.2): the register, the record, and a draft written on one
// order and one store, changed or cancelled. Nothing here moves stock or an order: a draft is what its
// writer has counted so far, and the posting (P5.8) judges it whole again.
//
// THE STORE'S KEEPER, WHOEVER BOUGHT. An order may deliver to stores of several branches, so whether a
// caller may receive on it is asked of the branches its lines go to, never of the buyer's; and an order
// that sends nothing where the key reaches is answered as one that does not exist.
//
// NOTHING HELD. Two drafts may name the same goods, and each is judged against what is to come of the
// order now, on every save. The record says what else is in draft, and what else came under the same
// note's number; of a posted receipt, what went back of it since and what is left to return.
//
// WHOEVER WRITES IN A STORE'S BRANCH WRITES ITS DRAFTS. Any holder of `.create` that reaches the branch
// edits, cancels and files on a draft that another person began (OD-10 A).
import {
  PO_RECEIVABLE,
  POSTING_CONTENT_EDITABLE,
  POSTING_IS_POSTED,
  type AdministrationAvailableActionDto,
  type AdministrationGoodsReceiptDraftRefDto,
  type AdministrationGoodsReceiptLine,
  type AdministrationGoodsReceiptNoteDto,
  type AdministrationGoodsReceiptReturnDto,
  type AdministrationLineUnitDto,
  type AdministrationPostingGuardSet,
  type AdministrationPurchaseOrderStatus,
  type CancelAdministrationStockDocument,
  type CreateAdministrationGoodsReceipt,
  type ListAdministrationGoodsReceiptsQuery,
  type Paginated,
  type UpdateAdministrationGoodsReceipt,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { directoryProfileService } from '../../../../platform/directory';
import { narrowToBranch } from '../../../../shared/base/branch-scope';
import {
  ForbiddenError,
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
import {
  approversOf,
  purchaseOrderForReceipt,
  receivingRefusal,
  toCome,
  type AdministrationPurchaseOrderDoc,
} from '../../procurement/purchase-orders/index';
import { findsBranchOf, grantsOver } from '../../shared/branch-scope';
import { addDaysYmd, cairoDayStart } from '../../shared/cairo-day';
import { documentNumberAt, seriesCounterOf } from '../../shared/document-number';
import { assertCurrentVersion, escapeRegExp } from '../../shared/master-data';
import { refuseIf } from '../../shared/refusals';
import { warehouseToFileOn } from '../warehouses/index';
import {
  auditGoodsReceiptCancelled,
  auditGoodsReceiptCreated,
  auditGoodsReceiptEdited,
} from './goods-receipt-audit';
import { CREATE, VIEW } from './goods-receipt-lifecycle';
import { goodsReceiptReturnsOf } from './goods-receipt-returns';
import {
  draftRefOf,
  goodsReceiptActions,
  invalidTransition,
  linesFrom,
  noteOf,
  orderFactsOf,
  otherWarehouseRefusal,
  retiredItemsRefusal,
  returnOf,
  returnableOf,
} from './goods-receipt-rules';
import {
  type AdministrationGoodsReceiptDoc,
  type AdministrationGoodsReceiptLineSub,
} from './goods-receipt.model';
import { administrationGoodsReceiptRepository as repository } from './goods-receipt.repository';

/** What opens a return that the record of its receipt names. */
const RETURN_VIEW = 'administrationSupplierReturn.view';

/** An id as the database spells it: the contract takes A-F too, and ids compare as strings. */
const canonicalId = (id: string): string => String(new Types.ObjectId(id));

/** The receipts' yearly counters, each raised outside the transaction that takes a number. */
const ensureSeriesCounter = seriesCounterOf(repository);

/** This Cairo year's receipt counter, at every boot; each posting makes sure of its own year's. */
export const ensureGoodsReceiptNumberCounter = async (at = new Date()): Promise<void> => {
  await ensureSeriesCounter(documentNumberAt('goodsReceipt', at).series);
};

/** What the record of a draft says of its order, as the order stands now (P5 plan §6.12). */
export interface GoodsReceiptOrder {
  status: AdministrationPurchaseOrderStatus;
  expectedDeliveryAt: Date | null;
  /** What is still to come, by the order's line: nothing at all of an order that receives no more. */
  toCome: ReadonlyMap<string, number>;
  /** Whether this reader may post the receipt: nobody who approved the order does (A2). */
  mayPost: boolean;
}

/**
 * What the record says beside the receipt itself: of a draft, its order and what else is on file; of a
 * posted one, what went back of it; of a cancelled one, nothing.
 */
export interface GoodsReceiptRecord {
  order: GoodsReceiptOrder | null;
  /** The unit each item is counted in now. */
  units: ReadonlyMap<string, AdministrationLineUnitDto> | null;
  otherDrafts: AdministrationGoodsReceiptDraftRefDto[];
  sameNoteReceipts: AdministrationGoodsReceiptNoteDto[];
  /** What is left to return of each line, by its id; null until the receipt is posted. */
  returnable: ReadonlyMap<string, number> | null;
  /** Its posted returns, oldest first. */
  returns: AdministrationGoodsReceiptReturnDto[];
}

const orderNow = (order: AdministrationPurchaseOrderDoc, ctx: AuthContext): GoodsReceiptOrder => ({
  status: order.status,
  expectedDeliveryAt: order.expectedDeliveryAt,
  toCome: new Map(
    order.lines.map((line) => [String(line._id), PO_RECEIVABLE[order.status] ? toCome(line) : 0]),
  ),
  mayPost: !approversOf(order).includes(ctx.userId),
});

/** Whether `.create` writes in a branch that any line of the order goes to. */
const receivesOf = (ctx: AuthContext, { lines }: AdministrationPurchaseOrderDoc): boolean =>
  lines.some(
    ({ deliveryBranchId }) =>
      deliveryBranchId !== null && keyReachesBranch(ctx, CREATE, String(deliveryBranchId)),
  );

class AdministrationGoodsReceiptService {
  /** The register, newest first, within the reader's `.view` reach; a day asked for is of the posting. */
  async list(
    query: ListAdministrationGoodsReceiptsQuery,
    ctx: AuthContext,
  ): Promise<Paginated<AdministrationGoodsReceiptDoc>> {
    const filter: Record<string, unknown> = {};
    if (query.status !== undefined) filter.status = { $in: query.status };
    for (const [field, id] of [
      ['warehouseId', query.warehouseId],
      ['supplierId', query.supplierId],
      ['purchaseOrderId', query.purchaseOrderId],
      ['lines.itemId', query.itemId],
    ] as const) {
      if (id !== undefined) filter[field] = new Types.ObjectId(id);
    }
    if (query.from !== undefined || query.to !== undefined) {
      filter.postedAt = {
        ...(query.from === undefined ? {} : { $gte: cairoDayStart(query.from) }),
        ...(query.to === undefined ? {} : { $lt: cairoDayStart(addDaysYmd(query.to, 1)) }),
      };
    }
    // The start of any number the paper in hand may say, as typed, without regard to case.
    if (query.search !== undefined && query.search !== '') {
      const start = new RegExp(`^${escapeRegExp(query.search)}`, 'i');
      filter.$or = [{ number: start }, { purchaseOrderNumber: start }, { deliveryNoteNo: start }];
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

  async get(id: string, ctx: AuthContext): Promise<AdministrationGoodsReceiptDoc> {
    const doc = await this.readable(id, ctx);
    if (doc === null) throw new NotFoundError('goods receipt not found');
    return doc;
  }

  /**
   * The receipt as `get` finds it for this reader, or null where it would 404. A write's answer asks it
   * too: a role may hold `.create` without `.view`, and the answer to a write must not be the read that
   * gate refuses. A key not held selects `own`, which reads no receipt.
   */
  async readable(id: string, ctx: AuthContext): Promise<AdministrationGoodsReceiptDoc | null> {
    return repository.findById(id, scopeSelector(ctx, VIEW));
  }

  /** What this reader may do with the receipt now (P5 plan §4.4). */
  actionsFor(
    doc: AdministrationGoodsReceiptDoc,
    ctx: AuthContext,
  ): AdministrationAvailableActionDto[] {
    return goodsReceiptActions(doc, grantsOver(ctx, String(doc.branchId)));
  }

  /**
   * What the record says beside the receipt (P5 plan §6.12). Of a draft: its order as it stands now, the
   * unit each item is counted in now, the other drafts of the order at this store, and whatever else came
   * of this supplier under the same note's number, in any branch. Once the receipt has ended nothing of
   * that is said: what it holds is what was. Of a posted one: what is left to return of each line, and its
   * posted returns, each opened by the key of returns and not by this one.
   */
  async recordOf(
    doc: AdministrationGoodsReceiptDoc,
    ctx: AuthContext,
  ): Promise<GoodsReceiptRecord> {
    if (!POSTING_CONTENT_EDITABLE[doc.status]) {
      const ended = { order: null, units: null, otherDrafts: [], sameNoteReceipts: [] };
      if (!POSTING_IS_POSTED[doc.status]) return { ...ended, returnable: null, returns: [] };
      const id = String(doc._id);
      const returns = (await goodsReceiptReturnsOf([id])).get(id) ?? [];
      const opensReturn = findsBranchOf(ctx, RETURN_VIEW);
      return {
        ...ended,
        returnable: returnableOf(doc),
        returns: returns.map((ref) => returnOf(ref, opensReturn(ref.branchId))),
      };
    }
    const [order, items, drafts, sameNote] = await Promise.all([
      purchaseOrderForReceipt(String(doc.purchaseOrderId)),
      itemSnapsOf(doc.lines.map(({ itemId }) => String(itemId))),
      repository.draftsAt([String(doc.purchaseOrderId)]),
      doc.deliveryNoteNo === null
        ? []
        : repository.withNote(doc.supplierId, doc.deliveryNoteNo, doc._id),
    ]);
    const others = drafts.filter(
      (draft) => draft.warehouseId.equals(doc.warehouseId) && !draft._id.equals(doc._id),
    );
    const opens = findsBranchOf(ctx, VIEW);
    const writers = await directoryProfileService.resolve(
      [...others, ...sameNote].map(({ createdBy }) => String(createdBy)),
    );
    return {
      order: order === null ? null : orderNow(order, ctx),
      units: unitsNowOf(items),
      otherDrafts: others.map((draft) => draftRefOf(draft, writers)),
      sameNoteReceipts: sameNote.map((other) => noteOf(other, writers, opens(other.branchId))),
      returnable: null,
      returns: [],
    };
  }

  /**
   * A draft on an order and on a store that it delivers to (P5 plan §4.2). The order is found by whoever
   * writes in a branch its lines go to, whatever the top bar has chosen; the store is then held to the key
   * and to that choice (ADR-028), which could not be told from an order out of reach if both were asked
   * at once. A store that has retired since is not refused here: its posting is.
   */
  async create(
    input: CreateAdministrationGoodsReceipt,
    ctx: AuthContext,
  ): Promise<AdministrationGoodsReceiptDoc> {
    const order = await purchaseOrderForReceipt(input.purchaseOrderId);
    if (order === null || !receivesOf(ctx, order)) {
      throw new NotFoundError('purchase order not found');
    }
    refuseIf(otherWarehouseRefusal(order, canonicalId(input.warehouseId)));
    const store = await warehouseToFileOn(input.warehouseId);
    if (store === null) throw new NotFoundError('warehouse not found');
    const branchId = String(store.branchId);
    if (!keyReachesBranch(ctx, CREATE, branchId)) {
      throw new ForbiddenError(`${CREATE} does not reach this store's branch`);
    }
    narrowToBranch(scopeSelector(ctx, CREATE), branchId, 'branchId');
    const lines = await this.linesJudged(order, store.warehouseId, input.lines, []);

    await repository.ensureCollection();
    const doc = await repository.create(
      {
        status: 'draft',
        warehouseId: store.warehouseId,
        warehouse: store.snap,
        branchId: new Types.ObjectId(branchId),
        branch: store.branch,
        ...orderFactsOf(order),
        deliveryNoteNo: input.deliveryNoteNo ?? null,
        notes: input.notes ?? null,
        lines,
      },
      { by: ctx.userId },
    );
    await auditGoodsReceiptCreated(doc);
    return doc;
  }

  /**
   * A draft's edit, on an order that still receives. The lines it sends are judged whole, as a create's;
   * lines it leaves out are kept as they are, and judged again by the posting alone. The order and the
   * store are the receipt's for good, and the store's copy is refreshed.
   */
  async update(
    id: string,
    input: UpdateAdministrationGoodsReceipt,
    ctx: AuthContext,
  ): Promise<AdministrationGoodsReceiptDoc> {
    const { before, scope } = await this.loadFor(CREATE, POSTING_CONTENT_EDITABLE, id, input, ctx);
    const store = await warehouseToFileOn(String(before.warehouseId));
    if (store === null) throw new NotFoundError('warehouse not found');
    const order = await purchaseOrderForReceipt(String(before.purchaseOrderId));
    if (order === null) throw new NotFoundError('purchase order not found');
    const sent = await this.linesJudged(order, before.warehouseId, input.lines ?? [], before.lines);
    const set: Partial<AdministrationGoodsReceiptDoc> = {
      warehouse: store.snap,
      branch: store.branch,
    };
    if (input.lines !== undefined) set.lines = sent;
    if (input.deliveryNoteNo !== undefined) set.deliveryNoteNo = input.deliveryNoteNo;
    if (input.notes !== undefined) set.notes = input.notes;

    await repository.ensureCollection();
    const updated = await repository.updateById(id, set, {
      by: ctx.userId,
      version: input.version,
      scope,
    });
    await auditGoodsReceiptEdited(before, updated);
    return updated;
  }

  /**
   * A draft's cancel, final, whatever became of its order: an order is not ended while a draft stands on
   * it, so this is how it is let go. It has moved nothing and told nobody, so it gives no reason.
   */
  async cancel(
    id: string,
    input: CancelAdministrationStockDocument,
    ctx: AuthContext,
  ): Promise<AdministrationGoodsReceiptDoc> {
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
    await auditGoodsReceiptCancelled(before, after);
    return after;
  }

  /**
   * The receipt an act of `key` writes, from one of the statuses in `from`, held to the plan's order
   * (§4.2): 404, 403, 422, 409. Its files are judged by it too (`goods-receipt-files.ts`), but for the
   * version, which the list's own flow holds.
   */
  async loadFor(
    key: string,
    from: AdministrationPostingGuardSet,
    id: string,
    input: { version?: number },
    ctx: AuthContext,
  ): Promise<{ before: AdministrationGoodsReceiptDoc; scope: ScopeSelector }> {
    const scope = scopeSelector(ctx, key);
    const before = await repository.findById(id, scope);
    if (before === null) throw new NotFoundError('goods receipt not found');
    if (!keyReachesBranch(ctx, key, String(before.branchId))) {
      throw new ForbiddenError(`${key} does not reach this goods receipt's branch`);
    }
    if (!from[before.status]) throw invalidTransition(before.status);
    if (input.version !== undefined) assertCurrentVersion(before, input.version);
    return { before, scope };
  }

  /**
   * Why an act's write matched nothing, read from the receipt as it stands: 404, then 422 once its status
   * no longer defines the act, else 409.
   */
  private async moveMiss(
    id: string,
    from: AdministrationPostingGuardSet,
    scope: ScopeSelector,
  ): Promise<AppError> {
    const current = await repository.findById(id, scope);
    if (current === null) return new NotFoundError('goods receipt not found');
    return from[current.status] ? new StaleDocumentError() : invalidTransition(current.status);
  }

  /**
   * The lines a create or an edit sends, judged together: by the order first, whether it still receives
   * and each line at its place in the body, and then by their items, of which none that is retired enters
   * a store. No line at all still asks the first. Then each copies its line of the order.
   */
  private async linesJudged(
    order: AdministrationPurchaseOrderDoc,
    warehouseId: Types.ObjectId,
    sent: readonly AdministrationGoodsReceiptLine[],
    stored: readonly AdministrationGoodsReceiptLineSub[],
  ): Promise<AdministrationGoodsReceiptLineSub[]> {
    refuseIf(
      receivingRefusal(order, {
        warehouseId: String(warehouseId),
        lines: sent.map(({ poLineId, acceptedQty }, index) => ({ index, poLineId, acceptedQty })),
      }),
    );
    const lines = linesFrom(order, sent, stored);
    const items = await itemSnapsOf(lines.map(({ itemId }) => String(itemId)));
    refuseIf(
      retiredItemsRefusal(
        lines.map(({ itemId, acceptedQty }) => ({
          acceptedQty,
          isActive: items.get(String(itemId))?.item.isActive ?? false,
        })),
      ),
    );
    return lines;
  }
}

export const administrationGoodsReceiptService = new AdministrationGoodsReceiptService();
