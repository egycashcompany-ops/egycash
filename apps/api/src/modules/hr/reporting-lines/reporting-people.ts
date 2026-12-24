// Names for the people a reporting answer holds, out of a company already read: no query of its own.
import {
  REPORTING_PEOPLE_NAMED,
  type LocalizedString,
  type ReportingPeopleDto,
  type ReportingPersonDto,
} from '@ecms/contracts';
import { currentOperatingBranch } from '../shared/operating-branch';
import { type ReportingCompany } from './reporting-snapshot';
import { type ReportingAnswer } from './reporting-tree';

const NAMELESS = { ar: '', en: '' };

const sameIds = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((id) => b.includes(id));

export const namingPeople = ({
  chart,
  employees,
}: ReportingCompany): {
  /** One person, or nobody when they are not employed any more. */
  person: (id: string) => ReportingPersonDto[];
  people: (ids: readonly string[]) => ReportingPeopleDto;
  branch: (id: string) => LocalizedString;
  handledBy: (answer: ReportingAnswer) => ReportingPeopleDto | null;
} => {
  const jobs = new Map(chart.jobs.map((job) => [job.id, job.name]));
  const branches = new Map(chart.branches.map((branch) => [branch.id, branch.name]));
  const person = (id: string): ReportingPersonDto[] => {
    const employee = employees.get(id);
    if (employee === undefined) return [];
    return [
      {
        employeeId: id,
        code: employee.code,
        name: employee.personal.fullNameAr,
        jobTitle: jobs.get(String(employee.employment.jobTitleId)) ?? null,
        branch: branches.get(currentOperatingBranch(employee)) ?? null,
      },
    ];
  };
  const people = (ids: readonly string[]): ReportingPeopleDto => ({
    count: ids.length,
    named: ids.slice(0, REPORTING_PEOPLE_NAMED).flatMap(person),
  });
  return {
    person,
    people,
    branch: (id) => branches.get(id) ?? NAMELESS,
    /** Null when the managers themselves receive the requests. */
    handledBy: (answer) =>
      answer.direct.length > 0 && sameIds(answer.direct, answer.deciders)
        ? null
        : people(answer.deciders),
  };
};
