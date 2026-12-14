// «عايز يبقي فى زرارين بجانب تسليم عهدة بيـ Extract أكسيل و PDF للجدول المعمول», then «اعمل نفس
// الزرارين في شاشة الأصول · كمان عايز الزرارين قبل مش بعد زرار الـ Action بتاع الفورم · كمان عايزك
// تشيل كلمة تصدير من الزراير» — the two buttons on the custody register and on the asset list,
// BEFORE each screen's own action, saying just «Excel» and «PDF», for everybody who can read the
// list — and on the mobile lines (FR-19) the same. What the files hold is the `lib/*-export.spec.ts`
// files.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type ItAssetAssignmentDto, type Locale, type MeDto } from '@ecms/contracts';
import { localeSlice } from '../../../store/localeSlice';
import { authSlice } from '../../../store/authSlice';
import { uiSlice } from '../../../store/uiSlice';
import { listKey } from '../../../shared/lib/query-keys';
import { translate } from '../../../platform/localization/i18n';
import { CustodyPage } from './CustodyPage';
import { AssetsListPage } from './AssetsListPage';
import { MobileLinesPage } from './MobileLinesPage';
import { ConsumablesPage } from './ConsumablesPage';
import { ConsumableMovementsPage } from './ConsumableMovementsPage';
import { EMPLOYEE_INTERVAL } from '../custody-holder-fixtures';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});

const HERE = dirname(fileURLToPath(import.meta.url));
const PAGE = readFileSync(join(HERE, 'CustodyPage.tsx'), 'utf8');
const ASSETS = readFileSync(join(HERE, 'AssetsListPage.tsx'), 'utf8');
const LINES = readFileSync(join(HERE, 'MobileLinesPage.tsx'), 'utf8');
const CONSUMABLES = readFileSync(join(HERE, 'ConsumablesPage.tsx'), 'utf8');
const CONSUMABLE_MOVEMENTS = readFileSync(join(HERE, 'ConsumableMovementsPage.tsx'), 'utf8');
const ar = (key: string): string => translate('ar', key);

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
    flags: {},
    totpEnabled: true,
    external: null,
  }) as unknown as MeDto;

const interval: ItAssetAssignmentDto = {
  id: 'a-1',
  assetId: 'asset-1',
  ...EMPLOYEE_INTERVAL,
  assignedToEmployeeId: 'e-1',
  assignedToEmployeeCode: '9910052',
  assignedToEmployeeName: 'محمد أحمد علي',
  assetCode: 'AST-00012',
  assetName: 'لاب توب Lenovo',
  assetSerialNumber: 'PF3ABC12',
  assignedByUserId: null,
  assignedAt: '2026-10-07T09:00:00.000Z',
  conditionOnIssue: null,
  expectedReturnAt: null,
  returnedAt: null,
  returnedToUserId: null,
  conditionOnReturn: null,
  notes: null,
  branchId: 'b-hq',
  receiptId: 'r-1',
  receiptSigned: false,
  version: 0,
  createdAt: '2026-10-07T09:00:00.000Z',
  updatedAt: '2026-10-07T09:00:00.000Z',
};

const asset = {
  id: 'asset-1',
  assetCode: 'AST-00012',
  name: 'لاب توب Lenovo',
  description: null,
  categoryId: 'c-laptop',
  status: 'assigned',
  serialNumber: 'PF3ABC12',
  model: null,
  manufacturer: null,
  externalTag: null,
  branchId: 'b-hq',
  location: null,
  purchase: null,
  warranty: null,
  currentAssignmentId: 'a-1',
  disposal: null,
  notes: null,
  specs: null,
  accessories: [],
  holder: {
    employeeId: 'e-1',
    employeeCode: '9910052',
    employeeName: 'محمد أحمد علي',
    assignedAt: '2026-10-07T09:00:00.000Z',
  },
  version: 0,
  createdAt: '2026-10-07T09:00:00.000Z',
  updatedAt: '2026-10-07T09:00:00.000Z',
};

type Screen = 'custody' | 'assets' | 'lines' | 'consumables' | 'consumableMovements';
const PATHS: Record<Screen, string> = {
  custody: '/it/custody',
  assets: '/it/assets',
  lines: '/it/mobile-lines',
  consumables: '/it/consumables',
  consumableMovements: '/it/consumables/movements',
};
const PAGES: Record<Screen, JSX.Element> = {
  custody: <CustodyPage />,
  assets: <AssetsListPage />,
  lines: <MobileLinesPage />,
  consumables: <ConsumablesPage />,
  consumableMovements: <ConsumableMovementsPage />,
};

