// «تقويم الفريق» — the two buttons that step a month, and what a leave on it says. The person here
// is invented.
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { type Locale } from '@ecms/contracts';
import { translate } from '../../../../platform/localization/i18n';
import { ChevronEndIcon, ChevronStartIcon } from '../../../../shared/ui/icons';
import { localeSlice } from '../../../../store/localeSlice';
import { TeamCalendarPage } from './TeamCalendarPage';

vi.mock('../api/leave-queries', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useLeaveCalendar: (from: string) => ({
    data: [
      {
        id: 'l-1',
        employeeName: 'موظف تجربة',
        typeCode: 'REGULAR',
        startDate: from,
        endDate: from,
      },
    ],
    isLoading: false,
  }),
}));

const render = (locale: Locale): string => {
  const store = configureStore({ reducer: { locale: localeSlice.reducer } });
  store.dispatch(localeSlice.actions.setLocale(locale));
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <TeamCalendarPage />
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

describe('«تقويم الفريق»', () => {
  // «←» for the month before, on the right of an Arabic page, pointed at the month itself.
  it.each(['ar', 'en'] as const)(
    'steps a month with chevrons that turn with the page (%s)',
    (locale) => {
      const html = render(locale);
      const button = (key: string): string => {
        const from = html.slice(html.indexOf(`aria-label="${translate(locale, key)}"`));
        return from.slice(0, from.indexOf('</button>'));
      };
      // The shared chevrons: each is drawn its own way, and mirrored on an Arabic page.
      expect(button('leave.calendar.previousMonth')).toContain(
        renderToStaticMarkup(<ChevronStartIcon />),
      );
      expect(button('leave.calendar.nextMonth')).toContain(
        renderToStaticMarkup(<ChevronEndIcon />),
      );
      expect(html).not.toMatch(/[←→]/);
    },
  );

  it('names the type of a leave when it is pointed at, not its code', () => {
    expect(render('ar')).toContain('title="موظف تجربة (اعتيادي)"');
    expect(render('en')).toContain('title="موظف تجربة (Regular)"');
  });
});
