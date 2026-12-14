// ONE alarm, three screens.
//
// `/fleet/maintenance`, `/fleet/maintenance-alarms` and `/fleet/odometer` each show the state of a
// vehicle's maintenance cycle. The rule behind it lives in exactly one place — `computeAlarm`, in
// the API — and these screens are readers of its projection, never second implementations of it.
//
// What this file guards is precisely that: the three read the SAME endpoint through the SAME hook
// and the SAME query key, and print the SAME numbers for the same car. A future change to the
// rule then moves all three at once, because there is only one thing to change. The rule's own
// arithmetic is proven in `apps/api/.../maintenance-alarm.spec.ts` and in the integration suite;
// nothing here re-states it.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  type FleetMaintenanceAlarmDto,
  type FleetMaintenanceVisitDto,
  type FleetOdometerLogDto,
  type Locale,
  type MeDto,
} from '@ecms/contracts';
import { localeSlice } from '../../store/localeSlice';
import { authSlice } from '../../store/authSlice';
import { uiSlice } from '../../store/uiSlice';
import { listKey } from '../../shared/lib/query-keys';
import { translate } from '../../platform/localization/i18n';
import { MaintenancePage } from './pages/MaintenancePage';
import { MaintenanceAlarmsPage } from './pages/MaintenanceAlarmsPage';
import { OdometerPage } from './pages/OdometerPage';
import { HowComputedCard } from './components/alarm-figure-card';
import { currentMonthRange } from './lib/odometer-range';

const HERE = dirname(fileURLToPath(import.meta.url));
const read = (rel: string): string => readFileSync(join(HERE, rel), 'utf8');
const MAINTENANCE = read('pages/MaintenancePage.tsx');
const ALARMS = read('pages/MaintenanceAlarmsPage.tsx');
const ODOMETER = read('pages/OdometerPage.tsx');
const API = read('api/fleet-api.ts');
const QUERIES = read('api/fleet-queries.ts');

// The odometer screen opens on the current month; its query key carries that range.
const MONTH = currentMonthRange(new Date());

const VEHICLE = '650000000000000000000001';
const VISIT = '650000000000000000000091';

/** One car, mid-cycle and overdue — the figures every screen must agree on. */
const ALARM: FleetMaintenanceAlarmDto = {
  vehicleId: VEHICLE,
  code: '150',
  branchId: null,
  level: 'red',
  remainingKm: -250,
  sinceServiceKm: 5250,
  lastServiceAt: '2026-06-01T00:00:00.000Z',
  lastServiceVisitId: VISIT,
  noAlarmReason: null,
  daysWithoutReading: 0,
  latestReading: 12000,
  // The projection's facts behind its figure — neutral: no assertion here reads them.
  latestReadingAt: null,
  latestReadingLogId: null,
  baseline: null,
  newerUncountedVisit: null,
  rule: { vehicleType: null, intervalKm: 0, yellowKm: 1000, redKm: 300 },
  newestReading: null,
};

const visit = (over: Partial<FleetMaintenanceVisitDto> = {}): FleetMaintenanceVisitDto =>
  ({
    id: VISIT,
    vehicleId: VEHICLE,
    vehicleCode: '150',
    driverInEmployeeId: null,
    driverOutEmployeeId: null,
    inDate: '2026-06-01T00:00:00.000Z',
    outDate: '2026-06-01T00:00:00.000Z',
    workshopId: 'w1',
    workTypeId: 'wt1',
    spareParts: [],
    sparePartIds: [],
    odometerAtService: 275_000,
    exitOdometer: 275_050,
    takenInByEmployeeId: null,
    takenOutByEmployeeId: null,
    notes: null,
    version: 0,
    createdAt: '2026-06-01T00:00:00.000Z',
    updatedAt: '2026-06-01T00:00:00.000Z',
    ...over,
  }) as FleetMaintenanceVisitDto;

const log = (): FleetOdometerLogDto =>
  ({
    id: 'log-1',
    vehicleId: VEHICLE,
    vehicleCode: '150',
    date: '2026-08-20T00:00:00.000Z',
    outReading: 280_300,
    inReading: null,
    km: null,
    serviceGapKm: null,
    driver1EmployeeId: null,
    driver2EmployeeId: null,
    notes: null,
    version: 0,
    createdAt: '2026-08-20T00:00:00.000Z',
    updatedAt: '2026-08-20T00:00:00.000Z',
  }) as FleetOdometerLogDto;

