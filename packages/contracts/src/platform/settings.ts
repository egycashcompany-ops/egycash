import { z } from 'zod';
import { objectId } from '../common/index.js';

// Settings hierarchy after ADR-015: user → branch → organization → code default.
export const SETTING_SCOPES = ['organization', 'branch', 'user'] as const;

/** Well-known setting keys — declared by their owning service at boot. */
export const SettingKeys = {
  PasswordMinLength: 'auth.password.minLength',
  PasswordRequireComplexity: 'auth.password.requireComplexity',
  LockoutMaxAttempts: 'auth.lockout.maxAttempts',
  LockoutMinutes: 'auth.lockout.minutes',
  /**
   * Minutes a session may go unused before it is closed (security architecture §1). Read at every
   * sign-in and renewal and sent back with it, so the countdown on screen and the rule the server
   * enforces are the same number. It replaced the `SESSION_IDLE_MINUTES` deployment variable.
   */
  SessionIdleMinutes: 'auth.session.idleMinutes',
  TotpEnforcedForPrivileged: 'auth.totp.enforcedForPrivileged',
  /**
   * ADR-035 — sign-in with a passkey (fingerprint / Face ID). Off refuses signing in, adding and
   * renaming; listing and removing one's own stay open (ADR-036).
   */
  PasskeysEnabled: 'auth.passkeys.enabled',
  /**
   * ADR-043 — offline use on employees' phones: a locked copy of the person's own data, opened
   * without internet for up to 72 hours after the last authenticated contact. Ships off. Off refuses
   * new grants, and every grant answers `wipe` at its phone's next contact: turning it off cannot be
   * undone for the phones, which enrol again once it is back on.
   */
  OfflineEnabled: 'auth.offline.enabled',
  /**
   * OM10 as built (the owner's decision of 2026-12-02: there is no staging, so the trial runs in
   * production): the usernames of the test accounts that may use offline mode while
   * `auth.offline.enabled` is off. A listed account is treated exactly as if the switch were on; an
   * unlisted one exactly as with it off, so removing an account wipes its phones at their next
   * contact. Ignored while the switch is on. At most 20, compared without regard to case.
   */
  OfflinePilotAccounts: 'auth.offline.pilotAccounts',
  /** Enabled login identifier kinds (design 4.3): username / email / employeeCode. */
  AuthLoginIdentifiers: 'auth.loginIdentifiers',
  /** Activation/setup-link validity window in hours (design §14). */
  ActivationLinkTtlHours: 'auth.activationLink.ttlHours',
  AuditRetentionActivityDays: 'audit.retention.activityDays',
  AuditExportMaxRows: 'audit.export.maxRows',
  AuditSignalsDeniedThreshold: 'audit.signals.deniedThreshold',
  AuditSignalsExportSpikeThreshold: 'audit.signals.exportSpikeThreshold',
  NotificationsEmailEnabled: 'notifications.email.enabled',
  NotificationsQuietHoursEnabledByDefault: 'notifications.quietHours.enabledByDefault',
} as const;
export const SettingScopeSchema = z.enum(SETTING_SCOPES);
export type SettingScope = z.infer<typeof SettingScopeSchema>;

export const SetSettingSchema = z
  .object({
    key: z.string().min(1),
    scope: SettingScopeSchema,
    /** Branch/user id for branch/user scope; must be omitted for organization scope. */
    scopeRef: objectId().optional(),
    // Optional: zod 3 let an `unknown` key be absent; zod 4 requires it unless optional.
    value: z.unknown().optional(),
  })
  .strict();
export type SetSetting = z.infer<typeof SetSettingSchema>;

export interface SettingDefinitionDto {
  key: string;
  description: string;
  /** JSON-schema-ish type label for the admin UI (rendered from the Zod type). */
  type: string;
  defaultValue: unknown;
  allowedScopes: SettingScope[];
}

export interface SettingValueDto {
  key: string;
  scope: SettingScope;
  scopeRef: string | null;
  value: unknown;
}

export interface ResolvedSettingDto {
  key: string;
  value: unknown;
  /** Which layer produced the value. */
  resolvedFrom: SettingScope | 'default';
}

export interface FeatureFlagStateDto {
  key: string;
  description: string;
  owner: string;
  expiresAt: string;
  defaultValue: boolean;
  /** Effective value for the calling user after hierarchy evaluation. */
  value: boolean;
}
