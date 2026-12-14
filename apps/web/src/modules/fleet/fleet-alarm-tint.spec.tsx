// What red and yellow LOOK like — decided once, and applied to the surface each screen can spare.
//
// The three screens show the same alarm and have three different things already going on in the
// place a colour would land, so "colour the alarm" is not one instruction:
//
//   • `/fleet/maintenance-alarms` — one row IS one vehicle, so the row can carry it.
//   • `/fleet/odometer` — a row is one READING, and a car has many. A row tint there would draw
//     five alarms for one car, so the tint goes on the cell's own element.
//   • `/fleet/maintenance` — the row is ALREADY green when the car has left the workshop. That is
//     a different fact about a different thing, and an alarm painted across the row would take a
//     colour that is spoken for. The tint goes inside the cell, framed by the green.
//
// What must NOT happen is each screen deciding for itself what red is. This file holds the tint to
// one definition, holds each screen to the surface it chose, and holds the green row untouched.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  type FleetAlarmLevel,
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
import { ALARM_ROW_HOLD, alarmCellTint, alarmRowTint } from './components/AlarmBadge';
import { MaintenancePage } from './pages/MaintenancePage';
import { MaintenanceAlarmsPage } from './pages/MaintenanceAlarmsPage';
import { OdometerPage } from './pages/OdometerPage';
import { HowComputedCard } from './components/alarm-figure-card';
import { currentMonthRange } from './lib/odometer-range';

const HERE = dirname(fileURLToPath(import.meta.url));
const read = (rel: string): string => readFileSync(join(HERE, rel), 'utf8');

// ── 1. One definition ───────────────────────────────────────────────────────

describe('the tint is decided once', () => {
  it('flags red and yellow, and says nothing about the ordinary case', () => {
    for (const tint of [alarmRowTint, alarmCellTint]) {
      expect(tint('red')).toBeDefined();
      expect(tint('yellow')).toBeDefined();
      // `none` is not a state worth colouring — spending attention on the healthy car is how a
      // table stops being scannable.
      expect(tint('none')).toBeUndefined();
      expect(tint(undefined)).toBeUndefined();
    }
  });

  it('keeps red and yellow apart, on both surfaces', () => {
    expect(alarmRowTint('red')).not.toBe(alarmRowTint('yellow'));
    expect(alarmCellTint('red')).not.toBe(alarmCellTint('yellow'));
    expect(alarmRowTint('red')).toContain('red');
    expect(alarmRowTint('yellow')).toContain('amber');
    expect(alarmCellTint('red')).toContain('red');
    expect(alarmCellTint('yellow')).toContain('amber');
  });

  it('answers for the dark theme too, on every colour it returns', () => {
    // A tint defined only for light leaves the dark theme with the default row and no signal.
    for (const level of ['red', 'yellow'] as const) {
      expect(alarmRowTint(level)).toMatch(/dark:bg-/);
      expect(alarmCellTint(level)).toMatch(/dark:bg-/);
    }
  });

  it('the cell tint carries its own shape — it is a patch, not a full-bleed background', () => {
    // It sits inside a cell beside a badge; without padding and a radius it reads as a smear.
    for (const level of ['red', 'yellow'] as const) {
      expect(alarmCellTint(level)).toMatch(/rounded/);
      expect(alarmCellTint(level)).toMatch(/px-/);
    }
  });

  it('and no screen spells an alarm colour of its own', () => {
    // The whole point. A screen naming `bg-red-…` for an alarm is a second definition of red.
    //
    // Scoped to where an alarm is actually drawn — the column definitions and the `rowClassName`
    // — because these pages legitimately hold other colours elsewhere (the HR-filter banners are
    // amber, and have nothing to do with the maintenance alarm).
    for (const page of ['MaintenanceAlarmsPage', 'OdometerPage', 'MaintenancePage']) {
      const source = read(`pages/${page}.tsx`);
      const from = source.indexOf('const columns');
      const region = source.slice(from, source.indexOf('\n  ];', from));
      expect(region.length, `${page} has a columns block to inspect`).toBeGreaterThan(0);
      expect(region, `${page} names no colour in its columns`).not.toMatch(
        /bg-(?:red|amber|rose|yellow)-\d/,
      );
      const at = source.indexOf('rowClassName={');
      if (at !== -1) {
        expect(source.slice(at, source.indexOf('}\n', at)), `${page}'s row tint`).not.toMatch(
          /bg-(?:red|amber|rose|yellow)-\d/,
        );
      }
    }
    // …and the definition lives in exactly one module.
    const badge = read('components/AlarmBadge.tsx');
    expect((badge.match(/const ALARM_TINT/g) ?? []).length).toBe(1);
  });
});

