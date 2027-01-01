// The item box of a purchase request's line (P2 plan §9.4), the module's second reference picker,
// proven against what it renders: open to exactly the keys the item reads admit, and a sentence —
// never a 403 — to anyone else; the active items only, eight for what was typed; each row the item's
// name in the reader's language, a non-stock mark, and its code whole, left to right; a stored line
// named from its own snapshot; the chip red while the line is refused; and a pick handing the row
// to the line, so a fresh line can show its unit and its kind. A stock adjustment's line is offered the
// stocked items instead, a retired one marked (P5.W1c), and an opening balance's the stocked ones that are
// active (P5.W2).
//
// The suite runs in node with no DOM, so nothing can be typed: React's `useState` is replaced by one
// that starts an empty string as `state.typed`, as the reference picker's own spec does.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import { type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type AdministrationItemDto, type Locale, type Paginated } from '@ecms/contracts';
import { localeSlice } from '../../../store/localeSlice';
import { authSlice } from '../../../store/authSlice';
import { uiSlice } from '../../../store/uiSlice';
import { translate } from '../../../platform/localization/i18n';
import { itemListKey } from '../api/administration-keys';
import { ar, item, meWith, pageOf } from '../screen-fixtures';
import { ITEM_PICKER_GRANTS, ItemPicker } from './ItemPicker';

const state = vi.hoisted(() => ({ typed: '' }));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
    useState: (initial: unknown) => actual.useState(initial === '' ? state.typed : initial),
  };
});

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'ItemPicker.tsx'), 'utf8');
const QUERIES = readFileSync(join(HERE, '../api/catalog-queries.ts'), 'utf8');

const PAPER = item({
  id: 'i-paper',
  code: 'ITM-00012',
  name: { ar: 'ورق تصوير', en: 'Copy paper' },
});
const CLEANING = item({
  id: 'i-clean',
  code: 'ITM-00031',
  name: { ar: 'خدمة نظافة', en: 'Cleaning service' },
  stockTracked: false,
});

const CARBON = item({
  id: 'i-carbon',
  code: 'ITM-00099',
  name: { ar: 'ورق كربون', en: 'Carbon paper' },
});

const markup = (
  node: ReactElement,
  {
    keys = ['administrationPurchaseRequest.create'],
    locale = 'ar',
    found = [],
    stocked = [],
    countable = [],
  }: {
    keys?: readonly string[];
    locale?: Locale;
    /** What each search answered, of the active items, of the stocked ones and of those that are both. */
    found?: readonly (readonly [string, Paginated<AdministrationItemDto>])[];
    stocked?: readonly (readonly [string, Paginated<AdministrationItemDto>])[];
    countable?: readonly (readonly [string, Paginated<AdministrationItemDto>])[];
  } = {},
): string => {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnMount: false } },
  });
  for (const [search, page] of found) {
    qc.setQueryData(itemListKey({ picker: search, isActive: true }), page);
  }
  for (const [search, page] of stocked) {
    qc.setQueryData(itemListKey({ picker: search, stockTracked: true }), page);
  }
  for (const [search, page] of countable) {
    qc.setQueryData(itemListKey({ picker: search, isActive: true, stockTracked: true }), page);
  }
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
      auth: { me: meWith(keys), status: 'signedIn' as const },
      ui: { theme: 'light' as const, sidebarOpen: false },
    },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={qc}>{node}</QueryClientProvider>
    </Provider>,
  );
};

const picker = (value = '', valueLabel = '', error = false): ReactElement => (
  <ItemPicker value={value} valueLabel={valueLabel} onChange={() => undefined} error={error} />
);

beforeEach(() => {
  state.typed = '';
});

