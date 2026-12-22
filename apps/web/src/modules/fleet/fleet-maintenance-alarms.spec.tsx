// The maintenance-alarms board and its three filters.
//
// Five claims, each a rule a typecheck cannot see:
//   • EVERY filter takes more than one answer, and none is a single-value `<select>` any more;
//   • within a filter the answers are OR'd, and the filters AND together;
//   • the alarm filter asks «كل الإنذارات» and, once levels are picked, NAMES them («أحمر, أصفر»),
//     always in that order, whatever order they were ticked in;
//     the cars it offers come from the BOARD rather than from a second call to the registry;
//   • «الفرع» is the CAR's branch today (owner 2026-12-08: «عاوز الفرع اللى العربيه متعينه
//     عليه») — a column right after the car, a filter always on the bar, a column of the Excel;
//   • the board is still fetched UNFILTERED — `GET /fleet/odometer/alarms` takes no query, so the
//     narrowing is an in-memory projection over live data and stays one.
//
// The web suite runs with `environment: 'node'` and no jsdom, so nothing clicks. A closed dropdown
// renders no options at all, which is why a selection is read from the TRIGGER — the one thing a
// closed `MultiSelect` does render — and the rows it produces are read from the table.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type FleetMaintenanceAlarmDto, type Locale, type MeDto } from '@ecms/contracts';
import { localeSlice } from '../../store/localeSlice';
import { authSlice } from '../../store/authSlice';
import { translate } from '../../platform/localization/i18n';
import { LatinFigures } from '../../shared/lib/figure-scope';
import { MaintenanceAlarmsPage, levelsInTriageOrder } from './pages/MaintenanceAlarmsPage';
import { selectionSummary } from '../../shared/ui/MultiSelect';
import { boardVehicleOptions } from './lib/board-vehicle-options';
import {
  chooseInitialView,
  rememberedOnly,
  runFilterPass,
} from '../../shared/lib/useRememberedFilters';

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'pages/MaintenanceAlarmsPage.tsx'), 'utf8');
const MULTI_SELECT_SOURCE = readFileSync(join(HERE, '../../shared/ui/MultiSelect.tsx'), 'utf8');

const alarm = (
  code: string,
  level: FleetMaintenanceAlarmDto['level'],
  o: Partial<FleetMaintenanceAlarmDto> = {},
): FleetMaintenanceAlarmDto => ({
  vehicleId: `v${code}`,
  code,
  branchId: null,
  level,
  remainingKm: level === 'red' ? -100 : 500,
  sinceServiceKm: 4000,
  lastServiceAt: '2026-08-01T00:00:00.000Z',
  lastServiceVisitId: `visit-${code}`,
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
  ...o,
});

/** The whole board, in one call, exactly as the endpoint answers it. */
const BOARD: FleetMaintenanceAlarmDto[] = [
  alarm('150', 'red'),
  alarm('151', 'yellow'),
  alarm('152', 'none'),
];

/** Invented branch ids: two open branches and one closed. */
const B1 = '64b1f0bbbbbbbbbbbbbbbb01';
const B2 = '64b1f0bbbbbbbbbbbbbbbb03';
const CLOSED = '64b1f0bbbbbbbbbbbbbbbb02';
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

const client = (board: FleetMaintenanceAlarmDto[] = BOARD): QueryClient => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // The ONLY alarms key the screen may read. Nothing seeds a vehicle registry: if the page went
  // looking for one, its options would come back empty and the selection tests would fail.
  qc.setQueryData(['fleet', 'alarms'], board);
  // The branches' names, for the «الفرع» column and its filter.
  qc.setQueryData(BRANCH_NAMES_KEY, [
    branch(B1, 'القاهرة', 'Cairo'),
    branch(B2, 'الجيزة', 'Giza'),
    branch(CLOSED, 'فرع مغلق', 'Closed branch'),
  ]);
  qc.setQueryData(ACTIVE_BRANCHES_KEY, [
    branch(B1, 'القاهرة', 'Cairo'),
    branch(B2, 'الجيزة', 'Giza'),
  ]);
  return qc;
};

const store = () =>
  configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer },
    preloadedState: {
      locale: { locale: 'ar' as Locale, dir: 'rtl' as const },
      auth: {
        me: { id: 'u1', permissions: { 'fleetOdometer.view': 'organization' } } as unknown as MeDto,
        status: 'signedIn' as const,
      },
    },
  });

// Inside `LatinFigures`, as `routes.tsx` renders every Fleet page: the shared pickers' counts are
// then Latin, whatever the reader chose (these specs read the app as an Arabic-Indic reader).
const render = ({ route = '/fleet/maintenance-alarms', qc = client() } = {}): string =>
  renderToStaticMarkup(
    <Provider store={store()}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[route]}>
          <LatinFigures>
            <MaintenanceAlarmsPage />
          </LatinFigures>
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );

const t = (key: string): string => translate('ar', key);
const tbody = (markup: string): string =>
  markup.slice(markup.indexOf('<tbody'), markup.indexOf('</tbody>'));
const bar = (markup: string): string => markup.slice(0, markup.indexOf('<table'));

/** The vehicle codes the table is showing, in row order — read off the code cell's own mark. */
const shown = (markup: string): string[] =>
  [...tbody(markup).matchAll(/data-alarm-code="true"[^>]*>([^<]*)<\/span>/g)].map(
    (m) => m[1] as string,
  );

/** Every closed `MultiSelect` trigger in the bar, as `aria-label` → visible text. */
const triggers = (markup: string): Record<string, string> =>
  Object.fromEntries(
    [
      ...bar(markup).matchAll(
        /aria-haspopup="listbox"[^>]*aria-label="([^"]*)"[\s\S]*?<span[^>]*>([^<]*)<\/span>/g,
      ),
    ].map((m) => [m[1] as string, m[2] as string]),
  );

/**
 * The source of ONE `MultiSelect` in the filter bar, found by the label it carries.
 *
 * Props are not readable from the closed markup a node test can render, so the props that decide
 * how the OPEN panel behaves are asserted here instead — scoped to one picker, so a claim about
 * the cars can never be satisfied by the alarms beside them.
 */
/** One control's markup out of the filter bar — `tag` opens it, `label` identifies which one. */
const pickerSource = (label: string, tag = '<MultiSelect'): string => {
  const bar = SOURCE.slice(SOURCE.indexOf('<FilterBar'), SOURCE.indexOf('</FilterBar>'));
  const at = bar.indexOf(label);
  expect(at, `a picker labelled ${label}`).toBeGreaterThan(-1);
  return bar.slice(bar.lastIndexOf(tag, at), bar.indexOf('/>', at) + 2);
};

const VEHICLE = t('fleet.odometer.columns.vehicle');
const BRANCH = t('recruitment.filters.branch');
const ALARMS = 'كل الإنذارات';

// ── 1. Every filter takes more than one answer ──────────────────────────────