// ── 2. Each screen tints the surface it chose ───────────────────────────────

const VEHICLE = '650000000000000000000001';
const QUIET = '650000000000000000000002';
const VISIT = '650000000000000000000091';
const MONTH = currentMonthRange(new Date());

const alarm = (over: Partial<FleetMaintenanceAlarmDto> = {}): FleetMaintenanceAlarmDto => ({
  vehicleId: VEHICLE,
  code: '150',
  branchId: null,
  level: 'red' as FleetAlarmLevel,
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
  ...over,
});

const QUIET_ALARM = alarm({
  vehicleId: QUIET,
  code: '999',
  level: 'none',
  remainingKm: null,
  sinceServiceKm: null,
  lastServiceAt: null,
  lastServiceVisitId: null,
});

const visit = (over: Partial<FleetMaintenanceVisitDto> = {}): FleetMaintenanceVisitDto =>
  ({
    id: VISIT,
    vehicleId: VEHICLE,
    vehicleCode: '150',
    driverInEmployeeId: null,
    driverOutEmployeeId: null,
    inDate: '2026-06-01T00:00:00.000Z',
    outDate: '2026-06-02T00:00:00.000Z',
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

const log = (over: Partial<FleetOdometerLogDto> = {}): FleetOdometerLogDto =>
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
    ...over,
  }) as FleetOdometerLogDto;

const ALL = ['fleetMaintenance.view', 'fleetOdometer.view', 'fleetVehicle.view', 'hrEmployee.view'];

const store = () =>
  configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale: 'ar' as Locale, dir: 'rtl' as const },
      auth: {
        me: {
          id: 'u1',
          permissions: Object.fromEntries(ALL.map((p) => [p, 'organization'])),
        } as unknown as MeDto,
        status: 'signedIn' as const,
      },
      ui: { theme: 'light' as const, sidebarOpen: false },
    },
  });

const draw = (node: JSX.Element, path: string, qc: QueryClient): string =>
  renderToStaticMarkup(
    <Provider store={store()}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path={path} element={node} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );

const client = (alarms: FleetMaintenanceAlarmDto[]): QueryClient => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(['fleet', 'alarms'], alarms);
  return qc;
};

/** The `<tr>` markup, one entry per row, so a claim can be made about the ROW and not the cell. */
const rows = (markup: string): string[] => markup.split('<tr').slice(2);

const alarmsBoard = (alarms: FleetMaintenanceAlarmDto[]): string =>
  draw(<MaintenanceAlarmsPage />, '/fleet/maintenance-alarms', client(alarms));

const maintenance = (
  alarms: FleetMaintenanceAlarmDto[],
  visits: FleetMaintenanceVisitDto[],
): string => {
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
  return draw(<MaintenancePage />, '/fleet/maintenance', qc);
};

const odometer = (alarms: FleetMaintenanceAlarmDto[], logs: FleetOdometerLogDto[]): string => {
  const qc = client(alarms);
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
    { items: logs, meta: { page: 1, pageSize: 25, totalItems: logs.length, totalPages: 1 } },
  );
  return draw(<OdometerPage />, '/fleet/odometer', qc);
};

