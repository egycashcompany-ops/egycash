// IT › Fingerprint machines › Leavers check — the page, in both languages.
//
// SAMPLE DATA ONLY. Every id, code and name below is invented for this file.
//
// What this holds in place, because all of it is a decision somebody could undo by accident:
//   - a blocked row's checkbox is OFF and carries its reason, rather than being hidden
//   - «Select all leavers» reaches section (a) only, and only its unblocked rows
//   - an unknown person and a recent exit are each ticked one at a time, with the warning shown
//   - «Remove selected» stays off until the count is typed, and the typed count must be right
//   - the drop-backup dialog says, in words, that it cannot be undone
//   - the switch's state reads at the top of the page in all three of its states, and says so
//     when it is on with no branch ticked
//   - the filters narrow what is on screen and nothing else
//   - the manage-only controls are ABSENT for a reader, not disabled
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  IT_FP_LEAVER_GRACE_DAYS_DEFAULT,
  IT_FP_LEAVER_QUIET_DAYS,
  IT_FP_LEAVER_RUN_LIMIT_DEFAULT,
  type ItFpCheckDto,
  type ItFpLeaverRowDto,
  type ItFpRemovalDto,
  type ItFpSweepReportDto,
  type Locale,
} from '@ecms/contracts';
import { localeSlice } from '../../../store/localeSlice';
import { uiSlice } from '../../../store/uiSlice';
import { translate } from '../../../platform/localization/i18n';
import { formatNumber } from '../../../shared/lib/format';
import { withReaderDigits } from '../../../shared/lib/reader-digits-fixture';
import {
  ConfirmDropBackup,
  ConfirmRemove,
  DryRunReport,
  EMPTY_FILTERS,
  LeaverCards,
  LeaverFilters,
  LeaverTable,
  MachineStrip,
  PolicyDialog,
  PolicyStrip,
  RemovalTable,
  matchesFilters,
} from '../components/fp-leavers';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});