describe('the alarms filter bar', () => {
  it('offers exactly three filters — the car, «الفرع», the alarm — and none is a single-value select', () => {
    const markup = render();
    // «الفرع» is on the bar on a bare visit: always there, as on «الصيانة».
    expect(BRANCH).toBe('الفرع');
    expect(Object.keys(triggers(markup))).toEqual([VEHICLE, BRANCH, ALARMS]);
    // The old bar asked each question one answer at a time. A `<select>` in this bar would mean
    // one of them still does.
    expect(bar(markup), 'no single-value select survives').not.toContain('<select');
  });

  it('asks «كل الإنذارات», not «كل المستويات»', () => {
    const markup = render();
    expect(t('fleet.alarms.allAlarms')).toBe(ALARMS);
    expect(triggers(markup)[ALARMS], 'the empty trigger asks the question').toBe(ALARMS);
    expect(bar(markup)).not.toContain('كل المستويات');
  });

  it('names EVERY chosen car in the vehicle trigger, not just a count', () => {
    const markup = render({ route: '/fleet/maintenance-alarms?vehicleCodes=150,151' });
    expect(triggers(markup)[VEHICLE]).toBe('150, 151');
  });

  it('holds more than one alarm level at once, and NAMES them on its button', () => {
    // «أيوه صلّحهم كلهم» (owner 2026-12-08, D1): the button used to read «كل الإنذارات ②», which
    // reads as «every alarm». It names the picks now, like the same filter on «العدادات».
    const markup = render({ route: '/fleet/maintenance-alarms?level=red,yellow' });
    const red = t('fleet.dashboard.level.red');
    const yellow = t('fleet.dashboard.level.yellow');
    expect([red, yellow]).toEqual(['أحمر', 'أصفر']);
    expect(triggers(markup)[ALARMS], 'the picked levels by name').toBe('أحمر, أصفر');
    expect(bar(markup), 'no count badge beside them').not.toMatch(/>2<\/span>/);
    expect(pickerSource("t('fleet.alarms.allAlarms')")).toContain('showSelectedValues');
  });

  it('names ONE picked level alone — «أصفر», never «كل الإنذارات ①»', () => {
    const markup = render({ route: '/fleet/maintenance-alarms?level=yellow' });
    expect(triggers(markup)[ALARMS]).toBe('أصفر');
    const trigger = bar(markup).slice(bar(markup).indexOf(`aria-label="${ALARMS}"`));
    const button = trigger.slice(0, trigger.indexOf('</button>'));
    expect(button, 'the question gives way to the answer').not.toContain(`>${ALARMS}<`);
    expect(button, 'and no count badge').not.toMatch(/>1<\/span>/);
  });

  it('lists the picked levels as «أحمر, أصفر» whatever order they were ticked in', () => {
    // «أيوه افتحه وادمجه» (owner 2026-12-13), with the level button ALWAYS reading «أحمر, أصفر».
    // Nothing clicks here, so the tick is the shared control's own rule, read from its source: a
    // new pick is appended, so ticking «أصفر» and then «أحمر» hands the board ['yellow', 'red'].
    expect(MULTI_SELECT_SOURCE).toContain(
      'onChange(value.includes(option) ? value.filter((v) => v !== option) : [...value, option]);',
    );
    const tick = (value: readonly string[], option: string): string[] =>
      value.includes(option) ? value.filter((v) => v !== option) : [...value, option];
    const ticked = tick(tick([], 'yellow'), 'red');
    expect(ticked).toEqual(['yellow', 'red']);

    // The board writes them to the address in triage order …
    expect(levelsInTriageOrder(ticked).join(',')).toBe('red,yellow');
    const picker = pickerSource("t('fleet.alarms.allAlarms')");
    expect(picker).toContain("levelsInTriageOrder(next).join(',')");
    // … and names them in it, even from an address that holds them in click order (a view
    // remembered before this rule, or a link typed by hand).
    expect(picker).toContain('value={levelsInTriageOrder(levels)}');
    for (const route of ['?level=red,yellow', '?level=yellow,red']) {
      const markup = render({ route: `/fleet/maintenance-alarms${route}` });
      expect(triggers(markup)[ALARMS], route).toBe('أحمر, أصفر');
    }
    // The order is this board's, not the shared control's: every other screen still names its
    // picks in the order they were chosen.
    const levelLabels = [
      { value: 'red', label: 'أحمر' },
      { value: 'yellow', label: 'أصفر' },
    ];
    expect(selectionSummary(levelLabels, ticked, 3)).toBe('أصفر, أحمر');
    // «لا يوجد» takes its own place, and a value the board does not know stays after the known.
    expect(levelsInTriageOrder(['none', 'yellow', 'red'])).toEqual(['red', 'yellow', 'none']);
    expect(levelsInTriageOrder(['zz', 'yellow', 'red'])).toEqual(['red', 'yellow', 'zz']);
    expect(levelsInTriageOrder(['constructor', 'red'])).toEqual(['red', 'constructor']);
  });

  it('«الفرع» counts its picks, as on «الصيانة» — it does not name them', () => {
    // «أيوه افتحه وادمجه» (owner 2026-12-13): the branch button keeps its count.
    const markup = render({ route: `/fleet/maintenance-alarms?branch=${B1}` });
    expect(triggers(markup)[BRANCH], 'the question stays').toBe(BRANCH);
    const trigger = bar(markup).slice(bar(markup).indexOf(`aria-label="${BRANCH}"`));
    const button = trigger.slice(0, trigger.indexOf('</button>'));
    expect(button, 'one branch picked').toMatch(/>1<\/span>/);
    expect(button, 'not named on the button').not.toContain('القاهرة');
  });

  it('offers the alarm levels the board reports, and invents none', () => {
    // Read from the source: a closed dropdown renders no options, and the point of this test is
    // that the vocabulary was not extended.
    const options = [...SOURCE.matchAll(/\{ value: '(red|yellow|none|[a-z]+)', label: t\(/g)].map(
      (m) => m[1],
    );
    expect(options).toEqual(['red', 'yellow', 'none']);
  });
});

// ── 1b. The drivers board's look ────────────────────────────────────────────

describe('the board’s bar — «زى شاشة السيارات و السواقيين»', () => {
  it('opens on the toolbar, not a page title: the count in cars, the Excel pill and «تحديث»', () => {
    const markup = render();
    expect(SOURCE, 'no page title').not.toContain('<PageHeader');
    const toolbar = markup.slice(markup.indexOf('data-alarms-toolbar'), markup.indexOf('<table'));
    // One row is one car, so the count is said in cars — of the FILTERED set.
    // In Latin digits, in Arabic too («اى ارقام خليها بالانجلش حتى لو عربى»).
    expect(toolbar).toContain(`>${translate('ar', 'fleet.vehicles.count', { count: '3' })}</span>`);
    const red = render({ route: '/fleet/maintenance-alarms?level=red' });
    expect(red).toContain(`>${translate('ar', 'fleet.vehicles.count', { count: '1' })}</span>`);
    expect(toolbar, 'no Arabic-Indic digit on the bar').not.toMatch(/[٠-٩]/u);
    expect(toolbar, 'the Excel file is still offered').toContain(
      'data-export="maintenance-alarms"',
    );
    expect(toolbar, 'and the board can still be refreshed').toContain(t('fleet.alarms.refresh'));
    // The three filters sit in the dark bar, each with its icon.
    expect(SOURCE).toContain('DARK_FILTER_BAR');
    expect((SOURCE.match(/<FilterWithIcon\s/g) ?? []).length).toBe(3);
  });
});

// ── 1c. «كبر الخط وحسن تشبع الالوان» — the table's own look ──────────────────

describe('the table — «كبر الخط وحسن تشبع الالوان»', () => {
  /** Every `<tr>` of the body, one string per row. */
  const bodyRows = (markup: string): string[] => tbody(markup).split('<tr').slice(1);

  it('writes every figure in Latin digits with a comma, and the date year first', () => {
    const markup = render({
      qc: client([
        alarm('150', 'red', { remainingKm: -1250, sinceServiceKm: 11250, daysWithoutReading: 3 }),
        alarm('151', 'yellow', { remainingKm: 500 }),
      ]),
    });
    const body = tbody(markup);
    expect(body, 'since the service').toContain('>11,250<');
    expect(body, 'the days nobody read').toContain('>3<');
    expect(body, 'the overdue figure').toContain('>1,250<');
    expect(body, 'the distance left').toContain('>500<');
    expect(body, 'the last service').toContain('>2026/08/01<');
    expect(body, 'no Arabic-Indic digit anywhere in the table').not.toMatch(/[٠-٩]/);
    // The overdue distance is still SAID as overdue, never as a bare minus.
    const [overdue] = translate('ar', 'fleet.dashboard.overdueKm', { km: '|' }).split('|');
    expect(body, 'the words keep their face, the figure takes the boards’').toContain(
      `${overdue}<span dir="ltr"`,
    );
    expect(body.replace(/<[^>]*>/g, ' ')).not.toMatch(/[-−]\s*1,250/);
  });

  it('centres every value and every heading, as the drivers board does', () => {
    const markup = render();
    const heads = [
      ...markup.slice(markup.indexOf('<thead'), markup.indexOf('</thead>')).matchAll(/<th [^>]*>/g),
    ];
    expect(heads.length).toBe(7);
    for (const [th] of heads) expect(th).toContain('text-center');
    for (const row of bodyRows(markup)) {
      const cells = [...row.matchAll(/<td [^>]*>/g)];
      expect(cells.length).toBe(7);
      for (const [td] of cells) expect(td).toContain('text-center');
    }
  });

  it('paints the level SOLID and the distance left in the car’s colour', () => {
    const [red, yellow, quiet] = bodyRows(render()) as [string, string, string];
    expect(red, 'a solid red pill').toContain('bg-red-600 text-white');
    expect(yellow, 'a solid amber pill').toContain('bg-amber-400 text-amber-950');
    expect(quiet, 'the quiet car stays grey').not.toMatch(/bg-(?:red|amber)-/);
    expect(red, 'overdue in red').toContain('text-red-700 dark:text-red-400');
    expect(yellow, 'nearly due in amber').toContain('text-amber-800 dark:text-amber-400');
    expect(quiet, 'clear in green').toContain('text-emerald-700 dark:text-emerald-400');
  });

  it('draws an absent value as the boards’ grey dash', () => {
    const markup = render({
      qc: client([
        alarm('150', 'none', {
          remainingKm: null,
          sinceServiceKm: null,
          lastServiceAt: null,
          lastServiceVisitId: null,
          noAlarmReason: 'noService',
        }),
      ]),
    });
    // The branch (none on file), since, days, remaining and the date: five dashes, each the same
    // grey.
    expect(tbody(markup).split('<span class="text-slate-400">—</span>').length - 1).toBe(5);
  });

  it('takes the type a size up on THIS page only, from its own wrapper', () => {
    // One element more specific than the board table's own `td` / `th` sizes, so it wins at
    // every screen width without touching the table every other board shares.
    expect(SOURCE).toContain('[&_tbody_td]:!text-base');
    expect(SOURCE).toContain('[&_thead_th]:!text-sm');
    expect(SOURCE).toContain('BIG_TYPE,');
    const shared = readFileSync(join(HERE, 'pages/VehiclesListPage.tsx'), 'utf8');
    expect(shared, 'the shared board table is not where it changed').not.toContain(
      '[&_tbody_td]:!text-base',
    );
  });
});

// ── 2. OR inside a filter, AND across them ──────────────────────────────────

describe('what the filters keep', () => {
  it('keeps every row when nothing is chosen', () => {
    expect(shown(render())).toEqual(['150', '151', '152']);
  });

  it('ORs the chosen vehicles: code ∈ selected', () => {
    const markup = render({ route: '/fleet/maintenance-alarms?vehicleCodes=150,152' });
    expect(shown(markup)).toEqual(['150', '152']);
  });

  it('ORs the chosen levels: level ∈ selected', () => {
    const markup = render({ route: '/fleet/maintenance-alarms?level=red,yellow' });
    expect(shown(markup)).toEqual(['150', '151']);
  });

  it('ANDs the two filters together', () => {
    // (150 OR 151) AND (red OR yellow) — 152 fails the vehicle test, and a red car outside the
    // chosen pair would fail it too.
    const markup = render({
      route: '/fleet/maintenance-alarms?vehicleCodes=150,151,152&level=red,yellow',
    });
    expect(shown(markup)).toEqual(['150', '151']);

    const narrow = render({ route: '/fleet/maintenance-alarms?vehicleCodes=152&level=red,yellow' });
    expect(shown(narrow), 'the quiet car is not red or yellow, so nothing survives').toEqual([]);
  });

  it('still reads a bookmarked single value the way it always did', () => {
    expect(shown(render({ route: '/fleet/maintenance-alarms?level=red' }))).toEqual(['150']);
  });

  it('sorts red first and most-overdue first, whatever the filter', () => {
    const board = [
      alarm('9', 'yellow'),
      alarm('8', 'red', { remainingKm: -50 }),
      alarm('7', 'red', { remainingKm: -900 }),
    ];
    expect(shown(render({ qc: client(board) }))).toEqual(['7', '8', '9']);
  });
});

// ── 2b. «الفرع» — the CAR's branch today ───────────────────────────────────

describe('«الفرع» on the alarms board — the CAR’s branch today', () => {
  // «عاوز الفرع اللى العربيه متعينه عليه» (owner 2026-12-08): the branch the car is assigned to
  // now, read with the car by the server (`branchId`), named and filtered here as on «الصيانة».
  const heads = (markup: string): string[] =>
    [
      ...markup
        .slice(markup.indexOf('<thead'), markup.indexOf('</thead>'))
        .matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/g),
    ].map((m) => (m[1] as string).replace(/<[^>]*>/g, '').trim());
  const headTag = (markup: string, index: number): string =>
    [
      ...markup
        .slice(markup.indexOf('<thead'), markup.indexOf('</thead>'))
        .matchAll(/<th\b[^>]*>[\s\S]*?<\/th>/g),
    ].map((m) => m[0])[index] as string;
  /** The text of every cell of the FIRST body row. */
  const firstRow = (markup: string): string[] => {
    const row = tbody(markup).split('<tr').slice(1)[0] ?? '';
    return [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map((m) =>
      (m[1] as string).replace(/<[^>]*>/g, '').trim(),
    );
  };
  const column = SOURCE.slice(SOURCE.indexOf("key: 'branch',"));
  const columnSource = column.slice(0, column.indexOf('\n    },\n'));

  const BRANCHED: FleetMaintenanceAlarmDto[] = [
    alarm('150', 'red', { branchId: B1 }),
    alarm('151', 'yellow', { branchId: B1 }),
    alarm('152', 'none', { branchId: B1 }),
    alarm('160', 'red', { branchId: B2 }),
    alarm('161', 'yellow', { branchId: B2 }),
    alarm('170', 'red', { branchId: CLOSED }),
    alarm('180', 'red', { branchId: null }),
  ];
  const at = (route: string): string[] =>
    shown(render({ route: `/fleet/maintenance-alarms${route}`, qc: client(BRANCHED) }));

  it('sits right after «السيارة», under the registry’s own «الفرع»', () => {
    const head = heads(render());
    expect(head[0]).toBe(VEHICLE);
    expect(head[1]).toBe(t('fleet.vehicles.columns.branch'));
    expect(head[1]).toBe('الفرع');
  });

  it('names the car’s branch from the row — a CLOSED branch by its name too', () => {
    const cairo = render({ qc: client([alarm('150', 'red', { branchId: B1 })]) });
    expect(firstRow(cairo)[1]).toBe('القاهرة');
    const closed = render({ qc: client([alarm('150', 'red', { branchId: CLOSED })]) });
    expect(firstRow(closed)[1], 'named from the list that keeps closed branches').toBe('فرع مغلق');
    expect(SOURCE).toContain('useBranchNames()');
    expect(columnSource).toContain('carBranch(alarm)');
    expect(SOURCE, 'the cell is not named from the pickers’ active-only list').not.toContain(
      'useBranchOptions',
    );
  });

  it('prints a dash — never the id — for a car with no branch or an id no branch answers', () => {
    const none = render({ qc: client([alarm('150', 'red')]) });
    expect(firstRow(none)[1]).toBe('—');
    const unknown = render({
      qc: client([alarm('150', 'red', { branchId: '64b1f0bbbbbbbbbbbbbbbb99' })]),
    });
    expect(firstRow(unknown)[1]).toBe('—');
    expect(tbody(unknown)).not.toContain('64b1f0bbbbbbbbbbbbbbbb99');
    for (const markup of [none, unknown]) {
      expect(tbody(markup)).not.toContain('null');
      expect(tbody(markup)).not.toContain('undefined');
    }
  });

  it('carries no sort arrow, as on «الصيانة»', () => {
    const head = headTag(render(), 1);
    expect(head, 'a plain header, no button').not.toContain('<button');
    expect(head).not.toContain('<svg');
    expect(columnSource).not.toContain('sortable');
  });

  it('`branch` keeps the branch’s cars only, and a car with no branch never matches', () => {
    expect(at(`?branch=${B1}`)).toEqual(['150', '151', '152']);
    expect(at(`?branch=${B2}`)).toEqual(['160', '161']);
    // Several branches at once: OR inside the filter.
    expect(at(`?branch=${B1},${CLOSED}`)).toEqual(['150', '170', '151', '152']);
    expect(at(''), 'nothing picked keeps every car, the branchless one too').toContain('180');
    expect(at(`?branch=${B1},${B2},${CLOSED}`)).not.toContain('180');
  });

  it('under a branch, ticking the other level shows the branch’s cars of BOTH levels (D2)', () => {
    // It used to be impossible: the dashboard sent the red cars as codes, and «أصفر» added nothing.
    expect(at(`?level=red&branch=${B1}`)).toEqual(['150']);
    expect(at(`?level=red,yellow&branch=${B1}`)).toEqual(['150', '151']);
    expect(at(`?level=yellow&branch=${B2}`)).toEqual(['161']);
  });

  it('ANDs with the cars and the level', () => {
    expect(at(`?vehicleCodes=150,160&branch=${B1}`)).toEqual(['150']);
    expect(at(`?vehicleCodes=150,160&branch=${B1}&level=yellow`)).toEqual([]);
    // An old bookmark of a level and its cars still reads exactly as it says.
    expect(at('?level=red&vehicleCodes=150,160')).toEqual(['150', '160']);
  });

  it('counts the filtered set', () => {
    const markup = render({
      route: `/fleet/maintenance-alarms?level=red,yellow&branch=${B1}`,
      qc: client(BRANCHED),
    });
    expect(markup).toContain(`>${translate('ar', 'fleet.vehicles.count', { count: '2' })}</span>`);
  });

  it('is on the bar for every reader with a choice, several at once, cleared by «مسح» and remembered', () => {
    const filter = pickerSource('<BranchFilterSelect', '<BranchFilterSelect');
    expect(filter).toContain('clearable');
    expect(filter).toContain('value={branchIds}');
    // Drawn on a bare visit (the first test above) for the company and a reader of several
    // branches; not for a one-branch reader, who has nothing to choose (fleet A7 — the twelve
    // boards' `fleet-branch-reach.spec.tsx`). The pick is kept to the reader's branches.
    expect(SOURCE).toContain("csv(sp.get('branch')),");
    expect(SOURCE).toContain('const branchIds = branchFilter.branchIds;');
    expect(SOURCE).toContain('{branchFilter.visible && (');
    expect(SOURCE).toMatch(/onClear=\{\(\) => patch\(\{[^}]*branch: null[^}]*\}\)\}/u);
    expect(SOURCE).toMatch(/hasActiveFilters=\{[^}]*branchIds\.length > 0/u);
    // Right after the car filter: the car → «الفرع» → the alarm.
    const barSource = SOURCE.slice(SOURCE.indexOf('<FilterBar'), SOURCE.indexOf('</FilterBar>'));
    const car = barSource.indexOf('<VehicleCodeFilter');
    const branchAt = barSource.indexOf('<BranchFilterSelect');
    const level = barSource.indexOf("t('fleet.alarms.allAlarms')");
    expect(car).toBeLessThan(branchAt);
    expect(branchAt).toBeLessThan(level);
  });

  it('goes into the Excel file right after the car, named as the cell names it', () => {
    const sheet = SOURCE.slice(
      SOURCE.indexOf('const exportSheet'),
      SOURCE.indexOf('const runExport'),
    );
    expect(sheet).toMatch(
      /t\('fleet\.odometer\.columns\.vehicle'\),\s*t\('fleet\.vehicles\.columns\.branch'\),\s*t\('fleet\.alarms\.columns\.level'\),/u,
    );
    // An empty cell for a car with no branch, as on «الصيانة».
    expect(sheet).toMatch(/alarm\.code,\s*carBranch\(alarm\) \?\? '',/u);
  });
});

