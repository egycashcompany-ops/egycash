// The open boards, one day at a time (2026-10-27): «هنا يظهر فقط الماكينات اللى المفروض يتغذى أو
// يتعمله صيانه في اليوم دا مش عموماً · وتعمل زرار Toggle يظهر اللى … اليوم اللى بعده أو متجدول في
// المستقبل عموماً». These pin, on both boards, as drawn from a cache already holding the board:
//
//   · the board opens on TODAY's rows only, with the live timer; the switch shows tomorrow and
//     everything scheduled ahead — each view counted on its button;
//   · (2026-12-09) the day is the WORK day, 06:00 Cairo to 06:00: a row opened at 20:00 is still
//     on today's board at 02:00, and on none from 06:00. A row whose work day has passed is on no
//     view, in no count and in no column list — «مش عايز "أيام سابقة لم تُغلق" … متظهرش خلاص» — and
//     there is no button for it; an old `?day=earlier` link opens today's board;
//   · the head's «select all» is not drawn until F8 asks for it; the row boxes stay;
//   · only the copy columns take a text selection — bank, code, name, and the schedule time
//     (replenishment) or the service type (maintenance);
//   · the rows are grouped by area, the areas alphabetical, each under a line that names and
//     counts it; the area's arrow is lit and first, and the reader's column orders inside each area;
//   · the leader edit carries the «الوردية» box, ticked;
//   · Excel and PDF sit above the table;
//   · (2026-11-02) a filter under every text column — «فلتر لكل عمود», then «لأ عايز الفلتر الكبير
//     اللى فوق الجداول يكون Drop Down بـ Multi select»: a multi-select list of the values the
//     column's cells show, a row kept when its cell IS one of the picks (any of them), the columns
//     adding up — narrowing the rows before the day view counts and groups them. Each list offers
//     the values of the day view's rows only, narrowed by the OTHER columns' picks, never its own,
//     a stale pick first.
//
// Every code and name below is synthetic.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  MAX_PAGE_SIZE,
  addDaysYmd,
  atmWorkDayOf,
  cairoWallClockInstant,
  type AtmLeaderOptionDto,
  type AtmMaintenanceDto,
  type AtmReplenishmentDto,
  type Locale,
  type MeDto,
  type Paginated,
} from '@ecms/contracts';
import { localeSlice } from '../../store/localeSlice';
import { authSlice } from '../../store/authSlice';
import { uiSlice } from '../../store/uiSlice';
import { translate } from '../../platform/localization/i18n';
import { formatNumber } from '../../shared/lib/format';
import type * as ColumnFilterSelectModule from '../../shared/ui/ColumnFilterSelect';
import { ReplenishmentsPage } from './pages/ReplenishmentsPage';
import { MaintenancePage } from './pages/MaintenancePage';
import { LeaderField } from './components/ReplenishmentDialogs';
import { atmBoardKeys, atmLeaderOptionsKey } from './api/atm-queries';
import { maintenanceColumns, replenishmentColumns } from './lib/operation-sheet';
import { withReaderDigits } from '../../shared/lib/reader-digits-fixture';

// `Dialog` portals into `document.body`; the suite runs without a DOM.
(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});

// The column lists' picks, set per test: a static render cannot open a list to pick from it. Empty
// by default, so every other test renders the board unfiltered.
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

// A list's values are asked for only when it opens, and a static render never opens one: each
// column's filter is drawn as it is, beside a hidden mark carrying what its list WOULD offer
// (`choicesOf`) — so the lists' wiring is pinned, not only their triggers.
vi.mock('../../shared/ui/ColumnFilterSelect', async () => {
  const actual = await vi.importActual<typeof ColumnFilterSelectModule>(
    '../../shared/ui/ColumnFilterSelect',
  );
  return {
    ColumnFilterSelect: (props: Parameters<typeof actual.ColumnFilterSelect>[0]) => (
      <>
        <actual.ColumnFilterSelect {...props} />
        <span
          hidden
          data-choices-for={props.columnKey}
          data-choices={JSON.stringify(props.choices())}
        />
      </>
    ),
  };
});

const t = (key: string): string => translate('ar', key);

const DAY = 24 * 3600 * 1000;
const NOW = new Date().toISOString();
// Left open three days ago: its work day has passed, whatever the hour the suite runs at.
const THREE_DAYS_AGO = new Date(Date.now() - 3 * DAY).toISOString();
// Work days ahead, at Cairo noon of each: by the WORK day — at 02:00 the current one is still
// yesterday's date — and by the calendar, not by 24 h (a Cairo day can last 23 or 25).
const workDayNoonIn = (days: number): string =>
  cairoWallClockInstant(addDaysYmd(atmWorkDayOf(new Date()), days), 12).toISOString();
const TOMORROW = workDayNoonIn(1);
const IN_FIVE_DAYS = workDayNoonIn(5);

