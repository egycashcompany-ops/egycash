// Two ledgers on one screen, and the rules that keep them apart.
//
// What this file defends, in the order it matters:
//   1. A TYPE BELONGS TO ONE SIDE. The company form must never offer «سرعة» and the drivers' bar
//      must never offer «رسوم قضائية» — the server refuses either, so offering one is offering a
//      422 the reader can do nothing about.
//   2. THE BAR COUNTS, THEN NAMES. Counters open one card per fine, carry over what is typed, and
//      file as ONE batch — never a partial one.
//   3. COLLECTED IS THE SERVER'S ANSWER. The tick reflects stored state and tints the row; it is
//      never painted ahead of the write.
//   4. A CAR'S YEARS STAY APART. The board groups by (vehicle, year), not by vehicle.
//
// The suite has no DOM, so a click cannot be made here: what IS asserted is everything either
// side of it — which control each half renders, from which list, and what the pure entry rules do
// with the values a click would produce. The clicking itself is verified in Chromium.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  MAX_PAGE_SIZE,
  type DataScope,
  type FleetCatalogItemDto,
  type FleetViolationDto,
  type FleetViolationRollupDto,
  type Locale,
  type MeDto,
} from '@ecms/contracts';
import { localeSlice } from '../../store/localeSlice';
import { authSlice } from '../../store/authSlice';
import { translate } from '../../platform/localization/i18n';
import { formatMoney } from '../../shared/lib/format';
import { listKey } from '../../shared/lib/query-keys';
import { ViolationsPage } from './pages/ViolationsPage';
import { CompanyViolationsDetailLayer } from './components/CompanyViolationsDetailLayer';
import { COLLECTED_ROW, FROM_OLD_BOOK_ROW, violationRowTone } from './components/ViolationRowTone';
import {
  amountComplete,
  cardLabel,
  entryCards,
  entryComplete,
  entryTotal,
  incompleteCards,
  toBatchPayload,
  type DriverEntryCard,
} from './lib/driver-violation-entry';
import { buildFleetReportHtml, type ReportSignatories } from './lib/fleet-report-print';
import { buildXlsx, sheetName, signatureColumns, xlsxFilename } from './lib/fleet-xlsx';
import { reportMoney, signatureRows } from './lib/fleet-report-print';

const HERE = dirname(fileURLToPath(import.meta.url));
const t = (key: string): string => translate('ar', key);

const V1 = '650000000000000000000001';
const V2 = '650000000000000000000002';
const E1 = '650000000000000000000011';
const CT_COURT = '650000000000000000000021';
const CT_PARK = '650000000000000000000022';
const DT_SPEED = '650000000000000000000031';
const DT_BELT = '650000000000000000000032';

const catalogItem = (
  id: string,
  ar: string,
  violationSide: 'company' | 'driver',
): FleetCatalogItemDto => ({
  id,
  kind: 'violationType',
  name: { ar, en: ar },
  countsForAlarm: false,
  sortOrder: null,
  violationSide,
  licenseExpenseKind: null,
  licenseExpensePaidBy: null,
  builtIn: false,
  isActive: true,
  version: 0,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
});

const COMPANY_TYPES = [
  catalogItem(CT_COURT, 'رسوم قضائية', 'company'),
  catalogItem(CT_PARK, 'الانتظار في الممنوع', 'company'),
];
/**
 * The palette's own order, as `violation-type-colour` declares it. Written out here so a test can
 * say WHICH colour each position gets — the rule is «the Nth type gets the Nth hue», and only a
 * test that names them can tell that apart from «they happened not to collide».
 */
const PALETTE_ORDER = [
  'sky',
  'amber',
  'emerald',
  'violet',
  'rose',
  'cyan',
  'orange',
  'indigo',
] as const;

const DRIVER_TYPES = [
  catalogItem(DT_SPEED, 'سرعة', 'driver'),
  catalogItem(DT_BELT, 'حزام', 'driver'),
];

const rollupRow = (over: Partial<FleetViolationRollupDto> = {}): FleetViolationRollupDto => ({
  vehicleId: V1,
  code: '168',
  year: 2026,
  vehicleCount: 4,
  vehicleAmount: 2040.15,
  driverCount: 0,
  driverAmount: 0,
  totalCount: 4,
  totalAmount: 2040.15,
  // Nothing ticked, so what is outstanding IS what the year came to — money AND count. A test
  // that wants a settled car overrides these six and leaves the figures above alone, which is the
  // whole point of there being two sets.
  outstandingVehicleAmount: 2040.15,
  outstandingDriverAmount: 0,
  outstandingTotalAmount: 2040.15,
  outstandingVehicleCount: 4,
  outstandingDriverCount: 0,
  outstandingTotalCount: 4,
  rowCount: 4,
  collectedCount: 0,
  totalBeforeGrievance: 0,
  ...over,
});

const driverRow = (over: Partial<FleetViolationDto> = {}): FleetViolationDto => ({
  id: 'vio-1',
  kind: 'driver',
  vehicleId: V1,
  vehicleCode: null,
  violationTypeId: DT_SPEED,
  amount: 400,
  year: null,
  count: null,
  unitValue: null,
  date: '2026-02-01T00:00:00.000Z',
  filedYear: null,
  homeVehicleId: null,
  driverEmployeeId: E1,
  driverName: null,
  collected: false,
  fromOldBook: false,
  driverNamedBy: null,
  driverNamedAt: null,
  namedByMe: false,
  namedDriver: null,
  canNameDriver: false,
  version: 0,
  createdAt: '2026-02-01T00:00:00.000Z',
  updatedAt: '2026-02-01T00:00:00.000Z',
  ...over,
});

const store = (
  permissions = [
    'fleetViolation.view',
    'fleetViolation.record',
    'fleetViolation.edit',
    'fleetViolation.delete',
    'fleetViolation.collect',
    'fleetViolation.grievance',
  ],
  /** A key's scope when it is not organization-wide — the narrow cases (R2). */
  scopes: Record<string, DataScope> = {},
) =>
  configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer },
    preloadedState: {
      locale: { locale: 'ar' as Locale, dir: 'rtl' as const },
      auth: {
        me: {
          id: 'u1',
          permissions: Object.fromEntries(permissions.map((p) => [p, scopes[p] ?? 'organization'])),
        } as unknown as MeDto,
        status: 'signedIn' as const,
      },
    },
  });

