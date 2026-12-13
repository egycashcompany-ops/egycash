// «الرئيسية» in the roles editor — where an administrator grants the key that opens /fleet.
//
// The owner, 2026-12-13: «انا عاوز كلمة الشاشة الرئيسيه دى اللى هى فى الحركة اللى هى الداش بورد اقدر
// افتحها لناس معينه وناس لا زى اى شاشة», and «محدش لحد ما أديها» — so the key is useless unless the
// roles screen offers it where he looks: under «الحركة», on its own page «الرئيسية», first.
//
// The declaration is the API manifest's, read as TEXT (another package; importing it boots the
// module registry) and run through the contracts' own `declarePermissions`, so the names drawn here
// are the names the registry syncs — not a copy of them. The editor is then rendered for real, in
// both languages, as the matrix spec renders it.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import {
  FLEET_DASHBOARD_KEY,
  declarePermissions,
  type Locale,
  type MeDto,
  type PageDto,
  type PermissionDto,
} from '@ecms/contracts';
import { localeSlice } from '../../store/localeSlice';
import { authSlice } from '../../store/authSlice';
import { RolePermissionMatrix } from '../system-admin/roles/components/RolePermissionMatrix';

const HERE = dirname(fileURLToPath(import.meta.url));
const MANIFEST = readFileSync(
  join(HERE, '../../../../api/src/modules/fleet/fleet.module.ts'),
  'utf8',
);

/** The manifest's `declarePermissions('fleet', 'fleetDashboard', …)` call, run as the API runs it. */
const declared = (): PermissionDto[] => {
  const call =
    /declarePermissions\(\s*'fleet',\s*'fleetDashboard',\s*\{\s*en: '([^']+)',\s*ar: '([^']+)'\s*\},\s*\[([^\]]*)\],\s*\[\],\s*'([^']+)',?\s*\)/u.exec(
      MANIFEST,
    );
  expect(call, 'the manifest declares fleetDashboard').not.toBeNull();
  const [, en = '', ar = '', actions = '', pageId = ''] = call ?? [];
  const verbs = [...actions.matchAll(/'([a-zA-Z]+)'/gu)].map((m) => m[1] as string);
  return declarePermissions('fleet', 'fleetDashboard', { en, ar }, verbs, [], pageId).map(
    (def) => ({ ...def, breakGlass: false }),
  );
};

/** The manifest's `fleet.dashboard` page. */
const page = (): PageDto => {
  const block =
    /\{\s*id: 'fleet\.dashboard',\s*moduleId: 'fleet',\s*name: \{ en: '([^']+)', ar: '([^']+)' \},\s*route: '([^']+)',\s*sortOrder: ([0-9.]+),\s*\}/u.exec(
      MANIFEST,
    );
  expect(block, 'the manifest declares the fleet.dashboard page').not.toBeNull();
  const [, en = '', ar = '', route = '', sortOrder = '0'] = block ?? [];
  return {
    id: 'fleet.dashboard',
    moduleId: 'fleet',
    name: { en, ar },
    route,
    sortOrder: Number(sortOrder),
  };
};

/** A neighbour page, as the manifest declares it, so the order on the screen is a real one. */
const VEHICLES_PAGE: PageDto = {
  id: 'fleet.vehicles',
  moduleId: 'fleet',
  name: { en: 'Vehicles', ar: 'المركبات' },
  route: '/fleet/vehicles',
  sortOrder: 10,
};
const VEHICLES_VIEW: PermissionDto = {
  key: 'fleetVehicle.view',
  resource: 'fleetVehicle',
  action: 'view',
  moduleId: 'fleet',
  name: { en: 'View vehicles', ar: 'عرض السيارات' },
  breakGlass: false,
  pageId: 'fleet.vehicles',
};

const me = (permissions: string[]): MeDto => ({
  id: 'u1',
  email: 'a@ecms.local',
  username: null,
  mustChangePassword: false,
  name: { firstName: { ar: 'أ', en: 'A' }, lastName: { ar: 'ب', en: 'B' } },
  locale: 'en',
  navLayout: 'rail',
  theme: 'system',
  branchId: null,
  branchIds: [],
  employeeId: null,
  permissions: Object.fromEntries(permissions.map((key) => [key, 'organization' as const])),
  isPrivileged: false,
  flags: {},
  totpEnabled: false,
  external: null,
});

/** The editor, opened by an administrator who holds the whole catalog (nothing filtered away). */
const editor = (locale: Locale): string => {
  const catalog = [VEHICLES_VIEW, ...declared()];
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
      auth: { me: me(catalog.map((p) => p.key)), status: 'signedIn' as const },
    },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <RolePermissionMatrix
        catalog={catalog}
        // In the order the server sends them: `listPermissionCatalog` sorts a module's pages by
        // `sortOrder` (the integration spec pins «الرئيسية» first), and the editor keeps that order.
        pages={[VEHICLES_PAGE, page()].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))}
        selected={[]}
        managed="none"
        onToggle={() => undefined}
        onBulkChange={() => undefined}
      />
    </Provider>,
  );
};

describe('«الرئيسية» in the roles editor', () => {
  it('is declared as one key, `fleetDashboard.view`, on the page `fleet.dashboard` at /fleet', () => {
    expect(declared().map((p) => [p.key, p.pageId])).toEqual([
      [FLEET_DASHBOARD_KEY, 'fleet.dashboard'],
    ]);
    expect(page()).toMatchObject({ name: { en: 'Home', ar: 'الرئيسية' }, route: '/fleet' });
  });

  it('is listed under «الحركة», on its page «الرئيسية», before the vehicles — in Arabic', () => {
    const html = editor('ar');
    const module = html.indexOf('الحركة');
    const home = html.indexOf('>الرئيسية<');
    const key = html.indexOf('عرض الرئيسية');
    const vehicles = html.indexOf('>المركبات<');
    expect(module, 'the module «الحركة»').toBeGreaterThan(-1);
    expect(home, 'the page «الرئيسية»').toBeGreaterThan(module);
    expect(key, 'the key «عرض الرئيسية»').toBeGreaterThan(home);
    expect(vehicles, 'the vehicles page comes after').toBeGreaterThan(key);
    expect(html).toContain('href="/fleet"');
  });

  it('is named in English too', () => {
    const html = editor('en');
    expect(html).toContain('Fleet');
    expect(html).toContain('>Home<');
    expect(html).toContain('View fleet home');
  });
});
