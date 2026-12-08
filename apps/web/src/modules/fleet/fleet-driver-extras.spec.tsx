// «إضافي السائقين» — the register of the days a driver worked an extra shift, and its «التمام».
//
// The board draws its rows as the attendance board draws its own: the driver as a badge with the
// name and the code under it, the day year first with slashes in Latin digits, the duty by the
// catalog's name (an archived one too), the row's pen and bin each behind its own grant. The bar
// offers the period summary, off with its reason while the period cannot be summarised. The form
// picks the driver on a new record AND on an edit, opens on Cairo's today, and offers only a duty.
//
// The web suite runs with `environment: 'node'` and no DOM: the table and the dialog are read out
// of their static markup.
import { execFileSync } from 'node:child_process';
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
  cairoYmd,
  type FleetCatalogItemDto,
  type FleetDriverExtraDto,
  type Locale,
  type MeDto,
} from '@ecms/contracts';
import { localeSlice } from '../../store/localeSlice';
import { authSlice } from '../../store/authSlice';
import { translate } from '../../platform/localization/i18n';
import { listKey } from '../../shared/lib/query-keys';
import { DriverExtrasPage } from './pages/DriverExtrasPage';
import { DriverExtraDialog } from './components/DriverExtraDialog';
import { catalogMultiOptions } from './components/CatalogMultiSelect';
import { MultiSelectOptionText } from '../../shared/ui/MultiSelect';
import { cairoMonthRange } from './lib/driver-extras';
import { ymd } from './components/FuelCardBoard';
import { readSorts, sortQuery } from './lib/table-sort';

// `DesignDialog` portals into `document.body`; the suite runs without a DOM. Rendering the
// portal's tree in place is enough to read what the dialog produces.
(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});

const HERE = dirname(fileURLToPath(import.meta.url));
const PAGE_SOURCE = readFileSync(join(HERE, 'pages/DriverExtrasPage.tsx'), 'utf8');
const t = (key: string, params?: Record<string, string>): string => translate('ar', key, params);

const DRIVER_A = '64b1f0dddddddddddddddd11';
const DRIVER_B = '64b1f0dddddddddddddddd12';
const ATM = '64b1f0cccccccccccccccc11';
const OPERATIONS = '64b1f0cccccccccccccccc12';
/** Archived since the record was entered — the record keeps it. */
const OLD_DUTY = '64b1f0cccccccccccccccc13';

const VIEW = 'fleetDriverExtra.view';
const ALL = [
  VIEW,
  'fleetDriverExtra.create',
  'fleetDriverExtra.edit',
  'fleetDriverExtra.delete',
  'fleetDriver.view',
];

