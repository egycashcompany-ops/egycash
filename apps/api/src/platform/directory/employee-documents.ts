// Where HR ANSWERS about an employee's hiring documents, and where another department FILES one
// (SEC-4, security-module-design §2.2, owner decision D2 of 2026-11-30).
//
// «مستندات التعيين» live in `hr_hiring_documents`, and the owner's decision is that the security
// file shows those same papers rather than a second copy of them. Security may not import HR
// (ADR-003), so HR registers closures here at boot and Security reads and writes through them —
// the same inversion `registerEmployeeLookup` and `registerWeaponLicenceLookup` already use, run
// once in each direction.
//
// THIS IS THE FIRST SEAM ON THIS PLATFORM THROUGH WHICH ONE MODULE PERFORMS A WRITE INSIDE
// ANOTHER, and it is worth being explicit about why that is sound rather than novel:
//
//   · the closure is handed the CALLER'S `AuthContext`, exactly as a `FileEntityAuthorizer` is.
//     "A module closure that decides with the caller's context" is an established shape here;
//   · HR enforces every one of its own invariants INSIDE the closure — which types this job
//     collects, one file per type, no new upload after a set is completed, optimistic concurrency,
//     the audit entry, the domain event, the file version. Security supplies bytes and a type key
//     and is told what happened. A Security grant opens a SCREEN, never HR's rules;
//   · HR's refusals cross the seam with their status intact — an unknown type is still a 400, a
//     duplicate still a 409, a completed set still a 422. A seam that flattened a module's
//     refusals into a 500 would be the failure mode worth fearing, so it does not catch them.
//
// FAIL-CLOSED, and `null` rather than an empty set. A deployment with no HR module cannot answer
// "which papers does this employee owe", and the difference between «no papers on file» and «we
// cannot ask» matters on a screen a clerk uses to chase a packet: the first reads as a gap to
// fill, the second is broken infrastructure. The consumer decides what to do with `null`; this
// file refuses to invent an answer in either direction.
import { type AuthContext } from '../../shared/types';
import { type UploadedBinary } from '../files/file.service';

/** One document type on an employee's file, with whatever has been filed against it. */
export interface EmployeeDocumentItem {
  typeKey: string;
  typeName: { ar: string; en: string };
  required: boolean;
  file: {
    fileId: string;
    fileName: string;
    fileVersion: number;
    notes: string | null;
    uploadedAt: Date;
  } | null;
}

/**
 * An employee's whole set.
 *
 * `setId` is null when HR has never opened one — true of everybody registered directly rather than
 * through recruitment, which is most of the workforce the import brought across. The applicable
 * TYPES are still listed in that case, because «ناقص ومطلوب» is the answer the screen needs and it
 * does not depend on a set existing yet.
 *
 * `completed` is HR's own flag and it changes what a write may do: a completed set refuses a new
 * upload and allows only the replacement of a paper already there.
 */
export interface EmployeeDocumentSet {
  setId: string | null;
  completed: boolean;
  items: EmployeeDocumentItem[];
}

/** What a consumer asks for when it files a paper. */
export interface EmployeeDocumentUpload {
  ctx: AuthContext;
  employeeId: string;
  /** HR's stable key for the type — never its catalog id, which is HR's own vocabulary. */
  typeKey: string;
  binary: UploadedBinary;
  notes?: string;
}

export interface EmployeeDocumentsProvider {
  list: (employeeId: string) => Promise<EmployeeDocumentSet>;
  /**
   * File a paper and answer with the set as it now stands.
   *
   * The whole set rather than the one item: the caller re-renders from it anyway, and the set
   * carries the state the next write depends on (`setId` once HR has opened one, `completed`).
   * One round trip instead of two, and no window where the screen holds a stale `completed`.
   */
  upload: (input: EmployeeDocumentUpload) => Promise<EmployeeDocumentSet>;
}

let provider: EmployeeDocumentsProvider | null = null;

/** HR registers at boot. One provider; the last registration wins, as every seam here does. */
export const registerEmployeeDocumentsProvider = (next: EmployeeDocumentsProvider): void => {
  provider = next;
};

/** Whether this deployment can answer about hiring documents at all. */
export const hasEmployeeDocumentsProvider = (): boolean => provider !== null;

/** The employee's set, or null when no module has registered a provider. */
export const getEmployeeDocuments = async (
  employeeId: string,
): Promise<EmployeeDocumentSet | null> => (provider === null ? null : provider.list(employeeId));

/**
 * File a paper, or null when no module has registered a provider.
 *
 * Null and not a throw: the platform does not own the vocabulary for "this feature is not deployed
 * here", and the consumer is the one that knows which status its own API contract gives that. What
 * it must not do is answer as though the file had been stored.
 */
export const uploadEmployeeDocument = async (
  input: EmployeeDocumentUpload,
): Promise<EmployeeDocumentSet | null> => (provider === null ? null : provider.upload(input));

/** Test-only: forget the registration, so one spec's fake cannot leak into the next. */
export const clearEmployeeDocumentsProvider = (): void => {
  provider = null;
};
