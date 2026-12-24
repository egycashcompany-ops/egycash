// The daily sheet's «تصدير» names its file after the branch the file holds, which for the command
// bar's choice is what the export's answer says. The page is drawn with its view replaced, so the
// case presses the export the page handed that view; the rule itself is pinned in
// `export-name.spec.ts`, and which branch the server names in `hr-attendance.spec.ts`.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ViewsModule from './views';
import type * as ApiClientModule from '../../../shared/lib/api-client';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { MeDto, OrgUnitOptionDto } from '@ecms/contracts';
import { localeSlice } from '../../../store/localeSlice';
import { authSlice } from '../../../store/authSlice';
import { uiSlice } from '../../../store/uiSlice';
import { digitsSlice } from '../../../store/digitsSlice';
import { setActiveBranch } from '../../../shared/lib/api-client';
import { cairoToday } from './view-model';
import { DailySheetPage } from './pages/DailySheetPage';

const h = vi.hoisted(() => ({
  view: null as { onExport?: (format: 'pdf' | 'csv') => void } | null,
  download: vi.fn((_path: string, _filename: string | ((narrowedTo: string | null) => string)) =>
    Promise.resolve(),
  ),
}));
vi.mock('./views', async (importOriginal) => ({
  ...(await importOriginal<typeof ViewsModule>()),
  DailySheetView: (props: { onExport?: (format: 'pdf' | 'csv') => void }) => {
    h.view = props;
    return null;
  },
}));
vi.mock('../../../shared/lib/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof ApiClientModule>()),
  downloadExport: h.download,
}));

const branch = (id: string, ar: string, en: string): OrgUnitOptionDto => ({
  id,
  code: id.toUpperCase(),
  name: { ar, en },
  parentId: null,
  catalogId: null,
});

/** Press «تصدير» at this address; the name the file is saved under, its answer naming `narrowedTo`. */
const savedAs = (narrowedTo: string | null, path = '/attendance/daily'): string => {
  const me: MeDto = {
    id: 'u-1',
    email: 'user@ecms.local',
    username: null,
    mustChangePassword: false,
    name: { firstName: { ar: 'أ', en: 'A' }, lastName: { ar: 'ب', en: 'B' } },
    locale: 'ar',
    theme: 'system',
    navLayout: 'rail',
    branchId: null,
    branchIds: ['b-1', 'b-2'],
    employeeId: null,
    permissions: { 'attendance.view': 'branch', 'attendance.export': 'branch' },
    isPrivileged: false,
    flags: {},
    totpEnabled: true,
    external: null,
  };
  const store = configureStore({
    reducer: {
      locale: localeSlice.reducer,
      auth: authSlice.reducer,
      ui: uiSlice.reducer,
      digits: digitsSlice.reducer,
    },
    preloadedState: {
      locale: { locale: 'ar' as const, dir: 'rtl' as const },
      auth: { me, status: 'signedIn' as const },
    },
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(
    ['organization', 'branches', 'options'],
    [branch('b-1', 'المهندسين', 'Mohandessin'), branch('b-2', 'مدينة نصر', 'Nasr City')],
  );
  renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[path]}>
          <DailySheetPage />
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
  h.view?.onExport?.('csv');
  const [address, filename = ''] = h.download.mock.calls.at(-1) ?? [];
  expect(address).toContain('/hr/attendance/export?');
  return typeof filename === 'string' ? filename : filename(narrowedTo);
};

beforeEach(() => {
  h.view = null;
  h.download.mockClear();
});
afterEach(() => setActiveBranch(null));

describe('the daily export‘s file name', () => {
  it('carries the branch the server narrowed the file to, with none filtered on the page', () => {
    expect(savedAs('b-2')).toBe(`attendance-${cairoToday()}-مدينة-نصر.csv`);
  });

  it('carries no branch when the server names none, whatever the command bar holds', () => {
    // The reader's grants reach the branch chosen, and their export does not: the file holds
    // another branch's people, or several branches'.
    setActiveBranch('b-2');
    expect(savedAs(null)).toBe(`attendance-${cairoToday()}.csv`);
  });

  it('drops a branch the reader does not reach, so an old address cannot empty the page', () => {
    savedAs(null, '/attendance/daily?branch=b-1,b-9');
    expect(h.download.mock.calls.at(-1)?.[0]).toContain('branchId=b-1');
    expect(h.download.mock.calls.at(-1)?.[0]).not.toContain('b-9');
  });

  it('holds the tile on screen: the late are everybody who came late', () => {
    savedAs(null, '/attendance/daily?show=late');
    const query = new URLSearchParams(String(h.download.mock.calls.at(-1)?.[0]).split('?')[1]);
    expect(query.get('status')).toBe('present,mission,late,lateAndEarly,earlyLeave,checkedIn');
    expect(query.get('arrival')).toBe('late');
  });

  it('carries the filtered branch when the page holds one', () => {
    expect(savedAs(null, '/attendance/daily?branch=b-1')).toBe(
      `attendance-${cairoToday()}-المهندسين.csv`,
    );
  });
});
