// Every string the System Administration screens ask for must resolve in BOTH locales.
//
// `translate()` falls back to returning the key, so a missing translation is invisible to
// typecheck, lint and every render test — the administrator is simply shown
// `systemAdmin.users.actions.disable` on a button. The IT module carries the same guard from its
// first commit for exactly this reason.
//
// Two halves, and the second is the one that keeps working as the module grows:
//   • the enum-driven half fails the moment a value is added to a contracts enum without a label;
//   • the source-driven half scans the screens for every literal `t('systemAdmin.…')` they call, so
//     a key typed into a page without a catalog entry fails here rather than in production.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ACCOUNT_STATUSES,
  AUDIT_ACTIONS,
  CREDENTIALS_DELIVERY_CHANNELS,
  MESSAGE_CHANNELS,
  SMS_FAILURE_DETAILS,
  DATA_SCOPES,
  EVENT_ACTION_NAMES,
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_CHANNELS,
  NOTIFICATION_PRIORITIES,
  TEMPLATE_STATUSES,
  PERMISSION_STATES,
  ROLE_MANAGEMENT,
  SOFTWARE_CATEGORIES,
  SOFTWARE_CHECK_SOURCES,
  SOFTWARE_COMPONENTS,
  SOFTWARE_COMPONENT_IDS,
  SOFTWARE_RECOMMENDATIONS,
  SOFTWARE_RUNS_IN,
  SOFTWARE_SECURITY_STATUSES,
  SOFTWARE_SUPPORT_STATUSES,
  SOFTWARE_VERSION_SOURCES,
  TIMELINE_SOURCES,
  USER_STATUSES,
  type Locale,
} from '@ecms/contracts';
import { translate } from '../../platform/localization/i18n';
import { STACK_PROBLEMS } from './stack/lib/stack-status';

const LOCALES: Locale[] = ['en', 'ar'];
const HERE = dirname(fileURLToPath(import.meta.url));

/**
 * Every module the API registers, read from its manifests (`export const xModule: ModuleManifest =
 * { id: '…'`), plus the platform's own keys and the role matrix's bucket for keys nobody declares.
 * The role matrix heads each module's permissions with `systemAdmin.roles.module.<id>`; read from
 * the manifests, a module added to the API cannot ship with its heading shown as a raw key.
 */
