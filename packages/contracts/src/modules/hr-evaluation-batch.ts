// HR / Recruitment — Evaluation Batches (frozen design RW8/A5). The two external-check phases
// that are performed on a GROUP of applicants at once — Security Check and Driving Test — are
// run as batches: HR selects applicants, the system generates an official PDF list plus an
// export package of their attachments, the package leaves the building, and the returned results
// are uploaded against the SAME batch and decided item by item or in bulk.
//
// A batch never becomes a second source of truth (I1): each item drives the applicant's ordinary
// per-phase evaluation record, so the decision, audit trail, event and timeline entry are the
// same ones a single decision produces. Medical Check is individual and never batched (RW9).
//
// Batches are PERMANENT: membership freezes at issue, items are voided (never removed), and the
// collection is excluded from retention purge so the complete history stays available forever.
import { z } from 'zod';
import {
  firstCheckedOption,
  integer,
  utf16Max,
  utf16Min,
  zod3CoercedNumber,
  zod3Number,
} from '../common/zod-compat.js';
import {
  NationalIdSchema,
  objectId,
  PaginationQuerySchema,
  type LocalizedString,
} from '../common/index.js';
import { type ActorSnapshotDto } from '../platform/directory.js';
import {
  BulkRequestBaseSchema,
  type PlacementDto,
  type PlacementLabelDto,
} from './hr-recruitment-workflow.js';

// ── Closed vocabularies ─────────────────────────────────────────────────────

/**
 * `draft` — membership is still editable. `issued` — the package was generated and the batch left
 * the building; membership is frozen. `closed` — every item decided and HR closed it explicitly.
 * `cancelled` — abandoned with a reason; kept forever like any other batch.
 */
export const EVALUATION_BATCH_STATUSES = ['draft', 'issued', 'closed', 'cancelled'] as const;
export const EvaluationBatchStatusSchema = z.enum(EVALUATION_BATCH_STATUSES);
export type EvaluationBatchStatus = z.infer<typeof EvaluationBatchStatusSchema>;

/** Per-applicant result inside a batch. `voided` retires an item without deleting it. */
export const BATCH_ITEM_RESULTS = ['pending', 'approved', 'rejected', 'voided'] as const;
export const BatchItemResultSchema = z.enum(BATCH_ITEM_RESULTS);
export type BatchItemResult = z.infer<typeof BatchItemResultSchema>;

/** The decisions a batch item may be set to (`voided` is its own action, with a reason). */
export const BATCH_ITEM_DECISIONS = ['approved', 'rejected'] as const;
export const BatchItemDecisionSchema = z.enum(BATCH_ITEM_DECISIONS);
export type BatchItemDecision = z.infer<typeof BatchItemDecisionSchema>;

/** Generated-package build state (async, worker-side — like contract PDFs). */
export const BATCH_PACKAGE_STATUSES = ['none', 'queued', 'building', 'ready', 'failed'] as const;
export const BatchPackageStatusSchema = z.enum(BATCH_PACKAGE_STATUSES);
export type BatchPackageStatus = z.infer<typeof BatchPackageStatusSchema>;

// ── Commands ────────────────────────────────────────────────────────────────

/**
 * Draft a batch from a selection of applicants (RW17: the one bulk action that CREATES).
 * Eligibility is enforced server-side: live applicant, all interviews cleared, phase applicable,
 * no approved record at this phase, not already in an open batch of the same phase.
 */
export const CreateEvaluationBatchSchema = z
  .object({
    phaseId: objectId(),
    title: z.string().check(utf16Max(200)).optional(),
    scheduledFor: z.coerce.date().optional(),
    expectedReturnAt: z.coerce.date().optional(),
    applicantIds: z.array(objectId()).min(1).max(500),
  })
  .strict();
export type CreateEvaluationBatch = z.infer<typeof CreateEvaluationBatchSchema>;

