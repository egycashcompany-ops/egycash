// The bytes of a recruitment file, served by HR — `GET /hr/recruitment-files/:fileId/content`.
//
// WHY THIS EXISTS. Every applicant image on the recruitment screens (the folder tiles, the ID card
// panel and its history, the hover preview, the interview photo, attachments, hiring papers, a
// batch's list.pdf) was read through the GENERIC `GET /platform/files/:id/download`, which demands
// the platform grant `file.download` for a private file. HR roles do not hold it, and an HR-only
// account cannot (`hr-only-access.ts` strips everything outside the HR module), so those users saw
// «تعذّر تحميل المعاينة» on every picture while an administrator saw them all.
//
// The read is decided here by the HR permission that already lets the caller see the thing the
// file belongs to, and the file is matched to that owner before a byte is read:
//   · `applicant` / `applicantDocuments` → `applicant.view` or `applicantDocument.view`, and the
//     applicant must be inside the caller's data scope;
//   · `hiringDocuments`                  → `hiringDocuments.view`;
//   · `evaluationBatch`                  → the batch's own view rule (phase grant + scope); and
//     the national-ID card of a person added to a security-check list BY HAND also needs
//     `securityCheck.viewIdCard` — without it, «not found». Every such card opened is audited.
//     Applicant cards are not governed by it.
// Anything else is «not found». The Files service's own checks (virus scan, the ADR-023 entity
// authorizers) still run with the caller's real permissions; only the generic `file.download` is
// supplied, the same way a module's own endpoint does through `readEntityOwnedBuffer`.
import { type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { authenticate, authContext } from '../../../platform/auth';
import { fileService } from '../../../platform/files';
import { asyncHandler, validate, validated } from '../../../platform/web';
import { logger } from '../../../infrastructure/logging/logger';
import { NotFoundError } from '../../../shared/errors';
import { hasPermission, scopeSelector, type AuthContext } from '../../../shared/types';
import { applicantService } from './applicants';
import { evaluationBatchService, MANUAL_CARD_TAG, type EvaluationBatchDoc } from './evaluation-batches';
import { batchViewScope, canViewManualIdCard } from './evaluation-batches/evaluation-batch.access';

const APPLICANT_TYPES = new Set(['applicant', 'applicantDocuments']);

/** The caller, plus the one generic grant the HR rules below stand in for. */
const withDownload = (ctx: AuthContext): AuthContext => ({
  ...ctx,
  permissions: { ...ctx.permissions, 'file.download': 'organization' },
});

/**
 * May this caller see the record `entityRef` names? Throws «not found» when not. A batch's file
 * answers with the batch, so the card rule below can look at its hand-added people.
 */
const assertOwnerVisible = async (
  ctx: AuthContext,
  ref: { moduleId: string; entityType: string; entityId: string },
): Promise<EvaluationBatchDoc | null> => {
  if (ref.moduleId !== 'hr') throw new NotFoundError();
  if (APPLICANT_TYPES.has(ref.entityType)) {
    const key = hasPermission(ctx, 'applicant.view')
      ? 'applicant.view'
      : hasPermission(ctx, 'applicantDocument.view')
        ? 'applicantDocument.view'
        : null;
    if (key === null) throw new NotFoundError();
    await applicantService.getById(ref.entityId, scopeSelector(ctx, key));
    return null;
  }
  if (ref.entityType === 'hiringDocuments') {
    if (!hasPermission(ctx, 'hiringDocuments.view')) throw new NotFoundError();
    return null;
  }
  if (ref.entityType === 'evaluationBatch') {
    return evaluationBatchService.getById(ref.entityId, await batchViewScope(ctx, ref.entityId));
  }
  throw new NotFoundError();
};

/**
 * Is this batch file the national-ID card of a person added to the list by hand? A current entry's
 * card is found by its id; one whose person was since taken off the list is still known by the tag
 * it was filed with (`MANUAL_CARD_TAG`, `entry:<id>`), so removing a person never hands their card
 * to everyone who can see the batch.
 */
const manualCardOf = (
  batch: EvaluationBatchDoc,
  fileId: string,
  tags: readonly string[],
): { entryId: string | null; entry: EvaluationBatchDoc['manualEntries'][number] | null } | null => {
  const entry = (batch.manualEntries ?? []).find(
    (e) => e.cardFileId !== null && String(e.cardFileId) === fileId,
  );
  if (entry !== undefined) return { entryId: String(entry._id), entry };
  if (!tags.includes(MANUAL_CARD_TAG)) return null;
  const tagged = tags.find((tag) => tag.startsWith('entry:'));
  return { entryId: tagged === undefined ? null : tagged.slice('entry:'.length), entry: null };
};

export const readRecruitmentFile = async (
  ctx: AuthContext,
  fileId: string,
): Promise<{ stream: Readable; mime: string; name: string }> => {
  const elevated = withDownload(ctx);
  const meta = await fileService.getById(fileId, undefined, elevated);
  const batch = await assertOwnerVisible(ctx, {
    moduleId: meta.entityRef.moduleId,
    entityType: meta.entityRef.entityType,
    entityId: String(meta.entityRef.entityId),
  });
  const manual = batch === null ? null : manualCardOf(batch, fileId, meta.tags ?? []);
  // A hand-added person's card: its own key on top of seeing the batch. Without it the file does
  // not exist for this caller, the way every other refusal here reads.
  if (manual !== null && !canViewManualIdCard(ctx)) throw new NotFoundError();
  const { doc, stream } = await fileService.openStream(elevated, fileId);
  if (batch !== null && manual !== null) {
    await evaluationBatchService.recordManualCardViewed(batch, manual.entryId, manual.entry);
  }
  return { stream, mime: doc.mime, name: `${doc.displayName}${doc.extension}` };
};

const FileIdParam = z.object({ fileId: z.string().regex(/^[a-f0-9]{24}$/i) }).strict();

export const buildRecruitmentFilesRouter = (): Router => {
  const router = Router();
  router.get(
    '/:fileId/content',
    authenticate,
    validate({ params: FileIdParam }),
    asyncHandler(async (req: Request, res: Response) => {
      const { params } = validated<never, never, { fileId: string }>(req);
      const file = await readRecruitmentFile(authContext(req), params.fileId);
      res.setHeader('Content-Type', file.mime);
      res.setHeader(
        'Content-Disposition',
        `inline; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      );
      res.setHeader('Cache-Control', 'private, no-store');
      // No Content-Length: it could only come from the file's record, and a record that is wrong
      // would cut the picture short. Once the bytes have started there is no error page to send:
      // the connection is dropped, so the reader sees a failed download and never half a file.
      await pipeline(file.stream, res).catch((error: unknown) => {
        // A reader who left before the file was ready: Node 24 refuses the closed response and does
        // not touch the file, so it is closed here, and an error it raises late is heard here.
        file.stream.on('error', () => undefined).destroy();
        const { code } = error as NodeJS.ErrnoException;
        const left = code === 'ERR_STREAM_PREMATURE_CLOSE' || code === 'ERR_STREAM_UNABLE_TO_PIPE';
        if (!left) logger.error({ err: error, fileId: params.fileId }, 'recruitment file read failed midway');
      });
    }),
  );
  return router;
};
