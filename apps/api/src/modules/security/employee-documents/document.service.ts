// «مستندات الموظف» on the security file (SEC-4, security-module-design §2.2, owner decision D2).
//
// NO COLLECTION OF ITS OWN, and that is the slice. The owner was asked on 2026-11-30 whether the
// security file should collect its own copies of «مستندات التعيين» and said no: these are the same
// papers HR already gathers on hiring, and a department that keeps a second copy of a paper ends
// up holding the stale one. So this service owns no model, no repository and no migration — it
// reads HR's set through the platform seam and files a missing paper back through it.
//
// WHAT THIS SERVICE DOES OWN is the two questions HR cannot answer for it:
//
//   1. MAY THIS CALLER see or write this person's papers? Branch-scoped on the branch HR places
//      them in, by this module's own grant, exactly as the registers are (`mayActForBranch`);
//   2. WHAT DOES «we cannot ask» LOOK LIKE to the client? A deployment with no HR module cannot
//      say which papers a guard owes, and an empty table would read as «he owes none» — the one
//      answer that is actively misleading on a screen used to chase a packet. So it is a 503,
//      not an empty list.
import {
  type SecurityEmployeeDocumentsDto,
  type UploadSecurityEmployeeDocument,
} from '@ecms/contracts';
import { auditService } from '../../../platform/audit';
import {
  getDirectoryEmployee,
  getEmployeeDocuments,
  uploadEmployeeDocument,
  type DirectoryEmployee,
  type EmployeeDocumentSet,
} from '../../../platform/directory';
import { type UploadedBinary } from '../../../platform/files';
import { publishAuditedChange } from '../../../platform/realtime';
import { ForbiddenError, IntegrationError, ValidationError } from '../../../shared/errors';
import { type AuthContext } from '../../../shared/types';
import { mayActForBranch } from '../shared/branch-scope';

const entityRef = (employeeId: string) => ({
  moduleId: 'security',
  entityType: 'securityEmployeeDocument',
  entityId: employeeId,
});

const DOCUMENT_VIEW = 'employeeDocument.view';
const DOCUMENT_UPLOAD = 'employeeDocument.upload';

/** The person whose file this is — 400 for an id that names nobody, as the registers answer. */
const requireEmployee = async (employeeId: string): Promise<DirectoryEmployee> => {
  const person = await getDirectoryEmployee(employeeId);
  if (person === null) {
    throw new ValidationError([
      { field: 'employeeId', code: 'UNKNOWN', message: `employee ${employeeId} not found` },
    ]);
  }
  return person;
};

/**
 * The caller's grant must reach the branch HR places this person in.
 *
 * The SAME test for the read as for the write, on each grant: the papers on a guard's file are
 * «بيانات الموظفين الأمنية» and a branch clerk has no business reading another branch's packet.
 */
const requireReach = (ctx: AuthContext, grant: string, person: DirectoryEmployee): void => {
  if (!mayActForBranch(ctx, grant, person.branchId)) {
    throw new ForbiddenError(`${grant} does not reach this employee`);
  }
};

const toDto = (
  person: DirectoryEmployee,
  set: EmployeeDocumentSet,
): SecurityEmployeeDocumentsDto => ({
  employeeId: person.employeeId,
  employeeCode: person.code,
  employeeName: person.fullNameAr,
  setId: set.setId,
  completed: set.completed,
  documents: set.items.map((item) => ({
    typeKey: item.typeKey,
    typeName: item.typeName,
    required: item.required,
    file:
      item.file === null
        ? null
        : {
            fileId: item.file.fileId,
            fileName: item.file.fileName,
            fileVersion: item.file.fileVersion,
            notes: item.file.notes,
            uploadedAt: item.file.uploadedAt.toISOString(),
          },
  })),
});

class SecurityEmployeeDocumentsService {
  /** The employee's papers, every applicable type listed — filed or still outstanding. */
  async forEmployee(ctx: AuthContext, employeeId: string): Promise<SecurityEmployeeDocumentsDto> {
    const person = await requireEmployee(employeeId);
    requireReach(ctx, DOCUMENT_VIEW, person);
    const set = await getEmployeeDocuments(employeeId);
    if (set === null) {
      // No provider: this deployment has no module that owns hiring documents. See the header —
      // «we cannot ask» is not «he owes nothing», and only one of the two is safe to show.
      throw new IntegrationError('hiring documents are not available on this deployment');
    }
    return toDto(person, set);
  }

  /**
   * File one missing paper.
   *
   * EVERY HR RULE IS HR'S, enforced inside the seam and surfaced here with its status intact: an
   * unknown type is a 400, a type already filed a 409 («استبدالها شغل الموارد البشرية»), a set HR
   * has declared complete a 422. This module adds exactly one rule of its own, above — the branch.
   *
   * The audit entry is this module's own. HR audits its collection; what belongs on the security
   * trail is that a security clerk filed a paper on somebody's security file, which is the record
   * that answers «مين رفع دى؟» from this side.
   */
  async upload(
    ctx: AuthContext,
    employeeId: string,
    input: UploadSecurityEmployeeDocument,
    binary: UploadedBinary,
  ): Promise<SecurityEmployeeDocumentsDto> {
    const person = await requireEmployee(employeeId);
    requireReach(ctx, DOCUMENT_UPLOAD, person);
    const set = await uploadEmployeeDocument({
      ctx,
      employeeId,
      typeKey: input.typeKey,
      binary,
      ...(input.notes === undefined ? {} : { notes: input.notes }),
    });
    if (set === null) {
      throw new IntegrationError('hiring documents are not available on this deployment');
    }
    await auditService.record({
      entityRef: entityRef(employeeId),
      action: 'update',
      changes: [{ field: 'document', old: null, new: input.typeKey }],
    });
    // The folder refreshes on whatever other desk has it open, in this person's branch and
    // company-wide — a second clerk must not still be told the paper is missing.
    publishAuditedChange({
      entityRef: entityRef(employeeId),
      action: 'update',
      at: new Date().toISOString(),
      ...(person.branchId === null ? {} : { branchId: person.branchId }),
    });
    return toDto(person, set);
  }
}

export const securityEmployeeDocumentsService = new SecurityEmployeeDocumentsService();
