// The papers a record of the module keeps: a client's (design §5.1), and a contract's or an annex's
// (§5.5). Files owns the bytes; the record owns the links, as many as it takes, each of a kind from
// the module's list. One class, told whose papers it keeps.
import { type FileCategoryDto, type ScanStatus } from '@ecms/contracts';
import { Schema, Types } from 'mongoose';
import { logger } from '../../../infrastructure/logging/logger';
import {
  fileCategoryService,
  fileService,
  type FileDoc,
  type UploadedBinary,
} from '../../../platform/files';
import { assertCurrentVersion } from '../../../shared/base/master-data';
import { NotFoundError, StaleDocumentError } from '../../../shared/errors';
import { type AuthContext } from '../../../shared/types';
import { limitRefusal } from './refusals';

/** One paper. Files owns the bytes; this is the link, with what the card shows without them. */
export interface MarketingPaperSub {
  paperId: Types.ObjectId;
  kindId: Types.ObjectId;
  fileId: Types.ObjectId;
  label: string;
  fileName: string;
  mime: string;
  size: number;
  addedByUserId: Types.ObjectId;
  addedAt: Date;
}

/** The fields of a paper's schema; a record whose papers hold more adds to them. */
export const paperFields = {
  paperId: { type: Schema.Types.ObjectId, required: true },
  kindId: { type: Schema.Types.ObjectId, required: true },
  fileId: { type: Schema.Types.ObjectId, required: true },
  label: { type: String, required: true },
  fileName: { type: String, required: true },
  mime: { type: String, required: true },
  size: { type: Number, required: true, min: 0 },
  addedByUserId: { type: Schema.Types.ObjectId, required: true },
  addedAt: { type: Date, required: true },
} as const;

/** The facts of a paper that its file and its adder give. */
export type StoredPaperFile = Omit<MarketingPaperSub, 'kindId' | 'label'>;

/** A record's stored paper: `kindId` is null on a signed copy, which is of no kind of the list. */
type AnyPaper = Omit<MarketingPaperSub, 'kindId'> & { kindId: Types.ObjectId | null };

interface PaperHolder {
  _id: Types.ObjectId;
  __v: number;
  papers: AnyPaper[];
}

export interface PaperContent {
  buffer: Buffer;
  mime: string;
  fileName: string;
}

/** Whose papers, and what differs between them. */
export interface PapersOf<D extends PaperHolder> {
  /** The entity its files are filed under; the module's authorizer of that type answers for them. */
  entityType: 'client' | 'contract' | 'annex';
  max: number;
  category: {
    key: string;
    name: FileCategoryDto['name'];
    mimes: readonly string[];
    maxMb: number;
  };
  getById(id: string): Promise<D>;
  ensureCollection(): Promise<void>;
  /** One write on the version and the bound; null when it matched nothing. */
  push(id: string, version: number, paper: MarketingPaperSub, by: string): Promise<D | null>;
  pull(id: string, version: number, paperId: Types.ObjectId, by: string): Promise<D | null>;
  /** 404 for a kind that does not exist, 422 for a retired one. */
  assertKind(kindId: string): Promise<void>;
  /** May this one be let go of? Throws the refusal. */
  assertRemovable?(paper: D['papers'][number], holder: D): void;
  audit(holder: D, change: { old: string | null; new: string | null }): Promise<void>;
}

export class MarketingPapers<D extends PaperHolder> {
  private cachedCategoryId: string | null = null;

  constructor(private readonly of: PapersOf<D>) {}

  /** Boot-time and idempotent, so the category exists before the first upload asks for it. */
  async ensureCategory(): Promise<string> {
    const { key, name, mimes, maxMb } = this.of.category;
    const category = await fileCategoryService.ensure({
      key,
      name,
      allowedMimeTypes: [...mimes],
      maxSizeMb: maxMb,
      retentionDays: null, // kept for ever
    });
    this.cachedCategoryId = String(category._id);
    return this.cachedCategoryId;
  }

  /**
   * The bytes go to Files under the record, then one write links them, holding the version the
   * person saw and the list's bound. A link that misses or throws withdraws the upload, so no file
   * is left behind that nothing names.
   */
  async add(
    ctx: AuthContext,
    id: string,
    input: { kindId: string; label: string; version: number },
    binary: UploadedBinary,
  ): Promise<D> {
    const holder = await this.of.getById(id);
    assertCurrentVersion(holder, input.version);
    if (holder.papers.length >= this.of.max) throw limitRefusal('papers', this.of.max);
    await this.of.assertKind(input.kindId);

    await this.of.ensureCollection();
    const linked = await this.withUpload(ctx, holder, input.label, binary, async (file) => {
      const after = await this.of.push(
        String(holder._id),
        input.version,
        { ...file, kindId: new Types.ObjectId(input.kindId), label: input.label },
        ctx.userId,
      );
      // The bound was judged on this version above, so a miss is a version that moved.
      if (after === null) throw new StaleDocumentError();
      return after;
    });
    await this.of.audit(linked, { old: null, new: input.label });
    return linked;
  }

