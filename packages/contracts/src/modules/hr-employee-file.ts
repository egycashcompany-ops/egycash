// HR / Recruitment — Electronic Employee File (Stage 7). The final stage of the approved
// seven-stage recruitment workflow and the handoff artifact to the Employee module (BD-008):
// once an employee's hiring documents are completed, their Electronic Employee File is
// assembled — it LINKS all applicant history (screening, interviews, offer, hiring documents)
// and opens the EMPLOYEE TIMELINE at the hire. After this, the person is officially an Employee
// and further concerns belong to the Employee module. Scope is Stage 7 only: this stage
// assembles and reads; it does not own the post-hire employee lifecycle.
//
// I5 — the recruitment history is NOT part of this aggregate. `hr_recruitment_timeline` is the
// one chronological history of a candidate; the file exposes it as `recruitmentTimeline`, read
// at request time, and keeps no second copy that could drift from it.
import { z } from 'zod';
import { integer, utf16Max, zod3CoercedNumber, zod3Number } from '../common/zod-compat.js';
import { listQuery, objectId, PaginationQuerySchema } from '../common/index.js';
import { type RecruitmentTimelineEntryDto } from './hr-recruitment-workflow.js';

// ── Closed vocabularies ─────────────────────────────────────────────────────

export const EMPLOYEE_FILE_STATUSES = ['active', 'archived'] as const;
export const EmployeeFileStatusSchema = z.enum(EMPLOYEE_FILE_STATUSES);
export type EmployeeFileStatus = z.infer<typeof EmployeeFileStatusSchema>;

/**
 * What the file's OWN timeline records — post-hire facts, plus free-form `note`. The recruitment
 * milestones that used to be re-derived here (`applicantRegistered`, `screeningAccepted`,
 * `interviewPassed`, `offerAccepted`) are gone: they live on the canonical recruitment timeline
 * and are surfaced through `recruitmentTimeline` (I5).
 */
export const EMPLOYEE_TIMELINE_EVENT_TYPES = [
  'employeeCreated',
  'hiringDocumentsCompleted',
  'fileOpened',
  'note',
] as const;
export const EmployeeTimelineEventTypeSchema = z.enum(EMPLOYEE_TIMELINE_EVENT_TYPES);
export type EmployeeTimelineEventType = z.infer<typeof EmployeeTimelineEventTypeSchema>;

// ── Create / annotate ───────────────────────────────────────────────────────

/** Assemble the Electronic Employee File for an employee whose hiring documents are complete. */
export const CreateEmployeeFileSchema = z.object({ employeeId: objectId() }).strict();
export type CreateEmployeeFile = z.infer<typeof CreateEmployeeFileSchema>;

