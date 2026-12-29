// «بيانات الموظفين» on screen — the filter bar and the placement columns (SEC-1b).
//
// What has to hold here is what a render can prove and a unit test cannot:
//
//   · «الإدارة» SITS IMMEDIATELY BEFORE «الوظيفة» (the owner, 2026-12-08). The two read together —
//     where somebody is in the company, then what they do in it — and a column order is exactly
//     the kind of thing that drifts back on the next edit unless something pins it.
//   · EVERY LIST FILTER IS ON THE BAR, and «الحالة» is NOT one of them: three choices, one of
//     which is already «الجميع», so it stays a plain select.
//   · THE FILTERS COME BACK FROM THE URL. A department is remembered by NAME and still has to
//     resolve to the one the reader picked, which is the part a link kept for a month depends on.
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  type MeDto,
  type OrgUnitOptionDto,
  type Paginated,
  type SecurityEmployeeDto,
  type SecurityEmployeeFilterOptionsDto,
} from '@ecms/contracts';
import { localeSlice } from '../../../store/localeSlice';
import { authSlice } from '../../../store/authSlice';
import { uiSlice } from '../../../store/uiSlice';
import { translate } from '../../../platform/localization/i18n';
import { listKey } from '../../../shared/lib/query-keys';
import { SecurityEmployeesPage } from './SecurityEmployeesPage';
import { securityDate } from '../lib/security-date';
import { withReaderDigits } from '../../../shared/lib/reader-digits-fixture';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});

const me = (permissions: string[]): MeDto =>
  ({
    id: 'u-1',
    email: 'user@ecms.local',
    username: null,
    mustChangePassword: false,
    name: { firstName: { ar: 'أ', en: 'A' }, lastName: { ar: 'ب', en: 'B' } },
    locale: 'ar',
    theme: 'system',
    navLayout: 'rail',
    branchId: null,
    branchIds: [],
    employeeId: null,
    permissions: Object.fromEntries(permissions.map((key) => [key, 'organization' as const])),
    isPrivileged: false,
    external: null,
    flags: {},
    totpEnabled: true,
  }) as unknown as MeDto;

const unit = (id: string, ar: string, over: Partial<OrgUnitOptionDto> = {}): OrgUnitOptionDto =>
  ({
    id,
    code: id.toUpperCase(),
    name: { ar, en: ar },
    parentId: null,
    catalogId: null,
    status: 'active',
    ...over,
  }) as OrgUnitOptionDto;

const BRANCHES = [unit('moh', 'المهندسين'), unit('tanta', 'طنطا')];
const DEPARTMENTS = [
  unit('atm-moh', 'الصراف الآلى', { parentId: 'moh', catalogId: 'cat-atm' }),
  unit('atm-tanta', 'الصراف الآلى', { parentId: 'tanta', catalogId: 'cat-atm' }),
];
const JOBS = [unit('job-1', 'اخصائى صراف الى')];

const HELD: SecurityEmployeeFilterOptionsDto = {
  branchIds: ['moh', 'tanta'],
  departmentIds: ['atm-moh', 'atm-tanta'],
  jobTitleIds: ['job-1'],
  educationLevels: ['secondary', 'bachelor'],
  militaryStatuses: ['completed'],
};

const ROW: SecurityEmployeeDto = {
  employeeId: 'e-1',
  code: '0100412',
  fullNameAr: 'موظف مثال',
  status: 'active',
  branchId: 'moh',
  departmentId: 'atm-moh',
  jobTitleId: 'job-1',
  address: 'فيصل، الجيزة',
  nationalId: '290*******4567',
  nationalIdUnmasked: false,
  birthDate: '1991-04-11',
  educationLevel: 'secondary',
  militaryStatus: 'completed',
  hiredAt: '2019-03-01',
};

const VIEW = 'securityEmployee.view';

