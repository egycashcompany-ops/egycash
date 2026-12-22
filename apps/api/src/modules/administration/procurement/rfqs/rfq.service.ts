// Requests for quotation (P3 plan §4; design §5.5): the register, the record, a draft's create, its
// edit and its cancel — P3.2. Nothing is deleted: an RFQ ends in a terminal status.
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
// cover the RFQ's branch (403); its status (422); its version (409); then the act's rules (422). A
// write that matched nothing is answered from the RFQ as it stands, in the same order, by the base
// repository. After the write: its audit row and the branch signal.
import {
  RFQ_CONTENT_EDITABLE,
  type AdministrationAvailableActionDto,
  type AdministrationRfqLine,
  type CancelAdministrationRfq,
  type CreateAdministrationRfq,
  type ListAdministrationRfqsQuery,
  type Paginated,
  type UpdateAdministrationRfq,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { branchScopeBranches, narrowToBranch } from '../../../../shared/base/branch-scope';
import { type AppError, ForbiddenError, NotFoundError } from '../../../../shared/errors';
import {
  hasPermission,
  keyReachesBranch,
  scopeSelector,
  type AuthContext,
  type ScopeSelector,
} from '../../../../shared/types';
import { itemActiveFor, itemSnapsOf } from '../../catalog/items/index';
import { creatorPlacement } from '../../people/index';
import { assertCurrentVersion, escapeRegExp } from '../../shared/master-data';
import { branchSnap, sourceableLines, type SourceableLine } from '../purchase-requests/index';
import { supplierActiveFor, supplierSnapsOf } from '../suppliers/index';
import { auditRfqCancelled, auditRfqCreated, auditRfqEdited } from './rfq-audit';
import {
  creatorRefusal,
  inactiveReferencesRefusal,
  invalidTransition,
  rfqActions,
  sourcesRefusal,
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

/** An id as the database spells it: the contract takes A-F too, and ids compare as strings. */
const canonicalId = (id: string): string => String(new Types.ObjectId(id));

const refuseIf = (refusal: AppError | null): void => {
  if (refusal !== null) throw refusal;
};

/** A source by what it cites — the request and its line — however the ids were typed. */
const sourceKey = (source: { purchaseRequestId: unknown; prLineId: unknown }): string =>
  `${canonicalId(String(source.purchaseRequestId))}:${canonicalId(String(source.prLineId))}`;

/** A list as the draft will hold it, and which entries of the body named something retired. */
interface Named<T> {
  entries: T[];
  retired: number[];
}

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

  /**
   * What this reader may do with the RFQ now (P3 plan §4.4). An act is enabled when its write would
   * find the RFQ and be let through: its key reaches the branch, and its selector, which the top bar
   * narrows (ADR-028), loads the row — the warehouse's `canEdit`.
   */
  actionsFor(doc: AdministrationRfqDoc, ctx: AuthContext): AdministrationAvailableActionDto[] {
    const branchId = String(doc.branchId);
    return rfqActions({
      status: doc.status,
      holds: (key) => hasPermission(ctx, key),
      reaches: (key) => {
        const loadable = branchScopeBranches(scopeSelector(ctx, key));
        return (
          keyReachesBranch(ctx, key, branchId) &&
          (loadable === 'all' || loadable.includes(branchId))
        );
      },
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
    const { before, scope } = await this.loadDraft(id, input.version, ctx);
    const lines =
      input.lines === undefined
        ? { entries: await this.linesKept(before.lines), retired: [] }
        : await this.linesFrom(input.lines, before.lines, ctx);
    const suppliers =
      input.supplierIds === undefined
        ? { entries: await this.suppliersKept(before.invitedSuppliers), retired: [] }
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
   * A draft's cancel (RF5): no reason asked, one kept when given, and nobody told — no supplier has
   * seen it and it never took a number. The cancel of an issued RFQ is P3.3's, with the issue.
   */
  async cancel(
    id: string,
    input: CancelAdministrationRfq,
    ctx: AuthContext,
  ): Promise<AdministrationRfqDoc> {
    const { before, scope } = await this.loadDraft(id, input.version, ctx);

    await repository.ensureCollection();
    const after = await repository.updateById(
      id,
      {
        status: 'cancelled',
        cancelledAt: new Date(),
        cancelledByUserId: new Types.ObjectId(ctx.userId),
        cancelReason: input.reason ?? null,
      },
      { by: ctx.userId, version: input.version, scope },
    );
    await auditRfqCancelled(before, after);
    return after;
  }

  /** The draft an act of `.edit` writes, held to the order of P3 plan §4.2: 404, 403, 422, 409. */
  private async loadDraft(
    id: string,
    version: number,
    ctx: AuthContext,
  ): Promise<{ before: AdministrationRfqDoc; scope: ScopeSelector }> {
    const scope = scopeSelector(ctx, EDIT);
    const before = await repository.findById(id, scope);
    if (before === null) throw new NotFoundError('RFQ not found');
    if (!keyReachesBranch(ctx, EDIT, String(before.branchId))) {
      throw new ForbiddenError(`${EDIT} does not reach this RFQ's branch`);
    }
    if (!RFQ_CONTENT_EDITABLE[before.status]) throw invalidTransition(before.status);
    assertCurrentVersion(before, version);
    return { before, scope };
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

  /** The lines a save keeps, each under its id, its item's snapshot rewritten from the live row. */
  private async linesKept(
    stored: readonly AdministrationRfqLineSub[],
  ): Promise<AdministrationRfqLineSub[]> {
    const items = await itemSnapsOf(stored.map((line) => String(line.itemId)));
    return stored.map((line) => {
      const named = items.get(String(line.itemId));
      return named === undefined ? line : { ...line, ...named.snap, unitId: named.item.unitId };
    });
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

  /** The suppliers a save keeps, each snapshot rewritten from the live row. */
  private async suppliersKept(
    stored: readonly AdministrationRfqSupplierSub[],
  ): Promise<AdministrationRfqSupplierSub[]> {
    const suppliers = await supplierSnapsOf(stored.map((supplier) => String(supplier.supplierId)));
    return stored.map((supplier) => ({
      ...supplier,
      ...suppliers.get(String(supplier.supplierId))?.snap,
    }));
  }
}

export const administrationRfqService = new AdministrationRfqService();
