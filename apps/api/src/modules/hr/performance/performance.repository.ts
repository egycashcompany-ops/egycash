// Performance data access — the round, and the rows the round opens.
//
// THE TWO COLLECTIONS DECLARE DIFFERENT THINGS ON PURPOSE. A REVIEW is about a person, so it
// declares both axes; a CYCLE is not, so it declares neither. That asymmetry is the one this
// codebase has been bitten by twice — an undeclared scope field does not fail, does not warn and
// does not narrow: `scopeFilter` returns an empty filter, `baseFilter` drops the empty clause, and
// a department-scoped reader is served the whole organization. So the requirement is held in
// source by `performance-scope-guards.spec.ts`, which names the review as needing both and the
// cycle as exempt — an exemption stated is a decision; an exemption assumed is F-B1-1 again.
import { Types, type QueryFilter } from 'mongoose';
import {
  type Paginated,
  type PerformanceCycleStatus,
  type PerformanceGoalStatus,
  type PerformanceReviewStatus,
} from '@ecms/contracts';
import { BaseRepository } from '../../../shared/base/base.repository';
import { BusinessRuleError } from '../../../shared/errors';
import { type ScopeSelector } from '../../../shared/types';
import { PerformanceCycleModel, type PerformanceCycleDoc } from './cycles/performance-cycle.model';
import {
  PerformanceReviewModel,
  type PerformanceReviewDoc,
} from './reviews/performance-review.model';
import { PerformanceGoalModel, type PerformanceGoalDoc } from './goals/performance-goal.model';
import { codeNumberKey, employeeCodeSort } from '../shared/employee-code-sort';

export interface CycleListFilter {
  status?: readonly PerformanceCycleStatus[] | undefined;
  search?: string | undefined;
}

export interface GoalListFilter {
  reviewId?: string | undefined;
  cycleId?: string | undefined;
  employeeId?: string | undefined;
  status?: readonly PerformanceGoalStatus[] | undefined;
  search?: string | undefined;
}

export interface ReviewListFilter {
  cycleId?: string | undefined;
  employeeId?: string | undefined;
  evaluatorId?: string | undefined;
  status?: readonly PerformanceReviewStatus[] | undefined;
  branchId?: string | undefined;
  departmentId?: string | undefined;
  search?: string | undefined;
}

const escaped = (search: string): RegExp =>
  new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');

/**
 * The cycle. NO SCOPE FIELDS, and the omission is the decision D3 implies: a round is a company
 * object that NAMES branches and departments, not a row placed in one. A branch manager reading
 * «which rounds exist» should see the round their people are in, which is a question about the
 * scope the cycle names — not about a placement the cycle does not have.
 */
class PerformanceCycleRepository extends BaseRepository<PerformanceCycleDoc> {
  constructor() {
    super(PerformanceCycleModel, { softDelete: true });
  }

  async listFiltered(
    f: CycleListFilter,
    query: {
      page: number;
      pageSize: number;
      sortBy?: string | undefined;
      sortDir?: 'asc' | 'desc' | undefined;
    },
    scope: ScopeSelector,
  ): Promise<Paginated<PerformanceCycleDoc>> {
    const clauses: QueryFilter<PerformanceCycleDoc>[] = [];
    if (f.status !== undefined) clauses.push({ status: { $in: f.status } });
    if (f.search !== undefined && f.search.trim() !== '') {
      const pattern = escaped(f.search);
      clauses.push({ $or: [{ 'name.ar': pattern }, { 'name.en': pattern }] });
    }
    return this.list({
      filter: (clauses.length === 0 ? {} : { $and: clauses }) as QueryFilter<PerformanceCycleDoc>,
      page: query.page,
      pageSize: query.pageSize,
      sortBy: query.sortBy,
      sortDir: query.sortDir,
      sortableFields: ['periodEnd', 'createdAt'],
      scope,
    });
  }
}

/** The review. BOTH AXES, stamped from the employee at materialization (D14). */
class PerformanceReviewRepository extends BaseRepository<PerformanceReviewDoc> {
  constructor() {
    super(PerformanceReviewModel, {
      branchField: 'branchId',
      departmentField: 'departmentId',
      softDelete: true,
    });
  }

