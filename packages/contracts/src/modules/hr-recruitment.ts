// HR / Recruitment — Applicants (Sprint 4.1, Stage 1). Shared contracts for the first
// Layer 2 business module. Scope is Stage 1 (Applicants) only: nothing here describes
// Screening (Stage 2) or later. Frozen plan: docs/12-planning/sprint-4.1-plan.md.
import { z } from 'zod';
import {
  integer,
  partialKeepAbsent,
  utf16Length,
  utf16Max,
  utf16Min,
  zod3Number,
} from '../common/zod-compat.js';
import {
  AddressSchema,
  EmailSchema,
  LocalizedStringSchema,
  NationalIdSchema,
  PaginationQuerySchema,
  PhoneNumberSchema,
  PostalCodeSchema,
  arabicName,
  englishName,
  objectId,
  type Address,
  type LocalizedString,
  booleanQuery,
  listQuery,
} from '../common/index.js';
import {
  ApplicantFormAnswerSchema,
  RecruitmentFormSnapshotSchema,
  type ApplicantFormAnswerDto,
  type RecruitmentFormSnapshotDto,
} from './hr-recruitment-form.js';
import {
  PlacementSchema,
  type PlacementChangeDto,
  type PlacementDto,
  type PlacementLabelDto,
  type StageRefDto,
} from './hr-recruitment-workflow.js';

// ── Closed vocabularies ─────────────────────────────────────────────────────

export const GENDERS = ['male', 'female'] as const;
export const GenderSchema = z.enum(GENDERS);
export type Gender = z.infer<typeof GenderSchema>;

/**
 * The applicant's single lifecycle enum (I10/I13). `new` = live in the active pipeline; `hired`,
 * `rejected` and `withdrawn` are terminal. A `rejected` or `withdrawn` applicant leaves the live
 * National-ID uniqueness set, so the number frees up for a fresh application.
 *
 * `hired` is the terminal SUCCESS state, set by the workflow engine at employee creation. Before
 * the refactor a hired candidate stayed `new` for ever and their outcome was readable only by
 * looking for an Employee row elsewhere — exactly the inference I11 removes. The boot migration
 * backfills candidates who already have an Employee.
 */
/**
 * «مسح نهائي» — permanently delete one applicant, from anywhere in the recruitment cycle.
 *
 * The CODE is typed back, and that is the whole body: a permanent delete has no undo, so the one
 * thing the request carries is proof that whoever sent it knew WHICH candidate it was for. An id
 * alone — copied from a URL, left in a tab, repeated by a script — is not enough to erase somebody.
 */
export const PurgeApplicantSchema = z
  .object({ confirmCode: z.string().trim().min(1).check(utf16Max(32)) })
  .strict();
export type PurgeApplicant = z.infer<typeof PurgeApplicantSchema>;

/** What the erasure took, said back once. */
export interface ApplicantPurgeReportDto {
  code: string;
  fullNameAr: string;
  rowsDeleted: number;
  filesRemoved: number;
  /** Files whose bytes could not be removed; each needs a hand. Empty on a clean run. */
  fileFailures: { id: string; reason: string }[];
}

export const APPLICANT_STATUSES = ['new', 'hired', 'rejected', 'withdrawn'] as const;
export const ApplicantStatusSchema = z.enum(APPLICANT_STATUSES);
export type ApplicantStatus = z.infer<typeof ApplicantStatusSchema>;

export const IDENTITY_VERIFICATION_STATES = ['unverified', 'verified'] as const;
export const IdentityVerificationSchema = z.enum(IDENTITY_VERIFICATION_STATES);
export type IdentityVerification = z.infer<typeof IdentityVerificationSchema>;

/** How an applicant physically entered the system (not the same as source, §2.1). */
export const APPLICANT_INTAKE_CHANNELS = ['internal', 'web', 'mobile', 'integration'] as const;
export const ApplicantIntakeChannelSchema = z.enum(APPLICANT_INTAKE_CHANNELS);
export type ApplicantIntakeChannel = z.infer<typeof ApplicantIntakeChannelSchema>;

/** How a source catalog entry is used — drives which structured detail it may carry. */
export const NationalIdCardSideSchema = z.enum(['front', 'back', 'portrait']);
export const APPLICANT_SOURCE_KINDS = ['manual', 'publicForm', 'integration'] as const;
export const ApplicantSourceKindSchema = z.enum(APPLICANT_SOURCE_KINDS);
export type ApplicantSourceKind = z.infer<typeof ApplicantSourceKindSchema>;

export const MILITARY_STATUSES = [
  'completed',
  'exempted',
  'postponed',
  'serving',
  'notApplicable',
] as const;
export const MilitaryStatusSchema = z.enum(MILITARY_STATUSES);
export type MilitaryStatus = z.infer<typeof MilitaryStatusSchema>;

export const MARITAL_STATUSES = ['single', 'married', 'divorced', 'widowed'] as const;
export const MaritalStatusSchema = z.enum(MARITAL_STATUSES);
export type MaritalStatus = z.infer<typeof MaritalStatusSchema>;

export const CONTACT_CHANNELS = ['phone', 'email', 'whatsapp'] as const;
export const ContactChannelSchema = z.enum(CONTACT_CHANNELS);
export type ContactChannel = z.infer<typeof ContactChannelSchema>;

