// Electronic Employee File assembly (Stage 7) — the final stage of the seven-stage recruitment
// workflow and the handoff artifact to the Employee module (BD-008). Once an employee's hiring
// documents are completed, their file is assembled ONCE: it links all applicant history
// (screening, interviews, offer, hiring documents) and opens the Employee Timeline at the hire
// (employee created → hiring documents completed → file opened). After assembly, notes may be
// appended to the timeline; the post-hire employee lifecycle belongs to the Employee module, not
// here. Assembly and notes publish events, notify, and are audited.
//
// I5 — the file keeps NO recruitment history of its own. `hr_recruitment_timeline` is the one
// chronological history of a candidate, so the file's own timeline begins at the hire and the
// recruitment part is READ from the canonical collection at request time (`recruitmentTimeline`
// on the DTO). Two histories can drift; one cannot.
//
// Cross-feature access to the Screening, Interview, Timeline, Employee, and Hiring Documents
// aggregates goes through their barrels only (ADR-003).
import { Types } from 'mongoose';
import {
  HrEmployeeFileEvents,
  HrEmployeeFileTemplates,
  type AddEmployeeFileNote,
  type CreateEmployeeFile,
  type ListEmployeeFilesQuery,
  type Paginated,
  type RecruitmentTimelineEntryDto,
  type RemoveEmployeeFileDocument,
  type UploadEmployeeFileDocument,
} from '@ecms/contracts';
import { BusinessRuleError, ConflictError, ValidationError } from '../../../../shared/errors';
import { scopeSelector, type AuthContext, type ScopeSelector } from '../../../../shared/types';
import { auditService } from '../../../../platform/audit';
import { emit } from '../../../../platform/kernel/event-bus';
import { fileService, type UploadedBinary } from '../../../../platform/files';
import { notificationsService } from '../../../../platform/notifications';
import { screeningService } from '../../recruitment/screening';
import { interviewService } from '../../recruitment/interviews';
import { recruitmentTimelineService, timelineEntryDto } from '../../recruitment/timeline';
import { managersToTell } from '../../reporting-lines';
import { employeeService, type EmployeeDoc } from '../employees';
import { hiringDocumentsService } from '../../recruitment/hiring-documents';
import { employeeFileRepository, type EmployeeFileListFilter } from './employee-file.repository';
import { resolveEmployeeFileCategoryId } from './employee-file.files';
import {
  type EmployeeFileDoc,
  type EmployeeFileDocument,
  type EmployeeFileLinks,
  type EmployeeTimelineEntry,
} from './employee-file.model';

const entityRef = (id: string) => ({ moduleId: 'hr', entityType: 'employeeFile', entityId: id });

/**
 * How much canonical recruitment history the file shows. A candidate's pipeline produces on the
 * order of tens of entries even across several attempts, so this is a safety bound rather than a
 * page — the file shows the whole history and the dedicated timeline endpoint serves anything
 * beyond it.
 */
const RECRUITMENT_TIMELINE_LIMIT = 500;

const milestone = (
  at: Date,
  type: EmployeeTimelineEntry['type'],
  refType: string | null,
  refId: Types.ObjectId | null,
  detail: string | null,
  by: Types.ObjectId | null = null,
): EmployeeTimelineEntry => ({ at, type, refType, refId, detail, by });

class EmployeeFileService {
  /** Fire-and-forget assembly notification to the reporting manager + the assembler. */
  private async notifyCreated(doc: EmployeeFileDoc, employee: EmployeeDoc): Promise<void> {
    const recipients = new Set<string>(await managersToTell(employee));
    if (doc.createdBy !== null) recipients.add(String(doc.createdBy));
    await notificationsService
      .notify({
        template: HrEmployeeFileTemplates.Created,
        to: { userIds: [...recipients] },
        data: { employeeCode: doc.employeeCode },
        entityRef: entityRef(String(doc._id)),
      })
      .catch(() => undefined);
  }

  private payload(doc: EmployeeFileDoc): Record<string, unknown> {
    return {
      employeeFileId: String(doc._id),
      employeeId: String(doc.employeeId),
      employeeCode: doc.employeeCode,
    };
  }