const common = (id: string, code: string, openedAt: string) => ({
  id,
  branchId: '650000000000000000000104',
  machineId: `650000000000000000000b${id.slice(-2)}`,
  machineCode: code,
  bankName: 'SYN BANK',
  machineName: `SYN ${code}`,
  zone: '',
  area: 'SYN AREA',
  openedAt,
  closedAt: null,
  leaderName: null,
  openedByName: 'SYN OPERATOR',
  closedByName: null,
  version: 1,
  createdAt: openedAt,
  updatedAt: openedAt,
});

const rep = (id: string, code: string, openedAt: string): AtmReplenishmentDto => ({
  ...common(id, code, openedAt),
  scheduleTime: '10:30',
});

const maint = (id: string, code: string, openedAt: string): AtmMaintenanceDto => ({
  ...common(id, code, openedAt),
  serviceType: 'SYN SERVICE',
  notes: null,
  referenceNumber: null,
  source: 'manual',
  mailTicketId: null,
  leaderEmployeeId: null,
});

const page = <T,>(items: T[]): Paginated<T> => ({
  items,
  meta: { page: 1, pageSize: MAX_PAGE_SIZE, totalItems: items.length, totalPages: 1 },
});

const store = (permissions: readonly string[]) =>
  configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale: 'ar' as Locale, dir: 'rtl' as const },
      auth: {
        me: {
          id: 'u1',
          permissions: Object.fromEntries(permissions.map((p) => [p, 'organization'])),
        } as unknown as MeDto,
        status: 'signedIn' as const,
      },
      ui: { theme: 'light' as const, sidebarOpen: false },
    },
  });

type Kind = 'replenishments' | 'maintenances';

const renderBoard = (
  kind: Kind,
  rows: (AtmReplenishmentDto | AtmMaintenanceDto)[],
  permissions: readonly string[],
  search = '',
): string => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(atmBoardKeys.open(kind, { banks: [], areas: [] }), page(rows));
  qc.setQueryData(atmBoardKeys.facets(kind, []), { banks: [], areas: [] });
  const Board = kind === 'replenishments' ? ReplenishmentsPage : MaintenancePage;
  return renderToStaticMarkup(
    <Provider store={store(permissions)}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[`/atm/${kind}${search === '' ? '' : `?${search}`}`]}>
          <Board />
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

/** The table's own markup, from its wrapper to its end. */
const table = (markup: string): string => {
  const at = markup.indexOf('data-board-view=');
  expect(at, 'the board table is rendered').toBeGreaterThan(-1);
  return markup.slice(markup.lastIndexOf('<div', at), markup.indexOf('</table>', at));
};
const count = (haystack: string, needle: string): number => haystack.split(needle).length - 1;
/**
 * The table's body alone — its rows, without the filter row under the head, whose triggers name
 * what is picked (a picked code would otherwise read as a row).
 */
const bodyOf = (markup: string): string => {
  const at = markup.indexOf('<tbody>');
  expect(at, 'the table body is rendered').toBeGreaterThan(-1);
  return markup.slice(at, markup.indexOf('</tbody>', at));
};
/** The row of column filters under the head, from its `<tr` to its end. */
const filterRowOf = (markup: string): string => {
  const at = markup.indexOf('data-column-filters="true"');
  expect(at, 'the column filter row is rendered').toBeGreaterThan(-1);
  return markup.slice(markup.lastIndexOf('<tr', at), markup.indexOf('</tr>', at));
};
/** One column's filter, from its marker to the end of its list's trigger. */
const filterTrigger = (markup: string, key: string): string => {
  const at = markup.indexOf(`data-column-filter="${key}"`);
  expect(at, `the ${key} column filter is rendered`).toBeGreaterThan(-1);
  return markup.slice(at, markup.indexOf('</button>', at));
};
/** What one column's list would offer, in its order — read from the mark the mock draws. */
const choicesOf = (markup: string, key: string): string[] => {
  const found = new RegExp(`data-choices-for="${key}" data-choices="([^"]*)"`).exec(markup);
  expect(found, `the ${key} column's list is rendered`).not.toBeNull();
  const json = (found?.[1] ?? '[]')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
  return JSON.parse(json) as string[];
};

/** The header's toolbar slot alone, from its `<div` to the `</div>` that closes it. */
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
const closeButton = `title="${t('atm.common.close')}"`;
/** One day-view button, from its tag to its end. */
const dayButton = (markup: string, view: string): string => {
  const at = markup.indexOf(`data-board-day="${view}"`);
  expect(at, `the ${view} button is rendered`).toBeGreaterThan(-1);
  return markup.slice(markup.lastIndexOf('<button', at), markup.indexOf('</button>', at));
};

