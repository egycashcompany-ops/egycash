// Employee data access. Scoped by the full org hierarchy via the denormalized
// branch/department/section fields, so the platform own→section→department→branch→organization
// machinery (ADR-004, ADR-015, ADR-017) applies uniformly. System lookups (national-id guard,
// due scheduled work) are deliberately unscoped — they serve boot/scheduler/guard flows.
import { Types, type PipelineStage, type QueryFilter } from 'mongoose';
import {
  EMPLOYED_STATUSES,
  addDaysYmd,
  typedEmployeeCode,
  ymdToUtcDate,
  type EmployeeAttentionFilter,
  type EmployeeExitType,
  type EmployeeServiceBand,
  type EmployeeStatus,
  type Paginated,
} from '@ecms/contracts';
import { BaseRepository } from '../../../../shared/base/base.repository';
import { type ScopeSelector } from '../../../../shared/types';
import { normalizeArabic, westernDigits } from '../../shared/arabic';
import {
  EmployeeModel,
  byLinkedUserId,
  type EmployeeDoc,
  type EmployeeEntity,
  type ManagerLeftFrom,
} from './employee.model';
import {
  attentionClauses,
  movementClauses,
  serviceBandOf,
  type EmployeeMovementFilter,
} from './employee-follow-up';
import {
  codeNumberExpression,
  codeNumberKey,
  employeeCodeSort,
} from '../../shared/employee-code-sort';

export interface EmployeeListFilter extends EmployeeMovementFilter {
  /**
   * Named employees, ORed — and the reason it exists is SCOPE, not convenience. Asking this list
   * for one id with the caller's scope attached is how a feature answers «may this reader see this
   * person?» through the one authority that decides it (`BaseRepository.scopeFilter`), instead of
   * spelling the hierarchy again beside its own query.
   */
  ids?: readonly string[] | undefined;
  /** Lists, ORed within each — «هنخلي كل الفلترز multi». */
  status?: readonly string[] | undefined;
  employed?: boolean | undefined;
  origin?: readonly string[] | undefined;
  applicantId?: string | undefined;
  jobOfferId?: string | undefined;
  branchId?: readonly string[] | undefined;
  /** «فرع التشغيل»: where the person works today — the appointment branch unless seconded. */
  operatingBranchId?: readonly string[] | undefined;
  /** Lists, like `branchId`: a company-wide «الأمن» is one id per branch it exists in. */
  departmentId?: readonly string[] | undefined;
  sectionId?: readonly string[] | undefined;
  jobTitleId?: readonly string[] | undefined;
  /**
   * The qualification and the military state asked about, ORed — the Security register's own two
   * filters (SEC-1b). They live on `personal`, beside the national ID, which is why they arrive
   * here rather than through the placement lists above.
   */
  educationLevel?: readonly string[] | undefined;
  militaryStatus?: readonly string[] | undefined;
  /**
   * WHEN THEY WERE TAKEN ON — inclusive Cairo days ('YYYY-MM-DD') bounding `hiredAt`, either
   * alone. The Security register's «تاريخ التعيين من / إلى» (SEC-1c).
   */
  hiredFrom?: string | undefined;
  hiredTo?: string | undefined;
  /** The people under the manager asked for (`ReportingRoutes.managedBy`). */
  managed?: QueryFilter<EmployeeDoc> | undefined;
  employmentType?: string | undefined;
  search?: string | undefined;
  governorate?: string | undefined;
  address?: string | undefined;
  phone?: string | undefined;
  /** The company ID card's states asked about, ORed. */
  idCard?: readonly ('received' | 'never' | 'awaiting' | 'receipt')[] | undefined;
  /** The people whose login is as asked — or who have none (`accountClause`). */
  login?: QueryFilter<EmployeeDoc> | undefined;
  /** What has to be followed up in their file, ORed, as of a Cairo day. */
  attention?: { states: readonly EmployeeAttentionFilter[]; today: string } | undefined;
}

/** A period's hires and leavers: people, by the month, the reason and the length of service. */
export interface EmployeeMovementCounts {
  /** 'YYYY-MM'. */
  hiredByMonth: { id: string; people: number }[];
  leftByMonth: { id: string; people: number }[];
  leftByReason: { id: EmployeeExitType; people: number }[];
  leftByService: { id: EmployeeServiceBand; people: number }[];
}

/** What the reporting lines read of an employed person (`findForReportingSystem`). */
export type ReportingEmployeeFacts = Pick<
  EmployeeDoc,
  | '_id'
  | 'code'
  | 'status'
  | 'userId'
  | 'branchId'
  | 'operatingBranchId'
  | 'departmentId'
  | 'sectionId'
> & {
  personal: Pick<EmployeeDoc['personal'], 'fullNameAr'>;
  employment: Pick<
    EmployeeDoc['employment'],
    'jobTitleId' | 'managerId' | 'personalManagerId' | 'personalManagerFrom'
  >;
};

const EMPLOYED_NOW: QueryFilter<EmployeeDoc> = {
  status: { $in: [...EMPLOYED_STATUSES] },
  isDeleted: false,
};

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** What a directory entry reads (`directory-seams.ts` `toDirectoryEmployee`) — and nothing more. */
export const DIRECTORY_FIELDS =
  'code status branchId departmentId hiredAt employment.jobTitleId personal.fullNameAr ' +
  'personal.contact.primaryPhone personal.officialAddress personal.currentAddress';

/**
 * What `DirectoryIdentityFacts` reads — the five fields a formal document prints, and nothing
 * more. Projected for the same reason `DIRECTORY_FIELDS` is: Security's register asks for a page
 * of these at a time, and whole employee records would be megabytes decoded to print five values.
 */
export const IDENTITY_FACT_FIELDS =
  'sectionId personal.nationalId personal.birthDate personal.education.level ' +
  'personal.military.status';

/** What a list row's label prints (`employeeLabelMap`): the code and the Arabic name, no more. */
export const LABEL_FIELDS = 'code personal.fullNameAr';

/**
 * The daily sheet's register in code order, numbers compared as numbers: `9910099` before
 * `9910100`, `EX-9` before `EX-10`. The same ICU rule the read once asked the database for (the
 * `en` collation with `numericOrdering`), applied in memory instead; see `listAllForSheet`.
 */
const numericCodeOrder = new Intl.Collator('en', { numeric: true });

class EmployeeRepository extends BaseRepository<EmployeeDoc> {
  constructor() {
    super(EmployeeModel, {
      branchField: 'branchId',
      departmentField: 'departmentId',
      sectionField: 'sectionId',
      /**
       * `own` scope means THIS PERSON'S OWN RECORD — the employee whose login is the caller.
       *
       * Without it `own` fell back to `createdBy` alone, which for an employee record is the HR
       * officer who registered them, never the employee. So every self-service path that has to
       * LOAD the employee — applying for a loan is the one that surfaced it — asked for the
       * caller's own record and got a 404, because the only record they "owned" was one they had
       * created for somebody else.
       *
       * `userId` is the unique link to the login account (ADR-017), so this can only ever add the
       * caller's own row and never another person's. It is the same `ownerUserField` mechanism the
       * leave requests use for the same reason (C1-R).
       */
      ownerUserField: 'userId',
      softDelete: true,
    });
  }

  /** The employee created from a given accepted offer, if any (duplicate-hire guard). */
  async findByOfferId(jobOfferId: string): Promise<EmployeeDoc | null> {
    if (!Types.ObjectId.isValid(jobOfferId)) return null;
    return this.model
      .findOne({ jobOfferId: new Types.ObjectId(jobOfferId), isDeleted: false })
      .lean<EmployeeDoc>()
      .exec();
  }

  /**
   * Which of these applicants already became an employee — the post-hire guard, asked about a
   * whole page at once.
   *
   * One query against `ix_applicantId` instead of one per row, because the caller (the applicant
   * documents folders) asks about twenty-four applicants at a time and the answer decides whether
   * each folder may be deleted. Unscoped like its single-row sibling: "is this person on the
   * payroll" is one answer company-wide.
   */
  async findApplicantIdsWithEmployeeSystem(applicantIds: readonly string[]): Promise<Set<string>> {
    const ids = applicantIds
      .filter((id) => Types.ObjectId.isValid(id))
      .map((id) => new Types.ObjectId(id));
    if (ids.length === 0) return new Set();
    const rows = await this.model
      .find({ applicantId: { $in: ids }, isDeleted: false })
      .select({ applicantId: 1 })
      .lean<{ applicantId: Types.ObjectId }[]>()
      .exec();
    return new Set(rows.map((row) => String(row.applicantId)));
  }

