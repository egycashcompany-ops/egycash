// What the four operation tables say, as words — for the screen, its sort and its Excel/PDF
// (2026-10-27): the columns in the table's order, which ones a reader copies, how each orders, and
// the statement's title «بيان تغذية/صيانة ماكينات الصراف الآلي عن يوم … / عن الفترة من … إلى …».
import { describe, expect, it } from 'vitest';
import { type AtmMaintenanceDto, type AtmReplenishmentDto } from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { cellValue } from '../../../shared/lib/column-filter';
import { sortRows } from '../../../shared/lib/sort-rows';
import {
  codeSortValue,
  columnFilterEntries,
  knownSorts,
  maintenanceColumns,
  operationSortValue,
  replenishmentColumns,
  statementFileName,
  statementFilterLine,
  fileDateTime,
  LTR_MARK,
  statementLines,
  statementSheet,
  scheduleSortValue,
  statementTitle,
} from './operation-sheet';
import { buildXlsxBook } from '../../../shared/lib/xlsx-writer';
import { withReaderDigits } from '../../../shared/lib/reader-digits-fixture';

const ar = (key: string, params?: Record<string, string | number>): string =>
  translate('ar', key, params);
const en = (key: string, params?: Record<string, string | number>): string =>
  translate('en', key, params);

const base = {
  branchId: 'b',
  machineId: 'm',
  bankName: 'SYN NBE',
  machineName: 'SYN ONE',
  zone: '',
  area: 'SYN Smouha',
  openedAt: '2026-10-27T08:00:00.000Z',
  closedAt: null,
  leaderName: null,
  openedByName: 'SYN OPENER',
  closedByName: null,
  version: 1,
  createdAt: '2026-10-27T08:00:00.000Z',
  updatedAt: '2026-10-27T08:00:00.000Z',
};
const rep = (id: string, machineCode: string, over: Partial<AtmReplenishmentDto> = {}) =>
  ({ ...base, id, machineCode, scheduleTime: '10:00', ...over }) as AtmReplenishmentDto;
const maint = (id: string, machineCode: string) =>
  ({
    ...base,
    id,
    machineCode,
    serviceType: null,
    notes: null,
    referenceNumber: 'REF-1',
    source: 'manual',
    mailTicketId: null,
    leaderEmployeeId: null,
  }) as AtmMaintenanceDto;