describe.each([
  {
    kind: 'replenishments' as const,
    rows: [
      rep('650000000000000000000a01', '99990001', NOW),
      rep('650000000000000000000a02', '99990002', THREE_DAYS_AGO),
      rep('650000000000000000000a03', '99990003', TOMORROW),
      rep('650000000000000000000a04', '99990004', IN_FIVE_DAYS),
    ],
    keys: [
      'atmReplenishment.view',
      'atmReplenishment.create',
      'atmReplenishment.complete',
      'atmReplenishment.edit',
      'atmReplenishment.delete',
    ],
    complete: 'atmReplenishment.complete',
    copyHeaders: [
      'atm.common.bank',
      'atm.common.machineId',
      'atm.common.machineName',
      'atm.replenishments.scheduleTime',
    ],
    plainHeaders: [
      'atm.common.area',
      'atm.common.openTime',
      'atm.common.leader',
      'atm.common.addedBy',
    ],
  },
  {
    kind: 'maintenances' as const,
    rows: [
      maint('650000000000000000000a05', '99990005', NOW),
      maint('650000000000000000000a06', '99990006', THREE_DAYS_AGO),
      maint('650000000000000000000a07', '99990007', TOMORROW),
      maint('650000000000000000000a08', '99990008', IN_FIVE_DAYS),
    ],
    keys: [
      'atmMaintenance.view',
      'atmMaintenance.create',
      'atmMaintenance.complete',
      'atmMaintenance.edit',
      'atmMaintenance.delete',
    ],
    complete: 'atmMaintenance.complete',
    copyHeaders: [
      'atm.common.bank',
      'atm.common.machineId',
      'atm.common.machineName',
      'atm.maintenance.serviceType',
    ],
    plainHeaders: [
      'atm.common.area',
      'atm.common.openTime',
      'atm.common.leader',
      'atm.common.addedBy',
    ],
  },
])(
  'the $kind board, one day at a time',
  ({ kind, rows, keys, complete, copyHeaders, plainHeaders }) => {
    const [today, passed, tomorrow, ahead] = rows.map((row) => `>${row.machineCode}<`) as [
      string,
      string,
      string,
      string,
    ];

    it('opens on TODAY only — with the timer, the close control and the row checkbox', () => {
      const board = table(renderBoard(kind, rows, keys));
      expect(board).toContain('data-board-view="today"');
      expect(board).toContain(today);
      for (const other of [passed, tomorrow, ahead]) expect(board).not.toContain(other);
      expect(board).toContain(`>${t('atm.common.takenTime')}<`);
      expect(count(board, closeButton)).toBe(1);
      expect(board).toContain('type="checkbox"');
    });

    it('switches to tomorrow and to everything scheduled ahead — a passed work day’s row on neither', () => {
      const onTomorrow = table(renderBoard(kind, rows, keys, 'day=tomorrow'));
      expect(onTomorrow).toContain(tomorrow);
      for (const other of [today, passed, ahead]) expect(onTomorrow).not.toContain(other);
      // A day not begun has no timer.
      expect(onTomorrow).not.toContain(`>${t('atm.common.takenTime')}<`);

      const onUpcoming = table(renderBoard(kind, rows, keys, 'day=upcoming'));
      expect(onUpcoming).toContain(tomorrow);
      expect(onUpcoming).toContain(ahead);
      for (const other of [today, passed]) expect(onUpcoming).not.toContain(other);
    });

    it('opens an old «?day=earlier» link on today’s board — no button for it, no grey', () => {
      const markup = renderBoard(kind, rows, keys, 'day=earlier');
      const board = table(markup);
      expect(board).toContain('data-board-view="today"');
      expect(board).toContain(today);
      for (const other of [passed, tomorrow, ahead]) expect(board).not.toContain(other);
      expect(dayButton(markup, 'today')).toContain('aria-pressed="true"');
      expect(markup).not.toContain('data-board-day="earlier"');
      expect(markup).not.toContain('opacity-75');
    });

    // «الأرقام»: the reader who chose Arabic-Indic digits, whom this was written for — and Latin,
    // the default, below.
    it('counts each view on its button, in the reader’s digits — a passed work day nowhere', () => {
      withReaderDigits('arab', () => {
        const markup = renderBoard(kind, rows, keys);
        const one = `>${formatNumber(1, 'ar')}<`;
        expect(one).toBe('>١<');
        expect([...markup.matchAll(/data-board-day="([^"]+)"/g)].map((m) => m[1])).toEqual([
          'today',
          'tomorrow',
          'upcoming',
        ]);
        expect(dayButton(markup, 'today')).toContain('aria-pressed="true"');
        expect(dayButton(markup, 'today')).toContain(one);
        expect(dayButton(markup, 'tomorrow')).toContain('aria-pressed="false"');
        expect(dayButton(markup, 'tomorrow')).toContain(one);
        expect(dayButton(markup, 'upcoming')).toContain(`>${formatNumber(2, 'ar')}<`);
      });
      const latin = renderBoard(kind, rows, keys);
      expect(dayButton(latin, 'today')).toContain('>1<');
      expect(dayButton(latin, 'tomorrow')).toContain('>1<');
      expect(dayButton(latin, 'upcoming')).toContain('>2<');
      // The passed row is drawn on no view at all.
      for (const search of ['', 'day=tomorrow', 'day=upcoming']) {
        expect(renderBoard(kind, rows, keys, search)).not.toContain(passed);
      }
    });

    it('draws no «select all» until F8 asks for it — the row boxes stay', () => {
      const board = table(renderBoard(kind, rows, keys));
      expect(board).not.toContain('aria-label="select all"');
      expect(board).toContain('aria-label="select row"');
    });

    it('lets only the copy columns take a text selection', () => {
      const board = table(renderBoard(kind, rows, keys));
      expect(board).toMatch(/^<div class="select-none [^"]*" data-board-view="today"/);
      // Every body cell of a copy column says so; the cells of the others do not.
      expect(count(board, 'select-text')).toBe(copyHeaders.length);
      for (const header of [...copyHeaders, ...plainHeaders]) expect(board).toContain(t(header));
    });

    it('every text column sorts', () => {
      const board = table(renderBoard(kind, rows, keys));
      for (const header of [...copyHeaders, ...plainHeaders]) {
        expect(board, header).toMatch(new RegExp(`<button type="button"[^>]*>${t(header)}<svg`));
      }
    });

    it('offers Excel and PDF of the view once its rows are in, and a reset only while a filter narrows it', () => {
      const plain = renderBoard(kind, rows, keys);
      expect(plain).toContain('data-export="');
      expect(plain).toContain('data-print="');
      expect(plain).not.toContain('data-board-reset');
      // The day is a view, not a filter — the Fleet day boards' rule.
      expect(renderBoard(kind, rows, keys, 'day=upcoming')).not.toContain('data-board-reset');
      // A bank chosen: the reset is offered; its board is still being read, so no file is offered
      // yet — a statement of «nothing» made while loading would read as the truth.
      const narrowed = renderBoard(kind, rows, keys, 'banks=SYN+OTHER');
      expect(narrowed).toContain('data-board-reset');
      expect(narrowed).not.toContain('data-export="');
    });

    it('keeps the form and the filters in place: only the table scrolls, under a head that stays', () => {
      const markup = renderBoard(kind, rows, keys);
      const board = table(markup);
      // The page is the board frame, the table's wrapper takes the height left…
      expect(markup).toContain('flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto');
      expect(board).toMatch(/^<div class="select-none lg:flex lg:min-h-\[14rem\] lg:flex-1/);
      // …and the table is what scrolls, its head sticking.
      expect(board).toContain('h-full overflow-auto');
      expect(board).toContain('<thead class="sticky top-0 z-10">');
    });

    it('puts the form and the filters on the title’s line (2026-11-02)', () => {
      const markup = renderBoard(kind, rows, keys);
      const toolbar = toolbarOf(markup);
      expect(markup.indexOf('<h1')).toBeLessThan(markup.indexOf('data-page-toolbar="true"'));
      // The open form and the bank/area filters are inside the slot itself.
      expect(toolbar).toContain('<form');
      expect(toolbar).toContain(`>${t('atm.common.bank')}<`);
      expect(toolbar).toContain(`>${t('atm.common.area')}<`);
    });

    it('draws a filter list under every text column — none for the timer or the buttons', () => {
      const board = table(renderBoard(kind, rows, keys));
      const columns =
        kind === 'replenishments'
          ? replenishmentColumns(t, 'ar', 'open')
          : maintenanceColumns(t, 'ar', 'open');
      const lists = [...board.matchAll(/data-column-filter="([^"]+)"/g)].map((m) => m[1]);
      expect(lists).toEqual(columns.map((column) => column.key));
      for (const column of columns) {
        // A drop-down, named for its column, saying «الكل» while nothing is picked.
        const trigger = filterTrigger(board, column.key);
        expect(trigger).toContain('aria-haspopup="listbox"');
        expect(trigger).toContain(
          `aria-label="${translate('ar', 'atm.common.filterColumn', { column: column.header })}"`,
        );
        expect(trigger).toContain(`>${t('common.filters.all')}<`);
      }
      // No box typed into is left.
      expect(filterRowOf(board)).not.toContain('<input');
      expect(lists).not.toContain('timer');
      expect(lists).not.toContain('actions');
    });

    it('paints the row’s buttons all the time — not only under the pointer — and has no bulk bar', () => {
      const markup = renderBoard(kind, rows, keys);
      expect(markup).toContain('data-row-actions="always"');
      expect(markup).not.toContain('data-row-actions="hover"');
      expect(markup).not.toContain('sm:opacity-0');
      expect(markup).not.toContain('role="toolbar"');
      // Pinned to the row's end: a laptop-wide board never scrolls them out of view.
      expect(count(markup, 'sticky end-0')).toBeGreaterThan(1);
    });

    it('still hides close from a reader without the complete permission, on every view', () => {
      const without = keys.filter((key) => key !== complete);
      for (const search of ['', 'day=tomorrow', 'day=upcoming']) {
        expect(count(renderBoard(kind, rows, without, search), closeButton)).toBe(0);
      }
    });
  },
);

