// HR's three pages drawn from the open copy (offline-mode design §3.6, §3.14), as markup: My
// Attendance offers only the periods the copy holds, with when they were saved and
// `attendanceNote`; My Leave shows the balances, never the request list, and a disabled request
// button with `leaveNeedsConnection`; My Profile shows the summary card and
// `profileNeedsConnection`. Each only while the status is `offline`: signed in, each page draws
// what it drew before the offline mode, which the last case of each block holds.
//
// The cache is seeded as an unlock hydrates it (`setQueryData` with the time of the write), and
// nothing is fetched: static markup runs no query.
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  type AttendanceEmployeeSummaryDto,
  type LeaveBalanceDto,
  type Locale,
  type MeDto,
  type MyEmployeeSummaryDto,
} from '@ecms/contracts';
import { localeSlice, setLocale } from '../../store/localeSlice';
import { store as appStore } from '../../store';
import { authSlice, type AuthStatus } from '../../store/authSlice';
import { uiSlice } from '../../store/uiSlice';
import { listKey } from '../../shared/lib/query-keys';
import { translate } from '../../platform/localization/i18n';
import { MY_SUMMARY_KEY } from '../../platform/home/home-api';
import {
  cachedMyPeriods,
  myAttendancePeriodQuery,
  myAttendanceSummaryQuery,
  myRegularizationsQuery,
} from './attendance/api/attendance-queries';
import { periodRange, rangeLabel, type PeriodRange } from './attendance/components/period';
import { MyAttendancePage } from './attendance/pages/MyAttendancePage';
import { employeeLeaveBalancesQuery } from './leave-management/api/leave-queries';
import { MyLeavePage } from './leave-management/pages/MyLeavePage';
import { MyProfilePage } from './employee-management/employees/pages/MyProfilePage';

const HOUR = 60 * 60_000;
const SAVED_AT = Date.now() - 2 * HOUR;
const LAST_MONTH = periodRange('lastMonth');
const THIS_MONTH = periodRange('thisMonth');

const me = (permissions: string[] = []): MeDto => ({
  id: 'u-1',
  email: 'user@ecms.local',
  username: null,
  mustChangePassword: false,
  name: { firstName: { ar: 'سارة', en: 'Sara' }, lastName: { ar: 'أحمد', en: 'Ahmed' } },
  locale: 'en',
  theme: 'system',
  navLayout: 'rail',
  branchId: null,
  branchIds: [],
  employeeId: 'e-1',
  permissions: Object.fromEntries(permissions.map((key) => [key, 'own' as const])),
  isPrivileged: false,
  flags: {},
  totpEnabled: false,
  external: null,
  offlineEnabled: true,
});

const figures = (range: PeriodRange): AttendanceEmployeeSummaryDto => ({
  from: range.from,
  to: range.to,
  employeeName: 'سارة أحمد',
  employeeCode: 'EMP-0007',
  daysPresent: 18,
  daysExpected: 20,
  usualArrival: 9 * 60,
  usualDeparture: 17 * 60,
  avgWorkedMinutes: 470,
  totalWorkedMinutes: 8460,
  lateDays: 2,
  lateDoneDays: 0,
  lateMinutesTotal: 25,
  shortfallMinutesTotal: 25,
  absentDays: 0,
  incompleteDays: 0,
  dayStart: 9 * 60,
  graceMinutes: 15,
  lastPunchAt: null,
  noRecordDays: 0,
  noScheduleDays: 0,
  firstPunchAt: null,
});

const CARD: MyEmployeeSummaryDto = {
  employeeId: 'e-1',
  code: 'EMP-0007',
  fullNameAr: 'سارة أحمد',
  fullNameEn: 'Sara Ahmed',
  birthDate: null,
  hasPhoto: false,
  photoFileId: null,
  jobTitle: { ar: 'محاسبة', en: 'Accountant' },
  department: { ar: 'الخزينة', en: 'Treasury' },
  branch: { ar: 'القاهرة', en: 'Cairo' },
  operatingBranch: { ar: 'المعادي', en: 'Maadi' },
};

const BALANCE: LeaveBalanceDto = {
  typeId: 't-1',
  typeCode: 'annual',
  year: 2026,
  granted: 21,
  carriedOver: 0,
  adjusted: 0,
  reserved: 0,
  consumed: 4,
  available: 17,
};

const paged = <T,>(items: T[]) => ({
  items,
  meta: { page: 1, pageSize: 25, totalItems: items.length, totalPages: 1 },
});

