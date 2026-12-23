// «البديل في الإجازات» in «الإعدادات» (leave design §17): «خلينى أختار أنا الإدارات والمسميات
// الوظيفية اللى ممكن تعمل دا.. الباقي مش بيختار حد». HR chooses the company departments whose people
// name a substitute, and in each everybody or particular jobs.
import { Types } from 'mongoose';
import {
  ErrorCodes,
  type LeaveSubstituteDepartmentDto,
  type LeaveSubstituteDepartmentsDto,
  type LocalizedString,
  type UpdateLeaveSubstituteDepartment,
} from '@ecms/contracts';
import { BusinessRuleError, NotFoundError } from '../../../../shared/errors';
import { type AuthContext } from '../../../../shared/types';
import { auditService } from '../../../../platform/audit';
import {
  departmentCatalogRepository,
  departmentCatalogService,
  departmentRepository,
  jobTitleRepository,
  jobTitleService,
} from '../../../../platform/organization';
import { employeeRepository } from '../../employee-management/employees';
import { leaveSubstituteDepartmentRepository } from './leave-substitute-department.repository';

type Choice = Pick<LeaveSubstituteDepartmentDto, 'choosers' | 'jobTitleIds'>;
type JobOption = LeaveSubstituteDepartmentDto['jobs'][number];

const NOBODY: Choice = { choosers: 'nobody', jobTitleIds: [] };

const departmentRef = (id: string) => ({
  moduleId: 'hr',
  entityType: 'leaveSubstituteDepartment',
  entityId: id,
});

const byName = (a: { name: LocalizedString }, b: { name: LocalizedString }): number =>
  a.name.ar.localeCompare(b.name.ar, 'ar');

/** What is kept, without the jobs since stopped; with none of its jobs left, nobody. */
const choiceAmong = (choice: Choice, jobs: ReadonlyMap<string, unknown>): Choice => {
  if (choice.choosers !== 'jobs') return { choosers: choice.choosers, jobTitleIds: [] };
  const jobTitleIds = choice.jobTitleIds.filter((id) => jobs.has(id));
  return jobTitleIds.length === 0 ? NOBODY : { choosers: 'jobs', jobTitleIds };
};

class LeaveSubstituteDepartmentService {
  private async choiceOf(departmentCatalogId: string): Promise<Choice> {
    const row = await leaveSubstituteDepartmentRepository.findByDepartment(departmentCatalogId);
    return row === null
      ? NOBODY
      : { choosers: row.choosers, jobTitleIds: row.jobTitleIds.map(String) };
  }

  /** Does somebody of this department and job name a substitute? */
  async asks(departmentCatalogId: string | null, jobTitleId: string): Promise<boolean> {
    if (departmentCatalogId === null) return false;
    const choice = await this.choiceOf(departmentCatalogId);
    if (choice.choosers === 'nobody') return false;
    // A department or a job since stopped is off the screen, so nobody is asked on its account.
    if ((await departmentCatalogService.findActive(departmentCatalogId)) === null) return false;
    if (choice.choosers !== 'jobs') return choice.choosers === 'everybody';
    if (!choice.jobTitleIds.includes(jobTitleId)) return false;
    const [job] = await jobTitleRepository.findByIdsSystem([jobTitleId]);
    return job?.status === 'active';
  }

