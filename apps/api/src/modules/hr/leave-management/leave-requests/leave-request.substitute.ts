// «البديل» (leave design §17): who may be named to cover a regular or casual leave, and what a
// request carries once somebody is. Being named gives nobody a permission: it is a name on the
// request, and the request itself opened to them.
import { Types } from 'mongoose';
import {
  LEAVE_PENDING_STATUSES,
  type LeaveSubstituteCandidateDto,
  type LeaveSubstituteState,
} from '@ecms/contracts';
import { departmentRepository, jobTitleRepository } from '../../../../platform/organization';
import { employeeRepository, type EmployeeDoc } from '../../employee-management/employees';
import { type LeaveRequestDoc, type LeaveSubstitute } from './leave-request.model';
import { leaveRequestRepository } from './leave-request.repository';

/**
 * The colleagues who may cover an employee over [start, end]: employed and not suspended, with no
 * leave of their own on those days, asked for or taken. The employee chooses from their department in
 * their branch («من إدارته فى فرعه»). The manager names from the whole branch, the employee's own
 * department first: they are asked for a name exactly when the department has nobody to offer.
 *
 * An external person is on the register to be handed things: the company does not employ them, and
 * they have no login to answer with (`EMPLOYEE_ORIGINS`).
 */
export const substituteCandidates = async (
  employee: EmployeeDoc,
  span: { start: Date; end: Date },
  within: 'department' | 'branch',
): Promise<LeaveSubstituteCandidateDto[]> => {
  if (employee.branchId == null) return [];
  if (within === 'department' && employee.departmentId == null) return [];
  const colleagues = (
    await employeeRepository.listEmployedByPlacementSystem(
      [String(employee.branchId)],
      within === 'department' ? [String(employee.departmentId)] : [],
      'code status origin departmentId personal.fullNameAr employment.jobTitleId',
    )
  ).filter(
    (c) =>
      String(c._id) !== String(employee._id) &&
      c.status !== 'suspended' &&
      c.origin !== 'external',
  );
  const [away, jobs, departments] = await Promise.all([
    leaveRequestRepository.employeeIdsAway(
      colleagues.map((c) => c._id),
      span.start,
      span.end,
    ),
    jobTitleRepository.findByIdsSystem(colleagues.map((c) => String(c.employment.jobTitleId))),
    departmentRepository.findByIdsSystem(colleagues.map((c) => String(c.departmentId))),
  ]);
  const jobNames = new Map(jobs.map((job) => [String(job._id), job.name]));
  const departmentNames = new Map(departments.map((d) => [String(d._id), d.name]));
  const elsewhere = (c: EmployeeDoc): number =>
    String(c.departmentId) === String(employee.departmentId) ? 0 : 1;
  const nameOf = (c: EmployeeDoc): string => departmentNames.get(String(c.departmentId))?.ar ?? '';
  return colleagues
    .filter((c) => !away.has(String(c._id)))
    .sort(
      (a, b) =>
        elsewhere(a) - elsewhere(b) ||
        nameOf(a).localeCompare(nameOf(b), 'ar') ||
        a.personal.fullNameAr.localeCompare(b.personal.fullNameAr, 'ar'),
    )
    .map((c) => ({
      employeeId: String(c._id),
      code: c.code,
      name: c.personal.fullNameAr,
      jobTitle: jobNames.get(String(c.employment.jobTitleId)) ?? null,
      department: departmentNames.get(String(c.departmentId)) ?? null,
    }));
};

/** Asked for one, and nobody was named: nobody is available, or HR filed it without one. */
export const missingSubstitute = (): LeaveSubstitute => ({
  state: 'missing',
  employeeId: null,
  employeeCode: null,
  employeeName: null,
  comment: null,
  answeredAt: null,
});

export const namedSubstitute = (
  colleague: LeaveSubstituteCandidateDto,
  state: Extract<LeaveSubstituteState, 'pending' | 'assigned'>,
): LeaveSubstitute => ({
  ...missingSubstitute(),
  state,
  employeeId: new Types.ObjectId(colleague.employeeId),
  employeeCode: colleague.code,
  employeeName: colleague.name,
});

/** Whether somebody is expected to cover: named, and has not refused. */
export const coversLeave = (substitute: LeaveSubstitute | null | undefined): boolean =>
  substitute != null && substitute.employeeId !== null && substitute.state !== 'declined';

/** What the audit trail calls a substitute: their code, and where it stands. */
export const substituteLabel = (substitute: LeaveSubstitute | null | undefined): string | null =>
  substitute == null
    ? null
    : substitute.employeeCode === null
      ? substitute.state
      : `${substitute.employeeCode} (${substitute.state})`;

/** Whether the request still waits for this substitute's own answer. */
export const awaitsSubstitute = (request: LeaveRequestDoc): boolean =>
  request.substitute?.state === 'pending' &&
  (LEAVE_PENDING_STATUSES as readonly string[]).includes(request.status);