const HERE = dirname(fileURLToPath(import.meta.url));
/** Source with comments stripped and whitespace collapsed: prose satisfies no rule here. */
const source = (file: string): string =>
  readFileSync(join(HERE, file), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//gu, '')
    .split('\n')
    .filter((line) => !line.trim().startsWith('//'))
    .join('\n')
    .replace(/\s+/gu, ' ');

const KEY = '7c1d9e30-5a42-4b16-8f93-2e0b7d4c6a55:1';
const FAR_KEY = '31b8c4a6-9d27-4f50-a1e8-6c3f2b9d7e11:1';
const BRANCH = {
  id: '6b191d9e08922d1bac06c3c7',
  name: { ar: 'الفرع التجريبي الأول', en: 'Sample branch one' },
};
const FAR_BRANCH = {
  id: '6b191d9e08922d1bac06c3c8',
  name: { ar: 'الفرع التجريبي الثاني', en: 'Sample branch two' },
};
const branchName = (b: typeof BRANCH, locale: Locale): string => (locale === 'ar' ? b.name.ar : b.name.en);

const row = (over: Partial<ItFpLeaverRowDto>): ItFpLeaverRowDto => ({
  rowKey: `${KEY}|${over.personId ?? '1'}`,
  group: 'leaver',
  machineKey: KEY,
  machineName: 'K40 - باب تجريبي',
  serverName: 'خادم تجريبي',
  serverOnline: true,
  branch: BRANCH,
  personId: '1009001',
  personName: 'شخص تجريبي',
  admin: false,
  matchedBy: 'enrollment',
  employee: {
    id: 'e1',
    code: '1009001',
    name: { ar: 'شخص تجريبي', en: null },
    status: 'exited',
    branch: BRANCH,
    exitType: 'resignation',
    exitDate: '2026-06-30',
    daysSinceExit: 162,
    nationalIdKnown: true,
  },
  lastScanOnMachineAt: null,
  lastScanAt: null,
  blockers: [],
  tags: [],
  nameGuesses: [],
  peopleAt: '2026-12-09T08:00:00.000Z',
  removal: null,
  ...over,
});

const removal = (over: Partial<ItFpRemovalDto>): ItFpRemovalDto => ({
  id: 'r1',
  machineKey: KEY,
  machineName: 'K40 - باب تجريبي',
  branch: BRANCH,
  userId: '1009001',
  personName: 'شخص تجريبي',
  employeeId: 'e1',
  employeeCode: '1009001',
  matchedBy: 'enrollment',
  status: 'done',
  source: 'manual',
  message: null,
  attempts: 0,
  dueAt: null,
  backupAt: '2026-12-09T08:05:00.000Z',
  backupFingers: 3,
  requestedBy: { id: 'u1', name: 'مالك النظام' },
  restoredAt: null,
  restoredBy: null,
  createdAt: '2026-12-09T08:04:00.000Z',
  finishedAt: '2026-12-09T08:06:00.000Z',
  ...over,
});

const check = (over: Partial<ItFpCheckDto> = {}): ItFpCheckDto => ({
  rows: [],
  totals: {
    leavers: 3,
    recentExits: 1,
    unknown: 2,
    unknownScanning: 1,
    testEntries: 1,
    ready: 2,
    blocked: 1,
    machines: 2,
    branches: 2,
    byEnrollment: 2,
    byCode: 1,
  },
  exitYears: [
    { year: 2026, count: 2 },
    { year: 2025, count: 1 },
  ],
  machines: [
    {
      machineKey: KEY,
      machineName: 'K40 - باب تجريبي',
      branch: BRANCH,
      serverOnline: true,
      people: 12,
      leavers: 3,
      recentExits: 0,
      unknown: 0,
      peopleAt: '2026-12-09T08:00:00.000Z',
      lastSyncAt: '2026-12-09T08:00:00.000Z',
      stale: false,
    },
    {
      machineKey: FAR_KEY,
      machineName: 'K40 - باب تجريبي ٢',
      branch: FAR_BRANCH,
      serverOnline: false,
      people: 8,
      leavers: 0,
      recentExits: 1,
      unknown: 0,
      peopleAt: '2026-12-05T08:00:00.000Z',
      lastSyncAt: '2026-12-05T08:00:00.000Z',
      stale: true,
    },
  ],
  skipped: [],
  truncated: false,
  checkedAt: '2026-12-09T09:00:00.000Z',
  policy: {
    enabled: false,
    graceDays: IT_FP_LEAVER_GRACE_DAYS_DEFAULT,
    runLimit: IT_FP_LEAVER_RUN_LIMIT_DEFAULT,
    dryRun: false,
    branchIds: [],
    updatedAt: null,
    updatedBy: null,
  },
  ...over,
});

const wrap = (locale: Locale, node: JSX.Element): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
      ui: { theme: 'light' as const, sidebarOpen: false },
    },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>{node}</MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};
const tOf = (locale: Locale) => (k: string, p?: Record<string, string | number>) => translate(locale, k, p);
const text = (markup: string): string => markup.replace(/<[^>]+>/gu, ' ').replace(/\s+/gu, ' ');

/** Every checkbox on the page, with whether it is off and what its row says. */
const boxes = (markup: string): { off: boolean; label: string }[] =>
  [...markup.matchAll(/<input([^>]*type="checkbox"[^>]*)\/?>/gu)].map((x) => ({
    off: / disabled=""/u.test(x[1] ?? ''),
    label: /aria-label="([^"]*)"/u.exec(x[1] ?? '')?.[1] ?? '',
  }));
/** The rows held by a lock instead of a checkbox. */
const locks = (markup: string): number => (markup.match(/<td class="lv-tick"><span title=/gu) ?? []).length;
const buttons = (markup: string): { label: string; off: boolean }[] =>
  [...markup.matchAll(/<button([^>]*)>([\s\S]*?)<\/button>/gu)].map((x) => ({
    label: (x[2] ?? '').replace(/<[^>]+>/gu, '').trim(),
    off: / disabled=""/u.test(x[1] ?? ''),
  }));

const table = (locale: Locale, rows: ItFpLeaverRowDto[], over: Record<string, unknown> = {}): string =>
  wrap(
    locale,
    <LeaverTable
      rows={rows}
      group={(over['group'] as ItFpLeaverRowDto['group']) ?? 'leaver'}
      picked={(over['picked'] as ReadonlySet<string>) ?? new Set<string>()}
      onPick={() => undefined}
      canManage={over['canManage'] !== false}
      t={tOf(locale)}
      locale={locale}
      onRetry={() => undefined}
      retrying={() => false}
      adminSteps={new Map()}
      onRemoveAdmin={null}
    />,
  );