describe('the alarms board tints the ROW — there, a row is a vehicle', () => {
  it('the red vehicle’s row carries it, the quiet one’s does not', () => {
    const markup = alarmsBoard([alarm(), QUIET_ALARM]);
    const [red, quiet] = rows(markup);
    expect(red).toContain(alarmRowTint('red') as string);
    expect(quiet, 'a healthy car is an ordinary row').not.toContain('bg-red');
    expect(quiet).not.toContain('bg-amber');
  });

  it('and yellow is drawn as yellow, not as a second red', () => {
    const markup = alarmsBoard([alarm({ level: 'yellow', remainingKm: 400 })]);
    expect(rows(markup)[0]).toContain(alarmRowTint('yellow') as string);
  });

  it('«الاحمر يكون الصف كله»: the dark theme gets a tint it can SEE', () => {
    // The `-950/30` wash this replaced was all but invisible on the dark board.
    expect(alarmRowTint('red')).not.toMatch(/dark:bg-red-950/);
    expect(alarmRowTint('yellow')).not.toMatch(/dark:bg-amber-950/);
  });

  it('and the board table cannot take it away — at rest or under the pointer', () => {
    // The board table paints every row's hover grey from its wrapper, which outranks any class on
    // the row. Each row says its level as an attribute, and the wrapper holds the tint by it.
    const markup = alarmsBoard([
      alarm(),
      alarm({
        vehicleId: '650000000000000000000003',
        code: '151',
        level: 'yellow',
        remainingKm: 400,
      }),
      QUIET_ALARM,
    ]);
    const [red, yellow, quiet] = rows(markup) as [string, string, string];
    expect(red.slice(0, red.indexOf('>'))).toContain('data-alarm="red"');
    expect(yellow.slice(0, yellow.indexOf('>'))).toContain('data-alarm="yellow"');
    expect(quiet.slice(0, quiet.indexOf('>'))).toContain('data-alarm="none"');
    for (const level of ['red', 'yellow'] as const) {
      expect(ALARM_ROW_HOLD).toContain(`[&_tbody_tr[data-alarm=${level}]]:!bg-`);
      expect(ALARM_ROW_HOLD).toContain(`dark:[&_tbody_tr[data-alarm=${level}]]:!bg-`);
      expect(ALARM_ROW_HOLD).toContain(`[&_tbody_tr[data-alarm=${level}]:hover]:!bg-`);
      expect(ALARM_ROW_HOLD).toContain(`dark:[&_tbody_tr[data-alarm=${level}]:hover]:!bg-`);
    }
    expect(ALARM_ROW_HOLD, 'a quiet row is held by nothing').not.toContain('data-alarm=none');
    expect(read('pages/MaintenanceAlarmsPage.tsx'), 'the board wears it').toContain(
      'ALARM_ROW_HOLD',
    );
  });

  it('«حسن تشبع الالوان»: a DEEPER red and a clearly amber row, in both themes', () => {
    // The wash this replaced (`red-100` / `red-500/[0.18]`, `amber-100/70` / `amber-500/[0.12]`)
    // read as a faint pink and a faint cream. The row is the alarms board's alone, so it can be
    // turned up without touching anything another screen draws.
    expect(alarmRowTint('red')).toContain('dark:bg-red-600/[0.30]');
    expect(alarmRowTint('red')).toContain('bg-red-200/80');
    expect(alarmRowTint('yellow')).toContain('dark:bg-amber-500/[0.22]');
    expect(alarmRowTint('yellow')).toContain('bg-amber-200/70');
  });

  it('and the hold paints the very same shades at rest, a step deeper under the pointer', () => {
    // Two spellings of one colour — the row's class and the wrapper's hold — so they are held to
    // each other: a row that changed colour the moment the board's rule took over would flicker.
    for (const level of ['red', 'yellow'] as const) {
      for (const tint of (alarmRowTint(level) as string).split(' ')) {
        const held = tint.startsWith('dark:')
          ? `dark:[&_tbody_tr[data-alarm=${level}]]:!${tint.slice('dark:'.length)}`
          : `[&_tbody_tr[data-alarm=${level}]]:!${tint}`;
        expect(ALARM_ROW_HOLD, `${level} at rest`).toContain(held);
      }
    }
    expect(ALARM_ROW_HOLD).toContain('dark:[&_tbody_tr[data-alarm=red]:hover]:!bg-red-600/[0.40]');
    expect(ALARM_ROW_HOLD).toContain(
      'dark:[&_tbody_tr[data-alarm=yellow]:hover]:!bg-amber-500/[0.32]',
    );
  });

  it('the board’s level is a SOLID pill — the odometer has no pill, only its cell patch', () => {
    // The saturated pill is a variant of the one component, asked for by the board alone. The
    // odometer log's newest row lost its badge (the owner: «I want the rest of it removed, leaving
    // only the exclamation mark next to the reading»); its cell patch is exactly what it was.
    const board = alarmsBoard([
      alarm(),
      alarm({
        vehicleId: '650000000000000000000003',
        code: '151',
        level: 'yellow',
        remainingKm: 400,
      }),
    ]);
    const [red, yellow] = rows(board) as [string, string];
    expect(red).toContain('bg-red-600 text-white');
    expect(yellow).toContain('bg-amber-400 text-amber-950');
    expect(read('pages/MaintenanceAlarmsPage.tsx')).toContain('variant="solid"');

    const onOdometer = odometer([alarm()], [log()]);
    expect(onOdometer, 'no soft pill on the odometer any more').not.toContain(
      'bg-red-100 text-red-700',
    );
    expect(onOdometer, 'nor the board’s').not.toContain('bg-red-600 text-white');
    expect(onOdometer, 'the patch stays').toContain(alarmCellTint('red') as string);
    expect(alarmCellTint('red')).toContain('bg-red-100/80 dark:bg-red-950/50');
    expect(alarmCellTint('yellow')).toContain('bg-amber-100/80 dark:bg-amber-950/50');
  });
});

