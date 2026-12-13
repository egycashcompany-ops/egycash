// Interview data access (Stage 3). Branch-scoped via `branchId` so the platform
// own/branch/organization machinery (ADR-004, ADR-015) applies uniformly.
import { Types, type QueryFilter } from 'mongoose';
import { type Paginated } from '@ecms/contracts';
import { BaseRepository } from '../../../../shared/base/base.repository';
import {
  assertNotSuperseded,
  assertNotWorkflowManaged,
  LIVE_ATTEMPT_ONLY,
} from '../workflow/workflow-guard';
import { type ScopeSelector } from '../../../../shared/types';
import { escapeRegExp } from '../../shared/arabic';
import { InterviewModel, type InterviewDoc } from './interview.model';

export interface InterviewListFilter {
  status?: readonly string[] | undefined;
  outcome?: readonly string[] | undefined;
  applicantId?: string | undefined;
  stageId?: readonly string[] | undefined;
  interviewerId?: string | undefined;
  branchId?: readonly string[] | undefined;
  scheduledFrom?: Date | undefined;
  scheduledTo?: Date | undefined;
  /** Free text over the denormalized applicant code and name — the queue's search box. */
  search?: string | undefined;
  /**
   * Include the retired attempts. Default FALSE everywhere: a superseded record is history, and a
   * queue, a stage page or a counter that counts one shows a decision the candidate has been sent
   * back from. Only the candidate's own history asks for them.
   */
  includeSuperseded?: boolean | undefined;
}

/** Interviews at a stage that are not cancelled — i.e. that "occupy" the round. */
const ACTIVE_STATUSES = ['scheduled', 'inProgress', 'completed'] as const;

class InterviewRepository extends BaseRepository<InterviewDoc> {
  constructor() {
    super(InterviewModel, {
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
    set: Parameters<BaseRepository<InterviewDoc>['updateById']>[1],
    meta: Parameters<BaseRepository<InterviewDoc>['updateById']>[2],
  ): Promise<InterviewDoc> {
    assertNotWorkflowManaged(set ?? {}, 'interview');
    return super.updateById(id, set, meta);
  }

  /**
   * I1 — a retired attempt is history, and history is not edited. The condition rides inside the
   * same atomic write as the change, so a return-to-stage landing mid-request cannot be overtaken
   * by a caller that read the record a moment earlier.
   */
  protected override writeConditions(): QueryFilter<InterviewDoc> {
    return LIVE_ATTEMPT_ONLY as QueryFilter<InterviewDoc>;
  }

  protected override assertWritable(current: InterviewDoc): void {
    assertNotSuperseded(current, 'interview');
  }

  /** A non-cancelled interview for this applicant at the given stage order, if any. */
  async findActiveAtStage(applicantId: string, stageOrder: number): Promise<InterviewDoc | null> {
    if (!Types.ObjectId.isValid(applicantId)) return null;
    return this.model
      .findOne({
        applicantId: new Types.ObjectId(applicantId),
        stageOrder,
        isDeleted: false,
        supersededAt: null,
        status: { $in: ACTIVE_STATUSES },
      })
      .lean<InterviewDoc>()
      .exec();
  }

  /** All of an applicant's interviews, oldest stage first (drives the Employee Timeline). */
  async findByApplicant(applicantId: string): Promise<InterviewDoc[]> {
    if (!Types.ObjectId.isValid(applicantId)) return [];
    return this.model
      .find({ applicantId: new Types.ObjectId(applicantId), isDeleted: false })
      .sort({ stageOrder: 1 })
      .lean<InterviewDoc[]>()
      .exec();
  }

  /** Whether the applicant has a passed interview at the given stage order. */
  async hasPassedStage(applicantId: string, stageOrder: number): Promise<boolean> {
    if (!Types.ObjectId.isValid(applicantId)) return false;
    const found = await this.model
      .exists({
        applicantId: new Types.ObjectId(applicantId),
        stageOrder,
        isDeleted: false,
        supersededAt: null,
        status: 'completed',
        outcome: 'passed',
      })
      .exec();
    return found !== null;
  }

  private buildFilter(f: InterviewListFilter): QueryFilter<InterviewDoc> {
    const clauses: QueryFilter<InterviewDoc>[] = [];
    if (f.includeSuperseded !== true) clauses.push({ supersededAt: null } as QueryFilter<InterviewDoc>);
    if (f.status !== undefined) {
      clauses.push({ status: { $in: f.status } } as QueryFilter<InterviewDoc>);
    }
    if (f.outcome !== undefined) {
      clauses.push({ outcome: { $in: f.outcome } } as QueryFilter<InterviewDoc>);
    }
    if (f.applicantId !== undefined) clauses.push({ applicantId: new Types.ObjectId(f.applicantId) });
    if (f.stageId !== undefined)
      clauses.push({ stageId: { $in: f.stageId.map((id) => new Types.ObjectId(id)) } });
    if (f.interviewerId !== undefined) {
      clauses.push({ 'panel.interviewerId': new Types.ObjectId(f.interviewerId) } as QueryFilter<InterviewDoc>);
    }
    if (f.branchId !== undefined)
      clauses.push({ branchId: { $in: f.branchId.map((id) => new Types.ObjectId(id)) } });
    if (f.search !== undefined && f.search.trim() !== '') {
      // Escaped, so a user typing `.` or `[` searches for that character instead of injecting a
      // pattern. Matches the shape the offers queue already uses (minus `code`, which a round
      // does not have — an interview is addressed by its candidate).
      const re = new RegExp(escapeRegExp(f.search.trim()), 'i');
      clauses.push({ $or: [{ applicantCode: re }, { applicantName: re }] } as QueryFilter<InterviewDoc>);
    }
    if (f.scheduledFrom !== undefined || f.scheduledTo !== undefined) {
      const range: Record<string, Date> = {};
      if (f.scheduledFrom !== undefined) range.$gte = f.scheduledFrom;
      if (f.scheduledTo !== undefined) range.$lte = f.scheduledTo;
      clauses.push({ scheduledAt: range } as QueryFilter<InterviewDoc>);
    }
    if (clauses.length === 0) return {};
    if (clauses.length === 1) return clauses[0] as QueryFilter<InterviewDoc>;
    return { $and: clauses } as QueryFilter<InterviewDoc>;
  }

  async listInterviews(params: {
    filter: InterviewListFilter;
    page: number;
    pageSize: number;
    sortBy?: string | undefined;
    sortDir?: 'asc' | 'desc' | undefined;
    scope?: ScopeSelector | undefined;
  }): Promise<Paginated<InterviewDoc>> {
    return this.list({
      filter: this.buildFilter(params.filter),
      page: params.page,
      pageSize: params.pageSize,
      sortBy: params.sortBy,
      sortDir: params.sortDir,
      sortableFields: ['scheduledAt', 'createdAt', 'stageOrder'],
      ...(params.scope === undefined ? {} : { scope: params.scope }),
    });
  }
}

export const interviewRepository = new InterviewRepository();
