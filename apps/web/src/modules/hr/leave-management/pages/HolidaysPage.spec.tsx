// «العطلات الرسمية» — how a date reads, and what each row offers. Every holiday here is invented.
import { type HolidayDto, type Locale } from '@ecms/contracts';
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { translate } from '../../../../platform/localization/i18n';
import { formatDate } from '../../../../shared/lib/format';
import { ChevronEndIcon, ChevronStartIcon } from '../../../../shared/ui/icons';
import { localeSlice } from '../../../../store/localeSlice';
import { HolidaysPage } from './HolidaysPage';

const kept = vi.hoisted(() => ({ rows: [] as HolidayDto[] }));
vi.mock('../api/leave-queries', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useHolidays: () => ({
    data: kept.rows,
    isLoading: false,
    isError: false,
    error: null,
    refetch: () => undefined,
  }),
}));

const holiday = (over: Partial<HolidayDto> = {}): HolidayDto => ({
  id: 'h-1',
  date: '2026-01-07',
  name: { ar: 'عيد الاختبار', en: 'Test Day' },
  active: true,
  version: 0,
  ...over,
});

const render = (rows: HolidayDto[], locale: Locale = 'ar'): string => {
  kept.rows = rows;
  const store = configureStore({ reducer: { locale: localeSlice.reducer } });
  store.dispatch(localeSlice.actions.setLocale(locale));
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <HolidaysPage />
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

/** The markup of the first body row, one entry a cell. */
const cells = (html: string): string[] => html.slice(html.indexOf('<tbody')).split('<td').slice(1);

describe('«العطلات الرسمية»', () => {
  // An Arabic date carries right-to-left marks between its parts: inside a left-to-right element
  // 07/01/2026 is drawn as 072026/01/.
  it.each(['ar', 'en'] as const)('writes the date in the direction of the page (%s)', (locale) => {
    const [date] = cells(render([holiday()], locale));
    expect(date).toContain(formatDate('2026-01-07', locale));
    expect(date).not.toContain('dir=');
  });

  it('says whether a holiday is in force, and offers the other', () => {
    const on = render([holiday()]);
    expect(on).toContain('>مفعّلة<');
    expect(on).toContain('>تعطيل<');
    const off = render([holiday({ active: false })]);
    expect(off).toContain('>معطّلة<');
    expect(off).toContain('>تفعيل<');
  });

  // «←» for the year before, on the right of an Arabic page, pointed at the year itself.
  it.each(['ar', 'en'] as const)(
    'steps a year with chevrons that turn with the page (%s)',
    (locale) => {
      const html = render([], locale);
      const button = (key: string): string => {
        const from = html.slice(html.indexOf(`aria-label="${translate(locale, key)}"`));
        return from.slice(0, from.indexOf('</button>'));
      };
      // The shared chevrons: each is drawn its own way, and mirrored on an Arabic page.
      expect(button('leave.holidays.previousYear')).toContain(
        renderToStaticMarkup(<ChevronStartIcon />),
      );
      expect(button('leave.holidays.nextYear')).toContain(renderToStaticMarkup(<ChevronEndIcon />));
      expect(html).not.toMatch(/[←→]/);
    },
  );

  it('offers to edit and to delete each row', () => {
    const html = render([holiday()], 'en');
    for (const key of ['common.edit', 'leave.holidays.disable', 'common.delete']) {
      expect(html).toContain(`>${translate('en', key)}<`);
    }
  });
});
