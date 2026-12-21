// «المفروض الداتا فى كل شاشات الحركة تظهر على حسب فرعه اتوماتيك» (the owner, 2026-12-20) — the web
// half of fleet part A (A7). The server confines every row; the screens OFFER only what the reader
// reaches:
//
//   · «الفرع» on each of the twelve boards offers the reader's branches only and is NOT DRAWN when he
//     has one (a one-branch reader, or anyone narrowed by the command bar); a remembered or linked
//     branch outside the reach is dropped, so the board reads the reach instead of an empty page
//     with no control left to clear it;
//   · the driver pickers offer his branches' drivers (A5) — the names stay whole;
//   · the vehicle form offers the branches the create / edit key may file a car in;
//   · the company-wide tools (A2) open to organization-wide holders only.
//
// The suite has no DOM: boards are rendered with `renderToStaticMarkup` from a seeded store, as in
// `fleet-dashboard-target-params.spec.tsx`; a filter's trigger is found by its `aria-label`. A static
// render never opens a list, so `MultiSelect` stands in as its label and the values it was handed
// (`data-offers`): what a board's «الفرع» OFFERS is read off the mounted board itself.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  FLEET_ORG_WIDE_SCREENS,
  type DataScope,
  type FleetPersonDto,
  type Locale,
  type MeDto,
} from '@ecms/contracts';
import { type MultiSelectOption } from '../../shared/ui/MultiSelect';
import { localeSlice } from '../../store/localeSlice';
import { authSlice } from '../../store/authSlice';
import { uiSlice } from '../../store/uiSlice';
import { translate } from '../../platform/localization/i18n';
import { setActiveBranch } from '../../shared/lib/api-client';
import { detailKey, listKey } from '../../shared/lib/query-keys';
import { readList } from '../../shared/lib/list-param';
import { BranchFilterSelect } from '../hr/recruitment/shared/BranchFilterSelect';
import { AccidentsPage } from './pages/AccidentsPage';
import { DealershipPage } from './pages/DealershipPage';
import { DriversListPage } from './pages/DriversListPage';
import { FuelCardsPage } from './pages/FuelCardsPage';
import { FuelChargingPage } from './pages/FuelChargingPage';
import { MaintenanceAlarmsPage } from './pages/MaintenanceAlarmsPage';
import { MaintenancePage } from './pages/MaintenancePage';
import { NoticesPage } from './pages/NoticesPage';
import { OdometerPage } from './pages/OdometerPage';
import { ReceiptsPage } from './pages/ReceiptsPage';
import { VehiclesListPage } from './pages/VehiclesListPage';
import { ViolationsPage } from './pages/ViolationsPage';
import { DriverProfilePage } from './pages/DriverProfilePage';
import { useFleetBranchFilter } from './lib/use-reader-branches';
import { usePickableDrivers } from './components/EmployeeName';
import { VehicleFormDialog } from './components/VehicleFormDialog';
import { RequireOrgWide } from './components/RequireOrgWide';
import { CustodyFundActions } from './components/CustodyFundActions';
import { FLEET_PEOPLE_KEY } from './lib/fleet-people';
import { periodLinks } from './lib/fleet-dashboard-links';
import { ALL_KEYS, renderDashboard } from './fleet-dashboard-fixtures';

// Dialogs portal into `document.body`, which this suite has no DOM for.
(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});
vi.mock('../../shared/ui/MultiSelect', async () => ({
  ...(await vi.importActual<Record<string, unknown>>('../../shared/ui/MultiSelect')),
  MultiSelect: ({ label, options }: { label: string; options: readonly MultiSelectOption[] }) => (
    <div aria-label={label} data-offers={options.map((o) => o.value).join(',')} />
  ),
}));

afterEach(() => {
  setActiveBranch(null);
});

const HERE = dirname(fileURLToPath(import.meta.url));
const source = (file: string): string => readFileSync(join(HERE, file), 'utf8');
const ar = (key: string): string => translate('ar', key);

const B1 = '650000000000000000000101';
const B2 = '650000000000000000000102';
const B3 = '650000000000000000000103';

