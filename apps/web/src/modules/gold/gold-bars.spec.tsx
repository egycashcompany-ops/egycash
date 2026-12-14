// The bar register held to the old `pages/Bars.jsx`:
//
//   · the metal column is headed «المعدن» and the row-actions column has no heading at all;
//   · the pager appears only when there is a second page to go to (`meta.pages > 1`);
//   · every line of a bar's history carries its date and time at the far end, with the receipt or
//     transfer number joined to the verb by a middle dot — «تحويل · TRF-0012» … date — and an
//     action the catalog has no word for prints as stored, not as a catalog key;
//   · the edit dialog keeps its own wording: «نوع المعدن» and «العيار / النقاء».
//
// The suite runs in node with no DOM: the page and its dialogs are rendered to markup, with the
// dialog portal flattened as the other dialog specs here do. It lives beside the module's other
// rendered specs, not in pages/, whose every .tsx the error-states spec reads as a screen.
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { type ReactElement } from 'react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { type GoldBarDto, type GoldBarHistoryDto, type PageMeta } from '@ecms/contracts';
import { localeSlice } from '../../store/localeSlice';
import { authSlice } from '../../store/authSlice';
import { uiSlice } from '../../store/uiSlice';
import { fmtDateTime } from './lib/gold-format';
import { EditDialog, GoldBarsPage, HistoryDialog } from './pages/GoldBarsPage';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});

const BAR: GoldBarDto = {
  id: 'b-1',
  serialNumber: 'SN-0001',
  companyId: 'c-1',
  companyName: 'شركة أ',
  parentCompanyId: null,
  metalType: 'gold',
  brand: null,
  purity: '999.9',
  weight: 1000,
  sealed: true,
  weightBeforeSeal: null,
  weightAfterSeal: null,
  currentVaultId: 'v-1',
  currentVaultCode: 'V1',
  currentDrawerId: 'd-1',
  currentDrawerNumber: 3,
  status: 'in_vault',
  notes: null,
  version: 1,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  branchId: null,
  branchName: null,
};

const state = vi.hoisted(() => ({
  meta: { page: 1, pageSize: 12, totalItems: 1, totalPages: 1 } as PageMeta,
  history: null as GoldBarHistoryDto | null,
}));

vi.mock('./api/gold-queries', () => {
  const settled = <T,>(data: T) => ({
    data,
    isLoading: false,
    isError: false,
    error: null,
    refetch: () => Promise.resolve(),
  });
  return {
    useGoldBars: () => settled({ items: [BAR], meta: state.meta }),
    useGoldBarFacets: () => settled({ purities: ['999.9'] }),
    useGoldBarHistory: () => settled(state.history),
    useUpdateGoldBar: () => ({ isPending: false, mutateAsync: () => Promise.resolve() }),
    useGoldCompanies: () => settled({ items: [], meta: state.meta }),
  };
});

const render = (node: ReactElement): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: { locale: { locale: 'ar' as const, dir: 'rtl' as const } },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <MemoryRouter>{node}</MemoryRouter>
    </Provider>,
  );
};

const text = (html: string): string => html.replace(/<[^>]*>/gu, ' ').replace(/\s+/gu, ' ');
const headers = (html: string): string[] =>
  [...html.matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/gu)].map((m) => text(m[1] ?? '').trim());

describe('GoldBarsPage — the table', () => {
  it('heads the metal column «المعدن» and leaves the actions column unheaded', () => {
    state.meta = { page: 1, pageSize: 12, totalItems: 1, totalPages: 1 };
    const html = render(<GoldBarsPage />);
    const ths = headers(html);
    expect(ths).toContain('المعدن');
    expect(ths).not.toContain('نوع السبائك');
    expect(ths).not.toContain('إجراءات');
    // The last heading is the actions column's, and it is empty.
    expect(ths.at(-1)).toBe('');
  });

  it('shows no pager while everything fits on one page', () => {
    state.meta = { page: 1, pageSize: 12, totalItems: 5, totalPages: 1 };
    const out = text(render(<GoldBarsPage />));
    // The shared pager prints its numbers in the locale's digits.
    expect(out).not.toContain('صفحة 1 من 1');
    expect(out).not.toContain('السابق');
  });

  it('shows the pager once there is a second page', () => {
    state.meta = { page: 1, pageSize: 12, totalItems: 20, totalPages: 2 };
    const out = text(render(<GoldBarsPage />));
    expect(out).toContain('صفحة 1 من 2');
    expect(out).toContain('السابق');
  });
});

describe('GoldBarsPage — a bar’s history', () => {
  const entry = (action: string, reference: string | null, at: string) => ({
    action,
    fromVaultId: null,
    fromDrawerId: null,
    toVaultId: null,
    toDrawerId: null,
    reference,
    byUserId: null,
    at,
    notes: null,
  });

  it('puts each movement’s date and time on its line, the reference joined by a dot', () => {
    state.history = {
      serialNumber: 'SN-0001',
      history: [
        entry('received', 'RCV-0007', '2026-12-01T10:00:00.000Z'),
        entry('transferred', 'TRF-0012', '2026-12-15T12:14:00.000Z'),
      ],
    };
    const out = text(render(<HistoryDialog barId="b-1" onClose={() => undefined} />));
    expect(out).toContain('سجل السبيكة SN-0001');
    expect(out).toContain(`إدخال · RCV-0007 ${fmtDateTime('2026-12-01T10:00:00.000Z', 'ar')}`);
    expect(out).toContain(`تحويل · TRF-0012 ${fmtDateTime('2026-12-15T12:14:00.000Z', 'ar')}`);
  });

  it('prints an action it has no word for as stored, never as a catalog key', () => {
    state.history = {
      serialNumber: 'SN-0001',
      history: [entry('archived-legacy', null, '2026-12-01T10:00:00.000Z')],
    };
    const out = text(render(<HistoryDialog barId="b-1" onClose={() => undefined} />));
    expect(out).toContain('archived-legacy');
    expect(out).not.toContain('gold.barAction.');
  });
});

describe('GoldBarsPage — the edit dialog', () => {
  it('labels its fields as the old dialog did', () => {
    const out = text(render(<EditDialog bar={BAR} onClose={() => undefined} />));
    expect(out).toContain('تعديل بيانات: SN-0001');
    expect(out).toContain('نوع المعدن');
    expect(out).toContain('العيار / النقاء');
    expect(out).not.toContain('نوع السبائك');
  });
});
