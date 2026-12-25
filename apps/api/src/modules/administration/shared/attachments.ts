// The files of a draft (design §11.4, list B; P5 plan §4.3): a typed list, each entry one upload with
// its label, linked and taken off while its document is a draft. Moved from the purchase request's
// files, the first to keep one, before the documents that move stock needed it.
//
// Files owns the bytes and the document owns the links. A file is linked by ONE write, which holds the
// version its writer saw, the draft status and the list's bound. Every refusal the document can give
// comes before a byte is stored, and the collection is made ready first, so a failed index build stores
// nothing either. What each document keeps is how it is judged and read, its two link writes, its
// literal entity pair, its category and its audit rows.
import {
  ADMINISTRATION_MAX_LIST_ATTACHMENTS,
  ErrorCodes,
  MAX_PAGE_SIZE,
  type CreateFileCategory,
  type ScanStatus,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { fileService, type FileDoc, type UploadedBinary } from '../../../platform/files';
import { AppError, NotFoundError, StaleDocumentError } from '../../../shared/errors';
import { type AuthContext, type ScopeSelector } from '../../../shared/types';
import { type AdministrationAttachmentSub } from './file-link';
import {
  linkedContent,
  resolveCategoryId,
  storedOrJudgedAgain,
  storeIn,
  type LinkedFileContent,
} from './file-store';
import { assertCurrentVersion } from './master-data';

/** A draft whose list changes, and the scope that found it: its link write's filter. */
export interface AttachmentTarget<D> {
  doc: D;
  scope: ScopeSelector;
}

/** The version a link write holds, and the scope it writes within. */
export interface AttachmentWrite {
  id: string;
  version: number;
  by: string;
  scope: ScopeSelector;
}

/** What one kind of document gives its files. */
export interface AttachmentHost<D> {
  /** The document in the words of a refusal: «purchase request». */
  name: string;
  category: CreateFileCategory;
  /** The document as the owner of its files, a LITERAL entity pair (design §11.1). */
  owner: (id: string) => { moduleId: string; entityType: string; entityId: string };
  /** The draft a file write lands on, or its refusal: 404, 403, then 422 for one no longer a draft. */
  loadForWrite: (ctx: AuthContext, id: string) => Promise<AttachmentTarget<D>>;
  /** The document as its record's own read finds it, or null where that answers 404. */
  readable: (ctx: AuthContext, id: string) => Promise<D | null>;
  /** The document as it stands, within the scope a write was made in. */
  current: (id: string, scope: ScopeSelector) => Promise<D | null>;
  /** The 422 of a document that is no longer a draft, or null. */
  ended: (doc: D) => AppError | null;
  /** The collection's indexes, awaited before a byte is stored. */
  ready: () => Promise<void>;
  /** The two link writes, each null when it matched nothing. */
  push: (write: AttachmentWrite, entry: AdministrationAttachmentSub) => Promise<D | null>;
  pull: (write: AttachmentWrite, attachmentId: Types.ObjectId) => Promise<D | null>;
  auditAdded: (doc: D, entry: AdministrationAttachmentSub) => Promise<void>;
  auditRemoved: (doc: D, entry: AdministrationAttachmentSub) => Promise<void>;
}

/** Does the list already hold all it may (design §11.4)? Then nothing more is linked. */
const isListFull = (count: number): boolean => count >= ADMINISTRATION_MAX_LIST_ATTACHMENTS;

/** An id as the database spells it: the route takes A-F too, and ids compare as strings. */
const canonicalId = (id: string): string => String(new Types.ObjectId(id));

/** Files are read whole by entity: the files collection carries no scope of its own. */
const filesUnscoped = (ctx: AuthContext): ScopeSelector => ({
  scope: 'organization',
  userId: ctx.userId,
  branchId: null,
  departmentId: null,
  sectionId: null,
});

/** The files of one kind of document. */
export class DraftAttachments<
  D extends {
    _id: Types.ObjectId;
    __v: number;
    attachments: readonly AdministrationAttachmentSub[];
  },
> {
  constructor(private readonly host: AttachmentHost<D>) {}

  /**
   * Link one file. A link write that misses, or throws, takes the upload back, as far as the document's
   * own authorizer allows. Once the draft has ended a stock adjustment or an opening balance lets go of
   * a file it does not name; a purchase request refuses, and the file stays unlinked. Nothing lists it,
   * since the record and its scan states read the links.
   */
  async add(
    ctx: AuthContext,
    id: string,
    input: { label: string; version: number },
    binary: UploadedBinary,
  ): Promise<D> {
    const { doc, scope } = await this.host.loadForWrite(ctx, id);
    assertCurrentVersion(doc, input.version);
    if (isListFull(doc.attachments.length)) throw this.listFull();
    const documentId = String(doc._id);

    await this.host.ready();
    const file = await storedOrJudgedAgain(
      () => this.upload(ctx, documentId, input.label, binary),
      () => this.host.loadForWrite(ctx, id),
    );
    const entry: AdministrationAttachmentSub = {
      attachmentId: new Types.ObjectId(),
      fileId: new Types.ObjectId(String(file._id)),
      categoryKey: this.host.category.key,
      label: input.label,
      fileName: binary.originalName,
      mime: file.mime,
      size: file.size,
      addedByUserId: new Types.ObjectId(ctx.userId),
      addedAt: new Date(),
    };
    const write = { id: documentId, version: input.version, by: ctx.userId, scope };
    let linked: D | null;
    try {
      linked = await this.host.push(write, entry);
    } catch (error) {
      // The write failed outright (a stepdown, a timeout). Its error is the answer, not the
      // withdrawal's.
      await this.withdraw(ctx, file);
      throw error;
    }
    if (linked === null) {
      await this.withdraw(ctx, file);
      throw await this.whyMissed(write, (now) =>
        isListFull(now.attachments.length) ? this.listFull() : null,
      );
    }
    await this.host.auditAdded(linked, entry);
    return linked;
  }

  /**
   * Take one file's LINK off, under the version its writer saw, while the document is a draft. The file
   * itself stays in Files, as history: the record no longer names it, and nothing in the module reads it
   * again.
   */
  async remove(ctx: AuthContext, id: string, attachmentId: string, version: number): Promise<D> {
    const { doc, scope } = await this.host.loadForWrite(ctx, id);
    assertCurrentVersion(doc, version);
    const entry = this.listed(doc, attachmentId);

    await this.host.ready();
    const write = { id: String(doc._id), version, by: ctx.userId, scope };
    const unlinked = await this.host.pull(write, entry.attachmentId);
    if (unlinked === null) {
      throw await this.whyMissed(write, (now) =>
        this.find(now, attachmentId) === undefined ? this.noSuchFile() : null,
      );
    }
    await this.host.auditRemoved(unlinked, entry);
    return unlinked;
  }

  /**
   * One file's bytes. The document is read as its record is, and the file must be on THIS document. One
   * still being scanned, found infected or archived since is not sent (`linkedContent`).
   */
  async read(ctx: AuthContext, id: string, attachmentId: string): Promise<LinkedFileContent> {
    const doc = await this.host.readable(ctx, id);
    if (doc === null) throw new NotFoundError(`${this.host.name} not found`);
    return linkedContent(ctx, this.listed(doc, attachmentId));
  }

  /**
   * Each file's scan state, by file id, never stored (design §11.5): one listing of the document's files
   * in the category, and a read by id for a link the page does not cover (a version replaced through the
   * platform, an archived file). Null for a file that is gone or archived.
   *
   * A caller who may write the document and not open it is not sent to Files at all: every state reads
   * null, as the files are to them, and no lookup is refused in their name (each refusal is a
   * `permissionDenied` row).
   */
  async scanStates(ctx: AuthContext, doc: D): Promise<ReadonlyMap<string, ScanStatus | null>> {
    const states = new Map<string, ScanStatus | null>();
    if (doc.attachments.length === 0) return states;
    if ((await this.host.readable(ctx, String(doc._id))) === null) {
      for (const entry of doc.attachments) states.set(String(entry.fileId), null);
      return states;
    }
    const page = await fileService.list(
      {
        ...this.host.owner(String(doc._id)),
        categoryId: await resolveCategoryId(this.host.category),
        page: 1,
        pageSize: MAX_PAGE_SIZE,
        sortDir: 'desc',
      },
      filesUnscoped(ctx),
      ctx,
    );
    const listed = new Map(page.items.map((file) => [String(file._id), file.scanStatus]));
    for (const entry of doc.attachments) {
      const fileId = String(entry.fileId);
      states.set(fileId, listed.get(fileId) ?? (await this.stateById(ctx, fileId)));
    }
    return states;
  }

  /** A link the listing did not cover: its file read by id, or null when it is not available. */
  private async stateById(ctx: AuthContext, fileId: string): Promise<ScanStatus | null> {
    try {
      const file = await fileService.getById(fileId, undefined, ctx);
      return file.status === 'active' ? file.scanStatus : null;
    } catch {
      return null;
    }
  }

  private async upload(
    ctx: AuthContext,
    documentId: string,
    label: string,
    binary: UploadedBinary,
  ): Promise<FileDoc> {
    return storeIn(this.host.category, (categoryId) =>
      fileService.upload(
        ctx,
        {
          ...this.host.owner(documentId),
          categoryId,
          displayName: label,
          visibility: 'private',
          tags: [],
        },
        binary,
      ),
    );
  }

  /** Take back an upload that no record names. A refusal leaves the file where nothing lists it. */
  private async withdraw(ctx: AuthContext, file: FileDoc): Promise<void> {
    await fileService.softDelete(ctx, String(file._id)).catch(() => undefined);
  }

  /**
   * Why a link write matched nothing, read from the row as it is now: gone from the scope (404), no
   * longer a draft (422), a moved version (409), then the act's own rule (`still`), else a write that
   * lost a race (409).
   */
  private async whyMissed(
    { id, version, scope }: AttachmentWrite,
    still: (now: D) => AppError | null,
  ): Promise<Error> {
    const now = await this.host.current(id, scope);
    if (now === null) return new NotFoundError();
    const ended = this.host.ended(now);
    if (ended !== null) return ended;
    if (now.__v !== version) return new StaleDocumentError();
    return still(now) ?? new StaleDocumentError();
  }

  private find(doc: D, attachmentId: string): AdministrationAttachmentSub | undefined {
    const wanted = canonicalId(attachmentId);
    return doc.attachments.find((file) => String(file.attachmentId) === wanted);
  }

  /** The document's file `attachmentId` names, or a 404: never another document's. */
  private listed(doc: D, attachmentId: string): AdministrationAttachmentSub {
    const entry = this.find(doc, attachmentId);
    if (entry === undefined) throw this.noSuchFile();
    return entry;
  }

  private noSuchFile(): NotFoundError {
    return new NotFoundError(`this ${this.host.name} has no such file`);
  }

  /** The 422 a full list answers: remove a file before linking another. */
  private listFull(): AppError {
    const message = `a ${this.host.name} holds at most ${String(ADMINISTRATION_MAX_LIST_ATTACHMENTS)} files`;
    return new AppError(ErrorCodes.ADMINISTRATION_ATTACHMENT_LIMIT, 422, message, {
      details: [{ field: 'attachments', code: 'limit', message }],
    });
  }
}