const ACTIVE_BRANCHES = [
  { id: B1, code: 'B1', name: { ar: 'فرع أ', en: 'Branch A' } },
  { id: B2, code: 'B2', name: { ar: 'فرع ب', en: 'Branch B' } },
  { id: B3, code: 'B3', name: { ar: 'فرع ج', en: 'Branch C' } },
];

/** Who reads: every key given at one scope, placed in `branchId`, reaching `branchIds`. */
const me = (
  keys: readonly string[],
  scope: DataScope,
  branchId: string | null = B1,
  branchIds: string[] = [],
): MeDto =>
  ({
    id: 'u-1',
    branchId,
    branchIds,
    permissions: Object.fromEntries(keys.map((key) => [key, scope])),
  }) as unknown as MeDto;

const client = (): QueryClient => {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnMount: false } },
  });
  qc.setQueryData(['organization', 'branches', 'options'], ACTIVE_BRANCHES);
  return qc;
};

const mount = (
  reader: MeDto,
  route: string,
  pattern: string,
  element: JSX.Element,
  qc: QueryClient = client(),
): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale: 'ar' as Locale, dir: 'rtl' as const },
      auth: { me: reader, status: 'signedIn' as const },
      ui: { theme: 'light' as const, sidebarOpen: false },
    },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[route]}>
          <Routes>
            <Route path={pattern} element={element} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

// ── The twelve boards ───────────────────────────────────────────────────────────────────────────

interface Board {
  file: string;
  /** The key the board's rows are read under — the reach its «الفرع» offers. */
  key: string;
  path: string;
  /**
   * The address the board is opened at. The fuel boards, and the five whose «النوع · التشغيل ·
   * الفرع» row is a dashboard link's narrowing, draw «الفرع» only while one is set.
   */
  route: string;
  page: JSX.Element;
  /** The trigger's label — the drivers' own list, the shared filter's everywhere else. */
  label: string;
}

const SHARED = ar('recruitment.filters.branch');
const board = (
  file: string,
  key: string,
  path: string,
  page: JSX.Element,
  over: Partial<Board> = {},
): Board => ({ file, key, path, route: path, page, label: SHARED, ...over });

const BOARDS: readonly Board[] = [
  board('AccidentsPage.tsx', 'fleetAccident.view', '/fleet/accidents', <AccidentsPage />, {
    route: `/fleet/accidents?branch=${B1}`,
  }),
  board('DealershipPage.tsx', 'fleetDealership.view', '/fleet/dealership', <DealershipPage />, {
    route: `/fleet/dealership?branch=${B1}`,
  }),
  board('FuelCardsPage.tsx', 'fleetFuelCard.view', '/fleet/fuel-cards', <FuelCardsPage />, {
    route: `/fleet/fuel-cards?branch=${B1}`,
  }),
  board(
    'FuelChargingPage.tsx',
    'fleetFuelCard.view',
    '/fleet/fuel-cards/charging',
    <FuelChargingPage />,
    { route: `/fleet/fuel-cards/charging?branch=${B1}` },
  ),
  board(
    'MaintenanceAlarmsPage.tsx',
    'fleetMaintenance.view',
    '/fleet/maintenance-alarms',
    <MaintenanceAlarmsPage />,
  ),
  board('MaintenancePage.tsx', 'fleetMaintenance.view', '/fleet/maintenance', <MaintenancePage />),
  board('NoticesPage.tsx', 'fleetNotice.view', '/fleet/notices', <NoticesPage />, {
    route: `/fleet/notices?branch=${B1}`,
  }),
  board('OdometerPage.tsx', 'fleetOdometer.view', '/fleet/odometer', <OdometerPage />),
  board('ReceiptsPage.tsx', 'fleetReceipt.view', '/fleet/receipts', <ReceiptsPage />, {
    route: `/fleet/receipts?branch=${B1}`,
  }),
  board('VehiclesListPage.tsx', 'fleetVehicle.view', '/fleet/vehicles', <VehiclesListPage />),
  board('ViolationsPage.tsx', 'fleetViolation.view', '/fleet/violations', <ViolationsPage />, {
    route: `/fleet/violations?branch=${B1}`,
  }),
  board('DriversListPage.tsx', 'fleetDriver.view', '/fleet/drivers', <DriversListPage />, {
    label: ar('fleet.drivers.columns.branch'),
  }),
];

