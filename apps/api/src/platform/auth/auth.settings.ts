// Auth-owned configurable values, declared into the settings registry at boot
// (Platform Core §1: password policy is settings-driven).
import { z } from 'zod';
import { SettingKeys, UsernameSchema, integer, zod3Issues, zod3Number } from '@ecms/contracts';
import { declareSetting } from '../settings';

/**
 * The inactivity window, in minutes: a session nobody has used for this long is closed at its next
 * renewal (`auth.service.ts`, `refresh`; ADR-039).
 *
 * Changing it is safe while screens are open. A renewal is judged by the longer of the current
 * value and the one that session's screen was last told (`sessions.idleMinutesTold`), so a lowered
 * value never closes a session before its screen has counted down to the number it showed.
 *
 * THE FLOOR IS TEN. A working browser renews every half window, but never less often than every
 * five minutes (`RENEW_AT_MOST_EVERY_MS`, web `idle-session.ts`). At ten or more, every allowed
 * window renews on that same five-minute cadence, and the server's clock for a person at work is
 * never more than half the window old. It is also the old default; below it the one-minute warning
 * would be a large part of the window. A web test holds the floor to the cadence.
 *
 * NO OFF SWITCH. The deployment variable this replaced took `0` to switch the control off; a
 * settings page is reachable by every holder of `setting.edit`, and the rule is a security control,
 * like the lockout, whose floor is likewise above zero. 1440 minutes (a day) is the ceiling.
 */
export const SESSION_IDLE_MINUTES = { min: 10, max: 24 * 60, default: 30 } as const;

/**
 * At most this many pilot accounts (`auth.offline.pilotAccounts`, OM10 as built): the owner's own
 * test accounts for the phone QA, not a way to roll the mode out by hand.
 */
export const OFFLINE_PILOT_ACCOUNTS_MAX = 20;

/**
 * The pilot accounts: trimmed usernames by the account rules (`UsernameSchema`), at most
 * `OFFLINE_PILOT_ACCOUNTS_MAX`, and none twice. Usernames are stored lowercase and compared without
 * regard to case (`offline-grant.service.ts`, `isSwitchedOnFor`), so «Ali» and «ali» are one
 * account, and the list refuses them together rather than keeping a second spelling that changes
 * nothing.
 *
 * Every refusal of an entry names that entry: the settings page shows only the first refusal
 * (`settings.service.ts` `set`), and in a list of twenty the rule alone would not say which one
 * broke it. So the username rules are applied entry by entry in the refinement, not as the element
 * type, whose own refusal would carry only the rule. The refinement keeps the declared type an
 * array (`settings.service.ts` `typeOf`), so the settings screen edits it as a comma-separated
 * list.
 */
const OfflinePilotAccountsSchema = z
  .array(z.string().trim())
  .max(OFFLINE_PILOT_ACCOUNTS_MAX)
  .superRefine((usernames, ctx) => {
    const seen = new Set<string>();
    usernames.forEach((username, index) => {
      const verdict = UsernameSchema.safeParse(username);
      if (!verdict.success) {
        const rule = zod3Issues(verdict.error.issues)[0]?.message ?? 'not a username';
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [index],
          message: `"${username}" is not a username (${rule})`,
        });
        return;
      }
      const folded = verdict.data.toLowerCase();
      if (seen.has(folded)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [index],
          message: `"${username}" is listed twice (usernames are compared without regard to case)`,
        });
      }
      seen.add(folded);
    });
  });

