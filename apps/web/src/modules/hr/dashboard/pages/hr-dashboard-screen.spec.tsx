// The HR home page as it renders: each panel by its grant, every figure a link to its own list, the
// department narrowing what it narrows, and a read that failed saying so rather than reading as 0.
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  type HrDashboardDayDto,
  type HrDashboardMoveDto,
  type HrDashboardPeopleDto,
  type HrDashboardRecruitmentDto,
  type HrDashboardTodayDto,
  type HrDashboardTurnoverDto,
  type HrDashboardWaitingDto,
  type Locale,
  type MeDto,
} from '@ecms/contracts';
import { translate } from '../../../../platform/localization/i18n';
import { authSlice } from '../../../../store/authSlice';
import { localeSlice } from '../../../../store/localeSlice';
import { uiSlice } from '../../../../store/uiSlice';
import { HrDashboardPage } from './HrDashboardPage';

vi.useFakeTimers({ now: new Date('2026-12-28T10:00:00.000Z'), toFake: ['Date'] });

const ar = (key: string, params?: Record<string, string | number>): string =>
  translate('ar', key, params);
const name = (text: string) => ({ ar: text, en: text });

const DAY: HrDashboardDayDto = {
  came: 61,
  late: 7,
  notCome: 13,
  unregistered: 26,
  off: 22,
  onLeave: 5,
  noSchedule: 0,
};
const TODAY: HrDashboardTodayDto = {
  date: '2026-12-28',
  asOf: '2026-12-28T10:00:00.000Z',
  stillExpected: true,
  measured: true,
  total: DAY,
  branches: [{ branchId: 'b-1', name: name('فرع أول'), ...DAY }],
};
const PEOPLE: HrDashboardPeopleDto = {
  month: { from: '2026-12-01', to: '2026-12-28' },
  employees: 122,
  hired: 9,
  left: 4,
  branches: [{ branchId: 'b-1', name: name('فرع أول'), employees: 122, hired: 9, left: 4 }],
  attention: { idExpired: 31, idEnding: 8, probationEnding: 0, turning60: 2, noPhoto: 17 },
};
const TURNOVER: HrDashboardTurnoverDto = {
  period: { from: '2026-01-01', to: '2026-12-28' },
  months: Array.from({ length: 12 }, (_, i) => ({
    month: `2026-${String(i + 1).padStart(2, '0')}`,
    hired: i + 1,
    left: 3,
  })),
  hired: 78,
  left: 40,
  employees: 122,
  reasons: [
    { type: 'resignation', people: 30 },
    { type: 'termination', people: 10 },
  ],
  service: [
    { band: 'under3Months', people: 10 },
    { band: 'under1Year', people: 10 },
    { band: 'over1Year', people: 20 },
  ],
  departments: [{ departmentId: 'd-1', employees: 50, left: 25 }],
};
const MOVES: HrDashboardMoveDto[] = [
  {
    id: 'm-1',
    type: 'transfer',
    employeeId: 'e-1',
    code: '1',
    fullNameAr: 'موظف نموذج 1',
    date: '2026-12-28',
    jobTitle: name('سائق'),
    branch: name('فرع ثان'),
    moved: { from: name('فرع أول'), to: name('فرع ثان') },
  },
  {
    id: 'm-2',
    type: 'resignation',
    employeeId: 'e-2',
    code: '2',
    fullNameAr: 'موظف نموذج 2',
    date: '2026-12-27',
    jobTitle: name('سائق'),
    branch: name('فرع أول'),
    moved: null,
  },
];
const WAITING: HrDashboardWaitingDto = {
  rows: [
    { key: 'leaveRequests', count: 6, oldestAt: '2026-12-10T10:00:00.000Z' },
    { key: 'jobOffers', count: 0, oldestAt: null },
  ],
};
const RECRUITMENT: HrDashboardRecruitmentDto = {
  month: { from: '2026-12-01', to: '2026-12-28' },
  newApplicants: 88,
  stages: [
    {
      key: 'screening',
      kind: 'screening',
      refId: null,
      name: null,
      route: '/screening',
      count: 14,
      oldestAt: '2026-12-25T10:00:00.000Z',
    },
    {
      key: 'evaluation:p-1',
      kind: 'evaluation',
      refId: 'p-1',
      name: name('الكشف الطبي'),
      route: '/evaluations/phase/p-1',
      count: 27,
      oldestAt: '2026-12-01T10:00:00.000Z',
    },
  ],
};
const DEPARTMENTS = [
  { id: 'd-1', code: 'D1', name: name('الأمن'), parentId: 'b-1', catalogId: 'c-1' },
  { id: 'd-2', code: 'D2', name: name('الأمن'), parentId: 'b-2', catalogId: 'c-1' },
  { id: 'd-9', code: 'D9', name: name('الجودة'), parentId: 'b-2', catalogId: 'c-9' },
];

