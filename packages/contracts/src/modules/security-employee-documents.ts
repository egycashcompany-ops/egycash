// «مستندات الموظف» on the security file — HR's hiring documents, read and filed through a seam
// (SEC-4, security-module-design §2.2, owner decision D2 of 2026-11-30).
//
// THERE IS NO SECOND STORE, and that is the whole decision. The owner was asked whether Security
// should collect its own copies of «مستندات التعيين» and said no: the papers HR already collects
// on hiring are the same papers the security file needs — the national-ID copy, the birth
// certificate, «صحيفة الحالة الجنائية» — and a department that keeps its own copy of a paper ends
// up with the stale one. So this module reads `hr_hiring_documents` through a platform seam, and
// a document uploaded on either screen is the document both departments see.
//
// WHAT THE SCREEN HAS TO SHOW IS «ما الناقص», not «ما الموجود». A list of files already filed is
// no use to a clerk chasing a packet: the question is which required paper is still missing. So a
// row exists for every document type that applies to THIS employee's job, whether or not anything
// has been uploaded against it, and `file` is null for the ones still outstanding.
//
// WHAT CROSSES THE SEAM IS DELIBERATELY NARROW. Not HR's aggregate: no recruitment history, no
// manager, no candidate, no `createdBy` — none of it is a security fact, and a seam that handed
// over the row would be a seam to re-audit every time HR's row grew a field.
import { z } from 'zod';
import { utf16Max } from '../common/zod-compat.js';
import type { LocalizedString } from '../common/index.js';

/**
 * One document type on the employee's file, with whatever has been filed against it.
 *
 * `file: null` is the useful half: the type applies to this person's job and nothing has been
 * uploaded yet. Paired with `required`, that is «ناقص ومطلوب» — the only thing a clerk chasing a
 * packet actually wants from this screen.
 */
export interface SecurityEmployeeDocumentDto {
  /** HR's stable key for the type, e.g. `national-id-copy`. The screen groups and sorts on it. */
  typeKey: string;
  typeName: LocalizedString;
  /** HR collects this one for this employee's job, so a missing file is a gap and not a choice. */
  required: boolean;
  file: {
    fileId: string;
    fileName: string;
    /** HR keeps every version; this is the one on the row. */
    fileVersion: number;
    notes: string | null;
    /** ISO instant. */
    uploadedAt: string;
  } | null;
}

/**
 * The employee's whole set, as the attachments screen reads it.
 *
 * `setId` IS NULL when HR has never opened a hiring-documents set for this person — true of
 * everybody registered directly rather than through recruitment, which is most of the workforce
 * the import brought across. The screen says so and offers to file the first paper, which opens
 * the set on HR's side; it does not show an empty table as though the papers were missing.
 *
 * `completed` IS NOT COSMETIC. Once HR declares a set complete, HR's own rules refuse a new upload
 * and allow only a replacement of a paper already there. The screen has to know that before the
 * clerk picks a file, or the answer is a 422 they cannot act on.
 */
export interface SecurityEmployeeDocumentsDto {
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  setId: string | null;
  completed: boolean;
  documents: SecurityEmployeeDocumentDto[];
}

/**
 * Filing a paper: multipart, so the fields arrive as strings.
 *
 * The TYPE KEY, not HR's `typeId`. A key is this module's whole vocabulary for a document type —
 * Security never sees HR's catalog ids, and resolving the key is the seam's job on the HR side,
 * which is also where an unknown key becomes a 400 with HR's own message.
 */
export const UploadSecurityEmployeeDocumentSchema = z
  .object({
    typeKey: z.string().trim().min(1).check(utf16Max(100)),
    notes: z.string().trim().check(utf16Max(500)).optional(),
  })
  .strict();
export type UploadSecurityEmployeeDocument = z.infer<typeof UploadSecurityEmployeeDocumentSchema>;
