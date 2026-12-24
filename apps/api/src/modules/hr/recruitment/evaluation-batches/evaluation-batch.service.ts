// Evaluation-batch lifecycle (RW8). Security Check and Driving Test are worked on a GROUP of
// applicants: HR drafts a batch, the system generates the official list plus an export package,
// the package goes out, and the returned results are uploaded and decided item by item.
//
//   draft ──add/remove──▶ draft ──issue──▶ issued ──(results, decisions)──▶ closed
//     └──cancel(reason)──▶ cancelled            issued ──cancel(reason)──▶ cancelled
//
// Three rules keep a batch from becoming a second source of truth (I1):
//   • every item points at the applicant's ordinary evaluation record, opened through the existing
//     idempotent `evaluationService.open`;
//   • deciding an item decides that evaluation through `evaluationService.decide`, so the audit
//     record, the workflow event and the timeline entry are the ones a single decision produces;
//   • membership freezes at issue — afterwards an item is only ever VOIDED with a reason.
//
// Cross-feature access goes through the stage barrels (ADR-003).
import { Types, type ClientSession } from 'mongoose';
import {
  type DrivingTestGrade,
  HrEvaluationBatchEvents,
  type AddBatchItems,
  type AddBatchManualEntry,
  type AuditAction,
  type BatchManualEntryAct,
  type BatchManualEntryActivityDto,
  type BulkActionResultDto,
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
  MAX_PAGE_SIZE,
  maskNationalId,
  nationalIdCardTag,
  type Paginated,
  type SetBatchItemAddress,
  type SetBatchItemMotherName,
  type UpdateEvaluationBatch,
  type UploadBatchResult,
  type VoidBatchItem,
} from '@ecms/contracts';
import {
  BusinessRuleError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../../../../shared/errors';
import { type AuthContext, type ScopeSelector } from '../../../../shared/types';
import { auditService } from '../../../../platform/audit';
import { emit } from '../../../../platform/kernel/event-bus';
import { unitOfWork } from '../../../../platform/kernel/unit-of-work';
import { fileService, type UploadedBinary } from '../../../../platform/files';
import { applicantService, type ApplicantDoc } from '../applicants';
import { evaluationService, evaluationPhaseService, type EvaluationDoc } from '../evaluations';
import { interviewService } from '../interviews';
import { recruitmentTimelineService } from '../timeline';
import { runBulk } from '../workflow';
import { batchManageScope } from './evaluation-batch.access';
import { nextBatchNumber } from './batch-sequence';
import { resolveEvaluationBatchCategoryId } from './evaluation-batch.files';
import { resolveNationalIdCardCategoryId } from '../applicants/national-id-card.files';
import {
  emptyPackage,
  type BatchCounts,
  type BatchItem,
  type BatchManualEntry,
  type EvaluationBatchDoc,
} from './evaluation-batch.model';
import { formatAddress } from './batch-form-fields';
import { pdfDriverEnabled } from '../../../../platform/pdf';
import { renderEvaluationBatchPreview, type BatchPreviewPart } from './evaluation-batch-package';
import { renderPreviewInWorker } from './evaluation-batch-preview-remote';
import {
  evaluationBatchRepository,
  type EvaluationBatchListFilter,
} from './evaluation-batch.repository';

const entityRef = (id: string) => ({ moduleId: 'hr', entityType: 'evaluationBatch', entityId: id });

/**
 * The tag a hand-added person's card is filed with, beside `entry:<entryId>`. The card stays filed
 * under the batch after the person is taken off the list, so «is it a current entry's card» alone
 * would hand a removed person's card to anyone who can see the batch; the tag keeps it behind
 * `securityCheck.viewIdCard` for good (`recruitment-files.ts`).
 */
export const MANUAL_CARD_TAG = 'manualEntryCard';
export const manualCardEntryTag = (entryId: string): string => `entry:${entryId}`;

/** The audit verb of each act on the hand-added list, and back. */
const MANUAL_ENTRY_ACTIONS: Record<BatchManualEntryAct, AuditAction> = {
  added: 'batchManualEntryAdded',
  removed: 'batchManualEntryRemoved',
  cardViewed: 'batchManualEntryCardViewed',
};

/** How many acts the batch page's «السجل» shows — the latest, newest first. */
export const MANUAL_ENTRY_ACTIVITY_LIMIT = 50;

/**
 * One act on the hand-added list, as the trail keeps it: the batch code, the entry, the name and
 * the national ID MASKED here, at write time — the whole number never reaches the audit store. Who
 * and when are the row's own actor and instant.
 */
const manualEntryChanges = (
  code: string,
  entryId: string,
  entry: Pick<BatchManualEntry, 'name' | 'nationalId'> | null,
): { field: string; old: null; new: string | null }[] => [
  { field: 'batchCode', old: null, new: code },
  { field: 'entryId', old: null, new: entryId },
  { field: 'name', old: null, new: entry?.name ?? null },
  {
    field: 'nationalIdMasked',
    old: null,
    new: entry === null ? null : maskNationalId(entry.nationalId),
  },
];

/** The one phase whose printed form carries a mother's name (see `evaluation-batch-package.ts`). */
const SECURITY_CHECK_PHASE_KEY = 'securityCheck';

const isBlank = (value: string | null | undefined): boolean =>
  value === null || value === undefined || value.trim() === '';

/** Denormalized counts, always recomputed from `items` — never incremented in place. */
const countsOf = (items: BatchItem[]): BatchCounts => ({
  total: items.length,
  pending: items.filter((i) => i.result === 'pending').length,
  approved: items.filter((i) => i.result === 'approved').length,
  rejected: items.filter((i) => i.result === 'rejected').length,
  voided: items.filter((i) => i.result === 'voided').length,
});

class EvaluationBatchService {
  // ── Reads ─────────────────────────────────────────────────────────────────

  /**
   * `visiblePhaseIds` is the RW7 gate: the collection is one aggregate across every phase, so an
   * unfiltered list must be narrowed to the phases the caller may see, not just scoped by branch.
   */
  async list(
    query: ListEvaluationBatchesQuery,
    scope: ScopeSelector,
    visiblePhaseIds?: string[],
  ): Promise<Paginated<EvaluationBatchDoc>> {
    const filter: EvaluationBatchListFilter = {
      phaseId: query.phaseId,
      ...(visiblePhaseIds === undefined ? {} : { phaseIds: visiblePhaseIds }),
      status: query.status,
      branchId: query.branchId,
      issuedFrom: query.issuedFrom,
      issuedTo: query.issuedTo,
      search: query.search,
    };
    return evaluationBatchRepository.listBatches({
      filter,
      page: query.page,
      pageSize: query.pageSize,
      sortBy: query.sortBy,
      sortDir: query.sortDir,
      scope,
    });
  }

  async getById(id: string, scope: ScopeSelector): Promise<EvaluationBatchDoc> {
    return evaluationBatchRepository.getById(id, scope);
  }

  /**
   * The members of a security check with no National-ID card front on file (owner, 2026-12-16:
   * «if someone dont have id card put it here too»). A front is what the cards sheet prints: an
   * image tagged as the front, or, filed before the sides were told apart, an untagged image in the
   * National-ID category. A back or a portrait alone is not a front. Empty for any other phase.
   */
  async membersWithoutCard(id: string, scope: ScopeSelector): Promise<string[]> {
    const doc = await this.getById(id, scope);
    if (doc.phaseKey !== 'securityCheck') return [];
    const members = doc.items
      .filter((i) => i.result !== 'voided')
      .map((i) => String(i.applicantId));
    const tagged = await fileService.entityIdsWithLiveFiles('hr', ['applicant'], members, {
      tag: nationalIdCardTag('front'),
      mimePrefix: 'image/',
    });
    const rest = members.filter((applicantId) => !tagged.has(applicantId));
    const untagged = await fileService.entityIdsWithLiveFiles('hr', ['applicant'], rest, {
      categoryId: await resolveNationalIdCardCategoryId(),
      mimePrefix: 'image/',
      excludeTags: [nationalIdCardTag('back'), nationalIdCardTag('portrait')],
    });
    return rest.filter((applicantId) => !untagged.has(applicantId));
  }

  /**
   * The selection pool for "Generate batch": applicants sitting in this phase's `waiting` queue
   * who are not already held by an open batch of the same phase, NEWEST first, optionally only
   * those who started waiting inside `createdFrom`..`createdTo`. Because a `waiting` evaluation
   * record exists for every applicable phase (I11), the pool is a plain indexed read.
   *
   * Read a page at a time: `BaseRepository.list` caps a page at MAX_PAGE_SIZE (100), so the one
   * `pageSize: 500` read this replaces silently returned the OLDEST hundred — a queue of more than
   * a hundred lost its newest days, and a day picked in the dialog showed only part of its people.
   */
  async listCandidates(
    query: ListBatchCandidatesQuery,
    scope: ScopeSelector,
  ): Promise<{ evaluation: EvaluationDoc; applicant: ApplicantDoc }[]> {
    const out: { evaluation: EvaluationDoc; applicant: ApplicantDoc }[] = [];
    for (let page = 1; out.length < query.limit; page += 1) {
      const waiting = await evaluationService.list(
        {
          page,
          pageSize: MAX_PAGE_SIZE,
          sortDir: 'desc',
          sortBy: 'createdAt',
          phaseId: query.phaseId,
          status: ['waiting'],
          includeSuperseded: false,
          // One branch, said in the list form the queue filter now takes.
          ...(query.branchId === undefined ? {} : { branchId: [query.branchId] }),
          ...(query.createdFrom === undefined ? {} : { createdFrom: query.createdFrom }),
          ...(query.createdTo === undefined ? {} : { createdTo: query.createdTo }),
        },
        scope,
      );
      const ids = waiting.items.map((e) => String(e.applicantId));
      const [held, applicants] = await Promise.all([
        evaluationBatchRepository.applicantsInOpenBatches(query.phaseId, ids),
        applicantService.findManyByIdsSystem(ids),
      ]);
      const byId = new Map(applicants.map((a) => [String(a._id), a]));
      for (const evaluation of waiting.items) {
        if (out.length >= query.limit) break;
        const applicantId = String(evaluation.applicantId);
        if (held.has(applicantId)) continue;
        const applicant = byId.get(applicantId);
        if (applicant === undefined || applicant.status !== 'new') continue;
        out.push({ evaluation, applicant });
      }
      if (page >= waiting.meta.totalPages) break;
    }
    return out;
  }

  // ── Draft ─────────────────────────────────────────────────────────────────

  /** Draft a batch from a selection of applicants — the one bulk action that CREATES (RW17). */
  async create(
    ctx: AuthContext,
    input: CreateEvaluationBatch,
    scope: ScopeSelector,
  ): Promise<EvaluationBatchDoc> {
    const phase = await evaluationPhaseService.getById(input.phaseId);
    if (phase.kind !== 'batch') {
      throw new BusinessRuleError('this evaluation phase is worked individually, not in batches');
    }
    if (!phase.active) {
      throw new ValidationError([
        { field: 'phaseId', code: 'INVALID', message: 'unknown or inactive evaluation phase' },
      ]);
    }
    const items = await this.buildItems(ctx, input.phaseId, input.applicantIds, scope);
    if (items.length === 0) {
      throw new BusinessRuleError('none of the selected applicants is eligible for this batch');
    }
    const code = await nextBatchNumber(phase.key);
    const doc = await evaluationBatchRepository.create(
      {
        code,
        phaseId: phase._id,
        phaseKey: phase.key,
        phaseName: phase.name,
        // A batch that spans branches carries none — a single-branch batch keeps the scope (ADR-015).
        branchId: this.commonBranch(items),
        status: 'draft',
        title: input.title ?? null,
        scheduledFor: input.scheduledFor ?? null,
        expectedReturnAt: input.expectedReturnAt ?? null,
        sentAt: null,
        returnedAt: null,
        items,
        counts: countsOf(items),
        package: emptyPackage(),
        returnedDocuments: [],
      },
      { by: ctx.userId },
    );
    await this.stampEvaluations(ctx, items, String(doc._id), code, scope);
    await auditService.record({
      entityRef: entityRef(String(doc._id)),
      action: 'create',
      changes: [
        { field: 'code', old: null, new: code },
        { field: 'phaseKey', old: null, new: phase.key },
        { field: 'itemCount', old: null, new: items.length },
      ],
    });
    await emit(HrEvaluationBatchEvents.BatchCreated, {
      batchId: String(doc._id),
      code,
      phaseKey: phase.key,
      itemCount: items.length,
    });
    return doc;
  }

  /** Editable metadata. Dates stay editable after issue — `sentAt`/`returnedAt` are facts (A5). */
  async update(
    ctx: AuthContext,
    id: string,
    input: UpdateEvaluationBatch,
    scope: ScopeSelector,
  ): Promise<EvaluationBatchDoc> {
    const before = await evaluationBatchRepository.getById(id, scope);
    this.assertNotTerminal(before);
    const set: Record<string, unknown> = {};
    if (input.title !== undefined) set.title = input.title;
    if (input.scheduledFor !== undefined) set.scheduledFor = input.scheduledFor;
    if (input.sentAt !== undefined) set.sentAt = input.sentAt;
    if (input.expectedReturnAt !== undefined) set.expectedReturnAt = input.expectedReturnAt;
    const after = await evaluationBatchRepository.updateById(id, set, {
      by: ctx.userId,
      version: input.version,
      scope,
    });
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: Object.keys(set).map((field) => ({
        field,
        old: null,
        new: String(set[field] ?? ''),
      })),
    });
    return after;
  }

  /** Add applicants to a DRAFT batch — membership freezes at issue. */
  async addItems(
    ctx: AuthContext,
    id: string,
    input: AddBatchItems,
    scope: ScopeSelector,
  ): Promise<EvaluationBatchDoc> {
    const before = await evaluationBatchRepository.getById(id, scope);
    if (before.status !== 'draft') {
      throw new BusinessRuleError('membership is frozen once the batch is issued');
    }
    const existing = new Set(before.items.map((i) => String(i.applicantId)));
    const fresh = input.applicantIds.filter((applicantId) => !existing.has(applicantId));
    const added = await this.buildItems(ctx, String(before.phaseId), fresh, scope);
    if (added.length === 0) {
      throw new BusinessRuleError('none of the selected applicants is eligible for this batch');
    }
    const items = [...before.items, ...added];
    const after = await evaluationBatchRepository.updateById(
      id,
      { items, counts: countsOf(items), branchId: this.commonBranch(items) },
      { by: ctx.userId, version: input.version, scope },
    );
    await this.stampEvaluations(ctx, added, id, before.code, scope);
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: [{ field: 'itemsAdded', old: null, new: added.length }],
    });
    return after;
  }

  /**
   * Remove an applicant from a DRAFT batch. This is the ONLY removal that ever happens: after
   * issue an item is voided, never removed (RW8).
   */
  async removeItem(
    ctx: AuthContext,
    id: string,
    applicantId: string,
    version: number,
    scope: ScopeSelector,
  ): Promise<EvaluationBatchDoc> {
    const before = await evaluationBatchRepository.getById(id, scope);
    if (before.status !== 'draft') {
      throw new BusinessRuleError('an issued batch keeps every item — void it instead');
    }
    const target = before.items.find((i) => String(i.applicantId) === applicantId);
    if (target === undefined) throw new NotFoundError('no such applicant in this batch');
    const items = before.items.filter((i) => String(i.applicantId) !== applicantId);
    const after = await evaluationBatchRepository.updateById(
      id,
      { items, counts: countsOf(items), branchId: this.commonBranch(items) },
      { by: ctx.userId, version, scope },
    );
    // The evaluation record itself stays — only its batch attribution is released.
    await evaluationService
      .attachToBatch(ctx, String(target.evaluationId), null, scope)
      .catch(() => undefined);
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: [{ field: 'itemRemoved', old: target.applicantCode, new: null }],
    });
    return after;
  }

  // ── Issue ─────────────────────────────────────────────────────────────────

  /** Freeze membership, stamp the sent date, and queue the package build (RW8b). */
  async issue(
    ctx: AuthContext,
    id: string,
    input: IssueEvaluationBatch,
    scope: ScopeSelector,
  ): Promise<EvaluationBatchDoc> {
    const before = await evaluationBatchRepository.getById(id, scope);
    if (before.status !== 'draft') throw new BusinessRuleError('only a draft batch can be issued');
    if (before.items.length === 0) throw new BusinessRuleError('an empty batch cannot be issued');
    const now = new Date();
    const filled = await this.fillMissingMotherNames(before);
    const after = await evaluationBatchRepository.updateById(
      id,
      {
        ...(filled === null ? {} : { items: filled }),
        status: 'issued',
        issuedAt: now,
        issuedBy: new Types.ObjectId(ctx.userId),
        sentAt: input.sentAt ?? now,
        'package.status': 'queued',
        'package.error': null,
      },
      { by: ctx.userId, version: input.version, scope },
    );
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: [{ field: 'status', old: 'draft', new: 'issued' }],
    });
    await emit(HrEvaluationBatchEvents.BatchIssued, {
      batchId: id,
      code: before.code,
      phaseKey: before.phaseKey,
      itemCount: before.items.length,
    });
    // RW8b — the package is built in the WORKER; issuing never waits on chromium.
    await emit(
      HrEvaluationBatchEvents.BatchGenerated,
      { batchId: id, code: before.code },
      { reliable: true, actorId: ctx.userId },
    );
    return after;
  }

  /**
   * «إرجاع إلى مسودة» — an issued batch back to draft, so its members can be changed and it can be
   * issued again (Super Admin only: the controller checks `evaluation.reopenIssued`).
   *
   * Refused once any member carries a decision: those results came back against THIS issue, and
   * a draft has no decisions. The PDFs already built stay in Files as the record of what went out;
   * the package is cleared so the next «إصدار» builds a fresh one.
   */
  async reopen(
    ctx: AuthContext,
    id: string,
    input: ReopenEvaluationBatch,
    scope: ScopeSelector,
  ): Promise<EvaluationBatchDoc> {
    const before = await evaluationBatchRepository.getById(id, scope);
    if (before.status !== 'issued') {
      throw new BusinessRuleError('only an issued batch can be returned to draft');
    }
    if (before.counts.approved + before.counts.rejected > 0) {
      throw new BusinessRuleError(
        'a batch with decided members cannot be returned to draft — clear the decisions first',
      );
    }
    const after = await evaluationBatchRepository.updateById(
      id,
      {
        status: 'draft',
        issuedAt: null,
        issuedBy: null,
        sentAt: null,
        'package.status': 'none',
        'package.error': null,
      },
      { by: ctx.userId, version: input.version, scope },
    );
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: [{ field: 'status', old: 'issued', new: 'draft' }],
    });
    return after;
  }

  /** Re-request the package build after a failure (RW8b — retryable from the UI). */
  /**
   * «تحديث الكشف» — build the package again WITH THE DATA AS IT IS NOW.
   *
   * Each live member is refreshed from the applicant file first: the name, the National-ID number,
   * the address and the phone; the mother's name from the security-check record when HR typed one
   * there, else from the file. A value the file has lost is never blanked — the item keeps what it
   * had. Then the package is queued; the earlier list.pdf stays in Files as the record of what
   * went out before. Also the retry after a failure.
   */
  async retryPackage(
    ctx: AuthContext,
    id: string,
    scope: ScopeSelector,
  ): Promise<EvaluationBatchDoc> {
    const before = await evaluationBatchRepository.getById(id, scope);
    if (before.status === 'draft')
      throw new BusinessRuleError('issue the batch before building its package');
    if (before.status === 'cancelled')
      throw new BusinessRuleError('a cancelled batch can no longer be changed');
    const changes: { field: string; old: string | null; new: string | null }[] = [];
    const items: BatchItem[] = [];
    for (const item of before.items) {
      if (item.result === 'voided') {
        items.push(item);
        continue;
      }
      const applicant = await applicantService.findByIdSystem(String(item.applicantId));
      const onRecord =
        before.phaseKey === SECURITY_CHECK_PHASE_KEY
          ? await evaluationService.motherNameOf(String(item.evaluationId))
          : null;
      const keep = (fresh: string | null | undefined, old: string | null): string | null =>
        isBlank(fresh) ? old : (fresh as string).trim();
      const next: BatchItem = {
        ...item,
        applicantName: keep(applicant?.fullNameAr, item.applicantName) ?? '',
        nationalId: keep(applicant?.nationalId, item.nationalId),
        motherName: keep(onRecord ?? applicant?.motherName, item.motherName),
        address:
          applicant === null
            ? item.address
            : keep(
                formatAddress(applicant.officialAddress ?? applicant.currentAddress),
                item.address,
              ),
        phone: keep(applicant?.contact?.primaryPhone, item.phone),
      };
      for (const field of [
        'applicantName',
        'nationalId',
        'motherName',
        'address',
        'phone',
      ] as const) {
        if ((item[field] ?? null) !== (next[field] ?? null)) {
          changes.push({
            field: `items.${item.applicantCode}.${field}`,
            old: field === 'nationalId' ? null : (item[field] ?? null),
            new: field === 'nationalId' ? 'refreshed' : (next[field] ?? null),
          });
        }
      }
      items.push(next);
    }
    const after = await evaluationBatchRepository.updateById(
      id,
      { items, 'package.status': 'queued', 'package.error': null },
      { by: ctx.userId, version: before.__v, scope },
    );
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: [{ field: 'packageRebuilt', old: null, new: before.code }, ...changes],
    });
    await emit(
      HrEvaluationBatchEvents.BatchGenerated,
      { batchId: id, code: before.code },
      { reliable: true, actorId: ctx.userId },
    );
    return after;
  }

  /**
   * «معاينة الكشف» — the batch's list or cards PDF, rendered from the data as it is now with the
   * builders the issued package uses. Nothing is stored. Null when the part has nothing to print.
   */
  async preview(
    ctx: AuthContext,
    id: string,
    part: BatchPreviewPart,
    scope: ScopeSelector,
  ): Promise<Buffer | null> {
    const doc = await evaluationBatchRepository.getById(id, scope);
    // Production installs chromium on the worker only: there, the worker renders it and this waits.
    if (!pdfDriverEnabled()) return renderPreviewInWorker(String(doc._id), part, ctx.userId);
    return renderEvaluationBatchPreview(doc, part, ctx.userId);
  }

  // ── Form fields ───────────────────────────────────────────────────────────

  /**
   * Fill in or correct the mother's name on ONE member's security-check form.
   *
   * This writes the batch item and nothing else. The applicant record keeps whatever it holds: the
   * value typed here belongs to this form, for this batch.
   *
   * Allowed on a draft and on an issued batch. Once issued, the official list was already built
   * from the old value, so the package is queued again and the new list.pdf carries the
   * correction. The earlier file stays in the Files service as the record of what went out.
   */
  async setItemMotherName(
    ctx: AuthContext,
    id: string,
    applicantId: string,
    input: SetBatchItemMotherName,
    scope: ScopeSelector,
  ): Promise<EvaluationBatchDoc> {
    const before = await evaluationBatchRepository.getById(id, scope);
    if (before.phaseKey !== SECURITY_CHECK_PHASE_KEY) {
      throw new BusinessRuleError("only the security check form carries a mother's name");
    }
    this.assertNotTerminal(before);
    const item = before.items.find((i) => String(i.applicantId) === applicantId);
    if (item === undefined) throw new NotFoundError('no such applicant in this batch');
    if (item.result === 'voided') throw new BusinessRuleError('a voided item cannot be changed');

    const motherName = input.motherName.trim();
    const items = before.items.map((i) =>
      String(i.applicantId) === applicantId ? { ...i, motherName } : i,
    );
    const rebuild = before.status === 'issued';
    const after = await evaluationBatchRepository.updateById(
      id,
      { items, ...(rebuild ? { 'package.status': 'queued', 'package.error': null } : {}) },
      { by: ctx.userId, version: input.version, scope },
    );
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: [
        {
          field: `items.${item.applicantCode}.motherName`,
          old: item.motherName ?? null,
          new: motherName,
        },
      ],
    });
    await recruitmentTimelineService.recordDetailChange({
      applicantId,
      applicantCode: item.applicantCode,
      branchId: before.branchId ?? null,
      actorUserId: ctx.userId,
      field: 'motherName',
      from: item.motherName ?? null,
      to: motherName,
      where: `الدفعة ${before.code}`,
    });
    // The security-check queue shows the same record — keep it agreeing with the batch.
    await evaluationService
      .recordMotherName(String(item.evaluationId), motherName)
      .catch(() => undefined);
    if (rebuild) {
      await emit(
        HrEvaluationBatchEvents.BatchGenerated,
        { batchId: id, code: before.code },
        { reliable: true, actorId: ctx.userId },
      );
    }
    return after;
  }

  /**
   * «بيانات ناقصة» — fill in a member's missing address from the batch screen. The address is the
   * applicant's real one, so it goes on the applicant FILE (fixed once, for every form) and onto
   * this batch's item at once. The list is rebuilt with «تحديث الكشف» once everything is filled.
   */
  async setItemAddress(
    ctx: AuthContext,
    id: string,
    applicantId: string,
    input: SetBatchItemAddress,
    scope: ScopeSelector,
  ): Promise<EvaluationBatchDoc> {
    const before = await evaluationBatchRepository.getById(id, scope);
    if (before.status === 'cancelled')
      throw new BusinessRuleError('a cancelled batch can no longer be changed');
    const item = before.items.find((i) => String(i.applicantId) === applicantId);
    if (item === undefined) throw new NotFoundError('no such applicant in this batch');
    if (item.result === 'voided') throw new BusinessRuleError('a voided item cannot be changed');

    const { before: oldAddress, applicant } = await applicantService.setOfficialAddress(
      ctx,
      applicantId,
      input.address,
    );
    const line = formatAddress(applicant.officialAddress);
    const items = before.items.map((i) =>
      String(i.applicantId) === applicantId ? { ...i, address: line } : i,
    );
    const after = await evaluationBatchRepository.updateById(
      id,
      { items },
      { by: ctx.userId, version: input.version, scope },
    );
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: [
        { field: `items.${item.applicantCode}.address`, old: item.address ?? null, new: line },
      ],
    });
    await recruitmentTimelineService.recordDetailChange({
      applicantId,
      applicantCode: item.applicantCode,
      branchId: before.branchId ?? null,
      actorUserId: ctx.userId,
      field: 'address',
      from: formatAddress(oldAddress) ?? item.address ?? null,
      to: line,
      where: `الدفعة ${before.code}`,
    });
    return after;
  }

  // ── Results (RW8c) ────────────────────────────────────────────────────────

  /** Upload a returned result document. The first upload stamps `returnedAt` (A5). */
  async uploadResult(
    ctx: AuthContext,
    id: string,
    meta: UploadBatchResult,
    binary: UploadedBinary,
    scope: ScopeSelector,
  ): Promise<EvaluationBatchDoc> {
    const before = await evaluationBatchRepository.getById(id, scope);
    if (before.status === 'draft') {
      throw new BusinessRuleError('results can only be returned against an issued batch');
    }
    if (
      meta.applicantId !== undefined &&
      !before.items.some((i) => String(i.applicantId) === meta.applicantId)
    ) {
      throw new ValidationError([
        { field: 'applicantId', code: 'INVALID', message: 'no such applicant in this batch' },
      ]);
    }
    const file = await fileService.upload(
      ctx,
      {
        moduleId: 'hr',
        entityType: 'evaluationBatch',
        entityId: id,
        categoryId: await resolveEvaluationBatchCategoryId(),
        displayName: `${before.code} result`,
        visibility: 'private',
        tags: [],
        ...(meta.note === undefined ? {} : { description: meta.note }),
      },
      binary,
    );
    const returnedDocuments = [
      ...before.returnedDocuments,
      {
        fileId: file._id,
        fileName: file.originalName,
        note: meta.note ?? null,
        applicantId: meta.applicantId === undefined ? null : new Types.ObjectId(meta.applicantId),
        uploadedBy: new Types.ObjectId(ctx.userId),
        uploadedAt: new Date(),
      },
    ];
    // Attributing a document to one applicant also stamps that item's result file.
    const items =
      meta.applicantId === undefined
        ? before.items
        : before.items.map((i) =>
            String(i.applicantId) === meta.applicantId ? { ...i, resultFileId: file._id } : i,
          );
    const returnedAt = before.returnedAt ?? meta.returnedAt ?? new Date();
    const after = await evaluationBatchRepository.updateById(
      id,
      { returnedDocuments, items, returnedAt },
      { by: ctx.userId, version: meta.version, scope },
    );
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: [{ field: 'resultDocument', old: null, new: file.originalName }],
    });
    await emit(HrEvaluationBatchEvents.BatchReturned, {
      batchId: id,
      code: before.code,
      phaseKey: before.phaseKey,
      documentCount: returnedDocuments.length,
      returnedAt,
    });
    return after;
  }

  // ── Manual entries (security check only) ──────────────────────────────────

  /**
   * Put a person on THIS list by hand. Nothing outside the batch is touched: no applicant is
   * created, no evaluation opened, no timeline written — the entry exists to be printed. An issued
   * batch has its list rebuilt so the PDF carries the new row and card page.
   */
  async addManualEntry(
    ctx: AuthContext,
    id: string,
    input: AddBatchManualEntry,
    card: UploadedBinary | null,
    scope: ScopeSelector,
  ): Promise<EvaluationBatchDoc> {
    const before = await evaluationBatchRepository.getById(id, scope);
    if (before.phaseKey !== SECURITY_CHECK_PHASE_KEY) {
      throw new BusinessRuleError('only a security check list takes people added by hand');
    }
    this.assertNotTerminal(before);
    if (card !== null && !card.mime.startsWith('image/')) {
      throw new ValidationError([
        { field: 'file', code: 'INVALID', message: 'the card must be a photo' },
      ]);
    }
    // Every field is optional (AddBatchManualEntrySchema); a blank one prints as an empty cell.
    const text = (value: string | undefined): string => (value ?? '').trim();
    const name = text(input.name);
    const nationalId = text(input.nationalId);
    if (name === '' && nationalId === '' && card === null) {
      throw new ValidationError([
        {
          field: 'name',
          code: 'REQUIRED',
          message: 'enter a name, a national ID or a card photo — the row would be empty',
        },
      ]);
    }
    const duplicate =
      nationalId !== '' &&
      ((before.manualEntries ?? []).some((e) => e.nationalId === nationalId) ||
        before.items.some((i) => i.result !== 'voided' && i.nationalId === nationalId));
    if (duplicate) {
      throw new ValidationError([
        {
          field: 'nationalId',
          code: 'DUPLICATE',
          message: 'this national ID is already on the list',
        },
      ]);
    }
    const entryId = new Types.ObjectId();
    const file =
      card === null
        ? null
        : await fileService.upload(
            ctx,
            {
              moduleId: 'hr',
              entityType: 'evaluationBatch',
              entityId: id,
              categoryId: await resolveEvaluationBatchCategoryId(),
              displayName: `${before.code} card — ${name === '' ? 'manual entry' : name}`,
              visibility: 'private',
              // Marks the file as a hand-added person's card for good — see `MANUAL_CARD_TAG`.
              tags: [MANUAL_CARD_TAG, manualCardEntryTag(String(entryId))],
            },
            card,
          );
    const entry = {
      _id: entryId,
      name,
      position: text(input.position) === '' ? null : text(input.position),
      nationalId,
      address: text(input.address),
      motherName: text(input.motherName),
      cardFileId: file === null ? null : file._id,
      addedBy: new Types.ObjectId(ctx.userId),
      addedAt: new Date(),
    };
    const rebuild = before.status === 'issued';
    const after = await evaluationBatchRepository.updateById(
      id,
      {
        manualEntries: [...(before.manualEntries ?? []), entry],
        ...(rebuild ? { 'package.status': 'queued', 'package.error': null } : {}),
      },
      { by: ctx.userId, version: input.version, scope },
    );
    await auditService.record({
      entityRef: entityRef(id),
      action: MANUAL_ENTRY_ACTIONS.added,
      changes: manualEntryChanges(before.code, String(entry._id), entry),
    });
    if (rebuild) {
      await emit(
        HrEvaluationBatchEvents.BatchGenerated,
        { batchId: id, code: before.code },
        { reliable: true, actorId: ctx.userId },
      );
    }
    return after;
  }

  /** Take a hand-added person off the list (the card file stays filed under the batch). */
  async removeManualEntry(
    ctx: AuthContext,
    id: string,
    entryId: string,
    version: number,
    scope: ScopeSelector,
  ): Promise<EvaluationBatchDoc> {
    const before = await evaluationBatchRepository.getById(id, scope);
    this.assertNotTerminal(before);
    const entry = (before.manualEntries ?? []).find((e) => String(e._id) === entryId);
    if (entry === undefined) throw new NotFoundError('no such person on this list');
    const rebuild = before.status === 'issued';
    const after = await evaluationBatchRepository.updateById(
      id,
      {
        manualEntries: before.manualEntries.filter((e) => String(e._id) !== entryId),
        ...(rebuild ? { 'package.status': 'queued', 'package.error': null } : {}),
      },
      { by: ctx.userId, version, scope },
    );
    await auditService.record({
      entityRef: entityRef(id),
      action: MANUAL_ENTRY_ACTIONS.removed,
      changes: manualEntryChanges(before.code, entryId, entry),
    });
    if (rebuild) {
      await emit(
        HrEvaluationBatchEvents.BatchGenerated,
        { batchId: id, code: before.code },
        { reliable: true, actorId: ctx.userId },
      );
    }
    return after;
  }

  /**
   * A hand-added person's card was opened (`recruitment-files.ts`, after its permission check).
   * Recorded every time, the `medicalRecordRead` rule: a photo of somebody's ID cannot be un-seen.
   * `entry` is null for a person since taken off the list — the row still says which entry it was.
   */
  async recordManualCardViewed(
    batch: Pick<EvaluationBatchDoc, '_id' | 'code'>,
    entryId: string | null,
    entry: Pick<BatchManualEntry, 'name' | 'nationalId'> | null,
  ): Promise<void> {
    await auditService.record({
      entityRef: entityRef(String(batch._id)),
      action: MANUAL_ENTRY_ACTIONS.cardViewed,
      changes: manualEntryChanges(batch.code, entryId ?? '', entry),
    });
  }

  /**
   * The batch page's «السجل»: who added, removed or opened the card of whom, newest first. Read
   * from the audit trail by entity and act, as the audit screen reads it (masked, actor as they
   * were then). The caller has already been checked against the batch's view rule.
   */
  async manualEntryActivity(id: string): Promise<BatchManualEntryActivityDto[]> {
    const acts = Object.entries(MANUAL_ENTRY_ACTIONS) as [BatchManualEntryAct, AuditAction][];
    const pages = await Promise.all(
      acts.map(([, action]) =>
        auditService.listAuditLogs({
          page: 1,
          pageSize: MANUAL_ENTRY_ACTIVITY_LIMIT,
          sortDir: 'desc',
          moduleId: 'hr',
          entityType: 'evaluationBatch',
          entityId: id,
          action,
        }),
      ),
    );
    const actOf = new Map(acts.map(([act, action]) => [action, act]));
    return pages
      .flatMap((page) => page.items.map((doc) => auditService.toAuditDto(doc)))
      .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : b.id.localeCompare(a.id)))
      .slice(0, MANUAL_ENTRY_ACTIVITY_LIMIT)
      .map((row) => {
        const value = (field: string): string | null => {
          const found = row.changes.find((c) => c.field === field)?.new;
          return typeof found === 'string' && found !== '' ? found : null;
        };
        return {
          id: row.id,
          act: actOf.get(row.action) ?? 'added',
          entryId: value('entryId'),
          name: value('name'),
          nationalIdMasked: value('nationalIdMasked'),
          actor: row.actorSnapshot,
          at: row.at,
        };
      });
  }

  // ── Decisions ─────────────────────────────────────────────────────────────

  /**
   * Decide ONE item. The decision is applied to the applicant's evaluation record through the
   * existing service, so the batch never becomes a second source of truth (I1).
   */
  async decideItem(
    ctx: AuthContext,
    id: string,
    applicantId: string,
    input: DecideBatchItem,
    scope: ScopeSelector,
  ): Promise<EvaluationBatchDoc> {
    const before = await evaluationBatchRepository.getById(id, scope);
    if (before.status === 'draft') {
      throw new BusinessRuleError('issue the batch before deciding its items');
    }
    const item = before.items.find((i) => String(i.applicantId) === applicantId);
    if (item === undefined) throw new NotFoundError('no such applicant in this batch');
    if (item.result === 'voided') throw new BusinessRuleError('a voided item cannot be decided');

    const evaluation = await evaluationService.getById(String(item.evaluationId), scope);
    await evaluationService.decide(
      ctx,
      String(item.evaluationId),
      {
        decision: input.result,
        ...(input.reason === undefined ? {} : { reason: input.reason }),
        version: evaluation.__v,
      },
      scope,
    );
    return this.applyItemResult(
      ctx,
      before,
      applicantId,
      input.result,
      input.reason ?? null,
      input.version,
      input.grade ?? null,
    );
  }

  /**
   * SYSTEM: which still-open batches hold a live item for one of these evaluations.
   *
   * The return-to-stage preview asks this so the confirmation names the batch BEFORE the act —
   * «this also takes them off دفعة س-2026-0004» is exactly the consequence a reader would not
   * otherwise guess from «supersedes the security check».
   */
  async openBatchesHoldingEvaluationsSystem(
    evaluationIds: readonly string[],
  ): Promise<{ id: string; code: string; status: string }[]> {
    const batches = await evaluationBatchRepository.openHoldingEvaluationsSystem(evaluationIds);
    return batches.map((b) => ({ id: String(b._id), code: b.code, status: b.status }));
  }

  /**
   * SYSTEM: retire this candidate's live items in every open batch sent out for an evaluation the
   * return is superseding — inside the return's own transaction, so the batch and the stage records
   * move together or not at all.
   *
   * VOIDED, the batch's own word for a membership that should no longer be acted on («candidate
   * withdrew, sent in error…»). The item is kept with its reason, the counts are recomputed, and
   * the package builder already filters voided items out, so a rebuilt list drops them.
   *
   * The EVALUATION is deliberately not detached from the batch the way `voidItem` detaches it: by
   * the time this runs that record is superseded — history — and «sent out in batch X» is true of
   * it forever. Rewriting it would be the one thing a return must never do.
   */
  async voidItemsForReturnSystem(
    evaluationIds: readonly string[],
    reason: string,
    actorUserId: string,
    session: ClientSession,
  ): Promise<{ id: string; code: string; issued: boolean }[]> {
    const wanted = new Set(evaluationIds.map(String));
    const batches = await evaluationBatchRepository.openHoldingEvaluationsSystem(
      evaluationIds,
      session,
    );
    const now = new Date();
    const touched: { id: string; code: string; issued: boolean }[] = [];
    for (const batch of batches) {
      const items = batch.items.map((i) =>
        wanted.has(String(i.evaluationId)) && i.result === 'pending'
          ? {
              ...i,
              result: 'voided' as const,
              reason,
              decidedBy: new Types.ObjectId(actorUserId),
              decidedAt: now,
            }
          : i,
      );
      const issued = batch.status === 'issued';
      const ok = await evaluationBatchRepository.replaceItemsSystem(
        String(batch._id),
        batch.__v,
        items,
        countsOf(items),
        session,
        issued,
      );
      // A batch edited between the read and this write aborts the whole return: better that the
      // user retries than that the candidate is sent back while still live in a list.
      if (!ok) throw new ConflictError('a batch holding this candidate changed — try again');
      touched.push({ id: String(batch._id), code: batch.code, issued });
    }
    return touched;
  }

  /**
   * Rebuild the printed list of every issued batch a return just took someone off — AFTER the
   * return has committed, because a build reads the batch and must not read it mid-transaction.
   *
   * The same shape as «اسم الأم» changing on an issued batch: the package is re-queued and the
   * builder, which already skips voided items, produces a list without them. The earlier list is
   * not touched — it stays in Files as the record of what actually went out.
   */
  async requeueIssuedPackagesSystem(
    batches: readonly { id: string; code: string; issued: boolean }[],
    actorUserId: string,
  ): Promise<void> {
    for (const batch of batches.filter((b) => b.issued)) {
      await emit(
        HrEvaluationBatchEvents.BatchGenerated,
        { batchId: batch.id, code: batch.code },
        { reliable: true, actorId: actorUserId },
      );
    }
  }

  /**
   * SYSTEM: void what somebody just hired was still waiting on, in every open batch. As when HR voids
   * an item by hand, the list that went out stays as it is: twenty hires from one upload would
   * otherwise print it twenty times.
   *
   * A batch edited meanwhile is read again, because nothing re-delivers the event that calls this.
   */
  async voidItemsForHireSystem(
    applicantId: string,
    reason: string,
    actorUserId: string | null,
  ): Promise<void> {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const batches = await evaluationBatchRepository.openHoldingApplicantSystem(applicantId);
      if (batches.length === 0) return;
      for (const batch of batches) {
        const items = batch.items.map((i) =>
          String(i.applicantId) === applicantId && i.result === 'pending'
            ? {
                ...i,
                result: 'voided' as const,
                reason,
                decidedBy: actorUserId === null ? null : new Types.ObjectId(actorUserId),
                decidedAt: new Date(),
              }
            : i,
        );
        const id = String(batch._id);
        const written = await unitOfWork((session) =>
          evaluationBatchRepository.replaceItemsSystem(
            id,
            batch.__v,
            items,
            countsOf(items),
            session,
            false,
          ),
        );
        if (!written) continue;
        await auditService.record({
          entityRef: entityRef(id),
          action: 'update',
          actor: { userId: actorUserId, ip: null, userAgent: null },
          changes: [
            { field: 'itemResult', old: applicantId, new: 'voided' },
            { field: 'reason', old: null, new: reason },
          ],
        });
      }
    }
  }

  /** Retire an item without deleting it (candidate withdrew, sent in error…). */
  async voidItem(
    ctx: AuthContext,
    id: string,
    applicantId: string,
    input: VoidBatchItem,
    scope: ScopeSelector,
  ): Promise<EvaluationBatchDoc> {
    const before = await evaluationBatchRepository.getById(id, scope);
    const item = before.items.find((i) => String(i.applicantId) === applicantId);
    if (item === undefined) throw new NotFoundError('no such applicant in this batch');
    // Voiding only retires the batch membership — the evaluation record stays exactly as it is,
    // so the applicant simply returns to the phase queue.
    const after = await this.applyItemResult(
      ctx,
      before,
      applicantId,
      'voided',
      input.reason,
      input.version,
    );
    await evaluationService
      .attachToBatch(ctx, String(item.evaluationId), null, scope)
      .catch(() => undefined);
    return after;
  }

  /** Bulk decide/void items inside one batch (RW10/I4 — per-item, partial success). */
  async bulkItems(
    ctx: AuthContext,
    id: string,
    input: BulkBatchItems,
    scope: ScopeSelector,
  ): Promise<BulkActionResultDto> {
    return runBulk(
      input.ids,
      async (applicantId) => {
        const current = await evaluationBatchRepository.getById(id, scope);
        if (input.action === 'void') {
          await this.voidItem(
            ctx,
            id,
            applicantId,
            { reason: input.reason as string, version: current.__v },
            scope,
          );
          return;
        }
        await this.decideItem(
          ctx,
          id,
          applicantId,
          {
            result: input.action === 'approve' ? 'approved' : 'rejected',
            ...(input.reason === undefined ? {} : { reason: input.reason }),
            version: current.__v,
          },
          scope,
        );
      },
      {
        entityType: 'evaluationBatchItem',
        action: input.action,
        actorUserId: ctx.userId,
        reason: input.reason ?? null,
      },
    );
  }

  // ── Terminal transitions ──────────────────────────────────────────────────

  /** Close an issued batch — every live item must carry a decision first. */
  async close(
    ctx: AuthContext,
    id: string,
    input: CloseEvaluationBatch,
    scope: ScopeSelector,
  ): Promise<EvaluationBatchDoc> {
    const before = await evaluationBatchRepository.getById(id, scope);
    if (before.status !== 'issued')
      throw new BusinessRuleError('only an issued batch can be closed');
    if (before.counts.pending > 0) {
      throw new BusinessRuleError(
        'every item must be decided or voided before the batch is closed',
      );
    }
    const after = await evaluationBatchRepository.updateById(
      id,
      { status: 'closed', closedAt: new Date(), closedBy: new Types.ObjectId(ctx.userId) },
      { by: ctx.userId, version: input.version, scope },
    );
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: [{ field: 'status', old: before.status, new: 'closed' }],
    });
    await emit(HrEvaluationBatchEvents.BatchClosed, {
      batchId: id,
      code: before.code,
      phaseKey: before.phaseKey,
      itemCount: before.items.length,
    });
    return after;
  }

  /** Abandon a batch with a reason. Cancelled batches are kept forever like any other. */
  async cancel(
    ctx: AuthContext,
    id: string,
    input: CancelEvaluationBatch,
    scope: ScopeSelector,
  ): Promise<EvaluationBatchDoc> {
    const before = await evaluationBatchRepository.getById(id, scope);
    this.assertNotTerminal(before);
    const after = await evaluationBatchRepository.updateById(
      id,
      {
        status: 'cancelled',
        cancelledAt: new Date(),
        cancelledBy: new Types.ObjectId(ctx.userId),
        cancelledReason: input.reason,
      },
      { by: ctx.userId, version: input.version, scope },
    );
    // A cancelled batch releases its candidates: their evaluation records return to the queue.
    for (const item of before.items) {
      await evaluationService
        .attachToBatch(ctx, String(item.evaluationId), null, scope)
        .catch(() => undefined);
    }
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: [
        { field: 'status', old: before.status, new: 'cancelled' },
        { field: 'reason', old: null, new: input.reason },
      ],
    });
    await emit(HrEvaluationBatchEvents.BatchCancelled, {
      batchId: id,
      code: before.code,
      phaseKey: before.phaseKey,
      itemCount: before.items.length,
    });
    return after;
  }

  /**
   * Bulk close/cancel over batches themselves (list-level actions). A selection may span phases,
   * so the permission is resolved PER batch — an id the caller may not manage fails as that one
   * item, and the rest of the selection still applies (I4).
   */
  async bulk(ctx: AuthContext, input: BulkEvaluationBatches): Promise<BulkActionResultDto> {
    return runBulk(
      input.ids,
      async (id) => {
        const scope = await batchManageScope(ctx, id);
        const current = await evaluationBatchRepository.getById(id, scope);
        if (input.action === 'close') {
          await this.close(ctx, id, { version: current.__v }, scope);
          return;
        }
        await this.cancel(
          ctx,
          id,
          { reason: input.reason ?? 'cancelled in bulk', version: current.__v },
          scope,
        );
      },
      {
        entityType: 'evaluationBatch',
        action: input.action,
        actorUserId: ctx.userId,
        reason: input.reason ?? null,
      },
    );
  }

  // ── Internals ─────────────────────────────────────────────────────────────

  private assertNotTerminal(doc: EvaluationBatchDoc): void {
    if (doc.status === 'closed' || doc.status === 'cancelled') {
      throw new BusinessRuleError(`a ${doc.status} batch can no longer be changed`);
    }
  }

  /** A batch spanning several branches carries none; a single-branch batch keeps the scope. */
  private commonBranch(items: BatchItem[]): Types.ObjectId | null {
    const branches = new Set(
      items.map((i) =>
        i.placementSnapshot.branchId === null ? '' : String(i.placementSnapshot.branchId),
      ),
    );
    if (branches.size !== 1) return null;
    const [only] = [...branches];
    return only === undefined || only === '' ? null : new Types.ObjectId(only);
  }

  /**
   * Turn a selection into batch items, enforcing eligibility per applicant: live applicant, all
   * interviews cleared, phase applicable, no approved record at that phase, and not already held
   * by another open batch of the same phase. An ineligible id is skipped, never silently included.
   */
  private async buildItems(
    ctx: AuthContext,
    phaseId: string,
    applicantIds: string[],
    scope: ScopeSelector,
  ): Promise<BatchItem[]> {
    if (applicantIds.length === 0) return [];
    const held = await evaluationBatchRepository.applicantsInOpenBatches(phaseId, applicantIds);
    const items: BatchItem[] = [];
    for (const applicantId of applicantIds) {
      if (held.has(applicantId)) continue;
      const applicant = await applicantService.findByIdSystem(applicantId);
      if (applicant === null || applicant.status !== 'new') continue;
      if (!(await interviewService.hasClearedAllInterviews(applicantId))) continue;
      // Idempotent: an applicant already sitting in the phase queue keeps their existing record.
      const evaluation = await evaluationService.open(ctx, { applicantId, phaseId }, scope);
      if (evaluation.status === 'approved') continue;
      items.push({
        applicantId: applicant._id,
        applicantCode: applicant.code,
        applicantName: applicant.fullNameAr,
        evaluationId: evaluation._id,
        placementSnapshot: applicant.placement,
        placementSnapshotLabel: applicant.placementLabel,
        nationalId: applicant.nationalId,
        // Frozen here, at the moment the applicant joins the batch (RW4) — see the model. A name
        // HR typed on the security-check record (the queue's «اسم الأم») wins over the file's.
        motherName: evaluation.motherName ?? applicant.motherName ?? null,
        address: formatAddress(applicant.officialAddress ?? applicant.currentAddress),
        phone: applicant.contact?.primaryPhone ?? null,
        result: 'pending',
        grade: null,
        reason: null,
        resultFileId: null,
        decidedBy: null,
        decidedAt: null,
      });
    }
    return items;
  }

  /**
   * Before a security-check list is printed, fill each BLANK mother's name from the applicant
   * record. The value was copied when the member joined; this catches one entered on the applicant
   * afterwards, and items drafted before the field existed.
   *
   * Only blanks are filled. A name HR typed on this record (`setItemMotherName`) is never replaced.
   * Returns null when nothing changed, so the issue write leaves `items` alone.
   */
  private async fillMissingMotherNames(doc: EvaluationBatchDoc): Promise<BatchItem[] | null> {
    if (doc.phaseKey !== SECURITY_CHECK_PHASE_KEY) return null;
    let changed = false;
    const items: BatchItem[] = [];
    for (const item of doc.items) {
      if (item.result === 'voided' || !isBlank(item.motherName)) {
        items.push(item);
        continue;
      }
      const onRecord = await evaluationService.motherNameOf(String(item.evaluationId));
      const applicant =
        onRecord !== null ? null : await applicantService.findByIdSystem(String(item.applicantId));
      const fromApplicant = onRecord ?? applicant?.motherName ?? null;
      if (fromApplicant === null || isBlank(fromApplicant)) {
        items.push(item);
        continue;
      }
      items.push({ ...item, motherName: fromApplicant.trim() });
      changed = true;
    }
    return changed ? items : null;
  }

  /** Stamp the batch attribution onto each member's evaluation record. */
  private async stampEvaluations(
    ctx: AuthContext,
    items: BatchItem[],
    batchId: string,
    batchCode: string,
    scope: ScopeSelector,
  ): Promise<void> {
    for (const item of items) {
      await evaluationService
        .attachToBatch(ctx, String(item.evaluationId), { batchId, batchCode }, scope)
        .catch(() => undefined);
    }
  }

  /** Write one item's outcome and recompute the denormalized counts. */
  private async applyItemResult(
    ctx: AuthContext,
    before: EvaluationBatchDoc,
    applicantId: string,
    result: BatchItem['result'],
    reason: string | null,
    version: number,
    grade: DrivingTestGrade | null = null,
  ): Promise<EvaluationBatchDoc> {
    const now = new Date();
    const items = before.items.map((i) =>
      String(i.applicantId) === applicantId
        ? {
            ...i,
            result,
            reason,
            // A grade only ever ARRIVES with a decision, so an absent one leaves what was there
            // rather than erasing an examiner's mark on a later void or correction.
            grade: grade ?? i.grade ?? null,
            decidedBy: new Types.ObjectId(ctx.userId),
            decidedAt: now,
          }
        : i,
    );
    const after = await evaluationBatchRepository.updateById(
      String(before._id),
      { items, counts: countsOf(items) },
      { by: ctx.userId, version },
    );
    await auditService.record({
      entityRef: entityRef(String(before._id)),
      action: 'update',
      changes: [
        { field: 'itemResult', old: applicantId, new: result },
        ...(reason === null ? [] : [{ field: 'reason', old: null, new: reason }]),
        ...(grade === null ? [] : [{ field: 'grade', old: null, new: grade }]),
      ],
    });
    return after;
  }
}

export const evaluationBatchService = new EvaluationBatchService();