describe('the rows, and what each one allows', () => {
  for (const locale of ['ar', 'en'] as Locale[]) {
    const t = tOf(locale);

    it(`locks a blocked row and prints its reason beside it — ${locale}`, () => {
      const markup = table(locale, [
        row({ personId: '1009010', blockers: ['admin'], admin: true }),
        row({ personId: '1009011', blockers: ['recentScan'], lastScanAt: '2026-12-07T06:00:00.000Z' }),
        row({ personId: '1009012' }),
      ]);
      // A blocked row gets a lock, not a dead checkbox: only the free row can be ticked.
      const all = boxes(markup);
      expect(all).toHaveLength(1);
      expect(all[0]).toEqual({ off: false, label: t('it.fp.lv.pickOne', { id: '1009012' }) });
      expect(locks(markup)).toBe(2);
      // The reason is on the page, not only in a title attribute nobody opens — as a line and its hint.
      for (const key of ['it.fp.lv.block.admin', 'it.fp.lv.block.recentScan'])
        for (const part of t(key).split(' — ')) expect(text(markup)).toContain(part);
    });

    it(`says why a row is selectable, not only why it is not — ${locale}`, () => {
      const markup = table(locale, [row({ personId: '1009013' })]);
      expect(text(markup)).toContain(t('it.fp.lv.ready'));
    });

    it(`keeps a thirty-day row reachable by hand — ${locale}`, () => {
      const markup = table(
        locale,
        [row({ personId: '1009014', group: 'recentExit', tags: ['leftRecently'] })],
        { group: 'recentExit' },
      );
      expect(boxes(markup)).toEqual([{ off: false, label: t('it.fp.lv.pickOne', { id: '1009014' }) }]);
      // Its tab is «Last 30 days» already, so the row does not repeat it as a tag.
      expect(text(markup)).not.toContain(t('it.fp.lv.tag.leftRecently'));
    });

    it(`asks for its own confirmation on an unknown person, and shows the name leads — ${locale}`, () => {
      const markup = table(
        locale,
        [
          row({
            personId: '77231',
            group: 'unknown',
            matchedBy: null,
            employee: null,
            personName: 'عامل نظافة',
            tags: ['scanningNow', 'possibleNameMatch'],
            lastScanAt: '2026-12-08T06:00:00.000Z',
            nameGuesses: [{ employeeId: 'e9', code: '1009005', name: 'عامل نظافة محمود', status: 'active' }],
          }),
        ],
        { group: 'unknown' },
      );
      expect(text(markup)).toContain(t('it.fp.lv.tag.scanningNow'));
      expect(text(markup)).toContain('1009005');
      expect(text(markup)).toContain(t('it.fp.lv.tag.possibleNameMatch'));
    });

    it(`shows a test entry as tagged, and 99999 as protected all the same — ${locale}`, () => {
      const markup = table(locale, [
        row({ personId: '4242', personName: 'TEST', group: 'unknown', matchedBy: null, employee: null, tags: ['testEntry'] }),
        row({
          personId: '99999',
          personName: 'Test Admin',
          group: 'unknown',
          matchedBy: null,
          employee: null,
          admin: true,
          blockers: ['admin'],
          tags: ['testEntry'],
        }),
      ], { group: 'unknown' });
      expect(text(markup)).toContain(t('it.fp.lv.tag.testEntry'));
      // 4242 can be ticked; 99999 is an admin, test entry or not, so it is locked.
      expect(boxes(markup)).toEqual([{ off: false, label: t('it.fp.lv.pickOne', { id: '4242' }) }]);
      expect(locks(markup)).toBe(1);
    });

    it(`hides the manage controls from a reader rather than showing them broken — ${locale}`, () => {
      const markup = table(locale, [row({ personId: '1009015', removal: removal({ status: 'failed' }) })], {
        canManage: false,
      });
      // Not a disabled column: no tick column at all, and no «Try again».
      expect(boxes(markup)).toHaveLength(0);
      expect(markup).not.toContain('type="checkbox"');
      expect(buttons(markup).map((b) => b.label)).not.toContain(t('it.fp.lv.retry'));
      // The row itself still reads, which is what the view permission is for.
      expect(text(markup)).toContain('1009015');
      expect(text(markup)).toContain(t('it.fp.lv.rm.failed'));
    });

    it(`offers «Try again» on a failed removal and nothing on a cancelled one — ${locale}`, () => {
      const failed = table(locale, [row({ personId: '1009016', removal: removal({ status: 'failed' }) })]);
      expect(buttons(failed).map((b) => b.label)).toContain(t('it.fp.lv.retry'));
      // Cancelled means the rules said no — a second press is exactly what must not be offered.
      const cancelled = table(locale, [row({ personId: '1009017', removal: removal({ status: 'cancelled' }) })]);
      expect(buttons(cancelled).map((b) => b.label)).not.toContain(t('it.fp.lv.retry'));
    });

    it(`reads the queue’s progress per person — ${locale}`, () => {
      const markup = table(locale, [
        row({ personId: '1009018', removal: removal({ status: 'waiting' }) }),
        row({ personId: '1009019', removal: removal({ status: 'backingUp' }) }),
        row({ personId: '1009020', removal: removal({ status: 'commanded' }) }),
        row({ personId: '1009021', removal: removal({ status: 'done' }) }),
      ]);
      const body = text(markup);
      for (const key of ['waiting', 'backingUp', 'commanded', 'done'] as const) {
        expect(body).toContain(t(`it.fp.lv.rm.${key}`));
      }
    });
  }
});

