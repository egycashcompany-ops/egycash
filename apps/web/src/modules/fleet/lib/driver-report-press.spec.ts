// The drivers' Excel and print hold EVERY fine the filter finds — not the pages the board happened
// to load — and their totals are the fines they list (rev 1.35).
//
// The owner, 2026-12-20: the board counted more fines than the file had rows, and the file's
// «الإجمالي» was far less than its rows added up to. Two causes, and one stays by his word — the
// «مجهول» fines are off the file «في الإكسيل والطباعة بس» — while the rest follows «ما انا عاوز كل
// حاجه تظهر على حسب الفلاتر اللى انا عاملها»: every page of the filter, not only the loaded ones,
// and a total that is the sum of what is listed, under «الحالة» = الكل, غير محصّل or محصّل alike.
//
// Everything here is synthetic: invented names, codes in the reserved `99000xx` range.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type FleetViolationDto, type Paginated } from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { pressDriverReport, type DriverReportPress } from './driver-report-press';
import {
  driverReportBook,
  driverReportPages,
  listedTotal,
  reportableFines,
  type DriverReportContext,
} from './driver-violations-sheet';
import { openFleetReport, reportMoney, type PendingFleetReport } from './fleet-report-print';
import { everyFilteredRow } from './violations-paging';

const HERE = dirname(fileURLToPath(import.meta.url));
const t = (key: string): string => translate('ar', key);

/** Two invented drivers, by employee id. */
const PEOPLE: Record<string, { name: string; code: string }> = {
  e1: { name: 'سائق تجريبي أول', code: '9900011' },
  e2: { name: 'سائق تجريبي ثان', code: '9900012' },
};

let seq = 0;
const fine = (
  employee: string | null,
  amount: number,
  o: { collected?: boolean; bookName?: string | null } = {},
): FleetViolationDto => {
  seq += 1;
  return {
    id: `vio-${String(seq)}`,
    kind: 'driver',
    vehicleId: null,
    vehicleCode: '901',
    violationTypeId: 't1',
    amount,
    year: null,
    count: null,
    unitValue: null,
    date: `2026-03-${String(10 + (seq % 18)).padStart(2, '0')}T00:00:00.000Z`,
    filedYear: null,
    homeVehicleId: null,
    driverEmployeeId: employee,
    driverName: o.bookName ?? null,
    collected: o.collected ?? false,
    fromOldBook: false,
    driverNamedBy: null,
    driverNamedAt: null,
    namedByMe: false,
    namedDriver: null,
    canNameDriver: false,
    version: 0,
    createdAt: '2026-03-01T00:00:00.000Z',
    updatedAt: '2026-03-01T00:00:00.000Z',
  };
};

/**
 * The drivers' half of one 2026 filter, as the server lists it: named drivers, a book-kept name,
 * and «مجهول» written two ways — collected and owed mixed through all of it. The «مجهول» amounts
 * are odd on purpose (`777.77`, `333.33`) so a document that carried one would show it.
 */
const EVERY = [
  fine('e1', 700),
  fine('e2', 400, { collected: true }),
  fine(null, 777.77, { bookName: 'مجهول' }),
  fine('e1', 250.5, { collected: true }),
  fine(null, 300, { bookName: 'سائق من الدفتر' }),
  fine('e2', 125.25),
  fine(null, 333.33, { collected: true }),
  fine('e1', 0.1),
  fine('e2', 0.2, { collected: true }),
];

/** The same rows as the server pages them: `size` to a page, every page carrying the same meta. */
const paged = (rows: readonly FleetViolationDto[], size = 3): Paginated<FleetViolationDto>[] => {
  const totalPages = Math.max(1, Math.ceil(rows.length / size));
  return Array.from({ length: totalPages }, (_unused, at) => ({
    items: rows.slice(at * size, at * size + size),
    meta: { page: at + 1, pageSize: size, totalItems: rows.length, totalPages },
  }));
};

