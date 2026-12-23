// One line of the module's CSV files, and the one cell a spreadsheet must not re-read (P3 plan §8.4).
// Moved from the comparison's export before a second file needed it (P4 plan §1.4 item 7).
import { asciiDigits } from '@ecms/contracts';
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