  /**
   * Assemble the Electronic Employee File for an employee whose hiring documents are complete
   * (BD-008). Gathers the full applicant history, builds the initial Employee Timeline, and
   * links every recruitment aggregate. One file per employee.
   */
  async create(ctx: AuthContext, input: CreateEmployeeFile, scope: ScopeSelector): Promise<EmployeeFileDoc> {
    const employee = await employeeService.getById(input.employeeId, scope);

    // Gate: the file is assembled only from a COMPLETED hiring case.
    const hiringDocs = await hiringDocumentsService.findByEmployeeId(input.employeeId);
    if (hiringDocs === null || hiringDocs.status !== 'completed') {
      throw new BusinessRuleError('hiring documents must be completed before assembling the employee file');
    }

    const existing = await employeeFileRepository.findByEmployeeId(input.employeeId);
    if (existing !== null) {
      // Rehire (frozen design F1): a NEW completed hiring case supplements the EXISTING file
      // (same employee number → same file, forever). Same-case re-assembly stays a conflict.
      if (String(existing.links.hiringDocumentsId) !== String(hiringDocs._id)) {
        return this.supplementAfterRehire(ctx, existing, hiringDocs);
      }
      throw new ConflictError('this employee already has an electronic file');
    }

    // Resolve the recruitment records the file LINKS to (a link is not a history — I5). Direct
    // registrations have no recruitment trail, so they simply link nothing.
    const timeline: EmployeeTimelineEntry[] = [];
    let screeningId: Types.ObjectId | null = null;
    let interviewIds: Types.ObjectId[] = [];
    if (employee.applicantId !== null) {
      const applicantId = String(employee.applicantId);
      const screening = await screeningService.findByApplicantId(applicantId);
      const interviews = await interviewService.listByApplicant(applicantId);
      screeningId = screening === null ? null : screening._id;
      interviewIds = interviews.map((i) => i._id);
    }
    timeline.push(milestone(employee.hiredAt, 'employeeCreated', 'employee', employee._id, employee.code));
    if (hiringDocs.completedAt !== null) {
      timeline.push(milestone(hiringDocs.completedAt, 'hiringDocumentsCompleted', 'hiringDocuments', hiringDocs._id, null));
    }
    timeline.push(milestone(new Date(), 'fileOpened', null, null, null, new Types.ObjectId(ctx.userId)));
    timeline.sort((a, b) => a.at.getTime() - b.at.getTime());

    const links: EmployeeFileLinks = {
      applicantId: employee.applicantId,
      jobRequisitionId: employee.jobRequisitionId,
      screeningId,
      interviewIds,
      jobOfferId: employee.jobOfferId,
      hiringDocumentsId: hiringDocs._id,
    };

    // Independent COPIES of every hiring document (HR-spec): each is re-stored as a fresh file
    // under this employee file, so editing/removing a copy never touches the original hiring
    // document. `copiedFromFileId` records the source for traceability.
    const categoryId = await resolveEmployeeFileCategoryId();
    const documents: EmployeeFileDocument[] = [];
    const now = new Date();
    for (const item of hiringDocs.documents) {
      const copy = await fileService.copy(ctx, String(item.fileId), {
        moduleId: 'hr',
        entityType: 'employeeFile',
        entityId: String(employee._id),
        categoryId,
        displayName: item.typeName.en,
        visibility: 'private',
      });
      documents.push({
        _id: new Types.ObjectId(),
        source: 'hiringDocumentCopy',
        name: item.typeName.en,
        fileId: copy._id,
        fileName: copy.originalName,
        copiedFromFileId: item.fileId,
        uploadedBy: new Types.ObjectId(ctx.userId),
        uploadedAt: now,
      });
    }

    const doc = await employeeFileRepository.create(
      {
        employeeId: employee._id,
        employeeCode: employee.code,
        applicantId: employee.applicantId,
        branchId: employee.branchId,
        status: 'active',
        links,
        documents,
        timeline,
      },
      { by: ctx.userId },
    );

    await auditService.record({
      entityRef: entityRef(String(doc._id)),
      action: 'create',
      changes: [{ field: 'employeeCode', old: null, new: employee.code }],
    });
    await emit(HrEmployeeFileEvents.Created, this.payload(doc));
    await this.notifyCreated(doc, employee);
    return doc;
  }

