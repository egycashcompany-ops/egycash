// What «تحديد موقف الموظفين» and its dialog SHOW, asserted as markup facts (attendance-status-officers-
// design.md §4.9, §10 PR 5).
//
// No DOM here, so nothing is typed and no radio is ticked: what a static render proves is what each
// surface offers. The page: a row's columns, the older-day note only outside the direct window, one
// «تحديد الموقف» per row, the empty state, and the groups filter only for a reader with two groups.
// The dialog: every outcome a row offers with none chosen, «إجازة» only inside the window, the
// reason required and Save off until the form is complete. And the source: the page and the dialog
// call the officer's four endpoints and nothing else but the keyless list of corrections waiting for the
// reader — an officer holds no other key.
//
// Expected words come from the catalog itself (`translate`).
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import {
  type Locale,
  type MeDto,
  type Paginated,
  type StatusOfficerDayDto,
  type StatusOfficerMyGroupDto,
} from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { formatDate } from '../../../shared/lib/format';
import { listKey } from '../../../shared/lib/query-keys';
import { authSlice } from '../../../store/authSlice';
import { localeSlice } from '../../../store/localeSlice';
import { uiSlice } from '../../../store/uiSlice';
import { StatusDecisionDialog } from './components/StatusDecisionDialog';
import { cairoTime } from './components/minutes';
import {
  STATUS_DECISIONS_PAGE_SIZE,
  StatusDecisionsPage,
  statusDaysPageBeyondEnd,
  statusDaysParams,
} from './pages/StatusDecisionsPage';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});

// A save in flight, for the dialog's held fields: the real hook, reported as running.
const saving = vi.hoisted(() => ({ now: false }));
vi.mock('./api/attendance-queries', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('./api/attendance-queries');
  const record = actual.useRecordStatusOfficerOutcome as () => Record<string, unknown>;
  return {
    ...actual,
    useRecordStatusOfficerOutcome: () => {
      const real = record();
      return saving.now ? { ...real, isPending: true } : real;
    },
  };
});

const HERE = dirname(fileURLToPath(import.meta.url));

// ── Fixtures ────────────────────────────────────────────────────────────────

const day = (over: Partial<StatusOfficerDayDto> = {}): StatusOfficerDayDto => ({
  employeeId: '64b7f0c2a1b2c3d4e5f60701',
  employeeCode: 'EMP-0042',
  employeeName: 'سارة أحمد',
  employeeBranch: { ar: 'فرع المهندسين', en: 'Mohandessin branch' },
  employeeDepartment: { ar: 'الخزينة', en: 'Treasury' },
  employeeSection: { ar: 'العدّ', en: 'Counting' },
  employeeJobTitle: { ar: 'أمين خزينة', en: 'Teller' },
  date: '2026-12-13',
  status: 'noRecord',
  // 07:00 UTC is 09:00 in Cairo in December.
  expectedStartAt: '2026-12-13T07:00:00.000Z',
  expectedEndAt: '2026-12-13T15:00:00.000Z',
  landsPendingHr: false,
  leaveNeedsHr: false,
  ...over,
});

const older = day({
  employeeId: '64b7f0c2a1b2c3d4e5f60702',
  employeeCode: 'EMP-0107',
  employeeName: 'محمود علي',
  employeeDepartment: null,
  employeeSection: null,
  employeeJobTitle: null,
  date: '2026-11-20',
  status: 'absent',
  expectedStartAt: null,
  expectedEndAt: null,
  landsPendingHr: true,
});

const paged = (
  items: StatusOfficerDayDto[],
  meta: Partial<Paginated<StatusOfficerDayDto>['meta']> = {},
): Paginated<StatusOfficerDayDto> => ({
  items,
  meta: {
    page: 1,
    pageSize: STATUS_DECISIONS_PAGE_SIZE,
    totalItems: items.length,
    totalPages: 1,
    ...meta,
  },
});

const group = (id: string, name: string): StatusOfficerMyGroupDto => ({ id, name, memberCount: 3 });

const OFFICER: MeDto = {
  id: 'u-1',
  email: null,
  username: 'officer',
  mustChangePassword: false,
  name: { firstName: { ar: 'منى', en: 'Mona' }, lastName: { ar: 'حسن', en: 'Hassan' } },
  locale: 'ar',
  theme: 'system',
  navLayout: 'rail',
  branchId: null,
  branchIds: [],
  employeeId: 'e-1',
  // The managed role's one key, at `own` scope: nothing else.
  permissions: { 'attendance.decideAsStatusOfficer': 'own' },
  isPrivileged: false,
  flags: {},
  totpEnabled: false,
  external: null,
};