// ── 2c. What the board remembers, and the order of «أيام بدون قراءة» ────────

describe('what the board remembers across visits', () => {
  /** The board's declaration, read off the source — the list the hook is handed. */
  const declaredNames = (): string[] => {
    const declared = SOURCE.match(/const REMEMBERED_FILTERS = \[([^\]]*)\] as const;/u)?.[1] ?? '';
    return [...declared.matchAll(/'([^']+)'/g)].map((m) => m[1] as string);
  };

  it('declares the levels, the branches and the order — never a one-car view (D4)', () => {
    // D4 (owner 2026-12-08: «أيوه صلّحهم كلهم»): the dashboard's «فتح» and the odometer's reason
    // card open the board on one car through `vehicleCodes`, read but not kept.
    const names = declaredNames();
    expect(names).toEqual(['level', 'branch', 'sort']);
    expect(names).not.toContain('vehicleCodes');
    // Still READ: a one-car link and an old bookmark keep working.
    expect(SOURCE).toContain("const vehicleCodes = csv(sp.get('vehicleCodes'));");
  });

  it('a one-car arrival keeps nothing — the next sidebar visit opens on every car', () => {
    // What D4 costs, as the shared hook decides it. Until the owner says otherwise, a «فتح» from the
    // dashboard REPLACES the kept view rather than leaving it alone, and the comment over the
    // declaration says so.
    const names = declaredNames();
    // The reader left the board on the red cars of one branch.
    const kept = rememberedOnly(
      new URLSearchParams(`level=red&branch=${B1}&sort=level:asc`),
      names,
    );
    expect(kept).not.toBe('');
    // «فتح» arrives on one car: the address says something, so nothing is restored over it…
    const arrival = new URLSearchParams('vehicleCodes=150');
    expect(
      runFilterPass({
        settled: false,
        navigating: false,
        current: arrival.toString(),
        saved: kept,
        fallback: '',
      }),
    ).toEqual({ restore: '', record: true });
    // …and the view it records is the declared part of THAT address — nothing at all.
    expect(rememberedOnly(arrival, names)).toBe('');
    // So the next bare visit has nothing to put back, and the board opens unfiltered.
    expect(chooseInitialView('', rememberedOnly(arrival, names), '')).toBe('');

    // The comment over the declaration tells it the same way, and credits D4 to the owner's own
    // words — no sentence of ours inside his quotation marks.
    const at = SOURCE.indexOf('const REMEMBERED_FILTERS');
    // The comment's own words, its ` * ` line leaders dropped.
    const doc = SOURCE.slice(SOURCE.lastIndexOf('/**', at), at)
      .replace(/\n\s*\*(?!\/)/gu, ' ')
      .replace(/\s+/gu, ' ');
    expect(doc).toContain('(D4, owner 2026-12-08: «أيوه صلّحهم كلهم»)');
    expect(doc).toContain('the next visit from the sidebar opens on every car');
    expect(doc, 'no English words inside the owner’s quotation marks').not.toMatch(
      /«[^»]*[A-Za-z]/u,
    );
  });
});

