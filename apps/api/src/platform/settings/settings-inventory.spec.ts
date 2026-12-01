// What the settings screen is a screen OF.
//
// P8 built a surface over the settings registry without adding a single declaration to it, which
// makes the registry's contents a contract between two halves that cannot see each other: the
// screen groups by the key's first segment and labels each key from a catalog written by hand, and
// the API declares those keys in seven separate files across the platform and three modules.
//
// This file pins the API half. It clears the registry, runs every registration function the boot
// sequence runs, and asserts the result against the key objects in `@ecms/contracts` — the same
// objects the web fixture builds its rows from. A setting added to a module without a key in
// contracts fails here; a key added to contracts without a declaration fails here; and either
// failure is the one that would otherwise show up as a value nobody can configure.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  FleetSettingKeys,
  HrAttendanceSettingKeys,
  HrContractSettingKeys,
  HrLeaveSettingKeys,
  ItSettingKeys,
  SettingKeys,
  featureFlags,
} from '@ecms/contracts';
import {
  clearSettingRegistry,
  declareFeatureFlagSettings,
  declareSetting,
  listSettingDeclarations,
} from './settings.registry';
import { settingsService } from './settings.service';
import { registerAuthSettings } from '../auth/auth.settings';
import { registerAuditSettings } from '../audit/audit.settings';
import { registerNotificationSettings } from '../notifications/notification.settings';
import { registerHrContractSettings } from '../../modules/hr/contracts/contracts.settings';
import { registerHrWorkCalendarSettings } from '../../modules/hr/work-calendar/work-calendar.settings';
import { registerHrAttendanceSettings } from '../../modules/hr/attendance/attendance.settings';
import { registerItSettings } from '../../modules/it/it.settings';
import { registerFleetSettings } from '../../modules/fleet/fleet.settings';

/** Every registration the boot sequence performs, in the order it performs them. */
const registerAll = (): void => {
  registerAuthSettings();
  registerAuditSettings();
  registerNotificationSettings();
  registerHrContractSettings();
  registerHrWorkCalendarSettings();
  registerHrAttendanceSettings();
  registerItSettings();
  registerFleetSettings();
};

const EXPECTED: Record<string, string[]> = {
  auth: [
    SettingKeys.PasswordMinLength,
    SettingKeys.PasswordRequireComplexity,
    SettingKeys.LockoutMaxAttempts,
    SettingKeys.LockoutMinutes,
    SettingKeys.SessionIdleMinutes,
    SettingKeys.TotpEnforcedForPrivileged,
    SettingKeys.AuthLoginIdentifiers,
    SettingKeys.ActivationLinkTtlHours,
    SettingKeys.PasskeysEnabled,
    SettingKeys.OfflineEnabled,
  ],
  audit: [
    SettingKeys.AuditRetentionActivityDays,
    SettingKeys.AuditExportMaxRows,
    SettingKeys.AuditSignalsDeniedThreshold,
    SettingKeys.AuditSignalsExportSpikeThreshold,
  ],
  notifications: [
    SettingKeys.NotificationsEmailEnabled,
    SettingKeys.NotificationsQuietHoursEnabledByDefault,
  ],
  contracts: Object.values(HrContractSettingKeys),
  hr: [...Object.values(HrLeaveSettingKeys), ...Object.values(HrAttendanceSettingKeys)],
  it: Object.values(ItSettingKeys),
  fleet: Object.values(FleetSettingKeys),
};

const ownerOf = (key: string): string => key.split('.')[0] ?? '';

beforeEach(() => {
  clearSettingRegistry();
});
afterEach(() => {
  clearSettingRegistry();
});