const wrap = (node: JSX.Element, locale: Locale, build: (qc: QueryClient) => void): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
      auth: { me: OFFICER, status: 'signedIn' as const },
      ui: { theme: 'light' as const, sidebarOpen: false },
    },
  });
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnMount: false } },
  });
  build(qc);
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={qc}>{node}</QueryClientProvider>
    </Provider>,
  );
};

const renderPage = ({
  locale = 'en',
  path = '/attendance/status-decisions',
  rows = [day(), older],
  params = statusDaysParams({}),
  groups = [group('g1', 'Treasury officers')],
  meta = {},
}: {
  locale?: Locale;
  path?: string;
  rows?: StatusOfficerDayDto[];
  params?: ReturnType<typeof statusDaysParams>;
  groups?: StatusOfficerMyGroupDto[];
  meta?: Partial<Paginated<StatusOfficerDayDto>['meta']>;
} = {}): string =>
  wrap(
    <MemoryRouter initialEntries={[path]}>
      <StatusDecisionsPage />
    </MemoryRouter>,
    locale,
    (qc) => {
      qc.setQueryData(listKey('hr', 'attendanceStatusDays', params), paged(rows, meta));
      qc.setQueryData(listKey('hr', 'attendanceStatusGroups', {}), groups);
    },
  );

const renderDialog = (row: StatusOfficerDayDto, locale: Locale = 'en'): string =>
  wrap(<StatusDecisionDialog row={row} onClose={() => undefined} />, locale, () => undefined);

const en = (key: string): string => translate('en', key);
const ar = (key: string): string => translate('ar', key);

/** React escapes `'` and `&` in text; compare against what it actually writes. */
const html = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/'/g, '&#x27;').replace(/"/g, '&quot;');

const count = (markup: string, needle: string): number => markup.split(needle).length - 1;

// ── The page ────────────────────────────────────────────────────────────────

