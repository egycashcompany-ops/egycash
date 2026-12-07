// Every string the IT screens ask for must resolve in BOTH locales.
//
// `translate()` falls back to returning the key, so a missing translation is invisible to
// typecheck, lint and every render test — the user is simply shown `it.assets.status.inStock`.
// That is a real regression this repo has already had once (the interview statuses), so IT gets
// the same guard from its first commit.
//
// Two halves, and the second is the one that keeps working as the module grows:
//   • the enum-driven half fails the moment a value is added to a contracts enum without a label;
//   • the source-driven half scans the IT screens for every `t('it.…')` they actually call, so a
//     new key typed into a page without a catalog entry fails here rather than in production.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  EMPLOYEE_STATUSES,
  IT_ASSET_HOLDER_KINDS,
  IT_ASSET_IMPORT_DECISIONS,
  IT_ASSET_IMPORT_WARNINGS,
  IT_ASSET_STATUSES,
  IT_CATALOG_KINDS,
  IT_CONSUMABLE_ISSUE_REASONS,
  IT_CONSUMABLE_MOVEMENT_KINDS,
  IT_DASHBOARD_ACTIVITY_KINDS,
  IT_EMPLOYEE_TASK_EVENT_TYPES,
  IT_EMPLOYEE_TASK_REPORTABLE_STEPS,
  IT_EMPLOYEE_TASK_STATUSES,
  IT_EMPLOYEE_TASK_STEPS,
  IT_EMPLOYEE_TASK_VIEWS,
  IT_LICENSE_STATES,
  IT_MAINTENANCE_KINDS,
  IT_MAINTENANCE_ORDER_STATUSES,
  IT_MOBILE_LINE_EVENT_TYPES,
  IT_MOBILE_LINE_HOLDER_KINDS,
  IT_MOBILE_LINE_STATUSES,
  IT_MOBILE_NETWORKS,
  IT_MOBILE_SIM_KINDS,
  IT_TICKET_EVENT_TYPES,
  IT_TICKET_STATUSES,
  IT_VEHICLE_CHECK_ANSWERS,
  IT_VEHICLE_CHECK_ITEMS,
  type Locale,
} from '@ecms/contracts';
import { translate } from '../../platform/localization/i18n';
import { CUSTODY_COUNT_FORMS } from '../fleet/lib/custody-words';
import { ASSET_MOVE_REFUSALS } from './lib/asset-branch-move';
import { HELD_ELSEWHERE_WORDINGS, IMPORT_RESULT_COUNTS } from './lib/asset-import';
import { VEHICLE_CHECK_PERIODS } from './lib/vehicle-check-dashboard';
import { TASK_DROP_REFUSALS } from './lib/employee-tasks';

const LOCALES: Locale[] = ['en', 'ar'];
const HERE = dirname(fileURLToPath(import.meta.url));

