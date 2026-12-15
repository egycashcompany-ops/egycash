// The odometer log, proven against what the screen actually produces.
//
// Four claims, each a rule that a typecheck cannot see:
//   • the ten columns render in the required order — «الفرع», the CAR's branch today, right after
//     the car («إضافة بيان الفرع فى شاشة العدادات + الفلتر») — with the two shifts' drivers stacked in
//     one column as the maintenance board stacks its two legs, and every derived number shown as the
//     server gave it — including the open period, which is a state and not a zero;
//   • the maintenance column reports the DERIVED distance since service with the design system's
//     own alarm badge, and never a distance the projection refused to compute — the reason
//     instead, once per car, on the row of its latest reading;
//   • the filter bar takes several vehicles and several alert levels at once, syncs with the URL,
//     and sends every filter to the server;
//   • a driver NAME is HR's fact, so it is filtered through HR and never applied to a fetched page.
//
// The web suite runs with `environment: 'node'` and no jsdom, so nothing clicks: markup is
// rendered with `renderToStaticMarkup`.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  ListFleetOdometerQuerySchema,
  MAX_PAGE_SIZE,
  type FleetMaintenanceAlarmDto,
  type FleetOdometerLogDto,
  type Locale,
  type MeDto,
} from '@ecms/contracts';
import { localeSlice } from '../../store/localeSlice';
import { authSlice } from '../../store/authSlice';
import { translate } from '../../platform/localization/i18n';
import { listKey } from '../../shared/lib/query-keys';
import { pluralKey } from '../../shared/lib/plural';
import { latinNumber } from './lib/fleet-figures';
import { OdometerPage } from './pages/OdometerPage';
import { currentMonthRange, WHOLE_HISTORY } from './lib/odometer-range';
import { rememberedOnly } from '../../shared/lib/useRememberedFilters';
import { RecordOdometerDialog } from './components/RecordOdometerDialog';
import { CorrectOdometerDialog } from './components/CorrectOdometerDialog';
import { BOARD_TABLE_FILL } from './components/board-scroll';
import { ALARMS_CODE_TYPE, ALARMS_TYPE } from './pages/MaintenanceAlarmsPage';

// `Dialog` portals into `document.body`; the suite runs without a DOM. Rendering the portal's
// tree in place is enough to read what the dialog produces.
(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});

const HERE = dirname(fileURLToPath(import.meta.url));

const pageOf = <T,>(items: T[]) => ({
  items,
  meta: { page: 1, pageSize: 25, totalItems: items.length, totalPages: 1 },
});

const VEHICLE_ID = 'v1';
/** Two drivers to pick, as real employee ids — what `drv` carries now. */
const DRIVER_A = '64b1f0dddddddddddddddd01';
const DRIVER_B = '64b1f0dddddddddddddddd02';
/** The WHOLE registry the car filter and the dialog's car box read — every page, every status. */
const WHOLE_REGISTRY_KEY = () => listKey('fleet', 'vehicles', { whole: true, anyStatus: true });
const log = (o: Partial<FleetOdometerLogDto> = {}): FleetOdometerLogDto => ({
  id: 'o1',
  vehicleId: VEHICLE_ID,
  // A SERVER fact on the row now, not a client join against a page of the registry.
  vehicleCode: '150',
  branchId: null,
  date: '2026-08-18T00:00:00.000Z',
  outReading: 150000,
  inReading: 150250,
  km: 250,
  serviceGapKm: null,
  driver1EmployeeId: null,
  driver2EmployeeId: null,
  driver1Name: null,
  driver2Name: null,
  notes: 'رحلة الصباح',
  version: 0,
  createdAt: '2026-08-18T00:00:00.000Z',
  updatedAt: '2026-08-18T00:00:00.000Z',
  ...o,
});

/** One row of Fleet's people list — the shape `/fleet/people` answers with. */
const person = (employeeId: string, code: string, fullNameAr: string) => ({
  employeeId,
  code,
  fullNameAr,
  status: 'active' as const,
  branchId: null,
  address: null,
  governorate: null,
  phone: null,
  hiredAt: null,
});

const alarm = (o: Partial<FleetMaintenanceAlarmDto> = {}): FleetMaintenanceAlarmDto => ({
  vehicleId: VEHICLE_ID,
  code: '150',
  branchId: null,
  level: 'none',
  remainingKm: 3000,
  sinceServiceKm: 2000,
  lastServiceAt: '2026-06-01T00:00:00.000Z',
  lastServiceVisitId: 'visit-1',
  noAlarmReason: null,
  daysWithoutReading: 0,
  latestReading: 12000,
  // The projection's facts behind the figure, consistent with it: 12,000 − 10,000 = 2,000, read
  // off the row `log()` draws.
  latestReadingAt: '2026-08-18T00:00:00.000Z',
  latestReadingLogId: 'o1',
  baseline: {
    visitId: 'visit-1',
    inDate: '2026-05-30T00:00:00.000Z',
    outDate: '2026-06-01T00:00:00.000Z',
    entryCounter: 10000,
    exitCounter: null,
    source: 'entry',
    counter: 10000,
    counterDate: '2026-05-30T00:00:00.000Z',
    judgedAgainst: null,
    exitSetAside: null,
    workType: null,
  },
  newerUncountedVisit: null,
  rule: { vehicleType: null, intervalKm: 0, yellowKm: 1000, redKm: 300 },
  newestReading: null,
  ...o,
});

const ALL = [
  'fleetOdometer.view',
  'fleetOdometer.record',
  'fleetOdometer.correct',
  // The DRIVERS' own view grant, not HR's: the driver picker reads Fleet's roster now, so a
  // dispatcher with no HR permission still filters this register by who drove.
  'fleetDriver.view',
];

/**
 * The month the page asks for when the URL names no bound. Taken from the same helper the page
 * uses, so these fixtures follow the calendar instead of pinning a month that goes stale — what
 * the month IS is proven against fixed dates in `lib/odometer-range.spec.ts`.
 */
const MONTH = currentMonthRange(new Date());

const ODOMETER_KEY = (over: Record<string, unknown> = {}) =>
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
    ...over,
  });

/** Invented branch ids: an open branch and a closed one. */
const BRANCH_ID = '64b1f0bbbbbbbbbbbbbbbb01';
const CLOSED_BRANCH_ID = '64b1f0bbbbbbbbbbbbbbbb02';
/** Every branch's name, the closed ones too — `useBranchNames`. */
const BRANCH_NAMES_KEY = ['organization', 'branches', 'options', 'withInactive'];
/** The ACTIVE branches only — `useBranchOptions`, the picker's list. */
const ACTIVE_BRANCHES_KEY = ['organization', 'branches', 'options'];
const branch = (id: string, ar: string, en: string) => ({
  id,
  code: id.slice(-2),
  name: { ar, en },
  parentId: null,
  catalogId: null,
});

const client = (
  logs: FleetOdometerLogDto[] = [log()],
  alarms: FleetMaintenanceAlarmDto[] = [alarm()],
  keyOver: Record<string, unknown> = {},
): QueryClient => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(ODOMETER_KEY(keyOver), pageOf(logs));
  qc.setQueryData(
    WHOLE_REGISTRY_KEY(),
    pageOf([
      { id: VEHICLE_ID, code: '150', plateNumber: 'س ص 150' },
      { id: 'v2', code: '151', plateNumber: 'س ص 151' },
    ]),
  );
  qc.setQueryData(['fleet', 'alarms'], alarms);
  // The branches' names, for the «الفرع» column and its filter.
  qc.setQueryData(BRANCH_NAMES_KEY, [
    branch(BRANCH_ID, 'القاهرة', 'Cairo'),
    branch(CLOSED_BRANCH_ID, 'فرع مغلق', 'Closed branch'),
  ]);
  qc.setQueryData(ACTIVE_BRANCHES_KEY, [branch(BRANCH_ID, 'القاهرة', 'Cairo')]);
  return qc;
};

const render = ({ permissions = ALL, route = '/fleet/odometer', qc = client() } = {}): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer },
    preloadedState: {
      locale: { locale: 'ar' as Locale, dir: 'rtl' as const },
      auth: {
        me: {
          id: 'u1',
          permissions: Object.fromEntries(permissions.map((k) => [k, 'organization'])),
        } as unknown as MeDto,
        status: 'signedIn' as const,
      },
    },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[route]}>
          <OdometerPage />
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

const t = (key: string, locale: Locale = 'ar'): string => translate(locale, key);
const thead = (markup: string): string =>
  markup.slice(markup.indexOf('<thead'), markup.indexOf('</thead>'));
const tbody = (markup: string): string =>
  markup.slice(markup.indexOf('<tbody'), markup.indexOf('</tbody>'));
/** Just the filter bar: everything the `FilterBar` container opens, up to the table. */
// Up to the table's wrapper, not the table: the wrapper is what hands the table the screen's
// leftover height (`board-scroll`), and its `flex-1` is not a filter's.
const filterBar = (markup: string): string =>
  markup.slice(
    markup.indexOf('<div class="flex flex-wrap items-center gap-2'),
    markup.lastIndexOf('<div', markup.indexOf(BOARD_TABLE_FILL.split(' ')[1]!)),
  );
/** A class as it appears in rendered markup — React escapes `&` and `>` inside an attribute. */
const escaped = (cls: string): string => cls.replace(/&/g, '&amp;').replace(/>/g, '&gt;');

/**
 * The header cells in document order, as TEXT — sortable headers wrap their label in a button and
 * carry a chevron, so tags and svg are stripped rather than matched around.
 *
 * Position is read from this list, never from `indexOf(label)`: the serial header is the single
 * letter «م», which occurs inside half the other Arabic headers too, and a substring search would
 * happily "find" it in the wrong column.
 */
const headers = (markup: string): string[] =>
  [...thead(markup).matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/g)].map((m) =>
    (m[1] as string).replace(/<[^>]*>/g, '').trim(),
  );

/** The first cell of every body row, as text — the serial column, once it is in place. */
const firstCells = (markup: string): string[] =>
  tbody(markup)
    .split('<tr')
    .slice(1)
    .map((row) => {
      const first = /<td\b[^>]*>([\s\S]*?)<\/td>/.exec(row);
      return first === null ? '' : (first[1] as string).replace(/<[^>]*>/g, '').trim();
    });

const REQUIRED_COLUMNS = [
  // «شيل التسلسل من شاشه fleet/odometer» — the serial column is gone, so the table opens on the
  // date.
  'fleet.odometer.fields.date',
  'fleet.odometer.columns.vehicle',
  // «إضافة بيان الفرع فى شاشة العدادات + الفلتر» — the CAR's branch today, right after the car.
  'fleet.vehicles.columns.branch',
  // ONE COLUMN, THE TWO SHIFTS ONE UNDER THE OTHER — «شاشه عدادات السيارات خلى الاسامى زى
  // الصيانه».
  //
  // A REVERSAL of a reversal, and worth saying so: the two shared a cell first, were split by
  // «تفصل الصباحى عن المسائى كل واحد فى عمود» so each could take an arrow, and are stacked again
  // now that the maintenance board stacks its two legs. One arrow stays, on the morning driver.
  'fleet.odometer.columns.shiftDrivers',
  'fleet.odometer.columns.outReading',
  'fleet.odometer.columns.inReading',
  'fleet.odometer.columns.km',
  'fleet.odometer.columns.notes',
  'fleet.odometer.columns.sinceService',
  'fleet.vehicles.columns.actions',
];

// ── 1. The table ────────────────────────────────────────────────────────────