describe('«تحديد موقف الموظفين» — the officer’s worklist', () => {
  it('names the page and its place in Attendance', () => {
    const markup = renderPage();
    expect(markup).toContain(html(en('attendance.statusDecisions.title')));
    expect(markup).toContain(en('attendance.module.title'));
    expect(renderPage({ locale: 'ar' })).toContain(ar('attendance.statusDecisions.title'));
  });

  it('shows a row’s date, code, name, department / section, job title, branch, status and hours', () => {
    const markup = renderPage();
    expect(markup).toContain(formatDate('2026-12-13', 'en'));
    expect(markup).toContain('EMP-0042');
    expect(markup).toContain('سارة أحمد');
    expect(markup).toContain('Treasury / Counting');
    expect(markup).toContain('Teller');
    expect(markup).toContain('Mohandessin branch');
    expect(markup).toContain(en('attendance.dayStatus.noRecord'));
    expect(markup).toContain(en('attendance.dayStatus.absent'));
    expect(markup).toContain(
      `${cairoTime('2026-12-13T07:00:00.000Z', 'en')} → ${cairoTime('2026-12-13T15:00:00.000Z', 'en')}`,
    );
    for (const key of [
      'attendance.days.date',
      'attendance.statusDecisions.col.code',
      'attendance.statusDecisions.col.name',
      'attendance.statusDecisions.col.placement',
      'attendance.statusDecisions.col.jobTitle',
      'attendance.daily.branch',
      'attendance.days.status',
      'attendance.daily.expected',
    ]) {
      expect(markup, key).toContain(html(en(key)));
    }
    // The names a row is placed by are in the reader's language.
    const arabic = renderPage({ locale: 'ar' });
    expect(arabic).toContain('الخزينة / العدّ');
    expect(arabic).toContain('فرع المهندسين');
  });

  it('names no expected hours while nobody on the list has any', () => {
    const markup = renderPage({ rows: [day({ expectedStartAt: null, expectedEndAt: null })] });
    expect(markup).toContain('EMP-0042');
    expect(markup).not.toContain(html(en('attendance.daily.expected')));
  });

  it('says only on a day outside the direct window that its outcome waits for HR', () => {
    expect(count(renderPage(), en('attendance.statusDecisions.oldDay'))).toBe(1);
    expect(renderPage({ rows: [day()] })).not.toContain(en('attendance.statusDecisions.oldDay'));
    expect(count(renderPage({ locale: 'ar' }), ar('attendance.statusDecisions.oldDay'))).toBe(1);
  });

  it('offers one «تحديد الموقف» per row', () => {
    const markup = renderPage();
    expect(count(markup, 'data-status-action="decide"')).toBe(2);
    expect(count(renderPage({ rows: [day()] }), 'data-status-action="decide"')).toBe(1);
    expect(renderPage({ locale: 'ar' })).toContain(ar('attendance.statusDecisions.action'));
  });

  it('says nothing is waiting when there is nothing, and nothing matches when narrowed', () => {
    const none = renderPage({ rows: [] });
    expect(none).toContain(en('attendance.statusDecisions.empty.none'));
    expect(none).toContain(en('attendance.statusDecisions.empty.noneHint'));
    expect(none).not.toContain('data-status-action');
    const narrowed = renderPage({
      rows: [],
      path: '/attendance/status-decisions?q=EMP-9',
      params: statusDaysParams({ q: 'EMP-9' }),
    });
    expect(narrowed).toContain(en('attendance.statusDecisions.empty.filtered'));
    expect(narrowed).not.toContain(en('attendance.statusDecisions.empty.none'));
  });

  it('does not say nothing is waiting on a page past the last while days still wait', () => {
    // 26 days, the one on page 2 settled: page 2 answers nothing, with the true totals.
    const emptied = renderPage({
      rows: [],
      path: '/attendance/status-decisions?page=2',
      params: statusDaysParams({ page: 2 }),
      meta: { page: 2, totalItems: 25, totalPages: 1 },
    });
    expect(emptied).not.toContain(en('attendance.statusDecisions.empty.none'));
    expect(emptied).not.toContain(en('attendance.statusDecisions.empty.filtered'));
    // The table shows itself loading until the page moves back to the last one.
    expect(emptied).toContain('animate-pulse');
    // And it moves back: to the last page there is, never past it, and nowhere for an empty list.
    expect(statusDaysPageBeyondEnd(2, { totalItems: 25, totalPages: 1 })).toBe(1);
    expect(statusDaysPageBeyondEnd(4, { totalItems: 60, totalPages: 3 })).toBe(3);
    expect(statusDaysPageBeyondEnd(2, { totalItems: 30, totalPages: 2 })).toBeNull();
    expect(statusDaysPageBeyondEnd(2, { totalItems: 0, totalPages: 1 })).toBeNull();
  });

  it('names the search box and the day filter for a reader who cannot see them', () => {
    const markup = renderPage();
    expect(markup).toMatch(
      new RegExp(`<input type="search"[^>]*aria-label="${en('attendance.daily.search')}"`),
    );
    expect(markup).toMatch(
      new RegExp(
        `<input[^>]*type="date"[^>]*aria-label="${en('attendance.statusDecisions.filter.day')}"`,
      ),
    );
  });

  it('asks the day in the address bar as `from` equal to `to`', () => {
    const markup = renderPage({
      rows: [day()],
      path: '/attendance/status-decisions?day=2026-12-13',
      params: statusDaysParams({ day: '2026-12-13' }),
    });
    expect(markup).toContain('EMP-0042');
    expect(markup).toContain('value="2026-12-13"');
  });

  it('ignores a day in the address bar that is not one: nothing narrowed, nothing to reset', () => {
    const markup = renderPage({
      path: '/attendance/status-decisions?day=garbage&page=abc',
      params: statusDaysParams({}),
    });
    expect(markup).toContain('EMP-0042');
    expect(markup).not.toContain('value="garbage"');
    expect(markup).not.toContain(`aria-label="${en('common.filters.clear')}"`);
  });

  it('asks only the reader’s own groups, so a group they do not hold leaves the list showing', () => {
    // A link another officer shared, or a group HR has since taken this officer off.
    const mine = [group('g1', 'Treasury officers'), group('g2', 'Night shift')];
    const foreign = renderPage({
      path: '/attendance/status-decisions?group=g-not-mine',
      groups: mine,
      params: statusDaysParams({}),
    });
    // The groups filter's count of what is chosen.
    const chosen = (markup: string): string | undefined =>
      /rounded-full bg-brand-600[^>]*>(\d+)</.exec(markup)?.[1];
    expect(foreign).toContain('EMP-0042');
    // Nothing is counted as chosen, and nothing offers a reset.
    expect(chosen(foreign)).toBeUndefined();
    expect(foreign).not.toContain(`aria-label="${en('common.filters.clear')}"`);
    // An own group among them is still asked.
    const own = renderPage({
      path: '/attendance/status-decisions?group=g2,g-not-mine',
      groups: mine,
      rows: [day()],
      params: statusDaysParams({ groupIds: ['g2'] }),
    });
    expect(own).toContain('EMP-0042');
    expect(chosen(own)).toBe('1');
  });

  it('writes an Arabic date isolated, never in a left-to-right box that reorders its marks', () => {
    // formatDate's Arabic carries right-to-left marks between the parts: inside `dir="ltr"`,
    // 14/12/2026 read «142026/12/».
    const date = formatDate('2026-12-13', 'ar');
    const boxed = new RegExp(`dir="ltr"[^>]*>${date.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}`);
    const page = renderPage({ locale: 'ar' });
    expect(page).toContain(`<bdi class="text-xs">${date}</bdi>`);
    expect(page).not.toMatch(boxed);
    const dialog = renderDialog(day(), 'ar');
    expect(dialog).toContain(`<bdi>${date}</bdi>`);
    expect(dialog).not.toMatch(boxed);
  });

  it('shows the groups filter only to a reader with two groups or more', () => {
    const label = en('attendance.statusDecisions.filter.groups');
    expect(renderPage()).not.toContain(label);
    expect(
      renderPage({ groups: [group('g1', 'Treasury officers'), group('g2', 'Night shift')] }),
    ).toContain(label);
  });
});