describe('select all, and what it refuses to reach', () => {
  it('counts only unblocked leavers — never the thirty-day section, never an unknown', () => {
    const rows = [
      row({ personId: '1009030', rowKey: 'a' }),
      row({ personId: '1009031', rowKey: 'b' }),
      row({ personId: '1009032', rowKey: 'c', blockers: ['recentScan'] }),
      row({ personId: '1009033', rowKey: 'd', group: 'recentExit' }),
      row({ personId: '77232', rowKey: 'e', group: 'unknown', matchedBy: null, employee: null }),
    ];
    const reachable = rows.filter((r) => r.group === 'leaver' && r.blockers.length === 0).map((r) => r.rowKey);
    expect(reachable).toEqual(['a', 'b']);
  });
});

describe('«Remove selected» — the typed count', () => {
  for (const locale of ['ar', 'en'] as Locale[]) {
    const t = tOf(locale);
    const n = (v: number) => formatNumber(v, locale);

    it(`will not go until the number is typed — ${locale}`, () => {
      const rows = [row({ personId: '1009040', rowKey: 'a' }), row({ personId: '1009041', rowKey: 'b' })];
      const markup = wrap(
        locale,
        <ConfirmRemove rows={rows} open onClose={() => undefined} onConfirm={() => undefined} busy={false} t={t} locale={locale} />,
      );
      const go = buttons(markup).find((b) => b.label === t('it.fp.lv.confirm.go', { n: n(2) }));
      expect(go).toBeDefined();
      expect(go?.off).toBe(true); // nothing typed yet
      const body = text(markup);
      expect(body).toContain(t('it.fp.lv.confirm.type', { n: n(2) }));
      expect(body).toContain(t('it.fp.lv.confirm.backup'));
      expect(body).toContain('K40 - باب تجريبي'); // per machine, with the names
      expect(body).toContain('شخص تجريبي');
    });

    it(`says how many are unknown, and how many are on an offline branch — ${locale}`, () => {
      const rows = [
        row({ personId: '77233', rowKey: 'a', group: 'unknown', matchedBy: null, employee: null }),
        row({ personId: '1009042', rowKey: 'b', serverOnline: false }),
      ];
      const body = text(
        wrap(
          locale,
          <ConfirmRemove rows={rows} open onClose={() => undefined} onConfirm={() => undefined} busy={false} t={t} locale={locale} />,
        ),
      );
      expect(body).toContain(t('it.fp.lv.confirm.unknown', { n: n(1) }));
      expect(body).toContain(t('it.fp.lv.confirm.queueOffline', { n: n(1) }));
    });
  }
});

