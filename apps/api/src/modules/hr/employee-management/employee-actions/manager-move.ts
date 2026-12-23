// Which personnel actions concern the people under an employee, and what each says about them
// (P-ORG-4 §4.5). PURE: the payload and the record in, the new place and the answer out.
import { EMPLOYEE_EXIT_TYPES } from '@ecms/contracts';
import { currentOperatingBranch } from '../../shared/operating-branch';
import { type EmployeePlace, type ReportsChoice } from '../../reporting-lines';
import { type EmployeeDoc } from '../employees';

type Payload = Readonly<Record<string, unknown>>;

const LEAVES: ReadonlySet<string> = new Set<string>([...EMPLOYEE_EXIT_TYPES, 'probationFail']);
const MOVES: ReadonlySet<string> = new Set(['promotion', 'transfer', 'operatingBranchChange']);

/** Can this action take somebody away from the people under them? */
export const concernsReports = (type: string): boolean => LEAVES.has(type) || MOVES.has(type);

/** May it end the employee's own personal line? A move does; an exit leaves nothing to answer to. */
export const movesEmployee = (type: string): boolean => MOVES.has(type);

type Placed = Pick<
  EmployeeDoc,
  'employment' | 'branchId' | 'departmentId' | 'sectionId' | 'operatingBranchId'
>;

const text = (value: unknown): string => String(value);

export const placeOf = (employee: Placed): EmployeePlace => ({
  jobTitleId: text(employee.employment.jobTitleId),
  departmentId: text(employee.departmentId),
  sectionId: employee.sectionId === null ? null : text(employee.sectionId),
  branchId: currentOperatingBranch(employee),
});

export const samePlace = (a: EmployeePlace, b: EmployeePlace): boolean =>
  a.jobTitleId === b.jobTitleId &&
  a.departmentId === b.departmentId &&
  a.sectionId === b.sectionId &&
  a.branchId === b.branchId;

/**
 * Where the action would put the employee today: null when they leave. By the rules it is applied
 * by: a transfer to another department drops the section it does not name, and a new appointment
 * branch ends a secondment.
 */
export const placeAfter = (
  employee: Placed,
  type: string,
  input: Payload,
): EmployeePlace | null => {
  if (LEAVES.has(type)) return null;
  const now = placeOf(employee);
  const jobTitleId = input['jobTitleId'] === undefined ? now.jobTitleId : text(input['jobTitleId']);
  if (type === 'promotion') return { ...now, jobTitleId };
  if (type === 'operatingBranchChange') {
    return { ...now, branchId: text(input['operatingBranchId'] ?? employee.branchId) };
  }
  const branchId = input['branchId'] === undefined ? null : text(input['branchId']);
  const departmentId =
    input['departmentId'] === undefined ? now.departmentId : text(input['departmentId']);
  const sectionId =
    input['sectionId'] === undefined
      ? departmentId === now.departmentId
        ? now.sectionId
        : null
      : input['sectionId'] === null
        ? null
        : text(input['sectionId']);
  return {
    jobTitleId,
    departmentId,
    sectionId,
    branchId: branchId === null || branchId === text(employee.branchId) ? now.branchId : branchId,
  };
};

/** The answer the action carries, the exit's older shape included; null when it carries none. */
export const reportsChoiceOf = (input: Payload): ReportsChoice | null => {
  const reports = input['reports'] as
    { follow: true } | { toEmployeeId: string } | { leaveVacant: true } | undefined;
  if (reports !== undefined) {
    if ('follow' in reports) return { kind: 'follow' };
    return 'toEmployeeId' in reports
      ? { kind: 'employee', employeeId: reports.toEmployeeId.toLowerCase() }
      : { kind: 'vacant' };
  }
  const older = input['directReports'] as
    { reassignToEmployeeId: string } | { leaveUnassigned: true } | undefined;
  if (older === undefined) return null;
  return 'reassignToEmployeeId' in older
    ? { kind: 'employee', employeeId: older.reassignToEmployeeId.toLowerCase() }
    : { kind: 'vacant' };
};
