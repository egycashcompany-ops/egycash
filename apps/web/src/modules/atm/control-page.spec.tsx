// /atm/control «بيانات التغذية والخطوط», rendered from a pre-filled query cache
// (docs/12-planning/atm-settlements-phase1.md §9.7, §10.4):
//
//   · «إنشاء الخطوط من القطاعات» only when the reader reaches the map (`can.zones`);
//   · «لم يُوزّع بعد» is the first group of the routes tab, and cancelled lines are not in it;
//   · tab 1 carries the seals paper's TYPE and HUB as «النوع» and «المنطقة»;
//   · the routes tab is for manage, the prints for print;
//   · a duplicate shows ⚠ (warning only);
//   · a line of a bank added to the catalog (DEC-35) is named from `GET /atm/banks`;
//   · the day and the tabs sit in the header, on the title's line, before the prints
//     (2026-11-02), and the data tab has a column filter per column («فلتر لكل عمود», then «لأ
//     عايز الفلتر الكبير اللى فوق الجداول يكون Drop Down بـ Multi select»): a drop-down list of
//     the values its cells show, several of them pickable; the routes tab has none.
//
// Every code, QR, seal and name below is synthetic.
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import {
  ATM_BANK_SEED,
  type AtmBankDto,
  type AtmControlDayDto,
  type Locale,
  type MeDto,
} from '@ecms/contracts';
import { localeSlice } from '../../store/localeSlice';
import { authSlice } from '../../store/authSlice';
import { uiSlice } from '../../store/uiSlice';
import { translate } from '../../platform/localization/i18n';
import { ControlPage } from './pages/ControlPage';
import {
  CONTROL_LINE_COLUMNS,
  controlLineText,
  filterControlLines,
  routeNames,
} from './components/settlements/ControlDataTab';
import { makeBankLookup } from './lib/bank-catalog';
import { sortItems } from './components/settlements/ControlRoutesTab';
import { controlDayKey } from './api/settlements-queries';
import { atmBanksKey } from './api/atm-queries';

// The column lists' picks, set per test: a static render cannot open a list to pick from it. Empty
// by default, so every other test renders the day unfiltered.
let columnValues: Record<string, string[]> = {};
vi.mock('../../shared/ui/useColumnFilters', () => ({
  useColumnFilters: () => ({
    values: columnValues,
    set: () => {},
    clear: () => {},
    active: Object.values(columnValues).some((value) => value.length > 0),
    generation: 0,
  }),
}));

const t = (key: string, params?: Record<string, string | number>): string =>
  translate('ar', key, params);

const BRANCH = '66a000000000000000000031';
const PLAN = '66c000000000000000000031';
const ROUTE = '66b000000000000000000031';

type ControlLine = AtmControlDayDto['lines'][number];

const line = (n: number, over: Partial<ControlLine> = {}): ControlLine => ({
  lineId: `66d0000000000000000002${String(n).padStart(2, '0')}`,
  planId: PLAN,
  bankCode: 'BRK',
  serial: 300 + n,
  lineStatus: 'issued',
  kind: 'machine',
  machineCode: `BRKN92${String(n).padStart(2, '0')}`,
  machineName: `ماكينة اختبار ${String(n)}`,
  area: 'منطقة تجريبية',
  hubLabel: `HUB-T-${String(n)}`,
  zoneName: null,
  typeLabel: `SYN-TYPE-${String(n)}`,
  spareCode: null,
  run: 1,
  scheduleTime: '09:00',
  egpTotalMinor: 30_000_000,
  bags: [{ bag: 1, slots: [1, 2], qr: null }],
  seals: [
    { slot: 1, denomination: 200, notes: 1000, value: null },
    { slot: 2, denomination: 100, notes: 1000, value: null },
  ],
  progress: { captured: 0, required: 3 },
  preparationStatus: 'none',
  routeId: null,
  duplicates: [],
  ...over,
});