const context: DriverReportContext = {
  t,
  signatories: {
    preparedByTitle: 'القائم بالأعمال',
    preparedByName: 'اسم تجريبي للإعداد',
    approvedByTitle: 'مدير الإدارة',
    approvedByName: 'اسم تجريبي للاعتماد',
    endorsementNote: 'يعتمد',
    endorsedByName: 'اسم تجريبي للاعتماد النهائي',
  },
  driverOf: (row) =>
    (row.driverEmployeeId === null ? undefined : PEOPLE[row.driverEmployeeId]?.name) ??
    row.driverName ??
    '',
  employeeCodeOf: (row) =>
    row.driverEmployeeId === null ? '' : (PEOPLE[row.driverEmployeeId]?.code ?? ''),
  vehicleCodeOf: (row) => row.vehicleCode ?? '',
  typeOf: () => 'حزام',
};

/**
 * A press as the panel makes one, with every outcome recorded: `rows` is the whole filter as the
 * server pages it, `loaded` how many of its pages the board holds.
 */
const press = <Into>(
  rows: readonly FleetViolationDto[],
  loaded: number,
  over: Partial<DriverReportPress<Into>> = {},
) => {
  const served = paged(rows);
  const pages = served.slice(0, loaded);
  const seen: string[] = [];
  const fetchPage = vi.fn((page: number) => {
    seen.push(`fetch ${String(page)}`);
    return Promise.resolve(served[page - 1] as Paginated<FleetViolationDto>);
  });
  const delivered: FleetViolationDto[][] = [];
  const busyStates: boolean[] = [];
  const failed: unknown[] = [];
  const filterChanged = vi.fn();
  const blocked = vi.fn();
  const run: DriverReportPress<Into> = {
    pages,
    fetchPage,
    filterKey: () => 'dyear=2026',
    deliver: (rows) => {
      seen.push('deliver');
      delivered.push(rows);
    },
    busy: { current: false },
    onBusy: (busy) => busyStates.push(busy),
    onFailed: (error) => failed.push(error),
    onFilterChanged: filterChanged,
    onBlocked: blocked,
    ...over,
  };
  return { run, fetchPage, seen, delivered, busyStates, failed, filterChanged, blocked };
};

const sumOf = (rows: readonly FleetViolationDto[]): number =>
  rows.reduce((sum, row) => sum + Math.round(row.amount * 100), 0) / 100;