  /**
   * Every active company department beside its choice, and the jobs it may choose from: the ones
   * the structure places in it (ADR-038) and the ones its people hold, in any branch. A job held
   * and not placed is offered too, so nobody working there is out of reach.
   */
  async list(): Promise<LeaveSubstituteDepartmentsDto> {
    const [departments, rows, jobs, held] = await Promise.all([
      departmentCatalogRepository.allSystem(),
      leaveSubstituteDepartmentRepository.listAll(),
      jobTitleService.placedOptions(),
      employeeRepository.jobsByDepartmentSystem(),
    ]);
    const branchDepartments = await departmentRepository.findByIdsSystem(
      held.map((row) => row.departmentId),
    );
    const catalogOf = new Map(
      branchDepartments.map((d) => [
        String(d._id),
        d.catalogId === null ? null : String(d.catalogId),
      ]),
    );
    const jobById = new Map<string, JobOption>(
      jobs.map((job) => [job.id, { id: job.id, name: job.name }]),
    );
    const jobsIn = new Map<string, Set<string>>();
    const offer = (catalogId: string, jobTitleId: string): void => {
      const known = jobsIn.get(catalogId) ?? new Set<string>();
      jobsIn.set(catalogId, known.add(jobTitleId));
    };
    for (const job of jobs)
      for (const place of job.places) offer(place.departmentCatalogId, job.id);
    for (const { departmentId, jobTitleId } of held) {
      const catalogId = catalogOf.get(departmentId) ?? null;
      if (catalogId !== null) offer(catalogId, jobTitleId);
    }

    const kept = new Map(rows.map((row) => [String(row.departmentCatalogId), row]));
    return {
      rows: departments
        .filter((department) => department.status === 'active')
        .map((department) => {
          const id = String(department._id);
          const row = kept.get(id);
          const choice =
            row === undefined
              ? NOBODY
              : choiceAmong(
                  { choosers: row.choosers, jobTitleIds: row.jobTitleIds.map(String) },
                  jobById,
                );
          return {
            departmentCatalogId: id,
            name: department.name,
            ...choice,
            jobs: [...new Set([...(jobsIn.get(id) ?? []), ...choice.jobTitleIds])]
              .flatMap((jobId) => jobById.get(jobId) ?? [])
              .sort(byName),
          };
        })
        .sort(byName),
    };
  }

  /** «تعديل» on one department. */
  async update(
    ctx: AuthContext,
    departmentCatalogId: string,
    input: UpdateLeaveSubstituteDepartment,
  ): Promise<LeaveSubstituteDepartmentsDto> {
    if ((await departmentCatalogService.findActive(departmentCatalogId)) === null) {
      throw new NotFoundError('department not found');
    }
    const jobNames = new Map((await jobTitleService.options()).map((job) => [job.id, job.name.ar]));
    if (input.jobTitleIds.some((id) => !jobNames.has(id))) {
      throw new BusinessRuleError(
        'a chosen job title is not an active one',
        ErrorCodes.BUSINESS_RULE_VIOLATION,
        [
          {
            field: 'body.jobTitleIds',
            code: 'UNKNOWN_JOB_TITLE',
            message: 'not an active job title',
          },
        ],
      );
    }

    const current = await leaveSubstituteDepartmentRepository.findByDepartment(departmentCatalogId);
    const before = await this.choiceOf(departmentCatalogId);
    const after: Choice = {
      choosers: input.choosers,
      jobTitleIds: [...new Set(input.jobTitleIds)],
    };
    const namesOf = (choice: Choice): string[] =>
      choice.jobTitleIds.map((id) => jobNames.get(id) ?? id).sort();
    // By id, not by name: two job titles may share one.
    const idsOf = (choice: Choice): string => [...choice.jobTitleIds].sort().join();
    if (before.choosers === after.choosers && idsOf(before) === idsOf(after)) return this.list();

    const set = {
      choosers: after.choosers,
      jobTitleIds: after.jobTitleIds.map((id) => new Types.ObjectId(id)),
    };
    if (current === null) {
      await leaveSubstituteDepartmentRepository.create(
        { departmentCatalogId: new Types.ObjectId(departmentCatalogId), ...set },
        { by: ctx.userId },
      );
    } else {
      await leaveSubstituteDepartmentRepository.updateById(String(current._id), set, {
        by: ctx.userId,
        version: current.__v,
      });
    }
    await auditService.record({
      entityRef: departmentRef(departmentCatalogId),
      action: current === null ? 'create' : 'update',
      changes: [
        { field: 'choosers', old: before.choosers, new: after.choosers },
        { field: 'jobs', old: namesOf(before), new: namesOf(after) },
      ],
    });
    return this.list();
  }
}

export const leaveSubstituteDepartmentService = new LeaveSubstituteDepartmentService();