describe('the odometer log tints the CELL — there, a row is a reading', () => {
  // REWRITTEN ON PURPOSE (batch 3, unified.md D2): the car's level used to be printed — and so
  // tinted — on every reading of the car. It is a fact about the car NOW, so it sits on the car's
  // newest row on the page only; an older reading shows its own gap, untinted. Still never a row.
  it('two readings of ONE red car: the newest one’s cell is tinted, the older one’s is not, and neither row', () => {
    // The point of the choice: a row tint would show five alarms for a car that has one.
    const markup = odometer(
      [alarm()],
      [
        log(),
        log({
          id: 'log-2',
          date: '2026-08-19T00:00:00.000Z',
          outReading: 280_100,
          serviceGapKm: 10_300,
        }),
      ],
    );
    const body = rows(markup);
    expect(body.length).toBe(2);
    const [newest, older] = body as [string, string];
    expect(newest, 'the car’s cell is tinted').toContain(alarmCellTint('red') as string);
    expect(older, 'an older reading carries no level').not.toMatch(/bg-(?:red|amber)/);
    expect(older, 'it shows its own gap').toContain('>10,300<');
    for (const row of body) {
      // …and the row itself opens without one. Everything before the first cell is the `<tr>`.
      expect(row.slice(0, row.indexOf('<td')), 'the row is not').not.toMatch(/bg-(?:red|amber)/);
    }
  });

  it('a quiet car’s reading is tinted nowhere at all', () => {
    const markup = odometer([QUIET_ALARM], [log({ vehicleId: QUIET, vehicleCode: '999' })]);
    expect(rows(markup)[0]).not.toMatch(/bg-(?:red|amber)/);
  });
});