/** One month of my attendance, as the copy holds it: the days and the figures. */
const seedMonth = (qc: QueryClient, range: PeriodRange): void => {
  qc.setQueryData(myAttendancePeriodQuery({ ...range }).queryKey, [], { updatedAt: SAVED_AT });
  qc.setQueryData(myAttendanceSummaryQuery({ ...range }).queryKey, figures(range), {
    updatedAt: SAVED_AT,
  });
};

const render = (
  node: JSX.Element,
  {
    status,
    locale = 'en',
    path,
    seed = () => undefined,
    permissions = [],
  }: {
    status: AuthStatus;
    locale?: Locale;
    path: string;
    seed?: (qc: QueryClient) => void;
    permissions?: string[];
  },
): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
      auth: { me: me(permissions), status },
      ui: { theme: 'light' as const, sidebarOpen: false },
    },
  });
  appStore.dispatch(setLocale(locale));
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnMount: false } },
  });
  seed(qc);
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path={path} element={node} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

const t = (key: string, locale: Locale = 'en'): string => translate(locale, key);

describe('My Attendance from the open copy', () => {
  const page = (status: AuthStatus, seed: (qc: QueryClient) => void, locale: Locale = 'en') =>
    render(<MyAttendancePage />, {
      status,
      locale,
      path: '/attendance/me',
      permissions: ['attendance.view', 'attendance.requestRegularization'],
      seed: (qc) => {
        qc.setQueryData(MY_SUMMARY_KEY, CARD, { updatedAt: SAVED_AT });
        qc.setQueryData(myRegularizationsQuery({ page: 1, pageSize: 25 }).queryKey, paged([]), {
          updatedAt: SAVED_AT,
        });
        seed(qc);
      },
    });

  it('offers only the periods the copy holds, each by its month', () => {
    const html = page('offline', (qc) => seedMonth(qc, LAST_MONTH));
    const month = new Intl.DateTimeFormat('en-GB', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(`${LAST_MONTH.from}T00:00:00.000Z`));
    expect(html).toContain(month);
    // The saved month is the one drawn, though `thisMonth` is what the page asks for first.
    expect(html).toContain(rangeLabel(LAST_MONTH, 'en'));
    // No arrows, presets or typed range, which would ask for months the phone does not hold.
    expect(html).not.toContain(t('attendanceView.prevMonth'));
    expect(html).not.toContain(t('attendance.period.thisMonth'));
    expect(html).not.toContain(t('attendance.period.custom'));
  });

  it('says when it was saved, and that reader scans may be missing since, in either language', () => {
    for (const locale of ['ar', 'en'] as const) {
      const html = page('offline', (qc) => seedMonth(qc, LAST_MONTH), locale);
      expect(html).toContain('data-last-updated="current"');
      expect(html).toContain(translate(locale, 'platform.offline.attendanceNote'));
    }
  });

  it('says `notSaved` when the copy holds no month of it', () => {
    const html = page('offline', () => undefined);
    expect(html).toContain(t('platform.offline.notSaved'));
  });

  it('signed in, draws what it drew before: every period, and no line of the copy', () => {
    const html = page('signedIn', (qc) => seedMonth(qc, THIS_MONTH));
    expect(html).toContain(t('attendanceView.prevMonth'));
    expect(html).toContain(t('attendance.period.thisMonth'));
    expect(html).not.toContain('data-last-updated');
    expect(html).not.toContain(t('platform.offline.attendanceNote'));
    expect(html).not.toContain(t('platform.offline.notSaved'));
  });
});

describe('the periods the copy holds', () => {
  it('are my own months held whole, the latest of each, newest first', () => {
    const qc = new QueryClient();
    seedMonth(qc, LAST_MONTH);
    const yesterday = { from: THIS_MONTH.from, to: THIS_MONTH.from };
    seedMonth(qc, yesterday);
    seedMonth(qc, { from: THIS_MONTH.from, to: '9999-12-31' });
    expect(cachedMyPeriods(qc)).toEqual([{ from: THIS_MONTH.from, to: '9999-12-31' }, LAST_MONTH]);
  });

  it('never HR’s variant of the key, nor a month whose figures are missing', () => {
    const qc = new QueryClient();
    // HR's read of an employee: the same prefix, no `me: 1`.
    qc.setQueryData(listKey('hr', 'attendanceEmployeePeriod', { ...LAST_MONTH }), []);
    qc.setQueryData(
      listKey('hr', 'attendanceEmployeeSummary', { ...LAST_MONTH }),
      figures(LAST_MONTH),
    );
    // My days without my figures.
    qc.setQueryData(myAttendancePeriodQuery({ ...THIS_MONTH }).queryKey, []);
    expect(cachedMyPeriods(qc)).toEqual([]);
  });
});

