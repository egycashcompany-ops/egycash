// «الأرقام» — the shell's counts and the pagers are in the reader's digits (the owner's answer B of
// 8 December 2026), and Fleet («الحركة») stays Latin.
//
//   • The navigation counts, the numbered pager (from–to, total, page buttons, page sizes), the
//     pickers' count badge and «+N», the table's sort-order number, the form's step numbers:
//     Latin for the default reader and in English, Arabic-Indic for an Arabic reader who chose them.
//     Shape only — a count written raw keeps its look. The bell's badge is pinned in
//     `platform/notifications/notification-bell.spec.tsx`.
//   • Inside `<LatinFigures>` — every Fleet page, by `modules/fleet/routes.tsx` — the same shared
//     components are Latin whatever the reader chose, and Fleet's own pager is Latin everywhere
//     (`latinFigures`).
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { describe, expect, it } from 'vitest';
import { type Locale, type PageMeta } from '@ecms/contracts';
import { localeSlice } from '../../store/localeSlice';
import { LatinFigures } from '../lib/figure-scope';
import { withReaderDigits } from '../lib/reader-digits-fixture';
import { Count } from '../../platform/layout/nav-rows';
import { FleetPager } from '../../modules/fleet/components/FleetPager';
import { BulkActionBar } from './BulkActionBar';
import { DataTable } from './DataTable';
import { FormSection, FormSectionNav } from './FormSection';
import { MultiSelect, selectionSummary } from './MultiSelect';
import { NumberedPager } from './NumberedPager';

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const read = (path: string): string => readFileSync(join(WEB, path), 'utf8');

const ARABIC_INDIC = /[٠-٩]/u;
const LATIN = /[0-9]/u;

const render = (node: JSX.Element, locale: Locale = 'ar', latinScope = false): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
    },
  });
  return renderToStaticMarkup(
    <Provider store={store}>{latinScope ? <LatinFigures>{node}</LatinFigures> : node}</Provider>,
  );
};

/** The text of the markup, tags dropped. */
const text = (markup: string): string => markup.replace(/<[^>]+>/gu, ' ').replace(/\s+/gu, ' ');

// ── the navigation counts ────────────────────────────────────────────────────────────────────────

/** The count's text, or null when it draws nothing. */
const count = (value: number | null, locale: Locale = 'ar'): string | null => {
  const markup = render(<Count count={value} active={false} />, locale);
  return markup === '' ? null : text(markup).trim();
};

describe('the navigation counts', () => {
  it('are Latin for the default reader, capped at «99+»', () => {
    expect(count(7)).toBe('7');
    expect(count(99)).toBe('99');
    expect(count(240)).toBe('99+');
    expect(count(0)).toBeNull();
    expect(count(null)).toBeNull();
  });

  it('are Arabic-Indic for a reader who chose them — «٧», «٩٩+»', () => {
    withReaderDigits('arab', () => {
      expect(count(7)).toBe('٧');
      expect(count(240)).toBe('٩٩+');
      expect(count(0)).toBeNull();
    });
  });

  it('are Latin in English under both choices', () => {
    withReaderDigits('arab', () => {
      expect(count(7, 'en')).toBe('7');
      expect(count(240, 'en')).toBe('99+');
    });
  });
});

// ── the numbered pager ───────────────────────────────────────────────────────────────────────────

/** Page 2 of 13 × 25 rows = 318 rows: «26 - 50», «318», pages 1 2 3 4 … 13, sizes 10 25 50 100. */
const META: PageMeta = { page: 2, pageSize: 25, totalItems: 318, totalPages: 13 };
const noop = (): void => undefined;
const pager = (locale: Locale = 'ar', latinScope = false): string =>
  render(
    <NumberedPager meta={META} onPageChange={noop} onPageSizeChange={noop} />,
    locale,
    latinScope,
  );

/** What the pager says: the range, the total, the page buttons, the page-size labels. */
const pagerFigures = (
  markup: string,
): { range: string; total: string; pages: string[]; sizes: string[]; values: string[] } => ({
  range: /<span class="font-black[^"]*" dir="ltr">([^<]*)<\/span>/u.exec(markup)?.[1] ?? '',
  total: [...markup.matchAll(/<span class="font-black[^"]*">([^<]*)<\/span>/gu)][0]?.[1] ?? '',
  pages: [...markup.matchAll(/data-pager-page="\d+"[^>]*>([^<]*)<\/button>/gu)].map(
    (m) => m[1] ?? '',
  ),
  sizes: [...markup.matchAll(/<option value="(\d+)"[^>]*>([^<]*)<\/option>/gu)].map(
    (m) => m[2] ?? '',
  ),
  values: [...markup.matchAll(/<option value="(\d+)"/gu)].map((m) => m[1] ?? ''),
});