  /** The employee created from a given applicant, if any — the post-hire guard (RW13). */
  async findByApplicantIdSystem(applicantId: string): Promise<EmployeeDoc | null> {
    if (!Types.ObjectId.isValid(applicantId)) return null;
    return this.model
      .findOne({ applicantId: new Types.ObjectId(applicantId), isDeleted: false })
      .lean<EmployeeDoc>()
      .exec();
  }

  /**
   * Unscoped person-identity lookup by national id (duplicate guard + rehire check — frozen
   * design F2/I6). One person = one employee, whatever their branch, so scoping cannot apply.
   */
  async findByNationalIdSystem(nationalId: string): Promise<EmployeeDoc | null> {
    return this.model.findOne({ 'personal.nationalId': nationalId, isDeleted: false }).exec();
  }

  /** The employed people a clause names (`hr/reporting-lines` `ReportingRoutes`), within the scope. */
  async findEmployedWhere(
    clause: QueryFilter<EmployeeDoc>,
    scope: ScopeSelector,
  ): Promise<EmployeeDoc[]> {
    return this.model
      .find({ $and: [clause, EMPLOYED_NOW, this.scopeFilter(scope)] })
      .sort({ code: 1 })
      .exec();
  }

  /** The same people by id alone, whatever the caller's scope: whose requests somebody decides. */
  async employedIdsWhere(clause: QueryFilter<EmployeeDoc>): Promise<string[]> {
    const docs = await this.model
      .find({ $and: [clause, EMPLOYED_NOW] })
      .select('_id')
      .lean<Pick<EmployeeDoc, '_id'>[]>()
      .exec();
    return docs.map((doc) => String(doc._id));
  }

  /**
   * Every employed person as the reporting lines read them (`hr/reporting-lines`): where they are
   * placed and who their file names as manager. Company-wide whoever asks — a line is the company's
   * rule, not the reader's grant — and projected, because the whole company is read at once. An outside
   * person («موظف خارجي») is on the list for custody only: they manage nobody and answer to nobody.
   */
  async findForReportingSystem(): Promise<ReportingEmployeeFacts[]> {
    return this.model
      .find({
        isDeleted: false,
        status: { $in: [...EMPLOYED_STATUSES] },
        origin: { $ne: 'external' },
      })
      .select({
        code: 1,
        status: 1,
        userId: 1,
        branchId: 1,
        operatingBranchId: 1,
        departmentId: 1,
        sectionId: 1,
        'personal.fullNameAr': 1,
        'employment.jobTitleId': 1,
        'employment.managerId': 1,
        'employment.personalManagerId': 1,
        'employment.personalManagerFrom': 1,
      })
      .lean<ReportingEmployeeFacts[]>()
      .exec();
  }

  /** Is anybody employed waiting to be asked back to a job that was left? Mostly not. */
  async anyGivenAway(): Promise<boolean> {
    const found = await this.model.exists({
      ...EMPLOYED_NOW,
      'employment.personalManagerId': { $type: 'objectId' },
      'employment.personalManagerFrom': { $type: 'object' },
    });
    return found !== null;
  }