describe('the columns, in the table’s order', () => {
  it('replenishment board: the four copy columns first — bank, code, name, schedule', () => {
    const columns = replenishmentColumns(ar, 'ar', 'open');
    expect(columns.map((c) => c.key)).toEqual([
      'bank',
      'code',
      'name',
      'schedule',
      'area',
      'opened',
      'leader',
      'addedBy',
    ]);
    expect(columns.filter((c) => c.copy === true).map((c) => c.key)).toEqual([
      'bank',
      'code',
      'name',
      'schedule',
    ]);
  });

  it('maintenance board: the machine and the service type are copied — not the time (2026-11-02)', () => {
    const columns = maintenanceColumns(ar, 'ar', 'open');
    expect(columns.map((c) => c.key)).toEqual([
      'bank',
      'code',
      'name',
      'service',
      'area',
      'opened',
      'notes',
      'leader',
      'reference',
      'addedBy',
    ]);
    expect(columns.filter((c) => c.copy === true).map((c) => c.key)).toEqual([
      'bank',
      'code',
      'name',
      'service',
    ]);
  });

  it('done pages: the close, the duration and the closer; nothing is a copy column', () => {
    expect(replenishmentColumns(ar, 'ar', 'done').map((c) => c.key)).toEqual([
      'bank',
      'code',
      'name',
      'schedule',
      'area',
      'opened',
      'closed',
      'duration',
      'leader',
      'closedBy',
    ]);
    expect(maintenanceColumns(ar, 'ar', 'done').map((c) => c.key)).toEqual([
      'bank',
      'code',
      'name',
      'service',
      'area',
      'opened',
      'closed',
      'duration',
      'notes',
      'reference',
      'leader',
      'closedBy',
    ]);
    expect(replenishmentColumns(ar, 'ar', 'done').some((c) => c.copy === true)).toBe(false);
  });

  it('the files write an open or close time as 02-11-2026 09:23 — Latin digits, 24 hours, the Cairo clock', () => {
    // November: Cairo is UTC+2. 07:23 UTC is 09:23; 13:05 UTC is 15:05, never 3:05 PM.
    expect(fileDateTime('2026-11-02T07:23:00.000Z')).toBe('02-11-2026 09:23');
    expect(fileDateTime('2026-11-02T13:05:00.000Z')).toBe('02-11-2026 15:05');
    // Midnight is 00, not 24; a UTC evening is already the next Cairo day.
    expect(fileDateTime('2026-11-02T22:10:00.000Z')).toBe('03-11-2026 00:10');
    // Summer time (UTC+3), whatever the reader's machine is set to.
    expect(fileDateTime('2026-07-01T20:05:00.000Z')).toBe('01-07-2026 23:05');

    const opened = '2026-11-02T07:23:00.000Z';
    const closed = '2026-11-02T08:38:00.000Z';
    const row = { ...maint('1', '101'), openedAt: opened, closedAt: closed };
    const columns = maintenanceColumns(ar, 'ar', 'done');
    const [line] = statementLines([row], columns, '');
    const at = (key: string) => line?.[columns.findIndex((c) => c.key === key)];
    // Each led by an invisible left-to-right mark, so a right-to-left page keeps its order.
    expect(at('opened')).toBe(`${LTR_MARK}02-11-2026 09:23`);
    expect(at('closed')).toBe(`${LTR_MARK}02-11-2026 10:38`);
    expect(at('duration')).toBe('1h : 15m');
    // The screen keeps the reader's own: the reader's digits («الأرقام» — Latin by default,
    // Arabic-Indic for a reader who chose them) and the 12-hour clock.
    const screenText = (): string => columns.find((c) => c.key === 'opened')?.text(row, '') ?? '';
    const screen = screenText();
    expect(screen).not.toBe('02-11-2026 09:23');
    expect(screen).toMatch(/9:23 ص/u);
    expect(screen).not.toMatch(/[٠-٩]/);
    expect(withReaderDigits('arab', screenText)).toMatch(/[٠-٩]/);
    // The same in the replenishment files, the open boards' too.
    const repColumns = replenishmentColumns(ar, 'ar', 'open');
    const [repLine] = statementLines([{ ...rep('1', '101'), openedAt: opened }], repColumns, '');
    expect(repLine?.[repColumns.findIndex((c) => c.key === 'opened')]).toBe(
      `${LTR_MARK}02-11-2026 09:23`,
    );
  });

  it('a missing value prints as the caller says — «—» on paper, a blank cell in a sheet', () => {
    const columns = maintenanceColumns(en, 'en', 'open');
    const [line] = statementLines([maint('1', '101')], columns, '');
    expect(line?.[3]).toBe('');
    expect(statementLines([maint('1', '101')], columns, '—')[0]?.[3]).toBe('—');
    expect(line?.[8]).toBe('REF-1');
  });
});