describe('the drivers’ Excel holds every fine of the filter — every page, not the loaded one', () => {
  it('three pages, one loaded: the press fetches pages 2 and 3, and the workbook lists every named fine', async () => {
    let book: ReturnType<typeof driverReportBook> = [];
    const p = press(EVERY, 1, { deliver: (rows) => (book = driverReportBook(rows, context)) });
    expect(p.run.pages).toHaveLength(1);
    expect(p.run.pages[0]?.meta.totalPages).toBe(3);
    await pressDriverReport(p.run);

    // Only the pages NOT in hand were asked for — the first is the board's own.
    expect(p.fetchPage.mock.calls.map(([page]) => page)).toEqual([2, 3]);
    const named = reportableFines(EVERY);
    expect(named).toHaveLength(7);
    const [detail, summary] = book;
    expect(detail?.rows, 'every named fine, from all three pages').toHaveLength(7);
    expect(detail?.rows.map((row) => row[4])).toEqual(named.map((row) => row.amount));
    // «مجهول» is on neither sheet — «في الإكسيل والطباعة بس» — and nothing says it was left out.
    for (const sheet of book) {
      const cells = [...sheet.rows, ...(sheet.trailer ?? []), sheet.totals ?? []].flat();
      expect(cells).not.toContain(777.77);
      expect(cells).not.toContain(333.33);
      expect(cells).not.toContain('مجهول');
    }
    // Page 2: one line per driver, the book-kept name apart.
    expect(summary?.rows.map((row) => row[0])).toEqual([
      'سائق تجريبي أول',
      'سائق تجريبي ثان',
      'سائق من الدفتر',
    ]);
  });

  it('a board already whole sends NO request and builds inside the click, as it always did', () => {
    const p = press(EVERY, 3);
    expect(p.run.pages).toHaveLength(3);
    // Not awaited: the document is handed over before the press returns.
    void pressDriverReport(p.run);
    expect(p.delivered).toHaveLength(1);
    expect(p.delivered[0]).toEqual(EVERY);
    expect(p.fetchPage).not.toHaveBeenCalled();
    expect(p.busyStates, 'nothing to wait for, so nothing is busy').toEqual([]);
  });

  it('a filter of ONE page in hand and no more is whole too — no request', () => {
    const p = press(EVERY.slice(0, 3), 1);
    void pressDriverReport(p.run);
    expect(p.fetchPage).not.toHaveBeenCalled();
    expect(p.delivered[0]).toHaveLength(3);
  });

  it('a press before the board’s first page arrived — or after it failed — fetches the WHOLE filter, never an empty file', async () => {
    // The reader changed «السنة» and pressed at once: the board holds no page of the new filter
    // yet. That is not «everything»: the filter is asked for from page 1.
    const p = press(EVERY, 0);
    expect(p.run.pages).toEqual([]);
    await pressDriverReport(p.run);
    expect(p.fetchPage.mock.calls.map(([page]) => page)).toEqual([1, 2, 3]);
    expect(p.delivered).toHaveLength(1);
    expect(p.delivered[0]).toEqual(EVERY);
    expect(p.busyStates).toEqual([true, false]);
    let book: ReturnType<typeof driverReportBook> = [];
    const q = press(EVERY, 0, {
      deliver: (every) => {
        book = driverReportBook(every, context);
      },
    });
    await pressDriverReport(q.run);
    expect(book[0]?.rows).toHaveLength(reportableFines(EVERY).length);
    expect(book[0]?.totals?.[4], 'never a «الإجمالي» of 0.00').toBe(sumOf(reportableFines(EVERY)));
  });

  it('a filter that truly finds nothing is whole — its first page says so, and nothing is asked', () => {
    const p = press<never>([], 0, {
      pages: [{ items: [], meta: { page: 1, pageSize: 100, totalItems: 0, totalPages: 0 } }],
    });
    void pressDriverReport(p.run);
    expect(p.fetchPage).not.toHaveBeenCalled();
    expect(p.delivered).toEqual([[]]);
  });
});

describe('the totals are the fines the document lists — «الحالة» = الكل, غير محصّل, محصّل', () => {
  // The server narrows by «الحالة» (`collected`); the document lists what came back, minus «مجهول».
  const cases = [
    { dset: '', rows: EVERY },
    { dset: 'false', rows: EVERY.filter((row) => !row.collected) },
    { dset: 'true', rows: EVERY.filter((row) => row.collected) },
  ] as const;

  for (const { dset, rows } of cases) {
    it(`dset='${dset}': «الإجمالي», the summary’s total and the printed line are the listed fines’ sum, and page 2 adds up to it`, async () => {
      let book: ReturnType<typeof driverReportBook> = [];
      let printed: ReturnType<typeof driverReportPages> = [];
      const p = press(rows, 1, {
        deliver: (every) => {
          book = driverReportBook(every, context);
          printed = driverReportPages(every, context);
        },
      });
      await pressDriverReport(p.run);
      const listed = reportableFines(rows);
      const total = sumOf(listed);
      expect(listedTotal(listed)).toBe(total);

      const [detail, summary] = book;
      expect(
        detail?.rows.map((row) => row[4]),
        'the listed amounts',
      ).toEqual(listed.map((row) => row.amount));
      expect(detail?.totals?.[4], 'the detail sheet’s «الإجمالي»').toBe(total);
      expect(summary?.totals?.[2], 'the summary sheet’s total').toBe(total);
      const lines = (summary?.rows ?? []).reduce(
        (sum, row) => sum + Math.round(Number(row[2]) * 100),
        0,
      );
      expect(lines / 100, 'the summary lines add up to it').toBe(total);

      expect(printed.map((page) => page.totalRow?.value)).toEqual([
        reportMoney(total),
        reportMoney(total),
      ]);
      expect(printed[0]?.rows).toHaveLength(listed.length);
    });
  }

  it('«الكل» is collected + owed — never the owed part alone', () => {
    const collected = sumOf(reportableFines(EVERY).filter((row) => row.collected));
    const owed = sumOf(reportableFines(EVERY).filter((row) => !row.collected));
    expect(collected).toBeGreaterThan(0);
    const [detail] = driverReportBook(EVERY, context);
    expect(detail?.totals?.[4]).toBe((Math.round(collected * 100) + Math.round(owed * 100)) / 100);
    expect(detail?.totals?.[4]).not.toBe(owed);
  });
});