export const registerAuthSettings = (): void => {
  declareSetting({
    key: SettingKeys.PasswordMinLength,
    description: 'Minimum password length',
    schema: zod3Number().check(integer()).min(8).max(64),
    defaultValue: 10,
    allowedScopes: ['organization'],
  });
  declareSetting({
    key: SettingKeys.PasswordRequireComplexity,
    description: 'Require lower/upper/digit/symbol characters in passwords',
    schema: z.boolean(),
    defaultValue: true,
    allowedScopes: ['organization'],
  });
  declareSetting({
    key: SettingKeys.LockoutMaxAttempts,
    description: 'Failed logins before the account locks',
    schema: zod3Number().check(integer()).min(3).max(20),
    defaultValue: 5,
    allowedScopes: ['organization'],
  });
  declareSetting({
    key: SettingKeys.LockoutMinutes,
    description: 'Lockout duration in minutes',
    schema: zod3Number()
      .check(integer())
      .min(1)
      .max(24 * 60),
    defaultValue: 15,
    allowedScopes: ['organization'],
  });
  declareSetting({
    key: SettingKeys.SessionIdleMinutes,
    description:
      'Minutes without use before a session is signed out (security architecture §1). An active user is never signed out.',
    schema: zod3Number()
      .check(integer())
      .min(SESSION_IDLE_MINUTES.min)
      .max(SESSION_IDLE_MINUTES.max),
    defaultValue: SESSION_IDLE_MINUTES.default,
    allowedScopes: ['organization'],
  });
  declareSetting({
    key: SettingKeys.AuthLoginIdentifiers,
    description: 'Enabled login identifier kinds (auth design 4.3)',
    schema: z.array(z.enum(['username', 'email', 'employeeCode'])).min(1),
    defaultValue: ['username', 'email', 'employeeCode'],
    allowedScopes: ['organization'],
  });
  declareSetting({
    key: SettingKeys.ActivationLinkTtlHours,
    description: 'Activation/setup-link validity window in hours (auth design §14)',
    schema: zod3Number().check(integer()).min(1).max(336),
    defaultValue: 48,
    allowedScopes: ['organization'],
  });
  declareSetting({
    key: SettingKeys.TotpEnforcedForPrivileged,
    description:
      'Enforce TOTP 2FA for privileged accounts (system roles / break-glass permissions) — Review R13',
    schema: z.boolean(),
    defaultValue: true,
    allowedScopes: ['organization'],
  });
  declareSetting({
    key: SettingKeys.PasskeysEnabled,
    description:
      'Allow sign-in with a passkey (fingerprint / Face ID) — ADR-035, ADR-036. Off refuses signing in, adding and renaming; people can still list and remove their own.',
    schema: z.boolean(),
    defaultValue: true,
    allowedScopes: ['organization'],
  });
  // SHIPS OFF (OM10): it is turned on for everyone only once the phone QA has passed on one iPhone
  // and one Android phone. There is no staging (the owner's decision of 2026-12-02), so that trial
  // runs in production with this switch OFF and the test accounts named in the setting below.
  // Turned on for a test, it would offer the mode to every employee, and turning it off again
  // would wipe whoever had enrolled.
  declareSetting({
    key: SettingKeys.OfflineEnabled,
    description:
      "Allow offline use on employees' phones — ADR-043. Off refuses turning it on (but for the accounts in auth.offline.pilotAccounts), and every other phone's copy is wiped at its next contact; turning it back on restores nothing.",
    schema: z.boolean(),
    defaultValue: false,
    allowedScopes: ['organization'],
  });
  // OM10 as built: the phone QA in production, on the owner's own test accounts only. While the
  // switch above is off, an account named here is treated exactly as if it were on, and every
  // other account exactly as with it off. Nothing remembers who was listed: an account taken off
  // the list (or the list emptied) answers `wipe` at its phones' next contact, as
  // `offline-disabled`. So while it holds anyone the emergency off is the switch off AND the list
  // emptied, and the list is emptied when the switch goes on for everyone (OM10's go-live step).
  // It names production accounts and no screen but the settings page reads it, so only that page's
  // readers (`setting.view`) are sent it by `GET /settings/me` (`viewersOnly`).
  declareSetting({
    key: SettingKeys.OfflinePilotAccounts,
    description:
      'Usernames of the test accounts that may use offline mode while auth.offline.enabled is off — OM10, the phone QA in production. Removing an account wipes its phones at their next contact. Ignored while the switch is on. At most 20, compared without regard to case.',
    schema: OfflinePilotAccountsSchema,
    defaultValue: [],
    allowedScopes: ['organization'],
    viewersOnly: true,
  });
};
