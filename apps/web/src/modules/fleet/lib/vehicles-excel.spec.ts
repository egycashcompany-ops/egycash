// The «السيارات» workbook in the look the owner chose, «الشكل 2» — «شاشة السيارات الاول» · «الui يعنى
// مش الداتا» (owner, 2026-12-08) — with its dates «يتكتب زي الشاشة». The columns, their order, the
// rows and every cell's value and type stay what main wrote, except the two dates: they become real
// dates, shown 2027/08/31 as the screen shows them, on the screen's own day. `BEFORE` is the page's
// mapping as it stood on main (09d65ab5, unchanged on b5826c18), copied here word for word.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type FleetVehicleDto, type Locale } from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { DAY_FORMAT, buildXlsx, type XlsxSheet } from '../../../shared/lib/xlsx-writer';
import { ymd } from '../components/FuelCardBoard';
import { IN_WORKSHOP_TONE, VEHICLE_STATUS_TONE } from '../components/VehicleStatusBadge';
import { latinDate } from './fleet-figures';
import { saveSheet } from './fleet-sheet';
import { vehicleSheetOf, vehiclesExcelOf, type VehicleSheetContext } from './vehicles-excel';

const { saveBlob } = vi.hoisted(() => ({ saveBlob: vi.fn() }));
vi.mock('../../../shared/lib/api-client', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  saveBlob,
}));

const HERE = dirname(fileURLToPath(import.meta.url));
const WEB = join(HERE, '../../..');

const NOW = Date.parse('2026-12-08T08:30:00.000Z');
beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterAll(() => {
  vi.useRealTimers();
});

const t = (key: string, params?: Record<string, string | number>): string =>
  translate('ar', key, params);

// ── Synthetic cars: invented codes (99000xx), plates and names ─────────────────────────────────

const car = (code: string, over: Partial<FleetVehicleDto> = {}): FleetVehicleDto =>
  ({
    id: `v${code}`,
    code,
    typeId: 't1',
    plateNumber: `أ ب ج ${code.slice(-4)}`,
    chassisNumber: `TESTCH${code}`,
    motorNumber: `TESTMO-${code}`,
    joinedAt: '2024-01-01T00:00:00.000Z',
    licenseExpiresAt: '2027-06-30T00:00:00.000Z',
    licenseClassId: 'lc1',
    operationId: 'op1',
    insuranceCompanyId: 'in1',
    branchId: 'b1',
    departmentId: null,
    radio: { issi: null, motorolaSn: null },
    status: 'active',
    statusReason: null,
    licenseImage: null,
    inWorkshop: false,
    version: 0,
    createdAt: '2024-01-01T00:00:00.000Z',
    updatedAt: '2024-01-01T00:00:00.000Z',
    ...over,
  }) as FleetVehicleDto;

const CARS: FleetVehicleDto[] = [
  car('9900001'),
  car('9900002', { status: 'outOfService', licenseExpiresAt: '2026-12-20T00:00:00.000Z' }),
  car('9900003', { status: 'disposed', licenseExpiresAt: '2026-11-01T00:00:00.000Z' }),
  car('9900004', { inWorkshop: true, licenseExpiresAt: '2026-12-08T00:00:00.000Z' }),
  car('9900005', {
    typeId: 'unknown',
    licenseClassId: null,
    operationId: null,
    insuranceCompanyId: null,
    branchId: null,
  }),
];

/**
 * Instants near midnight. Cairo is UTC+2 in winter and UTC+3 in summer, so 21:00–24:00 UTC is
 * already the next day there. The screen shows the stored instant's first ten characters (`ymd`).
 */
const EDGES: readonly (readonly [instant: string, screen: string])[] = [
  ['2027-08-31T00:00:00.000Z', '2027/08/31'], // the form's own way: UTC midnight
  ['2027-08-30T21:00:00.000Z', '2027/08/30'], // Cairo's midnight of 08/31 (summer, UTC+3)
  ['2026-12-07T22:00:00.000Z', '2026/12/07'], // Cairo's midnight of 12/08 (winter, UTC+2)
  ['2026-12-07T21:59:59.999Z', '2026/12/07'], // a moment before it
  ['2027-08-31T23:59:59.999Z', '2027/08/31'], // the UTC day's last moment
  ['2026-12-31T23:30:00.000Z', '2026/12/31'], // already 2027 in Cairo
  ['2028-02-29T00:00:00.000Z', '2028/02/29'], // a leap day
];
const EDGE_CARS = EDGES.map(([instant], i) =>
  car(`99001${String(i).padStart(2, '0')}`, { joinedAt: instant, licenseExpiresAt: instant }),
);