const ALL = ['fleetMaintenance.view', 'fleetOdometer.view', 'fleetVehicle.view', 'hrEmployee.view'];

const me = (permissions: string[]): MeDto =>
  ({
    id: 'u1',
    permissions: Object.fromEntries(permissions.map((k) => [k, 'organization'])),
  }) as unknown as MeDto;

const store = (permissions: string[]) =>
  configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale: 'ar' as Locale, dir: 'rtl' as const },
      auth: { me: me(permissions), status: 'signedIn' as const },
      ui: { theme: 'light' as const, sidebarOpen: false },
    },
  });

/**
 * A client seeded with the alarm under the key the SHARED hook reads.
 *
 * Deliberately seeded once, under one key, for all three screens: if any of them asked for the
 * projection differently it would find nothing here and print dashes, and the tests below would
 * fail. That is the coupling being tested.
 */
const client = (alarms: FleetMaintenanceAlarmDto[] = [ALARM]): QueryClient => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(['fleet', 'alarms'], alarms);
  return qc;
};

const render = (node: JSX.Element, path: string, qc: QueryClient, permissions = ALL): string =>
  renderToStaticMarkup(
    <Provider store={store(permissions)}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path={path.split('?')[0] as string} element={node} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );

/** Seed a maintenance page that has both its visits and the shared alarm. */
const maintenance = (alarms: FleetMaintenanceAlarmDto[] = [ALARM], visits = [visit()]): string => {
  const qc = client(alarms);
  qc.setQueryData(
    listKey('fleet', 'maintenance', {
      page: 1,
      pageSize: 25,
      sortBy: 'inDate',
      sortDir: 'desc',
      sort: 'inDate:desc',
    }),
    { items: visits, meta: { page: 1, pageSize: 25, totalItems: visits.length, totalPages: 1 } },
  );
  return render(<MaintenancePage />, '/fleet/maintenance', qc);
};