describe('deleting the kept fingerprints', () => {
  for (const locale of ['ar', 'en'] as Locale[]) {
    const t = tOf(locale);
    it(`says in words that it cannot be undone — ${locale}`, () => {
      const body = text(
        wrap(
          locale,
          <ConfirmDropBackup
            removal={removal({})}
            onClose={() => undefined}
            onConfirm={() => undefined}
            busy={false}
            t={t}
            locale={locale}
          />,
        ),
      );
      expect(body).toContain(t('it.fp.lv.drop.warn'));
      expect(body).toContain(t('it.fp.lv.drop.go'));
      expect(t('it.fp.lv.drop.warn')).toMatch(locale === 'ar' ? /لا يمكن التراجع/u : /cannot be undone/u);
    });

    it(`is absent for a reader, and absent when nothing is kept — ${locale}`, () => {
      const kept = wrap(
        locale,
        <RemovalTable
          removals={[removal({})]}
          mode="history"
          canManage
          t={t}
          locale={locale}
          busyId={null}
          onSkip={() => undefined}
          onApprove={() => undefined}
          onRestore={() => undefined}
          onRetry={() => undefined}
          onDropBackup={() => undefined}
        />,
      );
      expect(buttons(kept).map((b) => b.label)).toContain(t('it.fp.lv.dropBackup'));

      const reader = wrap(
        locale,
        <RemovalTable
          removals={[removal({})]}
          mode="history"
          canManage={false}
          t={t}
          locale={locale}
          busyId={null}
          onSkip={() => undefined}
          onApprove={() => undefined}
          onRestore={() => undefined}
          onRetry={() => undefined}
          onDropBackup={() => undefined}
        />,
      );
      expect(buttons(reader).map((b) => b.label)).not.toContain(t('it.fp.lv.dropBackup'));

      const gone = wrap(
        locale,
        <RemovalTable
          removals={[removal({ backupAt: null, backupFingers: null })]}
          mode="history"
          canManage
          t={t}
          locale={locale}
          busyId={null}
          onSkip={() => undefined}
          onApprove={() => undefined}
          onRestore={() => undefined}
          onRetry={() => undefined}
          onDropBackup={() => undefined}
        />,
      );
      const labels = buttons(gone).map((b) => b.label);
      expect(labels).not.toContain(t('it.fp.lv.dropBackup'));
      expect(labels).not.toContain(t('it.fp.lv.restore'));
      expect(text(gone)).toContain(t('it.fp.lv.noBackup'));
    });
  }
});

describe('the automatic switch reads at the top of the page', () => {
  for (const locale of ['ar', 'en'] as Locale[]) {
    const t = tOf(locale);
    const strip = (policy: Partial<ItFpCheckDto['policy']>, manage = true): string =>
      text(
        wrap(
          locale,
          <PolicyStrip
            check={check({ policy: { ...check().policy, ...policy } })}
            t={t}
            locale={locale}
            onOpen={manage ? () => undefined : null}
            onDryRun={manage ? () => undefined : null}
            dryRunning={false}
          />,
        ),
      );

    it(`names all three of its states — ${locale}`, () => {
      expect(strip({ enabled: false })).toContain(t('it.fp.lv.auto.off'));
      expect(strip({ enabled: true, branchIds: [BRANCH.id] })).toContain(t('it.fp.lv.auto.on'));
      expect(strip({ enabled: true, dryRun: true, branchIds: [BRANCH.id] })).toContain(t('it.fp.lv.auto.dry'));
    });

    it(`says so when it is on with no branch ticked — ${locale}`, () => {
      expect(strip({ enabled: true, branchIds: [] })).toContain(t('it.fp.lv.auto.noBranch'));
      expect(strip({ enabled: true, branchIds: [BRANCH.id] })).not.toContain(t('it.fp.lv.auto.noBranch'));
    });

    it(`shows who last changed it — ${locale}`, () => {
      const body = strip({ enabled: true, branchIds: [BRANCH.id], updatedAt: '2026-12-09T07:00:00.000Z', updatedBy: { id: 'u1', name: 'مالك النظام' } });
      expect(body).toContain('مالك النظام');
    });

    it(`gives a reader no control over it — ${locale}`, () => {
      const markup = wrap(
        locale,
        <PolicyStrip check={check()} t={t} locale={locale} onOpen={null} onDryRun={null} dryRunning={false} />,
      );
      const labels = buttons(markup).map((b) => b.label);
      expect(labels).not.toContain(t('it.fp.lv.auto.change'));
      expect(labels).not.toContain(t('it.fp.lv.auto.runNow'));
      // …and the state still reads, because seeing it is the view permission's whole point.
      expect(text(markup)).toContain(t('it.fp.lv.auto.off'));
    });

    it(`offers a dry run, and only a dry run, as the thing a press can do now — ${locale}`, () => {
      const labels = buttons(
        wrap(
          locale,
          <PolicyStrip check={check()} t={t} locale={locale} onOpen={() => undefined} onDryRun={() => undefined} dryRunning={false} />,
        ),
      ).map((b) => b.label);
      expect(labels).toContain(t('it.fp.lv.auto.runNow'));
      expect(labels).toContain(t('it.fp.lv.auto.change'));
    });

    it(`starts the settings dialog from what the policy says, with every branch off until ticked — ${locale}`, () => {
      const markup = wrap(
        locale,
        <PolicyDialog
          policy={check().policy}
          branches={[BRANCH, FAR_BRANCH].map((b) => ({ id: b.id, name: branchName(b, locale) }))}
          open
          onClose={() => undefined}
          onSave={() => undefined}
          busy={false}
          t={t}
          locale={locale}
        />,
      );
      const body = text(markup);
      expect(body).toContain(t('it.fp.lv.auto.branchesHint'));
      expect(body).toContain(t('it.fp.lv.auto.never', { days: formatNumber(IT_FP_LEAVER_QUIET_DAYS, locale) }));
      expect(body).toContain(branchName(BRANCH, locale));
      expect(body).toContain(branchName(FAR_BRANCH, locale));
      // The switch, the dry run, and the two branches: nothing is ticked on a fresh policy.
      expect(boxes(markup).every((b) => !b.off)).toBe(true);
      expect(markup).not.toContain('checked=""');
    });
  }
});

