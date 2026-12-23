// What a cell goes through on its way into a server's CSV file, written once for every export: the
// formula guard first, then the escaping.

/**
 * A cell that starts with `= + - @ TAB CR LF` is prefixed with `'` so a spreadsheet shows it as text
 * and never runs it as a formula — except a lone `-` and a plain number (`-5` is a value, not a
 * formula).
 */
export const guardCsvFormula = (value: string): string => {
  if (value === '' || value === '-') return value;
  if (!/^[=+\-@\t\r\n]/.test(value)) return value;
  if (/^[+-]?\d+(\.\d+)?$/.test(value)) return value;
  return `'${value}`;
};

/** One field: quoted, its quotes doubled, when it holds a comma, a quote or a line break. */
export const csvEscape = (value: unknown): string => {
  const s = value === null || value === undefined ? '' : String(value);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
