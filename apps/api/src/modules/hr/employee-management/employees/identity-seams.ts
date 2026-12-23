// HR side of the platform identity seams (frozen auth design 4.3 + §12): the platform cannot
// import HR, so employee-code login resolution and the userId → Employee-Code lookup (for
// credential messages) register here at module load. Registration is idempotent.
import { typedEmployeeCode } from '@ecms/contracts';
import {
  registerEmployeeCodeOfUser,
  registerEmployeeCodeResolver,
} from '../../../../platform/auth/identity-seams';
import { employeeRepository } from './employee.repository';

export const registerHrIdentitySeams = (): void => {
  registerEmployeeCodeResolver(async (typed) => {
    // As it was typed, then as it was meant: `102815` and «٠١٠٢٨١٥» are `0102815`. Not by the number
    // alone, which this page would lock a stranger's account over.
    const { code } = typedEmployeeCode(typed);
    const employee =
      (await employeeRepository.findByCodeSystem(typed)) ??
      (code === undefined || code === typed
        ? null
        : await employeeRepository.findByCodeSystem(code));
    return employee === null || employee.userId === null ? null : String(employee.userId);
  });
  registerEmployeeCodeOfUser(async (userId) => {
    const employee = await employeeRepository.findByUserIdSystem(userId);
    return employee?.code ?? null;
  });
};