const ANSWERS: Record<string, unknown> = {
  today: TODAY,
  people: PEOPLE,
  turnover: TURNOVER,
  moves: MOVES,
  waiting: WAITING,
  recruitment: RECRUITMENT,
  'unknown-fingerprints': { count: 23 },
};
const GROUP: Record<string, string> = {
  today: 'today',
  people: 'people',
  turnover: 'people',
  moves: 'people',
  waiting: 'waiting',
  recruitment: 'hiring',
  'unknown-fingerprints': 'fingerprints',
};
/** Asked for only by whoever holds it, so nobody else has it in hand. */
const GRANT: Record<string, string> = {
  today: 'attendance.view',
  people: 'employee.view',
  turnover: 'employee.view',
  moves: 'employee.view',
  'unknown-fingerprints': 'attendanceDevice.view',
};
const EVERYTHING = [
  'hrDashboard.view',
  'employee.view',
  'attendance.view',
  'attendanceDevice.view',
];

const render = (
  permissions: string[],
  {
    path = '/hr-dashboard',
    departmentIds = '',
    answers = {},
    failed = [],
    me = {},
  }: {
    path?: string;
    departmentIds?: string;
    answers?: Record<string, unknown>;
    failed?: string[];
    me?: Partial<MeDto>;
  } = {},
): string => {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, retryOnMount: false, refetchOnMount: false } },
  });
  for (const [panel, answer] of Object.entries({ ...ANSWERS, ...answers })) {
    const grant = GRANT[panel];
    if (grant !== undefined && !permissions.includes(grant)) continue;
    const narrowed = ['today', 'people', 'turnover', 'moves'].includes(panel);
    const queryKey = ['hr', 'dashboard', GROUP[panel], panel, narrowed ? departmentIds : ''];
    if (!failed.includes(panel)) {
      qc.setQueryData(queryKey, answer);
      continue;
    }
    const query = qc.getQueryCache().build(qc, { queryKey });
    query.setState({
      ...query.state,
      status: 'error',
      error: new Error('boom'),
      errorUpdatedAt: 1,
      fetchStatus: 'idle',
    });
  }
  qc.setQueryData(['organization', 'departments', 'reference-options'], DEPARTMENTS);
  qc.setQueryData(
    ['organization', 'departments', 'reference-options', 'withInactive'],
    DEPARTMENTS,
  );
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale: 'ar' as Locale, dir: 'rtl' as const },
      auth: {
        me: {
          permissions: Object.fromEntries(permissions.map((key) => [key, 'organization'])),
          ...me,
        } as unknown as MeDto,
        status: 'signedIn' as const,
      },
      ui: { theme: 'light' as const, sidebarOpen: false },
    },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[path]}>
          <HrDashboardPage />
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  ).replaceAll('&amp;', '&');
};