/** Append a free-form note to the Employee Timeline (keeps the timeline growable). */
export const AddEmployeeFileNoteSchema = z
  .object({
    note: z.string().min(1).check(utf16Max(2000)),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type AddEmployeeFileNote = z.infer<typeof AddEmployeeFileNoteSchema>;

/** Upload an additional custom document (multipart `file`) with a user-defined name. */
export const UploadEmployeeFileDocumentSchema = z
  .object({
    name: z.string().trim().min(1).check(utf16Max(200)),
    version: zod3CoercedNumber().check(integer()).min(0),
  })
  .strict();
export type UploadEmployeeFileDocument = z.infer<typeof UploadEmployeeFileDocumentSchema>;

/** Remove a document from the Employee File (its independent copy — never the original). */
export const RemoveEmployeeFileDocumentSchema = z
  .object({ version: zod3Number().check(integer()).min(0) })
  .strict();
export type RemoveEmployeeFileDocument = z.infer<typeof RemoveEmployeeFileDocumentSchema>;

export const ListEmployeeFilesQuerySchema = PaginationQuerySchema.extend({
  /** The statuses asked about, ORed — «هنخلي كل الفلترز multi». One value still parses. */
  status: listQuery(EmployeeFileStatusSchema),
  employeeId: objectId().optional(),
  applicantId: objectId().optional(),
  branchId: objectId().optional(),
  search: z.string().check(utf16Max(100)).optional(),
}).strict();
export type ListEmployeeFilesQuery = z.infer<typeof ListEmployeeFilesQuerySchema>;

// ── DTOs ─────────────────────────────────────────────────────────────────────

export interface EmployeeTimelineEntryDto {
  at: string;
  type: EmployeeTimelineEventType;
  /** The linked aggregate kind/id this entry refers to (null for `fileOpened`/`note`). */
  refType: string | null;
  refId: string | null;
  detail: string | null;
  by: string | null;
}

/** The linked recruitment history (BD-008 — "link all applicant history"). */
export interface EmployeeFileLinksDto {
  /** null for a DIRECT-registration employee (no recruitment history). */
  applicantId: string | null;
  /** null when the applicant was a direct intake with no linked Job Request. */
  jobRequisitionId: string | null;
  screeningId: string | null;
  interviewIds: string[];
  jobOfferId: string | null;
  hiringDocumentsId: string;
}

/**
 * A document held in the Employee File. `hiringDocumentCopy` items are INDEPENDENT copies made at
 * assembly from the hiring documents (`copiedFromFileId` records the source; editing/removing a copy
 * never touches the original). `custom` items are additional HR uploads with a user-defined name.
 */
export interface EmployeeFileDocumentDto {
  id: string;
  source: 'hiringDocumentCopy' | 'custom';
  name: string;
  fileId: string;
  fileName: string;
  /** For a hiring-document copy: the original file it was copied from (never mutated). */
  copiedFromFileId: string | null;
  uploadedBy: string | null;
  uploadedAt: string;
}

/** Who the file belongs to, as the folder shows it: name, photo, job, department, hire date. */
export interface EmployeeFileOwnerDto {
  nameAr: string;
  nameEn: string | null;
  photoFileId: string | null;
  jobTitle: { ar: string; en: string } | null;
  department: { ar: string; en: string } | null;
  hiredAt: string | null;
  status: string;
}

export interface EmployeeFileDto {
  id: string;
  employeeId: string;
  employeeCode: string;
  /** The employee, for the folder's face and caption. Absent where it was not read. */
  owner?: EmployeeFileOwnerDto | null;
  /** null for a DIRECT-registration employee. */
  applicantId: string | null;
  branchId: string;
  status: EmployeeFileStatus;
  links: EmployeeFileLinksDto;
  /** Independent document copies from hiring + any custom uploads. */
  documents: EmployeeFileDocumentDto[];
  /**
   * The file's OWN post-hire entries: the hire, the completed hiring documents, the file being
   * opened, and any notes since. It is not a history of the recruitment — see below.
   */
  timeline: EmployeeTimelineEntryDto[];
  /**
   * I5 — the candidate's recruitment history, read from `hr_recruitment_timeline` at request
   * time. The file does not copy or re-derive it: there is exactly one chronological history of
   * an applicant, and this is a view of it. Empty for a direct registration (no recruitment).
   */
  recruitmentTimeline: RecruitmentTimelineEntryDto[];
  version: number;
  createdAt: string;
  updatedAt: string;
}

/** Files-service category the Employee File's document copies + custom uploads live under. */
export const EMPLOYEE_FILE_DOCUMENT_CATEGORY = 'hr-employee-file-documents';

// ── Events (ADR-008 naming `<module>.<entity>.<event>`) ─────────────────────

export const HrEmployeeFileEvents = {
  Created: 'hr.employeeFile.created',
  NoteAdded: 'hr.employeeFile.noteAdded',
} as const;
export type HrEmployeeFileEventName =
  (typeof HrEmployeeFileEvents)[keyof typeof HrEmployeeFileEvents];

export const EmployeeFileEventPayloadV1 = z.object({
  employeeFileId: objectId(),
  employeeId: objectId(),
  employeeCode: z.string(),
});

// ── Notification template key (seeded at boot by the HR module) ─────────────

export const HrEmployeeFileTemplates = {
  Created: 'hr.employeeFileCreated',
} as const;
