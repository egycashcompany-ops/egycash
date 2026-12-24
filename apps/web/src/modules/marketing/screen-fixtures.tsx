// Test fixtures for the Marketing and Contracts screens: a signed-in reader holding exactly the keys
// a case names, a query cache seeded with what the screen asks for, and the module's records as the
// API answers them. Imported by specs only. The names are invented: the repository is public.
import { type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  type Locale,
  type MarketingBranchAreaDto,
  type MarketingClientDetailDto,
  type MarketingClientDto,
  type MarketingUnlinkedRowDto,
  type MeDto,
  type Paginated,
} from '@ecms/contracts';
import { localeSlice } from '../../store/localeSlice';
import { authSlice } from '../../store/authSlice';
import { uiSlice } from '../../store/uiSlice';
import { translate } from '../../platform/localization/i18n';
import { type MarketingRow } from './api/lists-api';

export const ar = (key: string, params?: Record<string, string | number>): string =>
  translate('ar', key, params);

const STAMP = '2026-12-01T09:00:00.000Z';

const meWith = (keys: readonly string[]): MeDto =>
  ({
    id: 'u-1',
    email: 'reader@ecms.local',
    username: null,
    mustChangePassword: false,
    name: { firstName: { ar: 'أ', en: 'A' }, lastName: { ar: 'ب', en: 'B' } },
    locale: 'ar',
    theme: 'system',
    navLayout: 'rail',
    branchId: null,
    branchIds: [],
    employeeId: null,
    permissions: Object.fromEntries(keys.map((key) => [key, 'organization'])),
    isPrivileged: false,
    flags: {},
    totpEnabled: true,
    external: null,
  }) as unknown as MeDto;

export const pageOf = <T,>(items: T[], pageSize = 25): Paginated<T> => ({
  items,
  meta: { page: 1, pageSize, totalItems: items.length, totalPages: 1 },
});

type Seeded = readonly (readonly [readonly unknown[], unknown])[];

/** The element's markup at `path` under `route`, for a reader holding `keys`, over the seeded cache. */
export const renderScreen = ({
  element,
  route,
  path,
  keys,
  seed = [],
  failing = [],
}: {
  element: ReactElement;
  route: string;
  path: string;
  keys: readonly string[];
  seed?: Seeded;
  /** Reads answering as failed ones. */
  failing?: readonly (readonly unknown[])[];
}): string => {
  const qc = new QueryClient({
    defaultOptions: {
      queries: { retry: false, retryOnMount: false, staleTime: Infinity, refetchOnMount: false },
    },
  });
  for (const [key, value] of seed) qc.setQueryData(key, value);
  for (const key of failing) {
    qc.getQueryCache()
      .build(qc, { queryKey: key })
      .setState({ status: 'error', error: new Error('boom'), fetchStatus: 'idle' });
  }
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale: 'ar' as Locale, dir: 'rtl' as const },
      auth: { me: meWith(keys), status: 'signedIn' as const },
      ui: { theme: 'light' as const, sidebarOpen: false },
    },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path={route} element={element} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

/** Text without its markup. */
export const text = (markup: string): string => markup.replace(/<[^>]*>/gu, '').trim();

/** The table's column headings, in order. */
export const headings = (html: string): string[] =>
  [...html.matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/gu)].map((m) => text(m[1] ?? ''));

/** The cells of the row that carries `marker`, as markup. */
export const rowOf = (html: string, marker: string): string[] => {
  const row = [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gu)].find((m) =>
    (m[1] ?? '').includes(marker),
  );
  return [...(row?.[1] ?? '').matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gu)].map((m) => m[1] ?? '');
};

// ── Records as the API answers them ─────────────────────────────────────────

export const listRow = (over: Partial<MarketingRow> = {}): MarketingRow => ({
  id: 'a-1',
  name: { ar: 'القاهرة الكبرى', en: 'Greater Cairo' },
  sortOrder: 1,
  isActive: true,
  version: 0,
  createdAt: STAMP,
  updatedAt: STAMP,
  ...over,
});

export const client = (over: Partial<MarketingClientDto> = {}): MarketingClientDto => ({
  id: 'c-1',
  code: 'CL-00001',
  name: { ar: 'بنك النيل التجريبي', en: 'Sample Nile Bank' },
  kind: 'bank',
  taxNumber: '100-200-300',
  commercialRegistry: null,
  linkedSources: ['operationsBank', 'atmBank'],
  isActive: true,
  version: 4,
  createdAt: STAMP,
  updatedAt: STAMP,
  ...over,
});

export const clientDetail = (
  over: Partial<MarketingClientDetailDto> = {},
): MarketingClientDetailDto => ({
  ...client(),
  address: '12 شارع التجربة',
  notes: null,
  contacts: [{ name: 'منى سالم', role: 'مدير الفرع', phone: '01000001234', email: null }],
  links: [
    {
      source: 'operationsBank',
      sourceId: 'ob-1',
      name: { ar: 'بنك النيل', en: 'Nile Bank' },
      isActive: true,
      state: 'linked',
    },
    { source: 'atmBank', sourceId: 'ab-1', name: null, isActive: null, state: 'missing' },
    { source: 'goldCompany', sourceId: 'gc-1', name: null, isActive: null, state: 'unavailable' },
  ],
  papers: [],
  ...over,
});

export const waitingRow = (
  over: Partial<MarketingUnlinkedRowDto> = {},
): MarketingUnlinkedRowDto => ({
  source: 'operationsBank',
  sourceId: 'ob-2',
  name: { ar: 'بنك الواحة التجريبي', en: 'Sample Oasis Bank' },
  kind: 'bank',
  isActive: true,
  suggestedClient: null,
  ...over,
});

export const branchArea = (over: Partial<MarketingBranchAreaDto> = {}): MarketingBranchAreaDto => ({
  branchId: 'br-1',
  code: '101',
  name: 'فرع المعادي',
  areaText: 'القاهرة الكبرى',
  isActive: true,
  areaId: null,
  areaName: null,
  suggestion: null,
  ...over,
});