describe.each([
  {
    kind: 'replenishments' as const,
    make: rep,
    keys: ['atmReplenishment.view'],
  },
  {
    kind: 'maintenances' as const,
    make: maint,
    keys: ['atmMaintenance.view'],
  },
])('the $kind board, area by area (2026-11-02)', ({ kind, make, keys }) => {
  // Today's rows, in the order the server sent them. Area names are common place names.
  const inArea = (id: string, code: string, area: string) => ({ ...make(id, code, NOW), area });
  const rows = [
    inArea('650000000000000000000c01', '99990101', 'زايد'),
    inArea('650000000000000000000c02', '99990102', 'الدقي'),
    inArea('650000000000000000000c03', '99990103', ''),
    inArea('650000000000000000000c04', '99990104', 'زايد'),
    inArea('650000000000000000000c05', '99990105', 'أكتوبر'),
    inArea('650000000000000000000c06', '99990106', ' الدقي '),
  ];
  /** The group lines, then the codes, in the order the board draws them. */
  const drawn = (search = ''): string[] =>
    [
      ...table(renderBoard(kind, rows, keys, search)).matchAll(
        /data-row-group="([^"]*)"|>(9999\d{4})</g,
      ),
    ].map((m) => (m[1] === undefined ? (m[2] as string) : `[${m[1]}]`));
  /** The area head's sort button, from its tag to its end. */
  const areaHead = (search = ''): string => {
    const board = table(renderBoard(kind, rows, keys, search));
    const at = board.indexOf(`>${t('atm.common.area')}<svg`);
    expect(at, 'the area head is a sort button').toBeGreaterThan(-1);
    return board.slice(board.lastIndexOf('<button', at), board.indexOf('</button>', at));
  };

  it('draws each area under its own line, areas alphabetical, no area last', () => {
    expect(drawn()).toEqual([
      '[أكتوبر]',
      '99990105',
      '[الدقي]',
      '99990102',
      '99990106',
      '[زايد]',
      '99990101',
      '99990104',
      '[]',
      '99990103',
    ]);
  });

  it('names and counts each area on its line — «بدون منطقة» for a row with none', () => {
    const board = table(renderBoard(kind, rows, keys));
    expect(board).toMatch(new RegExp(`الدقي<span[^>]*>${formatNumber(2, 'ar')}</span>`));
    expect(board).toMatch(
      new RegExp(`${t('atm.board.noArea')}<span[^>]*>${formatNumber(1, 'ar')}</span>`),
    );
  });

  it('lights the area’s arrow — the board’s real order — and turns the areas round on ?sort=area:desc', () => {
    expect(areaHead()).toContain('rotate-180');
    expect(areaHead()).toContain('opacity-100');
    expect(drawn('sort=area:desc')).toEqual([
      '[زايد]',
      '99990101',
      '99990104',
      '[الدقي]',
      '99990102',
      '99990106',
      '[أكتوبر]',
      '99990105',
      '[]',
      '99990103',
    ]);
    expect(areaHead('sort=area:desc')).not.toContain('rotate-180');
  });

  it('orders inside each area by the reader’s column, the area first on the head', () => {
    expect(drawn('sort=code:desc')).toEqual([
      '[أكتوبر]',
      '99990105',
      '[الدقي]',
      '99990106',
      '99990102',
      '[زايد]',
      '99990104',
      '99990101',
      '[]',
      '99990103',
    ]);
    // Two columns decide: each arrow carries its place.
    expect(areaHead('sort=code:desc')).toContain('data-sort-order="1"');
    expect(table(renderBoard(kind, rows, keys, 'sort=code:desc'))).toContain('data-sort-order="2"');
  });

  it('keeps the area lines out of a copy — only the copy columns take a selection', () => {
    const board = table(renderBoard(kind, rows, keys));
    const at = board.indexOf('<tr data-row-group');
    const line = board.slice(at, board.indexOf('</tr>', at));
    expect(line).toContain('أكتوبر');
    expect(line).not.toContain('select-text');
    // The copy columns of every row still do: one cell each, and none on a line.
    expect(count(board, 'select-text')).toBe(rows.length * 4);
  });
});