const page = ({
  rollup = [rollupRow()],
  drivers = [driverRow()],
  driverPages,
  driverTotal,
  driverOutstanding,
  driverSum,
  permissions,
  scopes,
  seedCatalogs = true,
  year,
  codes,
  client,
}: {
  /** `null` = seed nothing, so the query is genuinely pending. `undefined` would fall
   *  through to the default and quietly seed a row. */
  rollup?: FleetViolationRollupDto[] | null;
  drivers?: FleetViolationDto[] | null;
  /** Several pages already in hand — for the cases about reaching past the first one. */
  driverPages?: FleetViolationDto[][];
  /** How many rows MATCHED, when that is more than the pages seeded here hold. */
  driverTotal?: number;
  /**
   * What the server says is still owed over the WHOLE filter (`meta.outstandingAmount`, D03) —
   * by default the owed rows seeded here, as a fully loaded answer would carry.
   */
  driverOutstanding?: number;
  /**
   * What the server says every fine of the WHOLE filter comes to (`meta.totalAmount`, the
   * footer's figure since rev 1.35) — by default the rows seeded here, collected or not.
   */
  driverSum?: number;
  permissions?: string[];
  /** Keys held below the organization — a narrow reader (R2). */
  scopes?: Record<string, DataScope>;
  seedCatalogs?: boolean;
  year?: string;
  /**
   * One car's code on BOTH halves — `?codes=<code>&dcodes=<code>`, the link the car record's
   * «المخالفات» opens — seeded under the keys the two halves then ask with.
   */
  codes?: string;
  /** The cache to render with, so a case can read back what the halves asked for. */
  client?: QueryClient;
} = {}): string => {
  const qc = client ?? new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(
    listKey('fleet', 'vehicles', {
      pageSize: 200,
      sortBy: 'code',
      sortDir: 'asc',
    }),
    undefined,
  );
  if (seedCatalogs) {
    qc.setQueryData(
      listKey('fleet', 'catalogs', { kind: 'violationType', violationSide: 'company' }),
      { items: COMPANY_TYPES, meta: { page: 1, pageSize: 100, totalItems: 2, totalPages: 1 } },
    );
    qc.setQueryData(
      listKey('fleet', 'catalogs', { kind: 'violationType', violationSide: 'driver' }),
      { items: DRIVER_TYPES, meta: { page: 1, pageSize: 100, totalItems: 2, totalPages: 1 } },
    );
  }
  if (rollup !== null) {
    qc.setQueryData(
      [
        'fleet',
        'violations',
        'rollup',
        // The YEARS and the CODES, as the one string each carries — several of either are one
        // question and one cache entry, and a fresh array each render would otherwise mint a new
        // key every time.
        { year: year === undefined ? '' : year, vehicleCodes: codes ?? '' },
      ],
      rollup,
    );
  }
  if (drivers !== null) {
    // AN INFINITE QUERY'S CACHE SHAPE, not a plain one. The board accumulates pages
    // (`useViolationsPages`) so that a fleet with more fines than one page still reaches all of
    // them, and TanStack stores that as `{ pages, pageParams }`. Seeding the old single-page
    // object left every driver row off the board — which is how this suite caught the change.
    //
    // `driverPages` lets a case seed SEVERAL pages and say how many rows matched in total, which
    // is what the >100 cases need; the common case is one page holding everything.
    const pages = driverPages ?? [drivers];
    const matched = driverTotal ?? drivers.length;
    const owed =
      driverOutstanding ??
      pages.flat().reduce((sum, row) => (row.collected ? sum : sum + row.amount), 0);
    const whole = driverSum ?? pages.flat().reduce((sum, row) => sum + row.amount, 0);
    const size = pages[0]?.length ?? 25;
    qc.setQueryData(
      listKey('fleet', 'violations', {
        kind: 'driver',
        // The chunk the board asks for is a CONSTANT now — there is no «لكل صفحة» box on this
        // screen, because reaching the whole answer is «تحميل المزيد» rather than a page size.
        pageSize: MAX_PAGE_SIZE,
        // The ORDER the ledger opens in, in both shapes: `sortBy`/`sortDir` are the platform's
        // pagination contract and `sort` is the whole order, which is what a reader who clicks a
        // second column adds to.
        sortBy: 'date',
        sortDir: 'desc',
        sort: 'date:desc',
        ...(codes === undefined ? {} : { vehicleCodes: codes }),
        paged: 'infinite',
      }),
      {
        pages: pages.map((items, at) => ({
          items,
          meta: {
            page: at + 1,
            pageSize: size,
            totalItems: matched,
            totalPages: Math.max(1, Math.ceil(matched / Math.max(1, size))),
            outstandingAmount: owed,
            totalAmount: whole,
          },
        })),
        pageParams: pages.map((_, at) => at + 1),
      },
    );
  }
  return renderToStaticMarkup(
    <Provider store={store(permissions, scopes)}>
      <QueryClientProvider client={qc}>
        <MemoryRouter
          initialEntries={[
            `/fleet/violations${
              year === undefined && codes === undefined
                ? ''
                : `?${new URLSearchParams({
                    ...(year === undefined ? {} : { year }),
                    ...(codes === undefined ? {} : { codes, dcodes: codes }),
                  }).toString()}`
            }`,
          ]}
        >
          <ViolationsPage />
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

// ── 1 · a type belongs to one side ──────────────────────────────────────────

describe('the two halves offer their OWN violation types, and only those', () => {
  it('puts both ledgers on one screen, company first so RTL reads it on the right', () => {
    const markup = page();
    expect(markup).toContain('data-violations-split="true"');
    expect(markup, 'the company half').toContain('data-violations-panel="company"');
    expect(markup, 'the drivers half').toContain('data-violations-panel="driver"');
    expect(
      markup.indexOf('data-violations-panel="company"'),
      'company is first in the DOM, which is the right in RTL',
    ).toBeLessThan(markup.indexOf('data-violations-panel="driver"'));
  });

  it('keeps a settled car’s FIGURES on its line and takes its money out of the totals', () => {
    // «كل الارقام بتاعت العربيه تفضل موجوده متتحولش ل صفر بس الاجماليات بتاعت الجدول العربيه اللى
    // خلصت تتطرح من الجدول» — the drivers' half's own behaviour, asked for on the company half.
    const settled = page({
      rollup: [
        rollupRow({
          code: '150',
          vehicleAmount: 500,
          totalAmount: 500,
          collectedCount: 4,
          outstandingVehicleAmount: 0,
          outstandingTotalAmount: 0,
        }),
      ],
    });
    // The LINE still says what the year came to…
    expect(settled, 'the figure is still on the row').toContain('500');
    // …and the FOOTER has nothing left to chase, because its three figures read the outstanding
    // half. A footer summing the column above it would still be reporting 500 owed on a car
    // somebody has just been paid for.
    const source = readFileSync(join(HERE, 'components/CompanyViolationsPanel.tsx'), 'utf8');
    const block = source.slice(source.indexOf('const totals = useMemo'), source.indexOf('[rows],'));
    expect(block).toContain('r.outstandingVehicleAmount');
    expect(block).toContain('r.outstandingDriverAmount');
    expect(block).toContain('r.outstandingTotalAmount');
    expect(block, 'and never the full figures, which are the row’s business').not.toContain(
      'r.vehicleAmount',
    );
  });

  it('offers company types in the company form and NEVER a driver type', () => {
    const markup = page();
    const company = markup.slice(
      markup.indexOf('data-violations-panel="company"'),
      markup.indexOf('data-violations-panel="driver"'),
    );
    expect(company, 'the company vocabulary').toContain('رسوم قضائية');
    expect(company, 'and the rest of it').toContain('الانتظار في الممنوع');
    expect(company, 'never a driver fine').not.toContain('سرعة');
    expect(company, 'nor another').not.toContain('حزام');
  });

  it('counts driver types in the bar and NEVER a company type', () => {
    const markup = page();
    const driver = markup.slice(markup.indexOf('data-violations-panel="driver"'));
    expect(driver, 'a counter for each driver type').toContain(`data-driver-count="${DT_SPEED}"`);
    expect(driver).toContain(`data-driver-count="${DT_BELT}"`);
    expect(driver, 'never a company fine').not.toContain('رسوم قضائية');
    expect(driver).not.toContain('الانتظار في الممنوع');
  });

  it('has exactly one counter per live driver type — the catalog decides how many', () => {
    const markup = page();
    const counters = [...markup.matchAll(/data-driver-count="([^"]+)"/g)].map((m) => m[1]);
    expect(counters).toEqual([DT_SPEED, DT_BELT]);
  });

  it('renders no counters at all when the catalog has not answered yet', () => {
    const markup = page({ seedCatalogs: false });
    expect(markup, 'nothing invented client-side').not.toContain('data-driver-count=');
  });
});

// ── 2 · the bar counts, then names ──────────────────────────────────────────

describe('the drivers bar: counts in, one card per fine out', () => {
  const TYPES = [
    { id: DT_SPEED, name: 'سرعة' },
    { id: DT_BELT, name: 'حزام' },
  ];

  it('opens one card per unit counted, in the catalog’s order', () => {
    const cards = entryCards(TYPES, { [DT_SPEED]: 1, [DT_BELT]: 2 });
    expect(cards.map(cardLabel)).toEqual(['سرعة - 1', 'حزام - 1', 'حزام - 2']);
  });

  it('carries over what is already typed when a count grows', () => {
    const first = entryCards(TYPES, { [DT_SPEED]: 1 });
    const typed = first.map((c) => ({
      ...c,
      driverEmployeeId: E1,
      amount: '400',
      date: '2026-02-01',
    }));
    const grown = entryCards(TYPES, { [DT_SPEED]: 2 }, typed);
    expect(grown, 'two cards now').toHaveLength(2);
    expect(grown[0]?.driverEmployeeId, 'the first keeps its driver').toBe(E1);
    expect(grown[1]?.driverEmployeeId, 'the new one is blank').toBe('');
  });

  it('drops the highest ordinal when a count shrinks, not the one being filled', () => {
    const two = entryCards(TYPES, { [DT_SPEED]: 2 }).map((c, i) => ({
      ...c,
      amount: String(i + 1),
    }));
    const one = entryCards(TYPES, { [DT_SPEED]: 1 }, two);
    expect(one).toHaveLength(1);
    expect(one[0]?.amount, 'the first survives').toBe('1');
  });

  it('renames cards when the catalog renames the type', () => {
    const cards = entryCards(TYPES, { [DT_SPEED]: 1 });
    const renamed = entryCards([{ id: DT_SPEED, name: 'سرعة زائدة' }], { [DT_SPEED]: 1 }, cards);
    expect(cardLabel(renamed[0] as DriverEntryCard)).toBe('سرعة زائدة - 1');
  });

  it('is not fileable until every card names a day, a driver and money', () => {
    const cards = entryCards(TYPES, { [DT_SPEED]: 2 });
    expect(entryComplete(cards), 'nothing filled').toBe(false);
    const half = [
      { ...(cards[0] as DriverEntryCard), date: '2026-02-01', driverEmployeeId: E1, amount: '400' },
      cards[1] as DriverEntryCard,
    ];
    expect(entryComplete(half), 'one card still empty').toBe(false);
    expect(incompleteCards(half), 'and the panel can point at it').toEqual([
      `${DT_BELT}:1`.replace(DT_BELT, DT_SPEED) === half[1]?.key
        ? (half[1]?.key as string)
        : (half[1]?.key as string),
    ]);
    const whole = half.map((c) => ({
      ...c,
      date: '2026-02-01',
      driverEmployeeId: E1,
      amount: '400',
    }));
    expect(entryComplete(whole)).toBe(true);
    expect(incompleteCards(whole)).toEqual([]);
  });

  it('refuses a bad amount rather than filing a zero', () => {
    const [card] = entryCards(TYPES, { [DT_SPEED]: 1 });
    const typed = { ...(card as DriverEntryCard), date: '2026-02-01', driverEmployeeId: E1 };
    expect(entryComplete([{ ...typed, amount: 'abc' }])).toBe(false);
    expect(entryComplete([{ ...typed, amount: '' }])).toBe(false);
    expect(entryComplete([{ ...typed, amount: '400.555' }]), 'more than piastres').toBe(false);
    expect(entryComplete([{ ...typed, amount: '400.50' }])).toBe(true);
  });

  it('adds up only what is really a number', () => {
    const cards = entryCards(TYPES, { [DT_SPEED]: 2 }).map((c, i) => ({
      ...c,
      amount: i === 0 ? '400' : 'oops',
    }));
    expect(entryTotal(cards)).toBe(400);
  });

  it('sends ONE payload carrying every card, against the one vehicle', () => {
    const cards = entryCards(TYPES, { [DT_SPEED]: 1, [DT_BELT]: 1 }).map((c) => ({
      ...c,
      date: '2026-02-01',
      driverEmployeeId: E1,
      amount: '400',
    }));
    const payload = toBatchPayload(V2, cards);
    expect(payload.vehicleId).toBe(V2);
    expect(payload.rows).toHaveLength(2);
    expect(payload.rows.map((r) => r.violationTypeId)).toEqual([DT_SPEED, DT_BELT]);
    expect(payload.rows[0]?.amount, 'money is a number by the time it ships').toBe(400);
    expect(payload.rows[0]?.date.toISOString()).toBe('2026-02-01T00:00:00.000Z');
  });

  it('throws rather than filing a partial stack', () => {
    const cards = entryCards(TYPES, { [DT_SPEED]: 2 }).map((c, i) =>
      i === 0 ? { ...c, date: '2026-02-01', driverEmployeeId: E1, amount: '400' } : c,
    );
    // A client that trimmed the empty card would file one fine, report success, and leave the
    // reader believing two were recorded.
    expect(() => toBatchPayload(V2, cards)).toThrow();
    expect(() => toBatchPayload('', [])).toThrow();
  });

  it('keeps the entry layer CLOSED until something is counted', () => {
    // It used to be a permanently visible dark box that said «nothing here yet» — a third of the
    // panel's height spent telling a reader that they had not started. It is a layer now: counting
    // opens it, and until then the board below has that room.
    const markup = page();
    expect(markup, 'no entry layer before anything is counted').not.toContain(
      'data-entered-panel="true"',
    );
    expect(markup, 'and no empty-state placeholder either').not.toContain('data-entered-empty');
    // The counting bar itself is what IS on screen — the way in is still visible.
    expect(markup, 'the counting bar is still there').toContain('data-driver-bar="true"');
  });
});

// ── 3b · the old book's rows are green ──────────────────────────────────────

describe('a fine from the old book is GREEN — «ويكون الصف لونه اخضر»', () => {
  /** The `<tr>` a row's own collect button sits in — the tint must be on THAT tag. */
  const rowTag = (markup: string, id: string): string => {
    const at = markup.indexOf(`data-collect="${id}"`);
    expect(at, `${id} is on the board`).toBeGreaterThan(-1);
    const open = markup.lastIndexOf('<tr', at);
    return markup.slice(open, markup.indexOf('>', open) + 1);
  };

  it('paints the book’s row green and leaves a typed one the normal colour', () => {
    const markup = page({
      drivers: [driverRow({ id: 'book', fromOldBook: true }), driverRow({ id: 'typed' })],
    });
    expect(rowTag(markup, 'book'), 'the book’s row').toContain(FROM_OLD_BOOK_ROW);
    expect(rowTag(markup, 'typed'), 'a row somebody typed').not.toContain('bg-green-');
    expect(rowTag(markup, 'typed')).not.toContain(COLLECTED_ROW);
  });

  it('is a green of its own — the pale one still means «settled» on a typed fine', () => {
    // The settled tint was green before the book's rows were; one shade for both would make the
    // legend untrue of every typed fine somebody ticked.
    expect(FROM_OLD_BOOK_ROW).not.toBe(COLLECTED_ROW);
    const markup = page({
      drivers: [
        driverRow({ id: 'book', fromOldBook: true, collected: true }),
        driverRow({ id: 'typed', collected: true }),
      ],
    });
    expect(rowTag(markup, 'book'), 'the book’s row stays green when settled').toContain(
      FROM_OLD_BOOK_ROW,
    );
    expect(rowTag(markup, 'book'), 'with one tint, not two fighting').not.toContain(COLLECTED_ROW);
    const at = markup.indexOf('data-collect="book"');
    const tick = markup.slice(markup.lastIndexOf('<button', at), markup.indexOf('>', at) + 1);
    expect(tick, 'the tick is what still says it is settled').toContain('aria-pressed="true"');
    expect(rowTag(markup, 'typed'), 'a typed, settled fine keeps its pale tint').toContain(
      COLLECTED_ROW,
    );
  });

  it('says what the green means, with the green beside the words — only while a book row is shown', () => {
    const withBook = page({ drivers: [driverRow({ fromOldBook: true })] });
    expect(withBook).toContain('data-from-old-book-legend="true"');
    expect(withBook).toContain(t('fleet.violations.fromOldBookLegend'));
    expect(t('fleet.violations.fromOldBookLegend')).toBe(
      'الصفوف باللون الأخضر منقولة من النظام القديم',
    );
    const legend = withBook.slice(withBook.indexOf('data-from-old-book-legend'));
    expect(legend.slice(0, legend.indexOf('</p>')), 'the swatch is the row’s own green').toContain(
      FROM_OLD_BOOK_ROW,
    );

    const typedOnly = page({ drivers: [driverRow({ collected: true })] });
    expect(typedOnly, 'no legend for a colour nobody can see').not.toContain(
      'data-from-old-book-legend',
    );
  });

  it('decides the colour in ONE place, for both tables that list fines', () => {
    expect(violationRowTone({ fromOldBook: true, collected: false })).toBe(FROM_OLD_BOOK_ROW);
    expect(violationRowTone({ fromOldBook: true, collected: true })).toBe(FROM_OLD_BOOK_ROW);
    expect(violationRowTone({ fromOldBook: false, collected: true })).toBe(COLLECTED_ROW);
    expect(violationRowTone({ fromOldBook: false, collected: false })).toBeUndefined();
    for (const file of [
      'components/DriverViolationsPanel.tsx',
      'components/CompanyViolationsDetailLayer.tsx',
    ]) {
      const code = readFileSync(join(HERE, file), 'utf8');
      expect(code, `${file} asks the one helper`).toContain('rowClassName={violationRowTone}');
      expect(code, `${file} writes no tint of its own`).not.toContain(
        "'bg-emerald-50 dark:bg-emerald-950/40'",
      );
      expect(code, `${file} explains the green`).toContain('<FromOldBookLegend');
    }
    const layer = readFileSync(join(HERE, 'components/CompanyViolationsDetailLayer.tsx'), 'utf8');
    expect(
      (layer.match(/rowClassName=\{violationRowTone\}/g) ?? []).length,
      'both of the layer’s tables',
    ).toBe(2);
  });
});

// ── 3 · collected is the server's answer ────────────────────────────────────

describe('collected: stored, shown, and never painted ahead of the write', () => {
  it('offers the tick on every driver row and reports the stored state', () => {
    const markup = page({ drivers: [driverRow({ collected: false })] });
    expect(markup).toContain('data-collect="vio-1"');
    expect(markup, 'not collected yet').toContain('aria-pressed="false"');
  });

  it('tints the row and flips the tick once the server says collected', () => {
    const markup = page({ drivers: [driverRow({ collected: true })] });
    expect(markup, 'the tick reads as pressed').toContain('aria-pressed="true"');
    expect(markup, 'and the row is green').toContain('bg-emerald-50');
  });

  it('leaves an uncollected row untinted', () => {
    const markup = page({ drivers: [driverRow({ collected: false })] });
    expect(markup).not.toContain('bg-emerald-50 dark:bg-emerald-950/40');
  });

  it('offers no tick to a reader without the collect grant', () => {
    const markup = page({
      permissions: ['fleetViolation.view', 'fleetViolation.edit'],
      drivers: [driverRow()],
    });
    expect(markup).not.toContain('data-collect=');
    expect(markup, 'but editing is still theirs').toContain('data-edit="vio-1"');
  });

  it('offers no edit or delete to a reader who may only look', () => {
    const markup = page({ permissions: ['fleetViolation.view'], drivers: [driverRow()] });
    expect(markup).not.toContain('data-edit=');
    expect(markup).not.toContain('data-delete=');
    expect(markup).not.toContain('data-collect=');
  });

  it('hides the statement form from a reader who may not record', () => {
    const markup = page({ permissions: ['fleetViolation.view'] });
    // The bar is still drawn — it is the screen's shape — but its save is refused.
    expect(markup).toContain('data-company-save="true"');
    expect(markup).toContain('disabled');
  });
});

// ── 4 · a car's years stay apart ────────────────────────────────────────────

/**
 * What a count badge SAYS — the text between its own tags, found by the badge's data attribute.
 *
 * These panels render to a string (no DOM in this suite), so the badge is read out of the markup;
 * reading it by tag boundaries rather than by a character count is what keeps the assertion about
 * the count instead of about the element's attribute list.
 */
const countBadgeText = (markup: string, attribute: string): string => {
  const at = markup.indexOf(attribute);
  if (at === -1) throw new Error(`no element carries ${attribute}`);
  const open = markup.indexOf('>', at);
  const close = markup.indexOf('<', open);
  return markup
    .slice(open + 1, close)
    .replace(/<!--.*?-->/g, '')
    .trim();
};

describe('the eight reported defects, as rules the markup carries', () => {
  // These were verified by hand in Chromium, which is the only place a click, a computed width or
  // a drawer's real screen edge can be checked. What is checkable HERE is the decision each fix
  // encodes — and none of it was, so every one of these could be reverted with the whole suite
  // green. Each assertion below fails against the code as it stood before its fix.

  it('the car comes from the REGISTRY — typing searches it, it is never free text', () => {
    // The rule has not changed: a code the registry does not carry must not be storable, because
    // the statement would name a car that does not exist. What changed is how the registry is
    // reached — the owner asked to type the code, and a `<select>` could only ever offer one page
    // of it (MAX_PAGE_SIZE, 100), so the hundred-and-first car was unpickable. The typed text is a
    // SEARCH; `Combobox` still commits an option or nothing.
    const markup = page();
    expect(markup, 'no free-text code box writing straight into the form').not.toContain(
      'data-company-form="code"',
    );
    // By its own hook, not by `aria-label`: «كود السيارة» is the Arabic for both
    // `fleet.vehicles.fields.code` and `fleet.odometer.columns.vehicle`, so the filter bar's car
    // picker answers to the same name and an assertion on it proves nothing about this control.
    const at = markup.indexOf('data-vehicle-select="company-entry"');
    expect(at, 'the entry row picks the car from the registry').toBeGreaterThan(-1);
    const tag = markup.slice(markup.lastIndexOf('<', at), markup.indexOf('>', at));
    expect(tag, 'a searchable box').toContain('role="combobox"');
    const source = readFileSync(join(HERE, 'components/VehicleCodeCombobox.tsx'), 'utf8');
    expect(source, 'and it commits an id the registry answered with').toContain(
      'byCode.get(code) ?? ',
    );
  });

  it('«اختر نوع المخالفة» cannot be chosen back to nothing', () => {
    // A statement row has no «no type» value — the server refuses it — so the empty option exists
    // to name the control, not to be an answer.
    const markup = page();
    const at = markup.indexOf('اختر نوع المخالفة');
    expect(at, 'the type control is rendered').toBeGreaterThan(-1);
    const select = markup.slice(at, markup.indexOf('</select>', at));
    expect(select, 'the empty option is disabled').toMatch(/<option value=""[^>]*disabled/);
  });

  it('the year is sized OUTSIDE the control, because `cn` cannot merge widths', () => {
    // `cn` is a plain joiner: a width handed to `Select` sits beside its own `w-full` and loses,
    // which is why the year measured 86px however large a class it was given. The width therefore
    // lives on the elements around it — and now that the entry row is one line that COMPRESSES
    // rather than a row of fixed boxes, that is the field's share of the row (`flex-… basis-0`
    // over a `min-w-[…]` floor) with a `w-full` wrapper filling it.
    const markup = page();
    const at = markup.indexOf('data-company-form="year"');
    expect(at).toBeGreaterThan(-1);
    // From the FIELD that holds it: `Field`'s own `space-y-1.5` is the nearest landmark before
    // the control, and the field is where the share and the floor live.
    const field = markup.slice(markup.lastIndexOf('space-y-1.5', at), at);
    expect(field, 'the wrapper fills the field rather than naming a size').toContain(
      'class="w-full"',
    );
    expect(field, 'and the field takes a weighted share of the row').toMatch(
      /flex-\[[\d.]+\] basis-0 min-w-\[/,
    );
    // The control itself still carries no width of its own beyond `w-full` — the trap this test
    // was written for.
    const select = markup.slice(at, markup.indexOf('>', at));
    expect(select, 'no fixed width smuggled onto the control').not.toMatch(/\sw-\d/);
  });

  it('both filter bars write each filter NAME above its control', () => {
    const markup = page();
    for (const label of [
      translate('ar', 'fleet.vehicles.fields.code'),
      translate('ar', 'fleet.violations.fields.driver'),
      translate('ar', 'fleet.violations.fields.amount'),
    ]) {
      expect(markup, `${label} is named above its control`).toContain(
        `data-filter-field="${label}"`,
      );
    }
  });

  it('the printed sheet reports what is STILL OWED, not what the year came to', () => {
    // «لما باجى اطبع بيجيب اللى خلص واللى مخلصش ف الجدول لا انا عاوز الجدول يجيب اللى مخلصش بس
    // يعنى هيبقوا 3 كدا مش 8». The screen keeps both halves; the document is a demand for money,
    // and one that lists what has already been paid is asking for it twice.
    const panel = readFileSync(join(HERE, 'components/CompanyViolationsPanel.tsx'), 'utf8');
    const code = panel.replace(/\/\*[\s\S]*?\*\//gu, '');
    for (const build of ['const exportRows', 'const sheetRows']) {
      const body = code.slice(code.indexOf(build), code.indexOf('};', code.indexOf(build)));
      for (const field of [
        'outstandingVehicleCount',
        'outstandingVehicleAmount',
        'outstandingDriverCount',
        'outstandingDriverAmount',
        'outstandingTotalCount',
        'outstandingTotalAmount',
      ]) {
        expect(body, `${build} carries ${field}`).toContain(field);
      }
      // …and none of the full figures, which is the half that must NOT reach the document.
      for (const field of ['r.vehicleCount', 'r.totalAmount', 'r.driverAmount']) {
        expect(body, `${build} leaves ${field} on the screen`).not.toContain(field);
      }
    }
    // The SCREEN is untouched: the four lines of a group still say what the year came to.
    expect(code, 'the board still reads the full figures').toContain("amount: 'vehicleAmount'");
    expect(code).toContain("amount: 'totalAmount'");
  });

  it('the company bar reads السنة · كود السيارة · الحالة, in that order', () => {
    // «بدل ما السنه الحاله كود السيارة يبقى السنه كود السيارة الحاله». The car sits between the
    // year and the state because that is the order the question is asked in: which year, which
    // car, and only then what has been settled about it — and the state is the one of the three a
    // reader changes while looking at the board rather than before.
    //
    // Scoped to the COMPANY half: the drivers' bar beside it names its own car filter too, and an
    // unscoped search would find whichever came first in the document.
    const markup = page();
    const half = markup.slice(0, markup.indexOf('data-driver-form='));
    const order = [...half.matchAll(/data-filter-field="([^"]+)"/g)].map((m) => m[1] as string);
    expect(order.slice(0, 3)).toEqual([
      translate('ar', 'fleet.violations.fields.year'),
      translate('ar', 'fleet.vehicles.fields.code'),
      translate('ar', 'fleet.violations.columns.settledState'),
    ]);
  });

  it('every violation type wears a DIFFERENT colour, on the counter and on the card', () => {
    // «كل مخالفة بباك جراوند مختلف». Two things had to be true and neither was: the counters were
    // handed their colour as a `className`, where the control's own `bg-white` beat it, so they
    // rendered plain; and the colour came from a HASH, which gave two of the four seeded types the
    // same slot out of eight.
    const markup = page();
    // `class` is emitted BEFORE the data attribute, so the counter is found by its hook and its
    // class list read backwards from there.
    const counters = [...markup.matchAll(/class="([^"]*)"[^>]*data-driver-count="/g)].map(
      (m) => m[1] ?? '',
    );
    expect(counters.length, 'a counter per type').toBeGreaterThanOrEqual(2);
    const hues = counters.map((c) => c.match(/bg-(\w+)-100/)?.[1] ?? '');
    expect(new Set(hues).size, `distinct hues: ${hues.join(',')}`).toBe(counters.length);
    // The colour follows the type's POSITION in the catalog, which is what makes «all different»
    // a promise rather than luck. Distinctness alone does not prove it: two types out of eight
    // slots rarely collide under a hash either, and the real board's four DID.
    expect(hues, 'the palette, in catalog order').toEqual(PALETTE_ORDER.slice(0, hues.length));
    // And the tone is the ONLY background on the control: handed in as a `className` it landed
    // beside the input's own `bg-white` and lost, which is why every counter rendered plain.
    for (const c of counters) {
      expect(c, 'no white underneath the tone').not.toContain('bg-white');
    }
  });

  it('the type filter takes SEVERAL kinds, not one', () => {
    // A clerk reconciling a stack asks «speeding and seatbelt». A `<select>` cannot be asked that,
    // which is why this is a listbox trigger and why the URL key carries a list.
    const markup = page();
    const at = markup.indexOf(
      `data-filter-field="${translate('ar', 'fleet.violations.fields.type')}"`,
    );
    expect(at, 'the type filter is named').toBeGreaterThan(-1);
    const field = markup.slice(at, at + 700);
    expect(field, 'a multi-select, not a dropdown').toContain('aria-haspopup="listbox"');
    expect(field, 'and not a single-value select').not.toContain('<select');
  });

  it('no filter is NAMED with an instruction', () => {
    // «اختر نوع المخالفة» is what to DO, not what the column asks about. A bar's labels are nouns;
    // the imperative belongs inside the control, as its empty row.
    const markup = page();
    const labels = [...markup.matchAll(/data-filter-field="([^"]+)"/g)].map((m) => m[1]);
    expect(labels.length, 'both bars rendered their fields').toBeGreaterThanOrEqual(6);
    for (const label of labels) {
      expect(label, `${label} names a thing, not an action`).not.toMatch(/^اختر/);
    }
  });

  it('the company entry row WRAPS rather than scrolling sideways', () => {
    // At half the screen the row needs 825px and has 556. `overflow-x-auto` put «العدد» and the
    // total behind a scrollbar inside a form, where nothing said they were there.
    const markup = page();
    const at = markup.indexOf('data-company-form="year"');
    const container = markup.slice(Math.max(0, at - 900), at);
    expect(container, 'the entry row wraps').toContain('flex-wrap');
    expect(container, 'and does not scroll').not.toContain('overflow-x-auto');
  });

  it('the driver entry PICKS its car, exactly as the company entry does', () => {
    const markup = page();
    expect(markup, 'no typed code box').not.toContain('data-driver-form="code"');
    expect(markup).toContain('data-vehicle-select="driver-entry"');
  });

  it('a fully settled (vehicle, year) group is marked as such', () => {
    // The tick changed colour on its own, which told a reader nothing until they had found it.
    // Settled is a state of the GROUP, and the drivers' board beside this one has tinted its
    // settled rows green since it was built.
    const settled = page({ rollup: [rollupRow({ rowCount: 3, collectedCount: 3 })] });
    const at = settled.indexOf('data-rollup-settled="true"');
    expect(at, 'the group says it is settled').toBeGreaterThan(-1);
    // The tint must be on THAT tag. `bg-emerald-50` is also how the drivers' board marks its own
    // settled rows, and both halves render into this one string — so an unscoped `toContain`
    // passes on the neighbour's green and proves nothing about this group.
    const tag = settled.slice(settled.lastIndexOf('<', at), settled.indexOf('>', at));
    expect(tag, 'and reads as settled').toContain('bg-emerald-50');

    const partial = page({ rollup: [rollupRow({ rowCount: 3, collectedCount: 1 })] });
    expect(partial, 'some is not all').not.toContain('data-rollup-settled="true"');
  });

  it('and EVERY line of that group is green — the zebra stripe does not cancel the tint', () => {
    // «عاوز الصف بتاع العربيه اللى فى مخالفات الشركه هو كمان بالاخضر». The group's green is on
    // the tbody and the stripe is on the rows inside it, so a slate stripe paints straight over
    // the tint: measured in a browser, two of the four lines came back rgba(30,41,59,.3) — plain
    // slate — leaving a settled car reading as two green lines with two grey ones between them.
    const settled = page({ rollup: [rollupRow({ rowCount: 3, collectedCount: 3 })] });
    const from = settled.indexOf('data-rollup-settled="true"');
    const group = settled.slice(from, settled.indexOf('</tbody>', from));
    expect(group, 'no slate is painted over the green').not.toContain('bg-slate-50/60');
    expect(group, 'the stripe is green too').toContain('bg-emerald-100/60');

    // …and an UNSETTLED group keeps the slate rhythm it has always had: the alternation is how
    // this board separates «الشركة» from «السائقين», and dropping it would be a second change
    // nobody asked for.
    const open = page({ rollup: [rollupRow({ rowCount: 3, collectedCount: 0 })] });
    const at = open.indexOf('data-rollup-group=');
    expect(open.slice(at, open.indexOf('</tbody>', at)), 'still striped').toContain(
      'bg-slate-50/60',
    );
  });

  it('every filter field takes an EQUAL share of its row', () => {
    // `flex-1 basis-0` is the whole of «الفلاتر مش مظبوطة»: without it the share of the row a
    // control gets depends on how long its own words happen to be.
    const markup = page();
    const fields = markup.split('data-filter-field=').slice(1);
    expect(fields.length, 'both bars rendered their fields').toBeGreaterThanOrEqual(6);
    for (const field of fields) {
      expect(field.slice(0, 200)).toContain('flex-1 basis-0');
    }
  });

  // NOT asserted here: that the entry cards list is not a scroll box of its own (an `overflow`
  // ancestor clips the absolutely-positioned driver dropdown inside each card). The cards only
  // exist after a counter is pressed, and this suite has no DOM to press one with — a static
  // render contains no `<ul>` at all, so any assertion about it would pass whatever the class
  // list said. It is checked in Chromium instead, against COMPUTED styles and the panel's real
  // painted height, which is stronger than a string match would have been either way.
});

describe('the next round of reports, as rules the markup carries', () => {
  it('no counter can be typed into until the car is chosen', () => {
    // «زرار الحفظ مش شغال» — it was working; the car had not been picked, and `canSave` needs
    // one. Saying so in a message was the first attempt and the owner asked for PREVENTION
    // instead: with no car, there is nothing to count fines against, so the counters are shut.
    const markup = page();
    const counters = markup.split('data-driver-count=').slice(1);
    expect(counters.length, 'the drivers bar renders one counter per type').toBeGreaterThan(0);
    for (const counter of counters) {
      expect(counter.slice(0, 400), 'shut while no car is chosen').toContain('disabled');
    }
  });

  it('the company entry row is ONE line that compresses, never a scroll box', () => {
    // Two earlier shapes were both wrong: `overflow-x-auto` hid «العدد» and the total behind a
    // scrollbar inside a form, and `flex-wrap` + `[&>*]:shrink-0` broke the statement over five
    // lines in a half-width panel.
    const markup = page();
    const save = markup.indexOf('data-company-save');
    const row = markup.slice(markup.lastIndexOf('<div class="flex min-w-0 flex-1', save), save);
    expect(row, 'one line from `md` up').toContain('md:flex-nowrap');
    expect(row, 'and it does not scroll sideways').not.toContain('overflow-x-auto');
    expect(row, 'nothing refuses to shrink any more').not.toContain('[&>*]:shrink-0');
    // Every field takes a weighted share over a floor — that is what "compresses" means.
    const shares = [...row.matchAll(/flex-\[[\d.]+\] basis-0 min-w-\[/g)];
    expect(shares.length, 'year, car, type, unit value, count, total').toBe(6);
  });

  it('both bars ask about the collected state, and the drivers half asks the SERVER', () => {
    // The company rollup arrives whole and is narrowed here; the drivers list is paged, so its
    // filter has to travel or the answer would be «the settled rows of page one».
    const markup = page();
    expect(markup, 'the company half').toContain('data-company-settled');
    expect(markup, 'and the drivers half').toContain('data-driver-settled');
    const panel = readFileSync(join(HERE, 'components/DriverViolationsPanel.tsx'), 'utf8');
    expect(panel, 'the drivers filter is a query parameter').toContain('collected:');
  });

  it('the drivers board can reach every matched row, with no pager — the 100-row cap stays shut', () => {
    // REGRESSION. Removing «السابق / التالي» first left a board that fetched ONE page and stopped:
    // the count beside the filters said «440» over a hundred visible rows, with no control
    // anywhere to reach the other three hundred and forty. The paging rules themselves live in
    // `lib/violations-paging.spec.ts` and the presses are done in Chromium against a real >100
    // dataset; what is pinned HERE is the WIRING, because a component that quietly went back to a
    // single `useQuery` would pass both of those and still hide 340 fines.
    const panel = readFileSync(join(HERE, 'components/DriverViolationsPanel.tsx'), 'utf8');
    const code = panel.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    expect(code, 'pages accumulate rather than replace').toContain('useViolationsPages(params)');
    expect(code, 'every page fetched so far is what the board renders').toContain('flatMap');
    expect(code, 'there is a control that fetches the next one').toContain('fetchNextPage()');
    expect(code, 'offered only while the server still has rows').toContain('hasNextPage === true');
    expect(code, 'and the reader is told how much is on screen').toContain('data-driver-loaded');
    // The page number must not travel in the request params — the hook owns it, and a pinned one
    // would refetch page 1 for every «more».
    const params = code.slice(code.indexOf('const params = useMemo'), code.indexOf('const list ='));
    expect(params, 'no page in the request params').not.toMatch(/\bpage,/);
  });

  it('shows how much of a >100 answer is on screen, and offers the rest', () => {
    // The reported shape, exactly: 440 matched, one page of 100 in hand.
    const first = Array.from({ length: 100 }, (_, i) => driverRow({ id: `vio-${i + 1}` }));
    const markup = page({ driverPages: [first], driverTotal: 440 });
    const at = markup.indexOf('data-driver-loaded');
    expect(at, 'the board says how much it is showing').toBeGreaterThan(-1);
    const said = markup.slice(markup.indexOf('>', at) + 1, markup.indexOf('<', at));
    // Both numbers, not just the total — the rows in hand and the size of the whole answer — in
    // Latin digits, as every figure in «الحركة» (owner, 2026-11-23: «اى ارقام خليها بالانجلش»).
    expect(said, 'both numbers, in Latin digits').toBe(
      translate('ar', 'fleet.violations.loadedOf', { shown: '100', total: '440' }),
    );
    expect(markup, 'with a way to the other 340').toContain('data-driver-load-more');
  });

  it('prints the WHOLE answer’s sum under the board — not the hundred rows in hand, nor only what is owed', () => {
    // D03, the audit's shape: 130 fines matched, 100 loaded at 12.88 each = 1,288.00 in hand. The
    // server's sums over the WHOLE filter differ on purpose: under «الحالة» = الكل the fines come to
    // 1,663.00 (`meta.totalAmount`), of which 1,588.00 is still owed (`meta.outstandingAmount`).
    // Since rev 1.35 the footer is every listed fine — 1,663 — with or without «تحميل المزيد».
    // (Under the dashboard's owed links, `dset=false`, the two are equal: registers-parity pins it.)
    const first = Array.from({ length: 100 }, (_, i) =>
      driverRow({ id: `vio-${i + 1}`, amount: 12.88 }),
    );
    const markup = page({
      driverPages: [first],
      driverTotal: 130,
      driverOutstanding: 1588,
      driverSum: 1663,
    });
    const at = markup.indexOf('data-driver-total');
    expect(at, 'the footer is drawn').toBeGreaterThan(-1);
    const said = markup.slice(markup.indexOf('>', at) + 1, markup.indexOf('</td>', at));
    expect(said).toBe(formatMoney(1663, 'EGP', 'ar'));
    expect(said, 'never only what is owed').not.toBe(formatMoney(1588, 'EGP', 'ar'));
    expect(said, 'never the loaded rows’ sum').not.toBe(formatMoney(1288, 'EGP', 'ar'));
  });

  it('stops offering «تحميل المزيد» once every matched row is on screen', () => {
    const all = Array.from({ length: 12 }, (_, i) => driverRow({ id: `vio-${i + 1}` }));
    const markup = page({ driverPages: [all], driverTotal: 12 });
    expect(markup, 'nothing left to load').not.toContain('data-driver-load-more');
  });

  it('numbers no rows on EITHER board — «شيل التسلسل» from the company half and the drivers half', () => {
    // The serial was the first cell of both: a `seq` column on the drivers grid, and a spanning
    // first `<td>` on the company rollup that ran the four total lines of one car. Both go, and
    // with them the `index` each was counted from.
    const driver = readFileSync(join(HERE, 'components/DriverViolationsPanel.tsx'), 'utf8');
    const company = readFileSync(join(HERE, 'components/CompanyViolationsPanel.tsx'), 'utf8');
    const strip = (src: string): string =>
      src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    for (const [name, code] of [
      ['drivers', strip(driver)],
      ['company', strip(company)],
    ] as const) {
      expect(code, `${name}: no serial cell`).not.toContain('formatNumber(index + 1, locale)');
      expect(code, `${name}: nor a Latin one`).not.toContain('latinNumber(index + 1)');
      expect(code, `${name}: no serial header`).not.toContain('fleet.violations.columns.seq');
    }
    // The company rollup renders its own `<table>`, so the head is the other half of the proof.
    const markup = page();
    const head = markup.slice(markup.indexOf('<thead'), markup.indexOf('</thead>'));
    // Header TEXTS, not a substring search: «م» is one letter and lives inside «المبلغ».
    const headings = [...head.matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/g)].map((m) =>
      (m[1] as string).replace(/<[^>]*>/g, '').trim(),
    );
    expect(headings, 'and no «م» in the company head').not.toContain(
      t('fleet.violations.columns.seq'),
    );
    expect(headings[0], 'the company rollup opens on the year').toBe(
      t('fleet.violations.fields.year'),
    );
  });

  it('this screen carries NO title, NO pager and NO «لكل صفحة» — and the others keep theirs', () => {
    // All three by the owner's instruction, arrived at in that order. The page-size box was the
    // last to go and is the one worth explaining: it only ever existed to work around the pager,
    // and once «تحميل المزيد» reached the whole answer a chunk size stopped being a question to
    // put to a reader at all.
    const markup = page();
    expect(markup, 'no page heading').not.toMatch(/<h1[^>]*>[^<]*مخالفات السيارات/);
    expect(markup, 'no "showing X–Y of Z"').not.toContain(t('common.pagination.showing'));
    const panel = readFileSync(join(HERE, 'components/DriverViolationsPanel.tsx'), 'utf8');
    const code = panel.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    expect(code, 'no pager').not.toContain('<Pagination');
    expect(code, 'no page-size box either').not.toContain('PageSizeSelect');
    expect(code, 'and nothing is left importing it').not.toMatch(
      /import[\s\S]{0,80}PageSizeSelect/,
    );
    // The chunk the board asks for is a constant, not a control the reader sets.
    expect(code, 'the chunk is fixed').toMatch(/pageSize: MAX_PAGE_SIZE/);
    // The heading is a plain centred h2 again — there is no longer a control laid over the row to
    // balance against, which is what the `absolute left-0` was for.
    expect(panel, 'a plain centred heading').toMatch(
      /<h2 className="mb-4 text-center[\s\S]{0,160}driverTitle/,
    );
    expect(code, 'no hand-measured spacer is left to drift').not.toContain('w-[5.5rem]');

    // AND THE REST OF THE APP IS UNTOUCHED. `Pagination` is shared by ~20 other screens; the
    // summary sentence and the page-size box are still its default, so removing them HERE must
    // not have removed them THERE.
    const pagination = readFileSync(join(HERE, '../../shared/ui/Pagination.tsx'), 'utf8');
    expect(pagination, 'the summary is still on by default').toContain('summary = true');
    expect(pagination, 'and the page-size box still ships with it').toContain('<PageSizeSelect');
  });

  it('the car code can be TYPED in both entry rows, and still commits one car', () => {
    // «انه يقدر يكتب برضو وهتكون واحد بس». A native `<select>` also capped the offer at one page
    // of the registry — MAX_PAGE_SIZE, 100 — so on a larger fleet the hundred-and-first car was
    // unpickable and a row already filed against it showed the empty «اختر…» row.
    const markup = page();
    for (const which of ['company-entry', 'driver-entry']) {
      const at = markup.indexOf(`data-vehicle-select="${which}"`);
      expect(at, `${which} renders a car control`).toBeGreaterThan(-1);
      const tag = markup.slice(markup.lastIndexOf('<', at), markup.indexOf('>', at));
      expect(tag, `${which} is a text box, not a dropdown`).toMatch(/^<input\b/);
      expect(tag, `${which} announces itself as a combobox`).toContain('role="combobox"');
    }
    const source = readFileSync(join(HERE, 'components/VehicleCodeCombobox.tsx'), 'utf8');
    // «لازم تظهر كلها»: every car is on offer — the whole registry, narrowed by what is typed —
    // never a page and never a twenty-car shortlist.
    expect(source, 'the whole registry is loaded').toContain('useAllVehicles({ anyStatus })');
    expect(source, 'and narrowed by the typed code').toContain(
      'rankVehicleCodes([...byCode.keys()], query)',
    );
    expect(source, 'no server shortlist').not.toContain('vehicleCodeSearchQuery(');
    // `Combobox` only ever commits an option, which is what «واحد بس» has to mean here: a code no
    // car carries cannot be stored, however it was typed.
    expect(source, 'and the value is a single vehicle id').toContain(
      'onChange: (vehicleId: string) => void',
    );
  });

  it('ONE car for both entry bars — picking it on either side files against the same one', () => {
    // «لما احدد كود عربيه يتحدد فى التانيه تلقائى». A clerk works a car at a time: the company's
    // statement and that car's drivers' fines are the same sitting, and picking it twice was two
    // chances to pick two different cars and file half the sitting against the wrong one.
    const pageSrc = readFileSync(join(HERE, 'pages/ViolationsPage.tsx'), 'utf8');
    expect(pageSrc, 'the page owns it').toContain(
      "const [entryVehicleId, setEntryVehicleId] = useState('')",
    );
    // Handed to BOTH halves, and to nothing else: the two BOARDS keep their own car filters.
    expect((pageSrc.match(/entryVehicleId=\{entryVehicleId\}/g) ?? []).length).toBe(2);
    expect((pageSrc.match(/onEntryVehicleChange=\{setEntryVehicleId\}/g) ?? []).length).toBe(2);
    for (const file of [
      'components/CompanyViolationsPanel.tsx',
      'components/DriverViolationsPanel.tsx',
    ]) {
      const panel = readFileSync(join(HERE, file), 'utf8');
      expect(panel, `${file} reads the shared car`).toContain(
        'const formVehicleId = entryVehicleId;',
      );
      expect(panel, `${file} writes the shared car`).toContain(
        'const setFormVehicleId = onEntryVehicleChange;',
      );
      expect(panel, `${file} keeps no car of its own`).not.toContain(
        "const [formVehicleId, setFormVehicleId] = useState('')",
      );
    }
    // …and a saved driver batch no longer empties it, which would have emptied the other bar too.
    const driverPanel = readFileSync(join(HERE, 'components/DriverViolationsPanel.tsx'), 'utf8');
    expect(driverPanel).not.toContain("setFormVehicleId('')");
  });

  it('neither board’s head is see-through, and the drivers’ head stays put', () => {
    // «راس الجدول بايظ المفروض ميكونش شفاف» · «عاوز اثبت راس الجدول بتاع السواقيين». A sticky head
    // is drawn OVER the rows, so a 60%-opaque one lets them through it and reads as broken.
    const company = readFileSync(join(HERE, 'components/CompanyViolationsPanel.tsx'), 'utf8');
    const head = company.slice(company.indexOf('<thead'), company.indexOf('</thead>'));
    expect(head, 'the company head is pinned').toContain('sticky top-0');
    expect(head, 'and opaque').toContain('dark:bg-slate-800');
    expect(head, 'not 60% of it').not.toContain('dark:bg-slate-800/60');

    // The drivers' board is a `DataTable`, so its head is pinned through the table's own prop —
    // and the wrapper must NOT scroll, or sticky would stick to the wrapper and ride away with it.
    const driver = readFileSync(join(HERE, 'components/DriverViolationsPanel.tsx'), 'utf8');
    expect(driver).toContain('stickyHead');
    expect(driver, 'the table scrolls, not the box around it').toContain(
      '<div className="min-h-0 flex-1">',
    );
    const table = readFileSync(join(HERE, '../../shared/ui/DataTable.tsx'), 'utf8');
    expect(table, 'sticky makes the table itself the scroll port').toContain(
      "stickyHead ? 'h-full overflow-auto' : 'overflow-x-auto'",
    );
    expect(table, 'and turns the head opaque').toContain(
      "stickyHead ? 'dark:bg-slate-800' : 'dark:bg-slate-800/60'",
    );
  });

  it('the company board asks about EVERY car the picker holds, not one of them', () => {
    // The rollup took a single `vehicleId`, so the board resolved a lone code and sent NOTHING the
    // moment a second was picked: the chips read «150، 151 +2» while the table answered for the
    // whole fleet. A filter that silently stops filtering cannot be told from one that is absent.
    const panel = readFileSync(join(HERE, 'components/CompanyViolationsPanel.tsx'), 'utf8');
    expect(panel, 'no "only when exactly one" left anywhere').not.toContain('soleVehicleId');
    expect(panel, 'every picked code travels').toContain('useViolationRollup(');
    expect(panel).toContain('askedCodes');
    // …and it no longer reads the whole registry just to turn one code into one id.
    expect(panel, 'the server resolves the codes now').not.toContain('useVehicles(');

    const api = readFileSync(join(HERE, 'api/fleet-api.ts'), 'utf8');
    const call = api.slice(api.indexOf('export const violationRollup'));
    expect(call.slice(0, 700), 'the codes are what the endpoint is asked').toContain(
      'vehicleCodes',
    );
  });

  it('ticks the drivers’ fines and lets the ticked set be dragged as ONE', () => {
    // «ممكن أعمل مالتي تشيك على أكتر من سواق وأخدهم دراج وأحطهم دروب على العربية نفسها».
    const markup = page();
    expect(markup, 'a tick box per fine').toContain('aria-label="select row"');

    const panel = readFileSync(join(HERE, 'components/DriverViolationsPanel.tsx'), 'utf8');
    expect(panel, 'the shared selection model, not a new one').toContain('useTableSelection(');
    expect(panel, 'and the row is the drag source').toContain('draggable: true');
    expect(panel, 'carrying the whole ticked set').toContain(
      'draggedIds(row.id, selection.selectedIds)',
    );
    expect(panel, 'on its own transfer type').toContain('VIOLATION_DRAG_TYPE');
    // Ticking and dragging are a WRITE's gesture, so both are behind the edit grant — held
    // organization-wide, as the move's route asks (R4), and never in narrow mode.
    expect(panel).toContain('const mayMove = may.edit;');
    expect(readFileSync(join(HERE, 'pages/ViolationsPage.tsx'), 'utf8')).toContain(
      "edit: !narrow && orgWide('fleetViolation.edit'),",
    );
  });

  it('draws no tick box and nothing draggable without the grant', () => {
    const markup = page({ permissions: ['fleetViolation.view'] });
    expect(markup, 'no selection column').not.toContain('aria-label="select row"');
    expect(markup, 'and no drag hook').not.toContain('data-violation-drag');
  });

  it('the car’s group is the drop target, and refuses what it cannot take', () => {
    const panel = readFileSync(join(HERE, 'components/CompanyViolationsPanel.tsx'), 'utf8');
    // The <tbody> is the only element spanning a whole (vehicle, year) group.
    const group = panel.slice(panel.indexOf('<tbody'), panel.indexOf('{TOTAL_ROWS.map'));
    for (const handler of ['onDragOver', 'onDragLeave', 'onDrop']) {
      expect(group, `the group handles ${handler}`).toContain(handler);
    }
    // The refusal is in the CODE, not only in the styling: withholding `preventDefault` on
    // dragover is what actually refuses a drop.
    expect((group.match(/canReceive\(row, mayMove\)/g) ?? []).length).toBeGreaterThanOrEqual(3);
    // …and what it does with the drop: carries them onto THIS group's year, and nothing else.
    expect(panel).toContain('filedYear: row.year');
    expect(panel, 'no tick is set by a drag').not.toContain('collected: true,\n        vehicleId');
  });

  it('a group from the OLD BOOK takes no drop at all', () => {
    // It is named by the code the book wrote and has no car behind it, so accepting would be
    // promising a 422 the reader can do nothing about.
    const markup = page({ rollup: [rollupRow({ vehicleId: null, code: 'كوستر' })] });
    expect(markup).toContain('data-rollup-group="كوستر:2026"');
    expect(markup, 'and it is not a target').not.toContain('data-rollup-droppable');
  });

  it('gives «محمولة على» its own column, naming the CAR as well as the year', () => {
    // «مش عاوز يتكتب على 2025 ويسكت، عاوز كمان الكود ... ك عمود». A fine is filed against a car
    // AND a year, and a year on its own does not say which car's statement it landed on.
    const markup = page({ drivers: [driverRow({ filedYear: 2026, vehicleCode: '150' })] });
    expect(markup, 'the column is there').toContain(t('fleet.violations.columns.carriedOnto'));
    expect(markup, 'and it names both').toContain('150 — 2026');
    // «برضو يفضلوا فى جدول السائقيين» — the row still shows the day it actually happened: the
    // stored day, Latin digits (D41), written «yyyy/mm/dd» as the dashboard's row writes it.
    expect(markup).toContain('>2026/02/01</span>');

    // …and the marker is the way out of a drop: pressing it files the fine under its own date.
    expect(markup).toContain('data-filed-year="vio-1"');
    const panel = readFileSync(join(HERE, 'components/DriverViolationsPanel.tsx'), 'utf8');
    expect(panel, 'and it returns the fine to its own year').toContain('filedYear: null');

    // An unmoved fine reads «—» in that column — almost every row is one.
    expect(page(), 'nothing to press on a fine nobody moved').not.toContain('data-filed-year');
  });

  it('pressing it sends the fine back to the CAR it came from, and names that car first', () => {
    // «لو انا جيت حطيتها على 151 ... لما برجعها المفروض تبقى العربية 150 لا بيخليها 151».
    const panel = readFileSync(join(HERE, 'components/DriverViolationsPanel.tsx'), 'utf8');
    // NO CAR IS SENT. The only one this screen could name is the car the fine is sitting on NOW,
    // which is the wrong one — the row remembers where it came from and the server reads it.
    expect(panel, 'the return names no vehicle').toContain(
      'move.mutateAsync({ ids: [row.id], filedYear: null })',
    );
    expect(panel, 'and it is not the car it was dropped onto').not.toContain(
      'vehicleId: row.vehicleId, filedYear: null',
    );
    // And the reader is told where pressing it goes, which is the half of the undo they cannot
    // see: the badge shows where the fine IS, never where it would go back to.
    expect(panel).toContain("t('fleet.violations.returnToCar'");
    expect(panel).toContain('codeOf.get(row.homeVehicleId)');
  });

  it('the drivers’ board fits its half of the screen instead of scrolling sideways', () => {
    // «انا مش عاوز فيه اسكرول تحت عاوز كله يظهر». `DataTable` reserves 7.5rem per column before it
    // starts scrolling — a floor measured for the wide Fleet registers. This board's columns are a
    // date, a three-digit code, a chip, a short badge and two icon buttons, and at that floor it
    // demanded more width than half a screen has.
    const panel = readFileSync(join(HERE, 'components/DriverViolationsPanel.tsx'), 'utf8');
    expect(panel).toContain('minColumnWidth={5}');
    expect(panel, 'and 8px a column back from the side gutter').toContain('tightGutter');
    // Every column that holds something of a FIXED size takes only that — a date, a code, a chip,
    // a badge, an amount, two icon buttons — so the width they do not need goes to the one column
    // that holds a sentence.
    expect((panel.match(/className: 'w-px/g) ?? []).length).toBeGreaterThanOrEqual(5);
    // …and the one column holding a sentence takes ALL of that remainder — «الاسم صغير اوى بالنسبه
    // للباقى»: a fixed cap folded names into three lines while the board sat half empty beside them.
    expect(panel, 'the name column takes what the others leave').toContain("className: 'w-full'");
    expect(panel, 'and is not capped to a fixed width').not.toContain('w-[6.5rem]');
    // Wide is safe BECAUSE of `overflow-wrap:anywhere`: it drops the cell's min-content width to a
    // single character, so a name kept from the old book with the phone number joined onto it
    // («محمد الكحال ضياء عوني0910000» is ONE token) still cannot set the width of the table.
    // Not `break-all`, which splits ordinary Arabic words mid-letter.
    expect(panel).toContain('[overflow-wrap:anywhere]');
    expect(panel, 'and never broken letter by letter').not.toContain('break-all');

    const table = readFileSync(join(HERE, '../../shared/ui/DataTable.tsx'), 'utf8');
    expect(table, 'the floor is a default, not a law').toContain(
      'Math.max(40, colCount * minColumnWidth)',
    );
    expect(table, 'and the tighter gutter costs nothing vertical').toContain(
      "tightGutter ? 'px-2 py-2' : 'px-3 py-2'",
    );
  });

  it('clears the ticks once the fines have been carried over', () => {
    // `useTableSelection` never prunes its own set, so a selection that survived the move would
    // leave the reader holding rows they have finished with.
    const pageSrc = readFileSync(join(HERE, 'pages/ViolationsPage.tsx'), 'utf8');
    expect(pageSrc).toContain('const [movedAt, setMovedAt] = useState(0)');
    expect(pageSrc).toContain('onMoved={() => setMovedAt((n) => n + 1)}');
    expect(pageSrc).toContain('movedAt={movedAt}');
    const panel = readFileSync(join(HERE, 'components/DriverViolationsPanel.tsx'), 'utf8');
    expect(panel).toContain('if (movedAt > 0) clearSelection();');
  });

  it('the drivers bar wraps rather than scrolling, so the code list is not clipped', () => {
    // An `overflow-x` ancestor computes `overflow-y` to `auto` as well, which would open the car
    // box's dropdown inside a scroll port instead of over the bar. A native select popup escaped
    // that; a typed combobox cannot. The owner did not want a sideways scroll in a form either.
    const panel = readFileSync(join(HERE, 'components/DriverViolationsPanel.tsx'), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/[^\n]*/g, '');
    const bar = panel.slice(
      panel.indexOf('data-driver-bar'),
      panel.indexOf('data-driver-bar') + 400,
    );
    expect(bar, 'no sideways scroll in the entry bar').not.toContain('overflow-x-auto');
    expect(bar, 'it wraps instead').toContain('flex-wrap');
  });

  it('the entry row’s total can hold a real money figure without cutting it', () => {
    // Measured at the 2xl split: «112,500.00 ج.م.» wanted 140px in a 62px cell, and `truncate`
    // showed a cut-off number beside a Save button. A truncated amount is not a smaller amount.
    const panel = readFileSync(join(HERE, 'components/CompanyViolationsPanel.tsx'), 'utf8');
    const at = panel.indexOf('data-company-form-total');
    const field = panel.slice(panel.lastIndexOf('<Field', at), at);
    expect(field, 'the widest share in the row').toMatch(/flex-\[1\.6\] basis-0 min-w-\[5\.5rem\]/);
    expect(panel.slice(at, at + 600), 'and the full figure is always recoverable').toContain(
      'title={',
    );
  });

  it('the drivers’ total is the SERVER’s sum of the whole filter — «الحالة» included — not the rows in hand', () => {
    // The company half is narrowed on the server, and so is this figure (D03): every fine the
    // whole filter finds, every page, `meta.totalAmount` — collected + owed under «الكل», what is
    // owed under «غير محصّل» («ما انا عاوز كل حاجه تظهر على حسب الفلاتر اللى انا عاملها», rev
    // 1.35). A sum of the rows loaded so far stopped at the first hundred — 1,288 under 1,588.
    const panel = readFileSync(join(HERE, 'components/DriverViolationsPanel.tsx'), 'utf8');
    const code = panel.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    expect(code).toContain('formatMoney(meta.totalAmount');
    expect(code, 'no sum of the rows in hand').not.toMatch(
      /rows\s*\.filter\(\(row\) => !row\.collected\)\s*\.reduce/,
    );
  });

  it('the count beside each filter bar is readable, not a hairline', () => {
    const markup = page();
    for (const hook of ['data-driver-count-badge', 'data-company-count']) {
      const at = markup.indexOf(hook);
      expect(at, `${hook} is rendered`).toBeGreaterThan(-1);
      const attrs = markup.slice(at, markup.indexOf('>', at));
      expect(attrs, `${hook} is 14px`).toContain('text-sm');
      expect(attrs, `${hook} is no longer 11px`).not.toContain('text-[11px]');
    }
  });

  it('the edit dialog offers the car and the year, rather than printing them', () => {
    // The commonest correction on this screen is exactly those two, and the only way back used
    // to be delete-and-re-file — which throws away the row's history to fix a typo.
    const dialogs = readFileSync(join(HERE, 'components/ViolationDialogs.tsx'), 'utf8');
    const vehicleDialog = dialogs.slice(
      dialogs.indexOf('export const VehicleViolationDialog'),
      dialogs.indexOf('export const DriverViolationDialog'),
    );
    expect(vehicleDialog, 'the car is a picker on an existing row too').not.toContain(
      'violation === null && (',
    );
    expect(vehicleDialog, 'and the year is no longer frozen once filed').not.toContain(
      'disabled={violation !== null}',
    );
    expect(vehicleDialog, 'both travel on the update').toContain('{ vehicleId }');
    expect(vehicleDialog, 'and only when they changed').toContain(
      'Number(year) !== violation.year',
    );
  });

  it('the driver on a filed fine is picked from the REGISTRY, listed before typing', () => {
    // It was `OptionalEmployeeField`: the whole payroll, and nothing shown at all until a letter
    // was typed — so clearing a driver left an empty box with no way to discover who could go in
    // it. `RegistryDriverPicker` runs its query with an empty search, by design.
    // Comments stripped: the note beside the control NAMES the thing it replaced, and a rule
    // about the code must not be satisfiable — or broken — by prose.
    const dialogs = readFileSync(join(HERE, 'components/ViolationDialogs.tsx'), 'utf8');
    const code = dialogs.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    expect(code, 'the registry picker').toContain('<RegistryDriverPicker');
    expect(code, 'not the payroll search box').not.toContain('OptionalEmployeeField');
    const picker = readFileSync(join(HERE, 'components/DriverPickerFilter.tsx'), 'utf8');
    // It lists with an empty search by construction now: the roster is in hand, and an empty term
    // filters nothing out — so there is no request to enable and none to wait for.
    expect(picker, 'the whole roster when nothing is typed').toContain("term === ''");
    expect(picker, 'and no HR search behind it').not.toContain('listEmployees(');
  });
});

describe('the company board groups by (vehicle, year)', () => {
  const MIXED = [
    rollupRow({ code: '168', year: 2026 }),
    rollupRow({
      vehicleId: V2,
      code: '170',
      year: 2025,
      vehicleAmount: 1304.98,
      driverAmount: 1400,
      totalAmount: 2704.98,
      totalCount: 5,
      driverCount: 2,
      vehicleCount: 3,
    }),
  ];

  it('draws one group per pair, not one per vehicle', () => {
    const markup = page({ rollup: MIXED });
    expect(markup).toContain('data-rollup-group="168:2026"');
    expect(markup).toContain('data-rollup-group="170:2025"');
  });

  it('shows the four totals the business reads a year by', () => {
    const markup = page({ rollup: [rollupRow()] });
    for (const key of ['company', 'drivers', 'beforeGrievance', 'total']) {
      expect(markup, `the ${key} line`).toContain(`data-line-amount="${key}"`);
    }
  });

  it('counts nothing on the pre-appeal line — it is a figure, not a tally', () => {
    const markup = page({ rollup: [rollupRow()] });
    const cell = markup.slice(markup.indexOf('data-line-count="beforeGrievance"'));
    expect(cell.slice(0, 120), 'a dash, never a zero').toContain('—');
  });

  it('counts the groups it is showing', () => {
    const markup = page({ rollup: MIXED });
    expect(markup).toContain('data-company-count');
    // The badge's own TEXT, not a fixed-width window into the markup after the attribute: the
    // count is what this asserts, and a window is hostage to how many attributes the element
    // happens to carry — adding a `title` to the badge broke this while the count it checks was
    // still exactly where it belongs.
    expect(countBadgeText(markup, 'data-company-count')).toBe('2');
  });

  it('adds up the visible groups into the panel’s own footer', () => {
    const markup = page({ rollup: MIXED });
    for (const key of ['company', 'drivers', 'all']) {
      expect(markup).toContain(`data-company-total="${key}"`);
    }
  });

  it('offers a way into one pair’s own violations', () => {
    const markup = page({ rollup: MIXED });
    expect(markup).toContain('data-inspect="168:2026"');
    expect(markup).toContain('data-inspect="170:2025"');
  });
});

// ── 5 · the states a board can be in ────────────────────────────────────────

describe('loading, empty and error are each said differently', () => {
  it('says nothing is recorded rather than drawing an empty table', () => {
    const markup = page({ rollup: [] });
    expect(markup).toContain(t('fleet.violations.empty'));
    expect(markup, 'and no table at all').not.toContain('data-company-table');
  });

  it('shows a skeleton while the board has not answered', () => {
    const markup = page({ rollup: null });
    expect(markup, 'no table, no empty state — a placeholder').not.toContain('data-company-table');
    expect(markup).not.toContain(t('fleet.violations.empty'));
  });

  it('still renders the drivers half when the company half is empty', () => {
    const markup = page({ rollup: [] });
    expect(markup).toContain('data-violations-panel="driver"');
  });
});

// ── 6 · what the two document buttons produce ───────────────────────────────
//
// «مكان الاكسيل والالpdf اعمل نفس دول بالظبط», against the four documents the owner sent back as
// the spec. What leaves this screen is not a screenshot of a table: it is a company document that
// goes up for signature and into a binder, and a workbook somebody adds a column up in.

const SIGN: ReportSignatories = {
  preparedByTitle: 'القائم بالأعمال',
  preparedByName: 'م / كريم سعد خليل',
  approvedByTitle: 'مدير إدارة الحركة',
  approvedByName: 'عميد / أيمن عبد الباسط الشرقاوي',
  endorsementNote: 'يُرجى المراجعة والتصديق على إجمالي المصروفات',
  endorsedByName: 'لواء أ ح / سمير فؤاد أبوالنصر',
};

const report = (over: Partial<Parameters<typeof buildFleetReportHtml>[0]> = {}) =>
  buildFleetReportHtml({
    title: 'مخالفات تتحملهـا الشركــــة',
    department: 'إدارة الـحــركـــة',
    subtitle: '',
    header: ['السنة', 'كود السيارة'],
    rows: [
      ['2026', '150'],
      ['2026', '152'],
    ],
    totals: [{ label: 'إجمالي الشركة', value: '7344.40' }],
    signatories: SIGN,
    serialHeader: 'م',
    emptyLabel: 'لا توجد بيانات',
    ...over,
  });

describe('the printed report is a company document, not a screenshot', () => {
  it('offers both actions on both halves', () => {
    const markup = page();
    for (const half of ['company', 'driver']) {
      expect(markup).toContain(`data-print="${half}"`);
      expect(markup).toContain(`data-export="${half}"`);
    }
  });

  it('opens with the letterhead — the logo, the company, the department', () => {
    const html = report();
    expect(html, 'the EGYCASH mark').toContain('data:image/png;base64');
    expect(html).toContain('ايجى كاش للحلول النقدية');
    expect(html).toContain('إدارة الـحــركـــة');
    expect(html, 'and it reads right to left').toContain('dir="rtl"');
  });

  it('numbers the rows down the page, generated rather than carried', () => {
    // «م» exists so a reader signing the sheet can point at a line. It is not a row id: it counts
    // the printed page, 1, 2, 3, and the same fine gets a different one after a re-sort.
    const html = report();
    expect(html).toContain('<th>م</th>');
    expect(html).toContain('<td class="ser">1</td>');
    expect(html).toContain('<td class="ser">2</td>');
  });

  it('carries the signature block it goes up for, in the order the form has it', () => {
    const html = report();
    for (const line of Object.values(SIGN)) expect(html, line).toContain(line);
    // Three signature lines: prepared, approved, and the executive who endorses the totals.
    expect((html.match(/التوقيع \//g) ?? []).length).toBe(3);
    // «القائم بالأعمال» comes FIRST in the markup, which on an RTL page puts it on the right —
    // where the sent form has it. Printed the other way round the two offices swap sides, and a
    // document people sign by position is a document signed in the wrong box.
    expect(html.indexOf(SIGN.preparedByTitle)).toBeLessThan(html.indexOf(SIGN.approvedByTitle));
  });

  it('carries the columns the FORM has, and no working ones the board keeps', () => {
    // «انا ببعتلك الشكل عشان تعمل زى ما انا عاوز». «المحصل» on the drivers' board and «إجمالى
    // السيارة قبل التظلم» on the company's are both working state — a reader watching a grievance
    // being argued, or money coming in. Neither is on the sheet that goes up for signature.
    const company = readFileSync(join(HERE, 'components/CompanyViolationsPanel.tsx'), 'utf8');
    // The drivers' two documents are composed in their own file since rev 1.35, so a test can read
    // what a press hands over.
    const drivers = readFileSync(join(HERE, 'lib/driver-violations-sheet.ts'), 'utf8');
    const headerOf = (source: string): string =>
      source.slice(
        source.indexOf('const exportHeader = ['),
        source.indexOf('];', source.indexOf('const exportHeader = [')),
      );
    expect(headerOf(company), 'eight columns, as sent').not.toContain('totalBeforeGrievance');
    expect(headerOf(drivers), 'five columns, as sent').not.toContain('violations.collected');
  });

  it('puts the drivers’ total INSIDE the table, where the signed copy has it', () => {
    const html = report({
      totals: [],
      totalRow: { label: 'إجمالي السائقين', value: '2900.00' },
    });
    // Spanning every column but the last, so the figure lands in the money column it sums.
    expect(html).toContain('<tr class="trow"><th colspan="2">إجمالي السائقين</th><td>2900.00</td>');
  });

  it('speaks the FORM\u2019s vocabulary, not the board\u2019s', () => {
    // The screen names a column for somebody reading it live — «المبلغ», «السائق». The sheet that
    // goes up for signature names it the way the company's form names it — «القيمة», «اسم السائـق».
    // Two audiences, two vocabularies, and borrowing one for the other is how a document stops
    // looking like itself.
    const drivers = readFileSync(join(HERE, 'lib/driver-violations-sheet.ts'), 'utf8');
    const company = readFileSync(join(HERE, 'components/CompanyViolationsPanel.tsx'), 'utf8');
    const headerOf = (source: string): string =>
      source.slice(
        source.indexOf('const exportHeader = ['),
        source.indexOf('];', source.indexOf('const exportHeader = [')),
      );
    for (const header of [headerOf(drivers), headerOf(company)]) {
      // Every heading comes from the report's own namespace, and none from the board's.
      expect(header, 'the report names its own columns').toContain("t('fleet.violations.report.");
      expect(header, 'and borrows none from the table').not.toContain('fleet.violations.fields.');
      expect(header, 'nor from the odometer').not.toContain('fleet.odometer.columns');
      expect(header, 'nor from the rollup').not.toContain('fleet.violations.rollup');
    }
    // …and the titles are the form's, not the panel headings above the boards.
    expect(drivers).toContain("t('fleet.violations.report.driverTitle')");
    expect(company).toContain("t('fleet.violations.report.companyTitle')");
  });

  it('prints money the way a form prints it — two decimals, and nothing else', () => {
    // Not `formatMoney`: «7,344.40 ج.م.» is the screen telling a reader what the number is. A form
    // does not need telling — the column is headed «القيمة» and every figure on it is money.
    expect(reportMoney(507.5)).toBe('507.50');
    expect(reportMoney(7344.4)).toBe('7344.40');
    expect(reportMoney(2900), 'no thousands separator').toBe('2900.00');
    expect(reportMoney(0)).toBe('0.00');
    // Where each half composes its printed form: the company's in its `onPrint`, the drivers' in
    // `driverReportPages` (its own file since rev 1.35), which the drivers' `onPrint` prints.
    for (const [file, composer] of [
      ['components/CompanyViolationsPanel.tsx', 'const onPrint = '],
      ['lib/driver-violations-sheet.ts', 'export const driverReportPages = '],
    ] as const) {
      const source = readFileSync(join(HERE, file), 'utf8');
      // The whole composer — the drivers' half builds its two pages from one shared `page`, so the
      // subtitle sits above the pages rather than inside them.
      const at = source.indexOf(composer);
      expect(at, `${file} composes the form`).toBeGreaterThan(-1);
      // To the composer's closing brace: a component's handler is indented, a module's is not.
      const end = source.indexOf(file.startsWith('lib/') ? '\n};' : '\n  };', at);
      const body = source.slice(at, end);
      expect(body, `${file} spends no currency on the form`).not.toContain('formatMoney');
      // NO SUBTITLE either: a line reading «كل السنوات» under the title is the screen explaining
      // itself, and the sent forms carry none.
      expect(body).toContain("subtitle: ''");
    }
    const drivers = readFileSync(join(HERE, 'components/DriverViolationsPanel.tsx'), 'utf8');
    const onPrint = drivers.slice(drivers.indexOf('const onPrint = '));
    expect(onPrint, 'the drivers’ half prints that form').toMatch(/printFleetReport\(/u);
    expect(onPrint).toContain('driverReportPages(every, context)');
    const company = readFileSync(join(HERE, 'components/CompanyViolationsPanel.tsx'), 'utf8');
    expect(company.slice(company.indexOf('const onPrint = '))).toMatch(/printFleetReport\(/u);
  });

  it('opens the print dialog by ITSELF — from the app, because the page cannot', () => {
    // «مش بعرف اطبع الpdf بيفتح شاشه وخلاص». The document is written into a tab the app opens, and
    // that tab inherits the app's Content-Security-Policy, which never runs an inline script: the
    // one this document used to carry — waiting on the logo, a timer behind it — never ran, so the
    // reader got a page and no dialog. The page now carries no script at all, and the dialog is
    // opened from the app's own script on the same terms (`shared/lib/print-window.ts`, proved in
    // its own spec).
    const html = report();
    expect(html, 'no script the policy would refuse').not.toMatch(/<script/iu);
    expect(html, 'nothing hangs off the load event').not.toContain('window.onload');
    const source = readFileSync(join(HERE, 'lib/fleet-report-print.ts'), 'utf8');
    expect(source).toContain('openPrintDocument(');
    expect(source).toContain("from '../../../shared/lib/print-window'");
  });

  it('escapes the document rather than letting a name close a tag', () => {
    const html = report({
      header: ['<b>h</b>'],
      rows: [['a & b']],
      totals: [{ label: '"q"', value: '1' }],
    });
    expect(html).toContain('&lt;b&gt;h&lt;/b&gt;');
    expect(html).toContain('a &amp; b');
    expect(html).toContain('&quot;q&quot;');
  });

  it('prints an empty board as a result rather than a blank sheet', () => {
    const html = report({ rows: [] });
    expect(html).toContain('class="empty"');
    expect(html, 'no table headers over nothing').not.toContain('<tbody></tbody>');
    expect(html, 'and it still goes up for signature').toContain(SIGN.approvedByName);
  });

  it('never names a signatory itself — they come from Fleet settings', () => {
    // «في إعدادات الحركة». A name frozen in the template means a release every time somebody is
    // promoted, and this is the test that notices one creeping back in.
    const source = readFileSync(join(HERE, 'lib/fleet-report-print.ts'), 'utf8');
    for (const line of Object.values(SIGN)) {
      expect(source, `${line} is not in the template`).not.toContain(line);
    }
  });
});

describe('the «Excel» button produces a real workbook', () => {
  const book = (over: Partial<Parameters<typeof buildXlsx>[0]> = {}) =>
    buildXlsx({
      name: 'ملخص المخالفات',
      serialHeader: 'م',
      header: ['السنة', 'المبلغ'],
      rows: [
        [2026, 507.5],
        [2026, 400],
      ],
      ...over,
    });

  it('is a ZIP holding the parts a workbook is made of', async () => {
    // It was a CSV named «Excel» for a long time, which opens but carries no sheet name, no
    // formatting and no second row of meaning. This is the real thing.
    const bytes = new Uint8Array(await book().arrayBuffer());
    expect([bytes[0], bytes[1]], 'PK — the ZIP signature').toEqual([0x50, 0x4b]);
    const text = new TextDecoder().decode(bytes);
    for (const part of [
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/workbook.xml',
      'xl/_rels/workbook.xml.rels',
      'xl/styles.xml',
      'xl/worksheets/sheet1.xml',
    ]) {
      expect(text, part).toContain(part);
    }
  });

  it('names the sheet in Arabic and reads it right to left', async () => {
    const text = new TextDecoder().decode(new Uint8Array(await book().arrayBuffer()));
    expect(text).toContain('name="ملخص المخالفات"');
    expect(text, 'column A on the right, as the screen has it').toContain('rightToLeft="1"');
  });

  it('keeps a number a NUMBER, so the column adds up', async () => {
    // The whole point of opening it in Excel. A money column exported as text is a column the
    // spreadsheet will not sum, and a reader has to retype it.
    const text = new TextDecoder().decode(new Uint8Array(await book().arrayBuffer()));
    expect(text, 'the amount is a value').toContain('<v>507.5</v>');
    expect(text, 'not text that looks like one').not.toContain('<t xml:space="preserve">507.5</t>');
  });

  it('numbers the rows and carries the total on the bottom line', async () => {
    const text = new TextDecoder().decode(
      new Uint8Array(await book({ totals: ['الإجمالي', 907.5] }).arrayBuffer()),
    );
    expect(text).toContain('<t xml:space="preserve">م</t>');
    expect(text, 'the total is the last row').toContain('<v>907.5</v>');
  });

  it('shows money to two decimals WITHOUT turning it into text', async () => {
    // The two things a money column has to be at once: it reads «507.50» the way the sent
    // workbooks do, and it is still a number Excel will sum. Only a number FORMAT gives both —
    // rounding it to a string would take the second away to buy the first.
    const text = new TextDecoder().decode(
      new Uint8Array(await book({ moneyColumns: [1] }).arrayBuffer()),
    );
    expect(text, 'the format is declared').toContain('numFmtId="2"');
    expect(text, 'and the cell is still a value').toContain('<v>507.5</v>');
  });

  it('carries the SIGNATURE BLOCK inside the sheet, under the table', async () => {
    // This is what the sent workbooks have and what was missing: the file is a document somebody
    // prints and signs, not a dump of the table. A blank line under the totals, then the three
    // offices across the columns, each over its name and its «التوقيع /».
    const text = new TextDecoder().decode(
      new Uint8Array(
        await book({
          totals: ['الإجمالي', 900],
          trailer: signatureRows(SIGN, signatureColumns(3), 'التوقيع / '),
        }).arrayBuffer(),
      ),
    );
    for (const line of Object.values(SIGN)) expect(text, line).toContain(line);
    // Three signature lines, exactly as on the printed page.
    expect((text.match(/التوقيع \//g) ?? []).length).toBe(3);
    // A BLANK LINE between the total and the block: rows are 1 header + 2 data + 1 total = 4, so
    // the block starts at 6 and never at 5. Otherwise a name sits on the table's bottom border.
    expect(text, 'the block starts after a gap').toContain('<row r="6">');
    expect(text, 'and not straight under the total').not.toContain('<row r="5"><c r="A5"');
  });

  it('spreads the three signatures across the sheet rather than stacking them in column A', () => {
    // Thirds — A, D and G on the nine-column company sheet, which is where the sent file has them.
    expect(signatureColumns(9)).toEqual([0, 3, 6]);
    const rows = signatureRows(SIGN, signatureColumns(9), 'التوقيع / ');
    expect(rows[0]?.[0]).toBe(SIGN.preparedByTitle);
    expect(rows[0]?.[3]).toBe(SIGN.approvedByTitle);
    expect(rows[0]?.[6]).toBe(SIGN.endorsementNote);
    // The gaps are real empty cells, not holes an XML writer would skip past.
    expect(rows[0]?.[1]).toBe('');
    expect(rows[1]?.[0]).toBe(SIGN.preparedByName);
    expect(rows[2]?.[0]).toBe('التوقيع / ');
  });

  it('cleans a sheet name Excel would refuse rather than handing over a broken file', () => {
    // Excel rejects the WHOLE workbook over a sheet name — with a repair prompt that does not say
    // which sheet — so the caller must not have to know the rule.
    expect(sheetName('a/b:c*d?e[f]g')).toBe('a b c d e f g');
    expect(sheetName('  ')).toBe('Sheet1');
    expect(sheetName('x'.repeat(40))).toHaveLength(31);
  });

  it('names the file by what it is and the day it was taken', () => {
    expect(xlsxFilename('مخالفات السائقين', '2026-09-22')).toBe('مخالفات السائقين-2026-09-22.xlsx');
  });
});

// ── the car's own ledger ────────────────────────────────────────────────────
//
// The layer portals through `SideLayer` into `document.body`, and this suite runs with
// `environment: 'node'` and no jsdom — so it cannot be RENDERED here at all, let alone opened by a
// click. What is asserted below is therefore the structure of the source, and the rendering half
// is proved in Chromium against a real (vehicle, year) that has fines of both kinds.
//
// Weak on its own, so the assertions are chosen to be the ones a regression would actually break:
// that a SECOND server query exists and narrows by the same car and year, that the drivers' table
// sits AFTER the grievance line rather than anywhere in the file, and that the three row actions
// are defined exactly ONCE for both tables.

describe('the counters are one row, and they wrap as one', () => {
  // «ال4 بتوع الادخال يكونوا فى صف واحد جمب بعض». Each counter used to be a direct child of the
  // wrapping bar, so a narrow enough bar broke the four across two lines — «عكس» and «سرعة» on
  // one, «تليفون» and «حزام» under them. They are four readings of the same stack.
  const SOURCE = readFileSync(join(HERE, 'components/DriverViolationsPanel.tsx'), 'utf8');
  const CODE = SOURCE.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

  it('wraps the counters in a group of their own', () => {
    // Anchored on the counter input itself — `types.map` appears earlier for the options list, and
    // a guard that matched the wrong one would pass while the counters stayed split.
    const at = CODE.indexOf('data-driver-count=');
    expect(at, 'the counters are still rendered from the catalogue').toBeGreaterThan(-1);
    const openedBefore = CODE.slice(0, at);
    const group = openedBefore.lastIndexOf('flex-nowrap');
    const mapAt = openedBefore.lastIndexOf('types.map');
    expect(group, 'a non-wrapping group holds them').toBeGreaterThan(-1);
    expect(group, 'and it opens BEFORE the map, so it holds all four').toBeLessThan(mapAt);
  });

  it('the bar itself still wraps, so the group can drop below the car box', () => {
    // `flex-nowrap` on the GROUP, never on the bar: an unwrappable bar would push the row off the
    // page instead of folding it, which is the scroll the owner asked to be rid of.
    const bar = CODE.slice(CODE.indexOf('data-driver-bar'), CODE.indexOf('data-driver-bar') + 600);
    expect(bar).toContain('flex-wrap');
  });

  /**
   * AND THE FIVE OF THEM FIT ON ONE ROW — «مدخلات السواقيين كلها على صف واحد».
   *
   * They did not, and the measurement said why. `w-20` was handed to `Input` as a `className`,
   * and `cn` is a plain joiner: it landed beside the control's own `w-full` and lost on emission
   * order, so every counter rendered 200px wide. Four of them wanted 800px inside a 716px panel,
   * «حزام» measured at `left: -18` — outside its own panel — and the bar folded the group onto a
   * second line. The same trap the tone hit one block above, on the same control.
   */
  it('puts the counter WIDTH on the field, never on the control', () => {
    const at = CODE.indexOf('data-driver-count=');
    const field = CODE.slice(0, at).lastIndexOf('<Field');
    const counter = CODE.slice(field, CODE.indexOf('</Field>', at));
    expect(counter, 'the field carries the share').toMatch(/<Field[^>]*className=\{ENTRY_CELL\}/);
    // `Field`'s wrapper has no width of its own, so a class passed there stands. `Input`'s does.
    const control = counter.slice(counter.indexOf('<Input'));
    expect(control, 'and the control is not asked to carry it').not.toMatch(/className="w-\d/);
  });

  /**
   * ALL FIVE THE SAME WIDTH, FILLING THE BAR — «انا عاوزهم يكونوا كلهم ب كود السياره ماليين
   * المكان اللى هما فيه».
   *
   * They were a 112px car box beside four 80px counters with the far end of the panel empty.
   * Every field now takes `flex-1 basis-0` over one floor, so the five divide the bar equally —
   * measured at 1920: 97px each, and the bar's scrollWidth equal to its clientWidth.
   */
  it('gives all five fields the SAME share of the bar', () => {
    expect(CODE, 'one share, declared once').toContain("const ENTRY_CELL = 'flex-1 basis-0");
    const bar = CODE.slice(
      CODE.indexOf('data-driver-bar'),
      CODE.indexOf('</Field>', CODE.indexOf('data-driver-count=')),
    );
    // The car box's own field takes it too — that is what makes it one of the five rather than
    // a fixed box the other four line up beside.
    expect(
      bar.match(/className=\{ENTRY_CELL\}/g)?.length ?? 0,
      'the code box and a counter',
    ).toBeGreaterThanOrEqual(2);
    expect(bar, 'and no fixed width is left on the car box').not.toMatch(
      /<div className="w-\d+">\s*<VehicleCodeCombobox/,
    );
  });

  it('pays the counters group for its own gaps, so a counter equals the car box exactly', () => {
    // At a plain `flex-[4]` the group's three 8px gaps came out of the four counters and each
    // was 6px narrower than the car box — measured, 102 against 96. A 1.5rem basis covers them.
    // Anchored BACKWARDS from the counter itself: `types.map` appears earlier for the options
    // list, and a guard that matched the wrong one would read an empty slice and pass on nothing.
    const at = CODE.indexOf('data-driver-count=');
    const mapAt = CODE.lastIndexOf('types.map', at);
    const group = CODE.slice(CODE.lastIndexOf('<div', mapAt), mapAt);
    expect(group.length, 'the group was found').toBeGreaterThan(0);
    expect(group, 'four shares plus its own 24px of gaps').toContain('flex-[4_1_1.5rem]');
    expect(group, 'and the four still never split across lines').toContain('flex-nowrap');
  });

  it('lets the «pick a car first» notice wrap its TEXT rather than wrap the row', () => {
    // Unbounded it demanded the width of its own sentence — 283px, measured — and that, not a
    // panel out of room, is what pushed the counters onto a second line.
    const at = CODE.indexOf('data-driver-needs-vehicle');
    const notice = CODE.slice(CODE.lastIndexOf('<p', at), CODE.indexOf('>', at + 200));
    expect(notice, 'bounded').toMatch(/max-w-\[/);
    expect(notice, 'and allowed to give width back').toContain('shrink');
  });
});

describe('opening a car’s year shows BOTH halves of what its totals are made of', () => {
  const SOURCE = readFileSync(join(HERE, 'components/CompanyViolationsDetailLayer.tsx'), 'utf8');
  const CODE = SOURCE.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

  it('is a component that actually loads — the source below is read, not imported', () => {
    // The assertions in this block read the file as TEXT, which proves nothing about whether the
    // module still resolves. Importing it does: a broken import inside the layer, or an export
    // renamed out from under the screen, fails here rather than in the browser.
    expect(typeof CompanyViolationsDetailLayer).toBe('function');
  });

  it('asks the server for the DRIVERS’ fines of the same car and the same year', () => {
    // «إجمالى السيارة» on the board is the company rows PLUS these, so a layer that showed only
    // the first was a ledger you could not reconcile: the number on the board did not match the
    // rows behind it, and the only way to the missing half was to leave and filter the drivers'
    // board by hand to the same car and the same year.
    //
    // A driver fine stores a DATE, not a year — `yearClause` turns the year into a UTC range on
    // the server — so this is one more query, not a filter over a car's whole history.
    expect(CODE, 'a second list query').toContain('const driverList = useViolations(');
    const q = CODE.slice(CODE.indexOf('const driverList'), CODE.indexOf('const catalog'));
    expect(q, 'for the driver shape').toContain("kind: 'driver'");
    expect(q, 'the same car').toContain('vehicleId: row.vehicleId');
    expect(q, 'the same year').toContain('year: String(row.year)');
    expect(CODE, 'named by the drivers’ own catalogue').toContain(
      "useFleetCatalog('violationType', 'driver')",
    );
  });

  it('puts that table UNDER the «قبل التظلم» line, not somewhere else in the layer', () => {
    // The owner asked for it there specifically: it is the figure that reports both halves.
    const grievance = SOURCE.indexOf('data-detail-grievance');
    const heading = SOURCE.indexOf("t('fleet.violations.driverTitle')");
    const table = SOURCE.indexOf('columns={driverColumns}');
    expect(grievance, 'the grievance line is still there').toBeGreaterThan(-1);
    expect(heading, 'the drivers’ heading comes after it').toBeGreaterThan(grievance);
    expect(table, 'and its table after that').toBeGreaterThan(heading);
  });

  it('gives the driver rows the SAME three actions, from one definition', () => {
    // «اقدر برضو اعمل علامه صح او امسح او اعدل». Defined once and used by both tables: two copies
    // drift, and the one that drifts is always the permission check.
    expect(CODE, 'one definition').toContain('const rowActions =');
    for (const hook of ['data-detail-collect=', 'data-detail-delete=', 'data-detail-edit=']) {
      expect((CODE.match(new RegExp(hook, 'g')) ?? []).length, `${hook} is not copied`).toBe(1);
    }
    expect((CODE.match(/render: rowActions,/g) ?? []).length, 'and both tables use it').toBe(2);
    // Each still behind its own grant — the thing a second copy would have lost — and held
    // organization-wide, as its route asks (R4).
    for (const grant of [
      'fleetViolation.collect',
      'fleetViolation.delete',
      'fleetViolation.edit',
    ]) {
      expect(CODE, `${grant} still gates its action`).toContain(`orgWide('${grant}')`);
    }
  });

  it('numbers no rows either — «شيل التسلسل» reached the side layer as well', () => {
    // The layer is where a car's year opens into the fines behind it, and it draws TWO tables:
    // the company rows and the drivers' rows of the same car and year. Both opened on a serial,
    // the same «م» the two boards behind them have just lost.
    expect(CODE, 'no serial header in either table').not.toContain('fleet.violations.columns.seq');
    expect(CODE, 'and no serial cell').not.toContain('formatNumber(index + 1, locale)');
    expect(CODE, 'nor a Latin one').not.toContain('latinNumber(index + 1)');
    // Which column each table opens on now — read from the source in order, so a serial put back
    // under a different name still moves these and still fails.
    const firstKeyAfter = (decl: string): string => {
      const at = CODE.indexOf(decl);
      expect(at, `${decl} is declared`).toBeGreaterThan(-1);
      return /key: '([^']+)'/.exec(CODE.slice(at))?.[1] ?? '';
    };
    expect(firstKeyAfter('const columns:'), 'the company table opens on the type').toBe('type');
    expect(firstKeyAfter('const driverColumns:'), 'the drivers’ table on the date').toBe('date');
  });

  it('routes edit and delete by the row’s KIND, so a driver fine opens the driver dialog', () => {
    // The layer hands the row straight up; the page already dispatches on `violation.kind`, which
    // is why this needed no new dialog and no new prop.
    const pageSource = readFileSync(join(HERE, 'pages/ViolationsPage.tsx'), 'utf8');
    expect(pageSource, 'the page decides by kind').toMatch(/kind === 'driver'|kind !== 'driver'/);
    expect(CODE, 'the layer just reports the row').toContain('onEdit(v)');
    expect(CODE, 'and the row it reports is whichever table it came from').toContain('onDelete(v)');
  });
});

/**
 * THE COMPANY ENTRY ROW'S PROPORTIONS — «قلل السنه شويه وكود العربيه شويه وكبر قيمة الوحدة والعدد».
 *
 * Every field on this row is `flex-<weight> basis-0` over a `min-w-[…]` floor, so what changes is
 * the SHARE each one takes, not a fixed size. The two picked fields hold short, fixed-length
 * values — a four-digit year, a three-character code — and the two typed ones hold figures a
 * person reads back before saving, so the share moves from the first pair to the second.
 *
 * The floors move with them, and they are the part that can break the row: a flex child refuses
 * to shrink below its floor, so raising two of them without lowering another pushes the row past
 * its panel. Measured at 1536 — the width where the screen splits into two ledgers and this bar
 * is narrowest — the row went 7px over until the type's floor came down 8px.
 */
describe('the company entry row gives its width to the figures that are typed', () => {
  const SOURCE = readFileSync(join(HERE, 'components/CompanyViolationsPanel.tsx'), 'utf8');
  const CODE = SOURCE.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

  /** One field's `flex-[…]` weight and `min-w-[…]` floor, found by the hook inside it. */
  const field = (hook: string): { weight: number; floor: number } => {
    const at = CODE.indexOf(hook);
    expect(at, `${hook} is on the row`).toBeGreaterThan(-1);
    const open = CODE.slice(0, at).lastIndexOf('<Field');
    const head = CODE.slice(open, at);
    const weight = Number(head.match(/flex-\[([\d.]+)\]/)?.[1] ?? NaN);
    const floor = Number(head.match(/min-w-\[([\d.]+)rem\]/)?.[1] ?? NaN);
    expect(weight, `${hook} has a weight`).not.toBeNaN();
    expect(floor, `${hook} has a floor`).not.toBeNaN();
    return { weight, floor };
  };

  const YEAR = 'data-company-form="year"';
  const VALUE = 'data-company-form="value"';
  const COUNT = 'data-company-form="count"';

  it('the typed figures still outweigh the year, which only had to FIT', () => {
    // The year's growth is a floor, not a share: it is the smallest box that holds four digits,
    // and above that width the two typed figures are still the ones given room to breathe.
    expect(field(VALUE).weight, 'unit value over year').toBeGreaterThan(field(YEAR).weight);
    expect(field(COUNT).weight, 'count over year').toBeGreaterThan(field(YEAR).weight);
  });

  it('and the unit value still outweighs the vehicle code', () => {
    expect(field(VALUE).weight, 'unit value over the code').toBeGreaterThan(
      field('testId="company-entry"').weight,
    );
  });

  it('their floors stay clear of the widths that made them unreadable', () => {
    // They were 3.125rem (50px) and 2.625rem (42px) — a money figure and a three-digit count with
    // nowhere to sit. A little came back off them for the year, but not back to there.
    expect(field(VALUE).floor, 'unit value').toBeGreaterThanOrEqual(3.5);
    expect(field(COUNT).floor, 'count').toBeGreaterThanOrEqual(3);
  });

  /**
   * THE YEAR FITS ITS FOUR DIGITS — «كبر السنه حاجه بسيطه بحيث تكون ءد الاربع ارقام».
   *
   * MEASURED in Chromium, not chosen: «2026» is 35.6px of text in this face, the tight select's
   * own padding takes 32px and its borders 2px, so the box needs 69.6px before the digits start
   * fighting the chevron. At the old 3.5rem floor it had 56px and 24px of room for 35.6px of
   * digits. 4.5rem (72px) is the smallest round floor above what the measurement asks for, and it
   * leaves 40px of room — verified at 1536 and 1920 alike.
   */
  it('gives the year a floor above what four digits and a chevron actually need', () => {
    expect(field(YEAR).floor, 'year, in rem').toBeGreaterThanOrEqual(4.5);
  });

  it('the year and the code both grew, and the two figures gave it back', () => {
    // «كبر كود العربيه شويه وهتقلل شويه صغيره من قيمة الوحدة و العدد».
    expect(field(YEAR).weight, 'year').toBeGreaterThanOrEqual(1);
    expect(field('testId="company-entry"').weight, 'vehicle code').toBeGreaterThanOrEqual(1.3);
    expect(field(VALUE).weight, 'unit value gave a little back').toBeLessThan(1.5);
    expect(field(COUNT).weight, 'count gave a little back').toBeLessThan(1.2);
  });

  it('the row’s total floor did not grow — that is what keeps it inside the panel at 1536', () => {
    // Every floor on the row, summed. It was 25rem before this change and must not exceed it:
    // the bar has ~510px of content at the split, and the floors plus gaps are what fill it.
    const floors = [
      YEAR,
      'testId="company-entry"',
      'allLabel',
      VALUE,
      COUNT,
      'data-company-form-total',
    ];
    const total = floors.reduce((sum, hook) => sum + field(hook).floor, 0);
    expect(total, `floors sum to ${total}rem`).toBeLessThanOrEqual(25);
  });

  it('the row is still one line from `md` up, and still never scrolls sideways', () => {
    const row = CODE.slice(
      CODE.indexOf('<div className="flex min-w-0 flex-1 flex-wrap items-end gap-1.5'),
    );
    const open = row.slice(0, row.indexOf('>'));
    expect(open, 'one line on a desktop').toContain('md:flex-nowrap');
    expect(open, 'wrapping is the phone fallback').toContain('flex-wrap');
    expect(open, 'never a sideways scroll in a form').not.toContain('overflow-x');
  });
});

/**
 * SAVE PRESSES, AND A MISSING VALUE IS NAMED — «يجيلوا مسدج انه فى كذا وكذا وكذا المفروض يدخلهم
 * والخانات نفسها تتقلب باللون الاحمر».
 *
 * Every Save on this screen used to be `disabled` until the form was complete, which swallowed the
 * click and said nothing. Now the press is guarded (`useRequiredFields`): with something missing
 * nothing is sent, a banner names each value and each box turns red. The dialogs and the entry
 * layer portal out of a static render, so — as above — what is pinned is the source: the guard,
 * the rule list a missing value is named from, and the boxes that are marked with it.
 */
describe('Save presses, and a missing value is named rather than swallowed', () => {
  const source = (file: string): string =>
    readFileSync(join(HERE, file), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/[^\n]*/g, '');
  const DIALOGS = source('components/ViolationDialogs.tsx');
  const COMPANY = source('components/CompanyViolationsPanel.tsx');
  const DRIVER = source('components/DriverViolationsPanel.tsx');
  /** One dialog's own source, from its `export` to the next one's. */
  const dialog = (name: string, next?: string): string =>
    DIALOGS.slice(
      DIALOGS.indexOf(`export const ${name}`),
      next === undefined ? DIALOGS.length : DIALOGS.indexOf(`export const ${next}`),
    );
  const VEHICLE = dialog('VehicleViolationDialog', 'DriverViolationDialog');
  const DRIVER_DIALOG = dialog('DriverViolationDialog', 'GrievanceDialog');
  const GRIEVANCE = dialog('GrievanceDialog');
  /** The rule list handed to `useRequiredFields`. */
  const rules = (code: string): string =>
    code.slice(code.indexOf('useRequiredFields('), code.indexOf('const submit'));
  /** The opening tag of the button a hook names — `data-company-save` and the like. */
  const saveTag = (markup: string, hook: string): string => {
    const at = markup.indexOf(hook);
    expect(at, `${hook} is rendered`).toBeGreaterThan(-1);
    return markup.slice(markup.lastIndexOf('<button', at), markup.indexOf('>', at));
  };

  it('no Save is disabled for being incomplete — each press goes through the guard', () => {
    for (const [name, code, save] of [
      ['the statement dialog', VEHICLE, 'submit'],
      ['the driver dialog', DRIVER_DIALOG, 'submit'],
      ['the grievance dialog', GRIEVANCE, 'submit'],
      ['the company bar', COMPANY, 'save'],
      ['the drivers layer', DRIVER, 'save'],
    ] as const) {
      expect(code, `${name} guards its save`).toContain(`onClick={required.guard(${save})}`);
      expect(code, `${name} names what is missing`).toMatch(
        /<MissingFieldsBanner\s+missing=\{required\.missing\}\s+attempt=\{required\.attempt\}/u,
      );
      expect(code, `${name} no longer shuts on a completeness flag`).not.toMatch(
        /disabled=\{!(complete|canSave|isMoney\(total\))\}/,
      );
    }
  });

  it('the company bar presses with nothing typed in it — only a permission shuts it', () => {
    // The ATTRIBUTE, not the word: the button's classes carry `disabled:` variants either way.
    expect(saveTag(page(), 'data-company-save="true"'), 'a recorder can press it').not.toContain(
      'disabled=""',
    );
    expect(
      saveTag(page({ permissions: ['fleetViolation.view'] }), 'data-company-save="true"'),
      'a reader who may not record cannot',
    ).toContain('disabled=""');
    expect(COMPANY).toContain('disabled={!mayRecord}');
    expect(DRIVER, 'and the drivers layer the same').toContain('disabled={!mayRecord}');
  });

  it('nothing is red before the first press', () => {
    const markup = page();
    expect(markup, 'no banner').not.toContain('data-missing-fields');
    expect(markup, 'no marked box').not.toContain('data-field-missing');
  });

  it('the statement dialog refuses each thing its Save used to refuse', () => {
    const list = rules(VEHICLE);
    for (const key of ['vehicle', 'year', 'type', 'count', 'unitValue']) {
      expect(list, `${key} is a rule`).toContain(`key: '${key}'`);
      expect(VEHICLE, `and ${key}'s box is marked`).toContain(`required.isMissing('${key}')`);
    }
    // The year the server accepts, both ends — a year past 2100 was a 422 behind a live button.
    expect(list).toContain('Number(year) >= 2000');
    expect(list).toContain('Number(year) <= 2100');
    expect(list, 'a count of at least one').toContain('Number(count) >= 1');
    expect(list, 'and a real money figure').toContain('ok: isMoney(unitValue)');
  });

  it('the driver dialog refuses each thing its Save used to refuse — «مجهول» included as an answer', () => {
    const list = rules(DRIVER_DIALOG);
    for (const key of ['vehicle', 'date', 'type', 'driver', 'amount']) {
      expect(list, `${key} is a rule`).toContain(`key: '${key}'`);
      expect(DRIVER_DIALOG, `and ${key}'s box is marked`).toContain(`required.isMissing('${key}')`);
    }
    expect(list, 'the unknown driver is a non-empty pick').toContain("ok: driver !== ''");
    expect(list).toContain('ok: isMoney(amount)');
  });

  it('the grievance figure is required, and its box is marked', () => {
    expect(rules(GRIEVANCE)).toContain('ok: isMoney(total)');
    expect(GRIEVANCE).toContain("required.isMissing('total')");
  });

  it('the company bar names the car, the type, the unit value and the count — each starred', () => {
    const list = COMPANY.slice(
      COMPANY.indexOf('useRequiredFields('),
      COMPANY.indexOf('const save'),
    );
    for (const [key, label] of [
      ['entryVehicle', 'fleet.odometer.columns.vehicle'],
      ['type', 'fleet.violations.fields.type'],
      ['unitValue', 'fleet.violations.fields.unitValue'],
      ['count', 'fleet.violations.fields.count'],
    ] as const) {
      expect(list, `${key} is a rule`).toContain(`key: '${key}'`);
      const at = COMPANY.indexOf(`required.isMissing('${key}')`);
      expect(at, `${key}'s box is marked`).toBeGreaterThan(-1);
      const field = COMPANY.slice(COMPANY.lastIndexOf('<Field', at), at);
      expect(field, `${key} is its own field`).toContain(`label={t('${label}')}`);
      expect(field, `${key} carries the star`).toMatch(/\brequired\s/);
    }
    // A filed statement empties the type, the value and the count; the marks clear with it.
    expect(list).toContain('record.data');
  });

  it('the drivers layer names the car and each card’s day, person and money', () => {
    const list = DRIVER.slice(DRIVER.indexOf('useRequiredFields('), DRIVER.indexOf('const save'));
    expect(list, 'the car').toContain("key: 'entryVehicle'");
    for (const part of ['date', 'driver', 'amount']) {
      expect(list, `each card's ${part}`).toContain(`key: \`\${card.key}:${part}\``);
      expect(DRIVER, `and its box is marked`).toContain(
        `required.isMissing(\`\${card.key}:${part}\`)`,
      );
    }
    // The banner names the card the way its own boxes are labelled — «سرعة - 2 · السائق».
    expect(list).toContain('`${cardLabel(card)} · ${t(');
    const marked = DRIVER.indexOf("required.isMissing('entryVehicle')");
    const field = DRIVER.slice(DRIVER.lastIndexOf('<Field', marked), marked);
    expect(field, 'the car box carries the star').toMatch(/\brequired\s/);
    // The marks reset when the layer closes — a stack counted after a save starts clean.
    expect(list).toContain('cards.length > 0');
  });

  it('a card is complete by the lib’s rule, so the marks and the batch cannot disagree', () => {
    // The per-part rules must refuse exactly what `entryComplete` refuses; the money is asked of
    // the lib itself rather than a second copy of its pattern.
    const [card] = entryCards([{ id: DT_SPEED, name: 'سرعة' }], { [DT_SPEED]: 1 });
    const filled = { ...(card as DriverEntryCard), date: '2026-02-01', driverEmployeeId: E1 };
    for (const amount of ['', 'abc', '1.234', '-5']) {
      expect(entryComplete([{ ...filled, amount }]), `«${amount}» refused`).toBe(false);
      expect(amountComplete(amount), `«${amount}» is marked`).toBe(false);
    }
    expect(entryComplete([{ ...filled, amount: '400.50' }])).toBe(true);
    expect(amountComplete('400.50')).toBe(true);
    // The panel marks a card's money by that same rule, on the card's own amount.
    expect(DRIVER).toContain('ok: amountComplete(card.amount)');
  });
});

// ── every figure in Latin digits ────────────────────────────────────────────

describe('every figure on «المخالفات» is in Latin digits — the owner, 2026-11-23', () => {
  // «اى ارقام خليها بالانجلش حتى لو عربى» / «انا عاوزك تعدل حاجات الحركة فقط». The counts on both
  // halves went through the shared Arabic-Indic `formatNumber`; they go through `lib/fleet-figures`
  // now, whose English is the shared helper's English byte for byte.
  const ARABIC_INDIC = /[٠-٬۰-۹]/u;
  const BIG_YEAR = rollupRow({
    vehicleCount: 1200,
    driverCount: 34,
    totalCount: 1234,
    rowCount: 1234,
    collectedCount: 7,
  });

  it('writes the company lines’ counts and the tick’s tooltip in Latin, grouped with a comma', () => {
    const markup = page({ rollup: [BIG_YEAR] });
    expect(countBadgeText(markup, 'data-line-count="company"')).toBe('1,200');
    expect(countBadgeText(markup, 'data-line-count="drivers"')).toBe('34');
    expect(countBadgeText(markup, 'data-line-count="total"')).toBe('1,234');
    expect(markup, 'the tick says how much of the year is collected').toContain(
      `title="${translate('ar', 'fleet.violations.collectedOf', { collected: '7', total: '1,234' })}"`,
    );
  });

  it('writes the drivers’ badge and the line under their table in Latin', () => {
    const partial = page({ drivers: [driverRow()], driverTotal: 1500 });
    expect(countBadgeText(partial, 'data-driver-count-badge')).toBe('1,500');
    expect(countBadgeText(partial, 'data-driver-loaded')).toBe(
      translate('ar', 'fleet.violations.loadedOf', { shown: '1', total: '1,500' }),
    );
    const complete = page({ drivers: [driverRow()] });
    expect(countBadgeText(complete, 'data-driver-loaded')).toBe(
      translate('ar', 'fleet.violations.allLoaded', { total: '1' }),
    );
  });

  it('leaves no Arabic-Indic digit anywhere on the screen', () => {
    const markup = page({ rollup: [BIG_YEAR], drivers: [driverRow()], driverTotal: 1500 });
    expect(markup).not.toMatch(ARABIC_INDIC);
  });
});

describe('the car record’s «المخالفات» is what its link opens — the two halves, side by side', () => {
  // Owner, 2026-11-22 («أيوه صلحها»). The record counts Σ `totalCount` of the rollup on the car's
  // code (`fleet-vehicle-history-links.spec.tsx`); its link opens this screen on that code for
  // BOTH halves. This is the other side of that equality, on the same data: what the reader adds
  // up here must come to the record's figure — the company half's «إجمالي السيارة» lines, which
  // are its «إجمالي الشركة» lines plus the drivers' own count. It holds only while neither half
  // narrows by default, so the drivers' question is read back and must carry nothing but the code.
  const CODE = '200';
  /** The record test's data: the car's 2026 statement «×3», the old book's 2025 «×1» and a fine. */
  const ROLLUP = [
    rollupRow({ vehicleId: V1, code: CODE, year: 2026, vehicleCount: 3, totalCount: 3 }),
    rollupRow({
      vehicleId: null,
      code: CODE,
      year: 2025,
      vehicleCount: 1,
      driverCount: 1,
      totalCount: 2,
    }),
  ];
  /** The drivers half's rows: the old book's one fine on the code (Σ `driverCount`). */
  const DRIVERS = [driverRow({ vehicleId: null, vehicleCode: CODE, fromOldBook: true })];
  /** What the record shows — its own sum over the same rollup. */
  const RECORD = ROLLUP.reduce((sum, row) => sum + row.totalCount, 0);
  const linesOf = (markup: string, line: string): number[] =>
    [...markup.matchAll(new RegExp(`data-line-count="${line}"[^>]*>([^<]*)<`, 'gu'))].map((m) =>
      Number((m[1] ?? '').replace(/,/gu, '')),
    );
  const sum = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0);

  it('adds up to the record’s figure — «إجمالي السيارة» = «إجمالي الشركة» + the drivers’ count', () => {
    const markup = page({ rollup: ROLLUP, drivers: DRIVERS, codes: CODE });
    expect(RECORD).toBe(5);
    // Both of the car's (car, year) lines are drawn, the old book's among them.
    expect(markup).toContain(`data-rollup-group="${CODE}:2026"`);
    expect(markup).toContain(`data-rollup-group="${CODE}:2025"`);
    expect(linesOf(markup, 'total'), '«إجمالي السيارة», line by line').toEqual([3, 2]);
    expect(sum(linesOf(markup, 'total')), 'the record’s figure').toBe(RECORD);
    const drivers = Number(countBadgeText(markup, 'data-driver-count-badge'));
    expect(drivers, 'the drivers’ count is the rollup’s drivers').toBe(
      sum(ROLLUP.map((row) => row.driverCount)),
    );
    expect(sum(linesOf(markup, 'company')) + drivers, '«إجمالي الشركة» + the drivers').toBe(RECORD);
    // …and the drivers’ fines are not counted twice: they are inside «إجمالي السيارة» already.
    expect(sum(linesOf(markup, 'total')) + drivers).not.toBe(RECORD);
  });

  it('asks both halves for the code and nothing else — no year, period or state by default', () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    page({ rollup: ROLLUP, drivers: DRIVERS, codes: CODE, client });
    const keys = client
      .getQueryCache()
      .getAll()
      .map((query) => query.queryKey);
    // The company half: the one rollup the record asked for, by the code alone.
    const rollups = keys.filter((key) => key[2] === 'rollup');
    expect(rollups).toEqual([['fleet', 'violations', 'rollup', { year: '', vehicleCodes: CODE }]]);
    // The drivers half: one list, on the code, in its default order — no `dyear` (year), `dfrom`
    // / `dto` (from / to), `dset` (collected), driver, amount, type or vehicle set.
    const lists = keys
      .filter((key) => key[2] === 'list')
      .map((key) => key[3] as Record<string, unknown>)
      .filter((params) => params.kind === 'driver');
    expect(lists).toHaveLength(1);
    expect(Object.keys(lists[0] ?? {}).sort()).toEqual([
      'kind',
      'pageSize',
      'paged',
      'sort',
      'sortBy',
      'sortDir',
      'vehicleCodes',
    ]);
    expect(lists[0]?.vehicleCodes).toBe(CODE);
    // It is the list seeded above, holding its rows — not a second question the board went off to.
    const asked = client
      .getQueryCache()
      .getAll()
      .find((query) => query.queryKey[3] === lists[0]);
    expect(asked?.state.data).toBeDefined();
  });
});

// ── 5 · two modes: the narrow screen of a branch reader (R2, R3, B5) ───────

describe('a branch reader gets the drivers’ half alone, read-only (R2, R3, B5)', () => {
  const BRANCH: Record<string, DataScope> = {
    'fleetViolation.view': 'branch',
    'fleetViolation.nameDriver': 'branch',
  };
  // The server marks the «مجهول» fines this reader may name (`canNameDriver`); a fine on no car
  // is never marked.
  const UNKNOWN = driverRow({
    id: 'vio-unknown',
    driverEmployeeId: null,
    driverName: null,
    canNameDriver: true,
  });
  const NO_CAR = driverRow({
    id: 'vio-no-car',
    vehicleId: null,
    driverEmployeeId: null,
    driverName: 'مجهول',
  });
  const MINE = driverRow({
    id: 'vio-mine',
    driverEmployeeId: '650000000000000000000012',
    driverNamedBy: 'u1',
    driverNamedAt: '2026-02-03T00:00:00.000Z',
    namedByMe: true,
    namedDriver: { fullNameAr: 'سائق مختلق للاختبار', code: '7001' },
  });
  const KNOWN = driverRow({ id: 'vio-known', collected: true });
  const ROWS = [UNKNOWN, NO_CAR, MINE, KNOWN];
  const narrowPage = (permissions = ['fleetViolation.view', 'fleetViolation.nameDriver']) =>
    page({ drivers: ROWS, permissions, scopes: BRANCH });

  it('renders no company half, and the drivers’ half takes the whole width', () => {
    const markup = narrowPage();
    expect(markup).toContain('data-violations-mode="narrow"');
    expect(markup, 'no company ledger at all').not.toContain('data-violations-panel="company"');
    expect(markup).toContain('data-violations-panel="driver"');
    const split = markup.slice(markup.indexOf('data-violations-split'));
    expect(split.slice(0, split.indexOf('>')), 'one column, never two').not.toContain(
      '2xl:grid-cols-2',
    );
  });

  it('asks nothing of the company ledger: no rollup is built', () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    page({
      rollup: null,
      drivers: ROWS,
      permissions: ['fleetViolation.view'],
      scopes: BRANCH,
      client,
    });
    const rollups = client
      .getQueryCache()
      .getAll()
      .filter((query) => query.queryKey[2] === 'rollup');
    expect(rollups).toEqual([]);
  });

  it('has no entry bar, totals footer, print, Excel, edit, delete, collect, tick or move', () => {
    const markup = narrowPage();
    for (const hook of [
      'data-driver-bar',
      'data-driver-count=',
      'data-driver-save',
      'data-driver-total',
      'data-print',
      'data-export',
      'data-edit=',
      'data-collect=',
      'data-delete=',
      'data-row-actions',
      'data-violation-drag',
      'data-use-company-cars',
    ]) {
      expect(markup, hook).not.toContain(hook);
    }
    const driver = markup.slice(markup.indexOf('data-violations-panel="driver"'));
    expect(driver, 'no tick boxes on the rows').not.toContain('type="checkbox"');
    // A carried fine still says where it is, but cannot be sent back from here.
    const carried = page({
      drivers: [driverRow({ id: 'vio-carried', filedYear: 2025, vehicleCode: '168' })],
      permissions: ['fleetViolation.view'],
      scopes: BRANCH,
    });
    expect(carried).toMatch(/data-filed-year="vio-carried"[^>]*disabled=""/);
  });

  it('keeps its filters, the same as the full screen’s', () => {
    const markup = narrowPage();
    expect(markup).toContain('data-driver-years');
    expect(markup).toContain('data-driver-settled');
    expect(markup, 'the amount box').toContain(`title="${t('fleet.violations.fields.amount')}"`);
    expect(markup, 'the rows are there').toContain(`data-driver-unknown="${UNKNOWN.id}"`);
  });

  it('shows each row’s status in words, read-only', () => {
    const markup = narrowPage();
    expect(markup).toContain('data-settled-state="true"');
    expect(markup).toContain('data-settled-state="false"');
    expect(markup).toContain(t('fleet.violations.settled'));
    expect(markup).toContain(t('fleet.violations.outstanding'));
  });

  it('offers «حدد السائق» on a «مجهول» fine with a car, and on nothing else', () => {
    const markup = narrowPage();
    const offered = [...markup.matchAll(/data-name-driver="([^"]+)"/g)].map((m) => m[1]);
    expect(offered, 'only the unknown fine that has a car').toEqual([UNKNOWN.id]);
    expect(markup).toContain(t('fleet.violations.nameDriver.action'));
    expect(t('fleet.violations.nameDriver.action')).toBe('حدد السائق');
  });

  it('never offers it to a reader without `nameDriver`', () => {
    const markup = narrowPage(['fleetViolation.view']);
    expect(markup).not.toContain('data-name-driver=');
    expect(markup).toContain('data-violations-mode="narrow"');
  });

  it('tags a fine the reader named «حددته أنت», with the name the server sent', () => {
    const markup = narrowPage();
    expect(markup).toContain(`data-named-by-me="${MINE.id}"`);
    expect(markup).toContain(`data-named-driver="${MINE.id}"`);
    expect(markup).toContain('سائق مختلق للاختبار');
    expect(markup).toContain('7001');
    expect(t('fleet.violations.namedByYou')).toBe('حددته أنت');
    const tags = [...markup.matchAll(/data-named-by-me="([^"]+)"/g)].map((m) => m[1]);
    expect(tags, 'on that fine alone').toEqual([MINE.id]);
  });

  it('is the screen of a reader who holds `nameDriver` alone, and asks no vehicle registry', () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const markup = page({
      drivers: ROWS,
      permissions: ['fleetViolation.nameDriver'],
      scopes: BRANCH,
      client,
    });
    expect(markup).toContain('data-violations-mode="narrow"');
    expect(markup).not.toContain('data-violations-panel="company"');
    expect(markup).toContain(`data-name-driver="${UNKNOWN.id}"`);
    // GET /fleet/vehicles is `fleetVehicle.view`'s: a 403 the reader could do nothing about (R5).
    const registry = client
      .getQueryCache()
      .find({ queryKey: listKey('fleet', 'vehicles', { whole: true, anyStatus: true }) });
    // `enabled` is an observer option, which `QueryOptions` does not type.
    expect((registry?.options as { enabled?: unknown } | undefined)?.enabled).toBe(false);
  });

  it('is narrow for an organization-wide `nameDriver` with a branch `view` too', () => {
    const markup = page({
      drivers: ROWS,
      permissions: ['fleetViolation.view', 'fleetViolation.nameDriver', 'fleetViolation.record'],
      scopes: { 'fleetViolation.view': 'branch' },
    });
    expect(markup).toContain('data-violations-mode="narrow"');
    expect(markup, 'a record grant does not bring the bar back').not.toContain('data-driver-bar');
  });
});

describe('an organization-wide reader keeps the full screen', () => {
  const UNKNOWN = driverRow({
    id: 'vio-unknown',
    driverEmployeeId: null,
    driverName: null,
    canNameDriver: true,
  });

  it('is unchanged without `nameDriver`: both halves, the bar, print, Excel and the totals', () => {
    const markup = page({ drivers: [UNKNOWN, driverRow()] });
    expect(markup).toContain('data-violations-mode="full"');
    expect(markup).toContain('data-violations-panel="company"');
    for (const hook of [
      'data-driver-bar',
      'data-driver-total',
      'data-print',
      'data-export',
      'data-edit=',
      'data-collect=',
      'data-delete=',
    ]) {
      expect(markup, hook).toContain(hook);
    }
    expect(markup, 'no status column: the tick says it').not.toContain('data-settled-state');
    expect(markup, 'no shortcut without the grant').not.toContain('data-name-driver=');
  });

  it('gets «حدد السائق» on «مجهول» fines when it also holds `nameDriver`', () => {
    const markup = page({
      drivers: [UNKNOWN, driverRow()],
      permissions: ['fleetViolation.view', 'fleetViolation.edit', 'fleetViolation.nameDriver'],
    });
    expect(markup).toContain('data-violations-mode="full"');
    const offered = [...markup.matchAll(/data-name-driver="([^"]+)"/g)].map((m) => m[1]);
    expect(offered).toEqual([UNKNOWN.id]);
  });

  it('offers it only on the rows the server marks: never a «مجهول» fine outside his naming reach', () => {
    // A full reader whose `nameDriver` reaches one branch: another branch's «مجهول» fine is on
    // his list, unmarked, and the naming route would answer 404 for it.
    const ELSEWHERE = driverRow({
      id: 'vio-unknown-elsewhere',
      driverEmployeeId: null,
      driverName: null,
    });
    const markup = page({
      drivers: [UNKNOWN, ELSEWHERE],
      permissions: ['fleetViolation.view', 'fleetViolation.nameDriver'],
      scopes: { 'fleetViolation.nameDriver': 'branch' },
    });
    expect(markup).toContain('data-violations-mode="full"');
    expect(markup, 'still «مجهول» on the row').toContain(`data-driver-unknown="${ELSEWHERE.id}"`);
    const offered = [...markup.matchAll(/data-name-driver="([^"]+)"/g)].map((m) => m[1]);
    expect(offered).toEqual([UNKNOWN.id]);
  });

  it('asks every write organization-wide: a branch grant of a write offers nothing', () => {
    const markup = page({
      drivers: [driverRow()],
      permissions: [
        'fleetViolation.view',
        'fleetViolation.record',
        'fleetViolation.edit',
        'fleetViolation.delete',
        'fleetViolation.collect',
      ],
      scopes: {
        'fleetViolation.record': 'branch',
        'fleetViolation.edit': 'branch',
        'fleetViolation.delete': 'branch',
        'fleetViolation.collect': 'branch',
      },
    });
    expect(markup).toContain('data-violations-mode="full"');
    for (const hook of ['data-edit=', 'data-collect=', 'data-delete=']) {
      expect(markup, hook).not.toContain(hook);
    }
    // The bar stays, as it always has for a reader who cannot file; its «حفظ» (in the side layer,
    // not drawn here) is shut by `may.record`, which asks the key organization-wide.
    const source = readFileSync(join(HERE, 'pages/ViolationsPage.tsx'), 'utf8');
    for (const grant of ['record', 'collect', 'edit', 'delete']) {
      expect(source).toContain(`${grant}: !narrow && orgWide('fleetViolation.${grant}'),`);
    }
    const panel = readFileSync(join(HERE, 'components/DriverViolationsPanel.tsx'), 'utf8');
    expect(panel).toContain('const mayRecord = may.record;');
    expect(panel).toMatch(/data-driver-save="true"\s+disabled=\{!mayRecord\}/);
  });
});

describe('the drivers’ filter bar keeps its look (owner, 2026-12-21)', () => {
  const source = readFileSync(join(HERE, 'components/DriverViolationsPanel.tsx'), 'utf8');

  it('keeps the same floors and the same wrapping bar', () => {
    expect(source).toContain("const CELL = 'flex-1 basis-0 min-w-[6rem]';");
    expect(source).toContain("const YEAR_CELL = 'flex-1 basis-0 min-w-[10rem]';");
    const bar = source.slice(source.indexOf('<FilterBar'), source.indexOf('</FilterBar>'));
    expect(bar, 'still the wrapping bar').not.toContain('singleRow');
  });

  it('is the same bar in both modes: narrow never changes a field', () => {
    const bar = source.slice(source.indexOf('<FilterBar'), source.indexOf('</FilterBar>'));
    expect(bar).not.toMatch(/\bnarrow\b/);
  });

  it('keeps the type pills as they were', () => {
    expect(source).toContain(
      'className={`inline-block rounded-full border px-2 py-0.5 text-xs font-medium ${violationTypeColour(row.violationTypeId, { index: typeIndex.get(row.violationTypeId) })}`}',
    );
  });
});