/** A print tab as small as the door needs — `openPrintWindow` writes a placeholder, `fill` the page. */
const fakeTab = () => {
  const written: string[] = [];
  const tab = {
    closed: false,
    focus: vi.fn(),
    print: vi.fn(),
    close: vi.fn(() => {
      tab.closed = true;
    }),
    addEventListener: vi.fn(),
    setTimeout: vi.fn(),
    document: {
      readyState: 'complete',
      body: { offsetHeight: 1 },
      images: [],
      open: vi.fn(),
      write: (html: string) => written.push(html),
      close: vi.fn(),
      querySelectorAll: () => [],
    },
  };
  return { tab, written };
};

/** The drivers' `onPrint`, as the panel wires it. */
const printPress = (loaded: number) => {
  const p = press<PendingFleetReport>(EVERY, loaded, {
    open: () => {
      p.seen.push('open');
      return openFleetReport(t('fleet.violations.report.preparing'));
    },
    deliver: (every, tab) => {
      p.seen.push('deliver');
      tab?.fill(driverReportPages(every, context));
    },
    discard: (tab) => tab.close(),
  });
  return p;
};

describe('the print: the tab opens inside the click, then the rows, then the page', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('opens the tab SYNCHRONOUSLY with «جارٍ تجهيز التقرير…», fetches, then writes every named fine into it', async () => {
    const { tab, written } = fakeTab();
    const open = vi.fn(() => tab);
    vi.stubGlobal('window', { open });
    const p = printPress(1);

    const done = pressDriverReport(p.run);
    // Before anything has come back: the tab is open, saying what is happening, and the fetch is
    // under way — a tab opened after the await would be a popup the browser no longer believes.
    expect(open).toHaveBeenCalledTimes(1);
    expect(written).toHaveLength(1);
    expect(written[0]).toContain('جارٍ تجهيز التقرير…');
    expect(p.seen).toEqual(['open', 'fetch 2', 'fetch 3']);
    expect(p.run.busy.current).toBe(true);

    await done;
    expect(p.seen.at(-1)).toBe('deliver');
    const html = written.at(-1) ?? '';
    for (const row of reportableFines(EVERY)) expect(html).toContain(reportMoney(row.amount));
    expect(html, '«مجهول» stays off the print').not.toContain(reportMoney(777.77));
    expect(html).not.toContain(reportMoney(333.33));
    expect(html).toContain(reportMoney(listedTotal(reportableFines(EVERY))));
    expect(tab.close).not.toHaveBeenCalled();
    expect(p.run.busy.current).toBe(false);
  });

  it('a failed fetch CLOSES the tab and is told — no tab left waiting for ever', async () => {
    const { tab } = fakeTab();
    vi.stubGlobal('window', { open: vi.fn(() => tab) });
    const p = printPress(1);
    const offline = new Error('offline');
    p.run.fetchPage = vi.fn(() => Promise.reject(offline));
    await pressDriverReport(p.run);
    expect(tab.close).toHaveBeenCalledTimes(1);
    expect(p.failed).toEqual([offline]);
    expect(p.seen).not.toContain('deliver');
    expect(p.busyStates).toEqual([true, false]);
  });

  it('a blocked tab is said, and nothing is fetched', async () => {
    vi.stubGlobal('window', { open: vi.fn(() => null) });
    const p = printPress(1);
    await pressDriverReport(p.run);
    expect(p.blocked).toHaveBeenCalledTimes(1);
    expect(p.fetchPage).not.toHaveBeenCalled();
    expect(p.busyStates).toEqual([]);
  });

  it('with no page in hand yet, the tab still opens first, then the whole filter fills it', async () => {
    const { tab, written } = fakeTab();
    const open = vi.fn(() => tab);
    vi.stubGlobal('window', { open });
    const p = printPress(0);
    const done = pressDriverReport(p.run);
    expect(p.seen).toEqual(['open', 'fetch 1']);
    expect(written[0]).toContain('جارٍ تجهيز التقرير…');
    await done;
    expect(p.seen).toEqual(['open', 'fetch 1', 'fetch 2', 'fetch 3', 'deliver']);
    expect(written.at(-1)).toContain(reportMoney(listedTotal(reportableFines(EVERY))));
    expect(tab.close).not.toHaveBeenCalled();
  });

  it('a whole board prints in ONE step — no waiting tab, no request', () => {
    const { tab } = fakeTab();
    const open = vi.fn(() => tab);
    vi.stubGlobal('window', { open });
    const p = printPress(3);
    void pressDriverReport(p.run);
    expect(p.seen, 'the two-step tab is never opened').toEqual(['deliver']);
    expect(p.fetchPage).not.toHaveBeenCalled();
  });
});