describe.each([
  { kind: 'replenishments' as const, make: rep, keys: ['atmReplenishment.view'] },
  { kind: 'maintenances' as const, make: maint, keys: ['atmMaintenance.view'] },
])(
  'the $kind board’s column filters (2026-11-02, «فلتر لكل عمود» — «يكون Drop Down بـ Multi select»)',
  ({ kind, make, keys }) => {
    const rows = [
      { ...make('650000000000000000000d01', '99990201', NOW), area: 'الدقي' },
      { ...make('650000000000000000000d02', '99990202', NOW), area: 'زايد' },
      { ...make('650000000000000000000d03', '99990213', NOW), area: 'الدقي' },
      { ...make('650000000000000000000d04', '99990204', TOMORROW), area: 'الدقي' },
    ];
    const codesShown = (markup: string): string[] =>
      [...bodyOf(table(markup)).matchAll(/>(9999\d{4})</g)].map((m) => m[1] as string);
    const withPicks = (values: Record<string, string[]>, search = ''): string => {
      columnValues = values;
      try {
        return renderBoard(kind, rows, keys, search);
      } finally {
        columnValues = {};
      }
    };

    it('narrow the rows to the values picked — any of them in a column, and add up across columns', () => {
      expect(codesShown(withPicks({ code: ['99990201'] }))).toEqual(['99990201']);
      // Two values in one column: a row whose cell is either.
      expect(codesShown(withPicks({ code: ['99990201', '99990202'] }))).toEqual([
        '99990201',
        '99990202',
      ]);
      expect(codesShown(withPicks({ area: ['الدقي', 'زايد'] }))).toEqual([
        '99990201',
        '99990213',
        '99990202',
      ]);
      // Two columns: a row both keep.
      expect(codesShown(withPicks({ code: ['99990201', '99990202'], area: ['الدقي'] }))).toEqual([
        '99990201',
      ]);
      // A pick is the whole cell, not a part of it.
      expect(codesShown(withPicks({ code: ['9999020'] }))).toEqual([]);
      expect(codesShown(withPicks({ area: ['دقي'] }))).toEqual([]);
    });

    it('name what is picked on the list’s trigger, and «الكل» on the others', () => {
      const markup = table(withPicks({ area: ['الدقي', 'زايد'] }));
      const area = filterTrigger(markup, 'area');
      expect(area).toContain('>الدقي, زايد<');
      expect(area).not.toContain(`>${t('common.filters.all')}<`);
      expect(filterTrigger(markup, 'code')).toContain(`>${t('common.filters.all')}<`);
    });

    it('narrow before the day view: its counts and the area lines follow them', () => {
      const markup = withPicks({ area: ['الدقي'] });
      expect(dayButton(markup, 'today')).toContain(`>${formatNumber(2, 'ar')}<`);
      expect(dayButton(markup, 'tomorrow')).toContain(`>${formatNumber(1, 'ar')}<`);
      expect([...table(markup).matchAll(/data-row-group="([^"]*)"/g)].map((m) => m[1])).toEqual([
        'الدقي',
      ]);
    });

    it('are cleared by the reset, with the bank and area filters', () => {
      // A static render cannot press it; the wiring is read from the source.
      const page = kind === 'replenishments' ? 'ReplenishmentsPage' : 'MaintenancePage';
      const source = readFileSync(
        resolve(dirname(fileURLToPath(import.meta.url)), `./pages/${page}.tsx`),
        'utf8',
      );
      const reset = source.slice(source.indexOf('<BoardResetButton'));
      expect(reset.slice(0, reset.indexOf('/>'))).toMatch(
        /filters\.reset\(\);\s*columnFilters\.clear\(\);/,
      );
    });

    it('blame themselves only when they emptied the view — a day with nothing says so', () => {
      const empty = (view: string): string =>
        t(`atm.${kind === 'replenishments' ? 'replenishments' : 'maintenance'}.empty.${view}`);
      // Tomorrow has one row, in «الدقي»; «زايد» picked empties it — the column filters' message.
      expect(withPicks({ area: ['زايد'] }, 'day=tomorrow')).toContain(
        t('atm.common.emptyColumnFiltered'),
      );
      // A board whose only other row's work day has passed: tomorrow has no row at all, and says
      // so in its own words, whatever the lists hold — the hidden row is not one they emptied.
      const passed = {
        ...make('650000000000000000000d05', '99990205', THREE_DAYS_AGO),
        area: 'الدقي',
      };
      columnValues = { area: ['الدقي'] };
      try {
        const markup = renderBoard(
          kind,
          [rows[0] as (typeof rows)[number], passed],
          keys,
          'day=tomorrow',
        );
        expect(markup).not.toContain(t('atm.common.emptyColumnFiltered'));
        expect(markup).toContain(empty('tomorrow'));
      } finally {
        columnValues = {};
      }
    });

    it('light the reset, and say so when they hide every row', () => {
      // A code no row has: the list would never offer it, but a pick left from before can remain.
      const none = withPicks({ code: ['99990299'] });
      expect(none).toContain('data-board-reset');
      expect(codesShown(none)).toEqual([]);
      expect(none).toContain(t('atm.common.emptyColumnFiltered'));
      // …and its trigger still names it, so the reader can see what hid the rows.
      expect(filterTrigger(table(none), 'code')).toContain('>99990299<');
      // Without a pick, no reset and no such message.
      const plain = renderBoard(kind, rows, keys);
      expect(plain).not.toContain('data-board-reset');
      expect(plain).not.toContain(t('atm.common.emptyColumnFiltered'));
    });
  },
);

