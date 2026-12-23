// What a cell goes through on its way into a server's CSV file, written once for every export: the
// formula guard first, then the escaping.
//
// A SPREADSHEET DOES NOT ALWAYS SPLIT ON THE COMMA. Excel splits on the list separator its Windows
// names, a semicolon in many locales, and LibreOffice offers the comma, the semicolon and the tab
// together. So text that holds a semicolon or a tab is quoted, which keeps it in its cell wherever
// the comma splits too. Where the semicolon alone does, the quotes are not seen and the text is cut
// at each semicolon and line break, so whatever could begin a cell there is guarded as well.

/**
 * `'` goes before `= + - @ TAB CR LF` at the start of a cell, and before `= + - @` after a semicolon,
 * a tab or a line break inside it (the escaping's own quotes may stand between), so a spreadsheet
 * shows it as text and never runs it as a formula — except a lone `-` and a plain number (`-5` is a
 * value, not a formula).
 */
export const guardCsvFormula = (value: string): string => {
  if (value === '-' || /^[+-]?\d+(\.\d+)?$/.test(value)) return value;
  return value.replace(/^[=+\-@\t\r\n]|(?<=[;\t\r\n])"*[=+\-@]/g, "'$&");
};

/** One field: quoted, its quotes doubled, when it holds a comma, `;`, a tab, a quote or a line break. */
export const csvEscape = (value: unknown): string => {
  const s = value === null || value === undefined ? '' : String(value);
  return /[",;\t\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
