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
import { type ReportingBox, type ReportingSnapshot } from './reporting-tree';

export interface ReportingCompany {
  chart: ChartInput;
  /** Every box, named, by place id. */
  boxes: ReadonlyMap<string, OrgChartBoxDto>;
  /** Every employed person, by employee id. */
  employees: ReadonlyMap<string, ReportingEmployeeFacts>;
  /** The employee a login belongs to, or null: a system account, or somebody who has left. */
  employeeOfLogin: (userId: string) => string | null;
  snapshot: ReportingSnapshot;
}

/** The chart's boxes as the resolver reads them. */
export const reportingBoxes = (chart: ChartInput): ReportingBox[] =>
  chart.places.map((place) => ({
    id: place.id,
    jobTitleId: place.jobTitleId,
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

  return {
    chart,
    boxes: boxesOf(chart, index),
    employees,
    employeeOfLogin,
    snapshot: {
      boxes: reportingBoxes(chart),
      people: [...employees].map(([id, employee]) => {
        const entries = entriesOf(
          String(employee.departmentId),
          employee.sectionId == null ? null : String(employee.sectionId),
        );
        const { jobTitleId, managerId } = employee.employment;
        return {
          id,
          code: employee.code,
          jobTitleId: jobTitleId == null ? null : String(jobTitleId),
          departmentCatalogId: entries?.departmentCatalogId ?? null,
          sectionCatalogId: entries?.sectionCatalogId ?? null,
          hasSection: employee.sectionId != null,
          branchId: currentOperatingBranch(employee),
          canAct: isServing(employee.status) && logins.has(id),
          // «تبعية خاصة» is stored from PR 3 of the design on.
          personalManagerId: null,
          fileManagerId: managerId == null ? null : employeeOfLogin(String(managerId)),
        };
      }),
    },
  };
};