  /**
   * D7 — A FINALIZED REVIEW IS IMMUTABLE, and so is an excused one.
   *
   * This is a write CONDITION rather than a check in the service, and the difference is not
   * stylistic: the condition rides inside the same atomic `findOneAndUpdate` as the write, so a
   * concurrent finalize cannot be overtaken by a request that read the row a moment earlier. A
   * pre-check has a window; this does not.
   *
   * It also means the rule holds for every write through this repository, including ones nobody
   * has written yet. `training-immutability.spec.ts` counts update paths because the training
   * record had no such seam; here the seam is the guard, and the spec beside it proves the seam
   * is declared rather than counting the callers who respect it.
   */
  protected override writeConditions(): QueryFilter<PerformanceReviewDoc> {
    return { status: { $nin: ['finalized', 'excused'] } } as QueryFilter<PerformanceReviewDoc>;
  }

  /**
   * Why a write missed, when it missed because the row is closed.
   *
   * Called with the row as it actually is, BEFORE the miss is reported as a version conflict or a
   * 404 — so somebody trying to edit a finalized review is told that, rather than being told to
   * refresh and try again with a message that would never come true.
   */
  protected override assertWritable(current: PerformanceReviewDoc): void {
    if (current.status === 'finalized' || current.status === 'excused') {
      throw new BusinessRuleError(`a ${current.status} review is a record and cannot be changed`);
    }
  }

  async listFiltered(
    f: ReviewListFilter,
    query: {
      page: number;
      pageSize: number;
      sortBy?: string | undefined;
      sortDir?: 'asc' | 'desc' | undefined;
    },
    scope: ScopeSelector,
  ): Promise<Paginated<PerformanceReviewDoc>> {
    const clauses: QueryFilter<PerformanceReviewDoc>[] = [];
    if (f.cycleId !== undefined) clauses.push({ cycleId: new Types.ObjectId(f.cycleId) });
    if (f.employeeId !== undefined) clauses.push({ employeeId: new Types.ObjectId(f.employeeId) });
    if (f.evaluatorId !== undefined)
      clauses.push({ evaluatorId: new Types.ObjectId(f.evaluatorId) });
    if (f.status !== undefined && f.status.length > 0) clauses.push({ status: { $in: f.status } });
    if (f.branchId !== undefined) clauses.push({ branchId: new Types.ObjectId(f.branchId) });
    if (f.departmentId !== undefined) {
      clauses.push({ departmentId: new Types.ObjectId(f.departmentId) });
    }
    if (f.search !== undefined && f.search.trim() !== '') {
      const pattern = escaped(f.search);
      clauses.push({ $or: [{ employeeName: pattern }, { employeeCode: pattern }] });
    }
    return this.list({
      filter: (clauses.length === 0 ? {} : { $and: clauses }) as QueryFilter<PerformanceReviewDoc>,
      page: query.page,
      pageSize: query.pageSize,
      sortBy: query.sortBy,
      sortDir: query.sortDir,
      sortableFields: ['employeeCode', codeNumberKey('employeeCode'), 'createdAt'],
      ...employeeCodeSort('employeeCode', query.sortBy, query.sortDir ?? 'desc'),
      scope,
    });
  }