describe('the odometer table', () => {
  it('renders the ten columns in the required order, and nothing else', () => {
    // Exact equality, not "each one appears after the last": that is what makes this catch a
    // column silently added, dropped or moved, rather than only a reordering.
    expect(headers(render())).toEqual(REQUIRED_COLUMNS.map((key) => t(key)));
  });

  it('carries no serial column — the first cell is the DATE, on page 2 as on page 1', () => {
    // The removed column used to number rows through the pagination, so page 2 is where a
    // leftover would be loudest: a stray serial there would read «26» (or «٢٦»), never a date.
    const logs = [log({ id: 'a' }), log({ id: 'b' }), log({ id: 'c' })];
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(ODOMETER_KEY({ page: 2 }), {
      items: logs,
      meta: { page: 2, pageSize: 25, totalItems: 28, totalPages: 2 },
    });
    qc.setQueryData(
      WHOLE_REGISTRY_KEY(),
      pageOf([{ id: VEHICLE_ID, code: '150', plateNumber: 'س ص 150' }]),
    );
    qc.setQueryData(['fleet', 'alarms'], [alarm()]);

    const onPageTwo = firstCells(render({ route: '/fleet/odometer?page=2', qc }));
    expect(onPageTwo, 'three rows, and not one of them is a number').toHaveLength(3);
    for (const first of onPageTwo) {
      // «تحسين شكل البيانات»: the boards' date — year first, slashes, Latin digits.
      expect(first, 'the first cell is a date').toMatch(/^\d{4}\/\d{2}\/\d{2}$/u);
      expect(first, 'no serial survived the offset arithmetic').not.toBe('26');
      expect(first, 'in either numbering').not.toBe('٢٦');
    }
    expect(firstCells(render()), 'page 1 opens on a date too').not.toEqual(['1']);
    expect(firstCells(render()), 'in either numbering').not.toEqual(['١']);
  });

  it('computes no row offset at all — the page-size clamp has nothing left to get wrong', () => {
    // The old serial was numbered off the SERVER's `meta`, because a server free to clamp a page
    // size it was handed would otherwise drift from the rows on screen. With the column gone the
    // arithmetic goes with it: a re-added serial would have to bring the bug back with it.
    const source = readFileSync(join(HERE, 'pages/OdometerPage.tsx'), 'utf8');
    expect(source).not.toContain('firstRowNumber');
    // The closing quote matters: `columns.notes` starts with `columns.no`.
    expect(source).not.toContain("fleet.odometer.columns.no'");
  });

  it('opens the table with the DATE — the serial «م» is gone from the head and the rows', () => {
    const html = render();
    const head = headers(html);
    expect(head[0], 'the first header is the date').toBe(t('fleet.odometer.fields.date'));
    expect(head, 'and «م» is nowhere in the head').not.toContain(t('fleet.odometer.columns.no'));
    // …and it is the first CELL of every row, not merely the first header.
    // Written as the vehicles and drivers boards write a day: «2026/08/18».
    expect(firstCells(html), 'the first cell of page 1 is a date').toEqual(['2026/08/18']);
  });

  it('labels every column in BOTH locales — no header renders as a raw key', () => {
    for (const locale of ['ar', 'en'] as Locale[]) {
      for (const key of REQUIRED_COLUMNS) {
        expect(translate(locale, key), `${key} in ${locale}`).not.toBe(key);
      }
    }
  });

  /**
   * «شاشه عدادات السيارات خلى الاسامى زى الصيانه»: the maintenance board's driver column — both
   * people in ONE cell, one under the other, with no word before either. The header is what says
   * which line is which shift, so it names both, in the order the cell stacks them.
   */
  it('stacks both SHIFTS in one column — the morning driver above the evening one', () => {
    const qc = client([log({ driver1EmployeeId: DRIVER_A, driver2EmployeeId: DRIVER_B })]);
    qc.setQueryData(
      ['fleet', 'people'],
      [person(DRIVER_A, 'HR-1001', 'محمد السيد'), person(DRIVER_B, 'HR-1002', 'أحمد علي')],
    );
    const html = render({ qc });
    const head = headers(html);
    expect(head[3], 'one header for both shifts').toBe(t('fleet.odometer.columns.shiftDrivers'));
    expect(head, 'no morning column of its own').not.toContain(t('fleet.odometer.columns.driver1'));
    expect(head, 'no evening column of its own').not.toContain(t('fleet.odometer.columns.driver2'));
    expect(head, 'and not the old merged «اسم السائق»').not.toContain(
      t('fleet.odometer.columns.driver'),
    );
    // The header names the shifts, in the cell's order.
    const header = t('fleet.odometer.columns.shiftDrivers');
    expect(header).toContain('صباحي');
    expect(header.indexOf('صباحي'), 'morning named first').toBeLessThan(header.indexOf('مسائي'));
    const cells = [...tbody(html).matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map((m) =>
      (m[1] as string)
        .replace(/<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim(),
    );
    expect(cells[3], 'both, morning on top').toBe('محمد السيد أحمد علي');
    expect(cells[4], 'the next column is the out reading, not a second driver').toBe('150,000');
  });

  it('orders the WHOLE register by the MORNING driver’s name — not the page in hand', () => {
    // One column, one arrow: it asks the server for the name it is joined against, so the arrow
    // orders every reading the filter matches rather than the twenty-five in hand. The evening
    // driver's arrow went with its column — pinned here so that is a decision, not an accident.
    const source = readFileSync(join(HERE, 'pages/OdometerPage.tsx'), 'utf8');
    expect(source).toContain("sortKey: 'driver1Name'");
    expect(source).not.toContain("sortKey: 'driver2Name'");
  });

  it('lets go of a remembered order by the EVENING driver — no header shows it any more', () => {
    // The sort is a remembered filter. Seeded under the screen's own order, the row appears only
    // if the page asked with that order instead of by a column nobody can see.
    const markup = render({ route: '/fleet/odometer?sort=driver2Name:asc' });
    expect(tbody(markup)).toContain('150,000');
    // …and only that entry goes: the rest of a remembered order is still asked for.
    const mixed = client([log()], [alarm()], {
      sortBy: 'vehicleCode',
      sortDir: 'desc',
      sort: 'vehicleCode:desc',
    });
    const kept = render({
      route: '/fleet/odometer?sort=driver2Name:asc,vehicleCode:desc',
      qc: mixed,
    });
    expect(tbody(kept)).toContain('150,000');
  });

  it('keeps the two shifts as TWO columns in the Excel file — a sheet sorts each on its own', () => {
    const source = readFileSync(join(HERE, 'pages/OdometerPage.tsx'), 'utf8');
    const sheet = source.slice(
      source.indexOf('const exportSheet'),
      source.indexOf('const runExport'),
    );
    expect(sheet).toContain("t('fleet.odometer.columns.driver1')");
    expect(sheet).toContain("t('fleet.odometer.columns.driver2')");
    expect(sheet, 'not the screen’s stacked header').not.toContain(
      "t('fleet.odometer.columns.shiftDrivers')",
    );
  });

  it('writes each reading’s own gap in the Excel file — the car’s figure and level on its newest row only', () => {
    const source = readFileSync(join(HERE, 'pages/OdometerPage.tsx'), 'utf8');
    const sheet = source.slice(
      source.indexOf('const exportSheet'),
      source.indexOf('const runExport'),
    );
    // The screen's own split (`sheetGapOf`, lib/alarm-reason-rows.spec.ts), over the file's rows.
    expect(sheet).toContain('const newestOf = newestRows(all)');
    expect(sheet).toContain('sheetGapOf(');
    expect(sheet, 'never the car’s figure now on every row').not.toContain('sinceServiceKm');
  });

  it('prints only the shifts the row actually recorded — never a cell saying «null»', () => {
    const oneDriver = tbody(
      render({ qc: client([log({ driver1EmployeeId: 'e1', driver2EmployeeId: null })]) }),
    );
    // Nothing seeds HR here, so a recorded driver renders as the id's tail — which is exactly the
    // point: SOMETHING is drawn for the shift that was recorded, and the dash is what is drawn for
    // the one that was not.
    expect(oneDriver, 'the morning shift is filled').toContain('e1');
    expect(oneDriver, 'and the empty evening is a dash').toContain('—');
    const neither = tbody(
      render({ qc: client([log({ driver1EmployeeId: null, driver2EmployeeId: null })]) }),
    );
    expect(neither).not.toContain('null');
  });

  it('prints the book’s NAME in the driver column where HR has no employee — kept as text, marked as such', () => {
    // «عاوز يتحفظ كداتا زى ما يكون سواق كان موجود ومشى»: a row from the old odometer book whose
    // driver HR does not know carries the spelling, and the column shows it in the employee's place.
    const markup = tbody(
      render({
        qc: client([
          log({
            driver1EmployeeId: null,
            driver1Name: 'سائق غير موجود',
            driver2EmployeeId: null,
            driver2Name: null,
          }),
        ]),
      }),
    );
    expect(markup).toContain('سائق غير موجود');
    expect(markup).toContain('data-legacy-name="true"');
  });

  it('draws each driver by the WHOLE name in the shift’s tone — no code, no mark, no words', () => {
    // «… زى الصيانه»: the maintenance board's look — the name alone, wrapped rather than cut. Each
    // shift keeps its own colour, on the NAME, so the two lines still read as the pair they are.
    const qc = client([log({ driver1EmployeeId: DRIVER_A, driver2EmployeeId: DRIVER_B })]);
    qc.setQueryData(
      ['fleet', 'people'],
      [
        person(DRIVER_A, 'HR-1001', 'ابراهيم محمد مأمون المرصفي كساب'),
        person(DRIVER_B, 'HR-1002', 'أحمد علي'),
      ],
    );
    const body = tbody(render({ qc }));
    /** The class list of the span that holds `name` itself — where the shift's tone lands. */
    const tone = (name: string): string => {
      const at = body.indexOf(`>${name}<`) + 1;
      expect(at, `${name} is drawn`).toBeGreaterThan(0);
      return body.slice(body.lastIndexOf('<span', at), at);
    };
    const morning = tone('ابراهيم محمد مأمون المرصفي كساب');
    expect(morning, 'the morning tone').toContain('text-amber-700 dark:text-amber-300');
    expect(morning, 'and not the evening one').not.toContain('text-indigo-700');
    expect(morning, 'the whole name, wrapped').toContain('whitespace-normal');
    expect(morning, 'never cut').not.toContain('truncate');
    expect(morning, 'no size of its own — the row’s').not.toContain('text-[');
    const evening = tone('أحمد علي');
    expect(evening, 'the evening tone').toContain('text-indigo-700 dark:text-indigo-300');
    expect(evening, 'and not the morning one').not.toContain('text-amber-700');
    const at = body.indexOf('>ابراهيم');
    const cell = body.slice(body.lastIndexOf('<td', at), body.indexOf('</td>', at));
    expect(cell, 'no code on the row').not.toContain('>HR-1001<');
    expect(cell, 'no code on the row').not.toContain('>HR-1002<');
    expect(cell, 'no person mark').not.toContain('<svg');
    expect(cell, 'no rule before a code').not.toContain('w-px');
    expect(cell, 'no word before a name').not.toContain(t('fleet.odometer.driverShift.morning'));
    expect(cell, 'no word before a name').not.toContain(t('fleet.odometer.driverShift.evening'));
    expect(body, 'no raw id where the roster knows the person').not.toContain(DRIVER_A.slice(-8));
    const source = readFileSync(join(HERE, 'pages/OdometerPage.tsx'), 'utf8');
    expect(source, 'the maintenance board’s look').toContain('look="name"');
    expect(source, 'not look ج').not.toContain('look="person"');
  });

  it('keeps an unbreakable note inside its column instead of widening the table', () => {
    // A table column is sized by its content, and a note carrying an unbroken run of characters
    // (a pasted reference, a URL) has no break point to wrap at — so the column grew to fit it and
    // pushed the maintenance figure and the row's actions off the screen. Measured in a browser
    // before the fix: the table went from 1134px to 2943px inside a 1134px wrapper.
    const run = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'.repeat(4);
    const body = tbody(render({ qc: client([log({ notes: run })]) }));
    const cell = body.slice(body.indexOf(run) - 200, body.indexOf(run));
    // Bounded, and allowed to break inside the run — either alone is not enough: without a width
    // there is no line box to break against, and without breaking the box just overflows.
    expect(cell, 'the note is bounded').toContain('max-w-');
    expect(cell, 'the note may break inside a word').toContain('break-words');
    // It is still a block, or `max-width` has nothing to apply to.
    expect(cell).toContain('block');
  });

  it('shows the code of a vehicle the registry answers for only on a LATER page', () => {
    // The blocker this replaces: the code was joined in the browser from ONE page of the
    // registry, capped at `MAX_PAGE_SIZE`, so every car past that page printed a dash. Here the
    // registry the page holds carries a DIFFERENT car only, and the row still names its own — the
    // code comes with the row.
    const qc = client([log({ vehicleId: 'v101', vehicleCode: '101' })]);
    qc.setQueryData(
      WHOLE_REGISTRY_KEY(),
      pageOf([{ id: VEHICLE_ID, code: '150', plateNumber: 'س ص 150' }]),
    );
    // The second cell is the code column (the date comes first now the serial is gone).
    const cells = [...tbody(render({ qc })).matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map((m) =>
      (m[1] as string).replace(/<[^>]*>/g, '').trim(),
    );
    expect(cells[1], 'the row carries its own code, not a dash').toBe('101');
  });

  it('never joins the code against a page of the registry', () => {
    const source = readFileSync(join(HERE, 'pages/OdometerPage.tsx'), 'utf8');
    // The code is a server fact on the row. A client-side map keyed by vehicle id is exactly the
    // bounded join that made car 101 nameless.
    expect(source).toContain('log.vehicleCode');
    expect(source).not.toMatch(/vehicleCode\.get\(/);
    expect(source).not.toContain('pageSize: MAX_PAGE_SIZE');
  });

  it('shows the vehicle CODE, never the vehicle id', () => {
    const body = tbody(render());
    expect(body).toContain('150');
    // Matched as a whole word: 'v1' as a bare substring also hits Tailwind and SVG attributes,
    // which would make this assert nothing about what the user reads.
    expect(new RegExp(`\\b${VEHICLE_ID}\\b`).test(body), 'the raw id is not printed').toBe(false);
  });

  it('renders the readings and the derived km as the server gave them', () => {
    // «تحسين شكل البيانات»: Latin digits with a comma, as the vehicles board writes a figure —
    // never the Arabic-Indic «١٥٠٬٢٥٠», whose light separator reads as one long number.
    const body = tbody(render());
    for (const value of ['150,000', '150,250', '>250<']) {
      expect(body, `${value} rendered`).toContain(value);
    }
    expect(body, 'no Arabic-Indic figure left in the grid').not.toMatch(/[٠-٩]/u);
  });

  it('writes every date and figure in the boards’ figure — monospace, tabular, left to right', () => {
    const body = tbody(render());
    for (const value of ['2026/08/18', '150,000', '150,250', '>250<', '150']) {
      const at = body.indexOf(value.startsWith('>') ? value : `>${value}<`);
      expect(at, `${value} is drawn`).toBeGreaterThan(-1);
      const tag = body.slice(body.lastIndexOf('<span', at), at);
      expect(tag, `${value} reads left to right`).toContain('dir="ltr"');
      expect(tag, `${value} in tabular figures`).toContain('tabular-nums');
    }
    // The car's code is the row's name: bold, as on the vehicles board — and a size over the
    // row, as the alarms board writes it.
    const code = body.slice(
      body.lastIndexOf('<span', body.indexOf('>150<')),
      body.indexOf('>150<'),
    );
    expect(code).toContain('font-bold');
    expect(code).toContain(ALARMS_CODE_TYPE);
    expect(code, 'not the 14px it had').not.toContain('text-sm');
  });

  /**
   * «عاوز الخط بتاع شاشه الصيانه والعدادات زى شاشة انذار الصيانه فى كل العواميد فى الشاشتين».
   *
   * The alarms board's sizes, put on this table's wrapper from the alarms board's own constant —
   * so the two can never drift — and nothing in a cell sets a smaller one of its own: the three
   * state pills take the alarms board's pill size rather than the shared 12px.
   */
  it('wears the alarms board’s type on every column', () => {
    const html = render({
      qc: client(
        [
          log({ id: 'a', outReading: null, inReading: null, km: null }),
          log({ id: 'b', inReading: null, km: null }),
        ],
        [alarm({ level: 'yellow', sinceServiceKm: 4200 })],
      ),
    });
    expect(html, 'the alarms board’s type on the wrapper').toContain(escaped(ALARMS_TYPE));
    const body = tbody(html);
    expect(body, 'no 12px pill or word left in a cell').not.toContain('text-xs');
    expect(body, 'no size pinned below the row’s').not.toMatch(/text-\[1[1-4](?:\.5)?px\]/u);
    // The level pill is not among them any more: the newest row's cell is the figure and its ⓘ,
    // and «كيف حُسب الفارق» says the level.
    for (const word of [t('fleet.odometer.noReading'), t('fleet.odometer.openPeriod')]) {
      const at = body.indexOf(`>${word}<`);
      expect(at, `${word} is drawn`).toBeGreaterThan(-1);
      expect(body.slice(body.lastIndexOf('<span', at), at), `${word} at the pill size`).toContain(
        'text-[15px]',
      );
    }
    expect(body, 'no level pill in the cell').not.toContain(
      `>${t('fleet.dashboard.level.yellow')}<`,
    );
  });

  it('centres every column as the drivers board does — the row’s actions too («تكون متوسطانه»)', () => {
    const html = render();
    const heads = [...thead(html).matchAll(/<th\b[^>]*class="([^"]*)"/g)].map(
      (m) => m[1] as string,
    );
    expect(heads).toHaveLength(REQUIRED_COLUMNS.length);
    heads.slice(0, -1).forEach((cls, i) => {
      expect(cls, `${REQUIRED_COLUMNS[i]} header`).toContain('text-center');
    });
    expect(heads.at(-1), 'the actions header').toContain('text-center');
    const cells = [...tbody(html).matchAll(/<td\b[^>]*class="([^"]*)"/g)].map(
      (m) => m[1] as string,
    );
    expect(cells).toHaveLength(REQUIRED_COLUMNS.length);
    cells.slice(0, -1).forEach((cls, i) => {
      expect(cls, `${REQUIRED_COLUMNS[i]} cell`).toContain('text-center');
    });
    expect(cells.at(-1), 'the actions cell').toContain('text-center');
  });

  it('shows the OPEN period as a state, never as a zero', () => {
    // A day with no next reading has no closing reading and no distance. Printing 0 would be a
    // number the server never produced.
    const body = tbody(render({ qc: client([log({ inReading: null, km: null })]) }));
    expect(body).toContain(t('fleet.odometer.openPeriod'));
    expect(body).not.toContain('>0<');
    expect(body).not.toContain('>٠<');
  });

  it('dashes an absent note rather than leaving the cell blank', () => {
    expect(tbody(render({ qc: client([log({ notes: null })]) }))).toContain('—');
  });
});

// ── 2. The maintenance column ───────────────────────────────────────────────

describe('the distance since the last service', () => {
  const withAlarm = (level: FleetMaintenanceAlarmDto['level'], sinceServiceKm: number | null) =>
    render({ qc: client([log()], [alarm({ level, sinceServiceKm })]) });

  it('reports the DERIVED distance, with the units', () => {
    const body = tbody(withAlarm('none', 2000));
    // The figure in the boards' Latin digits; the unit in the page's own words, outside the
    // monospace figure — a monospace face has no Arabic letters.
    expect(body).toContain('>2,000<');
    expect(body).toContain(t('fleet.odometer.kmValue').replace('{{km}}', '').trim());
    expect(body).not.toContain('٢٬٠٠٠');
  });

  // REWRITTEN ON PURPOSE (the owner, after batch 3: «I want the rest of it removed, leaving only
  // the exclamation mark next to the reading»): the level badge left the cell — the figure and its
  // ⓘ stay, and «كيف حُسب الفارق» says the level.
  it('carries no level badge — the figure and its ⓘ only, whatever the level', () => {
    for (const [level, km] of [
      ['none', 2000],
      ['yellow', 4200],
      ['red', 5300],
    ] as const) {
      const body = tbody(withAlarm(level, km));
      expect(body, level).toContain('data-odo-figure-trigger="true"');
      expect(body, level).toContain(`>${km.toLocaleString('en-US')}<`);
      for (const word of [
        'fleet.vehicle.alarmNone',
        'fleet.dashboard.level.yellow',
        'fleet.dashboard.level.red',
      ]) {
        expect(body, `${level}: ${word}`).not.toContain(t(word));
      }
    }
  });

  it('tints the figure by severity, not by text alone', () => {
    // The page's own cell tint (`alarmCellTint`), on the figure — red and yellow do not share one,
    // and a car with no alarm has none. REWRITTEN ON PURPOSE («عاوز التصميم دا», 2026-12-14): the
    // tint is the alarms board's badge paint now — a full red with white type, a full amber with
    // near-black type — no longer the dim `-100` wash.
    const red = tbody(withAlarm('red', 5300));
    const yellow = tbody(withAlarm('yellow', 4200));
    expect(red).toContain('bg-red-600 text-white');
    expect(yellow).toContain('bg-amber-400 text-amber-950');
    expect(red).not.toContain('bg-amber-400');
    expect(yellow).not.toContain('bg-red-600');
    expect(red).not.toContain('bg-red-100/80');
    expect(yellow).not.toContain('bg-amber-100/80');
    expect(tbody(withAlarm('none', 2000))).not.toMatch(
      /bg-(?:red-600|amber-400|(?:red|amber)-100)/u,
    );
  });

  // «بدل «—» يظهر السبب في سطر آخر قراءة لكل عربية» — a REVERSAL, on purpose: this column used to
  // be a distance and only that, with the reason left to the alarms board. The owner asked for the
  // reason here, ONCE per car, on the row of its latest reading; every other reading of the car
  // keeps the dash. `fleet-odometer-alarm-reason.spec.tsx` holds the rest of the rule.
  it('says WHY there is no distance — never a distance the projection withheld', () => {
    const body = tbody(
      render({
        qc: client(
          [log()],
          [alarm({ level: 'none', sinceServiceKm: null, noAlarmReason: 'noService' })],
        ),
      }),
    );
    expect(body).toContain('data-odo-reason="noService"');
    expect(body).toContain(`>${t('fleet.alarms.noAlarmReason.noService')}<`);
    expect(body, 'no figure').not.toContain('>2,000<');
    expect(body, 'and no level either').not.toContain(t('fleet.vehicle.alarmNone'));
  });

  it('in the alarms board’s own words, whichever reason it is — and never as a tooltip', () => {
    for (const reason of [
      'noInterval',
      'noReading',
      'noService',
      'readingOlderThanService',
      'baselineAboveReading',
      'baselineBelowChain',
    ] as const) {
      const body = tbody(
        render({
          qc: client(
            [log()],
            [alarm({ level: 'none', sinceServiceKm: null, noAlarmReason: reason })],
          ),
        }),
      );
      const sentence = t(`fleet.alarms.noAlarmReason.${reason}`);
      // The chip carries the fact before the board's dash; the card, on hover, the whole sentence.
      expect(body, reason).toContain(`>${sentence.split(' — ')[0]}<`);
      expect(body, `${reason} is no title`).not.toContain(`title="${sentence}`);
    }
  });

  it('says a car the projection does not cover is not active — not a dash, not a distance', () => {
    // Alarms are computed for ACTIVE vehicles; a car out of service or disposed has no entry.
    const body = tbody(render({ qc: client([log()], []) }));
    expect(body).toContain('data-odo-reason="notActive"');
    expect(body).toContain(t('fleet.odometer.alarmReason.notActive.chip'));
  });

  it('says nothing while the projection is still on its way — every car would read as absent', () => {
    const qc = client([log()], []);
    qc.removeQueries({ queryKey: ['fleet', 'alarms'] });
    const body = tbody(render({ qc }));
    expect(body).not.toContain('data-odo-reason');
    expect(body).toContain('—');
  });

  it('reads the thresholds from the SERVER’s projection, never from the page', () => {
    const source = readFileSync(join(HERE, 'pages/OdometerPage.tsx'), 'utf8');
    // No threshold arithmetic here: the level arrives already decided by settings.
    expect(source).not.toMatch(/remainingKm\s*[<>]/);
    expect(source).not.toContain('yellowKm');
    expect(source).not.toContain('redKm');
    expect(source).toContain('useMaintenanceAlarms');
  });
});

// ── 2b. Server-side paging and the default window ───────────────────────────

describe('the server answers the whole question — the page never slices', () => {
  /** A page of `n` rows with the meta the SERVER would return for that slice. */
  const serverPage = (n: number, meta: { page: number; pageSize: number; totalItems: number }) => ({
    items: Array.from({ length: n }, (_, i) => log({ id: `o${meta.page}-${i}` })),
    meta: { ...meta, totalPages: Math.ceil(meta.totalItems / meta.pageSize) },
  });

  const seeded = (key: ReturnType<typeof ODOMETER_KEY>, page: unknown): QueryClient => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(key, page);
    qc.setQueryData(
      WHOLE_REGISTRY_KEY(),
      pageOf([{ id: VEHICLE_ID, code: '150', plateNumber: 'س ص 150' }]),
    );
    qc.setQueryData(['fleet', 'alarms'], [alarm()]);
    return qc;
  };

  it('asks for the CURRENT MONTH when the URL names no bound', () => {
    // The log grows a row per vehicle per running day, so "no filter" would mean the whole
    // history. The default is a window, and it is the server that applies it: the rows below can
    // only appear if the request carried this month's bounds, because that is the key they sit on.
    const qc = seeded(ODOMETER_KEY({ from: MONTH.from, to: MONTH.to }), pageOf([log()]));
    expect(tbody(render({ qc }))).toContain('150,000');
    // …and the two date boxes show the window, so the reader can see which days these are.
    const bar = filterBar(render({ qc }));
    expect(bar, 'the start bound is shown').toContain(`value="${MONTH.from}"`);
    expect(bar, 'the end bound is shown').toContain(`value="${MONTH.to}"`);
  });

  it('does not treat its own default as a filter the reader has set', () => {
    // The reset affordance is "undo what I narrowed", and on arrival nothing is narrowed.
    const qc = seeded(ODOMETER_KEY(), pageOf([log()]));
    expect(filterBar(render({ qc })), 'no reset on arrival').not.toContain(
      `aria-label="${t('common.filters.clear')}"`,
    );
    // An explicit bound IS a filter, so the reset appears.
    const explicit = seeded(ODOMETER_KEY({ from: '2026-01-01', to: undefined }), pageOf([log()]));
    expect(filterBar(render({ route: '/fleet/odometer?from=2026-01-01', qc: explicit }))).toContain(
      `aria-label="${t('common.filters.clear')}"`,
    );
  });

  it('sends the chosen pageSize, and asks the SERVER for that many', () => {
    // Seeded ONLY under pageSize=10: rows appear iff the request carried it.
    const qc = seeded(
      ODOMETER_KEY({ pageSize: 10 }),
      serverPage(10, { page: 1, pageSize: 10, totalItems: 2438 }),
    );
    const body = tbody(render({ route: '/fleet/odometer?size=10', qc }));
    expect(body.match(/<tr/g)?.length ?? 0, 'ten rows, not a sliced larger set').toBe(10);
  });

  it('fetches PAGE 2 from the server rather than holding page 1 and slicing it', () => {
    // Only page 2 is in the cache. If the page asked for page 1 — or asked for everything and
    // sliced — this render would find nothing.
    const qc = seeded(
      ODOMETER_KEY({ page: 2 }),
      serverPage(25, { page: 2, pageSize: 25, totalItems: 73 }),
    );
    const html = render({ route: '/fleet/odometer?page=2', qc });
    expect(tbody(html).match(/<tr/g)?.length ?? 0).toBe(25);
    // The footer proves it is the SECOND page: it counts from 26 (the Fleet pager writes
    // «عرض 26 - 50 من أصل 73» in the boards' digits).
    expect(html.slice(html.indexOf('</table>'))).toMatch(/26[\s\S]{0,20} - [\s\S]{0,20}50/u);
  });

  it('takes the totals from the SERVER’s meta, never from the rows in hand', () => {
    // 73 records over 25 a page: page 3 holds 23 of them, and the footer must say 73 and 3 —
    // numbers no arithmetic on the 23 loaded rows could produce.
    const qc = seeded(
      ODOMETER_KEY({ page: 3 }),
      serverPage(23, { page: 3, pageSize: 25, totalItems: 73 }),
    );
    const html = render({ route: '/fleet/odometer?page=3', qc });
    expect(tbody(html).match(/<tr/g)?.length ?? 0, 'the last page is short').toBe(23);
    const footer = html.slice(html.indexOf('</table>'));
    expect(footer, 'the total is the server’s').toMatch(/>73</u);
    expect(footer, 'showing 51–73').toMatch(/51[\s\S]{0,20} - [\s\S]{0,20}73/u);
    expect(footer, 'page 3 is the current one').toMatch(
      /aria-current="page"[^>]*data-pager-page="3"/u,
    );
    expect(footer, 'and the last').not.toContain('data-pager-page="4"');
  });

  it('offers 10 / 25 / 50 / 100 as the page sizes', () => {
    const qc = seeded(ODOMETER_KEY(), pageOf([log()]));
    const footer = render({ qc }).slice(render({ qc }).indexOf('</table>'));
    for (const size of [10, 25, 50, 100]) {
      expect(footer, `${size} offered`).toContain(`value="${size}"`);
    }
  });

  it('holds NO local pagination or filtering — the server decides both', () => {
    const source = readFileSync(join(HERE, 'pages/OdometerPage.tsx'), 'utf8');
    for (const local of ['rows.filter(', 'items.filter(', '.slice(', 'rows.splice(']) {
      expect(source, `${local} would be local work`).not.toContain(local);
    }
    // The rows handed to the table are exactly the page the server returned.
    expect(source).toContain('data?.items ?? []');
    // And the pagination is driven by the server's meta, not by a count of those rows.
    expect(source).toContain('meta={data.meta}');
  });

  it('resets to page 1 when a filter or the page SIZE changes, but not when paging', () => {
    // `patch` drops `page` unless told otherwise; the filter controls take that default, and only
    // the two pagination callbacks opt out. Asserted on the source: changing a filter is a DOM
    // event, and this suite has no DOM to raise one.
    const source = readFileSync(join(HERE, 'pages/OdometerPage.tsx'), 'utf8');
    expect(source, 'the default drops the page').toContain(
      "if (resetPage && !('page' in updates)) next.delete('page');",
    );
    // Paging keeps the page it was given…
    expect(source).toContain('onPageChange={(p) => patch({ page: String(p) }, false)}');
    // …and a page-size change clears it, so the reader lands on page 1 of the new slicing.
    expect(source).toContain(
      'onPageSizeChange={(size) => patch({ size: String(size), page: null }, false)}',
    );
    // No filter control opts out of the reset.
    const bar = source.slice(source.indexOf('<FilterBar'), source.indexOf('</FilterBar>'));
    expect(bar, 'no filter keeps the old page').not.toContain(', false)');
  });
});

// ── 2b. «الفرع» — the CAR's branch today ───────────────────────────────────

describe('«الفرع» on the odometer register', () => {
  // «إضافة بيان الفرع فى شاشة العدادات + الفلتر» (owner 2026-12-08) — the branch the CAR is
  // assigned to today (`vehicle.branchId`, joined onto the row by the server), as on «الصيانة».
  const source = readFileSync(join(HERE, 'pages/OdometerPage.tsx'), 'utf8');
  const BRANCH_COLUMN = 2;
  const cellsOf = (markup: string): string[] =>
    [...tbody(markup).matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map((m) =>
      (m[1] as string)
        .replace(/<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim(),
    );
  const cellTag = (markup: string, index: number): string =>
    [...tbody(markup).matchAll(/<td\b[^>]*>[\s\S]*?<\/td>/g)].map((m) => m[0])[index] as string;
  const headTag = (markup: string, index: number): string =>
    [...thead(markup).matchAll(/<th\b[^>]*>[\s\S]*?<\/th>/g)].map((m) => m[0])[index] as string;
  const column = source.slice(source.indexOf("key: 'branch',"));
  const columnSource = column.slice(0, column.indexOf('\n    },\n'));

  it('sits right after «السيارة», under the registry’s own «الفرع»', () => {
    const head = headers(render());
    expect(head[BRANCH_COLUMN - 1]).toBe(t('fleet.odometer.columns.vehicle'));
    expect(head[BRANCH_COLUMN]).toBe('الفرع');
    expect(head[BRANCH_COLUMN]).toBe(t('fleet.vehicles.columns.branch'));
    expect(t('fleet.vehicles.columns.branch', 'en')).toBe('Branch');
  });

  it('names the car’s branch from the row — a CLOSED branch by its name too', () => {
    const named = cellsOf(render({ qc: client([log({ branchId: BRANCH_ID })]) }));
    expect(named[BRANCH_COLUMN]).toBe('القاهرة');
    const closed = cellsOf(render({ qc: client([log({ branchId: CLOSED_BRANCH_ID })]) }));
    expect(closed[BRANCH_COLUMN], 'named from the list that keeps closed branches').toBe(
      'فرع مغلق',
    );
    expect(source).toContain('useBranchNames()');
    expect(columnSource).toContain('carBranch(log)');
    // Code only: the row's own field, never a join against the registry in the browser.
    const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    expect(code).toContain('log.branchId');
    expect(code, 'no registry join in the browser').not.toMatch(/vehicle\.branchId/u);
  });

  it('prints a dash — never the id — for a car with no branch, an old-book row, an unknown id', () => {
    const none = render();
    expect(cellsOf(none)[BRANCH_COLUMN], 'a car with no branch').toBe('—');
    const oldBook = render({
      qc: client([log({ vehicleId: null, vehicleCode: 'كوستر', branchId: null })]),
    });
    expect(cellsOf(oldBook)[BRANCH_COLUMN], 'a reading from the old book').toBe('—');
    const unknown = render({ qc: client([log({ branchId: '64b1f0bbbbbbbbbbbbbbbb99' })]) });
    expect(cellsOf(unknown)[BRANCH_COLUMN], 'an id no branch answers').toBe('—');
    expect(tbody(unknown)).not.toContain('64b1f0bbbbbbbbbbbbbbbb99');
    for (const markup of [none, oldBook, unknown]) {
      expect(tbody(markup)).not.toContain('null');
      expect(tbody(markup)).not.toContain('undefined');
    }
  });

  it('is plain text in the table’s own cell — a value in a span, no size of its own', () => {
    const markup = render({ qc: client([log({ branchId: BRANCH_ID })]) });
    const cell = cellTag(markup, BRANCH_COLUMN);
    expect(cell).toMatch(/<span>القاهرة<\/span>/u);
    expect(cell).toContain('text-center');
    expect(cell).not.toContain('text-[');
    // The same `td` as the notes column, which no column dresses up either.
    const notesAt = headers(markup).indexOf(t('fleet.odometer.columns.notes'));
    expect(cell.match(/^<td\b[^>]*>/u)?.[0]).toBe(
      cellTag(markup, notesAt).match(/^<td\b[^>]*>/u)?.[0],
    );
  });

  it('carries no sort arrow, as on «الصيانة»', () => {
    const head = headTag(render(), BRANCH_COLUMN);
    expect(head, 'a plain header, no button').not.toContain('<button');
    expect(head).not.toContain('<svg');
    expect(columnSource).not.toContain('sortable');
    expect(columnSource).not.toContain('sortKey');
  });

  it('goes into the Excel file right after the car code, named as the cell names it', () => {
    const sheet = source.slice(
      source.indexOf('const exportSheet'),
      source.indexOf('const runExport'),
    );
    expect(sheet).toMatch(
      /t\('fleet\.odometer\.columns\.vehicle'\),\s*t\('fleet\.vehicles\.columns\.branch'\),\s*t\('fleet\.odometer\.columns\.driver1'\),/u,
    );
    // An empty cell for an old-book row or a car with none, as on «الصيانة».
    expect(sheet).toMatch(
      /log\.vehicleCode \?\? '',\s*(?:\/\/[^\n]*\s*)*carBranch\(log\) \?\? '',/u,
    );
  });

  it('is a filter always on the bar, sent to the server as `branchIds`', () => {
    // On a bare visit — no dashboard link — the control is there.
    expect(filterBar(render())).toContain(`aria-label="${t('recruitment.filters.branch')}"`);
    const barSource = source.slice(source.indexOf('<FilterBar'), source.indexOf('</FilterBar>'));
    const select = barSource.slice(barSource.indexOf('<BranchFilterSelect'));
    expect(select.slice(0, select.indexOf('/>'))).toContain('value={vehicleSet.branchIds}');
    // Drawn once, and not inside the type/operation block that only a link opens.
    expect(barSource.match(/<BranchFilterSelect/gu)).toHaveLength(1);
    const kindBlock = barSource.slice(barSource.indexOf('{narrowedByKind && ('));
    expect(kindBlock).not.toContain('<BranchFilterSelect');
  });
});

// ── 3. The filters ──────────────────────────────────────────────────────────

describe('the filter bar', () => {
  it('offers a control for every filter the brief names', () => {
    const html = render();
    for (const label of [
      t('fleet.odometer.columns.vehicle'),
      t('fleet.odometer.columns.alert'),
      t('fleet.odometer.columns.driver'),
    ]) {
      expect(html, `${label} filter`).toContain(label);
    }
    // «الفرع» — on the bar on a bare visit, no dashboard link needed («+ الفلتر», owner 2026-12-08).
    expect(filterBar(html), 'the branch filter').toContain(
      `aria-label="${t('recruitment.filters.branch')}"`,
    );
    expect(html).toContain('id="odometer-from"');
    expect(html).toContain('id="odometer-to"');
    // …and the note, which the table already shows as a column. A column a reader can see but
    // cannot search is one they scroll past, and this register runs to thousands of rows.
    expect(html, 'the note box').toContain(`placeholder="${t('fleet.maintenance.notesFilter')}"`);
    expect(html).toContain(`aria-label="${t('fleet.odometer.columns.notes')}"`);
  });

  it('sends the typed note to the SERVER, and forgets it with the rest', () => {
    // The table holds one page; the reading the note would find is usually on a page nobody is
    // looking at. So it goes in the query — and out again on «مسح الفلاتر», or the reset would
    // leave the list narrowed by a box that now looks empty.
    const source = readFileSync(join(HERE, 'pages/OdometerPage.tsx'), 'utf8');
    expect(source, 'it reaches the query').toContain('notes: notes || undefined');
    expect(source, 'and the reset clears it').toContain('notes: null');
    expect(source, 'and it survives a visit, like every other filter').toContain("'notes',");
    expect(source, 'and a typed note counts as a narrowing').toContain("notes !== ''");
  });

  it('stacks NO label above any filter — each one is named on its own line', () => {
    const bar = filterBar(render());
    // `Field` is the stacked-label pattern, and its label is the `block` one. That is what this
    // bar refuses: a caption on a line of its own doubles the height of the row and leaves the
    // controls out of step with the multi-selects, which name themselves inside their trigger.
    expect(bar, 'no block-level label above a control').not.toContain('block text-sm font-medium');
    // Every `<label>` in the bar is an INLINE row that contains its own control.
    for (const open of bar.split('<label').slice(1)) {
      const label = open.slice(0, open.indexOf('</label>'));
      expect(label, 'label lays its caption beside the control').toContain('flex');
      expect(label, 'label lays its caption beside the control').toContain('items-center');
      expect(label, 'label owns the control it names').toContain('<input');
    }
  });

  it('tells the two date bounds apart by a caption the eye can read', () => {
    const bar = filterBar(render());
    // The heart of it: a date input paints its own `yyyy/mm/dd` hint and ignores `placeholder`,
    // so with nothing beside them the two bounds are the same control drawn twice. The caption is
    // VISIBLE text — not `sr-only`, not a `title` that needs a pointer resting on it.
    expect(bar, 'the start bound is captioned').toContain(
      `>${t('fleet.odometer.fromDate')}</span>`,
    );
    expect(bar, 'the end bound is captioned').toContain(`>${t('fleet.odometer.toDate')}</span>`);
    expect(t('fleet.odometer.fromDate'), 'the two captions differ').not.toBe(
      t('fleet.odometer.toDate'),
    );
    // And each caption sits in the same `<label>` as the bound it names, so it is not merely
    // near the control — it belongs to it.
    for (const [id, key] of [
      ['odometer-from', 'fleet.odometer.fromDate'],
      ['odometer-to', 'fleet.odometer.toDate'],
    ] as const) {
      const label = bar.split('<label').find((chunk) => chunk.includes(`id="${id}"`));
      expect(label, `${id} lives in a label`).toBeDefined();
      expect(label as string, `${id} is captioned`).toContain(t(key));
    }
  });

  it('still names every filter for a screen reader and a pointer', () => {
    const bar = filterBar(render());
    for (const key of ['fleet.odometer.fromDate', 'fleet.odometer.toDate']) {
      expect(bar, `${key} aria-label`).toContain(`aria-label="${t(key)}"`);
      expect(bar, `${key} title`).toContain(`title="${t(key)}"`);
    }
    // The driver filter and the two multi-selects name themselves in their trigger. The driver
    // one is the drivers REGISTRY's own picker now, so it carries that control's accessible name
    // — the full «اسم السائق أو كود الموظف», with the short form drawn inside the trigger.
    expect(bar).toContain(`aria-label="${t('fleet.drivers.filters.employee')}"`);
    expect(bar).toContain(t('fleet.drivers.filters.employeeShort'));
    expect(bar, 'and the free-text box it replaced is gone').not.toContain(
      `placeholder="${t('fleet.odometer.driverPlaceholder')}"`,
    );
    expect(bar).toContain(t('fleet.odometer.columns.vehicle'));
    expect(bar).toContain(t('fleet.odometer.columns.alert'));
  });

  it('lines the filters up on ONE row on a computer, with only the note box taking the leftover below it', () => {
    const html = render();
    const bar = filterBar(html);
    // «زى شاشة السيارات و السواقيين»: the bar is the vehicles board's dark one. From a computer's
    // width it holds every filter on ONE row and SHARES the row between them, so the row always
    // fits rather than being pushed off the page — the threshold this bar used to measure for its
    // fixed widths has nothing left to guard. Below that it still wraps: the fallback for a tablet.
    const barAt = html.indexOf('<div class="flex flex-wrap items-center gap-2');
    const wrapper = html.slice(html.lastIndexOf('<div', barAt - 1), barAt);
    expect(wrapper, 'one row on a computer').toContain(escaped('lg:[&>div]:!flex-nowrap'));
    expect(wrapper, 'the row shared between the filters').toContain(
      escaped('lg:[&>div>*]:!flex-1'),
    );
    const open = html.slice(barAt);
    expect(open.slice(0, open.indexOf('>')), 'wrap is the narrow-screen fallback').toContain(
      'flex-wrap',
    );
    // Wrapped, EXACTLY ONE control takes the leftover space, and it is the note box — «خلى في
    // انبوت يسمح ان ابحث بالملاحظات». Every SIZED filter still holds its own width instead of being
    // squeezed by its neighbours; the flexible one shrinks into whatever the row has rather than
    // demanding its own.
    // (`w-full` is not the test: `Input` carries it at its base and merely fills its wrapper.)
    // (Counted unprefixed: on a computer the bar shares the row, and the date boxes fill their
    // share with `lg:flex-1` — that is the shared row, not a second leftover-taker below it.)
    expect(
      bar.match(/(?<![\w:-])flex-1\b/g)?.length ?? 0,
      'one, and only one, flexible control',
    ).toBe(1);
    expect(bar, 'and it is the note box').toContain('min-w-[8rem] flex-1');
    expect(bar, 'nothing else grows').not.toMatch(/\bgrow\b/);
    expect(bar, 'nothing is sized by the row').not.toMatch(/\bbasis-/);
    expect(
      bar.match(/shrink-0/g)?.length ?? 0,
      'each sized filter is shrink-0',
    ).toBeGreaterThanOrEqual(5);
    // The date bounds are the narrow ones — a date needs ten characters, not a share of the row.
    expect(bar.match(/class="w-36 lg:flex-1"/g)?.length ?? 0, 'both dates are narrow').toBe(2);
    // …and the driver picker is the medium one — wider than a date, because it draws a NAME.
    expect(bar, 'the driver picker is medium').toContain('w-56');
    // «الفرع» holds a fixed width of its own — wider than a date (w-36), narrower than the driver
    // (w-56) — and never grows; it sits right after the car filter, before the dates.
    const branchAt = bar.indexOf(`aria-label="${t('recruitment.filters.branch')}"`);
    expect(branchAt, 'the branch filter is on the bar').toBeGreaterThan(-1);
    const source = readFileSync(join(HERE, 'pages/OdometerPage.tsx'), 'utf8');
    const barSource = source.slice(source.indexOf('<FilterBar'), source.indexOf('</FilterBar>'));
    const select = barSource.indexOf('<BranchFilterSelect');
    const frame = barSource.slice(barSource.lastIndexOf('<FilterWithIcon', select), select);
    const branchClass = /className="([^"]*)"/u.exec(frame)?.[1] ?? '';
    expect(branchClass.split(' ')).toEqual(expect.arrayContaining(['w-40', 'shrink-0']));
    expect(branchClass).not.toMatch(/(?<![\w:-])flex-1\b/u);
    expect(bar, 'drawn with that width').toContain(escaped('w-40 shrink-0'));
    expect(branchAt, 'after the car filter').toBeGreaterThan(
      bar.indexOf(`aria-label="${t('fleet.odometer.columns.vehicle')}"`),
    );
    expect(branchAt, 'before the dates').toBeLessThan(bar.indexOf('id="odometer-from"'));
  });

  it('offers EVERY car, narrowed by the code still being typed', () => {
    // «اكواد السيارات … لازم تظهر كلها من شاشة السيارات». The control every screen shares loads the
    // whole registry and narrows it here — it used to search the server for the first fifty codes.
    const source = readFileSync(join(HERE, 'components/VehicleCodeFilter.tsx'), 'utf8');
    // What narrows the list is the fragment still being TYPED, not the whole box: a box reading
    // `150 - ` would otherwise look for a car called `150 - ` and answer "no results" over a
    // half-written list. `consume` is what separates the two — see its own spec.
    expect(source).toContain('onSearch={consume}');
    expect(source).toContain('useAllVehicles({ anyStatus: true }, remote)');
    // By the CODE alone — never Fleet's `search`, which spans plate, chassis and motor too.
    expect(source).not.toContain('vehicleCodeSearchQuery(');
    expect(source).not.toContain('search: search.trim()');
    expect(source).not.toContain('MAX_PAGE_SIZE');
  });

  it('builds its options from the whole registry, with the selection kept reachable', () => {
    // `MultiSelect` renders its list only once opened, and the node-env suite cannot open it — so
    // the rule itself lives in `registryVehicleCodeOptions` and is proven in its own spec. What
    // belongs here is that the control feeds it the registry, the typed fragment and the selection.
    const source = readFileSync(join(HERE, 'components/VehicleCodeFilter.tsx'), 'utf8');
    expect(source).toContain(
      'registryVehicleCodeOptions(vehicles.data?.items ?? [], search, held)',
    );
    // The selection as the list offers it — a carried «فورتشنر 2 » is the offered «فورتشنر 2».
    expect(source).toContain('heldVehicleCodes(value, offered)');
  });

  it('renders that one control rather than assembling its own', () => {
    const source = readFileSync(join(HERE, 'pages/OdometerPage.tsx'), 'utf8');
    expect(source).toContain('<VehicleCodeFilter');
    // A page that kept its own options would be a second answer to drift from the first.
    expect(source).not.toContain('vehicleCodeOptions');
  });

  it('NAMES the chosen codes in the trigger rather than counting them', () => {
    // "3" does not tell the reader WHICH three cars they are looking at, and a registry runs to
    // hundreds. Rendered here with two chosen, straight off the real page.
    const qc = client([log()], [alarm()], { vehicleCodes: ['ZZ0104', 'ZZ0105'] });
    qc.setQueryData(
      WHOLE_REGISTRY_KEY(),
      pageOf([
        { id: 'v1', code: 'ZZ0104', plateNumber: 'س ص 104' },
        { id: 'v2', code: 'ZZ0105', plateNumber: 'س ص 105' },
      ]),
    );
    const bar = filterBar(render({ route: '/fleet/odometer?vehicleCodes=ZZ0104,ZZ0105', qc }));
    expect(bar, 'both codes are visible without opening the list').toContain('ZZ0104, ZZ0105');
    // The plate belongs in the list, not on a one-row trigger.
    expect(bar.slice(0, bar.indexOf('odometer-from')), 'no plate on the trigger').not.toContain(
      'س ص 104',
    );
  });

  it('still shows the filter’s NAME while nothing is chosen', () => {
    const bar = filterBar(render());
    expect(bar).toContain(t('fleet.odometer.columns.vehicle'));
    expect(bar).toContain(t('fleet.odometer.columns.alert'));
  });

  it('names the alert LEVELS in words, never their wire values', () => {
    const qc = client([log()], [alarm()], { alerts: ['yellow', 'red'] });
    const bar = filterBar(render({ route: '/fleet/odometer?alerts=yellow,red', qc }));
    expect(bar).toContain(
      `${t('fleet.dashboard.level.yellow')}, ${t('fleet.dashboard.level.red')}`,
    );
    expect(bar, 'the wire value is not user-facing').not.toContain('>yellow<');
  });

  it('sends the SAME parameters as before — this is a display change only', () => {
    // The rows below sit on a key built from the unchanged param names and values. If naming the
    // choices had altered what travels, this would be a cache miss and the table would be empty.
    const qc = client([log()], [alarm()], { vehicleCodes: ['ZZ0104', 'ZZ0105'], alerts: ['red'] });
    qc.setQueryData(
      WHOLE_REGISTRY_KEY(),
      pageOf([{ id: 'v1', code: 'ZZ0104', plateNumber: 'س ص 104' }]),
    );
    const body = tbody(
      render({ route: '/fleet/odometer?vehicleCodes=ZZ0104,ZZ0105&alerts=red', qc }),
    );
    expect(body, 'the request is unchanged').toContain('150,000');
  });

  it('takes SEVERAL vehicles and SEVERAL alert levels at once', () => {
    const html = render({
      route: '/fleet/odometer?vehicleCodes=150,151&alerts=yellow,red',
      qc: client([log()], [alarm()], { vehicleCodes: ['150', '151'], alerts: ['yellow', 'red'] }),
    });
    // A filtered list must never look unfiltered — and it now says WHICH, not how many.
    const bar = filterBar(html);
    expect(bar, 'both codes named').toContain('150, 151');
    expect(bar, 'both levels named').toContain(
      `${t('fleet.dashboard.level.yellow')}, ${t('fleet.dashboard.level.red')}`,
    );
  });

  it('reads every filter from the URL, so a filtered view is a shareable link', () => {
    // The driver now travels as IDS (`drv`), the same parameter the drivers registry carries, so
    // the link names exactly the people it was built for instead of a string HR has to search.
    // The proof it reached the QUERY is the cache: this row sits on a key that includes them, so
    // a table that ignored the parameter would find nothing there and render empty.
    const html = render({
      route: `/fleet/odometer?from=2026-08-01&to=2026-08-18&drv=${DRIVER_A},${DRIVER_B}`,
      qc: client([log()], [alarm()], {
        from: '2026-08-01',
        to: '2026-08-18',
        driverEmployeeIds: [DRIVER_A, DRIVER_B],
      }),
    });
    expect(html).toContain('value="2026-08-01"');
    expect(html).toContain('value="2026-08-18"');
    expect(tbody(html), 'the picked drivers narrowed the request').toContain('150,000');
  });

  it('sends NO driver parameter at all when nobody is picked', () => {
    // An empty list is not "no matches" here — it is "the reader has not asked about anyone", and
    // sending `driverEmployeeIds: []` would narrow the table to nothing.
    const source = readFileSync(join(HERE, 'pages/OdometerPage.tsx'), 'utf8');
    expect(source).toContain('drivers.length > 0 ? drivers : undefined');
  });

  /**
   * The HR SEARCH STEP IS GONE, and with it the three states it made the reader deal with.
   *
   * The old box sent free text to HR and waited for ids before the table could be asked, so the
   * page had to hold its own query back while HR answered, and warn when HR matched more people
   * than one page held or refused outright. Ids picked off the registry need none of that.
   */
  it('asks the table directly — no HR round trip, and no banners about one', () => {
    const source = readFileSync(join(HERE, 'pages/OdometerPage.tsx'), 'utf8');
    expect(source, 'the HR search hook is gone').not.toContain('useDriverHrFilter');
    expect(source, 'and nothing holds the query back for it').not.toContain('hr.loading');
    expect(source, 'no «HR matched too many» banner').not.toContain('hrFilterTooMany');
    expect(source, 'no «HR unavailable» banner').not.toContain('hrFilterUnavailable');
    expect(source, 'the registry picker is what asks').toContain('<RegistryDriverPicker');
  });

  it('clears every filter at once', () => {
    const source = readFileSync(join(HERE, 'pages/OdometerPage.tsx'), 'utf8');
    // From the reset up to the first filter it resets.
    const clear = source.slice(
      source.indexOf('onClear={'),
      source.indexOf('<VehicleCodeFilter', source.indexOf('onClear={')),
    );
    expect(clear, 'the reset was found').toContain('patch({');
    for (const key of ['vehicleCodes', 'from', 'to', 'period', 'drv', 'alerts', 'notes']) {
      expect(clear, `${key} cleared`).toContain(`${key}: null`);
    }
  });

  it('sends every filter to the SERVER — nothing is applied to the fetched page', () => {
    const source = readFileSync(join(HERE, 'pages/OdometerPage.tsx'), 'utf8');
    // The filters live in their OWN memo now, so the figure above the table can be asked for
    // with them alone — the summary endpoint has no `page` and would refuse one that carried it.
    const filters = source.slice(
      source.indexOf('const filters = useMemo'),
      source.indexOf('const params = useMemo'),
    );
    for (const key of ['vehicleCodes:', 'from:', 'to:', 'alerts:', 'driverEmployeeIds:']) {
      expect(filters, `${key} reaches the query`).toContain(key);
    }
    // …and the page's own query is those same filters plus the paging, never a second list.
    const params = source.slice(
      source.indexOf('const params = useMemo'),
      source.indexOf('useOdometerLogs('),
    );
    expect(params, 'the page is the filters plus paging').toContain('...filters');
    expect(source).not.toContain('rows.filter(');
    expect(source).not.toContain('items.filter(');
  });

  it('the count over the table is the WHOLE set, never the page', () => {
    // «رقم الاجمالى الموجود فى الجدول بعد الفلاتر ... زى دا اللى فى شاشه مخالفات» — one number,
    // written on the board's toolbar as the vehicles and drivers boards write theirs.
    // `meta.totalItems` is the count the server matched; `rows.length` is how many of them fit on
    // this page, and using it would make the figure jump on the last page of every filter.
    const source = readFileSync(join(HERE, 'pages/OdometerPage.tsx'), 'utf8');
    // Latin digits, in Arabic as in English — every figure in Fleet (owner, 2026-11-23: «اى ارقام
    // خليها بالانجلش حتى لو عربى») — and in the vehicle profile's five Arabic forms.
    expect(source).toContain('latinNumber(data.meta.totalItems)');
    expect(source).toContain(
      "pluralKey('fleet.vehicle.count.odometer', locale, data.meta.totalItems)",
    );
    expect(source, 'a page is not an answer about the set').not.toMatch(
      /count: (?:latinNumber|formatNumber)\(rows\.length/u,
    );
    // Page 3 of 73 holds one row here: the count says 73, which nothing on the page could count.
    const qc = client();
    qc.setQueryData(ODOMETER_KEY({ page: 3 }), {
      items: [log()],
      meta: { page: 3, pageSize: 25, totalItems: 73, totalPages: 3 },
    });
    const html = render({ route: '/fleet/odometer?page=3', qc });
    const at = html.lastIndexOf('<span', html.indexOf('data-filtered-count'));
    const count = html.slice(at, html.indexOf('</span>', at));
    expect(count, 'announced as it changes').toContain('role="status"');
    const said = translate('ar', pluralKey('fleet.vehicle.count.odometer', 'ar', 73), {
      count: '73',
    });
    expect(said, 'eleven to ninety-nine: the singular after the figure').toBe('73 قراءة');
    expect(count.slice(count.lastIndexOf('>') + 1)).toBe(said);
    expect(count, 'no Arabic-Indic digit').not.toMatch(/[٠-٩]/u);
  });

  it('says the count in the vehicle profile’s five Arabic forms, in Latin digits', () => {
    // The owner's «اه» to the number agreement of the car record's counts: this toolbar says the
    // profile's «العدادات» figure under the profile's own key, so it takes the very same forms —
    // and the digits are Latin in Arabic too («اى ارقام خليها بالانجلش حتى لو عربى»).
    const toolbarCount = (totalItems: number): string => {
      const qc = client();
      qc.setQueryData(ODOMETER_KEY(), {
        items: [log()],
        meta: {
          page: 1,
          pageSize: 25,
          totalItems,
          totalPages: Math.max(1, Math.ceil(totalItems / 25)),
        },
      });
      const html = render({ qc });
      const at = html.lastIndexOf('<span', html.indexOf('data-filtered-count'));
      const span = html.slice(at, html.indexOf('</span>', at));
      return span.slice(span.lastIndexOf('>') + 1);
    };
    const forms: [number, string][] = [
      [0, '0 قراءات'],
      [1, 'قراءة واحدة'],
      [2, 'قراءتان'],
      [3, '3 قراءات'],
      [11, '11 قراءة'],
      [100, '100 قراءة'],
      [103, '103 قراءات'],
      [1234, '1,234 قراءة'],
    ];
    for (const [n, text] of forms) {
      expect(toolbarCount(n), `${n} readings`).toBe(text);
      expect(text, `${n}: the catalogue's own form`).toBe(
        translate('ar', pluralKey('fleet.vehicle.count.odometer', 'ar', n), {
          count: latinNumber(n),
        }),
      );
    }
    // English is today's sentence, byte for byte — «1 readings» included.
    for (const n of [1, 2, 3, 1234]) {
      expect(
        translate('en', pluralKey('fleet.vehicle.count.odometer', 'en', n), {
          count: latinNumber(n),
        }),
      ).toBe(`${latinNumber(n)} readings`);
    }
  });

  it('the backend accepts every one of them', () => {
    // The regression: before this slice the query was `.strict()` with only vehicleId/from/to,
    // so each of these threw and none of the filters could have worked server-side.
    const q = ListFleetOdometerQuerySchema;
    expect(q.parse({ vehicleCodes: '150,151' }).vehicleCodes).toEqual(['150', '151']);
    expect(q.parse({ alerts: 'yellow,red' }).alerts).toEqual(['yellow', 'red']);
    expect(q.parse({ driverEmployeeIds: '64b1f0dddddddddddddddd01' }).driverEmployeeIds).toEqual([
      '64b1f0dddddddddddddddd01',
    ]);
    // …and still refuses a level that is not a level, rather than ignoring it.
    expect(() => q.parse({ alerts: 'purple' })).toThrow();
  });

  it('caps the resolved driver ids at one HR page, refusing more rather than truncating', () => {
    const ids = (n: number): string =>
      Array.from({ length: n }, (_, i) => `64b1f0dddddddddddd${String(i).padStart(6, '0')}`).join(
        ',',
      );
    expect(
      ListFleetOdometerQuerySchema.parse({ driverEmployeeIds: ids(MAX_PAGE_SIZE) })
        .driverEmployeeIds,
    ).toHaveLength(MAX_PAGE_SIZE);
    expect(() =>
      ListFleetOdometerQuerySchema.parse({ driverEmployeeIds: ids(MAX_PAGE_SIZE + 1) }),
    ).toThrow();
  });

  /**
   * THE EMPTY MONTH SAYS WHY IT IS EMPTY — «خليه زى ما هو وضيف رسالة وزرار».
   *
   * The screen opens narrowed to the current month, and that stays exactly as it was. What was
   * missing is that a fleet whose last reading was filed in a previous month landed on a blank
   * grid under a filter bar showing nothing active, with no way to tell an empty log from a log
   * outside the range.
   */
  it('names the RANGE as the reason the default view is empty, and offers a way out', () => {
    const html = render({ qc: client([]) });
    expect(html, 'the reason').toContain(t('fleet.odometer.emptyMonth.title'));
    expect(html, 'and what it means').toContain(t('fleet.odometer.emptyMonth.description'));
    expect(html, 'and a way out').toContain(t('fleet.odometer.emptyMonth.action'));
    expect(html, 'never the generic «no results» here').not.toContain(t('common.empty.title'));
  });

  it('the button widens the dates — it does not clear them', () => {
    // Clearing both bounds would put the page back on the defaulted month, which is the state the
    // reader is pressing the button to LEAVE: the request would be identical and nothing changes.
    const source = readFileSync(join(HERE, 'pages/OdometerPage.tsx'), 'utf8');
    const empty = source.slice(
      source.indexOf('const emptyMonth ='),
      source.indexOf('const columns'),
    );
    expect(empty, 'it sets both bounds').toContain('patch({ from: wider.from, to: wider.to })');
    expect(empty, 'it does not clear them').not.toContain('from: null');
  });

  it('says nothing about the month once the reader has narrowed something else', () => {
    // With a car, a driver or an alarm level picked, the range is not necessarily the reason —
    // widening the dates might find nothing, and a button promising otherwise would be a guess.
    // The honest answer there is the generic empty state.
    for (const route of [
      '/fleet/odometer?vehicleCodes=150',
      `/fleet/odometer?drv=${DRIVER_A}`,
      '/fleet/odometer?alerts=red',
    ]) {
      const key = route.includes('vehicleCodes')
        ? { vehicleCodes: ['150'] }
        : route.includes('drv')
          ? { driverEmployeeIds: [DRIVER_A] }
          : { alerts: ['red'] };
      const html = render({ route, qc: client([], [alarm()], key) });
      expect(html, `${route} gets the generic empty state`).not.toContain(
        t('fleet.odometer.emptyMonth.action'),
      );
      expect(html, `${route} still says the table is empty`).toContain(t('common.empty.title'));
    }
  });

  it('says nothing about the month once the reader has chosen the dates themselves', () => {
    // A range the reader picked is not a default to explain away — they already know which days
    // they asked for, and offering to replace their choice would be answering a different one.
    const html = render({
      route: '/fleet/odometer?from=2020-01-01&to=2020-01-31',
      qc: client([], [alarm()], { from: '2020-01-01', to: '2020-01-31' }),
    });
    expect(html).not.toContain(t('fleet.odometer.emptyMonth.action'));
    expect(html).toContain(t('common.empty.title'));
  });

  it('offers the driver filter to someone who may read the DRIVERS, not the HR directory', () => {
    // «انا عاوز اعرض السواقيين بتوع الحركه للناس اللى واخده موديول الحركه بس». It used to need
    // `employee.view`, which is HR's whole directory; it needs the drivers' own view grant now.
    const without = render({ permissions: ['fleetOdometer.view'] });
    expect(without).not.toContain(`aria-label="${t('fleet.drivers.filters.employee')}"`);
    const with_ = render({ permissions: ['fleetOdometer.view', 'fleetDriver.view'] });
    expect(with_).toContain(`aria-label="${t('fleet.drivers.filters.employee')}"`);
  });
});

/**
 * THE CAR'S WHOLE HISTORY — «تاريخ العربيه كله».
 *
 * The vehicle profile's «العدادات» row counts every reading the car has, and opens this screen on
 * `?vehicleCodes=<code>&period=all`. Without `period` the screen narrowed itself to the current
 * month and listed fewer readings than the number the reader clicked.
 */
describe('`period=all` — the whole history the vehicle profile opens', () => {
  const WHOLE = { vehicleCodes: ['150'], from: undefined, to: undefined };
  const FROM_PROFILE = '/fleet/odometer?vehicleCodes=150&period=all';
  /** The `<input>` a date bound draws, by its id. */
  const dateBox = (html: string, id: string): string =>
    new RegExp(`<input\\b[^>]*\\bid="${id}"[^>]*>`).exec(filterBar(html))?.[0] ?? '';

  it('asks the server for NO date bound — the rows sit on a key with neither', () => {
    // Seeded ONLY under the boundless key: the rows appear iff the request carried no dates.
    const html = render({ route: FROM_PROFILE, qc: client([log()], [alarm()], WHOLE) });
    expect(tbody(html)).toContain('150,000');
  });

  it('leaves BOTH date boxes empty — no month, no made-up first day', () => {
    const html = render({ route: FROM_PROFILE, qc: client([log()], [alarm()], WHOLE) });
    for (const id of ['odometer-from', 'odometer-to']) {
      const box = dateBox(html, id);
      expect(box, `${id} drawn`).not.toBe('');
      expect(box, `${id} is empty`).toContain('value=""');
    }
    expect(filterBar(html), 'the month is not shown').not.toContain(`value="${MONTH.from}"`);
  });

  it('counts the whole history over the table — the number the profile showed', () => {
    const qc = client([log()], [alarm()], WHOLE);
    qc.setQueryData(ODOMETER_KEY(WHOLE), {
      items: [log()],
      meta: { page: 1, pageSize: 25, totalItems: 412, totalPages: 17 },
    });
    const html = render({ route: FROM_PROFILE, qc });
    // The profile's «العدادات» row says it in the same key and the same five forms.
    const said = translate('ar', pluralKey('fleet.vehicle.count.odometer', 'ar', 412), {
      count: '412',
    });
    expect(said).toBe('412 قراءة');
    const at = html.lastIndexOf('<span', html.indexOf('data-filtered-count'));
    const count = html.slice(at, html.indexOf('</span>', at));
    expect(count.slice(count.lastIndexOf('>') + 1)).toBe(said);
  });

  it('never offers to «widen» it — twelve months would NARROW the whole history', () => {
    // Not even with no car picked, where the month hint would otherwise be the empty answer.
    for (const [route, key] of [
      [FROM_PROFILE, WHOLE],
      ['/fleet/odometer?period=all', { from: undefined, to: undefined }],
    ] as const) {
      const html = render({ route, qc: client([], [alarm()], key) });
      expect(html, route).not.toContain(t('fleet.odometer.emptyMonth.title'));
      expect(html, route).not.toContain(t('fleet.odometer.emptyMonth.action'));
      expect(html, `${route} still says the table is empty`).toContain(t('common.empty.title'));
    }
  });

  it('is a choice the reset undoes — offered even with nothing else picked', () => {
    const html = render({
      route: '/fleet/odometer?period=all',
      qc: client([log()], [alarm()], { from: undefined, to: undefined }),
    });
    expect(filterBar(html)).toContain(`aria-label="${t('common.filters.clear')}"`);
  });

  it('gives way to a date — in the URL, and when one is picked', () => {
    const html = render({
      route: `${FROM_PROFILE}&from=2026-01-01`,
      qc: client([log()], [alarm()], { ...WHOLE, from: '2026-01-01' }),
    });
    expect(tbody(html), 'the request carried the picked start').toContain('150,000');
    expect(dateBox(html, 'odometer-from')).toContain('value="2026-01-01"');
    // Picking a date drops `period`, so clearing that date again goes back to the month — the
    // rule itself is `dateBoundPatch`, run in lib/odometer-range.spec.ts. Guarded here: every
    // date box on this screen writes through it, and no other date path is left.
    const source = readFileSync(join(HERE, 'pages/OdometerPage.tsx'), 'utf8');
    const dateBound = source.slice(
      source.indexOf('const dateBound = ('),
      source.indexOf('return (', source.indexOf('const dateBound = (') + 1),
    );
    expect(dateBound, 'the date box was found').toContain('type="date"');
    expect(dateBound).toContain('onChange={(e) => patch(dateBoundPatch(param, e.target.value))}');
    expect(source.match(/type="date"/g), 'one date input, drawn twice by `dateBound`').toHaveLength(
      1,
    );
    expect(source.match(/\bdateBound\(/g), 'both bounds go through it').toHaveLength(2);
  });

  it('is NOT remembered — the next bare visit opens on the month again', () => {
    // Following the link stores only the declared filters; `period` is not one, so the sidebar's
    // bare `/fleet/odometer` later restores the car alone, which opens on the month.
    const source = readFileSync(join(HERE, 'pages/OdometerPage.tsx'), 'utf8');
    const declared = [
      ...(/const REMEMBERED_FILTERS = \[([^\]]*)\] as const;/.exec(source)?.[1] ?? '').matchAll(
        /'([^']+)'/g,
      ),
    ].map((m) => m[1] as string);
    expect(declared, 'the declaration was found').toContain('vehicleCodes');
    expect(declared).not.toContain('period');
    expect(
      rememberedOnly(new URLSearchParams(`vehicleCodes=150&period=${WHOLE_HISTORY}`), declared),
    ).toBe('vehicleCodes=150');
  });
});

