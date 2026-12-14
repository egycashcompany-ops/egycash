// The Files-service category batch artifacts live under (RW8b): the generated PDF list, the ZIP
// export package, and the returned result documents. Seeded idempotently at boot and resolved
// (id cached) at upload time. Modules reach the Files service through its platform barrel
// (ADR-003).
import { EVALUATION_BATCH_FILE_CATEGORY, type CreateFileCategory } from '@ecms/contracts';
import { fileCategoryService } from '../../../../platform/files';
import { StaleDocumentError } from '../../../../shared/errors';

const BATCH_CATEGORY: CreateFileCategory = {
  key: EVALUATION_BATCH_FILE_CATEGORY,
  name: { ar: 'دفعات التقييم', en: 'Evaluation batches' },
  allowedMimeTypes: [
    'application/pdf',
    'application/zip',
    'image/jpeg',
    'image/png',
    'image/webp',
  ],
  // The list carries a full-size photo per person and the ZIP every attachment of all of them, so
  // the cap is the most a category may have: one PDF and one ZIP, however many people.
  maxSizeMb: 500,
  // Batches are never purged (RW8) — the artifacts outlive every retention window.
  retentionDays: null,
};

/** What the category was first seeded with. SEC-2026-000012 (58 people) did not fit. */
const FIRST_MAX_SIZE_MB = 100;

/**
 * The most ONE generated file may hold. Only the ZIP is ever divided, and only past this.
 *
 * The same number is the virus scanner's `StreamMaxLength` (infra/clamav/Dockerfile): a file over
 * THAT waits at `pending` for ever, stored but never downloadable. Raise the two together.
 */
export const PACKAGE_FILE_MAX_BYTES = BATCH_CATEGORY.maxSizeMb * 1024 * 1024;

let cachedCategoryId: string | null = null;

/**
 * `ensure` never touches a category that exists, so a database seeded with the first limit keeps it
 * for ever. Lifted here, and only from that exact value: a limit somebody chose is left alone.
 */
const ensureCategoryId = async (): Promise<string> => {
  const cat = await fileCategoryService.ensure(BATCH_CATEGORY);
  if (cat.maxSizeMb === FIRST_MAX_SIZE_MB) {
    await fileCategoryService
      .update(String(cat._id), { maxSizeMb: BATCH_CATEGORY.maxSizeMb, version: cat.__v }, null)
      // The api and the worker can boot together, and then one of them finds it already done.
      .catch((error: unknown) => {
        if (!(error instanceof StaleDocumentError)) throw error;
      });
  }
  return String(cat._id);
};

/** Boot-time idempotent seed of the evaluation-batch category. */
export const ensureEvaluationBatchCategory = async (): Promise<void> => {
  cachedCategoryId = await ensureCategoryId();
};

/** The category id for uploads (ensures + caches on first use). */
export const resolveEvaluationBatchCategoryId = async (): Promise<string> => {
  cachedCategoryId ??= await ensureCategoryId();
  return cachedCategoryId;
};
