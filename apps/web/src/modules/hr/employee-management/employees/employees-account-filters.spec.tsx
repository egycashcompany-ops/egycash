// «حساب» and «التفعيل» in the employees list's filter bar (owner, 2026-12-28: «بس مضيفتهمش فى الفلتر»).
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type EmployeeDto, type MeDto } from '@ecms/contracts';
import { localeSlice } from '../../../../store/localeSlice';
import { authSlice } from '../../../../store/authSlice';
import { translate } from '../../../../platform/localization/i18n';
import { EmployeesListPage } from './pages/EmployeesListPage';

const PERSON = {
  id: 'e1',
  code: '9900001',
  status: 'active',
  personal: { fullNameAr: 'أحمد محمد' },
  hiredAt: '2019-03-01T00:00:00.000Z',
  employment: { branchId: 'b' },
  placement: {
    branch: null,
    operatingBranch: null,
    department: null,
    section: null,
    jobTitle: null,
  },
  account: { state: 'notActivated', accountStatus: 'invitationSent' },
} as unknown as EmployeeDto;

/** The page at an address, with the server's answer to `asked` and to nothing else. */
const render = (address: string, asked: Record<string, unknown>): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer },
    preloadedState: {
      locale: { locale: 'ar' as const, dir: 'rtl' as const },
      auth: {
        me: { id: 'hr', permissions: { 'employee.view': 'organization' } } as unknown as MeDto,
        status: 'signedIn' as const,
      },
    },
  });
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnMount: false } },
  });
  qc.setQueryData(
    [
      'hr',
      'employees',
      'list',
      {
        page: 1,
        pageSize: 25,
        sortBy: 'hiredAt',
        sortDir: 'desc',
        search: '',
        employed: true,
        ...asked,
      },
    ],
    { items: [PERSON], meta: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 } },
  );
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[`/employees${address}`]}>
          <EmployeesListPage />
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};
/** Everything above the table: the filter bar carries some of the words the cells do. */
const barOf = (html: string): string => html.slice(0, html.indexOf('<table'));

describe('the account filters of the employees list', () => {
  it('stand before «الكارنيه», as their columns do', () => {
    const bar = barOf(render('', {}));
    const at = ['account', 'activation', 'idCard'].map((column) =>
      bar.indexOf(`>${translate('ar', `employees.columns.${column}`)}<`),
    );
    expect(Math.min(...at)).toBeGreaterThan(-1);
    expect(at).toEqual([...at].sort((a, b) => a - b));
  });

  it('ask the server for the people picked, and mark each filter as set', () => {
    const html = render('?account=hasAccount&activation=notActivated', {
      account: ['hasAccount'],
      activation: ['notActivated'],
    });
    // Drawn only when the page asked for exactly these.
    expect(html).toContain('9900001');
    for (const column of ['account', 'activation']) {
      const label = translate('ar', `employees.columns.${column}`);
      expect(barOf(html), column).toMatch(new RegExp(`>${label}</span><span[^>]*>1<`));
    }
  });

  it('drop a value an address made up', () => {
    expect(render('?account=maybe&activation=noAccount', {})).toContain('9900001');
  });
});