  /**
   * Rehire supplement (frozen design F1): copy the NEW completed hiring case's documents into
   * the EXISTING file (independent copies, as at assembly) and extend the timeline. The file —
   * like the employee number — is permanent across employments.
   */
  private async supplementAfterRehire(
    ctx: AuthContext,
    file: EmployeeFileDoc,
    hiringDocs: { _id: Types.ObjectId; completedAt: Date | null; documents: { fileId: Types.ObjectId; typeName: { en: string } }[] },
  ): Promise<EmployeeFileDoc> {
    const categoryId = await resolveEmployeeFileCategoryId();
    const now = new Date();
    const additions: EmployeeFileDocument[] = [];
    for (const item of hiringDocs.documents) {
      const copy = await fileService.copy(ctx, String(item.fileId), {
        moduleId: 'hr',
        entityType: 'employeeFile',
        entityId: String(file.employeeId),
        categoryId,
        displayName: item.typeName.en,
        visibility: 'private',
      });
      additions.push({
        _id: new Types.ObjectId(),
        source: 'hiringDocumentCopy',
        name: item.typeName.en,
        fileId: copy._id,
        fileName: copy.originalName,
        copiedFromFileId: item.fileId,
        uploadedBy: new Types.ObjectId(ctx.userId),
        uploadedAt: now,
      });
    }
    const timeline = [...file.timeline];
    if (hiringDocs.completedAt !== null) {
      timeline.push(
        milestone(hiringDocs.completedAt, 'hiringDocumentsCompleted', 'hiringDocuments', hiringDocs._id, null),
      );
    }
    const updated = await employeeFileRepository.updateById(
      String(file._id),
      {
        documents: [...file.documents, ...additions],
        timeline,
        links: { ...file.links, hiringDocumentsId: hiringDocs._id },
      },
      { by: ctx.userId, version: file.__v },
    );
    await auditService.record({
      entityRef: entityRef(String(file._id)),
      action: 'update',
      changes: [{ field: 'documents', old: null, new: `+${String(additions.length)}` }],
    });
    return updated;
  }

  /** Unscoped read for the composed profile timeline (Employee module). */
  async findByEmployeeIdSystem(employeeId: string): Promise<EmployeeFileDoc | null> {
    return employeeFileRepository.findByEmployeeId(employeeId);
  }

  /**
   * F1 propagation from the Personnel Actions engine: keep the file's denormalized employee
   * code + branch in sync after a branch transfer / rehire / branch-code change. No-op when
   * the employee has no file yet.
   */
  async syncEmployeeIdentity(employeeId: string, employeeCode: string, branchId: string): Promise<void> {
    const file = await employeeFileRepository.findByEmployeeId(employeeId);
    if (file === null) return;
    if (file.employeeCode === employeeCode && String(file.branchId) === branchId) return;
    await employeeFileRepository.updateById(
      String(file._id),
      { employeeCode, branchId: new Types.ObjectId(branchId) },
      { by: null, version: file.__v },
    );
  }

  async list(query: ListEmployeeFilesQuery, scope: ScopeSelector): Promise<Paginated<EmployeeFileDoc>> {
    return employeeFileRepository.listEmployeeFiles({
      filter: this.toFilter(query),
      page: query.page,
      pageSize: query.pageSize,
      sortBy: query.sortBy,
      sortDir: query.sortDir,
      scope,
    });
  }

  private toFilter(query: ListEmployeeFilesQuery): EmployeeFileListFilter {
    return {
      status: query.status,
      employeeId: query.employeeId,
      applicantId: query.applicantId,
      branchId: query.branchId,
      search: query.search,
    };
  }

  async getById(id: string, scope: ScopeSelector): Promise<EmployeeFileDoc> {
    return employeeFileRepository.getById(id, scope);
  }