const record = (o: Partial<FleetDriverExtraDto> = {}): FleetDriverExtraDto => ({
  id: 'x1',
  employeeId: DRIVER_A,
  date: '2026-11-05T00:00:00.000Z',
  dutyId: ATM,
  notes: null,
  version: 0,
  createdAt: '2026-11-05T08:00:00.000Z',
  updatedAt: '2026-11-05T08:00:00.000Z',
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

const duty = (id: string, ar: string, en: string, isActive = true): FleetCatalogItemDto => ({
  id,
  kind: 'extraShiftDuty',
  name: { ar, en },
  countsForAlarm: false,
  violationSide: null,
  licenseExpenseKind: null,
  licenseExpensePaidBy: null,
  builtIn: true,
  isActive,
  sortOrder: null,
  version: 0,
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-11-01T00:00:00.000Z',
});

/** The key the board's own query reads: page 1, 25 a page, the latest day first, no filter. */
const BOARD_KEY = listKey('fleet', 'driverExtras', {
  page: 1,
  pageSize: 25,
  ...sortQuery(readSorts(null, 'date:desc')),
});

const client = (rows: FleetDriverExtraDto[]): QueryClient => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(BOARD_KEY, {
    items: rows,
    meta: { page: 1, pageSize: 25, totalItems: rows.length, totalPages: 1 },
  });
  qc.setQueryData(
    ['fleet', 'people'],
    [person(DRIVER_A, 'D-701', 'سائق التجربة'), person(DRIVER_B, 'D-702', 'سائق البديل')],
  );
  const duties = [
    duty(ATM, 'ATM', 'ATM'),
    duty(OPERATIONS, 'عمليات', 'Operations'),
    duty(OLD_DUTY, 'مأمورية قديمة', 'Old errand', false),
  ];
  qc.setQueryData(
    listKey('fleet', 'catalogs', { kind: 'extraShiftDuty', violationSide: undefined }),
    {
      items: duties,
      meta: { page: 1, pageSize: 100, totalItems: duties.length, totalPages: 1 },
    },
  );
  return qc;
};

const store = (permissions: readonly string[]) =>
  configureStore({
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

const wrap = (
  node: JSX.Element,
  qc: QueryClient,
  permissions: readonly string[] = ALL,
  url = '/fleet/driver-extras',
): string =>
  renderToStaticMarkup(
    <Provider store={store(permissions)}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[url]}>{node}</MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );

const thead = (markup: string): string =>
  markup.slice(markup.indexOf('<thead'), markup.indexOf('</thead>'));
const tbody = (markup: string): string =>
  markup.slice(markup.indexOf('<tbody'), markup.indexOf('</tbody>'));
/** The opening tag of the element carrying `marker`. */
const tagWith = (markup: string, marker: string): string => {
  const at = markup.indexOf(marker);
  expect(at, `${marker} is drawn`).toBeGreaterThan(-1);
  return markup.slice(markup.lastIndexOf('<', at), markup.indexOf('>', at) + 1);
};
/** `&`, `<`, `>` and `"` as an attribute writes them. */
const attr = (value: string): string =>
  value
    .replace(/&/gu, '&amp;')
    .replace(/"/gu, '&quot;')
    .replace(/</gu, '&lt;')
    .replace(/>/gu, '&gt;');

const ROWS = [
  record(),
  record({
    id: 'x2',
    employeeId: DRIVER_B,
    date: '2026-11-04T00:00:00.000Z',
    dutyId: OLD_DUTY,
    notes: 'بدل غياب',
  }),
];

describe('the extra shifts board draws its rows as the attendance board does', () => {
  const html = wrap(<DriverExtrasPage />, client(ROWS));

  it('keeps every column, in its order, under its header', () => {
    const heads = [...thead(html).matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/g)].map((m) =>
      (m[1] as string).replace(/<[^>]*>/g, '').trim(),
    );
    expect(heads).toEqual([
      t('fleet.driverExtras.fields.driver'),
      t('fleet.driverExtras.fields.date'),
      t('fleet.driverExtras.fields.duty'),
      t('fleet.driverExtras.fields.notes'),
      t('fleet.vehicles.columns.actions'),
    ]);
  });

  it('draws a driver as a badge, the name, and the code under it', () => {
    const body = tbody(html);
    const at = body.indexOf('>سائق التجربة<');
    expect(at, 'the name is drawn').toBeGreaterThan(-1);
    const cell = body.slice(body.lastIndexOf('<td', at), body.indexOf('</td>', at));
    expect(cell, 'the badge').toContain('rounded-full');
    expect(cell, 'the code under the name').toContain('>D-701<');
    expect(body).toContain('>D-702<');
    expect(body, 'no raw id where the roster knows the person').not.toContain(DRIVER_A.slice(-8));
  });

  it('writes each day year first with slashes, in Latin digits and the boards’ figure', () => {
    const body = tbody(html);
    for (const day of ['2026/11/05', '2026/11/04']) {
      const at = body.indexOf(`>${day}<`);
      expect(at, `${day} is drawn`).toBeGreaterThan(-1);
      const tag = body.slice(body.lastIndexOf('<span', at), at);
      expect(tag, `${day} reads left to right`).toContain('dir="ltr"');
      expect(tag, `${day} in tabular figures`).toContain('tabular-nums');
    }
    expect(body, 'no Arabic-Indic figure left in the grid').not.toMatch(/[٠-٩]/u);
  });

  it('names the duty from the catalog — an archived one too — and keeps the note', () => {
    const body = tbody(html);
    expect(body).toContain('>ATM<');
    expect(body, 'the archived duty the record keeps').toContain('>مأمورية قديمة<');
    expect(body).toContain('بدل غياب');
    expect(body, 'a missing note is a grey dash').toContain(
      '<span class="text-slate-400">—</span>',
    );
  });

  it('counts the matched records in Latin digits', () => {
    const at = html.indexOf('data-filtered-count');
    const count = html.slice(html.indexOf('>', at) + 1, html.indexOf('</span>', at));
    expect(count).toBe(translate('ar', 'common.list.count', { count: '2' }));
    expect(count).not.toMatch(/[٠-٩]/u);
  });

  it('centres every column, the row’s actions too', () => {
    const heads = [...thead(html).matchAll(/<th\b[^>]*class="([^"]*)"/g)].map(
      (m) => m[1] as string,
    );
    expect(heads).toHaveLength(5);
    heads.forEach((cls) => expect(cls).toContain('text-center'));
  });
});

describe('each row action behind its own grant', () => {
  const edit = `aria-label="${t('fleet.driverExtras.edit')}"`;
  const remove = `aria-label="${t('fleet.driverExtras.delete')}"`;
  const add = 'data-driver-extras-add="true"';

  it('offers the pen, the bin and the add button to a reader holding all three', () => {
    const html = wrap(<DriverExtrasPage />, client(ROWS));
    expect(tbody(html)).toContain(edit);
    expect(tbody(html)).toContain(remove);
    expect(html).toContain(add);
  });

  it('offers the pen alone under edit, and the bin alone under delete', () => {
    const editor = wrap(<DriverExtrasPage />, client(ROWS), [VIEW, 'fleetDriverExtra.edit']);
    expect(tbody(editor)).toContain(edit);
    expect(tbody(editor)).not.toContain(remove);
    expect(editor, 'no add button without create').not.toContain(add);
    const deleter = wrap(<DriverExtrasPage />, client(ROWS), [VIEW, 'fleetDriverExtra.delete']);
    expect(tbody(deleter)).toContain(remove);
    expect(tbody(deleter)).not.toContain(edit);
  });

  it('turns the add button off, naming the drivers’ grant, for a reader who holds create alone', () => {
    // This screen's own four keys do not open Fleet's roster: the form could never be saved.
    const clerk = wrap(<DriverExtrasPage />, client(ROWS), [VIEW, 'fleetDriverExtra.create']);
    const button = tagWith(clerk, add);
    expect(button).toContain('aria-disabled="true"');
    expect(button).toContain(`title="${attr(t('fleet.driverExtras.pickerNeedsRoster'))}"`);
    expect(tagWith(wrap(<DriverExtrasPage />, client(ROWS)), add)).not.toContain('aria-disabled');
  });

  it('draws no actions column at all for a reader who may only look', () => {
    const viewer = wrap(<DriverExtrasPage />, client(ROWS), [VIEW]);
    expect(thead(viewer)).not.toContain(t('fleet.vehicles.columns.actions'));
    expect(tbody(viewer)).not.toContain(edit);
    expect(viewer).not.toContain(add);
  });
});

describe('the bar: the filters and the two workbooks', () => {
  const summaryPill = (html: string): string =>
    tagWith(html, 'data-export="driver-extras-summary"');

  it('filters by the driver (name or code), the two dates and the duty', () => {
    const html = wrap(<DriverExtrasPage />, client(ROWS));
    expect(html, 'the drivers’ picker').toContain(
      `aria-label="${attr(t('fleet.drivers.filters.employee'))}"`,
    );
    expect(html).toContain('data-date-caption="from"');
    expect(html).toContain('data-date-caption="to"');
    expect(html, 'the duty filter').toContain(t('fleet.driverExtras.filters.duty'));
    expect(html, 'the list’s Excel').toContain('data-export="driver-extras"');
  });

  it('summarises the current month while no period is chosen, and says so', () => {
    const month = cairoMonthRange(new Date());
    const pill = summaryPill(wrap(<DriverExtrasPage />, client(ROWS)));
    expect(pill).not.toContain('aria-disabled="true"');
    expect(pill).toContain(
      `title="${attr(
        t('fleet.driverExtras.summary.monthHint', { from: ymd(month.from), to: ymd(month.to) }),
      )}"`,
    );
  });

  it('summarises the chosen period, both days included', () => {
    const pill = summaryPill(
      wrap(
        <DriverExtrasPage />,
        client([]),
        ALL,
        '/fleet/driver-extras?from=2026-11-01&to=2026-11-30',
      ),
    );
    expect(pill).not.toContain('aria-disabled="true"');
    expect(pill).toContain(
      `title="${attr(t('fleet.driverExtras.summary.hint', { from: '2026/11/01', to: '2026/11/30' }))}"`,
    );
  });

  it('turns the summary off, with its reason, for a period it cannot summarise', () => {
    const off = (query: string, reason: string): void => {
      const pill = summaryPill(
        wrap(<DriverExtrasPage />, client([]), ALL, `/fleet/driver-extras?${query}`),
      );
      expect(pill, query).toContain('aria-disabled="true"');
      expect(pill, query).toContain(`title="${attr(reason)}"`);
    };
    off('from=2026-11-01', t('fleet.driverExtras.summary.incomplete'));
    off('from=2026-11-02&to=2026-11-01', t('fleet.driverExtras.summary.backwards'));
    off('from=2025-01-01&to=2026-11-30', t('fleet.driverExtras.summary.tooLong', { max: '366' }));
  });

  it('holds the list back, and says why, rather than send a truncated driver filter', () => {
    const many = Array.from(
      { length: 101 },
      (_unused, index) => `64b1f0dddddddddddddd${String(index).padStart(4, '0')}`,
    );
    const html = wrap(
      <DriverExtrasPage />,
      client(ROWS),
      ALL,
      `/fleet/driver-extras?drv=${many.join(',')}`,
    );
    expect(html).toContain('data-driver-extras-held="drivers"');
    expect(html).toContain(t('fleet.driverExtras.tooManyDrivers', { count: '101', max: '100' }));
    expect(summaryPill(html)).toContain('aria-disabled="true"');
    expect(tbody(html), 'no rows of an unasked question').not.toContain('سائق التجربة');
  });

  it('says WHY the summary is off when too many drivers are picked — not the period it would cover', () => {
    const many = Array.from(
      { length: 101 },
      (_unused, index) => `64b1f0dddddddddddddd${String(index).padStart(4, '0')}`,
    );
    const reason = t('fleet.driverExtras.tooManyDrivers', { count: '101', max: '100' });
    // The period on its own is a good one — the month while no date is set, or the two dates.
    for (const period of ['', '&from=2026-11-01&to=2026-11-30']) {
      const pill = summaryPill(
        wrap(
          <DriverExtrasPage />,
          client([]),
          ALL,
          `/fleet/driver-extras?drv=${many.join(',')}${period}`,
        ),
      );
      expect(pill, period).toContain('aria-disabled="true"');
      expect(pill, period).toContain(`title="${attr(reason)}"`);
      expect(pill, period).not.toContain('2026/11/01');
    }
  });

  it('holds the list back for a period that ends before it starts', () => {
    const html = wrap(
      <DriverExtrasPage />,
      client(ROWS),
      ALL,
      '/fleet/driver-extras?from=2026-11-02&to=2026-11-01',
    );
    expect(html).toContain('data-driver-extras-held="period"');
    expect(html).toContain(t('fleet.driverExtras.periodBackwards'));
  });
});

describe('the «التمام» filter offers the archived duties too, marked — on this board alone', () => {
  const items = [
    duty(OLD_DUTY, 'مأمورية قديمة', 'Old errand', false),
    duty(ATM, 'ATM', 'ATM'),
    duty(OPERATIONS, 'عمليات', 'Operations'),
  ];
  const archivedLabel = t('fleet.catalogs.archived');

  it('offers every archived duty, after the live ones, wearing the catalogs screen’s badge', () => {
    const options = catalogMultiOptions(items, [], {
      locale: 'ar',
      includeArchived: true,
      archivedLabel,
    });
    expect(options.map((option) => option.label)).toEqual(['ATM', 'عمليات', 'مأمورية قديمة']);
    const row = (value: string): string =>
      renderToStaticMarkup(
        <MultiSelectOptionText option={options.find((option) => option.value === value)!} />,
      );
    const old = row(OLD_DUTY);
    expect(old).toContain(`data-catalog-archived="${OLD_DUTY}"`);
    expect(old).toContain(`>${archivedLabel}<`);
    expect(row(ATM), 'a live duty wears no badge').not.toContain('data-catalog-archived');
  });

  it('keeps today’s list for every other bar: the live items, and an archived one only while chosen', () => {
    const plain = catalogMultiOptions(items, [], {
      locale: 'ar',
      includeArchived: false,
      archivedLabel,
    });
    expect(plain.map((option) => option.value)).toEqual([ATM, OPERATIONS]);
    const chosen = catalogMultiOptions(items, [OLD_DUTY], {
      locale: 'ar',
      includeArchived: false,
      archivedLabel,
    });
    expect(chosen.map((option) => option.value)).toEqual([OLD_DUTY, ATM, OPERATIONS]);
    expect(
      chosen.every((option) => option.tag === undefined),
      'and unmarked, as before',
    ).toBe(true);
  });

  it('is asked for by this board’s duty filter, and by no other caller', () => {
    expect(PAGE_SOURCE).toMatch(/<CatalogMultiSelect\s+kind="extraShiftDuty"\s+includeArchived\b/u);
    const control = readFileSync(join(HERE, 'components/CatalogMultiSelect.tsx'), 'utf8');
    expect(control, 'off unless asked for').toContain('includeArchived = false,');
    // Every other `<CatalogMultiSelect …>` in Fleet keeps today's list.
    const askers = execFileSync('grep', ['-rl', 'includeArchived', '.'], {
      cwd: HERE,
      encoding: 'utf8',
    })
      .split('\n')
      .filter((file) => file !== '' && !file.includes('.spec.'))
      .sort();
    expect(askers).toEqual(['./components/CatalogMultiSelect.tsx', './pages/DriverExtrasPage.tsx']);
  });
});

describe('the delete confirmation names the record it deletes', () => {
  it('says the driver (name and code, or the id’s tail), «التمام» and the day', () => {
    expect(PAGE_SOURCE).toContain('description={deletingWhat}');
    expect(PAGE_SOURCE).toContain("t('fleet.driverExtras.deleteWhat', {");
    expect(PAGE_SOURCE).toContain('driver: driverWho(deleting.employeeId, roster),');
    expect(PAGE_SOURCE).toContain('duty: dutyNameOf(deleting.dutyId, dutyName),');
    expect(PAGE_SOURCE).toContain('date: ymd(deleting.date),');
    // The roster the rows' own cells read.
    expect(PAGE_SOURCE).toContain('const roster = useFleetPeopleMap();');
    const line = t('fleet.driverExtras.deleteWhat', {
      driver: 'سائق التجربة (D-701)',
      duty: 'ATM',
      date: '2026/11/05',
    });
    expect(line).toBe('السائق: سائق التجربة (D-701) · التمام: ATM · اليوم: 2026/11/05');
    expect(line, 'Latin digits').not.toMatch(/[٠-٩]/u);
  });

  it('writes both sheets’ driver by the one rule the lib keeps', () => {
    expect(PAGE_SOURCE).toContain(
      'rows: all.map((row) => driverExtraListRow(row, people, dutyName)),',
    );
    expect(PAGE_SOURCE, 'no name read past an empty one').not.toContain('fullNameAr ??');
  });
});

describe('the record form', () => {
  const SOURCE = readFileSync(join(HERE, 'components/DriverExtraDialog.tsx'), 'utf8');
  const form = (row: FleetDriverExtraDto | null, permissions: readonly string[] = ALL): string =>
    wrap(
      <DriverExtraDialog open onClose={() => undefined} record={row} />,
      client([]),
      permissions,
    );

  it('picks the driver from the roster on a new record AND on an edit', () => {
    const create = form(null);
    expect(create).toContain('data-driver-extra-form="create"');
    expect(create, 'the picker').toContain('data-driver-picker="true"');
    const edit = form(record());
    expect(edit).toContain('data-driver-extra-form="edit"');
    expect(edit, 'the driver can be put right on an edit').toContain('data-driver-picker="true"');
    expect(edit, 'with the record’s driver picked').toContain('>سائق التجربة<');
  });

  it('names the grant it lacks, rather than offering an empty list, to a reader who cannot read the roster', () => {
    const without = ALL.filter((p) => p !== 'fleetDriver.view');
    const create = form(null, without);
    expect(create, 'the drivers’ grant, not the HR directory’s').toContain(
      t('fleet.driverExtras.pickerNeedsRoster'),
    );
    expect(create).not.toContain('employee.view');
    expect(create).not.toContain('data-driver-picker="true"');
    const edit = form(record(), without);
    expect(edit, 'an edit keeps its driver, read-only').toContain(
      'data-driver-extra-driver="fixed"',
    );
  });

  it('heads each section with what is in it — «التمام» under the title that names it', () => {
    expect(t('fleet.driverExtras.form.sections.shift')).toBe('السائق واليوم والتمام');
    expect(t('fleet.driverExtras.form.sections.details')).toBe('الملاحظات');
    expect(translate('en', 'fleet.driverExtras.form.sections.shift')).toBe('Driver, day and duty');
    expect(translate('en', 'fleet.driverExtras.form.sections.details')).toBe('Notes');
    const markup = form(null);
    const first = markup.indexOf(`>${t('fleet.driverExtras.form.sections.shift')}<`);
    const second = markup.indexOf(`>${t('fleet.driverExtras.form.sections.details')}<`);
    expect(first, 'the first section is drawn').toBeGreaterThan(-1);
    expect(second, 'the second section follows it').toBeGreaterThan(first);
    const label = (key: string): string => `>${t(`fleet.driverExtras.fields.${key}`)}`;
    const head = markup.slice(first, second);
    const tail = markup.slice(second);
    for (const key of ['driver', 'date', 'duty']) {
      expect(head, key).toContain(label(key));
      expect(tail, key).not.toContain(label(key));
    }
    expect(tail).toContain(label('notes'));
    expect(head).not.toContain(label('notes'));
  });

  it('opens a new record on Cairo’s today and an edit on the record’s day', () => {
    expect(form(null)).toContain(`value="${cairoYmd(new Date())}"`);
    expect(form(record())).toContain('value="2026-11-05"');
  });

  it('offers the live duties and no empty choice; an edit keeps its archived duty', () => {
    const create = form(null);
    expect(create, 'the empty row cannot be chosen').toMatch(/<option value="" disabled=""/u);
    expect(create).toContain('>ATM</option>');
    expect(create).toContain('>عمليات</option>');
    expect(create, 'an archived duty is not offered for a new record').not.toContain(
      'مأمورية قديمة',
    );
    expect(form(record({ dutyId: OLD_DUTY }))).toContain('>مأمورية قديمة</option>');
  });

  it('keeps the driver, the day and the duty required — their rules and their stars', () => {
    for (const key of ['driver', 'date', 'duty']) {
      expect(SOURCE).toMatch(
        new RegExp(`key: '${key}', label: t\\('fleet\\.driverExtras\\.fields\\.${key}'\\)`, 'u'),
      );
      expect(SOURCE).toContain(`isMissing('${key}')`);
    }
    expect(SOURCE).toContain('<MissingFieldsBanner');
  });

  it('sends an edit’s changes only, with its version, and offers no Save while nothing changed', () => {
    expect(SOURCE).toContain(
      'body: { ...driverExtraChanges(record, form), version: record.version }',
    );
    const save = tagWith(form(record()), 'data-driver-extra-save="true"');
    expect(save, 'an untouched edit has nothing to save').toMatch(/\sdisabled=""/u);
    const fresh = tagWith(form(null), 'data-driver-extra-save="true"');
    expect(fresh, 'a new record can always be pressed').not.toMatch(/\sdisabled=""/u);
  });

  it('says the one-a-day refusal on the date, in so many words', () => {
    expect(SOURCE).toContain('if (isDuplicateExtraDay(error)) setDuplicate(true);');
    expect(SOURCE).toContain(
      "error={duplicate ? t('fleet.driverExtras.duplicateDay') : undefined}",
    );
    expect(t('fleet.driverExtras.duplicateDay')).toBe(
      'لهذا السائق إضافي مسجَّل في هذا اليوم بالفعل.',
    );
  });
});
