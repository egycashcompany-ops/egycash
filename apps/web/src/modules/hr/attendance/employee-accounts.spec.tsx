// «الحسابات والبصمة» — what the page prints of each account, rendered against a seeded answer, and
// that it offers nothing to do about one («بدون أى Action عليهم»).
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  type EmployeeAccountRowDto,
  type EmployeeAccountsDto,
  type Locale,
  type MeDto,
} from '@ecms/contracts';
import { localeSlice } from '../../../store/localeSlice';
import { authSlice } from '../../../store/authSlice';
import { translate } from '../../../platform/localization/i18n';
import { EMPLOYEE_ACCOUNTS } from './accounts/employee-accounts-api';
import {
  EMPLOYEE_ACCOUNTS_PAGE_SIZE,
  EmployeeAccountsPage,
} from './accounts/pages/EmployeeAccountsPage';

vi.useFakeTimers({ toFake: ['Date'] });
vi.setSystemTime(new Date('2026-12-24T12:00:00.000Z'));
afterAll(() => vi.useRealTimers());

const row = (over: Partial<EmployeeAccountRowDto>): EmployeeAccountRowDto => ({
  employeeId: 'e1',
  code: '9900001',
  name: { ar: 'أحمد محمود', en: 'Ahmed Mahmoud' },
  photoFileId: null,
  branch: { ar: 'الفرع الرئيسي', en: 'Head Office' },
  department: { ar: 'العمليات', en: 'Operations' },
  jobTitle: { ar: 'أخصائي', en: 'Specialist' },
  username: '9900001',
  phone: '01000000001',
  state: 'activated',
  accountStatus: 'activated',
  createdAt: '2026-12-01T08:00:00.000Z',
  activatedAt: '2026-12-02T09:30:00.000Z',
  lastLoginAt: '2026-12-24T06:50:00.000Z',
  punches: {
    count: 2,
    firstAt: '2026-12-24T06:58:00.000Z', // 08:58 in Cairo
    lastAt: '2026-12-24T11:05:00.000Z', // 13:05
    sources: ['mobile', 'device'],
  },
  ...over,
});

const ANSWER: EmployeeAccountsDto = {
  day: '2026-12-24',
  today: true,
  totals: {
    accounts: 40,
    notActivated: 11,
    activated: 29,
    noAccount: 14,
    punched: 24,
    notPunched: 30,
  },
  rows: [
    row({}),
    row({
      employeeId: 'e2',
      code: '9900002',
      name: { ar: 'منى سعيد', en: null },
      state: 'notActivated',
      accountStatus: 'expired',
      activatedAt: null,
      lastLoginAt: null,
      punches: null,
    }),
    row({ employeeId: 'e3', code: '9900003', accountStatus: 'locked', branch: null }),
    row({
      employeeId: 'e4',
      code: '9900004',
      username: null,
      phone: null,
      state: 'noAccount',
      accountStatus: null,
      createdAt: null,
      activatedAt: null,
      lastLoginAt: null,
    }),
  ],
  meta: { page: 1, pageSize: 25, totalItems: 4, totalPages: 1 },
};
const me = {
  id: 'hr',
  permissions: { 'attendanceAccount.view': 'organization' },
} as unknown as MeDto;

const render = ({
  locale = 'ar' as Locale,
  search = '',
  params = {},
}: { locale?: Locale; search?: string; params?: Record<string, unknown> } = {}): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
      auth: { me, status: 'signedIn' as const },
    },
  });
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnMount: false } },
  });
  qc.setQueryData(
    [
      'hr',
      EMPLOYEE_ACCOUNTS,
      'list',
      {
        page: 1,
        pageSize: EMPLOYEE_ACCOUNTS_PAGE_SIZE,
        sortBy: 'createdAt',
        sortDir: 'desc',
        ...params,
      },
    ],
    ANSWER,
  );
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[`/attendance/accounts${search}`]}>
          <EmployeeAccountsPage />
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};
/** The table's own rows: the figures above it carry some of the same words. */
const rowsOf = (html: string): string[] => html.slice(html.indexOf('<tbody')).split('<tr').slice(1);