/** Is the board's «الفرع» trigger on the page? */
const drawsBranchFilter = (html: string, label: string): boolean =>
  html.includes(`aria-label="${label}"`);

/** The values the control labelled `label` offers — `null` when it is not drawn. */
const offersOf = (html: string, label: string): string[] | null => {
  const head = `aria-label="${label}" data-offers="`;
  const at = html.indexOf(head);
  if (at === -1) return null;
  const raw = html.slice(at + head.length, html.indexOf('"', at + head.length));
  return raw === '' ? [] : raw.split(',');
};

describe('«الفرع» on every Fleet board offers the reader’s branches, and is hidden for one', () => {
  it.each(BOARDS.map((b) => [b.file, b] as const))(
    '%s — drawn for the company and for several branches; not for one',
    (_, b) => {
      const at = (reader: MeDto): boolean =>
        drawsBranchFilter(mount(reader, b.route, b.path, b.page), b.label);
      expect(at(me([b.key], 'organization')), 'an organization-wide reader').toBe(true);
      expect(at(me([b.key], 'branch', B1, [B1, B2])), 'a reader of two branches').toBe(true);
      expect(at(me([b.key], 'branch', B1)), 'a one-branch reader').toBe(false);
      expect(at(me([b.key], 'department', B1, [B2])), 'a department copy in one branch').toBe(
        false,
      );
      // The command bar narrowed the head office to one branch: nothing left to choose.
      setActiveBranch(B2);
      expect(at(me([b.key], 'organization')), 'the head office under «فرع ب»').toBe(false);
    },
  );

  it.each(BOARDS.map((b) => [b.file, b] as const))(
    '%s — offers every active branch to the company, and only his two to a two-branch reader',
    (_, b) => {
      const offers = (reader: MeDto): string[] | null =>
        offersOf(mount(reader, b.route, b.path, b.page), b.label);
      expect(offers(me([b.key], 'organization')), 'an organization-wide reader').toEqual([
        B1,
        B2,
        B3,
      ]);
      expect(offers(me([b.key], 'branch', B1, [B1, B2])), 'a reader of two branches').toEqual([
        B1,
        B2,
      ]);
      expect(offers(me([b.key], 'department', B1, [B1, B3])), 'a department copy in two').toEqual([
        B1,
        B3,
      ]);
    },
  );

  it('«إنذارات الصيانة» offers the union of the two keys the alarms are answered under', () => {
    // The server answers the alarms over every branch either key reaches
    // (`ODOMETER_OR_WORKSHOP_KEYS`), whichever door they are read through.
    const alarms = BOARDS.find((b) => b.file === 'MaintenanceAlarmsPage.tsx');
    if (alarms === undefined) throw new Error('no alarms board');
    const offers = (reader: MeDto): string[] | null =>
      offersOf(mount(reader, alarms.route, alarms.path, alarms.page), alarms.label);
    const mixed = (workshop: DataScope, odometer: DataScope, branchIds: string[] = []): MeDto => ({
      ...me([], 'own', B1, branchIds),
      permissions: { 'fleetMaintenance.view': workshop, 'fleetOdometer.view': odometer },
    });
    // The workshop at one branch, the odometer company-wide: every branch's alarms come back.
    expect(offers(mixed('branch', 'organization'))).toEqual([B1, B2, B3]);
    expect(offers(mixed('organization', 'branch'))).toEqual([B1, B2, B3]);
    // The workshop at section level (no branch), the odometer over «فرع أ» and «فرع ج»: the
    // odometer's two — the workshop's key alone would hide the filter.
    expect(offers(mixed('section', 'branch', [B3]))).toEqual([B1, B3]);
    // Either key alone at one branch: nothing to choose.
    expect(offers(mixed('branch', 'branch'))).toBeNull();
  });

  it.each(BOARDS.map((b) => [b.file, b] as const))(
    '%s — reads its reach through `useFleetBranchFilter`, never the raw address',
    (_, b) => {
      const src = source(`pages/${b.file}`);
      const raw = src.includes("csv(sp.get('branch'))")
        ? "csv(sp.get('branch'))"
        : "readList(sp, 'branch')";
      if (b.file === 'MaintenanceAlarmsPage.tsx') {
        // The alarms are answered over both keys' reach, whichever door they are read through.
        expect(src).toContain(`useFleetBranchFilter(${raw}, ALARM_KEYS)`);
        expect(src).toContain(
          "const ALARM_KEYS = ['fleetMaintenance.view', 'fleetOdometer.view'] as const;",
        );
      } else {
        expect(src).toContain(`useFleetBranchFilter(${raw}, '${b.key}')`);
      }
      // The address's «الفرع» is read once — straight into the hook, never sent past it.
      expect(src.split(raw)).toHaveLength(2);
      expect(src).not.toMatch(/sp\.get\('branch'\) \?\?/);
      expect(src).toContain('branchFilter.visible');
      if (b.file !== 'DriversListPage.tsx') {
        expect(src).toContain('offered={branchFilter.offered}');
        const control = src.indexOf('<BranchFilterSelect');
        expect(
          src.lastIndexOf('branchFilter.visible', control),
          'drawn under `visible`',
        ).toBeGreaterThan(-1);
      }
    },
  );
});