const day = (over: Partial<AtmControlDayDto> = {}): AtmControlDayDto => ({
  branch: { id: BRANCH, name: { ar: 'فرع تجريبي', en: 'SYN branch' } },
  date: '2026-10-28',
  can: { manage: true, print: true, zones: true },
  plans: [{ planId: PLAN, bankCode: 'BRK', lines: 3, prepared: 1 }],
  lines: [
    line(1, {
      lineStatus: 'prepared',
      preparationStatus: 'prepared',
      routeId: ROUTE,
      bags: [{ bag: 1, slots: [1, 2], qr: 'QR-T-0301' }],
      seals: [
        { slot: 1, denomination: 200, notes: 1000, value: 'SEAL-T-3011' },
        { slot: 2, denomination: 100, notes: 1000, value: 'SEAL-T-3012' },
      ],
      duplicates: [
        {
          field: 'bag',
          bag: 1,
          matches: [{ outsideReach: true }],
          crossKind: false,
        },
      ],
    }),
    line(2),
    line(3, { lineStatus: 'cancelled' }),
  ],
  routes: [
    {
      id: ROUTE,
      version: 0,
      name: 'خط تجريبي 1',
      leaderName: 'قائد تجريبي',
      order: 1,
      zoneId: null,
      lines: 1,
      machines: 1,
      bags: 1,
      notPrepared: 0,
    },
  ],
  unassigned: 1,
  ...over,
});

const store = () =>
  configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale: 'ar' as Locale, dir: 'rtl' as const },
      auth: {
        me: {
          id: 'u1',
          permissions: { 'atmControl.view': 'branch', 'atmControl.manage': 'branch' },
        } as unknown as MeDto,
        status: 'signedIn' as const,
      },
      ui: { theme: 'light' as const, sidebarOpen: false },
    },
  });

/** `GET /atm/banks`: the six seeds and a synthetic bank added since. */
const CATALOG: AtmBankDto[] = [
  ...ATM_BANK_SEED.map((seed) => ({ ...seed, isSeed: true, hasIdFormat: true })),
  {
    code: 'QNB',
    name: { ar: 'بنك تجريبي سابع', en: 'SYN Seventh Bank' },
    color: '#7030A0',
    opsLabel: 'QNB',
    sortOrder: 70,
    isSeed: false,
    hasIdFormat: false,
  },
].map((bank, i) => ({
  ...bank,
  id: `66e0000000000000000000${String(i).padStart(2, '0')}`,
  formerOpsLabels: [],
  isActive: true,
  version: 1,
  createdAt: '2026-10-01T00:00:00.000Z',
  updatedAt: '2026-10-01T00:00:00.000Z',
}));

const render = (dto: AtmControlDayDto, tab: 'data' | 'routes'): string => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(controlDayKey(null, null), dto);
  qc.setQueryData(atmBanksKey(), CATALOG);
  const url = tab === 'routes' ? '/atm/control?tab=routes' : '/atm/control';
  return renderToStaticMarkup(
    <Provider store={store()}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[url]}>
          <ControlPage />
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

/** The markup of the header's toolbar slot (`PageHeader toolbar`), alone — '' when there is none. */
const toolbarOf = (html: string): string => {
  const at = html.indexOf('data-page-toolbar="true"');
  if (at < 0) return '';
  const open = html.lastIndexOf('<div', at);
  const tags = /<div\b|<\/div>/g;
  tags.lastIndex = open;
  let depth = 0;
  for (let m = tags.exec(html); m !== null; m = tags.exec(html)) {
    depth += m[0] === '</div>' ? -1 : 1;
    if (depth === 0) return html.slice(open, m.index + m[0].length);
  }
  return '';
};

