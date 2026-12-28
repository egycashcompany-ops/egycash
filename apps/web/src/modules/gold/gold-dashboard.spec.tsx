// The gold dashboard's hero and owner picker:
//
//   · the four counts (vaults, drawers, bars, owners), each a link to its list;
//   · the total weight read in GRAMS with its kilos beneath, and gold and silver in grams on the
//     metal doughnut — the port had turned the total into kilos and dropped every kilo line;
//   · the owner picker shows the default eight ticked until it is used, and its placeholder once it
//     has been cleared (`selCo || top8`), while the chart falls back to the eight either way.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { type GoldDashboardChartsDto, type GoldDashboardStatsDto } from '@ecms/contracts';
import { localeSlice } from '../../store/localeSlice';
import { authSlice } from '../../store/authSlice';
import { uiSlice } from '../../store/uiSlice';
import { GoldDashboardPage } from './pages/GoldDashboardPage';

const STATS: GoldDashboardStatsDto = {
  totalVaults: 3,
  totalDrawers: 40,
  totalBars: 1200,
  totalCompanies: 9,
  goldWeight: 1234567.891,
  silverWeight: 2500,
  totalWeight: 1237067.891,
  byMetal: { gold: { weight: 1234567.891, count: 1000 }, silver: { weight: 2500, count: 200 } },
};

const owners = Array.from({ length: 10 }, (_, i) => ({
  companyId: `c-${String(i + 1)}`,
  name: `مالك ${String(i + 1)}`,
  gold: 100,
  silver: 10,
  weight: 110,
  count: 1,
}));

const CHARTS: GoldDashboardChartsDto = {
  barsByCompany: owners,
  weightByPurity: [],
  receivingTrend: [],
  deliveryTrend: [],
  transferTrend: [],
  inFlow: [],
  outFlow: [],
  ownerTypeWeight: { fund: 10, company: 20 },
};

vi.mock('./api/gold-queries', () => {
  const settled = <T,>(data: T) => ({
    data,
    isLoading: false,
    isError: false,
    error: null,
    refetch: () => Promise.resolve(),
  });
  return {
    useGoldDashboardStats: () => settled(STATS),
    useGoldDashboardCharts: () => settled(CHARTS),
    useGoldCompanies: () => settled({ items: [] }),
    useGoldAttention: () => ({
      draftReceipts: null,
      draftDeliveries: null,
      draftTransfers: null,
      keysOut: null,
    }),
  };
});

const render = (): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: { locale: { locale: 'ar' as const, dir: 'rtl' as const } },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <MemoryRouter>
        <GoldDashboardPage />
      </MemoryRouter>
    </Provider>,
  );
};

const text = (html: string): string => html.replace(/<[^>]*>/gu, ' ').replace(/\s+/gu, ' ');

const withStoredOwners = (raw: string | null): void => {
  (globalThis as Record<string, unknown>).window = {
    localStorage: {
      getItem: () => raw,
      setItem: () => undefined,
    },
  };
};

afterEach(() => {
  delete (globalThis as Record<string, unknown>).window;
});

describe('GoldDashboardPage — the counter row', () => {
  it('shows the four counts, each a link to its list', () => {
    const html = render();
    const out = text(html);
    // Each tile reads its number, then its label.
    for (const pair of ['3 الخزائن', '40 الأدراج', '1,200 السبائك', '9 الشركات']) {
      expect(out).toContain(pair);
    }
    expect(html).toContain('href="/gold/vaults"');
    expect(html).toContain('href="/gold/bars"');
    expect(html).toContain('href="/gold/companies"');
  });

  it('leads the counts with the total weight in grams, its kilos beneath', () => {
    expect(text(render())).toContain('1,237,067.89 جم الوزن الكلي · 1,237.07 كجم');
  });

  it('reads gold and silver in grams from the metal doughnut', () => {
    const html = render();
    expect(html).toContain('ذهب 100% (1,234,567.89 جم)');
    expect(html).toContain('فضة 0% (2,500 جم)');
  });
});

describe('GoldDashboardPage — the owner picker', () => {
  it('shows the default owners ticked while the picker has never been used', () => {
    withStoredOwners(null);
    // The shared trigger names its question and counts what is ticked.
    expect(text(render())).toContain('اختر الشركات 8 ');
  });

  it('shows its placeholder once it has been cleared, as the old picker did', () => {
    withStoredOwners('[]');
    const out = text(render());
    expect(out).toContain('اختر الشركات');
    expect(out).not.toContain('اختر الشركات 8');
  });
});