  /** Hydrated (save-able) doc for the Personnel Actions engine's apply path. Unscoped. */
  async findRawById(id: string): Promise<EmployeeEntity | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    return this.model.findOne({ _id: new Types.ObjectId(id), isDeleted: false }).exec();
  }

  /** Atomically allocate the next Personnel Action sequence number for an employee. */
  async allocateActionSeq(id: string): Promise<number | null> {
    const doc = await this.model
      .findOneAndUpdate(
        { _id: new Types.ObjectId(id) },
        { $inc: { actionSeq: 1 } },
        { returnDocument: 'after', projection: { actionSeq: 1 } },
      )
      .exec();
    return doc === null ? null : doc.actionSeq;
  }

  /**
   * Who each of these employees answers to by name, in one write (P-ORG-4 §4.5): the personal line,
   * the job they were given away from when that is why, and the manager on the file where the caller
   * moves that too.
   */
  async setManagerLines(
    lines: readonly {
      employeeId: string;
      personalManagerId: string | null;
      /** None unless said: a line that ends, or is named anew, has nowhere to go back to. */
      from?: ManagerLeftFrom | null;
      /** The file's manager, a login; left as it is when undefined. */
      managerId?: string | null;
    }[],
    by: string,
  ): Promise<void> {
    if (lines.length === 0) return;
    const oid = (id: string | null): Types.ObjectId | null =>
      id === null ? null : new Types.ObjectId(id);
    await this.model.bulkWrite(
      lines.map((line) => ({
        updateOne: {
          filter: { _id: new Types.ObjectId(line.employeeId), isDeleted: false },
          update: {
            $set: {
              'employment.personalManagerId': oid(line.personalManagerId),
              'employment.personalManagerFrom': line.from ?? null,
              ...(line.managerId === undefined
                ? {}
                : { 'employment.managerId': oid(line.managerId) }),
              updatedBy: new Types.ObjectId(by),
            },
            // A form opened before this is stale, as after any other write to the file.
            $inc: { __v: 1 },
          },
        },
      })),
    );
  }

  /**
   * The employees holding any of these codes, within the caller's scope — the bulk photo upload's
   * match (`EmployeeCodeMatchDto`). One query on `ux_code`; only what the match shows is read.
   */
  async findByCodesInScope(codes: readonly string[], scope: ScopeSelector): Promise<EmployeeDoc[]> {
    if (codes.length === 0) return [];
    return this.model
      .find(this.baseFilter(scope, { code: { $in: [...codes] } }))
      .select({
        code: 1,
        status: 1,
        'personal.fullNameAr': 1,
        'personal.fullNameEn': 1,
        'personal.photoFileId': 1,
      })
      .lean<EmployeeDoc[]>()
      .exec();
  }

  /** Employee by CODE (auth design 4.3 — the employee-code login identifier). */
  /**
   * Several people by CODE, projected to what a migration needs: the id, the code and the branch.
   *
   * The workforce import's weapon-licence pass (SEC-3b) reads this once per run rather than once
   * per row. Any state, like `findByCodeSystem`: a person the file names is a person the file
   * names, whether or not they are serving.
   */
  async findPlacementByCodesSystem(codes: readonly string[]): Promise<EmployeeDoc[]> {
    const distinct = [...new Set(codes)].filter((code) => code !== '');
    if (distinct.length === 0) return [];
    return this.model
      .find({ code: { $in: distinct } })
      .select('code branchId status')
      .lean<EmployeeDoc[]>()
      .exec();
  }

  async findByCodeSystem(code: string): Promise<EmployeeDoc | null> {
    return this.model.findOne({ code, isDeleted: false }).lean<EmployeeDoc>().exec();
  }

  /**
   * Whom a code TYPED by a person may mean: on the sign-in page and at «تفعيل الحساب», which must
   * read it alike, or a spelling that activates an account could not sign in to it.
   *
   * Whoever holds it as it was typed, letter case aside. Else whoever holds the code it is a
   * spelling of (`typedEmployeeCode`). One person as a rule; several when only the number was typed
   * and an old record kept it, and the caller settles which.
   */
  async findByTypedCodeSystem(typed: string): Promise<EmployeeDoc[]> {
    const text = typed.trim();
    // No code holds one, and a pattern cannot be sent with one.
    if (text === '' || /\p{Cc}/u.test(text)) return [];
    const { code, number } = typedEmployeeCode(text);
    const meant = code === undefined ? `\\d{3}${number}` : escapeRegExp(code);
    const named = await this.model
      .find({
        code: new RegExp(`^(?:${escapeRegExp(text)}|${meant})$`, 'i'),
        isDeleted: false,
      })
      .limit(20)
      .lean<EmployeeDoc[]>()
      .exec();
    const asTyped = named.filter((one) => one.code.toLowerCase() === text.toLowerCase());
    return asTyped.length > 0 ? asTyped : named;
  }

  /**
   * Several people by CODE, ANY state — soft-deleted rows included — projected to identity facts.
   *
   * Asked by IT › Fingerprint machines, whose leavers check reads a machine's own list of person
   * ids and has to say who each one is. Soft-deleted rows are deliberately in: the question is
   * «whose finger is this?», and a record HR removed is still the answer to it. Leaving them out
   * would turn those people into «unknown», which is the one group the check never acts on — so a
   * leaver would quietly become invisible instead of removable.
   *
   * Projected, because the caller wants a few facts about up to a few thousand ids and none of the
   * history: the whole document for each would be megabytes of `statusHistory` nobody reads.
   */
  async findByCodesAnyStateSystem(codes: readonly string[]): Promise<EmployeeDoc[]> {
    const distinct = [...new Set(codes)].filter((code) => code !== '');
    if (distinct.length === 0) return [];
    return this.model
      .find({ code: { $in: distinct } })
      .select(
        'code status branchId exit personal.fullNameAr personal.fullNameEn personal.nationalId',
      )
      .lean<EmployeeDoc[]>()
      .exec();
  }

  /**
   * The same projected facts, by ID — for an enrolment, which names an employee by `_id` rather
   * than by code.
   *
   * IT EXISTS BECAUSE THE OBVIOUS READ WAS SILENTLY WRONG. The first build of the leavers check
   * reached for `findIdentityFactsByIdsSystem`, whose projection carries what an identity page
   * prints and NOT `status` or `exit` — so every person matched by a stored enrolment read back
   * with no status at all, was judged «still employed», and vanished from the list. Nothing threw;
   * the leavers simply were not there. It also carries a raw national ID, which a list of machine
   * people has no business decoding.
   *
   * And the job title's id (`employment.jobTitleId` alone), which status officers print beside an
   * officer's name.
   */
  async findFactsByIdsSystem(ids: readonly string[]): Promise<EmployeeDoc[]> {
    const valid = [...new Set(ids)].filter((id) => Types.ObjectId.isValid(id));
    if (valid.length === 0) return [];
    return this.model
      .find({ _id: { $in: valid.map((id) => new Types.ObjectId(id)) } })
      .select(
        'code status branchId exit employment.jobTitleId personal.fullNameAr personal.fullNameEn personal.nationalId',
      )
      .lean<EmployeeDoc[]>()
      .exec();
  }

  /**
   * Records that have NOT ended, by national id — «is this person employed somewhere else?».
   *
   * The rehire test behind the fingerprint leavers check: one person is one national id, and an
   * `exited` record whose owner also holds a live one belongs to somebody who walks in tomorrow,
   * usually on a new code. Employee 100313 was rehired at 13:07 on the day the owner reviewed his
   * list, and was on it; this is the read that takes him off.
   *
   * Soft-deleted rows are OUT, unlike `findByCodesAnyStateSystem` above, and the difference is the
   * question: that one asks who a finger belongs to, which a removed record still answers; this one
   * asks whether somebody comes to work, which a removed record does not.
   */
  async findLiveByNationalIdsSystem(nationalIds: readonly string[]): Promise<EmployeeDoc[]> {
    const distinct = [...new Set(nationalIds)].filter((id) => id !== '');
    if (distinct.length === 0) return [];
    return this.model
      .find({
        'personal.nationalId': { $in: distinct },
        status: { $in: [...EMPLOYED_STATUSES] },
        isDeleted: false,
      })
      .select('code status personal.nationalId')
      .lean<EmployeeDoc[]>()
      .exec();
  }

  /**
   * Every name on file, projected — for a caller that can only go on a NAME.
   *
   * `listAllForNameMatchSystem` answers the same question with whole documents, which is right for
   * a go-live step that runs once and wrong for a button somebody presses: the fingerprint leavers
   * check offers an employee as a LEAD on an unknown person typed at a terminal, and it needs four
   * fields per employee, not everybody's whole history.
   */
  async listNamesForMatchSystem(): Promise<EmployeeDoc[]> {
    return (
      this.model
        .find({ isDeleted: false })
        // `branchId` rides along for the licence import, which has two men of one name to tell apart
        // and the branch the sheet wrote beside them as the only thing that can do it.
        .select('code status branchId personal.fullNameAr personal.fullNameEn')
        .lean<EmployeeDoc[]>()
        .exec()
    );
  }

  /**
   * By code, INCLUDING soft-deleted rows — the question to ask before CREATING one.
   *
   * `ux_code` is deliberately not partial on `isDeleted`: the Employee Code is an identity nobody
   * may reuse, deleted or not. So a soft-deleted employee still holds its code, and
   * `findByCodeSystem` cannot see it. Anything that checks "is this code free?" with that method
   * and then inserts gets a clean answer followed by `E11000` on the index, with nothing in the
   * error to say which employee is in the way.
   */
  async findByCodeAnyState(code: string): Promise<EmployeeDoc | null> {
    return this.model.findOne({ code }).lean<EmployeeDoc>().exec();
  }

  /**
   * The code holding the highest NUMBER — what follows the 3-digit branch prefix — over every record
   * in any state (a deleted employee's code is still taken). «أخر كود موجود بأعتماد xxx0000».
   */
  async findHighestNumberedCode(): Promise<string | null> {
    const [row] = await this.model
      .aggregate<{ code: string }>([
        // An external person's code is a name even when it is all digits: it is not the last code issued.
        { $match: { code: { $regex: '^[0-9]{7,}$' }, origin: { $ne: 'external' } } },
        { $addFields: { _number: codeNumberExpression('code') } },
        { $match: { _number: { $ne: null } } },
        { $sort: { _number: -1, code: -1 } },
        { $limit: 1 },
        { $project: { _id: 0, code: 1 } },
      ])
      .exec();
    return row?.code ?? null;
  }

  /**
   * The code of the employee registered most recently — «آخر موظف». By when they were registered,
   * not by the number: a low code typed today is still the last one given. Any state, as above.
   */
  async findLastRegisteredCode(): Promise<string | null> {
    const row = await this.model
      .findOne({ code: { $regex: '^[0-9]{7,}$' }, origin: { $ne: 'external' } })
      .sort({ createdAt: -1, _id: -1 })
      .select('code')
      .lean<{ code: string }>()
      .exec();
    return row?.code ?? null;
  }

  /**
   * The code of the EXTERNAL person registered most recently — «عرفنى تحته كدا أخر كود كام للموظفين
   * الخارجيين دول».
   *
   * By when they were registered, not by the code's value, because an external code may carry
   * letters and there is no order to "highest" across `EX7` and `EX10`. The last one issued is the
   * question HR is actually asking: what did we give the person before this one.
   *
   * Any state, as `findHighestNumberedCode` is: a deleted external person's code is still spent.
   */
  async findLastExternalCode(): Promise<string | null> {
    const row = await this.model
      .findOne({ origin: 'external' })
      .sort({ createdAt: -1, _id: -1 })
      .select('code')
      .lean<{ code: string }>()
      .exec();
    return row?.code ?? null;
  }

  /**
   * A record in any state already holding employee NUMBER `number`, under any branch prefix —
   * «مينفعش أكتب نفس الكود حتى لو لفرع تاني». Matched on the number inside the code AND on the
   * permanent `employeeNumber`, since a code changed by hand no longer carries the number issued.
   *
   * An external person holds NO company number — «المفروض لا يحجز هذه الأكواد». Their code is a name,
   * not `<prefix><number>` (EXTERNAL_EMPLOYEE_CODE_PATTERN), so `EX-2900` holds no number 2900; and
   * their `employeeNumber` is their code, not one drawn from the counter. So they are left out here
   * altogether. Their exact code stays theirs (`ux_code`).
   */
  async findHoldingNumber(number: number): Promise<{ code: string } | null> {
    const [row] = await this.model
      .aggregate<{ code: string }>([
        { $match: { origin: { $ne: 'external' } } },
        {
          $addFields: {
            _codeNumber: codeNumberExpression('code'),
            _issuedNumber: {
              $convert: { input: '$employeeNumber', to: 'long', onError: null, onNull: null },
            },
          },
        },
        { $match: { $or: [{ _codeNumber: number }, { _issuedNumber: number }] } },
        { $limit: 1 },
        { $project: { _id: 0, code: 1 } },
      ])
      .exec();
    return row ?? null;
  }

  /**
   * Per job title, the department and section most of a branch's current staff with that title sit
   * in. Read from the employees themselves — job titles are one company-wide catalog and are linked
   * to no department — so it is a suggestion for a form, not a rule.
   */
  async jobTitlePlacements(
    branchId: string,
  ): Promise<
    { jobTitleId: unknown; departmentId: unknown; sectionId: unknown; employees: number }[]
  > {
    return this.model
      .aggregate<{
        jobTitleId: unknown;
        departmentId: unknown;
        sectionId: unknown;
        employees: number;
      }>([
        {
          $match: {
            isDeleted: false,
            status: { $in: [...EMPLOYED_STATUSES] },
            'employment.branchId': new Types.ObjectId(branchId),
          },
        },
        {
          $group: {
            _id: {
              jobTitleId: '$employment.jobTitleId',
              departmentId: '$employment.departmentId',
              sectionId: '$employment.sectionId',
            },
            count: { $sum: 1 },
          },
        },
        // Largest placement first, so the first row per title below is its most common one.
        { $sort: { count: -1, '_id.departmentId': 1, '_id.sectionId': 1 } },
        {
          $group: {
            _id: '$_id.jobTitleId',
            departmentId: { $first: '$_id.departmentId' },
            sectionId: { $first: '$_id.sectionId' },
            employees: { $sum: '$count' },
          },
        },
        { $project: { _id: 0, jobTitleId: '$_id', departmentId: 1, sectionId: 1, employees: 1 } },
        { $sort: { employees: -1 } },
      ])
      .exec();
  }

  /**
   * Every branch, department, section and job title that employed people hold together, once each,
   * company-wide. Read off the same fields a status-officer group selects on (`members.ts`), so a
   * job offered for a branch is one the group can reach there.
   */
  async jobHoldings(): Promise<
    { branchId: unknown; departmentId: unknown; sectionId: unknown; jobTitleId: unknown }[]
  > {
    return this.model
      .aggregate<{
        branchId: unknown;
        departmentId: unknown;
        sectionId: unknown;
        jobTitleId: unknown;
      }>([
        {
          $match: {
            isDeleted: false,
            status: { $in: [...EMPLOYED_STATUSES] },
            'employment.jobTitleId': { $ne: null },
          },
        },
        {
          $group: {
            _id: {
              branchId: '$branchId',
              departmentId: '$departmentId',
              sectionId: '$sectionId',
              jobTitleId: '$employment.jobTitleId',
            },
          },
        },
        { $replaceRoot: { newRoot: '$_id' } },
      ])
      .exec();
  }

  /**
   * Employee by the PERMANENT Global Employee Number (attendance punch import): device exports
   * outlive transfers, and the displayed `code` changes its branch prefix on transfer while
   * `employeeNumber` never changes (ADR-017).
   */
  async findByEmployeeNumberSystem(employeeNumber: string): Promise<EmployeeDoc | null> {
    return this.model.findOne({ employeeNumber, isDeleted: false }).lean<EmployeeDoc>().exec();
  }

  /**
   * Ids of everyone the attendance engine may owe a day row. Everyone non-deleted, INCLUDING the
   * exited — an exit yesterday still leaves yesterday's day derivable — and the engine's own
   * employment-period check is what decides each date, so this list only bounds the sweep.
   */
  async listIdsForAttendance(): Promise<string[]> {
    const rows = await this.model.find({ isDeleted: false }).select({ _id: 1 }).lean().exec();
    return rows.map((r) => String(r._id));
  }

  /**
   * Ids of the employees of the given sections (any of them) — the daily sheet's section filter,
   * which takes several (day rows carry no section).
   */
  async listIdsBySectionSystem(sectionIds: readonly string[]): Promise<string[]> {
    const valid = sectionIds.filter((id) => Types.ObjectId.isValid(id));
    if (valid.length === 0) return [];
    const rows = await this.model
      .find({ sectionId: { $in: valid.map((id) => new Types.ObjectId(id)) }, isDeleted: false })
      .select({ _id: 1 })
      .lean()
      .exec();
    return rows.map((r) => String(r._id));
  }

  /**
   * The ids a search resolves to — the same match the employees list makes for `search` (code,
   * applicant code, normalised name), for a list whose rows hold no copy of anybody's name (D13's
   * registered phones). Unscoped: the caller narrows its OWN scoped read with these ids, so who it
   * may see is decided there. A blank term is no search, and matches nobody.
   */
  async idsMatchingSearchSystem(term: string): Promise<string[]> {
    if (term.trim() === '') return [];
    const rows = await this.model
      .find({ $and: [this.buildFilter({ search: term }), { isDeleted: false }] })
      .select({ _id: 1 })
      .lean()
      .exec();
    return rows.map((r) => String(r._id));
  }

  /** Batch fetch for display enrichment (AT-6 lists) — ids in, docs out, no scope (labels only). */
  /**
   * The same people as `findByIdsSystem`, carrying only what a directory entry is made of. A list
   * screen asks for a page of them at a time, and the active users page for everyone on the system
   * every 30 seconds: whole records — addresses, insurance, periods, history — would be megabytes
   * decoded to print a code and a name.
   */
  async findDirectoryByIdsSystem(ids: string[]): Promise<EmployeeDoc[]> {
    const valid = ids.filter((id) => Types.ObjectId.isValid(id));
    if (valid.length === 0) return [];
    return this.model
      .find({ _id: { $in: valid.map((id) => new Types.ObjectId(id)) } })
      .select(DIRECTORY_FIELDS)
      .lean<EmployeeDoc[]>()
      .exec();
  }

  /**
   * The same people as `findDirectoryByIdsSystem`, carrying the identity facts instead — what a
   * police letter or an identity page prints (`DirectoryIdentityFacts`). Separate from the
   * directory read because the two answer different questions and only one of them carries a raw
   * national ID: a roster that never needs it should never decode it.
   */
  async findIdentityFactsByIdsSystem(ids: string[]): Promise<EmployeeDoc[]> {
    const valid = ids.filter((id) => Types.ObjectId.isValid(id));
    if (valid.length === 0) return [];
    return this.model
      .find({ _id: { $in: valid.map((id) => new Types.ObjectId(id)) } })
      .select(IDENTITY_FACT_FIELDS)
      .lean<EmployeeDoc[]>()
      .exec();
  }

  /**
   * The same people as `findByIdsSystem`, carrying only `fields`: by default the two a list row's
   * label prints (`LABEL_FIELDS`). Every HR list page asks for one batch of these, and whole
   * records would be decoded to print a code and a name.
   */
  async findLabelsByIdsSystem(
    ids: string[],
    fields: string = LABEL_FIELDS,
  ): Promise<EmployeeDoc[]> {
    const valid = ids.filter((id) => Types.ObjectId.isValid(id));
    if (valid.length === 0) return [];
    return this.model
      .find({ _id: { $in: valid.map((id) => new Types.ObjectId(id)) } })
      .select(fields)
      .lean<EmployeeDoc[]>()
      .exec();
  }

  async findByIdsSystem(ids: string[]): Promise<EmployeeDoc[]> {
    const valid = ids.filter((id) => Types.ObjectId.isValid(id));
    if (valid.length === 0) return [];
    return this.model
      .find({ _id: { $in: valid.map((id) => new Types.ObjectId(id)) } })
      .lean<EmployeeDoc[]>()
      .exec();
  }

  /**
   * EVERYBODY WITH A WEAPON LICENCE ON THEIR EMPLOYEE RECORD — the source side of the ADR-042
   * backfill, and that one caller's only read.
   *
   * It exists because the field is LEAVING this record (SEC-3 expand, SEC-3b migrate, SEC-3c
   * contract) and the one-off copy has to read it from here while it is still here. A projected
   * read, like the two above, so the migration does not decode the whole employee collection to
   * copy four values per holder.
   *
   * Exited employees INCLUDED: a licence somebody held is a fact the security register records,
   * and leaving the leavers behind would silently lose rows the old field still carries. Whether a
   * NEW licence may be filed for a leaver is a different question, and the service answers it (no).
   */
  async findWeaponLicenceHoldersSystem(): Promise<EmployeeDoc[]> {
    return this.model
      .find({ isDeleted: false, 'officer.weaponLicense': { $ne: null } })
      .select('code branchId status officer.weaponLicense')
      .sort({ code: 1 })
      .lean<EmployeeDoc[]>()
      .exec();
  }

  /**
   * Which of these people have LEFT (P-HR-SEP F1) — the subset, as a set of ids.
   *
   * IT ASKS WHO HAS EXITED, NOT WHO IS STILL EMPLOYED, and the direction is the whole guard.
   *
   * The caller is a sweep deciding whom NOT to act on, so the two phrasings fail in opposite
   * directions. «Who is employed» would treat an id this read cannot resolve — a deleted record,
   * a contract pointing at nobody, a page of results that came back short — as somebody to skip,
   * and a reminder system that goes quiet on a data fault is one nobody discovers is broken.
   * «Who has exited» treats the same hole as somebody to act on: the notice still goes out, and it
   * is a person's job to see that it names nobody.
   *
   * `System` like its neighbours: the caller is a scheduled task with no subject, and a sweep
   * narrowed by a scope nobody holds would act on part of the company at random.
   */
  async listExitedIdsSystem(ids: readonly string[]): Promise<Set<string>> {
    const valid = ids.filter((id) => Types.ObjectId.isValid(id));
    if (valid.length === 0) return new Set<string>();
    const rows = await this.model
      .find(
        { _id: { $in: valid.map((id) => new Types.ObjectId(id)) }, status: 'exited' },
        { _id: 1 },
      )
      .lean<{ _id: Types.ObjectId }[]>()
      .exec();
    return new Set(rows.map((row) => String(row._id)));
  }

  /**
   * Where the company's people hold their jobs, down to the section — the facts the org chart's
   * one-time fill places jobs by (P-ORG-3 §7). One row per distinct (department, section, job) among
   * employees who have not exited. `jobsByDepartmentSystem` below stays as it is: «مستندات الوظائف»
   * groups by department only, and a section in its key would split its lines.
   */
  async jobUnitsHeldSystem(): Promise<
    { branchId: string; departmentId: string; sectionId: string | null; jobTitleId: string }[]
  > {
    const rows = await this.model
      .aggregate<{
        _id: {
          branchId: Types.ObjectId;
          departmentId: Types.ObjectId | null;
          sectionId: Types.ObjectId | null;
          jobTitleId: Types.ObjectId | null;
        };
      }>([
        { $match: { isDeleted: false, status: { $ne: 'exited' } } },
        {
          $group: {
            _id: {
              // Where they work, as `currentOperatingBranch` reads it.
              branchId: { $ifNull: ['$operatingBranchId', '$branchId'] },
              departmentId: '$employment.departmentId',
              sectionId: '$employment.sectionId',
              jobTitleId: '$employment.jobTitleId',
            },
          },
        },
      ])
      .exec();
    return rows
      .filter((row) => row._id.departmentId != null && row._id.jobTitleId != null)
      .map((row) => ({
        branchId: String(row._id.branchId),
        departmentId: String(row._id.departmentId),
        sectionId: row._id.sectionId == null ? null : String(row._id.sectionId),
        jobTitleId: String(row._id.jobTitleId),
      }));
  }

  /**
   * A28 — the jobs held in each department: one row per department and job among the employees who
   * have not exited, for «مستندات الوظائف», which shows every department with the jobs in it.
   * `System`: it names no person and no figure, and the popup is the whole company's.
   */
  async jobsByDepartmentSystem(): Promise<{ departmentId: string; jobTitleId: string }[]> {
    const rows = await this.model
      .aggregate<{
        _id: { departmentId: Types.ObjectId | null; jobTitleId: Types.ObjectId | null };
      }>([
        { $match: { isDeleted: false, status: { $ne: 'exited' } } },
        {
          $group: {
            _id: { departmentId: '$employment.departmentId', jobTitleId: '$employment.jobTitleId' },
          },
        },
      ])
      .exec();
    return rows
      .filter((row) => row._id.departmentId != null && row._id.jobTitleId != null)
      .map((row) => ({
        departmentId: String(row._id.departmentId),
        jobTitleId: String(row._id.jobTitleId),
      }));
  }

  /**
   * The employee a login belongs to (self-service own-resolution, leave design C1-R) — by
   * `ux_userId`, which the equality alone would not reach (`byLinkedUserId`).
   */
  async findByUserIdSystem(userId: string): Promise<EmployeeDoc | null> {
    if (!Types.ObjectId.isValid(userId)) return null;
    return this.model
      .findOne({ ...byLinkedUserId(new Types.ObjectId(userId)), isDeleted: false })
      .lean<EmployeeDoc>()
      .exec();
  }

  /**
   * Everyone non-deleted, INCLUDING the exited — the payroll batch's population (PY-7).
   *
   * Deliberately NOT `listEmployedSystem` below: that one means "employed right now", and someone
   * who left on the 10th still worked ten days of the month and is owed for them. Who actually
   * qualifies for a given period is decided by the caller from the employment spans, which is the
   * same reading the calculation clips by — so the batch and the arithmetic cannot disagree.
   */
  async listAllSystem(): Promise<EmployeeDoc[]> {
    return this.model.find({ isDeleted: false }).lean<EmployeeDoc[]>().exec();
  }

  /**
   * Every employee the CALLER may see — the scoped counterpart of `listAllSystem` (P-HR-15-A).
   *
   * The two differ on purpose. Issuing payslips is a system act: the batch must cover everyone
   * regardless of who pressed the button, so PY-7 uses the unscoped read. A reconciliation is a
   * READ, and a branch payroll reader reconciling a run must be counting their own branch —
   * otherwise the coverage number would be organization-wide while the money beside it was not,
   * and the report would state a discrepancy it invented.
   */
  async listAllInScope(scope: ScopeSelector): Promise<EmployeeDoc[]> {
    return this.model.find(this.baseFilter(scope)).lean<EmployeeDoc[]>().exec();
  }

  /**
   * The employees an ANNOUNCEMENT's audience selects — criteria narrowed by the sender's own scope.
   *
   * `baseFilter(scope, criteria)` is the whole security of the feature and the reason this lives
   * here rather than in the announcements service: it ANDs the caller's scope with the criteria,
   * so a branch-scoped HR manager who names three branches still reaches only their own. Resolving
   * an audience anywhere else would mean re-deriving that intersection, and an intersection
   * re-derived is an intersection that can be written as a union by mistake — which for a
   * company-wide message is the difference between one branch and everybody.
   *
   * Deliberately unpaginated: an audience is counted and sent in one pass, and the alternative is
   * a filter whose second page has changed under it mid-send.
   */
  async listForAudience(
    criteria: QueryFilter<EmployeeDoc>,
    scope: ScopeSelector,
    limit?: number,
  ): Promise<EmployeeDoc[]> {
    const query = this.model.find(this.baseFilter(scope, criteria)).sort({ code: 1 });
    if (limit !== undefined) query.limit(limit);
    return query.lean<EmployeeDoc[]>().exec();
  }

  /** How many employees an audience query selects, without reading them. */
  async countForAudience(
    criteria: QueryFilter<EmployeeDoc>,
    scope: ScopeSelector,
  ): Promise<number> {
    return this.model.countDocuments(this.baseFilter(scope, criteria)).exec();
  }

  /**
   * The distinct values a free-text personal field actually holds, within the caller's scope.
   *
   * The audience builder offers these rather than a list this codebase invents: `religion` and
   * `nationality` are typed onto employee files by whoever registers them, so the only honest set
   * of choices is the set that exists. A hardcoded list would silently fail to match "مسيحي" the
   * day somebody wrote "مسيحى".
   */
  async distinctPersonal(
    field: 'religion' | 'nationality',
    scope: ScopeSelector,
  ): Promise<string[]> {
    const values = await this.model
      .distinct(
        `personal.${field}`,
        this.baseFilter(scope, { status: { $in: [...EMPLOYED_STATUSES] } }),
      )
      .exec();
    return (values as unknown[])
      .filter((value): value is string => typeof value === 'string' && value.trim() !== '')
      .sort((a, b) => a.localeCompare(b, 'ar'));
  }

  /** Every employed employee (probation/active/onLeave/suspended) — leave grants iterate this. */
  async listEmployedSystem(): Promise<EmployeeDoc[]> {
    return this.model
      .find({ status: { $in: [...EMPLOYED_STATUSES] }, isDeleted: false })
      .lean<EmployeeDoc[]>()
      .exec();
  }

  /**
   * Everyone EMPLOYED in these departments — the platform directory's by-department seam.
   *
   * `System` like its neighbours: the caller is another module reading through the seam, not a
   * user browsing HR, so the data scope of whoever happens to be logged in must not narrow it.
   * An Operations planner in Giza still needs the whole crew of the department they plan.
   */
  /**
   * Everyone EMPLOYED holding one of these job titles — "who sits in these seats".
   *
   * The sibling of `listByDepartmentsSystem`, along the other axis. Fleet's drivers registry is
   * built from it: a driver is whoever holds a seat the company marked as requiring a driving
   * test, so the roster follows the org chart instead of a list Fleet would have to maintain.
   *
   * `System` for the same reason its neighbour gives: the caller is another feature reading
   * through a seam, not a person browsing HR.
   *
   * Only what a directory entry is made of (`DIRECTORY_FIELDS`): the one reader is the directory
   * seam, which maps each row through `toDirectoryEmployee`. Fleet asks this for every driver twice
   * per fleet dashboard refresh (the roster board and the drivers registry) — whole records,
   * insurance, periods and history included, were decoded to keep the few fields an entry carries.
   */
  async listByJobTitlesSystem(jobTitleIds: readonly string[]): Promise<EmployeeDoc[]> {
    if (jobTitleIds.length === 0) return [];
    return this.model
      .find({
        'employment.jobTitleId': { $in: jobTitleIds.map((id) => new Types.ObjectId(id)) },
        status: { $in: [...EMPLOYED_STATUSES] },
        isDeleted: false,
      })
      .select(DIRECTORY_FIELDS)
      .lean<EmployeeDoc[]>()
      .exec();
  }

  /**
   * Everyone holding one of these job titles, EMPLOYED OR NOT — the same seats with the people
   * who have left them. For a caller recording history against a person who may have since exited
   * (Fleet's violations). Soft-deleted rows are not included. Directory fields only, as above.
   */
  async listByJobTitlesAnyStatusSystem(jobTitleIds: readonly string[]): Promise<EmployeeDoc[]> {
    if (jobTitleIds.length === 0) return [];
    return this.model
      .find({
        'employment.jobTitleId': { $in: jobTitleIds.map((id) => new Types.ObjectId(id)) },
        isDeleted: false,
      })
      .select(DIRECTORY_FIELDS)
      .lean<EmployeeDoc[]>()
      .exec();
  }

  /**
   * EVERYONE on file, any status, for a caller that has to match by NAME.
   *
   * The directory's by-names lookup folds Arabic in memory (`employee-name-match.ts`), because
   * the rule — spaces dropped, a prefix admitted — is not one expression the database can index.
   * So the whole file is read once and matched once; it is a few hundred rows and the caller is a
   * go-live step that runs once per database, not a screen somebody pages.
   *
   * Exited employees INCLUDED, unlike every other `System` list here: a reading taken last year
   * by a driver who has since left is still that driver's reading. Soft-deleted rows are not.
   */
  async listAllForNameMatchSystem(): Promise<EmployeeDoc[]> {
    return this.model.find({ isDeleted: false }).lean<EmployeeDoc[]>().exec();
  }

  async listByDepartmentsSystem(departmentIds: readonly string[]): Promise<EmployeeDoc[]> {
    if (departmentIds.length === 0) return [];
    return this.model
      .find({
        departmentId: { $in: departmentIds.map((id) => new Types.ObjectId(id)) },
        status: { $in: [...EMPLOYED_STATUSES] },
        isDeleted: false,
      })
      .lean<EmployeeDoc[]>()
      .exec();
  }

  /**
   * Everyone EMPLOYED at this placement — the two lists ANDed, either one omitted meaning «any».
   *
   * `System` like its neighbours, and for the reason the one above states: the caller is another
   * feature reading through a seam, not a person browsing HR. A performance cycle's scope is a
   * STATEMENT of who the round covers (P-HR-PRF D3), so narrowing it by whoever happened to press
   * «open» would produce a round that claims to cover the company and holds only one branch —
   * a discrepancy nothing downstream could see, because the missing rows look exactly like people
   * who were never in scope.
   *
   * Both lists empty is «everybody employed», which is the caller stating it and never a filter
   * that lost its last criterion: `PerformanceCycleScopeSchema` refuses an empty filter, so the
   * only way to reach here with neither is the explicit `everyone` branch of its union.
   *
   * `fields` narrows what is read, for a caller that only names people.
   */
  async listEmployedByPlacementSystem(
    branchIds: readonly string[],
    departmentIds: readonly string[],
    fields?: string,
  ): Promise<EmployeeDoc[]> {
    const filter: QueryFilter<EmployeeDoc> = {
      status: { $in: [...EMPLOYED_STATUSES] },
      isDeleted: false,
    };
    if (branchIds.length > 0) {
      filter.branchId = { $in: branchIds.map((id) => new Types.ObjectId(id)) };
    }
    if (departmentIds.length > 0) {
      filter.departmentId = { $in: departmentIds.map((id) => new Types.ObjectId(id)) };
    }
    const found = this.model.find(filter).sort({ code: 1 });
    if (fields !== undefined) void found.select(fields);
    return found.lean<EmployeeDoc[]>().exec();
  }

  /** Employees whose probation deadline falls inside the window (the reminder task). */
  async findProbationEndingSystem(from: Date, to: Date): Promise<EmployeeDoc[]> {
    return this.model
      .find({
        status: 'probation',
        isDeleted: false,
        'probation.failed': false,
        'probation.confirmedAt': null,
        $or: [
          { 'probation.extendedTo': { $gte: from, $lte: to } },
          { 'probation.extendedTo': null, 'probation.endDate': { $gte: from, $lte: to } },
        ],
      })
      .exec();
  }

  private buildFilter(f: EmployeeListFilter): QueryFilter<EmployeeDoc> {
    const clauses: QueryFilter<EmployeeDoc>[] = [];
    if (f.ids !== undefined) {
      // An invalid id narrows to nothing rather than throwing: this is a filter, and a caller
      // passing rubbish must get an empty answer, never somebody else's.
      const valid = f.ids.filter((id) => Types.ObjectId.isValid(id));
      clauses.push({ _id: { $in: valid.map((id) => new Types.ObjectId(id)) } });
    }
    if (f.status !== undefined && f.status.length > 0)
      clauses.push({ status: { $in: [...f.status] } } as QueryFilter<EmployeeDoc>);
    if (f.employed !== undefined)
      clauses.push(f.employed ? { status: { $in: [...EMPLOYED_STATUSES] } } : { status: 'exited' });
    if (f.origin !== undefined && f.origin.length > 0)
      clauses.push({ origin: { $in: [...f.origin] } } as QueryFilter<EmployeeDoc>);
    if (f.applicantId !== undefined)
      clauses.push({ applicantId: new Types.ObjectId(f.applicantId) });
    if (f.jobOfferId !== undefined) clauses.push({ jobOfferId: new Types.ObjectId(f.jobOfferId) });
    if (f.branchId !== undefined)
      clauses.push({ branchId: { $in: f.branchId.map((id) => new Types.ObjectId(id)) } });
    if (f.operatingBranchId !== undefined)
      clauses.push({
        operatingBranchId: { $in: f.operatingBranchId.map((id) => new Types.ObjectId(id)) },
      });
    if (f.departmentId !== undefined)
      clauses.push({ departmentId: { $in: f.departmentId.map((id) => new Types.ObjectId(id)) } });
    if (f.sectionId !== undefined)
      clauses.push({ sectionId: { $in: f.sectionId.map((id) => new Types.ObjectId(id)) } });
    if (f.jobTitleId !== undefined)
      clauses.push({
        'employment.jobTitleId': { $in: f.jobTitleId.map((id) => new Types.ObjectId(id)) },
      });
    if (f.educationLevel !== undefined && f.educationLevel.length > 0)
      clauses.push({ 'personal.education.level': { $in: [...f.educationLevel] } });
    if (f.militaryStatus !== undefined && f.militaryStatus.length > 0)
      clauses.push({ 'personal.military.status': { $in: [...f.militaryStatus] } });
    // `hiredAt` is NOT reliably midnight: a hire recorded without an explicit day is stamped with
    // the moment it was recorded. So the inclusive end is the START OF THE NEXT DAY, `$lt` — an
    // `$lte` on the day itself would drop everybody hired after midnight on the last day of the
    // range, which is the one row the reader is most likely to go looking for. An empty string is
    // a box nobody filled in, not a day, so it narrows nothing.
    const hiredFrom = f.hiredFrom === undefined || f.hiredFrom === '' ? null : f.hiredFrom;
    const hiredTo = f.hiredTo === undefined || f.hiredTo === '' ? null : f.hiredTo;
    if (hiredFrom !== null || hiredTo !== null)
      clauses.push({
        hiredAt: {
          ...(hiredFrom === null ? {} : { $gte: ymdToUtcDate(hiredFrom) }),
          ...(hiredTo === null ? {} : { $lt: ymdToUtcDate(addDaysYmd(hiredTo, 1)) }),
        },
      });
    if (f.managed !== undefined) clauses.push(f.managed);
    if (f.login !== undefined) clauses.push(f.login);
    if (f.employmentType !== undefined)
      clauses.push({ 'employment.employmentType': f.employmentType } as QueryFilter<EmployeeDoc>);
    if (f.governorate !== undefined && f.governorate.trim() !== '') {
      const re = new RegExp(escapeRegExp(f.governorate.trim()), 'i');
      // Mirrors how the address is READ — `officialAddress ?? currentAddress` — rather than
      // matching either one. Matching either would return a person whose displayed governorate
      // is not the one that was asked for, which is a filter that looks broken to the user.
      // `field: null` in Mongo also matches an ABSENT field, so a row stored before the address
      // existed falls to the current-address branch instead of vanishing from both.
      clauses.push({
        $or: [
          { 'personal.officialAddress.governorate': re },
          {
            $and: [
              { 'personal.officialAddress': null },
              { 'personal.currentAddress.governorate': re },
            ],
          },
        ],
      } as QueryFilter<EmployeeDoc>);
    }
    if (f.address !== undefined && f.address.trim() !== '') {
      const re = new RegExp(escapeRegExp(f.address.trim()), 'i');
      // Same "match what is READ" rule as `governorate` directly above — official address when
      // there is one, current otherwise — and over BOTH parts the screens print together, because
      // somebody typing «المعادي» is reading one address, not two fields.
      const anyPart = (prefix: string): QueryFilter<EmployeeDoc> => ({
        $or: [{ [`${prefix}.line1`]: re }, { [`${prefix}.city`]: re }],
      });
      clauses.push({
        $or: [
          anyPart('personal.officialAddress'),
          {
            $and: [{ 'personal.officialAddress': null }, anyPart('personal.currentAddress')],
          },
        ],
      } as QueryFilter<EmployeeDoc>);
    }
    // The ID card states asked about, ORed. A card counts once HR confirms it was received —
    // printing alone never does (see `employee-id-card.ts`). Never received is the counter absent as
    // well as zero. Waiting for its handover is split by whose turn it is: HR's (print the receipt)
    // or the employee's (sign it and take the card).
    if (f.idCard !== undefined && f.idCard.length > 0) {
      const states: Record<
        NonNullable<EmployeeListFilter['idCard']>[number],
        QueryFilter<EmployeeDoc>
      > = {
        received: { 'idCard.receivedCount': { $gte: 1 } },
        never: { 'idCard.receivedCount': { $not: { $gte: 1 } } },
        awaiting: {
          'idCard.awaitingHandover': true,
          'idCard.receiptPrintedAt': { $exists: false },
        },
        receipt: { 'idCard.awaitingHandover': true, 'idCard.receiptPrintedAt': { $exists: true } },
      };
      const asked = [...new Set(f.idCard)].map((state) => states[state]);
      clauses.push(asked.length === 1 ? (asked[0] as QueryFilter<EmployeeDoc>) : { $or: asked });
    }
    if (f.attention !== undefined && f.attention.states.length > 0)
      clauses.push(attentionClauses(f.attention.states, f.attention.today));
    clauses.push(...movementClauses(f));
    if (f.phone !== undefined && f.phone.trim() !== '') {
      // The PRIMARY number only — the one every screen displays. Including the secondary would
      // match rows whose shown phone does not contain the search term.
      clauses.push({
        'personal.contact.primaryPhone': new RegExp(escapeRegExp(f.phone.trim()), 'i'),
      } as QueryFilter<EmployeeDoc>);
    }
    if (f.search !== undefined && f.search.trim() !== '') {
      const term = f.search.trim();
      const re = new RegExp(escapeRegExp(term), 'i');
      const nameRe = new RegExp(escapeRegExp(normalizeArabic(term)), 'i');
      clauses.push({
        $or: [{ code: re }, { applicantCode: re }, { 'personal.searchName': nameRe }],
      } as QueryFilter<EmployeeDoc>);
    }
    if (clauses.length === 0) return {};
    if (clauses.length === 1) return clauses[0] as QueryFilter<EmployeeDoc>;
    return { $and: clauses } as QueryFilter<EmployeeDoc>;
  }

  /**
   * Each word typed is any part of the code or of the name, in any order: «2815», «٢٨١٥», or a first
   * and a family name without the one between them.
   */
  private everyWordOf(search: string): QueryFilter<EmployeeDoc>[] {
    return westernDigits(normalizeArabic(search))
      .split(' ')
      .filter((word) => word !== '')
      .map((word) => this.buildFilter({ search: word }));
  }

  /**
   * EVERY employee a filter and a scope reach, UNPAGED — the daily sheet's register.
   *
   * WHY IT EXISTS, and it is a bug fix rather than a convenience. The sheet called `listEmployees`
   * with `pageSize: SHEET_CAP` to mean "all of them", and `BaseRepository.list` clamps pageSize to
   * `MAX_PAGE_SIZE`, which is 100. So the sheet resolved the first HUNDRED employees by code, on
   * every date, and every count beneath it counted those hundred: a company of 1,755 read «100»
   * and the thirty-nine people who had actually scanned were whichever four of them happened to
   * sort into the first page. Silently — a clamp is not an error.
   *
   * The sheet cannot page before resolving, either, and that is not a shortcut: the display status
   * is worked out from the clock and the calendar rather than read off a row, so "how many are
   * absent" and "show me the absences" cannot be database questions. They can only be read off the
   * whole resolved day. Paging first would give a card saying «3 غائب» that meant «3 on this page».
   *
   * `cap` is a guard against a filter nobody meant — every branch at once — not an expected limit,
   * and it is applied as a `limit` so an enormous company degrades by truncating rather than by
   * exhausting memory. The caller passes the sheet's own cap so the two cannot drift. The database
   * is asked for no order (below), so a read that reached the cap would keep an ARBITRARY set of
   * people, not the first ones by code, and the sheet and its summary could even keep different
   * ones. At the cap the sheet is wrong whichever rows go; the cap (`SHEET_CAP`, 10,000) sits far
   * above any real company (about 1,755 employed) so that it is never reached.
   *
   * IN CODE ORDER, PUT IN ORDER HERE RATHER THAN BY THE DATABASE, and with no collation. Code order
   * compares numbers as numbers (`9910099` before `9910100`), which a plain `find` gets only from
   * the `en`/`numericOrdering` collation — and an index serves a string bound or a string sort only
   * under its own, simple, collation. So the database read every non-deleted employee in reach,
   * the exited included, and sorted them in memory, twice a sheet and once per date of the CSV
   * (Atlas Performance Advisor, 2026-12-14). `sort({ code: 1 })` without the collation is no
   * better: the planner answers it from `ux_code` and reads the whole registry. Unordered,
   * `ix_list_status_hired` (all branches), `ix_branchId_status` (a branch) or
   * `ix_sectionId_status` (a section) read the employed and nobody else
   * (tests/integration/hr-advisor-indexes.spec.ts). The rows then go into the same order in
   * memory, by the same ICU rule (`numericCodeOrder`). The screen and the CSV re-sort the resolved
   * day anyway (`sortSheetRows`), but the arrival chart's roster (`rosterOf`) gives a tie to the
   * roster it meets first, and that stays the lowest code's. Two codes the rule calls equal — it
   * ignores leading zeros, so `0990001` and `990001` tie — fall back to plain text order.
   */
  async listAllForSheet(
    filter: EmployeeListFilter,
    cap: number,
    scope?: ScopeSelector,
  ): Promise<EmployeeDoc[]> {
    const { search, ...rest } = filter;
    const clauses: QueryFilter<EmployeeDoc>[] = [
      this.buildFilter(rest),
      ...this.everyWordOf(search ?? ''),
      { isDeleted: false },
      // The one authority for the hierarchy — the same filter every paged read is scoped by.
      this.scopeFilter(scope),
    ];
    // No `.sort()` and no `.collation()` — see above.
    const employees = await this.model
      .find({ $and: clauses })
      .limit(cap)
      .lean<EmployeeDoc[]>()
      .exec();
    return employees.sort(
      (a, b) =>
        numericCodeOrder.compare(a.code, b.code) ||
        (a.code < b.code ? -1 : a.code > b.code ? 1 : 0),
    );
  }

  /**
   * The platform directory's register (`searchDirectoryEmployees`): HR's own match — the same
   * `search` over code, applicant code and normalised name that HR's list uses — one page at a
   * time, in the caller's scope when one is handed over and unscoped when the caller has already
   * bounded who it is asking about. `anyOfScopes` finds a person ANY of several selectors reaches:
   * each is this repository's own scope filter, and the filters are OR-ed — an exact union, which
   * no single selector can say (an `own` grant beside a branch grant, two grants over different
   * branches). One that narrows nothing (organization) narrows nothing; an empty list is nobody.
   */
  async searchDirectory(params: {
    search?: string | undefined;
    status: 'employed' | 'exited' | 'all';
    /** Narrower still: only these statuses, inside the query, so a page is never cut short. */
    statuses?: readonly EmployeeStatus[] | undefined;
    departmentIds?: readonly string[] | undefined;
    branchId?: string | undefined;
    branchIds?: readonly string[] | undefined;
    jobTitleIds?: readonly string[] | undefined;
    educationLevels?: readonly string[] | undefined;
    militaryStatuses?: readonly string[] | undefined;
    hiredFrom?: string | undefined;
    hiredTo?: string | undefined;
    employeeIds?: readonly string[] | undefined;
    sortBy?: 'name' | 'code' | undefined;
    sortDir?: 'asc' | 'desc' | undefined;
    scope?: ScopeSelector | undefined;
    anyOfScopes?: readonly ScopeSelector[] | undefined;
    page: number;
    pageSize: number;
  }): Promise<Paginated<EmployeeDoc>> {
    const matched = this.buildFilter({
      search: params.search,
      ...(params.status === 'all' ? {} : { employed: params.status === 'employed' }),
      ...(params.statuses === undefined ? {} : { status: params.statuses }),
      departmentId: params.departmentIds,
      // The single branch and the list are both applied: a caller that sends one branch and a
      // register that sends several are asking different questions, and neither widens the other.
      branchId:
        params.branchId === undefined
          ? params.branchIds
          : [params.branchId, ...(params.branchIds ?? [])],
      jobTitleId: params.jobTitleIds,
      educationLevel: params.educationLevels,
      militaryStatus: params.militaryStatuses,
      hiredFrom: params.hiredFrom,
      hiredTo: params.hiredTo,
    });
    const ids = params.employeeIds
      ?.filter((id) => Types.ObjectId.isValid(id))
      .map((id) => new Types.ObjectId(id));
    const sortField = params.sortBy === 'code' ? 'code' : 'personal.fullNameAr';
    const clauses: QueryFilter<EmployeeDoc>[] = [matched];
    if (ids !== undefined) clauses.push({ _id: { $in: ids } });
    if (params.anyOfScopes !== undefined) {
      const anyOf = this.anyOfScopesFilter(params.anyOfScopes);
      if (Object.keys(anyOf).length > 0) clauses.push(anyOf);
    }
    return this.list({
      filter: clauses.length === 1 ? matched : { $and: clauses },
      page: params.page,
      pageSize: params.pageSize,
      sortBy: sortField,
      sortDir: params.sortDir ?? 'asc',
      sortableFields: ['code', codeNumberKey('code'), 'personal.fullNameAr'],
      ...employeeCodeSort('code', sortField, params.sortDir ?? 'asc'),
      ...(params.scope === undefined ? {} : { scope: params.scope }),
    });
  }

  /**
   * Which placement and identity values the people in scope actually hold — a register's filter
   * options (SEC-1b).
   *
   * ONE `$facet` rather than five queries: it is one scan of the same matched set, and five
   * separate counts would be five chances for them to disagree about who is in view. Nulls are
   * dropped here rather than by the caller — «no qualification on file» is not a qualification to
   * offer as a filter, and an id that is null is nobody's branch.
   */
  async directoryFacets(scope?: ScopeSelector): Promise<{
    branchIds: string[];
    departmentIds: string[];
    jobTitleIds: string[];
    educationLevels: string[];
    militaryStatuses: string[];
  }> {
    const [row] = await this.model
      .aggregate<Record<string, { _id: unknown }[]>>([
        { $match: this.baseFilter(scope, {}) },
        {
          $facet: {
            branchIds: [{ $group: { _id: '$branchId' } }],
            departmentIds: [{ $group: { _id: '$departmentId' } }],
            jobTitleIds: [{ $group: { _id: '$employment.jobTitleId' } }],
            educationLevels: [{ $group: { _id: '$personal.education.level' } }],
            militaryStatuses: [{ $group: { _id: '$personal.military.status' } }],
          },
        },
      ])
      .exec();
    const values = (key: string): string[] =>
      (row?.[key] ?? [])
        .map((entry) => entry._id)
        .filter(
          (value): value is NonNullable<typeof value> => value !== null && value !== undefined,
        )
        .map((value) => String(value))
        .sort();
    return {
      branchIds: values('branchIds'),
      departmentIds: values('departmentIds'),
      jobTitleIds: values('jobTitleIds'),
      educationLevels: values('educationLevels'),
      militaryStatuses: values('militaryStatuses'),
    };
  }

  /** The OR of each selector's own scope filter — see `searchDirectory`. */
  private anyOfScopesFilter(selectors: readonly ScopeSelector[]): QueryFilter<EmployeeDoc> {
    if (selectors.length === 0) return { _id: { $in: [] } };
    const filters = selectors.map((selector) => this.scopeFilter(selector));
    if (filters.some((filter) => Object.keys(filter).length === 0)) return {};
    return filters.length === 1 ? (filters[0] as QueryFilter<EmployeeDoc>) : { $or: filters };
  }

  /** How many people the list would hold under this filter: its own clauses, so the two agree. */
  async countMatching(filter: EmployeeListFilter, scope?: ScopeSelector): Promise<number> {
    return this.count(this.buildFilter(filter), scope);
  }

  /** The same, split by where they are filed. */
  async countMatchingBy(
    field: 'branchId' | 'departmentId',
    filter: EmployeeListFilter,
    scope?: ScopeSelector,
  ): Promise<{ id: string | null; count: number }[]> {
    return this.countBy(field, this.buildFilter(filter), scope);
  }

  /** The ids of everybody the list would hold. */
  async idsMatching(filter: EmployeeListFilter, scope?: ScopeSelector): Promise<Types.ObjectId[]> {
    const rows = await this.model
      .find(this.baseFilter(scope, this.buildFilter(filter)))
      .select({ _id: 1 })
      .lean<{ _id: Types.ObjectId }[]>()
      .exec();
    return rows.map((row) => row._id);
  }

  /**
   * Who came and who went between two Cairo days, both included. PEOPLE, once in each line: two
   * leavings for one reason are one person who left for it, as the list shows them.
   */
  async movementCounts(
    filter: EmployeeListFilter,
    from: string,
    to: string,
    scope?: ScopeSelector,
  ): Promise<EmployeeMovementCounts> {
    const peopleBy = (value: unknown): PipelineStage[] => [
      { $group: { _id: { value, person: '$_id' } } },
      { $group: { _id: '$_id.value', people: { $sum: 1 } } },
      { $project: { _id: 0, id: '$_id', people: 1 } },
    ];
    const month = (field: string): Record<string, unknown> => ({
      $dateToString: { date: field, format: '%Y-%m' },
    });
    const periods = async <T>(
      asked: EmployeeMovementFilter,
      field: 'hiredAt' | 'exitedAt',
      lines: Record<string, PipelineStage[]>,
    ): Promise<T> => {
      const [row] = await this.model
        .aggregate<T>([
          { $match: this.baseFilter(scope, this.buildFilter({ ...filter, ...asked })) },
          { $project: { employmentPeriods: 1 } },
          { $unwind: '$employmentPeriods' },
          {
            $match: {
              [`employmentPeriods.${field}`]: {
                $gte: ymdToUtcDate(from),
                $lt: ymdToUtcDate(addDaysYmd(to, 1)),
              },
            },
          },
          { $facet: lines as Record<string, PipelineStage.FacetPipelineStage[]> },
        ])
        .exec();
      return row as T;
    };
    const [hired, left] = await Promise.all([
      periods<Pick<EmployeeMovementCounts, 'hiredByMonth'>>(
        { joinedFrom: from, joinedTo: to },
        'hiredAt',
        { hiredByMonth: peopleBy(month('$employmentPeriods.hiredAt')) },
      ),
      periods<Omit<EmployeeMovementCounts, 'hiredByMonth'>>(
        { leftFrom: from, leftTo: to },
        'exitedAt',
        {
          leftByMonth: peopleBy(month('$employmentPeriods.exitedAt')),
          leftByReason: peopleBy('$employmentPeriods.exitType'),
          leftByService: peopleBy(serviceBandOf('$employmentPeriods')),
        },
      ),
    ]);
    return { ...hired, ...left };
  }

  async listEmployees(params: {
    filter: EmployeeListFilter;
    page: number;
    pageSize: number;
    sortBy?: string | undefined;
    sortDir?: 'asc' | 'desc' | undefined;
    scope?: ScopeSelector | undefined;
  }): Promise<Paginated<EmployeeDoc>> {
    return this.list({
      filter: this.buildFilter(params.filter),
      page: params.page,
      pageSize: params.pageSize,
      sortBy: params.sortBy,
      sortDir: params.sortDir,
      // `idCard.receivedCount` — «الأكثر استلاماً للكارنيه».
      sortableFields: [
        'createdAt',
        'code',
        codeNumberKey('code'),
        'hiredAt',
        'idCard.receivedCount',
      ],
      ...employeeCodeSort('code', params.sortBy, params.sortDir ?? 'desc'),
      ...(params.scope === undefined ? {} : { scope: params.scope }),
    });
  }
}

export const employeeRepository = new EmployeeRepository();
