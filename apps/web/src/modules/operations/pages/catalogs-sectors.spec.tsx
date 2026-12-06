// «القطاعات» on the reference-data screen (docs/12-planning/atm-crew-board.md §6.3, §12.6) — «قبل
// الاتجاه هيكون فيه القطاع هيجى من البيانات المرجعيه برضو». Cloned from catalogs-shift-types.spec.tsx
// beside it, and rendered the same way (the real Arabic catalog, a real store and query client):
// the whole list in the catalog's order; for a manager a grip, draggable rows, the arrows, and
// archive / restore in one click; no colour column and no search box. The form is the areas' two
// names, and a taken name is said on the name's own box.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MAX_PAGE_SIZE, type Locale, type MeDto, type OperationsSectorDto } from '@ecms/contracts';
import { localeSlice } from '../../../store/localeSlice';
import { authSlice } from '../../../store/authSlice';
import { uiSlice } from '../../../store/uiSlice';
import { translate } from '../../../platform/localization/i18n';
import { listKey } from '../../../shared/lib/query-keys';
import { SECTOR_LIST } from '../api/operations-queries';
import { SectorDialog } from '../components/CatalogDialogs';
import { CatalogsPage, OPERATIONS_CATALOG_KINDS } from './CatalogsPage';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});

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

const sector = (
  id: string,
  name: string,
  sortOrder: number | null,
  isActive = true,
  nameEn: string | null = null,
): OperationsSectorDto => ({
  id,
  name,
  nameEn,
  sortOrder,
  isActive,
  version: 2,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
});

// As the server answers: in the catalog's order, «قطاع الشرق» archived, «قطاع الغرب» never placed.
const SERVER_ORDER = [
  sector('north', 'قطاع الشمال', 0, true, 'North sector'),
  sector('south', 'قطاع الجنوب', 1),
  sector('east', 'قطاع الشرق', 2, false),
  sector('west', 'قطاع الغرب', null),
];

const store = (permissions: string[]) =>
  configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale: 'ar' as Locale, dir: 'rtl' as const },
      auth: { me: me(permissions), status: 'signedIn' as const },
      ui: { theme: 'light' as const, sidebarOpen: false },
    },
  });

