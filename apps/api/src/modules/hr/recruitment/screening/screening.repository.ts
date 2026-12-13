// Screening data access (Sprint 4.2, Stage 2). Branch-scoped via `branchId` so the
// platform own/branch/organization machinery (ADR-004, ADR-015) applies uniformly.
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
import { ScreeningModel, type ScreeningDoc } from './screening.model';

export interface ScreeningListFilter {
  status?: readonly string[] | undefined;
  applicantId?: string | undefined;
  branchId?: readonly string[] | undefined;
  decidedFrom?: Date | undefined;
  decidedTo?: Date | undefined;
  createdFrom?: Date | undefined;
  createdTo?: Date | undefined;
  /**
   * Candidate-attribute narrowing, already resolved to ids by the service (I1/I3): the age and
   * education predicates live on the applicant, so they arrive here as the set they matched.
   * `undefined` = no such filter; an EMPTY array = the filter matched nobody, which must select
   * nothing rather than everything.
   */
  applicantIdIn?: Types.ObjectId[] | undefined;
  /** Free text over the denormalized applicant code and name. */
  search?: string | undefined;
  /**
   * Include the retired attempts. Default FALSE everywhere: a superseded record is history, and a
   * queue, a stage page or a counter that counts one shows a decision the candidate has been sent
   * back from. Only the candidate's own history asks for them.
   */
  includeSuperseded?: boolean | undefined;
}

class ScreeningRepository extends BaseRepository<ScreeningDoc> {
  constructor() {
    super(ScreeningModel, {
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
    set: Parameters<BaseRepository<ScreeningDoc>['updateById']>[1],
    meta: Parameters<BaseRepository<ScreeningDoc>['updateById']>[2],
  ): Promise<ScreeningDoc> {
    assertNotWorkflowManaged(set ?? {}, 'screening');
    return super.updateById(id, set, meta);
  }

  /**
   * I1 — a retired attempt is history, and history is not edited. The condition rides inside the
   * same atomic write as the change, so a return-to-stage landing mid-request cannot be overtaken
   * by a caller that read the record a moment earlier.
   */
  protected override writeConditions(): QueryFilter<ScreeningDoc> {
    return LIVE_ATTEMPT_ONLY as QueryFilter<ScreeningDoc>;
  }

  protected override assertWritable(current: ScreeningDoc): void {
    assertNotSuperseded(current, 'screening');
  }

  /** The live screening for an applicant, if any (one per applicant). */
  async findByApplicantId(applicantId: string): Promise<ScreeningDoc | null> {
    if (!Types.ObjectId.isValid(applicantId)) return null;
    // The LIVE screening is the highest non-superseded attempt — a return to this stage opens a
    // new one and every gate must read that, not the retired attempt behind it (I12).
    return this.model
      .findOne({ applicantId: new Types.ObjectId(applicantId), supersededAt: null, isDeleted: false })
      .sort({ attempt: -1 })
      .lean<ScreeningDoc>()
      .exec();
  }

  /** Accepted screenings (most-recently-decided first) — the interview-eligibility read model. */
  async listAccepted(
    limit: number,
    branchId: string | undefined,
    scope?: ScopeSelector,
  ): Promise<ScreeningDoc[]> {
    const extra: QueryFilter<ScreeningDoc> = { status: 'accepted', isDeleted: false };
    if (branchId !== undefined && Types.ObjectId.isValid(branchId)) {
      extra.branchId = new Types.ObjectId(branchId);
    }
    return this.model
      .find(this.baseFilter(scope, extra))
      .sort({ decidedAt: -1 })
      .limit(limit)
      .lean<ScreeningDoc[]>()
      .exec();
  }

  private buildFilter(f: ScreeningListFilter): QueryFilter<ScreeningDoc> {
    const clauses: QueryFilter<ScreeningDoc>[] = [];
    if (f.includeSuperseded !== true) clauses.push({ supersededAt: null } as QueryFilter<ScreeningDoc>);
    if (f.status !== undefined) {
      clauses.push({ status: { $in: f.status } } as QueryFilter<ScreeningDoc>);
    }
    if (f.applicantId !== undefined) clauses.push({ applicantId: new Types.ObjectId(f.applicantId) });
    if (f.applicantIdIn !== undefined) clauses.push({ applicantId: { $in: f.applicantIdIn } });
    if (f.branchId !== undefined)
      clauses.push({ branchId: { $in: f.branchId.map((id) => new Types.ObjectId(id)) } });
    if (f.search !== undefined && f.search.trim() !== '') {
      // Escaped, so a user typing `.` or `[` searches for that character rather than injecting a
      // pattern. Same shape as the other recruitment queues.
      const re = new RegExp(escapeRegExp(f.search.trim()), 'i');
      clauses.push({ $or: [{ applicantCode: re }, { applicantName: re }] } as QueryFilter<ScreeningDoc>);
    }
    if (f.decidedFrom !== undefined || f.decidedTo !== undefined) {
      const range: Record<string, Date> = {};
      if (f.decidedFrom !== undefined) range.$gte = f.decidedFrom;
      if (f.decidedTo !== undefined) range.$lte = f.decidedTo;
      clauses.push({ decidedAt: range } as QueryFilter<ScreeningDoc>);
    }
    if (f.createdFrom !== undefined || f.createdTo !== undefined) {
      const range: Record<string, Date> = {};
      if (f.createdFrom !== undefined) range.$gte = f.createdFrom;
      if (f.createdTo !== undefined) range.$lte = f.createdTo;
      clauses.push({ createdAt: range } as QueryFilter<ScreeningDoc>);
    }
    if (clauses.length === 0) return {};
    if (clauses.length === 1) return clauses[0] as QueryFilter<ScreeningDoc>;
    return { $and: clauses } as QueryFilter<ScreeningDoc>;
  }

  async listScreenings(params: {
    filter: ScreeningListFilter;
    page: number;
    pageSize: number;
    sortBy?: string | undefined;
    sortDir?: 'asc' | 'desc' | undefined;
    scope?: ScopeSelector | undefined;
  }): Promise<Paginated<ScreeningDoc>> {
    return this.list({
      filter: this.buildFilter(params.filter),
      page: params.page,
      pageSize: params.pageSize,
      sortBy: params.sortBy,
      sortDir: params.sortDir,
      sortableFields: ['createdAt', 'decidedAt', 'status'],
      ...(params.scope === undefined ? {} : { scope: params.scope }),
    });
  }
}

export const screeningRepository = new ScreeningRepository();