const render = (screen: Screen, permissions: string[]): string => {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnMount: false } },
  });
  // Each register's first page as the screen asks for it by default.
  qc.setQueryData(
    listKey('it', 'custody', {
      page: 1,
      pageSize: 25,
      sortBy: 'assignedAt',
      sortDir: 'desc',
      open: true,
    }),
    { items: [interval], meta: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 } },
  );
  qc.setQueryData(
    listKey('it', 'assets', { page: 1, pageSize: 25, sortBy: 'assetCode', sortDir: 'asc' }),
    { items: [asset], meta: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 } },
  );
  // The lines' register in its own order (no sort chosen), and its cards' figures.
  qc.setQueryData(listKey('it', 'mobileLines', { page: 1, pageSize: 25 }), {
    items: [],
    meta: { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 },
  });
  qc.setQueryData(listKey('it', 'mobileLines', { summary: true }), { networks: [] });
  // The consumables (FR-20): the store's active items in its own order, and the ledger, newest first.
  qc.setQueryData(listKey('it', 'consumables', { page: 1, pageSize: 25, active: true }), {
    items: [],
    meta: { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 },
  });
  qc.setQueryData(listKey('it', 'consumables', { movements: true, page: 1, pageSize: 25 }), {
    items: [],
    meta: { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 },
  });
  qc.setQueryData(listKey('it', 'branchOptions'), [
    { id: 'b-hq', code: '01', name: { ar: 'المهندسين', en: 'HQ' }, parentId: null },
  ]);
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale: 'ar' as Locale, dir: 'rtl' as const },
      auth: { me: me(permissions), status: 'signedIn' as const },
      ui: { theme: 'light' as const, sidebarOpen: false },
    },
  });
  const path = PATHS[screen];
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path={path} element={PAGES[screen]} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

/** The text of the button carrying `attribute`, its markup stripped. */
const buttonText = (html: string, attribute: string): string => {
  const at = html.indexOf(attribute);
  expect(at, attribute).toBeGreaterThan(-1);
  const inner = html.slice(html.indexOf('>', at) + 1, html.indexOf('</button>', at));
  return inner.replace(/<[^>]*>/gu, '').trim();
};

// Each register on its own read grant — the lines and the consumables on theirs since 2026-11-17.
describe.each([
  {
    screen: 'custody' as const,
    name: 'it-custody',
    action: 'it.custody.receipt.title',
    viewPermission: 'itAsset.view',
    actionPermission: 'itAsset.assign',
    filter: 'it.custody.filterOpen',
    source: PAGE,
    list: 'gatherRegister(params, api.listAssignments)',
  },
  {
    screen: 'assets' as const,
    name: 'it-assets',
    action: 'it.assets.create',
    viewPermission: 'itAsset.view',
    actionPermission: 'itAsset.create',
    filter: 'it.assets.allStatuses',
    source: ASSETS,
    list: 'gatherRegister(params, api.listAssets)',
  },
  {
    screen: 'lines' as const,
    name: 'it-mobile-lines',
    action: 'it.mobileLines.create',
    viewPermission: 'itMobileLine.view',
    actionPermission: 'itMobileLine.create',
    filter: 'it.mobileLines.allStatuses',
    source: LINES,
    list: 'gatherRegister(params, api.listMobileLines)',
  },
  // FR-20 — the consumables' store: the files before «سجل الحركات», «صرف لموظف» and «إضافة صنف».
  {
    screen: 'consumables' as const,
    name: 'it-consumables',
    action: 'it.consumables.create',
    viewPermission: 'itConsumable.view',
    actionPermission: 'itConsumable.create',
    filter: 'it.consumables.allTypes',
    source: CONSUMABLES,
    list: 'gatherRegister(params, api.listConsumables)',
  },
])(
  'the $screen screen’s Excel and PDF',
  ({ screen, name, action, viewPermission, actionPermission, filter, source, list }) => {
    it('come BEFORE the form’s action, in the page’s header, above the filters', () => {
      const html = render(screen, [viewPermission, actionPermission]);
      const excel = html.indexOf(`data-export="${name}"`);
      const pdf = html.indexOf(`data-print="${name}"`);
      const formAction = html.indexOf(ar(action));
      expect(excel).toBeGreaterThan(-1);
      expect(pdf).toBeGreaterThan(excel);
      expect(formAction).toBeGreaterThan(pdf);
      // The header's own action row, not somewhere down the page.
      expect(formAction).toBeLessThan(html.indexOf(ar(filter)));
    });

    it('say just «Excel» and «PDF» — no «تصدير»', () => {
      const html = render(screen, [viewPermission, actionPermission]);
      expect(buttonText(html, `data-export="${name}"`)).toBe('Excel');
      expect(buttonText(html, `data-print="${name}"`)).toBe('PDF');
      expect(html).not.toContain('تصدير');
    });

    it('are offered to whoever can read the list, though only some may use its action', () => {
      const html = render(screen, [viewPermission]);
      expect(html).not.toContain(ar(action));
      expect(html).toContain(`data-export="${name}"`);
      expect(html).toContain(`data-print="${name}"`);
    });

    it('ask for the table’s own filters and sort, unpaged — not the page on screen', () => {
      // The walk itself is proven in the lib spec; here, that the screen hands it ITS params.
      expect(source).toContain(list);
    });

    it('are not offered when the list failed — the file behind them would be short', () => {
      expect(source).toMatch(
        new RegExp(`\\{!isError && \\(\\s*<RegisterExportButtons name="${name}"`, 'u'),
      );
    });
  },
);

