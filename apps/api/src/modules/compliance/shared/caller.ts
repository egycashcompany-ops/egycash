// Which employee is asking (design §4.2). A folder names employees, and a request carries a login,
// so every reader check first asks whose login it is — once per request: a page of folders and the
// files inside one ask the same question many times.
import { type AuthContext } from '../../../shared/types';
import { compliancePeopleService } from '../people/people.service';

const asked = new WeakMap<AuthContext, Promise<string | null>>();

/** The employee the caller's login belongs to, or null for an account that is nobody's. */
export const callerEmployeeId = (ctx: AuthContext): Promise<string | null> => {
  const known = asked.get(ctx);
  if (known !== undefined) return known;
  const answer = compliancePeopleService.employeeOfLogin(ctx.userId);
  asked.set(ctx, answer);
  return answer;
};
