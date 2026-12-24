// One line of the module's CSV files, and the one cell a spreadsheet must not re-read (P3 plan §8.4).
// Moved from the comparison's export before a second file needed it (P4 plan §1.4 item 7), and the
// columns' shape with it once the orders' file did (P4.7).
import { asciiDigits, fromMinorUnits, type Locale } from '@ecms/contracts';
import { csvEscape, guardCsvFormula } from '../../../shared/utils/csv';

/**
 * Text that a spreadsheet would turn into a date, a time or another number: digits and their marks
 * alone, `1/2`, `10:30`, `50%`, `0105`, or `(1)`, which it takes for -1; and `1E5`. Arabic digits count
 * as the Latin ones do, since a reader whose spreadsheet is in Arabic has «١/٢» read as a date too. A
 * plain number is read as the number it is, up to the fifteen digits a spreadsheet keeps.
 */
const retyped = (text: string): boolean => {
  const digits = asciiDigits(text);
  if (/^\d[\d.]*e[+-]?\d+$/i.test(digits)) return true;
  return /^[( ]*\d[\d ,./:%()-]*$/.test(digits) && !/^(0|[1-9]\d{0,14})(\.\d+)?$/.test(digits);
};

/** What a person typed, kept as the text they typed. */
export const typedCell = (text: string): string => (retyped(text) ? `'${text}` : text);

/** One line: every cell past the formula guard, then the escaping. */
export const csvLine = (cells: readonly string[]): string =>
  `${cells.map((cell) => csvEscape(guardCsvFormula(cell))).join(',')}\n`;

/** A column of a file: its heading in the reader's language, and its cell of one row. */
export interface CsvColumn<Row> {
  ar: string;
  en: string;
  /** Free text, which stays text: see `typedCell`. */
  typed?: true;
  cell: (row: Row, locale: Locale) => string;
}

/** An amount in pounds, its two decimals always written. */
export const pounds = (minor: number): string => fromMinorUnits(minor).toFixed(2);

/** The headings, behind the mark Excel reads the Arabic by. */
export const csvHeader = <Row>(columns: readonly CsvColumn<Row>[], locale: Locale): string =>
  `\uFEFF${csvLine(columns.map((column) => column[locale]))}`;

/** One row, cell by cell. */
export const csvRow = <Row>(columns: readonly CsvColumn<Row>[], row: Row, locale: Locale): string =>
  csvLine(
    columns.map(({ typed, cell }) => {
      const text = cell(row, locale);
      return typed === true ? typedCell(text) : text;
    }),
  );
