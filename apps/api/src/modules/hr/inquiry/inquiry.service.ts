// «استعلام عن أشخاص» — one search over applicants, employees and the people who applied before ECMS, and one
// person's whole story. Reads only.
//
// WHO MAY READ WHAT. `inquiry.view` opens the page and widens nothing: applicants and old records
// still need `applicant.view`, employees `employee.view`, and each group is narrowed by the scope of
// both keys. Salary, insurance and officer data follow the employee's own keys, in the employee's
// own mapper.
//
// WHO IS THE SAME PERSON. An employee made from an application, records carrying the same national
// ID, and an old record HR confirmed. A shared name or phone joins nothing.
import { Types } from 'mongoose';
import {
  EMPLOYED_STATUSES,
  INQUIRY_STATES,
  type InquiryApplicationDto,
  type InquiryGroup,
  type InquiryGroupCountDto,
  type InquiryPersonDto,
  type InquiryPersonParam,
  type InquiryPhotoDto,
  type InquiryRowDto,
  type InquirySummaryDto,
  type ListInquiryQuery,
  type LocalizedString,
  type Paginated,
} from '@ecms/contracts';
import { NotFoundError } from '../../../shared/errors';
import { scopeSelector, type AuthContext, type ScopeSelector } from '../../../shared/types';
import { type ApplicantDoc } from '../recruitment/applicants/applicant.model';
import { toApplicantDto } from '../recruitment/applicants/applicant.mapper';
import { applicationEndings } from '../recruitment/past-applications/application-stage';
import { answerFor } from '../recruitment/past-applications/application-history.service';
import { matchNames, nameLookupKey } from '../recruitment/past-applications/name-key';
import { type PastApplicationDoc } from '../recruitment/past-applications/past-application.model';
import { toPastApplicationDto } from '../recruitment/past-applications/past-application.mapper';
import {
  resolvePlacements,
  toEmployeeDto,
  type EmployeeDoc,
} from '../employee-management/employees';
import { inquiryRepository, type Reach } from './inquiry.repository';
import { dealt, order } from './inquiry-mix';
import { photosOf } from './inquiry-photos';
import { stepsOf, toStepDtos } from './inquiry-steps';

const PAGE_KEY = 'inquiry.view';
const GROUP_KEY: Record<InquiryGroup, string> = {
  applicants: 'applicant.view',
  employees: 'employee.view',
  past: 'applicant.view',
};

const sum = (counts: readonly number[]): number => counts.reduce((total, n) => total + n, 0);

const holds = (ctx: AuthContext, key: string): boolean => ctx.permissions[key] !== undefined;

const reachOf = (ctx: AuthContext): Reach => {
  const through = (group: InquiryGroup): ScopeSelector[] | null =>
    holds(ctx, GROUP_KEY[group])
      ? [scopeSelector(ctx, PAGE_KEY), scopeSelector(ctx, GROUP_KEY[group])]
      : null;
  return {
    applicants: through('applicants'),
    employees: through('employees'),
    past: through('past'),
  };
};

const named = (ar: string, en: string | null | undefined): LocalizedString => ({
  ar,
  en: en == null || en.trim() === '' ? ar : en,
});
const label = (text: string | null | undefined): LocalizedString | null =>
  text == null || text === '' ? null : { ar: text, en: text };

const countsOf = (
  group: InquiryGroup,
  byState: ReadonlyMap<string, number>,
): InquiryGroupCountDto => ({
  total: [...byState.values()].reduce((sum, n) => sum + n, 0),
  states: Object.fromEntries(
    INQUIRY_STATES[group].map((state) => [state, byState.get(state) ?? 0]),
  ),
});

/** The photos of people known by an application, whether or not they were hired from it. */
const photosByApplicant = async (
  reach: Reach,
  applicantIds: readonly (Types.ObjectId | null)[],
): Promise<(InquiryPhotoDto | null)[]> => {
  const ids = applicantIds.filter((id) => id !== null);
  const hired =
    reach.employees === null ? [] : await inquiryRepository.employmentOf(reach.employees, ids, []);
  return photosOf(
    reach,
    applicantIds.map((id) => ({
      employees: id === null ? [] : hired.filter((e) => String(e.applicantId) === String(id)),
      applicantIds: id === null ? [] : [id],
    })),
  );
};

