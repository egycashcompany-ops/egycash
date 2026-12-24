// A job title as an officer: who holds it now, and which of them can settle a day (P-ORG-4 §4.7).
//
// «أنا عايز أحدد مسميات وظيفيه مش أشخاص» — the editor names a title, and says who that is today, so a
// title nobody holds, or one whose holders have no account, is seen before anybody waits for them.
// Out of a company already read: no query of its own.
import { type LocalizedString, type StatusOfficerJobTitleDto } from '@ecms/contracts';
import { namingPeople, type ReportingCompany, type ReportingPerson } from '../../reporting-lines';
import { isServing } from '../../shared/serving';

/** How many holders a title names; the counts say how many there are. */
const HOLDERS_NAMED = 5;

/** Reads any title of the company; null for an id the catalogue does not hold. */
export const namingTitles = (
  company: ReportingCompany,
): ((jobTitleId: string) => StatusOfficerJobTitleDto | null) => {
  const jobs = new Map(company.chart.jobs.map((job) => [job.id, job]));
  const holdersOf = new Map<string, ReportingPerson[]>();
  for (const person of company.snapshot.people) {
    if (person.jobTitleId === null) continue;
    const holders = holdersOf.get(person.jobTitleId);
    if (holders === undefined) holdersOf.set(person.jobTitleId, [person]);
    else holders.push(person);
  }
  const names = namingPeople(company);
  return (jobTitleId) => {
    const job = jobs.get(jobTitleId);
    if (job === undefined) return null;
    const holders = holdersOf.get(jobTitleId) ?? [];
    const able = holders.filter((person) => person.canAct);
    return {
      jobTitleId,
      name: job.name,
      isActive: job.status === 'active',
      holderCount: holders.length,
      ableCount: able.length,
      holders: [...able, ...holders.filter((person) => !person.canAct)]
        .slice(0, HOLDERS_NAMED)
        .flatMap(({ id }) => {
          const status = company.employees.get(id)?.status;
          return names.person(id).map((person) => ({
            employeeId: id,
            name: inBoth(person.name),
            branch: person.branch,
            hasActiveAccount: company.loginOf(id) !== null,
            isServing: status !== undefined && isServing(status),
          }));
        }),
    };
  };
};

const inBoth = (name: string): LocalizedString => ({ ar: name, en: name });

/** Every active title of the catalogue, by name: the officers picker. */
export const officerTitles = (company: ReportingCompany): StatusOfficerJobTitleDto[] => {
  const read = namingTitles(company);
  return company.chart.jobs
    .filter((job) => job.status === 'active')
    .flatMap((job) => read(job.id) ?? [])
    .sort((a, b) => a.name.ar.localeCompare(b.name.ar, 'ar'));
};