describe('the order', () => {
  it('codes of digits as numbers — 987 before 1234', () => {
    const rows = [rep('a', '1234'), rep('b', '987'), rep('c', 'ABC')];
    const ordered = sortRows(rows, [{ by: 'code', dir: 'asc' }], operationSortValue);
    expect(ordered.map((r) => r.machineCode).slice(0, 2)).toEqual(['987', '1234']);
  });

  it('is one order whatever the rows arrived in — a code of digits beside one with letters', () => {
    const codes = ['9', '100', '10A', '987', 'ABC', '1234'];
    const want = sortRows(
      codes.map((code, i) => rep(String(i), code)),
      [{ by: 'code', dir: 'asc' }],
      operationSortValue,
    ).map((r) => r.machineCode);
    for (const shuffled of [[...codes].reverse(), ['10A', '9', 'ABC', '1234', '100', '987']]) {
      const got = sortRows(
        shuffled.map((code, i) => rep(String(i), code)),
        [{ by: 'code', dir: 'asc' }],
        operationSortValue,
      ).map((r) => r.machineCode);
      expect(got).toEqual(want);
    }
    expect(want.slice(0, 4)).toEqual(['9', '100', '987', '1234']);
    // Every value of the column is text, so no comparison mixes a number with a word.
    expect(codes.map(codeSortValue).every((v) => typeof v === 'string')).toBe(true);
  });

  it('a schedule by the clock — «9:00» before «10:30» — Arabic digits and «٫» included', () => {
    const rows = ['10:30', '9:00', '11:00', '٨٫١٥'].map((time, i) =>
      rep(String(i), String(i), { scheduleTime: time }),
    );
    const ordered = sortRows(rows, [{ by: 'schedule', dir: 'asc' }], operationSortValue);
    expect(ordered.map((r) => r.scheduleTime)).toEqual(['٨٫١٥', '9:00', '10:30', '11:00']);
    expect(scheduleSortValue('9.05 ص')).toBe('09:05');
    expect(scheduleSortValue('بعد الظهر')).toBe('بعد الظهر');
    expect(scheduleSortValue('  ')).toBeNull();
  });

  it('a blank sorts last in either direction', () => {
    const rows = [rep('a', '1', { scheduleTime: null }), rep('b', '2', { scheduleTime: '09:00' })];
    for (const dir of ['asc', 'desc'] as const) {
      expect(sortRows(rows, [{ by: 'schedule', dir }], operationSortValue)[1]?.id).toBe('a');
    }
  });

  it('keeps only the sorts the table has a column for', () => {
    expect(
      knownSorts(
        [
          { by: 'schedule', dir: 'asc' },
          { by: 'service', dir: 'desc' },
        ],
        replenishmentColumns(ar, 'ar', 'open'),
      ),
    ).toEqual([{ by: 'schedule', dir: 'asc' }]);
  });
});

describe('the statement', () => {
  it('names one day, or the days from … to …, in the reader’s language', () => {
    const day = statementTitle(ar, 'replenishment', { from: '2026-10-27', to: '2026-10-27' });
    expect(day.startsWith('بيان تغذية ماكينات الصراف الآلي عن يوم ')).toBe(true);
    const range = statementTitle(ar, 'maintenance', { from: '2026-10-01', to: '2026-10-27' });
    expect(range.startsWith('بيان صيانة ماكينات الصراف الآلي عن الفترة من ')).toBe(true);
    expect(range).toContain(' إلى ');
    expect(statementTitle(en, 'replenishment', { from: '2026-10-27', to: '2026-10-27' })).toBe(
      `ATM replenishment statement for ${LTR_MARK}27-10-2026`,
    );
    // The files' days in the files' own form, in Arabic too: Latin digits, day-month-year, each
    // led by the mark that keeps it whole after Arabic words.
    expect(day.endsWith(`عن يوم ${LTR_MARK}27-10-2026`)).toBe(true);
    expect(range).toContain(`${LTR_MARK}01-10-2026`);
    expect(range).toContain(`${LTR_MARK}27-10-2026`);
  });

  it('prints the filters in force under the title, and nothing when none is', () => {
    expect(statementFilterLine(ar, 'ar', { banks: ['SYN NBE', 'SYN CIB'], areas: [] })).toBe(
      'البنك: SYN NBE، SYN CIB',
    );
    expect(statementFilterLine(en, 'en', { banks: ['A'], areas: ['X'] })).toBe('Bank: A · Area: X');
    expect(statementFilterLine(ar, 'ar', { banks: [], areas: [] })).toBe('');
  });

  it('prints the column filters in force too, each under its header with its picks', () => {
    // «فلتر لكل عمود», as multi-pick lists (2026-11-02): a statement of two codes says which.
    const columns = replenishmentColumns(ar, 'ar', 'open');
    const entries = columnFilterEntries(columns, {
      area: ['الدقي'],
      code: ['70493', '70492'],
      nope: ['x'],
      name: [],
    });
    // In the table's column order, only columns that narrow, only columns the table has.
    expect(entries).toEqual([
      { header: translate('ar', 'atm.common.machineId'), picked: ['70493', '70492'] },
      { header: translate('ar', 'atm.common.area'), picked: ['الدقي'] },
    ]);
    expect(statementFilterLine(ar, 'ar', { banks: ['SYN NBE'], areas: [], columns: entries })).toBe(
      `البنك: SYN NBE · ${translate('ar', 'atm.common.machineId')}: «70493، 70492» · ${translate('ar', 'atm.common.area')}: «الدقي»`,
    );
    expect(
      statementFilterLine(en, 'en', {
        banks: [],
        areas: [],
        columns: columnFilterEntries(replenishmentColumns(en, 'en', 'open'), {
          code: ['70', ''],
        }),
      }),
    ).toBe(`${translate('en', 'atm.common.machineId')}: “70, (Blank)”`);
    expect(statementFilterLine(ar, 'ar', { banks: [], areas: [], columns: [] })).toBe('');
  });

  it('names a time column’s picks as the files write them — never the screen’s Arabic 12-hour text', () => {
    const columns = maintenanceColumns(ar, 'ar', 'done');
    const row = {
      ...maint('1', '101'),
      openedAt: '2026-11-02T07:23:00.000Z',
      closedAt: '2026-11-02T13:05:00.000Z',
    };
    // A pick as the filter keeps it: the screen's text, tidied (`cellValue`).
    const screen = (key: string) =>
      cellValue(columns.find((c) => c.key === key)?.text(row, '') ?? '');
    const entries = columnFilterEntries(
      columns,
      { opened: [screen('opened')], closed: [screen('closed')], code: ['101'] },
      [row],
    );
    expect(entries).toEqual([
      { header: translate('ar', 'atm.common.machineId'), picked: ['101'] },
      { header: translate('ar', 'atm.common.openTime'), picked: [`${LTR_MARK}02-11-2026 09:23`] },
      { header: translate('ar', 'atm.common.closeTime'), picked: [`${LTR_MARK}02-11-2026 15:05`] },
    ]);
    // A pick no row carries any longer stays as it was picked.
    expect(columnFilterEntries(columns, { opened: ['x'] }, [row])[0]?.picked).toEqual(['x']);
  });

  it('names the file by what it is and the day or days', () => {
    expect(statementFileName(ar, 'replenishment', { from: '2026-10-27', to: '2026-10-27' })).toBe(
      'بيان-تغذية-الماكينات-2026-10-27.xlsx',
    );
    expect(statementFileName(en, 'maintenance', { from: '2026-10-01', to: '2026-10-27' })).toBe(
      'ATM-maintenance-2026-10-01_2026-10-27.xlsx',
    );
  });
});