export const EDUCATION_LEVELS = [
  'none',
  'primary',
  'preparatory',
  'secondary',
  'diploma',
  'bachelor',
  'master',
  'doctorate',
] as const;
export const EducationLevelSchema = z.enum(EDUCATION_LEVELS);
export type EducationLevel = z.infer<typeof EducationLevelSchema>;

// ── Applicant sources (admin-managed reference catalog, §3) ─────────────────

export const CreateApplicantSourceSchema = z
  .object({
    key: z.string().regex(/^[a-z][a-zA-Z0-9.]{1,49}$/),
    name: LocalizedStringSchema,
    kind: ApplicantSourceKindSchema.default('manual'),
    /** Whether recruiters must attach structured detail (referrer, agency, external ref). */
    requiresDetail: z.boolean().default(false),
    /**
     * The platform's logo for this source. A REFERENCE into the Files service — never the image
     * itself. Bytes belong in storage, where they are versioned, scanned, retained and served
     * through the same audited path as every other upload; a picture inlined into a catalog row
     * would be none of those things.
     */
    iconFileId: objectId().nullish(),
  })
  .strict();
export type CreateApplicantSource = z.infer<typeof CreateApplicantSourceSchema>;

export const UpdateApplicantSourceSchema = z
  .object({
    name: LocalizedStringSchema.optional(),
    kind: ApplicantSourceKindSchema.optional(),
    requiresDetail: z.boolean().optional(),
    active: z.boolean().optional(),
    /** `null` clears the icon; omitting it leaves the current one alone. */
    iconFileId: objectId().nullish(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type UpdateApplicantSource = z.infer<typeof UpdateApplicantSourceSchema>;

export const ListApplicantSourcesQuerySchema = PaginationQuerySchema.extend({
  /**
   * `booleanQuery`, not `z.coerce.boolean`: the screen sends the text «false» for «غير نشط», which a
   * coercion reads as true — the inactive filter answered with the active sources.
   */
  active: booleanQuery().optional(),
  /** The kinds asked about, ORed — «هنخلي كل الفلترز multi». One value still parses. */
  kind: listQuery(ApplicantSourceKindSchema),
}).strict();
export type ListApplicantSourcesQuery = z.infer<typeof ListApplicantSourcesQuerySchema>;

export interface ApplicantSourceDto {
  id: string;
  key: string;
  name: LocalizedString;
  kind: ApplicantSourceKind;
  requiresDetail: boolean;
  active: boolean;
  /** Files-service id of the platform's logo, or `null` for the default mark. */
  iconFileId: string | null;
  version: number;
}

// ── Applicant business-data sub-objects (§7) ────────────────────────────────

const ExpectedSalarySchema = z
  .object({
    amount: zod3Number().nonnegative(),
    currency: z.string().check(utf16Length(3)).default('EGP'),
  })
  .strict();

export const MilitaryServiceSchema = z
  .object({
    status: MilitaryStatusSchema,
    certificateRef: z.string().check(utf16Max(100)).optional(),
    completedAt: z.coerce.date().optional(),
  })
  .strict();

export const EducationSchema = z
  .object({
    level: EducationLevelSchema,
    institution: z.string().check(utf16Max(200)).optional(),
    specialization: z.string().check(utf16Max(200)).optional(),
    graduationYear: zod3Number().check(integer()).min(1950).max(2100).optional(),
    grade: z.string().check(utf16Max(50)).optional(),
  })
  .strict();

export const ExperienceEntrySchema = z
  .object({
    employer: z.string().min(1).check(utf16Max(200)),
    position: z.string().check(utf16Max(200)).optional(),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
    leavingReason: z.string().check(utf16Max(500)).optional(),
  })
  .strict();

export const DrivingLicenseSchema = z
  .object({
    class: z.string().min(1).check(utf16Max(50)), // e.g. "private", "1st", "2nd", "3rd" grade
    expiry: z.coerce.date().optional(),
  })
  .strict();

export const ReferenceSchema = z
  .object({
    name: z.string().min(1).check(utf16Max(200)),
    relationship: z.string().check(utf16Max(100)).optional(),
    phone: z.string().check(utf16Max(30)).optional(),
  })
  .strict();

/** Structured detail a source may carry (referral employee, agency, external ref) — §3. */
const SourceDetailSchema = z
  .object({
    referrerUserId: objectId().optional(),
    agencyName: z.string().check(utf16Max(200)).optional(),
    externalPlatform: z.string().check(utf16Max(100)).optional(),
    externalId: z.string().check(utf16Max(200)).optional(),
    note: z.string().check(utf16Max(500)).optional(),
  })
  .strict();

// ── Applicant registration & updates ────────────────────────────────────────

/**
 * The identity block. The Arabic full name and the National ID are required at registration;
 * everything else is optional. Birth date, gender and place of birth are derived server-side
 * from the National ID and never trusted from the client.
 *
 * THE NATIONAL ID WAS OPTIONAL, AND IS NOT ANY MORE. Sprint 4.1 (OQ-24) allowed ID-less
 * registration — an applicant could be created on a name alone and supply the number later at
 * the ID gate. That is retired by an explicit business decision: a person entering this system
 * is identified by their National ID at the moment they are created.
 *
 * What that decision does NOT touch, on purpose:
 *   · editing — `UpdateEmployeePersonalSchema` takes `IdentityInputSchema.partial()`, so every
 *     existing record, including the ID-less ones already in the database, still saves;
 *   · the ID gate — `ConfirmApplicantIdentitySchema` keeps its optional National ID, which is
 *     how those existing records get one.
 *
 * The rule therefore binds the two CREATE paths (`RegisterApplicantSchema`,
 * `DirectRegisterEmployeeSchema`) and nothing else.
 */
export const IdentityInputSchema = z
  .object({
    fullNameAr: arabicName(z.string().check(utf16Min(2)).check(utf16Max(200))),
    fullNameEn: englishName(z.string().check(utf16Max(200))).optional(),
    // Required. `NationalIdSchema` trims and folds Arabic-Indic digits to ASCII before judging,
    // so "  ٢٩٨…  " is the same number and "   " fails the format check rather than slipping
    // through as a blank — no separate emptiness rule is needed or wanted here.
    nationalId: NationalIdSchema,
    nationality: z.string().check(utf16Max(100)).default('Egyptian'),
    photoFileId: objectId().optional(),
    maritalStatus: MaritalStatusSchema.optional(),
    dependentsCount: zod3Number().check(integer()).min(0).max(50).optional(),
    /** Read from the National-ID card (back). Free text — Egypt records a small set. */
    religion: z.string().check(utf16Max(100)).optional(),
    /**
     * Mother's name — required by the SECURITY CHECK form, and by nothing else in this system.
     *
     * Typed by hand, never derived: it is printed on the back of the National-ID card, but this
     * field is not wired to the OCR seam, so what a recruiter enters is what the form carries.
     * Deliberately NOT `arabicName`: a name may legitimately be recorded in either script here,
     * and a rejected save is a worse failure than a Latin spelling on one row.
     */
    motherName: z.string().trim().check(utf16Min(2)).check(utf16Max(200)).optional(),
    /** National-ID card expiry (read from the card front; not derivable from the number). */
    nationalIdExpiry: z.coerce.date().optional(),
  })
  .strict();

export const ContactInputSchema = z
  .object({
    primaryPhone: PhoneNumberSchema,
    secondaryPhone: PhoneNumberSchema.optional(),
    email: EmailSchema.optional(),
    preferredContactChannel: ContactChannelSchema.optional(),
  })
  .strict();

/**
 * An applicant's address. Egypt Post codes are five digits, and the governorate/city pair is
 * chosen from the catalog rather than typed, so the same place is not spelled three ways across
 * three records. Only the postal code is refined here: the catalog is a UI affordance, and a
 * legacy record whose city predates the catalog must still be updatable.
 */
/**
 * An applicant's address is never REQUIRED, in whole or in part: registering someone needs only
 * their name, phone and National ID. Whatever part of the address was typed (or read off the
 * card) is kept, and a missing part is stored as ''.
 */
export const ApplicantAddressSchema = AddressSchema.extend({
  line1: z.string().trim().check(utf16Max(500)).default(''),
  city: z.string().trim().check(utf16Max(200)).default(''),
  governorate: z.string().trim().check(utf16Max(200)).default(''),
  postalCode: PostalCodeSchema.optional(),
});

export const RegisterApplicantSchema = z
  .object({
    // Application context (§7 group 9). Historically mandatory (BD-001), but direct intake
    // from the Applicants screen is now supported: the requisition is OPTIONAL and, when the
    // future Job Requests module lands, an applicant can be linked to a requisition later.
    jobRequisitionId: objectId().optional(),
    branchId: objectId().optional(),
    /**
     * The National-ID images just scanned, to be filed against this applicant.
     *
     * The scan runs BEFORE the applicant exists, so its uploads land on a scratch reference and
     * cannot name an owner yet. Passing the ids here lets the server copy them onto the applicant
     * it is creating, in the National-ID category — which is how the security-check package finds
     * a card to print. At most three: the front and the back of one card, and the holder's
     * photograph cut from the front.
     *
     * Optional, and a failure to copy never fails a registration: a person joining the pipeline
     * matters more than an image, and an uncopied card can be attached by hand afterwards.
     */
    nationalIdCardFileIds: z.array(objectId()).max(3).optional(),
    /**
     * Which image each of `nationalIdCardFileIds` is, position for position. Optional: without it
     * the images are filed as before, numbered rather than named.
     */
    nationalIdCardSides: z.array(NationalIdCardSideSchema).max(3).optional(),
    /**
     * Position + Branch at intake (RW1). Optional — a walk-in with no target seat is normal;
     * the placement is completed later and stays editable until Offer Acceptance (RW2/RW3).
     * When both are supplied, `placement.branchId` wins and `branchId` follows it.
     */
    placement: partialKeepAbsent(PlacementSchema).optional(),
    /**
     * Where the applicant came from. Optional: when omitted the server files the registration
     * under the intake form's internal source, or the built-in "Direct registration" source when
     * none is set — so HR can always add someone by hand.
     */
    sourceId: objectId().optional(),
    sourceDetail: SourceDetailSchema.optional(),
    intakeChannel: ApplicantIntakeChannelSchema.default('internal'),
    expectedSalary: ExpectedSalarySchema.optional(),
    earliestStartDate: z.coerce.date().optional(),
    willingToRelocate: z.boolean().optional(),
    willingToTravel: z.boolean().optional(),
    willingToShiftWork: z.boolean().optional(),
    // Identity + contact + address.
    identity: IdentityInputSchema,
    contact: ContactInputSchema,
    officialAddress: ApplicantAddressSchema.optional(),
    currentAddress: ApplicantAddressSchema.optional(),
    // Richer groups (optional at registration).
    military: MilitaryServiceSchema.optional(),
    education: EducationSchema.optional(),
    experience: z.array(ExperienceEntrySchema).max(30).optional(),
    drivingLicenses: z.array(DrivingLicenseSchema).max(10).optional(),
    certifications: z
      .array(z.string().check(utf16Max(200)))
      .max(50)
      .optional(),
    references: z.array(ReferenceSchema).max(20).optional(),
    externalRef: z
      .object({
        platform: z.string().check(utf16Max(100)),
        externalId: z.string().check(utf16Max(200)),
      })
      .strict()
      .optional(),
    /** Answers to the intake form's custom questions — see `hr-recruitment-form`. */
    formAnswers: z.array(ApplicantFormAnswerSchema).max(60).optional(),
    /** The form as published at submission time; set by the public intake, never by a client. */
    formSnapshot: RecruitmentFormSnapshotSchema.optional(),
    /**
     * Optional idempotency key so a retried intake (e.g. a re-submitted integration
     * payload) never creates a duplicate applicant.
     */
    intakeKey: z.string().min(1).check(utf16Max(200)).optional(),
  })
  .strict();
export type RegisterApplicant = z.infer<typeof RegisterApplicantSchema>;

/**
 * Edits after registration; identity-derived fields are never client-set here.
 *
 * Placement (Position + Branch) is DELIBERATELY ABSENT: moving a candidate is an explicit,
 * reason-carrying, audited action (`POST /hr/applicants/:id/reassign`, RW2) so a routine data
 * correction can never silently reassign someone.
 */
export const UpdateApplicantSchema = z
  .object({
    fullNameAr: arabicName(z.string().check(utf16Min(2)).check(utf16Max(200))).optional(),
    fullNameEn: englishName(z.string().check(utf16Max(200))).optional(),
    motherName: z.string().trim().check(utf16Min(2)).check(utf16Max(200)).optional(),
    contact: ContactInputSchema.partial().optional(),
    officialAddress: ApplicantAddressSchema.optional(),
    currentAddress: ApplicantAddressSchema.optional(),
    expectedSalary: ExpectedSalarySchema.optional(),
    earliestStartDate: z.coerce.date().optional(),
    willingToRelocate: z.boolean().optional(),
    willingToTravel: z.boolean().optional(),
    willingToShiftWork: z.boolean().optional(),
    military: MilitaryServiceSchema.optional(),
    education: EducationSchema.optional(),
    experience: z.array(ExperienceEntrySchema).max(30).optional(),
    drivingLicenses: z.array(DrivingLicenseSchema).max(10).optional(),
    certifications: z
      .array(z.string().check(utf16Max(200)))
      .max(50)
      .optional(),
    references: z.array(ReferenceSchema).max(20).optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type UpdateApplicant = z.infer<typeof UpdateApplicantSchema>;

/**
 * Confirm the identity block (§2.1 rule 4). Supplying/replacing the National ID here is
 * the ID-gate path for an applicant who registered ID-less; the number is re-validated
 * and derived fields recomputed server-side. Confirmation flips identity to `verified`.
 */
export const ConfirmApplicantIdentitySchema = z
  .object({
    nationalId: NationalIdSchema.optional(),
    fullNameAr: z.string().check(utf16Min(2)).check(utf16Max(200)).optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type ConfirmApplicantIdentity = z.infer<typeof ConfirmApplicantIdentitySchema>;

export const WithdrawApplicantSchema = z
  .object({
    reason: z.string().min(1).check(utf16Max(500)),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type WithdrawApplicant = z.infer<typeof WithdrawApplicantSchema>;

/**
 * Restore a withdrawn applicant back into the active pipeline (status → `new`). All prior
 * history — screening, interviews, offers, audit, timeline — is preserved (nothing is deleted);
 * the applicant simply becomes live again from wherever they were. Version-checked + audited.
 */
export const RestoreApplicantSchema = z
  .object({
    reason: z.string().check(utf16Max(500)).optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type RestoreApplicant = z.infer<typeof RestoreApplicantSchema>;

/**
 * Explicitly move a live applicant to the Job Offer stage. Offer eligibility is NEVER automatic:
 * completing interviews/evaluations does not qualify an applicant — HR moves them here from any
 * interview or evaluation stage when they judge the applicant ready, and only moved applicants
 * appear in the New Job Offer screen. Version-checked + audited; idempotent when already moved.
 */
export const MoveApplicantToOfferSchema = z
  .object({
    note: z.string().check(utf16Max(500)).optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type MoveApplicantToOffer = z.infer<typeof MoveApplicantToOfferSchema>;

// ── Attachments (via the platform Files service, §2.2) ──────────────────────

export const AddApplicantAttachmentSchema = z
  .object({
    title: z.string().min(1).check(utf16Max(200)),
    categoryId: objectId(),
    notes: z.string().check(utf16Max(1000)).optional(),
  })
  .strict();
export type AddApplicantAttachment = z.infer<typeof AddApplicantAttachmentSchema>;

// ── OCR assist (National ID) — the extraction seam (§6, OQ-30 abstraction) ──

export const OcrExtractNationalIdSchema = z
  .object({
    frontFileId: objectId().optional(),
    backFileId: objectId().optional(),
  })
  .strict()
  .refine((v) => v.frontFileId !== undefined || v.backFileId !== undefined, {
    message: 'at least one of frontFileId / backFileId is required',
  });
export type OcrExtractNationalId = z.infer<typeof OcrExtractNationalIdSchema>;

export interface OcrFieldDto {
  value: string;
  confidence: 'high' | 'medium' | 'low';
}

/**
 * What the reader thought of the PHOTOGRAPH — never of the card or its holder.
 *
 *   * `ok`       — read it as it is.
 *   * `degraded` — read, but the values off this side are worth a careful look.
 *   * `reject`   — the photograph is not readable. Whatever the reader guessed off this side is
 *                  a guess, and the review leaves those fields EMPTY rather than filling them in:
 *                  a wrong religion typed into a record is worse than an empty box, because an
 *                  empty box is obviously unfinished and a wrong value is not.
 */
export const OCR_QUALITY_VERDICTS = ['ok', 'degraded', 'reject'] as const;
export type OcrQualityVerdict = (typeof OCR_QUALITY_VERDICTS)[number];

/**
 * Reason codes the reader may give for a verdict below `ok`, worst first. A code the API does not
 * know is dropped rather than passed on: the review turns each one into words, and a code it
 * cannot name would reach the screen as itself.
 */
export const OCR_QUALITY_REASONS = [
  'card_not_located',
  'too_small',
  'blurred',
  'glare',
  'low_contrast',
  'bad_aspect',
] as const;
export type OcrQualityReason = (typeof OCR_QUALITY_REASONS)[number];

export interface OcrSideQualityDto {
  verdict: OcrQualityVerdict;
  /** Known reason codes only — see `OCR_QUALITY_REASONS`. Empty when the verdict is `ok`. */
  reasons: string[];
}

/**
 * Result of an OCR attempt over the National-ID card (front + back read together). Every
 * field carries a confidence band; NOTHING is trusted — the user reviews and edits every
 * value before it is saved (§2.1 rule 4). Fields that can be computed from the number
 * (birth date, gender, governorate) are NOT OCR'd — they are `derived` deterministically.
 */
export interface OcrExtractionDto {
  available: boolean; // false when no real provider is wired (OQ-30 null stub)
  nationalId: OcrFieldDto | null;
  fullNameAr: OcrFieldDto | null;
  /** Suggested English name (transliteration of the Arabic name); freely editable. */
  fullNameEn: OcrFieldDto | null;
  /** Full official address as one string (front); the review step splits/edits it. */
  address: OcrFieldDto | null;
  /** City / administrative area, when the card exposes it separately from the address. */
  city: OcrFieldDto | null;
  /** Marital status read from the back (raw text; the review step maps it to the enum). */
  maritalStatus: OcrFieldDto | null;
  /** Religion read from the back (raw text). */
  religion: OcrFieldDto | null;
  /** National-ID card expiry date (ISO), read from the front. */
  nationalIdExpiry: OcrFieldDto | null;
  /** Deterministically derived from the number when present (birth date, gender, governorate). */
  derived: { birthDate: string; gender: Gender; governorate: string } | null;
  /**
   * The card as the reader saw it (cut out, turned upright) and the holder's photograph cut from
   * the front, as `data:image/jpeg;base64,…` URLs — so the review can show the card beside the
   * values read from it. Shown, never stored. Absent when the reader returned none.
   */
  images?: OcrImagesDto;
  /**
   * What the reader thought of each photograph it was given. Optional: an older reader sends none,
   * and then the review behaves exactly as it did before — every field filled, nothing marked.
   */
  quality?: { front?: OcrSideQualityDto; back?: OcrSideQualityDto };
}

export interface OcrImagesDto {
  cardFront?: string;
  cardBack?: string;
  portrait?: string;
}

// ── List / search / export ──────────────────────────────────────────────────

/**
 * «قدّم من قبل» on the applicants list — by the same rules as the mark on a row: `any` applied
 * before (in ECMS or on the old sheet), `rejected` was rejected in one of those, `possible` is
 * matched only by phone or name and waits for HR to say whether it is the same person.
 */
export const APPLIED_BEFORE_FILTERS = ['any', 'rejected', 'possible'] as const;
export const AppliedBeforeFilterSchema = z.enum(APPLIED_BEFORE_FILTERS);
export type AppliedBeforeFilter = z.infer<typeof AppliedBeforeFilterSchema>;

export const ListApplicantsQuerySchema = PaginationQuerySchema.extend({
  status: listQuery(ApplicantStatusSchema),
  sourceId: listQuery(objectId()),
  intakeChannel: listQuery(ApplicantIntakeChannelSchema),
  jobRequisitionId: objectId().optional(),
  branchId: objectId().optional(),
  identityVerification: listQuery(IdentityVerificationSchema),
  duplicateOnly: z.coerce.boolean().optional(),
  hasAttachments: z.coerce.boolean().optional(),
  appliedBefore: AppliedBeforeFilterSchema.optional(),
  /**
   * True → ONLY the candidates filed in no branch and no department yet.
   *
   * Their own queue, because they are the ones needing an action no screen used to ask for: a
   * candidate from the public Apply page picks no branch, so they arrive unplaced and stay that
   * way until HR places them during screening. `branchId` filters FOR a branch and can never
   * express «has none», so this is a flag of its own rather than a sentinel value.
   */
  unassigned: z.coerce.boolean().optional(),
  /** True → only applicants explicitly moved to the Job Offer stage (the New Offer pool). */
  movedToOffer: z.coerce.boolean().optional(),
  createdFrom: z.coerce.date().optional(),
  createdTo: z.coerce.date().optional(),
  /** Free-text: Arabic-normalized name / applicant code / national ID / phone (partial). */
  search: z.string().check(utf16Max(200)).optional(),
}).strict();
export type ListApplicantsQuery = z.infer<typeof ListApplicantsQuerySchema>;

/** Export reuses the list filter; `search` and paging are ignored (whole filtered set). */
export const ExportApplicantsQuerySchema = ListApplicantsQuerySchema.omit({
  page: true,
  pageSize: true,
}).strict();
export type ExportApplicantsQuery = z.infer<typeof ExportApplicantsQuerySchema>;

// ── Bulk (generic, per-row-audited executor — §9, OQ-27 minimal) ────────────

export const BULK_APPLICANT_ACTIONS = [
  'withdraw',
  'moveToScreening',
  'moveToOffer',
  'reassign',
] as const;
export const BulkApplicantActionSchema = z.enum(BULK_APPLICANT_ACTIONS);
export type BulkApplicantAction = z.infer<typeof BulkApplicantActionSchema>;

export const BulkApplicantsSchema = z
  .object({
    action: BulkApplicantActionSchema,
    ids: z.array(objectId()).min(1).max(200),
    reason: z.string().min(1).check(utf16Max(500)).optional(),
    /** Required for the `reassign` action — one placement applied to the whole selection (RW17). */
    placement: PlacementSchema.optional(),
  })
  .strict()
  .refine((v) => v.action !== 'withdraw' || (v.reason !== undefined && v.reason.length > 0), {
    path: ['reason'],
    message: 'a reason is required to withdraw applicants',
  })
  .refine((v) => v.action !== 'reassign' || (v.placement !== undefined && v.reason !== undefined), {
    path: ['placement'],
    message: 'a placement and a reason are required to reassign applicants',
  });
export type BulkApplicants = z.infer<typeof BulkApplicantsSchema>;

// ── Applicant DTO ───────────────────────────────────────────────────────────

export interface ApplicantChannelContact {
  primaryPhone: string;
  secondaryPhone: string | null;
  email: string | null;
  preferredContactChannel: ContactChannel | null;
}

export interface ApplicantDto {
  id: string;
  code: string;
  status: ApplicantStatus;
  /** null for a direct intake with no linked Job Request (the link may be added later). */
  jobRequisitionId: string | null;
  /**
   * The ADR-015 data-scope field. Kept in sync with `placement.branchId` by the applicant
   * service (its single writer) so every existing scope query and index keeps working.
   */
  branchId: string | null;
  /**
   * CURRENT Position + Branch (RW1). The board, every queue and every counter show this;
   * historical stage records show their own immutable snapshot instead (RW4a).
   */
  placement: PlacementDto;
  placementLabel: PlacementLabelDto;
  /** Every reassignment, oldest first; never truncated (RW2). */
  placementHistory: PlacementChangeDto[];
  sourceId: string;
  sourceDetail: {
    referrerUserId?: string;
    agencyName?: string;
    externalPlatform?: string;
    externalId?: string;
    note?: string;
  } | null;
  intakeChannel: ApplicantIntakeChannel;
  identityVerification: IdentityVerification;
  // Identity
  fullNameAr: string;
  fullNameEn: string | null;
  nationalIdMasked: string | null; // masked by default (Security Architecture §3)
  birthDate: string | null;
  gender: Gender | null;
  nationality: string;
  placeOfBirth: string | null;
  photoFileId: string | null;
  maritalStatus: MaritalStatus | null;
  religion: string | null;
  /** Mother's name — the security-check form's field, entered by hand (never OCR-derived). */
  motherName: string | null;
  /** National-ID card expiry (ISO), when captured. Not derived from the number. */
  nationalIdExpiry: string | null;
  dependentsCount: number | null;
  // Contact / address
  contact: ApplicantChannelContact;
  officialAddress: Address | null;
  currentAddress: Address | null;
  // Richer groups
  military: { status: MilitaryStatus; certificateRef?: string; completedAt?: string } | null;
  education: {
    level: EducationLevel;
    institution?: string;
    specialization?: string;
    graduationYear?: number;
    grade?: string;
  } | null;
  experience: {
    employer: string;
    position?: string;
    from?: string;
    to?: string;
    leavingReason?: string;
  }[];
  drivingLicenses: { class: string; expiry?: string }[];
  certifications: string[];
  /** Answers to the intake form's custom questions, each carrying the question it answers. */
  formAnswers: ApplicantFormAnswerDto[];
  /** The form exactly as it was when this person applied. `null` for internal registrations. */
  formSnapshot: RecruitmentFormSnapshotDto | null;
  references: { name: string; relationship?: string; phone?: string }[];
  expectedSalary: { amount: number; currency: string } | null;
  earliestStartDate: string | null;
  willingToRelocate: boolean;
  willingToTravel: boolean;
  willingToShiftWork: boolean;
  externalRef: { platform: string; externalId: string } | null;
  // Duplicate detection (§2.1 rule 5)
  duplicateFlag: boolean;
  duplicateOf: string[];
  attachmentCount: number;
  withdrawnReason: string | null;
  /** When HR explicitly moved the applicant to the Job Offer stage; null until moved. */
  movedToOfferAt: string | null;
  /** Optimistic-concurrency token (__v) — echo back in update/verify/withdraw. */
  version: number;
  createdAt: string;
  updatedAt: string;
}

/**
 * What a return to an earlier stage actually did (RW13/A8) — the `data` half of that action's
 * workflow envelope. It is a PLAN, not an aggregate: the act spans every stage, superseding forward
 * records and re-opening the target on a fresh attempt, so the candidate it moved travels inside it
 * rather than being the response itself.
 */
export interface ReturnToStageResultDto {
  applicant: ApplicantDto;
  target: StageRefDto;
  /** The attempt number the target stage re-opened on (I11/I12). */
  newAttempt: number;
  /** Retired, never deleted — the marker is `supersededAt` on each record. */
  superseded: { entityType: string; entityId: string; status: string }[];
}

// ── Events emitted by the module (ADR-008 naming `<module>.<entity>.<event>`) ─

export const HrEvents = {
  ApplicantCreated: 'hr.applicant.created',
  ApplicantUpdated: 'hr.applicant.updated',
  ApplicantIdentityVerified: 'hr.applicant.identityVerified',
  ApplicantWithdrawn: 'hr.applicant.withdrawn',
  /** Terminal transition driven by an Initial-Screening rejection (Stage 2). */
  ApplicantRejected: 'hr.applicant.rejected',
  /** A withdrawn applicant is returned to the active pipeline (status → `new`). */
  ApplicantRestored: 'hr.applicant.restored',
  /** HR explicitly moved the applicant to the Job Offer stage (never automatic). */
  ApplicantMovedToOffer: 'hr.applicant.movedToOffer',
} as const;
export type HrEventName = (typeof HrEvents)[keyof typeof HrEvents];

export const ApplicantEventPayloadV1 = z.object({
  applicantId: objectId(),
  code: z.string(),
  jobRequisitionId: objectId().optional(),
  sourceId: objectId(),
});

export const ApplicantWithdrawnPayloadV1 = z.object({
  applicantId: objectId(),
  code: z.string(),
  reason: z.string(),
});

/**
 * The applicant's terminal rejection can originate in Initial Screening (Stage 2), an interview
 * round (Stage 3), or an evaluation phase (Security/Medical/Driving); the originating aggregate id
 * is carried in whichever field applies. All are optional so the event stays source-agnostic as
 * the pipeline grows.
 */
export const ApplicantRejectedPayloadV1 = z.object({
  applicantId: objectId(),
  code: z.string(),
  reason: z.string(),
  screeningId: objectId().optional(),
  interviewId: objectId().optional(),
  evaluationId: objectId().optional(),
});

/**
 * The Files-service category applicant-source icons live under. Small images only: a catalog logo
 * is a 64px mark, not a document, and the category's own mime/size rules are what enforce that —
 * the upload path is the platform's, unchanged.
 */
export const APPLICANT_SOURCE_ICON_FILE_CATEGORY = 'hr-applicant-source-icons';

/**
 * The category that marks an attachment as a National-ID card image.
 *
 * The security-check package prints one card per page after its list, and this is how it knows
 * WHICH of an applicant's attachments to print. A category rather than a pair of fields on the
 * applicant: filing a document by kind is what this system already does everywhere else, it works
 * whether or not the OCR scan ever ran, and it holds both sides plus a replacement without the
 * model growing a column per image.
 */
export const APPLICANT_NATIONAL_ID_FILE_CATEGORY = 'hr-applicant-national-id';

/** The images of one National-ID card kept on an applicant: both sides and the holder's photo. */
export const NATIONAL_ID_CARD_SIDES = ['front', 'back', 'portrait'] as const;
export type NationalIdCardSide = (typeof NATIONAL_ID_CARD_SIDES)[number];
/** The tag a filed card image carries, so it is found by what it shows rather than by its name. */
export const nationalIdCardTag = (side: NationalIdCardSide): string => `national-id-${side}`;

/**
 * HR's edit of one card image (rotate / crop), sent as multipart beside the edited `file`.
 *
 * The edited image becomes a NEW VERSION of the same card file, so every screen that shows the
 * card shows the edit, and the earlier versions stay restorable. `note` says what was done
 * («تدوير 90° · قص») and is shown in the card's history.
 */
export const EditNationalIdCardSchema = z
  .object({
    note: z.string().trim().min(1).check(utf16Max(200)),
    /** The image that was edited: the edit is filed on it even if it changed sides meanwhile. */
    fileId: objectId().optional(),
  })
  .strict();
export type EditNationalIdCard = z.infer<typeof EditNationalIdCardSchema>;

/** Bring back an earlier version of a card image (the original is version 1). */
export const RestoreNationalIdCardSchema = z.object({ fileId: objectId() }).strict();
export type RestoreNationalIdCard = z.infer<typeof RestoreNationalIdCardSchema>;

/**
 * The front and the back were filed the wrong way round: they trade places. Each image is named by
 * the side the screen shows it on now, so a second press, or a second person pressing, finds them
 * already traded and changes nothing.
 */
export const SwapNationalIdCardSidesSchema = z
  .object({ frontFileId: objectId(), backFileId: objectId() })
  .strict();
export type SwapNationalIdCardSides = z.infer<typeof SwapNationalIdCardSidesSchema>;

/** One version in a card image's history — newest first; `isCurrent` is the one shown everywhere. */
export interface NationalIdCardVersionDto {
  fileId: string;
  fileVersion: number;
  isCurrent: boolean;
  /** «الأصل» for version 1; otherwise the note written when the version was made. */
  note: string | null;
  byUserId: string | null;
  byName: string | null;
  at: string;
  /** Made by the automatic cut (`NATIONAL_ID_CARD_AUTO_FIX_NOTE`), not by somebody's own edit. */
  automatic?: boolean;
}

export interface NationalIdCardHistoryDto {
  side: NationalIdCardSide;
  versions: NationalIdCardVersionDto[];
}

/**
 * The note the automatic cut writes on the version it files: the card found by its print, cut out
 * whole and stood upright. It is also how a later run knows a card was already done — and stays
 * done when HR restored the photo as it came, which is HR's decision to keep.
 */
export const NATIONAL_ID_CARD_AUTO_FIX_NOTE = 'قص وتدوير تلقائي';

/**
 * What became of one card image when it was tidied automatically:
 *  - `fixed`: the card was found, cut out and turned; that is now the current version.
 *  - `alreadyFine`: the card was found, and the photo is already the card, upright. Nothing filed.
 *  - `alreadyDone`: the automatic cut was filed on this image before (only the run over every
 *    card skips these; the button on one card always looks again).
 *  - `notFound`: the card's print was not found, so nothing was changed. HR can edit it by hand.
 *  - `unavailable`: the reader did not answer. Nothing was changed; try again later.
 *  - `notImage`: the file is not a picture (a PDF scan).
 */
export const CARD_AUTO_FIX_OUTCOMES = [
  'fixed',
  'alreadyFine',
  'alreadyDone',
  'notFound',
  'unavailable',
  'notImage',
] as const;
export type CardAutoFixOutcome = (typeof CARD_AUTO_FIX_OUTCOMES)[number];

/** One card image tidied from its panel. */
export interface NationalIdCardAutoFixDto {
  outcome: CardAutoFixOutcome;
  /** Which side the card itself shows, when it was found — it may not be the box it was put in. */
  shows: 'front' | 'back' | null;
  /** Part of the card lies outside the photo: nothing can show it, the photo should be retaken. */
  notWhole: boolean;
  history: NationalIdCardHistoryDto;
}

/** A run over every card image on applicants' files. */
export const CARD_AUTO_FIX_RUN_STATUSES = ['running', 'done', 'stopped'] as const;
export type CardAutoFixRunStatus = (typeof CARD_AUTO_FIX_RUN_STATUSES)[number];

export interface CardAutoFixRunDto {
  id: string;
  status: CardAutoFixRunStatus;
  /**
   * Why a stopped run stopped: somebody pressed stop, the reader stopped answering, or the worker
   * that runs it has no reader set up at all (`NATIONAL_ID_OCR_URL` on the worker).
   */
  stopReason: 'byUser' | 'readerDown' | 'readerNotSetUp' | null;
  startedAt: string;
  startedByName: string | null;
  finishedAt: string | null;
  /** Card images there were to look at when the run started, and how many it has looked at. */
  total: number;
  checked: number;
  fixed: number;
  alreadyFine: number;
  alreadyDone: number;
  notFound: number;
  /** Not looked at: not a picture, or it could not be read or saved. */
  failed: number;
  /** Fixed, but part of the card was outside the photo — worth asking for a new photo. */
  notWhole: number;
}

export interface CardAutoFixOverviewDto {
  /** A reader that can cut cards is configured. Without one, nothing can be fixed. */
  available: boolean;
  /** Card images (front and back) on applicants' files now. */
  cardImages: number;
  lastRun: CardAutoFixRunDto | null;
}

/**
 * The entity type an EMPLOYEE's National-ID card images are filed under. When an applicant is
 * hired, their card (front and back, in the category above) is copied here, so HR can open the
 * card from the employee's profile long after the recruitment file is closed. Its own type, so
 * the Files service asks HR's employee rule — `employee.view` within scope — before serving it.
 */
export const EMPLOYEE_NATIONAL_ID_CARD_ENTITY_TYPE = 'employeeNationalIdCard';
