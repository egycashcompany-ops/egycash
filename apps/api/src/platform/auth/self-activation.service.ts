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
//  4. One answer for a wrong code, a wrong national ID and somebody who has left, so neither field
//     can be confirmed by trying.
//  5. A budget of failed attempts per employee, however the code is spelled (`employeeCodeKey`), on
//     top of the route's limits per address.
//
// THE TWO ANSWERS THAT SAY MORE. The owner asked that an employee whose mobile has changed be
// told so — «إما تُدخل الرقم المُسجل أو التوجة للموارد البشرية» — rather than refused blankly. That
// message confirms a code and national ID belong to a real employee, which is exactly the sort of
// thing points 4 exists to prevent, so it is spent from a budget: the first few wrong mobiles on
// one code get the helpful message, and after that every attempt on the code is told to wait. The
// employee who mistyped their own number sees the message; somebody walking the code space does
// not get a confirmation oracle.
//
// And somebody who gave all three right for an account that already has a password is told to sign
// in with it. It confirms nothing new: they proved all three, and the sign-in page already answers
// differently for an account that is activated and one that is not.
//
// «Wait» is an answer of its own because the flat refusal in its place told an employee whose
// details were right that they were wrong, for a quarter of an hour. It depends on nothing but the
// number of attempts, for a code that exists and one that does not alike.
import { employeeCodeKey, ErrorCodes, type SelfActivationResultDto } from '@ecms/contracts';
import { BusinessRuleError, RateLimitedError } from '../../shared/errors';
import { logger } from '../../infrastructure/logging/logger';
import { hashedKey, startCountedAttempt } from '../../infrastructure/redis/rate-limiter';
import { userService } from '../users';
import {
  resolveSelfActivation,
  type SelfActivationQuery,
  type SelfActivationRefusal,
} from './self-activation-identities';

/**
 * Failed attempts per employee before every further one is told to wait.
 *
 * Five in fifteen minutes, matching the account lockout a wrong password already earns. It counts
 * FAILURES only (`startCountedAttempt` hands a successful attempt's slot back), so an employee who
 * activates on their second try has spent one slot, not two, and a whole office activating in the
 * same quarter hour never collides: the bucket is per employee code, not per address.
 */
const CODE_ATTEMPTS = { name: 'auth-self-activation-code', windowSeconds: 900, max: 5 };

/** The one answer, with its reason in the log only. Nothing typed goes there, and no name. */
const refused = (why: SelfActivationRefusal): BusinessRuleError => {
  logger.info({ why }, 'self-activation refused');
  return new BusinessRuleError(
    'account activation could not be completed with these details',
    ErrorCodes.AUTH_SELF_ACTIVATION_REFUSED,
  );
};

/**
 * Verify, provision if needed, and return the setup token.
 *
 * Throws `AUTH_SELF_ACTIVATION_PHONE_MISMATCH` only for a code and national ID that matched while
 * the mobile did not, `AUTH_SELF_ACTIVATION_ALREADY_ACTIVE` only when all three matched, and
 * `RATE_LIMITED` once the attempts on that code are spent. Everything else throws
 * `AUTH_SELF_ACTIVATION_REFUSED`, which says nothing about which part was wrong.
 */
export const selfActivate = async (
  query: SelfActivationQuery,
): Promise<SelfActivationResultDto> => {
  // Keyed on the code as typed-then-hashed: the bucket must not become a place to look up which
  // employee codes have been tried, and the code is a short sequential string.
  const attempt = await startCountedAttempt(
    CODE_ATTEMPTS,
    hashedKey(employeeCodeKey(query.employeeCode)),
  );
  // Out of budget: the helpful message is withheld too, which is the point of the budget.
  if (!attempt.allowed) throw new RateLimitedError(attempt.retryAfter);

  try {
    const outcome = await resolveSelfActivation(query);
    if (outcome.kind === 'phoneMismatch') {
      throw new BusinessRuleError(
        'the mobile number registered for this employee is different',
        ErrorCodes.AUTH_SELF_ACTIVATION_PHONE_MISMATCH,
      );
    }
    if (outcome.kind === 'refused') throw refused(outcome.why);

    // The credential rule, and the reason this route cannot replace anybody's password.
    const issued = await userService.issueSelfActivationToken(outcome.userId);
    if (issued === 'alreadyActivated') {
      // Not a failed guess: all three matched. Counted, it would soon tell them to wait for nothing.
      await attempt.settle(false);
      throw new BusinessRuleError(
        'this account is already activated',
        ErrorCodes.AUTH_SELF_ACTIVATION_ALREADY_ACTIVE,
      );
    }
    if (issued === null) throw refused('accountRetired');

    await attempt.settle(false);
    return { token: issued.token, expiresAt: issued.expiresAt.toISOString() };
  } catch (error) {
    // Every refusal of what was typed, the phone mismatch included, spends a slot. A mismatch that cost nothing
    // would be an unlimited oracle for "does this code and national ID exist".
    await attempt.settle(true);
    throw error;
  }
};
