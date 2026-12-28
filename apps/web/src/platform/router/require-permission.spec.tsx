// The page guard, and the one look it takes at the session's keys before it says «no permission».
//
// The keys are read as the page opens and the sidebar is asked again every few minutes, so a page given
// to somebody at work stood in their sidebar and refused them until they signed in again. No DOM here
// (`vitest.config.ts`): the first render is read as markup, and what is read again is called itself.
import { configureStore } from '@reduxjs/toolkit';
import { type MeDto } from '@ecms/contracts';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { authSlice, type AuthStatus } from '../../store/authSlice';
import { localeSlice } from '../../store/localeSlice';
import * as authApi from '../auth/api';
import { translate } from '../localization/i18n';
import { readKeysAgain, RequirePermission } from './RequirePermission';

const KEY = 'attendance.decideAsStatusOfficer';

const me = (id: string, keys: readonly string[]): MeDto =>
  ({ id, permissions: Object.fromEntries(keys.map((k) => [k, 'own'])) }) as unknown as MeDto;

const storeOf = (status: AuthStatus, keys: readonly string[]) =>
  configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer },
    preloadedState: {
      locale: { locale: 'ar' as const, dir: 'rtl' as const },
      auth: { me: me('u1', keys), status },
    },
  });

const page = (status: AuthStatus, keys: readonly string[]): string =>
  renderToStaticMarkup(
    <Provider store={storeOf(status, keys)}>
      <MemoryRouter>
        <RequirePermission permission={KEY}>الصفحة</RequirePermission>
      </MemoryRouter>
    </Provider>,
  );

const FORBIDDEN = translate('ar', 'common.forbidden.title');

afterEach(() => vi.restoreAllMocks());

describe('RequirePermission', () => {
  it('opens the page to a holder', () => {
    expect(page('signedIn', [KEY])).toContain('الصفحة');
  });

  it('reads the keys again before it refuses somebody signed in', () => {
    const html = page('signedIn', []);
    expect(html).toContain(translate('ar', 'common.loading'));
    expect(html).not.toContain(FORBIDDEN);
    expect(html).not.toContain('الصفحة');
  });

  it('refuses at once where there is no session to read them from', () => {
    expect(page('offline', [])).toContain(FORBIDDEN);
  });
});

describe('the keys read again', () => {
  it('open the page once the server gives the key', async () => {
    const store = storeOf('signedIn', []);
    vi.spyOn(authApi, 'fetchMe').mockResolvedValue(me('u1', [KEY]));
    await readKeysAgain(store);
    expect(store.getState().auth.me?.permissions).toHaveProperty([KEY]);
  });

  it('are dropped when the session ended, or became another account’s, meanwhile', async () => {
    vi.spyOn(authApi, 'fetchMe').mockResolvedValue(me('u1', [KEY]));
    const ended = storeOf('signedIn', []);
    ended.dispatch(authSlice.actions.signedOut());
    await readKeysAgain(ended);
    expect(ended.getState().auth).toEqual({ me: null, status: 'signedOut' });

    const other = storeOf('signedIn', []);
    other.dispatch(authSlice.actions.signedIn(me('u2', [])));
    await readKeysAgain(other);
    expect(other.getState().auth.me?.id).toBe('u2');
  });
});