describe('the board’s «الفرع» state (`useFleetBranchFilter`)', () => {
  const Probe = ({ k }: { k: string }): JSX.Element => {
    const sp = new URLSearchParams(window.location.search);
    const state = useFleetBranchFilter(readList(sp, 'branch'), k);
    return <pre data-state={JSON.stringify(state)} />;
  };
  const state = (reader: MeDto, search: string): unknown => {
    (globalThis as Record<string, unknown>).window = { location: { search } };
    const html = mount(reader, '/x', '/x', <Probe k="fleetViolation.view" />);
    const json = /data-state="([^"]*)"/.exec(html)?.[1] ?? 'null';
    return JSON.parse(json.replaceAll('&quot;', '"')) as unknown;
  };

  it('a one-branch reader: hidden, and a remembered branch outside his reach is dropped', () => {
    expect(state(me(['fleetViolation.view'], 'branch', B1), `?branch=${B2}`)).toEqual({
      offered: [B1],
      visible: false,
      branchIds: [],
    });
    expect(state(me(['fleetViolation.view'], 'branch', B1), `?branch=${B1}`)).toEqual({
      offered: [B1],
      visible: false,
      branchIds: [B1],
    });
  });

  it('a two-branch reader: his two branches, a third dropped', () => {
    expect(
      state(me(['fleetViolation.view'], 'branch', B1, [B1, B2]), `?branch=${B2},${B3}`),
    ).toEqual({ offered: [B1, B2], visible: true, branchIds: [B2] });
  });

  it('the company: every branch, the pick as asked', () => {
    expect(state(me(['fleetViolation.view'], 'organization'), `?branch=${B3}`)).toEqual({
      offered: null,
      visible: true,
      branchIds: [B3],
    });
  });

  it('the command bar narrows the company to its branch', () => {
    setActiveBranch(B2);
    expect(state(me(['fleetViolation.view'], 'organization'), `?branch=${B1}`)).toEqual({
      offered: [B2],
      visible: false,
      branchIds: [],
    });
  });

  it('own / section / not held: nothing to offer', () => {
    expect(state(me(['fleetViolation.view'], 'own'), '')).toEqual({
      offered: [],
      visible: false,
      branchIds: [],
    });
  });
});