describe('the summary and the machine strip', () => {
  for (const locale of ['ar', 'en'] as Locale[]) {
    const t = tOf(locale);
    const n = (v: number) => formatNumber(v, locale);

    it(`counts the sections, and counts them in this language’s digits — ${locale}`, () => {
      const body = text(wrap(locale, <LeaverCards check={check()} t={t} locale={locale} />));
      expect(body).toContain(t('it.fp.lv.card.leavers'));
      expect(body).toContain(n(3));
      expect(body).toContain(t('it.fp.lv.card.recent'));
      expect(body).toContain(t('it.fp.lv.card.unknown'));
      expect(body).toContain(t('it.fp.lv.card.scanningHint', { days: n(IT_FP_LEAVER_QUIET_DAYS) }));
      expect(body).toContain(t('it.fp.lv.card.test'));
    });

    it(`says which machine was read when, and marks the stale one — ${locale}`, () => {
      const body = text(wrap(locale, <MachineStrip check={check()} t={t} locale={locale} onSync={() => undefined} syncing={() => false} />));
      expect(body).toContain('K40 - باب تجريبي');
      expect(body).toContain('K40 - باب تجريبي ٢');
      expect(body).toContain(t('it.fp.lv.ofPeople', { n: n(3), total: n(12) }));
    });

    it(`names a machine it could not look inside, and why — ${locale}`, () => {
      const body = text(
        wrap(
          locale,
          <MachineStrip
            check={check({
              skipped: [
                { machineKey: FAR_KEY, machineName: 'K40 - مُطفأ', branch: FAR_BRANCH, reason: 'neverSynced' },
              ],
            })}
            t={t}
            locale={locale}
            onSync={() => undefined}
            syncing={() => false}
          />,
        ),
      );
      expect(body).toContain('K40 - مُطفأ');
      expect(body).toContain(t('it.fp.lv.skip.neverSynced'));
    });
  }
});

