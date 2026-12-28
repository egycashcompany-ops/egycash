// The purchase order's service (P4 plan §4.2, §7.8): a draft written from an RFQ's award and changed;
// the register, as a file too, the record, and what may be ordered of an award now; its submission; its
// decisions and its return; its paper and its issue to the supplier; and its cancel, the cancel of what
// is left of it, or its short-close. A draft holds no quantity and promises nothing: it is judged on
// what is read at that moment, and its submission judges it again, for good, and claims.
//
// WHAT AN AWARD FIXES, AN ORDER READS. The supplier, the prices, the items and the requests behind
// each line are the award's; the buyer chooses the quotation, the quantities, the warehouses, the
// charges and the words. An order that already cites an award reads it, and the requests behind it,
// without a scope, whoever edits it: one department buys for all (P3Q-2). What its editor is
// answered of the award is their own quotation alone.
//
// WHAT AN ORDER HOLDS (§7.5) is claimed as it is submitted, and goes back as it is rejected, returned
// or cancelled, whole or in part, or as it ends short: each act writes the order and then, in the same
// transaction, the requests it holds of, both or neither.
//
// WHAT ARRIVES (P5 plan §7.8, §7.10) is written by `purchase-order-receiving.ts`, in the transaction of
// the goods receipt or the return that posts it. Whether one stands on the order is asked here of the
// goods receipts, and decides which act ends it.
import {
  PO_APPROVAL_PENDING,
  PO_CANCELLABLE,
  PO_CONTENT_EDITABLE,
  PO_COUNTS_AS_ORDERED,
  PO_ISSUABLE,
  PO_RECEIVABLE,
  PO_REMAINDER_CANCELLABLE,
  cairoYmd,
  formatAdministrationNumber,
  toMinorUnits,
  ymdToUtcDate,
  type AdministrationAvailableActionDto,
  type AdministrationPurchaseOrderAwardQuery,
  type AdministrationPurchaseOrderGuardSet,
  type AdministrationPurchaseOrderLineEdit,
  type AdministrationPurchaseOrderPaperDto,
  type AdministrationPurchaseOrderStatus,
  type ApprovalTrailDto,
  type CancelAdministrationPurchaseOrder,
  type CancelAdministrationPurchaseOrderRemainder,
  type CloseAdministrationPurchaseOrder,
  type CreateAdministrationPurchaseOrder,
  type DecideAdministrationPurchaseOrder,
  type ExportAdministrationPurchaseOrdersQuery,
  type IssueAdministrationPurchaseOrder,
  type ListAdministrationPurchaseOrdersAwaitingDecisionQuery,
  type ListAdministrationPurchaseOrdersQuery,
  type LocalizedString,
  type Paginated,
  type ReturnAdministrationPurchaseOrder,
  type SubmitAdministrationPurchaseOrder,
  type UpdateAdministrationPurchaseOrder,
} from '@ecms/contracts';
import { Types, type ClientSession } from 'mongoose';
import { directoryProfileService } from '../../../../platform/directory';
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
import { itemActiveFor, itemSnapsOf } from '../../catalog/items/index';
import { creatorPlacement } from '../../people/index';
import { deciderNameOf, storedEntriesOf } from '../../shared/approval-trail';
import {
  approvalNotPending,
  approvalNotYourStep,
  approvalUnitOf,
  chainForSubmission,
  decideOnChain,
  firstUnsettledRung,
  purchaseOrderApprovalType,
  trailOnChain,
} from '../../shared/approvals';
import { findsBranchOf, grantsOver } from '../../shared/branch-scope';
import { addDaysYmd, cairoDayStart, isExpired } from '../../shared/cairo-day';
import { APPROVAL_OVERRIDE } from '../../shared/chain-acts';
import { nextNumber } from '../../shared/counter.model';
import { documentNumberAt, seriesCounterOf } from '../../shared/document-number';
import { statusesWhere } from '../../shared/lifecycle';
import { assertCurrentVersion, escapeRegExp } from '../../shared/master-data';
import { refuseIf, rejectionReasonRefusal } from '../../shared/refusals';
import { barredFrom, separationOfDutiesRefusal } from '../../shared/separation-of-duties';
import { signatoriesInForce } from '../../shared/signatories';
import { runAdministrationHook } from '../../shared/test-hooks';
import { warehouseSnapsOf } from '../../warehouses/warehouses/index';
import {
  administrationProcurementPolicyService as policy,
  bandFor,
  policyBandsOf,
} from '../procurement-policy/index';
import {
  administrationPurchaseRequestService,
  announcePurchaseRequestClosed,
  auditPurchaseRequestClosed,
  branchSnap,
  claimPurchaseRequestLines,
  closedRequestNumbers,
  giveBackPurchaseRequestLines,
  notifyDeliveryEnded,
  notifyDeliveryEndedOfClosed,
  notifyOrderCancelled,
  notifyOrdered,
  settlePurchaseRequests,
  signalPurchaseRequests,
  sourceableLines,
  type SourceableLine,
} from '../purchase-requests/index';
import {
  awardOf,
  rfqsReady,
  touchAwarded,
  type RfqAwardView,
  type WinningQuotation,
} from '../rfqs/index';
import { supplierActiveFor, supplierPartySnapOf, supplierSnapsOf } from '../suppliers/index';
import {
  purchaseOrderApprovers,
  purchaseOrderSubject,
  purchaseOrderTrail,
} from './purchase-order-approval';
import {
  auditPurchaseOrderCancelled,
  auditPurchaseOrderCreated,
  auditPurchaseOrderDecided,
  auditPurchaseOrderEdited,
  auditPurchaseOrderIssued,
  auditPurchaseOrderPrinted,
  auditPurchaseOrderRemainderCancelled,
  auditPurchaseOrderReturned,
  auditPurchaseOrderShortClosed,
  auditPurchaseOrderSubmitted,
  type CutLine,
  type MovedQuantities,
} from './purchase-order-audit';
import { orderableOffers, type OrderableOffer } from './purchase-order-award';
import { openClaimsOf } from './purchase-order-citations';
import {
  announcePurchaseOrderApproved,
  announcePurchaseOrderCancelled,
  announcePurchaseOrderClosed,
  announcePurchaseOrderIssued,
  announcePurchaseOrderRejected,
  announcePurchaseOrderSubmitted,
} from './purchase-order-events';
import {
  notifyApproved,
  notifyAwaitingDecision,
  notifyCancelled,
  notifyRejected,
  notifyReturned,
  notifyStuck,
} from './purchase-order-notices';
import { purchaseOrderPaper } from './purchase-order-paper';
import {
  citedRequestIds,
  heldSourcesOf,
  holdingsOf,
  holdsMoreThanOffered,
  oldestFirst,
  releasedSourcesOf,
  type HeldSource,
} from './purchase-order-progress';
import { PURCHASE_ORDER_READ_KEYS, opensOrdersOf } from './purchase-order-readers';
import { NO_RECEIPTS, purchaseOrderReceiptsOf } from './purchase-order-receipts';
import {
  PURCHASE_ORDER_SIGNATORIES,
  aboveQuotation,
  cancelReasonRefusal,
  creatorRefusal,
  cutsToEnd,
  draftOf,
  endRefusal,
  inactiveReferencesRefusal,
  invalidTransition,
  leavesNothingToCome,
  moneyOf,
  notAwardedRefusal,
  notSelectedRefusal,
  printRefusal,
  printsAs,
  purchaseOrderActions,
  remainderCuts,
  remainderRefusal,
  submissionProblems,
  type OrderCharges,
  type OrderMoney,
  type OrderProblem,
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
const APPROVE = 'administrationPurchaseOrder.approve';
const PRINT = 'administrationPurchaseOrder.print';
const ISSUE = 'administrationPurchaseOrder.issue';
const CLOSE = 'administrationPurchaseOrder.close';
const EXPORT = 'administrationPurchaseOrder.export';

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

/** What the record says of the order's end (P5 plan §6.8), whoever reads it. */
export interface PurchaseOrderClosing {
  /** Who ended it short; null on any other order. */
  closedByName: LocalizedString | null;
  /** While it is still to receive, the numbers of the closed requests it holds something of. */
  closedRequests: string[];
}

class AdministrationPurchaseOrderService {
  /** The register, newest first, within the reader's `.view` reach. */
  async list(
    query: ListAdministrationPurchaseOrdersQuery,
    ctx: AuthContext,
  ): Promise<Paginated<AdministrationPurchaseOrderDoc>> {
    return repository.list({
      filter: this.registerFilter(query),
      page: query.page,
      pageSize: query.pageSize,
      sortBy: 'createdAt',
      sortDir: 'desc',
      sortableFields: ['createdAt'],
      scope: scopeSelector(ctx, VIEW),
    });
  }

  /**
   * What the register's file holds (P4 plan §8.5): every order the filters find within `.export`'s own
   * reach, whatever the caller's `.view` reaches.
   */
  toExport(
    query: ExportAdministrationPurchaseOrdersQuery,
    ctx: AuthContext,
  ): ReturnType<typeof repository.toExport> {
    return repository.toExport(this.registerFilter(query), scopeSelector(ctx, EXPORT));
  }

  /** The register's filters, which its file takes too. */
  private registerFilter(query: ExportAdministrationPurchaseOrdersQuery): Record<string, unknown> {
    const filter: Record<string, unknown> = {};
    if (query.status !== undefined) filter.status = { $in: query.status };
    if (query.receiptStatus !== undefined) filter.receiptStatus = { $in: query.receiptStatus };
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
    return filter;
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

  /** The current round as this reader sees it, or null while the order holds no pin. */
  readonly trailFor = purchaseOrderTrail;

  /**
   * What this reader may do with the order now (P4 plan §4.4), `trail` as `trailFor` answered it. What
   * stands on an issued order is asked of the goods receipts, for whoever may end it alone.
   */
  async actionsFor(
    doc: AdministrationPurchaseOrderDoc,
    ctx: AuthContext,
    trail: ApprovalTrailDto | null,
  ): Promise<AdministrationAvailableActionDto[]> {
    const receipts =
      PO_RECEIVABLE[doc.status] && hasPermission(ctx, CLOSE)
        ? await purchaseOrderReceiptsOf(String(doc._id))
        : NO_RECEIPTS;
    return purchaseOrderActions(doc, {
      userId: ctx.userId,
      ...grantsOver(ctx, String(doc.branchId)),
      loads: (key) => findsBranchOf(ctx, key)(doc.branchId),
      place: trail,
      receipts,
    });
  }

  /** What the record says of the order's end: its requests are read unscoped, as its lines name them. */
  async closingOf(doc: AdministrationPurchaseOrderDoc): Promise<PurchaseOrderClosing> {
    const closedBy = doc.closedByUserId ?? null;
    const [people, closedRequests] = await Promise.all([
      directoryProfileService.resolve(idOf(closedBy)),
      PO_RECEIVABLE[doc.status] ? closedRequestNumbers(requestsHeldBy(doc)) : [],
    ]);
    return { closedByName: people.get(String(closedBy))?.displayName ?? null, closedRequests };
  }

  /**
   * What awaits a decision within the reader's `.approve` reach, the oldest submission first. Not
   * "mine to decide now": whoever stands on a later rung may decide early (ADR-041 decision 3), and
   * the record says who may.
   */
  async awaitingDecision(
    query: ListAdministrationPurchaseOrdersAwaitingDecisionQuery,
    ctx: AuthContext,
  ): Promise<Paginated<AdministrationPurchaseOrderDoc>> {
    return repository.list({
      filter: { status: { $in: statusesWhere(PO_APPROVAL_PENDING) } },
      page: query.page,
      pageSize: query.pageSize,
      sortBy: 'submittedAt',
      sortDir: 'asc',
      sortableFields: ['submittedAt'],
      scope: scopeSelector(ctx, APPROVE),
    });
  }

  /** Whom the order waits on now, or null once it waits on nobody (`purchase-order-desk.ts`). */
  async awaitedApprovers(id: string): Promise<string[] | null> {
    const doc = await repository.findById(id);
    if (doc === null || !PO_APPROVAL_PENDING[doc.status]) return null;
    return (await purchaseOrderApprovers(doc)) ?? [];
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
   * A draft sent to the chain of its band (PO2; P4 plan §4.2): judged whole again, then numbered, its
   * quantities claimed and its chain pinned, all in one transaction or not at all. A returned order
   * keeps its number, and takes the band of its new total.
   *
   * THE ORDER OF THE WRITES. The number, so that submissions wait for one another on their series' row;
   * the order itself; the RFQ's touch, on which two submissions of one award meet, so that the second
   * counts what the first took; then the requests, ascending. The policy and the chain are read
   * before: an edit of either that lands meanwhile applies to the next submission.
   *
   * What it loses to another act is said by a second reading, once nothing of it was written: its
   * status, its version, then each line with what is left of it.
   */
  async submit(
    id: string,
    input: SubmitAdministrationPurchaseOrder,
    ctx: AuthContext,
  ): Promise<AdministrationPurchaseOrderDoc> {
    const { before, scope } = await this.loadFor(CREATE, PO_CONTENT_EDITABLE, id, input, ctx);
    // One instant for what is judged by the day, the stamp, and the number's year (OD-57 A).
    const submittedAt = new Date();
    const { award, quotation, entries, money, supplier } = await this.toSubmit(before, submittedAt);
    const band = bandFor(policyBandsOf(await policy.ensure()), money.totalMinor);
    const approvalRequestType = purchaseOrderApprovalType(band.approvalBand);
    const { pin, approvers } = await chainForSubmission(
      approvalRequestType,
      await approvalUnitOf(before),
      barredFrom({ ...before, submittedBy: ctx.userId }, 'decide'),
    );
    const content: Partial<AdministrationPurchaseOrderDoc> = {
      status: 'pendingApproval',
      approvalRequestType,
      approvalWorkflowId: new Types.ObjectId(pin.workflowId),
      approvalChainShape: [...pin.steps],
      signatories: await signatoriesInForce(PURCHASE_ORDER_SIGNATORIES),
      submittedAt,
      submittedBy: new Types.ObjectId(ctx.userId),
      branch: await branchSnap(String(before.branchId)),
      supplier,
      ...withTotals(entries, money),
    };
    const numbering =
      before.number === null ? documentNumberAt('purchaseOrder', submittedAt) : null;

    await repository.ensureCollection();
    await rfqsReady();
    await administrationPurchaseRequestService.ready();
    if (numbering !== null) await ensureSeriesCounter(numbering.series);
    await runAdministrationHook('purchaseOrder.submit.beforeWrite');
    const rfqId = String(award.rfqId);
    const written = async (
      session: ClientSession,
    ): Promise<{ after: AdministrationPurchaseOrderDoc; claimed: MovedQuantities }> => {
      const numbered: Partial<AdministrationPurchaseOrderDoc> = {};
      if (numbering !== null) {
        const { kind, year, key } = numbering.series;
        numbered.number = formatAdministrationNumber(kind, year, await nextNumber(key, session));
        numbered.businessDate = numbering.businessDate;
      }
      const after = await repository.moveStatus(
        id,
        { version: input.version, from: PO_CONTENT_EDITABLE },
        { ...content, ...numbered },
        ctx.userId,
        scope,
        session,
      );
      if (after === null) throw new StaleDocumentError();
      await touchAwarded(rfqId, session);
      const orders = await repository.ofRfq(rfqId, session);
      if (holdsMoreThanOffered(after, quotation.lines, orders)) throw new StaleDocumentError();
      const held = heldSourcesOf(after);
      return { after, claimed: { held, requests: await claimPurchaseRequestLines(held, session) } };
    };
    let done: Awaited<ReturnType<typeof written>>;
    try {
      done = await unitOfWork(written);
    } catch (missed) {
      if (!(missed instanceof StaleDocumentError)) throw missed;
      const now = await this.loadFor(CREATE, PO_CONTENT_EDITABLE, id, input, ctx);
      await this.toSubmit(now.before, submittedAt);
      throw missed;
    }
    const { after, claimed } = done;
    await auditPurchaseOrderSubmitted(before, after, claimed, String(award.branchId));
    await notifyAwaitingDecision(after, approvers);
    await announcePurchaseOrderSubmitted(after);
    return after;
  }

  /**
   * A decision on the order's chain (PO3, PO4, and a rung that does not settle). The engine is asked
   * once, and what is stored of its answer worked out, before the transaction, whose callback may run
   * twice. A rejection is final, and gives back all that the order held.
   */
  async decide(
    id: string,
    input: DecideAdministrationPurchaseOrder,
    ctx: AuthContext,
  ): Promise<AdministrationPurchaseOrderDoc> {
    const { before, scope } = await this.loadOnChain(id, input, ctx);
    refuseIf(separationOfDutiesRefusal(before, ctx.userId, 'decide'));
    refuseIf(rejectionReasonRefusal(input));
    const { decision: word, comment } = input;
    const subject = await purchaseOrderSubject(before);
    const decision = await decideOnChain(subject, ctx, { decision: word, comment }, before.status);

    const at = decision.entries.at(-1)?.decidedAt ?? new Date();
    const by = new Types.ObjectId(ctx.userId);
    const settled: Partial<AdministrationPurchaseOrderDoc> =
      decision.status === 'approved'
        ? { status: 'approved', approvedAt: at, approvedByUserId: by }
        : decision.status === 'rejected'
          ? { status: 'rejected', rejectedAt: at, rejectedByUserId: by }
          : {};
    const entries = storedEntriesOf(before, decision, deciderNameOf(ctx));

    await repository.ensureCollection();
    await administrationPurchaseRequestService.ready();
    await runAdministrationHook('purchaseOrder.decide.beforeWrite');
    const { after, given } = await this.writeAndGiveBack(
      settled.status === 'rejected' ? heldSourcesOf(before) : [],
      (session) =>
        repository.appendDecision(
          id,
          { version: input.version, entries: before.approvalSteps.length },
          { set: settled, entries },
          ctx.userId,
          scope,
          session,
        ),
      () => this.moveMiss(id, PO_APPROVAL_PENDING, scope, approvalNotPending),
    );
    await auditPurchaseOrderDecided(before, after, { ...decision, comment }, given);
    await this.tellAfterDecision(after);
    return after;
  }

  /**
   * What follows a decision, after its commit: a settled order's buyer, and whoever may issue it, with
   * its event; else the next rung's approvers, or, with nobody left to decide it, those who may step in.
   * A failed read of who to tell tells nobody: the decision stands.
   */
  private async tellAfterDecision(doc: AdministrationPurchaseOrderDoc): Promise<void> {
    if (doc.status === 'approved') {
      await notifyApproved(doc);
      await announcePurchaseOrderApproved(doc);
      return;
    }
    if (doc.status === 'rejected') {
      await notifyRejected(doc);
      await announcePurchaseOrderRejected(doc);
      return;
    }
    const approvers = await purchaseOrderApprovers(doc).catch(() => null);
    if (approvers === null) return;
    if (approvers.length > 0) {
      await notifyAwaitingDecision(doc, approvers);
      return;
    }
    const firstUnsettled = firstUnsettledRung(doc.approvalSteps);
    await notifyStuck(doc, { firstUnsettled, cairoDay: cairoYmd(new Date()) });
  }

  /**
   * A return for amendment (PO5; OD-72 B): a draft again under its number, its round archived, its
   * pin and its band cleared for the next submission to pick anew, and what it held given back. Asked
   * of whoever may decide the order now, or step in; the awarder too, who approves nothing by it.
   */
  async returnForAmendment(
    id: string,
    input: ReturnAdministrationPurchaseOrder,
    ctx: AuthContext,
  ): Promise<AdministrationPurchaseOrderDoc> {
    const { before, scope } = await this.loadOnChain(id, input, ctx);
    refuseIf(separationOfDutiesRefusal(before, ctx.userId, 'return'));
    const trail = await trailOnChain(await purchaseOrderSubject(before), ctx);
    if (!trail.viewerMayDecide && !trail.viewerMayOverride) throw approvalNotYourStep();

    const at = new Date();
    const round = before.approvalRounds.length + 1;
    await repository.ensureCollection();
    await administrationPurchaseRequestService.ready();
    await runAdministrationHook('purchaseOrder.return.beforeWrite');
    const { after, given } = await this.writeAndGiveBack(
      heldSourcesOf(before),
      (session) =>
        repository.archiveRound(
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
          session,
        ),
      () => this.moveMiss(id, PO_APPROVAL_PENDING, scope, approvalNotPending),
    );
    await auditPurchaseOrderReturned(before, after, { reason: input.reason, round }, given);
    await notifyReturned(after);
    return after;
  }

  /**
   * The order's paper (P4 plan §8.3). Until its chain settles it is a preview, which writes nothing: a
   * draft's under the signatories in force, since its submission stores them anew. From its approval
   * on, each print is counted, and THE WHOLE PAPER IS READ FROM THE ORDER THAT WRITE ANSWERED WITH: its
   * number is that print's own, and an order cancelled a moment earlier prints as cancelled.
   */
  async print(id: string, ctx: AuthContext): Promise<AdministrationPurchaseOrderPaperDto> {
    const { before, scope } = await this.reached(PRINT, id, ctx);
    const kind = printsAs(before);
    if (kind === null) throw printRefusal();
    if (kind === 'preview') {
      const signatories = PO_CONTENT_EDITABLE[before.status]
        ? await signatoriesInForce(PURCHASE_ORDER_SIGNATORIES)
        : before.signatories;
      return purchaseOrderPaper(before, signatories, null);
    }
    await repository.ensureCollection();
    await runAdministrationHook('purchaseOrder.print.beforeWrite');
    const printed = await repository.recordPrint(id, new Date(), scope);
    // Nothing an approved order becomes takes its paper away, so a miss is an order no longer there.
    if (printed === null) throw new NotFoundError('purchase order not found');
    await auditPurchaseOrderPrinted(printed);
    return purchaseOrderPaper(printed, printed.signatories, printed.printCount);
  }

  /**
   * The issue to its supplier (PO6). Nothing is judged again but the status: a supplier or an item
   * retired since, or an offer whose last day has passed, stops no order that was approved (design
   * §5.6).
   */
  async issue(
    id: string,
    input: IssueAdministrationPurchaseOrder,
    ctx: AuthContext,
  ): Promise<AdministrationPurchaseOrderDoc> {
    const { before, scope } = await this.loadFor(ISSUE, PO_ISSUABLE, id, input, ctx);
    await repository.ensureCollection();
    await runAdministrationHook('purchaseOrder.issue.beforeWrite');
    const after = await repository.moveStatus(
      id,
      { version: input.version, from: PO_ISSUABLE },
      { status: 'issued', issuedAt: new Date(), issuedByUserId: new Types.ObjectId(ctx.userId) },
      ctx.userId,
      scope,
    );
    if (after === null) throw await this.moveMiss(id, PO_ISSUABLE, scope);
    await auditPurchaseOrderIssued(before, after);
    await notifyOrdered(requestsHeldBy(after));
    await announcePurchaseOrderIssued(after);
    return after;
  }

  /**
   * A cancel (PO9 to PO12): of a draft, which held nothing, or of an order submitted, approved or
   * sent, which gives back all that it still held. One that took a number says why. A draft's is no
   * event. One that was sent is cancelled only while no goods receipt, posted or in draft, stands on
   * it, which is asked in the transaction (P5 plan §7.10).
   */
  async cancel(
    id: string,
    input: CancelAdministrationPurchaseOrder,
    ctx: AuthContext,
  ): Promise<AdministrationPurchaseOrderDoc> {
    const { before, scope } = await this.loadFor(CLOSE, PO_CANCELLABLE, id, input, ctx);
    refuseIf(cancelReasonRefusal(before, input.reason));

    const at = new Date();
    await repository.ensureCollection();
    await administrationPurchaseRequestService.ready();
    await runAdministrationHook('purchaseOrder.cancel.beforeWrite');
    const { after, given } = await this.writeAndGiveBack(
      heldSourcesOf(before),
      async (session) => {
        const written = await repository.moveStatus(
          id,
          { version: input.version, from: PO_CANCELLABLE },
          {
            status: 'cancelled',
            cancelledAt: at,
            cancelledByUserId: new Types.ObjectId(ctx.userId),
            cancelReason: input.reason ?? null,
          },
          ctx.userId,
          scope,
          session,
        );
        // After the write, so that an order that ended or moved meanwhile is told that first (P4 plan §4.2).
        if (written !== null && PO_RECEIVABLE[before.status]) {
          refuseIf(endRefusal('cancel', await purchaseOrderReceiptsOf(id, session)));
        }
        return written;
      },
      () => this.moveMiss(id, PO_CANCELLABLE, scope),
    );
    await auditPurchaseOrderCancelled(before, after, given);
    await this.tellAfterCancel(before, after);
    return after;
  }

  /**
   * What follows a cancel, after its commit: whom the order was waiting on, or, once it was sent, the
   * requesters of what it still held, who were told of it then; and its event. A draft's is told to
   * nobody, as it was sent to nobody.
   */
  private async tellAfterCancel(
    before: AdministrationPurchaseOrderDoc,
    after: AdministrationPurchaseOrderDoc,
  ): Promise<void> {
    if (PO_CONTENT_EDITABLE[before.status]) return;
    if (PO_APPROVAL_PENDING[before.status]) {
      await notifyCancelled(after, (await purchaseOrderApprovers(after).catch(() => null)) ?? []);
    }
    if (before.issuedAt !== null) await notifyOrderCancelled(requestsHeldBy(before));
    await announcePurchaseOrderCancelled(after);
  }

  /**
   * The short-close (PO8; OD-28 A; P5 plan §7.10): an issued order that a goods receipt was posted on
   * ends with what has arrived. All that is still to come of it is cancelled and goes back to its
   * requests, the newest first, in the one pass that also closes those it settles. Whether a receipt was
   * posted, and whether one is in draft, is asked in the transaction.
   */
  async close(
    id: string,
    input: CloseAdministrationPurchaseOrder,
    ctx: AuthContext,
  ): Promise<AdministrationPurchaseOrderDoc> {
    const { before, scope } = await this.loadFor(CLOSE, PO_RECEIVABLE, id, input, ctx);

    const cut = cutsToEnd(before.lines);
    const cuts = cutLines(before.lines, cut);
    const givenBack = releasedSourcesOf(before.lines, cut);
    await repository.ensureCollection();
    await administrationPurchaseRequestService.ready();
    await runAdministrationHook('purchaseOrder.close.beforeWrite');
    const { after, closed } = await unitOfWork(async (session) => {
      const at = new Date();
      const written = await repository.cancelRemainderWrite(
        id,
        { version: input.version, from: PO_RECEIVABLE },
        {
          set: {
            status: 'closed',
            receiptStatus: 'fullyReceived',
            closedAt: at,
            closedByUserId: new Types.ObjectId(ctx.userId),
            closeReason: input.reason,
          },
          cuts,
        },
        ctx.userId,
        scope,
        session,
      );
      if (written === null) throw await this.moveMiss(id, PO_RECEIVABLE, scope);
      // After the write, as the cancel asks it.
      refuseIf(endRefusal('close', await purchaseOrderReceiptsOf(id, session)));
      const settled = await settlePurchaseRequests(
        { held: heldSourcesOf(before), givenBack },
        { stillClaimed: openClaimsOf, at },
        session,
      );
      return { after: written, closed: settled.closed };
    });
    await auditPurchaseOrderShortClosed(before, after, { reason: input.reason, cuts }, givenBack);
    const purchaseOrder = { id: String(after._id), number: after.number };
    for (const request of closed) await auditPurchaseRequestClosed(request, { purchaseOrder });
    await signalPurchaseRequests(citedRequestIds(before.lines));
    await notifyDeliveryEnded(requestsOf(givenBack));
    await announcePurchaseOrderClosed(before, after);
    for (const request of closed) await announcePurchaseRequestClosed(request);
    return after;
  }

  /**
   * A cancel of what is left of an order, or of a part of it (OD-26 A; P4 plan §4.2, §7.5): the order
   * stays where it is, its totals as approved, and what is cut goes back to its requests, the newest
   * first (OD-25), in the same transaction. A draft goods receipt does not stop it, since the order
   * still receives after it.
   */
  async cancelRemainder(
    id: string,
    input: CancelAdministrationPurchaseOrderRemainder,
    ctx: AuthContext,
  ): Promise<AdministrationPurchaseOrderDoc> {
    const { before, scope } = await this.loadFor(CLOSE, PO_REMAINDER_CANCELLABLE, id, input, ctx);
    refuseIf(remainderRefusal(before.lines, input.lines, await this.endsBy(before, input.lines)));

    const cut = remainderCuts(input.lines);
    const cuts = cutLines(before.lines, cut);
    const set = {
      remainderCancelledAt: new Date(),
      remainderCancelledByUserId: new Types.ObjectId(ctx.userId),
      remainderCancelReason: input.reason,
    };
    await repository.ensureCollection();
    await administrationPurchaseRequestService.ready();
    await runAdministrationHook('purchaseOrder.cancelRemainder.beforeWrite');
    const { after, given } = await this.writeAndGiveBack(
      releasedSourcesOf(before.lines, cut),
      (session) =>
        repository.cancelRemainderWrite(
          id,
          { version: input.version, from: PO_REMAINDER_CANCELLABLE },
          { set, cuts },
          ctx.userId,
          scope,
          session,
        ),
      () => this.remainderMiss(id, input, scope),
    );
    await auditPurchaseOrderRemainderCancelled(
      before,
      after,
      { reason: input.reason, cuts },
      given,
    );
    await notifyDeliveryEndedOfClosed(requestsOf(given.held));
    return after;
  }

  /**
   * The act that ends the order, for a cancel of a remainder that would leave nothing to come: asked of
   * the goods receipts only then.
   */
  private async endsBy(
    { _id, status, lines }: AdministrationPurchaseOrderDoc,
    sent: CancelAdministrationPurchaseOrderRemainder['lines'],
  ): Promise<'cancel' | 'close'> {
    if (!PO_RECEIVABLE[status] || !leavesNothingToCome(lines, sent)) return 'cancel';
    const { posted } = await purchaseOrderReceiptsOf(String(_id));
    return posted === null ? 'cancel' : 'close';
  }

  /**
   * An act's write of the order, and what it releases given back to its requests, together or not at
   * all (P4 plan §7.5). A write that matched nothing throws `miss`'s answer: a null handed back
   * would let the transaction commit without it.
   */
  private async writeAndGiveBack(
    held: readonly HeldSource[],
    write: (session: ClientSession) => Promise<AdministrationPurchaseOrderDoc | null>,
    miss: () => Promise<AppError>,
  ): Promise<{ after: AdministrationPurchaseOrderDoc; given: MovedQuantities }> {
    return unitOfWork(async (session) => {
      const after = await write(session);
      if (after === null) throw await miss();
      return {
        after,
        given: { held, requests: await giveBackPurchaseRequestLines(held, session) },
      };
    });
  }

  /**
   * The order a decision or a return is asked of: under `.approve`'s scope, then the override's, for
   * a rung may be held below the branch, so neither key is asked to write to it (P4 plan §4.2). Then
   * whether it waits on a decision, and its version.
   */
  private async loadOnChain(
    id: string,
    { version }: { version: number },
    ctx: AuthContext,
  ): Promise<{ before: AdministrationPurchaseOrderDoc; scope: ScopeSelector }> {
    for (const key of [APPROVE, APPROVAL_OVERRIDE]) {
      if (!hasPermission(ctx, key)) continue;
      const scope = scopeSelector(ctx, key);
      const before = await repository.findById(id, scope);
      if (before === null) continue;
      if (!PO_APPROVAL_PENDING[before.status]) throw approvalNotPending(before.status);
      assertCurrentVersion(before, version);
      return { before, scope };
    }
    throw new NotFoundError('purchase order not found');
  }

  /** The order `key` writes to, and the scope that found it: 404, then 403 (P4 plan §4.2, step 2). */
  private async reached(
    key: string,
    id: string,
    ctx: AuthContext,
  ): Promise<{ before: AdministrationPurchaseOrderDoc; scope: ScopeSelector }> {
    const scope = scopeSelector(ctx, key);
    const before = await repository.findById(id, scope);
    if (before === null) throw new NotFoundError('purchase order not found');
    if (!keyReachesBranch(ctx, key, String(before.branchId))) {
      throw new ForbiddenError(`${key} does not reach this purchase order's branch`);
    }
    return { before, scope };
  }

  /**
   * The order an act of `key` writes, from one of the statuses in `from`, held to the order of P4
   * plan §4.2: 404, 403, 422, 409. The signed copy is judged by it too (`purchase-order-files.ts`).
   */
  async loadFor(
    key: string,
    from: AdministrationPurchaseOrderGuardSet,
    id: string,
    { version }: { version: number },
    ctx: AuthContext,
  ): Promise<{ before: AdministrationPurchaseOrderDoc; scope: ScopeSelector }> {
    const { before, scope } = await this.reached(key, id, ctx);
    if (!from[before.status]) throw invalidTransition(before.status);
    assertCurrentVersion(before, version);
    return { before, scope };
  }

  /**
   * Why an act's write matched nothing, read from the order as it stands: 404, then 422 once its
   * status no longer defines the act, in the act's own words, else 409.
   */
  private async moveMiss(
    id: string,
    from: AdministrationPurchaseOrderGuardSet,
    scope: ScopeSelector,
    ended: (status: AdministrationPurchaseOrderStatus) => AppError = invalidTransition,
  ): Promise<AppError> {
    const current = await repository.findById(id, scope);
    if (current === null) return new NotFoundError('purchase order not found');
    return from[current.status] ? new StaleDocumentError() : ended(current.status);
  }

  /**
   * Why a remainder's cancel matched nothing: as any act, and, where the order still allows it, what
   * its lines have left once another cancel of a remainder, or a goods receipt, landed first.
   */
  private async remainderMiss(
    id: string,
    { lines }: CancelAdministrationPurchaseOrderRemainder,
    scope: ScopeSelector,
  ): Promise<AppError> {
    const current = await repository.findById(id, scope);
    if (current === null) return new NotFoundError('purchase order not found');
    if (!PO_REMAINDER_CANCELLABLE[current.status]) return invalidTransition(current.status);
    const endsBy = await this.endsBy(current, lines);
    return remainderRefusal(current.lines, lines, endsBy) ?? new StaleDocumentError();
  }

  /** The award and the offer an order was written from, read as they stand and without a scope. */
  private async offerBehind(doc: AdministrationPurchaseOrderDoc): Promise<ChosenOffer | null> {
    if (doc.rfqId === null) return null;
    return chosenFrom(await awardOf(String(doc.rfqId), null), String(doc.quotationId));
  }

  /**
   * A draft as its submission `at` would store it, or why it may not be sent (P4 plan §4.4): its stored
   * lines judged as if they were sent now, with what a submission asks beside them, in one answer; then
   * what they name.
   */
  private async toSubmit(
    doc: AdministrationPurchaseOrderDoc,
    at: Date,
  ): Promise<
    ChosenOffer & {
      entries: AdministrationPurchaseOrderLineSub[];
      money: OrderMoney;
      supplier: WinningQuotation['supplier'];
    }
  > {
    const chosen = await this.offerBehind(doc);
    if (chosen === null) throw notSelectedRefusal();
    const { entries, money, retired } = await this.linesFrom(
      doc.lines.map(asSent),
      doc.lines,
      chosen,
      doc,
      submissionProblems(doc, chosen.quotation.validUntil, cairoYmd(at)),
    );
    const supplier = await this.supplierNow(chosen.quotation);
    refuseIf(inactiveReferencesRefusal({ ...retired, supplier: supplier.retired }));
    return { ...chosen, entries, money, supplier: supplier.snap };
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
   * The lines a create or an edit sends, or a submission stores again, as the order will hold them, and
   * what they come to with its charges: each judged against the offer it buys, the live orders of the
   * award and the requests behind it, in one answer with the charges and with what the act asks
   * `beside` them, then its item and its warehouse copied. A line keeps the id it is sent with; a source
   * keeps no order of its own, for the oldest request comes first. `stored` are the draft's lines,
   * whose ids may be kept.
   */
  private async linesFrom(
    sent: readonly AdministrationPurchaseOrderLineEdit[],
    stored: readonly AdministrationPurchaseOrderLineSub[],
    { award, quotation }: ChosenOffer,
    charges: OrderCharges,
    beside: readonly OrderProblem[] = [],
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
    const { money, refusal } = draftOf(wanted, storedLineIds, charges, beside);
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

/** The purchase requests that quantities of an order are, or were, held for. */
const requestsOf = (held: readonly HeldSource[]): string[] =>
  held.map(({ purchaseRequestId }) => purchaseRequestId);

/** The requests an order holds something of: their requesters hear of it, and its record of their close. */
const requestsHeldBy = (doc: AdministrationPurchaseOrderDoc): string[] =>
  requestsOf(heldSourcesOf(doc));

const idOf = (id: Types.ObjectId | null): string[] => (id === null ? [] : [String(id)]);

/** What `cut` takes of the order's lines, by line id, each as the audit trail names it. */
const cutLines = (
  lines: readonly AdministrationPurchaseOrderLineSub[],
  cut: ReadonlyMap<string, number>,
): (CutLine & { lineId: Types.ObjectId })[] =>
  lines.flatMap(({ _id, itemCode, deliveryWarehouse }) => {
    const qty = cut.get(String(_id));
    return qty === undefined
      ? []
      : [{ lineId: _id, itemCode, deliveryWarehouse: deliveryWarehouse?.code ?? null, qty }];
  });

/** A stored line as an edit would send it, unchanged. */
const asSent = ({
  _id,
  quotationLineId,
  sources,
  deliveryWarehouseId,
  notes,
}: AdministrationPurchaseOrderLineSub): AdministrationPurchaseOrderLineEdit => ({
  lineId: String(_id),
  quotationLineId: String(quotationLineId),
  sources: sources.map(({ purchaseRequestId, prLineId, qty }) => ({
    purchaseRequestId: String(purchaseRequestId),
    prLineId: String(prLineId),
    qty,
  })),
  ...(deliveryWarehouseId === null ? {} : { deliveryWarehouseId: String(deliveryWarehouseId) }),
  ...(notes === null ? {} : { notes }),
});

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

/**
 * The order as its own record finds it for this reader, by either key that reads one and under the top
 * bar's choice, or null: asked by a list of what stands on it, before it tells anything of the order.
 */
export const purchaseOrderWithin = async (
  id: string,
  ctx: AuthContext,
): Promise<AdministrationPurchaseOrderDoc | null> =>
  administrationPurchaseOrderService.readable(id, ctx);
