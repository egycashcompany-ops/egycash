// Job Offer data access (Stage 4). Branch-scoped via `branchId` so the platform
// own/branch/organization machinery (ADR-004, ADR-015) applies uniformly.
import { Types, type QueryFilter } from 'mongoose';
import { type Paginated } from '@ecms/contracts';
import { BaseRepository, type SortDerivedField } from '../../../../shared/base/base.repository';
import {
  assertNotSuperseded,
  assertNotWorkflowManaged,
  LIVE_ATTEMPT_ONLY,
} from '../workflow/workflow-guard';
import { type ScopeSelector } from '../../../../shared/types';
import { JobOfferModel, type JobOfferDoc } from './job-offer.model';

export interface JobOfferListFilter {
  status?: readonly string[] | undefined;
  applicantId?: string | undefined;
  branchId?: readonly string[] | undefined;
  departmentId?: readonly string[] | undefined;
  jobTitleId?: readonly string[] | undefined;
  /** Only offers still under way: `waiting`, `draft` or `sent`. */
  active?: boolean | undefined;
  /**
   * A6/RW15 — whether the offer already produced an Employee. The Employees Ready queue asks for
   * `false`, which is exactly the predicate `countEmployeesReady` counts, so the page's totals
   * and the stage counter are one query shape and cannot drift.
   */
  hired?: boolean | undefined;
  search?: string | undefined;
  respondedFrom?: Date | undefined;
  respondedTo?: Date | undefined;
  /**
   * Include the retired attempts. Default FALSE everywhere: a superseded record is history, and a
   * queue, a stage page or a counter that counts one shows a decision the candidate has been sent
   * back from. Only the candidate's own history asks for them.
   */
  includeSuperseded?: boolean | undefined;
}

/**
 * «كود الموظف» on «جاهزون للتعيين»: the number kept for the candidate on «عقد جديد», which lives on
 * their papers' record and names the offer. Ordered by the NUMBER, not the branch's three digits, as
 * the registry orders codes (`employee-code-sort.ts`); whoever has none comes last either way.
 */
const EMPLOYEE_CODE_SORT: SortDerivedField = {
  key: 'employeeCode',
  from: 'hr_candidate_drafts',
  localField: '_id',
  foreignField: 'offerId',
  pick: 'employeeNumber',
  order: { $convert: { input: '$employeeCode', to: 'long', onError: null, onNull: null } },
};

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

class JobOfferRepository extends BaseRepository<JobOfferDoc> {
  constructor() {
    super(JobOfferModel, {
      branchField: 'branchId',
      departmentField: 'departmentId',
      softDelete: true,
      // A candidate from the public Apply page is filed in no branch until HR places them during
      // screening, and their whole pipeline inherits that — so the rows the stage owners must act
      // on are exactly the rows a branch filter would hide. See ApplicantRepository.
      includeUnplaced: true,
    });
  }

  /**
   * I13 — the workflow engine owns `status`, `attempt` and the supersede/placement markers.
   * A stage service updating its own domain data never touches them; attempting to does not
   * silently corrupt the pipeline, it throws.
   */
  override async updateById(
    id: string,
    set: Parameters<BaseRepository<JobOfferDoc>['updateById']>[1],
    meta: Parameters<BaseRepository<JobOfferDoc>['updateById']>[2],
  ): Promise<JobOfferDoc> {
    assertNotWorkflowManaged(set ?? {}, 'jobOffer');
    return super.updateById(id, set, meta);
  }

  /**
   * I1 — a retired attempt is history, and history is not edited. The condition rides inside the
   * same atomic write as the change, so a return-to-stage landing mid-request cannot be overtaken
   * by a caller that read the record a moment earlier.
   */
  protected override writeConditions(): QueryFilter<JobOfferDoc> {
    return LIVE_ATTEMPT_ONLY as QueryFilter<JobOfferDoc>;
  }

  protected override assertWritable(current: JobOfferDoc): void {
    assertNotSuperseded(current, 'jobOffer');
  }

