// Whether an employee has a login, and whether they activated it (owner, 2026-12-28: «ليه حساب ومفعل
// ولا لأ»). One answer for the two screens that say it: the employees list, and «الحسابات والبصمة».
//
// `employee.userId` alone does not answer it. Deleting a login can leave the id behind, naming a row
// nothing returns (`login-link-repair.spec.ts`), so the login itself is read, and an id that finds
// none is an employee without one.
import { Types, type QueryFilter } from 'mongoose';
import {
  EMPLOYEE_ACCOUNT_STATES,
  type EmployeeAccountDto,
  type EmployeeAccountState,
  type ListEmployeesQuery,
} from '@ecms/contracts';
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

type AccountQuery = Pick<ListEmployeesQuery, 'account' | 'activation'>;

/** The states the list's two filters leave together. */
export const accountStatesAsked = ({ account, activation }: AccountQuery): EmployeeAccountState[] =>
  EMPLOYEE_ACCOUNT_STATES.filter(
    (state) =>
      (account === undefined ||
        account.includes(state === 'noAccount' ? 'noAccount' : 'hasAccount')) &&
      (activation === undefined || (state !== 'noAccount' && activation.includes(state))),
  );

/**
 * The employees the two filters ask for, as a clause of the list's own query, so its count and its
 * pages stay the server's. Undefined when they leave everybody.
 *
 * Somebody without an account is somebody no live login is found for, as in `employeeAccountOf`. So
 * when they are asked for, the clause names the logins to leave OUT, and an id left behind by a
 * deleted login stays in.
 */
export const accountClause = async (
  query: AccountQuery,
): Promise<QueryFilter<EmployeeDoc> | undefined> => {
  const asked = accountStatesAsked(query);
  if (asked.length === EMPLOYEE_ACCOUNT_STATES.length) return undefined;
  const logins = await userService.loginIdsByActivation();
  const withNone = asked.includes('noAccount');
  const ids = (['activated', 'notActivated'] as const)
    .filter((state) => asked.includes(state) !== withNone)
    .flatMap((state) => logins[state])
    .map((id) => new Types.ObjectId(id));
  return { userId: withNone ? { $nin: ids } : { $in: ids } };
};