const VOCABULARIES: { name: string; prefix: string; values: readonly string[] }[] = [
  { name: 'asset status', prefix: 'it.assets.status', values: IT_ASSET_STATUSES },
  { name: 'catalog kind', prefix: 'it.catalogs.kind', values: IT_CATALOG_KINDS },
  // IT-3. Both are rendered through a TEMPLATE key, so the source scan below cannot see them —
  // which is exactly why they are driven off the enum instead.
  { name: 'ticket status', prefix: 'it.tickets.status', values: IT_TICKET_STATUSES },
  { name: 'ticket event type', prefix: 'it.tickets.event', values: IT_TICKET_EVENT_TYPES },
  // The SLA presentation states are DERIVED, not a contracts enum (breached is a stamp, at-risk is
  // a live comparison), so the four the indicator can render are pinned by hand.
  {
    name: 'SLA state',
    prefix: 'it.tickets.sla',
    values: ['breached', 'atRisk', 'onTrack', 'done'] as const,
  },
  // IT-4. Both rendered through TEMPLATE keys, so the source scan below cannot see them.
  {
    name: 'maintenance order status',
    prefix: 'it.maintenance.status',
    values: IT_MAINTENANCE_ORDER_STATUSES,
  },
  { name: 'maintenance kind', prefix: 'it.maintenance.kind', values: IT_MAINTENANCE_KINDS },
  // IT-5. Rendered through a TEMPLATE key by both the badge and the install dialog, so the source
  // scan below cannot see them — which is exactly why they are driven off the enum instead.
  { name: 'licence state', prefix: 'it.licenses.state', values: IT_LICENSE_STATES },
  // The employees register and a person's history name HR's employment status through a
  // TEMPLATE key — the badge — so the source scan below cannot see these either.
  { name: 'employment status', prefix: 'it.employees.status', values: EMPLOYEE_STATUSES },
  // FR-19 — the mobile lines. The networks (the cards, the badge, the logo's alt), the statuses,
  // the SIM kinds, who holds a line (and the filter's «لدى …») and the history's event types are
  // all rendered through TEMPLATE keys, which the source scan below cannot see.
  { name: 'mobile network', prefix: 'it.mobileLines.network', values: IT_MOBILE_NETWORKS },
  { name: 'mobile line status', prefix: 'it.mobileLines.status', values: IT_MOBILE_LINE_STATUSES },
  { name: 'SIM kind', prefix: 'it.mobileLines.simKind', values: IT_MOBILE_SIM_KINDS },
  {
    name: 'mobile line holder kind',
    prefix: 'it.mobileLines.holderKind',
    values: IT_MOBILE_LINE_HOLDER_KINDS,
  },
  {
    name: 'mobile line holder filter',
    prefix: 'it.mobileLines.heldBy',
    values: IT_MOBILE_LINE_HOLDER_KINDS,
  },
  {
    name: 'mobile line event type',
    prefix: 'it.mobileLines.event',
    values: IT_MOBILE_LINE_EVENT_TYPES,
  },
  // FR-20 — the consumables. A movement's kind (the badge, the filter, the files) and an issue's
  // reason (the issue dialog, the ledger's column) are rendered through TEMPLATE keys, which the
  // source scan below cannot see. The catalog's third kind, `consumableType`, rides the catalog
  // vocabulary above, which reads `IT_CATALOG_KINDS`.
  {
    name: 'consumable movement kind',
    prefix: 'it.consumables.kind',
    values: IT_CONSUMABLE_MOVEMENT_KINDS,
  },
  {
    name: 'consumable issue reason',
    prefix: 'it.consumables.reason',
    values: IT_CONSUMABLE_ISSUE_REASONS,
  },
  // The `/it` dashboard. «آخر الحركات» badges each movement by its kind through the history's own
  // TEMPLATE key, and «الضمان» counts its days in Arabic's five forms through another — neither of
  // which the source scan below can see.
  {
    name: 'dashboard movement kind',
    prefix: 'it.custody.event',
    values: IT_DASHBOARD_ACTIVITY_KINDS,
  },
  {
    name: 'warranty window',
    prefix: 'it.assets.warranty.endsWithin',
    values: CUSTODY_COUNT_FORMS,
  },
  // FR-21 — the vehicle checks dashboard names each device, each answer, the period and its short
  // column heads through TEMPLATE keys, and counts days, faults, reporters, cars and photos in
  // Arabic's five forms through more — none of which the source scan below can see.
  { name: 'vehicle check device', prefix: 'it.vehicleCheck.item', values: IT_VEHICLE_CHECK_ITEMS },
  {
    name: 'vehicle check answer',
    prefix: 'it.vehicleCheck.answer',
    values: IT_VEHICLE_CHECK_ANSWERS,
  },
  {
    name: 'vehicle check column head',
    prefix: 'it.vehicleChecks.short',
    values: IT_VEHICLE_CHECK_ITEMS.filter((item) => !item.startsWith('camera')),
  },
  {
    name: 'vehicle check period',
    prefix: 'it.vehicleChecks.period',
    values: VEHICLE_CHECK_PERIODS,
  },
  ...(['days', 'faults', 'reporters', 'activeCars'] as const).map((noun) => ({
    name: `vehicle checks ${noun} count`,
    prefix: `it.vehicleChecks.${noun}`,
    values: CUSTODY_COUNT_FORMS,
  })),
  {
    name: 'vehicle check photo count',
    prefix: 'it.vehicleCheck.sent.photoCount',
    values: CUSTODY_COUNT_FORMS,
  },
  // «نقل إلى فرع» / «تحويل إلى فرع» (2026-11-11): why an asset stays, and the toasts that count
  // what moved — and what the other store did not have — in Arabic's five forms, all through
  // TEMPLATE keys the source scan below cannot see.
  { name: 'asset move refusal', prefix: 'it.assets.move.refused', values: ASSET_MOVE_REFUSALS },
  // Department custody (2026-11-19): «جهة الاستلام: موظف / إدارة» — the switch, the filters and
  // the files' filter line name the holder kind through a TEMPLATE key.
  {
    name: 'custody holder kind',
    prefix: 'it.custody.department.kind',
    values: IT_ASSET_HOLDER_KINDS,
  },
  { name: 'assets moved count', prefix: 'it.assets.move.moved', values: CUSTODY_COUNT_FORMS },
  {
    name: 'consumables transferred count',
    prefix: 'it.consumables.transfer.done',
    values: CUSTODY_COUNT_FORMS,
  },
  {
    name: 'consumables made in the other store count',
    prefix: 'it.consumables.transfer.created',
    values: CUSTODY_COUNT_FORMS,
  },
  // «رفع جماعي» (2026-11-16): each line's decision (with its particulars, and without them), the
  // chips that count the decisions, the doubts, and what the apply did — all through TEMPLATE keys.
  {
    name: 'asset import decision',
    prefix: 'it.assets.import.decision',
    values: IT_ASSET_IMPORT_DECISIONS,
  },
  {
    name: 'asset import decision without its branch or row',
    prefix: 'it.assets.import.decisionNoBranch',
    values: ['move', 'duplicateInFile', ...HELD_ELSEWHERE_WORDINGS],
  },
  // A device left in another branch says why — held, kept by maintenance, or disposed.
  {
    name: 'asset import device left in another branch',
    prefix: 'it.assets.import.decision',
    values: HELD_ELSEWHERE_WORDINGS,
  },
  {
    name: 'asset import chip',
    prefix: 'it.assets.import.count',
    values: IT_ASSET_IMPORT_DECISIONS,
  },
  {
    name: 'asset import warning',
    prefix: 'it.assets.import.warning',
    values: IT_ASSET_IMPORT_WARNINGS,
  },
  { name: 'asset import result', prefix: 'it.assets.import.result', values: IMPORT_RESULT_COUNTS },
  {
    name: 'asset import written as',
    prefix: 'it.assets.import.resultAction',
    values: ['created', 'filled', 'moved'] as const,
  },
  // FR-23 — «مهمات الموظفين». A step as shown about anyone, the assignee's own first-person button,
  // a task's status (its column), the three views, the thread's one-line entries and the refused
  // drops are all rendered through TEMPLATE keys, which the source scan below cannot see.
  { name: 'employee task step', prefix: 'it.employeeTasks.step', values: IT_EMPLOYEE_TASK_STEPS },
  {
    name: 'employee task step button',
    prefix: 'it.employeeTasks.stepAction',
    values: IT_EMPLOYEE_TASK_REPORTABLE_STEPS,
  },
  {
    name: 'employee task status',
    prefix: 'it.employeeTasks.status',
    values: IT_EMPLOYEE_TASK_STATUSES,
  },
  { name: 'employee task view', prefix: 'it.employeeTasks.view', values: IT_EMPLOYEE_TASK_VIEWS },
  {
    name: 'employee task thread entry',
    prefix: 'it.employeeTasks.event',
    values: IT_EMPLOYEE_TASK_EVENT_TYPES,
  },
  {
    name: 'employee task refused drop',
    prefix: 'it.employeeTasks.drop',
    values: TASK_DROP_REFUSALS,
  },
];

const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return sources(full);
    return /\.tsx?$/.test(entry.name) && !entry.name.includes('.spec.') ? [full] : [];
  });

/** Literal `t('it.…')` calls. Template keys (`t(\`it.x.${v}\`)`) are covered by VOCABULARIES. */
const usedKeys = (): string[] => {
  const found = new Set<string>();
  for (const file of sources(resolve(HERE))) {
    const text = readFileSync(file, 'utf8');
    for (const match of text.matchAll(/\bt\(\s*'(it\.[a-zA-Z0-9_.]+)'/g)) {
      const key = match[1];
      if (key !== undefined) found.add(key);
    }
  }
  return [...found].sort();
};

describe('IT vocabularies are translated in every locale', () => {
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

describe('every literal key the IT screens use exists in both locales', () => {
  const keys = usedKeys();

  it('finds the keys to check (the scan itself must not silently match nothing)', () => {
    expect(keys.length).toBeGreaterThan(50);
  });

  for (const locale of LOCALES) {
    it(`resolves all of them — ${locale}`, () => {
      const missing = keys.filter((key) => translate(locale, key) === key);
      expect(missing, `untranslated in ${locale}`).toEqual([]);
    });
  }
});