const API_MODULES = resolve(HERE, '../../../../api/src/modules');
const PERMISSION_MODULES: string[] = [
  'platform',
  'unknown',
  ...readdirSync(API_MODULES, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap((entry) => {
      const manifest = join(API_MODULES, entry.name, `${entry.name}.module.ts`);
      let text = '';
      try {
        text = readFileSync(manifest, 'utf8');
      } catch {
        return [];
      }
      const id = /:\s*ModuleManifest\s*=\s*\{\s*id:\s*'([a-zA-Z-]+)'/.exec(text)?.[1];
      return id === undefined ? [] : [id];
    }),
];

/** Rendered through TEMPLATE keys, so the source scan below cannot see them. */
const VOCABULARIES: { name: string; prefix: string; values: readonly string[] }[] = [
  { name: 'lifecycle status', prefix: 'systemAdmin.users.status', values: USER_STATUSES },
  { name: 'account status', prefix: 'systemAdmin.users.accountStatus', values: ACCOUNT_STATUSES },
  { name: 'account kind', prefix: 'systemAdmin.users.kind', values: ['employee', 'system'] },
  {
    name: 'detail tab',
    prefix: 'systemAdmin.users.tabs',
    values: ['overview', 'roles', 'permissions', 'security', 'activity'],
  },
  { name: 'role tab', prefix: 'systemAdmin.roles.tabs', values: ['permissions', 'users'] },
  // The role matrix's module headings, one per module the API registers (read above).
  { name: 'permission module', prefix: 'systemAdmin.roles.module', values: PERMISSION_MODULES },
  { name: 'role management', prefix: 'systemAdmin.roles.managed', values: ROLE_MANAGEMENT },
  // The reach of a grant. Driven by the contracts enum, so a new scope cannot ship unlabelled.
  { name: 'assignment scope', prefix: 'systemAdmin.assignments.scopes', values: DATA_SCOPES },
  // Whether a grant applies right now. Driven by the contracts enum (SA-4).
  { name: 'permission state', prefix: 'systemAdmin.effective.state', values: PERMISSION_STATES },
  { name: 'locale', prefix: 'systemAdmin.users.locale', values: ['ar', 'en'] },
  // Driven by the contract's union: `sms` joined with «الرسائل التلقائية», and a channel added there
  // cannot ship unlabelled.
  {
    name: 'delivery channel',
    prefix: 'systemAdmin.users.channel',
    values: CREDENTIALS_DELIVERY_CHANNELS,
  },
  // «الرسائل التلقائية» — the channel options and their hints, and every reason the API words
  // itself for an SMS that did not go: each is shown as a sentence, never as the API's English.
  { name: 'message channel', prefix: 'systemAdmin.messaging.channels', values: MESSAGE_CHANNELS },
  {
    name: 'message channel hint',
    prefix: 'systemAdmin.messaging.channelHints',
    values: MESSAGE_CHANNELS,
  },
  {
    name: 'sms failure reason',
    prefix: 'systemAdmin.messaging.detail',
    values: Object.keys(SMS_FAILURE_DETAILS),
  },
  {
    name: 'timeline stream',
    prefix: 'systemAdmin.users.activity.stream',
    values: TIMELINE_SOURCES,
  },
  // P10 — all four rendered through TEMPLATE keys, so the source scan below cannot see them. Each
  // is driven by a contracts enum: a value added there cannot ship without a label on both sides.
  {
    name: 'notification category',
    prefix: 'systemAdmin.templates.category',
    values: NOTIFICATION_CATEGORIES,
  },
  {
    name: 'notification priority',
    prefix: 'systemAdmin.templates.priority',
    values: NOTIFICATION_PRIORITIES,
  },
  {
    name: 'notification channel',
    prefix: 'systemAdmin.templates.channel',
    values: NOTIFICATION_CHANNELS,
  },
  { name: 'template status', prefix: 'systemAdmin.templates.status', values: TEMPLATE_STATUSES },
  {
    name: 'template tab',
    prefix: 'systemAdmin.templates.tabs',
    values: ['content', 'versions', 'preview'],
  },
  { name: 'template language', prefix: 'systemAdmin.templates.language', values: ['ar', 'en'] },
  // «البرمجيات والإصدارات» — every status the page draws, driven by the contracts: an enum value
  // added there cannot ship without a label in both languages. Each row's PURPOSE is not here: it
  // travels with the row in the API's answer (see the software rows test below).
  { name: 'software category', prefix: 'systemAdmin.stack.category', values: SOFTWARE_CATEGORIES },
  { name: 'software runs in', prefix: 'systemAdmin.stack.runsIn', values: SOFTWARE_RUNS_IN },
  {
    name: 'software security status',
    prefix: 'systemAdmin.stack.security',
    values: SOFTWARE_SECURITY_STATUSES,
  },
  {
    name: 'software support status',
    prefix: 'systemAdmin.stack.support',
    values: SOFTWARE_SUPPORT_STATUSES,
  },
  {
    name: 'software recommendation',
    prefix: 'systemAdmin.stack.recommendation',
    values: SOFTWARE_RECOMMENDATIONS,
  },
  {
    name: 'software check source',
    prefix: 'systemAdmin.stack.source',
    values: SOFTWARE_CHECK_SOURCES,
  },
  {
    name: 'software version source',
    prefix: 'systemAdmin.stack.versionSource',
    values: SOFTWARE_VERSION_SOURCES,
  },
  {
    name: 'software problems filter',
    prefix: 'systemAdmin.stack.filters.problems',
    values: STACK_PROBLEMS,
  },
  {
    name: 'software totals',
    prefix: 'systemAdmin.stack.totals',
    values: ['components', 'securityUpdate', 'support', 'major', 'notChecked'],
  },
];

const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return sources(full);
    return /\.tsx?$/.test(entry.name) && !entry.name.includes('.spec.') ? [full] : [];
  });

