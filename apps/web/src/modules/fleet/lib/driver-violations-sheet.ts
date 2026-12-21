// The drivers' report, printed and exported: TWO pages — «صورتين ينزلو مره واحده».
//   1. every fine on its own line: date, car code, driver, type, amount — the form as it was;
//   2. one line per driver: name, EMPLOYEE code, and what their fines come to.
// A fine with no named driver («مجهول») is on neither: «مينفعش يطبع مخالفات السائقيين فقط». The
// owner kept that when the report was made to follow the filter (rev 1.35): «لا خلى المجهول
// ميظهرش» … «في الإكسيل والطباعة بس» — off the Excel and the print, still on the screen, and no
// line on the document saying so.
//
// WHAT THE TOTAL IS. The fines the document LISTS, added up — «ما انا عاوز كل حاجه تظهر على حسب
// الفلاتر اللى انا عاملها». It used to be what was still owed on them, so a report under «الحالة» =
// الكل listed the collected and the owed and then printed a total that left the collected out —
// far less than the rows above it added up to, while every driver's line on page 2 summed all his
// rows. Now «الكل» totals collected + owed, «غير محصّل» what is owed, «محصّل» what was collected —
// because the filter decides which fines are listed, and the total is theirs.
import { isUnknownFleetDriver, type FleetViolationDto } from '@ecms/contracts';
import { signatureColumns, type XlsxCell, type XlsxSheet } from './fleet-xlsx';
import {
  reportMoney,
  signatureRows,
  type FleetReport,
  type ReportSignatories,
} from './fleet-report-print';

/** The fines the report is about — every one that names a driver. */
export const reportableFines = (rows: readonly FleetViolationDto[]): FleetViolationDto[] =>
  rows.filter((row) => !isUnknownFleetDriver(row));

/**
 * Money is added in whole PIASTRES. Adding 0.1 and 0.2 as floats is 0.30000000000000004; added as
 * piastres it is 30. It also makes page 2's lines add up to page 1's total to the piastre, which
 * is the one thing a reader checking the document with a calculator will try.
 */
const piastres = (amount: number): number => Math.round(amount * 100);

/** The document's «الإجمالي»: the amount of every fine it lists, collected or not. */
export const listedTotal = (rows: readonly FleetViolationDto[]): number =>
  rows.reduce((sum, row) => sum + piastres(row.amount), 0) / 100;

export interface DriverSummaryLine {
  name: string;
  /** The employee code; empty for a driver the old book named and HR does not know. */
  code: string;
  amount: number;
}

/** A person by their employee id; a book-kept row (no employee) by the name the book wrote. */
const keyOf = (row: FleetViolationDto, name: string): string =>
  row.driverEmployeeId === null ? `name:${name}` : `id:${row.driverEmployeeId}`;

/**
 * Page 2 — one line per driver, in the order the board shows them. Each line is every fine of his
 * the report lists, so the lines add up to `listedTotal` of the same rows.
 */
export const driverSummaryLines = (input: {
  rows: readonly FleetViolationDto[];
  driverOf: (row: FleetViolationDto) => string;
  employeeCodeOf: (row: FleetViolationDto) => string;
}): DriverSummaryLine[] => {
  const lines = new Map<string, { name: string; code: string; piastres: number }>();
  for (const row of input.rows) {
    const name = input.driverOf(row);
    const key = keyOf(row, name);
    const line = lines.get(key);
    if (line === undefined) {
      lines.set(key, { name, code: input.employeeCodeOf(row), piastres: piastres(row.amount) });
    } else line.piastres += piastres(row.amount);
  }
  return [...lines.values()].map((line) => ({
    name: line.name,
    code: line.code,
    amount: line.piastres / 100,
  }));
};

// ── the two documents, composed ───────────────────────────────────────────────────────────────
//
// Composed HERE rather than inside the panel so that what a press hands over can be read by a
// test without a DOM: every fine of the filter in, the workbook's two sheets and the printed
// document's two pages out — «الاكسيل يبقى زى الطباعه», from one set of rules.

/** The screen's words and lookups the documents are written with. */
export interface DriverReportContext {
  t: (key: string) => string;
  /** Who signs — from Fleet settings, never named in this module. */
  signatories: ReportSignatories;
  /** The driver's name: Fleet's roster first, the old book's spelling after. */
  driverOf: (row: FleetViolationDto) => string;
  /** The driver's EMPLOYEE code; empty for a book-kept name. */
  employeeCodeOf: (row: FleetViolationDto) => string;
  vehicleCodeOf: (row: FleetViolationDto) => string;
  /** The violation type's name. */
  typeOf: (row: FleetViolationDto) => string;
}