const NAMES = {
  type: new Map([['t1', 'نوع تجريبي']]),
  licenseClass: new Map([['lc1', 'فئة تجريبية']]),
  branch: new Map([['b1', 'فرع تجريبي']]),
  operation: new Map([['op1', 'تشغيل تجريبي']]),
  insurer: new Map([['in1', 'شركة تأمين تجريبية']]),
};
const AT: VehicleSheetContext = { t, locale: 'ar', names: NAMES, warnDays: 30, now: NOW };

/** The page's mapping on main, word for word (VehiclesListPage.tsx, `vehicleSheet`). */
const BEFORE = (all: readonly FleetVehicleDto[], locale: Locale) => {
  const { type: typeName, licenseClass: licenseClassName, branch: branchName } = NAMES;
  const { operation: operationName, insurer: insurerName } = NAMES;
  return {
    header: [
      t('fleet.vehicles.columns.type'),
      t('fleet.vehicles.columns.code'),
      t('fleet.vehicles.columns.status'),
      t('fleet.vehicles.inWorkshop'),
      t('fleet.vehicles.columns.plate'),
      t('fleet.vehicles.columns.chassis'),
      t('fleet.vehicles.columns.motor'),
      t('fleet.vehicles.columns.joinedAt'),
      t('fleet.vehicles.columns.license'),
      t('fleet.vehicles.columns.licenseClass'),
      t('fleet.vehicles.columns.branch'),
      t('fleet.vehicles.columns.operation'),
      t('fleet.vehicles.columns.insurance'),
    ],
    rows: all.map((v) => [
      typeName.get(v.typeId) ?? '',
      v.code,
      t(`fleet.vehicles.status.${v.status}`),
      v.inWorkshop ? t('common.yes') : t('common.no'),
      v.plateNumber,
      v.chassisNumber,
      v.motorNumber,
      latinDate(v.joinedAt, locale),
      latinDate(v.licenseExpiresAt, locale),
      (v.licenseClassId === null ? undefined : licenseClassName.get(v.licenseClassId)) ?? '',
      (v.branchId === null ? undefined : branchName.get(v.branchId)) ?? '',
      (v.operationId === null ? undefined : operationName.get(v.operationId)) ?? '',
      (v.insuranceCompanyId === null ? undefined : insurerName.get(v.insuranceCompanyId)) ?? '',
    ]),
  };
};

/** The parts of a STORED zip, by name. */
const parts = async (blob: Blob): Promise<Map<string, string>> => {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const out = new Map<string, string>();
  let at = 0;
  while (view.getUint32(at, true) === 0x04034b50) {
    const size = view.getUint32(at + 18, true);
    const nameLength = view.getUint16(at + 26, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 30, at + 30 + nameLength));
    const start = at + 30 + nameLength;
    out.set(name, new TextDecoder().decode(bytes.subarray(start, start + size)));
    at = start + size;
  }
  return out;
};

interface Cell {
  ref: string;
  col: string;
  style: number;
  type: string;
  body: string;
}
/** Every cell of the sheet: its address, its style, its type and what it holds. */
const cellsOf = (xml: string): Cell[] =>
  [...xml.matchAll(/<c r="(([A-Z]+)\d+)" s="(\d+)"(?: t="(\w+)")?(?:\/>|>(.*?)<\/c>)/gsu)].map(
    (m) => ({
      ref: m[1] ?? '',
      col: m[2] ?? '',
      style: Number(m[3]),
      type: m[4] ?? 'n',
      body: m[5] ?? '',
    }),
  );
/** Every `<xf>` of `cellXfs`, in id order. */
const xfs = (styles: string): string[] =>
  [...(/<cellXfs[^>]*>(.*)<\/cellXfs>/u.exec(styles)?.[1] ?? '').matchAll(/<xf .*?<\/xf>/gu)].map(
    (m) => m[0],
  );

