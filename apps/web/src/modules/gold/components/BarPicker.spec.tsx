// The bar picker against gold's own (BarPicker.jsx):
//   · it asked for up to 200 in-vault bars (`limit: 200`) — the port asked for 100, so a vault with
//     more offered fewer rows, and a pasted serial past the first hundred read «غير موجود»;
//   · each row's sub-line labelled the fineness «عيار 999» — the port wrote a bare «999»;
//   · while the list loaded it said «جارٍ التحميل…» in the middle of the list.
//
// The suite runs in node with no DOM, so the list is rendered to markup and the bars query is
// replaced by one that answers per page, recording what it was asked.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MAX_PAGE_SIZE, type GoldBarDto } from '@ecms/contracts';
import { localeSlice } from '../../../store/localeSlice';
import { BarPicker } from './BarPicker';

interface Call {
  params: Record<string, unknown>;
  enabled: boolean;
}

const server = vi.hoisted(() => ({
  bars: [] as unknown[],
  fetching: false,
  calls: [] as { params: Record<string, unknown>; enabled: boolean }[],
}));

vi.mock('../api/gold-queries', () => ({
  useGoldBars: (params: Record<string, unknown>, enabled = true) => {
    server.calls.push({ params, enabled });
    if (!enabled) return { data: undefined, isFetching: false };
    const page = Number(params.page ?? 1);
    const size = Number(params.pageSize);
    const items = server.bars.slice((page - 1) * size, page * size);
    return {
      data: {
        items,
        meta: {
          page,
          pageSize: size,
          totalItems: server.bars.length,
          totalPages: Math.max(1, Math.ceil(server.bars.length / size)),
        },
      },
      isFetching: server.fetching,
    };
  },
}));

const bar = (n: number, overrides: Partial<GoldBarDto> = {}): GoldBarDto =>
  ({
    id: `b${n}`,
    serialNumber: `GB-${String(n).padStart(3, '0')}`,
    companyName: 'شركة النور',
    currentVaultId: 'v1',
    currentVaultCode: 'V-01',
    currentDrawerNumber: 4,
    brand: 'PAMP',
    purity: '999',
    weight: 1000,
    ...overrides,
  }) as GoldBarDto;

const render = (): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer },
    preloadedState: { locale: { locale: 'ar' as const, dir: 'rtl' as const } },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <BarPicker selected={[]} onChange={() => undefined} />
    </Provider>,
  );
};

const enabledCalls = (): Call[] => server.calls.filter((call) => call.enabled);

beforeEach(() => {
  server.bars = [];
  server.fetching = false;
  server.calls = [];
});

describe('BarPicker list', () => {
  it('offers up to 200 in-vault bars, as the gold picker did, in pages the API allows', () => {
    server.bars = Array.from({ length: 250 }, (_, i) => bar(i + 1));
    const html = render();
    expect(html).toContain('GB-001');
    expect(html).toContain('GB-100');
    // The second hundred — what the port used to drop.
    expect(html).toContain('GB-101');
    expect(html).toContain('GB-200');
    expect(html).not.toContain('GB-201');
    expect(enabledCalls().map((call) => [call.params.page, call.params.pageSize])).toEqual([
      [1, MAX_PAGE_SIZE],
      [2, MAX_PAGE_SIZE],
    ]);
    expect(enabledCalls().every((call) => call.params.status === 'in_vault')).toBe(true);
  });

  it('asks once when one page holds the whole vault', () => {
    server.bars = Array.from({ length: 7 }, (_, i) => bar(i + 1));
    render();
    expect(enabledCalls().map((call) => call.params.page)).toEqual([1]);
  });

  it('labels the fineness «عيار» on the sub-line', () => {
    server.bars = [bar(1)];
    const html = render();
    expect(html).toContain('شركة النور · V-01 / درج 4 · PAMP · عيار 999');
  });

  it('leaves the fineness out for a bar that has none', () => {
    server.bars = [bar(1, { purity: null, brand: null })];
    const html = render();
    expect(html).toContain('شركة النور · V-01 / درج 4<');
    expect(html).not.toContain('عيار');
  });

  it('says «جارٍ التحميل…» while the list loads', () => {
    server.fetching = true;
    const html = render();
    expect(html).toContain('جارٍ التحميل…');
    expect(html).not.toContain('لا توجد سبائك في الخزينة');
  });

  it('says the vault is empty once it has answered with nothing', () => {
    const html = render();
    expect(html).toContain('لا توجد سبائك في الخزينة');
    expect(html).not.toContain('جارٍ التحميل…');
  });
});