describe.each([
  { kind: 'replenishments' as const, make: rep, keys: ['atmReplenishment.view'] },
  { kind: 'maintenances' as const, make: maint, keys: ['atmMaintenance.view'] },
])('the $kind board’s column lists offer the day view’s values', ({ kind, make, keys }) => {
  // Three rows today in two areas; one tomorrow, one further ahead, one left open on a work day
  // that has passed — in an area no other row has, so a list offering it would show.
  const rows = [
    { ...make('650000000000000000000a41', '99990401', NOW), area: 'الدقي' },
    { ...make('650000000000000000000a42', '99990402', NOW), area: 'زايد' },
    { ...make('650000000000000000000a43', '99990403', NOW), area: 'الدقي' },
    { ...make('650000000000000000000a44', '99990404', TOMORROW), area: 'الدقي' },
    { ...make('650000000000000000000a45', '99990405', IN_FIVE_DAYS), area: 'زايد' },
    { ...make('650000000000000000000a46', '99990406', THREE_DAYS_AGO), area: 'أكتوبر' },
  ];
  const withPicks = (values: Record<string, string[]>, search = ''): string => {
    columnValues = values;
    try {
      return table(renderBoard(kind, rows, keys, search));
    } finally {
      columnValues = {};
    }
  };

  it('on «اليوم», list only today’s values — none of tomorrow’s, the days ahead or a passed day’s', () => {
    const board = withPicks({});
    expect(choicesOf(board, 'code')).toEqual(['99990401', '99990402', '99990403']);
    expect(choicesOf(board, 'area')).toEqual(['الدقي', 'زايد']);
    expect(choicesOf(board, 'bank')).toEqual(['SYN BANK']);
  });

  it('follow the day view switched to', () => {
    expect(choicesOf(withPicks({}, 'day=tomorrow'), 'code')).toEqual(['99990404']);
    expect(choicesOf(withPicks({}, 'day=upcoming'), 'code')).toEqual(['99990404', '99990405']);
  });

  it('never offer a passed work day’s values — on any view, an old «?day=earlier» link included', () => {
    for (const search of ['', 'day=tomorrow', 'day=upcoming', 'day=earlier']) {
      const board = withPicks({}, search);
      expect(choicesOf(board, 'code'), search).not.toContain('99990406');
      expect(choicesOf(board, 'area'), search).not.toContain('أكتوبر');
    }
  });

  it('are not shrunk by their own column’s picks — another column’s picks narrow them', () => {
    // A code picked: the table shows its row, and the code list still offers the view's others.
    const onePicked = withPicks({ code: ['99990401'] });
    expect([...bodyOf(onePicked).matchAll(/>(9999\d{4})</g)].map((m) => m[1])).toEqual([
      '99990401',
    ]);
    expect(choicesOf(onePicked, 'code')).toEqual(['99990401', '99990402', '99990403']);
    // …while the area list holds only the picked code's area.
    expect(choicesOf(onePicked, 'area')).toEqual(['الدقي']);
    // An area picked: the code list holds that area's codes of the view, the area list both areas.
    const zayed = withPicks({ area: ['زايد'] });
    expect(choicesOf(zayed, 'code')).toEqual(['99990402']);
    expect(choicesOf(zayed, 'area')).toEqual(['الدقي', 'زايد']);
    // …on whichever view is shown.
    expect(choicesOf(withPicks({ area: ['زايد'] }, 'day=upcoming'), 'code')).toEqual(['99990405']);
  });

  it('list a stale pick — a value no row has — first, so it can be seen and un-picked', () => {
    const stale = withPicks({ code: ['99990499'] });
    expect(choicesOf(stale, 'code')).toEqual(['99990499', '99990401', '99990402', '99990403']);
    // It narrows the other lists to nothing: no row of the view is left to offer.
    expect(choicesOf(stale, 'area')).toEqual([]);
  });
});

