// Thin HTTP mapping only (ADR-003). Uses the platform web kit (module → platform →
// infrastructure) rather than importing infrastructure directly.
//
// I6 — a batch action that names ONE candidate (decide/void an item) answers with the full
// workflow envelope, because there is a candidate whose state to report. Batch-LEVEL actions
// (create, issue, close, cancel, add items, upload results) span many candidates and therefore
// have no single workflow state; they keep the plain response until the batch-history question is
// decided, and are listed as the one open item in the I6 report rather than given an invented one.
//
// Authorization is phase-aware (RW7), so it cannot sit in a static `authorize()` on the route: the
// permission resource is a property of the batch's phase. Every handler resolves it first.
import { type Request, type Response } from 'express';
import {
  type AddBatchItems,
  type AddBatchManualEntry,
  type RemoveBatchManualEntry,
  type BulkBatchItems,
  type BulkEvaluationBatches,
  type CancelEvaluationBatch,
  type CloseEvaluationBatch,
  type CreateEvaluationBatch,
  type DecideBatchItem,
  type IssueEvaluationBatch,
  type ReopenEvaluationBatch,
  type ListBatchCandidatesQuery,
  type ListEvaluationBatchesQuery,
  type RemoveBatchItem,
  type SetBatchItemAddress,
  type SetBatchItemMotherName,
  type UpdateEvaluationBatch,
  type UploadBatchResult,
  type VoidBatchItem,
} from '@ecms/contracts';
import { created, ok, okPage, validated } from '../../../../platform/web';
import { authContext } from '../../../../platform/auth';
import { hasPermission } from '../../../../shared/types';
import { ForbiddenError, ValidationError } from '../../../../shared/errors';
import { type UploadedBinary } from '../../../../platform/files';
import {
  anyPhaseViewScope,
  assertPhaseManage,
  assertPhaseView,
  assertCanAddToList,
  assertCanReopenIssued,
  batchManageScope,
  batchViewScope,
  canSeeManualEntryActivity,
  canViewAnyPhase,
  phaseManageScope,
  phaseViewScope,
  visibleBatchPhaseIds,
} from './evaluation-batch.access';
import { withBulkWorkflowEnvelope, withWorkflowEnvelope } from '../workflow';
import { cutNationalIdCard } from '../applicants';
import { evaluationBatchService } from './evaluation-batch.service';
import {
  toBatchCandidateDto,
  toEvaluationBatchDto,
  toEvaluationBatchSummaryDto,
} from './evaluation-batch.mapper';

type IdParam = { id: string };
type ItemParam = { id: string; applicantId: string };

const binaryOf = (req: Request): UploadedBinary => {
  const file = req.file;
  if (file === undefined) {
    throw new ValidationError([
      { field: 'body.file', code: 'REQUIRED', message: 'multipart field "file" is required' },
    ]);
  }
  return {
    originalName: file.originalname,
    mime: file.mimetype,
    size: file.size,
    buffer: file.buffer,
  };
};

// ── Reads ───────────────────────────────────────────────────────────────────

export const listEvaluationBatches = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { query } = validated<never, ListEvaluationBatchesQuery>(req);
  // A phase filter narrows to that phase's own grant. An unfiltered list spans every phase the
  // caller can see, so it runs at the widest scope they hold AND is restricted to those phases —
  // the collection is one aggregate, so branch scoping alone would hand over other phases' batches.
  if (query.phaseId !== undefined) {
    const scope = phaseViewScope(ctx, await assertPhaseView(ctx, query.phaseId));
    okPage(res, await evaluationBatchService.list(query, scope), toEvaluationBatchSummaryDto);
    return;
  }
  if (!canViewAnyPhase(ctx)) throw new ForbiddenError();
  const visible = await visibleBatchPhaseIds(ctx);
  okPage(
    res,
    await evaluationBatchService.list(query, anyPhaseViewScope(ctx), visible),
    toEvaluationBatchSummaryDto,
  );
};

export const getEvaluationBatch = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { params } = validated<never, never, IdParam>(req);
  const scope = await batchViewScope(ctx, params.id);
  ok(res, toEvaluationBatchDto(await evaluationBatchService.getById(params.id, scope)));
};

export const listBatchCandidates = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { query } = validated<never, ListBatchCandidatesQuery>(req);
  const scope = phaseManageScope(ctx, await assertPhaseManage(ctx, query.phaseId));
  const rows = await evaluationBatchService.listCandidates(query, scope);
  ok(
    res,
    rows.map(({ evaluation, applicant }) => toBatchCandidateDto(applicant, evaluation.createdAt)),
  );
};

// ── Draft ───────────────────────────────────────────────────────────────────

export const createEvaluationBatch = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body } = validated<CreateEvaluationBatch>(req);
  const scope = phaseManageScope(ctx, await assertPhaseManage(ctx, body.phaseId));
  const doc = await evaluationBatchService.create(ctx, body, scope);
  created(res, toEvaluationBatchDto(doc), `/api/v1/hr/evaluation-batches/${String(doc._id)}`);
};