describe('one press at a time, of one filter', () => {
  it('both buttons are busy while it prepares, and a second press does nothing', async () => {
    const busy = { current: false };
    const first = press(EVERY, 1, { busy });
    const second = press(EVERY, 1, { busy });
    const running = pressDriverReport(first.run);
    expect(first.busyStates).toEqual([true]);
    await pressDriverReport(second.run);
    expect(second.fetchPage, 'the second press asked nothing').not.toHaveBeenCalled();
    expect(second.delivered).toEqual([]);
    await running;
    expect(first.delivered).toHaveLength(1);
    expect(first.busyStates).toEqual([true, false]);
    expect(busy.current).toBe(false);
  });

  it('a filter changed while the pages were on their way builds NOTHING — no mix of two filters', async () => {
    const { tab } = fakeTab();
    vi.stubGlobal('window', { open: vi.fn(() => tab) });
    const p = printPress(1);
    let filter = 'dyear=2026';
    p.run.filterKey = () => filter;
    const done = pressDriverReport(p.run);
    filter = 'dyear=2025';
    await done;
    expect(p.seen).not.toContain('deliver');
    expect(p.filterChanged).toHaveBeenCalledTimes(1);
    expect(tab.close).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});

describe('the walk itself', () => {
  it('walks the filter afresh when the register moved since the first page — never a stitched mix', async () => {
    // Page 1 was loaded when the filter held 9 fines; one was filed since, so the server's pages
    // now count 10 and every later page has shifted by one.
    const before = paged(EVERY);
    const now = paged([fine('e1', 55), ...EVERY]);
    const fetchPage = vi.fn((page: number) =>
      Promise.resolve(now[page - 1] as Paginated<FleetViolationDto>),
    );
    const rows = await everyFilteredRow(before.slice(0, 1), fetchPage);
    expect(rows).toHaveLength(10);
    expect(new Set(rows.map((row) => row.id)).size, 'no fine twice').toBe(10);
    // The rest first, then — on the mismatch — every page of today's answer.
    expect(fetchPage.mock.calls.map(([page]) => page)).toEqual([2, 3, 1, 2, 3, 4]);
  });
});

describe('the panel is wired to it', () => {
  const panel = readFileSync(join(HERE, '../components/DriverViolationsPanel.tsx'), 'utf8');

  it('both buttons press through `pressDriverReport`, over the board’s own params', () => {
    expect(panel).toContain('fetchPage: (page: number) => listViolations({ ...params, page })');
    const onExport = panel.slice(
      panel.indexOf('const onExport = '),
      panel.indexOf('const onPrint = '),
    );
    expect(onExport).toContain('pressDriverReport(');
    expect(onExport).toContain('driverReportBook(every, context)');
    const onPrint = panel.slice(panel.indexOf('const onPrint = '));
    expect(onPrint).toContain('pressDriverReport<PendingFleetReport>(');
    expect(onPrint).toContain("openFleetReport(t('fleet.violations.report.preparing'))");
    expect(onPrint).toContain('discard: (tab) => tab.close()');
  });

  it('both buttons are disabled and aria-busy while a press prepares', () => {
    for (const half of ['data-print="driver"', 'data-export="driver"']) {
      const at = panel.indexOf(half);
      const button = panel.slice(at, panel.indexOf('>', panel.indexOf('className=', at)));
      expect(button, half).toContain('disabled={preparing}');
      expect(button, half).toContain('aria-busy={preparing}');
    }
  });

  it('tells the reader how a press ended, and drives the buttons’ busy state from it', () => {
    // The press only CALLS these; what the reader sees is the panel's wiring, pinned here.
    const pressOf = panel.slice(
      panel.indexOf('const pressOf = {'),
      panel.indexOf('const onExport = '),
    );
    expect(panel).toContain('const [preparing, setPreparing] = useState(false);');
    expect(panel).toContain('const preparingRef = useRef(false);');
    expect(pressOf, 'every page the board holds, or none yet').toContain(
      'pages: list.data?.pages ?? []',
    );
    expect(pressOf, 'the same ref for both buttons').toContain('busy: preparingRef');
    expect(pressOf, 'what the buttons draw').toContain('onBusy: setPreparing');
    expect(pressOf).toContain('filterKey: () => filterKeyRef.current');
    expect(pressOf, 'a failure is toasted').toContain(
      'onFailed: (error: unknown) => toast.error(errorMessage(error, locale))',
    );
    expect(pressOf, 'a changed filter is toasted').toContain(
      "onFilterChanged: () => toast.error(t('fleet.violations.report.filterChanged'))",
    );
    const onPrint = panel.slice(panel.indexOf('const onPrint = '));
    expect(onPrint, 'a blocked tab is toasted').toContain(
      "onBlocked: () => toast.error(t('fleet.violations.popupBlocked'))",
    );
  });

  it('the key a press compares holds the board’s ORDER too, and the toast names both', () => {
    // The document lists the fines in the board's order, so a re-sort while the pages were on
    // their way stops the press as a changed filter does — and the toast must not say only «الفلاتر».
    expect(panel).toContain('const filterKey = JSON.stringify(params);');
    const params = panel.slice(
      panel.indexOf('const params = useMemo('),
      panel.indexOf('const list = '),
    );
    expect(params).toContain('...sortQuery(sorts)');
    expect(t('fleet.violations.report.filterChanged')).toContain('الفلاتر أو ترتيب الجدول');
    expect(translate('en', 'fleet.violations.report.filterChanged')).toContain(
      'filters or the sort order',
    );
  });

  it('names the drivers from Fleet’s whole roster, so a fetched fine is named too', () => {
    expect(panel).toContain('const people = useFleetPeopleMap();');
    expect(panel, 'not only the ids on screen').not.toContain('useEmployeeRecords(');
  });
});