  /** The applicant's current LIVE (waiting/draft/sent) offer, if any. */
  async findActiveByApplicantId(applicantId: string): Promise<JobOfferDoc | null> {
    if (!Types.ObjectId.isValid(applicantId)) return null;
    return this.model
      .findOne({
        applicantId: new Types.ObjectId(applicantId),
        status: { $in: ['waiting', 'draft', 'sent'] },
        supersededAt: null,
        isDeleted: false,
      })
      .lean<JobOfferDoc>()
      .exec();
  }

  /**
   * The attempt a NEW offer for this applicant takes (I12). Terminal offers keep
   * `supersededAt: null`, so a re-offer after a withdrawn/rejected/expired one must claim the
   * next attempt rather than collide with the live-record unique index.
   */
  async nextAttemptFor(applicantId: string): Promise<number> {
    if (!Types.ObjectId.isValid(applicantId)) return 1;
    const latest = await this.model
      .findOne({ applicantId: new Types.ObjectId(applicantId), isDeleted: false })
      .sort({ attempt: -1 })
      .select('attempt')
      .lean<{ attempt: number }>()
      .exec();
    return latest === null ? 1 : latest.attempt + 1;
  }

  /** Every offer an applicant has ever held, newest first (history, never filtered). */
  async findByApplicant(applicantId: string): Promise<JobOfferDoc[]> {
    if (!Types.ObjectId.isValid(applicantId)) return [];
    return this.model
      .find({ applicantId: new Types.ObjectId(applicantId), isDeleted: false })
      .sort({ createdAt: -1 })
      .lean<JobOfferDoc[]>()
      .exec();
  }

  /**
   * An offer somebody has ALREADY WRITTEN, or that the candidate has already accepted.
   *
   * Deliberately NOT `findActiveByApplicantId`: that one counts `waiting`, which is the queue row
   * this stage materializes when HR moves a candidate here (I11) — the row a first offer is
   * DRAFTED ON, not an offer. `create` draws the same line one file over (`existingActive.status
   * !== 'waiting'`); this is that line, asked as a question the queue can use.
   */
  async findWrittenByApplicantId(applicantId: string): Promise<JobOfferDoc | null> {
    if (!Types.ObjectId.isValid(applicantId)) return null;
    return this.model
      .findOne({
        applicantId: new Types.ObjectId(applicantId),
        status: { $in: ['draft', 'sent', 'accepted'] },
        supersededAt: null,
        isDeleted: false,
      })
      .lean<JobOfferDoc>()
      .exec();
  }

  /**
   * Everyone standing in the Job Offer stage with nothing drafted for them yet — one row per
   * applicant, oldest arrival first.
   *
   * This is the queue's OWN membership, and it asks the only question that decides it: is there a
   * live `waiting` row? Which stage the candidate came from is not part of the answer and must not
   * become part of it — screening, an interview, a return to an earlier stage and a straight move
   * all materialize the same row.
   */
  async applicantsWaitingForAnOffer(): Promise<{ applicantId: string; since: Date }[]> {
    const rows = await this.model
      .aggregate<{ _id: Types.ObjectId; since: Date }>([
        { $match: { status: 'waiting', supersededAt: null, isDeleted: false } },
        // One entry per applicant even if several live rows somehow exist: a candidate appears in
        // the queue once, however many records their history left behind.
        { $group: { _id: '$applicantId', since: { $min: '$createdAt' } } },
      ])
      .exec();
    return rows.map((row) => ({ applicantId: String(row._id), since: row.since }));
  }