export const updateEvaluationBatch = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body, params } = validated<UpdateEvaluationBatch, never, IdParam>(req);
  const scope = await batchManageScope(ctx, params.id);
  ok(res, toEvaluationBatchDto(await evaluationBatchService.update(ctx, params.id, body, scope)));
};

export const addEvaluationBatchItems = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body, params } = validated<AddBatchItems, never, IdParam>(req);
  const scope = await batchManageScope(ctx, params.id);
  ok(res, toEvaluationBatchDto(await evaluationBatchService.addItems(ctx, params.id, body, scope)));
};

export const removeEvaluationBatchItem = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body, params } = validated<RemoveBatchItem, never, ItemParam>(req);
  const scope = await batchManageScope(ctx, params.id);
  const doc = await evaluationBatchService.removeItem(
    ctx,
    params.id,
    params.applicantId,
    body.version,
    scope,
  );
  ok(res, toEvaluationBatchDto(doc));
};

/**
 * Form data on one member's item, not a workflow act: the candidate's stage does not move, so
 * this answers with the batch alone, like removing a member does.
 */
export const setEvaluationBatchItemMotherName = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const ctx = authContext(req);
  const { body, params } = validated<SetBatchItemMotherName, never, ItemParam>(req);
  const scope = await batchManageScope(ctx, params.id);
  const doc = await evaluationBatchService.setItemMotherName(
    ctx,
    params.id,
    params.applicantId,
    body,
    scope,
  );
  ok(res, toEvaluationBatchDto(doc));
};

/**
 * «بيانات ناقصة» — a member's address, saved on the applicant file. Needs the batch grant AND
 * `applicant.edit`, since it writes the applicant's own record.
 */
export const setEvaluationBatchItemAddress = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body, params } = validated<SetBatchItemAddress, never, ItemParam>(req);
  const scope = await batchManageScope(ctx, params.id);
  if (!hasPermission(ctx, 'applicant.edit')) throw new ForbiddenError();
  const doc = await evaluationBatchService.setItemAddress(
    ctx,
    params.id,
    params.applicantId,
    body,
    scope,
  );
  ok(res, toEvaluationBatchDto(doc));
};

// ── Issue + package ─────────────────────────────────────────────────────────

export const issueEvaluationBatch = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body, params } = validated<IssueEvaluationBatch, never, IdParam>(req);
  const scope = await batchManageScope(ctx, params.id);
  ok(res, toEvaluationBatchDto(await evaluationBatchService.issue(ctx, params.id, body, scope)));
};

/**
 * «معاينة الكشف» — `?part=list|cards`. The PDF rendered now from the current data and sent inline,
 * never stored. View-only on the page (drawn onto canvases, no download button); `no-store` so no
 * copy is kept in the browser cache either. 204 when the part has nothing to print.
 */
export const previewEvaluationBatch = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { params } = validated<never, never, IdParam>(req);
  const part = req.query['part'] === 'cards' ? 'cards' : 'list';
  // Issuing's own rule: the people who may send this list out are the ones who may preview it.
  const scope = await batchManageScope(ctx, params.id);
  const pdf = await evaluationBatchService.preview(ctx, params.id, part, scope);
  res.setHeader('Cache-Control', 'no-store');
  if (pdf === null) {
    res.status(204).end();
    return;
  }
  res
    .status(200)
    .setHeader('Content-Type', 'application/pdf')
    .setHeader('Content-Disposition', 'inline')
    .send(pdf);
};

export const retryEvaluationBatchPackage = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { params } = validated<never, never, IdParam>(req);
  const scope = await batchManageScope(ctx, params.id);
  ok(res, toEvaluationBatchDto(await evaluationBatchService.retryPackage(ctx, params.id, scope)));
};

// ── Manual entries (security check) ─────────────────────────────────────────

type EntryParam = { id: string; entryId: string };

export const addEvaluationBatchManualEntry = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body, params } = validated<AddBatchManualEntry, never, IdParam>(req);
  // The batch's own manage rule first (which batches, at what scope), then the list's own key.
  const scope = await batchManageScope(ctx, params.id);
  assertCanAddToList(ctx);
  const card = req.file === undefined ? null : binaryOf(req);
  created(
    res,
    toEvaluationBatchDto(
      await evaluationBatchService.addManualEntry(ctx, params.id, body, card, scope),
    ),
  );
};

export const removeEvaluationBatchManualEntry = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const ctx = authContext(req);
  const { body, params } = validated<RemoveBatchManualEntry, never, EntryParam>(req);
  const scope = await batchManageScope(ctx, params.id);
  assertCanAddToList(ctx);
  ok(
    res,
    toEvaluationBatchDto(
      await evaluationBatchService.removeManualEntry(
        ctx,
        params.id,
        params.entryId,
        body.version,
        scope,
      ),
    ),
  );
};

