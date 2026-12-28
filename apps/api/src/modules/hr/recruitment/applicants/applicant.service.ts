// The Applicant intake pipeline + lifecycle (Sprint 4.1 plan §2/§6/§7/§9), Stage 1 only.
// One pipeline serves every registration path (§2.1); public/integration surfaces are not
// built this sprint (OQ-17/18 open) but would call `register()` the same way. Requisition
// reference and OCR extraction go through swappable seams (OQ-30). National-ID derivation
// and applicant numbering are real (BD-002).
import { Types, type QueryFilter } from 'mongoose';
import {
  ErrorCodes,
  HrEvents,
  parseNationalId,
  type BulkApplicants,
  type BulkActionResultDto,
  type ConfirmApplicantIdentity,
  type EducationLevel,
  type ExportApplicantsQuery,
  type ListApplicantsQuery,
  type MoveApplicantToOffer,
  type Paginated,
  type ReassignPlacement,
  type RegisterApplicant,
  type RestoreApplicant,
  type UpdateApplicant,
  type WithdrawApplicant,
  nationalIdCardTag,
  type NationalIdCardSide,
} from '@ecms/contracts';
import {
  BusinessRuleError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../../../../shared/errors';
import { type AuthContext, type ScopeSelector } from '../../../../shared/types';
import { diffChanges } from '../../../../shared/utils/diff';
import { auditService } from '../../../../platform/audit';
import { emit } from '../../../../platform/kernel/event-bus';
import { logger } from '../../../../infrastructure/logging/logger';
import { fileService, type UploadedBinary } from '../../../../platform/files';
import { resolveNationalIdCardCategoryId } from './national-id-card.files';
import { queueCardAutoFix } from './national-id-card-cut';
import {
  APPLICANT_CARD_SCAN_ENTITY_ID,
  APPLICANT_CARD_SCAN_ENTITY_TYPE,
} from './national-id-scan.files';
import { normalizeArabic } from '../../shared/arabic';
import {
  materializeAfterMoveToOffer,
  materializeAfterRegistration,
} from './stage-materializer-seam';
import { applicantRepository, type ApplicantListFilter } from './applicant.repository';
import { applicationHistoryService } from '../past-applications/application-history.service';
import { applicantSourceRepository } from './applicant-source.repository';
import { ApplicantSourceModel, type ApplicantSourceDoc } from './applicant-source.model';
import { recruitmentFormRepository } from '../recruitment-form/recruitment-form.repository';
import { nextApplicantNumber } from './applicant-sequence';
import { getRequisitionValidator } from './requisition-ref';
import { applicantExportRow } from './applicant.mapper';
import { reassignThroughSeam } from './placement-seam';
import { resolvePlacement } from './placement-resolver';
import { birthDateRangeForAges } from './age-range';
import { ApplicantModel, type ApplicantDoc } from './applicant.model';
import { type Model } from 'mongoose';
import { unitOfWork } from '../../../../platform/kernel/unit-of-work';
import { type BaseDocFields } from '../../../../shared/base/base.model';
import {
  liveStageRows,
  recruitmentWorkflowEngine,
  registerWorkflowApplicantReader,
  rejectionsIn,
  runBulk,
  type LifecycleEvent,
} from '../workflow';
// I5 — registration and identity verification are candidate facts, not workflow transitions, so
// they are written here. The barrel carries no HTTP layer, so this does not close a cycle.
import { recruitmentTimelineService } from '../timeline';

export const APPLICANT_EXPORT_MAX_ROWS = 10_000;

const entityRef = (id: string) => ({ moduleId: 'hr', entityType: 'applicant', entityId: id });

const buildSearchName = (ar: string, en: string | null): string =>
  normalizeArabic([ar, en ?? ''].join(' '));

const oid = (v: string | undefined | null): Types.ObjectId | null =>
  v === undefined || v === null ? null : new Types.ObjectId(v);

const csvEscape = (value: string): string =>
  /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;

/** The subset of the applicant document the engine's lifecycle path needs. */
interface ApplicantLifecycleDoc extends BaseDocFields {
  code: string;
  status: 'new' | 'hired' | 'rejected' | 'withdrawn';
  branchId: Types.ObjectId | null;
}

/**
 * I6 — the workflow envelope needs the candidate's status and placement to describe where they
 * stand. The workflow folder must not import this feature (this feature imports it), so Applicants
 * hands it a reader at module load — the same seam pattern as the stage bindings.
 */
registerWorkflowApplicantReader(async (applicantId) => {
  if (!Types.ObjectId.isValid(applicantId)) return null;
  const doc = await ApplicantModel.findOne({
    _id: new Types.ObjectId(applicantId),
    isDeleted: false,
  })
    // `movedToOfferAt` is the record of HR having taken the move-to-offer decision (I11), which is
    // what tells the envelope whether offering is still something to do or already done.
    .select('code status placement placementLabel movedToOfferAt')
    .lean<{
      _id: Types.ObjectId;
      code: string;
      status: string;
      placement: ApplicantDoc['placement'];
      placementLabel: ApplicantDoc['placementLabel'];
      movedToOfferAt: Date | null;
    }>()
    .exec();
  return doc === null
    ? null
    : {
        _id: doc._id,
        code: doc.code,
        status: doc.status,
        placement: doc.placement,
        placementLabel: doc.placementLabel,
        movedToOfferAt: doc.movedToOfferAt ?? null,
      };
});

/** The built-in source of an applicant HR registers by hand with no source set up. */
export const DIRECT_REGISTRATION_SOURCE_KEY = 'direct-registration';

/** The side of a card, as the stored file name says it. */
const CARD_SIDE_AR: Record<NationalIdCardSide, string> = {
  front: 'الوجه',
  back: 'الظهر',
  portrait: 'الصورة الشخصية',
};

class ApplicantService {
  /** The single intake entry point (§2.1). */
  /**
   * Register an applicant.
   *
   * IDENTITY IS VERIFIED AT REGISTRATION, not afterwards. HR registering someone at the desk has
   * the person and their card in front of them — the National ID is mandatory on that form — so
   * the separate «verify identity» step only ever repeated what HR had just done. A public
   * application is verified when, and only when, its card photo was read and matched the number
   * typed (`opts.identityVerified`, set by the public form after OCR); it is refused otherwise.
   */
  async register(
    ctx: AuthContext,
    input: RegisterApplicant,
    opts: { identityVerified?: boolean } = {},
  ): Promise<ApplicantDoc> {
    // Idempotent intake: a retried submission with the same key returns the first result.
    if (input.intakeKey !== undefined) {
      const existing = await applicantRepository.findByIntakeKey(input.intakeKey);
      if (existing !== null) return existing;
    }

    // Source must exist and be active (§3). A registration that names none — HR adding someone
    // by hand before anyone has set the intake form's source — is filed as a direct one rather
    // than refused: a person waiting at the desk matters more than a setting.
    const source =
      input.sourceId === undefined
        ? await this.directRegistrationSource()
        : await applicantSourceRepository.findActiveById(input.sourceId);
    if (source === null) {
      throw new ValidationError([
        { field: 'sourceId', code: 'INVALID', message: 'unknown or inactive applicant source' },
      ]);
    }
    const sourceId = String(source._id);

    // Requisition reference is OPTIONAL (direct intake). When supplied it is validated behind
    // the Stage-0 seam; when absent the applicant simply carries no linked Job Request.
    const resolution =
      input.jobRequisitionId === undefined
        ? null
        : await getRequisitionValidator().resolve({
            jobRequisitionId: input.jobRequisitionId,
            branchId: input.branchId ?? null,
          });
    if (resolution !== null && !resolution.ok) {
      throw new ValidationError([
        {
          field: 'jobRequisitionId',
          code: 'INVALID',
          message: resolution.error ?? 'invalid requisition',
        },
      ]);
    }

    // Identity: derive from the National ID when supplied; enforce live-uniqueness.
    const derived =
      input.identity.nationalId !== undefined ? parseNationalId(input.identity.nationalId) : null;
    if (input.identity.nationalId !== undefined && derived === null) {
      throw new ValidationError([
        { field: 'identity.nationalId', code: 'INVALID', message: 'invalid Egyptian national ID' },
      ]);
    }
    if (input.identity.nationalId !== undefined) {
      const clash = await applicantRepository.findLiveByNationalId(input.identity.nationalId);
      if (clash !== null) {
        throw new ConflictError('a live applicant with this national ID already exists');
      }
    }

    const now = new Date();
    const code = await nextApplicantNumber(now.getUTCFullYear());
    // A signed-in registrar (HR) verifies by registering; the public path only on an OCR match.
    const verified =
      derived !== null && (ctx.userId !== null ? true : opts.identityVerified === true);
    // RW1 — placement may be set at intake and stays editable until Offer Acceptance. When both
    // a placement and a bare branchId arrive, `placement.branchId` wins and the scope field
    // follows it; direct intake with neither keeps working (ADR-016).
    // PREFILL FROM THE REQUISITION, NOT ENFORCEMENT (P-HR-REQ §6). A requisition names the job it
    // wants filled, so an applicant registered against one starts from that placement instead of
    // having it retyped — but anything the caller sent wins, and RW1 keeps every field editable
    // until hire. When no validator is wired (the permissive default), these are all null and the
    // merge changes nothing.
    const placementInput =
      resolution === null || !resolution.ok
        ? input.placement
        : {
            ...(input.placement ?? {}),
            jobTitleId: input.placement?.jobTitleId ?? resolution.jobTitleId ?? null,
            departmentId: input.placement?.departmentId ?? resolution.departmentId ?? null,
            branchId: input.placement?.branchId ?? resolution.branchId ?? null,
            sectionId: input.placement?.sectionId ?? resolution.sectionId ?? null,
          };
    const { placement, label: placementLabel } = await resolvePlacement(placementInput);
    const branchId =
      placement.branchId !== null
        ? String(placement.branchId)
        : (resolution?.branchId ?? input.branchId ?? null);
    // F-REQ-1 — the department mirror, from the resolved placement and from nowhere else. There
    // is no bare `input.departmentId` to fall back to (unlike the branch, which ADR-016 lets a
    // direct intake state on its own), so a candidate placed in no department carries none: they
    // are organization-wide until somebody places them, which is what the pipeline already shows.
    const departmentId = placement.departmentId;

    const doc = await applicantRepository.create(
      {
        code,
        status: 'new',
        placement,
        placementLabel,
        placementHistory: [],
        jobRequisitionId:
          input.jobRequisitionId === undefined ? null : new Types.ObjectId(input.jobRequisitionId),
        branchId: oid(branchId),
        departmentId,
        sourceId: new Types.ObjectId(sourceId),
        sourceDetail:
          input.sourceDetail === undefined
            ? null
            : {
                referrerUserId: oid(input.sourceDetail.referrerUserId),
                agencyName: input.sourceDetail.agencyName ?? null,
                externalPlatform: input.sourceDetail.externalPlatform ?? null,
                externalId: input.sourceDetail.externalId ?? null,
                note: input.sourceDetail.note ?? null,
              },
        intakeChannel: input.intakeChannel,
        intakeKey: input.intakeKey ?? null,
        expectedSalary: input.expectedSalary ?? null,
        earliestStartDate: input.earliestStartDate ?? null,
        willingToRelocate: input.willingToRelocate ?? false,
        willingToTravel: input.willingToTravel ?? false,
        willingToShiftWork: input.willingToShiftWork ?? false,
        externalRef: input.externalRef ?? null,
        identityVerification: verified ? 'verified' : 'unverified',
        identityVerifiedBy: verified && ctx.userId !== null ? new Types.ObjectId(ctx.userId) : null,
        identityVerifiedAt: verified ? now : null,
        fullNameAr: input.identity.fullNameAr,
        fullNameEn: input.identity.fullNameEn ?? null,
        searchName: buildSearchName(input.identity.fullNameAr, input.identity.fullNameEn ?? null),
        nationalId: input.identity.nationalId ?? null,
        birthDate: derived?.birthDate ?? null,
        gender: derived?.gender ?? null,
        nationality: input.identity.nationality,
        placeOfBirth: derived?.governorate ?? null,
        photoFileId: oid(input.identity.photoFileId),
        maritalStatus: input.identity.maritalStatus ?? null,
        religion: input.identity.religion ?? null,
        motherName: input.identity.motherName ?? null,
        nationalIdExpiry: input.identity.nationalIdExpiry ?? null,
        dependentsCount: input.identity.dependentsCount ?? null,
        contact: {
          primaryPhone: input.contact.primaryPhone,
          secondaryPhone: input.contact.secondaryPhone ?? null,
          email: input.contact.email ?? null,
          preferredContactChannel: input.contact.preferredContactChannel ?? null,
        },
        officialAddress: input.officialAddress ?? null,
        currentAddress: input.currentAddress ?? null,
        military:
          input.military === undefined
            ? null
            : {
                status: input.military.status,
                certificateRef: input.military.certificateRef ?? null,
                completedAt: input.military.completedAt ?? null,
              },
        education:
          input.education === undefined
            ? null
            : {
                level: input.education.level,
                institution: input.education.institution ?? null,
                specialization: input.education.specialization ?? null,
                graduationYear: input.education.graduationYear ?? null,
                grade: input.education.grade ?? null,
              },
        experience: (input.experience ?? []).map((e) => ({
          employer: e.employer,
          position: e.position ?? null,
          from: e.from ?? null,
          to: e.to ?? null,
          leavingReason: e.leavingReason ?? null,
        })),
        drivingLicenses: (input.drivingLicenses ?? []).map((l) => ({
          class: l.class,
          expiry: l.expiry ?? null,
        })),
        certifications: input.certifications ?? [],
        formAnswers: input.formAnswers ?? [],
        formSnapshot: input.formSnapshot ?? null,
        references: (input.references ?? []).map((r) => ({
          name: r.name,
          relationship: r.relationship ?? null,
          phone: r.phone ?? null,
        })),
        duplicateFlag: false,
        duplicateOf: [],
        attachmentCount: 0,
        documentsFolderDeletedAt: null,
        withdrawnReason: null,
        withdrawnAt: null,
        movedToOfferAt: null,
        movedToOfferBy: null,
      },
      { by: ctx.userId },
    );

    const withDuplicates = await this.flagDuplicates(doc, ctx.userId);

    await auditService.record({
      entityRef: entityRef(String(doc._id)),
      action: 'create',
      changes: diffChanges(
        {},
        { code: doc.code, source: source.key, requisition: input.jobRequisitionId ?? null },
      ),
    });
    await this.fileNationalIdCards(
      ctx,
      String(doc._id),
      doc.fullNameAr,
      input.nationalIdCardFileIds ?? [],
      input.nationalIdCardSides ?? [],
    );
    await emit(HrEvents.ApplicantCreated, {
      applicantId: String(doc._id),
      code: doc.code,
      ...(input.jobRequisitionId === undefined ? {} : { jobRequisitionId: input.jobRequisitionId }),
      sourceId,
    });
    // I5 — a candidate's history starts with their application. Registration is not a workflow
    // transition, so nothing downstream of the engine would record it; the timeline would begin
    // mid-pipeline at the first decision. `recordSafe` keeps a history failure from failing the
    // registration — the deterministic `sourceKey` lets reconciliation repair it later.
    await recruitmentTimelineService.recordSafe({
      applicantId: String(doc._id),
      applicantCode: doc.code,
      type: 'applied',
      correlation: { type: 'applicant', id: String(doc._id) },
      actorUserId: ctx.userId,
      at: doc.createdAt,
      entity: { type: 'applicant', id: String(doc._id) },
      placement: doc.placement,
      placementLabel: doc.placementLabel,
      branchId: doc.branchId,
      metadata: { source: source.key, intakeChannel: doc.intakeChannel },
    });
    if (doc.identityVerifiedAt !== null) {
      await recruitmentTimelineService.recordSafe({
        applicantId: String(doc._id),
        applicantCode: doc.code,
        type: 'identityVerified',
        correlation: { type: 'applicant', id: String(doc._id) },
        actorUserId: ctx.userId,
        at: doc.identityVerifiedAt,
        entity: { type: 'applicant', id: String(doc._id) },
        discriminator: doc.identityVerifiedAt.toISOString(),
        branchId: doc.branchId,
      });
    }
    // The screening queue row exists from registration (I11) — the queue is data, never a
    // derivation of who has no record yet.
    await materializeAfterRegistration(String(doc._id));
    return withDuplicates;
  }

  /** Heuristic duplicate detection (§2.1 rule 5) — flags, never blocks. */
  // `by` is nullable because a public application has no signed-in user — the repository already
  // writes `updatedBy: null` for that case.
  private async flagDuplicates(doc: ApplicantDoc, by: string | null): Promise<ApplicantDoc> {
    const candidates = await applicantRepository.findDuplicateCandidates({
      nationalId: doc.nationalId,
      primaryPhone: doc.contact.primaryPhone,
      searchName: doc.searchName,
      birthDate: doc.birthDate,
      excludeId: String(doc._id),
    });
    if (candidates.length === 0) return doc;
    const duplicateOf = candidates.map((c) => c._id);
    // Flagging is a WRITE, with its own `$inc: { __v: 1 }` — so `doc` is a version behind the
    // moment it lands, and that version is what the registration response hands the client to send
    // back on their next call. Return what was actually persisted; otherwise the candidate's very
    // next action is refused as STALE_DOCUMENT on a record no one else touched.
    const flagged = await applicantRepository.setDuplicateFlag(String(doc._id), duplicateOf, by);
    // Unreachable in practice — the row was created moments ago — but flagging never blocks a
    // registration, so fall back to the local copy with the one increment applied rather than
    // throwing on a duplicate-flag hiccup.
    return flagged ?? { ...doc, duplicateFlag: true, duplicateOf, __v: doc.__v + 1 };
  }

  async list(query: ListApplicantsQuery, scope: ScopeSelector): Promise<Paginated<ApplicantDoc>> {
    return applicantRepository.listApplicants({
      filter: await this.withAppliedBefore(query, this.toFilter(query)),
      page: query.page,
      pageSize: query.pageSize,
      sortBy: query.sortBy,
      sortDir: query.sortDir,
      scope,
    });
  }

  /** «قدّم من قبل» is worked out from two places, so it arrives as the ids it found. */
  private async withAppliedBefore(
    query: ListApplicantsQuery | ExportApplicantsQuery,
    filter: ApplicantListFilter,
  ): Promise<ApplicantListFilter> {
    if (query.appliedBefore === undefined) return filter;
    return { ...filter, ids: await applicationHistoryService.matchingIds(query.appliedBefore) };
  }

  private toFilter(query: ListApplicantsQuery | ExportApplicantsQuery): ApplicantListFilter {
    return {
      status: query.status,
      sourceId: query.sourceId,
      intakeChannel: query.intakeChannel,
      jobRequisitionId: query.jobRequisitionId,
      branchId: query.branchId,
      identityVerification: query.identityVerification,
      duplicateOnly: query.duplicateOnly,
      hasAttachments: query.hasAttachments,
      unassigned: query.unassigned,
      movedToOffer: query.movedToOffer,
      createdFrom: query.createdFrom,
      createdTo: query.createdTo,
      search: 'search' in query ? query.search : undefined,
    };
  }

  /**
   * SYSTEM: birth date and education level for a page of stage rows — ONE batched `$in`, never a
   * per-row read (I3). The queues show them as columns; the facts stay on the applicant.
   */
  async candidateFactsSystem(
    ids: readonly string[],
  ): Promise<Map<string, { birthDate: Date | null; educationLevel: EducationLevel | null }>> {
    const unique = [...new Set(ids)].filter((id) => Types.ObjectId.isValid(id));
    if (unique.length === 0) return new Map();
    const rows = await ApplicantModel.find(
      { _id: { $in: unique.map((id) => new Types.ObjectId(id)) } },
      { birthDate: 1, 'education.level': 1 },
    ).lean<
      { _id: Types.ObjectId; birthDate: Date | null; education: { level: EducationLevel } | null }[]
    >();
    return new Map(
      rows.map((r) => [
        String(r._id),
        { birthDate: r.birthDate ?? null, educationLevel: r.education?.level ?? null },
      ]),
    );
  }

  async getById(id: string, scope: ScopeSelector): Promise<ApplicantDoc> {
    return applicantRepository.getById(id, scope);
  }

  /**
   * Unscoped raw lookup for SYSTEM flows (Employee-registry boot migration and the one-time
   * personal-data copy at hire). Returns the doc as stored — the raw national id is present;
   * callers must never expose it unmasked (Security Architecture §3).
   */
  async findByIdSystem(id: string): Promise<ApplicantDoc | null> {
    return ApplicantModel.findOne({ _id: new Types.ObjectId(id), isDeleted: false });
  }

  /**
   * `findByIdSystem` for a page of ids — ONE batched `$in`, never a per-row read (I3). Same rules:
   * unscoped, live applicants only, the doc as stored. Order is not guaranteed; callers build a map.
   */
  async findManyByIdsSystem(ids: readonly string[]): Promise<ApplicantDoc[]> {
    const valid = [...new Set(ids)].filter((id) => Types.ObjectId.isValid(id));
    if (valid.length === 0) return [];
    return ApplicantModel.find({
      _id: { $in: valid.map((id) => new Types.ObjectId(id)) },
      isDeleted: false,
    }).exec();
  }

  /**
   * Set the applicant's OFFICIAL address from another screen (the batch's «بيانات ناقصة»). The
   * caller has checked `applicant.edit`; this writes the one field and audits it. Returns the
   * address before, for the history entry.
   */
  async setOfficialAddress(
    ctx: AuthContext,
    id: string,
    address: { line1: string; line2?: string | undefined; city: string; governorate: string },
  ): Promise<{ before: ApplicantDoc['officialAddress'] | null; applicant: ApplicantDoc }> {
    const before = await ApplicantModel.findOne({ _id: new Types.ObjectId(id), isDeleted: false });
    if (before === null) throw new NotFoundError();
    const official = {
      line1: address.line1,
      ...(address.line2 === undefined || address.line2 === '' ? {} : { line2: address.line2 }),
      city: address.city,
      governorate: address.governorate,
    };
    await ApplicantModel.updateOne(
      { _id: before._id },
      {
        $set: { officialAddress: official, updatedBy: new Types.ObjectId(ctx.userId) },
        $inc: { __v: 1 },
      },
    ).exec();
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: [
        {
          field: 'officialAddress',
          old: null,
          new: [official.line1, official.city, official.governorate].join(' / '),
        },
      ],
    });
    const applicant = (await this.findByIdSystem(id)) ?? before;
    return { before: before.officialAddress ?? null, applicant };
  }

  /** Each applicant's job name as it is now («الوظيفة»), for queue lists — one query for the page. */
  async currentPositions(ids: readonly string[]): Promise<Map<string, string | null>> {
    const facts = await this.queueFacts(ids);
    return new Map([...facts].map(([id, f]) => [id, f.position]));
  }

  /** What a queue row shows from the applicant file: the job now, and the mother's name on file. */
  async queueFacts(
    ids: readonly string[],
  ): Promise<Map<string, { position: string | null; motherName: string | null }>> {
    const valid = [...new Set(ids)].filter((id) => Types.ObjectId.isValid(id));
    if (valid.length === 0) return new Map();
    const rows = await ApplicantModel.find(
      { _id: { $in: valid.map((id) => new Types.ObjectId(id)) } },
      { 'placementLabel.position': 1, motherName: 1 },
    )
      .lean<
        {
          _id: Types.ObjectId;
          placementLabel?: { position?: string | null };
          motherName?: string | null;
        }[]
      >()
      .exec();
    return new Map(
      rows.map((r) => [
        String(r._id),
        { position: r.placementLabel?.position ?? null, motherName: r.motherName ?? null },
      ]),
    );
  }

  /**
   * Unscoped: live (`new`) applicants holding this national id — the Employee module's
   * direct-registration duplicate guard (frozen design I6) checks applicants AND employees. A plain
   * document, because the roster import copies the person from it (`personalFromApplicant`).
   */
  async findLiveByNationalIdSystem(nationalId: string): Promise<ApplicantDoc | null> {
    return applicantRepository.findLiveByNationalId(nationalId);
  }

  /**
   * SYSTEM: the ids of applicants matching candidate-attribute predicates — age range and
   * education level. Stage queues filter on these, but the facts live HERE: a screening
   * denormalizes only what it displays (`applicantCode`, `applicantName`, `branchId`), and I1 is
   * explicit that the denormalized set is closed. So the stage service asks this feature for ids
   * and narrows its own query by them — the batched `$in` I3 permits, not a per-row join.
   *
   * `null` means "no predicate applied": the caller must NOT narrow, which is different from an
   * empty array, which means "nothing matches" and must produce an empty page.
   *
   * Applicants missing the attribute are excluded, deliberately. An unknown birth date cannot
   * satisfy an age range, and quietly including those rows would make the filter mean nothing.
   *
   * On size: this returns every match, uncapped, because a cap would silently drop candidates from
   * a filtered queue — a wrong answer is worse than a large one. The list is one id per matching
   * applicant, which is bounded by the recruitment pipeline rather than by transaction history. If
   * a deployment ever outgrows that, the fix is denormalizing the two fields onto the stage
   * records, and that is an amendment to I1 rather than a tweak here.
   */
  async idsMatchingAttributesSystem(filter: {
    ageFrom?: number | undefined;
    ageTo?: number | undefined;
    educationLevel?: readonly EducationLevel[] | undefined;
  }): Promise<Types.ObjectId[] | null> {
    const conditions: QueryFilter<ApplicantDoc> = {};
    const birthDate = birthDateRangeForAges(filter.ageFrom, filter.ageTo);
    if (birthDate !== null) conditions.birthDate = birthDate;
    if (filter.educationLevel !== undefined)
      conditions['education.level'] = { $in: filter.educationLevel };
    if (Object.keys(conditions).length === 0) return null;

    const rows = await ApplicantModel.find({ ...conditions, isDeleted: false }, { _id: 1 })
      .lean<{ _id: Types.ObjectId }[]>()
      .exec();
    return rows.map((r) => r._id);
  }

  /**
   * SYSTEM walk over every live applicant, id only, in `_id` order — the input to the boot
   * backfill that materializes missing `waiting` rows (I8/I11).
   *
   * A cursor rather than a page list: the backlog is the whole live pipeline and must never be
   * held in memory. `visit` owns its own failures; one applicant throwing must not end the walk,
   * so anything it lets escape is the caller's decision, not this seam's.
   */
  async eachLiveIdSystem(
    batchSize: number,
    visit: (applicantId: string) => Promise<void>,
  ): Promise<void> {
    const cursor = ApplicantModel.find({ status: 'new', isDeleted: false }, { _id: 1 })
      .sort({ _id: 1 })
      .batchSize(batchSize)
      .lean()
      .cursor();
    for await (const row of cursor) await visit(String(row._id));
  }

  /**
   * File the just-scanned National-ID images against the applicant that was created from them.
   *
   * COPIED, not re-pointed. A file's entity reference is immutable through the platform's update
   * surface, and deliberately so: being able to move a file onto another entity is being able to
   * put a document somewhere you may read it. `fileService.copy` authorizes the READ of the source
   * (ADR-023) and writes a new row under the applicant, which leaves the scan's own upload alone
   * as the record of what the OCR actually saw.
   *
   * NEVER FATAL. A person joining the pipeline matters more than an image: a copy that fails is
   * logged and the registration stands, and the card can be attached by hand afterwards.
   */
  /**
   * The source for a registration that names none: the one the intake-form page set for internal
   * registration, else the built-in "Direct registration" source, created the first time it is
   * needed. Two first registrations at once both try to create it; the unique key lets one win
   * and the other reads the winner back.
   */
  private async directRegistrationSource(): Promise<ApplicantSourceDoc | null> {
    const configured = (await recruitmentFormRepository.findSingleton())?.internalSourceId ?? null;
    if (configured !== null) {
      const source = await applicantSourceRepository.findActiveById(String(configured));
      if (source !== null) return source;
    }
    const existing = await applicantSourceRepository.findByKey(DIRECT_REGISTRATION_SOURCE_KEY);
    if (existing !== null) return existing.active ? existing : null;
    try {
      const created = await ApplicantSourceModel.create({
        key: DIRECT_REGISTRATION_SOURCE_KEY,
        name: { ar: 'تسجيل مباشر', en: 'Direct registration' },
        kind: 'manual',
        requiresDetail: false,
        active: true,
      });
      return created.toObject() as ApplicantSourceDoc;
    } catch {
      return applicantSourceRepository.findByKey(DIRECT_REGISTRATION_SOURCE_KEY);
    }
  }

  /**
   * File one freshly photographed card image, server-side, and hand back its id.
   *
   * THE CATEGORY IS RESOLVED HERE, which is the whole point. The browser used to list
   * `/platform/file-categories` to find it — a route behind `file.view`, which no HR role holds —
   * so the list came back empty and the screen blamed a missing category. `resolveNationalIdCardCategoryId`
   * ensures the category as it reads it, so a database seeded before the category existed gets it
   * created on first use instead of failing.
   *
   * IMAGE ONLY, checked here rather than left to the category. The National-ID category also
   * allows `application/pdf`, which is right for a scan filed by hand but wrong for this route:
   * what arrives here came from a camera or a photo picker, and the reader cannot do anything with
   * a PDF. Refusing it at the edge keeps the error about the file instead of about the OCR.
   */
  async uploadNationalIdCardScan(
    ctx: AuthContext,
    binary: UploadedBinary,
    /** Scratch bucket; the public apply page files under its own (`portal:<sourceId>`). */
    entityId: string = APPLICANT_CARD_SCAN_ENTITY_ID,
  ): Promise<{ fileId: string }> {
    if (!binary.mime.startsWith('image/')) {
      throw new ValidationError([
        {
          field: 'body.file',
          code: 'UNSUPPORTED_MEDIA_TYPE',
          message: 'a National-ID card scan must be an image',
        },
      ]);
    }
    const categoryId = await resolveNationalIdCardCategoryId();
    const file = await fileService.upload(
      ctx,
      {
        moduleId: 'hr',
        entityType: APPLICANT_CARD_SCAN_ENTITY_TYPE,
        entityId,
        categoryId,
        displayName: binary.originalName,
        visibility: 'private',
        tags: [],
      },
      binary,
    );
    return { fileId: String(file._id) };
  }

  private async fileNationalIdCards(
    ctx: AuthContext,
    applicantId: string,
    applicantName: string,
    fileIds: readonly string[],
    sides: readonly NationalIdCardSide[] = [],
  ): Promise<void> {
    if (fileIds.length === 0) return;
    // The cards to cut once EVERY image is filed: cutting a front files the holder's portrait,
    // replacing the read's own — which must already be on file by then, or there would be two.
    const toCut: string[] = [];
    try {
      const categoryId = await resolveNationalIdCardCategoryId();
      for (const [index, fileId] of fileIds.entries()) {
        // Named by what it shows when the scanner said so — which is how the documents folder
        // tells the front, the back and the face apart — else numbered, as before.
        const side = sides[index];
        const filed = await fileService
          .copy(ctx, fileId, {
            moduleId: 'hr',
            entityType: 'applicant',
            entityId: applicantId,
            categoryId,
            // Saved under the person's NAME. The screens label it in the reader's language from
            // the side tag; this stored name is what a plain download is called.
            displayName:
              side === undefined
                ? `${applicantName} — بطاقة الرقم القومي ${index + 1}`
                : `${applicantName} — بطاقة الرقم القومي (${CARD_SIDE_AR[side]})`,
            visibility: 'private',
            ...(side === undefined ? {} : { tags: [nationalIdCardTag(side)] }),
          })
          .catch((error: unknown) => {
            logger.warn({ err: error, applicantId, fileId }, 'filing a national-id card failed');
            return null;
          });
        // The card itself, front or back (or a scan that did not say which): tidied a moment later,
        // in the background — cut out whole and stood upright, as its next version. The face cut
        // from the card is not a card, and is left as it is.
        if (filed !== null && side !== 'portrait') toCut.push(String(filed._id));
      }
    } catch (error) {
      logger.warn({ err: error, applicantId }, 'the national-id card category is unavailable');
    }
    for (const fileId of toCut) await queueCardAutoFix(fileId);
  }

  async update(
    ctx: AuthContext,
    id: string,
    input: UpdateApplicant,
    scope: ScopeSelector,
  ): Promise<ApplicantDoc> {
    const before = await applicantRepository.getById(id, scope);
    if (before.status !== 'new') {
      throw new BusinessRuleError('cannot edit an applicant that is not in the active pipeline');
    }
    const set: Partial<ApplicantDoc> = {};
    if (input.fullNameAr !== undefined) set.fullNameAr = input.fullNameAr;
    if (input.fullNameEn !== undefined) set.fullNameEn = input.fullNameEn;
    if (input.motherName !== undefined) set.motherName = input.motherName;
    if (input.fullNameAr !== undefined || input.fullNameEn !== undefined) {
      set.searchName = buildSearchName(
        input.fullNameAr ?? before.fullNameAr,
        input.fullNameEn ?? before.fullNameEn,
      );
    }
    if (input.contact !== undefined) {
      set.contact = {
        primaryPhone: input.contact.primaryPhone ?? before.contact.primaryPhone,
        secondaryPhone: input.contact.secondaryPhone ?? before.contact.secondaryPhone,
        email: input.contact.email ?? before.contact.email,
        preferredContactChannel:
          input.contact.preferredContactChannel ?? before.contact.preferredContactChannel,
      };
    }
    if (input.officialAddress !== undefined) set.officialAddress = input.officialAddress;
    if (input.currentAddress !== undefined) set.currentAddress = input.currentAddress;
    if (input.expectedSalary !== undefined) set.expectedSalary = input.expectedSalary;
    if (input.earliestStartDate !== undefined) set.earliestStartDate = input.earliestStartDate;
    if (input.willingToRelocate !== undefined) set.willingToRelocate = input.willingToRelocate;
    if (input.willingToTravel !== undefined) set.willingToTravel = input.willingToTravel;
    if (input.willingToShiftWork !== undefined) set.willingToShiftWork = input.willingToShiftWork;
    if (input.military !== undefined) {
      set.military = {
        status: input.military.status,
        certificateRef: input.military.certificateRef ?? null,
        completedAt: input.military.completedAt ?? null,
      };
    }
    if (input.education !== undefined) {
      set.education = {
        level: input.education.level,
        institution: input.education.institution ?? null,
        specialization: input.education.specialization ?? null,
        graduationYear: input.education.graduationYear ?? null,
        grade: input.education.grade ?? null,
      };
    }
    if (input.experience !== undefined) {
      set.experience = input.experience.map((e) => ({
        employer: e.employer,
        position: e.position ?? null,
        from: e.from ?? null,
        to: e.to ?? null,
        leavingReason: e.leavingReason ?? null,
      }));
    }
    if (input.drivingLicenses !== undefined) {
      set.drivingLicenses = input.drivingLicenses.map((l) => ({
        class: l.class,
        expiry: l.expiry ?? null,
      }));
    }
    if (input.certifications !== undefined) set.certifications = input.certifications;
    if (input.references !== undefined) {
      set.references = input.references.map((r) => ({
        name: r.name,
        relationship: r.relationship ?? null,
        phone: r.phone ?? null,
      }));
    }

    const updated = await applicantRepository.updateById(id, set, {
      by: ctx.userId,
      version: input.version,
      scope,
    });
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: diffChanges(
        { name: before.fullNameAr, motherName: before.motherName ?? null },
        { name: updated.fullNameAr, motherName: updated.motherName ?? null },
      ),
    });
    // The candidate's history says WHO changed these, and from what to what.
    for (const field of ['fullNameAr', 'motherName'] as const) {
      await recruitmentTimelineService.recordDetailChange({
        applicantId: id,
        applicantCode: updated.code,
        branchId: updated.branchId,
        actorUserId: ctx.userId,
        field,
        from: before[field] ?? null,
        to: updated[field] ?? null,
        where: 'ملف المتقدم',
      });
    }
    await emit(HrEvents.ApplicantUpdated, {
      applicantId: id,
      code: updated.code,
      ...(updated.jobRequisitionId === null
        ? {}
        : { jobRequisitionId: String(updated.jobRequisitionId) }),
      sourceId: String(updated.sourceId),
    });
    return updated;
  }

  /** Confirm identity (§2.1 rule 4) — the ID-gate path; supplying a National ID here verifies it. */
  async confirmIdentity(
    ctx: AuthContext,
    id: string,
    input: ConfirmApplicantIdentity,
    scope: ScopeSelector,
  ): Promise<ApplicantDoc> {
    const before = await applicantRepository.getById(id, scope);
    /**
     * WHEN IDENTITY WAS FIRST ESTABLISHED, which is not the same as when somebody last pressed the
     * button. An applicant already verified keeps the original instant and the original verifier.
     *
     * This is not tidiness, it is the only recoverable shape. The timeline entry is discriminated
     * by the verification instant, but the applicant document stores ONE `identityVerifiedAt`, so
     * re-dating it strands the earlier entry: `reconcileRecruitmentTimeline` rebuilds the entry
     * from the document and can only ever produce the instant the document still holds. Before
     * registration verified identity this only mattered to somebody who confirmed twice; now that
     * HR verifies by registering, every desk registration that later passes the ID gate would
     * leave an entry no repair could rebuild.
     *
     * Correcting the name or the number is still recorded — by the audit row below, and by the
     * fields themselves. What does not move is the answer to «when was this person identified».
     */
    const alreadyVerified = before.identityVerifiedAt !== null;
    const verifiedAt = before.identityVerifiedAt ?? new Date();
    const set: Partial<ApplicantDoc> = {
      identityVerification: 'verified',
      ...(alreadyVerified ? {} : { identityVerifiedBy: new Types.ObjectId(ctx.userId) }),
      identityVerifiedAt: verifiedAt,
    };
    if (input.fullNameAr !== undefined) {
      set.fullNameAr = input.fullNameAr;
      set.searchName = buildSearchName(input.fullNameAr, before.fullNameEn);
    }
    const nationalId = input.nationalId ?? before.nationalId;
    if (nationalId === null) {
      throw new BusinessRuleError('a national ID is required to verify identity');
    }
    const derived = parseNationalId(nationalId);
    if (derived === null) {
      throw new ValidationError([
        { field: 'nationalId', code: 'INVALID', message: 'invalid Egyptian national ID' },
      ]);
    }
    if (input.nationalId !== undefined && input.nationalId !== before.nationalId) {
      const clash = await applicantRepository.findLiveByNationalId(input.nationalId);
      if (clash !== null && String(clash._id) !== id) {
        throw new ConflictError('a live applicant with this national ID already exists');
      }
      set.nationalId = input.nationalId;
    }
    set.birthDate = derived.birthDate;
    set.gender = derived.gender;
    set.placeOfBirth = derived.governorate;

    const updated = await applicantRepository.updateById(id, set, {
      by: ctx.userId,
      version: input.version,
      scope,
    });
    await auditService.record({
      entityRef: entityRef(id),
      action: 'statusChange',
      changes: [
        { field: 'identityVerification', old: before.identityVerification, new: 'verified' },
        ...(before.nationalId === updated.nationalId
          ? []
          : [{ field: 'nationalId', old: before.nationalId, new: updated.nationalId }]),
        ...(before.fullNameAr === updated.fullNameAr
          ? []
          : [{ field: 'fullNameAr', old: before.fullNameAr, new: updated.fullNameAr }]),
      ],
    });
    // A corrected card NUMBER or name is recorded by the audit row above (old → new, who, when) and
    // NOT as a second timeline entry: identity confirmation keeps exactly ONE entry, the
    // `identityVerified` one below, so the candidate's history stays rebuildable by
    // `reconcileRecruitmentTimeline` (I5).
    // I5 — verification is a fact about the candidate, not a workflow transition, so it is
    // recorded here or nowhere. The verification instant discriminates the entry, and it is the
    // FIRST one (see `verifiedAt` above), so confirming again lands on the entry already there
    // instead of adding one the repair could never rebuild.
    await recruitmentTimelineService.recordSafe({
      applicantId: id,
      applicantCode: updated.code,
      type: 'identityVerified',
      correlation: { type: 'applicant', id },
      actorUserId: ctx.userId,
      at: verifiedAt,
      entity: { type: 'applicant', id },
      discriminator: verifiedAt.toISOString(),
      branchId: updated.branchId,
    });
    await emit(HrEvents.ApplicantIdentityVerified, {
      applicantId: id,
      code: updated.code,
      ...(updated.jobRequisitionId === null
        ? {}
        : { jobRequisitionId: String(updated.jobRequisitionId) }),
      sourceId: String(updated.sourceId),
    });
    return updated;
  }

  async withdraw(
    ctx: AuthContext,
    id: string,
    input: WithdrawApplicant,
    scope: ScopeSelector,
  ): Promise<ApplicantDoc> {
    const before = await applicantRepository.getById(id, scope);
    if (before.status === 'withdrawn') return before; // idempotent
    // I13/I14 — the ENGINE owns `applicant.status`. Writing it here directly is what let a
    // withdrawn candidate keep matching every stage queue: the engine is where a lifecycle move
    // propagates onto the stage records, and a direct repository write skips that entirely.
    const updated = await this.raiseLifecycleEvent(ctx, id, 'withdrawal', input.reason, undefined, {
      set: { withdrawnReason: input.reason, withdrawnAt: new Date() },
      expectedVersion: input.version,
    });
    await auditService.record({
      entityRef: entityRef(id),
      action: 'statusChange',
      changes: [{ field: 'status', old: before.status, new: 'withdrawn' }],
    });
    await emit(HrEvents.ApplicantWithdrawn, {
      applicantId: id,
      code: updated.code,
      reason: input.reason,
    });
    return updated;
  }

  /**
   * Restore a withdrawn applicant to the active pipeline (`withdrawn` → `new`), or a rejected one
   * whose rejection was already corrected and who was left out all the same. All prior
   * history is preserved — screening, interviews, offers, audit and timeline records are left
   * untouched; the applicant simply becomes live again from wherever they were. Version-checked
   * + audited; emits `hr.applicant.restored` so downstream consumers can react.
   */
  async restore(
    ctx: AuthContext,
    id: string,
    input: RestoreApplicant,
    scope: ScopeSelector,
  ): Promise<ApplicantDoc> {
    const before = await applicantRepository.getById(id, scope);
    if (before.status === 'new') return before; // idempotent — already active
    if (before.status === 'rejected') {
      if (rejectionsIn(await liveStageRows(id)).length > 0) {
        throw new BusinessRuleError('change the decision that rejected this applicant instead');
      }
      await this.assertNoLiveTwin(before);
    } else if (before.status !== 'withdrawn') {
      throw new BusinessRuleError('only a withdrawn applicant can be restored');
    }
    // Same rule as withdrawal: the engine moves the lifecycle, which is what brings the
    // candidate's stage records back into the queues at exactly the stage they left.
    const updated = await this.raiseLifecycleEvent(
      ctx,
      id,
      'reactivation',
      // `reactivation` demands a reason; the restore DTO leaves it optional, so an unexplained
      // restore still records WHY the status moved rather than being refused as a no-op.
      input.reason ?? 'restored to the active pipeline',
      undefined,
      { set: { withdrawnReason: null, withdrawnAt: null }, expectedVersion: input.version },
    );
    await auditService.record({
      entityRef: entityRef(id),
      action: 'statusChange',
      changes: [
        { field: 'status', old: before.status, new: 'new' },
        ...(input.reason === undefined
          ? []
          : [{ field: 'restoreReason', old: null, new: input.reason }]),
      ],
    });
    await emit(HrEvents.ApplicantRestored, {
      applicantId: id,
      code: updated.code,
      ...(updated.jobRequisitionId === null
        ? {}
        : { jobRequisitionId: String(updated.jobRequisitionId) }),
      sourceId: String(updated.sourceId),
    });
    return updated;
  }

  /**
   * Explicitly move a live applicant to the Job Offer stage. Offer eligibility is NEVER
   * automatic — completing interviews/evaluations does not qualify an applicant; HR moves
   * them here from any interview or evaluation stage when they judge the applicant ready.
   * Only moved applicants can receive an offer (enforced by the Job Offer service) and only
   * they surface in the New Job Offer picker. Idempotent when already moved; audited.
   */
  async moveToOffer(
    ctx: AuthContext,
    id: string,
    input: MoveApplicantToOffer,
    scope: ScopeSelector,
  ): Promise<ApplicantDoc> {
    const before = await applicantRepository.getById(id, scope);
    if (before.movedToOfferAt !== null) return before; // idempotent — already in the offer stage
    if (before.status !== 'new') {
      throw new BusinessRuleError(
        'only an applicant in the active pipeline can be moved to the offer stage',
      );
    }
    return this.moveToOfferStage(before, ctx.userId, input.version, input.note ?? null, scope);
  }

  /**
   * «اي حد يخلص كشف الطبي يظهر … ك جاهزون لعرض العمل» — the applicant who has just cleared every
   * check that applies to them is moved to the Job Offer stage by that clearance, and stands in
   * «عروض العمل» as «جاهز لعرض العمل» until somebody writes their offer. The same move HR makes by
   * hand (`moveToOffer`), recorded as made by whoever decided the last check — `null` for the boot
   * backfill. Nothing happens for an applicant already moved or no longer in the active pipeline.
   *
   * @returns whether the applicant was moved.
   */
  async moveToOfferOnceCleared(actorUserId: string | null, id: string): Promise<boolean> {
    const before = await applicantRepository.findById(id);
    if (before === null || before.movedToOfferAt !== null || before.status !== 'new') return false;
    await this.moveToOfferStage(before, actorUserId, before.__v, 'cleared every check', undefined);
    return true;
  }

  /** The move itself: stamped, audited, announced, and the stage's queue row opened (I11). */
  private async moveToOfferStage(
    before: ApplicantDoc,
    actorUserId: string | null,
    version: number,
    note: string | null,
    scope: ScopeSelector | undefined,
  ): Promise<ApplicantDoc> {
    const id = String(before._id);
    const updated = await applicantRepository.updateById(
      id,
      {
        movedToOfferAt: new Date(),
        movedToOfferBy: actorUserId === null ? null : new Types.ObjectId(actorUserId),
      },
      { by: actorUserId, version, scope },
    );
    await auditService.record({
      entityRef: entityRef(id),
      action: 'statusChange',
      changes: [
        { field: 'movedToOffer', old: false, new: true },
        ...(note === null ? [] : [{ field: 'moveToOfferNote', old: null, new: note }]),
      ],
    });
    await emit(HrEvents.ApplicantMovedToOffer, {
      applicantId: id,
      code: updated.code,
      ...(updated.jobRequisitionId === null
        ? {}
        : { jobRequisitionId: String(updated.jobRequisitionId) }),
      sourceId: String(updated.sourceId),
    });
    // Moving to the Job Offer stage opens that stage's queue row (I11).
    await materializeAfterMoveToOffer(id);
    return updated;
  }

  // ── Lifecycle (I13/I14) — every applicant status change goes through the engine ─────────────

  /**
   * Raise a lifecycle event on the applicant. The ONLY path that changes `applicant.status`:
   * the engine validates it against the lifecycle rules, writes the status and publishes the
   * event in one transaction. An event that does not apply (already rejected, already hired) is
   * a no-op, so the stage transition that raised it still stands.
   */
  async raiseLifecycleEvent(
    ctx: AuthContext,
    id: string,
    event: LifecycleEvent,
    reason: string,
    correlationId?: string,
    options?: { set?: Record<string, unknown>; expectedVersion?: number },
  ): Promise<ApplicantDoc> {
    const result = await unitOfWork(async (session) =>
      recruitmentWorkflowEngine.applyLifecycleEvent(
        ApplicantModel as unknown as Model<ApplicantLifecycleDoc>,
        id,
        event,
        ctx.userId,
        reason,
        session,
        correlationId,
        options,
      ),
    );
    // The engine returns null when the event does not apply (already terminal): either way the
    // caller wants the current document.
    void result;
    // Publish only AFTER the transaction commits (I15). Without this the lifecycle event and the
    // stage closures it performed would sit in the outbox until some unrelated transition flushed
    // it — so the timeline would lag, and reactivation (whose re-materialization is a consumer of
    // the event) would not re-open the candidate's stage at all.
    await recruitmentWorkflowEngine.flush();
    const current = await applicantRepository.findById(id);
    if (current === null) throw new NotFoundError();
    return current;
  }

  /**
   * Terminal rejection raised by an Initial-Screening rejection (Stage 2). Called only by the
   * screening service (cross-feature via the applicants barrel). Idempotent: an already-terminal
   * applicant is left untouched, never overridden.
   */
  async markRejectedByScreening(
    ctx: AuthContext,
    id: string,
    meta: { screeningId: string; reason: string },
    _scope: ScopeSelector,
  ): Promise<ApplicantDoc> {
    return this.raiseLifecycleEvent(ctx, id, 'permanentRejection', meta.reason);
  }

  /** Terminal rejection raised by a failed interview round (Stage 3). */
  async markRejectedByInterview(
    ctx: AuthContext,
    id: string,
    meta: { interviewId: string; reason: string },
    _scope: ScopeSelector,
  ): Promise<ApplicantDoc> {
    return this.raiseLifecycleEvent(ctx, id, 'permanentRejection', meta.reason);
  }

  /** Terminal rejection raised by a rejected evaluation phase. */
  async markRejectedByEvaluation(
    ctx: AuthContext,
    id: string,
    meta: { evaluationId: string; phaseKey: string; reason: string },
    _scope: ScopeSelector,
  ): Promise<ApplicantDoc> {
    return this.raiseLifecycleEvent(ctx, id, 'permanentRejection', meta.reason);
  }

  /**
   * Is this somebody a rejection put out, so that correcting it brings them back? Asked BEFORE the
   * correction is saved. Refuses the one return registration would refuse too: the same person
   * already active under another application.
   */
  async isOutByRejection(id: string): Promise<boolean> {
    const applicant = await applicantRepository.findById(id);
    if (applicant === null || applicant.status !== 'rejected') return false;
    await this.assertNoLiveTwin(applicant);
    return true;
  }

  private async assertNoLiveTwin(applicant: ApplicantDoc): Promise<void> {
    if (applicant.nationalId === null) return;
    if ((await applicantRepository.findLiveByNationalId(applicant.nationalId)) !== null) {
      throw new ConflictError(
        'a live applicant with this national ID already exists',
        ErrorCodes.APPLICANT_ALREADY_ACTIVE,
      );
    }
  }

  /**
   * Re-enter the pipeline once a rejection is corrected (`rejected` → `new`). Somebody rejected at
   * more than one stage stays out until the last of those decisions is corrected. Idempotent: a
   * non-rejected applicant is untouched.
   */
  async reactivateFromRejection(
    ctx: AuthContext,
    id: string,
    meta: { reason: string },
  ): Promise<void> {
    const applicant = await applicantRepository.findById(id);
    if (applicant === null || applicant.status !== 'rejected') return;
    if (rejectionsIn(await liveStageRows(id)).length > 0) return;
    await this.raiseLifecycleEvent(ctx, id, 'reactivation', meta.reason);
  }

  // ── Bulk (generic per-row-audited executor — §9) ────────────────────────────

  async bulk(
    ctx: AuthContext,
    input: BulkApplicants,
    scope: ScopeSelector,
  ): Promise<BulkActionResultDto> {
    return runBulk(
      input.ids,
      async (id) => {
        const current = await applicantRepository.getById(id, scope);
        switch (input.action) {
          case 'withdraw':
            await this.withdraw(
              ctx,
              id,
              { reason: input.reason ?? 'bulk withdraw', version: current.__v },
              scope,
            );
            return;
          case 'moveToOffer':
            await this.moveToOffer(ctx, id, { version: current.__v }, scope);
            return;
          case 'moveToScreening':
            // I11 — the screening row is materialized at registration, so "move to screening" is
            // exactly "make sure that row exists". Idempotent, and the repair for a candidate
            // registered before materialization existed.
            await materializeAfterRegistration(id);
            return;
          case 'reassign':
            // RW17 — ONE placement applied across the selection; each candidate is still checked
            // against the editing window on its own, so an ineligible one fails as that item alone.
            await this.reassign(
              ctx,
              id,
              {
                placement: input.placement as ReassignPlacement['placement'],
                reason: input.reason as string,
                source: 'manual',
                version: current.__v,
              },
              scope,
            );
            return;
        }
      },
      {
        entityType: 'applicant',
        action: input.action,
        actorUserId: ctx.userId,
        reason: input.reason ?? null,
      },
    );
  }

  /**
   * RW1 — the single writer of `placement` and its scope mirrors `branchId` (ADR-015) and
   * `departmentId` (F-REQ-1). The
   * reassignment feature composes the whole act (history, stage scopes, timeline, offer revision)
   * and calls this for the applicant's own row, so the mirror can never drift.
   */
  async writePlacement(
    ctx: AuthContext,
    id: string,
    version: number,
    scope: ScopeSelector,
    set: Pick<ApplicantDoc, 'placement' | 'placementLabel' | 'placementHistory'> & {
      branchId: ApplicantDoc['branchId'];
      departmentId: ApplicantDoc['departmentId'];
    },
  ): Promise<ApplicantDoc> {
    return applicantRepository.updateById(id, set, { by: ctx.userId, version, scope });
  }

  /**
   * RW2 — reassign a live candidate's Position and/or Branch. Its own audited action with a
   * mandatory reason and its own permission, never a field edit. Implemented in
   * `placement-reassign.ts`; exposed here so the feature keeps ONE public service.
   */
  async reassign(
    ctx: AuthContext,
    id: string,
    input: ReassignPlacement,
    scope: ScopeSelector,
  ): Promise<ApplicantDoc> {
    return reassignThroughSeam<ApplicantDoc>(ctx, id, input, scope);
  }

  // ── Export (audited, PII-masked by default — §9) ────────────────────────────

  async export(
    ctx: AuthContext,
    query: ExportApplicantsQuery,
    scope: ScopeSelector,
    unmask: boolean,
  ): Promise<{ csv: string; rowCount: number }> {
    const rows = await applicantRepository.streamForExport(
      await this.withAppliedBefore(query, this.toFilter(query)),
      scope,
      APPLICANT_EXPORT_MAX_ROWS,
    );
    const headers = [
      'code',
      'status',
      'fullNameAr',
      'fullNameEn',
      'nationalId',
      'gender',
      'primaryPhone',
      'email',
      'identityVerification',
      'intakeChannel',
      'createdAt',
    ];
    const lines = [headers.join(',')];
    for (const doc of rows) {
      const row = applicantExportRow(doc, unmask);
      lines.push(headers.map((h) => csvEscape(row[h] ?? '')).join(','));
    }
    await auditService.record({
      entityRef: { moduleId: 'hr', entityType: 'applicantExport', entityId: ctx.userId },
      action: 'export',
      changes: [
        { field: 'rowCount', old: null, new: rows.length },
        { field: 'unmasked', old: null, new: unmask },
      ],
    });
    return { csv: lines.join('\r\n'), rowCount: rows.length };
  }

  // ── Attachments (bytes via the platform Files service — §2.2) ───────────────

  async addAttachment(
    ctx: AuthContext,
    id: string,
    binary: UploadedBinary,
    meta: { title: string; categoryId: string; notes?: string | undefined },
    scope: ScopeSelector,
  ): Promise<{ fileId: string }> {
    const applicant = await applicantRepository.getById(id, scope);
    const file = await fileService.upload(
      ctx,
      {
        moduleId: 'hr',
        entityType: 'applicant',
        entityId: String(applicant._id),
        categoryId: meta.categoryId,
        displayName: meta.title,
        visibility: 'private',
        tags: [],
        ...(meta.notes === undefined ? {} : { description: meta.notes }),
      },
      binary,
    );
    await applicantRepository.adjustAttachmentCount(id, 1);
    // I5 — an attachment put on the file is something that happened TO this person, so it belongs
    // on their history and not only in the files list and the audit trail.
    await recruitmentTimelineService.recordFileEvent({
      applicantId: id,
      applicantCode: applicant.code,
      branchId: applicant.branchId,
      actorUserId: ctx.userId,
      actorKind: 'user',
      type: 'attachmentAdded',
      subject: { key: meta.title },
      ...(meta.notes === undefined || meta.notes.trim() === '' ? {} : { note: meta.notes.trim() }),
      discriminator: `attachment:${String(file._id)}:added`,
      metadata: { fileId: String(file._id), fileName: file.originalName },
    });
    return { fileId: String(file._id) };
  }

  async listAttachments(id: string, scope: ScopeSelector): Promise<unknown[]> {
    await applicantRepository.getById(id, scope);
    const page = await fileService.list(
      {
        moduleId: 'hr',
        entityType: 'applicant',
        entityId: id,
        page: 1,
        pageSize: 100,
        sortDir: 'desc',
      },
      scope,
    );
    return page.items.map((f) => fileService.toDto(f));
  }

  async removeAttachment(
    ctx: AuthContext,
    id: string,
    fileId: string,
    scope: ScopeSelector,
  ): Promise<void> {
    const applicant = await applicantRepository.getById(id, scope);
    // Read the file's name BEFORE it goes, or the history can only say that something was removed.
    const going = await fileService.getById(fileId, scope, ctx).catch(() => null);
    await fileService.softDelete(ctx, fileId, scope);
    await applicantRepository.adjustAttachmentCount(id, -1);
    await recruitmentTimelineService.recordFileEvent({
      applicantId: id,
      applicantCode: applicant.code,
      branchId: applicant.branchId,
      actorUserId: ctx.userId,
      actorKind: 'user',
      type: 'attachmentRemoved',
      subject: { key: going?.displayName ?? going?.originalName ?? fileId },
      discriminator: `attachment:${fileId}:removed`,
      metadata: { fileId },
    });
  }

  /**
   * Applicant counts per lifecycle status, for the aggregated stage counters (RW15/I3). One
   * grouped query, scoped like every other read.
   */
  async statusCounts(
    branchId: string | undefined,
    scope: ScopeSelector,
  ): Promise<Record<string, number>> {
    return applicantRepository.countByStatus(
      branchId === undefined ? {} : { branchId: new Types.ObjectId(branchId) },
      scope,
    );
  }

  /** Since when the first of those still `new` has waited. */
  async oldestWaiting(scope: ScopeSelector): Promise<Date | null> {
    return (await applicantRepository.countWaiting({ status: 'new' }, scope)).oldestAt;
  }

  /** How many applied from an instant on: the list, opened with that `createdFrom`. */
  async countSince(from: Date, scope: ScopeSelector): Promise<number> {
    return applicantRepository.count({ createdAt: { $gte: from } }, scope);
  }
}

export const applicantService = new ApplicantService();