describe('the routes tab', () => {
  it('offers «إنشاء الخطوط من القطاعات» only with map reach', () => {
    expect(render(day(), 'routes')).toContain(t('atm.control.fromZones'));
    const noZones = render(day({ can: { manage: true, print: true, zones: false } }), 'routes');
    expect(noZones).not.toContain(t('atm.control.fromZones'));
    expect(noZones).toContain(t('atm.control.newRoute'));
  });

  it('puts «لم يُوزّع بعد» first, then the routes', () => {
    const html = render(day(), 'routes');
    const unassigned = html.indexOf('data-route-group="unassigned"');
    const route = html.indexOf(`data-route-group="${ROUTE}"`);
    expect(unassigned).toBeGreaterThan(-1);
    expect(route).toBeGreaterThan(unassigned);
    expect(html).toContain(t('atm.control.unassigned', { n: '1' }));
  });

  it('keeps a cancelled line off the routes; each line sits in exactly one group', () => {
    const html = render(day(), 'routes');
    const group = (id: string): string => {
      const start = html.indexOf(`data-route-group="${id}"`);
      return html.slice(start, html.indexOf('</section>', start));
    };
    expect(group('unassigned')).toContain(`data-route-item="${line(2).lineId}"`);
    expect(group('unassigned')).not.toContain(`data-route-item="${line(1).lineId}"`);
    expect(group(ROUTE)).toContain(`data-route-item="${line(1).lineId}"`);
    expect(html).not.toContain(`data-route-item="${line(3).lineId}"`);
  });

  it('a line whose route is not a live route of the day is «لم يُوزّع بعد», never on no list', () => {
    const GONE = '66b000000000000000000039';
    const dto = day({ lines: [line(1, { routeId: ROUTE }), line(2, { routeId: GONE })] });
    const html = render(dto, 'routes');
    const start = html.indexOf('data-route-group="unassigned"');
    const group = html.slice(start, html.indexOf('</section>', start));
    expect(group).toContain(`data-route-item="${line(2).lineId}"`);
    expect(group).toContain(t('atm.control.unassigned', { n: '1' }));
    const data = render(dto, 'data');
    const row = data.indexOf(`data-control-line="${line(2).lineId}"`);
    expect(data.slice(row, data.indexOf('</tr>', row))).toContain(
      t('atm.control.unassignedOption'),
    );
  });

  it('names the route with its leader, machines and bags', () => {
    expect(render(day(), 'routes')).toContain(
      t('atm.control.routeSummary', { leader: 'قائد تجريبي', n: '1', b: '1' }),
    );
  });

  it('is not offered without manage — the page stays on the data tab', () => {
    const html = render(day({ can: { manage: false, print: true, zones: true } }), 'routes');
    expect(html).not.toContain('data-control-tab="routes"');
    expect(html).not.toContain('data-control-routes');
    expect(html).toContain('data-control-lines');
  });
});

describe('the data tab', () => {
  const html = render(day(), 'data');

  it('carries «النوع» and «المنطقة» — the seals paper’s TYPE and HUB', () => {
    const head = html.slice(html.indexOf('<thead'), html.indexOf('</thead>'));
    expect(head).toContain(`>${t('atm.control.column.type')}<`);
    expect(head).toContain(`>${t('atm.settlement.area')}<`);
    expect(html).toContain('SYN-TYPE-1');
    expect(html).toContain('HUB-T-1');
  });

  it('lists every issued, prepared and cancelled line with its bags, seals and route', () => {
    for (const n of [1, 2, 3]) expect(html).toContain(`data-control-line="${line(n).lineId}"`);
    expect(html).toContain('QR-T-0301');
    expect(html).toContain(t('atm.control.sealsProgress', { n: '2', m: '2' }));
    expect(html).toContain('خط تجريبي 1');
    expect(html).toContain(t('atm.control.unassignedOption'));
  });

  it('marks a duplicate QR with ⚠, without naming a line out of reach', () => {
    expect(html).toContain('data-control-duplicate="bag"');
    expect(html).toContain(t('atm.prep.duplicate.outsideReach'));
  });

  it('clips the ⚠’s screen-reader text inside its scroll box — no page-wide scroll (LIVE-5)', () => {
    // `sr-only` is `position: absolute`: an `overflow-x-auto` box clips it only when positioned.
    expect(html).toContain('sr-only');
    const scrollers = [...html.matchAll(/class="([^"]*\boverflow-x-auto\b[^"]*)"/g)].map(
      (m) => m[1],
    );
    expect(scrollers.length).toBeGreaterThan(0);
    for (const cls of scrollers) expect(cls?.split(' ')).toContain('relative');
  });

  it('prints for the print key, and not without it', () => {
    expect(html).toContain('data-control-action="handover"');
    expect(html).toContain('data-control-action="routes"');
    const readOnly = render(day({ can: { manage: false, print: false, zones: false } }), 'data');
    expect(readOnly).not.toContain('data-control-action');
  });
});