  /**
   * Which of these applicants hold an accepted offer — the same gate as below, asked about a page
   * at once.
   *
   * One query against `ix_applicant_createdAt` rather than one per row. The caller is the folders
   * view, which must know for every folder on screen whether its applicant is about to be hired:
   * in the window between accepting an offer and the employee row existing, neither the applicant's
   * status nor an employee row says so, and that is exactly when the card is about to be copied.
   */
  async findApplicantIdsWithAcceptedOffer(applicantIds: readonly string[]): Promise<Set<string>> {
    const ids = applicantIds
      .filter((id) => Types.ObjectId.isValid(id))
      .map((id) => new Types.ObjectId(id));
    if (ids.length === 0) return new Set();
    const rows = await this.model
      .find({ applicantId: { $in: ids }, status: 'accepted', supersededAt: null, isDeleted: false })
      .select({ applicantId: 1 })
      .lean<{ applicantId: Types.ObjectId }[]>()
      .exec();
    return new Set(rows.map((row) => String(row.applicantId)));
  }

  /** The applicant's accepted offer, if any (the Employee-Creation gate for Stage 5). */
  /**
   * The jobs candidates ready to hire are taking, down to the section — for the org chart's one-time
   * fill (P-ORG-3 §7). Accepted, not hired, and NOT superseded (a re-offer replaces the old one); the
   * accepted terms first, else the offer's own. One row per distinct (department, section, job).
   */
  async jobUnitsAcceptedSystem(): Promise<
    { branchId: string; departmentId: string; sectionId: string | null; jobTitleId: string }[]
  > {
    const rows = await this.model
      .aggregate<{
        _id: { branchId: Types.ObjectId | null; departmentId: Types.ObjectId | null; sectionId: Types.ObjectId | null; jobTitleId: Types.ObjectId | null };
      }>([
        { $match: { isDeleted: false, status: 'accepted', hiredEmployeeId: null, supersededAt: null } },
        {
          $group: {
            _id: {
              branchId: { $ifNull: ['$acceptedSnapshot.terms.branchId', '$terms.branchId'] },
              departmentId: { $ifNull: ['$acceptedSnapshot.terms.departmentId', '$terms.departmentId'] },
              sectionId: { $ifNull: ['$acceptedSnapshot.terms.sectionId', '$terms.sectionId'] },
              jobTitleId: { $ifNull: ['$acceptedSnapshot.terms.jobTitleId', '$terms.jobTitleId'] },
            },
          },
        },
      ])
      .exec();
    return rows
      .filter((row) => row._id.branchId != null && row._id.departmentId != null && row._id.jobTitleId != null)
      .map((row) => ({
        branchId: String(row._id.branchId),
        departmentId: String(row._id.departmentId),
        sectionId: row._id.sectionId == null ? null : String(row._id.sectionId),
        jobTitleId: String(row._id.jobTitleId),
      }));
  }

  /**
   * A28 — the jobs the candidates ready to hire (accepted, not hired yet) are taking, by department:
   * one row per department and job, for «مستندات الوظائف».
   */
  async acceptedJobsByDepartment(): Promise<{ departmentId: string; jobTitleId: string }[]> {
    const rows = await this.model
      .aggregate<{ _id: { departmentId: Types.ObjectId | null; jobTitleId: Types.ObjectId | null } }>([
        { $match: { isDeleted: false, status: 'accepted', hiredEmployeeId: null } },
        // The terms accepted — what the hire copies — else the offer's own.
        {
          $group: {
            _id: {
              departmentId: { $ifNull: ['$acceptedSnapshot.terms.departmentId', '$terms.departmentId'] },
              jobTitleId: { $ifNull: ['$acceptedSnapshot.terms.jobTitleId', '$terms.jobTitleId'] },
            },
          },
        },
      ])
      .exec();
    return rows
      .filter((row) => row._id.departmentId != null && row._id.jobTitleId != null)
      .map((row) => ({ departmentId: String(row._id.departmentId), jobTitleId: String(row._id.jobTitleId) }));
  }

  async findAcceptedByApplicantId(applicantId: string): Promise<JobOfferDoc | null> {
    if (!Types.ObjectId.isValid(applicantId)) return null;
    return this.model
      .findOne({
        applicantId: new Types.ObjectId(applicantId),
        status: 'accepted',
        supersededAt: null,
        isDeleted: false,
      })
      .lean<JobOfferDoc>()
      .exec();
  }