  /**
   * Open one review, and say whether this call is what opened it.
   *
   * `$setOnInsert` and nothing else, which is what makes materialization idempotent: a second run
   * over a round somebody has already worked on finds the row and writes NOTHING — not the status,
   * not the evaluator, and above all not the rating. The alternative, an upsert with `$set`, would
   * turn every retried open into an assessment being replaced by a blank one, silently, with the
   * `updatedAt` stamp as the only trace.
   *
   * The boolean is `upsertedCount`, so the caller's «created» is the database's answer rather than
   * a count of rows it hoped were new.
   */
  async openForEmployee(
    cycleId: string,
    employeeId: string,
    fields: Pick<
      PerformanceReviewDoc,
      | 'cycleName'
      | 'employeeCode'
      | 'employeeName'
      | 'evaluatorId'
      | 'evaluatorName'
      | 'branchId'
      | 'departmentId'
    >,
    by: string,
  ): Promise<boolean> {
    const stamp = new Types.ObjectId(by);
    const result = await PerformanceReviewModel.updateOne(
      {
        cycleId: new Types.ObjectId(cycleId),
        employeeId: new Types.ObjectId(employeeId),
        isDeleted: false,
      },
      {
        $setOnInsert: {
          cycleId: new Types.ObjectId(cycleId),
          employeeId: new Types.ObjectId(employeeId),
          ...fields,
          status: 'draft',
          rating: null,
          submittedAt: null,
          submittedBy: null,
          finalizedAt: null,
          finalizedBy: null,
          excusedAt: null,
          excusedBy: null,
          excusedReason: null,
          createdBy: stamp,
          updatedBy: stamp,
        },
      },
      { upsert: true },
    ).exec();
    return result.upsertedCount > 0;
  }

  /** Every live row in this round. The cycle's `reviewCount` is this, never a hoped-for total. */
  async countInCycle(cycleId: string): Promise<number> {
    return PerformanceReviewModel.countDocuments({
      cycleId: new Types.ObjectId(cycleId),
      isDeleted: false,
    }).exec();
  }

  /**
   * How many rows in this round have NOT reached a terminal state (§4).
   *
   * Counted rather than listed because the close guard's answer is a number, and its refusal says
   * that number: «17 reviews are still open» tells somebody what to go and do, where «cannot close»
   * tells them only that they may not.
   *
   * UNSCOPED, deliberately. This is the round's own arithmetic, not a read of people — a branch
   * manager closing nothing must still not be told a round is closable because the reviews they
   * cannot see happen to be finished.
   */
  async countUnfinished(cycleId: string): Promise<number> {
    return PerformanceReviewModel.countDocuments({
      cycleId: new Types.ObjectId(cycleId),
      status: { $nin: ['finalized', 'excused'] },
      isDeleted: false,
    }).exec();
  }

  /** What one evaluator has to write, whatever branch it is in: naming them is what gives access. */
  async listDraftsByEvaluatorSystem(evaluatorId: string): Promise<PerformanceReviewDoc[]> {
    return PerformanceReviewModel.find({
      evaluatorId: new Types.ObjectId(evaluatorId),
      status: 'draft',
      isDeleted: false,
    })
      .sort({ cycleId: -1, employeeCode: 1 })
      .lean<PerformanceReviewDoc[]>()
      .exec();
  }

  /** How many reviews of this round wait for each evaluator, by employee id. */
  async countDraftsByEvaluatorSystem(cycleId: string): Promise<Map<string, number>> {
    const rows = await PerformanceReviewModel.aggregate<{ _id: Types.ObjectId; count: number }>([
      {
        $match: {
          cycleId: new Types.ObjectId(cycleId),
          status: 'draft',
          evaluatorId: { $ne: null },
          isDeleted: false,
        },
      },
      { $group: { _id: '$evaluatorId', count: { $sum: 1 } } },
    ]).exec();
    return new Map(rows.map((row) => [String(row._id), row.count]));
  }