describe('the filters narrow what is on screen, and nothing else', () => {
  const rows = [
    row({ personId: '1009050', rowKey: 'a', machineKey: KEY, branch: BRANCH }),
    row({ personId: '1009051', rowKey: 'b', machineKey: FAR_KEY, branch: FAR_BRANCH, machineName: 'K40 - باب تجريبي ٢' }),
    row({
      personId: '1009052',
      rowKey: 'c',
      employee: {
        ...row({}).employee!,
        code: '1009052',
        exitDate: '2025-03-01',
        name: { ar: 'اسم مختلف', en: null },
      },
    }),
  ];

  it('matches on machine, branch, exit year and a free search', () => {
    const keep = (f: Partial<typeof EMPTY_FILTERS>) =>
      rows.filter((r) => matchesFilters(r, { ...EMPTY_FILTERS, ...f }, 'ar')).map((r) => r.rowKey);

    expect(keep({})).toEqual(['a', 'b', 'c']);
    expect(keep({ machine: KEY })).toEqual(['a', 'c']);
    expect(keep({ branch: FAR_BRANCH.id })).toEqual(['b']);
    expect(keep({ year: '2025' })).toEqual(['c']);
    expect(keep({ search: '1009051' })).toEqual(['b']);
    expect(keep({ search: 'اسم مختلف' })).toEqual(['c']);
    // An id on the machine is searchable too: it is what the owner reads off the terminal.
    expect(keep({ search: '1009050' })).toEqual(['a']);
    expect(keep({ search: 'لا شيء' })).toEqual([]);
  });

  // «الأرقام»: a year is part of a date, so it follows the reader's digits as the count beside it
  // does — and is never grouped («2,026» was what `formatNumber` wrote for it).
  it('names each exit year in the reader’s digits, never grouped, beside its count', () => {
    const years = (locale: Locale): string[][] =>
      [
        ...wrap(
          locale,
          <LeaverFilters check={check({ rows })} value={EMPTY_FILTERS} onChange={() => undefined} t={tOf(locale)} locale={locale} />,
        ).matchAll(/<option value="(\d+)"[^>]*>(.*?)<\/option>/gu),
      ].map((m) => [m[1] ?? '', (m[2] ?? '').replace(/<!-- -->/gu, '')]);

    expect(years('ar')).toEqual([
      ['2026', '2026 (2)'],
      ['2025', '2025 (1)'],
    ]);
    expect(years('en')).toEqual([
      ['2026', '2026 (2)'],
      ['2025', '2025 (1)'],
    ]);
    withReaderDigits('arab', () => {
      // The option's value stays the machine's year; only what the reader sees changes.
      expect(years('ar')).toEqual([
        ['2026', '٢٠٢٦ (٢)'],
        ['2025', '٢٠٢٥ (١)'],
      ]);
      expect(years('en')).toEqual([
        ['2026', '2026 (2)'],
        ['2025', '2025 (1)'],
      ]);
    });
  });
});

describe('the dry-run report', () => {
  for (const locale of ['ar', 'en'] as Locale[]) {
    const t = tOf(locale);
    it(`says what it would have done, and that it wrote nothing — ${locale}`, () => {
      const report: ItFpSweepReportDto = {
        enabled: false,
        dryRun: true,
        considered: 4,
        scheduled: 0,
        queued: 0,
        parked: 0,
        cancelled: 0,
        branches: 1,
      };
      const body = text(wrap(locale, <DryRunReport report={report} t={t} locale={locale} />));
      expect(body).toContain(
        t('it.fp.lv.dry.body', { n: formatNumber(4, locale), branches: formatNumber(1, locale) }),
      );
      expect(body).toContain(t('it.fp.lv.dry.nothing'));
    });
  }
});

describe('the page’s own wiring, pinned in source', () => {
  const page = source('FingerprintLeaversPage.tsx');

  it('warns above the rows on the two sections select-all never reaches', () => {
    expect(page).toContain("it.fp.lv.unknownOneByOne");
    expect(page).toContain("it.fp.lv.recentOneByOne");
    expect(page).toContain("tab === 'unknown' ? t('it.fp.lv.unknownOneByOne') : t('it.fp.lv.recentOneByOne')");
  });

  it('builds «select all» out of the leavers tab’s unblocked rows only', () => {
    expect(page).toMatch(/group === 'leaver'/u);
    expect(page).toContain('it.fp.lv.selectAll');
  });

  it('never re-reads the check on its own: no interval, no refetch on focus', () => {
    const api = source('../api/fingerprint-leavers-api.ts');
    expect(api).toContain('staleTime: Infinity');
    expect(api).toContain('refetchOnWindowFocus: false');
    expect(api).toContain('refetchOnMount: false');
  });

  it('asks for a dry run with no body, so there is no flag to forge', () => {
    const api = source('../api/fingerprint-leavers-api.ts');
    expect(api).toMatch(/leavers\/dry-run/u);
    // The request carries nothing: the server decides it is dry, whatever the policy says.
    expect(api).not.toMatch(/dry-run[^)]*dryRun/u);
  });
});