describe.each([
  { kind: 'replenishments' as const, make: rep, keys: ['atmReplenishment.view'] },
  { kind: 'maintenances' as const, make: maint, keys: ['atmMaintenance.view'] },
])(
  'the $kind board through the night — the work day ends at 06:00 (2026-12-09)',
  ({ kind, make, keys }) => {
    // Opened at 20:00 Cairo on the 9th, never closed; the cache still holds it after 06:00.
    const evening = make('650000000000000000000a51', '99990501', '2026-12-09T18:00:00.000Z');
    const empty = `atm.${kind === 'replenishments' ? 'replenishments' : 'maintenance'}.empty.today`;
    /** The board drawn with the clock at `iso` — the page reads it as its timer's `now`. */
    const at = (iso: string, search = ''): string => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(iso));
      try {
        return renderBoard(kind, [evening], keys, search);
      } finally {
        vi.useRealTimers();
      }
    };
    afterEach(() => {
      vi.useRealTimers();
    });

    it('keeps it on today’s board at 02:00, its timer running from 20:00', () => {
      const markup = at('2026-12-10T00:00:00.000Z');
      expect(table(markup)).toContain('>99990501<');
      expect(table(markup)).toContain('06h : 00m : 00s');
      expect(dayButton(markup, 'today')).toContain(`>${formatNumber(1, 'ar')}<`);
      // …and at the last minute of the night shift.
      expect(table(at('2026-12-10T03:59:00.000Z'))).toContain('>99990501<');
    });

    it('shows it on no view from 06:00 — today’s board is empty, and says so in its own words', () => {
      for (const search of ['', 'day=tomorrow', 'day=upcoming', 'day=earlier']) {
        const markup = at('2026-12-10T04:00:00.000Z', search);
        expect(markup, search).not.toContain('>99990501<');
        for (const view of ['today', 'tomorrow', 'upcoming']) {
          expect(dayButton(markup, view)).toContain(`>${formatNumber(0, 'ar')}<`);
        }
      }
      expect(at('2026-12-10T04:00:00.000Z')).toContain(t(empty));
    });
  },
);