  /**
   * Excuse this person's UNWRITTEN reviews, because they have left (P-HR-SEP F2, D4).
   *
   * `status: 'draft'` IS THE WHOLE GUARD, and it is narrower than the two rules around it in both
   * directions. Narrower than `writeConditions` (`$nin: ['finalized','excused']`), which would
   * also admit a `submitted` review — and D4 refuses that: a submitted review holds a real
   * evaluation of work the person actually did, written by somebody who took the time, and
   * discarding it because the subject later resigned would destroy content on a technicality. It
   * can still be finalized by its normal path, which unblocks the round the same way.
   *
   * NO CYCLE FILTER IS NEEDED, and that is a property of the machine rather than an omission. Rows
   * are materialized when a round OPENS, and `close` refuses while any row is neither finalized
   * nor excused — so a `draft` review can only belong to an open round. Adding a join to restate
   * that would be a second answer to a question the state machine already settles.
   *
   * `excusedBy` IS NULL, deliberately. Nobody excused these; the exit did. The `excusedReason`
   * carries that, in the same words Leave writes on a cancellation for the same cause (D2), so a
   * row read a year later says a machine did it and why.
   *
   * IDEMPOTENT, AND ATOMICALLY SO: `status: 'draft'` sits in the FILTER, not in a check before it,
   * so a redelivered event or a concurrent human excuse matches nothing rather than overwriting a
   * decision somebody just made. Null means the row was no longer a draft — the caller's signal to
   * emit nothing for it.
   */
  async excuseDraftForEmployeeSystem(
    id: string,
    employeeId: string,
    reason: string,
  ): Promise<PerformanceReviewDoc | null> {
    if (!Types.ObjectId.isValid(id) || !Types.ObjectId.isValid(employeeId)) return null;
    return PerformanceReviewModel.findOneAndUpdate(
      {
        _id: new Types.ObjectId(id),
        employeeId: new Types.ObjectId(employeeId),
        status: 'draft',
        isDeleted: false,
      },
      {
        $set: { status: 'excused', excusedAt: new Date(), excusedBy: null, excusedReason: reason },
        $inc: { __v: 1 },
      },
      { returnDocument: 'after' },
    )
      .lean<PerformanceReviewDoc>()
      .exec();
  }

  /** The rows the above would touch — read first so each one can carry its own event. */
  async listDraftsForEmployeeSystem(employeeId: string): Promise<PerformanceReviewDoc[]> {
    if (!Types.ObjectId.isValid(employeeId)) return [];
    return PerformanceReviewModel.find({
      employeeId: new Types.ObjectId(employeeId),
      status: 'draft',
      isDeleted: false,
    })
      .lean<PerformanceReviewDoc[]>()
      .exec();
  }
}

/**
 * The goal. BOTH AXES, stamped from the REVIEW it hangs off (D14).
 *
 * Fifth collection in this codebase to carry the requirement, and the fourth spec to hold it —
 * stamped from the review rather than re-read from the employee, because the review is the row
 * that already settled which person this is and where they sit. Reading the employee again would
 * be a second answer to a question already answered, and a goal created the week after a transfer
 * would silently disagree with the review it belongs to.
 */
class PerformanceGoalRepository extends BaseRepository<PerformanceGoalDoc> {
  constructor() {
    super(PerformanceGoalModel, {
      branchField: 'branchId',
      departmentField: 'departmentId',
      softDelete: true,
    });
  }

  async listFiltered(
    f: GoalListFilter,
    query: {
      page: number;
      pageSize: number;
      sortBy?: string | undefined;
      sortDir?: 'asc' | 'desc' | undefined;
    },
    scope: ScopeSelector,
  ): Promise<Paginated<PerformanceGoalDoc>> {
    const clauses: QueryFilter<PerformanceGoalDoc>[] = [];
    if (f.reviewId !== undefined) clauses.push({ reviewId: new Types.ObjectId(f.reviewId) });
    if (f.cycleId !== undefined) clauses.push({ cycleId: new Types.ObjectId(f.cycleId) });
    if (f.employeeId !== undefined) clauses.push({ employeeId: new Types.ObjectId(f.employeeId) });
    if (f.status !== undefined) clauses.push({ status: { $in: f.status } });
    if (f.search !== undefined && f.search.trim() !== '') {
      const pattern = escaped(f.search);
      clauses.push({ $or: [{ title: pattern }, { employeeName: pattern }] });
    }
    return this.list({
      filter: (clauses.length === 0 ? {} : { $and: clauses }) as QueryFilter<PerformanceGoalDoc>,
      page: query.page,
      pageSize: query.pageSize,
      sortBy: query.sortBy,
      sortDir: query.sortDir,
      sortableFields: ['dueAt', 'createdAt'],
      scope,
    });
  }
}

export const performanceCycleRepository = new PerformanceCycleRepository();
export const performanceReviewRepository = new PerformanceReviewRepository();
export const performanceGoalRepository = new PerformanceGoalRepository();
