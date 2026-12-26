// A row of the inbox opens what its notification is about, as the bell and the push do.
//
// On a phone the bell goes straight to this list, so before its rows were links a manager told that
// a leave awaited their decision could read the sentence and open nothing. No DOM here
// (`vitest.config.ts`), so what is pinned is the markup: a real link where the notification has a
// page of its own, and none where the text is the whole content.
import { type EntityRef, type NotificationDto } from '@ecms/contracts';
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { localeSlice } from '../../store/localeSlice';
import { translate } from '../localization/i18n';
import { NotificationsInboxPage } from './pages/NotificationsInboxPage';

const notification = (id: string, entityRef: EntityRef | null): NotificationDto =>
  ({
    id,
    title: { ar: `عنوان ${id}`, en: `Title ${id}` },
    body: { ar: 'نص', en: 'Body' },
    entityRef,
    readAt: null,
    createdAt: '2026-12-20T08:00:00.000Z',
  }) as unknown as NotificationDto;

const render = (items: NotificationDto[]): string => {
  const client = new QueryClient();
  client.setQueryData(['notifications', 'inbox', 1, false], {
    items,
    meta: { page: 1, pageSize: 20, totalItems: items.length, totalPages: 1 },
  });
  const store = configureStore({ reducer: { locale: localeSlice.reducer } });
  store.dispatch(localeSlice.actions.setLocale('ar'));
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <NotificationsInboxPage />
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

describe('a row of the inbox', () => {
  it('is a link to the page its notification is about', () => {
    const html = render([
      notification('n1', { moduleId: 'hr', entityType: 'leaveRequest', entityId: 'r1' }),
    ]);
    expect(html).toMatch(/<a [^>]*href="\/leave\/requests\/r1"[^>]*>.*عنوان n1.*<\/a>/s);
    expect(html).toContain(translate('ar', 'notifications.open'));
  });

  it('is text alone where the notification has no page of its own', () => {
    const html = render([
      notification('n2', null),
      notification('n3', { moduleId: 'hr', entityType: 'nothingWithAPage', entityId: 'x' }),
    ]);
    expect(html).toContain('عنوان n2');
    expect(html).toContain('عنوان n3');
    expect(html).not.toContain('<a ');
    expect(html).not.toContain(translate('ar', 'notifications.open'));
  });
});
