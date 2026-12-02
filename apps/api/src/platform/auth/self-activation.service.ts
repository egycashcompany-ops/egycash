// «تفعيل الحساب» — an employee with no login proves who they are on the sign-in screen and is
// handed the one-time token that opens the "choose your password" page.
//
// The owner's ruling of 29 November: three fields (employee code, mobile, national ID), all three
// checked, and the password screen straight away rather than a code sent to the phone first. That
// choice was put to him with its cost stated — knowing the three IS the account — and taken
// deliberately. What follows is everything that makes it as narrow as that choice allows.
//
// WHAT STOPS THIS BEING A TAKEOVER TOOL, in order:
//
//  1. It can only ever CREATE a login, never replace one. `issueSelfActivationToken` refuses any
//     account that already has a password, because `POST /auth/activate` would accept the token
//     for an `active` account and let its holder choose a new password for somebody who already
//     had one. Without that refusal this route would own every account in the company, payroll
//     included. The owner's own wording draws the same line: «لو ملهوش حساب أصلاً».
//  2. The login it creates carries `employee-self-service` and nothing else — HR's
//     `ensureLoginFor` decides that, the same path an administrator's "create employee" uses.
//  3. Only a CURRENT employee resolves at all; somebody who has left does not.
//  4. One answer for every refusal but the phone, so no field can be confirmed by trying.
//  5. A budget of failed attempts per employee code, on top of the route's limits per address.
//
// THE ONE ANSWER THAT SAYS MORE. The owner asked that an employee whose mobile has changed be
// told so — «إما تُدخل الرقم المُسجل أو التوجة للموارد البشرية» — rather than refused blankly. That
// message confirms a code and national ID belong to a real employee, which is exactly the sort of
// thing points 4 exists to prevent, so it is spent from a budget: the first few wrong mobiles on
// one code get the helpful message, and after that the code answers like everything else until
// the window passes. The employee who mistyped their own number sees the message; somebody
// walking the code space does not get a confirmation oracle.
import { ErrorCodes, type SelfActivationResultDto } from '@ecms/contracts';
import { BusinessRuleError } from '../../shared/errors';
import { hashedKey, startCountedAttempt } from '../../infrastructure/redis/rate-limiter';
import { userService } from '../users';
import { resolveSelfActivation, type SelfActivationQuery } from './self-activation-identities';

/**
 * Failed attempts per employee code before the phone-mismatch message stops being shown.
 *
 * Five in fifteen minutes, matching the account lockout a wrong password already earns. It counts
 * FAILURES only (`startCountedAttempt` hands a successful attempt's slot back), so an employee who
 * activates on their second try has spent one slot, not two, and a whole office activating in the
 * same quarter hour never collides: the bucket is per employee code, not per address.
 */
const CODE_ATTEMPTS = { name: 'auth-self-activation-code', windowSeconds: 900, max: 5 };

const refused = (): BusinessRuleError =>
  new BusinessRuleError(
    'account activation could not be completed with these details',
    ErrorCodes.AUTH_SELF_ACTIVATION_REFUSED,
  );

/**
 * Verify, provision if needed, and return the setup token.
 *
 * Throws `AUTH_SELF_ACTIVATION_PHONE_MISMATCH` only for a code and national ID that matched while
 * the mobile did not, and only while that code still has attempts left. Everything else throws
 * `AUTH_SELF_ACTIVATION_REFUSED`, which says nothing about which part was wrong.
 */
export const selfActivate = async (
  query: SelfActivationQuery,
): Promise<SelfActivationResultDto> => {
  // Keyed on the code as typed-then-hashed: the bucket must not become a place to look up which
  // employee codes have been tried, and the code is a short sequential string.
  const attempt = await startCountedAttempt(CODE_ATTEMPTS, hashedKey(query.employeeCode.trim()));
  // Out of budget: the helpful message is withheld too, which is the point of the budget.
  if (!attempt.allowed) throw refused();

  try {
    const outcome = await resolveSelfActivation(query);
    if (outcome.kind === 'phoneMismatch') {
      throw new BusinessRuleError(
        'the mobile number registered for this employee is different',
        ErrorCodes.AUTH_SELF_ACTIVATION_PHONE_MISMATCH,
      );
    }
    if (outcome.kind === 'refused') throw refused();

    // The credential rule, and the reason this route cannot replace anybody's password.
    const issued = await userService.issueSelfActivationToken(outcome.userId);
    if (issued === null) throw refused();

    await attempt.settle(false);
    return { token: issued.token, expiresAt: issued.expiresAt.toISOString() };
  } catch (error) {
    // Every refusal — including the phone mismatch — spends a slot. A mismatch that cost nothing
    // would be an unlimited oracle for "does this code and national ID exist".
    await attempt.settle(true);
    throw error;
  }
};