/** An Excel day serial as the day Excel shows: yyyy/mm/dd. */
const shownDay = (serial: number): string =>
  new Date(Date.UTC(1899, 11, 30) + serial * 86_400_000)
    .toISOString()
    .slice(0, 10)
    .replace(/-/gu, '/');

/** The file main wrote: the page's mapping through `saveSheet`, no look. */
const mainBook = (all: readonly FleetVehicleDto[]): Blob => {
  const before = BEFORE(all, 'ar');
  return buildXlsx({
    name: t('fleet.nav.vehicles'),
    serialHeader: t('fleet.violations.report.serial'),
    header: before.header,
    rows: before.rows,
  });
};

/** The file the page writes now: exactly the call in `exportSheet`, through `saveSheet`. */
const pageBook = (all: readonly FleetVehicleDto[], at: VehicleSheetContext = AT): Blob => {
  const excel = vehiclesExcelOf(all, at);
  saveBlob.mockReset();
  saveSheet(
    {
      name: at.t('fleet.nav.vehicles'),
      serialHeader: at.t('fleet.violations.report.serial'),
      header: excel.header,
      rows: excel.cells,
      look: excel.look,
    },
    '2026-12-08',
  );
  const [blob, name] = saveBlob.mock.calls[0] as [Blob, string];
  expect(name).toBe(`${at.t('fleet.nav.vehicles')}-2026-12-08.xlsx`);
  return blob;
};

/** The two date columns' letters: the serial is A, so header index 7 and 8 are I and J. */
const DATE_LETTERS = ['I', 'J'];

describe('the columns and the rows are the ones the file always held', () => {
  it('the same header and the same text rows as the page wrote on main (the PDF prints these)', () => {
    const sheet = vehicleSheetOf(CARS, AT);
    const before = BEFORE(CARS, 'ar');
    expect(sheet.header).toEqual(before.header);
    expect(sheet.rows).toEqual(before.rows);
    // The PDF gets those and nothing of the Excel file's: no date cells, no tints.
    expect(Object.keys(sheet).sort()).toEqual(['header', 'rows']);
    expect(vehiclesExcelOf(CARS, AT).header).toEqual(before.header);
    // …in English too.
    const en = vehicleSheetOf(CARS, { ...AT, t: (k, p) => translate('en', k, p), locale: 'en' });
    expect(en.rows.map((row) => [row[7], row[8]])).toEqual(
      CARS.map((v) => [latinDate(v.joinedAt, 'en'), latinDate(v.licenseExpiresAt, 'en')]),
    );
  });

  it('the Excel cells are those rows, but for the two dates', () => {
    const sheet = vehicleSheetOf([...CARS, ...EDGE_CARS], AT);
    const excel = vehiclesExcelOf([...CARS, ...EDGE_CARS], AT);
    const dates = [7, 8];
    expect(dates.map((c) => sheet.header[c])).toEqual([
      t('fleet.vehicles.columns.joinedAt'),
      t('fleet.vehicles.columns.license'),
    ]);
    expect(excel.cells).toHaveLength(sheet.rows.length);
    excel.cells.forEach((row, r) => {
      row.forEach((cell, c) => {
        if (dates.includes(c)) expect(typeof cell).toBe('number');
        else expect(cell).toBe(sheet.rows[r]?.[c]);
      });
    });
  });
});

