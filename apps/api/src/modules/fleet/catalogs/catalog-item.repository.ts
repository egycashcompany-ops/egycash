import { Types } from 'mongoose';
import { type FleetCatalogKind, type LocalizedString } from '@ecms/contracts';
import { BaseRepository } from '../../../shared/base/base.repository';
import { FleetCatalogItemModel, type FleetCatalogItemDoc } from './catalog-item.model';

class FleetCatalogItemRepository extends BaseRepository<FleetCatalogItemDoc> {
  constructor() {
    super(FleetCatalogItemModel, {}); // organization-level catalog, no org scoping
  }

  async findByKindAndNameAr(
    kind: FleetCatalogKind,
    nameAr: string,
  ): Promise<FleetCatalogItemDoc | null> {
    return this.model
      .findOne({ kind, 'name.ar': nameAr, isDeleted: false })
      .lean<FleetCatalogItemDoc>()
      .exec();
  }

  /**
   * Every work type whose closure resets the maintenance cycle — ARCHIVED ONES INCLUDED.
   *
   * `isActive` is a WRITE-time fact everywhere else in this codebase: `findActiveOfKind` refuses
   * an archived item for a NEW record, the roster's pool lists active drivers, the licence sweep
   * warns about active ones. The design says what archiving is for — "archive instead of delete —
   * vehicles reference it" (§2.10) — and the catalog select already keeps an inactive current
   * value visible so history can still name itself.
   *
   * The alarm's baseline is history: which past visit reset the cycle. Filtering it by `isActive`
   * conflated "you may no longer CHOOSE this" with "this never counted", so archiving the single
   * seeded «صيانة» row emptied this list and turned every vehicle in the fleet to `noService` at
   * once — silently, with every visit still sitting in the database.
   *
   * `distinct` rather than a page: `list()` clamps to MAX_PAGE_SIZE (100), so a paginated read
   * would silently stop counting past the hundredth type rather than fail.
   */
  async countingWorkTypeIds(): Promise<string[]> {
    const ids = await this.model
      .distinct('_id', { kind: 'workType', countsForAlarm: true, isDeleted: false })
      .exec();
    return ids.map((id) => String(id));
  }

  /** Active item of the given kind, or null — the reference check services run before writes. */
  /**
   * Every live item of one kind. Archived ones included, as `countingWorkTypeIds` includes them
   * and for the same reason: a record made under a vocabulary keeps its meaning when that
   * vocabulary is retired.
   */
  async listKind(kind: FleetCatalogKind): Promise<FleetCatalogItemDoc[]> {
    return this.model.find({ kind, isDeleted: false }).lean<FleetCatalogItemDoc[]>().exec();
  }

  /**
   * Whether the kind has EVER had an item — archived and deleted ones counted. A seed that only
   * plants a list once asks this, so that what an admin renamed, archived or deleted afterwards
   * is never put back by the next boot.
   */
  async everHadKind(kind: FleetCatalogKind): Promise<boolean> {
    return (await this.model.exists({ kind }).exec()) !== null;
  }

  /**
   * Write one list's order: each id gets its position. `bulkWrite` in one call; the version is
   * left alone — a place in a list is not a fact an edit dialog carries, so reordering must not
   * refuse the next rename as stale.
   */
  async writeOrder(ids: readonly Types.ObjectId[], by: string | null): Promise<void> {
    if (ids.length === 0) return;
    const updatedBy = by === null ? null : new Types.ObjectId(by);
    await this.model.bulkWrite(
      ids.map((_id, index) => ({
        updateOne: { filter: { _id }, update: { $set: { sortOrder: index, updatedBy } } },
      })),
    );
  }

  /** The highest place used in a kind's list, or null when it has never been arranged. */
  async maxOrder(kind: FleetCatalogKind): Promise<number | null> {
    const top = await this.model
      .findOne({ kind, isDeleted: false, sortOrder: { $ne: null } })
      .sort({ sortOrder: -1 })
      .select({ sortOrder: 1 })
      .lean<{ sortOrder: number | null }>()
      .exec();
    return top?.sortOrder ?? null;
  }

  /** Names for the ids a row points at — workshop, work type, spare parts — in one read. */
  async namesByIds(ids: readonly string[]): Promise<Map<string, LocalizedString>> {
    if (ids.length === 0) return new Map();
    const rows = await this.model
      .find({ _id: { $in: ids.map((id) => new Types.ObjectId(id)) } }, { name: 1 })
      .lean<{ _id: Types.ObjectId; name: LocalizedString }[]>()
      .exec();
    return new Map(rows.map((row) => [String(row._id), row.name]));
  }

  /**
   * `namesByIds` — archived and deleted items named too — each with whether a row may still be
   * SAVED with it: of this kind, active, not deleted, the ones `findActiveOfKind` accepts. A screen
   * offers only the active ones, and can still say what the others are.
   */
  async namesWithStateOfKind(
    ids: readonly string[],
    kind: FleetCatalogKind,
  ): Promise<Map<string, { name: LocalizedString; active: boolean }>> {
    if (ids.length === 0) return new Map();
    const rows = await this.model
      .find(
        { _id: { $in: ids.map((id) => new Types.ObjectId(id)) } },
        { name: 1, kind: 1, isActive: 1, isDeleted: 1 },
      )
      .lean<
        {
          _id: Types.ObjectId;
          name: LocalizedString;
          kind: FleetCatalogKind;
          isActive?: boolean;
          isDeleted?: boolean;
        }[]
      >()
      .exec();
    return new Map(
      rows.map((row) => [
        String(row._id),
        {
          name: row.name,
          active: row.kind === kind && row.isActive === true && row.isDeleted !== true,
        },
      ]),
    );
  }

  /**
   * Which of `ids` name a DELETED item — in one read. «إعداد النماذج» drops a deleted item's lines
   * from the saved templates when it reads them, so the read asks only for the deleted ones: an
   * id that names no item at all is not this method's to judge, and its line stays.
   */
  async deletedAmong(ids: readonly string[]): Promise<Set<string>> {
    const valid = [...new Set(ids)].filter((id) => Types.ObjectId.isValid(id));
    if (valid.length === 0) return new Set();
    const rows = await this.model
      .find(
        { _id: { $in: valid.map((id) => new Types.ObjectId(id)) }, isDeleted: true },
        { _id: 1 },
      )
      .lean<{ _id: Types.ObjectId }[]>()
      .exec();
    return new Set(rows.map((row) => String(row._id)));
  }

  async findActiveOfKind(id: string, kind: FleetCatalogKind): Promise<FleetCatalogItemDoc | null> {
    const doc = await this.findById(id);
    return doc !== null && doc.kind === kind && doc.isActive ? doc : null;
  }
}

export const fleetCatalogItemRepository = new FleetCatalogItemRepository();