describe('the shared filter offers only the branches it is given (`offered`)', () => {
  const CLOSED = '650000000000000000000199';
  const offers = (offered: readonly string[] | null, value: string[] = []): string[] | null => {
    const qc = client();
    qc.setQueryData(
      ['organization', 'branches', 'options', 'withInactive'],
      [...ACTIVE_BRANCHES, { id: CLOSED, code: 'BX', name: { ar: 'فرع مغلق', en: 'Closed' } }],
    );
    const html = mount(
      me([], 'own'),
      '/x',
      '/x',
      <BranchFilterSelect value={value} onChange={() => undefined} offered={offered} />,
      qc,
    );
    return offersOf(html, SHARED);
  };

  it('drops the active branches outside the reach; every one when none is given', () => {
    expect(offers([B1, B2])).toEqual([B1, B2]);
    expect(offers([B3])).toEqual([B3]);
    expect(offers(null)).toEqual([B1, B2, B3]);
    expect(offers([])).toEqual([]);
  });

  it('a picked closed branch is still offered, after the reach', () => {
    expect(offers([B1, CLOSED], [CLOSED])).toEqual([B1, CLOSED]);
  });
});

// ── The driver pickers (A5) ─────────────────────────────────────────────────────────────────────

const person = (employeeId: string, branchId: string | null): FleetPersonDto => ({
  employeeId,
  code: employeeId.toUpperCase(),
  fullNameAr: `سائق ${employeeId}`,
  status: 'active',
  branchId,
  address: null,
  governorate: null,
  phone: null,
  hiredAt: null,
});

const ROSTER = [person('e1', B1), person('e2', B2), person('e3', null)];

describe('the driver pickers offer his branches’ drivers only', () => {
  const Probe = (): JSX.Element => (
    <pre
      data-people={usePickableDrivers()
        .map((p) => p.employeeId)
        .join(',')}
    />
  );
  const pickable = (reader: MeDto): string => {
    const qc = client();
    qc.setQueryData([...FLEET_PEOPLE_KEY], ROSTER);
    const html = mount(reader, '/x', '/x', <Probe />, qc);
    return /data-people="([^"]*)"/.exec(html)?.[1] ?? '';
  };

  it('the company: every driver; one branch: his; the command bar: its branch', () => {
    expect(pickable(me(['fleetDriver.view'], 'organization'))).toBe('e1,e2,e3');
    expect(pickable(me(['fleetDriver.view'], 'branch', B1))).toBe('e1');
    expect(pickable(me(['fleetDriver.view'], 'branch', B1, [B1, B2]))).toBe('e1,e2');
    setActiveBranch(B2);
    expect(pickable(me(['fleetDriver.view'], 'organization'))).toBe('e2');
  });

  it('every picker reads it; the names stay whole', () => {
    expect(source('components/DriverPickerFilter.tsx')).toContain('usePickableDrivers()');
    expect(source('components/DriverPerson.tsx')).toContain('const roster = usePickableDrivers();');
    expect(source('components/EmployeeSearchPicker.tsx')).toContain('usePickableDrivers()');
    // The chips and the cells name whoever is picked, from the whole roster.
    expect(source('components/DriverPickerFilter.tsx')).toContain('useEmployeeRecords(value)');
    expect(source('components/EmployeeName.tsx')).toContain(
      'export const useFleetPeopleMap = (): Map<string, FleetPersonDto>',
    );
  });
});

// ── The vehicle form's branches ─────────────────────────────────────────────────────────────────

describe('the vehicle form offers the branches the reader may file a car in', () => {
  const options = (reader: MeDto): string[] => {
    const qc = client();
    qc.setQueryData(listKey('fleet', 'vehicles', { defaultBranch: true }), {
      branchId: null,
      configuredName: '',
    });
    const html = mount(
      reader,
      '/x',
      '/x',
      <VehicleFormDialog open vehicle={null} onClose={() => undefined} />,
      qc,
    );
    return [...html.matchAll(/<option value="(650[0-9]+)"/g)].map((m) => m[1] ?? '');
  };

  it('the company every branch; a branch creator his own', () => {
    expect(options(me(['fleetVehicle.create'], 'organization'))).toEqual([B1, B2, B3]);
    expect(options(me(['fleetVehicle.create'], 'branch', B1))).toEqual([B1]);
    expect(options(me(['fleetVehicle.create'], 'branch', B1, [B1, B3]))).toEqual([B1, B3]);
    setActiveBranch(B3);
    expect(options(me(['fleetVehicle.create'], 'organization'))).toEqual([B3]);
  });

  it('asks the create key on a new car and the edit key on a saved one', () => {
    expect(source('components/VehicleFormDialog.tsx')).toContain(
      "useReaderBranches(vehicle === null ? 'fleetVehicle.create' : 'fleetVehicle.edit')",
    );
  });
});

