// Where «الإعدادات» sits on the vault board, against gold's own (VaultsView.jsx:151): at the far end
// of the legend/filter row (ms-auto), on the same line as the colour legend, «شركات» and the owner
// filter — not up in the page header beside the title, where the port had moved it.
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { configureStore } from '@reduxjs/toolkit';
import { type MeDto } from '@ecms/contracts';
import { authSlice } from '../../store/authSlice';
import { localeSlice } from '../../store/localeSlice';
import { GoldVaultsBoardPage } from './pages/GoldVaultsBoardPage';

vi.mock('./api/gold-queries', () => {
  const settled = <T,>(data: T) => ({
    data,
    isLoading: false,
    isError: false,
    error: null,
    refetch: () => undefined,
  });
  return {
    useGoldVaults: () => settled({ items: [], total: 0 }),
    useGoldFloors: () => settled([]),
    useGoldKeysOverview: () => settled({ byDrawer: {} }),
    useGoldVaultDrawers: () => settled([]),
    useGoldDrawer: () => settled(undefined),
    useGoldCompanies: () => settled({ items: [] }),
  };
});

const me = (permissions: Record<string, unknown>): MeDto =>
  ({
    id: 'u-1',
    email: null,
    username: null,
    mustChangePassword: false,
    name: { firstName: { ar: 'أ', en: 'A' }, lastName: { ar: 'ب', en: 'B' } },
    locale: 'ar',
    navLayout: 'rail',
    theme: 'system',
    branchId: null,
    branchIds: [],
    employeeId: null,
    permissions,
    isPrivileged: false,
    flags: {},
    totpEnabled: true,
    external: null,
  }) as MeDto;

const render = (permissions: Record<string, unknown>): string => {
  const store = configureStore({
    reducer: { auth: authSlice.reducer, locale: localeSlice.reducer },
    preloadedState: {
      auth: { me: me(permissions), status: 'signedIn' as const },
      locale: { locale: 'ar' as const, dir: 'rtl' as const },
    },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <MemoryRouter>
        <GoldVaultsBoardPage />
      </MemoryRouter>
    </Provider>,
  );
};

describe('vault board «الإعدادات» link', () => {
  it('closes the legend row, after the owner filter, pushed to the far end', () => {
    const html = render({ 'goldVault.edit': ['all'] });
    const link = /<a[^>]*href="\/gold\/vault-settings"[^>]*>/u.exec(html);
    expect(link).not.toBeNull();
    expect(link?.[0]).toContain('ms-auto');
    // After the legend's last control (the owner filter) and inside the same row.
    const filterAt = html.indexOf('فلترة بشركة / صندوق');
    const linkAt = html.indexOf('/gold/vault-settings');
    expect(filterAt).toBeGreaterThan(-1);
    expect(linkAt).toBeGreaterThan(filterAt);
    // Before the board itself (here, its empty state) — so it is not a footer either.
    expect(linkAt).toBeLessThan(html.indexOf('لا توجد خزائن'));
  });

  it('stays hidden from a viewer without goldVault.edit', () => {
    expect(render({})).not.toContain('/gold/vault-settings');
  });
});