/** «السجل» under the hand-added list: who added, removed or opened the card of whom, newest first. */
/** «بيانات ناقصة»: the members with no National-ID card front on file. Read as the batch itself is. */
export const listEvaluationBatchMissingCards = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const ctx = authContext(req);
  const { params } = validated<never, never, IdParam>(req);
  const scope = await batchViewScope(ctx, params.id);
  ok(res, { applicantIds: await evaluationBatchService.membersWithoutCard(params.id, scope) });
};

export const listEvaluationBatchManualEntryActivity = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const ctx = authContext(req);
  const { params } = validated<never, never, IdParam>(req);
  const scope = await batchViewScope(ctx, params.id);
  if (!canSeeManualEntryActivity(ctx)) throw new ForbiddenError();
  // The batch is read at the caller's own scope first: a batch outside it is «not found».
  await evaluationBatchService.getById(params.id, scope);
  ok(res, await evaluationBatchService.manualEntryActivity(params.id));
};

// ── Results + decisions ─────────────────────────────────────────────────────

export const uploadEvaluationBatchResult = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body, params } = validated<UploadBatchResult, never, IdParam>(req);
  const scope = await batchManageScope(ctx, params.id);
  const doc = await evaluationBatchService.uploadResult(ctx, params.id, body, binaryOf(req), scope);
  created(res, toEvaluationBatchDto(doc));
};

export const decideEvaluationBatchItem = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body, params } = validated<DecideBatchItem, never, ItemParam>(req);
  const scope = await batchManageScope(ctx, params.id);
  ok(
    res,
    await withWorkflowEnvelope(
      ctx,
      () => evaluationBatchService.decideItem(ctx, params.id, params.applicantId, body, scope),
      toEvaluationBatchDto,
      () => params.applicantId,
    ),
  );
};

export const voidEvaluationBatchItem = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body, params } = validated<VoidBatchItem, never, ItemParam>(req);
  const scope = await batchManageScope(ctx, params.id);
  ok(
    res,
    await withWorkflowEnvelope(
      ctx,
      () => evaluationBatchService.voidItem(ctx, params.id, params.applicantId, body, scope),
      toEvaluationBatchDto,
      () => params.applicantId,
    ),
  );
};

export const bulkEvaluationBatchItems = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body, params } = validated<BulkBatchItems, never, IdParam>(req);
  const scope = await batchManageScope(ctx, params.id);
  ok(
    res,
    await withBulkWorkflowEnvelope(ctx, () =>
      evaluationBatchService.bulkItems(ctx, params.id, body, scope),
    ),
  );
};

// ── Terminal ────────────────────────────────────────────────────────────────

export const closeEvaluationBatch = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body, params } = validated<CloseEvaluationBatch, never, IdParam>(req);
  const scope = await batchManageScope(ctx, params.id);
  ok(res, toEvaluationBatchDto(await evaluationBatchService.close(ctx, params.id, body, scope)));
};

/** «إرجاع إلى مسودة» — Super Admin only (`evaluation.reopenIssued`), on top of managing the batch. */
export const reopenEvaluationBatch = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body, params } = validated<ReopenEvaluationBatch, never, IdParam>(req);
  const scope = await batchManageScope(ctx, params.id);
  assertCanReopenIssued(ctx);
  ok(res, toEvaluationBatchDto(await evaluationBatchService.reopen(ctx, params.id, body, scope)));
};

export const cancelEvaluationBatch = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body, params } = validated<CancelEvaluationBatch, never, IdParam>(req);
  const scope = await batchManageScope(ctx, params.id);
  ok(res, toEvaluationBatchDto(await evaluationBatchService.cancel(ctx, params.id, body, scope)));
};

export const bulkEvaluationBatches = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body } = validated<BulkEvaluationBatches>(req);
  // A selection may span phases, so the permission is resolved per batch inside the runner; an id
  // the caller may not manage is reported as that one failed item.
  ok(res, await withBulkWorkflowEnvelope(ctx, () => evaluationBatchService.bulk(ctx, body)));
};

/**
 * «تصحيح الصورة» in «إضافة شخص للكشف»: the card photo picked in the dialog, through the same reader
 * the automatic fix uses — found by its print, cut out whole and stood upright. NOTHING is saved:
 * the corrected photo goes back to the dialog, which shows it and sends it with the entry, so the
 * PDF prints what the person saw. Same keys as adding the person.
 */
export const cutEvaluationBatchManualCard = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { params } = validated<never, never, IdParam>(req);
  await batchManageScope(ctx, params.id);
  assertCanAddToList(ctx);
  if (req.file === undefined || !req.file.mimetype.startsWith('image/')) {
    throw new ValidationError([{ field: 'file', code: 'INVALID', message: 'the card must be a photo' }]);
  }
  const cut = await cutNationalIdCard(req.file.buffer, 'front');
  res.setHeader('Cache-Control', 'no-store');
  ok(
    res,
    cut.status === 'found'
      ? {
          status: 'found' as const,
          imageBase64: cut.image.toString('base64'),
          side: cut.side,
          notWhole: cut.notWhole,
        }
      : { status: cut.status },
  );
};
