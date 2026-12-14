// HR / Recruitment — Hiring Documents (Stage 6). Shared contracts for the sixth stage of the
// approved seven-stage recruitment workflow: after an applicant is hired (Stage 5), their
// hiring documents are collected. An administrator defines the required and optional document
// types; each document is an uploaded PDF backed by the platform Files service (the original
// is preserved; replacement creates a new version while keeping prior versions). A hiring set
// cannot be completed while a mandatory document is missing; once completed it is immutable
// except through the document-versioning workflow. Scope is Stage 6 only: nothing here
// describes the Electronic File (Stage 7) or later.
import { z } from 'zod';
import { integer, utf16Max, zod3CoercedNumber, zod3Number } from '../common/zod-compat.js';
import {
  objectId,
  LocalizedStringSchema,
  PaginationQuerySchema,
  type LocalizedString,
  listQuery,
} from '../common/index.js';
import { BulkRequestBaseSchema } from './hr-recruitment-workflow.js';

// ── Closed vocabulary ───────────────────────────────────────────────────────

/** A hiring set is `inProgress` while documents are collected, then terminal `completed`. */
export const HIRING_DOCUMENTS_STATUSES = ['inProgress', 'completed'] as const;
export const HiringDocumentsStatusSchema = z.enum(HIRING_DOCUMENTS_STATUSES);
export type HiringDocumentsStatus = z.infer<typeof HiringDocumentsStatusSchema>;

// ── Document types (admin-defined required/optional catalog) ────────────────

/**
 * A27, stage 3 — the jobs a document type is collected for: every job, or only `jobTitleIds` (the
 * crew leader's weapon declaration). A type for no job would be collected from nobody, so it is
 * refused rather than read as every job.
 */
const typeJobFields = {
  allJobs: z.boolean(),
  jobTitleIds: z.array(objectId()).max(300),
};
const forSomeJob = (value: { allJobs?: boolean | undefined; jobTitleIds?: string[] | undefined }): boolean =>
  value.allJobs !== false || value.jobTitleIds === undefined || value.jobTitleIds.length > 0;
const FOR_SOME_JOB = { message: 'a document type for chosen jobs needs at least one job', path: ['jobTitleIds'] };

export const CreateHiringDocumentTypeSchema = z
  .object({
    key: z.string().regex(/^[a-z][a-zA-Z0-9.]{1,49}$/),
    name: LocalizedStringSchema,
    /** Required types must all be present before a hiring set can be completed. */
    required: z.boolean().default(false),
    allJobs: typeJobFields.allJobs.default(true),
    jobTitleIds: typeJobFields.jobTitleIds.default([]),
  })
  .strict()
  .refine(forSomeJob, FOR_SOME_JOB);
export type CreateHiringDocumentType = z.infer<typeof CreateHiringDocumentTypeSchema>;