const render = (url = '/security/employees'): string => {
  const qc = new QueryClient({
    defaultOptions: {
      queries: { retry: false, retryOnMount: false, staleTime: Infinity, refetchOnMount: false },
    },
  });
  const sp = new URLSearchParams(url.split('?')[1] ?? '');
  const branch = sp.get('branch');
  const dept = sp.get('dept');
  qc.setQueryData(
    listKey('security', 'employees', {
      page: 1,
      pageSize: 25,
      sortBy: 'name' as const,
      sortDir: 'asc' as const,
      status: 'all' as const,
      ...(branch === null ? {} : { branchId: branch.split(',') }),
      ...(dept === null ? {} : { departmentId: ['atm-moh', 'atm-tanta'] }),
    }),
    {
      items: [ROW],
      meta: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 },
    } satisfies Paginated<SecurityEmployeeDto>,
  );
  qc.setQueryData(listKey('security', 'employeeFilterOptions', {}), HELD);
  qc.setQueryData(listKey('security', 'branchOptions'), BRANCHES);
  qc.setQueryData(listKey('security', 'departmentOptions'), DEPARTMENTS);
  qc.setQueryData(listKey('security', 'jobTitleOptions'), JOBS);
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale: 'ar' as const, dir: 'rtl' as const },
      auth: { me: me([VIEW]), status: 'signedIn' as const },
      ui: { theme: 'dark' as const, sidebarOpen: false },
    },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[url]}>
          <SecurityEmployeesPage />
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

const ar = (key: string): string => translate('ar', key);

/**
 * `code` is the heading of the column IMMEDIATELY after the one headed `name`.
 *
 * One rule for every security register («خليه عمود لوحده بعد الاسم في كل الجداول», 2026-12-13):
 * a code inside the name's own cell, under it, or four columns away each answers a different
 * question. Exactly one `<th` opens between the two headings — the code column's own.
 */
const headerFollows = (html: string, name: string, code: string): boolean => {
  const head = html.slice(html.indexOf('<thead'), html.indexOf('</thead>'));
  const nameAt = head.indexOf(name);
  const codeAt = head.indexOf(code);
  if (nameAt === -1 || codeAt === -1 || codeAt < nameAt) return false;
  return head.slice(nameAt, codeAt).split('<th').length - 1 === 1;
};

describe('«بيانات الموظفين» — the columns', () => {
  it('puts «كود الموظف» immediately after «اسم الموظف»', () => {
    const html = render();
    expect(
      headerFollows(
        html,
        ar('security.employees.columns.name'),
        ar('security.employees.columns.code'),
      ),
    ).toBe(true);
    expect(html).toContain('0100412');
  });

  it('puts «الإدارة» immediately before «الوظيفة»', () => {
    const html = render();
    const department = html.indexOf(ar('security.employees.columns.department'));
    const job = html.indexOf(ar('security.employees.columns.jobTitle'));
    const education = html.indexOf(ar('security.employees.columns.education'));
    expect(department).toBeGreaterThan(-1);
    expect(department).toBeLessThan(job);
    // And nothing between them: the next column header after the job title is the qualification.
    expect(job).toBeLessThan(education);
  });

  it('prints the person’s own department, not the company group', () => {
    // The column shows «الصراف الآلى» of THEIR branch — the filter folds the copies, the column
    // does not.
    expect(render()).toContain('الصراف الآلى');
  });
});

describe('«بيانات الموظفين» — the filter bar', () => {
  it('offers a list for every placement and identity column', () => {
    const html = render();
    for (const key of [
      'security.employees.columns.branch',
      'security.employees.columns.department',
      'security.employees.columns.jobTitle',
      'security.employees.columns.education',
      'security.employees.columns.military',
    ]) {
      expect(html, key).toContain(ar(key));
    }
  });

  it('keeps «الحالة» a plain select of three, not a list of ticks', () => {
    // Three choices and one of them is «الجميع», so ticks would ask the same question twice.
    const html = render();
    expect(html).toContain(ar('security.employees.filterAll'));
    expect(html).toContain(ar('security.employees.filterEmployed'));
    expect(html).toContain(ar('security.employees.filterExited'));
    expect(html).toMatch(/<select[^>]*>[\s\S]*?<\/select>/);
  });

  it('shows no filter as active when the URL carries none', () => {
    // The bar's reset only appears once something is filtered; a reset that is always there reads
    // as a filter nobody set.
    expect(render()).not.toContain('data-filters-active="true"');
  });
});