describe('the workbook: main’s cells, the dates now real dates on the screen’s day', () => {
  it('every other cell has main’s value and type; each date is a number in the day format', async () => {
    const all = [...CARS, ...EDGE_CARS];
    const before = cellsOf((await parts(mainBook(all))).get('xl/worksheets/sheet1.xml') ?? '');
    const book = await parts(pageBook(all));
    const after = cellsOf(book.get('xl/worksheets/sheet1.xml') ?? '');
    const styles = xfs(book.get('xl/styles.xml') ?? '');
    expect(after.map((cell) => cell.ref)).toEqual(before.map((cell) => cell.ref));
    expect(after).toHaveLength((all.length + 1) * 14);
    after.forEach((cell, i) => {
      const old = before[i];
      const isDate = DATE_LETTERS.includes(cell.col) && cell.ref !== `${cell.col}1`;
      if (!isDate) {
        expect({ type: cell.type, body: cell.body }, cell.ref).toEqual({
          type: old?.type,
          body: old?.body,
        });
        expect(styles[cell.style], cell.ref).not.toContain('numFmtId="165"');
        return;
      }
      // Main wrote the date as text; now a number, in `[$-409]yyyy/mm/dd`.
      expect(old?.type, cell.ref).toBe('inlineStr');
      expect(cell.type, cell.ref).toBe('n');
      expect(cell.body, cell.ref).toMatch(/^<v>\d+<\/v>$/u);
      expect(styles[cell.style], cell.ref).toContain('numFmtId="165"');
    });
    expect(book.get('xl/styles.xml')).toContain(
      `<numFmt numFmtId="165" formatCode="${DAY_FORMAT}"/>`,
    );
    expect(DAY_FORMAT).toBe('[$-409]yyyy/mm/dd');
  });

  it('each date shows the day the screen shows, at midnight’s edges too', async () => {
    const all = [...CARS, ...EDGE_CARS];
    const after = cellsOf((await parts(pageBook(all))).get('xl/worksheets/sheet1.xml') ?? '');
    const shown = (letter: string, row: number): string => {
      const body = after.find((cell) => cell.ref === `${letter}${String(row)}`)?.body ?? '';
      return shownDay(Number(/<v>(\d+)<\/v>/u.exec(body)?.[1]));
    };
    all.forEach((v, i) => {
      const row = i + 2;
      expect(shown('I', row), `${v.code} joined`).toBe(ymd(v.joinedAt));
      expect(shown('J', row), `${v.code} licence`).toBe(ymd(v.licenseExpiresAt));
    });
    // The edges, spelt out: the stored instant's own day, never the next day in Cairo.
    EDGES.forEach(([, screen], i) => {
      expect(shown('J', CARS.length + i + 2)).toBe(screen);
    });
  });

  it('a day stored the way the form stores it is the same day today’s text showed a reader in Cairo', () => {
    // Main's text was `latinDate`, in the reader's own zone; the readers are in Cairo.
    const cairo = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' });
    vehiclesExcelOf(CARS, AT).cells.forEach((row, r) => {
      const v = CARS[r];
      if (v === undefined) return;
      expect(shownDay(row[7] as number)).toBe(
        cairo.format(new Date(v.joinedAt)).replace(/-/gu, '/'),
      );
      expect(shownDay(row[8] as number)).toBe(
        cairo.format(new Date(v.licenseExpiresAt)).replace(/-/gu, '/'),
      );
    });
  });

  it('the red licence cell shows the day the screen counts as run out', () => {
    // 21:30 UTC on 12/08 is 23:30 in Cairo: still 12/08 on the screen, run out today, so red.
    const late = car('9900201', { licenseExpiresAt: '2026-12-08T21:30:00.000Z' });
    // 22:30 UTC on 12/07 is 00:30 on 12/08 in Cairo; the screen shows 2026/12/07, run out.
    const early = car('9900202', { licenseExpiresAt: '2026-12-07T22:30:00.000Z' });
    const excel = vehiclesExcelOf([late, early], AT);
    expect(excel.cells.map((row) => shownDay(row[8] as number))).toEqual([
      '2026/12/08',
      '2026/12/07',
    ]);
    expect(excel.look.tones?.map((row) => row[8])).toEqual(['danger', 'danger']);
  });

  it('does not depend on the time zone of the machine that writes it', () => {
    const before = vehiclesExcelOf(EDGE_CARS, AT).cells;
    const zone = process.env.TZ;
    try {
      for (const tz of ['Africa/Cairo', 'Pacific/Kiritimati', 'Pacific/Pago_Pago']) {
        process.env.TZ = tz;
        // The zone did change for this process (+2 h, +14 h, −11 h in December).
        expect(new Date(NOW).getTimezoneOffset(), tz).not.toBe(0);
        expect(vehiclesExcelOf(EDGE_CARS, AT).cells, tz).toEqual(before);
      }
    } finally {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    }
  });

  it('a car with no date gets an empty cell, not a dash', async () => {
    const blank = car('9900301', {
      joinedAt: '',
      licenseExpiresAt: null as unknown as string,
    });
    const { cells } = vehiclesExcelOf([blank], AT);
    expect([cells[0]?.[7], cells[0]?.[8]]).toEqual(['', '']);
    const after = cellsOf((await parts(pageBook([blank]))).get('xl/worksheets/sheet1.xml') ?? '');
    for (const ref of ['I2', 'J2']) {
      const cell = after.find((c) => c.ref === ref);
      expect({ type: cell?.type, body: cell?.body }, ref).toEqual({ type: 'n', body: '' });
    }
  });

  it('no hidden direction marks and no Arabic-Indic figures anywhere in the file', async () => {
    const book = await parts(pageBook([...CARS, ...EDGE_CARS]));
    for (const [name, xml] of book) {
      expect(xml, name).not.toMatch(/[\u200E\u200F\u061C\u202A-\u202E\u2066-\u2069]/u);
      expect(xml, name).not.toMatch(/[\u0660-\u0669\u06F0-\u06F9]/u);
    }
    // …nor in the source that builds it.
    const source = readFileSync(join(HERE, 'vehicles-excel.ts'), 'utf8');
    expect(source).not.toMatch(/[\u200E\u200F\u061C\u202A-\u202E\u2066-\u2069]/u);
  });

  it('in English the file is the same but for its words', async () => {
    const en: VehicleSheetContext = { ...AT, t: (k, p) => translate('en', k, p), locale: 'en' };
    const ar = cellsOf((await parts(pageBook(CARS))).get('xl/worksheets/sheet1.xml') ?? '');
    const enCells = cellsOf(
      (await parts(pageBook(CARS, en))).get('xl/worksheets/sheet1.xml') ?? '',
    );
    const dates = (cells: Cell[]): string[] =>
      cells.filter((c) => DATE_LETTERS.includes(c.col) && !c.ref.endsWith('1')).map((c) => c.body);
    expect(dates(enCells)).toEqual(dates(ar));
  });
});

