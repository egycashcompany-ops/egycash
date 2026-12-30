// «تقويم الفريق» — the two buttons that step a month.
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { type Locale } from '@ecms/contracts';
import { translate } from '../../../../platform/localization/i18n';
import { localeSlice } from '../../../../store/localeSlice';
import { TeamCalendarPage } from './TeamCalendarPage';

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
      for (const key of ['leave.calendar.previousMonth', 'leave.calendar.nextMonth']) {
        const button = html.slice(html.indexOf(`aria-label="${translate(locale, key)}"`));
        expect(button.slice(0, button.indexOf('</button>'))).toContain('rtl:-scale-x-100');
      }
      expect(html).not.toMatch(/[←→]/);
    },
  );
});
