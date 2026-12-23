// The inquiry's reads. Each group is narrowed by BOTH grants its reader needs — the page's own key
// and the group's (`Reach`) — so neither one can widen the other. Nothing here writes.
import { type Model, type ProjectionType, type QueryFilter, type Types } from 'mongoose';
import { type InquiryGroup } from '@ecms/contracts';
import { type ScopeSelector } from '../../../shared/types';
import { ApplicantModel, type ApplicantDoc } from '../recruitment/applicants/applicant.model';
import { applicantRepository } from '../recruitment/applicants/applicant.repository';
import { employeeRepository, type EmployeeDoc } from '../employee-management/employees';
import { EmployeeModel } from '../employee-management/employees/employee.model';
import {
  PastApplicationModel,
  type PastApplicationDoc,
} from '../recruitment/past-applications/past-application.model';
import { pastApplicationRepository } from '../recruitment/past-applications/past-application.repository';
import { applicantSearch, employeeSearch, pastSearch } from './inquiry-search';

/** The selectors each group is read through; null for a group the reader holds no key to. */
export type Reach = Record<InquiryGroup, readonly ScopeSelector[] | null>;

export interface Slice<T> {
  filter: QueryFilter<T>;
  skip: number;
  limit: number;
}

const both = <T>(...filters: QueryFilter<T>[]): QueryFilter<T> => {
  const real = filters.filter((filter) => Object.keys(filter).length > 0);
  return (real.length === 0 ? {} : { $and: real }) as QueryFilter<T>;
};

const countBy = async <T>(
  model: Model<T>,
  filter: QueryFilter<T>,
  field: string,
): Promise<Map<string, number>> => {
  const rows = await model
    .aggregate<{ _id: string; n: number }>([
      { $match: filter as Record<string, unknown> },
      { $group: { _id: `$${field}`, n: { $sum: 1 } } },
    ])
    .exec();
  return new Map(rows.map((row) => [row._id, row.n]));
};

class InquiryRepository {
  applicantsFilter(
    scopes: readonly ScopeSelector[],
    search: string | undefined,
    state?: string,
  ): QueryFilter<ApplicantDoc> {
    return both<ApplicantDoc>(
      applicantRepository.visibleTo(scopes),
      applicantSearch(search),
      (state === undefined ? {} : { status: state }) as QueryFilter<ApplicantDoc>,
    );
  }

  async employeesFilter(
    reach: Reach,
    scopes: readonly ScopeSelector[],
    search: string | undefined,
    state?: string,
  ): Promise<QueryFilter<EmployeeDoc>> {
    const applied =
      reach.applicants === null || (search ?? '').trim() === ''
        ? []
        : await ApplicantModel.find(this.applicantsFilter(reach.applicants, search), {
            _id: 1,
          })
            .lean<Pick<ApplicantDoc, '_id'>[]>()
            .exec();
    return both<EmployeeDoc>(
      employeeRepository.visibleTo(scopes),
      employeeSearch(
        search,
        applied.map((a) => a._id),
      ),
      (state === undefined
        ? {}
        : {
            status: state === 'exited' ? 'exited' : { $ne: 'exited' },
          }) as QueryFilter<EmployeeDoc>,
    );
  }

  pastFilter(
    scopes: readonly ScopeSelector[],
    search: string | undefined,
    state?: string,
  ): QueryFilter<PastApplicationDoc> {
    return both<PastApplicationDoc>(
      pastApplicationRepository.visibleTo(scopes),
      pastSearch(search),
      (state === undefined ? {} : { outcome: state }) as QueryFilter<PastApplicationDoc>,
    );
  }

  applicantsByStatus = (filter: QueryFilter<ApplicantDoc>) =>
    countBy(ApplicantModel, filter, 'status');
  employeesByStatus = (filter: QueryFilter<EmployeeDoc>) =>
    countBy(EmployeeModel, filter, 'status');
  pastByOutcome = (filter: QueryFilter<PastApplicationDoc>) =>
    countBy(PastApplicationModel, filter, 'outcome');

  countApplicants = (filter: QueryFilter<ApplicantDoc>): Promise<number> =>
    ApplicantModel.countDocuments(filter).exec();
  countEmployees = (filter: QueryFilter<EmployeeDoc>): Promise<number> =>
    EmployeeModel.countDocuments(filter).exec();
  countPast = (filter: QueryFilter<PastApplicationDoc>): Promise<number> =>
    PastApplicationModel.countDocuments(filter).exec();

  /** The applications that became an employee this reader can see. */
  async employedApplicantIds(scopes: readonly ScopeSelector[]): Promise<Types.ObjectId[]> {
    return EmployeeModel.distinct(
      'applicantId',
      both<EmployeeDoc>(employeeRepository.visibleTo(scopes), {
        applicantId: { $ne: null },
      } as QueryFilter<EmployeeDoc>),
    ).exec() as Promise<Types.ObjectId[]>;
  }

  async pageApplicants({ filter, skip, limit }: Slice<ApplicantDoc>): Promise<ApplicantDoc[]> {
    return ApplicantModel.find(filter, {
      code: 1,
      status: 1,
      fullNameAr: 1,
      fullNameEn: 1,
      placementLabel: 1,
    })
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean<ApplicantDoc[]>()
      .exec();
  }