const applicantRows = async (
  reach: Reach,
  docs: readonly ApplicantDoc[],
): Promise<InquiryRowDto[]> => {
  const [endings, photos] = await Promise.all([
    applicationEndings(docs),
    photosByApplicant(
      reach,
      docs.map((doc) => doc._id),
    ),
  ]);
  return docs.map((doc, i) => ({
    group: 'applicants',
    id: String(doc._id),
    code: doc.code,
    name: named(doc.fullNameAr, doc.fullNameEn),
    job: label(doc.placementLabel?.position),
    branch: label(doc.placementLabel?.branch),
    photo: photos[i] ?? null,
    status: doc.status,
    stage: endings.get(String(doc._id))?.stage ?? null,
  }));
};

const employeeRows = async (
  reach: Reach,
  docs: readonly EmployeeDoc[],
): Promise<InquiryRowDto[]> => {
  const [placement, photos] = await Promise.all([
    resolvePlacements(docs),
    photosOf(
      reach,
      docs.map((doc) => ({
        employees: [doc],
        applicantIds: doc.applicantId == null ? [] : [doc.applicantId],
      })),
    ),
  ]);
  return docs.map((doc, i) => {
    const at = placement.for(doc);
    return {
      group: 'employees',
      id: String(doc._id),
      code: doc.code,
      name: named(doc.personal.fullNameAr, doc.personal.fullNameEn),
      job: at.jobTitle?.name ?? null,
      branch: at.branch?.name ?? null,
      photo: photos[i] ?? null,
      status: doc.status,
    };
  });
};

/** The applicant HR last said this old record is; null when that answer was no, or never given. */
const confirmedApplicant = ({ decisions }: PastApplicationDoc): Types.ObjectId | null => {
  const [last] = [...decisions].sort((a, b) => b.at.getTime() - a.at.getTime());
  return last?.samePerson === true ? last.applicantId : null;
};

const pastRows = async (
  reach: Reach,
  docs: readonly PastApplicationDoc[],
): Promise<InquiryRowDto[]> => {
  const photos = await photosByApplicant(reach, docs.map(confirmedApplicant));
  return docs.map((doc, i) => ({
    group: 'past',
    id: String(doc._id),
    name: named(doc.fullName, null),
    job: label(doc.jobTitle),
    branch: label(doc.site),
    photo: photos[i] ?? null,
    outcome: doc.outcome,
    rejectedAt: doc.rejectedAt,
  }));
};

/** One group of the list: how many it holds, and any part of it. */
interface Source {
  count: number;
  rows: (skip: number, limit: number) => Promise<InquiryRowDto[]>;
}

class InquiryService {
  async summary(ctx: AuthContext, search: string | undefined): Promise<InquirySummaryDto> {
    const reach = reachOf(ctx);
    const [everybody, applicants, employees, past] = await Promise.all([
      this.sources(ctx, { search }),
      reach.applicants === null
        ? null
        : inquiryRepository.applicantsByStatus(
            inquiryRepository.applicantsFilter(reach.applicants, search),
          ),
      reach.employees === null
        ? null
        : inquiryRepository
            .employeesFilter(reach, reach.employees, search)
            .then(inquiryRepository.employeesByStatus),
      reach.past === null
        ? null
        : inquiryRepository.pastByOutcome(inquiryRepository.pastFilter(reach.past, search)),
    ]);
    const employed = EMPLOYED_STATUSES.reduce((sum, s) => sum + (employees?.get(s) ?? 0), 0);
    return {
      all: sum(everybody.map((source) => source.count)),
      applicants: applicants === null ? null : countsOf('applicants', applicants),
      employees:
        employees === null
          ? null
          : countsOf(
              'employees',
              new Map([
                ['employed', employed],
                ['exited', employees.get('exited') ?? 0],
              ]),
            ),
      past: past === null ? null : countsOf('past', past),
    };
  }