  /** The file in Files while `link` names it on the record; withdrawn again when `link` throws. */
  async withUpload<T>(
    ctx: AuthContext,
    holder: D,
    label: string,
    binary: UploadedBinary,
    link: (file: StoredPaperFile) => Promise<T>,
  ): Promise<T> {
    const file = await this.upload(ctx, String(holder._id), label, binary);
    try {
      return await link({
        paperId: new Types.ObjectId(),
        fileId: new Types.ObjectId(String(file._id)),
        fileName: binary.originalName,
        mime: file.mime,
        size: file.size,
        addedByUserId: new Types.ObjectId(ctx.userId),
        addedAt: new Date(),
      });
    } catch (error) {
      await fileService.softDelete(ctx, String(file._id)).catch(() => undefined);
      throw error;
    }
  }

  /** Remove a paper's LINK. The file stays in Files, as history that nothing here reads again. */
  async remove(ctx: AuthContext, id: string, paperId: string, version: number): Promise<D> {
    const holder = await this.of.getById(id);
    assertCurrentVersion(holder, version);
    const paper = this.paperOf(holder, paperId);
    this.of.assertRemovable?.(paper, holder);
    await this.of.ensureCollection();
    const unlinked = await this.of.pull(id, version, paper.paperId, ctx.userId);
    if (unlinked === null) throw new StaleDocumentError();
    await this.of.audit(unlinked, { old: paper.label, new: null });
    return unlinked;
  }

  /**
   * One paper's bytes. `readEntityOwnedBuffer` refuses a file still being scanned or found infected,
   * and asks the authorizer again. A file archived since its link is a 404, as its card says.
   */
  async read(ctx: AuthContext, id: string, paperId: string): Promise<PaperContent> {
    const paper = this.paperOf(await this.of.getById(id), paperId);
    const { doc, buffer } = await fileService.readEntityOwnedBuffer(ctx, String(paper.fileId));
    if (doc.status !== 'active') throw new NotFoundError('there is no such paper');
    return { buffer, mime: doc.mime, fileName: paper.fileName };
  }

  /**
   * Every file of a record just deleted. After the deletion, never before it: a deletion refused at the
   * last moment would leave a record whose papers no longer open. The record is gone by now, so a file
   * that cannot be withdrawn fails nothing; it is logged, and opens for nobody without its record.
   */
  async withdrawAll(ctx: AuthContext, holder: D): Promise<void> {
    for (const paper of holder.papers) {
      try {
        await fileService.softDelete(ctx, String(paper.fileId));
      } catch (error) {
        if (error instanceof NotFoundError) continue; // gone or archived already
        logger.error(
          { err: error, fileId: String(paper.fileId), record: String(holder._id) },
          'a deleted record’s file could not be withdrawn',
        );
      }
    }
  }

  private paperOf(holder: D, paperId: string): D['papers'][number] {
    const wanted = paperId.toLowerCase();
    const paper = holder.papers.find((entry) => String(entry.paperId) === wanted);
    if (paper === undefined) throw new NotFoundError('there is no such paper');
    return paper;
  }

  /** A category removed by an operator since it was cached is ensured again, once. */
  private async upload(
    ctx: AuthContext,
    entityId: string,
    label: string,
    binary: UploadedBinary,
  ): Promise<FileDoc> {
    const attempt = (categoryId: string): Promise<FileDoc> =>
      fileService.upload(
        ctx,
        {
          moduleId: 'marketing',
          entityType: this.of.entityType,
          entityId,
          categoryId,
          displayName: label,
          visibility: 'private',
          tags: [],
        },
        binary,
      );
    try {
      return await attempt(this.cachedCategoryId ?? (await this.ensureCategory()));
    } catch (error) {
      if (!(error instanceof NotFoundError)) throw error;
      return attempt(await this.ensureCategory());
    }
  }
}

/** Each paper's scan state by file id, never stored; null for a file that is gone or archived. */
export const paperScanStates = async (
  papers: readonly { fileId: Types.ObjectId }[],
): Promise<ReadonlyMap<string, ScanStatus | null>> => {
  const ids = papers.map((paper) => String(paper.fileId));
  if (ids.length === 0) return new Map();
  const states = await fileService.statesOf(ids);
  return new Map(
    ids.map((id) => {
      const state = states.get(id);
      return [id, state?.status === 'active' ? state.scanStatus : null];
    }),
  );
};