// ── 4. Actions and permissions ──────────────────────────────────────────────

describe('the actions respect the existing grants', () => {
  it('offers the correction only with fleetOdometer.correct', () => {
    expect(render()).toContain(t('fleet.odometer.correct'));
    expect(render({ permissions: ['fleetOdometer.view'] })).not.toContain(
      `aria-label="${t('fleet.odometer.correct')}"`,
    );
  });

  it('carries a single filtered vehicle into the record dialog, as it always did', () => {
    // The page passes its one filtered vehicle to the dialog. The multi-select must not lose
    // that; with SEVERAL selected there is no single answer, so it passes none.
    //
    // By CODE, not by id: the page no longer holds the whole registry to look an id up in, and
    // resolving one against the current search shortlist would drop the carry-over for exactly
    // the cars that are the point of this — a filtered code the shortlist does not carry.
    const source = readFileSync(join(HERE, 'pages/OdometerPage.tsx'), 'utf8');
    const mount = source.slice(source.indexOf('<RecordOdometerDialog'));
    expect(mount).toContain('vehicleCodes.length === 1');
    expect(mount).toContain('initialVehicleCode=');
    expect(mount, 'no id lookup against a shortlist').not.toContain('v.code === vehicleCodes[0]');
  });

  it('offers recording only with fleetOdometer.record', () => {
    expect(render()).toContain(t('fleet.odometer.record'));
    expect(render({ permissions: ['fleetOdometer.view'] })).not.toContain(
      t('fleet.odometer.record'),
    );
  });

  it('invents no new permission — the odometer grants plus the drivers’ view are the whole surface', () => {
    // `fleetDriver.view` replaced `employee.view` here: the driver filter reads FLEET's roster,
    // so the grant it asks for is the one that governs that roster. Still nothing invented — both
    // are grants that already existed, and the list is exact so a fifth cannot appear quietly.
    const source = readFileSync(join(HERE, 'pages/OdometerPage.tsx'), 'utf8');
    for (const grant of [...source.matchAll(/can\('([^']+)'\)|permission="([^"]+)"/g)]) {
      const key = grant[1] ?? grant[2] ?? '';
      expect(
        [
          'fleetOdometer.view',
          'fleetOdometer.record',
          'fleetOdometer.correct',
          // «عاوز اقدر امسح قراءه» — the one grant added since, declared in `fleet.module.ts`.
          'fleetOdometer.delete',
          'fleetDriver.view',
        ],
        `${key} is an existing grant`,
      ).toContain(key);
    }
  });
});

// ── 5. Recording ────────────────────────────────────────────────────────────

describe('recording a reading', () => {
  const source = readFileSync(join(HERE, 'components/RecordOdometerDialog.tsx'), 'utf8');

  /**
   * The dialog renders through a portal into `document.body`, which the node-env suite has not
   * got. Stubbing the portal renders its own tree in place, which is all these read.
   */
  const renderDialog = ({
    qc,
    initialVehicleCode = '',
  }: {
    qc: QueryClient;
    initialVehicleCode?: string;
  }): string => {
    const store = configureStore({
      reducer: { locale: localeSlice.reducer, auth: authSlice.reducer },
      preloadedState: {
        locale: { locale: 'ar' as Locale, dir: 'rtl' as const },
        auth: {
          me: {
            id: 'u1',
            permissions: Object.fromEntries(ALL.map((k) => [k, 'organization'])),
          } as unknown as MeDto,
          status: 'signedIn' as const,
        },
      },
    });
    return renderToStaticMarkup(
      <Provider store={store}>
        <QueryClientProvider client={qc}>
          <MemoryRouter>
            <RecordOdometerDialog
              open
              onClose={() => undefined}
              initialVehicleCode={initialVehicleCode}
            />
          </MemoryRouter>
        </QueryClientProvider>
      </Provider>,
    );
  };

  it('lets the operator TYPE a vehicle code instead of scrolling a dropdown', () => {
    expect(source).toContain('Combobox');
    expect(source).not.toContain('VehicleSelect');
  });

  it('offers EVERY car in the fleet, so any car can be recorded', () => {
    // The options were once one page of the registry, then a twenty-car server shortlist: either
    // way clicking the box listed only some codes. The shared picker loads the whole registry —
    // every lifecycle status, as this dialog has always offered — and narrows it as the operator
    // types.
    expect(source).toMatch(/<VehicleCodeCombobox(?:(?!\/>)[\s\S])*?\banyStatus\b/u);
    expect(source).not.toContain('useVehicles(');
    expect(source).not.toContain('vehicleCodeSearchQuery(');
    expect(source).not.toMatch(/pageSize\s*:/u);
    // A code carried in from the filter is held until the registry turns it into an id.
    expect(source).toContain('pendingCode={pickedCode}');
  });

  it('SHOWS a carried-over code straight away, however far down the registry its car sits', () => {
    // The code is shown from the first paint, before the registry has answered for it — an effect
    // runs after the paint, so seeding only there would flash an empty vehicle box. Rendered here
    // before the registry has arrived, and with a registry that carries the car.
    const shown = (qc: QueryClient, code: string): string | undefined => {
      const html = renderDialog({ qc, initialVehicleCode: code });
      const box = html.slice(html.indexOf('role="combobox"'));
      return /value="([^"]*)"/.exec(box)?.[1];
    };
    for (const code of ['150', 'ZZ0104']) {
      const before = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      expect(shown(before, code), `${code} is shown before the registry arrives`).toBe(code);
      const carrying = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      carrying.setQueryData(
        listKey('fleet', 'vehicles', { whole: true, anyStatus: true }),
        pageOf([{ id: VEHICLE_ID, code, plateNumber: `س ص ${code}` }]),
      );
      expect(shown(carrying, code), `${code} is shown once the registry carries it`).toBe(code);
    }
  });

  it('does NOT hold a carried-over code that no car in the registry carries', () => {
    // A code from a stale link names no car: the box reads empty rather than showing a value the
    // save would refuse with no reason given.
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(
      listKey('fleet', 'vehicles', { whole: true, anyStatus: true }),
      pageOf([{ id: VEHICLE_ID, code: '151', plateNumber: 'س ص 151' }]),
    );
    const html = renderDialog({ qc, initialVehicleCode: '999' });
    const box = html.slice(html.indexOf('role="combobox"'));
    expect(/value="([^"]*)"/.exec(box)?.[1]).toBe('');
    expect(source).toContain("if (found === null) setPickedCode('');");
  });

  it('cannot save a code the registry does not carry', () => {
    // `Combobox` only ever commits a value that IS an option, and the picker hands back the car's
    // id — an unmatched code maps to '', and an empty car cannot be saved.
    const picker = readFileSync(join(HERE, 'components/VehicleCodeCombobox.tsx'), 'utf8');
    expect(picker).toContain("const id = code === '' ? '' : (byCode.get(code) ?? '');");
    expect(source).toContain("vehicleId !== ''");
  });

  it('keeps Save pressable, and names what is missing instead of saying nothing', () => {
    // A disabled Save swallowed the click with no word of why. Now the press is answered: the
    // guard sends nothing while a required value is missing, and names it. Nothing clicks in this
    // suite, so what is proven is the freshly opened state — pressable, and nothing red yet.
    const html = renderDialog({
      qc: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    });
    // The design's footer puts Save first and «إلغاء» after it; Save carries its own hook.
    const at = html.lastIndexOf('<button', html.indexOf('data-odometer-save="true"'));
    expect(html.slice(at, html.indexOf('</button>', at)), 'that button is Save').toContain(
      t('common.save'),
    );
    // The class list is dropped first: Tailwind's `disabled:` variants live in it.
    const save = html.slice(at, html.indexOf('>', at) + 1).replace(/class="[^"]*"/, '');
    expect(save, 'Save is pressable').not.toContain('disabled');
    expect(html, 'nothing is red before the first press').not.toContain('data-missing-fields');
    expect(html).not.toContain('data-field-missing');
    expect(source).toContain('onClick={required.guard(submit)}');
    expect(source).toContain(
      '<MissingFieldsBanner missing={required.missing} attempt={required.attempt} />',
    );
  });

  it('requires the reading only on a day that has not passed, as its star says', () => {
    const rules = source.slice(
      source.indexOf('useRequiredFields('),
      source.indexOf('const submit'),
    );
    expect(rules).toContain("ok: vehicleId !== ''");
    expect(rules).toContain("ok: date !== ''");
    expect(rules, 'the same rule the star reads').toContain('ok: readingGiven || dayHasPassed');
    expect(source).toContain('required={!dayHasPassed}');
    for (const key of ['vehicle', 'reading', 'date']) {
      expect(source, `${key} turns red when it is missing`).toContain(
        `missing={required.isMissing('${key}')}`,
      );
    }
  });

  it('prefills the two slots from the DUTY ROSTER for that day and vehicle', () => {
    expect(source).toContain('useRosterDay');
    expect(source).toContain('row.vehicleId === vehicleId');
    // Prefill only — a slot the user already chose is never overwritten by a late board.
    expect(source).toContain('prev || rosterRow.driver1EmployeeId');
    expect(source).toContain('prev || rosterRow.driver2EmployeeId');
  });

  it('makes NO roster request without fleetRoster.view', () => {
    expect(source).toContain("can('fleetRoster.view')");
    expect(source).toContain("? date : ''");
    const queries = readFileSync(join(HERE, 'api/fleet-queries.ts'), 'utf8');
    expect(queries.slice(queries.indexOf('export const useRosterDay'))).toContain(
      "enabled: date !== ''",
    );
  });

  it('CLEARS the slots when the vehicle or the date changes', () => {
    // The crew belongs to a (vehicle, date) pair. Filling empty slots only — without clearing —
    // meant switching from car 150 to car 151 kept 150's drivers and recorded them against 151.
    const reset = source.slice(source.indexOf('useEffect(() => {\n    setDriver1'));
    expect(reset).toContain("setDriver1('')");
    expect(reset).toContain("setDriver2('')");
    expect(reset.slice(0, reset.indexOf('});') + 40)).toContain('[vehicleId, date]');
  });

  it('never prefills from the PREVIOUS day’s board while the new one loads', () => {
    // `useRosterDay` keeps the last board as placeholder data, so without this guard a date
    // change briefly exposes yesterday's crew — and the fill would make it permanent.
    expect(source).toContain('roster.isPlaceholderData');
    const fill = source.slice(source.indexOf('if (rosterRow === null'));
    expect(fill.slice(0, 120)).toContain('roster.isPlaceholderData');
  });

  it('SHOWS ك.م without asking for it', () => {
    // The legacy did the same subtraction on submit — `POST /cars_log` set the new row's
    // `out_num`, the previous row's `in_num`, and km = the difference — so a manual field would
    // be a second answer to a question the server already answers. What the operator would lose
    // is the sight of the distance, so it is previewed from the server's own expected reading.
    expect(source).toContain("t('fleet.odometer.columns.km')");
    expect(source).toContain('const derivedKm');
    expect(source).toContain('readingNumber - previousReading');
    // Previewed, never collected: no km state, and no km on the wire.
    expect(source).not.toMatch(/useState[^;]*\bkm\b/i);
    const body = source.slice(
      source.indexOf('await record.mutateAsync'),
      source.indexOf('toast.success'),
    );
    expect(body).not.toContain('km');
    expect(body).not.toContain('inReading');
  });

  it('shows a dash until both numbers are known, rather than a guess', () => {
    expect(source).toContain('previousReading === null');
    expect(source).toContain("reading === ''");
  });

  it('warns when the reading is below the previous one, and leaves the refusal to the server', () => {
    expect(source).toContain('derivedKm < 0');
    expect(source).toContain('fleet.odometer.kmBelowPrevious');
    for (const locale of ['ar', 'en'] as Locale[]) {
      for (const key of ['fleet.odometer.kmBelowPrevious', 'fleet.odometer.kmDerivedHint']) {
        expect(translate(locale, key), `${key} in ${locale}`).not.toBe(key);
      }
    }
  });

  it('names the two driver slots by their SHIFT, as the table does', () => {
    // The slots are not interchangeable — slot 1 is the morning, slot 2 the evening — and the
    // dialog is where that is decided. It used to borrow the roster screens' generic
    // "السائق الأول/الثاني", which named the order and not the shift.
    expect(source).toContain("t('fleet.odometer.columns.driver1')");
    expect(source).toContain("t('fleet.odometer.columns.driver2')");
    expect(source).not.toContain("t('fleet.odometer.fields.driver1')");
    expect(source).not.toContain("t('fleet.odometer.fields.driver2')");
    // The words themselves carry the shift, in both locales.
    for (const locale of ['ar', 'en'] as Locale[]) {
      for (const key of ['fleet.odometer.columns.driver1', 'fleet.odometer.columns.driver2']) {
        expect(translate(locale, key), `${key} in ${locale}`).not.toBe(key);
      }
    }
    expect(t('fleet.odometer.columns.driver1')).toContain('صباحي');
    expect(t('fleet.odometer.columns.driver2')).toContain('مسائي');
  });

  it('asks for nothing the server derives — no km, no closing reading', () => {
    expect(source).not.toContain('inReading');
    // No km INPUT. `km:` does appear as an i18n interpolation for the server's expected-reading
    // hint, which is the opposite of asking the user for it, so the claim is about the form state.
    expect(source).not.toMatch(/useState.*\bkm\b/i);
    expect(source).not.toContain('record.mutateAsync({ km');
  });
});