  private async sources(
    ctx: AuthContext,
    query: Pick<ListInquiryQuery, 'group' | 'state' | 'search'>,
  ): Promise<Source[]> {
    const reach = reachOf(ctx);
    const { group, state, search } = query;
    const wanted = (g: InquiryGroup): boolean => group === undefined || group === g;
    const sources: Promise<Source>[] = [];

    if (reach.applicants !== null && wanted('applicants')) {
      const scopes = reach.applicants;
      sources.push(
        (async () => {
          const found = inquiryRepository.applicantsFilter(scopes, search, state);
          // With every group shown, somebody who was hired is one row: the employee they became.
          const employed =
            group === undefined && reach.employees !== null
              ? await inquiryRepository.employedApplicantIds(reach.employees)
              : [];
          const filter =
            employed.length === 0 ? found : { $and: [found, { _id: { $nin: employed } }] };
          return {
            count: await inquiryRepository.countApplicants(filter),
            rows: async (skip, limit) =>
              applicantRows(reach, await inquiryRepository.pageApplicants({ filter, skip, limit })),
          };
        })(),
      );
    }
    if (reach.employees !== null && wanted('employees')) {
      const scopes = reach.employees;
      sources.push(
        (async () => {
          const filter = await inquiryRepository.employeesFilter(reach, scopes, search, state);
          return {
            count: await inquiryRepository.countEmployees(filter),
            rows: async (skip, limit) =>
              employeeRows(reach, await inquiryRepository.pageEmployees({ filter, skip, limit })),
          };
        })(),
      );
    }
    if (reach.past !== null && wanted('past')) {
      const filter = inquiryRepository.pastFilter(reach.past, search, state);
      sources.push(
        inquiryRepository.countPast(filter).then((count) => ({
          count,
          rows: async (skip, limit) =>
            pastRows(reach, await inquiryRepository.pagePast({ filter, skip, limit })),
        })),
      );
    }
    return Promise.all(sources);
  }

  /** The groups mixed, paged as one list. */
  async list(ctx: AuthContext, query: ListInquiryQuery): Promise<Paginated<InquiryRowDto>> {
    const { page, pageSize } = query;
    const sources = await this.sources(ctx, query);
    const counts = sources.map((source) => source.count);
    const start = (page - 1) * pageSize;
    const from = dealt(counts, start);
    const to = dealt(counts, start + pageSize);
    const parts = await Promise.all(
      sources.map((source, i) => {
        const skip = from[i] ?? 0;
        const take = (to[i] ?? 0) - skip;
        return take > 0 ? source.rows(skip, take) : [];
      }),
    );
    const totalItems = sum(counts);
    return {
      items: order(counts, start, start + pageSize).flatMap((i) => parts[i]?.shift() ?? []),
      meta: { page, pageSize, totalItems, totalPages: Math.ceil(totalItems / pageSize) },
    };
  }

