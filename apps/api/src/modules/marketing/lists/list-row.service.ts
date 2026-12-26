// The three lists' one service (design §5.3): add a row, rename, reorder, retire. Two spellings of one
// name are one name, by the list's own fold; the check before the write gives the early answer, and
// `ux_name_key` refusing a write that raced past it is answered the same way.
import {
  foldName,
  foldOperationsAreaName,
  type CreateMarketingArea,
  type CreateMarketingListRow,
  type CreateMarketingService,
  type EntityRef,
  type ListMarketingRowsQuery,
  type LocalizedString,
  type MarketingDuplicateField,
  type Paginated,
  type UpdateMarketingListRow,
} from '@ecms/contracts';
import { type Model, type Types } from 'mongoose';
import {
  assertCurrentVersion,
  assertNotTaken,
  explainDuplicate,
} from '../../../shared/base/master-data';
import { NotFoundError, ValidationError } from '../../../shared/errors';
import { type AuthContext } from '../../../shared/types';
import { searchClause } from '../shared/name-search';
import { auditCreated, auditEdited } from '../shared/record-audit';
import { duplicateRefusal, retiredReferenceRefusal, type ReferenceField } from '../shared/refusals';
import {
  MarketingAreaModel,
  MarketingPaperKindModel,
  MarketingServiceModel,
  type MarketingAreaDoc,
  type MarketingListRowDoc,
  type MarketingServiceDoc,
} from './list-row.model';
import { MarketingListRepository } from './list-row.repository';

/** A row's facts as the trail compares them; `nameKey` is the Arabic name folded, so it is left out. */
const snapshot = (
  row: MarketingListRowDoc & { line?: string; insideAreaId?: Types.ObjectId | null },
) => ({
  'name.ar': row.name.ar,
  'name.en': row.name.en,
  ...(row.line === undefined ? {} : { line: row.line }),
  ...(row.insideAreaId === undefined || row.insideAreaId === null
    ? {}
    : { insideAreaId: String(row.insideAreaId) }),
  sortOrder: row.sortOrder,
  isActive: row.isActive,
});

export class MarketingListService<
  D extends MarketingListRowDoc,
  Create extends CreateMarketingListRow,
