// A document's file in Files (design §11.1, §11.4): the category it is stored in, the version a new one
// follows, and its bytes. Moved from the RFQ's files before a third document needed them (P4 plan
// §1.4 item 7). Files owns the bytes and asks the owning document's authorizer; a document owns its
// link (`file-link.ts`).
//
// THE ENTITY PAIR STAYS IN THE FEATURE. An upload names its document's `moduleId` and `entityType`
// as literals (design §11.1), which a scan reads from the feature's source, so what is shared here
// is handed an upload to try, and never builds one.
import { type CreateFileCategory, type ScanStatus } from '@ecms/contracts';
import { fileCategoryService, fileService, type FileState } from '../../../platform/files';
import { AppError, NotFoundError } from '../../../shared/errors';
import { type AuthContext } from '../../../shared/types';
import { type AdministrationFileLinkSub } from './file-link';

// ── The category a file is stored in ────────────────────────────────────────

/** Each category's id, by its key. */
const cachedCategoryIds = new Map<string, string>();

/** Ensure it and cache its id: idempotent, so a boot and a first upload may both ask. */
export const ensureCategory = async (category: CreateFileCategory): Promise<string> => {
  const id = String((await fileCategoryService.ensure(category))._id);
  cachedCategoryIds.set(category.key, id);
  return id;
};

/** The category id an upload writes into, ensured and cached on first use. */
export const resolveCategoryId = async (category: CreateFileCategory): Promise<string> =>
  cachedCategoryIds.get(category.key) ?? ensureCategory(category);

/**
 * Store under a category. One no longer found — removed by an operator since it was cached — is
 * ensured again, once.
 */
export const storeIn = async <T>(
  category: CreateFileCategory,
  upload: (categoryId: string) => Promise<T>,
): Promise<T> => {
  try {
    return await upload(await resolveCategoryId(category));
  } catch (error) {
    if (!(error instanceof NotFoundError)) throw error;
    return upload(await ensureCategory(category));
  }
};

/**
 * A write into Files, whose refusal is answered from the act judged again: a cancel that landed
 * since the first judgement makes the authorizer refuse, and its bare 403 would tell a buyer that
 * they lack the key. Files' own answer stands when the act is still allowed.
 */
export const storedOrJudgedAgain = async <T>(
  store: () => Promise<T>,
  judge: () => Promise<unknown>,
): Promise<T> => {
  try {
    return await store();
  } catch (error) {
    if (error instanceof AppError) await judge();
    throw error;
  }
};

// ── A stored file ───────────────────────────────────────────────────────────

/** A file's scan state as the record shows it: null for one archived, deleted or never there. */
export const shownScan = (state: FileState | undefined): ScanStatus | null =>
  state?.status === 'active' ? state.scanStatus : null;

/** The latest version of `fileId`'s group, or null when it is gone, archived or never there. */
export const latestActive = async (ctx: AuthContext, fileId: string): Promise<string | null> => {
  const versions = await fileService.listVersions(fileId, undefined, ctx);
  const latest = versions.find((version) => version.isLatest);
  return latest?.status === 'active' ? String(latest._id) : null;
};

/** The bytes and the name a file's read sends. */
export interface LinkedFileContent {
  buffer: Buffer;
  mime: string;
  fileName: string;
}

/**
 * A linked file's bytes, through `readEntityOwnedBuffer`: it refuses a file still being scanned (422
 * `FILE_SCAN_PENDING`) or found infected (422 `FILE_BLOCKED`), and asks the document's authorizer.
 * One archived since is a 404, as the record names it unavailable.
 */
export const linkedContent = async (
  ctx: AuthContext,
  link: Pick<AdministrationFileLinkSub, 'fileId' | 'fileName'>,
): Promise<LinkedFileContent> => {
  const { doc, buffer } = await fileService.readEntityOwnedBuffer(ctx, String(link.fileId));
  if (doc.status !== 'active') throw new NotFoundError('this file is not available');
  return { buffer, mime: doc.mime, fileName: link.fileName };
};
