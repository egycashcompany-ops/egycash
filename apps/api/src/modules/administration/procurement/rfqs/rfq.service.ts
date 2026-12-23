// Requests for quotation (P3 plan §4; design §5.5): the register, the record, a draft's create and
// its edit (P3.2), then its issue, the close of its bidding, its cancel and its paper (P3.3), and the
// quotations its suppliers answer with (P3.4), then their comparison and its award (P3.6), and the
// comparison's file (P3.7). Nothing is deleted: an RFQ ends in a terminal status.
//
// THE RFQ IS ITS CREATOR'S BRANCH'S (OD-22 A; design §7.5): the branch of the department copy the
// caller's own employee works in, never a body field. It is a branch's document, not a person's:
// whoever's key reaches that branch edits it or cancels it. `.view` narrows a department or section
// grant to its branch (design §7.2), which reads there and writes nothing.
//
// WHAT A LINE SAYS IS THE SERVER'S. The caller names purchase-request lines and how much of each;
// the item, its unit and the line's quantity are read from them (`sourceableLines`, P3.1). A source
// named anew is read as the caller reads the queue, under the purchase request's own `.view`; one
// the RFQ already cites is read with no scope, so a colleague's edit keeps what the draft holds.
// Citing a line claims none of it: two RFQs may ask prices for the same need (P3 plan §7.7).
//
// THE ORDER OF A WRITE'S CHECKS (P3 plan §4.2): loaded under the act's key (404), whose reach must
// cover the RFQ's branch (403); its status (422); its version (409); a reason where the act needs
// one (422); then the act's rules (422). A write that matched nothing is answered from the RFQ as it
// stands, in the same order. After the write: its audit row and the branch signal, then its event or
// its notice.
//
// THE NUMBER (OD-57 A, OD-58 A; P3 plan §6.5). The issue takes it, as the first write of its one
// transaction, so an issue that fails gives it back and the year's series has no gap. The year is
// the Cairo year of the instant the issue is stamped with.
//
// THE QUOTATIONS ARE WRITTEN THROUGH THEIR RFQ (P3 plan §7.3). Each act on one is a transaction that
// opens with the RFQ's touch-write, its version raised while its status still allows the act; then
// the quotation's own write, held to the version its caller saw. So the act and whatever moves the
// RFQ meet on one row, and whichever lands second is answered from what the first left. An award
// and a cancel each end the RFQ and settle the quotations still in hand together, or do neither.
import {
  RFQ_AWARDABLE,
  RFQ_CANCELLABLE,
  RFQ_CONTENT_EDITABLE,
  RFQ_QUOTATION_WITHDRAWABLE,
  RFQ_TAKES_QUOTATIONS,
  formatAdministrationNumber,
  type AdministrationAvailableActionDto,
  type AdministrationRfqComparisonDto,
  type AdministrationRfqGuardSet,
  type AdministrationRfqLine,
  type AdministrationRfqPaperDto,
  type AwardAdministrationRfq,
  type CancelAdministrationRfq,
  type CloseAdministrationRfqBidding,
  type CreateAdministrationQuotation,
  type CreateAdministrationRfq,
  type IssueAdministrationRfq,
  type ListAdministrationRfqsQuery,
  type Paginated,
  type PrintAdministrationRfq,
  type ScanStatus,
  type UpdateAdministrationQuotation,
  type UpdateAdministrationRfq,
  type WithdrawAdministrationQuotation,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { unitOfWork } from '../../../../platform/kernel/unit-of-work';
import { branchScopeBranches, narrowToBranch } from '../../../../shared/base/branch-scope';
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
import { toAdministrationRfqComparisonDto } from '../../administration.mappers';
import { itemActiveFor, itemSnapsOf } from '../../catalog/items/index';
import { creatorPlacement } from '../../people/index';
import { ensureCounter, nextNumber } from '../../shared/counter.model';
import { documentNumberAt, type DocumentNumberSeries } from '../../shared/document-number';
import { statusesWhere } from '../../shared/lifecycle';
import {
  assertCurrentVersion,
  assertNotTaken,
  escapeRegExp,
  explainDuplicate,
} from '../../shared/master-data';
import { signatoriesInForce } from '../../shared/signatories';
import { runAdministrationHook } from '../../shared/test-hooks';
import { administrationProcurementPolicyService as policy } from '../procurement-policy/index';
import { branchSnap, sourceableLines, type SourceableLine } from '../purchase-requests/index';
import {
  administrationQuotationService as quotations,
  auditQuotationEdited,
  auditQuotationRecorded,
  auditQuotationStatusChanged,
  editRefusal,
  quotationActions,
  recordingRefusal,
  withdrawReasonRefusal,
  type AdministrationQuotationDoc,
} from '../quotations/index';
import { supplierActiveFor, supplierPartySnapOf, supplierSnapsOf } from '../suppliers/index';
import {
  auditRfqAwarded,
  auditRfqCancelled,
  auditRfqCreated,
  auditRfqEdited,
  auditRfqStatusChanged,
} from './rfq-audit';
import { compareOffers, type RfqComparison } from './rfq-comparison';
import { announceRfqAwarded, announceRfqCancelled, announceRfqIssued } from './rfq-events';
import {
  administrationRfqFiles as files,
  quotationToChange,
  rfqTakingQuotations,
} from './rfq-files';
import { notifyAwaitingAward } from './rfq-notices';
import { awardSheetPaper, papersOf, requestPaper } from './rfq-papers';
import {
  biddingDue,
  cancelReasonRefusal,
  closeRefusal,
  creatorRefusal,
  inactiveReferencesRefusal,
  invalidTransition,
  issueRefusal,
  judgeAward,
  printRefusal,
  rfqActions,
  sourcesRefusal,
  type SourceFacts,
} from './rfq-rules';
import {
  type AdministrationRfqDoc,
  type AdministrationRfqLineSub,
  type AdministrationRfqSupplierSub,
} from './rfq.model';
import { administrationRfqRepository as repository } from './rfq.repository';

const VIEW = 'administrationRfq.view';
const CREATE = 'administrationRfq.create';
const EDIT = 'administrationRfq.edit';
const AWARD = 'administrationRfq.award';
const EXPORT = 'administrationRfq.export';

/** An id as the database spells it: the contract takes A-F too, and ids compare as strings. */
const canonicalId = (id: string): string => String(new Types.ObjectId(id));

const refuseIf = (refusal: AppError | null): void => {
  if (refusal !== null) throw refusal;
};

/** A source by what it cites — the request and its line — however the ids were typed. */
const sourceKey = (source: { purchaseRequestId: unknown; prLineId: unknown }): string =>
  `${canonicalId(String(source.purchaseRequestId))}:${canonicalId(String(source.prLineId))}`;

/**
 * What a reader's keys do on a document of `branchId`. A key reaches it when its write would find
 * the RFQ and be let through: the key covers the branch, and its selector, which the top bar narrows
 * (ADR-028), loads the row — the warehouse's `canEdit`.
 */
const grantsOver = (
  ctx: AuthContext,
  branchId: string,
): { holds: (key: string) => boolean; reaches: (key: string) => boolean } => ({
  holds: (key) => hasPermission(ctx, key),
  reaches: (key) => {
    const loadable = branchScopeBranches(scopeSelector(ctx, key));
    return (
      keyReachesBranch(ctx, key, branchId) && (loadable === 'all' || loadable.includes(branchId))
    );
  },
});

/** A list as the RFQ will hold it, and which of its entries name something retired. */
interface Named<T> {
  entries: T[];
  retired: number[];
}

/** The counter of a year's series, made to exist and stand at its highest number. */
const ensureSeriesCounter = async (series: DocumentNumberSeries): Promise<void> => {
  await ensureCounter(series.key, await repository.highestNumber(series));
};

/** This Cairo year's RFQ counter, at every boot; each issue makes sure of its own year's too. */
export const ensureRfqNumberCounter = async (at = new Date()): Promise<void> => {
  await ensureSeriesCounter(documentNumberAt('rfq', at).series);
};

class AdministrationRfqService {
  /** The register, newest first, within the reader's `.view` reach. */
  async list(
    query: ListAdministrationRfqsQuery,
    ctx: AuthContext,
  ): Promise<Paginated<AdministrationRfqDoc>> {
    const filter: Record<string, unknown> = {};
    if (query.status !== undefined) filter.status = { $in: query.status };
    // The start of a number as typed, or any part of the subject, without regard to case. A draft
    // has no number, so it is found by its subject alone.
    if (query.search !== undefined && query.search !== '') {
      filter.$or = [
        { number: new RegExp(`^${escapeRegExp(query.search)}`, 'i') },
        { subject: new RegExp(escapeRegExp(query.search), 'i') },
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

  async get(id: string, ctx: AuthContext): Promise<AdministrationRfqDoc> {
    const doc = await this.readable(id, ctx);
    if (doc === null) throw new NotFoundError('RFQ not found');
    return doc;
  }

  /**
   * The RFQ as `get` finds it for this reader, or null where it would 404. A write's answer asks it
   * too: a role may hold `.edit` without `.view`, and the answer to a write must not be the read
   * that gate refuses. A key not held selects `own`, which reads no RFQ (design §7.2).
   */
  async readable(id: string, ctx: AuthContext): Promise<AdministrationRfqDoc | null> {
    return repository.findById(id, scopeSelector(ctx, VIEW));
  }

  /** What this reader may do with the RFQ now (P3 plan §4.4). */
  actionsFor(doc: AdministrationRfqDoc, ctx: AuthContext): AdministrationAvailableActionDto[] {
    return rfqActions({
      status: doc.status,
      due: biddingDue(doc, new Date()),
      ...grantsOver(ctx, String(doc.branchId)),
    });
  }

  /** What they may do with one of its quotations, whose file's scan state is `scanStatus`. */
  quotationActionsFor(
    rfq: AdministrationRfqDoc,
    quotation: AdministrationQuotationDoc,
    scanStatus: ScanStatus | null,
    ctx: AuthContext,
  ): AdministrationAvailableActionDto[] {
    return quotationActions({
      status: quotation.status,
      rfqStatus: rfq.status,
      scanStatus,
      ...grantsOver(ctx, String(rfq.branchId)),
    });
  }

  async create(input: CreateAdministrationRfq, ctx: AuthContext): Promise<AdministrationRfqDoc> {
    const placement = await creatorPlacement(ctx.userId);
    if (placement.problem !== null) throw creatorRefusal(placement.problem);
    const { branchId } = placement;
    // The scope that hides another branch's RFQs from the caller must not let them file one there,
    // and a key that reaches the branch still files under the top bar's choice (ADR-028): another
    // branch is 400 OUT_OF_REACH, never a draft its creator's own register then hides.
    if (!keyReachesBranch(ctx, CREATE, branchId)) {
      throw new ForbiddenError(`${CREATE} does not reach this branch`);
    }
    narrowToBranch(scopeSelector(ctx, CREATE), branchId, 'branchId');
    const lines = await this.linesFrom(input.lines, [], ctx);
    refuseIf(inactiveReferencesRefusal({ lines: lines.retired, suppliers: [] }));

    await repository.ensureCollection();
    const doc = await repository.create(
      {
        number: null,
        status: 'draft',
        branchId: new Types.ObjectId(branchId),
        branch: await branchSnap(branchId),
        subject: input.subject ?? null,
        notes: input.notes ?? null,
        lines: lines.entries,
      },
      { by: ctx.userId },
    );
    await auditRfqCreated(doc);
    return doc;
  }

  /**
   * A draft's edit. The lists it sends are judged whole, as they are named now; a list it leaves out
   * is kept as it is, its snapshots alone refreshed, and nothing in it refused (P3 plan §4.2): a
   * request cancelled or an item retired since must not stop the officer from saving the subject,
   * and the issue reads both again.
   */
  async update(
    id: string,
    input: UpdateAdministrationRfq,
    ctx: AuthContext,
  ): Promise<AdministrationRfqDoc> {
    const { before, scope } = await this.loadFor(EDIT, RFQ_CONTENT_EDITABLE, id, input, ctx);
    const lines =
      input.lines === undefined
        ? { ...(await this.linesNow(before.lines)), retired: [] }
        : await this.linesFrom(input.lines, before.lines, ctx);
    const suppliers =
      input.supplierIds === undefined
        ? { ...(await this.suppliersNow(before.invitedSuppliers)), retired: [] }
        : await this.suppliersFrom(input.supplierIds);
    refuseIf(inactiveReferencesRefusal({ lines: lines.retired, suppliers: suppliers.retired }));

    // Never the branch: an RFQ stays filed where it was drafted.
    const set: Partial<AdministrationRfqDoc> = {
      branch: await branchSnap(String(before.branchId)),
      lines: lines.entries,
      invitedSuppliers: suppliers.entries,
    };
    if (input.subject !== undefined) set.subject = input.subject;
    if (input.notes !== undefined) set.notes = input.notes;
    if (input.responseDueAt !== undefined) {
      set.responseDueAt = input.responseDueAt === null ? null : new Date(input.responseDueAt);
    }

    await repository.ensureCollection();
    const updated = await repository.updateById(id, set, {
      by: ctx.userId,
      version: input.version,
      scope,
    });
    await auditRfqEdited(before, updated);
    return updated;
  }

  /**
   * The issue (RF2): the draft is numbered and sent to its suppliers, and its content is fixed from
   * here. The draft must be complete, and what it cites is judged as it is now, by the server and
   * not under this caller's scope: a request may have ended, been cut or been ordered since. Then a
   * retired item or supplier. The snapshots are taken once more, and the signatories with them, so
   * the paper reads later as it reads today.
   */
  async issue(
    id: string,
    input: IssueAdministrationRfq,
    ctx: AuthContext,
  ): Promise<AdministrationRfqDoc> {
    const { before, scope } = await this.loadFor(CREATE, RFQ_CONTENT_EDITABLE, id, input, ctx);
    // One instant for the response time's check, the stamp, the business date and the number's year.
    const issuedAt = new Date();
    refuseIf(
      issueRefusal(
        {
          lines: await this.sourcesNow(before.lines),
          supplierCount: before.invitedSuppliers.length,
          subject: before.subject,
          responseDueAt: before.responseDueAt,
        },
        issuedAt,
      ),
    );
    const [lines, suppliers, branch, signatories] = await Promise.all([
      this.linesNow(before.lines),
      this.suppliersNow(before.invitedSuppliers),
      branchSnap(String(before.branchId)),
      signatoriesInForce(),
    ]);
    refuseIf(inactiveReferencesRefusal({ lines: lines.retired, suppliers: suppliers.retired }));

    const { businessDate, series } = documentNumberAt('rfq', issuedAt);
    await repository.ensureCollection();
    await ensureSeriesCounter(series);
    // The draft's own conditional write, `{ _id, status: draft, __v }`. A miss throws inside the
    // transaction, so it aborts and the number it took goes back.
    const after = await unitOfWork(async (session) => {
      const seq = await nextNumber(series.key, session);
      return repository.updateById(
        id,
        {
          status: 'issued',
          number: formatAdministrationNumber(series.kind, series.year, seq),
          businessDate,
          issuedAt,
          issuedByUserId: new Types.ObjectId(ctx.userId),
          branch,
          lines: lines.entries,
          invitedSuppliers: suppliers.entries,
          signatories,
        },
        { by: ctx.userId, version: input.version, scope, session },
      );
    });

    await auditRfqStatusChanged(before, after);
    await announceRfqIssued(after);
    return after;
  }

  /**
   * The close of bidding (RF3), from the response time on: no offer comes in after it, and whoever may
   * award those in hand is told that they wait (P3 plan §11, P3.8).
   */
  async closeBidding(
    id: string,
    input: CloseAdministrationRfqBidding,
    ctx: AuthContext,
  ): Promise<AdministrationRfqDoc> {
    const { before, scope } = await this.loadFor(EDIT, RFQ_TAKES_QUOTATIONS, id, input, ctx);
    const biddingClosedAt = new Date();
    refuseIf(closeRefusal(before, biddingClosedAt));

    await repository.ensureCollection();
    await runAdministrationHook('rfq.closeBidding.beforeWrite');
    const after = await repository.moveStatus(
      id,
      { version: input.version, from: RFQ_TAKES_QUOTATIONS },
      {
        status: 'evaluating',
        biddingClosedAt,
        biddingClosedByUserId: new Types.ObjectId(ctx.userId),
      },
      ctx.userId,
      scope,
    );
    if (after === null) throw await this.moveMiss(id, RFQ_TAKES_QUOTATIONS, scope);
    await auditRfqStatusChanged(before, after);
    await notifyAwaitingAward(after);
    return after;
  }

  /**
   * The offers side by side (P3 plan §7.6), to whoever may open the RFQ, in any status: worked out
   * now, stored nowhere, and not audited. The RFQ is read first, so a quotation changed while this
   * is read has already moved the RFQ past the version it answers, and an award of that is refused.
   */
  async comparison(id: string, ctx: AuthContext): Promise<AdministrationRfqComparisonDto> {
    return this.comparisonOf(await this.get(id, ctx));
  }

  /** The same offers for their file (P3 plan §8.4), to whoever's `.export` reaches the RFQ. */
  async comparisonToExport(
    id: string,
    ctx: AuthContext,
  ): Promise<{ rfq: AdministrationRfqDoc; comparison: RfqComparison }> {
    const rfq = await repository.findById(id, scopeSelector(ctx, EXPORT));
    if (rfq === null) throw new NotFoundError('RFQ not found');
    return { rfq, comparison: await this.compare(rfq, new Date()) };
  }

  /**
   * The award (RF4), once bidding is closed: each line chosen goes to one offer, and a line left out
   * to nobody (OD-24 A). It is judged on what the server reads now — the offers, their files, their
   * suppliers, what the lines cite, the policy — and stores what it was judged on. The RFQ moves
   * first, at the version the offers were read at, and every quotation still in hand is settled in
   * the same transaction: an act on a quotation raises that version, so no award lands on offers
   * that changed since.
   */
  async award(
    id: string,
    input: AwardAdministrationRfq,
    ctx: AuthContext,
  ): Promise<AdministrationRfqDoc> {
    const { before, scope } = await this.loadFor(AWARD, RFQ_AWARDABLE, id, input, ctx);
    // One instant judges the offers' expiry and stamps the award, which is read on its day later.
    const awardedAt = new Date();
    const [comparison, sources, { quotationBands }] = await Promise.all([
      this.compare(before, awardedAt),
      this.sourcesNow(before.lines),
      policy.ensure(),
    ]);
    const judged = judgeAward(input, { comparison, sources, bands: quotationBands });
    if (judged.refusal !== null) throw judged.refusal;
    const { award } = judged;
    const selectedIds = [...new Set(award.awards.map(({ quotationId }) => String(quotationId)))];

    await repository.ensureCollection();
    await quotations.ready();
    await runAdministrationHook('rfq.award.beforeWrite');
    const ended = await unitOfWork(async (session) => {
      const after = await repository.moveStatus(
        id,
        { version: input.version, from: RFQ_AWARDABLE },
        {
          status: 'awarded',
          ...award,
          awardedAt,
          awardedByUserId: new Types.ObjectId(ctx.userId),
        },
        ctx.userId,
        scope,
        session,
      );
      if (after === null) return null;
      const settled = await quotations.settleForAward(
        id,
        selectedIds,
        awardedAt,
        ctx.userId,
        session,
      );
      return { after, settled };
    });
    if (ended === null) throw await this.moveMiss(id, RFQ_AWARDABLE, scope);
    const { after, settled } = ended;
    await auditRfqAwarded(before, after);
    for (const status of ['selected', 'notSelected'] as const) {
      for (const quotation of settled[status]) {
        await auditQuotationStatusChanged(quotation, { status, withdrawReason: null });
      }
    }
    await announceRfqAwarded(after);
    return after;
  }

  /**
   * The cancel (RF5 to RF7), from any status that has not ended. A draft's needs no reason and tells
   * nobody: no supplier has seen it and it never took a number. Once issued it gives its reason, it
   * keeps its number, every quotation still in hand is settled as not selected in the same
   * transaction, and it is announced.
   */
  async cancel(
    id: string,
    input: CancelAdministrationRfq,
    ctx: AuthContext,
  ): Promise<AdministrationRfqDoc> {
    const { before, scope } = await this.loadFor(EDIT, RFQ_CANCELLABLE, id, input, ctx);
    refuseIf(cancelReasonRefusal(before.status, input.reason));
    const cancelledAt = new Date();

    await repository.ensureCollection();
    await quotations.ready();
    await runAdministrationHook('rfq.cancel.beforeWrite');
    // A draft has no quotation, so its cancel is the same transaction and settles none.
    const ended = await unitOfWork(async (session) => {
      const after = await repository.moveStatus(
        id,
        { version: input.version, from: RFQ_CANCELLABLE },
        {
          status: 'cancelled',
          cancelledAt,
          cancelledByUserId: new Types.ObjectId(ctx.userId),
          cancelReason: input.reason ?? null,
        },
        ctx.userId,
        scope,
        session,
      );
      if (after === null) return null;
      const settled = await quotations.settleForCancel(id, cancelledAt, ctx.userId, session);
      return { after, settled };
    });
    if (ended === null) throw await this.moveMiss(id, RFQ_CANCELLABLE, scope);
    const { after, settled } = ended;
    await auditRfqCancelled(before, after);
    for (const quotation of settled) {
      await auditQuotationStatusChanged(quotation, {
        status: 'notSelected',
        withdrawReason: null,
      });
    }
    // Nothing that happens to a draft is an event (design §8.1).
    if (!RFQ_CONTENT_EDITABLE[before.status]) await announceRfqCancelled(after);
    return after;
  }

  /**
   * One paper's data (P3 plan §8.2), to whoever may open the RFQ: what the RFQ stored, a draft's
   * signatories alone read as they are now, and on the award sheet its offers compared. It writes
   * nothing, and is not audited (OD-59 A).
   */
  async print(
    id: string,
    input: PrintAdministrationRfq,
    ctx: AuthContext,
  ): Promise<AdministrationRfqPaperDto> {
    const doc = await this.get(id, ctx);
    if (!papersOf(doc).includes(input.kind)) throw printRefusal('notAvailable');
    if (input.kind === 'awardSheet') return awardSheetPaper(doc, await this.comparisonOf(doc));
    const supplierId = canonicalId(input.supplierId);
    const supplier = doc.invitedSuppliers.find((one) => String(one.supplierId) === supplierId);
    if (supplier === undefined) throw printRefusal('notInvited');
    const signatories = RFQ_CONTENT_EDITABLE[doc.status]
      ? await signatoriesInForce()
      : doc.signatories;
    return requestPaper(doc, supplier, signatories);
  }

  // ── Its suppliers' quotations (P3.4) ──────────────────────────────────────

  /** An RFQ's quotations, the withdrawn ones included, to whoever may open the RFQ. */
  async quotationsOf(
    id: string,
    ctx: AuthContext,
  ): Promise<{ rfq: AdministrationRfqDoc; quotations: AdministrationQuotationDoc[] }> {
    const rfq = await this.get(id, ctx);
    return { rfq, quotations: await quotations.ofRfq(String(rfq._id)) };
  }

  /**
   * Record what an invited supplier answered (Q1), while the RFQ takes quotations. The supplier is
   * copied from the register, the file's facts from Files, and every total is counted here. A
   * supplier the register has retired since the issue is recorded all the same, and so is a paper
   * whose validity is already over or whose file is still being scanned: the record says what came
   * in, and the award judges it (P3 plan §4.3, §6.2).
   */
  async recordQuotation(
    id: string,
    input: CreateAdministrationQuotation,
    ctx: AuthContext,
  ): Promise<AdministrationQuotationDoc> {
    const { rfq, scope } = await rfqTakingQuotations(ctx, id);
    const file = await files.check(String(rfq._id), input.fileId);
    refuseIf(recordingRefusal(rfq, input, file.problem));
    const taken = quotations.taken(String(rfq._id), input);
    await assertNotTaken(taken);
    const supplier = await supplierPartySnapOf(input.supplierId);
    // The RFQ invites them and nothing deletes a supplier; a file without a link was refused above.
    if (supplier === null || file.link === null) throw new NotFoundError('supplier not found');
    const read = { supplier, file: file.link };

    await repository.ensureCollection();
    await quotations.ready();
    await runAdministrationHook('quotation.record.beforeWrite');
    let recorded: AdministrationQuotationDoc | null;
    try {
      recorded = await unitOfWork(async (session) => {
        const from = statusesWhere(RFQ_TAKES_QUOTATIONS);
        if (!(await repository.touch(id, from, scope, session))) return null;
        return quotations.insert(rfq, input, read, ctx.userId, session);
      });
    } catch (error) {
      // Another recording for the same supplier, or of the same file, landed since the check.
      throw await explainDuplicate(error, taken);
    }
    if (recorded === null) throw await this.moveMiss(id, RFQ_TAKES_QUOTATIONS, scope);
    await auditQuotationRecorded(recorded);
    return recorded;
  }

  /** Correct a quotation while the RFQ still takes them. Its supplier and its file stay. */
  async updateQuotation(
    id: string,
    quotationId: string,
    input: UpdateAdministrationQuotation,
    ctx: AuthContext,
  ): Promise<AdministrationQuotationDoc> {
    const from = RFQ_TAKES_QUOTATIONS;
    const { rfq, scope, quotation } = await quotationToChange(ctx, id, quotationId, input, from);
    refuseIf(editRefusal(rfq, quotation, input));

    await repository.ensureCollection();
    await quotations.ready();
    const after = await unitOfWork(async (session) => {
      if (!(await repository.touch(id, statusesWhere(from), scope, session))) return null;
      return quotations.edit(quotation, input, ctx.userId, session);
    });
    if (after === null) throw await this.moveMiss(id, from, scope);
    await auditQuotationEdited(quotation, after);
    return after;
  }

  /**
   * Withdraw a quotation (Q2), with its reason, until the RFQ ends. It keeps what it said, and its
   * supplier may be recorded again while the RFQ takes quotations.
   */
  async withdrawQuotation(
    id: string,
    quotationId: string,
    input: WithdrawAdministrationQuotation,
    ctx: AuthContext,
  ): Promise<AdministrationQuotationDoc> {
    const from = RFQ_QUOTATION_WITHDRAWABLE;
    const { scope, quotation } = await quotationToChange(ctx, id, quotationId, input, from);
    refuseIf(withdrawReasonRefusal(input.reason));
    const reason = input.reason ?? null;

    await repository.ensureCollection();
    await quotations.ready();
    await runAdministrationHook('quotation.withdraw.beforeWrite');
    const after = await unitOfWork(async (session) => {
      if (!(await repository.touch(id, statusesWhere(from), scope, session))) return null;
      return quotations.withdraw(quotation, reason, ctx.userId, session);
    });
    if (after === null) throw await this.moveMiss(id, from, scope);
    await auditQuotationStatusChanged(quotation, after);
    return after;
  }

  /** Its offers as they compare at `now`, or as they did when it ended. */
  private async compare(rfq: AdministrationRfqDoc, now: Date): Promise<RfqComparison> {
    const listed = await quotations.ofRfq(String(rfq._id));
    const [states, suppliers] = await Promise.all([
      files.states(listed),
      supplierSnapsOf(listed.map(({ supplierId }) => String(supplierId))),
    ]);
    const active = [...suppliers].filter(([, one]) =>
      supplierActiveFor(one.supplier, 'newReference'),
    );
    const activeSuppliers = new Set(active.map(([supplierId]) => supplierId));
    return compareOffers(rfq, { quotations: listed, files: states, activeSuppliers, now });
  }

  /** The comparison as it is answered: with the policy's bands while the RFQ has not ended. */
  private async comparisonOf(rfq: AdministrationRfqDoc): Promise<AdministrationRfqComparisonDto> {
    const [comparison, bands] = await Promise.all([
      this.compare(rfq, new Date()),
      RFQ_CANCELLABLE[rfq.status] ? policy.ensure() : null,
    ]);
    return toAdministrationRfqComparisonDto(rfq, comparison, bands);
  }

  /**
   * The RFQ an act of `key` writes, from one of the statuses in `from`, held to the order of P3 plan
   * §4.2: 404, 403, 422, 409.
   */
  private async loadFor(
    key: string,
    from: AdministrationRfqGuardSet,
    id: string,
    { version }: { version: number },
    ctx: AuthContext,
  ): Promise<{ before: AdministrationRfqDoc; scope: ScopeSelector }> {
    const scope = scopeSelector(ctx, key);
    const before = await repository.findById(id, scope);
    if (before === null) throw new NotFoundError('RFQ not found');
    if (!keyReachesBranch(ctx, key, String(before.branchId))) {
      throw new ForbiddenError(`${key} does not reach this RFQ's branch`);
    }
    if (!from[before.status]) throw invalidTransition(before.status);
    assertCurrentVersion(before, version);
    return { before, scope };
  }

  /**
   * Why a move of the status matched nothing, read from the RFQ as it stands: 404, then 422 once its
   * status no longer defines the act, else 409 — so a cancel that an issue overtook is asked again,
   * and then needs its reason.
   */
  private async moveMiss(
    id: string,
    from: AdministrationRfqGuardSet,
    scope: ScopeSelector,
  ): Promise<AppError> {
    const current = await repository.findById(id, scope);
    if (current === null) return new NotFoundError('RFQ not found');
    return from[current.status] ? new StaleDocumentError() : invalidTransition(current.status);
  }

  /**
   * The lines a create or an edit sends, as the draft will hold them: every source judged, then each
   * line's item, unit and quantity read from its sources, under a new id. `stored` is what the draft
   * cites already: a source it names again is read without the caller's scope.
   */
  private async linesFrom(
    sent: readonly AdministrationRfqLine[],
    stored: readonly AdministrationRfqLineSub[],
    ctx: AuthContext,
  ): Promise<Named<AdministrationRfqLineSub>> {
    const found = await this.sourcesFound(sent, stored, ctx);
    const wanted = sent.map((line) => ({
      notes: line.notes ?? null,
      sources: line.sources.map((source) => {
        const key = sourceKey(source);
        return { ...source, key, found: found.get(key) ?? null };
      }),
    }));
    refuseIf(sourcesRefusal(wanted.map((line) => line.sources)));

    // From here every source was found, and a line's sources share the item its first one names.
    const itemIdOf = (line: (typeof wanted)[number]): string =>
      line.sources[0]?.found?.itemId ?? '';
    const items = await itemSnapsOf(wanted.map(itemIdOf));
    const retired: number[] = [];
    const entries = wanted.map((line, i): AdministrationRfqLineSub => {
      const named = items.get(itemIdOf(line));
      if (named === undefined) throw new NotFoundError(`lines[${String(i)}]: item not found`);
      if (!itemActiveFor(named.item, 'newReference')) retired.push(i);
      return {
        _id: new Types.ObjectId(),
        sources: line.sources.map((source) => ({
          purchaseRequestId: new Types.ObjectId(source.purchaseRequestId),
          purchaseRequestNumber: source.found?.number ?? null,
          prLineId: new Types.ObjectId(source.prLineId),
          qty: source.qty,
        })),
        itemId: named.item._id,
        ...named.snap,
        unitId: named.item.unitId,
        qty: line.sources.reduce((sum, source) => sum + source.qty, 0),
        notes: line.notes,
      };
    });
    return { entries, retired };
  }

  /** The purchase-request lines the sources name, by `sourceKey`, null where the read finds none. */
  private async sourcesFound(
    sent: readonly AdministrationRfqLine[],
    stored: readonly AdministrationRfqLineSub[],
    ctx: AuthContext,
  ): Promise<ReadonlyMap<string, SourceableLine | null>> {
    const held = new Set(stored.flatMap((line) => line.sources.map(sourceKey)));
    const sources = sent.flatMap((line) => line.sources);
    const cited = sources.filter((source) => held.has(sourceKey(source)));
    const anew = sources.filter((source) => !held.has(sourceKey(source)));
    const [citedLines, anewLines] = await Promise.all([
      sourceableLines(cited, null),
      sourceableLines(anew, ctx),
    ]);
    return new Map([
      ...cited.map((source, i) => [sourceKey(source), citedLines[i] ?? null] as const),
      ...anew.map((source, i) => [sourceKey(source), anewLines[i] ?? null] as const),
    ]);
  }

  /** What the stored lines cite, each source beside the purchase-request line as it is now. */
  private async sourcesNow(lines: readonly AdministrationRfqLineSub[]): Promise<SourceFacts[][]> {
    const cited = lines.flatMap((line) =>
      line.sources.map((source) => ({
        purchaseRequestId: String(source.purchaseRequestId),
        prLineId: String(source.prLineId),
      })),
    );
    const answers = await sourceableLines(cited, null);
    const found = new Map(cited.map((source, i) => [sourceKey(source), answers[i] ?? null]));
    return lines.map((line) =>
      line.sources.map((source) => {
        const key = sourceKey(source);
        return { key, qty: source.qty, found: found.get(key) ?? null };
      }),
    );
  }

  /**
   * The stored lines, each under its id, its item's snapshot rewritten from the live row; and which
   * name an item now retired, or no longer on file, for the issue to refuse.
   */
  private async linesNow(
    stored: readonly AdministrationRfqLineSub[],
  ): Promise<Named<AdministrationRfqLineSub>> {
    const items = await itemSnapsOf(stored.map((line) => String(line.itemId)));
    const retired: number[] = [];
    const entries = stored.map((line, i) => {
      const named = items.get(String(line.itemId));
      if (named === undefined || !itemActiveFor(named.item, 'newReference')) retired.push(i);
      return named === undefined ? line : { ...line, ...named.snap, unitId: named.item.unitId };
    });
    return { entries, retired };
  }

  /** The suppliers an edit invites, in the body's order; one that does not exist is a 404. */
  private async suppliersFrom(
    supplierIds: readonly string[],
  ): Promise<Named<AdministrationRfqSupplierSub>> {
    const ids = supplierIds.map(canonicalId);
    const suppliers = await supplierSnapsOf(ids);
    const retired: number[] = [];
    const entries = ids.map((id, i) => {
      const named = suppliers.get(id);
      if (named === undefined) throw new NotFoundError(`supplierIds[${String(i)}]: not found`);
      if (!supplierActiveFor(named.supplier, 'newReference')) retired.push(i);
      return { supplierId: named.supplier._id, ...named.snap };
    });
    return { entries, retired };
  }

  /** The stored suppliers, each snapshot rewritten from the live row, and which are now retired. */
  private async suppliersNow(
    stored: readonly AdministrationRfqSupplierSub[],
  ): Promise<Named<AdministrationRfqSupplierSub>> {
    const suppliers = await supplierSnapsOf(stored.map((supplier) => String(supplier.supplierId)));
    const retired: number[] = [];
    const entries = stored.map((supplier, i) => {
      const named = suppliers.get(String(supplier.supplierId));
      if (named === undefined || !supplierActiveFor(named.supplier, 'newReference'))
        retired.push(i);
      return { ...supplier, ...named?.snap };
    });
    return { entries, retired };
  }
}

export const administrationRfqService = new AdministrationRfqService();