describe('the maintenance board’s «نوع الخدمة» list knows the «بريد» badge its cell shows', () => {
  it('lists a mail-opened service as its own value — picking it keeps the mail rows, the plain service the manual ones', () => {
    const rows = [
      { ...maint('650000000000000000000e01', '99990301', NOW), source: 'mail' as const },
      maint('650000000000000000000e02', '99990302', NOW),
    ];
    const fromMail = `SYN SERVICE ${t('atm.maintenance.fromMail')}`;
    expect(fromMail).toBe('SYN SERVICE بريد');
    const render = (values: Record<string, string[]>): string => {
      columnValues = values;
      try {
        return table(renderBoard('maintenances', rows, ['atmMaintenance.view']));
      } finally {
        columnValues = {};
      }
    };
    const shown = (values: Record<string, string[]>): string[] =>
      [...bodyOf(render(values)).matchAll(/>(9999\d{4})</g)].map((m) => m[1] as string);
    expect(shown({ service: [fromMail] })).toEqual(['99990301']);
    expect(shown({ service: ['SYN SERVICE'] })).toEqual(['99990302']);
    expect(shown({ service: ['SYN SERVICE', fromMail] })).toEqual(['99990301', '99990302']);
    expect(filterTrigger(render({ service: [fromMail] }), 'service')).toContain(`>${fromMail}<`);
  });
});

describe('the leader field carries the «الوردية» box, ticked by default', () => {
  const ATM_PEOPLE: AtmLeaderOptionDto[] = [
    { employeeId: 'e1', name: 'أحمد سعيد محمد', code: '0101', nickname: null },
    { employeeId: 'e2', name: 'محمود علي حسن', code: '0102', nickname: 'أبو علي' },
  ];
  const field = (
    shiftWide: boolean,
    many: boolean,
    people: readonly AtmLeaderOptionDto[] = ATM_PEOPLE,
    value = '',
  ): string => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(atmLeaderOptionsKey(), people);
    return renderToStaticMarkup(
      <Provider store={store([])}>
        <QueryClientProvider client={client}>
          <LeaderField
            value={value}
            onChange={() => undefined}
            shiftWide={shiftWide}
            onShiftWideChange={() => undefined}
            many={many}
          />
        </QueryClientProvider>
      </Provider>,
    );
  };

  it('picks from the ATM employees — a list, not a free-text box (2026-11-01)', () => {
    const html = field(true, false);
    expect(html).toContain('role="combobox"');
    expect(html).toContain(`placeholder="${t('atm.common.pickLeader')}"`);
    // The label points at the box.
    const id = /<input[^>]*id="([^"]+)"[^>]*role="combobox"/u.exec(html)?.[1];
    expect(id).toBeDefined();
    expect(html).toContain(`for="${id ?? ''}"`);
    expect(html).not.toContain(t('atm.common.noLeadersHint'));
  });

  it('keeps a name already on the row, even one the list does not carry', () => {
    expect(field(true, false, ATM_PEOPLE, 'Legacy Leader')).toContain('value="Legacy Leader"');
  });

  it('says where the list is set when it is empty', () => {
    expect(field(true, false, [])).toContain(t('atm.common.noLeadersHint'));
  });

  it('names the shift beside the label, and says what each state does', () => {
    const ticked = field(true, false);
    expect(ticked).toContain(t('atm.common.leader'));
    expect(ticked).toContain(`${t('atm.common.shift')}</label>`);
    expect(ticked).toMatch(
      /data-leader-shift="true"[^>]*checked=""|checked=""[^>]*data-leader-shift="true"/u,
    );
    expect(ticked).toContain(t('atm.common.leaderShiftHint'));
    expect(field(false, false)).toContain(t('atm.common.leaderRowOnlyHint'));
    expect(field(true, true)).toContain(t('atm.common.leaderShiftManyHint'));
    expect(field(false, true)).toContain(t('atm.common.leaderSelectedOnlyHint'));
  });

  it('in both languages', () => {
    for (const locale of ['ar', 'en'] as const) {
      for (const key of [
        'atm.common.shift',
        'atm.common.leaderShiftHint',
        'atm.common.leaderShiftManyHint',
        'atm.common.leaderRowOnlyHint',
        'atm.common.leaderSelectedOnlyHint',
        'atm.common.pickLeader',
        'atm.common.noLeadersHint',
      ]) {
        expect(translate(locale, key)).not.toBe(key);
      }
    }
    expect(translate('ar', 'atm.common.shift')).toBe('الوردية');
  });
});
