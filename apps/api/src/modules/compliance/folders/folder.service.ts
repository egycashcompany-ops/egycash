// The Compliance files shelf (design §3.1, §4): the folders, their names, their cover pictures and
// who sees them. Every write is the responsible person's (`complianceFile.manage`); every read asks
// the folder's list, so a person not on it learns nothing — not even that the folder exists (404).
import {
  foldName,
  type CreateComplianceFolder,
  type ListComplianceFoldersQuery,
  type Paginated,
  type UpdateComplianceFolder,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { fileService, type FileDoc, type UploadedBinary } from '../../../platform/files';
import { isDuplicateKeyError } from '../../../shared/base/index-sync';
import { ConflictError, NotFoundError, StaleDocumentError } from '../../../shared/errors';
import { type AuthContext } from '../../../shared/types';
import {
  auditFolderCreated,
  auditFolderDeleted,
  auditFolderUpdated,
  type FolderSnapshot,
} from '../compliance-audit';
import { complianceDocumentRepository } from '../documents/document.repository';
import { complianceEntryRepository } from '../negative-lists/entry.repository';
import { compliancePeopleService } from '../people/people.service';
import { assertComplianceManager, isComplianceManager } from '../shared/authority';
import { callerEmployeeId } from '../shared/caller';
import { storeFolderFile } from '../shared/file-categories';
import {
  folderNameTaken,
  mayReadFolder,
  tableOf,
  viewerChanges,
  viewersOf,
  viewersRefused,
} from './folder-rules';
import { type ComplianceFolderDoc } from './folder.model';
import { complianceFolderRepository as repository } from './folder.repository';
import { syncReaderGrants } from './reader-role';

const snapshot = (doc: ComplianceFolderDoc): FolderSnapshot => ({
  name: doc.name,
  viewerEmployeeIds: viewersOf(doc).sort(),
  cover: doc.cover === null ? null : String(doc.cover.fileId),
  table: tableOf(doc),
});

const objectIds = (ids: readonly string[]): Types.ObjectId[] =>
  ids.map((id) => new Types.ObjectId(id));

/** A rename or a create that a unique index refused after the service's own check passed. */
const asNameTaken = (error: unknown): unknown =>
  error instanceof ConflictError || isDuplicateKeyError(error) ? folderNameTaken() : error;

class ComplianceFolderService {
  /** One page of the shelf: every folder for the responsible person, a reader's own otherwise. */
  async list(
    ctx: AuthContext,
    query: ListComplianceFoldersQuery,
  ): Promise<Paginated<ComplianceFolderDoc>> {
    const viewer = isComplianceManager(ctx) ? 'all' : await callerEmployeeId(ctx);
    return repository.list({
      filter: repository.shelfFilter(viewer, query.search),
      page: query.page,
      pageSize: query.pageSize,
      sortBy: query.sortBy ?? 'name',
      sortDir: query.sortBy === undefined ? 'asc' : query.sortDir,
      sortableFields: ['name', 'createdAt', 'updatedAt'],
    });
  }

  /** One folder the caller may see, or a 404 — never a 403 that would say it exists. */
  async getReadable(ctx: AuthContext, id: string): Promise<ComplianceFolderDoc> {
    const folder = await repository.findById(id);
    if (
      folder === null ||
      !mayReadFolder(
        isComplianceManager(ctx),
        isComplianceManager(ctx) ? null : await callerEmployeeId(ctx),
        viewersOf(folder),
      )
    ) {
      throw new NotFoundError('folder not found');
    }
    return folder;
  }

  async create(ctx: AuthContext, input: CreateComplianceFolder): Promise<ComplianceFolderDoc> {
    assertComplianceManager(ctx);
    const nameKey = foldName(input.name);
    await repository.ensureCollection();
    if ((await repository.findLiveByNameKey(nameKey)) !== null) throw folderNameTaken();
    await this.assertEligible(input.viewerEmployeeIds);

    let doc: ComplianceFolderDoc;
    try {
      doc = await repository.create(
        {
          name: input.name,
          nameKey,
          cover: null,
          viewerEmployeeIds: objectIds(input.viewerEmployeeIds),
          table: input.table,
        },
        { by: ctx.userId },
      );
    } catch (error) {
      throw asNameTaken(error);
    }
    await auditFolderCreated(String(doc._id), snapshot(doc));
    await syncReaderGrants(input.viewerEmployeeIds);
    return doc;
  }

  /**
   * A rename, a new list of who sees it, what it opens on — under the version the person saw. A
   * table turned off keeps its rows, and turned on again shows them.
   */
  async update(
    ctx: AuthContext,
    id: string,
    input: UpdateComplianceFolder,
  ): Promise<ComplianceFolderDoc> {
    assertComplianceManager(ctx);
    const before = await repository.getById(id);
    if (before.__v !== input.version) throw new StaleDocumentError();

    const set: Partial<ComplianceFolderDoc> = {};
    if (input.name !== undefined && input.name !== before.name) {
      const nameKey = foldName(input.name);
      if ((await repository.findLiveByNameKey(nameKey, id)) !== null) throw folderNameTaken();
      set.name = input.name;
      set.nameKey = nameKey;
    }
    let changed: { added: string[]; removed: string[] } = { added: [], removed: [] };
    if (input.viewerEmployeeIds !== undefined) {
      changed = viewerChanges(viewersOf(before), input.viewerEmployeeIds);
      // Only the people ADDED are judged: someone already on the list who has left since stays
      // until they are taken off, rather than blocking every other change to the list.
      await this.assertEligible(changed.added);
      set.viewerEmployeeIds = objectIds(input.viewerEmployeeIds);
    }
    if (input.table !== undefined) set.table = input.table;

    await repository.ensureCollection();
    let after: ComplianceFolderDoc;
    try {
      after = await repository.updateById(id, set, { by: ctx.userId, version: input.version });
    } catch (error) {
      throw asNameTaken(error);
    }
    await auditFolderUpdated(id, snapshot(before), snapshot(after));
    await syncReaderGrants([...changed.added, ...changed.removed]);
    return after;
  }

  /**
   * Delete a folder, and with it every file inside, its picture and its table's rows. The folder goes FIRST, in one
   * write held to the version the person saw — so a list or a name saved meanwhile is a 409, not a
   * change deleted unseen — and from that moment nobody reads it or files into it. Its files are
   * then withdrawn from Files and their links removed (the authorizer lets the responsible person
   * withdraw a deleted folder's files, and only that). The access log is kept: it records what
   * happened. The grants follow the list as it stood when the folder went.
   */
  async remove(ctx: AuthContext, id: string, version: number): Promise<void> {
    assertComplianceManager(ctx);
    const folder = await repository.getById(id);
    if (folder.__v !== version) throw new StaleDocumentError();
    const gone = await repository.updateById(
      id,
      { isDeleted: true, deletedAt: new Date(), deletedBy: new Types.ObjectId(ctx.userId) },
      { by: ctx.userId, version },
    );

    const documents = await complianceDocumentRepository.liveOfFolder(id);
    for (const document of documents) {
      await fileService.softDelete(ctx, String(document.fileId)).catch(() => undefined);
      await complianceDocumentRepository.softDeleteById(String(document._id), { by: ctx.userId });
    }
    if (gone.cover !== null) {
      await fileService.softDelete(ctx, String(gone.cover.fileId)).catch(() => undefined);
    }
    const rows = await complianceEntryRepository.removeRows({ folderId: gone._id }, ctx.userId);
    await auditFolderDeleted(id, { ...snapshot(gone), ...(rows === 0 ? {} : { rows }) });
    await syncReaderGrants(viewersOf(gone));
  }

  /**
   * Put a picture on the folder's front, or change it. The new picture is stored first; the link is
   * one versioned write; the old picture is withdrawn after. A link that misses withdraws the new
   * picture, so no file is left that nothing names.
   */
  async setCover(
    ctx: AuthContext,
    id: string,
    version: number,
    binary: UploadedBinary,
  ): Promise<ComplianceFolderDoc> {
    assertComplianceManager(ctx);
    const before = await repository.getById(id);
    if (before.__v !== version) throw new StaleDocumentError();

    await repository.ensureCollection();
    const file: FileDoc = await storeFolderFile(ctx, id, 'covers', 'cover', binary);
    let after: ComplianceFolderDoc;
    try {
      after = await repository.updateById(
        id,
        { cover: { fileId: new Types.ObjectId(String(file._id)), setAt: new Date() } },
        { by: ctx.userId, version },
      );
    } catch (error) {
      await fileService.softDelete(ctx, String(file._id)).catch(() => undefined);
      throw error;
    }
    if (before.cover !== null) {
      await fileService.softDelete(ctx, String(before.cover.fileId)).catch(() => undefined);
    }
    await auditFolderUpdated(id, snapshot(before), snapshot(after));
    return after;
  }

  /** Take the picture off; the folder wears the plain front again. */
  async removeCover(ctx: AuthContext, id: string, version: number): Promise<ComplianceFolderDoc> {
    assertComplianceManager(ctx);
    const before = await repository.getById(id);
    if (before.__v !== version) throw new StaleDocumentError();
    if (before.cover === null) return before;
    const after = await repository.updateById(id, { cover: null }, { by: ctx.userId, version });
    await fileService.softDelete(ctx, String(before.cover.fileId)).catch(() => undefined);
    await auditFolderUpdated(id, snapshot(before), snapshot(after));
    return after;
  }

  /** The folder's picture, for anyone who may see the folder. */
  async readCover(ctx: AuthContext, id: string): Promise<{ buffer: Buffer; mime: string }> {
    const folder = await this.getReadable(ctx, id);
    if (folder.cover === null) throw new NotFoundError('this folder has no picture');
    const { doc, buffer } = await fileService.readEntityOwnedBuffer(
      ctx,
      String(folder.cover.fileId),
    );
    return { buffer, mime: doc.mime };
  }

  /**
   * 422 unless every id names an employee who works for the company — with or without a login: the
   * folder reaches them once they have an active account. Checked for the people a write ADDS, so a
   * list is never refused for someone already on it.
   */
  private async assertEligible(employeeIds: readonly string[]): Promise<void> {
    if (employeeIds.length === 0) return;
    const found = await compliancePeopleService.byIds(employeeIds);
    const refused = employeeIds.filter((id) => found.get(id.toLowerCase())?.isEmployed !== true);
    if (refused.length > 0) throw viewersRefused(refused);
  }
}

export const complianceFolderService = new ComplianceFolderService();