const render = (permissions: string[], sectors = SERVER_ORDER): string => {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnMount: false } },
  });
  qc.setQueryData(listKey('operations', 'sectors', SECTOR_LIST), {
    items: sectors,
    meta: { page: 1, pageSize: MAX_PAGE_SIZE, totalItems: sectors.length, totalPages: 1 },
  });
  return renderToStaticMarkup(
    <Provider store={store(permissions)}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/operations/catalogs?kind=sectors']}>
          <Routes>
            <Route path="/operations/catalogs" element={<CatalogsPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

/** The `<tr>` of a sector, by its action box. */
const rowOf = (html: string, id: string): string => {
  const at = html.indexOf(`data-sector-actions="${id}"`);
  expect(at, `the ${id} row`).toBeGreaterThan(-1);
  return html.slice(html.lastIndexOf('<tr', at), html.indexOf('</tr>', at));
};

describe('the «القطاعات» tab — the ATM crew board’s «القطاع» as reference data', () => {
  const html = render(['operationsCatalog.manage']);

  it('is the LAST tab (X-14), chosen, with its own «add» and its count', () => {
    expect(OPERATIONS_CATALOG_KINDS.at(-1)).toBe('sectors');
    expect(html).toContain(`>${ar('operations.catalogs.tab.sectors')}<`);
    expect(html).toContain('data-catalog-add="sectors"');
    expect(html).toContain(ar('operations.catalogs.sector.add'));
    expect(html).toContain('data-catalog-panel="sectors"');
    expect(html).toContain(`data-catalog-count="sectors">${SERVER_ORDER.length}</bdi>`);
  });

  it('lists the WHOLE catalog in the order the server answered — archived sectors too, on one page', () => {
    const at = SERVER_ORDER.map((s) => html.indexOf(`data-sector-actions="${s.id}"`));
    expect(at.every((index) => index > -1)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    for (const s of SERVER_ORDER) expect(rowOf(html, s.id)).toContain(`>${s.name}<`);
    expect(rowOf(html, 'north')).toContain('North sector');
    // One page: a list cannot be dragged into order across pages.
    expect(html).not.toContain('data-catalog-pager');
  });

  it('has no colour column and no search box — a dragged list takes no search', () => {
    expect(html).not.toContain(`>${ar('operations.catalogs.shiftType.colour')}<`);
    expect(html).not.toContain('data-shift-type-colour');
    expect(html).not.toContain('data-type-tag');
    expect(html).not.toContain('data-catalog-search');
    expect(html).not.toContain('data-catalog-toolbar');
    expect(html).not.toContain('data-catalog-status-filter');
    expect(html).toContain('data-catalog-order-bar="sectors"');
  });

  it('gives a manager the grip, the drag, the arrows — and archive or restore by the row’s state', () => {
    for (const { id } of SERVER_ORDER) {
      expect(html).toContain(`data-drag-handle="${id}"`);
      expect(rowOf(html, id)).toMatch(/^<tr[^>]*draggable="true"/);
    }
    expect(html).toContain('data-sector-order-hint');
    expect(html).toContain(ar('operations.catalogs.sector.orderHint'));
    expect(html).toContain(`title="${ar('operations.catalogs.sector.dragToOrder')}"`);
    const up = `aria-label="${ar('operations.catalogs.sector.moveUp')}"`;
    const down = `aria-label="${ar('operations.catalogs.sector.moveDown')}"`;
    expect(rowOf(html, 'north')).toMatch(new RegExp(`${up}[^>]*disabled=""`));
    expect(rowOf(html, 'west')).toMatch(new RegExp(`${down}[^>]*disabled=""`));
    expect(rowOf(html, 'north')).toContain('data-sector-toggle="archive"');
    expect(rowOf(html, 'north')).toContain(
      `aria-label="${ar('operations.catalogs.sector.archive')}"`,
    );
    // An archived sector is restored, never deleted — and reads dimmed, «غير مُفعَّل».
    const east = rowOf(html, 'east');
    expect(east).toContain('data-sector-toggle="restore"');
    expect(east).toContain(`aria-label="${ar('operations.catalogs.sector.restore')}"`);
    expect(east).toMatch(/^<tr[^>]*opacity-60/);
    expect(east).toContain(ar('operations.common.inactive'));
    // The pen stays first in the box.
    const north = rowOf(html, 'north');
    expect(north.indexOf(`aria-label="${ar('common.edit')}"`)).toBeLessThan(
      north.indexOf('data-sector-toggle'),
    );
  });

  it('says so when the catalog is empty', () => {
    expect(render(['operationsCatalog.manage'], [])).toContain(
      ar('operations.catalogs.sector.empty'),
    );
  });
});

describe('the «القطاعات» tab without the catalog grant', () => {
  const html = render([]);

  it('lists the same sectors, with no add, no grip, no drag, no arrows and no archive', () => {
    expect(html).toContain('data-sector-actions="north"');
    expect(html).not.toContain('data-catalog-add');
    expect(html).not.toContain('data-drag-handle');
    expect(html).not.toContain('draggable="true"');
    expect(html).not.toContain('data-sector-toggle');
    expect(html).not.toContain(ar('operations.catalogs.sector.orderHint'));
  });
});

describe('the sector’s form — two names, a taken name said on its box', () => {
  const formHtml = (value: OperationsSectorDto | null): string =>
    renderToStaticMarkup(
      <Provider store={store(['operationsCatalog.manage'])}>
        <QueryClientProvider client={new QueryClient()}>
          <SectorDialog open sector={value} onClose={() => undefined} />
        </QueryClientProvider>
      </Provider>,
    );

  it('adds with the Arabic name required and the English one optional — and no colour', () => {
    const html = formHtml(null);
    expect(html).toContain('data-sector-form="true"');
    expect(html).toContain(ar('operations.catalogs.sector.add'));
    expect(html).toContain(ar('operations.catalogs.sector.name'));
    expect(html).toContain(ar('operations.catalogs.sector.nameEn'));
    expect(html).not.toContain('data-shift-type-palette');
    expect(html).not.toContain('role="radio"');
    expect(html.match(/maxLength="60"/g)).toHaveLength(2);
  });

  it('edits under its own title', () => {
    expect(formHtml(SERVER_ORDER[0] as OperationsSectorDto)).toContain(
      ar('operations.catalogs.sector.edit'),
    );
  });

  it('turns a 409 DUPLICATE into «يوجد قطاع آخر بهذا الاسم.» on the name, and sends the edit by version', () => {
    const source = readFileSync(
      fileURLToPath(new URL('../components/CatalogDialogs.tsx', import.meta.url)),
      'utf8',
    );
    const at = source.indexOf('export const SectorDialog');
    expect(at).toBeGreaterThan(-1);
    const dialog = source.slice(at);
    expect(dialog).toContain("failure instanceof ApiError && failure.code === 'DUPLICATE'");
    expect(dialog).toContain("toast.error(t('operations.catalogs.sector.nameTaken'));");
    expect(dialog).toContain(
      "error={taken ? t('operations.catalogs.sector.nameTaken') : undefined}",
    );
    expect(dialog).toContain('const core = { name: name.trim(), nameEn: orNull(nameEn) };');
    expect(dialog).toContain('body: { ...core, version: sector.version },');
    expect(ar('operations.catalogs.sector.nameTaken')).toBe('يوجد قطاع آخر بهذا الاسم.');
  });
});