describe('the item box', () => {
  it('opens to exactly the keys the item reads admit, and says so in a sentence to anyone else', () => {
    expect(ITEM_PICKER_GRANTS).toEqual([
      'administrationItem.view',
      'administrationPurchaseRequest.create',
      'administrationStockAdjustment.create',
      'administrationStock.openBalance',
      'administrationMaterialRequest.create',
    ]);
    for (const key of ITEM_PICKER_GRANTS) {
      const keys = [key];
      expect(markup(picker(), { keys })).toContain(
        `placeholder="${ar('administration.items.picker.placeholder')}"`,
      );
    }
    const closed = markup(picker(), { keys: ['administrationPurchaseRequest.edit'] });
    expect(closed).toContain(ar('administration.items.picker.noAccess'));
    expect(closed).not.toContain('placeholder=');
  });

  it('asks the server for the active items only, eight for what was typed', () => {
    expect(QUERIES).toContain('queryKey: itemListKey({ picker: search, isActive: true }),');
    expect(QUERIES).toContain(
      'api.listItems({ search, isActive: true, page: 1, pageSize: api.ITEM_PICKER_ROWS }),',
    );
    expect(QUERIES).toContain("enabled: enabled && search.trim() !== '',");
  });

  it('draws each row with the item’s name in the reader’s words, a non-stock mark, and its code whole', () => {
    state.typed = 'ورق';
    const html = markup(picker(), { found: [['ورق', pageOf([PAPER, CLEANING])]] });
    expect(html).toContain('>ورق تصوير<');
    expect(html).toContain('>خدمة نظافة<');
    // The non-stock mark on the service alone.
    expect(html.match(new RegExp(ar('administration.items.picker.nonStock'), 'gu'))).toHaveLength(
      1,
    );
    // The code never splits at its hyphen beside a long name.
    expect(html).toContain(
      '<span class="shrink-0 whitespace-nowrap font-mono text-xs text-slate-500 dark:text-slate-400" dir="ltr">ITM-00012</span>',
    );
    const english = markup(picker(), {
      locale: 'en',
      found: [['ورق', pageOf([PAPER])]],
    });
    expect(english).toContain('>Copy paper<');
  });

  it('says when no active item matches', () => {
    state.typed = 'لا شيء';
    expect(markup(picker(), { found: [['لا شيء', pageOf([])]] })).toContain(
      ar('administration.items.picker.noResults'),
    );
  });

  it('offers a stock adjustment the stocked items, by a search of their own, and marks a retired one', () => {
    state.typed = 'ورق';
    const stockedBox = <ItemPicker offers="stocked" value="" valueLabel="" onChange={() => null} />;
    const retired = { ...CARBON, isActive: false };
    // One word typed in two boxes: neither draws what the other was answered.
    const answers = {
      found: [['ورق', pageOf([PAPER, CLEANING])]],
      stocked: [['ورق', pageOf([PAPER, retired])]],
    } as const;
    const mark = `>${ar('administration.status.inactive')}<`;
    const offered = markup(stockedBox, answers);
    expect(offered).toContain('>ورق تصوير<');
    expect(offered).not.toContain('>خدمة نظافة<');
    expect(offered.split(mark)).toHaveLength(2);
    // Beside the retired item's name, before its code.
    expect(offered.indexOf(mark)).toBeGreaterThan(offered.indexOf('>ورق كربون<'));
    expect(offered.indexOf(mark)).toBeLessThan(offered.indexOf('>ITM-00099<'));
    const active = markup(picker(), answers);
    expect(active).toContain('>خدمة نظافة<');
    expect(active).not.toContain('>ورق كربون<');
    expect(active).not.toContain(mark);
  });

  it('says that no stocked item matches, not that no active one does', () => {
    state.typed = 'لا شيء';
    const none = markup(
      <ItemPicker offers="stocked" value="" valueLabel="" onChange={() => null} />,
      {
        stocked: [['لا شيء', pageOf([])]],
      },
    );
    expect(none).toContain(ar('administration.items.picker.noStocked'));
    expect(none).not.toContain(ar('administration.items.picker.noResults'));
  });

  it('offers an opening balance the stocked items that are active, by a third search, and says when there is none (P5.W2)', () => {
    state.typed = 'ورق';
    const box = <ItemPicker offers="stockedActive" value="" valueLabel="" onChange={() => null} />;
    const offered = markup(box, {
      keys: ['administrationStock.openBalance'],
      found: [['ورق', pageOf([CLEANING])]],
      stocked: [['ورق', pageOf([{ ...CARBON, isActive: false }])]],
      countable: [['ورق', pageOf([PAPER])]],
    });
    expect(offered).toContain('>ورق تصوير<');
    expect(offered).not.toContain('>خدمة نظافة<');
    expect(offered).not.toContain('>ورق كربون<');
    const asked = QUERIES.slice(QUERIES.indexOf('export const useStockedActiveItemSearch'));
    expect(asked).toMatch(
      /api\.listItems\(\{\s*search,\s*isActive: true,\s*stockTracked: true,\s*page: 1,\s*pageSize: api\.ITEM_PICKER_ROWS,\s*\}\)/u,
    );
    const none = markup(box, { countable: [['ورق', pageOf([])]] });
    expect(none).toContain(ar('administration.items.picker.noStockedActive'));
    expect(none).not.toContain(ar('administration.items.picker.noStocked'));
  });

  it('names a stored line from its own snapshot, and turns the chip red while the line is refused', () => {
    const stored = markup(picker('i-old', 'ورق كربون (ITM-00099)'));
    expect(stored).toContain('ورق كربون (ITM-00099)');
    expect(stored).toContain(`title="${ar('administration.items.picker.clearPick')}"`);
    expect(markup(picker('i-old', 'ورق كربون (ITM-00099)', true))).toContain('border-red-300');
  });

  it('hands a pick its row, so the line shows its unit and kind before it is saved', () => {
    expect(SOURCE).toContain('onChange={(id, label, item) => onChange(id, label, item ?? null)}');
    expect(SOURCE).toContain('rowLabel={(item) => itemPickerLabel(item, locale)}');
    expect(translate('en', 'administration.items.picker.nonStock')).toBe('Non-stock');
  });

  it('sends nothing on Enter in its search box, inside the request’s form', () => {
    expect(SOURCE).toContain(
      "if (e.key === 'Enter' && e.target instanceof HTMLInputElement) e.preventDefault();",
    );
  });
});
