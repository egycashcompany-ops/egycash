// Ending personal lines, so the chart answers for these people again: a whole box's, «إعادتهم إلى الشجرة»,
// or the ones a job left behind and takes back (P-ORG-4 §4.5). The file's manager goes with a line that
// was written beside it, and each person has the change in their own trail.
import { HrEmployeeEvents } from '@ecms/contracts';
import { auditService } from '../../../platform/audit';
import { emit } from '../../../platform/kernel/event-bus';
import { employeeRepository } from '../employee-management/employees/employee.repository';
import { withPeople, type ReportingCompany } from './reporting-snapshot';
import { judgeAuthorOf } from './self-appointment';

/** Answers how many had a line to end. Refused when it would put somebody under the caller (E-2). */
export const endPersonalLines = async (
  company: ReportingCompany,
  employeeIds: readonly string[],
  by: string,
): Promise<number> => {
  const named = employeeIds.flatMap((id) => {
    const line = company.employees.get(id)?.employment.personalManagerId;
    if (line == null) return [];
    const managerId = String(line);
    return [{ id, managerId, onFile: company.fileManagerOf(id) === managerId }];
  });
  const ending = new Map(named.map((line) => [line.id, line]));
  // The line may be what kept the caller from managing somebody.
  judgeAuthorOf(
    company,
    withPeople(company, ({ id }) => {
      const line = ending.get(id);
      if (line === undefined) return {};
      return { personalManagerId: null, ...(line.onFile ? { fileManagerId: null } : {}) };
    }),
    by,
  );
  await employeeRepository.setManagerLines(
    named.map(({ id, onFile }) => ({
      employeeId: id,
      personalManagerId: null,
      ...(onFile ? { managerId: null } : {}),
    })),
    by,
  );
  await auditService.recordMany(
    named.map(({ id, managerId, onFile }) => ({
      entityRef: { moduleId: 'hr', entityType: 'employee', entityId: id },
      action: 'update' as const,
      changes: (onFile
        ? ['employment.personalManagerId', 'employment.managerId']
        : ['employment.personalManagerId']
      ).map((field) => ({
        field,
        old: company.employees.get(managerId)?.code ?? null,
        new: null,
      })),
    })),
  );
  if (named.length > 0) await emit(HrEmployeeEvents.ManagerLinesChanged, { actorId: by });
  return named.length;
};