describe('a bank added to the catalog (DEC-35)', () => {
  it('names its lines and its print from the catalog, beside the workbook’s own banks', () => {
    const html = render(
      day({
        plans: [
          { planId: PLAN, bankCode: 'BRK', lines: 3, prepared: 1 },
          { planId: '66c000000000000000000032', bankCode: 'QNB', lines: 1, prepared: 0 },
        ],
        lines: [line(1), line(4, { bankCode: 'QNB', machineCode: 'QNB0001' })],
      }),
      'data',
    );
    expect(html).toContain('بنك تجريبي سابع');
    expect(html).toContain('بنك البركة');
    expect(html).not.toMatch(/>QNB</);
  });
});

describe('sorting the items of a group', () => {
  it('by serial, or by area then serial', () => {
    const a = line(5, { serial: 9, hubLabel: 'ب' });
    const b = line(6, { serial: 2, hubLabel: 'أ' });
    const c = line(7, { serial: 4, hubLabel: 'ب' });
    expect(sortItems([a, b, c], 'serial').map((l) => l.serial)).toEqual([2, 4, 9]);
    expect(sortItems([a, b, c], 'area').map((l) => l.serial)).toEqual([2, 4, 9]);
    expect(sortItems([a, c, b], 'area').map((l) => l.hubLabel)).toEqual(['أ', 'ب', 'ب']);
  });
});

describe('the toolbar on the title’s line (2026-11-02)', () => {
  it('puts the day and the tabs inside the header; the prints stay its actions', () => {
    const html = render(day(), 'data');
    const toolbar = toolbarOf(html);
    expect(toolbar).toContain('data-control-toolbar="true"');
    expect(toolbar).toContain('id="control-day"');
    expect(toolbar).toContain('role="tablist"');
    expect(toolbar).toContain('data-control-tab="routes"');
    expect(toolbar).not.toContain('data-control-action');
    expect(html).toContain('data-control-action="handover"');
    expect(html.indexOf('<h1')).toBeLessThan(html.indexOf('data-page-toolbar'));
  });
});

