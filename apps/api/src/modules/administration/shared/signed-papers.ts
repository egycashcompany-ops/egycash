// The module's papers once signed (design §11.2, §11.4; P3 plan §4.2) — «المستندات الموقعة»: one
// category for them all, and one slot on each document. Moved from the RFQ's files, where the award
// sheet was the first (P3.6), before the purchase order's supplier copy (P4 plan §8.2).
//
// The first copy is a file of its own; a later one is a new version of it, from the latest of its
// group. A file archived or deleted since takes no version, and the slot then takes a file of its own
// again. Whatever the document can refuse is refused before a byte is stored; a link that misses
// leaves the document as it was. What each document keeps is how it is judged, its one conditional
// write, its literal entity pair and its audit row.
import {
  ADMINISTRATION_SIGNED_PAPERS_FILE_CATEGORY,
  ADMINISTRATION_SIGNED_PAPER_MAX_MB,
  ADMINISTRATION_SIGNED_PAPER_MIMES,
  type CreateFileCategory,
  type ScanStatus,
} from '@ecms/contracts';
import { type Types } from 'mongoose';
import { fileService, type FileDoc, type UploadedBinary } from '../../../platform/files';
import { NotFoundError, StaleDocumentError } from '../../../shared/errors';
import { type AuthContext, type ScopeSelector } from '../../../shared/types';
import { linkOf, type AdministrationFileLinkSub } from './file-link';
import {
  ensureCategory,
  latestActive,
  linkedContent,
  shownScan,
  storeIn,
  storedOrJudgedAgain,
  type LinkedFileContent,
} from './file-store';

const SIGNED_PAPERS_CATEGORY: CreateFileCategory = {
  key: ADMINISTRATION_SIGNED_PAPERS_FILE_CATEGORY,
  name: { ar: 'المستندات الموقعة', en: 'Signed papers' },
  allowedMimeTypes: [...ADMINISTRATION_SIGNED_PAPER_MIMES],
  maxSizeMb: ADMINISTRATION_SIGNED_PAPER_MAX_MB,
  // OD-77 A: kept for ever, as every paper of the module is.
  retentionDays: null,
};

/** Boot-time and idempotent, so the category exists before the first upload asks for it. */
export const ensureSignedPapersCategory = async (): Promise<string> =>
  ensureCategory(SIGNED_PAPERS_CATEGORY);

/** A document whose copy is filed or withdrawn, and the scope that found it: its write's filter. */
export interface SignedPaperTarget<D> {
  doc: D;
  scope: ScopeSelector;
}

/** The two acts a slot takes, which a document may allow from different statuses. */
export type SignedPaperAct = 'file' | 'withdraw';

/** What one document gives its signed copy. */
export interface SignedPaperHost<D> {
  /** The key that reads the document: what Files asks before it lists a file's versions. */
  readKey: string;
  /** The words of the 404 where there is no copy. */
  none: string;
  linked: (doc: D) => AdministrationFileLinkSub | null;
  /** The document `act` lands on, in the plan's order: 404, 403, 422, 409. */
  judge: (
    ctx: AuthContext,
    id: string,
    input: { version: number },
    act: SignedPaperAct,
  ) => Promise<SignedPaperTarget<D>>;
  /** The collection's indexes, awaited before the write. */
  ready: () => Promise<void>;
  /** The upload, as the document's literal entity pair (design §11.1). */
  upload: (
    ctx: AuthContext,
    doc: D,
    categoryId: string,
    binary: UploadedBinary,
  ) => Promise<FileDoc>;
  /**
   * The one conditional write of the link, at the version it was judged at; null when it missed. A
   * null `link` is a withdrawal's.
   */
  write: (
    target: SignedPaperTarget<D>,
    link: AdministrationFileLinkSub | null,
    by: string,
  ) => Promise<D | null>;
  audit: (before: D, after: D) => Promise<void>;
}