describe('My Leave from the open copy', () => {
  const page = (status: AuthStatus, locale: Locale = 'en') =>
    render(<MyLeavePage />, {
      status,
      locale,
      path: '/leave',
      seed: (qc) => {
        qc.setQueryData(employeeLeaveBalancesQuery('e-1').queryKey, [BALANCE], {
          updatedAt: SAVED_AT,
        });
        qc.setQueryData(
          listKey('hr', 'leave', { page: 1, pageSize: 50, sortBy: 'createdAt', sortDir: 'desc' }),
          paged([]),
        );
      },
    });

  it('shows the balances with when they were saved, and never the request list', () => {
    for (const locale of ['ar', 'en'] as const) {
      const html = page('offline', locale);
      expect(html).toContain('17');
      expect(html).toContain('data-last-updated="current"');
      expect(html).not.toContain(translate(locale, 'leave.my.empty'));
    }
  });

  it('disables the request, with `leaveNeedsConnection` under it', () => {
    for (const locale of ['ar', 'en'] as const) {
      const html = page('offline', locale);
      const button = html.slice(html.indexOf('<button'), html.indexOf('</button>'));
      expect(button).toContain(translate(locale, 'leave.actions.request'));
      expect(button).toContain('disabled=""');
      expect(html).toContain(translate(locale, 'platform.offline.leaveNeedsConnection'));
    }
  });

  it('never asks for the request list while offline: its query is built disabled', () => {
    const LIST = listKey('hr', 'leave', {
      page: 1,
      pageSize: 50,
      sortBy: 'createdAt',
      sortDir: 'desc',
    });
    const enabledWhen = (status: AuthStatus): unknown => {
      let client: QueryClient | null = null;
      render(<MyLeavePage />, {
        status,
        path: '/leave',
        seed: (qc) => {
          client = qc;
        },
      });
      const query = (client as QueryClient | null)?.getQueryCache().find({ queryKey: LIST });
      // Built by the page's own `useQuery`, with the observer's options it was given.
      expect(query, status).toBeDefined();
      return (query?.options as { enabled?: unknown } | undefined)?.enabled;
    };
    expect(enabledWhen('offline')).toBe(false);
    expect(enabledWhen('signedIn')).toBe(true);
  });

  it('signed in, draws what it drew before: the list, the request offered, no line of the copy', () => {
    const html = page('signedIn');
    expect(html).toContain(t('leave.my.empty'));
    const button = html.slice(html.indexOf('<button'), html.indexOf('</button>'));
    expect(button).toContain(t('leave.actions.request'));
    expect(button).not.toContain('disabled=""');
    expect(html).not.toContain(t('platform.offline.leaveNeedsConnection'));
    expect(html).not.toContain('data-last-updated');
  });
});

describe('My Profile from the open copy', () => {
  const page = (
    status: AuthStatus,
    locale: Locale = 'en',
    card: MyEmployeeSummaryDto | null = CARD,
  ) =>
    render(<MyProfilePage />, {
      status,
      locale,
      path: '/employees/me',
      seed: (qc) => {
        if (card !== null) qc.setQueryData(MY_SUMMARY_KEY, card, { updatedAt: SAVED_AT });
      },
    });

  it('shows the summary card, when it was saved, and that the rest needs a connection', () => {
    for (const locale of ['ar', 'en'] as const) {
      const html = page('offline', locale);
      expect(html).toContain('data-offline-summary="true"');
      expect(html).toContain('EMP-0007');
      expect(html).toContain(CARD.jobTitle?.[locale]);
      expect(html).toContain(CARD.department?.[locale]);
      expect(html).toContain(CARD.branch?.[locale]);
      expect(html).toContain(locale === 'en' ? 'Sara Ahmed' : 'سارة أحمد');
      expect(html).toContain('data-last-updated="current"');
      expect(html).toContain(translate(locale, 'platform.offline.profileNeedsConnection'));
    }
  });

  it('says `notSaved` when the copy holds no card', () => {
    const html = page('offline', 'en', null);
    expect(html).toContain(t('platform.offline.notSaved'));
    expect(html).not.toContain('data-offline-summary');
  });

  it('signed in, draws the full profile as before, and nothing of the copy', () => {
    const html = page('signedIn');
    expect(html).not.toContain('data-offline-summary');
    expect(html).not.toContain(t('platform.offline.profileNeedsConnection'));
    expect(html).not.toContain('data-last-updated');
  });
});