describe('the data tab’s column lists (2026-11-02, «فلتر لكل عمود», a Multi select drop-down)', () => {
  const context = {
    t,
    locale: 'ar' as const,
    banks: makeBankLookup(CATALOG),
    routeName: routeNames(day()),
  };
  const unassigned = t('atm.control.unassignedOption');
  const ids = (values: Record<string, string[]>): string[] =>
    filterControlLines(day().lines, values, context).map((l) => l.lineId);
  /** The data tab, its lists holding these picks. */
  const withPicks = (values: Record<string, string[]>): string => {
    columnValues = values;
    try {
      return render(day(), 'data');
    } finally {
      columnValues = {};
    }
  };
  /** One column's list in the filter row: its trigger, from the list's marker to its cell's end. */
  const listOf = (html: string, key: string): string => {
    const at = html.indexOf(`data-column-filter="${key}"`);
    return at < 0 ? '' : html.slice(at, html.indexOf('</th>', at));
  };
  const shownLines = (html: string): string[] =>
    [...html.matchAll(/data-control-line="([^"]+)"/g)].map((m) => m[1] ?? '');

  it('draws one list per column under the head, none for the seals toggle', () => {
    const html = render(day(), 'data');
    const head = html.slice(html.indexOf('data-control-lines'), html.indexOf('</thead>'));
    expect(head).toContain('data-column-filters="true"');
    expect([...head.matchAll(/data-column-filter="([^"]+)"/g)].map((m) => m[1])).toEqual(
      CONTROL_LINE_COLUMNS.map((c) => c.key),
    );
    // Each a drop-down named after its column, saying «الكل» while nothing is picked.
    for (const column of CONTROL_LINE_COLUMNS) {
      const list = listOf(head, column.key);
      expect(list).toContain('aria-haspopup="listbox"');
      expect(list).toContain(
        `aria-label="${t('atm.common.filterColumn', { column: t(column.header) })}"`,
      );
      expect(list).toContain(`>${t('common.filters.all')}<`);
    }
    expect(head).not.toContain('type="search"');
  });

  it('leaves the routes tab — lists, not a table — without column filters', () => {
    expect(render(day(), 'routes')).not.toContain('data-column-filter');
  });

  it('names the picks on the list’s trigger, and shows only the lines they keep', () => {
    const html = withPicks({ area: ['HUB-T-1', 'HUB-T-3'] });
    expect(listOf(html, 'area')).toContain('>HUB-T-1, HUB-T-3<');
    expect(listOf(html, 'qr1')).toContain(`>${t('common.filters.all')}<`);
    expect(shownLines(html)).toEqual([line(1).lineId, line(3).lineId]);
    expect(html).not.toContain('data-control-lines-empty');
  });

  it('says the lists hid every line when no line holds their picks — and only then', () => {
    const none = withPicks({ area: ['HUB-T-2'], serial: ['301'] });
    expect(shownLines(none)).toEqual([]);
    expect(none).toContain('data-control-lines-empty="true"');
    expect(none).toContain(t('atm.common.emptyColumnFiltered'));
    expect(render(day(), 'data')).not.toContain(t('atm.common.emptyColumnFiltered'));
  });

  it('lists what each cell shows: the QR, the seals’ progress, the route’s name', () => {
    const [prepared, open] = day().lines;
    if (prepared === undefined || open === undefined) throw new Error('fixture');
    expect(controlLineText(prepared, 'serial', context)).toBe('301');
    expect(controlLineText(prepared, 'qr1', context)).toBe('QR-T-0301');
    expect(controlLineText(open, 'qr2', context)).toBe('—');
    expect(controlLineText(prepared, 'seals', context)).toBe(
      t('atm.control.sealsProgress', { n: '2', m: '2' }),
    );
    expect(controlLineText(prepared, 'route', context)).toBe('خط تجريبي 1');
    expect(controlLineText(open, 'route', context)).toBe(unassigned);
    expect(controlLineText(open, 'bank', context)).toBe('بنك البركة');
    expect(controlLineText(open, 'nothing', context)).toBeNull();
  });

  it('keeps the lines whose cell IS a pick — whole values, as the cells write them', () => {
    expect(ids({ qr1: ['QR-T-0301'] })).toEqual([line(1).lineId]);
    expect(ids({ qr1: ['—'] })).toEqual([line(2).lineId, line(3).lineId]);
    expect(ids({ route: ['خط تجريبي 1'] })).toEqual([line(1).lineId]);
    // A whole value, not a part of one.
    expect(ids({ route: ['خط تجريبي'] })).toEqual([]);
    expect(ids({ route: [unassigned] })).toEqual([line(2).lineId, line(3).lineId]);
    expect(ids({ preparation: [t('atm.settlement.status.cancelled')] })).toEqual([line(3).lineId]);
    // The serial is picked as the page writes it: «٣٠٢» in Arabic-Indic digits is no value it shows
    // to a reader with the default Latin digits («الأرقام»).
    expect(ids({ serial: ['302'] })).toEqual([line(2).lineId]);
    expect(ids({ serial: ['٣٠٢'] })).toEqual([]);
  });

  it('keeps a line that is ANY pick of a column, and only lines every column keeps', () => {
    expect(ids({ area: ['HUB-T-1', 'HUB-T-3'] })).toEqual([line(1).lineId, line(3).lineId]);
    expect(ids({ area: ['HUB-T-2'], serial: ['302'] })).toEqual([line(2).lineId]);
    expect(ids({ area: ['HUB-T-1', 'HUB-T-2'], route: [unassigned] })).toEqual([line(2).lineId]);
    expect(ids({ area: ['HUB-T-2'], serial: ['301'] })).toEqual([]);
  });
});
