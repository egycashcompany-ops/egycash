// Where HR answers another department about «مستندات التعيين» (SEC-4, security-module-design §2.2,
// owner decision D2 of 2026-11-30).
//
// The Security module's attachments screen shows the papers HR already collects rather than a
// second copy of them, and Security may not import this module (ADR-003). So this file registers
// closures on the platform seam and HR stays the only writer of its own collection.
//
// EVERY INVARIANT STAYS HERE, inside the closures: which types this employee's job collects, one
// file per type, nothing new after a set is completed, the optimistic-concurrency check, the audit
// entry, the domain event, the file version. The consumer supplies bytes and a type key. A grant
// in another module opens a SCREEN; it never opens a hole in these rules.
//
// FILING IS NARROWER THAN HR'S OWN SCREEN, deliberately. A consumer may file a paper into an EMPTY
// slot and nothing else: `uploadDocument` already refuses a type that is filled (409) and a set
// that is completed (422), so overwriting a paper HR filed is not reachable from here at all. No
// owner decision authorises a second department replacing HR's documents, and «صوّر الناقص» is
// the whole purpose of the screen that reads this. If that ever needs to change it needs a
// permission of its own, not a wider closure.
import { Types } from 'mongoose';
import {
  registerEmployeeDocumentsProvider,
  type EmployeeDocumentItem,
  type EmployeeDocumentSet,
  type EmployeeDocumentUpload,
} from '../../../../platform/directory';
import { ValidationError } from '../../../../shared/errors';
import { type AuthContext, type ScopeSelector } from '../../../../shared/types';
import { employeeRepository } from '../../employee-management/employees/employee.repository';
import { collectsFor } from './hiring-document-type.model';
import { hiringDocumentTypeRepository } from './hiring-document-type.repository';
import { type HiringDocumentsDoc } from './hiring-documents.model';
import { hiringDocumentsRepository } from './hiring-documents.repository';
import { hiringDocumentsService } from './hiring-documents.service';

/**
 * HR's reads and writes here run at ORGANIZATION scope, and that is a deliberate statement.
 *
 * The branch decision was already made, by the consuming module, against the consumer's OWN grant
 * before it ever called the seam. Scoping again here would ask a different question — does this
 * Security clerk hold an HR key in that branch — whose answer is no, by design: they hold no HR
 * key at all. A second scope check would therefore refuse every call, and the screen D2 asked for
 * could not exist.
 */
const organizationScope = (ctx: AuthContext): ScopeSelector => ({
  scope: 'organization',
  userId: ctx.userId,
  branchId: null,
  departmentId: null,
  sectionId: null,
});

/**
 * The employee's set as the seam describes it: a row per type their job collects, with the file on
 * it or null.
 *
 * The TYPES come first and the files are matched onto them, not the other way round. A list built
 * from what was uploaded can only say «ما الموجود»; the question a clerk chasing a packet has is
 * «ما الناقص», and that needs the types the job collects whether or not anything is filed yet.
 */
const describe = async (
  employeeId: string,
  set: HiringDocumentsDoc | null,
): Promise<EmployeeDocumentSet> => {
  const types = await hiringDocumentTypeRepository.listActive();
  const [employee] = Types.ObjectId.isValid(employeeId)
    ? await employeeRepository.findByIdsSystem([employeeId])
    : [];
  const job = employee === undefined ? null : String(employee.employment.jobTitleId);
  const filed = new Map((set?.documents ?? []).map((doc) => [doc.typeKey, doc]));
  const items: EmployeeDocumentItem[] = types
    .filter((type) => collectsFor(type, job))
    .map((type) => {
      const doc = filed.get(type.key);
      return {
        typeKey: type.key,
        typeName: type.name,
        required: type.required,
        file:
          doc === undefined
            ? null
            : {
                fileId: String(doc.fileId),
                fileName: doc.fileName,
                fileVersion: doc.fileVersion,
                notes: doc.notes,
                uploadedAt: doc.uploadedAt,
              },
      };
    });
  return {
    setId: set === null ? null : String(set._id),
    completed: set?.status === 'completed',
    items,
  };
};

/** Register at module load, as HR registers its directory lookups. */
export const registerEmployeeDocumentsSeam = (): void => {
  registerEmployeeDocumentsProvider({
    list: async (employeeId) => {
      if (!Types.ObjectId.isValid(employeeId)) return describe(employeeId, null);
      return describe(employeeId, await hiringDocumentsRepository.findByEmployeeId(employeeId));
    },

    upload: async ({ ctx, employeeId, typeKey, binary, notes }: EmployeeDocumentUpload) => {
      const scope = organizationScope(ctx);
      // The KEY is the consumer's whole vocabulary for a type; resolving it is this side's job, and
      // an unknown or retired key becomes HR's own 400 rather than a key the consumer must guess.
      const type = await hiringDocumentTypeRepository.findByKey(typeKey);
      if (type === null || type.active !== true) {
        throw new ValidationError([
          { field: 'typeKey', code: 'INVALID', message: 'unknown or inactive document type' },
        ]);
      }
      // Most of the workforce was registered directly rather than through recruitment and has no
      // set at all, so filing the first paper has to open one. `openFor` is HR's own affordance for
      // exactly that — HR deciding, not the consumer reaching around it.
      const set = await hiringDocumentsService.openFor(ctx, employeeId, scope);
      // The version is read immediately before the write and `uploadDocument` re-checks it
      // atomically, so the window is milliseconds and a 409 out of here means a genuinely
      // concurrent filing — which the consumer should show as «أعد المحاولة», not swallow.
      const updated = await hiringDocumentsService.uploadDocument(
        ctx,
        String(set._id),
        {
          typeId: String(type._id),
          version: set.__v,
          ...(notes === undefined ? {} : { notes }),
        },
        binary,
        scope,
      );
      return describe(employeeId, updated);
    },
  });
};