describe('the maintenance screen carries no alarm colour at all any more', () => {
  // It used to tint the CELL — never the row — so the visit's own green and the car's red could
  // coexist. The cell that held the tint was the level column, and «شيل دول من الجدول بتاع شاشه
  // fleet/maintenance» took the column off. What is left is a visits grid whose only colour is
  // the visit's own.
  it('a CLOSED visit on a red car is green, and nothing on the row is red', () => {
    const markup = maintenance([alarm()], [visit()]);
    const row = rows(markup)[0] as string;
    const beforeCells = row.slice(0, row.indexOf('<td'));
    expect(beforeCells, 'the row keeps its green').toContain('bg-emerald-50/70');
    expect(beforeCells, 'and no alarm reaches it').not.toMatch(/bg-(?:red|amber)/);
    expect(row, 'nor any cell of it').not.toContain(alarmCellTint('red') as string);
  });

  it('an OPEN visit on a red car has no colour at all', () => {
    const markup = maintenance([alarm()], [visit({ outDate: null })]);
    const row = rows(markup)[0] as string;
    expect(row.slice(0, row.indexOf('<td'))).not.toMatch(/bg-(?:emerald|red|amber)/);
    expect(row).not.toContain(alarmCellTint('red') as string);
  });

  it('the row colour is still decided by the VISIT, not by the alarm', () => {
    // Source-level, because this is the rule the brief is about: `rowClassName` here reads
    // `outDate` and nothing else.
    const source = read('pages/MaintenancePage.tsx');
    const at = source.indexOf('rowClassName={');
    const prop = source.slice(at, source.indexOf('}\n', at));
    expect(prop).toContain('outDate');
    expect(prop, 'no alarm anywhere near the row').not.toMatch(/alarm|level|Tint/i);
  });

  it('and the alarms board is the ONLY screen that tints a row', () => {
    expect(read('pages/MaintenanceAlarmsPage.tsx')).toContain('alarmRowTint');
    for (const page of ['OdometerPage', 'MaintenancePage']) {
      expect(read(`pages/${page}.tsx`), `${page} tints no row`).not.toContain('alarmRowTint');
    }
    // The odometer still tints the cell beside «فارق عداد الصيانة». The maintenance grid tints
    // nothing — it stopped having a cell to tint.
    expect(read('pages/OdometerPage.tsx'), 'the odometer tints its cell').toContain(
      'alarmCellTint',
    );
    expect(read('pages/MaintenancePage.tsx'), 'maintenance tints nothing').not.toContain(
      'alarmCellTint',
    );
  });
});

describe('colour is a second signal, never the only one', () => {
  it('every tinted surface still carries the level in WORDS', () => {
    // A reader who cannot separate the two tints must lose nothing. The board's badge says «أحمر».
    // The list is the screens that still TINT: the maintenance grid left it, so it owes no word
    // — and the assertion below is what stops a tint returning there without one.
    expect(alarmsBoard([alarm()])).toContain('أحمر');
    // The odometer's tinted figure is no longer beside a badge: it IS the trigger of «كيف حُسب
    // الفارق» — focusable, its ⓘ beside it — and that card says the level in words.
    const tinted = rows(odometer([alarm()], [log()]))[0] as string;
    expect(tinted).toContain(alarmCellTint('red') as string);
    expect(tinted).toContain('data-odo-figure-trigger="true"');
    expect(tinted).toContain('tabindex="0"');
    expect(
      draw(<HowComputedCard alarm={alarm()} footer="" />, '/fleet/odometer', client([])),
      'the card names the level',
    ).toContain('أحمر');
    const onMaintenance = maintenance([alarm()], [visit()]);
    expect(onMaintenance, 'no alarm word').not.toContain('أحمر');
    expect(onMaintenance, 'and no alarm tint to need one').not.toContain(
      alarmCellTint('red') as string,
    );
  });

  it('and nothing about the table’s behaviour changed', () => {
    // No row became clickable, selectable or hoverable to carry a colour.
    for (const page of ['MaintenanceAlarmsPage', 'OdometerPage', 'MaintenancePage']) {
      const source = read(`pages/${page}.tsx`);
      expect(source, `${page} adds no row click`).not.toContain('onRowClick');
      expect(source, `${page} adds no selection`).not.toContain('selectable');
    }
  });
});