// ── Correcting ──────────────────────────────────────────────────────────────

describe('correcting a reading', () => {
  const source = readFileSync(join(HERE, 'components/CorrectOdometerDialog.tsx'), 'utf8');

  it('refuses an emptied opening reading by naming it, rather than skipping it in silence', () => {
    // An empty opening reading used to be left unchanged without a word. It is starred, so the
    // press now names it and turns its box red, and nothing is sent.
    const rules = source.slice(
      source.indexOf('useRequiredFields('),
      source.indexOf('const submit'),
    );
    expect(rules).toContain("key: 'outReading'");
    expect(rules).toContain(
      "ok: noReading || (outReading !== '' && Number.isInteger(Number(outReading)))",
    );
    expect(source).toContain("missing={required.isMissing('outReading')}");
    expect(source, 'the danger button goes through the guard').toContain(
      'onClick={required.guard(submit)}',
    );
    expect(source).toMatch(
      /<MissingFieldsBanner\s+missing=\{required\.missing\}\s+attempt=\{required\.attempt\}/u,
    );
  });

  /**
   * A day recorded WITHOUT a reading still has a date and a note to correct, and the server refuses
   * any reading on it. Requiring one there would leave such a row uncorrectable: its reading box
   * starts empty and shut, carries no star, and never holds the text «null».
   */
  const renderCorrect = (row: FleetOdometerLogDto): string => {
    const store = configureStore({
      reducer: { locale: localeSlice.reducer, auth: authSlice.reducer },
      preloadedState: {
        locale: { locale: 'ar' as Locale, dir: 'rtl' as const },
        auth: {
          me: {
            id: 'u1',
            permissions: Object.fromEntries(ALL.map((k) => [k, 'organization'])),
          } as unknown as MeDto,
          status: 'signedIn' as const,
        },
      },
    });
    return renderToStaticMarkup(
      <Provider store={store}>
        <QueryClientProvider client={new QueryClient()}>
          <CorrectOdometerDialog open onClose={() => undefined} log={row} />
        </QueryClientProvider>
      </Provider>,
    );
  };
  const outBox = (html: string): string => {
    const at = html.indexOf(t('fleet.odometer.columns.outReading'));
    return html.slice(at, html.indexOf('/>', html.indexOf('<input', at)));
  };

  it('leaves a day recorded without a reading correctable — its reading box shut, unstarred', () => {
    const html = renderCorrect(log({ outReading: null, inReading: null }));
    expect(outBox(html), 'the box is shut').toMatch(/<input[^>]*\sdisabled=""/u);
    // The design's star is rose.
    expect(outBox(html), 'and not starred').not.toContain('text-rose-500');
    expect(html, 'never the text «null»').not.toContain('value="null"');
    expect(source, 'it is seeded empty').toContain(
      "setOutReading(log.outReading === null ? '' : String(log.outReading));",
    );
  });

  it('still requires the reading on a day that has one', () => {
    const html = renderCorrect(log({ outReading: 120000, inReading: 120150 }));
    expect(outBox(html)).not.toMatch(/<input[^>]*\sdisabled=""/u);
    expect(outBox(html), 'starred').toContain('text-rose-500');
  });
});

// ── «عاوز اقدر امسح قراءه» ───────────────────────────────────────────────────

describe('deleting a reading', () => {
  it('puts a delete button in every row for a reader who may delete', () => {
    const html = render({ permissions: [...ALL, 'fleetOdometer.delete'] });
    expect(tbody(html)).toContain('data-odometer-delete="o1"');
  });

  it('shows no delete button without the grant — correcting is not deleting', () => {
    expect(tbody(render())).not.toContain('data-odometer-delete=');
  });

  it('keeps the actions column for a reader who may only delete', () => {
    const html = render({ permissions: ['fleetOdometer.view', 'fleetOdometer.delete'] });
    expect(headers(html)).toContain(t('fleet.vehicles.columns.actions'));
    expect(tbody(html)).toContain('data-odometer-delete="o1"');
  });

  it('asks before deleting, naming the car, the day and the reading', () => {
    const page = readFileSync(join(HERE, 'pages/OdometerPage.tsx'), 'utf8');
    expect(page).toContain("title={t('fleet.odometer.deleteTitle')}");
    expect(page).toContain("t('fleet.odometer.deleteWhich'");
    expect(t('fleet.odometer.deleteTitle')).toBe('حذف هذه القراءة؟');
  });
});