// ── The dialog ──────────────────────────────────────────────────────────────

describe('«تحديد الموقف» — the dialog', () => {
  const radios = (markup: string): string[] =>
    [...markup.matchAll(/<input type="radio"[^>]*>/g)].map((m) => m[0]);

  it('offers every outcome inside the window, «إجازة» among them, with none chosen', () => {
    const markup = renderDialog(day());
    const offered = radios(markup);
    expect(offered).toHaveLength(7);
    expect(offered.filter((radio) => radio.includes('checked'))).toEqual([]);
    for (const outcome of [
      'present',
      'absent',
      'rest',
      'substitute',
      'leave',
      'mission',
      'other',
    ]) {
      expect(markup, outcome).toContain(`value="${outcome}"`);
      expect(markup, outcome).toContain(html(en(`attendance.statusDecisions.outcome.${outcome}`)));
    }
    expect(markup).toContain(html(en('attendance.statusDecisions.dialog.title')));
    // The group carries its question: the Field's label above it is tied to no control.
    expect(markup).toContain(
      `role="radiogroup" aria-label="${en('attendance.statusDecisions.dialog.outcome')}"`,
    );
  });

  it('does not offer «إجازة» on an older day, and says the outcome will wait for HR', () => {
    const markup = renderDialog(older);
    expect(radios(markup)).toHaveLength(6);
    expect(markup).not.toContain('value="leave"');
    expect(markup).toContain(en('attendance.statusDecisions.oldDay'));
    expect(renderDialog(day())).not.toContain(en('attendance.statusDecisions.oldDay'));
  });

  it('requires a reason, and keeps Save off until the form is complete', () => {
    const markup = renderDialog(day());
    expect(markup).toMatch(
      new RegExp(`<textarea[^>]*aria-label="${en('attendance.decision.reason')}"`),
    );
    // The reason's label carries the required mark.
    expect(markup).toMatch(new RegExp(`${en('attendance.decision.reason')}<span[^>]*> \\*</span>`));
    expect(markup).toMatch(/<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*Save/);
  });

  it('shows the fields of no outcome before one is chosen', () => {
    const markup = renderDialog(day());
    expect(markup).not.toContain('type="time"');
    expect(markup).not.toContain(en('attendance.decision.substituteFor'));
    expect(markup).not.toContain(en('leave.request.type'));
  });

  it('holds every field while a save is in flight', () => {
    // What is sent is what the dialog shows: a change made meanwhile would not be the one saved,
    // and a refusal would answer a form no longer on screen.
    expect(renderDialog(day())).not.toMatch(/<fieldset[^>]*disabled/);
    saving.now = true;
    try {
      const markup = renderDialog(day());
      const held = /<fieldset disabled=""[^>]*>([\s\S]*)<\/fieldset>/.exec(markup)?.[1] ?? '';
      expect(radios(held)).toHaveLength(7);
      expect(held).toMatch(/<textarea/);
    } finally {
      saving.now = false;
    }
  });

  it('names the outcome group apart from the page’s status column, in both languages', () => {
    // In English both had read "Status": a STATUS column showing "No record", and a "Status" group
    // of Present, Leave and the rest.
    for (const locale of ['en', 'ar'] as const) {
      expect(translate(locale, 'attendance.statusDecisions.dialog.outcome'), locale).not.toBe(
        translate(locale, 'attendance.days.status'),
      );
    }
  });

  it('speaks Arabic to an Arabic reader', () => {
    const markup = renderDialog(day(), 'ar');
    expect(markup).toContain(ar('attendance.statusDecisions.dialog.title'));
    expect(markup).toContain(ar('attendance.statusDecisions.outcome.absent'));
    expect(markup).toContain(ar('common.save'));
    expect(markup).toContain(ar('common.cancel'));
  });
});