  /** Sent offers whose validity has lapsed as of `asOf` — the automatic-expiration sweep. */
  async findOverdueSent(asOf: Date, limit = 500): Promise<JobOfferDoc[]> {
    return this.model
      .find({
        status: 'sent',
        isDeleted: false,
        supersededAt: null,
        'terms.validUntil': { $lte: asOf },
      })
      .limit(limit)
      .lean<JobOfferDoc[]>()
      .exec();
  }

  private buildFilter(f: JobOfferListFilter): QueryFilter<JobOfferDoc> {
    const clauses: QueryFilter<JobOfferDoc>[] = [];
    if (f.includeSuperseded !== true) clauses.push({ supersededAt: null } as QueryFilter<JobOfferDoc>);
    if (f.status !== undefined) {
      clauses.push({ status: { $in: f.status } } as QueryFilter<JobOfferDoc>);
    }
    if (f.active === true) clauses.push({ status: { $in: ['waiting', 'draft', 'sent'] } });
    if (f.applicantId !== undefined)
      clauses.push({ applicantId: new Types.ObjectId(f.applicantId) });
    // Where the offer is for: its terms once written; while `waiting` (no terms yet), the
    // candidate's placement — and, for branch and department, the axis mirrored from the applicant.
    const placed = (field: 'branchId' | 'departmentId' | 'jobTitleId', ids: readonly string[]) => {
      const oids = { $in: ids.map((id) => new Types.ObjectId(id)) };
      const unwritten: QueryFilter<JobOfferDoc>[] = [{ [`placementSnapshot.${field}`]: oids }];
      if (field !== 'jobTitleId') unwritten.push({ [field]: oids });
      return { $or: [{ [`terms.${field}`]: oids }, { terms: null, $or: unwritten }] } as QueryFilter<JobOfferDoc>;
    };
    if (f.branchId !== undefined) clauses.push(placed('branchId', f.branchId));
    if (f.departmentId !== undefined) clauses.push(placed('departmentId', f.departmentId));
    if (f.jobTitleId !== undefined) clauses.push(placed('jobTitleId', f.jobTitleId));
    if (f.hired !== undefined) {
      clauses.push(
        (f.hired
          ? { hiredEmployeeId: { $ne: null } }
          : { hiredEmployeeId: null }) as QueryFilter<JobOfferDoc>,
      );
    }
    if (f.search !== undefined && f.search.trim() !== '') {
      const re = new RegExp(escapeRegExp(f.search.trim()), 'i');
      clauses.push({
        $or: [{ code: re }, { applicantCode: re }, { applicantName: re }],
      } as QueryFilter<JobOfferDoc>);
    }
    if (f.respondedFrom !== undefined || f.respondedTo !== undefined) {
      const range: Record<string, Date> = {};
      if (f.respondedFrom !== undefined) range.$gte = f.respondedFrom;
      if (f.respondedTo !== undefined) range.$lte = f.respondedTo;
      clauses.push({ respondedAt: range } as QueryFilter<JobOfferDoc>);
    }
    if (clauses.length === 0) return {};
    if (clauses.length === 1) return clauses[0] as QueryFilter<JobOfferDoc>;
    return { $and: clauses } as QueryFilter<JobOfferDoc>;
  }

  async listOffers(params: {
    filter: JobOfferListFilter;
    page: number;
    pageSize: number;
    sortBy?: string | undefined;
    sortDir?: 'asc' | 'desc' | undefined;
    scope?: ScopeSelector | undefined;
  }): Promise<Paginated<JobOfferDoc>> {
    return this.list({
      filter: this.buildFilter(params.filter),
      page: params.page,
      pageSize: params.pageSize,
      sortBy: params.sortBy,
      sortDir: params.sortDir,
      sortableFields: ['createdAt', 'status', EMPLOYEE_CODE_SORT.key],
      sortDerived: [EMPLOYEE_CODE_SORT],
      ...(params.scope === undefined ? {} : { scope: params.scope }),
    });
  }
}

export const jobOfferRepository = new JobOfferRepository();
