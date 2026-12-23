// HR side of the platform identity seams (frozen auth design 4.3 + §12): the platform cannot
// import HR, so employee-code login resolution and the userId → Employee-Code lookup (for
// credential messages) register here at module load. Registration is idempotent.
import { EMPLOYED_STATUSES } from '@ecms/contracts';
import {
  registerEmployeeCodeOfUser,
  registerEmployeeCodeResolver,
} from '../../../../platform/auth/identity-seams';
import { employeeRepository } from './employee.repository';

export const registerHrIdentitySeams = (): void => {
  registerEmployeeCodeResolver(async (typed) => {
    const named = await employeeRepository.findByTypedCodeSystem(typed);
    // A number two records hold is the one's who works here. Never a guess between two people.
    const working = named.filter(({ status }) =>
      (EMPLOYED_STATUSES as readonly string[]).includes(status),
    );
    const [employee, another] = named.length > 1 ? working : named;
    if (employee === undefined || another !== undefined) return null;
    return employee.userId === null ? null : String(employee.userId);
  });
  registerEmployeeCodeOfUser(async (userId) => {
    const employee = await employeeRepository.findByUserIdSystem(userId);
    return employee?.code ?? null;
  });
};
