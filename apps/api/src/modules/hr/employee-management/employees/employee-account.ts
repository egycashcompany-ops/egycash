// Whether an employee has a login, and whether they activated it (owner, 2026-12-28: «ليه حساب ومفعل
// ولا لأ»). One answer for the two screens that say it: the employees list, and «الحسابات والبصمة».
//
// `employee.userId` alone does not answer it. Deleting a login can leave the id behind, naming a row
// nothing returns (`login-link-repair.spec.ts`), so the login itself is read, and an id that finds
// none is an employee without one.
import { type EmployeeAccountDto } from '@ecms/contracts';
import { userService, type AccountFacts } from '../../../../platform/users';
import { type EmployeeDoc } from './employee.model';

export const employeeAccountOf = (login: AccountFacts | null | undefined): EmployeeAccountDto =>
  login == null
    ? { state: 'noAccount', accountStatus: null }
    : {
        state: login.activated ? 'activated' : 'notActivated',
        accountStatus: login.accountStatus,
      };

export interface AccountLookup {
  for(doc: Pick<EmployeeDoc, 'userId'>): EmployeeAccountDto;
}

/** The logins of a whole page in one read. */
export const resolveAccounts = async (
  docs: readonly Pick<EmployeeDoc, 'userId'>[],
): Promise<AccountLookup> => {
  const logins = await userService.accountFactsAmong(
    docs.flatMap(({ userId }) => (userId == null ? [] : [String(userId)])),
  );
  return { for: ({ userId }) => employeeAccountOf(logins.get(String(userId))) };
};
