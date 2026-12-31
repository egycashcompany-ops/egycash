// Data access for files + version groups (ADR-003).
import { Types, type ClientSession, type QueryFilter } from 'mongoose';
import { type EntityRef, type FileStatus, type ScanStatus } from '@ecms/contracts';
import { BaseRepository } from '../../shared/base/base.repository';
import { NotFoundError } from '../../shared/errors';
import { FileModel, type FileDoc } from './file.model';
import { FileGroupModel, type FileGroupDoc } from './file-group.model';

/** The live files of one category on one kind of entity — see `fileService.liveFileIdsInCategory`. */
export interface LiveInCategory {
  moduleId: string;
  entityType: string;
  categoryId: string;
  /** Only files whose type starts with this, e.g. `image/`. */
  mimePrefix?: string | undefined;
  /** Leave out files carrying any of these tags. */
  excludeTags?: readonly string[] | undefined;
}

/** Which live files count for `entityIdsWithLiveFiles`. Every part is optional; none means any. */
export interface LiveFileFilter {
  /** Only files carrying this tag. */
  tag?: string | undefined;
  categoryId?: string | undefined;
  /** Only files whose type starts with this, e.g. `image/`. */
  mimePrefix?: string | undefined;
  /** Leave out files carrying any of these tags. */
  excludeTags?: readonly string[] | undefined;
}

/** What an owning module judges and links one of its files by — see `fileService.statesOf`. */
export interface FileState {
  entityRef: EntityRef;
  categoryId: string;
  isLatest: boolean;
  status: FileStatus;
  scanStatus: ScanStatus;
  originalName: string;
  mime: string;
  size: number;
  uploadedAt: Date;
}

const escapeRegex = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

class FileRepository extends BaseRepository<FileDoc> {
  constructor() {
    // Files carry no branch dimension in 3.1: `own` scope = uploader; branch
    // behaves as organization (entity-derived authorization arrives with the
    // first module consumer). Documented in docs/02-architecture/files-service.md.
    super(FileModel, {});
  }

  async createGroup(entityRef: EntityRef, session?: ClientSession): Promise<FileGroupDoc> {
    const [group] = await FileGroupModel.create([{ entityRef, latestVersion: 1 }], {
      session: session ?? null,
    });
    if (group === undefined) throw new NotFoundError('group create failed');
    return group.toObject();
  }

  /** Atomically reserves the next content version for a group. */
  async allocateVersion(groupId: Types.ObjectId): Promise<number> {
    const group = await FileGroupModel.findOneAndUpdate(
      { _id: groupId },
      { $inc: { latestVersion: 1 } },
      { returnDocument: 'after' },
    )
      .lean<FileGroupDoc>()
      .exec();
    if (group === null) throw new NotFoundError('file group not found');
    return group.latestVersion;
  }

  async markGroupNotLatest(groupId: Types.ObjectId, session?: ClientSession): Promise<void> {
    await this.model
      .updateMany({ groupId, isLatest: true }, { $set: { isLatest: false } })
      .session(session ?? null)
      .exec();
  }

  /** What the group's current version is tagged and called, read inside `session`. */
  async latestLabels(
    groupId: Types.ObjectId,
    session: ClientSession,
  ): Promise<Pick<FileDoc, 'tags' | 'displayName'> | null> {
    return this.model
      .findOne({ groupId, isLatest: true } as QueryFilter<FileDoc>)
      .select({ tags: 1, displayName: 1 })
      .session(session)
      .lean<Pick<FileDoc, 'tags' | 'displayName'>>()
      .exec();
  }

  /** Tags and names every version of a group, inside `session`. See `fileService.relabel`. */
  async relabelGroup(
    groupId: Types.ObjectId,
    labels: Pick<FileDoc, 'tags' | 'displayName'>,
    by: string,
    session: ClientSession,
  ): Promise<void> {
    await this.model
      .updateMany({ groupId } as QueryFilter<FileDoc>, {
        $set: { ...labels, updatedBy: new Types.ObjectId(by) },
        $inc: { __v: 1 },
      })
      .session(session)
      .exec();
  }

  async listVersions(groupId: Types.ObjectId): Promise<FileDoc[]> {
    return this.model
      .find({ groupId, isDeleted: false } as QueryFilter<FileDoc>)
      .sort({ fileVersion: -1 })
      .lean<FileDoc[]>()
      .exec();
  }