const usedKeys = (): string[] => {
  const found = new Set<string>();
  for (const file of sources(resolve(HERE))) {
    const text = readFileSync(file, 'utf8');
    for (const match of text.matchAll(/\bt\(\s*'(systemAdmin\.[a-zA-Z0-9_.]+)'/g)) {
      const key = match[1];
      if (key !== undefined) found.add(key);
    }
  }
  return [...found].sort();
};

/**
 * The audited acts the activity tab translates. The component keeps this set precisely so an
 * unknown action renders its raw code rather than a broken-looking key — but every action IN the
 * set must actually have a label, which is what this checks.
 *
 * P11 added a SECOND consumer of the same namespace: the platform-wide audit screen, which renders
 * whatever the stream contains rather than a curated subset. So the contract's full enum is checked
 * below as well — this narrower scan stays because the tab's own set must not drift either.
 */
const translatedActions = (): string[] => {
  const source = readFileSync(resolve(HERE, 'users/components/UserActivityTab.tsx'), 'utf8');
  const block = /TRANSLATED_ACTIONS = new Set\(\[([\s\S]*?)\]\)/.exec(source)?.[1] ?? '';
  return [...block.matchAll(/'([a-zA-Z]+)'/g)].flatMap((m) => (m[1] === undefined ? [] : [m[1]]));
};

// P11 — the audit screen shows any action the stream contains, so EVERY declared action needs a
// label in both locales. The tab that owned this namespace labelled only the 29 an account
// receives; the other 45 rendered as raw codes the moment a platform-wide log existed.
describe('every audited action the contract declares has a label', () => {
  for (const locale of LOCALES) {
    it(`resolves all ${String(AUDIT_ACTIONS.length)} — ${locale}`, () => {
      const missing = AUDIT_ACTIONS.filter(
        (action) =>
          translate(locale, `systemAdmin.users.audit.${action}`) ===
          `systemAdmin.users.audit.${action}`,
      );
      expect(missing, `untranslated in ${locale}`).toEqual([]);
    });
  }
});

// OD-82 A (docs/12-planning/administration-module-phase-2.md §3, P2.0): a decision on one rung of
// an approval chain is audited under a verb of its own, which the audit screen names in the event
// catalog's words for the same act, so the audit trail and the events screen say the same thing.
describe('an approval decision is an audited act of its own', () => {
  it('is declared, so the audit trail can be filtered on it', () => {
    expect(AUDIT_ACTIONS).toContain('approvalDecision');
  });

  it('is named as the event catalog names the act, in both locales', () => {
    const words = EVENT_ACTION_NAMES.approvalDecided;
    expect(words).toEqual({ en: 'approval decided', ar: 'البت في اعتماد' });
    expect(translate('ar', 'systemAdmin.users.audit.approvalDecision')).toBe(words?.ar);
    // Capitalized, as every English label on the audit screen is.
    expect(translate('en', 'systemAdmin.users.audit.approvalDecision')).toBe('Approval decided');
  });
});

describe('a print of record is an audited act of its own', () => {
  it('is declared, so the audit trail can be filtered on it', () => {
    expect(AUDIT_ACTIONS).toContain('administrationPrint');
  });

  it('is named as a print of record, in both locales, and never as an export', () => {
    expect(translate('en', 'systemAdmin.users.audit.administrationPrint')).toBe(
      'Printed a paper of record',
    );
    expect(translate('ar', 'systemAdmin.users.audit.administrationPrint')).toBe('طباعة مستند رسمي');
    expect(translate('en', 'systemAdmin.users.audit.administrationPrint')).not.toBe(
      translate('en', 'systemAdmin.users.audit.export'),
    );
  });
});

describe('System Administration vocabularies are translated in every locale', () => {
  // Read from the catalog itself, so the scan cannot quietly cover a stale subset of the rows.
  it('holds every software row to a purpose sentence', () => {
    expect(SOFTWARE_COMPONENT_IDS.length).toBeGreaterThan(80);
    expect(new Set(SOFTWARE_COMPONENT_IDS).size).toBe(SOFTWARE_COMPONENT_IDS.length);
    for (const def of SOFTWARE_COMPONENTS) {
      expect(def.purpose.en.trim(), def.id).not.toBe('');
      expect(def.purpose.ar.trim(), def.id).not.toBe('');
    }
  });

  // The list and what each row is for are the system's attack surface — which security controls,
  // which hosting, which services. This dictionary is in the entry chunk every visitor downloads
  // before signing in, so the purposes come with the API's answer, behind `softwareStack.view`.
  it('keeps the software rows’ purposes out of the always-loaded dictionary', () => {
    for (const locale of LOCALES) {
      const leaked = SOFTWARE_COMPONENTS.filter(
        (def) =>
          translate(locale, `systemAdmin.stack.purpose.${def.id}`) !==
          `systemAdmin.stack.purpose.${def.id}`,
      );
      expect(
        leaked.map((def) => def.id),
        locale,
      ).toEqual([]);
    }
  });

  it('reads every module the API registers (the manifest scan itself must not silently match nothing)', () => {
    expect(PERMISSION_MODULES).toEqual(
      expect.arrayContaining(['platform', 'hr', 'fleet', 'it', 'operations', 'security']),
    );
  });

  for (const locale of LOCALES) {
    for (const vocabulary of VOCABULARIES) {
      it(`${vocabulary.name} — ${locale}`, () => {
        for (const value of vocabulary.values) {
          const key = `${vocabulary.prefix}.${value}`;
          const label = translate(locale, key);
          expect(label, `${key} has no ${locale} label`).not.toBe(key);
          expect(label.trim()).not.toBe('');
        }
      });
    }
  }
});

describe('every audited action the activity tab claims to translate has a label', () => {
  const actions = translatedActions();

  it('finds the action list (the scan itself must not silently match nothing)', () => {
    expect(actions.length).toBeGreaterThan(20);
  });

  // Recorded on the account itself (platform/user/<id>), so the tab reads them: outside the set
  // they would show as raw codes.
  it('includes the passkey and offline-use acts, which are recorded on the account', () => {
    for (const action of [
      'passkeyRegistered',
      'passkeyRenamed',
      'passkeyRemoved',
      'offlineGrantIssued',
      'offlineGrantRevoked',
    ]) {
      expect(actions, action).toContain(action);
    }
  });

  for (const locale of LOCALES) {
    it(`resolves all of them — ${locale}`, () => {
      const missing = actions.filter(
        (action) =>
          translate(locale, `systemAdmin.users.audit.${action}`) ===
          `systemAdmin.users.audit.${action}`,
      );
      expect(missing, `untranslated in ${locale}`).toEqual([]);
    });
  }
});

describe('every literal key the System Administration screens use exists in both locales', () => {
  const keys = usedKeys();

  it('finds the keys to check (the scan itself must not silently match nothing)', () => {
    expect(keys.length).toBeGreaterThan(40);
  });

  for (const locale of LOCALES) {
    it(`resolves all of them — ${locale}`, () => {
      const missing = keys.filter((key) => translate(locale, key) === key);
      expect(missing, `untranslated in ${locale}`).toEqual([]);
    });
  }
});