describe('a day Excel cannot show as itself stops neither file', () => {
  /**
   * Typed years the date box and the API let through, and a day that does not exist. Excel's
   * calendar starts on 1900-03-01 (its false 29 February 1900 comes before it) and ends on
   * 9999-12-31; a year under 100 would also be read as 19xx. The screen shows each as text (`ymd`).
   */
  const ODD: readonly (readonly [instant: string, screen: string])[] = [
    ['+020277-08-31T00:00:00.000Z', '+020277/08'], // a five-digit year
    ['0202-08-31T00:00:00.000Z', '0202/08/31'], // before 1900: Excel shows ####
    ['0099-08-31T00:00:00.000Z', '0099/08/31'], // under 100: it would become 1999
    ['1900-02-28T00:00:00.000Z', '1900/02/28'], // Excel would show 1900/02/29
    ['2027-02-30T00:00:00.000Z', '2027/02/30'], // no such day: the parser makes it 2 March
  ];
  /** The two ends Excel shows as themselves. */
  const ENDS: readonly string[] = ['1900-03-01T00:00:00.000Z', '9999-12-31T00:00:00.000Z'];
  const oddCars = [
    ...ODD.map(([instant], i) =>
      car(`98000${String(i).padStart(2, '0')}`, { joinedAt: instant, licenseExpiresAt: instant }),
    ),
    ...ENDS.map((instant, i) =>
      car(`98001${String(i).padStart(2, '0')}`, { joinedAt: instant, licenseExpiresAt: instant }),
    ),
  ];
  const all = [...CARS, ...oddCars];

  it('the PDF prints main’s rows for them, and for every other car', () => {
    expect(vehicleSheetOf(all, AT).rows).toEqual(BEFORE(all, 'ar').rows);
  });

  it('the Excel file is still written: such a day is the screen’s text, every other day a real date', async () => {
    const after = cellsOf((await parts(pageBook(all))).get('xl/worksheets/sheet1.xml') ?? '');
    const at = (ref: string): Cell | undefined => after.find((cell) => cell.ref === ref);
    all.forEach((v, i) => {
      const row = i + 2;
      for (const [letter, iso] of [
        ['I', v.joinedAt],
        ['J', v.licenseExpiresAt],
      ] as const) {
        const cell = at(`${letter}${String(row)}`);
        const odd = ODD.find(([instant]) => instant === iso);
        if (odd === undefined) {
          // A real date, on the screen's day — the two ends included.
          expect(cell?.type, `${letter}${String(row)}`).toBe('n');
          expect(shownDay(Number(/<v>(\d+)<\/v>/u.exec(cell?.body ?? '')?.[1]))).toBe(ymd(iso));
        } else {
          expect({ type: cell?.type, body: cell?.body }, `${letter}${String(row)}`).toEqual({
            type: 'inlineStr',
            body: `<is><t xml:space="preserve">${odd[1]}</t></is>`,
          });
          expect(ymd(iso)).toBe(odd[1]);
        }
      }
    });
  });
});