/** The fines, the lines and the total the two documents both print. */
export const driverReport = (
  every: readonly FleetViolationDto[],
  context: Pick<DriverReportContext, 'driverOf' | 'employeeCodeOf'>,
): { fines: FleetViolationDto[]; lines: DriverSummaryLine[]; total: number } => {
  const fines = reportableFines(every);
  return {
    fines,
    lines: driverSummaryLines({
      rows: fines,
      driverOf: context.driverOf,
      employeeCodeOf: context.employeeCodeOf,
    }),
    total: listedTotal(fines),
  };
};

/**
 * THE FORM'S OWN HEADINGS, word for word — «اسم السائـق» and «القيمة», not the board's «السائق»
 * and «المبلغ». The screen names a column for somebody reading it live; the signed sheet names it
 * the way the company's form does.
 *
 * And these are the columns the form HAS: «المحصل» is working state — whether the money is in —
 * not a line on a document that goes into a binder.
 */
const columnsOf = (t: DriverReportContext['t']): { detail: string[]; summary: string[] } => {
  const exportHeader = [
    t('fleet.violations.report.date'),
    t('fleet.violations.report.vehicleCode'),
    t('fleet.violations.report.driverName'),
    t('fleet.violations.report.type'),
    t('fleet.violations.report.value'),
  ];
  /** Page 2's columns: the driver, their EMPLOYEE code, and what their fines come to. */
  const summaryHeader = [
    t('fleet.violations.report.driverName'),
    t('fleet.violations.report.employeeCode'),
    t('fleet.violations.report.grandTotal'),
  ];
  return { detail: exportHeader, summary: summaryHeader };
};

/** The fine's stored day, as the form writes it. */
const dayOf = (row: FleetViolationDto): string => (row.date === null ? '' : row.date.slice(0, 10));

/**
 * The workbook — two sheets, every fine and then one line per driver, each with its total on the
 * bottom line and the signature block under it.
 *
 * The rows are TYPED — the amount is a number, so the column adds up in Excel. Exporting «200.00»
 * as text hands the reader a column the spreadsheet will not sum, which is the one thing they
 * opened it for.
 */
export const driverReportBook = (
  every: readonly FleetViolationDto[],
  context: DriverReportContext,
): XlsxSheet[] => {
  const { t } = context;
  const { fines, lines, total } = driverReport(every, context);
  const columns = columnsOf(t);
  const trailer = (count: number): string[][] =>
    signatureRows(
      context.signatories,
      signatureColumns(count),
      t('fleet.violations.report.signLine'),
    );
  return [
    {
      name: t('fleet.violations.report.driverSheet'),
      serialHeader: t('fleet.violations.report.serial'),
      header: columns.detail,
      rows: fines.map((row): XlsxCell[] => [
        dayOf(row),
        context.vehicleCodeOf(row),
        context.driverOf(row),
        context.typeOf(row),
        row.amount,
      ]),
      // «القيمة» — two decimals on the face of it, a number underneath.
      moneyColumns: [4],
      // THE SAME BLOCK THE PAGE CARRIES, inside the sheet — this is a document somebody prints
      // and signs, not a dump of the table.
      trailer: trailer(6),
      // The total sits under «المبلغ», where the column it sums is.
      totals: ['', '', t('fleet.violations.report.grandTotal'), '', total],
    },
    {
      name: t('fleet.violations.report.driverSummarySheet'),
      serialHeader: t('fleet.violations.report.serial'),
      header: columns.summary,
      rows: lines.map((line): XlsxCell[] => [line.name, line.code, line.amount]),
      moneyColumns: [2],
      trailer: trailer(4),
      totals: [t('fleet.violations.report.driversLine'), '', total],
    },
  ];
};

/**
 * The printed document — the same two pages in ONE document, «صورتين ينزلو مره واحده», so one click
 * prints both and no second window is left for a popup blocker to eat.
 */
export const driverReportPages = (
  every: readonly FleetViolationDto[],
  context: DriverReportContext,
): FleetReport[] => {
  const { t } = context;
  const { fines, lines, total } = driverReport(every, context);
  const columns = columnsOf(t);
  const page = {
    title: t('fleet.violations.report.driverTitle'),
    department: t('fleet.violations.report.department'),
    // NO SUBTITLE — the sent form has none. See the company panel for the whole of it.
    subtitle: '',
    // The drivers' sheet carries its total INSIDE the table, on the last line — which is where
    // the signed copies put it, and where the workbook puts it too.
    totals: [],
    totalRow: { label: t('fleet.violations.report.driversLine'), value: reportMoney(total) },
    signatories: context.signatories,
    serialHeader: t('fleet.violations.report.serial'),
    emptyLabel: t('fleet.violations.report.empty'),
  };
  return [
    {
      ...page,
      header: columns.detail,
      rows: fines.map((row) => [
        dayOf(row),
        context.vehicleCodeOf(row),
        context.driverOf(row),
        context.typeOf(row),
        reportMoney(row.amount),
      ]),
    },
    {
      ...page,
      header: columns.summary,
      rows: lines.map((line) => [line.name, line.code, reportMoney(line.amount)]),
    },
  ];
};