describe('there is exactly ONE alarm implementation', () => {
  it('no screen computes a level, a threshold or a remainder of its own', () => {
    // The arithmetic — `interval − (reading − baseline)` — and the yellow/red comparison belong to
    // the server. A screen that reproduced either would be a second source of truth by definition.
    for (const [name, source] of [
      ['maintenance', MAINTENANCE],
      ['alarms', ALARMS],
      ['odometer', ODOMETER],
    ] as const) {
      expect(source, `${name} does not hold an interval`).not.toContain('maintenanceIntervalKm');
      expect(source, `${name} does not threshold`).not.toMatch(/yellowKm|redKm/);
      // Nor by any other spelling: a screen that compares the remainder to a number of its own
      // has taken the yellow/red decision back off the server, whatever it calls the constant.
      expect(source, `${name} compares the remainder to no number of its own`).not.toMatch(
        /remainingKm\s*(?:!==|===|<=?|>=?)\s*-?\d/,
        // (zero is not a threshold — reading the SIGN is presentation, and lives in `RemainingKm`)
      );
      // The figures are READ off the projection, never bound to a local of the same name — a
      // `const remainingKm = …` on a screen is where a second implementation would start.
      expect(source, `${name} keeps no figure of its own`).not.toMatch(
        /\b(?:const|let|var)\s+(?:remainingKm|sinceServiceKm)\s*=[^=]/,
      );
      // And nothing on a screen does arithmetic with a workshop counter: that subtraction —
      // `latestReading − odometerAtService` — IS the rule, and it belongs to the server.
      expect(source, `${name} does not subtract a baseline`).not.toMatch(
        /(?:odometerAtService|exitOdometer|outReading)\s*[-+]\s|[-+]\s*(?:odometerAtService|exitOdometer)\b/,
      );
    }
  });

  it('both screens that show an alarm read the SAME hook — and maintenance shows none', () => {
    // «عاوز اشيل منذ الخدمه والمتبقى من الجدول»: the maintenance register lists visits and no
    // longer carries the car's distances, so it has no reason to read the projection at all.
    expect(MAINTENANCE, 'maintenance reads no alarm').not.toMatch(/useMaintenanceAlarms\(/);
    for (const [name, source] of [
      ['alarms', ALARMS],
      ['odometer', ODOMETER],
    ] as const) {
      // CALLS it — a mention in a comment or a stale import is not a reader.
      expect(source, `${name} reads the shared projection`).toMatch(/useMaintenanceAlarms\(/);
      // …and holds no second fetch of its own beside it.
      expect(source, `${name} opens no query of its own`).not.toMatch(/useQuery\(\s*\{/);
    }
  });

  it('which is TWO permission doors and exactly ONE query key', () => {
    // The projection is exposed twice on the server — once per permission — so the api surface
    // has two fetchers, and both fetch the SAME shape from a path that differs only in its door.
    expect(API).toContain("get<FleetMaintenanceAlarmDto[]>('/fleet/odometer/alarms')");
    expect(API).toContain("get<FleetMaintenanceAlarmDto[]>('/fleet/maintenance/alarms')");

    // But there is ONE key. This is the whole guarantee: one key is one cache entry, so no
    // reader — however many permissions they hold — can end up with two copies of the projection
    // that could answer differently for the same car. A second key is the defect to prevent.
    expect(QUERIES, 'and MODULE is what the seeds below assume').toContain(
      "const MODULE = 'fleet'",
    );
    expect((QUERIES.match(/\[MODULE, 'alarms'\]/g) ?? []).length).toBe(1);
    expect(QUERIES, 'no source name leaks into the key').not.toMatch(
      /\[MODULE, '(?:odometer|maintenance)', 'alarms'\]/,
    );

    // And the choice between the doors is made in ONE place — the hook — not in the screens.
    expect(QUERIES).toMatch(/queryFn:\s*viaMaintenance\s*\?/);
    for (const [name, source] of [
      ['maintenance', MAINTENANCE],
      ['alarms', ALARMS],
      ['odometer', ODOMETER],
    ] as const) {
      // A quoted path is a REQUEST; the same words in prose are not. What must not exist on a
      // screen is a URL it could fetch — where the projection comes from is the hook's business.
      expect(source, `${name} builds no alarm request of its own`).not.toMatch(
        /['"`]\/fleet\/\w+\/alarms['"`]/,
      );
      expect(source, `${name} picks no door of its own`).not.toContain(
        'listMaintenanceAlarmsForMaintenance',
      );
    }
  });

  it('draws a level ONE way — the badge is a component, not two copies', () => {
    for (const source of [ALARMS, ODOMETER]) {
      expect(source).toContain('AlarmBadge');
      // The tone decision itself lives in the component; no screen re-derives it.
      expect(source).not.toMatch(/level === 'red' \? 'danger'/);
    }
  });
});

describe('the three screens agree about one vehicle', () => {
  const alarmsBoard = (): string => {
    const qc = client();
    return render(<MaintenanceAlarmsPage />, '/fleet/maintenance-alarms', qc);
  };
  const odometer = (): string => {
    const qc = client();
    qc.setQueryData(
      listKey('fleet', 'odometer', {
        page: 1,
        pageSize: 25,
        sortBy: 'date',
        sortDir: 'desc',
        sort: 'date:desc',
        vehicleCodes: undefined,
        from: MONTH.from,
        to: MONTH.to,
        alerts: undefined,
        driverEmployeeIds: undefined,
      }),
      { items: [log()], meta: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 } },
    );
    return render(<OdometerPage />, '/fleet/odometer', qc);
  };

  it('names the LEVEL on the alarms board, and in the odometer’s card — never in a grid cell', () => {
    // «أحمر» — one word, one source. The maintenance grid stopped naming it: the level column came
    // off it by request, because a row there is a VISIT and one car has several. The odometer's
    // newest row stopped too — its cell is the figure and its ⓘ (the owner: «I want the rest of it
    // removed, leaving only the exclamation mark next to the reading») — and the card that ⓘ
    // opens says the level.
    const red = 'أحمر';
    expect(alarmsBoard(), 'alarms board').toContain(red);
    expect(odometer(), 'the odometer’s cell names no level').not.toContain(red);
    expect(
      render(<HowComputedCard alarm={ALARM} footer="" />, '/fleet/odometer', client()),
      'its card does',
    ).toContain(red);
    expect(maintenance(), 'maintenance names no level').not.toContain(red);
  });

  it('shows the same SINCE-SERVICE distance where it is shown — no longer on maintenance', () => {
    // «تحسين شكل البيانات فى جداول …» and the owner's «اى ارقام خليها بالانجلش حتى لو عربى»: every
    // board writes the distance in Latin digits, so the same figure is «5,250» wherever it is shown
    // (and nowhere on maintenance), and its Arabic-Indic spelling is looked for only to be absent.
    const since = '5,250';
    const arabicIndic = '٥٬٢٥٠';
    for (const spelling of [since, arabicIndic]) {
      expect(
        maintenance(),
        `maintenance carries no since-service column (${spelling})`,
      ).not.toContain(spelling);
    }
    for (const [board, markup] of [
      ['alarms board', alarmsBoard()],
      ['odometer', odometer()],
    ] as const) {
      expect(markup, board).toContain(since);
      expect(markup, `${board}, in Latin digits`).not.toContain(arabicIndic);
    }
  });

  it('shows the OVERDUE distance as overdue, not as a negative number', () => {
    const markup = alarmsBoard();
    expect(markup, 'alarms board').toContain('250');
    expect(markup, 'in Latin digits').not.toContain('٢٥٠');
    // Read off the TEXT, so a class name with a number in it cannot pass for a minus.
    const text = markup.replace(/<[^>]*>/g, ' ');
    for (const minus of ['-٢٥٠', '-250', '−٢٥٠', '−250']) {
      expect(text, `never a bare minus (${minus})`).not.toContain(minus);
    }
    expect(maintenance(), 'maintenance carries no remaining column').not.toContain(
      translate('ar', 'fleet.alarms.columns.remaining'),
    );
  });

  it('shows the LAST SERVICE date on the alarms board, the one screen that still carries it', () => {
    expect(alarmsBoard(), 'the board keeps the date column').toContain(
      translate('ar', 'fleet.vehicle.lastService'),
    );
    // The maintenance grid printed the same date beside every visit of the car; the column is
    // gone, and its own check-in and check-out dates are what a visit row is about.
    expect(maintenance(), 'maintenance has no last-service column').not.toContain(
      translate('ar', 'fleet.vehicle.lastService'),
    );
  });
});

describe('the maintenance screen and the baseline visit', () => {
  // The «أساس الإنذار» badge lived inside the level cell and went with it. It marked WHICH visit
  // the countdown was measured from — a per-car fact, on a per-visit grid.
  it('marks no visit at all — the badge went with the level column', () => {
    expect(maintenance(), 'the baseline visit is not marked').not.toContain('أساس الإنذار');
    const other = visit({ id: '650000000000000000000092' });
    expect(maintenance([ALARM], [other]), 'nor is any other').not.toContain('أساس الإنذار');
    expect(MAINTENANCE, 'and the page no longer compares ids to find it').not.toContain(
      'alarm.lastServiceVisitId',
    );
  });

  it('says nothing about WHY a car has no counted service', () => {
    const noBaseline: FleetMaintenanceAlarmDto = {
      ...ALARM,
      level: 'none',
      remainingKm: null,
      sinceServiceKm: null,
      lastServiceAt: null,
      lastServiceVisitId: null,
      // What the SERVER actually sends for this car: the guard that stopped the calculation,
      // named (PR #383). Leaving it null modelled a car whose cycle was measured and found
      // healthy, which is a different state and not the one this test is about.
      noAlarmReason: 'noService',
    };
    const markup = maintenance([noBaseline]);
    expect(markup).not.toContain('أساس الإنذار');
    // It used to be a tooltip on the level cell (PR #384) — the smallest form the reason could
    // take on a per-visit row. With no level cell there is no carrier and no claim: the sentence
    // is the alarms board's, in full, where one row IS one car.
    expect(markup, 'no tooltip').not.toContain('title="لا صيانة محسوبة بعد"');
    expect(markup, 'and no visible text').not.toContain('>لا صيانة محسوبة بعد<');
    // That the alarms board still spells the sentence out is fleet-alarm-reason.spec's subject.
  });

  it('never guessed the baseline itself, and has nothing left to guess with', () => {
    // A client-side "find the newest closed counting visit" would drift from the figures beside
    // it the moment the page holds a different slice of the visits than the aggregate saw.
    expect(MAINTENANCE, 'no local baseline search').not.toMatch(/outDate !== null &&.*countsFor/);
    expect(MAINTENANCE, 'and no baseline marker of any kind').not.toContain('isAlarmBaseline');
  });
});

describe('a vehicle with no alarm data', () => {
  it('dashes the columns rather than inventing a level', () => {
    // The car has visits but the projection knows nothing about it — no rule, no readings, or no
    // counted service. Printing «لا يوجد» there would claim the cycle is healthy.
    const markup = maintenance([]);
    expect(markup).toContain('—');
    expect(markup).not.toContain('أحمر');
  });
});