describe('the settings inventory the screen renders', () => {
  it('declares sixty-five settings, and no key twice', () => {
    // Sixty-three since 18 November: `hr.attendance.minPunchGapMinutes`, which decides when two
    // scans are one visit to the reader, and `hr.attendance.countAbsence`, which decides whether a
    // working day with no scan is published as an absence. Both carry one of the owner's rulings,
    // and the count is pinned so neither can arrive without the settings screen learning to name
    // it — the failure this pin produces is the one that sends you to the i18n catalogue.
    //
    // Sixty-four since 22 November: `hr.attendance.departmentHours`, the hours each department
    // owes. It is the first setting the generic screen does not edit — see the type pin below.
    //
    // Sixty-five since 1 December: `auth.offline.enabled`, the organization switch for offline use
    // on employees' phones (ADR-043), which ships off.
    registerAll();
    const keys = listSettingDeclarations().map((declaration) => declaration.key);
    expect(keys).toHaveLength(65);
    expect(new Set(keys).size).toBe(65);
  });

  it('declares exactly the keys the contracts name — no more, no fewer', () => {
    registerAll();
    const declared = listSettingDeclarations().map((d) => d.key).sort();
    const expected = Object.values(EXPECTED).flat().sort();
    expect(expected).toHaveLength(65);
    expect(declared).toEqual(expected);
  });

  it.each(Object.entries(EXPECTED))('groups %s under the owner the key names', (owner, keys) => {
    registerAll();
    const mine = listSettingDeclarations()
      .map((d) => d.key)
      .filter((key) => ownerOf(key) === owner)
      .sort();
    expect(mine).toEqual([...keys].sort());
  });

  // The screen writes `scope: 'organization'` and nothing else. A declaration that did not allow
  // that scope would be a row whose save the server refuses with 422 — visible only at runtime.
  it('lets every declared setting be set at the organization level', () => {
    registerAll();
    const unreachable = listSettingDeclarations()
      .filter((d) => !d.allowedScopes.includes('organization'))
      .map((d) => d.key);
    expect(unreachable, 'a setting cannot be written by the settings screen').toEqual([]);
  });

  // The screen renders one of four editors from `type`, and falls back to read-only for anything
  // else. Nothing is broken by a fifth type arriving — but it becomes uneditable, so it is worth
  // knowing the day it happens rather than the day somebody tries to change the value.
  //
  // That day was 22 November, and `record` is here deliberately: `hr.attendance.departmentHours`
  // is a map of department → hours, and a raw-JSON box on the generic screen would be both
  // unusable and the one disabled control on a screen whose rule is that a holder of
  // `setting.edit` can edit everything it shows. So it is NOT shown there at all — the web
  // catalogue lists it under `MANAGED_ELSEWHERE`, which sends the reader to «ساعات العمل», the
  // panel that edits it with department names and a computed end time. A SIXTH type still has to
  // justify itself the same way: either an editor on the screen, or a panel of its own.
  it('reports only the types the screen has editors for, plus the ones managed elsewhere', () => {
    registerAll();
    const types = new Set(settingsService.listDefinitions().map((d) => d.type));
    expect([...types].sort()).toEqual(['array', 'boolean', 'number', 'record', 'string']);
  });

  it('carries a description for every setting, since the row prints it', () => {
    registerAll();
    const blank = listSettingDeclarations()
      .filter((d) => d.description.trim() === '')
      .map((d) => d.key);
    expect(blank).toEqual([]);
  });

  // `declareFeatureFlagSettings` registers one `flag.<key>` setting per flag, which is why the
  // screen knows the `flag` owner. The catalog is empty today; when it is not, the rows appear
  // with no further change to the screen.
  it('adds a flag setting per feature flag, and none while the catalog is empty', () => {
    registerAll();
    const before = listSettingDeclarations().length;
    declareFeatureFlagSettings(z.boolean());
    expect(listSettingDeclarations().length - before).toBe(featureFlags.length);
    expect(featureFlags).toHaveLength(0);
  });

  it('refuses a duplicate declaration rather than letting the later one win silently', () => {
    registerAll();
    expect(() =>
      declareSetting({
        key: SettingKeys.PasswordMinLength,
        description: 'a second opinion',
        schema: z.number(),
        defaultValue: 1,
        allowedScopes: ['organization'],
      }),
    ).toThrow(/duplicate setting declaration/);
  });

  // OM10, «مقفولة لحد التجربة»: offline use ships OFF, one switch for the whole organization, and
  // is turned on in production only once the phone QA has passed on staging.
  it('ships offline use off, as one organization switch', () => {
    registerAll();
    const offline = listSettingDeclarations().find((d) => d.key === SettingKeys.OfflineEnabled);
    expect(offline?.defaultValue).toBe(false);
    expect(offline?.allowedScopes).toEqual(['organization']);
    expect(offline?.schema.safeParse(true).success).toBe(true);
    expect(offline?.schema.safeParse('true').success).toBe(false);
  });
});

describe('the signature block on a printed Fleet report', () => {
  // «في إعدادات الحركة». A printed Fleet table goes up for signature and into a binder, so it names
  // who prepared it, who approves it and who endorses the totals. Those are PEOPLE: freezing them
  // in the print template would mean a release every time somebody was promoted, and this is the
  // test that notices the six settings going missing.
  const SIGNATORIES = [
    FleetSettingKeys.ReportPreparedByTitle,
    FleetSettingKeys.ReportPreparedByName,
    FleetSettingKeys.ReportApprovedByTitle,
    FleetSettingKeys.ReportApprovedByName,
    FleetSettingKeys.ReportEndorsementNote,
    FleetSettingKeys.ReportEndorsedByName,
  ];

  it('is six editable lines, every one of them declared', () => {
    registerFleetSettings();
    const declared = new Set(listSettingDeclarations().map((d) => d.key));
    for (const key of SIGNATORIES) expect(declared.has(key), key).toBe(true);
  });

  it('ships the real names as DEFAULTS, so a fresh install prints a complete document', () => {
    registerFleetSettings();
    const byKey = new Map(listSettingDeclarations().map((d) => [d.key, d]));
    expect(byKey.get(FleetSettingKeys.ReportPreparedByTitle)?.defaultValue).toBe('القائم بالأعمال');
    expect(byKey.get(FleetSettingKeys.ReportApprovedByTitle)?.defaultValue).toBe('مدير إدارة الحركة');
    expect(byKey.get(FleetSettingKeys.ReportEndorsementNote)?.defaultValue).toBe(
      'يُرجى المراجعة والتصديق على إجمالي المصروفات',
    );
    for (const key of SIGNATORIES) {
      expect(String(byKey.get(key)?.defaultValue ?? ''), `${key} has a real default`).not.toBe('');
    }
  });

  it('refuses an empty line rather than printing a blank office over a signature', () => {
    registerFleetSettings();
    const byKey = new Map(listSettingDeclarations().map((d) => [d.key, d]));
    for (const key of SIGNATORIES) {
      const schema = byKey.get(key)?.schema;
      expect(schema?.safeParse('').success, `${key} refuses empty`).toBe(false);
      // Long enough for a rank, a name, an office and the company on one line.
      expect(schema?.safeParse('x'.repeat(160)).success, `${key} takes a full line`).toBe(true);
      expect(schema?.safeParse('x'.repeat(161)).success, `${key} is bounded`).toBe(false);
    }
  });

  it('is an ORGANIZATION setting — one document for the whole company, not one per branch', () => {
    registerFleetSettings();
    const byKey = new Map(listSettingDeclarations().map((d) => [d.key, d]));
    for (const key of SIGNATORIES) {
      expect(byKey.get(key)?.allowedScopes, key).toEqual(['organization']);
    }
  });
});
