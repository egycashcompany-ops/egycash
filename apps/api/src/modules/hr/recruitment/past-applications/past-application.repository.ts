// Past-application data access. The list is narrowed by branch — the site a row names, when it is a
// branch of ECMS. A row whose site is none is seen by organization-wide readers only; nothing here
// opts into `includeUnplaced`, because nobody is waiting to pick these people up.
import { Types, type AnyBulkWriteOperation, type QueryFilter } from 'mongoose';
import { type ListPastApplicationsQuery, type Paginated } from '@ecms/contracts';
import { BaseRepository } from '../../../../shared/base/base.repository';
import { type ScopeSelector } from '../../../../shared/types';
import { escapeRegExp } from '../../shared/arabic';
import { nameKey } from './name-key';
import { PastApplicationModel, type PastApplicationDoc } from './past-application.model';
import { type PastApplicationRecord } from './past-application-rows';

const WRITE_BATCH = 500;

export type PastApplicationWrite = PastApplicationRecord & {
  branchId: Types.ObjectId | null;
  examinedOn: string | null;
};

class PastApplicationRepository extends BaseRepository<PastApplicationDoc> {
  constructor() {
    super(PastApplicationModel, { branchField: 'branchId', departmentField: 'departmentId' });
  }

  async listPast(
    query: ListPastApplicationsQuery,
    scope: ScopeSelector,
  ): Promise<Paginated<PastApplicationDoc>> {
    const filter: QueryFilter<PastApplicationDoc> = {};
    if (query.outcome !== undefined) filter.outcome = { $in: query.outcome };
    if (query.rejectedAt !== undefined) filter.rejectedAt = { $in: query.rejectedAt };
    if (query.examinedFrom !== undefined || query.examinedTo !== undefined) {
      filter.examinedOn = {
        ...(query.examinedFrom === undefined ? {} : { $gte: query.examinedFrom }),
        ...(query.examinedTo === undefined ? {} : { $lte: query.examinedTo }),
      };
    }
    const search = nameKey(query.search ?? '');
    if (search !== '') filter.nameKey = new RegExp(escapeRegExp(search), 'i');
    return this.list({
      filter,
      page: query.page,
      pageSize: query.pageSize,
      sortBy: query.sortBy ?? 'fullName',
      sortDir: query.sortBy === undefined ? 'asc' : query.sortDir,
      sortableFields: ['fullName', 'examinedOn'],
      scope,
    });
  }

  /** SYSTEM: every row sharing a lookup key, whatever branch it names. */
  /** Every name the old sheets hold, as lookup keys. */
  async lookupKeys(): Promise<Set<string>> {
    const keys = await this.model.distinct('nameLookupKey', { isDeleted: false }).exec();
    return new Set(keys.filter((key): key is string => typeof key === 'string' && key !== ''));
  }

  /** The applicants HR has said are the person behind some row. */
  async confirmedApplicantIds(): Promise<Types.ObjectId[]> {
    return this.model
      .distinct('decisions.applicantId', {
        isDeleted: false,
        decisions: { $elemMatch: { samePerson: true } },
      })
      .exec() as Promise<Types.ObjectId[]>;
  }

  async findByLookupKeys(keys: readonly string[]): Promise<PastApplicationDoc[]> {
    const wanted = [...new Set(keys)].filter((key) => key !== '');
    if (wanted.length === 0) return [];
    return this.model
      .find({ nameLookupKey: { $in: wanted }, isDeleted: false })
      .lean<PastApplicationDoc[]>()
      .exec();
  }

  /** SYSTEM: rows HR has tied to one of these applicants — found even after a name is corrected. */
  async findConfirmedFor(applicantIds: readonly Types.ObjectId[]): Promise<PastApplicationDoc[]> {
    if (applicantIds.length === 0) return [];
    return this.model
      .find({
        decisions: { $elemMatch: { applicantId: { $in: [...applicantIds] }, samePerson: true } },
        isDeleted: false,
      })
      .lean<PastApplicationDoc[]>()
      .exec();
  }

  async contentHashes(ids: readonly string[]): Promise<Map<string, string>> {
    const rows = await this.model
      .find({ _id: { $in: ids.map((id) => new Types.ObjectId(id)) } }, { contentHash: 1 })
      .lean<{ _id: Types.ObjectId; contentHash: string }[]>()
      .exec();
    return new Map(rows.map((row) => [String(row._id), row.contentHash]));
  }

  /** Write each row at its own id. HR's decisions on a row already there are left as they are. */
  async upsertAll(
    rows: readonly PastApplicationWrite[],
    fileName: string,
    by: string | null,
  ): Promise<void> {
    const actor = by === null ? null : new Types.ObjectId(by);
    for (let i = 0; i < rows.length; i += WRITE_BATCH) {
      const operations = rows
        .slice(i, i + WRITE_BATCH)
        .map(({ id, row, ...content }): AnyBulkWriteOperation<PastApplicationDoc> => ({
          updateOne: {
            filter: { _id: new Types.ObjectId(id) },
            update: {
              $set: { ...content, sheetRow: row, fileName, updatedBy: actor },
              $setOnInsert: { createdBy: actor, decisions: [] },
              $inc: { __v: 1 },
            },
            upsert: true,
          },
        }));
      await this.model.bulkWrite(operations, { ordered: false });
    }
  }

  async setDecision(
    id: string,
    applicantId: Types.ObjectId,
    samePerson: boolean | null,
    by: string | null,
  ): Promise<void> {
    const _id = new Types.ObjectId(id);
    const actor = by === null ? null : new Types.ObjectId(by);
    // One update, so two people answering at once leave one answer and never two.
    const kept = {
      $filter: {
        input: '$decisions',
        as: 'd',
        cond: { $ne: ['$$d.applicantId', applicantId] },
      },
    };
    const added =
      samePerson === null ? [] : [{ applicantId, samePerson, by: actor, at: new Date() }];
    await this.model
      .updateOne(
        { _id },
        [{ $set: { decisions: { $concatArrays: [kept, added] }, updatedBy: actor } }],
        { updatePipeline: true },
      )
      .exec();
  }
}

export const pastApplicationRepository = new PastApplicationRepository();