describe('the numbered pager', () => {
  it('writes Latin figures for the default reader', () => {
    expect(pagerFigures(pager())).toEqual({
      range: '26 - 50',
      total: '318',
      pages: ['1', '2', '3', '4', '13'],
      sizes: ['10', '25', '50', '100'],
      values: ['10', '25', '50', '100'],
    });
  });

  it('writes Arabic-Indic figures for a reader who chose them — the option values stay plain', () => {
    withReaderDigits('arab', () => {
      expect(pagerFigures(pager())).toEqual({
        range: '٢٦ - ٥٠',
        total: '٣١٨',
        pages: ['١', '٢', '٣', '٤', '١٣'],
        sizes: ['١٠', '٢٥', '٥٠', '١٠٠'],
        values: ['10', '25', '50', '100'],
      });
      // Shape only: a total of thousands is not grouped.
      const big = render(
        <NumberedPager meta={{ ...META, totalItems: 1671 }} onPageChange={noop} />,
      );
      expect(pagerFigures(big).total).toBe('١٦٧١');
    });
  });

  it('is Latin in English under both choices', () => {
    const english = pager('en');
    expect(withReaderDigits('arab', () => pager('en'))).toBe(english);
    expect(text(english)).not.toMatch(ARABIC_INDIC);
  });

  it('is Latin when asked (`latinFigures`), and inside the Latin scope', () => {
    withReaderDigits('arab', () => {
      const asked = render(
        <NumberedPager meta={META} onPageChange={noop} onPageSizeChange={noop} latinFigures />,
      );
      expect(pagerFigures(asked)).toEqual(withReaderDigits('latn', () => pagerFigures(pager())));
      expect(text(pager('ar', true))).not.toMatch(ARABIC_INDIC);
      expect(pagerFigures(pager('ar', true)).total).toBe('318');
    });
  });
});

describe('Fleet’s pager («الحركة») is Latin wherever it is drawn', () => {
  it('writes Latin figures for a reader who chose Arabic-Indic, outside the scope too', () => {
    withReaderDigits('arab', () => {
      const markup = render(<FleetPager meta={META} onPageChange={noop} onPageSizeChange={noop} />);
      expect(markup).toContain('data-fleet-pager="true"');
      expect(pagerFigures(markup)).toEqual({
        range: '26 - 50',
        total: '318',
        pages: ['1', '2', '3', '4', '13'],
        sizes: ['10', '25', '50', '100'],
        values: ['10', '25', '50', '100'],
      });
      expect(text(markup)).not.toMatch(ARABIC_INDIC);
    });
  });

  it('asks for Latin in its source — it cannot be drawn without it', () => {
    const source = read('modules/fleet/components/FleetPager.tsx');
    expect(source).toMatch(/<NumberedPager \{\.\.\.props\}[^>]*\blatinFigures\b[^=]/u);
    expect(source).toContain("'words' | 'mark' | 'latinFigures'");
  });
});

// ── the other shared figures Fleet's pages render ────────────────────────────────────────────────

const OPTIONS = ['a', 'b', 'c', 'd'].map((value) => ({ value, label: `خيار ${value}` }));
const picker = (locale: Locale = 'ar', latinScope = false): string =>
  render(
    <MultiSelect label="الفلتر" options={OPTIONS} value={['a', 'b', 'c']} onChange={noop} />,
    locale,
    latinScope,
  );