describe('the look: «الشكل 2», and only it', () => {
  const excel = vehiclesExcelOf(CARS, AT);
  const tones = excel.look.tones ?? [];

  it('the tints and the two date columns, nothing else', () => {
    expect(Object.keys(excel.look).sort()).toEqual(['dateColumns', 'tones']);
    expect(excel.look.dateColumns).toEqual([7, 8]);
    expect(tones).toHaveLength(CARS.length);
    for (const row of tones) expect(row).toHaveLength(excel.header.length);
  });

  it('the module offers no other look and no switch', async () => {
    const offered = Object.keys(await import('./vehicles-excel')).sort();
    expect(offered).toEqual(['vehicleSheetOf', 'vehiclesExcelOf']);
    for (const file of [
      join(HERE, 'vehicles-excel.ts'),
      join(WEB, 'shared/lib/xlsx-writer.ts'),
      join(WEB, 'modules/fleet/pages/VehiclesListPage.tsx'),
    ]) {
      const code = readFileSync(file, 'utf8');
      expect(code, file).not.toMatch(/letterhead|VEHICLES_EXCEL_LOOK|fleet\.excel\./u);
    }
    expect(translate('ar', 'fleet.excel.filters')).toBe('fleet.excel.filters');
  });

  it('the three cells the screen colours, coloured the way it colours them', () => {
    const at = (label: string): number => excel.header.indexOf(label);
    const status = at(t('fleet.vehicles.columns.status'));
    const workshop = at(t('fleet.vehicles.inWorkshop'));
    const licence = at(t('fleet.vehicles.columns.license'));
    // No other column is ever tinted.
    for (const row of tones) {
      row.forEach((tone, c) => {
        if (![status, workshop, licence].includes(c)) expect(tone).toBeUndefined();
      });
    }
    // The status as its badge: active green, out of service amber, disposed grey.
    expect(tones.map((row) => row[status])).toEqual([
      'success',
      'warning',
      'neutral',
      'success',
      'success',
    ]);
    // …which is the badge's own map, so the two cannot drift apart.
    expect(tones.map((row) => row[status])).toEqual(CARS.map((v) => VEHICLE_STATUS_TONE[v.status]));
    // «في الورشة» as its badge (sky), only when it is.
    expect(IN_WORKSHOP_TONE).toBe('info');
    expect(tones.map((row) => row[workshop])).toEqual([
      undefined,
      undefined,
      undefined,
      'info',
      undefined,
    ]);
    // The licence: valid plain; inside the 30 warning days amber; run out red — expired ON its
    // Cairo day, as the screen counts it (9900004 runs out today).
    expect(tones.map((row) => row[licence])).toEqual([
      undefined,
      'warning',
      'danger',
      'danger',
      undefined,
    ]);
  });

  it('follows the warning days the screen is set to', () => {
    const wide = vehiclesExcelOf(CARS, { ...AT, warnDays: 365 });
    const licence = wide.header.indexOf(t('fleet.vehicles.columns.license'));
    expect(wide.look.tones?.[0]?.[licence]).toBe('warning');
  });

  it('reaches the workbook: the indigo header, frozen, filtered, printed one page wide', async () => {
    const book = await parts(pageBook(CARS));
    const xml = book.get('xl/worksheets/sheet1.xml') ?? '';
    expect(xml).toContain('state="frozen"');
    expect(xml).toContain(`<autoFilter ref="A1:N${String(CARS.length + 1)}"/>`);
    expect(xml).toContain('orientation="landscape" fitToWidth="1" fitToHeight="0"');
    expect(xml).not.toContain('<mergeCells');
    expect(book.get('xl/styles.xml')).toContain('<fgColor rgb="FF4338CA"/>');
    expect(book.get('xl/workbook.xml')).toContain("'السيارات'!$1:$1</definedName>");
  });
});

