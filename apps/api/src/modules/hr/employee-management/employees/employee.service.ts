// The Employee registry service (frozen design). Two hire paths create employees — from an
// Accepted Job Offer (recruitment) or Direct Registration (go-live onboarding) — both entering
// PROBATION-first (D1), with the personal data copied/supplied once and owned here after
// (snapshot-then-own; the applicant record stays immutable pre-hire history). The national-id
// person guard (F2/I6) guarantees one employee per person forever: an exited match routes to
// Rehire, an employed match is a hard block. Post-hire employment facts are mutated ONLY by
// the Personnel Actions engine (employee-actions feature); this service owns reads, personal-
// data edits (plain audited updates — I4), the login link (ADR-017), and the composed timeline.
//
// Cross-feature access goes through barrels (ADR-003); the actions REPOSITORY is imported by
// file (not barrel) to keep the import graph acyclic (see employee.migration.ts).
import { Types } from 'mongoose';
import {
  type EmployeeCodeMatchDto,
  HrEmployeeEvents,
  HrEmployeeTemplates,
  loginProfileNames,
  parseNationalId,
  type CreateEmployee,
  type CreateEmployeeLogin,
  type CreateUser,
  type DirectRegisterEmployee,
  type RegisterExternalEmployee,
  type EmployeeTimelineItemDto,
  type ExportEmployeesQuery,
  type ListEmployeesQuery,
  type Paginated,
  type ChangeEmployeeCode,
  type UpdateEmployeeInsurance,
  type UpdateEmployeeOfficer,
  type UpdateEmployeePersonal,
  EMPLOYED_STATUSES,
  EMPLOYEE_NATIONAL_ID_CARD_ENTITY_TYPE,
  type FileDto,
  type EmployeeLoginProvisionDto,
  type JobValueSource,
  ErrorCodes,
  employeeCodeBranchPrefix,
  employeeCodePatternFor,
  employeeCodeSerial,
  type EmployeeCodeCheckDto,
  type JobTitlePlacementDto,
  type LastEmployeeCodeDto,
  cairoYmd,
} from '@ecms/contracts';
import {
  AppError,
  BusinessRuleError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../../../../shared/errors';
import { type AuthContext, type ScopeSelector } from '../../../../shared/types';
import { logger } from '../../../../infrastructure/logging/logger';
import { auditService } from '../../../../platform/audit';
import { emit } from '../../../../platform/kernel/event-bus';
import { unitOfWork } from '../../../../platform/kernel/unit-of-work';
import { notificationsService } from '../../../../platform/notifications';
import {
  branchRepository,
  branchService,
  departmentService,
  jobTitleService,
  sectionService,
} from '../../../../platform/organization';
import { rbacService } from '../../../../platform/rbac';
import { deliverCredentials, userService, type UserDoc } from '../../../../platform/users';
import { normalizeArabic } from '../../shared/arabic';
import { addDays, cairoToday, dateOnlyIso } from '../../shared/business-date';
import { applicantService } from '../../recruitment/applicants';
import { resolveNationalIdCardCategoryId } from '../../recruitment/applicants/national-id-card.files';
import { fileService, type UploadedBinary } from '../../../../platform/files';
import { jobOfferService } from '../../recruitment/job-offers';
import { loadReportingRoutes, managersToTell } from '../../reporting-lines';
import { type OfferTerms } from '../../recruitment/job-offers/job-offer.model';
// File import (not the barrel) — the barrel would close an import cycle via the actions service.
import { employeeActionRepository } from '../employee-actions/employee-action.repository';
import { accountClause } from './employee-account';
import { employeeRepository, type EmployeeListFilter } from './employee.repository';
import { nextEmployeeNumber, raiseEmployeeSequenceTo } from './employee-sequence';
import { buildEmployeeCode } from './employee-number';
import { personalFromApplicant } from './employee.migration';
import { completeFromApplicant } from './employee-from-applicant';
import {
  assertEmployeePhoto,
  employeePhotoRef,
  isEmployeePhotoFile,
  sniffEmployeePhotoMime,
  resolveEmployeePhotoCategoryId,
} from './employee-photo.files';
import {
  EmployeeModel,
  type EmployeeDoc,
  type EmployeeMoney,
  type EmployeeInsuranceRecord,
  type EmployeeOfficerRecord,
  type EmployeePersonalData,
  type EmployeeProbation,
  type EmployeeStatusEvent,
  type EmploymentDetails,
} from './employee.model';

const entityRef = (id: string) => ({ moduleId: 'hr', entityType: 'employee', entityId: id });
/**
 * For a direct manager told of something: the employee's page asks for `employee.view`, which a manager
 * need not hold, so this one has no page of its own and is read in the inbox.
 */
const newsRef = (id: string) => ({ moduleId: 'hr', entityType: 'employeeNews', entityId: id });

/**
 * Who reads a photo for the platform directory's photo seam (`readPhotoForDirectory`): nobody in
 * particular. It holds `employee.view` company-wide and nothing else — the one key HR's own photo
 * file rule asks a reader for — and only that method uses it.
 */
const PHOTO_SEAM_CTX: AuthContext = {
  userId: 'system',
  sessionId: 'system',
  branchId: null,
  departmentId: null,
  sectionId: null,
  locale: 'ar',
  permissions: { 'employee.view': 'organization' },
  permissionVersion: 0,
  isPrivileged: false,
};

/** Probation-first entry (D1): months > 0 ⇒ unconfirmed probation; 0 ⇒ straight to active. */
const entryProbation = (
  hiredAt: Date,
  months: number,
  wantsProbation: boolean,
  confirmedBy: Types.ObjectId | null,
): { status: 'probation' | 'active'; probation: EmployeeProbation } => {
  if (months > 0 && wantsProbation) {
    const endDate = new Date(hiredAt);
    endDate.setMonth(endDate.getMonth() + months);
    return {
      status: 'probation',
      probation: { endDate, confirmedAt: null, confirmedBy: null, extendedTo: null, failed: false },
    };
  }
  return {
    status: 'active',
    probation: {
      endDate: null,
      confirmedAt: hiredAt,
      confirmedBy: confirmedBy,
      extendedTo: null,
      failed: false,
    },
  };
};

/**
 * The salary a new assignment starts from, and where it came from (P-HR-22 — D-JOB-2, D-JOB-4).
 *
 * A DEFAULT, NEVER AN OVERRIDE. A figure that was actually supplied — by the accepted offer or by
 * whoever registered the employee — is that person's decision and is recorded as `manual`. Only
 * its ABSENCE reaches for the job, and only if the job states one.
 *
 * The job is read leniently on purpose. Neither hire path validates that `jobTitleId` resolves
 * today, and making the salary default the first thing that does would turn a new convenience
 * into a new way for hiring to fail. An unreadable job simply supplies no default, which is
 * exactly what happened before this function existed.
 */
const salaryForAssignment = async (
  jobTitleId: string,
  given: { amount: number; currency: string } | null,
): Promise<{ salary: EmployeeMoney | null; salarySource: JobValueSource }> => {
  if (given !== null) return { salary: given, salarySource: 'manual' };
  const title = await jobTitleService.getById(jobTitleId).catch(() => null);
  const fixed = title?.fixedSalary ?? null;
  if (fixed === null) return { salary: null, salarySource: 'manual' };
  return {
    salary: { amount: fixed.amount, currency: fixed.currency },
    salarySource: 'jobDefault',
  };
};

/**
 * What `registerDirect` accepts, which is ONE FIELD wider than what the HTTP route validates.
 *
 * `DirectRegisterEmployeeSchema` requires a National ID and goes on requiring it: every request
 * that arrives over HTTP is parsed by it before it reaches this service, so the UI and the
 * recruitment flow are unchanged. The go-live workforce import is not a request — it calls this
 * method directly — and it carries five real people the company holds no National ID for, among
 * them its own first employee, hired before it kept the paperwork.
 *
 * Widening the TYPE does not widen the API. It only writes down what the body below has always
 * done: every use of `nationalId` is keyed on `!== undefined`, and absence is stored as `null`,
 * exactly as it is for the Sprint-4.1 records that predate the requirement.
 */
export type DirectRegisterEmployeeInput = Omit<DirectRegisterEmployee, 'personal'> & {
  personal: Omit<DirectRegisterEmployee['personal'], 'identity'> & {
    identity: Omit<DirectRegisterEmployee['personal']['identity'], 'nationalId'> & {
      nationalId?: string;
    };
  };
};

/**
 * Reading an employee's card files once the employee itself has passed its scope check. Files
 * carry no branch of their own (they are scoped by the entity that owns them), so the employee
 * lookup is the gate and the file query is not narrowed again.
 */
const FILES_UNSCOPED: ScopeSelector = {
  scope: 'organization',
  userId: '',
  branchId: null,
  departmentId: null,
  sectionId: null,
};

class EmployeeService {
  /** Fire-and-forget hiring notification to the creator, and to the direct managers as news. */
  private async notifyHire(doc: EmployeeDoc): Promise<void> {
    const creator = doc.createdBy === null ? [] : [String(doc.createdBy)];
    const managers = (await managersToTell(doc)).filter((id) => !creator.includes(id));
    const id = String(doc._id);
    for (const [userIds, ref] of [
      [creator, entityRef(id)],
      [managers, newsRef(id)],
    ] as const) {
      if (userIds.length === 0) continue;
      await notificationsService
        .notify({
          template: HrEmployeeTemplates.Created,
          to: { userIds },
          data: { employeeCode: doc.code, applicantCode: doc.applicantCode ?? doc.code },
          entityRef: ref,
        })
        .catch(() => undefined);
    }
  }

  /**
   * One employee per person, forever (frozen design F2/I6): an exited national-id match must
   * be REHIRED (same number, same file); an employed match is a hard block.
   */
  private async assertPersonNotEmployed(nationalId: string | null): Promise<void> {
    if (nationalId === null) return;
    const existing = await employeeRepository.findByNationalIdSystem(nationalId);
    if (existing === null) return;
    if (existing.status === 'exited') {
      throw new BusinessRuleError(
        `this national id belongs to exited employee ${existing.code} — use Rehire on that employee (id ${String(existing._id)})`,
      );
    }
    throw new ConflictError(`this national id already belongs to employee ${existing.code}`);
  }

  private async recordHireAction(
    doc: EmployeeDoc,
    entryStatus: 'probation' | 'active',
    by: string,
  ): Promise<Types.ObjectId> {
    const action = await employeeActionRepository.recordHire({
      employeeId: doc._id,
      employeeCode: doc.code,
      hiredAt: doc.hiredAt,
      by: new Types.ObjectId(by),
      entryStatus,
      origin: doc.origin,
    });
    return action._id;
  }

  /**
   * Create an Employee from an Accepted Job Offer. Reads employment data only from the offer's
   * Accepted Snapshot and copies the personal data ONCE from the applicant's raw document (I5).
   */
  /**
   * A28 — the employee an accepted offer WOULD make, unsaved: what the candidate's papers print
   * before the hire («عقد جديد»). Built exactly as `create` builds the record — the offer's accepted
   * terms and the applicant's personal data — with the employee code kept for the candidate, if
   * one is (else the code prints blank). Nothing is written.
   */
  async candidateFromOffer(
    offerId: string,
    scope: ScopeSelector,
    opts: { employeeNumber: string | null; hiredAt: Date },
  ): Promise<{
    employee: EmployeeDoc;
    branch: { code: string; name: { ar: string; en: string } };
    offerCode: string | null;
    applicantName: string;
    hiredEmployeeId: string | null;
  }> {
    const offer = await jobOfferService.acceptedOfferById(offerId);
    if (offer === null || offer.acceptedSnapshot === null) {
      throw new BusinessRuleError('only an accepted job offer can be printed for');
    }
    const applicant = await applicantService.getById(String(offer.applicantId), scope);
    const employment = await this.employmentFromOffer(offer.acceptedSnapshot.terms);
    const branch = await branchService.getById(String(employment.branchId));
    const code = opts.employeeNumber === null ? '' : buildEmployeeCode(branch.code, opts.employeeNumber);
    const employee = {
      _id: new Types.ObjectId(),
      employeeNumber: opts.employeeNumber ?? '',
      code,
      status: 'active',
      origin: 'recruitment',
      personal: personalFromApplicant(applicant),
      insurance: null,
      officer: null,
      employment,
      branchId: employment.branchId,
      departmentId: employment.departmentId,
      sectionId: employment.sectionId,
      hiredAt: opts.hiredAt,
    } as unknown as EmployeeDoc;
    return {
      employee,
      branch: { code: branch.code, name: { ar: branch.name.ar, en: branch.name.en } },
      offerCode: offer.code ?? null,
      applicantName: offer.applicantName,
      hiredEmployeeId: offer.hiredEmployeeId === null ? null : String(offer.hiredEmployeeId),
    };
  }

  /** A28 — take the next employee number now, to keep for a candidate until the hire. */
  async reserveEmployeeNumber(): Promise<string> {
    return nextEmployeeNumber();
  }

  /** The number in a code typed for a candidate is on paper now: no later code may be given it. */
  async keepEmployeeNumber(employeeNumber: string): Promise<void> {
    await raiseEmployeeSequenceTo(Number(employeeNumber));
  }

  /** An accepted offer's terms as the employment they make — one builder for the hire and its papers. */
  private async employmentFromOffer(t: OfferTerms): Promise<EmploymentDetails> {
    const offered = t.salary === null ? null : { amount: t.salary.amount, currency: t.salary.currency };
    const starting = await salaryForAssignment(String(t.jobTitleId), offered);
    return {
      jobTitleId: t.jobTitleId,
      departmentId: t.departmentId,
      // The offer snapshot does not carry a section/position; kept null (future-proof, ADR-016/017).
      sectionId: null,
      branchId: t.branchId,
      managerId: t.managerId,
      employmentType: t.employmentType,
      salary: starting.salary,
      salarySource: starting.salarySource,
      allowances: t.allowances.map((a) => ({ name: a.name, amount: a.amount, currency: a.currency })),
      benefits: [...t.benefits],
      probationMonths: t.probationMonths,
      startDate: t.startDate,
    };
  }

  async create(
    ctx: AuthContext,
    input: CreateEmployee,
    scope: ScopeSelector,
    /** A28 — the employee number kept for the candidate when its papers were printed. */
    opts: { employeeNumber?: string } = {},
  ): Promise<{ doc: EmployeeDoc; provisionedLogin: EmployeeLoginProvisionDto | null }> {
    const offer = await jobOfferService.acceptedOfferById(input.jobOfferId);
    if (offer === null) {
      throw new BusinessRuleError('employee creation requires an accepted job offer');
    }
    const snapshot = offer.acceptedSnapshot;
    if (snapshot === null) {
      throw new BusinessRuleError('the accepted offer has no accepted-terms snapshot');
    }
    // Duplicate-hire guard (fast path; the unique offer index is the race-safe backstop).
    const existing = await employeeRepository.findByOfferId(input.jobOfferId);
    if (existing !== null) {
      throw new ConflictError('an employee has already been created from this offer');
    }

    // Preserve the Job Requisition reference (carried by the applicant), confirm the applicant
    // is still in the active pipeline, and read the RAW doc for the one-time personal copy.
    const applicant = await applicantService.getById(String(offer.applicantId), scope);
    if (applicant.status !== 'new') {
      throw new BusinessRuleError('applicant is no longer in the active pipeline');
    }
    await this.assertPersonNotEmployed(applicant.nationalId);

    const employment = await this.employmentFromOffer(snapshot.terms);
    const hiredAt = input.hiringDate ?? new Date();
    const entry = entryProbation(
      hiredAt,
      employment.probationMonths,
      true,
      new Types.ObjectId(ctx.userId),
    );

    const branch = await branchService.getById(String(employment.branchId));

    // Atomic: allocate the permanent Global Employee Number and insert the record in one
    // transaction; the unique offer index guarantees no duplicate under concurrency.
    const doc = await unitOfWork(async (session) => {
      const employeeNumber = opts.employeeNumber ?? (await nextEmployeeNumber(session));
      const code = buildEmployeeCode(branch.code, employeeNumber);
      const hireEvent: EmployeeStatusEvent = {
        from: null,
        to: entry.status,
        reason: null,
        effectiveDate: hiredAt,
        at: new Date(),
        by: new Types.ObjectId(ctx.userId),
        actionId: null,
      };
      return employeeRepository.create(
        {
          employeeNumber,
          code,
          status: entry.status,
          origin: 'recruitment',
          personal: personalFromApplicant(applicant),
          // A pipeline hire has no insurance file or officer profile yet — the applicant record
          // carries neither, and HR files them after the hire through their own endpoints.
          insurance: null,
          officer: null,
          probation: entry.probation,
          exit: null,
          employmentPeriods: [{ hiredAt, exitedAt: null, exitType: null }],
          actionSeq: 1,
          statusHistory: [hireEvent],
          userId: null,
          applicantId: offer.applicantId,
          applicantCode: offer.applicantCode,
          jobRequisitionId: applicant.jobRequisitionId,
          jobOfferId: offer._id,
          offerCode: offer.code,
          acceptedOfferRevision: snapshot.revisionNumber,
          employment,
          branchId: employment.branchId,
          departmentId: employment.departmentId,
          sectionId: employment.sectionId,
          hiredAt,
        },
        { by: ctx.userId, session },
      );
    });

    await this.recordHireAction(doc, entry.status, ctx.userId);
    await auditService.record({
      entityRef: entityRef(String(doc._id)),
      action: 'create',
      changes: [
        { field: 'code', old: null, new: doc.code },
        { field: 'jobOfferId', old: null, new: String(doc.jobOfferId) },
        { field: 'status', old: null, new: entry.status },
      ],
    });
    await emit(HrEmployeeEvents.EmployeeCreated, {
      employeeId: String(doc._id),
      code: doc.code,
      applicantId: String(doc.applicantId),
      jobOfferId: String(doc.jobOfferId),
      origin: 'recruitment',
    });
    await this.closeRecruitmentFile(ctx, doc);
    await this.notifyHire(doc);
    const provisionedLogin = await this.ensureLoginFor(doc, ctx.userId);
    return { doc, provisionedLogin };
  }

  /**
   * The candidate's pipeline outcome (I14): raised through the workflow engine, which owns
   * `applicant.status` and publishes `hr.applicant.hired`. The offer records the Employee so the
   * Employees Ready queue reads a fact rather than the absence of one (I11). The card they were
   * registered with goes to the employee.
   */
  private async closeRecruitmentFile(ctx: AuthContext, doc: EmployeeDoc): Promise<void> {
    if (doc.applicantId !== null) {
      await applicantService.raiseLifecycleEvent(
        ctx,
        String(doc.applicantId),
        'hire',
        `hired as ${doc.code}`,
      );
    }
    if (doc.jobOfferId !== null) {
      await jobOfferService.markHired(String(doc.jobOfferId), String(doc._id));
    }
    await this.carryNationalIdCard(ctx, doc);
  }

  /** «أخر كود موجود بأعتماد xxx0000» — the code holding the highest number, whatever its branch. */
  async lastCode(): Promise<LastEmployeeCodeDto> {
    return { code: await employeeRepository.findHighestNumberedCode() };
  }

  /** The code of the employee registered last, whatever its number — the guide on «عقد جديد». */
  async lastRegisteredCode(): Promise<LastEmployeeCodeDto> {
    return { code: await employeeRepository.findLastRegisteredCode() };
  }

  /** «أخر كود كام للموظفين الخارجيين دول» — the code of the external person registered last. */
  async lastExternalCode(): Promise<LastEmployeeCodeDto> {
    return { code: await employeeRepository.findLastExternalCode() };
  }

  /**
   * What a code typed on the register screen means: the active branch its prefix names, and who —
   * if anybody — already holds its number under any prefix. Answers; refuses nothing.
   */
  async checkCode(code: string): Promise<EmployeeCodeCheckDto> {
    const branch = await branchRepository.findOne({
      code: employeeCodeBranchPrefix(code),
      status: 'active',
    });
    const holder = await employeeRepository.findHoldingNumber(employeeCodeSerial(code));
    return {
      code,
      branchId: branch === null ? null : String(branch._id),
      takenBy: holder?.code ?? null,
    };
  }

  /**
   * Per job title, where a branch's current staff with it work — «لو أخترت المسمي الوظيفي يختار
   * على طول الإدارة والقسم التابع ليها». Job titles belong to no department, so the answer is read
   * off the people already placed: the department and section most of them sit in.
   */
  async jobTitlePlacements(branchId: string): Promise<JobTitlePlacementDto[]> {
    const rows = await employeeRepository.jobTitlePlacements(branchId);
    return rows.map((row) => ({
      jobTitleId: String(row.jobTitleId),
      departmentId: String(row.departmentId),
      sectionId: row.sectionId == null ? null : String(row.sectionId),
      employees: row.employees,
    }));
  }

  /**
   * A code HR typed at registration: its prefix must be the hiring branch's code, and its number
   * may be held by nobody, under any prefix and in any state.
   */
  private async assertTypedCodeFree(code: string, branchCode: string): Promise<void> {
    if (employeeCodeBranchPrefix(code) !== branchCode) {
      throw new BusinessRuleError(
        `the code ${code} starts with ${employeeCodeBranchPrefix(code)}, not the hiring branch's code ${branchCode}`,
      );
    }
    const holder = await employeeRepository.findHoldingNumber(employeeCodeSerial(code));
    if (holder !== null) {
      throw new ConflictError(`the employee number in ${code} is already held by ${holder.code}`);
    }
  }

  /**
   * Direct Registration (D4 — go-live workforce onboarding / walk-in hire). Full personal +
   * employment payload; recruitment references stay null; national-id duplicate guard runs
   * against employees AND live applicants (I6). Tenured staff may enter straight as `active`.
   */
  async registerDirect(
    ctx: AuthContext,
    input: DirectRegisterEmployeeInput,
    scope: ScopeSelector,
    /**
     * `provisionLogin: false` creates the employee and NOTHING ELSE — no account, and therefore no
     * WhatsApp message and no email carrying a setup link. Defaults to true, so every existing
     * caller behaves exactly as before.
     *
     * It exists for the go-live workforce import, where the default would mean ~1,670 real people
     * receiving a login they were never told to expect, in one burst, with no way to recall it.
     * Accounts for imported staff are issued deliberately afterwards, in whatever order the company
     * chooses, through the endpoint that already does that one at a time.
     */
    opts: {
      provisionLogin?: boolean;
      /**
       * Use an ALREADY-ISSUED identity instead of allocating a new one.
       *
       * Only the go-live import passes this, and only because the codes it carries were issued by
       * the company years ago and are printed on contracts and insurance filings. ADR-017 says a
       * code is issued once and frozen; loading history is that issuance having already happened,
       * not a second way to mint one. Every other caller allocates from the global counter, which
       * is what keeps numbers unique.
       *
       * The caller is responsible for advancing the counter past what it imports, or the next real
       * hire collides with an imported code on `ux_code`.
       */
      identity?: { code: string; employeeNumber: string };
      /**
       * The live applicant this registration HIRES, instead of being refused because of them.
       *
       * Only the roster import passes it, for somebody the company's own workbook already lists on
       * duty while their recruitment file is still open. The employee is linked to that file, what
       * the workbook leaves blank is taken from it (`employee-from-applicant.ts`), pay comes from
       * the accepted offer where there is one, and the file is closed as hired like any hire.
       */
      applicantId?: string;
    } = {},
  ): Promise<{ doc: EmployeeDoc; provisionedLogin: EmployeeLoginProvisionDto | null }> {
    void scope;
    const identity = input.personal.identity;

    // Identity derivation mirrors applicant registration: derived fields are never client-set.
    const derived = identity.nationalId !== undefined ? parseNationalId(identity.nationalId) : null;
    if (identity.nationalId !== undefined && derived === null) {
      throw new ValidationError([
        {
          field: 'personal.identity.nationalId',
          code: 'INVALID',
          message: 'invalid Egyptian national ID',
        },
      ]);
    }
    let applicant: Awaited<ReturnType<typeof applicantService.findLiveByNationalIdSystem>> = null;
    if (identity.nationalId !== undefined) {
      await this.assertPersonNotEmployed(identity.nationalId);
      applicant = await applicantService.findLiveByNationalIdSystem(identity.nationalId);
      if (applicant !== null && String(applicant._id) !== opts.applicantId) {
        throw new ConflictError(
          `a live applicant (${applicant.code}) with this national id is in the recruitment pipeline — hire them through it`,
        );
      }
    }
    if (opts.applicantId !== undefined && applicant === null) {
      throw new BusinessRuleError('applicant is no longer in the active pipeline');
    }
    const offer =
      applicant === null ? null : await jobOfferService.acceptedOfferFor(String(applicant._id));
    const agreed = offer?.acceptedSnapshot?.terms ?? null;

    // Org referents must exist, cohere, and be active (same rules the actions engine applies).
    const e = input.employment;
    const department = await departmentService.getById(e.departmentId);
    if (String(department.branchId) !== e.branchId) {
      throw new BusinessRuleError('the department does not belong to the selected branch');
    }
    if (e.sectionId != null) {
      const section = await sectionService.getById(e.sectionId);
      if (String(section.departmentId) !== e.departmentId) {
        throw new BusinessRuleError('the section does not belong to the selected department');
      }
    }
    const title = await jobTitleService.getById(e.jobTitleId);
    if (title.status !== 'active') {
      throw new BusinessRuleError('the selected job title is not active');
    }

    const stated: EmployeePersonalData = {
      fullNameAr: identity.fullNameAr,
      fullNameEn: identity.fullNameEn ?? null,
      searchName: normalizeArabic([identity.fullNameAr, identity.fullNameEn ?? ''].join(' ')),
      nationalId: identity.nationalId ?? null,
      birthDate: derived?.birthDate ?? null,
      gender: derived?.gender ?? null,
      nationality: identity.nationality,
      placeOfBirth: derived?.governorate ?? null,
      // Set afterwards through POST /:id/photo, never from a file id sent with the registration.
      photoFileId: null,
      maritalStatus: identity.maritalStatus ?? null,
      religion: identity.religion ?? null,
      nationalIdExpiry: identity.nationalIdExpiry ?? null,
      dependentsCount: identity.dependentsCount ?? null,
      contact: {
        primaryPhone: input.personal.contact.primaryPhone,
        secondaryPhone: input.personal.contact.secondaryPhone ?? null,
        email: input.personal.contact.email ?? null,
        preferredContactChannel: input.personal.contact.preferredContactChannel ?? null,
      },
      officialAddress: input.personal.officialAddress ?? null,
      currentAddress: input.personal.currentAddress ?? null,
      military:
        input.personal.military === undefined
          ? null
          : {
              status: input.personal.military.status,
              certificateRef: input.personal.military.certificateRef ?? null,
              completedAt: input.personal.military.completedAt ?? null,
            },
      education:
        input.personal.education === undefined
          ? null
          : {
              level: input.personal.education.level,
              institution: input.personal.education.institution ?? null,
              specialization: input.personal.education.specialization ?? null,
              graduationYear: input.personal.education.graduationYear ?? null,
              grade: input.personal.education.grade ?? null,
            },
      experience: input.personal.experience.map((x) => ({
        employer: x.employer,
        position: x.position ?? null,
        from: x.from ?? null,
        to: x.to ?? null,
        leavingReason: x.leavingReason ?? null,
      })),
      drivingLicenses: input.personal.drivingLicenses.map((d) => ({
        class: d.class,
        expiry: d.expiry ?? null,
      })),
      certifications: [...input.personal.certifications],
      references: input.personal.references.map((r) => ({
        name: r.name,
        relationship: r.relationship ?? null,
        phone: r.phone ?? null,
      })),
    };
    const personal =
      applicant === null ? stated : completeFromApplicant(stated, personalFromApplicant(applicant));

    const pay = e.salary ?? agreed?.salary ?? null;
    // The workbook has one allowance column, «حافز»: it answers for that name, the offer for the rest.
    const allowances = [
      ...e.allowances,
      ...(agreed?.allowances ?? []).filter((a) => !e.allowances.some((own) => own.name === a.name)),
    ];
    const benefits = e.benefits.length > 0 ? e.benefits : (agreed?.benefits ?? []);
    const registered = await salaryForAssignment(
      e.jobTitleId,
      pay === null ? null : { amount: pay.amount, currency: pay.currency },
    );
    const employment: EmploymentDetails = {
      jobTitleId: new Types.ObjectId(e.jobTitleId),
      departmentId: new Types.ObjectId(e.departmentId),
      sectionId: e.sectionId == null ? null : new Types.ObjectId(e.sectionId),
      branchId: new Types.ObjectId(e.branchId),
      managerId: e.managerId == null ? null : new Types.ObjectId(e.managerId),
      employmentType: e.employmentType,
      salary: registered.salary,
      salarySource: registered.salarySource,
      allowances: allowances.map((a) => ({
        name: a.name,
        amount: a.amount,
        currency: a.currency,
      })),
      benefits: [...benefits],
      probationMonths: e.probationMonths,
      startDate: e.startDate,
    };
    const hiredAt = input.hiringDate ?? new Date();
    const entry = entryProbation(
      hiredAt,
      employment.probationMonths,
      input.entryStatus === 'probation',
      new Types.ObjectId(ctx.userId),
    );

    const branch = await branchService.getById(e.branchId);
    // A code HR typed is issued as typed — the number in it IS the employee number — and the
    // counter is raised past it afterwards, so the next composed code cannot collide with it.
    const typed = opts.identity === undefined ? input.code : undefined;
    if (typed !== undefined) await this.assertTypedCodeFree(typed, branch.code);
    const doc = await unitOfWork(async (session) => {
      const employeeNumber =
        opts.identity?.employeeNumber ??
        (typed === undefined ? await nextEmployeeNumber(session) : typed.slice(3));
      // The hiring branch's code, composed once, here (ADR-017) — unless HR typed the code, or the
      // identity was issued long before this system existed and is simply being loaded.
      const code = opts.identity?.code ?? typed ?? buildEmployeeCode(branch.code, employeeNumber);
      const hireEvent: EmployeeStatusEvent = {
        from: null,
        to: entry.status,
        reason: null,
        effectiveDate: hiredAt,
        at: new Date(),
        by: new Types.ObjectId(ctx.userId),
        actionId: null,
      };
      return employeeRepository.create(
        {
          employeeNumber,
          code,
          status: entry.status,
          origin: applicant === null ? 'direct' : 'recruitment',
          personal,
          // Both blocks are optional on the input and null when omitted — "nobody has filed this
          // yet" is the honest state, and an empty sub-document would claim a filing exists.
          insurance:
            input.insurance === undefined
              ? null
              : {
                  insuranceNumber: input.insurance.insuranceNumber ?? null,
                  occupation: input.insurance.occupation ?? null,
                  occupationCode: input.insurance.occupationCode ?? null,
                  grossWage: input.insurance.grossWage ?? null,
                  contributionWage: input.insurance.contributionWage ?? null,
                  basicWage: input.insurance.basicWage ?? null,
                  employerShare: input.insurance.employerShare ?? null,
                  employeeShare: input.insurance.employeeShare ?? null,
                  status: input.insurance.status ?? null,
                },
          officer:
            input.officer === undefined
              ? null
              : {
                  reserveOfficer: input.officer.reserveOfficer,
                  rank: input.officer.rank ?? null,
                  // Null from SEC-3b on: a newly registered employee's weapon licence is filed in
                  // `security_weapon_licenses` from the start, and the contract no longer carries
                  // one here to write (ADR-042). The field goes in SEC-3c.
                  weaponLicense: null,
                  professionPractice: input.officer.professionPractice,
                  retirementDate: input.officer.retirementDate ?? null,
                },
          probation: entry.probation,
          exit: null,
          employmentPeriods: [{ hiredAt, exitedAt: null, exitType: null }],
          actionSeq: 1,
          statusHistory: [hireEvent],
          userId: null,
          applicantId: applicant?._id ?? null,
          applicantCode: applicant?.code ?? null,
          jobRequisitionId: applicant?.jobRequisitionId ?? null,
          jobOfferId: offer?._id ?? null,
          offerCode: offer?.code ?? null,
          acceptedOfferRevision: offer?.acceptedSnapshot?.revisionNumber ?? null,
          employment,
          branchId: employment.branchId,
          departmentId: employment.departmentId,
          sectionId: employment.sectionId,
          hiredAt,
        },
        { by: ctx.userId, session },
      );
    });
    // Raised only once the record exists: a refused registration must not burn a number.
    if (typed !== undefined) await raiseEmployeeSequenceTo(employeeCodeSerial(typed));

    await this.recordHireAction(doc, entry.status, ctx.userId);
    await auditService.record({
      entityRef: entityRef(String(doc._id)),
      action: 'create',
      changes: [
        { field: 'code', old: null, new: doc.code },
        ...(typed === undefined ? [] : [{ field: 'codeTyped', old: null, new: true }]),
        { field: 'origin', old: null, new: doc.origin },
        ...(doc.applicantCode === null
          ? []
          : [{ field: 'applicantCode', old: null, new: doc.applicantCode }]),
        { field: 'status', old: null, new: entry.status },
      ],
    });
    await emit(HrEmployeeEvents.EmployeeCreated, {
      employeeId: String(doc._id),
      code: doc.code,
      applicantId: doc.applicantId === null ? null : String(doc.applicantId),
      jobOfferId: doc.jobOfferId === null ? null : String(doc.jobOfferId),
      origin: doc.origin,
    });
    if (applicant !== null) await this.closeRecruitmentFile(ctx, doc);
    // Both of these REACH A HUMAN, so both follow the same switch: a manager does not need a
    // notification about a hire that happened three years ago, and nobody should be texted a
    // password because their historical record was loaded.
    if (opts.provisionLogin !== false) {
      await this.notifyHire(doc);
      const provisionedLogin = await this.ensureLoginFor(doc, ctx.userId);
      return { doc, provisionedLogin };
    }
    return { doc, provisionedLogin: null };
  }

  /**
   * Register an EXTERNAL person — «موظفين خارجيين .. يعني تعيين خارجى .. بالتالى ملهمش كود عندنا
   * ولا بيانات .. محتاج أسجل بس أسمهم والإدارة والوظيفة بتاعتهم عشان أقدر أسلملهم عهده فى الـ IT».
   *
   * NOT A HIRE. The company did not employ this person; the registry holds them for one reason —
   * everything that hands somebody something (IT custody above all) names an employee, so a person
   * who is to receive custody has to be one.
   *
   * It therefore writes the least it can and invents nothing. No national ID, so the person guard
   * and the live-applicant check have nothing to run on and are not called. No salary and no
   * `salaryForAssignment`, which would copy the job title's pay onto somebody the company does not
   * pay. No probation: the status is `active` from the first moment, because an external person has
   * no probation to serve. No login is provisioned and no hire notification is sent — both reach a
   * human, and neither has anything true to say here.
   *
   * The phone is `'N/A'`, which is not a placeholder invented here: the schema requires a phone,
   * the company holds none, and those exact words are already stored for every employee the go-live
   * migration loaded without a number (`employee.migration.ts`).
   *
   * The code is composed, never typed: the branch's code plus the next number on the global counter
   * (ADR-017) — the same identity every other employee carries, which is what «واديله كود بردو»
   * asks for and what lets custody, the profile and the card treat them like anyone else.
   */
  async registerExternal(
    ctx: AuthContext,
    input: RegisterExternalEmployee,
    scope: ScopeSelector,
  ): Promise<EmployeeDoc> {
    void scope;
    // The org coherence rules `registerDirect` applies, and for the same reasons: a department
    // belongs to its branch, a section to its department, and a retired title is not handed out.
    const department = await departmentService.getById(input.departmentId);
    if (String(department.branchId) !== input.branchId) {
      throw new BusinessRuleError('the department does not belong to the selected branch');
    }
    if (input.sectionId != null) {
      const section = await sectionService.getById(input.sectionId);
      if (String(section.departmentId) !== input.departmentId) {
        throw new BusinessRuleError('the section does not belong to the selected department');
      }
    }
    const title = await jobTitleService.getById(input.jobTitleId);
    if (title.status !== 'active') {
      throw new BusinessRuleError('the selected job title is not active');
    }
    await branchService.getById(input.branchId);
    // The code is typed, so it is checked here rather than left to `ux_code` to reject: ANY state
    // holds it, a deleted person's code included, and the message names who has it. The check is
    // against the whole registry, not only external people — one code, one person, company-wide.
    const taken = await employeeRepository.findByCodeAnyState(input.code);
    if (taken !== null) {
      throw new ConflictError(`the code ${input.code} is already held by employee ${taken.code}`);
    }

    const personal: EmployeePersonalData = {
      fullNameAr: input.fullNameAr,
      fullNameEn: null,
      searchName: normalizeArabic(input.fullNameAr),
      nationalId: null,
      birthDate: null,
      gender: null,
      // The schema's own default. Nothing is asked, so nothing beyond it is claimed.
      nationality: 'Egyptian',
      placeOfBirth: null,
      photoFileId: null,
      maritalStatus: null,
      religion: null,
      nationalIdExpiry: null,
      dependentsCount: null,
      contact: {
        primaryPhone: 'N/A',
        secondaryPhone: null,
        email: null,
        preferredContactChannel: null,
      },
      officialAddress: null,
      currentAddress: null,
      military: null,
      education: null,
      experience: [],
      drivingLicenses: [],
      certifications: [],
      references: [],
    };

    const employment: EmploymentDetails = {
      jobTitleId: new Types.ObjectId(input.jobTitleId),
      departmentId: new Types.ObjectId(input.departmentId),
      sectionId: input.sectionId == null ? null : new Types.ObjectId(input.sectionId),
      branchId: new Types.ObjectId(input.branchId),
      managerId: null,
      // The honest reading of somebody working here on somebody else's books.
      employmentType: 'contract',
      // Never `salaryForAssignment`: see the note above. `manual` because a human decided there is
      // no pay here, which is exactly what that flag means — not that a job default was applied.
      salary: null,
      salarySource: 'manual',
      allowances: [],
      benefits: [],
      probationMonths: 0,
      startDate: new Date(),
    };

    const registeredAt = employment.startDate;
    const doc = await unitOfWork(async (session) => {
      // No company number is drawn: the person's number IS the code HR typed. A number drawn from
      // the company's sequence was never shown, yet it held the company's code with that number
      // («99200042 … مسجَّل بالفعل للموظف C2») — a company code taken by somebody who is not on the
      // company's books. `migrateExternalEmployeeNumbers` frees the numbers drawn before this.
      const code = input.code;
      const employeeNumber = code;
      const entryEvent: EmployeeStatusEvent = {
        from: null,
        to: 'active',
        reason: null,
        effectiveDate: registeredAt,
        at: new Date(),
        by: new Types.ObjectId(ctx.userId),
        actionId: null,
      };
      return employeeRepository.create(
        {
          employeeNumber,
          code,
          status: 'active',
          origin: 'external',
          personal,
          insurance:
            input.insuranceNumber == null
              ? null
              : {
                  insuranceNumber: input.insuranceNumber,
                  occupation: null,
                  occupationCode: null,
                  grossWage: null,
                  contributionWage: null,
                  basicWage: null,
                  employerShare: null,
                  employeeShare: null,
                  status: null,
                },
          officer: null,
          probation: null,
          exit: null,
          // The registry's record of when this person appeared, not a term of employment.
          employmentPeriods: [{ hiredAt: registeredAt, exitedAt: null, exitType: null }],
          actionSeq: 1,
          statusHistory: [entryEvent],
          userId: null,
          applicantId: null,
          applicantCode: null,
          jobRequisitionId: null,
          jobOfferId: null,
          offerCode: null,
          acceptedOfferRevision: null,
          employment,
          branchId: employment.branchId,
          departmentId: employment.departmentId,
          sectionId: employment.sectionId,
          hiredAt: registeredAt,
        },
        { by: ctx.userId, session },
      );
    });

    // The engine stays the only writer of employment facts, and the row it writes carries
    // `origin: 'external'` — so the history says how this person entered, not that they were hired.
    await this.recordHireAction(doc, 'active', ctx.userId);
    await auditService.record({
      entityRef: entityRef(String(doc._id)),
      action: 'create',
      changes: [
        { field: 'code', old: null, new: doc.code },
        { field: 'origin', old: null, new: 'external' },
        { field: 'status', old: null, new: 'active' },
      ],
    });
    await emit(HrEmployeeEvents.EmployeeCreated, {
      employeeId: String(doc._id),
      code: doc.code,
      applicantId: null,
      jobOfferId: null,
      origin: 'external',
    });
    return doc;
  }

  /**
   * Post-hire personal-data edits — plain audited updates, NOT personnel actions (I4).
   * Groups are replaced whole; a national-id change re-derives birth date/gender/place of
   * birth server-side and re-runs the person guard.
   */
  async updatePersonal(
    ctx: AuthContext,
    id: string,
    input: UpdateEmployeePersonal,
    scope: ScopeSelector,
  ): Promise<EmployeeDoc> {
    const before = await employeeRepository.getById(id, scope);
    const personal: EmployeePersonalData = JSON.parse(
      JSON.stringify(before.personal),
    ) as EmployeePersonalData;
    // JSON round-trip stringifies dates — restore the Date fields we keep untouched below.
    const changes: { field: string; old: string | null; new: string | null }[] = [];
    const jsonOf = (v: unknown): string | null => (v == null ? null : JSON.stringify(v));

    if (input.identity !== undefined) {
      const idn = input.identity;
      if (idn.nationalId !== undefined && idn.nationalId !== before.personal.nationalId) {
        const derived = parseNationalId(idn.nationalId);
        if (derived === null) {
          throw new ValidationError([
            {
              field: 'identity.nationalId',
              code: 'INVALID',
              message: 'invalid Egyptian national ID',
            },
          ]);
        }
        await this.assertPersonNotEmployed(idn.nationalId);
        changes.push({ field: 'personal.nationalId', old: '[masked]', new: '[masked]' });
        personal.nationalId = idn.nationalId;
        personal.birthDate = derived.birthDate;
        personal.gender = derived.gender;
        personal.placeOfBirth = derived.governorate;
      }
      if (idn.fullNameAr !== undefined && idn.fullNameAr !== before.personal.fullNameAr) {
        changes.push({
          field: 'personal.fullNameAr',
          old: before.personal.fullNameAr,
          new: idn.fullNameAr,
        });
        personal.fullNameAr = idn.fullNameAr;
      }
      if (idn.fullNameEn !== undefined && idn.fullNameEn !== before.personal.fullNameEn) {
        changes.push({
          field: 'personal.fullNameEn',
          old: before.personal.fullNameEn,
          new: idn.fullNameEn,
        });
        personal.fullNameEn = idn.fullNameEn;
      }
      personal.searchName = normalizeArabic(
        [personal.fullNameAr, personal.fullNameEn ?? ''].join(' '),
      );
      if (idn.nationality !== undefined) personal.nationality = idn.nationality;
      // The photo is not edited here: it has its own endpoints (POST/DELETE /:id/photo), which check
      // the image, file it as this employee's and audit the change. A file id sent here is ignored.
      if (idn.maritalStatus !== undefined) {
        changes.push({
          field: 'personal.maritalStatus',
          old: before.personal.maritalStatus,
          new: idn.maritalStatus,
        });
        personal.maritalStatus = idn.maritalStatus;
      }
      if (idn.religion !== undefined) personal.religion = idn.religion;
      if (idn.nationalIdExpiry !== undefined) personal.nationalIdExpiry = idn.nationalIdExpiry;
      if (idn.dependentsCount !== undefined) personal.dependentsCount = idn.dependentsCount;
    }
    if (input.contact !== undefined) {
      changes.push({
        field: 'personal.contact',
        old: jsonOf(before.personal.contact),
        new: jsonOf(input.contact),
      });
      personal.contact = {
        primaryPhone: input.contact.primaryPhone ?? before.personal.contact.primaryPhone,
        secondaryPhone:
          input.contact.secondaryPhone === undefined
            ? before.personal.contact.secondaryPhone
            : input.contact.secondaryPhone,
        email:
          input.contact.email === undefined ? before.personal.contact.email : input.contact.email,
        preferredContactChannel:
          input.contact.preferredContactChannel === undefined
            ? before.personal.contact.preferredContactChannel
            : input.contact.preferredContactChannel,
      };
    }
    if (input.officialAddress !== undefined) {
      changes.push({
        field: 'personal.officialAddress',
        old: jsonOf(before.personal.officialAddress),
        new: jsonOf(input.officialAddress),
      });
      personal.officialAddress = input.officialAddress ?? null;
    }
    if (input.currentAddress !== undefined) {
      changes.push({
        field: 'personal.currentAddress',
        old: jsonOf(before.personal.currentAddress),
        new: jsonOf(input.currentAddress),
      });
      personal.currentAddress = input.currentAddress ?? null;
    }
    if (input.military !== undefined) {
      changes.push({
        field: 'personal.military',
        old: jsonOf(before.personal.military),
        new: jsonOf(input.military),
      });
      personal.military =
        input.military == null
          ? null
          : {
              status: input.military.status,
              certificateRef: input.military.certificateRef ?? null,
              completedAt: input.military.completedAt ?? null,
            };
    }
    if (input.education !== undefined) {
      changes.push({
        field: 'personal.education',
        old: jsonOf(before.personal.education),
        new: jsonOf(input.education),
      });
      personal.education =
        input.education == null
          ? null
          : {
              level: input.education.level,
              institution: input.education.institution ?? null,
              specialization: input.education.specialization ?? null,
              graduationYear: input.education.graduationYear ?? null,
              grade: input.education.grade ?? null,
            };
    }
    if (input.experience !== undefined) {
      changes.push({
        field: 'personal.experience',
        old: `${String(before.personal.experience.length)} entries`,
        new: `${String(input.experience.length)} entries`,
      });
      personal.experience = input.experience.map((x) => ({
        employer: x.employer,
        position: x.position ?? null,
        from: x.from ?? null,
        to: x.to ?? null,
        leavingReason: x.leavingReason ?? null,
      }));
    }
    if (input.drivingLicenses !== undefined) {
      changes.push({
        field: 'personal.drivingLicenses',
        old: jsonOf(before.personal.drivingLicenses),
        new: jsonOf(input.drivingLicenses),
      });
      personal.drivingLicenses = input.drivingLicenses.map((d) => ({
        class: d.class,
        expiry: d.expiry ?? null,
      }));
    }
    if (input.certifications !== undefined) {
      changes.push({
        field: 'personal.certifications',
        old: jsonOf(before.personal.certifications),
        new: jsonOf(input.certifications),
      });
      personal.certifications = [...input.certifications];
    }
    if (input.references !== undefined) {
      changes.push({
        field: 'personal.references',
        old: `${String(before.personal.references.length)} entries`,
        new: `${String(input.references.length)} entries`,
      });
      personal.references = input.references.map((r) => ({
        name: r.name,
        relationship: r.relationship ?? null,
        phone: r.phone ?? null,
      }));
    }

    if (changes.length === 0 && input.identity === undefined) {
      throw new BusinessRuleError('nothing to update');
    }

    // Restore Date instances lost to the JSON round-trip for untouched fields.
    if (input.identity?.nationalId === undefined) {
      personal.birthDate = before.personal.birthDate;
      personal.nationalIdExpiry =
        input.identity?.nationalIdExpiry === undefined
          ? before.personal.nationalIdExpiry
          : input.identity.nationalIdExpiry;
    }
    personal.photoFileId = before.personal.photoFileId;
    if (input.experience === undefined) personal.experience = before.personal.experience;
    if (input.drivingLicenses === undefined)
      personal.drivingLicenses = before.personal.drivingLicenses;
    if (input.military === undefined) personal.military = before.personal.military;

    const updated = await employeeRepository.updateById(
      id,
      { personal },
      { by: ctx.userId, version: input.version, scope },
    );
    await auditService.record({ entityRef: entityRef(id), action: 'update', changes });
    return updated;
  }

  /**
   * Replace the social-insurance file whole. Like `updatePersonal` this is a plain audited update,
   * NOT a personnel action: nobody was promoted or moved because the insurance authority reissued a
   * number. The block is replaced rather than merged, so clearing a field is expressible — a filing
   * that no longer carries an occupation code must be able to say so.
   *
   * The audit entry records the FIELDS that changed, never their values: these are wage figures.
   */
  async updateInsurance(
    ctx: AuthContext,
    id: string,
    input: UpdateEmployeeInsurance,
    scope: ScopeSelector,
  ): Promise<EmployeeDoc> {
    const before = await employeeRepository.getById(id, scope);
    const insurance: EmployeeInsuranceRecord = {
      insuranceNumber: input.insuranceNumber ?? null,
      occupation: input.occupation ?? null,
      occupationCode: input.occupationCode ?? null,
      grossWage: input.grossWage ?? null,
      contributionWage: input.contributionWage ?? null,
      basicWage: input.basicWage ?? null,
      employerShare: input.employerShare ?? null,
      employeeShare: input.employeeShare ?? null,
      status: input.status ?? null,
    };

    const fields: (keyof EmployeeInsuranceRecord)[] = [
      'insuranceNumber',
      'occupation',
      'occupationCode',
      'grossWage',
      'contributionWage',
      'basicWage',
      'employerShare',
      'employeeShare',
      'status',
    ];
    const changed = fields.filter((key) => (before.insurance?.[key] ?? null) !== insurance[key]);
    if (changed.length === 0) throw new BusinessRuleError('nothing to update');

    const updated = await employeeRepository.updateById(
      id,
      { insurance },
      { by: ctx.userId, version: input.version, scope },
    );
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      // Field names only — a wage bracket is not written into the audit trail in the clear.
      changes: changed.map((field) => ({
        field: `insurance.${field}`,
        old: '[redacted]',
        new: '[redacted]',
      })),
    });
    return updated;
  }

  /**
   * Change the Employee Code BY HAND (ADR-017, amended 2026-11-01).
   *
   * «عايزك تعمل إمكانية تغيير كود الموظف». ADR-017 keeps the SYSTEM from ever rewriting a code — a
   * transfer used to re-derive it and rename people silently. This is a person, holding
   * `employee.changeCode`, typing the new code and saying why. Nothing composes it, so the
   * `code-freeze` guard's count of composing paths does not move.
   *
   * What follows the code, and what does not:
   *   · the employee's SIGN-IN NAME, when it is still the old code — it was issued as the code, and
   *     an employee told «your code is now X» signs in with X. A sign-in name somebody chose on
   *     purpose is left alone. The answer says which happened, so the screen can tell HR.
   *   · the employee file's copy, which is kept in step the same way a transfer keeps it.
   *   · NOT the copies on contracts, leave requests, past personnel actions and the like: those are
   *     records of what was true when they were made, and a contract signed under 0100286 was signed
   *     under 0100286.
   *
   * Taken codes are refused across every state, deleted employees included: `ux_code` is unique
   * over all of them, and the roster import identifies people by code.
   */
  async changeCode(
    ctx: AuthContext,
    id: string,
    input: ChangeEmployeeCode,
    scope: ScopeSelector,
  ): Promise<{ doc: EmployeeDoc; loginUsernameChanged: boolean }> {
    const before = await employeeRepository.getById(id, scope);
    const code = input.code.trim();
    // Each person is held to their own shape: an external person's code may carry letters, and
    // nobody else's may — the company's code is a branch and a number, read back out of it.
    if (!employeeCodePatternFor(before.origin).test(code)) {
      throw new ValidationError([
        {
          field: 'code',
          code: 'INVALID_FORMAT',
          message:
            before.origin === 'external'
              ? 'an external code is letters, digits and a hyphen, 2 to 20 characters'
              : 'an employee code is 3 branch digits then at least 4 digits of number',
        },
      ]);
    }
    if (code === before.code)
      throw new BusinessRuleError('the new code is the same as the current one');

    const holder = await employeeRepository.findByCodeAnyState(code);
    if (holder !== null) {
      throw new ConflictError(`employee code ${code} is already held by another employee record`);
    }

    // The sign-in name follows only if it is still the code it was issued as. Checked BEFORE the
    // code is written, so a clash refuses the whole change rather than leaving half of it done.
    const user =
      before.userId === null ? null : await userService.findByIdSystem(String(before.userId));
    const renameLogin = user !== null && (user.username ?? '') === before.code.toLowerCase();
    if (renameLogin) {
      const taken = await userService.findByUsernameOrEmail(code);
      if (taken !== null && String(taken._id) !== String(user._id)) {
        // Still a DUPLICATE, but of an ACCOUNT's sign-in name, not of a code: the detail is what
        // lets the dialog say which, instead of telling HR another employee holds a code nobody does.
        const message = `the sign-in name ${code} is already used by another account`;
        throw new AppError(ErrorCodes.DUPLICATE, 409, message, {
          details: [{ field: 'username', code: 'LOGIN_TAKEN', message }],
        });
      }
    }

    const updated = await employeeRepository.updateById(
      id,
      { code },
      { by: ctx.userId, version: input.version, scope },
    );

    let loginUsernameChanged = false;
    if (renameLogin) {
      try {
        await userService.update(
          String(user._id),
          { username: code, version: user.__v },
          ctx.userId,
        );
        loginUsernameChanged = true;
      } catch (error) {
        // The code is changed either way; a sign-in name that could not follow is reported, not
        // allowed to undo the change somebody asked for.
        logger.warn(
          { err: error, employeeId: id, code },
          'employee code changed; sign-in name did not follow',
        );
      }
    }

    const { employeeFileService } = await import('../employee-file');
    await employeeFileService.syncEmployeeIdentity(id, code, String(updated.branchId));

    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: [
        { field: 'code', old: before.code, new: code },
        { field: 'codeChangeReason', old: null, new: input.reason.trim() },
        ...(loginUsernameChanged
          ? [{ field: 'loginUsername', old: before.code.toLowerCase(), new: code }]
          : []),
      ],
    });
    return { doc: updated, loginUsernameChanged };
  }

  /**
   * Replace the officer/armed-security profile whole. Same rules as `updateInsurance`.
   *
   * «رخصة السلاح» is NOT among the fields this writes any more — it belongs to the Security
   * module's register (ADR-042). The stored copy is carried through untouched; see below.
   */
  async updateOfficer(
    ctx: AuthContext,
    id: string,
    input: UpdateEmployeeOfficer,
    scope: ScopeSelector,
  ): Promise<EmployeeDoc> {
    const before = await employeeRepository.getById(id, scope);
    const officer: EmployeeOfficerRecord = {
      reserveOfficer: input.reserveOfficer,
      rank: input.rank ?? null,
      // CARRIED OVER, NOT TAKEN FROM THE INPUT (SEC-3b, ADR-042). This write replaces the officer
      // block whole, and the input no longer carries a weapon licence — so reading it from there
      // would set the stored one to null on the next unrelated edit of somebody's rank. The field
      // is frozen until SEC-3c removes it: the migration still reads it, and a rollback to SEC-3
      // finds it where it was.
      weaponLicense: before.officer?.weaponLicense ?? null,
      professionPractice: input.professionPractice,
      retirementDate: input.retirementDate ?? null,
    };

    const jsonOf = (v: unknown): string | null => (v == null ? null : JSON.stringify(v));
    if (jsonOf(before.officer) === jsonOf(officer)) {
      throw new BusinessRuleError('nothing to update');
    }

    const updated = await employeeRepository.updateById(
      id,
      { officer },
      { by: ctx.userId, version: input.version, scope },
    );
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: [{ field: 'officer', old: jsonOf(before.officer), new: jsonOf(officer) }],
    });
    return updated;
  }

  async list(query: ListEmployeesQuery, scope: ScopeSelector): Promise<Paginated<EmployeeDoc>> {
    return employeeRepository.listEmployees({
      filter: await this.toFilter(query),
      page: query.page,
      pageSize: query.pageSize,
      sortBy: query.sortBy,
      sortDir: query.sortDir,
      scope,
    });
  }

  /** Every match of the list's filters, unpaged and in code order — the Excel export's read. */
  async listAllForExport(
    query: ExportEmployeesQuery,
    cap: number,
    scope: ScopeSelector,
  ): Promise<EmployeeDoc[]> {
    return employeeRepository.listAllForSheet(await this.toFilter(query), cap, scope);
  }

  private async toFilter(query: ExportEmployeesQuery): Promise<EmployeeListFilter> {
    const { managerId } = query;
    return {
      status: query.status,
      employed: query.employed,
      origin: query.origin,
      applicantId: query.applicantId,
      jobOfferId: query.jobOfferId,
      branchId: query.branchId,
      operatingBranchId: query.operatingBranchId,
      departmentId: query.departmentId,
      sectionId: query.sectionId,
      jobTitleId: query.jobTitleId,
      managed:
        managerId === undefined
          ? undefined
          : (await loadReportingRoutes()).managedBy([managerId]),
      employmentType: query.employmentType,
      search: query.search,
      governorate: query.governorate,
      address: query.address,
      phone: query.phone,
      idCard: query.idCard,
      login: await accountClause(query),
      ...(query.attention === undefined
        ? {}
        : { attention: { states: query.attention, today: cairoYmd(new Date()) } }),
      joinedFrom: query.joinedFrom,
      joinedTo: query.joinedTo,
      leftFrom: query.leftFrom,
      leftTo: query.leftTo,
      exitType: query.exitType,
      service: query.service,
    };
  }

  async getById(id: string, scope: ScopeSelector): Promise<EmployeeDoc> {
    return employeeRepository.getById(id, scope);
  }

  /**
   * The employee's National-ID card images (front and back), newest first.
   *
   * An employee hired before the card was carried over at hire has none of their own yet; the
   * first look copies it from their applicant file, so the card is there from then on.
   */
  async nationalIdCard(ctx: AuthContext, id: string, scope: ScopeSelector): Promise<FileDto[]> {
    const employee = await employeeRepository.getById(id, scope);
    let files = await this.cardFiles(id);
    if (files.length === 0 && employee.applicantId !== null) {
      await this.carryNationalIdCard(ctx, employee);
      files = await this.cardFiles(id);
    }
    return files.map((f) => fileService.toDto(f) as FileDto);
  }

  private async cardFiles(
    employeeId: string,
  ): Promise<Awaited<ReturnType<typeof fileService.list>>['items']> {
    const page = await fileService.list(
      {
        moduleId: 'hr',
        entityType: EMPLOYEE_NATIONAL_ID_CARD_ENTITY_TYPE,
        entityId: employeeId,
        page: 1,
        pageSize: 10,
        sortDir: 'desc',
      },
      FILES_UNSCOPED,
    );
    return page.items;
  }

  /**
   * Copies the card the applicant was registered with onto the employee, so HR can open it from
   * the profile for as long as the person works here. Never fails the hire: the person is hired
   * either way, and a card can still be opened from the applicant's file.
   */
  private async carryNationalIdCard(
    ctx: AuthContext,
    employee: Pick<EmployeeDoc, '_id' | 'code' | 'applicantId'>,
  ): Promise<void> {
    if (employee.applicantId === null) return;
    try {
      const categoryId = await resolveNationalIdCardCategoryId();
      const source = await fileService.list(
        {
          moduleId: 'hr',
          entityType: 'applicant',
          entityId: String(employee.applicantId),
          categoryId,
          page: 1,
          pageSize: 3,
          sortDir: 'asc',
        },
        FILES_UNSCOPED,
      );
      for (const [index, file] of source.items.entries()) {
        await fileService.copy(ctx, String(file._id), {
          moduleId: 'hr',
          entityType: EMPLOYEE_NATIONAL_ID_CARD_ENTITY_TYPE,
          entityId: String(employee._id),
          categoryId,
          displayName: `${employee.code} — national id ${index + 1}`,
          visibility: 'private',
          // Keeps which side it is (front, back, the face), as the applicant's folder knew it.
          tags: [...file.tags],
        });
      }
    } catch (error) {
      logger.warn(
        { err: error, employeeId: String(employee._id) },
        'carrying the national-id card failed',
      );
    }
  }

  // ── The personal photo (the Files service owns the bytes, the employee owns the link) ──

  /**
   * Set or REPLACE the employee's photo — «ويقدر الـ HR يضيفهاله».
   *
   * A photo is a personal-data edit like `updatePersonal`, and audited the same way, but it is not
   * a field of that body: the bytes arrive as a file and are filed with the Files service under the
   * photo's own entity type, whose ADR-023 rule HR answers (`employee-photo.files.ts`).
   *
   * Each photo is a NEW file rather than a new version of the old one. A replaced photo is retired
   * — soft-deleted, like every deleted entity file — so it is unreachable from that moment, through
   * this module and through the generic file routes alike. Versioning would have kept it readable
   * as «version 1» to anybody who can read the current one.
   *
   * The link is written under the version just read, so a concurrent edit of the personal data
   * makes one of the two fail with a 409 rather than silently undoing the other. If the link does
   * not land, the file just filed is referenced by nothing and is withdrawn.
   */
  /**
   * The employees holding these codes, for the bulk photo upload: each code once, within the scope
   * the photo write itself needs, so the screen offers exactly the people it may then change.
   */
  async lookupCodes(codes: readonly string[], scope: ScopeSelector): Promise<EmployeeCodeMatchDto[]> {
    const unique = [...new Set(codes.map((code) => code.trim()).filter((code) => code !== ''))];
    const docs = await employeeRepository.findByCodesInScope(unique, scope);
    const photoOf = (doc: EmployeeDoc): string | null =>
      doc.personal.photoFileId === null || doc.personal.photoFileId === undefined
        ? null
        : String(doc.personal.photoFileId);
    // When each current photo went up: the screen skips the people whose photo is already new.
    const uploadedAt = await fileService.uploadedAtOf(
      docs.map(photoOf).filter((id): id is string => id !== null),
    );
    return docs.map((doc) => {
      const photoFileId = photoOf(doc);
      const at = photoFileId === null ? undefined : uploadedAt.get(photoFileId);
      return {
        id: String(doc._id),
        code: doc.code,
        fullNameAr: doc.personal.fullNameAr,
        fullNameEn: doc.personal.fullNameEn ?? null,
        status: doc.status,
        photoFileId,
        photoUploadedAt: at === undefined ? null : at.toISOString(),
      };
    });
  }

  async setPhoto(
    ctx: AuthContext,
    id: string,
    binary: UploadedBinary,
    scope: ScopeSelector,
  ): Promise<EmployeeDoc> {
    const before = await employeeRepository.getById(id, scope);
    const photo = assertEmployeePhoto(binary);
    const file = await fileService.upload(
      ctx,
      {
        ...employeePhotoRef(id),
        categoryId: await resolveEmployeePhotoCategoryId(),
        displayName: `${before.code} — photo`,
        visibility: 'private',
        tags: [],
      },
      photo,
    );
    const fileId = String(file._id);

    let updated: EmployeeDoc;
    try {
      updated = await employeeRepository.updateById(
        id,
        { 'personal.photoFileId': file._id },
        { by: ctx.userId, version: before.__v, scope },
      );
    } catch (error) {
      await fileService.softDelete(ctx, fileId).catch(() => undefined);
      throw error;
    }

    // After the link moved, so a failure here never leaves the employee pointing at a deleted file.
    await this.retirePhotos(ctx, id, fileId);
    const previous = before.personal.photoFileId ?? null;
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: [
        {
          field: 'personal.photoFileId',
          old: previous === null ? null : String(previous),
          new: fileId,
        },
      ],
    });
    return updated;
  }

  /**
   * Remove the employee's photo: the link is cleared and the file retired.
   *
   * IDEMPOTENT. An employee with no photo is answered with the record unchanged, and nothing is
   * audited because nothing changed. The request's purpose — «this person has no photo» — is
   * already true, and the screen offers removal only when there is a photo, so a refusal could
   * only ever reach a second tab or a double click, where it would say something false.
   */
  async removePhoto(ctx: AuthContext, id: string, scope: ScopeSelector): Promise<EmployeeDoc> {
    const before = await employeeRepository.getById(id, scope);
    const previous = before.personal.photoFileId ?? null;
    if (previous === null) return before;

    const updated = await employeeRepository.updateById(
      id,
      { 'personal.photoFileId': null },
      { by: ctx.userId, version: before.__v, scope },
    );
    await this.retirePhotos(ctx, id, null);
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: [{ field: 'personal.photoFileId', old: String(previous), new: null }],
    });
    return updated;
  }

  /** The photo's bytes for someone who may see this employee (`employee.view`, within scope). */
  async readPhoto(
    ctx: AuthContext,
    id: string,
    scope: ScopeSelector,
  ): Promise<{ buffer: Buffer; mime: string; fileName: string }> {
    return this.photoBytes(ctx, await employeeRepository.getById(id, scope));
  }

  /** The caller's OWN photo: the employee comes from the token, exactly as `getMine` finds it. */
  async readMyPhoto(ctx: AuthContext): Promise<{ buffer: Buffer; mime: string; fileName: string }> {
    return this.photoBytes(ctx, await this.getMine(ctx.userId));
  }

  /**
   * The photo's bytes for ANOTHER MODULE's screen, through the platform directory's photo seam
   * (`registerEmployeePhotoReader`, registered in `directory-seams.ts`) — or null when there is no
   * such employee or no photo.
   *
   * A SYSTEM read: the consumer has already decided that its reader may see this person on its own
   * page (IT's employee tasks, it-employee-tasks design §13.2), so no caller scope applies here.
   * Every other rule of `photoBytes` still does: the link must point at a file filed as THIS
   * employee's photo, the virus scanner's verdict is honoured (a file still being scanned throws, as
   * it does on HR's own photo route), and the bytes go out as what they are.
   */
  async readPhotoForDirectory(
    employeeId: string,
  ): Promise<{ buffer: Buffer; mime: string; fileName: string } | null> {
    const employee = await employeeRepository.findById(employeeId);
    if (employee === null) return null;
    try {
      return await this.photoBytes(PHOTO_SEAM_CTX, employee);
    } catch (error) {
      if (error instanceof NotFoundError) return null;
      throw error;
    }
  }

  /**
   * The bytes behind the link — only when the link points at a file filed as THIS employee's photo.
   *
   * Only the photo endpoints write `personal.photoFileId`, but an older record (a hire copied its
   * applicant's file id) may point elsewhere. Checking the file's owner first means such a link can
   * never make this endpoint serve some other document as a face: anything that is not this
   * employee's photo answers «no photo». The bytes are checked again too — a file filed under this
   * type through the generic Files routes skipped the upload's check — and served as what they ARE.
   *
   * `readEntityOwnedBuffer`, not `readBuffer`: the latter also demands the generic `file.download`
   * grant, which no HR role and no employee holds. The ADR-023 rule is still asked, independently
   * of the route's own check.
   */
  private async photoBytes(
    ctx: AuthContext,
    employee: EmployeeDoc,
  ): Promise<{ buffer: Buffer; mime: string; fileName: string }> {
    const employeeId = String(employee._id);
    const fileId = employee.personal.photoFileId ?? null;
    if (fileId === null) throw new NotFoundError('this employee has no photo');
    const meta = await fileService
      .getById(String(fileId), undefined, ctx)
      .catch((error: unknown) => {
        if (error instanceof NotFoundError) return null;
        throw error;
      });
    if (meta === null || !isEmployeePhotoFile(meta.entityRef, employeeId)) {
      throw new NotFoundError('this employee has no photo');
    }
    const { doc, buffer } = await fileService.readEntityOwnedBuffer(ctx, String(fileId));
    const mime = sniffEmployeePhotoMime(buffer);
    if (mime === null) throw new NotFoundError('this employee has no photo');
    return { buffer, mime, fileName: doc.originalName };
  }

  /**
   * Soft-delete every photo filed for this employee except `keep` — the one just filed, or none.
   *
   * Listed under the DELETE intent, so the rows are exactly the ones this caller may remove; each
   * is authorized again as it is removed. Sweeping all of them rather than only the previous link
   * also clears a photo left behind by an upload whose link never landed. A file the link pointed
   * at that is NOT filed as this employee's photo is not touched: it belongs to somebody else.
   *
   * Never throws. The new state is already written, and a photo that could not be retired is a
   * clean-up to log, not a reason to report a change that happened as one that did not.
   */
  private async retirePhotos(
    ctx: AuthContext,
    employeeId: string,
    keep: string | null,
  ): Promise<void> {
    try {
      const page = await fileService.list(
        { ...employeePhotoRef(employeeId), page: 1, pageSize: 100, sortDir: 'desc' },
        FILES_UNSCOPED,
        ctx,
        'delete',
      );
      for (const file of page.items) {
        const fileId = String(file._id);
        if (fileId === keep) continue;
        await fileService.softDelete(ctx, fileId).catch((error: unknown) => {
          logger.warn(
            { err: error, employeeId, fileId },
            'retiring a replaced employee photo failed',
          );
        });
      }
    } catch (error) {
      logger.warn({ err: error, employeeId }, 'listing the employee photos to retire failed');
    }
  }

  /** Employed direct reports: by the org chart's lines, or by the files that name their login. */
  async subordinates(id: string, scope: ScopeSelector): Promise<EmployeeDoc[]> {
    const employee = await employeeRepository.getById(id, scope);
    const reports = (await loadReportingRoutes()).reportsOf(employee);
    return reports === null ? [] : employeeRepository.findEmployedWhere(reports, scope);
  }

  /** Exited-employee match for a national id — powers the Rehire prompt (F2). */
  async rehireCheck(nationalId: string): Promise<EmployeeDoc | null> {
    return employeeRepository.findByNationalIdSystem(nationalId);
  }

  /**
   * The composed profile timeline (frozen design §6): Employee File milestones + notes,
   * applied/scheduled Personnel Actions, and audited personal-data edits — merged at read
   * time, stored nowhere twice, newest first. Each source degrades gracefully (BD-007).
   */
  async timeline(id: string, scope: ScopeSelector): Promise<EmployeeTimelineItemDto[]> {
    const employee = await employeeRepository.getById(id, scope);
    const items: EmployeeTimelineItemDto[] = [];

    // 1 — The Employee File's own entries + notes (when assembled). This is the hiring handoff,
    // not the candidate's recruitment history: that has one home, `hr_recruitment_timeline`, and
    // the Employee File page reads it there (I5).
    try {
      const { employeeFileService } = await import('../employee-file');
      const file = await employeeFileService.findByEmployeeIdSystem(id);
      if (file !== null) {
        for (const t of file.timeline) {
          items.push({
            at: t.at.toISOString(),
            source: t.type === 'note' ? 'note' : 'recruitment',
            type: t.type,
            refType: t.refType,
            refId: t.refId === null ? null : String(t.refId),
            detail: t.detail,
            by: t.by === null ? null : String(t.by),
          });
        }
      }
    } catch {
      // file source unavailable — degrade (BD-007)
    }

    // 2 — Personnel actions (applied + still-scheduled; cancelled/failed excluded from the story).
    const actions = await employeeActionRepository.listForEmployee(id, {
      page: 1,
      pageSize: 100,
      sortBy: 'createdAt',
      sortDir: 'desc',
    });
    for (const a of actions.items) {
      if (a.status !== 'applied' && a.status !== 'scheduled') continue;
      items.push({
        at: (a.appliedAt ?? a.effectiveDate).toISOString(),
        source: 'action',
        type: a.type,
        refType: 'employeeAction',
        refId: String(a._id),
        detail: a.status === 'scheduled' ? `⏳ ${a.reason ?? ''}`.trim() : a.reason,
        by: a.by === null ? null : String(a.by),
      });
    }

    // 3 — Audited personal-data edits ('update' audit records on this employee).
    try {
      const audits = await auditService.listAuditLogs({
        page: 1,
        pageSize: 100,
        sortBy: 'at',
        sortDir: 'desc',
        entityType: 'employee',
        entityId: String(employee._id),
        action: 'update',
      });
      for (const row of audits.items) {
        items.push({
          at: row.at.toISOString(),
          source: 'personal',
          type: 'personalDataUpdated',
          refType: null,
          refId: null,
          detail: row.changes.map((c) => c.field).join(', '),
          by: row.actor.userId === null ? null : String(row.actor.userId),
        });
      }
    } catch {
      // audit source unavailable — degrade (BD-007)
    }

    // 4 — Leave (approved/active/completed) via dynamic import: leave-management depends on
    // employees, so the timeline reaches the leave feature the same acyclic way it reaches the
    // Employee File (leave design §1.3; absent ⇒ degrade, BD-007).
    try {
      const { leaveRequestRepository } =
        await import('../../leave-management/leave-requests/leave-request.repository');
      const leave = await leaveRequestRepository.listRequests(
        { page: 1, pageSize: 100, employeeId: id },
        undefined,
      );
      for (const r of leave.items) {
        if (r.status !== 'approved' && r.status !== 'active' && r.status !== 'completed') continue;
        items.push({
          at: r.startDate.toISOString(),
          source: 'leave',
          type: r.typeCode,
          refType: 'leaveRequest',
          refId: String(r._id),
          detail: `${r.startDate.toISOString().slice(0, 10)} → ${r.endDate.toISOString().slice(0, 10)} (${String(r.days)}d)`,
          by: r.createdBy === null ? null : String(r.createdBy),
        });
      }
    } catch {
      // leave source unavailable — degrade (BD-007)
    }

    return items.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  }

  /**
   * Create the login account for an Employee (Employee ← one User, ADR-017). The organizational
   * placement is copied from the Employee (never supplied by the caller); the username defaults to
   * the Employee Code. The platform User is the authority for the link (`user.employeeId`, unique);
   * the employee's `userId` is a denormalized back-reference set here.
   */
  /**
   * Split a full name into localized first/last parts for the user profile.
   *
   * The rule itself is `loginProfileNames`, in the contracts, because the CREATE-LOGIN dialog needs
   * the same answer: it fills its four name boxes from the employee rather than asking a human to
   * retype a name the system already holds. Two implementations of one rule is how the two paths
   * would come to disagree about the same person.
   */
  private profileNamesOf(employee: EmployeeDoc): {
    firstName: { ar: string; en: string };
    lastName: { ar: string; en: string };
  } {
    return loginProfileNames(employee.personal.fullNameAr, employee.personal.fullNameEn);
  }

  /**
   * Auto-provision the employee's login (frozen auth design 4.1 + §12). Idempotent: skips
   * when a login exists; a username collision is audited and skipped (the manual escape hatch
   * covers it, D7). Every account gets a unique random temp password (R1), delivered to the
   * employee via WhatsApp + email (R3) — the password never appears in any response. Never
   * throws — account provisioning must not fail employee creation.
   */
  async ensureLoginFor(
    employee: EmployeeDoc,
    by: string | null,
  ): Promise<EmployeeLoginProvisionDto | null> {
    if (employee.userId !== null) return null;
    if (!(EMPLOYED_STATUSES as readonly string[]).includes(employee.status)) return null;
    try {
      const activationToken = userService.generateActivationToken();
      const activationExpiresAt = await userService.activationLinkExpiry();
      const email = employee.personal.contact.email;
      const phone = employee.personal.contact.primaryPhone;
      const user = await userService.createProvisioned(
        {
          ...(email === null ? {} : { email }),
          ...this.profileNamesOf(employee),
          phone,
          locale: 'ar',
          organization: {
            branchId: String(employee.branchId),
            departmentId: employee.departmentId === null ? null : String(employee.departmentId),
            sectionId: employee.sectionId === null ? null : String(employee.sectionId),
            jobTitleId: String(employee.employment.jobTitleId),
          },
        },
        by,
        {
          username: employee.code,
          employeeId: String(employee._id),
          activationToken,
          activationExpiresAt,
        },
      );
      await EmployeeModel.updateOne(
        { _id: employee._id, userId: null },
        { $set: { userId: user._id } },
      ).exec();
      // Reflect the link on the in-memory doc — creation responses map THIS object to the DTO.
      employee.userId = user._id;
      // ESS role lands at LINK TIME (design 4.1 step 4) — not at the next boot.
      const essRole = await rbacService.ensureSystemRole(
        'employee-self-service',
        { en: 'Employee Self-Service', ar: 'الخدمة الذاتية للموظفين' },
        [
          'leave.view',
          'leave.request',
          'attendance.view',
          'attendance.requestRegularization',
          'employeeLoan.create',
        ],
      );
      await rbacService.ensureAssignment(String(user._id), String(essRole._id), 'own');
      await auditService.record({
        entityRef: entityRef(String(employee._id)),
        action: 'accountAutoCreated',
        changes: [{ field: 'username', old: null, new: employee.code }],
      });
      await emit(HrEmployeeEvents.EmployeeLoginLinked, {
        employeeId: String(employee._id),
        userId: String(user._id),
        code: employee.code,
      });
      // §14 — transient delivery of the one-time setup link; outcomes go back to the caller
      // and onto the account for the admin panel (§16.5).
      const delivery = await deliverCredentials({
        userId: String(user._id),
        username: user.username ?? employee.code.toLowerCase(),
        employeeCode: employee.code,
        phone,
        email,
        setupToken: activationToken,
        expiresAt: activationExpiresAt,
        mode: 'initial',
      });
      await userService.recordDeliveryOutcomes(String(user._id), delivery);
      return { username: employee.code, delivery };
    } catch (error) {
      // Collision or transient failure: creation proceeds; HR uses the manual path (D7).
      logger.warn(
        { err: error, employeeId: String(employee._id), code: employee.code },
        'auto-provisioning the employee login failed',
      );
      await auditService
        .record({
          entityRef: entityRef(String(employee._id)),
          action: 'alertRaised',
          changes: [{ field: 'loginProvisioning', old: null, new: 'skipped' }],
        })
        .catch(() => undefined);
      return null;
    }
  }

  /**
   * D2 boot backfill (idempotent): every employed employee without a login gets one under the
   * standard §12 flow — random temp password, WhatsApp/email delivery, armed gate, expiry.
   * Unreachable employees (no phone/email) are still provisioned; an admin re-issues after
   * fixing the contact details (R10).
   */
  async provisionMissingLogins(): Promise<number> {
    const employed = await employeeRepository.listEmployedSystem();
    let provisioned = 0;
    for (const employee of employed) {
      if (employee.userId !== null) continue;
      const result = await this.ensureLoginFor(employee, null);
      if (result !== null) provisioned += 1;
    }
    return provisioned;
  }

  /**
   * The employee this LOGIN is, for the self-service profile.
   *
   * Resolved from the token rather than from an id in the URL, which is what lets it run without
   * `employee.view`: there is no id for the caller to have chosen, so there is nothing to
   * authorize onto. `findByUserIdSystem` is the same lookup the other self-service reads use
   * (`listMine` on loans, and its siblings) — one way to answer "which employee is this account",
   * not a second one that could disagree.
   */
  async getMine(userId: string): Promise<EmployeeDoc> {
    const employee = await employeeRepository.findByUserIdSystem(userId);
    if (employee === null) throw new NotFoundError('no employee is linked to this login');
    return employee;
  }

  /**
   * The login account is gone — drop the employee's back-reference to it.
   *
   * ADR-017 puts the linkage in HR's keeping, and a platform delete cannot reach in here without
   * closing a layering cycle — so the platform announces the delete and this answers it. What it
   * fixes is not cosmetic: `employee.userId` is what the account card branches on, so a reference
   * left pointing at a deleted row renders «the account exists» over two requests that 404, and
   * offers no way back to «create one».
   *
   * SYSTEM-SCOPED and version-free on purpose. Nobody is acting here — a courtesy attached to an
   * event that already happened — so there is no caller whose data scope could narrow the write,
   * and no draft of this employee for a version check to protect. It is also idempotent: a
   * redelivered event finds no employee for that account and does nothing.
   */
  async clearLoginLinkOf(userId: string): Promise<string | null> {
    const employee = await employeeRepository.findByUserIdSystem(userId);
    if (employee === null) return null;
    const employeeId = String(employee._id);
    // `by: null`, not a 'system' sentinel: `updateById` casts `by` to an ObjectId, so any string
    // that is not one throws before the write is attempted — which is exactly what turned pressing
    // «إنشاء حساب دخول» into «تعذّر على الخادم إتمام هذا الطلب». Null is how every other unattended
    // write in the codebase says «nobody did this».
    await employeeRepository.updateById(
      employeeId,
      { userId: null },
      { by: null, version: employee.__v },
    );
    await auditService.record({
      entityRef: entityRef(employeeId),
      action: 'employeeUnlinked',
      changes: [
        { field: 'userId', old: userId, new: null },
        { field: 'reason', old: null, new: 'the login account was deleted' },
      ],
    });
    return employeeId;
  }

  async createLogin(
    ctx: AuthContext,
    employeeId: string,
    input: CreateEmployeeLogin,
    scope: ScopeSelector,
  ): Promise<{ user: UserDoc; activationToken: string; employeeCode: string }> {
    const employee = await employeeRepository.getById(employeeId, scope);
    if (employee.userId !== null) {
      // AN ID IS NOT AN ACCOUNT. A login deleted from «مستخدمو النظام» is soft-deleted, so every
      // read of it answers 404 while this back-reference goes on naming it — and refusing here on
      // the id alone left the employee permanently unable to get a new login, with «إنشاء حساب
      // دخول» nowhere on the screen. So the question asked is whether the account still EXISTS.
      // It usually does, and this refuses exactly as before; when it does not, the stale link is
      // let go and provisioning carries on.
      //
      // This is the guarantee, not the event that fires on delete: that handler swallows its own
      // failures by design, and rows predating it carry the same stale link. Here it is repaired
      // on the path that needs it repaired.
      const stillThere = await userService.findByIdSystem(String(employee.userId));
      if (stillThere !== null) {
        throw new ConflictError('this employee already has a login account');
      }
      // Only when the clear ACTUALLY wrote. It reads the employee by the account id and returns
      // null if it finds none, and bumping the local version for a write that never happened
      // would make the link update below fail its own version check — a second, more confusing
      // error standing in for the one this is repairing.
      const cleared = await this.clearLoginLinkOf(String(employee.userId));
      employee.userId = null;
      if (cleared !== null) employee.__v += 1;
    }
    if (employee.status === 'exited') {
      throw new BusinessRuleError('an exited employee cannot receive a login account');
    }
    const createUser: CreateUser = {
      // Only when there IS one. The account stays reachable either way: `username` below falls back
      // to the Employee Code, and `userService.create` refuses an account with neither identifier —
      // the same shape `ensureLoginFor` has always used for employees whose record carries no email.
      ...(input.email === undefined ? {} : { email: input.email }),
      firstName: input.firstName,
      lastName: input.lastName,
      ...(input.phone === undefined ? {} : { phone: input.phone }),
      locale: input.locale,
      organization: {
        branchId: String(employee.branchId),
        departmentId: employee.departmentId === null ? null : String(employee.departmentId),
        sectionId: employee.sectionId === null ? null : String(employee.sectionId),
        jobTitleId: String(employee.employment.jobTitleId),
      },
    };
    const { user, activationToken } = await userService.create(createUser, ctx.userId, {
      username: input.username ?? employee.code,
      employeeId,
    });
    await employeeRepository.updateById(
      employeeId,
      { userId: user._id },
      { by: ctx.userId, version: employee.__v, scope },
    );
    await auditService.record({
      entityRef: entityRef(employeeId),
      action: 'loginCreated',
      changes: [{ field: 'userId', old: null, new: String(user._id) }],
    });
    // C1-R (Leave design): employee-subject modules backfill their denormalized owner field.
    await emit(HrEmployeeEvents.EmployeeLoginLinked, {
      employeeId,
      userId: String(user._id),
      code: employee.code,
    });
    return { user, activationToken, employeeCode: employee.code };
  }

  /**
   * Attach an EXISTING login to this employee (SA-2 / decision E1).
   *
   * `createLogin` above makes a new account for an employee who has none. This is the other case:
   * an account that already exists — someone who was a non-employee user first and has now been
   * hired — becoming that employee's login.
   *
   * It lives HERE, in HR, because HR owns the employee ↔ login relationship (ADR-017). System
   * Administration calls this endpoint instead of writing `user.employeeId`, and the difference is
   * not bookkeeping: the link has two sides, and a second writer that only knows about one of them
   * is how they drift apart. Both sides move inside one transaction, and each is a CONDITIONAL
   * update guarded by the value it expects, so a concurrent link cannot half-succeed.
   *
   * Both reads are scoped. The employee read uses the caller's employee scope and the account is
   * loaded through the users service under `user.edit`, so an administrator who cannot see either
   * side gets a 404 rather than a hint that it exists.
   */
  async linkUser(
    ctx: AuthContext,
    employeeId: string,
    userId: string,
    scope: ScopeSelector,
    userScope: ScopeSelector,
  ): Promise<EmployeeDoc> {
    const employee = await employeeRepository.getById(employeeId, scope);
    if (employee.userId !== null) {
      throw new ConflictError('this employee already has a login account');
    }
    if (employee.status === 'exited') {
      throw new BusinessRuleError('an exited employee cannot be given a login account');
    }
    const user = await userService.getById(userId, userScope);
    if (user.employeeId !== null) {
      throw new ConflictError('this login already belongs to an employee');
    }

    const linked = await unitOfWork(async (session) => {
      await userService.linkEmployee(userId, employeeId, session);
      return employeeRepository.updateById(
        employeeId,
        { userId: user._id },
        { by: ctx.userId, version: employee.__v, scope, session },
      );
    });

    // One act, two trails. HR reads the employee's and an administrator reads the account's;
    // neither can see the other's, and both are asked when this link becomes a question.
    await auditService.record({
      entityRef: entityRef(employeeId),
      action: 'employeeLinked',
      changes: [{ field: 'userId', old: null, new: userId }],
    });
    await auditService.record({
      entityRef: { moduleId: 'platform', entityType: 'user', entityId: userId },
      action: 'employeeLinked',
      changes: [{ field: 'employeeId', old: null, new: employeeId }],
    });
    // Same fact the provisioning path announces: this employee now has a login. Modules that
    // backfill a denormalized owner field (C1-R) need it for an adopted account as much as a new one.
    await emit(HrEmployeeEvents.EmployeeLoginLinked, {
      employeeId,
      userId,
      code: employee.code,
    });
    return linked;
  }

  /**
   * Detach the login from this employee. The account itself is untouched — it keeps its
   * credentials, its roles and its history, and simply stops being this employee's login.
   *
   * Announced (`hr.employee.loginUnlinked`) after the audit rows: a module that granted the login
   * something as this employee's — Compliance's folder reader, attendance's status officer —
   * re-checks it at once, rather than at the next boot.
   */
  async unlinkUser(
    ctx: AuthContext,
    employeeId: string,
    scope: ScopeSelector,
    userScope: ScopeSelector,
  ): Promise<EmployeeDoc> {
    const employee = await employeeRepository.getById(employeeId, scope);
    if (employee.userId === null) {
      throw new ConflictError('this employee has no login account to unlink');
    }
    const userId = String(employee.userId);
    // Scoped read for the same reason as the link: the account is half of what is being changed.
    await userService.getById(userId, userScope);

    const unlinked = await unitOfWork(async (session) => {
      await userService.unlinkEmployee(userId, employeeId, session);
      return employeeRepository.updateById(
        employeeId,
        { userId: null },
        { by: ctx.userId, version: employee.__v, scope, session },
      );
    });

    await auditService.record({
      entityRef: entityRef(employeeId),
      action: 'employeeUnlinked',
      changes: [{ field: 'userId', old: userId, new: null }],
    });
    await auditService.record({
      entityRef: { moduleId: 'platform', entityType: 'user', entityId: userId },
      action: 'employeeUnlinked',
      changes: [{ field: 'employeeId', old: employeeId, new: null }],
    });
    await emit(HrEmployeeEvents.EmployeeLoginUnlinked, {
      employeeId,
      userId,
      code: employee.code,
    });
    return unlinked;
  }

  /**
   * Probation reminder task (D1), shortly before probation lapses: HR is asked to act, and the direct
   * managers, who can confirm, extend or end nothing, are told the date. Each is told once for a deadline
   * and once more on its last day; the task looks every morning.
   */
  async remindEndingProbations(daysAhead = 7): Promise<number> {
    const from = new Date();
    const to = new Date(from.getTime() + daysAhead * 24 * 60 * 60 * 1000);
    const ending = await employeeRepository.findProbationEndingSystem(from, to);
    if (ending.length === 0) return 0;
    const [routes, desk] = await Promise.all([
      loadReportingRoutes(),
      rbacService.listUserIdsWithPermission('employee.manageActions', 'organization'),
    ]);
    for (const employee of ending) {
      const actors = new Set<string>(desk);
      if (employee.createdBy !== null) actors.add(String(employee.createdBy));
      const managers = routes.managers(employee).filter((userId) => !actors.has(userId));
      const deadline = employee.probation?.extendedTo ?? employee.probation?.endDate ?? null;
      const endDate = deadline === null ? '' : dateOnlyIso(deadline);
      const data = { employeeCode: employee.code, endDate };
      const id = String(employee._id);
      const isLastDay = endDate <= dateOnlyIso(addDays(cairoToday(), 1));
      for (const [template, userIds, ref] of [
        [HrEmployeeTemplates.ProbationEnding, [...actors], entityRef(id)],
        [HrEmployeeTemplates.ProbationEndingForManager, managers, newsRef(id)],
      ] as const) {
        if (userIds.length === 0) continue;
        await notificationsService
          .notify(
            { template, to: { userIds: [...userIds] }, data, entityRef: ref },
            { idempotencyKey: [template, id, endDate, ...(isLastDay ? ['last'] : [])].join(':') },
          )
          .catch(() => undefined);
      }
    }
    return ending.length;
  }
}

export const employeeService = new EmployeeService();