describe('«أيام بدون قراءة» — its arrow sorts by the days (D5)', () => {
  const board = [
    alarm('150', 'red', { daysWithoutReading: 0 }),
    alarm('151', 'yellow', { daysWithoutReading: 5 }),
    alarm('152', 'none', { daysWithoutReading: 2 }),
  ];
  const sorted = (sort: string): string[] =>
    shown(render({ route: `/fleet/maintenance-alarms?sort=${sort}`, qc: client(board) }));

  it('most days first, and the reverse', () => {
    expect(sorted('daysWithoutReading:desc')).toEqual(['151', '152', '150']);
    expect(sorted('daysWithoutReading:asc')).toEqual(['150', '152', '151']);
  });

  it('the sort value is the days, not «nothing»', () => {
    expect(SOURCE).toContain("if (key === 'daysWithoutReading') return alarm.daysWithoutReading;");
  });
});

// ── 3. Where the options come from ──────────────────────────────────────────

describe('the vehicle options', () => {
  it('come from the BOARD, not from a second call to the registry', () => {
    // Nothing seeds a vehicle-registry key in this suite, so a trigger that can still name every
    // car proves the options were read off the board the screen already holds.
    expect(SOURCE, 'no registry hook').not.toContain('useVehicles');
    expect(shown(render())).toEqual(['150', '151', '152']);
  });

  it('keeps a chosen code the board no longer reports, so the filter can be unset', () => {
    const markup = render({ route: '/fleet/maintenance-alarms?vehicleCodes=999' });
    expect(triggers(markup)[VEHICLE], 'still named in the trigger').toBe('999');
    expect(shown(markup), 'and it matches nothing on the board').toEqual([]);
  });
});