/**
 * The context a copy's versions are listed with, once the act's own key has let the caller through.
 * Files asks the document's read key for that list, which whoever files the copy need not hold (P3
 * plan §4.2, step 10), so the one read is made with it added, whatever branch the top bar names, as
 * the policy adds `setting.edit` to its write of the signatories. It answers an id that goes to
 * nobody, and the new version asks for the write in the caller's own name.
 */
const asReader = (ctx: AuthContext, readKey: string): AuthContext => ({
  ...ctx,
  activeBranchId: null,
  permissions: { ...ctx.permissions, [readKey]: 'organization' },
});

/** The signed copy of one kind of document. */
export class SignedPapers<D extends { _id: Types.ObjectId; __v: number }> {
  constructor(private readonly host: SignedPaperHost<D>) {}

  /** File it: the first as a file of its own, a later one as a new version of the one filed. */
  async file(
    ctx: AuthContext,
    id: string,
    input: { version: number },
    binary: UploadedBinary,
  ): Promise<D> {
    const judge = () => this.host.judge(ctx, id, input, 'file');
    const target = await judge();
    const linked = this.host.linked(target.doc);
    const latestFileId = linked === null ? null : await this.takesVersion(ctx, linked);
    await this.host.ready();
    const stored = await storedOrJudgedAgain(
      () =>
        latestFileId === null
          ? storeIn(SIGNED_PAPERS_CATEGORY, (categoryId) =>
              this.host.upload(ctx, target.doc, categoryId, binary),
            )
          : fileService.replace(ctx, latestFileId, binary),
      judge,
    );
    const fileId = String(stored._id);
    let after: D;
    try {
      after = await this.link(ctx, target, linkOf(fileId, stored));
    } catch (error) {
      // The link's error is the answer, not the withdrawal's. A new version stays as history.
      if (latestFileId === null) await fileService.softDelete(ctx, fileId).catch(() => undefined);
      throw error;
    }
    await this.host.audit(target.doc, after);
    return after;
  }

  /** Withdraw it: unlinked first, so the document never names a file that is gone, then deleted. */
  async withdraw(ctx: AuthContext, id: string, input: { version: number }): Promise<D> {
    const target = await this.host.judge(ctx, id, input, 'withdraw');
    const linked = this.host.linked(target.doc);
    if (linked === null) throw new NotFoundError(this.host.none);
    await this.host.ready();
    const after = await this.link(ctx, target, null);
    // The withdrawal has landed: a file that stays behind is one no record names.
    await fileService.softDelete(ctx, String(linked.fileId)).catch(() => undefined);
    await this.host.audit(target.doc, after);
    return after;
  }

  /** Its bytes, to a caller already let through to the document. */
  async content(ctx: AuthContext, doc: D): Promise<LinkedFileContent> {
    const linked = this.host.linked(doc);
    if (linked === null) throw new NotFoundError(this.host.none);
    return linkedContent(ctx, linked);
  }

  /** Its scan state as the record shows it; null also where there is none. */
  async scan(doc: D): Promise<ScanStatus | null> {
    const linked = this.host.linked(doc);
    if (linked === null) return null;
    const fileId = String(linked.fileId);
    return shownScan((await fileService.statesOf([fileId])).get(fileId));
  }

  /** The version a new copy follows, or null when the one filed can take none. */
  private async takesVersion(
    ctx: AuthContext,
    { fileId }: AdministrationFileLinkSub,
  ): Promise<string | null> {
    const state = (await fileService.statesOf([String(fileId)])).get(String(fileId));
    if (state === undefined) return null;
    if (!state.isLatest) {
      return latestActive(asReader(ctx, this.host.readKey), String(fileId));
    }
    return state.status === 'active' ? String(fileId) : null;
  }

  /** The one write of the link; a miss is answered from the document judged again. */
  private async link(
    ctx: AuthContext,
    target: SignedPaperTarget<D>,
    link: AdministrationFileLinkSub | null,
  ): Promise<D> {
    const after = await this.host.write(target, link, ctx.userId);
    if (after === null) {
      const act = link === null ? 'withdraw' : 'file';
      await this.host.judge(ctx, String(target.doc._id), { version: target.doc.__v }, act);
      throw new StaleDocumentError();
    }
    return after;
  }
}