> {
  private readonly repository: MarketingListRepository<D>;

  constructor(
    listModel: Model<D>,
    private readonly entityRef: (id: string) => EntityRef,
    /** How two spellings of this list's names are compared. */
    readonly fold: (name: string) => string,
  ) {
    this.repository = new MarketingListRepository(listModel);
  }

  async list(query: ListMarketingRowsQuery): Promise<Paginated<D>> {
    const filter: Record<string, unknown> = {};
    if (query.isActive !== undefined) filter.isActive = query.isActive;
    const search = searchClause(query.search, this.fold, ['name.ar', 'name.en']);
    if (search !== null) filter.$or = search;
    return this.repository.list({
      filter,
      page: query.page,
      pageSize: query.pageSize,
      sortBy: query.sortBy,
      sortDir: query.sortDir,
      sortableFields: ['sortOrder', 'name.ar', 'createdAt'],
    });
  }

  async create(input: Create, ctx: AuthContext): Promise<D> {
    const nameKey = this.keyOf(input.name);
    const taken = () => this.taken(nameKey, undefined);
    await assertNotTaken(taken, duplicateRefusal);
    await this.repository.ensureCollection();
    let row: D;
    try {
      row = await this.repository.create(
        { ...input, nameKey, isActive: true } as unknown as Partial<D>,
        { by: ctx.userId },
      );
    } catch (error) {
      throw await explainDuplicate(error, taken, duplicateRefusal);
    }
    await auditCreated(this.entityRef(String(row._id)), snapshot(row));
    return row;
  }

  async update(id: string, input: UpdateMarketingListRow, ctx: AuthContext): Promise<D> {
    const before = await this.repository.getById(id);
    assertCurrentVersion(before, input.version);
    const nameKey = input.name === undefined ? before.nameKey : this.keyOf(input.name);
    const taken = () => this.taken(nameKey, id);
    await assertNotTaken(taken, duplicateRefusal);

    const set: Partial<MarketingListRowDoc> = {};
    if (input.name !== undefined) {
      set.name = input.name;
      set.nameKey = nameKey;
    }
    if (input.sortOrder !== undefined) set.sortOrder = input.sortOrder;
    if (input.isActive !== undefined) set.isActive = input.isActive;
    await this.repository.ensureCollection();
    let after: D;
    try {
      after = await this.repository.updateById(id, set as Partial<D>, {
        by: ctx.userId,
        version: input.version,
      });
    } catch (error) {
      throw await explainDuplicate(error, taken, duplicateRefusal);
    }
    await auditEdited(this.entityRef(String(after._id)), snapshot(before), snapshot(after));
    return after;
  }

  /** The rows' names by id, a retired row's included: it still names itself where it is used. */
  async names(ids: readonly string[]): Promise<ReadonlyMap<string, LocalizedString>> {
    const rows = await this.byIds(ids);
    return new Map(rows.map((row) => [String(row._id), row.name]));
  }

  /** These rows, a retired one's included. */
  async byIds(ids: readonly string[]): Promise<D[]> {
    return this.repository.findByIdsSystem([...new Set(ids)]);
  }

  /** Every live row, a retired one's included, in the list's own order. */
  async all(): Promise<D[]> {
    return this.repository.allLive();
  }

  /** Every active row, for a caller that compares names with them all. */
  async allActive(): Promise<D[]> {
    return this.repository.allActive();
  }

  /** Each of these rows may be chosen anew: 404 for one that does not exist, 422 for a retired one. */
  async assertChoosable(ids: readonly string[], field: ReferenceField): Promise<void> {
    const wanted = [...new Set(ids.map((id) => id.toLowerCase()))];
    if (wanted.length === 0) return;
    const rows = new Map(
      (await this.repository.findByIdsSystem(wanted)).map((row) => [String(row._id), row]),
    );
    if (wanted.some((id) => rows.get(id)?.isDeleted !== false)) {
      throw new NotFoundError('no such row in the list');
    }
    const retired = wanted.filter((id) => rows.get(id)?.isActive === false);
    if (retired.length > 0) throw retiredReferenceRefusal(field, retired);
  }

  /** The name folded; one the list's own fold leaves nothing of could not be told from another. */
  private keyOf(name: LocalizedString): string {
    const nameKey = this.fold(name.ar);
    if (nameKey === '') {
      throw new ValidationError([
        { field: 'name.ar', code: 'invalid', message: 'the name needs a letter or a digit' },
      ]);
    }
    return nameKey;
  }

  private async taken(
    nameKey: string,
    exceptId: string | undefined,
  ): Promise<MarketingDuplicateField | null> {
    return (await this.repository.nameIsTaken(nameKey, exceptId)) ? 'name' : null;
  }
}

/** «الخدمات»: what the company sells. */
export const marketingServices = new MarketingListService<
  MarketingServiceDoc,
  CreateMarketingService
>(
  MarketingServiceModel,
  (id) => ({ moduleId: 'marketing', entityType: 'service', entityId: id }),
  foldName,
);

class MarketingAreaService extends MarketingListService<MarketingAreaDoc, CreateMarketingArea> {
  /** An area is put inside an active one, or none; there is no other time to choose it (§5.3). */
  override async create(input: CreateMarketingArea, ctx: AuthContext): Promise<MarketingAreaDoc> {
    if (input.insideAreaId !== null) {
      await this.assertChoosable([input.insideAreaId], 'insideAreaId');
    }
    return super.create(input, ctx);
  }
}

/**
 * «مناطق التسعير». Folded as Operations folds an area, which also reads «المعادي» and «معادي» as one:
 * a branch's own area text is compared with these by the same fold, and must never meet two (§5.4).
 */
export const marketingAreas = new MarketingAreaService(
  MarketingAreaModel,
  (id) => ({ moduleId: 'marketing', entityType: 'area', entityId: id }),
  foldOperationsAreaName,
);

/** «أنواع المستندات»: what a client's or a contract's paper is. */
export const marketingPaperKinds = new MarketingListService<
  MarketingListRowDoc,
  CreateMarketingListRow
>(
  MarketingPaperKindModel,
  (id) => ({ moduleId: 'marketing', entityType: 'paperKind', entityId: id }),
  foldName,
);