// ── The company-wide tools (A2) ─────────────────────────────────────────────────────────────────

describe('the company-wide tools open to organization-wide holders only', () => {
  const guarded = (reader: MeDto): boolean =>
    mount(
      reader,
      '/x',
      '/x',
      <RequireOrgWide permission={['fleetCustody.view', 'fleetReceipt.create']}>
        <p data-tool="open" />
      </RequireOrgWide>,
    ).includes('data-tool="open"');

  it('a branch holder meets the 403 page; the command bar changes nothing', () => {
    const keys = ['fleetCustody.view', 'fleetReceipt.create'];
    expect(guarded(me(keys, 'organization'))).toBe(true);
    expect(guarded(me(keys, 'branch'))).toBe(false);
    expect(guarded(me(keys, 'department', B1, [B2]))).toBe(false);
    expect(guarded(me(['fleetCustody.view'], 'organization'))).toBe(false);
    setActiveBranch(B2);
    expect(guarded(me(keys, 'organization'))).toBe(true);
  });

  it('every custody, licence-expense and reconcile screen is behind it', () => {
    const routes = source('routes.tsx');
    for (const path of [
      'license-expenses',
      'license-expenses/new',
      'license-expenses/:id',
      'fuel-cards/reconcile',
      'fuel-cards/reconcile/numbers',
      'custody',
      'custody/memos',
      'custody/memos/new',
      'custody/memos/new/:kind',
      'custody/memos/setup/:paper?',
      'custody/memos/:id',
      'custody/log',
      'custody/log/deleted',
      'custody/dashboard',
      'custody-expenses',
    ]) {
      const at = routes.indexOf(`path="${path}"`);
      const block = routes.slice(at, routes.indexOf('/>\n', routes.indexOf('</', at)));
      expect(block, path).toContain('<RequireOrgWide permission=');
      expect(block, path).not.toContain('<RequirePermission');
    }
  });

  it('the menu hides exactly these screens from a holder below organization scope', () => {
    // The server lists a `FLEET_ORG_WIDE_SCREENS` row only to an organization-wide holder of its
    // key. Every one of them is behind `RequireOrgWide` here, and every `RequireOrgWide` screen
    // lies under one of them — a new company-wide screen with its own menu row fails here until
    // the list names it.
    const routes = source('routes.tsx');
    const guardedPaths = [
      ...routes.matchAll(/path="([^"]+)"\s+element=\{\s+<RequireOrgWide /g),
    ].map(([, path]) => `/fleet/${path ?? ''}`);
    expect(guardedPaths).toHaveLength(15);
    for (const screen of FLEET_ORG_WIDE_SCREENS) expect(guardedPaths, screen).toContain(screen);
    for (const path of guardedPaths) {
      expect(
        FLEET_ORG_WIDE_SCREENS.some((screen) => path === screen || path.startsWith(`${screen}/`)),
        path,
      ).toBe(true);
    }
  });

  it('the links into them, and the go-live log, ask for the organization-wide grant', () => {
    expect(source('components/ReceiptMemoChip.tsx')).toContain(
      "orgWide('fleetCustody.view') && orgWide('fleetReceipt.edit')",
    );
    expect(source('components/GoLiveNotice.tsx')).not.toContain("can('fleetVehicle.create')");
    expect(source('components/GoLiveNotice.tsx')).toContain("orgWide('fleetVehicle.create')");
    expect(source('pages/LicenseExpensesPage.tsx')).toContain(
      "const mayOpenLog = orgWide('fleetCustody.view');",
    );
    expect(source('pages/FleetDashboardPage.tsx')).not.toContain('useCan()');
  });

  it('the dashboard links «مطابقة أرصدة الكروت» for an organization-wide holder of its key only', () => {
    const metrics = (tab: string, scopes: Record<string, DataScope> = {}): string[] =>
      [
        ...renderDashboard({ url: `/fleet?tab=${tab}`, permissions: ALL_KEYS, scopes }).matchAll(
          /data-metric="([^"]+)"/g,
        ),
      ].map((m) => m[1] ?? '');
    // «روابط سريعة» and the fuel sheet card's foot.
    expect(metrics('summaries')).toContain('fuelCharging.reconcile');
    expect(metrics('fuel')).toContain('fuelSheets.reconcile');
    for (const scope of ['branch', 'department'] as const) {
      const below = { 'fleetFuelCharge.view': scope };
      const quick = metrics('summaries', below);
      expect(quick, scope).not.toContain('fuelCharging.reconcile');
      // The card keeps its other links; the sheet card keeps its figures.
      expect(quick, scope).toContain('violationsYear.unknown');
      const fuel = renderDashboard({
        url: '/fleet?tab=fuel',
        permissions: ALL_KEYS,
        scopes: below,
      });
      expect(fuel, scope).toContain('data-fuel-block="sheets"');
      expect(fuel, scope).not.toContain('data-metric="fuelSheets.reconcile"');
    }
  });

  it('the period’s custody spend opens «مصروفات العهدة» for an organization-wide custody holder only', () => {
    const echo = {
      range: { from: '2026-11-01', to: '2026-11-30' },
      vehicleScope: {
        count: null,
        typeIds: [],
        operationIds: [],
        branchId: null,
        scopeBranches: null,
        vehicleCodes: [],
      },
    };
    expect(periodLinks(echo).custodySpend('opex.custody')?.to).toMatch(
      /^\/fleet\/custody-expenses\?/,
    );
    expect(periodLinks(echo, { custodyScreen: false }).custodySpend('opex.custody')?.to).toMatch(
      /^\/fleet\/receipts\?.*source=custody/,
    );
    expect(source('components/fleet-dashboard/tab-custody-period.tsx')).toContain(
      "periodLinks(data, { custodyScreen: useCanOrgWide()('fleetCustody.view') })",
    );
  });

  it('inside them, a write asks its own key organization-wide, as its route does', () => {
    const actions = (scope: DataScope): boolean =>
      mount(
        {
          ...me(['fleetCustody.view'], 'organization'),
          permissions: { 'fleetCustody.view': 'organization', 'fleetReceipt.create': scope },
        },
        '/fleet/custody/log',
        '/fleet/custody/log',
        <CustodyFundActions />,
      ).includes('data-custody-fund-actions');
    expect(actions('organization')).toBe(true);
    expect(actions('branch')).toBe(false);
    expect(actions('department')).toBe(false);
    // Every other write and link into a company-wide route asks `useCanOrgWide`, never `useCan`.
    for (const [file, checks] of [
      [
        'components/CustodyFundDialogs.tsx',
        ["orgWide('fleetReceipt.delete')", "orgWide('fleetReceipt.create')"],
      ],
      [
        'pages/CustodyLedgerPage.tsx',
        ["orgWide('fleetReceipt.create')", "orgWide('fleetReceipt.delete')"],
      ],
      ['components/CustodyDashboardFund.tsx', ["orgWide('fleetReceipt.create')"]],
      [
        'pages/CustodyMemosPage.tsx',
        [
          "orgWide('fleetReceipt.edit')",
          "orgWide('fleetReceipt.delete')",
          "orgWide('fleetReceipt.create')",
        ],
      ],
      [
        'pages/FuelReconcilePage.tsx',
        [
          "orgWide('fleetFuelCharge.approve')",
          "orgWide('fleetFuelCard.edit')",
          "orgWide('fleetFuelCard.create') && orgWide('fleetFuelCharge.approve')",
        ],
      ],
      [
        'pages/LicenseExpensesPage.tsx',
        [
          "orgWide('fleetLicenseExpense.edit') &&",
          "orgWide('fleetLicenseExpense.delete')",
          "orgWide('fleetLicenseExpense.create')",
        ],
      ],
    ] as const) {
      const src = source(file);
      for (const check of checks) expect(src, `${file}: ${check}`).toContain(check);
      expect(src, file).not.toMatch(
        /\bcan\('fleet(?:Receipt\.(?:create|delete)|FuelCharge\.approve)'\)/,
      );
    }
    for (const file of ['pages/CustodyMemosPage.tsx', 'components/CustodyDashboardFund.tsx']) {
      expect(source(file), file).not.toContain('useCan()');
    }
    // «إعداد النماذج» saves settings no branch holds (NO_BRANCH): the key at any scope still opens it.
    expect(source('pages/LicenseExpensesPage.tsx')).toContain(
      "{can('fleetLicenseExpense.edit') && (",
    );
  });
});

