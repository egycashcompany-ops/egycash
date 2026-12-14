// «تعديل شكل استخراج الـ Excel» → «شاشة السيارات الاول» · «الui يعنى مش الداتا» (owner, 2026-12-08),
// then the owner's choice of «الشكل 2», and for the dates «يتكتب زي الشاشة».
//
// The «السيارات» workbook: its columns and rows, and the look it is written in. The columns, their
// order, the rows and every cell's value and type are the ones the screen has always exported
// (they moved here from `VehiclesListPage` unchanged, and the PDF still prints the same rows),
// with ONE exception, the two dates. What the file gains:
//   · the company look (`XlsxTableLook`): the indigo header, borders, banding, fitted widths, the
//     frozen header with filter arrows, print setup;
//   · the three cells the screen colours, coloured the way it colours them: the status (its
//     badge), «في الورشة» (its badge), and the licence date (red once it has run out, amber inside
//     the warning days). The screen colours cells, not whole rows, so the file does too;
//   · the two dates written as the screen writes them, 2027/08/31, as REAL dates: the cell holds
//     the day's serial and Excel shows it `yyyy/mm/dd` in Latin figures (`DAY_FORMAT`), so it sorts
//     and filters as a date. The text it replaces (31/08/2027, day first) sorted as text and
//     carried two hidden right-to-left marks.
//
// The PDF takes none of this: `vehicleSheetOf` gives it main's text rows and nothing else, and only
// the Excel button calls `vehiclesExcelOf`. So nothing the Excel file needs can stop the PDF.
import { type FleetVehicleDto, type Locale } from '@ecms/contracts';
import { expiryState, ymd, type ExpiryState } from '../components/FuelCardBoard';
import { IN_WORKSHOP_TONE, VEHICLE_STATUS_TONE } from '../components/VehicleStatusBadge';
import { latinDate } from './fleet-figures';
import { excelDaySerial, type XlsxCell, type XlsxTableLook, type XlsxTone } from './fleet-xlsx';

type Translate = (key: string, params?: Record<string, string | number>) => string;

/** The names the table shows for the ids a car holds. */
export interface VehicleSheetNames {
  type: ReadonlyMap<string, string>;
  licenseClass: ReadonlyMap<string, string>;
  branch: ReadonlyMap<string, string>;
  operation: ReadonlyMap<string, string>;
  insurer: ReadonlyMap<string, string>;
}

/** What the text needs: the words, their language, and the names. */
export interface VehicleTextContext {
  t: Translate;
  locale: Locale;
  names: VehicleSheetNames;
}

/** …and what the Excel file's tints need too. */
export interface VehicleSheetContext extends VehicleTextContext {
  /** The licence warning days — the screen's (`useLicenceWarnDays`), so the tints match it. */
  warnDays: number;
  now: number;
}

/** The licence date as the screen colours it: red, amber, or its plain colour. */
const LICENCE_TONE: Record<ExpiryState, XlsxTone | undefined> = {
  expired: 'danger',
  soon: 'warning',
  valid: undefined,
  unknown: undefined,
};

/**
 * The first day Excel shows as itself. Excel's 1900 calendar counts a 29 February 1900 that never
 * was, so a serial before it shows the day before, and Excel shows no day before 1900 at all.
 */
const EXCEL_FIRST_DAY = '1900-03-01';

/**
 * The stored instant's first ten characters — the day the screen shows (`ymd`) — when they are a
 * real calendar day that Excel shows as itself (1900-03-01 to 9999-12-31); otherwise `null`.
 */
const excelDayOf = (iso: string): string | null => {
  const day = iso.slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(day);
  if (match === null || day < EXCEL_FIRST_DAY) return null;
  const at = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return new Date(at).toISOString().slice(0, 10) === day ? day : null;
};

/**
 * A date cell: the day the screen shows (`ymd` — the stored instant's first ten characters, its
 * UTC day, the day `expiryState` counts with too) as Excel's serial for that day. It is read off the
 * text, never through the browser's clock, so a stored instant late in the UTC evening (already the
 * next day in Cairo) is still the screen's day. No date, no value: the cell stays empty.
 *
 * It never throws. A day Excel cannot show as itself (a typed year such as 0202 or 20277) is
 * written as the text the screen shows for it, so one odd date cannot stop the whole file.
 */
const dayCell = (iso: string | null): XlsxCell => {
  if (iso === null || iso === '') return '';
  const day = excelDayOf(iso);
  return day === null ? ymd(iso) : excelDaySerial(day);
};

