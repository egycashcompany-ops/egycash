// Who an employee's requests go to — the one place their readers ask (P-ORG-4 §4.6): leave, punch
// corrections, reviews, hiring notices, notification rules and every filter by «المدير المباشر».
//
// THE SWITCH (`hr.reporting.linesActive`, E-1). While it is OFF the answer is the login on the
// employee's own file, as it was before the chart had lines: a suspended manager still receives,
// nobody is climbed to, and nothing more is read. While it is ON the chart answers, and everybody who
// can act at the nearest level receives.
//
// Loaded once per request, or once per job, and asked as often as it needs.
import { Types, type QueryFilter } from 'mongoose';
import { logger } from '../../../infrastructure/logging/logger';
import { type EmployeeDoc } from '../employee-management/employees/employee.model';
import { loadReportingCompany, type ReportingCompany } from './reporting-snapshot';
import { linesActive } from './reporting.settings';
import { resolveReporting, type ReportingTree } from './reporting-tree';

/** What an answer is worked out from: the employee, and the manager on their file. */
export type Routed = Pick<EmployeeDoc, '_id'> & {
  employment: Pick<EmployeeDoc['employment'], 'managerId'>;
};

export interface ReportingRoutes {
  /** The logins that decide this employee's requests now. None means HR. */
  deciders: (employee: Routed) => string[];
  /** The logins of their direct managers, for what a manager is only told. */
  managers: (employee: Routed) => string[];
  /** The employees whose requests this login decides. */
  decidedBy: (userId: string) => QueryFilter<EmployeeDoc>;
  /** The employees whose direct manager is any of these logins: «المدير المباشر» as a filter. */
  managedBy: (userIds: readonly string[]) => QueryFilter<EmployeeDoc>;
  /** One employee's direct reports, or null when nobody can answer to them. */
  reportsOf: (manager: Pick<EmployeeDoc, '_id' | 'userId'>) => QueryFilter<EmployeeDoc> | null;
}

const oids = (ids: readonly string[]): Types.ObjectId[] => ids.map((id) => new Types.ObjectId(id));

const onFile = (userIds: readonly string[]): QueryFilter<EmployeeDoc> => ({
  'employment.managerId': { $in: oids(userIds) },
});

/** By the file, as before the chart had lines. */
const byFile: ReportingRoutes = {
  deciders: ({ employment }) =>
    employment.managerId == null ? [] : [String(employment.managerId)],
  managers: ({ employment }) =>
    employment.managerId == null ? [] : [String(employment.managerId)],
  decidedBy: (userId) => onFile([userId]),
  managedBy: onFile,
  reportsOf: ({ userId }) => (userId == null ? null : onFile([String(userId)])),
};

/** By the lines, out of a company already read. */
const byLines = (company: ReportingCompany, tree: ReportingTree): ReportingRoutes => {
  const { employeeOfLogin, loginOf } = company;
  const logins = (employeeIds: readonly string[] | undefined): string[] =>
    (employeeIds ?? []).flatMap((id) => loginOf(id) ?? []);
  const among = (employeeIds: readonly string[]): QueryFilter<EmployeeDoc> => ({
    _id: { $in: oids(employeeIds) },
  });
  return {
    deciders: ({ _id }) => logins(tree.answerFor(String(_id))?.deciders),
    managers: ({ _id }) => logins(tree.answerFor(String(_id))?.direct),
    decidedBy: (userId) => {
      const decider = employeeOfLogin(userId);
      return among(decider === null ? [] : tree.decidedBy(decider));
    },
    managedBy: (userIds) =>
      among([
        ...new Set(
          userIds.flatMap((userId) => {
            const manager = employeeOfLogin(userId);
            return manager === null ? [] : tree.directReportsOf(manager);
          }),
        ),
      ]),
    reportsOf: ({ _id }) => among(tree.directReportsOf(String(_id))),
  };
};

export const loadReportingRoutes = async (): Promise<ReportingRoutes> => {
  if (!(await linesActive())) return byFile;
  const company = await loadReportingCompany();
  return byLines(company, resolveReporting(company.snapshot));
};

/** The company read once for a reader that needs its people too, whether or not the lines are in use. */
export interface ReportingReading {
  company: ReportingCompany;
  routes: ReportingRoutes;
  /** Who decides an employee's requests by the lines, as EMPLOYEES; nobody while they are not in use. */
  decidersByLine: (employeeId: string) => readonly string[];
}

export const loadReporting = async (): Promise<ReportingReading> => {
  const [active, company] = await Promise.all([linesActive(), loadReportingCompany()]);
  if (!active) return { company, routes: byFile, decidersByLine: () => [] };
  const tree = resolveReporting(company.snapshot);
  return {
    company,
    routes: byLines(company, tree),
    decidersByLine: (employeeId) => tree.answerFor(employeeId)?.deciders ?? [],
  };
};

/**
 * The direct managers' logins for a notice about something already done. A courtesy never fails the
 * act it reports: when the managers cannot be read, the notice goes to the others it names.
 */
export const managersToTell = async (employee: Routed): Promise<string[]> => {
  try {
    return (await loadReportingRoutes()).managers(employee);
  } catch (err) {
    logger.warn({ err, employeeId: String(employee._id) }, 'the managers to tell were not read');
    return [];
  }
};

/** The same people as EMPLOYEES, for what names an employee and not a login: a review's evaluator. */
export interface ManagerFinder {
  /** The first direct manager who can act, or null. */
  managerOf: (employeeId: string) => string | null;
  employeeOfLogin: (userId: string) => string | null;
}

export const loadManagerFinder = async (): Promise<ManagerFinder> => {
  const [active, company] = await Promise.all([linesActive(), loadReportingCompany()]);
  const { snapshot, employeeOfLogin, fileManagerOf } = company;
  if (!active) return { managerOf: fileManagerOf, employeeOfLogin };
  const tree = resolveReporting(snapshot);
  const able = new Set(snapshot.people.flatMap(({ id, canAct }) => (canAct ? [id] : [])));
  return {
    managerOf: (employeeId) =>
      tree.answerFor(employeeId)?.direct.find((id) => able.has(id)) ?? null,
    employeeOfLogin,
  };
};