// ── 4. A selection assembled across SEVERAL searches ────────────────────────

describe('searching the car picker', () => {
  // A fleet outgrows a dropdown, so the picker carries a search box and the reader narrows to a
  // handful, ticks them, narrows to a different handful, and ticks those too. The property that
  // makes that work is that the search only decides what is VISIBLE: the selection lives in the
  // URL, above the component, so nothing the search does can drop it.
  //
  // The interaction itself needs a DOM and is verified in a browser. What a node test can hold is
  // the contract underneath it — and that contract is what a future change would break.

  const BIG: FleetMaintenanceAlarmDto[] = [
    alarm('150', 'red'),
    alarm('151', 'yellow'),
    alarm('152', 'red'),
    alarm('153', 'none'),
    alarm('161', 'yellow'),
    alarm('165', 'red'),
    alarm('166', 'none'),
    alarm('170', 'yellow'),
    alarm('171', 'none'),
    alarm('172', 'red'),
  ];

  it('keeps a selection assembled from TWO different searches', () => {
    // «15» → tick 150 and 152; «16» → tick 161 and 165. This is the end state that produces, and
    // all four have to survive into the trigger, the URL round-trip and the table.
    const markup = render({
      route: '/fleet/maintenance-alarms?vehicleCodes=150,152,161,165',
      qc: client(BIG),
    });
    expect(triggers(markup)[VEHICLE], 'the first two are named, the tail counted').toBe(
      '150, 152 +2',
    );
    expect(shown(markup)).toEqual(['150', '152', '165', '161']);
  });

  it('narrows nothing itself — the search box is the component’s, over the WHOLE board', () => {
    // If the page ever handed the picker a slice, or took the search over from it, typing would
    // quietly answer "which of these few" instead of "which car". Both are guarded here because
    // neither is visible from the closed trigger a node test can read.
    const picker = pickerSource('<VehicleCodeFilter', '<VehicleCodeFilter');
    expect(picker, 'the options are the board').toContain('options={vehicleOptions}');
    // This screen passes its own options, so the shared control skips the registry search that
    // the other five use — see `VehicleCodeFilter`, where `remote` is false without them.
    expect(picker, 'the component does its own searching').not.toContain('onSearch');
    expect(SOURCE, 'the board is never trimmed before it becomes options').not.toMatch(
      /alarmsQuery\.data[\s\S]{0,80}\.slice\(/,
    );
  });

  it('keeps its search box even when the board reports FEWER than seven cars', () => {
    // `MultiSelect` shows the box at `options.length >= searchThreshold`, and its default of 7 is
    // right for a fixed vocabulary — a handful of statuses is read, not searched. A fleet is not
    // that: its length is whatever the board reports today, and a control that grows a search box
    // on Tuesday and loses it on Wednesday teaches nobody where to type.
    //
    // Two halves, both checkable, and the rule they compose is `length >= 0`, which always holds:
    // Asked for once, in the control every screen shares, rather than screen by screen.
    const control = readFileSync(join(HERE, 'components/VehicleCodeFilter.tsx'), 'utf8');
    expect(control, 'the box is unconditional').toContain('searchThreshold={0}');

    const small = [alarm('150', 'red'), alarm('151', 'yellow'), alarm('152', 'none')];
    expect(boardVehicleOptions(small, []).length, 'a board too small for the default').toBeLessThan(
      7,
    );
    expect(shown(render({ qc: client(small) })), 'and the screen still works').toEqual([
      '150',
      '151',
      '152',
    ]);
  });

  it('leaves the ALARM picker on the component default — this is one screen’s car list, not a rule', () => {
    // Three levels are read at a glance. Forcing a search box onto them would be noise, and it
    // would also mean the change had leaked out of the filter it was meant for.
    expect(pickerSource("t('fleet.alarms.allAlarms')")).not.toContain('searchThreshold');
  });

  it('offers every car on the board, so the search has all of them to find', () => {
    // Read through the table rather than the closed dropdown: the options are built from the same
    // board the rows come from, so a full table is a full option list.
    expect(shown(render({ qc: client(BIG) }))).toHaveLength(BIG.length);
  });

  it('cannot lose a chosen car by changing the search, because the URL holds it', () => {
    // The selection is a URL parameter read on every render — not component state the search can
    // reset. Re-rendering with the same route from a different board proves the selection is not
    // derived from what happens to be visible.
    const route = '/fleet/maintenance-alarms?vehicleCodes=150,161';
    expect(triggers(render({ route, qc: client(BIG) }))[VEHICLE]).toBe('150, 161');
    // Even against a board that reports neither of them, both are still named and un-tickable.
    expect(triggers(render({ route, qc: client([alarm('900', 'red')]) }))[VEHICLE]).toBe(
      '150, 161',
    );
  });
});

// ── 5. The board is still fetched whole ─────────────────────────────────────

describe('the request', () => {
  it('carries no filter at all — the narrowing is the in-memory projection it always was', () => {
    const api = readFileSync(join(HERE, 'api/fleet-api.ts'), 'utf8');
    // BOTH doors to the projection — the odometer's and the maintenance one — and neither builds
    // a query string: the board is fetched whole and narrowed in memory, as it always was.
    for (const [fn, path] of [
      ['listMaintenanceAlarms', '/fleet/odometer/alarms'],
      ['listMaintenanceAlarmsForMaintenance', '/fleet/maintenance/alarms'],
    ] as const) {
      const decl = api.slice(api.indexOf(`export const ${fn} =`));
      const body = decl.slice(0, decl.indexOf(';'));
      expect(body, `${fn} calls ${path}`).toContain(`'${path}'`);
      expect(body, `${fn} builds no query string`).not.toContain('buildQuery');
    }
    // And the page asks for the board once, without parameters of its own.
    expect(SOURCE).toContain('useMaintenanceAlarms()');
  });
});