/** The trigger naming its picks, two names and the remainder: «خيار a, خيار b +2». */
const named = (locale: Locale = 'ar', latinScope = false): string =>
  /id="[^"]*-summary"[^>]*title="([^"]*)"/u.exec(
    render(
      <MultiSelect
        label="الفلتر"
        options={OPTIONS}
        value={['a', 'b', 'c', 'd']}
        onChange={noop}
        showSelectedValues
        summaryMax={3}
      />,
      locale,
      latinScope,
    ),
  )?.[1] ?? '';
/** The trigger's count badge. */
const badge = (markup: string): string =>
  /<span class="inline-flex h-5 min-w-5[^"]*">([^<]*)<\/span>/u.exec(markup)?.[1] ?? '';

const bar = (latinScope = false): string =>
  text(
    render(
      <BulkActionBar count={12} onClear={noop}>
        <button type="button">x</button>
      </BulkActionBar>,
      'ar',
      latinScope,
    ),
  );

interface Row {
  id: string;
}
const table = (latinScope = false): string =>
  render(
    <DataTable<Row>
      columns={[
        { key: 'a', header: 'أ', render: (row) => row.id, sortable: true },
        { key: 'b', header: 'ب', render: (row) => row.id, sortable: true },
      ]}
      rows={[{ id: 'x' }]}
      rowKey={(row) => row.id}
      sort={[
        { by: 'a', dir: 'asc' },
        { by: 'b', dir: 'desc' },
      ]}
      onSortChange={noop}
    />,
    'ar',
    latinScope,
  );
/** The sort-order markers' text, in column order. */
const orders = (markup: string): string[] =>
  [...markup.matchAll(/data-sort-order="\d+"[^>]*>([^<]*)<\/span>/gu)].map((m) => m[1] ?? '');

const section = (latinScope = false): string =>
  text(
    render(
      <>
        <FormSection id="s" index={3} icon={null} title="القسم">
          {null}
        </FormSection>
        <FormSectionNav items={[{ id: 's', label: 'القسم', icon: null }]} />
      </>,
      'ar',
      latinScope,
    ),
  );

describe('the pickers, the bulk bar, the table and the form sections', () => {
  it('are Latin for the default reader', () => {
    expect(badge(picker())).toBe('3');
    expect(named()).toBe('خيار a, خيار b +2');
    expect(selectionSummary(OPTIONS, ['a', 'b', 'c', 'd'], 3)).toBe(named());
    expect(bar()).toMatch(/12/u);
    expect(orders(table())).toEqual(['1', '2']);
    expect(section()).toMatch(/3/u);
    expect(section()).toMatch(/1/u);
  });

  it('are Arabic-Indic for a reader who chose them', () => {
    withReaderDigits('arab', () => {
      expect(badge(picker())).toBe('٣');
      expect(named()).toBe('خيار a, خيار b +٢');
      expect(bar()).toMatch(/١٢/u);
      expect(bar()).not.toMatch(LATIN);
      expect(orders(table())).toEqual(['١', '٢']);
      expect(section()).toMatch(/٣/u);
      expect(section()).not.toMatch(LATIN);
    });
  });

  it('are Latin inside the Latin scope — Fleet’s pages — whatever the reader chose', () => {
    withReaderDigits('arab', () => {
      expect(badge(picker('ar', true))).toBe('3');
      expect(named('ar', true)).toBe('خيار a, خيار b +2');
      expect(bar(true)).toMatch(/12/u);
      expect(bar(true)).not.toMatch(ARABIC_INDIC);
      expect(orders(table(true))).toEqual(['1', '2']);
      expect(section(true)).not.toMatch(ARABIC_INDIC);
    });
  });

  it('are Latin in English under both choices', () => {
    withReaderDigits('arab', () => {
      expect(badge(picker('en'))).toBe('3');
      expect(named('en')).toBe('خيار a, خيار b +2');
    });
  });

  it('a shared table needs no store to draw its sort order', () => {
    const markup = renderToStaticMarkup(
      <DataTable<Row>
        columns={[
          { key: 'a', header: 'أ', render: (row) => row.id, sortable: true },
          { key: 'b', header: 'ب', render: (row) => row.id, sortable: true },
        ]}
        rows={[{ id: 'x' }]}
        rowKey={(row) => row.id}
        sort={[
          { by: 'a', dir: 'asc' },
          { by: 'b', dir: 'desc' },
        ]}
        onSortChange={noop}
      />,
    );
    expect(orders(markup)).toEqual(['1', '2']);
  });
});

// ── where the scope is, in the source ────────────────────────────────────────────────────────────

describe('the Latin scope covers every Fleet page, and only Fleet’s', () => {
  const routes = read('modules/fleet/routes.tsx');

  it('wraps every page route in `LatinFigures`, inside the platform shell', () => {
    expect(routes).toContain("import { LatinFigures } from '../../shared/lib/figure-scope';");
    expect(routes).toMatch(
      /const FleetFigures = \(\): JSX\.Element => \(\s*<LatinFigures>\s*<Outlet \/>\s*<\/LatinFigures>\s*\);/u,
    );
    const shell = routes.indexOf('<Route element={<AppShell />}>');
    const scope = routes.indexOf('<Route element={<FleetFigures />}>');
    expect(shell).toBeGreaterThan(-1);
    expect(scope).toBeGreaterThan(shell);
    // Every page route sits after the scope opens and before it closes: the scope's own `</Route>`
    // is the second-last, the shell's the last.
    const closes = [...routes.matchAll(/<\/Route>/gu)].map((m) => m.index);
    expect(closes.length).toBeGreaterThanOrEqual(2);
    const scopeEnd = closes[closes.length - 2] ?? -1;
    const pages = [...routes.matchAll(/<Route\s+(?:index|path=)/gu)].map((m) => m.index);
    expect(pages.length).toBeGreaterThan(30);
    for (const at of pages) {
      expect(at).toBeGreaterThan(scope);
      expect(at).toBeLessThan(scopeEnd);
    }
    // The shell itself — the bell, the navigation counts — stays outside it.
    expect(routes.indexOf('<LatinFigures>')).toBeGreaterThan(-1);
    expect(routes.slice(0, shell)).not.toContain('<Route element={<FleetFigures />}>');
  });

  it('the Operations screens that wore Fleet’s pager wear the shared one — their pages follow', () => {
    for (const path of [
      'modules/operations/components/ShipmentsBoard.tsx',
      'modules/operations/pages/RequirementsPage.tsx',
    ]) {
      const source = read(path);
      expect(source, path).toContain(
        "import { NumberedPager } from '../../../shared/ui/NumberedPager';",
      );
      expect(source, path).not.toContain('FleetPager');
    }
  });
});