describe('`saveSheet` without a look is the file it always was', () => {
  beforeEach(() => {
    saveBlob.mockReset();
  });

  it('byte for byte what `buildXlsx` writes', async () => {
    const before = BEFORE(CARS, 'ar');
    const sheet: XlsxSheet = {
      name: t('fleet.nav.vehicles'),
      serialHeader: t('fleet.violations.report.serial'),
      header: before.header,
      rows: before.rows,
    };
    saveSheet(sheet, '2026-12-08');
    const [blob] = saveBlob.mock.calls[0] as [Blob, string];
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(
      new Uint8Array(await mainBook(CARS).arrayBuffer()),
    );
  });
});

describe('only the «السيارات» export carries a look', () => {
  const sources = (dir: string): string[] =>
    readdirSync(dir).flatMap((entry) => {
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) return sources(path);
      return /\.tsx?$/u.test(entry) && !/\.spec\.tsx?$/u.test(entry) ? [path] : [];
    });

  it('no other caller of the writer or of `saveSheet` passes one', () => {
    const callers = sources(WEB)
      .filter((path) => !path.endsWith('shared/lib/xlsx-writer.ts'))
      .map((path) => ({
        path: relative(WEB, path),
        // Comments out: a file that only SAYS «look» in prose is not passing one.
        code: readFileSync(path, 'utf8')
          .replace(/\/\*[\s\S]*?\*\//gu, '')
          .replace(/\/\/[^\n]*/gu, ''),
      }))
      .filter(({ code }) => /\b(?:saveSheet|buildXlsx|buildXlsxBook)\(/u.test(code));
    // The writer's callers are still all there for this to mean anything.
    expect(callers.length).toBeGreaterThan(20);
    // A `look:` property — the word alone also names other things («row-actions-look»).
    const withLook = callers.filter(({ code }) => /\blook\s*:/u.test(code)).map(({ path }) => path);
    expect(withLook.sort()).toEqual(
      ['modules/fleet/lib/fleet-sheet.ts', 'modules/fleet/pages/VehiclesListPage.tsx'].sort(),
    );
    // …and no other caller names the day format or a date column.
    const withDays = callers
      .filter(({ code }) => /\bdateColumns\b|\bDAY_FORMAT\b/u.test(code))
      .map(({ path }) => path);
    expect(withDays).toEqual([]);
  });

  it('the page writes the look and the date cells on the Excel only; the PDF prints the text rows', () => {
    const page = readFileSync(join(WEB, 'modules/fleet/pages/VehiclesListPage.tsx'), 'utf8');
    const excel = page.slice(page.indexOf('const exportSheet'), page.indexOf('const printSheet'));
    const pdf = page.slice(page.indexOf('const printSheet'), page.indexOf('const columns'));
    expect(excel).toContain('const excel = vehiclesExcelOf(await vehicleRows(), sheetContext());');
    expect(excel).toContain('look: excel.look');
    expect(excel).toContain('rows: excel.cells');
    expect(pdf).toContain('const sheet = vehicleSheetOf(await vehicleRows(), sheetContext());');
    expect(pdf).not.toContain('vehiclesExcelOf');
    expect(pdf).not.toContain('look');
    expect(pdf).not.toContain('cells');
    expect(pdf).toContain('rows: sheet.rows');
  });

  it('the page hands the file the screen’s own language, warning days and clock', () => {
    const page = readFileSync(join(WEB, 'modules/fleet/pages/VehiclesListPage.tsx'), 'utf8');
    const context = page.slice(
      page.indexOf('const sheetContext'),
      page.indexOf('const [exporting'),
    );
    expect(context).toMatch(/\(\): VehicleSheetContext => \(\{\n\s+t,\n\s+locale,\n\s+names: \{/u);
    for (const name of [
      'type: typeName,',
      'licenseClass: licenseClassName,',
      'branch: branchName,',
      'operation: operationName,',
      'insurer: insurerName,',
    ])
      expect(context).toContain(name);
    expect(context).toMatch(/\n\s+warnDays,\n\s+now: Date\.now\(\),\n/u);
    // …the warning days and the clock the screen's licence column colours with.
    expect(page.match(/\bconst warnDays = /gu)).toHaveLength(1);
    expect(page).toContain('const warnDays = useLicenceWarnDays().vehicle;');
    expect(page).toContain('const state = expiryState(v.licenseExpiresAt, warnDays);');
  });
});
