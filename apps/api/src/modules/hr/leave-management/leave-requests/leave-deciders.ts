// Who decides an employee's leave (P-ORG-4 §4.6, §4.7): the officers of a group that covers their leave,
// when one does; otherwise their manager, as the reporting lines say. Every leave question about «the
// manager» is asked here, and nowhere else: the first step, who may decide, open, attach or return,
// the inbox and every notice.
//
// THE SEAM. The groups belong to attendance, which reads this module; so attendance hands its answer in
// at start-up (`setLeaveCoverage`) and nothing here knows of groups.
import { type EmployeeDoc } from '../../employee-management/employees';
import { employeeRepository } from '../../employee-management/employees/employee.repository';
import { loadReportingRoutes } from '../../reporting-lines';

/** The people who stand instead of the manager. */
export interface LeaveCoverage {
  /** The logins that decide this employee's leave; null when nobody stands instead of the manager. */
  deciders: (employeeId: string) => string[] | null;
  /** The employees this login decides for in the manager's stead. */
  decidedBy: (userId: string) => string[];
  /** Everybody whose leave is taken from their manager. */
  covered: ReadonlySet<string>;
}

let coverage: () => Promise<LeaveCoverage | null> = () => Promise.resolve(null);

/** Registered at module load (`hr.module.ts`). */
export const setLeaveCoverage = (load: () => Promise<LeaveCoverage | null>): void => {
  coverage = load;
};

export interface LeaveDeciders {
  /** The logins that decide this employee's leave now. None means HR. */
  of: (employee: Pick<EmployeeDoc, '_id' | 'employment'>) => string[];
  /** The employed people whose leave this login decides now. */
  decidedBy: (userId: string) => Promise<string[]>;
}

/** Read once per request, or once per job. */
export const loadLeaveDeciders = async (): Promise<LeaveDeciders> => {
  const [routes, standing] = await Promise.all([loadReportingRoutes(), coverage()]);
  return {
    of: (employee) => standing?.deciders(String(employee._id)) ?? routes.deciders(employee),
    decidedBy: async (userId) => {
      const byLine = await employeeRepository.employedIdsWhere(routes.decidedBy(userId));
      if (standing === null) return byLine;
      const kept = byLine.filter((id) => !standing.covered.has(id));
      return [...new Set([...standing.decidedBy(userId), ...kept])];
    },
  };
};
