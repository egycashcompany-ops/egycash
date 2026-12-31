// Handing documents in, replacing them, and HR ruling on them.
//
// The service does three jobs and delegates the fourth: it asks the CATALOGUE what this candidate
// owes, asks the RULES what may happen, asks the FILES service to hold the bytes, and lets the
// REPOSITORY state the condition in the same write that changes things. What is deliberately not
// here is a read-then-check-then-write anywhere on the mutation paths — see the repository.
import { Types } from 'mongoose';
import {
  APPLICANT_DOCUMENT_REVIEW_STATUSES,
  HrApplicantDocumentEvents,
  NATIONAL_ID_CARD_AUTO_FIX_NOTE,
  NATIONAL_ID_CARD_SIDES,
  nationalIdCardTag,
  type EditNationalIdCard,
  type NationalIdCardAutoFixDto,
  type NationalIdCardHistoryDto,
  type NationalIdCardSide,
  type ApplicantDocumentDto,
  type ApplicantDocumentReviewStatus,
  type ApplicantDocumentSetDto,
  type ApplicantDocumentSlotDto,
  type ReviewApplicantDocument,
  type SwapNationalIdCardSides,
  type UploadApplicantDocument,
} from '@ecms/contracts';
import { emit } from '../../../../platform/kernel/event-bus';
import { auditService } from '../../../../platform/audit';
import { fileService, type FileDoc, type UploadedBinary } from '../../../../platform/files';
import { jobTitleService } from '../../../../platform/organization';
import { userService } from '../../../../platform/users';
import {
  BusinessRuleError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../../../../shared/errors';
import { type AuthContext } from '../../../../shared/types';
import { applicantService, autoFixCardFile, queueCardAutoFix } from '../applicants';
// I5 — what happens to a candidate's FILE belongs on the candidate's history, not only in the
// audit trail: the audit answers «who touched this record», the timeline answers «what happened to
// this person», and HR reading a file wants the second one.
import { recruitmentTimelineService } from '../timeline';
import { type ApplicantDoc } from '../applicants/applicant.model';
import {
  isComplete,
  licenseClassProblem,
  mayReplace,
  missingFor,
  pendingReviewCount,
  typesFor,
  type DocumentTypeFacts,
} from './applicant-document-rules';
import { applicantDocumentRepository } from './applicant-document.repository';
import { applicantDocumentTypeService } from './applicant-document-type.service';
import { type ApplicantDocumentTypeDoc } from './applicant-document-type.model';
import { type ApplicantDocumentSetDoc } from './applicant-document.model';
import {
  APPLICANT_DOCUMENT_ENTITY_TYPE,
  hrFilingContext,
  resolveApplicantDocsCategoryId,
} from './applicant-document.files';
import { resolveNationalIdCardCategoryId } from '../applicants/national-id-card.files';

const entityRef = (applicantId: string) => ({
  moduleId: 'hr',
  entityType: APPLICANT_DOCUMENT_ENTITY_TYPE,
  entityId: applicantId,
});

const CARD_SIDE_AR: Record<NationalIdCardSide, string> = {
  front: 'الوجه',
  back: 'الظهر',
  portrait: 'الصورة الشخصية',
};

/**
 * One filed version of one side, for the applicant's timeline. The version's own id is part of it:
 * a side's version number comes round again once the front and the back have traded places, and a
 * repeated key would drop the second entry without a word.
 */
const cardVersionKey = (side: NationalIdCardSide, file: FileDoc): string =>
  `${nationalIdCardTag(side)}:v${String(file.fileVersion)}:${String(file._id)}`;

/** What a filed card image is called: whose it is, and which side it shows. */
const cardFileName = (applicant: ApplicantDoc, side: NationalIdCardSide): string =>
  `${applicant.fullNameAr} — بطاقة الرقم القومي (${CARD_SIDE_AR[side]})`;

/** Is this a picture of that side of this applicant's card? */
const isCardSide = (file: FileDoc, applicantId: string, side: NationalIdCardSide): boolean =>
  file.entityRef.moduleId === 'hr' &&
  file.entityRef.entityType === 'applicant' &&
  file.entityRef.entityId === applicantId &&
  file.tags.includes(nationalIdCardTag(side));

/** The side of this applicant's card a picture is filed on; undefined when it is none of theirs. */
const cardSideOf = (file: FileDoc, applicantId: string): NationalIdCardSide | undefined =>
  NATIONAL_ID_CARD_SIDES.find((side) => isCardSide(file, applicantId, side));

const factsOf = (doc: ApplicantDocumentTypeDoc): DocumentTypeFacts => ({
  id: String(doc._id),
  key: doc.key,
  applicability: doc.applicability,
  required: doc.required,
  licenseClassRequired: doc.licenseClassRequired,
  order: doc.order,
  active: doc.active,
});

const slotDto = (
  type: DocumentTypeFacts,
  name: ApplicantDocumentTypeDoc['name'],
): ApplicantDocumentSlotDto => ({
  typeId: type.id,
  typeKey: type.key,
  typeName: name,
  required: type.required,
  licenseClassRequired: type.licenseClassRequired,
  order: type.order,
});

/** The statuses a candidate may still overwrite — derived from the rule, never restated. */
const REPLACEABLE: ApplicantDocumentReviewStatus[] = APPLICANT_DOCUMENT_REVIEW_STATUSES.filter(
  (status) => mayReplace(status),
);

class ApplicantDocumentService {
  /**
   * Is this candidate applying to DRIVE? (D-APP-5)
   *
   * Read off the seat, not the person: the job title's `requiresDrivingTest`, exactly as the
   * evaluation-phase materializer already asks it. A candidate who has not typed a licence into
   * their form is still applying to drive, and a missing or deleted title means "no", which is the
   * answer that asks for less rather than more.
   */
  private async isDriver(applicant: ApplicantDoc): Promise<boolean> {
    const jobTitleId = applicant.placement?.jobTitleId ?? null;
    if (jobTitleId === null) return false;
    const jobTitle = await jobTitleService.getById(String(jobTitleId)).catch(() => null);
    return jobTitle?.requiresDrivingTest ?? false;
  }

  /**
   * The catalogue rows asked of this candidate, with their names, ordered.
   *
   * `catalogue` is a parameter so a LIST can read the five rows once instead of once per candidate
   * on the page. Optional rather than required because every single-candidate caller would
   * otherwise have to fetch it just to hand it back.
   */
  private async askedOf(
    applicant: ApplicantDoc,
    catalogue?: ApplicantDocumentTypeDoc[],
  ): Promise<{ facts: DocumentTypeFacts; name: ApplicantDocumentTypeDoc['name'] }[]> {
    const [rows, isDriver] = await Promise.all([
      catalogue === undefined ? applicantDocumentTypeService.all() : Promise.resolve(catalogue),
      this.isDriver(applicant),
    ]);
    const byId = new Map(rows.map((row) => [String(row._id), row]));
    return typesFor(rows.map(factsOf), isDriver).map((facts) => {
      const row = byId.get(facts.id);
      if (row === undefined) throw new NotFoundError();
      return { facts, name: row.name };
    });
  }

  /** The whole picture for one candidate — what they owe, what they handed in, where it stands. */
  async setFor(applicantId: string): Promise<ApplicantDocumentSetDto> {
    const applicant = await applicantService.findByIdSystem(applicantId);
    if (applicant === null) throw new NotFoundError();
    const asked = await this.askedOf(applicant);
    const set = await applicantDocumentRepository.ensureFor(
      applicantId,
      applicant.code,
      applicant.fullNameAr,
    );
    return this.toDto(set, asked);
  }

  private toDto(
    set: ApplicantDocumentSetDoc,
    asked: { facts: DocumentTypeFacts; name: ApplicantDocumentTypeDoc['name'] }[],
  ): ApplicantDocumentSetDto {
    const handedIn = set.documents.map((doc) => ({
      typeId: String(doc.typeId),
      status: doc.status,
    }));
    const facts = asked.map((entry) => entry.facts);
    const nameById = new Map(asked.map((entry) => [entry.facts.id, entry.name]));
    const documents: ApplicantDocumentDto[] = set.documents.map((doc) => ({
      typeId: String(doc.typeId),
      typeKey: doc.typeKey,
      typeName: doc.typeName,
      required: doc.required,
      status: doc.status,
      fileId: String(doc.fileId),
      fileName: doc.fileName,
      fileVersion: doc.fileVersion,
      licenseClass: doc.licenseClass,
      uploadedAt: doc.uploadedAt.toISOString(),
      reviewedAt: doc.reviewedAt === null ? null : doc.reviewedAt.toISOString(),
      reviewNote: doc.reviewNote,
      mayReplace: mayReplace(doc.status),
    }));
    return {
      id: String(set._id),
      applicantId: String(set.applicantId),
      applicantCode: set.applicantCode,
      applicantName: set.applicantName,
      documents,
      missing: missingFor(facts, handedIn).map((type) => {
        const name = nameById.get(type.id);
        if (name === undefined) throw new NotFoundError();
        return slotDto(type, name);
      }),
      complete: isComplete(facts, handedIn),
      pendingReview: pendingReviewCount(handedIn),
      createdAt: set.createdAt.toISOString(),
      updatedAt: set.updatedAt.toISOString(),
    };
  }

  /**
   * Hand a document in, or hand a better one in.
   *
   * ONE ENTRY POINT for both, because from where the candidate stands they are one act: they are
   * putting a file in a slot. Which of the two writes runs is decided by whether the slot is
   * already filled, and BOTH of those writes name the state they need — so two tabs racing each
   * other end with one file in the slot and one honest refusal, never with a lost document.
   */
  async submit(
    ctx: AuthContext,
    applicantId: string,
    meta: UploadApplicantDocument,
    binary: UploadedBinary,
  ): Promise<ApplicantDocumentSetDto> {
    const applicant = await applicantService.findByIdSystem(applicantId);
    if (applicant === null) throw new NotFoundError();
    const asked = await this.askedOf(applicant);
    const target = asked.find((entry) => entry.facts.id === meta.typeId);
    // A type this candidate is NOT asked for is refused the same way an unknown one is. Somebody
    // who is not applying to drive has no professional-licence slot at all, and inventing one for
    // them would put a document on their file that nobody asked for and nobody will review.
    if (target === undefined) {
      throw new ValidationError([
        {
          field: 'typeId',
          code: 'INVALID',
          message: 'this document is not asked of this applicant',
        },
      ]);
    }
    const problem = licenseClassProblem(target.facts, meta.licenseClass);
    if (problem !== null) {
      throw new ValidationError([
        {
          field: 'licenseClass',
          code: 'INVALID',
          message:
            problem === 'missing'
              ? 'a professional driving licence must state its class — first or second'
              : 'this document has no licence class',
        },
      ]);
    }

    const set = await applicantDocumentRepository.ensureFor(
      applicantId,
      applicant.code,
      applicant.fullNameAr,
    );
    const existing = set.documents.find((doc) => String(doc.typeId) === meta.typeId) ?? null;
    if (existing !== null && !mayReplace(existing.status)) {
      throw new BusinessRuleError(
        'this document was already accepted and can no longer be replaced',
      );
    }

    const categoryId = await resolveApplicantDocsCategoryId();
    const licenseClass = meta.licenseClass ?? null;

    if (existing === null) {
      const file = await fileService.upload(
        ctx,
        {
          moduleId: 'hr',
          entityType: APPLICANT_DOCUMENT_ENTITY_TYPE,
          entityId: applicantId,
          categoryId,
          displayName: target.name.ar,
          visibility: 'private',
          tags: [],
        },
        binary,
      );
      const added = await applicantDocumentRepository.addDocument(applicantId, {
        typeId: new Types.ObjectId(meta.typeId),
        typeKey: target.facts.key,
        typeName: target.name,
        required: target.facts.required,
        status: 'pending',
        fileId: file._id,
        fileName: file.originalName,
        fileVersion: file.fileVersion,
        licenseClass,
        uploadedAt: new Date(),
        reviewedBy: null,
        reviewedAt: null,
        reviewNote: null,
      });
      // Null means another request filled the slot between the read and this write. The rule is
      // "one document per slot", so the loser is told to try again rather than being handed a
      // second row that would make the slot ambiguous forever.
      if (added === null)
        throw new ConflictError('this document was just uploaded — reload and replace it');
      await auditService.record({
        entityRef: entityRef(applicantId),
        action: 'create',
        changes: [{ field: 'document', old: null, new: target.facts.key }],
      });
      await emit(HrApplicantDocumentEvents.Uploaded, {
        applicantId,
        applicantCode: applicant.code,
        typeKey: target.facts.key,
      });
      // The candidate's own act, through the portal — `submit` has no other caller.
      await recruitmentTimelineService.recordFileEvent({
        applicantId,
        applicantCode: applicant.code,
        branchId: applicant.branchId,
        actorUserId: ctx.userId,
        actorKind: 'candidate',
        type: 'documentUploaded',
        subject: { key: target.facts.key, name: target.name },
        discriminator: `${target.facts.key}:v${String(file.fileVersion)}`,
        metadata: { fileName: file.originalName, fileVersion: file.fileVersion },
      });
      return this.toDto(added, asked);
    }

    // `fileService.replace` keeps every prior version, so a candidate who improves a photograph
    // never destroys what the company already had.
    const file = await fileService.replace(ctx, String(existing.fileId), binary);
    const replaced = await applicantDocumentRepository.replaceDocument(
      applicantId,
      meta.typeId,
      REPLACEABLE,
      {
        fileId: file._id,
        fileName: file.originalName,
        fileVersion: file.fileVersion,
        licenseClass,
        uploadedAt: new Date(),
      },
    );
    if (replaced === null) {
      throw new BusinessRuleError('this document was decided while you were uploading — reload it');
    }
    await auditService.record({
      entityRef: entityRef(applicantId),
      action: 'update',
      changes: [
        {
          field: 'document',
          old: `${existing.typeKey}:v${String(existing.fileVersion)}`,
          new: `${existing.typeKey}:v${String(file.fileVersion)}`,
        },
      ],
    });
    await emit(HrApplicantDocumentEvents.Replaced, {
      applicantId,
      applicantCode: applicant.code,
      typeKey: target.facts.key,
    });
    await recruitmentTimelineService.recordFileEvent({
      applicantId,
      applicantCode: applicant.code,
      branchId: applicant.branchId,
      actorUserId: ctx.userId,
      actorKind: 'candidate',
      type: 'documentReplaced',
      subject: { key: target.facts.key, name: target.name },
      discriminator: `${target.facts.key}:v${String(file.fileVersion)}`,
      metadata: {
        fileName: file.originalName,
        fromVersion: existing.fileVersion,
        toVersion: file.fileVersion,
      },
    });
    return this.toDto(replaced, asked);
  }

  /** HR rules on one slot. Only what is still waiting, and only once. */
  async review(
    ctx: AuthContext,
    applicantId: string,
    typeId: string,
    input: ReviewApplicantDocument,
  ): Promise<ApplicantDocumentSetDto> {
    const applicant = await applicantService.findByIdSystem(applicantId);
    if (applicant === null) throw new NotFoundError();
    const asked = await this.askedOf(applicant);
    const note = (input.note ?? '').trim();
    const reviewed = await applicantDocumentRepository.reviewDocument(applicantId, typeId, {
      status: input.outcome,
      reviewedBy: ctx.userId,
      reviewedAt: new Date(),
      reviewNote: note === '' ? null : note,
    });
    // Null covers both "no such slot" and "somebody already ruled on it", and they are the same
    // answer to the reviewer: what you were looking at is not what is there now.
    if (reviewed === null) {
      throw new ConflictError('this document is no longer waiting for a decision');
    }
    const slot = reviewed.documents.find((doc) => String(doc.typeId) === typeId);
    await auditService.record({
      entityRef: entityRef(applicantId),
      action: 'update',
      changes: [
        { field: 'review', old: 'pending', new: input.outcome },
        { field: 'typeKey', old: null, new: slot?.typeKey ?? typeId },
      ],
    });
    await emit(HrApplicantDocumentEvents.Reviewed, {
      applicantId,
      applicantCode: applicant.code,
      typeKey: slot?.typeKey ?? '',
    });
    await recruitmentTimelineService.recordFileEvent({
      applicantId,
      applicantCode: applicant.code,
      branchId: applicant.branchId,
      actorUserId: ctx.userId,
      actorKind: 'user',
      type: 'documentReviewed',
      subject: { key: slot?.typeKey ?? typeId, name: slot?.typeName ?? null },
      note: note === '' ? null : note,
      discriminator: `${slot?.typeKey ?? typeId}:${input.outcome}:v${String(slot?.fileVersion ?? 0)}`,
      metadata: { outcome: input.outcome, fileVersion: slot?.fileVersion ?? null },
    });
    const dto = this.toDto(reviewed, asked);
    if (dto.complete && dto.pendingReview === 0) {
      await emit(HrApplicantDocumentEvents.SetCompleted, {
        applicantId,
        applicantCode: applicant.code,
        typeKey: '',
      });
    }
    return dto;
  }

  // ── HR fixing a candidate's folder ──────────────────────────────────────────

  /**
   * HR puts a file into a slot: a clearer photo of a paper the candidate sent blurred, or one they
   * handed over in person. Any slot the candidate is asked for, whatever its status; the old file
   * is kept as an earlier version, and the slot is accepted — the reviewer filed it themselves.
   */
  async staffPut(
    ctx: AuthContext,
    applicantId: string,
    typeId: string,
    binary: UploadedBinary,
    licenseClassIn?: UploadApplicantDocument['licenseClass'],
  ): Promise<ApplicantDocumentSetDto> {
    const applicant = await applicantService.findByIdSystem(applicantId);
    if (applicant === null) throw new NotFoundError();
    const asked = await this.askedOf(applicant);
    const target = asked.find((entry) => entry.facts.id === typeId);
    if (target === undefined) {
      throw new ValidationError([
        {
          field: 'typeId',
          code: 'INVALID',
          message: 'this document is not asked of this applicant',
        },
      ]);
    }
    const set = await applicantDocumentRepository.ensureFor(
      applicantId,
      applicant.code,
      applicant.fullNameAr,
    );
    const existing = set.documents.find((doc) => String(doc.typeId) === typeId) ?? null;
    const licenseClass = licenseClassIn ?? existing?.licenseClass ?? undefined;
    if (licenseClassProblem(target.facts, licenseClass) !== null) {
      throw new ValidationError([
        {
          field: 'licenseClass',
          code: 'INVALID',
          message: 'choose the licence class — first or second',
        },
      ]);
    }
    const filing = hrFilingContext(ctx, applicantId);
    const now = new Date();
    const verdict = {
      reviewedBy: new Types.ObjectId(ctx.userId),
      reviewedAt: now,
      reviewNote: null,
    };

    let result: ApplicantDocumentSetDoc | null;
    // Hoisted out of the branches so the history entry below can name the version that was filed,
    // whichever way it got there.
    let filed: { name: string; version: number };
    if (existing === null) {
      const file = await fileService.upload(
        filing,
        {
          moduleId: 'hr',
          entityType: APPLICANT_DOCUMENT_ENTITY_TYPE,
          entityId: applicantId,
          categoryId: await resolveApplicantDocsCategoryId(),
          displayName: target.name.ar,
          visibility: 'private',
          tags: [],
        },
        binary,
      );
      result = await applicantDocumentRepository.addDocument(applicantId, {
        typeId: new Types.ObjectId(typeId),
        typeKey: target.facts.key,
        typeName: target.name,
        required: target.facts.required,
        status: 'accepted',
        fileId: file._id,
        fileName: file.originalName,
        fileVersion: file.fileVersion,
        licenseClass: licenseClass ?? null,
        uploadedAt: now,
        ...verdict,
      });
      if (result === null)
        throw new ConflictError('this document was just uploaded — reload and replace it');
      filed = { name: file.originalName, version: file.fileVersion };
    } else {
      const file = await fileService.replace(filing, String(existing.fileId), binary);
      result = await applicantDocumentRepository.staffSetDocument(applicantId, typeId, {
        fileId: file._id,
        fileName: file.originalName,
        fileVersion: file.fileVersion,
        licenseClass: licenseClass ?? null,
        uploadedAt: now,
        ...verdict,
      });
      if (result === null)
        throw new ConflictError('this document changed while you were uploading — reload it');
      filed = { name: file.originalName, version: file.fileVersion };
    }
    await auditService.record({
      entityRef: entityRef(applicantId),
      action: existing === null ? 'create' : 'update',
      changes: [
        {
          field: 'documentByHr',
          old: existing === null ? null : existing.typeKey,
          new: target.facts.key,
        },
      ],
    });
    await recruitmentTimelineService.recordFileEvent({
      applicantId,
      applicantCode: applicant.code,
      branchId: applicant.branchId,
      actorUserId: ctx.userId,
      actorKind: 'user',
      type: existing === null ? 'documentUploaded' : 'documentReplaced',
      subject: { key: target.facts.key, name: target.name },
      discriminator: `${target.facts.key}:hr:v${String(filed.version)}`,
      metadata: {
        fileName: filed.name,
        toVersion: filed.version,
        ...(existing === null ? {} : { fromVersion: existing.fileVersion }),
        byStaff: true,
      },
    });
    return this.toDto(result, asked);
  }

  /** HR takes a paper out of the folder; the slot is empty again and the file goes to the bin. */
  async staffRemove(
    ctx: AuthContext,
    applicantId: string,
    typeId: string,
  ): Promise<ApplicantDocumentSetDto> {
    const applicant = await applicantService.findByIdSystem(applicantId);
    if (applicant === null) throw new NotFoundError();
    const asked = await this.askedOf(applicant);
    const set = await applicantDocumentRepository.findByApplicant(applicantId);
    const existing = set?.documents.find((doc) => String(doc.typeId) === typeId) ?? null;
    if (existing === null) throw new NotFoundError();
    await fileService.softDelete(ctx, String(existing.fileId));
    const result = await applicantDocumentRepository.removeDocument(applicantId, typeId);
    if (result === null) throw new NotFoundError();
    await auditService.record({
      entityRef: entityRef(applicantId),
      action: 'delete',
      changes: [{ field: 'document', old: existing.typeKey, new: null }],
    });
    await recruitmentTimelineService.recordFileEvent({
      applicantId,
      applicantCode: applicant.code,
      branchId: applicant.branchId,
      actorUserId: ctx.userId,
      actorKind: 'user',
      type: 'documentRemoved',
      subject: { key: existing.typeKey, name: existing.typeName },
      discriminator: `${existing.typeKey}:removed:v${String(existing.fileVersion)}`,
      metadata: { fileVersion: existing.fileVersion },
    });
    return this.toDto(result, asked);
  }

  /**
   * HR swaps one side of the National-ID card for a clearer photo. The old image is kept as an
   * earlier version of the same file; with no card on file yet, the photo is filed as that side
   * (the security check's «بيانات ناقصة» uploads a missing front this way).
   *
   * A front or a back is then cut out and stood upright in the background, as a card filed with a
   * new applicant is; cutting a front also files the holder's portrait. A card the automatic cut
   * already went over once is left as HR filed it.
   */
  async staffReplaceCard(
    ctx: AuthContext,
    applicantId: string,
    side: NationalIdCardSide,
    binary: UploadedBinary,
  ): Promise<{ fileId: string }> {
    const applicant = await applicantService.findByIdSystem(applicantId);
    if (applicant === null) throw new NotFoundError();
    const found = await fileService.list(
      {
        moduleId: 'hr',
        entityType: 'applicant',
        entityId: applicantId,
        tag: nationalIdCardTag(side),
        page: 1,
        pageSize: 1,
        sortDir: 'desc',
      },
      { scope: 'organization', userId: '', branchId: null, departmentId: null, sectionId: null },
    );
    const current = found.items[0];
    const file =
      current === undefined
        ? await fileService.upload(
            ctx,
            {
              moduleId: 'hr',
              entityType: 'applicant',
              entityId: applicantId,
              categoryId: await resolveNationalIdCardCategoryId(),
              displayName: cardFileName(applicant, side),
              visibility: 'private',
              tags: [nationalIdCardTag(side)],
            },
            binary,
          )
        : await fileService.replace(ctx, String(current._id), binary, {
            description: 'صورة جديدة (استبدال)',
          });
    if (side !== 'portrait') await queueCardAutoFix(String(file._id));
    await auditService.record({
      entityRef: { moduleId: 'hr', entityType: 'applicant', entityId: applicantId },
      action: 'update',
      changes: [{ field: 'nationalIdCardByHr', old: null, new: side }],
    });
    await recruitmentTimelineService.recordFileEvent({
      applicantId,
      applicantCode: applicant.code,
      branchId: applicant.branchId,
      actorUserId: ctx.userId,
      actorKind: 'user',
      type: 'idCardReplaced',
      subject: { key: nationalIdCardTag(side) },
      discriminator: cardVersionKey(side, file),
      metadata: { side, fileVersion: file.fileVersion },
    });
    return { fileId: String(file._id) };
  }

  /** The current (latest) file of one card side, or null when none is filed. */
  private async currentCardFile(applicantId: string, side: NationalIdCardSide) {
    const found = await fileService.list(
      {
        moduleId: 'hr',
        entityType: 'applicant',
        entityId: applicantId,
        tag: nationalIdCardTag(side),
        page: 1,
        pageSize: 1,
        sortDir: 'desc',
      },
      { scope: 'organization', userId: '', branchId: null, departmentId: null, sectionId: null },
    );
    return found.items[0] ?? null;
  }

  /**
   * HR's rotate / crop of one card image. The edited picture becomes the next VERSION of the same
   * file — so every screen, the security-check PDF and the employee file show it — while the
   * original and every earlier edit stay in the history, each with who made it and when.
   *
   * The edit belongs to the picture it was made on (`fileId`), not to the side: the front and the
   * back may have traded places since the editor was opened.
   */
  async editCard(
    ctx: AuthContext,
    applicantId: string,
    side: NationalIdCardSide,
    binary: UploadedBinary,
    { note, fileId }: EditNationalIdCard,
  ): Promise<NationalIdCardHistoryDto> {
    const applicant = await applicantService.findByIdSystem(applicantId);
    if (applicant === null) throw new NotFoundError();
    const current =
      fileId === undefined
        ? await this.currentCardFile(applicantId, side)
        : ((await fileService.listVersions(fileId, undefined, ctx)).find((v) => v.isLatest) ??
          null);
    if (current === null) throw new NotFoundError('no card image is filed for this side');
    if (cardSideOf(current, applicantId) === undefined) {
      throw new ValidationError([
        { field: 'fileId', code: 'INVALID', message: 'not an image of this applicant’s card' },
      ]);
    }
    const file = await fileService.replace(ctx, String(current._id), binary, { description: note });
    const filedOn = cardSideOf(file, applicantId) ?? side;
    await this.recordCardChange(ctx, applicant, filedOn, file, 'nationalIdCardEdited', note);
    return this.cardHistory(ctx, applicantId, filedOn);
  }

  /**
   * HR's «fix automatically» on one card: found by its print, cut out whole and stood upright, filed
   * as the card's next version (`autoFixCardFile`). Looks again even at a card that was tidied
   * before — whoever pressed the button wants it looked at now. When the card is not found, or the
   * reader does not answer, nothing changes and the outcome says so.
   */
  async autoFixCard(
    ctx: AuthContext,
    applicantId: string,
    side: NationalIdCardSide,
  ): Promise<NationalIdCardAutoFixDto> {
    if (side === 'portrait') {
      throw new ValidationError([
        { field: 'side', code: 'INVALID', message: 'only a side of the card can be fixed' },
      ]);
    }
    const applicant = await applicantService.findByIdSystem(applicantId);
    if (applicant === null) throw new NotFoundError();
    const current = await this.currentCardFile(applicantId, side);
    if (current === null) throw new NotFoundError('no card image is filed for this side');
    const result = await autoFixCardFile({
      fileId: String(current._id),
      actor: ctx,
      skipIfDoneBefore: false,
    });
    return {
      outcome: result.outcome,
      shows: result.shows,
      notWhole: result.notWhole,
      history: await this.cardHistory(ctx, applicantId, side),
    };
  }

  /** Bring an earlier version back as the current one — itself a new version, so nothing is lost. */
  async restoreCard(
    ctx: AuthContext,
    applicantId: string,
    side: NationalIdCardSide,
    fileId: string,
  ): Promise<NationalIdCardHistoryDto> {
    const applicant = await applicantService.findByIdSystem(applicantId);
    if (applicant === null) throw new NotFoundError();
    const current = await this.currentCardFile(applicantId, side);
    if (current === null) throw new NotFoundError('no card image is filed for this side');
    const versions = await fileService.listVersions(String(current._id), undefined, ctx);
    const target = versions.find((v) => String(v._id) === fileId);
    if (target === undefined) {
      throw new ValidationError([
        { field: 'fileId', code: 'INVALID', message: 'not a version of this card image' },
      ]);
    }
    if (target.isLatest) return this.cardHistory(ctx, applicantId, side);
    const read = await fileService.readBuffer(ctx, fileId);
    const note =
      target.fileVersion === 1
        ? 'استعادة الصورة الأصلية'
        : `استعادة الإصدار ${String(target.fileVersion)}`;
    const file = await fileService.replace(
      ctx,
      String(current._id),
      {
        originalName: read.doc.originalName,
        mime: read.doc.mime,
        size: read.buffer.length,
        buffer: read.buffer,
      },
      { description: note },
    );
    const filedOn = cardSideOf(file, applicantId) ?? side;
    await this.recordCardChange(ctx, applicant, filedOn, file, 'nationalIdCardRestored', note);
    return this.cardHistory(ctx, applicantId, filedOn);
  }

  /**
   * The front and the back were filed the wrong way round: they trade places. Only what each image
   * is tagged and called changes, over all its versions, so every reader of the card finds the
   * right one and each image keeps its own history. The holder's portrait is left alone: the reader
   * cuts it from the image that SHOWS the front, whichever side that was filed on.
   *
   * `seen` names the images by the side the caller saw them on. Found already traded, nothing is
   * done: a second press must not put them back.
   */
  async swapCardSides(
    ctx: AuthContext,
    applicantId: string,
    seen: SwapNationalIdCardSides,
  ): Promise<{ swapped: boolean }> {
    const applicant = await applicantService.findByIdSystem(applicantId);
    if (applicant === null) throw new NotFoundError();
    const [front, back] = await Promise.all([
      fileService.getById(seen.frontFileId, undefined, ctx),
      fileService.getById(seen.backFileId, undefined, ctx),
    ]);
    const already =
      isCardSide(front, applicantId, 'back') && isCardSide(back, applicantId, 'front');
    if (already) return { swapped: false };
    if (!isCardSide(front, applicantId, 'front') || !isCardSide(back, applicantId, 'back')) {
      throw new ValidationError([
        {
          field: 'frontFileId',
          code: 'INVALID',
          message: 'not the front and the back of this applicant’s card',
        },
      ]);
    }
    const filedAs = (file: FileDoc, from: NationalIdCardSide, to: NationalIdCardSide) => ({
      file,
      tags: file.tags.map((tag) => (tag === nationalIdCardTag(from) ? nationalIdCardTag(to) : tag)),
      displayName: cardFileName(applicant, to),
    });
    const swapped = await fileService.relabel(ctx, [
      filedAs(front, 'front', 'back'),
      filedAs(back, 'back', 'front'),
    ]);
    // Somebody else pressed at the same moment, and theirs is the one on record.
    if (!swapped) return { swapped: false };
    await auditService.record({
      entityRef: { moduleId: 'hr', entityType: 'applicant', entityId: applicantId },
      action: 'update',
      changes: [{ field: 'nationalIdCardSidesSwapped', old: null, new: 'front, back' }],
    });
    await recruitmentTimelineService.recordFileEvent({
      applicantId,
      applicantCode: applicant.code,
      branchId: applicant.branchId,
      actorUserId: ctx.userId,
      actorKind: 'user',
      type: 'idCardReplaced',
      subject: {
        key: nationalIdCardTag('front'),
        name: { ar: 'الوجه والظهر', en: 'front and back' },
      },
      note: 'تبديل الوجه والظهر',
      // The file's own write counter: it moves with every swap, so each one is its own entry.
      discriminator: `${nationalIdCardTag('front')}:swap:${String(front._id)}:${String(front.__v)}`,
      metadata: { side: 'front', swappedWith: 'back' },
    });
    return { swapped: true };
  }

  /** Every version of one card image, newest first, with who made each one. */
  async cardHistory(
    ctx: AuthContext,
    applicantId: string,
    side: NationalIdCardSide,
  ): Promise<NationalIdCardHistoryDto> {
    const current = await this.currentCardFile(applicantId, side);
    if (current === null) return { side, versions: [] };
    const versions = await fileService.listVersions(String(current._id), undefined, ctx);
    const names = new Map<string, string | null>();
    for (const id of new Set(
      versions.map((v) => (v.uploadedBy === null ? '' : String(v.uploadedBy))),
    )) {
      if (id === '') continue;
      const user = await userService.findByIdSystem(id).catch(() => null);
      names.set(
        id,
        user === null
          ? null
          : `${user.profile.firstName.ar} ${user.profile.lastName.ar}`.trim() || user.email,
      );
    }
    return {
      side,
      versions: [...versions]
        .sort((a, b) => b.fileVersion - a.fileVersion)
        .map((v) => {
          const by = v.uploadedBy === null ? null : String(v.uploadedBy);
          return {
            fileId: String(v._id),
            fileVersion: v.fileVersion,
            isCurrent: v.isLatest,
            note: v.fileVersion === 1 ? 'الصورة الأصلية' : (v.description ?? null),
            byUserId: by,
            byName: by === null ? null : (names.get(by) ?? null),
            at: v.uploadedAt.toISOString(),
            automatic: v.fileVersion > 1 && v.description === NATIONAL_ID_CARD_AUTO_FIX_NOTE,
          };
        }),
    };
  }

  private async recordCardChange(
    ctx: AuthContext,
    applicant: ApplicantDoc,
    side: NationalIdCardSide,
    file: FileDoc,
    field: 'nationalIdCardEdited' | 'nationalIdCardRestored',
    note: string,
  ): Promise<void> {
    const { fileVersion } = file;
    const applicantId = String(applicant._id);
    await auditService.record({
      entityRef: { moduleId: 'hr', entityType: 'applicant', entityId: applicantId },
      action: 'update',
      changes: [{ field, old: side, new: `v${String(fileVersion)}: ${note}` }],
    });
    await recruitmentTimelineService.recordFileEvent({
      applicantId,
      applicantCode: applicant.code,
      branchId: applicant.branchId,
      actorUserId: ctx.userId,
      actorKind: 'user',
      type: 'idCardReplaced',
      subject: { key: nationalIdCardTag(side) },
      note,
      discriminator: cardVersionKey(side, file),
      metadata: { side, fileVersion, edited: true },
    });
  }

  /** The staff-side list. */
  async list(query: {
    page: number;
    pageSize: number;
    pendingOnly?: boolean;
    applicantId?: string;
    search?: string;
  }): Promise<{ items: ApplicantDocumentSetDto[]; total: number }> {
    const { items, total } = await applicantDocumentRepository.list(query);
    // Read the catalogue ONCE for the whole page. Each candidate still needs their own job title
    // asked — that is per person by definition — but the five rows are the same five rows.
    const catalogue = await applicantDocumentTypeService.all();
    const decorated = await Promise.all(
      items.map(async (set) => {
        const applicant = await applicantService.findByIdSystem(String(set.applicantId));
        const asked = applicant === null ? [] : await this.askedOf(applicant, catalogue);
        return this.toDto(set, asked);
      }),
    );
    return { items: decorated, total };
  }
}

export const applicantDocumentService = new ApplicantDocumentService();