export const UpdateHiringDocumentTypeSchema = z
  .object({
    name: LocalizedStringSchema.optional(),
    required: z.boolean().optional(),
    active: z.boolean().optional(),
    allJobs: typeJobFields.allJobs.optional(),
    jobTitleIds: typeJobFields.jobTitleIds.optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict()
  .refine(forSomeJob, FOR_SOME_JOB);
export type UpdateHiringDocumentType = z.infer<typeof UpdateHiringDocumentTypeSchema>;

export const ListHiringDocumentTypesQuerySchema = PaginationQuerySchema.extend({
  active: z.coerce.boolean().optional(),
  required: z.coerce.boolean().optional(),
}).strict();
export type ListHiringDocumentTypesQuery = z.infer<typeof ListHiringDocumentTypesQuerySchema>;

export interface HiringDocumentTypeDto {
  id: string;
  key: string;
  name: LocalizedString;
  required: boolean;
  active: boolean;
  /** A27 — collected for every job, or only for `jobTitleIds`. */
  allJobs: boolean;
  jobTitleIds: string[];
  version: number;
}

// ── Hiring documents aggregate ──────────────────────────────────────────────

/** Open the hiring-documents set for an employee (one per employee). */
export const CreateHiringDocumentsSchema = z.object({ employeeId: objectId() }).strict();
export type CreateHiringDocuments = z.infer<typeof CreateHiringDocumentsSchema>;

/** Upload a PDF for a document type (multipart file + this body; fields arrive as strings). */
export const UploadHiringDocumentSchema = z
  .object({
    typeId: objectId(),
    notes: z.string().check(utf16Max(1000)).optional(),
    version: zod3CoercedNumber().check(integer()).min(0),
  })
  .strict();
export type UploadHiringDocument = z.infer<typeof UploadHiringDocumentSchema>;

/** Replace an already-uploaded document with a new PDF version (multipart file + this body). */
export const ReplaceHiringDocumentSchema = z
  .object({ version: zod3CoercedNumber().check(integer()).min(0) })
  .strict();
export type ReplaceHiringDocument = z.infer<typeof ReplaceHiringDocumentSchema>;

export const CompleteHiringDocumentsSchema = z
  .object({ version: zod3Number().check(integer()).min(0) })
  .strict();
export type CompleteHiringDocuments = z.infer<typeof CompleteHiringDocumentsSchema>;

export const ListHiringDocumentsQuerySchema = PaginationQuerySchema.extend({
  status: listQuery(HiringDocumentsStatusSchema),
  employeeId: objectId().optional(),
  branchId: objectId().optional(),
  search: z.string().check(utf16Max(100)).optional(),
}).strict();
export type ListHiringDocumentsQuery = z.infer<typeof ListHiringDocumentsQuerySchema>;

// ── Bulk (RW17/I4 — per-item transaction, partial success) ──────────────────

/**
 * `complete` is the only sensible group act on this stage: uploading is inherently per-document
 * (one file, one type), so it can never be a selection-wide action. A set that still misses a
 * mandatory document fails as THAT item and is reported in the envelope; the rest still complete.
 */
export const BULK_HIRING_DOCUMENTS_ACTIONS = ['complete'] as const;
export const BulkHiringDocumentsActionSchema = z.enum(BULK_HIRING_DOCUMENTS_ACTIONS);
export type BulkHiringDocumentsAction = z.infer<typeof BulkHiringDocumentsActionSchema>;

export const BulkHiringDocumentsSchema = BulkRequestBaseSchema.extend({
  action: BulkHiringDocumentsActionSchema,
}).strict();
export type BulkHiringDocuments = z.infer<typeof BulkHiringDocumentsSchema>;

// ── DTOs ─────────────────────────────────────────────────────────────────────

/** One collected document — metadata mirrors the current file version (Files service). */
export interface HiringDocumentItemDto {
  typeId: string;
  typeKey: string;
  typeName: LocalizedString;
  required: boolean;
  fileId: string;
  fileName: string;
  fileVersion: number;
  notes: string | null;
  uploadedBy: string | null;
  uploadedAt: string;
}

export interface HiringDocumentsDto {
  id: string;
  employeeId: string;
  employeeCode: string;
  /** null for a DIRECT-registration employee (no recruitment history). */
  applicantId: string | null;
  branchId: string;
  status: HiringDocumentsStatus;
  documents: HiringDocumentItemDto[];
  /** Active required type keys still missing a document (empty ⇒ completable). */
  missingRequired: string[];
  /**
   * A27 — the active document types this employee's job collects, required or not: the checklist
   * the set is shown with. A type outside it is still listed once a document of it is uploaded.
   */
  typeKeys: string[];
  completedAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

// ── Events (ADR-008 naming `<module>.<entity>.<event>`) ─────────────────────

export const HrHiringDocumentsEvents = {
  Created: 'hr.hiringDocuments.created',
  DocumentUploaded: 'hr.hiringDocuments.documentUploaded',
  DocumentReplaced: 'hr.hiringDocuments.documentReplaced',
  Completed: 'hr.hiringDocuments.completed',
} as const;
export type HrHiringDocumentsEventName =
  (typeof HrHiringDocumentsEvents)[keyof typeof HrHiringDocumentsEvents];

export const HiringDocumentsEventPayloadV1 = z.object({
  hiringDocumentsId: objectId(),
  employeeId: objectId(),
  employeeCode: z.string(),
});

// ── Notification template + file category keys (seeded at boot by the HR module) ─

export const HrHiringDocumentsTemplates = {
  Completed: 'hr.hiringDocumentsCompleted',
} as const;

/** The Files-service category hiring-document PDFs are stored under (PDF-only). */
export const HIRING_DOCUMENTS_FILE_CATEGORY = 'hr-hiring-documents';
