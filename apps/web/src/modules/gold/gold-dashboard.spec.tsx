// The gold dashboard's top row and owner picker, held to the old `pages/Dashboard.jsx`:
//
//   · seven counter cards in one wrapping flex row (not a four-column grid with an empty eighth
//     cell), each with its icon;
//   · gold, silver AND total weight read in GRAMS, each with its kilos on a small line beneath —
//     the port had turned the total into kilos and dropped every kilo line;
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
  it('lays the seven cards out in one wrapping flex row, each with an icon', () => {
    const html = render();
    expect(html).toContain('flex flex-wrap items-stretch gap-3');
    // Four compact counts and three wide weight cards, sized as the old row sized them.
    expect(html.match(/min-w-\[120px\] flex-1/gu)).toHaveLength(4);
    expect(html.match(/min-w-\[230px\] flex-\[2\.2\]/gu)).toHaveLength(3);
    // No hairline strip with an empty cell left over.
    expect(html).not.toContain('gap-px');
  });

  it('reads gold, silver and total weight in grams with the kilos beneath', () => {
    const out = text(render());
    expect(out).toContain('وزن الذهب 1,234,567.89 جم 1,234.57 كجم');
    expect(out).toContain('وزن الفضة 2,500 جم 2.50 كجم');
    expect(out).toContain('الوزن الكلي 1,237,067.89 جم 1,237.07 كجم');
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