  async pageEmployees({ filter, skip, limit }: Slice<EmployeeDoc>): Promise<EmployeeDoc[]> {
    return EmployeeModel.find(filter, {
      code: 1,
      status: 1,
      operatingBranchId: 1,
      'employment.branchId': 1,
      'employment.departmentId': 1,
      'employment.sectionId': 1,
      'employment.jobTitleId': 1,
      'personal.fullNameAr': 1,
      'personal.fullNameEn': 1,
      'personal.photoFileId': 1,
      applicantId: 1,
    })
      .sort({ code: 1, _id: 1 })
      .skip(skip)
      .limit(limit)
      .lean<EmployeeDoc[]>()
      .exec();
  }

  async pagePast({
    filter,
    skip,
    limit,
  }: Slice<PastApplicationDoc>): Promise<PastApplicationDoc[]> {
    return PastApplicationModel.find(filter)
      .sort({ fullName: 1, _id: 1 })
      .skip(skip)
      .limit(limit)
      .lean<PastApplicationDoc[]>()
      .exec();
  }

  /** Which of these applications the reader may see. */
  async visibleApplicantIds(
    scopes: readonly ScopeSelector[],
    ids: readonly Types.ObjectId[],
  ): Promise<string[]> {
    if (ids.length === 0) return [];
    const found = await ApplicantModel.distinct(
      '_id',
      both<ApplicantDoc>(applicantRepository.visibleTo(scopes), {
        _id: { $in: [...ids] },
      } as QueryFilter<ApplicantDoc>),
    ).exec();
    return found.map(String);
  }

  /** One person's applications: the ones named, and any carrying one of these national IDs. */
  async applicationsOf(
    scopes: readonly ScopeSelector[],
    ids: readonly Types.ObjectId[],
    nationalIds: readonly string[],
    /** Only these fields, for a whole page of people; every field when left out. */
    fields: ProjectionType<ApplicantDoc> = {},
  ): Promise<ApplicantDoc[]> {
    if (ids.length === 0 && nationalIds.length === 0) return [];
    return ApplicantModel.find(
      both<ApplicantDoc>(applicantRepository.visibleTo(scopes), {
        $or: [{ _id: { $in: [...ids] } }, { nationalId: { $in: [...nationalIds] } }],
      } as QueryFilter<ApplicantDoc>),
      fields,
    )
      .sort({ createdAt: -1 })
      .lean<ApplicantDoc[]>()
      .exec();
  }

  /** One person's employee records: made from one of these applications, or the same national ID. */
  async employmentOf(
    scopes: readonly ScopeSelector[],
    applicantIds: readonly Types.ObjectId[],
    nationalIds: readonly string[],
    fields: ProjectionType<EmployeeDoc> = {},
  ): Promise<EmployeeDoc[]> {
    if (applicantIds.length === 0 && nationalIds.length === 0) return [];
    return EmployeeModel.find(
      both<EmployeeDoc>(employeeRepository.visibleTo(scopes), {
        $or: [
          { applicantId: { $in: [...applicantIds] } },
          { 'personal.nationalId': { $in: [...nationalIds] } },
        ],
      } as QueryFilter<EmployeeDoc>),
      fields,
    )
      .sort({ hiredAt: -1 })
      .lean<EmployeeDoc[]>()
      .exec();
  }

  /** The old records HR answered about for these applications, or that carry one of these names. */
  async pastCandidates(
    scopes: readonly ScopeSelector[],
    applicantIds: readonly Types.ObjectId[],
    lookupKeys: readonly string[],
  ): Promise<PastApplicationDoc[]> {
    if (applicantIds.length === 0) return [];
    return PastApplicationModel.find(
      both<PastApplicationDoc>(pastApplicationRepository.visibleTo(scopes), {
        $or: [
          { 'decisions.applicantId': { $in: [...applicantIds] } },
          { nameLookupKey: { $in: lookupKeys.filter((key) => key !== '') } },
        ],
      } as QueryFilter<PastApplicationDoc>),
    )
      .lean<PastApplicationDoc[]>()
      .exec();
  }

  /** What these employees are joined to other records by. */
  async employeeKeysByIds(
    scopes: readonly ScopeSelector[],
    ids: readonly Types.ObjectId[],
  ): Promise<EmployeeDoc[]> {
    if (ids.length === 0) return [];
    return EmployeeModel.find(
      both<EmployeeDoc>(employeeRepository.visibleTo(scopes), {
        _id: { $in: [...ids] },
      } as QueryFilter<EmployeeDoc>),
      { applicantId: 1, 'personal.nationalId': 1 },
    )
      .lean<EmployeeDoc[]>()
      .exec();
  }

  async pastByIds(
    scopes: readonly ScopeSelector[],
    ids: readonly Types.ObjectId[],
  ): Promise<PastApplicationDoc[]> {
    if (ids.length === 0) return [];
    return PastApplicationModel.find(
      both<PastApplicationDoc>(pastApplicationRepository.visibleTo(scopes), {
        _id: { $in: [...ids] },
      } as QueryFilter<PastApplicationDoc>),
    )
      .lean<PastApplicationDoc[]>()
      .exec();
  }

  async one<G extends InquiryGroup>(
    group: G,
    scopes: readonly ScopeSelector[],
    id: Types.ObjectId,
  ): Promise<
    { applicants: ApplicantDoc; employees: EmployeeDoc; past: PastApplicationDoc }[G] | null
  > {
    const [model, repository] = {
      applicants: [ApplicantModel, applicantRepository],
      employees: [EmployeeModel, employeeRepository],
      past: [PastApplicationModel, pastApplicationRepository],
    }[group] as unknown as [Model<unknown>, { visibleTo: (s: readonly ScopeSelector[]) => object }];
    return model
      .findOne({ $and: [repository.visibleTo(scopes), { _id: id }] })
      .lean()
      .exec() as never;
  }
}

export const inquiryRepository = new InquiryRepository();
