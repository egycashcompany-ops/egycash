// What the reporting lines are worked out from, read in one go: the chart, every employed person and
// the logins that can act today. `reporting-tree.ts` decides; this only reads and translates.
//
// The whole company, whoever asks: a line is the company's rule, and the answer for one person can
// climb through people the reader's own grant does not cover.
import { type OrgChartBoxDto } from '@ecms/contracts';
import {
  boxesOf,
  indexOrgChart,
  loadOrgChart,
  placementEntries,
  type ChartInput,
} from '../../../platform/organization';
import { userService } from '../../../platform/users';
import {
  employeeRepository,
  type ReportingEmployeeFacts,
} from '../employee-management/employees/employee.repository';
import { currentOperatingBranch } from '../shared/operating-branch';
import { isServing } from '../shared/serving';
import { type ReportingBox, type ReportingPerson, type ReportingSnapshot } from './reporting-tree';

export interface ReportingCompany {
  chart: ChartInput;
  /** Every box, named, by place id. */
  boxes: ReadonlyMap<string, OrgChartBoxDto>;
  /** Every employed person, by employee id. */
  employees: ReadonlyMap<string, ReportingEmployeeFacts>;
  /** The chart's entries for a department row and a section row; null off the company list. */
  entriesOf: ReturnType<typeof placementEntries>;
  /** The employee a login belongs to, or null: a system account, or somebody who has left. */
  employeeOfLogin: (userId: string) => string | null;
  /** An employee's active login, or null. */
  loginOf: (employeeId: string) => string | null;
  /** The employee the manager on somebody's own file is, or null. */
  fileManagerOf: (employeeId: string) => string | null;
  snapshot: ReportingSnapshot;
}

/** The chart's boxes as the resolver reads them. */
export const reportingBoxes = (chart: ChartInput): ReportingBox[] =>
  chart.places.map((place) => ({
    id: place.id,
    jobTitleId: place.jobTitleId,
    structure: place.structure,
    departmentCatalogId: place.departmentCatalogId,
    sectionCatalogId: place.sectionCatalogId,
    line: place.reporting,
  }));

/** `given` is a chart already read, by the transaction that is about to change it. */
export const loadReportingCompany = async (given?: ChartInput): Promise<ReportingCompany> => {
  const [chart, facts, logins] = await Promise.all([
    given ?? loadOrgChart(),
    employeeRepository.findForReportingSystem(),
    userService.activeEmployeeLogins(),
  ]);
  const index = indexOrgChart(chart);
  const entriesOf = placementEntries(index);
  const employees = new Map(facts.map((employee) => [String(employee._id), employee]));

  // Both ends of the link: the file's own `userId`, and the account's `employeeId`.
  const byLogin = new Map<string, string>();
  for (const [id, employee] of employees) {
    if (employee.userId != null) byLogin.set(String(employee.userId), id);
  }
  for (const [employeeId, userId] of logins) {
    if (employees.has(employeeId)) byLogin.set(userId, employeeId);
  }
  const employeeOfLogin = (userId: string): string | null =>
    byLogin.get(userId.toLowerCase()) ?? null;

  const fileManagerOf = (employeeId: string): string | null => {
    const managerId = employees.get(employeeId)?.employment.managerId;
    return managerId == null ? null : employeeOfLogin(String(managerId));
  };

  return {
    chart,
    boxes: boxesOf(chart, index),
    employees,
    entriesOf,
    employeeOfLogin,
    loginOf: (employeeId) => logins.get(employeeId) ?? null,
    fileManagerOf,
    snapshot: {
      headOfficeBranchId: chart.headOfficeBranchId,
      boxes: reportingBoxes(chart),
      people: [...employees].map(([id, employee]) => {
        const entries = entriesOf(
          String(employee.departmentId),
          employee.sectionId == null ? null : String(employee.sectionId),
        );
        const { jobTitleId, personalManagerId } = employee.employment;
        return {
          id,
          code: employee.code,
          jobTitleId: jobTitleId == null ? null : String(jobTitleId),
          departmentCatalogId: entries?.departmentCatalogId ?? null,
          sectionCatalogId: entries?.sectionCatalogId ?? null,
          hasSection: employee.sectionId != null,
          branchId: currentOperatingBranch(employee),
          canAct: isServing(employee.status) && logins.has(id),
          personalManagerId: personalManagerId == null ? null : String(personalManagerId),
          fileManagerId: fileManagerOf(id),
        };
      }),
    },
  };
};

/** The company with some people's managers named otherwise. */
export const withPeople = (
  { snapshot }: Pick<ReportingCompany, 'snapshot'>,
  change: (person: ReportingPerson) => Partial<ReportingPerson>,
): ReportingSnapshot => ({
  ...snapshot,
  people: snapshot.people.map((person) => ({ ...person, ...change(person) })),
});

/** Where somebody is placed: their job, their department and section rows, the branch they work in. */
export interface EmployeePlace {
  jobTitleId: string;
  departmentId: string;
  sectionId: string | null;
  branchId: string;
}

/**
 * The company with one employee placed elsewhere — or, for null, gone. Their own personal line was about
 * the place they leave (E-8): it ends as the action ends it, the file's manager with it where it is the
 * same person, unless the action names `manager` for them.
 */
export const withEmployeeAt = (
  company: ReportingCompany,
  employeeId: string,
  place: EmployeePlace | null,
  manager: string | null = null,
): ReportingSnapshot => {
  const { snapshot } = company;
  const { people } = snapshot;
  if (place === null) {
    return { ...snapshot, people: people.filter((person) => person.id !== employeeId) };
  }
  const entries = company.entriesOf(place.departmentId, place.sectionId);
  return {
    ...snapshot,
    people: people.map((person) =>
      person.id === employeeId
        ? {
            ...person,
            jobTitleId: place.jobTitleId,
            departmentCatalogId: entries?.departmentCatalogId ?? null,
            sectionCatalogId: entries?.sectionCatalogId ?? null,
            hasSection: place.sectionId !== null,
            branchId: place.branchId,
            personalManagerId: manager,
            fileManagerId:
              manager ??
              (person.fileManagerId === person.personalManagerId ? null : person.fileManagerId),
          }
        : person,
    ),
  };
};