describe('«الحسابات والبصمة»', () => {
  const html = render();
  const [active = '', waiting = '', locked = '', none = ''] = rowsOf(html);

  it('prints the six figures the server counted', () => {
    for (const [key, figure] of [
      ['accounts', 40],
      ['notActivated', 11],
      ['activated', 29],
      ['noAccount', 14],
      ['punchedToday', 24],
      ['notPunchedToday', 30],
    ] as const) {
      const label = translate('ar', `attendance.accounts.totals.${key}`);
      expect(html, key).toMatch(new RegExp(`>${figure}</span><span[^>]*>${label}<`));
    }
  });

  it('names the day in the figures only when it is not today', () => {
    const past = render({ search: '?day=2026-12-20', params: { day: '2026-12-20' } });
    expect(past).toContain(translate('ar', 'attendance.accounts.totals.punched'));
    expect(past).not.toContain(translate('ar', 'attendance.accounts.totals.punchedToday'));
  });

  it('says in words whether each account was activated, and why one cannot sign in', () => {
    expect(active).toContain(translate('ar', 'employees.account.status.activated'));
    expect(waiting).toContain(translate('ar', 'employees.accountState.notActivated'));
    expect(waiting).toContain(translate('ar', 'employees.account.status.expired'));
    expect(locked).toContain(translate('ar', 'employees.account.status.activated'));
    expect(locked).toContain(translate('ar', 'employees.account.status.locked'));
  });

  it('lists who has no account, with their punch and nothing about a login', () => {
    expect(none).toContain('9900004');
    expect(none).toContain(translate('ar', 'employees.accountState.noAccount'));
    expect(none).not.toContain(translate('ar', 'employees.accountState.notActivated'));
    expect(none).toContain(translate('ar', 'attendance.accounts.punch.punched'));
    // The username and phone, and the three dates.
    expect(none.match(/—/g)).toHaveLength(4);
  });

  it('shows the people of the pressed figure', () => {
    const pressed = render({ search: '?account=noAccount', params: { account: 'noAccount' } });
    expect(pressed).toMatch(
      new RegExp(
        `aria-pressed="true"[^>]*>(?:(?!</button>).)*${translate('ar', 'attendance.accounts.totals.noAccount')}`,
      ),
    );
    // Drawn only when the page asked the server for them.
    expect(rowsOf(pressed)).toHaveLength(ANSWER.rows.length);
    expect(pressed).toContain('9900004');
  });

  it('prints the times in Cairo and where the punches came from', () => {
    expect(active).toContain(
      translate('ar', 'attendance.accounts.punch.between', { first: '08:58', last: '13:05' }),
    );
    expect(active).toContain(translate('ar', 'attendance.mobile.origin.mobile'));
    expect(active).toContain(translate('ar', 'attendance.mobile.origin.device'));
    expect(waiting).toContain(translate('ar', 'attendance.accounts.punch.notPunched'));
  });

  it('shows the Arabic name on an English page when there is no other', () => {
    const en = render({ locale: 'en' });
    expect(en).toContain('Ahmed Mahmoud');
    expect(en).toContain('منى سعيد');
  });

  it('offers nothing to do about an account', () => {
    for (const cells of [active, waiting, locked, none])
      expect(cells).not.toMatch(/<button|<a |href=/);
    const here = dirname(fileURLToPath(import.meta.url));
    for (const file of ['pages/EmployeeAccountsPage.tsx', 'employee-accounts-api.ts']) {
      expect(readFileSync(resolve(here, 'accounts', file), 'utf8'), file).not.toMatch(
        /useMutation|onRowClick|navigate\(|\b(post|patch|del)</,
      );
    }
  });
});