/** Editable batch metadata. Dates stay editable after issue (A5 — sent/returned are facts). */
export const UpdateEvaluationBatchSchema = z
  .object({
    title: z.string().check(utf16Max(200)).optional(),
    scheduledFor: z.coerce.date().nullable().optional(),
    sentAt: z.coerce.date().nullable().optional(),
    expectedReturnAt: z.coerce.date().nullable().optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type UpdateEvaluationBatch = z.infer<typeof UpdateEvaluationBatchSchema>;

/** Add applicants to a DRAFT batch (membership freezes at issue). */
export const AddBatchItemsSchema = z
  .object({
    applicantIds: z.array(objectId()).min(1).max(500),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type AddBatchItems = z.infer<typeof AddBatchItemsSchema>;

export const RemoveBatchItemSchema = z
  .object({ version: zod3Number().check(integer()).min(0) })
  .strict();
export type RemoveBatchItem = z.infer<typeof RemoveBatchItemSchema>;

/**
 * Fill in or correct the mother's name printed on ONE member's security-check form.
 *
 * It writes that batch item and nothing else: the applicant record is never changed by it. The
 * item starts with the applicant's own value when there is one; this is how HR supplies it when
 * there is not, or fixes it for this form alone. Same bounds as the applicant field.
 */
export const SetBatchItemMotherNameSchema = z
  .object({
    motherName: z.string().trim().check(utf16Min(2)).check(utf16Max(200)),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type SetBatchItemMotherName = z.infer<typeof SetBatchItemMotherNameSchema>;

/** Issue the batch: freeze membership, stamp the sent date, queue the package build. */
export const IssueEvaluationBatchSchema = z
  .object({ sentAt: z.coerce.date().optional(), version: zod3Number().check(integer()).min(0) })
  .strict();
export type IssueEvaluationBatch = z.infer<typeof IssueEvaluationBatchSchema>;

/**
 * Upload a returned result document against the batch (multipart `file`). The first upload stamps
 * `returnedAt` (A5). Multipart fields arrive as strings, so `version` is coerced.
 */
export const UploadBatchResultSchema = z
  .object({
    note: z.string().check(utf16Max(500)).optional(),
    /** Optional: attribute this document to one applicant's item. */
    applicantId: objectId().optional(),
    returnedAt: z.coerce.date().optional(),
    version: zod3CoercedNumber().check(integer()).min(0),
  })
  .strict();
export type UploadBatchResult = z.infer<typeof UploadBatchResultSchema>;

/** Decide ONE item; a reason is mandatory to reject. */
/**
 * The driving examiner's four grades, as the official form prints them.
 *
 * A GRADE IS NOT A RESULT, and this is why it is a separate field rather than four more values on
 * `BatchItemResult`. The result is what the pipeline acts on — approved moves a candidate forward,
 * rejected stops them. The grade is what the examiner wrote, and a company may well hire a `good`
 * driver and refuse an `excellent` one for a reason that has nothing to do with driving. Folding
 * them together would force that judgement into the scale.
 *
 * Only the driving-test form carries one; every other phase records `null`.
 */
export const DRIVING_TEST_GRADES = ['weak', 'good', 'veryGood', 'excellent'] as const;
export const DrivingTestGradeSchema = z.enum(DRIVING_TEST_GRADES);
export type DrivingTestGrade = z.infer<typeof DrivingTestGradeSchema>;

export const DecideBatchItemSchema = z
  .object({
    result: BatchItemDecisionSchema,
    reason: z.string().trim().check(utf16Max(500)).optional(),
    /** Recorded alongside the result, never instead of it. Ignored by phases that have no scale. */
    grade: DrivingTestGradeSchema.nullish(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict()
  .refine((v) => v.result !== 'rejected' || (v.reason !== undefined && v.reason.length > 0), {
    path: ['reason'],
    message: 'a reason is required to reject a batch item',
  });
export type DecideBatchItem = z.infer<typeof DecideBatchItemSchema>;

/** Retire an item without deleting it (candidate withdrew, sent in error…). Reason mandatory. */
export const VoidBatchItemSchema = z
  .object({
    reason: z.string().min(1).check(utf16Max(500)),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type VoidBatchItem = z.infer<typeof VoidBatchItemSchema>;

/** Bulk decide items inside one batch (RW10/I4 — per-item transaction, partial success). */
export const BULK_BATCH_ITEM_ACTIONS = ['approve', 'reject', 'void'] as const;
export const BulkBatchItemActionSchema = z.enum(BULK_BATCH_ITEM_ACTIONS);
export type BulkBatchItemAction = z.infer<typeof BulkBatchItemActionSchema>;

export const BulkBatchItemsSchema = z
  .object({
    action: BulkBatchItemActionSchema,
    /** Applicant ids — items are addressed by applicant inside their batch. */
    ids: z.array(objectId()).min(1).max(500),
    reason: z.string().min(1).check(utf16Max(500)).optional(),
  })
  .strict()
  .refine((v) => v.action === 'approve' || (v.reason !== undefined && v.reason.length > 0), {
    path: ['reason'],
    message: 'a reason is required to reject or void batch items',
  });
export type BulkBatchItems = z.infer<typeof BulkBatchItemsSchema>;

export const CloseEvaluationBatchSchema = z
  .object({ version: zod3Number().check(integer()).min(0) })
  .strict();
export type CloseEvaluationBatch = z.infer<typeof CloseEvaluationBatchSchema>;

/** «إرجاع إلى مسودة» — an issued batch back to draft (Super Admin only). */
export const ReopenEvaluationBatchSchema = z
  .object({ version: zod3Number().check(integer()).min(0) })
  .strict();
export type ReopenEvaluationBatch = z.infer<typeof ReopenEvaluationBatchSchema>;

export const CancelEvaluationBatchSchema = z
  .object({
    reason: z.string().min(1).check(utf16Max(500)),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type CancelEvaluationBatch = z.infer<typeof CancelEvaluationBatchSchema>;

/** Bulk over batches themselves (list-level actions). */
export const BULK_BATCH_ACTIONS = ['close', 'cancel'] as const;
export const BulkBatchActionSchema = z.enum(BULK_BATCH_ACTIONS);
export type BulkBatchAction = z.infer<typeof BulkBatchActionSchema>;

export const BulkEvaluationBatchesSchema = BulkRequestBaseSchema.extend({
  action: BulkBatchActionSchema,
}).strict();
export type BulkEvaluationBatches = z.infer<typeof BulkEvaluationBatchesSchema>;

// ── Queries ─────────────────────────────────────────────────────────────────

export const ListEvaluationBatchesQuerySchema = PaginationQuerySchema.extend({
  phaseId: objectId().optional(),
  status: EvaluationBatchStatusSchema.optional(),
  branchId: objectId().optional(),
  issuedFrom: z.coerce.date().optional(),
  issuedTo: z.coerce.date().optional(),
  search: z.string().check(utf16Max(200)).optional(),
}).strict();
export type ListEvaluationBatchesQuery = z.infer<typeof ListEvaluationBatchesQuerySchema>;

/** Applicants eligible to join a batch at a phase — the selection pool for "Generate batch". */
export const ListBatchCandidatesQuerySchema = z
  .object({
    phaseId: objectId(),
    branchId: objectId().optional(),
    limit: zod3CoercedNumber().check(integer()).min(1).max(500).default(200),
    // Only the people who started waiting inside these instants (the dialog's «من يوم» / «إلى يوم»,
    // turned into the officer's own midnight-to-midnight by the page).
    createdFrom: z.coerce.date().optional(),
    createdTo: z.coerce.date().optional(),
  })
  .strict();
export type ListBatchCandidatesQuery = z.infer<typeof ListBatchCandidatesQuerySchema>;

// ── DTOs ────────────────────────────────────────────────────────────────────

export interface BatchDocumentDto {
  fileId: string;
  fileName: string;
  note: string | null;
  /** Set when the document was attributed to one applicant's item. */
  applicantId: string | null;
  uploadedBy: string | null;
  uploadedAt: string;
}

/**
 * The generated package (RW8b): the official PDF list, the ZIP export package and the manifest.
 * Built asynchronously in the worker; when the PDF driver is disabled the batch still issues and
 * the package reports `failed` with a readable reason (print view remains the export path).
 */
export interface BatchPackageDto {
  status: BatchPackageStatus;
  /** The official list: the names table. */
  listPdfFileId: string | null;
  /** Security check only: the members' National-ID fronts, ten to a page. Null when none is on file. */
  cardsPdfFileId: string | null;
  /** The first part of the export package. */
  archiveFileId: string | null;
  /** Every part of the export package, in order. One entry unless it was too big for one file. */
  archiveFileIds: string[];
  attachmentCount: number;
  /** Files that could NOT go into the export package. Named on the page, never dropped in silence. */
  omittedFiles: BatchPackageOmittedFileDto[];
  /** The build got the list out but not the ZIP: the list above is current and downloadable. */
  archiveFailed: boolean;
  builtAt: string | null;
  error: string | null;
}

/** Why a file is not in the export package. */
export const BATCH_PACKAGE_OMISSIONS = ['tooLarge', 'unreadable'] as const;
export type BatchPackageOmission = (typeof BATCH_PACKAGE_OMISSIONS)[number];

export interface BatchPackageOmittedFileDto {
  /** The applicant's code, or the person's name for somebody added to the list by hand. */
  owner: string;
  fileName: string;
  reason: BatchPackageOmission;
}

export interface BatchItemDto {
  applicantId: string;
  applicantCode: string;
  applicantName: string;
  /** The per-applicant evaluation record this item drives (I1 — one source of truth). */
  evaluationId: string;
  /** The placement in force when the item was added; immutable (RW4). */
  placement: PlacementDto;
  placementLabel: PlacementLabelDto;
  nationalIdMasked: string | null;
  /**
   * The three fields the outgoing FORMS ask for and the pipeline does not (RW4 snapshot).
   *
   * Frozen with the rest of the item at issue: an address edited after a list was printed and
   * signed must not change what that list says it carried.
   */
  motherName: string | null;
  address: string | null;
  phone: string | null;
  result: BatchItemResult;
  /** The driving examiner's grade, when the phase has a scale. Never a substitute for `result`. */
  grade: DrivingTestGrade | null;
  reason: string | null;
  resultFileId: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
}

export interface EvaluationBatchDto {
  id: string;
  code: string;
  phaseId: string;
  phaseKey: string;
  phaseName: LocalizedString;
  branchId: string | null;
  status: EvaluationBatchStatus;
  title: string | null;
  scheduledFor: string | null;
  /** A5 — when the batch physically went out. */
  sentAt: string | null;
  expectedReturnAt: string | null;
  /** A5 — when results came back (stamped by the first result upload). */
  returnedAt: string | null;
  items: BatchItemDto[];
  counts: {
    total: number;
    pending: number;
    approved: number;
    rejected: number;
    voided: number;
  };
  package: BatchPackageDto;
  returnedDocuments: BatchDocumentDto[];
  /** People typed in by hand for THIS list only (security check). Never applicants, never in the cycle. */
  manualEntries: BatchManualEntryDto[];
  issuedAt: string | null;
  issuedBy: string | null;
  closedAt: string | null;
  closedBy: string | null;
  cancelledAt: string | null;
  cancelledBy: string | null;
  cancelledReason: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/** List rows never carry `items` (a batch may hold hundreds) — counts drive the table. */
export type EvaluationBatchSummaryDto = Omit<
  EvaluationBatchDto,
  'items' | 'returnedDocuments' | 'manualEntries'
>;

export interface BatchCandidateDto {
  applicantId: string;
  applicantCode: string;
  applicantName: string;
  branchId: string | null;
  placement: PlacementDto;
  placementLabel: PlacementLabelDto;
  /** When the applicant became eligible for this phase (drives the queue order). */
  eligibleSince: string | null;
}

// ── Files service category (seeded at boot) ─────────────────────────────────
export const EVALUATION_BATCH_FILE_CATEGORY = 'hr-evaluation-batches';

// ── Events (ADR-008; every batch action emits one — I2) ─────────────────────

export const HrEvaluationBatchEvents = {
  BatchCreated: 'hr.evaluationBatch.created',
  /** The package build request the WORKER subscribes to (PDF + ZIP). */
  BatchGenerated: 'hr.evaluationBatch.generated',
  BatchIssued: 'hr.evaluationBatch.issued',
  BatchPackageReady: 'hr.evaluationBatch.packageReady',
  BatchPackageFailed: 'hr.evaluationBatch.packageFailed',
  /** Results came back and were uploaded against the batch. */
  BatchReturned: 'hr.evaluationBatch.returned',
  BatchClosed: 'hr.evaluationBatch.closed',
  BatchCancelled: 'hr.evaluationBatch.cancelled',
} as const;
export type HrEvaluationBatchEventName =
  (typeof HrEvaluationBatchEvents)[keyof typeof HrEvaluationBatchEvents];

export const EvaluationBatchEventPayloadV1 = z.object({
  batchId: objectId(),
  code: z.string(),
  phaseKey: z.string(),
  itemCount: zod3Number().check(integer()).min(0),
});

export const EvaluationBatchPackagePayloadV1 = z.object({
  batchId: objectId(),
  code: z.string(),
  listPdfFileId: objectId().optional(),
  archiveFileId: objectId().optional(),
  error: z.string().optional(),
});

export const EvaluationBatchReturnedPayloadV1 = z.object({
  batchId: objectId(),
  code: z.string(),
  phaseKey: z.string(),
  documentCount: zod3Number().check(integer()).min(0),
  returnedAt: z.coerce.date(),
});

// ── Notification template keys (seeded at boot by the HR module) ────────────

export const HrEvaluationBatchTemplates = {
  Issued: 'hr.evaluationBatchIssued',
  Returned: 'hr.evaluationBatchReturned',
} as const;

/**
 * Fill in a member's address from the batch screen («بيانات ناقصة»). It is the applicant's REAL
 * address, so it is saved on the applicant file (official address) — fixed once, for every form —
 * and copied onto this batch's item at once. Same shape the applicant form asks for.
 */
export const SetBatchItemAddressSchema = z
  .object({
    address: z
      .object({
        line1: z.string().trim().min(1).check(utf16Max(500)),
        line2: z.string().trim().check(utf16Max(500)).optional(),
        city: z.string().trim().min(1).check(utf16Max(200)),
        governorate: z.string().trim().min(1).check(utf16Max(200)),
      })
      .strict(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type SetBatchItemAddress = z.infer<typeof SetBatchItemAddressSchema>;

// ── Manual entries (security check only) ────────────────────────────────────

/**
 * Add a person to ONE security-check list by hand: someone who is not an applicant (or not in this
 * cycle) but must be on the sheet that goes out. The entry lives on the batch and nowhere else — it
 * opens no applicant, no evaluation, no timeline entry, and it prints with the applicants on the
 * PDF, followed by its front-of-card image. Multipart (`file` = the card front), so `version`
 * is coerced.
 *
 * EVERY FIELD IS OPTIONAL (owner, 2026-12-17: «i dont need anything is must … he can put the data
 * or not»). A field left out prints as an empty cell on the sheet. The service still refuses an
 * entry with nothing at all — no name, no national ID and no card — since that is an empty row. A
 * national ID, when one is typed, must still be a real one: a wrong number on an official sheet is
 * worse than a blank.
 */
export const AddBatchManualEntrySchema = z
  .object({
    name: z.string().trim().check(utf16Max(200)).optional(),
    position: z.string().trim().check(utf16Max(200)).optional(),
    nationalId: z
      .union([z.literal(''), NationalIdSchema])
      .check(firstCheckedOption())
      .optional(),
    address: z.string().trim().check(utf16Max(500)).optional(),
    motherName: z.string().trim().check(utf16Max(200)).optional(),
    version: zod3CoercedNumber().check(integer()).min(0),
  })
  .strict();
export type AddBatchManualEntry = z.infer<typeof AddBatchManualEntrySchema>;

export const RemoveBatchManualEntrySchema = z
  .object({ version: zod3Number().check(integer()).min(0) })
  .strict();
export type RemoveBatchManualEntry = z.infer<typeof RemoveBatchManualEntrySchema>;

export interface BatchManualEntryDto {
  id: string;
  /** Any of these may be '' — every field of a hand-added person is optional. */
  name: string;
  position: string | null;
  nationalIdMasked: string;
  address: string;
  motherName: string;
  /** The front of the national-ID card, filed under the batch. */
  cardFileId: string | null;
  addedBy: string | null;
  addedAt: string;
}

/** What the batch page's «السجل» shows: one act on the hand-added list, from the audit trail. */
export const BATCH_MANUAL_ENTRY_ACTS = ['added', 'removed', 'cardViewed'] as const;
export type BatchManualEntryAct = (typeof BATCH_MANUAL_ENTRY_ACTS)[number];

/**
 * The members of a security check with no National-ID card front on file: the cards sheet has no
 * place for them, so «بيانات ناقصة» lists them with a button to upload one. Ids only.
 */
export interface BatchMissingCardsDto {
  applicantIds: string[];
}

export interface BatchManualEntryActivityDto {
  id: string;
  act: BatchManualEntryAct;
  entryId: string | null;
  /** The person as recorded at the time — a removed person keeps their name here. */
  name: string | null;
  /** Masked when it was written; the whole number is never in the trail. */
  nationalIdMasked: string | null;
  /** Who did it, as they were then. */
  actor: ActorSnapshotDto | null;
  at: string;
}
