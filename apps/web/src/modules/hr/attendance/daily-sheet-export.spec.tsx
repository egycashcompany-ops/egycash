// The daily sheet's «تصدير» names its file after the branch the file holds, the command bar's
// choice included. The page is drawn with its view replaced, so the case presses the export the
// page handed that view; the rule itself is pinned in `export-name.spec.ts`.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ViewsModule from './views';
import type * as AttendanceApiModule from './api/attendance-api';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { DataScope, MeDto, OrgUnitOptionDto } from '@ecms/contracts';
import { localeSlice } from '../../../store/localeSlice';
import { authSlice } from '../../../store/authSlice';
import { uiSlice } from '../../../store/uiSlice';
import { digitsSlice } from '../../../store/digitsSlice';
import { setActiveBranch } from '../../../shared/lib/api-client';
import { cairoToday } from './view-model';
import { DailySheetPage } from './pages/DailySheetPage';

const h = vi.hoisted(() => ({
  view: null as { onExport?: () => void } | null,
  download: vi.fn((_params: unknown, _filename: string) => Promise.resolve()),
}));
vi.mock('./views', async (importOriginal) => ({
  ...(await importOriginal<typeof ViewsModule>()),
  DailySheetView: (props: { onExport?: () => void }) => {
    h.view = props;
    return null;
  },
}));
vi.mock('./api/attendance-api', async (importOriginal) => ({
  ...(await importOriginal<typeof AttendanceApiModule>()),
  downloadAttendanceExport: h.download,
}));

const branch = (id: string, ar: string, en: string): OrgUnitOptionDto => ({
  id,
  code: id.toUpperCase(),
  name: { ar, en },
  parentId: null,
  catalogId: null,
});

/** Press «تصدير» as this reader, on this address, and answer the name the file is saved under. */
const savedAs = (
  scope: DataScope,
  path = '/attendance/daily',
  branchIds: string[] = [],
): string => {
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
    branchIds,
    employeeId: null,
    permissions: { 'attendance.view': scope, 'attendance.export': scope },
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
  h.view?.onExport?.();
  const [, filename] = h.download.mock.calls.at(-1) ?? [];
  return filename ?? '';
};

beforeEach(() => {
  h.view = null;
  h.download.mockClear();
});
afterEach(() => setActiveBranch(null));

describe('the daily export‘s file name', () => {
  it('carries the command bar‘s branch, with no branch filtered on the page', () => {
    setActiveBranch('b-2');
    expect(savedAs('organization')).toBe(`attendance-${cairoToday()}-مدينة-نصر.csv`);
    expect(savedAs('branch', undefined, ['b-1', 'b-2'])).toBe(
      `attendance-${cairoToday()}-مدينة-نصر.csv`,
    );
  });

  it('carries no branch for the whole company, and the filtered one when the page holds one', () => {
    expect(savedAs('organization')).toBe(`attendance-${cairoToday()}.csv`);
    expect(savedAs('organization', '/attendance/daily?branch=b-1')).toBe(
      `attendance-${cairoToday()}-المهندسين.csv`,
    );
  });

  it('names nothing after a branch outside the reader‘s reach', () => {
    setActiveBranch('b-2');
    expect(savedAs('branch', undefined, ['b-1'])).toBe(`attendance-${cairoToday()}.csv`);
  });
});
