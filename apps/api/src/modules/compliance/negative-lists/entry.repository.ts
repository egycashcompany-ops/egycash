import { Types, type QueryFilter } from 'mongoose';
import {
  COMPLIANCE_CHOICE_FIELDS,
  type ComplianceChoiceField,
  type ComplianceEntryOptionDto,
} from '@ecms/contracts';
import { BaseRepository } from '../../../shared/base/base.repository';
import { collectionReady } from '../shared/collection-ready';
import { ComplianceEntryModel, type ComplianceEntryDoc } from './entry.model';

/** What an upload compares a row of the workbook with. */
export type StoredRow = Pick<ComplianceEntryDoc, '_id' | 'key' | 'values' | '__v'>;

export interface RowUpdate {
  id: Types.ObjectId;
  version: number;
  set: Partial<ComplianceEntryDoc>;
}

const takenOut = (by: string) => {
  const who = new Types.ObjectId(by);
  return {
    $set: { isDeleted: true, deletedAt: new Date(), deletedBy: who, updatedBy: who },
    $inc: { __v: 1 },
  };
};

class ComplianceEntryRepository extends BaseRepository<ComplianceEntryDoc> {
  /** Awaited before every write: `ux_owner_key` is the only guard two racing uploads meet. */
  readonly ensureCollection = collectionReady(ComplianceEntryModel);

  constructor() {
    // Rows carry no branch; who sees one is the folder's list and the row's own owner (§3).
    super(ComplianceEntryModel, {});
  }

  /** Every row a filter finds, in one order, up to `limit` — the printed list. */
  async sorted(
    filter: QueryFilter<ComplianceEntryDoc>,
    sortField: string,
    sortDir: 'asc' | 'desc',
    limit: number,
  ): Promise<ComplianceEntryDoc[]> {
    const dir = sortDir === 'asc' ? 1 : -1;
    return this.model
      .find(this.baseFilter(undefined, filter))
      .sort({ [sortField]: dir, _id: dir })
      .limit(limit)
      .lean<ComplianceEntryDoc[]>()
      .exec();
  }

  /** The distinct values each filter offers, a value spelled two ways once. */
  async choicesOf(
    filter: QueryFilter<ComplianceEntryDoc>,
  ): Promise<Record<ComplianceChoiceField, ComplianceEntryOptionDto[]>> {
    const read = async (
      field: ComplianceChoiceField,
    ): Promise<[ComplianceChoiceField, ComplianceEntryOptionDto[]]> => {
      const rows = await this.model
        .aggregate<{ _id: string; label: string }>([
          { $match: this.baseFilter(undefined, filter) },
          { $match: { [`choices.${field}`]: { $nin: [null, ''] } } },
          { $group: { _id: `$choices.${field}`, label: { $min: `$values.${field}` } } },
        ])
        .exec();
      const options = rows.map((row) => ({ key: row._id, label: row.label.replace(/\n/g, ' · ') }));
      const collator = new Intl.Collator('ar', { numeric: true });
      return [field, options.sort((a, b) => collator.compare(a.label, b.label))];
    };
    return Object.fromEntries(
      await Promise.all(COMPLIANCE_CHOICE_FIELDS.map((field) => read(field))),
    ) as Record<ComplianceChoiceField, ComplianceEntryOptionDto[]>;
  }

  /** The people who entered the rows a filter finds; the department's own name nobody. */
  async ownersOf(filter: QueryFilter<ComplianceEntryDoc>): Promise<string[]> {
    const ids = await this.model
      .distinct('ownerEmployeeId', this.baseFilter(undefined, filter))
      .exec();
    return ids.filter((id) => id !== null).map(String);
  }

  /** How many rows each of `folderIds` holds, everyone's; a folder with none is absent. */
  async countByFolder(folderIds: readonly string[]): Promise<Map<string, number>> {
    if (folderIds.length === 0) return new Map();
    const rows = await this.model
      .aggregate<{ _id: Types.ObjectId; n: number }>([
        {
          $match: {
            folderId: { $in: folderIds.map((id) => new Types.ObjectId(id)) },
            isDeleted: false,
          },
        },
        { $group: { _id: '$folderId', n: { $sum: 1 } } },
      ])
      .exec();
    return new Map(rows.map((row) => [String(row._id), row.n]));
  }

  /** The rows an upload is compared with: what identifies each, its cells and its version. */
  async storedRows(filter: QueryFilter<ComplianceEntryDoc>): Promise<StoredRow[]> {
    return this.model
      .find(this.baseFilter(undefined, filter), { key: 1, values: 1, __v: 1 })
      .lean<StoredRow[]>()
      .exec();
  }

  /**
   * An upload's changes, in one round trip. Each is held to the version that was compared, so a row
   * somebody changed meanwhile keeps their change. Returns how many were written.
   */
  async updateRows(updates: readonly RowUpdate[], by: string): Promise<number> {
    if (updates.length === 0) return 0;
    const result = await this.model.bulkWrite(
      updates.map(({ id, version, set }) => ({
        updateOne: {
          filter: { _id: id, __v: version, isDeleted: false },
          update: { $set: { ...set, updatedBy: new Types.ObjectId(by) }, $inc: { __v: 1 } },
        },
      })) as Parameters<typeof this.model.bulkWrite>[0],
      { ordered: false },
    );
    return result.matchedCount;
  }

  /** Take out every live row a filter finds, as `softDeleteById` takes out one. */
  async removeRows(filter: QueryFilter<ComplianceEntryDoc>, by: string): Promise<number> {
    const result = await this.model
      .updateMany(this.baseFilter(undefined, filter), takenOut(by))
      .exec();
    return result.modifiedCount;
  }

  /** Take out the rows compared, each as it was compared: one changed since then stays. */
  async removeCompared(rows: readonly StoredRow[], by: string): Promise<number> {
    if (rows.length === 0) return 0;
    const update = takenOut(by);
    const result = await this.model.bulkWrite(
      rows.map(({ _id, __v }) => ({
        updateOne: { filter: { _id, __v, isDeleted: false }, update },
      })) as Parameters<typeof this.model.bulkWrite>[0],
      { ordered: false },
    );
    return result.matchedCount;
  }
}

export const complianceEntryRepository = new ComplianceEntryRepository();