// ── The source ──────────────────────────────────────────────────────────────

describe('the page and the dialog call only the officer’s endpoints', () => {
  const read = (file: string): string => readFileSync(resolve(HERE, file), 'utf8');
  const PAGE = read('pages/StatusDecisionsPage.tsx');
  const DIALOG = read('components/StatusDecisionDialog.tsx');
  const QUERIES = read('api/attendance-queries.ts');
  const API = read('api/attendance-api.ts');

  const OFFICER_HOOKS: Record<string, string> = {
    useMyStatusOfficerGroups: 'listMyStatusOfficerGroups',
    useMyStatusOfficerDays: 'listMyStatusOfficerDays',
    useStatusOfficerLeaveTypes: 'listStatusOfficerLeaveTypes',
    useRecordStatusOfficerOutcome: 'recordStatusOfficerOutcome',
  };
  // React's, the router's, the store's and the catalog's — none of them reads the server.
  const PLAIN_HOOKS = ['useState', 'useEffect', 'useSearchParams', 'useT', 'useAppSelector'];
  // `/regularizations/pending-decisions` authenticates only: it answers by who the reader manages.
  const KEYLESS_HOOKS = ['usePendingRegularizations'];

  it('uses no hook but the four officer hooks, the keyless one and the plain ones', () => {
    for (const [file, source] of [
      ['StatusDecisionsPage.tsx', PAGE],
      ['StatusDecisionDialog.tsx', DIALOG],
    ] as const) {
      const called = new Set([...source.matchAll(/\b(use[A-Z]\w*)\s*[(<]/g)].map((m) => m[1]));
      const allowed = [...Object.keys(OFFICER_HOOKS), ...KEYLESS_HOOKS, ...PLAIN_HOOKS];
      expect(
        [...called].filter((hook) => !allowed.includes(hook ?? '')),
        file,
      ).toEqual([]);
      // No direct read either: no api module, no fetch, nothing from another module's queries.
      expect(source, file).not.toMatch(/attendance-api|leave-queries|(?<![.\w])fetch\(|\bapi\./);
      expect(source, file).not.toMatch(/useBranchOptions|EmployeeFace|PhotoUrl|\/hr\/leave-types/);
    }
  });

  it('reaches each officer hook’s endpoint under /hr/attendance/status-officers/', () => {
    for (const [hook, call] of Object.entries(OFFICER_HOOKS)) {
      const body = QUERIES.slice(QUERIES.indexOf(`export const ${hook} =`));
      const next = body.indexOf('\nexport const ', 1);
      expect(body.slice(0, next < 0 ? undefined : next), hook).toMatch(
        new RegExp(`\\bapi\\.${call}\\b`),
      );
      const fn = API.slice(API.indexOf(`export const ${call} =`));
      const end = fn.indexOf('\nexport const ', 1);
      expect(fn.slice(0, end < 0 ? undefined : end), call).toMatch(
        /'\/hr\/attendance\/status-officers\/|`\/hr\/attendance\/status-officers\//,
      );
    }
  });
});