  /**
   * I5 — the file's recruitment history, read from `hr_recruitment_timeline` at request time.
   * This is a VIEW of the canonical collection, not a copy: nothing here re-derives milestones
   * from stage records, and nothing is persisted on the file. Superseded entries are included
   * because a retired attempt is still what happened (RW13/A8); the client renders the marker.
   * Empty for a direct registration, which has no recruitment.
   *
   * The read is scoped by `applicant.view` — the permission that guards this history everywhere
   * else — and NOT by the employeeFile permission that let the caller open the file. Reading a
   * file must not widen what someone may see of a candidate's history; a caller without the grant
   * falls back to `own` and sees nothing extra.
   */
  async recruitmentTimelineOf(
    file: EmployeeFileDoc,
    ctx: AuthContext,
  ): Promise<RecruitmentTimelineEntryDto[]> {
    if (file.applicantId === null) return [];
    const entries = await recruitmentTimelineService.listForApplicant(
      String(file.applicantId),
      { includeSuperseded: true },
      RECRUITMENT_TIMELINE_LIMIT,
      scopeSelector(ctx, 'applicant.view'),
    );
    return entries.map(timelineEntryDto);
  }

  /** Append a free-form note to the Employee Timeline (keeps the timeline growable). */
  async addNote(ctx: AuthContext, id: string, input: AddEmployeeFileNote, scope: ScopeSelector): Promise<EmployeeFileDoc> {
    const before = await employeeFileRepository.getById(id, scope);
    const entry = milestone(new Date(), 'note', null, null, input.note, new Types.ObjectId(ctx.userId));
    const updated = await employeeFileRepository.updateById(
      id,
      { timeline: [...before.timeline, entry] },
      { by: ctx.userId, version: input.version, scope },
    );
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: [{ field: 'timeline', old: before.timeline.length, new: updated.timeline.length }],
    });
    await emit(HrEmployeeFileEvents.NoteAdded, this.payload(updated));
    return updated;
  }

  /**
   * Upload an additional CUSTOM document (a fresh file, not a copy) into the Employee File with a
   * user-defined name. Independent of the hiring documents entirely.
   */
  async uploadDocument(
    ctx: AuthContext,
    id: string,
    meta: UploadEmployeeFileDocument,
    binary: UploadedBinary,
    scope: ScopeSelector,
  ): Promise<EmployeeFileDoc> {
    const before = await employeeFileRepository.getById(id, scope);
    const categoryId = await resolveEmployeeFileCategoryId();
    const file = await fileService.upload(
      ctx,
      {
        moduleId: 'hr',
        entityType: 'employeeFile',
        entityId: id,
        categoryId,
        displayName: meta.name,
        visibility: 'private',
        tags: [],
      },
      binary,
    );
    const entry: EmployeeFileDocument = {
      _id: new Types.ObjectId(),
      source: 'custom',
      name: meta.name,
      fileId: file._id,
      fileName: file.originalName,
      copiedFromFileId: null,
      uploadedBy: new Types.ObjectId(ctx.userId),
      uploadedAt: new Date(),
    };
    const updated = await employeeFileRepository.updateById(
      id,
      { documents: [...before.documents, entry] },
      { by: ctx.userId, version: meta.version, scope },
    );
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: [{ field: 'document', old: null, new: `custom:${meta.name}` }],
    });
    return updated;
  }

  /**
   * Remove a document from the Employee File. Only this file's independent copy/upload is deleted —
   * the original hiring document (`copiedFromFileId`) is never touched.
   */
  async removeDocument(
    ctx: AuthContext,
    id: string,
    documentId: string,
    meta: RemoveEmployeeFileDocument,
    scope: ScopeSelector,
  ): Promise<EmployeeFileDoc> {
    const before = await employeeFileRepository.getById(id, scope);
    const doc = before.documents.find((d) => String(d._id) === documentId);
    if (doc === undefined) {
      throw new ValidationError([{ field: 'documentId', code: 'INVALID', message: 'no such document in this file' }]);
    }
    const updated = await employeeFileRepository.updateById(
      id,
      { documents: before.documents.filter((d) => String(d._id) !== documentId) },
      { by: ctx.userId, version: meta.version, scope },
    );
    // Soft-delete this file's own copy/upload only (never the source hiring document).
    await fileService.softDelete(ctx, String(doc.fileId)).catch(() => undefined);
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: [{ field: 'document', old: `${doc.source}:${doc.name}`, new: null }],
    });
    return updated;
  }
}

export const employeeFileService = new EmployeeFileService();