  /** Purge path: sees soft-deleted documents too. */
  async findAnyById(id: string): Promise<FileDoc | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    return this.model.findById(id).lean<FileDoc>().exec();
  }

  async hardDelete(id: Types.ObjectId): Promise<void> {
    await this.model.deleteOne({ _id: id }).exec();
    // Remove the group when its last version is gone.
  }

  async countInGroup(groupId: Types.ObjectId): Promise<number> {
    return this.model.countDocuments({ groupId }).exec();
  }

  async deleteGroup(groupId: Types.ObjectId): Promise<void> {
    await FileGroupModel.deleteOne({ _id: groupId }).exec();
  }

  /**
   * Re-points every version of `fileId`'s group — and the group — at `entityId`, inside `session`.
   * Only within the same module and entity type (both are part of the filter). Soft-deleted
   * versions move too: they are the same file's history. `0` when no such file exists.
   */
  async reassignGroupEntity(
    fileId: string,
    ref: Pick<EntityRef, 'moduleId' | 'entityType'>,
    entityId: string,
    session: ClientSession,
  ): Promise<number> {
    if (!Types.ObjectId.isValid(fileId)) return 0;
    const owned = {
      'entityRef.moduleId': ref.moduleId,
      'entityRef.entityType': ref.entityType,
    };
    const doc = await this.model
      .findOne({ _id: new Types.ObjectId(fileId), ...owned } as QueryFilter<FileDoc>)
      .select({ groupId: 1 })
      .session(session)
      .lean<{ groupId: Types.ObjectId }>()
      .exec();
    if (doc === null) return 0;
    await FileGroupModel.updateOne(
      { _id: doc.groupId, ...owned },
      { $set: { 'entityRef.entityId': entityId } },
    )
      .session(session)
      .exec();
    const moved = await this.model
      .updateMany({ groupId: doc.groupId, ...owned } as QueryFilter<FileDoc>, {
        $set: { 'entityRef.entityId': entityId },
      })
      .session(session)
      .exec();
    return moved.matchedCount;
  }

  async setScanStatus(id: Types.ObjectId, scanStatus: string): Promise<void> {
    await this.model.updateOne({ _id: id }, { $set: { scanStatus } }).exec();
  }

  /** Live files nobody has ever scanned — the state every upload had before a scanner existed. */
  async countUnscanned(): Promise<number> {
    return this.model.countDocuments({ scanStatus: 'unscanned', isDeleted: false }).exec();
  }

  /** Ids of up to `limit` live `unscanned` files, oldest first, after `afterId` for paging. */
  async listUnscannedIds(limit: number, afterId: Types.ObjectId | null): Promise<Types.ObjectId[]> {
    const rows = await this.model
      .find({
        scanStatus: 'unscanned',
        isDeleted: false,
        ...(afterId === null ? {} : { _id: { $gt: afterId } }),
      })
      .sort({ _id: 1 })
      .limit(limit)
      .select({ _id: 1 })
      .lean<{ _id: Types.ObjectId }[]>()
      .exec();
    return rows.map((row) => row._id);
  }

  /** `unscanned` → `pending` for exactly these ids; a row already past `unscanned` is left alone. */
  async markUnscannedPending(ids: readonly Types.ObjectId[]): Promise<number> {
    const result = await this.model
      .updateMany(
        { _id: { $in: [...ids] }, scanStatus: 'unscanned' },
        { $set: { scanStatus: 'pending' } },
      )
      .exec();
    return result.modifiedCount;
  }

  /**
   * Which of these entities still hold at least one LIVE file — one query for the whole set.
   *
   * It answers a question about PRESENCE, not about contents: the only thing that comes back is a
   * subset of the entity ids the caller already named, so there is nothing here for a caller to
   * learn that it did not already know. That is why it needs no scope and no ADR-023 pass, and it
   * is deliberately the only shape this method has — widen it to return files and it would need
   * both.
   *
   * «Live» is the same three clauses the listing uses — not soft-deleted, the latest version, and
   * `active` rather than archived — so a caller cannot see a file here that the listing would hide.
   */
  /** When each of these files was uploaded — only the date, for a caller that already holds them. */
  async uploadedAtByIds(ids: readonly string[]): Promise<Map<string, Date>> {
    if (ids.length === 0) return new Map();
    const docs = await this.model
      .find({ _id: { $in: [...ids] } } as QueryFilter<FileDoc>)
      .select({ uploadedAt: 1 })
      .lean<Array<Pick<FileDoc, '_id' | 'uploadedAt'>>>()
      .exec();
    return new Map(docs.map((doc) => [String(doc._id), doc.uploadedAt]));
  }

  /** The state of each of these files, by id; one with no live row is missing from the answer. */
  async statesByIds(ids: readonly string[]): Promise<Map<string, FileState>> {
    if (ids.length === 0) return new Map();
    const docs = await this.model
      .find({ _id: { $in: [...ids] }, isDeleted: false } as QueryFilter<FileDoc>)
      .select({
        entityRef: 1,
        categoryId: 1,
        isLatest: 1,
        status: 1,
        scanStatus: 1,
        originalName: 1,
        mime: 1,
        size: 1,
        uploadedAt: 1,
      })
      .lean<Array<Omit<FileState, 'categoryId'> & Pick<FileDoc, '_id' | 'categoryId'>>>()
      .exec();
    return new Map(
      docs.map(({ _id, categoryId, ...state }) => [
        String(_id),
        { ...state, categoryId: String(categoryId) },
      ]),
    );
  }

  private liveOnEntities(
    moduleId: string,
    entityTypes: readonly string[],
    entityIds: readonly string[],
    filter: LiveFileFilter,
  ): QueryFilter<FileDoc> {
    const exclude = filter.excludeTags ?? [];
    const tags = {
      ...(filter.tag === undefined ? {} : { $in: [filter.tag] }),
      ...(exclude.length === 0 ? {} : { $nin: [...exclude] }),
    };
    return {
      isDeleted: false,
      isLatest: true,
      status: 'active',
      'entityRef.moduleId': moduleId,
      'entityRef.entityType': { $in: [...entityTypes] },
      'entityRef.entityId': { $in: [...entityIds] },
      ...(Object.keys(tags).length === 0 ? {} : { tags }),
      ...(filter.categoryId === undefined
        ? {}
        : { categoryId: new Types.ObjectId(filter.categoryId) }),
      ...(filter.mimePrefix === undefined
        ? {}
        : { mime: { $regex: `^${escapeRegex(filter.mimePrefix)}` } }),
    } as QueryFilter<FileDoc>;
  }

  async entityIdsWithLiveFiles(
    moduleId: string,
    entityTypes: readonly string[],
    entityIds: readonly string[],
    filter: LiveFileFilter = {},
  ): Promise<Set<string>> {
    if (entityIds.length === 0) return new Set<string>();
    const found = await this.model.distinct(
      'entityRef.entityId',
      this.liveOnEntities(moduleId, entityTypes, entityIds, filter),
    );
    return new Set(found.map((value) => String(value)));
  }

  /** The newest matching live file of each entity: entity id → file id. */
  async newestIdByEntity(
    moduleId: string,
    entityType: string,
    entityIds: readonly string[],
    filter: LiveFileFilter,
  ): Promise<Map<string, string>> {
    if (entityIds.length === 0) return new Map();
    const files = await this.model
      .find(this.liveOnEntities(moduleId, [entityType], entityIds, filter), { entityRef: 1 })
      .sort({ uploadedAt: 1, _id: 1 })
      .lean<Pick<FileDoc, '_id' | 'entityRef'>[]>()
      .exec();
    return new Map(files.map((file) => [String(file.entityRef.entityId), String(file._id)]));
  }

  /** The filter behind `liveIdsInCategory` and `countLiveInCategory`. */
  private liveInCategoryFilter(input: LiveInCategory): QueryFilter<FileDoc> {
    return {
      isDeleted: false,
      isLatest: true,
      status: 'active',
      categoryId: new Types.ObjectId(input.categoryId),
      'entityRef.moduleId': input.moduleId,
      'entityRef.entityType': input.entityType,
      ...(input.mimePrefix === undefined
        ? {}
        : { mime: { $regex: `^${input.mimePrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}` } }),
      ...(input.excludeTags === undefined || input.excludeTags.length === 0
        ? {}
        : { tags: { $nin: [...input.excludeTags] } }),
    } as QueryFilter<FileDoc>;
  }

  /** Ids of the live files of one category on one entity type, by group, after `afterGroupId`. */
  async liveIdsInCategory(
    input: LiveInCategory & { afterGroupId: string | null; limit: number },
  ): Promise<Array<{ fileId: string; groupId: string }>> {
    const filter = this.liveInCategoryFilter(input) as Record<string, unknown>;
    if (input.afterGroupId !== null)
      filter.groupId = { $gt: new Types.ObjectId(input.afterGroupId) };
    const docs = await this.model
      .find(filter as QueryFilter<FileDoc>)
      .sort({ groupId: 1 })
      .limit(input.limit)
      .select({ _id: 1, groupId: 1 })
      .lean<Array<Pick<FileDoc, '_id' | 'groupId'>>>()
      .exec();
    return docs.map((doc) => ({ fileId: String(doc._id), groupId: String(doc.groupId) }));
  }

  async countLiveInCategory(input: LiveInCategory): Promise<number> {
    return this.model.countDocuments(this.liveInCategoryFilter(input)).exec();
  }

  /** Live files whose scan has been `pending` since before `uploadedBefore`, oldest first. */
  async listPendingScans(uploadedBefore: Date, limit: number): Promise<FileDoc[]> {
    return this.model
      .find({ scanStatus: 'pending', isDeleted: false, uploadedAt: { $lte: uploadedBefore } })
      .sort({ uploadedAt: 1 })
      .limit(limit)
      .lean<FileDoc[]>()
      .exec();
  }
}

export const fileRepository = new FileRepository();
