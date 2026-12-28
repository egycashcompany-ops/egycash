// «إمكانية استخراج البيانات Excel» (the owner, 2026-12-23) — the employees workbook: its columns,
// their order and their look. The rows are the server's (`GET /hr/employees/export`): everybody the
// screen's filters match, in the screen's order, the national ID whole.
//
// The list's own columns come first, in the screen's order (without the account's two, nor the ID
// card, a button there), then where the person came from, then what the owner asked for beside
// them: the national ID, the phone and address, and the personal data.
//
// CODES, PHONES AND NATIONAL IDS ARE TEXT. As numbers Excel drops the zero a phone or a code starts
// with, and shows a 14-digit ID as 2.98E+13. THE TWO DATES ARE DATES, so they sort and filter.
import {
  type Address,
  type EmployeeExportRowDto,
  type EmployeeStatus,
  type Locale,
  type LocalizedString,
} from '@ecms/contracts';
import {
  excelDaySerial,
  type XlsxCell,
  type XlsxSheet,
  type XlsxTone,
} from '../../../../../shared/lib/xlsx-writer';

type Translate = (key: string, params?: Record<string, string | number>) => string;

/** The status cell in the screen's badge colours; the file has no brand tint, so probation is plain. */
const STATUS_TONE: Record<EmployeeStatus, XlsxTone> = {
  probation: 'neutral',
  active: 'success',
  onLeave: 'info',
  suspended: 'warning',
  exited: 'danger',
};

/** Excel's calendar counts a 29 February 1900 that never was: a day before it is written as text. */
const EXCEL_FIRST_DAY = '1900-03-01';

const dayCell = (day: string | null): XlsxCell => {
  if (day === null) return '';
  return day < EXCEL_FIRST_DAY ? day : excelDaySerial(day);
};

const addressText = (address: Address | null): string =>
  address === null
    ? ''
    : [address.line1, address.line2, address.city, address.governorate]
        .map((part) => part?.trim() ?? '')
        // The city is often the governorate again («القاهرة، القاهرة»): said once.
        .filter((part, i, all) => part !== '' && all.indexOf(part) === i)
        .join('، ');

interface Column {
  /** The header's key. */
  header: string;
  cell: (row: EmployeeExportRowDto, t: Translate, locale: Locale) => XlsxCell;
  date?: true;
  tone?: (row: EmployeeExportRowDto) => XlsxTone;
}

const unit =
  (pick: (row: EmployeeExportRowDto) => LocalizedString | null): Column['cell'] =>
  (row, _t, locale) =>
    pick(row)?.[locale] ?? '';

/** An enum's word on screen, or an empty cell when the record has none. */
const word =
  (prefix: string, pick: (row: EmployeeExportRowDto) => string | null): Column['cell'] =>
  (row, t) => {
    const value = pick(row);
    return value === null ? '' : t(`${prefix}.${value}`);
  };

const COLUMNS: readonly Column[] = [
  { header: 'employees.columns.code', cell: (row) => row.code },
  { header: 'employees.columns.name', cell: (row) => row.fullNameAr },
  { header: 'employees.columns.branch', cell: unit((row) => row.branch) },
  { header: 'employees.columns.operatingBranch', cell: unit((row) => row.operatingBranch) },
  { header: 'employees.columns.department', cell: unit((row) => row.department) },
  { header: 'employees.columns.section', cell: unit((row) => row.section) },
  { header: 'employees.columns.jobTitle', cell: unit((row) => row.jobTitle) },
  { header: 'employees.columns.hired', cell: (row) => dayCell(row.hiredAt), date: true },
  {
    header: 'employees.columns.status',
    cell: word('employees.status', (row) => row.status),
    tone: (row) => STATUS_TONE[row.status],
  },
  { header: 'employees.columns.origin', cell: word('employees.origin', (row) => row.origin) },
  { header: 'applicants.form.nationalId', cell: (row) => row.nationalId ?? '' },
  { header: 'applicants.form.primaryPhone', cell: (row) => row.primaryPhone ?? '' },
  { header: 'employees.export.address', cell: (row) => addressText(row.address) },
  { header: 'applicants.detail.gender', cell: word('applicants.gender', (row) => row.gender) },
  { header: 'applicants.detail.birthDate', cell: (row) => dayCell(row.birthDate), date: true },
  {
    header: 'applicants.form.maritalStatus',
    cell: word('applicants.marital', (row) => row.maritalStatus),
  },
  {
    header: 'applicants.form.education',
    cell: word('applicants.education', (row) => row.educationLevel),
  },
  {
    header: 'applicants.form.military',
    cell: word('applicants.military', (row) => row.militaryStatus),
  },
];

/** The date columns, by index in `header`. */
const DATE_COLUMNS: readonly number[] = COLUMNS.flatMap((column, c) =>
  column.date === true ? [c] : [],
);

export const employeesExcelOf = (
  rows: readonly EmployeeExportRowDto[],
  t: Translate,
  locale: Locale,
): XlsxSheet => ({
  name: t('employees.module.title'),
  serialHeader: t('employees.export.serial'),
  header: COLUMNS.map((column) => t(column.header)),
  rows: rows.map((row) => COLUMNS.map((column) => column.cell(row, t, locale))),
  look: {
    dateColumns: DATE_COLUMNS,
    tones: rows.map((row) => COLUMNS.map((column) => column.tone?.(row))),
  },
});