describe('«المخالفات»: the drivers’ Excel and print (1.35) read the board’s own reach', () => {
  // The press pages `GET /fleet/violations`, which the server confines, with the board's own
  // params — the «الفرع» among them is `useFleetBranchFilter`'s, so a branch holder's report holds
  // his branch's fines and no remembered pick outside it. Nothing about it is company-wide.
  it('pages the list with the board’s params, never a wider question, for any reader', () => {
    const page = source('pages/ViolationsPage.tsx');
    expect(page).toContain('branchIds: branchFilter.branchIds,');
    const at = page.indexOf('<DriverViolationsPanel');
    expect(page.slice(at, page.indexOf('\n          />', at))).toContain('vehicleSet={setQuery}');
    const panel = source('components/DriverViolationsPanel.tsx');
    expect(panel).toContain('fetchPage: (page: number) => listViolations({ ...params, page }),');
    expect(panel).toMatch(
      /const params = useMemo\([\s\S]*?\.\.\.vehicleSet,[\s\S]*?const list = useViolationsPages\(params\);/,
    );
    expect(panel).not.toMatch(/useCanOrgWide|holdsOrgWide/);
  });
});

describe('«المخالفات»: a branch reader meets no company-wide ledger, and no 403 (R2, R5)', () => {
  it('the page hands the drivers’ half its mode and its grants', () => {
    const page = source('pages/ViolationsPage.tsx');
    expect(page).toContain("const narrow = !orgWide('fleetViolation.view');");
    const at = page.indexOf('<DriverViolationsPanel');
    const props = page.slice(at, page.indexOf('\n          />', at));
    expect(props).toContain('narrow={narrow}');
    expect(props).toContain('may={may}');
  });

  it('the driver file asks his fines of an organization-wide reader only', () => {
    // A narrow reader's list is the «مجهول» fines and the ones he named: a misleading part of this
    // driver's record, so the notes leave the fines out rather than show it.
    const asks = (scope: DataScope): unknown => {
      const qc = client();
      qc.setQueryData(detailKey('fleet', 'drivers', 'd-1'), {
        id: 'd-1',
        employeeId: 'e-1',
        licenseNumber: 'DL-1',
        licenseExpiresAt: '2027-05-01T00:00:00.000Z',
        jobId: null,
        specializationId: null,
        licenseTypeId: null,
        specialization: null,
        area: null,
        isActive: true,
        licenseImage: null,
        version: 0,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      });
      mount(
        me(['fleetDriver.view', 'fleetViolation.view'], scope),
        '/fleet/drivers/d-1',
        '/fleet/drivers/:id',
        <DriverProfilePage />,
        qc,
      );
      const fines = qc
        .getQueryCache()
        .getAll()
        .find((query) => query.queryKey[1] === 'violations' && query.queryKey[2] === 'list');
      // `enabled` is an observer option, which `QueryOptions` does not type.
      return (fines?.options as { enabled?: unknown } | undefined)?.enabled;
    };
    expect(asks('branch')).toBe(false);
    expect(asks('organization')).toBe(true);
  });
});
