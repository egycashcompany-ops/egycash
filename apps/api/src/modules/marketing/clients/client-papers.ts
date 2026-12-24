// A client's papers (design §5.1): the commercial registry, the tax card, whatever the company files
// to know who it contracts with. Files owns the bytes; the client owns the links, at most 20, each of
// a kind from the module's list. Whoever sees the client opens them, so a paper that shows prices
// does not belong here — the form says so.
import {
  MARKETING_CLIENT_MAX_PAPERS,
  MARKETING_CLIENT_PAPERS_FILE_CATEGORY,
  MARKETING_CLIENT_PAPER_MAX_MB,
  MARKETING_CLIENT_PAPER_MIMES,
  type AddMarketingClientPaper,
  type ScanStatus,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import {
  fileCategoryService,
  fileService,
  type FileDoc,
  type FileEntityAuthorizer,
  type UploadedBinary,
} from '../../../platform/files';
import { assertCurrentVersion } from '../../../shared/base/master-data';
import { NotFoundError, StaleDocumentError } from '../../../shared/errors';
import { scopeOf, type AuthContext } from '../../../shared/types';
import { marketingPaperKinds } from '../lists';
import { limitRefusal } from '../shared/refusals';
import { auditClientListChange } from './client-audit';
import { type MarketingClientDoc, type MarketingClientPaperSub } from './client.model';
import { marketingClientRepository as repository } from './client.repository';

// ── The category ────────────────────────────────────────────────────────────

let cachedCategoryId: string | null = null;

/** Boot-time and idempotent, so the category exists before the first upload asks for it. */
export const ensureClientPapersCategory = async (): Promise<string> => {
  const category = await fileCategoryService.ensure({
    key: MARKETING_CLIENT_PAPERS_FILE_CATEGORY,
    name: { ar: 'مستندات العملاء', en: 'Client papers' },
    allowedMimeTypes: [...MARKETING_CLIENT_PAPER_MIMES],
    maxSizeMb: MARKETING_CLIENT_PAPER_MAX_MB,
    retentionDays: null, // kept for ever
  });
  cachedCategoryId = String(category._id);
  return cachedCategoryId;
};

// ── The authorizer (ADR-023) ────────────────────────────────────────────────

/**
 * The platform's own file paths ask the client's keys, and each counts for the whole company only, as
 * on the module's routes. A client that does not exist denies: the caller learns nothing.
 */
export const clientFileAuthorizer: FileEntityAuthorizer = {
  entityType: 'client',
  async authorize({ ctx, entityId, intent }): Promise<boolean> {
    const key = intent === 'write' ? 'marketingClient.edit' : 'marketingClient.view';
    if (scopeOf(ctx, key) !== 'organization') return false;
    return (await repository.findById(entityId)) !== null;
  },
};

// ── The papers ──────────────────────────────────────────────────────────────

const paperOf = (client: MarketingClientDoc, paperId: string): MarketingClientPaperSub => {
  const wanted = paperId.toLowerCase();
  const paper = client.papers.find((entry) => String(entry.paperId) === wanted);
  if (paper === undefined) throw new NotFoundError('this client has no such paper');
  return paper;
};

export interface ClientPaperContent {
  buffer: Buffer;
  mime: string;
  fileName: string;
}

class MarketingClientPapers {
  /**
   * The bytes go to Files under the client, then one write links them, holding the version the
   * person saw and the list's bound. A link that misses or throws withdraws the upload, so no file
   * is left behind that nothing names.
   */
  async add(
    ctx: AuthContext,
    id: string,
    input: AddMarketingClientPaper,
    binary: UploadedBinary,
  ): Promise<MarketingClientDoc> {
    const client = await repository.getById(id);
    assertCurrentVersion(client, input.version);
    if (client.papers.length >= MARKETING_CLIENT_MAX_PAPERS) {
      throw limitRefusal('papers', MARKETING_CLIENT_MAX_PAPERS);
    }
    await marketingPaperKinds.assertChoosable([input.kindId], 'kindId');
    const clientId = String(client._id);

    await repository.ensureCollection();
    const file = await this.upload(ctx, clientId, input.label, binary);
    const withdraw = () => fileService.softDelete(ctx, String(file._id)).catch(() => undefined);
    let linked: MarketingClientDoc | null;
    try {
      linked = await repository.pushPaper(
        clientId,
        input.version,
        {
          paperId: new Types.ObjectId(),
          kindId: new Types.ObjectId(input.kindId),
          fileId: new Types.ObjectId(String(file._id)),
          label: input.label,
          fileName: binary.originalName,
          mime: file.mime,
          size: file.size,
          addedByUserId: new Types.ObjectId(ctx.userId),
          addedAt: new Date(),
        },
        ctx.userId,
      );
    } catch (error) {
      await withdraw();
      throw error;
    }
    if (linked === null) {
      // The bound was judged on this version above, so a miss is a version that moved.
      await withdraw();
      throw new StaleDocumentError();
    }
    await auditClientListChange(clientId, 'paper', { old: null, new: input.label });
    return linked;
  }

  /** Remove a paper's LINK. The file stays in Files, as history that nothing here reads again. */
  async remove(
    ctx: AuthContext,
    id: string,
    paperId: string,
    version: number,
  ): Promise<MarketingClientDoc> {
    const client = await repository.getById(id);
    assertCurrentVersion(client, version);
    const paper = paperOf(client, paperId);
    await repository.ensureCollection();
    const unlinked = await repository.pullPaper(id, version, paper.paperId, ctx.userId);
    if (unlinked === null) throw new StaleDocumentError();
    await auditClientListChange(String(client._id), 'paper', { old: paper.label, new: null });
    return unlinked;
  }

  /**
   * One paper's bytes. `readEntityOwnedBuffer` refuses a file still being scanned or found infected,
   * and asks the authorizer again. A file archived since its link is a 404, as its card says.
   */
  async read(ctx: AuthContext, id: string, paperId: string): Promise<ClientPaperContent> {
    const paper = paperOf(await repository.getById(id), paperId);
    const { doc, buffer } = await fileService.readEntityOwnedBuffer(ctx, String(paper.fileId));
    if (doc.status !== 'active') throw new NotFoundError('this client has no such paper');
    return { buffer, mime: doc.mime, fileName: paper.fileName };
  }

  /** Each paper's scan state by file id, never stored; null for a file that is gone or archived. */
  async scanStates(client: MarketingClientDoc): Promise<ReadonlyMap<string, ScanStatus | null>> {
    const ids = client.papers.map((paper) => String(paper.fileId));
    if (ids.length === 0) return new Map();
    const states = await fileService.statesOf(ids);
    return new Map(
      ids.map((id) => {
        const state = states.get(id);
        return [id, state?.status === 'active' ? state.scanStatus : null];
      }),
    );
  }

  /** A category removed by an operator since it was cached is ensured again, once. */
  private async upload(
    ctx: AuthContext,
    clientId: string,
    label: string,
    binary: UploadedBinary,
  ): Promise<FileDoc> {
    const attempt = (categoryId: string): Promise<FileDoc> =>
      fileService.upload(
        ctx,
        {
          moduleId: 'marketing',
          entityType: 'client',
          entityId: clientId,
          categoryId,
          displayName: label,
          visibility: 'private',
          tags: [],
        },
        binary,
      );
    try {
      return await attempt(cachedCategoryId ?? (await ensureClientPapersCategory()));
    } catch (error) {
      if (!(error instanceof NotFoundError)) throw error;
      return attempt(await ensureClientPapersCategory());
    }
  }
}

export const marketingClientPapers = new MarketingClientPapers();
