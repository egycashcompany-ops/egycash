// The purchase order's service (P4 plan §4.2, §7.8): a draft written from an RFQ's award, changed,
// and cancelled; the register, the record, and what may be ordered of an award now. A draft holds no
// quantity and promises nothing: it is judged on what is read at that moment, and its submission
// (P4.5b) judges it again and claims.
//
// WHAT AN AWARD FIXES, AN ORDER READS. The supplier, the prices, the items and the requests behind
// each line are the award's; the buyer chooses the quotation, the quantities, the warehouses, the
// charges and the words. An order that already cites an award reads it, and the requests behind it,
// without a scope, whoever edits it: one department buys for all (P3Q-2). What its editor is
// answered of the award is their own quotation alone.
import {
  PO_CONTENT_EDITABLE,
  PO_COUNTS_AS_ORDERED,
  cairoYmd,
  toMinorUnits,
  ymdToUtcDate,
  type AdministrationAvailableActionDto,
  type AdministrationPurchaseOrderAwardQuery,
  type AdministrationPurchaseOrderGuardSet,
  type AdministrationPurchaseOrderLineEdit,
  type CancelAdministrationPurchaseOrder,
  type CreateAdministrationPurchaseOrder,
  type ListAdministrationPurchaseOrdersQuery,
  type Paginated,
  type UpdateAdministrationPurchaseOrder,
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
import { itemActiveFor, itemSnapsOf } from '../../catalog/items/index';
import { creatorPlacement } from '../../people/index';
import { grantsOver } from '../../shared/branch-scope';
import { addDaysYmd, cairoDayStart, isExpired } from '../../shared/cairo-day';
import { documentNumberAt, seriesCounterOf } from '../../shared/document-number';
import { assertCurrentVersion, escapeRegExp } from '../../shared/master-data';
import { refuseIf } from '../../shared/refusals';
import { runAdministrationHook } from '../../shared/test-hooks';
import { warehouseSnapsOf } from '../../warehouses/warehouses/index';
import { branchSnap, sourceableLines, type SourceableLine } from '../purchase-requests/index';
import { awardOf, type RfqAwardView, type WinningQuotation } from '../rfqs/index';
import { supplierActiveFor, supplierPartySnapOf, supplierSnapsOf } from '../suppliers/index';
import {
  auditPurchaseOrderCancelled,
  auditPurchaseOrderCreated,
  auditPurchaseOrderEdited,
} from './purchase-order-audit';
import { orderableOffers, type OrderableOffer } from './purchase-order-award';
import { holdingsOf, oldestFirst } from './purchase-order-progress';
import { PURCHASE_ORDER_READ_KEYS, opensOrdersOf } from './purchase-order-readers';
import {
  aboveQuotation,
  cancelReasonRefusal,
  creatorRefusal,
  draftOf,
  inactiveReferencesRefusal,
  invalidTransition,
  moneyOf,
  notAwardedRefusal,
  notSelectedRefusal,
  purchaseOrderActions,
  type OrderCharges,
  type OrderMoney,
} from './purchase-order-rules';
import {
  type AdministrationPurchaseOrderDoc,
  type AdministrationPurchaseOrderLineSub,
} from './purchase-order.model';
import {
  administrationPurchaseOrderRepository as repository,
  ofRfqFilter,
} from './purchase-order.repository';

const VIEW = 'administrationPurchaseOrder.view';
const CREATE = 'administrationPurchaseOrder.create';
const EDIT = 'administrationPurchaseOrder.edit';
const CLOSE = 'administrationPurchaseOrder.close';

/** An id as the database spells it: the contract takes A-F too, and ids compare as strings. */
const canonicalId = (id: string): string => String(new Types.ObjectId(id));

/** A source by what it cites — the request and its line — however the ids were typed. */
const sourceKey = (source: { purchaseRequestId: unknown; prLineId: unknown }): string =>
  `${canonicalId(String(source.purchaseRequestId))}:${canonicalId(String(source.prLineId))}`;

/** The orders' yearly counters, each raised outside the transaction that takes a number. */
const ensureSeriesCounter = seriesCounterOf(repository);

/** This Cairo year's order counter, at every boot; each submission makes sure of its own year's. */
export const ensurePurchaseOrderNumberCounter = async (at = new Date()): Promise<void> => {
  await ensureSeriesCounter(documentNumberAt('purchaseOrder', at).series);
};

/** An award and the one quotation of it an order is written from. */
interface ChosenOffer {
  award: RfqAwardView;
  quotation: WinningQuotation;
}

const chosenFrom = (award: RfqAwardView | null, quotationId: string): ChosenOffer | null => {
  const quotation = award?.quotations.find((one) => String(one.quotationId) === quotationId);
  return award === null || quotation === undefined ? null : { award, quotation };
};

/** Of an award, the quotation a draft was written from, and no other. */
const ownQuotation = (
  { quotations }: RfqAwardView,
  quotationId: Types.ObjectId | null,
): WinningQuotation[] => quotations.filter((one) => quotationId?.equals(one.quotationId) === true);

/** What the record says beside the order itself (P4 plan §6.7). */
export interface PurchaseOrderRecord {
  /** What the award's quotation said, and whether its last day had passed; null with no award. */
  award: (ChosenOffer & { expired: boolean }) | null;
  aboveQuotation: { adjustment: boolean; tax: boolean };
  /** The other orders of the award that the reader may open, newest first; never a draft. */
  otherOrders: AdministrationPurchaseOrderDoc[];
}

class AdministrationPurchaseOrderService {
  /** The register, newest first, within the reader's `.view` reach. */
  async list(
    query: ListAdministrationPurchaseOrdersQuery,
    ctx: AuthContext,
  ): Promise<Paginated<AdministrationPurchaseOrderDoc>> {
    const filter: Record<string, unknown> = {};
    if (query.status !== undefined) filter.status = { $in: query.status };
    if (query.supplierId !== undefined) filter.supplierId = new Types.ObjectId(query.supplierId);
    if (query.rfqId !== undefined) filter.rfqId = ofRfqFilter(query.rfqId);
    if (query.purchaseRequestId !== undefined) {
      filter['lines.sources.purchaseRequestId'] = new Types.ObjectId(query.purchaseRequestId);
    }
    if (query.from !== undefined || query.to !== undefined) {
      filter.createdAt = {
        ...(query.from === undefined ? {} : { $gte: cairoDayStart(query.from) }),
        ...(query.to === undefined ? {} : { $lt: cairoDayStart(addDaysYmd(query.to, 1)) }),
      };
    }
    // The start of a number as typed, or any part of the supplier's name, without regard to case. A
    // draft that was never submitted has no number, and is found by its supplier alone.
    if (query.search !== undefined && query.search !== '') {
      const anywhere = new RegExp(escapeRegExp(query.search), 'i');
      filter.$or = [
        { number: new RegExp(`^${escapeRegExp(query.search)}`, 'i') },
        { 'supplier.name.ar': anywhere },
        { 'supplier.name.en': anywhere },
      ];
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

  async get(id: string, ctx: AuthContext): Promise<AdministrationPurchaseOrderDoc> {
    const doc = await this.readable(id, ctx);
    if (doc === null) throw new NotFoundError('purchase order not found');
    return doc;
  }

  /**
   * The order as `get` finds it for this reader, or null where it would 404. A write's answer asks it
   * too: a role may hold `.edit` or `.close` without a key that reads, and the answer to a write must
   * not be the read that gate refuses.
   */
  async readable(id: string, ctx: AuthContext): Promise<AdministrationPurchaseOrderDoc | null> {
    for (const key of PURCHASE_ORDER_READ_KEYS) {
      if (!hasPermission(ctx, key)) continue;
      const doc = await repository.findById(id, scopeSelector(ctx, key));
      if (doc !== null) return doc;
    }
    return null;
  }

  /** What this reader may do with the order now (P4 plan §4.4). */
  actionsFor(
    doc: AdministrationPurchaseOrderDoc,
    ctx: AuthContext,
  ): AdministrationAvailableActionDto[] {
    return purchaseOrderActions({
      status: doc.status,
      ...grantsOver(ctx, String(doc.branchId)),
    });
  }

  /**
   * What the record says beside the order: the offer behind it, the other orders of its award that
   * this reader may open, and whether the quotation's orders carry together more than it said. The
   * mark counts every live order, opened or not, and names none; an order that ended without buying
   * carries nothing, so its own record has none.
   */
  async recordOf(
    doc: AdministrationPurchaseOrderDoc,
    ctx: AuthContext,
  ): Promise<PurchaseOrderRecord> {
    const none = {
      award: null,
      aboveQuotation: { adjustment: false, tax: false },
      otherOrders: [],
    };
    if (doc.rfqId === null) return none;
    const [chosen, orders] = await Promise.all([
      this.offerBehind(doc),
      repository.ofRfq(String(doc.rfqId)),
    ]);
    const others = orders.filter((order) => !order._id.equals(doc._id));
    const opens = opensOrdersOf(ctx);
    const otherOrders = others.filter(
      ({ status, number, branchId }) =>
        number !== null && !PO_CONTENT_EDITABLE[status] && opens(branchId),
    );
    if (chosen === null) return { ...none, otherOrders };

    const { quotation } = chosen;
    const isDraft = PO_CONTENT_EDITABLE[doc.status];
    const judgedAt = isDraft ? new Date() : (doc.submittedAt ?? new Date());
    const live = others.filter(
      ({ status, quotationId }) =>
        PO_COUNTS_AS_ORDERED[status] && quotationId?.equals(quotation.quotationId) === true,
    );
    return {
      award: { ...chosen, expired: isExpired(quotation.validUntil, cairoYmd(judgedAt)) },
      aboveQuotation:
        isDraft || PO_COUNTS_AS_ORDERED[doc.status]
          ? aboveQuotation([doc, ...live], quotation)
          : none.aboveQuotation,
      otherOrders,
    };
  }

  /**
   * What may be ordered of an award now, for a new draft or for the one being edited. A new one needs
   * `.create`, and an RFQ the caller may open; a draft that already cites the RFQ is found under
   * `.edit` and reads it without a scope. So a draft is answered with its own quotation alone: an
   * order never changes it, and what the other suppliers asked is for whoever may open the RFQ.
   */
  async awardToOrder(
    { rfqId, purchaseOrderId }: AdministrationPurchaseOrderAwardQuery,
    ctx: AuthContext,
  ): Promise<{ award: RfqAwardView; offers: OrderableOffer[]; at: Date }> {
    let draft: AdministrationPurchaseOrderDoc | null = null;
    if (purchaseOrderId === undefined) {
      if (!hasPermission(ctx, CREATE)) throw new ForbiddenError(`${CREATE} is required`);
    } else {
      draft = await repository.findById(purchaseOrderId, scopeSelector(ctx, EDIT));
      if (draft === null || String(draft.rfqId) !== canonicalId(rfqId)) {
        throw new NotFoundError('purchase order not found');
      }
      if (!PO_CONTENT_EDITABLE[draft.status]) throw invalidTransition(draft.status);
    }
    const whole = await awardOf(rfqId, draft === null ? ctx : null);
    if (whole === null) throw notAwardedRefusal();
    const award =
      draft === null ? whole : { ...whole, quotations: ownQuotation(whole, draft.quotationId) };
    const sources = award.quotations.flatMap(({ lines }) => lines.flatMap((line) => line.sources));
    const [found, orders] = await Promise.all([
      this.sourcesFound(sources),
      repository.ofRfq(String(award.rfqId)),
    ]);
    const offers = orderableOffers(award, (source) => found.get(sourceKey(source)) ?? null, orders);
    return { award, offers, at: new Date() };
  }

  async create(
    input: CreateAdministrationPurchaseOrder,
    ctx: AuthContext,
  ): Promise<AdministrationPurchaseOrderDoc> {
    const placement = await creatorPlacement(ctx.userId);
    if (placement.problem !== null) throw creatorRefusal(placement.problem);
    const { branchId, copyId, departmentName } = placement;
    // As an RFQ's create: a key that does not reach the branch files nothing there, and one that does
    // still files under the top bar's choice (ADR-028).
    if (!keyReachesBranch(ctx, CREATE, branchId)) {
      throw new ForbiddenError(`${CREATE} does not reach this branch`);
    }
    narrowToBranch(scopeSelector(ctx, CREATE), branchId, 'branchId');

    const award = await awardOf(input.rfqId, ctx);
    if (award === null) throw notAwardedRefusal();
    const chosen = chosenFrom(award, canonicalId(input.quotationId));
    if (chosen === null) throw notSelectedRefusal();
    const { quotation } = chosen;
    const charges: OrderCharges = {
      adjustmentMinor: toMinorUnits(input.adjustment ?? 0),
      adjustmentNote: input.adjustmentNote ?? null,
      taxMinor: toMinorUnits(input.tax),
    };
    const { entries, money, retired } = await this.linesFrom(input.lines, [], chosen, charges);
    const supplier = await this.supplierNow(quotation);
    refuseIf(inactiveReferencesRefusal({ ...retired, supplier: supplier.retired }));

    await repository.ensureCollection();
    const doc = await repository.create(
      {
        number: null,
        status: 'draft',
        branchId: new Types.ObjectId(branchId),
        branch: await branchSnap(branchId),
        departmentId: new Types.ObjectId(copyId),
        departmentName,
        rfqId: award.rfqId,
        rfqNumber: award.number,
        quotationId: quotation.quotationId,
        supplierQuoteRef: quotation.supplierQuoteRef,
        offerValidUntil: quotation.validUntil,
        awardedByUserId: award.awardedByUserId,
        supplierId: quotation.supplierId,
        supplier: supplier.snap,
        expectedDeliveryAt:
          input.expectedDeliveryAt === undefined ? null : ymdToUtcDate(input.expectedDeliveryAt),
        // The quotation's own words unless the buyer said others, or none.
        deliveryTerms:
          input.deliveryTerms === undefined ? quotation.deliveryTerms : input.deliveryTerms,
        paymentTerms:
          input.paymentTerms === undefined ? quotation.paymentTerms : input.paymentTerms,
        notes: input.notes === undefined ? quotation.notes : input.notes,
        currency: quotation.currency,
        ...withTotals(entries, money),
        ...charges,
        expiredOfferNote: input.expiredOfferNote ?? null,
      },
      { by: ctx.userId },
    );
    await auditPurchaseOrderCreated(doc);
    return doc;
  }

  /**
   * A draft's edit. The lines it sends are judged whole, as they are named now, and so are the
   * references they stand on; lines it leaves out are kept as they are, their snapshots alone
   * refreshed, and nothing in them refused (P4 plan §7.3): a request cut or a warehouse retired since
   * must not stop the buyer from saving a word, and the submission reads both again.
   */
  async update(
    id: string,
    input: UpdateAdministrationPurchaseOrder,
    ctx: AuthContext,
  ): Promise<AdministrationPurchaseOrderDoc> {
    const { before, scope } = await this.loadFor(EDIT, PO_CONTENT_EDITABLE, id, input, ctx);
    const chosen = await this.offerBehind(before);
    if (chosen === null) throw notSelectedRefusal();
    const supplier = await this.supplierNow(chosen.quotation);
    const charges: OrderCharges = {
      adjustmentMinor:
        input.adjustment === undefined
          ? before.adjustmentMinor
          : toMinorUnits(input.adjustment ?? 0),
      adjustmentNote:
        input.adjustmentNote === undefined ? before.adjustmentNote : input.adjustmentNote,
      taxMinor: input.tax === undefined ? before.taxMinor : toMinorUnits(input.tax),
    };
    let entries: AdministrationPurchaseOrderLineSub[];
    let money: OrderMoney;
    if (input.lines === undefined) {
      const stored = moneyOf(before.lines, charges);
      if (stored.refusal !== null) throw stored.refusal;
      ({ money } = stored);
      entries = await this.linesNow(before.lines);
    } else {
      const sent = await this.linesFrom(input.lines, before.lines, chosen, charges);
      refuseIf(inactiveReferencesRefusal({ ...sent.retired, supplier: supplier.retired }));
      ({ entries, money } = sent);
    }

    // Never the branch, nor the award: an order stays filed where it was drafted, and for another
    // supplier the buyer writes another order.
    const set: Partial<AdministrationPurchaseOrderDoc> = {
      branch: await branchSnap(String(before.branchId)),
      supplier: supplier.snap,
      ...withTotals(entries, money),
      ...charges,
    };
    if (input.expectedDeliveryAt !== undefined) {
      set.expectedDeliveryAt =
        input.expectedDeliveryAt === null ? null : ymdToUtcDate(input.expectedDeliveryAt);
    }
    if (input.deliveryTerms !== undefined) set.deliveryTerms = input.deliveryTerms;
    if (input.paymentTerms !== undefined) set.paymentTerms = input.paymentTerms;
    if (input.notes !== undefined) set.notes = input.notes;
    if (input.expiredOfferNote !== undefined) set.expiredOfferNote = input.expiredOfferNote;

    await repository.ensureCollection();
    const updated = await repository.updateById(id, set, {
      by: ctx.userId,
      version: input.version,
      scope,
    });
    await auditPurchaseOrderEdited(before, updated);
    return updated;
  }

  /**
   * A draft cancelled (PO9): it holds no quantity, so the order alone is written. One that took a
   * number, and was returned, says why.
   */
  async cancel(
    id: string,
    input: CancelAdministrationPurchaseOrder,
    ctx: AuthContext,
  ): Promise<AdministrationPurchaseOrderDoc> {
    const { before, scope } = await this.loadFor(CLOSE, PO_CONTENT_EDITABLE, id, input, ctx);
    refuseIf(cancelReasonRefusal(before, input.reason));

    await repository.ensureCollection();
    await runAdministrationHook('purchaseOrder.cancel.beforeWrite');
    const after = await repository.moveStatus(
      id,
      { version: input.version, from: PO_CONTENT_EDITABLE },
      {
        status: 'cancelled',
        cancelledAt: new Date(),
        cancelledByUserId: new Types.ObjectId(ctx.userId),
        cancelReason: input.reason ?? null,
      },
      ctx.userId,
      scope,
    );
    if (after === null) throw await this.moveMiss(id, PO_CONTENT_EDITABLE, scope);
    await auditPurchaseOrderCancelled(before, after);
    return after;
  }

  /**
   * The order an act of `key` writes, from one of the statuses in `from`, held to the order of P4
   * plan §4.2: 404, 403, 422, 409.
   */
  private async loadFor(
    key: string,
    from: AdministrationPurchaseOrderGuardSet,
    id: string,
    { version }: { version: number },
    ctx: AuthContext,
  ): Promise<{ before: AdministrationPurchaseOrderDoc; scope: ScopeSelector }> {
    const scope = scopeSelector(ctx, key);
    const before = await repository.findById(id, scope);
    if (before === null) throw new NotFoundError('purchase order not found');
    if (!keyReachesBranch(ctx, key, String(before.branchId))) {
      throw new ForbiddenError(`${key} does not reach this purchase order's branch`);
    }
    if (!from[before.status]) throw invalidTransition(before.status);
    assertCurrentVersion(before, version);
    return { before, scope };
  }

  /**
   * Why a move of the status matched nothing, read from the order as it stands: 404, then 422 once
   * its status no longer defines the act, else 409.
   */
  private async moveMiss(
    id: string,
    from: AdministrationPurchaseOrderGuardSet,
    scope: ScopeSelector,
  ): Promise<AppError> {
    const current = await repository.findById(id, scope);
    if (current === null) return new NotFoundError('purchase order not found');
    return from[current.status] ? new StaleDocumentError() : invalidTransition(current.status);
  }

  /** The award and the offer an order was written from, read as they stand and without a scope. */
  private async offerBehind(doc: AdministrationPurchaseOrderDoc): Promise<ChosenOffer | null> {
    if (doc.rfqId === null) return null;
    return chosenFrom(await awardOf(String(doc.rfqId), null), String(doc.quotationId));
  }

  /** The purchase-request lines these sources name, by `sourceKey`, null where the read finds none. */
  private async sourcesFound(
    sources: readonly { purchaseRequestId: unknown; prLineId: unknown }[],
  ): Promise<ReadonlyMap<string, SourceableLine | null>> {
    const cited = sources.map((source) => ({
      purchaseRequestId: String(source.purchaseRequestId),
      prLineId: String(source.prLineId),
    }));
    const answers = await sourceableLines(cited, null);
    return new Map(cited.map((source, i) => [sourceKey(source), answers[i] ?? null]));
  }

  /** The supplier the award chose: their snapshot as it reads now, and whether they are retired. */
  private async supplierNow({
    supplierId,
    supplier,
  }: WinningQuotation): Promise<{ snap: WinningQuotation['supplier']; retired: boolean }> {
    const id = String(supplierId);
    const [snap, named] = await Promise.all([supplierPartySnapOf(id), supplierSnapsOf([id])]);
    const current = named.get(id);
    return {
      snap: snap ?? supplier,
      retired: current === undefined || !supplierActiveFor(current.supplier, 'newReference'),
    };
  }

  /**
   * The lines a create or an edit sends, as the draft will hold them, and what they come to with its
   * charges: each judged against the offer it buys, the live orders of the award and the requests
   * behind it, in one answer with the charges, then its item and its warehouse copied. An edit's line
   * keeps the id it is sent with; a source keeps no order of its own, for the oldest request comes
   * first. `stored` are the draft's lines, whose ids an edit may keep.
   */
  private async linesFrom(
    sent: readonly AdministrationPurchaseOrderLineEdit[],
    stored: readonly AdministrationPurchaseOrderLineSub[],
    { award, quotation }: ChosenOffer,
    charges: OrderCharges,
  ): Promise<{
    entries: AdministrationPurchaseOrderLineSub[];
    money: OrderMoney;
    retired: { warehouses: number[]; items: number[] };
  }> {
    const [found, orders] = await Promise.all([
      this.sourcesFound(sent.flatMap((line) => line.sources)),
      repository.ofRfq(String(award.rfqId)),
    ]);
    const holdings = holdingsOf(orders);
    const wanted = sent.map((line) => {
      const quotationLineId = canonicalId(line.quotationLineId);
      const won = quotation.lines.find((one) => String(one.quotationLineId) === quotationLineId);
      const asked = new Set(won?.sources.map(sourceKey));
      return {
        ...line,
        lineId: line.lineId === undefined ? undefined : canonicalId(line.lineId),
        won,
        offer:
          won === undefined
            ? null
            : {
                quotationLineId,
                leftQty: Math.max(0, won.offeredQty - holdings.ofOffer(quotationLineId)),
                unitPriceMinor: won.unitPriceMinor,
              },
        sources: line.sources.map((source) => {
          const key = sourceKey(source);
          return { ...source, key, cited: asked.has(key), found: found.get(key) ?? null };
        }),
      };
    });
    const storedLineIds = new Set(stored.map((line) => String(line._id)));
    const { money, refusal } = draftOf(wanted, storedLineIds, charges);
    if (refusal !== null) throw refusal;

    // From here every line names one the award gave this quotation.
    const [items, warehouses] = await Promise.all([
      itemSnapsOf(wanted.map(({ won }) => String(won?.itemId))),
      warehouseSnapsOf(wanted.flatMap((line) => line.deliveryWarehouseId ?? [])),
    ]);
    const retired: { warehouses: number[]; items: number[] } = { warehouses: [], items: [] };
    const entries = wanted.flatMap((line, i): AdministrationPurchaseOrderLineSub[] => {
      const { won, deliveryWarehouseId } = line;
      if (won === undefined) return [];
      const item = items.get(String(won.itemId));
      if (item === undefined) throw new NotFoundError(`lines[${String(i)}]: item not found`);
      if (!itemActiveFor(item.item, 'newReference')) retired.items.push(i);
      const warehouse =
        deliveryWarehouseId === undefined
          ? null
          : (warehouses.get(canonicalId(deliveryWarehouseId)) ?? null);
      if (deliveryWarehouseId !== undefined && warehouse === null) {
        throw new NotFoundError(`lines[${String(i)}]: warehouse not found`);
      }
      if (warehouse?.isActive === false) retired.warehouses.push(i);
      const sources = line.sources
        .map((source) => ({ ...source, approvedAt: source.found?.approvedAt ?? null }))
        .sort(oldestFirst);
      return [
        {
          _id: new Types.ObjectId(line.lineId),
          quotationLineId: won.quotationLineId,
          rfqLineId: won.rfqLineId,
          sources: sources.map((source) => ({
            purchaseRequestId: new Types.ObjectId(source.purchaseRequestId),
            purchaseRequestNumber: source.found?.number ?? null,
            prLineId: new Types.ObjectId(source.prLineId),
            qty: source.qty,
          })),
          itemId: won.itemId,
          ...item.snap,
          unitId: won.unitId,
          qty: sources.reduce((sum, source) => sum + source.qty, 0),
          unitPriceMinor: won.unitPriceMinor,
          lineTotalMinor: 0,
          deliveryWarehouseId: warehouse?.warehouseId ?? null,
          deliveryBranchId: warehouse?.branchId ?? null,
          deliveryWarehouse: warehouse?.snap ?? null,
          receivedQty: 0,
          cancelledQty: 0,
          notes: line.notes ?? null,
        },
      ];
    });
    return { entries, money, retired };
  }

  /** The stored lines, each under its id, its item's and its warehouse's snapshots read again. */
  private async linesNow(
    stored: readonly AdministrationPurchaseOrderLineSub[],
  ): Promise<AdministrationPurchaseOrderLineSub[]> {
    const [items, warehouses] = await Promise.all([
      itemSnapsOf(stored.map((line) => String(line.itemId))),
      warehouseSnapsOf(stored.flatMap((line) => idOf(line.deliveryWarehouseId))),
    ]);
    return stored.map((line) => ({
      ...line,
      ...items.get(String(line.itemId))?.snap,
      deliveryWarehouse:
        warehouses.get(String(line.deliveryWarehouseId))?.snap ?? line.deliveryWarehouse,
    }));
  }
}

const idOf = (id: Types.ObjectId | null): string[] => (id === null ? [] : [String(id)]);

/** The lines with their totals, and the order's own, as one save writes them. */
const withTotals = (
  lines: readonly AdministrationPurchaseOrderLineSub[],
  { lineTotalsMinor, totalMinor, finalTotalMinor }: OrderMoney,
): Pick<AdministrationPurchaseOrderDoc, 'lines' | 'totalMinor' | 'finalTotalMinor'> => ({
  lines: lines.map((line, i) => ({ ...line, lineTotalMinor: lineTotalsMinor[i] ?? 0 })),
  totalMinor,
  finalTotalMinor,
});

export const administrationPurchaseOrderService = new AdministrationPurchaseOrderService();