/** The figure standing in the link that opens `to`. */
const figureAt = (html: string, to: string): string | undefined =>
  html
    .split('<a ')
    .slice(1)
    .find((part) => part.includes(`href="${to}"`))
    ?.split('</a>')[0]
    ?.replace(/^[^>]*>/, '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const OWN = 'origin=recruitment%2Cdirect';

describe('the HR home page', () => {
  it('opens every figure on the list it counts', () => {
    const html = render(EVERYTHING);
    const at = (to: string) => figureAt(html, to);
    expect(at(`/employees?${OWN}`)).toContain('122');
    expect(at('/attendance/daily?show=came')).toContain('61');
    expect(at('/attendance/daily?show=notCome&registered=any')).toContain('13');
    expect(at('/attendance/daily?show=notCome&registered=none')).toBe('26');
    expect(at('/attendance/daily?show=anyLate&branch=b-1')).toBe('7');
    expect(at('/attendance/daily?show=off')).toContain('22');
    expect(at(`/employees?view=all&${OWN}&branch=b-1&leftfrom=2026-12-01&leftto=2026-12-28`)).toBe(
      '4',
    );
    expect(at(`/employees?view=all&${OWN}&hiredfrom=2026-03-01&hiredto=2026-03-31`)).toBe('3');
    expect(
      at(`/employees?view=all&${OWN}&leftfrom=2026-01-01&leftto=2026-12-28&exittype=resignation`),
    ).toBe('30');
    expect(at('/evaluations/phase/p-1?status=waiting')).toContain('27');
    expect(at('/applicants?cf=2026-12-01')).toBe(
      ar('hrDashboard.newApplicants.many', { count: 88 }),
    );
    expect(html).toContain(`href="/employees?${OWN}&attention=idExpired"`);
    expect(html).toContain('href="/leave/approvals"');
    expect(html).toContain('href="/employees/e-1"');
  });

  it('says how long the oldest has waited, and marks the stage people are held up in', () => {
    const html = render(EVERYTHING);
    expect(html).toContain('الأقدم منذ 18 يومًا');
    const stage = (key: string) => html.split(`data-stage="${key}"`)[1]?.split('</li>')[0] ?? '';
    expect(stage('evaluation:p-1')).toContain('bg-amber-50');
    expect(stage('screening')).not.toContain('bg-amber-50');
    expect(stage('hired')).toContain('>9<');
  });

  it('shows only the panels the reader holds the lists of', () => {
    const people = render(['hrDashboard.view', 'employee.view'], {
      answers: { waiting: { rows: [] }, recruitment: { ...RECRUITMENT, stages: [] } },
    });
    expect(people).toContain(ar('hrDashboard.moves.title'));
    expect(people).not.toContain('/attendance/');
    expect(people).not.toContain(ar('hrDashboard.waiting.title'));
    expect(people).not.toContain(ar('hrDashboard.recruitment.title'));

    const day = render(['hrDashboard.view', 'attendance.view']);
    expect(day).toContain('/attendance/daily?show=came');
    expect(day).not.toContain('href="/employees');
    expect(day).not.toContain(ar('hrDashboard.hiredThisMonth'));

    const nothing = render(['hrDashboard.view'], {
      answers: { waiting: { rows: [] }, recruitment: { ...RECRUITMENT, stages: [] } },
    });
    expect(nothing).toContain(ar('hrDashboard.nothing'));
    expect(nothing).not.toContain('data-kpis');
  });

  it('says a figure could not be read, and never shows it as nothing', () => {
    const html = render(EVERYTHING, { failed: ['today', 'unknown-fingerprints'] });
    const kpis = html.split('data-kpis')[1]?.split('<ul')[0] ?? '';
    expect(kpis.split(ar('hrDashboard.unavailable')).length - 1).toBe(3);
    expect(kpis).not.toMatch(/>0</);
    // The panels beside it stand.
    expect(html).toContain(ar('hrDashboard.moves.title'));
    expect(figureAt(html, `/employees?${OWN}`)).toContain('122');
  });

  it('goes without the figures one read failed to bring, and keeps the others of the panel', () => {
    const noPeople = render(EVERYTHING, { failed: ['people'] });
    expect(figureAt(noPeople, '/attendance/daily?show=came&branch=b-1')).toBe('61');
    expect(noPeople).not.toContain(ar('hrDashboard.hiredThisMonth'));
    // The machines' own count stands among the people's, which say they could not be read.
    expect(noPeople).toContain('>23<');
    expect(noPeople.split(ar('hrDashboard.someMissing')).length - 1).toBe(2);

    const noDay = render(EVERYTHING, { failed: ['today'] });
    expect(figureAt(noDay, `/employees?${OWN}&branch=b-1`)).toContain('122');
    expect(noDay.split(ar('hrDashboard.someMissing')).length - 1).toBe(1);
  });

  it('offers the departments of the branches its reader is shown, and no others', () => {
    // «الأمن» of b-1 alone; a department only another branch has narrows nothing here.
    const me: Partial<MeDto> = {
      permissions: { 'hrDashboard.view': 'branch', 'attendance.view': 'branch' },
      branchId: 'b-1',
      branchIds: ['b-1'],
    };
    const grants = ['hrDashboard.view', 'attendance.view'];
    const mine = render(grants, {
      me,
      path: '/hr-dashboard?dept=catalog%3Ac-1',
      departmentIds: 'd-1',
    });
    expect(figureAt(mine, '/attendance/daily?show=came&department=d-1')).toContain('61');
    const elsewhere = render(grants, { me, path: '/hr-dashboard?dept=catalog%3Ac-9' });
    expect(elsewhere).not.toContain('الجودة');
    expect(figureAt(elsewhere, '/attendance/daily?show=came')).toContain('61');
  });

  it('narrows the people and the day by the department, every branch of it, and says what it does not', () => {
    const path = '/hr-dashboard?dept=catalog%3Ac-1';
    const html = render(EVERYTHING, { path, departmentIds: 'd-1,d-2' });
    expect(figureAt(html, `/employees?${OWN}&dept=catalog%3Ac-1`)).toContain('122');
    expect(figureAt(html, '/attendance/daily?show=came&department=d-1%2Cd-2')).toContain('61');
    // One department's hires do not follow the whole company's stages.
    expect(html).not.toContain('data-stage="hired"');
    expect(html).toContain(
      `${ar('hrDashboard.recruitment.hint')} · ${ar('hrDashboard.allDepartments')}`,
    );
  });

  it('leaves lateness out while no hours are in force, and counts those with no schedule', () => {
    const loose = render(EVERYTHING, { answers: { today: { ...TODAY, measured: false } } });
    expect(loose).not.toContain('show=anyLate');
    expect(loose).not.toContain('data-legend="noSchedule"');
    const some = render(EVERYTHING, {
      answers: { today: { ...TODAY, total: { ...DAY, noSchedule: 3 } } },
    });
    expect(figureAt(some, '/attendance/daily?show=noSchedule')).toBe('3');
  });

  it('stops saying «not yet» once nobody is still expected', () => {
    const html = render(EVERYTHING, { answers: { today: { ...TODAY, stillExpected: false } } });
    expect(html).toContain(ar('hrDashboard.day.notRecorded'));
    expect(html).not.toContain(ar('hrDashboard.day.notCome'));
  });

  it('tells where a transfer went and how somebody left', () => {
    const html = render(EVERYTHING);
    expect(html).toContain('من فرع أول إلى فرع ثان');
    expect(html).toContain('استقالة · سائق · فرع أول');
    const failed = render(EVERYTHING, {
      answers: { moves: [{ ...MOVES[1], type: 'probationFail' }] },
    });
    expect(failed).toContain('فصل · سائق · فرع أول');
  });
});
