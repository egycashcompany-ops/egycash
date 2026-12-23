// The organization home offers a page to everybody the page itself lets in.
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { type MeDto } from '@ecms/contracts';
import { authSlice } from '../../../store/authSlice';
import { localeSlice } from '../../../store/localeSlice';
import { OrganizationOverview } from './OrganizationOverview';

const home = (keys: readonly string[]): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer },
    preloadedState: {
      locale: { locale: 'ar' as const, dir: 'rtl' as const },
      auth: {
        me: {
          id: 'u',
          permissions: Object.fromEntries(keys.map((key) => [key, 'organization'])),
        } as unknown as MeDto,
        status: 'signedIn' as const,
      },
    },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <MemoryRouter>
        <OrganizationOverview />
      </MemoryRouter>
    </Provider>,
  );
};

describe('the organization home', () => {
  it('shows the org chart to its readers, and to whoever only sets the reporting lines on it', () => {
    for (const key of ['department.view', 'jobTitle.manageReporting']) {
      expect(home([key]), key).toContain('href="/organization/chart"');
    }
    expect(home(['branch.view'])).not.toContain('href="/organization/chart"');
  });
});
