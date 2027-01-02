// The opening balance's service (P5 plan §4.2, §7.2, §7.7): the register, the record, and a draft written
// on one store, changed, posted by somebody else, or cancelled.
//
// TWO PEOPLE, AT THE COMPANY'S LEVEL. A store's first figures are entered by nobody who keeps it (OD-69 A),
// and posted by nobody who wrote or edited them (`OB1`): there is no approval behind a posting to catch
// a wrong count, and nothing undoes it.
//
// ONLY AN ITEM'S FIRST MOVEMENT (ADR-050 decision 6). An item that has moved in the store is refused as its
// draft is saved, for that stays so, and again by the ledger as it is posted. Stock found later enters by
// an adjustment. A store takes as many openings as it needs, each of other items (OD-63 A).
import {
  ADMINISTRATION_QUOTATION_CURRENCY,
  POSTING_CONTENT_EDITABLE,
  formatAdministrationNumber,
  toMinorUnits,
  ymdToUtcDate,
  type AdministrationAvailableActionDto,
  type AdministrationLineUnitDto,
  type AdministrationOpeningBalanceLine,
  type AdministrationOpeningBalancePreparerDto,
  type AdministrationPostingGuardSet,
  type CancelAdministrationStockDocument,
  type CreateAdministrationOpeningBalance,
  type ListAdministrationOpeningBalancesQuery,
  type Paginated,
  type PostAdministrationStockDocument,
  type UpdateAdministrationOpeningBalance,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { directoryProfileService } from '../../../../platform/directory';
import { unitOfWork } from '../../../../platform/kernel/unit-of-work';
import { narrowToBranch } from '../../../../shared/base/branch-scope';
import { NotFoundError, StaleDocumentError, type AppError } from '../../../../shared/errors';
import {
  scopeOf,
  scopeSelector,
  type AuthContext,
  type ScopeSelector,
} from '../../../../shared/types';
import { itemCopyOf, itemSnapsOf, unitChangedRefusal, unitsNowOf } from '../../catalog/items/index';
import { grantsOver } from '../../shared/branch-scope';
import { addDaysYmd, cairoDayStart, cairoYmd } from '../../shared/cairo-day';
import { nextNumber } from '../../shared/counter.model';
import { documentNumberAt, seriesCounterOf } from '../../shared/document-number';
import { assertCurrentVersion, escapeRegExp } from '../../shared/master-data';
import {
  assertAdministrationOrgAuthority,
  type AdministrationOrgKey,
} from '../../shared/org-authority';
import { refuseIf, retiredStoreRefusal } from '../../shared/refusals';
import { postingPairRefusal } from '../../shared/separation-of-duties';
import { runAdministrationHook } from '../../shared/test-hooks';
import {
  alreadyMovedRefusal,
  ensureStockRows,
  postStockLegs,
  signalStock,
  stockReady,
} from '../stock/index';
import { warehouseToFileOn, type FiledWarehouse } from '../warehouses/index';
import {
  auditOpeningBalanceCancelled,
  auditOpeningBalanceCreated,
  auditOpeningBalanceEdited,
  auditOpeningBalancePosted,
} from './opening-balance-audit';
import { OPEN } from './opening-balance-lifecycle';
import {
  draftRefusal,
  invalidTransition,
  openingBalanceActions,
  openingLegsOf,
  openingSourceOf,
  postingRefusal,
  preparersWith,
  retiredItemsRefusal,
} from './opening-balance-rules';
import {
  type AdministrationOpeningBalanceDoc,
  type AdministrationOpeningBalanceLineSub,
} from './opening-balance.model';
import { administrationOpeningBalanceRepository as repository } from './opening-balance.repository';

const VIEW = 'administrationStock.view';
const PRICES = 'administrationPurchaseOrder.view';

/** An id as the database spells it: the contract takes A-F too, and ids compare as strings. */
const canonicalId = (id: string): string => String(new Types.ObjectId(id));

/** The openings' yearly counters, each raised outside the transaction that takes a number. */
const ensureSeriesCounter = seriesCounterOf(repository);

/** This Cairo year's opening counter, at every boot; each posting makes sure of its own year's. */
export const ensureOpeningBalanceNumberCounter = async (at = new Date()): Promise<void> => {
  await ensureSeriesCounter(documentNumberAt('openingBalance', at).series);
};

/** What the record says beside the opening itself (P5 plan §6.12). */
export interface OpeningBalanceRecord {
  showsCosts: boolean;
  preparers: AdministrationOpeningBalancePreparerDto[];
  /** The unit each item is counted in now; null once the opening is posted or cancelled. */
  units: ReadonlyMap<string, AdministrationLineUnitDto> | null;
}

class AdministrationOpeningBalanceService {
  /** The register, newest first, within the reader's `.view` reach; a day asked for is of the posting. */
  async list(
    query: ListAdministrationOpeningBalancesQuery,
    ctx: AuthContext,
  ): Promise<Paginated<AdministrationOpeningBalanceDoc>> {
    const filter: Record<string, unknown> = {};
    if (query.status !== undefined) filter.status = { $in: query.status };
    if (query.warehouseId !== undefined) filter.warehouseId = new Types.ObjectId(query.warehouseId);
    if (query.from !== undefined || query.to !== undefined) {
      filter.postedAt = {
        ...(query.from === undefined ? {} : { $gte: cairoDayStart(query.from) }),
        ...(query.to === undefined ? {} : { $lt: cairoDayStart(addDaysYmd(query.to, 1)) }),
      };
    }
    // The start of a number as typed, without regard to case: a draft has none.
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

  async get(id: string, ctx: AuthContext): Promise<AdministrationOpeningBalanceDoc> {
    const doc = await this.readable(id, ctx);
    if (doc === null) throw new NotFoundError('opening balance not found');
    return doc;
  }

  /**
   * The opening as `get` finds it for this reader, or null where it would 404. A write's answer asks it
   * too: a role may hold the openings' key without `.view`, and the answer to a write must not be the
   * read that gate refuses. A key not held selects `own`, which reads no opening.
   */
  async readable(id: string, ctx: AuthContext): Promise<AdministrationOpeningBalanceDoc | null> {
    return repository.findById(id, scopeSelector(ctx, VIEW));
  }

  /** What this reader may do with the opening now (P5 plan §4.4). */
  actionsFor(
    doc: AdministrationOpeningBalanceDoc,
    ctx: AuthContext,
  ): AdministrationAvailableActionDto[] {
    const { holds, reaches } = grantsOver(ctx, String(doc.branchId));
    return openingBalanceActions(doc, {
      userId: ctx.userId,
      holds: holds(OPEN),
      writes: scopeOf(ctx, OPEN) === 'organization' && reaches(OPEN),
    });
  }

  /**
   * What the record says beside it: whether this reader is shown what a unit cost, which whoever writes
   * openings types and whoever sees the whole company's orders sees there (P5 plan §9.3; OD-73 A); who
   * has prepared it, by name; and of a draft the unit each item is counted in, which may have changed
   * since its line was written.
   */
  async recordOf(
    { preparedByUserIds, status, lines }: AdministrationOpeningBalanceDoc,
    ctx: AuthContext,
  ): Promise<OpeningBalanceRecord> {
    const ids = preparedByUserIds.map(String);
    const [people, items] = await Promise.all([
      directoryProfileService.resolve(ids),
      POSTING_CONTENT_EDITABLE[status]
        ? itemSnapsOf(lines.map(({ itemId }) => String(itemId)))
        : null,
    ]);
    return {
      showsCosts: [OPEN, PRICES].some((key) => scopeOf(ctx, key) === 'organization'),
      preparers: ids.map((userId) => ({ userId, name: people.get(userId)?.displayName ?? null })),
      units: items === null ? null : unitsNowOf(items),
    };
  }

  /**
   * A draft on a store of any branch, for its key is the company's; the top bar's choice still files it
   * there (ADR-028). The key is asked before the store, so whoever holds it for less learns nothing of
   * which stores there are.
   */
  async create(
    input: CreateAdministrationOpeningBalance,
    ctx: AuthContext,
  ): Promise<AdministrationOpeningBalanceDoc> {
    assertAdministrationOrgAuthority(ctx, OPEN);
    const store = await warehouseToFileOn(input.warehouseId);
    if (store === null) throw new NotFoundError('warehouse not found');
    const branchId = String(store.branchId);
    narrowToBranch(scopeSelector(ctx, OPEN), branchId, 'branchId');
    refuseIf(retiredStoreRefusal(store, 'an opening balance'));
    const lines = await this.linesFrom(store, input, []);

    await repository.ensureCollection();
    const doc = await repository.create(
      {
        status: 'draft',
        warehouseId: store.warehouseId,
        warehouse: store.snap,
        branchId: new Types.ObjectId(branchId),
        branch: store.branch,
        asOfDate: ymdToUtcDate(input.asOfDate),
        currency: ADMINISTRATION_QUOTATION_CURRENCY,
        preparedByUserIds: [new Types.ObjectId(ctx.userId)],
        notes: input.notes ?? null,
        lines,
      },
      { by: ctx.userId },
    );
    await auditOpeningBalanceCreated(doc);
    return doc;
  }

  /**
   * A draft's edit, by anybody who holds the key, who from then on does not post it. The lines it sends
   * are judged whole, as a create's; lines it leaves out are kept as they are, their items' names alone
   * refreshed. The store is the opening's for good, and its copy is refreshed too.
   */
  async update(
    id: string,
    input: UpdateAdministrationOpeningBalance,
    ctx: AuthContext,
  ): Promise<AdministrationOpeningBalanceDoc> {
    const { before, scope } = await this.loadFor(OPEN, POSTING_CONTENT_EDITABLE, id, input, ctx);
    const store = await warehouseToFileOn(String(before.warehouseId));
    if (store === null) throw new NotFoundError('warehouse not found');
    refuseIf(retiredStoreRefusal(store, 'an opening balance'));
    const { asOfDate, lines } = input;
    const sent = await this.linesFrom(store, { asOfDate, lines: lines ?? [] }, before.lines);
    const set: Partial<AdministrationOpeningBalanceDoc> = {
      warehouse: store.snap,
      branch: store.branch,
      lines: lines === undefined ? await this.linesNow(before.lines) : sent,
      preparedByUserIds: preparersWith(before, ctx.userId),
    };
    if (asOfDate !== undefined) set.asOfDate = ymdToUtcDate(asOfDate);
    if (input.notes !== undefined) set.notes = input.notes;

    await repository.ensureCollection();
    const updated = await repository.updateById(id, set, {
      by: ctx.userId,
      version: input.version,
      scope,
    });
    await auditOpeningBalanceEdited(before, updated);
    return updated;
  }

  /**
   * The posting (§7.7; ADR-050): its number, its status and what it moves, in one transaction. What its
   * items and its store allow is the ledger's to ask, there, and whatever it refuses leaves the draft as it
   * was, without a number.
   *
   * THE STATUS IS WRITTEN BEFORE THE LINES. Of one draft posted twice the later meets a posted opening, and
   * not the movements of its own twin, which would tell it that its items had already moved.
   *
   * The attempt's one instant, read inside it, is both `postedAt` and its movements' `at` (OD-74 A).
   */
  async post(
    id: string,
    input: PostAdministrationStockDocument,
    ctx: AuthContext,
  ): Promise<AdministrationOpeningBalanceDoc> {
    const { before, scope } = await this.loadFor(OPEN, POSTING_CONTENT_EDITABLE, id, input, ctx);
    refuseIf(postingPairRefusal('OB1', before.preparedByUserIds, ctx.userId));
    refuseIf(postingRefusal(before.lines));

    const by = new Types.ObjectId(ctx.userId);
    const { businessDate, series } = documentNumberAt('openingBalance', new Date());
    await repository.ensureCollection();
    await ensureSeriesCounter(series);
    await stockReady();
    await ensureStockRows(
      before.lines.map(({ itemId }) => ({
        warehouseId: String(before.warehouseId),
        itemId: String(itemId),
      })),
    );
    await runAdministrationHook('openingBalance.post.beforeWrite');
    const { after, moved } = await unitOfWork(async (session) => {
      const at = new Date();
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
        },
        ctx.userId,
        scope,
        session,
      );
      if (posted === null) throw await this.moveMiss(id, POSTING_CONTENT_EDITABLE, scope);
      const source = openingSourceOf(posted);
      return {
        after: posted,
        moved: await postStockLegs(openingLegsOf(posted), source, { at, byUserId: by }, session),
      };
    });
    await auditOpeningBalancePosted(before, after);
    for (const branchId of moved.branches) signalStock(branchId);
    return after;
  }

  /** A draft's cancel, final. It has moved nothing and told nobody, so it gives no reason. */
  async cancel(
    id: string,
    input: CancelAdministrationStockDocument,
    ctx: AuthContext,
  ): Promise<AdministrationOpeningBalanceDoc> {
    const { before, scope } = await this.loadFor(OPEN, POSTING_CONTENT_EDITABLE, id, input, ctx);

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
    await auditOpeningBalanceCancelled(before, after);
    return after;
  }

  /**
   * The opening an act of `key` writes, from one of the statuses in `from`, held to the plan's order
   * (§4.2): 403, 404, 422, 409. The key counts at the company's level alone, where it reaches every
   * branch; what the top bar leaves out is not found. Its files are judged by it too
   * (`opening-balance-files.ts`), but for the version, which the list's own flow holds.
   */
  async loadFor(
    key: AdministrationOrgKey,
    from: AdministrationPostingGuardSet,
    id: string,
    input: { version?: number },
    ctx: AuthContext,
  ): Promise<{ before: AdministrationOpeningBalanceDoc; scope: ScopeSelector }> {
    assertAdministrationOrgAuthority(ctx, key);
    const scope = scopeSelector(ctx, key);
    const before = await repository.findById(id, scope);
    if (before === null) throw new NotFoundError('opening balance not found');
    if (!from[before.status]) throw invalidTransition(before.status);
    if (input.version !== undefined) assertCurrentVersion(before, input.version);
    return { before, scope };
  }

  /**
   * Why an act's write matched nothing, read from the opening as it stands: 404, then 422 once its status
   * no longer defines the act, else 409.
   */
  private async moveMiss(
    id: string,
    from: AdministrationPostingGuardSet,
    scope: ScopeSelector,
  ): Promise<AppError> {
    const current = await repository.findById(id, scope);
    if (current === null) return new NotFoundError('opening balance not found');
    return from[current.status] ? new StaleDocumentError() : invalidTransition(current.status);
  }

  /**
   * What a create or an edit sends, judged together, and its lines, each with its item copied. An item
   * stands once in an opening, so a line of `stored` whose item is sent again keeps its id, and may keep
   * its unit: an item stands in the unit its counter was shown (`itemCopyOf`).
   */
  private async linesFrom(
    { warehouseId }: Pick<FiledWarehouse, 'warehouseId'>,
    sent: { asOfDate?: string | undefined; lines: readonly AdministrationOpeningBalanceLine[] },
    stored: readonly AdministrationOpeningBalanceLineSub[],
  ): Promise<AdministrationOpeningBalanceLineSub[]> {
    const items = await itemSnapsOf(sent.lines.map(({ itemId }) => itemId));
    const wanted = sent.lines.map((line, index) => {
      const itemId = canonicalId(line.itemId);
      const named = items.get(itemId);
      if (named === undefined) throw new NotFoundError(`lines[${String(index)}]: item not found`);
      return { ...line, index, itemId, named };
    });
    const judged = wanted.map(({ itemId, named: { item, snap } }) => ({
      itemId,
      isActive: item.isActive,
      stockTracked: snap.stockTracked,
    }));
    refuseIf(retiredItemsRefusal(judged));
    refuseIf(draftRefusal({ asOfDate: sent.asOfDate, lines: judged }, cairoYmd(new Date())));
    refuseIf(
      await alreadyMovedRefusal(
        wanted.map(({ index, named: { item } }) => ({ index, warehouseId, itemId: item._id })),
      ),
    );
    const outdated: number[] = [];
    const lines = wanted.map(({ index, itemId, unitId, named, qty, unitCost, notes }) => {
      const kept = stored.find((line) => line.itemId.equals(itemId));
      const copy = itemCopyOf(named, unitId, kept);
      if (copy === null) {
        outdated.push(index);
        return null;
      }
      return {
        _id: kept?._id ?? new Types.ObjectId(),
        ...copy,
        qty,
        unitCostMinor: unitCost === undefined || unitCost === null ? null : toMinorUnits(unitCost),
        notes: notes ?? null,
      };
    });
    refuseIf(unitChangedRefusal(outdated));
    return lines.filter((line) => line !== null);
  }

  /** A draft's lines as they stand, each with its item as it is called now, in the unit it was counted in. */
  private async linesNow(
    stored: readonly AdministrationOpeningBalanceLineSub[],
  ): Promise<AdministrationOpeningBalanceLineSub[]> {
    const items = await itemSnapsOf(stored.map(({ itemId }) => String(itemId)));
    return stored.map((line) => {
      const named = items.get(String(line.itemId));
      return named === undefined ? line : { ...line, ...itemCopyOf(named, line.unitId, line) };
    });
  }
}

export const administrationOpeningBalanceService = new AdministrationOpeningBalanceService();
