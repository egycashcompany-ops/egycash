// Evaluation data access. Scoped by branch via the denormalized `branchId`, so the platform
// own→section→department→branch→organization machinery applies (ADR-004, ADR-015).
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
import { EvaluationModel, type EvaluationDoc } from './evaluation.model';

export interface EvaluationListFilter {
  applicantId?: string | undefined;
  phaseId?: string | undefined;
  /** Statuses asked about, ORed. */
  status?: readonly string[] | undefined;
  branchId?: readonly string[] | undefined;
  createdFrom?: Date | undefined;
  createdTo?: Date | undefined;
  /** Free text over the denormalized applicant code and name — the queue's search box. */
  search?: string | undefined;
  /**
   * Include the retired attempts. Default FALSE everywhere: a superseded record is history, and a
   * queue, a stage page or a counter that counts one shows a decision the candidate has been sent
   * back from. Only the candidate's own history asks for them.
   */
  includeSuperseded?: boolean | undefined;
}

class EvaluationRepository extends BaseRepository<EvaluationDoc> {
  constructor() {
    super(EvaluationModel, {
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
    set: Parameters<BaseRepository<EvaluationDoc>['updateById']>[1],
    meta: Parameters<BaseRepository<EvaluationDoc>['updateById']>[2],
  ): Promise<EvaluationDoc> {
    assertNotWorkflowManaged(set ?? {}, 'evaluation');
    return super.updateById(id, set, meta);
  }

  /**
   * I1 — a retired attempt is history, and history is not edited. The condition rides inside the
   * same atomic write as the change, so a return-to-stage landing mid-request cannot be overtaken
   * by a caller that read the record a moment earlier.
   */
  protected override writeConditions(): QueryFilter<EvaluationDoc> {
    return LIVE_ATTEMPT_ONLY as QueryFilter<EvaluationDoc>;
  }

  protected override assertWritable(current: EvaluationDoc): void {
    assertNotSuperseded(current, 'evaluation');
  }

  async findByApplicantAndPhase(applicantId: string, phaseId: string): Promise<EvaluationDoc | null> {
    if (!Types.ObjectId.isValid(applicantId) || !Types.ObjectId.isValid(phaseId)) return null;
    return this.model
      .findOne({
        applicantId: new Types.ObjectId(applicantId),
        phaseId: new Types.ObjectId(phaseId),
        supersededAt: null,
        isDeleted: false,
      })
      .sort({ attempt: -1 })
      .lean<EvaluationDoc>()
      .exec();
  }

  /** All of an applicant's evaluations, oldest phase first. */
  /**
   * Everybody with at least one approved check, and when their latest one landed.
   *
   * The starting set for the offers queue. It runs over the EVALUATIONS rather than the applicants
   * because the people who have passed something are a far smaller set than the people who have
   * applied, and they are the only ones who can possibly qualify — so the narrow collection does
   * the narrowing.
   *
   * Superseded attempts are excluded here for the same reason they are everywhere else: a retried
   * phase is history, never a gate input (RW13).
   */
  async applicantsWithApprovals(): Promise<{ applicantId: string; latestApprovalAt: Date }[]> {
    const rows = await this.model
      .aggregate<{ _id: Types.ObjectId; latestApprovalAt: Date }>([
        { $match: { status: 'approved', supersededAt: null, isDeleted: false } },
        { $group: { _id: '$applicantId', latestApprovalAt: { $max: '$updatedAt' } } },
      ])
      .exec();
    return rows.map((row) => ({
      applicantId: String(row._id),
      latestApprovalAt: row.latestApprovalAt,
    }));
  }

  async findByApplicant(applicantId: string): Promise<EvaluationDoc[]> {
    if (!Types.ObjectId.isValid(applicantId)) return [];
    return this.model
      .find({ applicantId: new Types.ObjectId(applicantId), isDeleted: false })
      .sort({ phaseOrder: 1, attempt: 1 })
      .lean<EvaluationDoc[]>()
      .exec();
  }

  private buildFilter(f: EvaluationListFilter): QueryFilter<EvaluationDoc> {
    const clauses: QueryFilter<EvaluationDoc>[] = [];
    if (f.includeSuperseded !== true) clauses.push({ supersededAt: null } as QueryFilter<EvaluationDoc>);
    if (f.applicantId !== undefined) clauses.push({ applicantId: new Types.ObjectId(f.applicantId) });
    if (f.phaseId !== undefined) clauses.push({ phaseId: new Types.ObjectId(f.phaseId) });
    if (f.status !== undefined && f.status.length > 0) {
      clauses.push({ status: { $in: [...f.status] } } as QueryFilter<EvaluationDoc>);
    }
    if (f.branchId !== undefined)
      clauses.push({ branchId: { $in: f.branchId.map((id) => new Types.ObjectId(id)) } });
    if (f.search !== undefined && f.search.trim() !== '') {
      // Escaped, so a user typing `.` or `[` searches for that character rather than injecting a
      // pattern. Same shape as the other recruitment queues.
      const re = new RegExp(escapeRegExp(f.search.trim()), 'i');
      clauses.push({ $or: [{ applicantCode: re }, { applicantName: re }] } as QueryFilter<EvaluationDoc>);
    }
    if (f.createdFrom !== undefined || f.createdTo !== undefined) {
      const range: Record<string, Date> = {};
      if (f.createdFrom !== undefined) range.$gte = f.createdFrom;
      if (f.createdTo !== undefined) range.$lte = f.createdTo;
      clauses.push({ createdAt: range } as QueryFilter<EvaluationDoc>);
    }
    if (clauses.length === 0) return {};
    if (clauses.length === 1) return clauses[0] as QueryFilter<EvaluationDoc>;
    return { $and: clauses } as QueryFilter<EvaluationDoc>;
  }

  async listEvaluations(params: {
    filter: EvaluationListFilter;
    page: number;
    pageSize: number;
    sortBy?: string | undefined;
    sortDir?: 'asc' | 'desc' | undefined;
    scope?: ScopeSelector | undefined;
  }): Promise<Paginated<EvaluationDoc>> {
    return this.list({
      filter: this.buildFilter(params.filter),
      page: params.page,
      pageSize: params.pageSize,
      sortBy: params.sortBy,
      sortDir: params.sortDir,
      sortableFields: ['createdAt', 'phaseOrder', 'decidedAt'],
      ...(params.scope === undefined ? {} : { scope: params.scope }),
    });
  }
}

export const evaluationRepository = new EvaluationRepository();