describe('the statement as a workbook', () => {
  // The writer STORES its parts, so the sheet's XML is plain text inside the zip.
  const xml = async (blob: Blob): Promise<string> =>
    new TextDecoder().decode(new Uint8Array(await blob.arrayBuffer()));
  const sheet = statementSheet({
    name: 'التغذيات',
    title: 'بيان تغذية ماكينات الصراف الآلي عن يوم 27',
    serialHeader: 'م',
    header: ['البنك', 'الكود'],
    lines: [
      ['SYN NBE', '101'],
      ['SYN CIB', ''],
    ],
  });

  it('puts the title in row 1, merged across the serial and every column, the table from row 3', () => {
    expect(sheet.merges).toEqual(['A1:C1']);
    expect(sheet.rightToLeft).toBe(true);
    expect(sheet.cells[0]).toEqual({
      row: 1,
      col: 1,
      value: 'بيان تغذية ماكينات الصراف الآلي عن يوم 27',
      style: 'group',
    });
    expect(sheet.cells.filter((cell) => cell.row === 3).map((cell) => cell.value)).toEqual([
      'م',
      'البنك',
      'الكود',
    ]);
    expect(sheet.cells.filter((cell) => cell.row === 5).map((cell) => cell.value)).toEqual([
      2,
      'SYN CIB',
      '',
    ]);
    expect(sheet.cells.some((cell) => cell.row === 2)).toBe(false);
  });

  it('is a sheet the shared writer writes: the title merged, right to left', async () => {
    const book = await xml(buildXlsxBook([sheet]));
    expect(book).toContain('<mergeCell ref="A1:C1"/>');
    expect(book).toContain('<sheetView rightToLeft="1"');
    expect(book).toContain('بيان تغذية ماكينات الصراف الآلي عن يوم 27');
    expect(book).toContain('<row r="3">');
    expect(book).not.toContain('<row r="2">');
  });
});