// «وعايز الأتنين دول يبقوا Multiselect» — the files ask for the table's own params, so they carry
// the category and name lists as the table does; the printed line is handed the lists themselves,
// so it names every one chosen (what it writes is `lib/*-register-export.spec.ts`).
describe('the category and name lists in the files', () => {
  /** The object a screen hands its printed line's filter function. */
  const handed = (source: string, fn: string): string => {
    const block = new RegExp(`${fn}\\(\\{([\\s\\S]*?)\\}\\)`, 'u').exec(source)?.[1];
    expect(block, fn).toBeDefined();
    return block ?? '';
  };

  it('the asset register names every category and every name chosen', () => {
    const block = handed(ASSETS, 'assetRegisterFilters');
    expect(block).toMatch(/\bcategoryIds,/u);
    expect(block).toMatch(/\bnames,/u);
    expect(ASSETS).toContain('categoryId: categoryQuery(categoryIds)');
    expect(ASSETS).toContain('name: namesQuery(names)');
  });

  it('the custody register names every category and every «الصنف» chosen', () => {
    const block = handed(PAGE, 'custodyRegisterFilters');
    expect(block).toMatch(/\bcategoryIds,/u);
    expect(block).toMatch(/\bassetNames,/u);
    expect(PAGE).toContain('categoryId: categoryQuery(categoryIds)');
    expect(PAGE).toContain('assetName: namesQuery(assetNames)');
  });
});

// The two filters the `/it` dashboard's «يحتاج متابعة» opens the registers with: the files ask for
// them as the table does, and the printed line is handed them, so it names them (what it writes is
// `lib/*-register-export.spec.ts`).
describe('the dashboard’s filters in the files', () => {
  const handed = (source: string, fn: string): string =>
    new RegExp(`${fn}\\(\\{([\\s\\S]*?)\\}\\)`, 'u').exec(source)?.[1] ?? '';

  it('the custody register names «حالة المستلِم»', () => {
    expect(handed(PAGE, 'custodyRegisterFilters')).toMatch(/\bholderExited,/u);
    expect(PAGE).toContain('holderExited: holderExited ?? undefined');
  });

  it('the asset register names «الضمان»', () => {
    // Built inside the file's Latin (`withLatinFigures`), not taken from the screen's own label.
    expect(handed(ASSETS, 'assetRegisterFilters')).toMatch(
      /\bwarranty: warrantyDays === null \? '' : warrantyWithin\(t, locale, warrantyDays\),/u,
    );
    expect(ASSETS).toContain('warrantyEndsWithinDays: warrantyDays ?? undefined');
  });
});

// «حركات المستهلكات» (FR-20) has no form of its own — only the way back to the store — so it is
// held apart: its two buttons, for everybody who can read the ledger, and nothing else.
describe('the consumables ledger’s Excel and PDF', () => {
  const name = 'it-consumable-movements';

  it('are in the page’s header, before the way back to the store and above the filters', () => {
    const html = render('consumableMovements', ['itConsumable.view']);
    const excel = html.indexOf(`data-export="${name}"`);
    const pdf = html.indexOf(`data-print="${name}"`);
    expect(excel).toBeGreaterThan(-1);
    expect(pdf).toBeGreaterThan(excel);
    expect(html.indexOf(ar('it.consumables.backToStore'))).toBeGreaterThan(pdf);
    expect(pdf).toBeLessThan(html.indexOf(ar('it.consumables.movements.allKinds')));
  });

  it('say just «Excel» and «PDF» — no «تصدير»', () => {
    const html = render('consumableMovements', ['itConsumable.view']);
    expect(buttonText(html, `data-export="${name}"`)).toBe('Excel');
    expect(buttonText(html, `data-print="${name}"`)).toBe('PDF');
    expect(html).not.toContain('تصدير');
  });

  it('ask for the table’s own filters, unpaged — and are not offered when the list failed', () => {
    expect(CONSUMABLE_MOVEMENTS).toContain('gatherRegister(params, api.listConsumableMovements)');
    expect(CONSUMABLE_MOVEMENTS).toMatch(
      new RegExp(`\\{!isError && \\(\\s*<RegisterExportButtons\\s+name="${name}"`, 'u'),
    );
  });
});