interface VehicleColumn {
  /** The header's key. */
  header: string;
  /** The cell's text, as the PDF prints it. */
  value: (v: FleetVehicleDto, at: VehicleTextContext) => string;
  /** A date column: the stored instant whose day the Excel cell holds (`dayCell`). */
  day?: (v: FleetVehicleDto) => string | null;
  /** The tint — only on the cells the screen colours. */
  tone?: (v: FleetVehicleDto, at: VehicleSheetContext) => XlsxTone | undefined;
}

const named = (map: ReadonlyMap<string, string>, id: string | null): string =>
  (id === null ? undefined : map.get(id)) ?? '';

/**
 * The table's columns, resolved the way the table resolves them — names, not ids — with the code
 * cell SPLIT. On screen it carries three facts at once: the code, the lifecycle status and the
 * in-workshop pill. A spreadsheet cell cannot stack three things, so each gets a column.
 */
const COLUMNS: readonly VehicleColumn[] = [
  { header: 'fleet.vehicles.columns.type', value: (v, at) => at.names.type.get(v.typeId) ?? '' },
  { header: 'fleet.vehicles.columns.code', value: (v) => v.code },
  {
    header: 'fleet.vehicles.columns.status',
    value: (v, at) => at.t(`fleet.vehicles.status.${v.status}`),
    tone: (v) => VEHICLE_STATUS_TONE[v.status],
  },
  {
    header: 'fleet.vehicles.inWorkshop',
    value: (v, at) => (v.inWorkshop ? at.t('common.yes') : at.t('common.no')),
    tone: (v) => (v.inWorkshop ? IN_WORKSHOP_TONE : undefined),
  },
  { header: 'fleet.vehicles.columns.plate', value: (v) => v.plateNumber },
  { header: 'fleet.vehicles.columns.chassis', value: (v) => v.chassisNumber },
  { header: 'fleet.vehicles.columns.motor', value: (v) => v.motorNumber },
  {
    header: 'fleet.vehicles.columns.joinedAt',
    value: (v, at) => latinDate(v.joinedAt, at.locale),
    day: (v) => v.joinedAt,
  },
  {
    header: 'fleet.vehicles.columns.license',
    value: (v, at) => latinDate(v.licenseExpiresAt, at.locale),
    day: (v) => v.licenseExpiresAt,
    tone: (v, at) => LICENCE_TONE[expiryState(v.licenseExpiresAt, at.warnDays, at.now)],
  },
  {
    header: 'fleet.vehicles.columns.licenseClass',
    value: (v, at) => named(at.names.licenseClass, v.licenseClassId),
  },
  { header: 'fleet.vehicles.columns.branch', value: (v, at) => named(at.names.branch, v.branchId) },
  {
    header: 'fleet.vehicles.columns.operation',
    value: (v, at) => named(at.names.operation, v.operationId),
  },
  {
    header: 'fleet.vehicles.columns.insurance',
    value: (v, at) => named(at.names.insurer, v.insuranceCompanyId),
  },
];

/** The date columns, by index in `header` — the joining day and the licence's expiry. */
const DATE_COLUMNS: readonly number[] = COLUMNS.flatMap((column, c) =>
  column.day === undefined ? [] : [c],
);

const headerOf = (at: VehicleTextContext): string[] => COLUMNS.map((column) => at.t(column.header));

export interface VehicleSheet {
  header: string[];
  /** Every cell as text — what the PDF prints, the dates as `latinDate` writes them. */
  rows: string[][];
}

/** The rows the filter matched, as the PDF prints them: main's text, nothing of the Excel file's. */
export const vehicleSheetOf = (
  vehicles: readonly FleetVehicleDto[],
  at: VehicleTextContext,
): VehicleSheet => ({
  header: headerOf(at),
  rows: vehicles.map((v) => COLUMNS.map((column) => column.value(v, at))),
});

export interface VehiclesExcel {
  header: string[];
  /** The PDF's text cells, with each date a real date (`dayCell`) instead of its text. */
  cells: XlsxCell[][];
  /** «الشكل 2»: the company look, the screen's tints (laid out like `cells`), the two dates. */
  look: XlsxTableLook;
}

/** The rows the filter matched, as the Excel file holds them. Only the Excel button calls it. */
export const vehiclesExcelOf = (
  vehicles: readonly FleetVehicleDto[],
  at: VehicleSheetContext,
): VehiclesExcel => ({
  header: headerOf(at),
  cells: vehicles.map((v) =>
    COLUMNS.map((column) =>
      column.day === undefined ? column.value(v, at) : dayCell(column.day(v)),
    ),
  ),
  look: {
    tones: vehicles.map((v) => COLUMNS.map((column) => column.tone?.(v, at))),
    dateColumns: DATE_COLUMNS,
  },
});