describe('«بيانات الموظفين» — the filters come back from the URL', () => {
  it('reads a branch list and names the branch on its trigger', () => {
    const html = render('/security/employees?branch=moh');
    expect(html).toContain('المهندسين');
  });

  it('reads a department remembered by name', () => {
    // The group key, not an id — which is what makes a month-old link survive a branch copy being
    // added or closed.
    const html = render('/security/employees?dept=catalog%3Acat-atm');
    expect(html).toContain('الصراف الآلى');
  });
});

/**
 * «تاريخ التعيين» (SEC-1c) — the column's PLACE and the range's two boxes.
 *
 * The owner asked for it «ف اخر الجدول خالص مع المحافظه علي المسافات», and a column order is
 * exactly the kind of thing that drifts back on the next edit unless something pins it.
 */
describe('«بيانات الموظفين» — the hire date', () => {
  it('puts «تاريخ التعيين» last, after «العنوان»', () => {
    // INSIDE THE HEAD ROW. The bar's own «تاريخ التعيين من» starts with the same words and is
    // printed above the table, so a search of the whole document finds the filter, not the column.
    const html = render();
    const head = html.slice(html.indexOf('<thead'), html.indexOf('</thead>'));
    const hired = head.indexOf(ar('security.employees.columns.hiredAt'));
    const address = head.indexOf(ar('security.employees.columns.address'));
    expect(hired).toBeGreaterThan(-1);
    expect(address).toBeGreaterThan(-1);
    expect(hired).toBeGreaterThan(address);
    // And nothing after it: it is the LAST header cell in the row.
    expect(head.slice(hired)).not.toMatch(/<th\b/);
  });

  it('prints the day on the row in English, for every reader', () => {
    // The register's own date writing, the same the birth date gets: `01/03/2019`, Latin for
    // everyone. It followed the reader's «الأرقام» choice until 2026-12-28, when the owner asked
    // for the opposite — «اي تواريخ مكتوبه هتبقا مكتوبه بال english».
    const html = render();
    expect(securityDate('2019-03-01')).toBe('01/03/2019');
    expect(html).toContain('01/03/2019');
    expect(html).not.toContain('٢٠١٩');
    expect(withReaderDigits('arab', () => render())).toContain('01/03/2019');
    expect(withReaderDigits('arab', () => render())).not.toContain('٢٠١٩');
  });

  it('offers the two day boxes on the filter bar', () => {
    const html = render();
    expect(html).toContain(ar('security.employees.filters.hiredFrom'));
    expect(html).toContain(ar('security.employees.filters.hiredTo'));
    expect(html).toMatch(/<input[^>]*type="date"/);
  });

  it('brings both days back from the URL', () => {
    // A link kept from last month still asks the question it was written with.
    const html = render('/security/employees?hiredFrom=2019-01-01&hiredTo=2025-12-31');
    expect(html).toContain('value="2019-01-01"');
    expect(html).toContain('value="2025-12-31"');
  });

  it('caps each box with the other, so a backwards range cannot be picked', () => {
    // `max` on «من» and `min` on «إلى» — the picker itself refuses the impossible span, which is
    // better than a table that empties and leaves the reader guessing why.
    const html = render('/security/employees?hiredFrom=2019-01-01&hiredTo=2025-12-31');
    expect(html).toContain('max="2025-12-31"');
    expect(html).toContain('min="2019-01-01"');
  });

  it('counts a day on its own as a filter the reset can clear', () => {
    // One box filled is a filtered register, so the bar offers its reset — which it only does
    // once something is actually filtered. Either box alone has to be enough.
    const clear = ar('common.filters.clear');
    expect(render()).not.toContain(clear);
    expect(render('/security/employees?hiredFrom=2019-01-01')).toContain(clear);
    expect(render('/security/employees?hiredTo=2025-12-31')).toContain(clear);
  });
});