  /** The records that are certainly the person behind one of them. */
  private async records(
    reach: Reach,
    { group, id }: InquiryPersonParam,
  ): Promise<{
    applicants: ApplicantDoc[];
    employees: EmployeeDoc[];
    asked: PastApplicationDoc | null;
  }> {
    const scopes = reach[group];
    const record =
      scopes === null ? null : await inquiryRepository.one(group, scopes, new Types.ObjectId(id));
    // Out of reach and not there are the same answer.
    if (record === null) throw new NotFoundError();

    const applicants = new Map<string, ApplicantDoc>();
    const employees = new Map<string, EmployeeDoc>();
    const applicantIds = new Map<string, Types.ObjectId>();
    let asked: PastApplicationDoc | null = null;
    if (group === 'applicants') applicants.set(id, record as ApplicantDoc);
    else if (group === 'employees') employees.set(id, record as EmployeeDoc);
    else {
      asked = record as PastApplicationDoc;
      const answered = asked.decisions
        .filter((d) => d.samePerson)
        .sort((a, b) => b.at.getTime() - a.at.getTime())[0];
      if (answered !== undefined)
        applicantIds.set(String(answered.applicantId), answered.applicantId);
    }

    // Each record may name another (an application its employee, an employee a second application),
    // so it is read until nothing new turns up.
    for (let known = -1; known !== applicants.size + employees.size;) {
      known = applicants.size + employees.size;
      const nationalIds = [
        ...[...applicants.values()].map((a) => a.nationalId),
        ...[...employees.values()].map((e) => e.personal.nationalId),
      ].filter((n): n is string => n != null && n !== '');
      applicants.forEach((a, key) => applicantIds.set(key, a._id));
      employees.forEach((e) => {
        if (e.applicantId != null) applicantIds.set(String(e.applicantId), e.applicantId);
      });
      const ids = [...applicantIds.values()];
      const [moreApplicants, moreEmployees] = await Promise.all([
        reach.applicants === null
          ? []
          : inquiryRepository.applicationsOf(reach.applicants, ids, nationalIds),
        reach.employees === null
          ? []
          : inquiryRepository.employmentOf(reach.employees, ids, nationalIds),
      ]);
      moreApplicants.forEach((a) => applicants.set(String(a._id), a));
      moreEmployees.forEach((e) => employees.set(String(e._id), e));
    }
    // A later «not the same person» on another of their applications takes the old record off them.
    if (asked !== null && answerFor(asked, new Set(applicants.keys()))?.samePerson !== true) {
      return { applicants: [], employees: [], asked };
    }
    return {
      applicants: [...applicants.values()].sort(
        (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
      ),
      employees: [...employees.values()].sort((a, b) => b.hiredAt.getTime() - a.hiredAt.getTime()),
      asked,
    };
  }

  async person(ctx: AuthContext, param: InquiryPersonParam): Promise<InquiryPersonDto> {
    const reach = reachOf(ctx);
    const { applicants, employees, asked } = await this.records(reach, param);
    const applicantIds = applicants.map((a) => a._id);
    const [endings, steps, placement, candidates, [photo = null]] = await Promise.all([
      applicationEndings(applicants),
      stepsOf(applicantIds).then(toStepDtos),
      resolvePlacements(employees),
      reach.past === null
        ? []
        : inquiryRepository.pastCandidates(
            reach.past,
            applicantIds,
            applicants.map((a) => nameLookupKey(a.fullNameAr)),
          ),
      photosOf(reach, [{ employees, applicantIds }]),
    ]);

    const ids = new Set(applicantIds.map(String));
    const past = new Map<string, PastApplicationDoc>(
      asked === null ? [] : [[String(asked._id), asked]],
    );
    let unconfirmedPast = 0;
    for (const record of candidates) {
      const answer = answerFor(record, ids);
      if (answer?.samePerson === true) past.set(String(record._id), record);
      else if (
        answer === undefined &&
        applicants.some((a) => matchNames(a.fullNameAr, record.fullName) !== null)
      ) {
        unconfirmedPast += 1;
      }
    }

    const applications = applicants.map((doc): InquiryApplicationDto => {
      const ending = endings.get(String(doc._id));
      return {
        applicant: toApplicantDto(doc),
        steps: steps.get(String(doc._id)) ?? [],
        ending:
          doc.status === 'new'
            ? null
            : {
                stage: ending?.stage ?? null,
                reason: ending?.reason ?? doc.withdrawnReason ?? null,
                by: ending?.decidedBy ?? null,
                at: ending?.endedAt?.toISOString() ?? null,
              },
      };
    });
    const visible = {
      compensationVisible: holds(ctx, 'employee.viewCompensation'),
      insuranceVisible: holds(ctx, 'employee.viewInsurance'),
      officerVisible: holds(ctx, 'employee.viewOfficer'),
    };
    return {
      photo,
      employees: employees.map((doc) => toEmployeeDto(doc, visible, placement.for(doc))),
      applications,
      past: [...past.values()].map(toPastApplicationDto),
      unconfirmedPast,
    };
  }
}

export const inquiryService = new InquiryService();
