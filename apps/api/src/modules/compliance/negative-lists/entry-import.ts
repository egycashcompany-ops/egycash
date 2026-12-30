// A workbook read as the negative lists (compliance-negative-lists-design.md §6). Two pure steps:
//
//   * READ — each visible sheet is one of the three lists, told by its column headings and never by
//     its name or its place, so a sheet renamed or moved is still read. The headings are looked for
//     in the first rows, since a sheet may open with a title;
//   * PLAN — each row is set against the rows the list already has: new, changed, unchanged, or
//     left out with the reason.
//
// Nothing here writes. The preview shows the plan; the same workbook sent again to apply is planned
// again against the rows as they then stand.
import {
  COMPLIANCE_DATED_FIELDS,
  COMPLIANCE_IMPORT_ROWS,
  COMPLIANCE_LISTS,
  COMPLIANCE_LIST_FIELDS,
  COMPLIANCE_LIST_HEADINGS,
  ErrorCodes,
  complianceDaysIn,
  complianceEntryKey,
  complianceFieldMax,
  complianceHeadingKey,
  complianceNames,
  complianceValueKey,
  tidyComplianceText,
  type ComplianceEntryField,
  type ComplianceEntryValues,
  type ComplianceImportColumnDto,
  type ComplianceImportProblem,
  type ComplianceImportProblemDto,
  type ComplianceList,
} from '@ecms/contracts';
import { AppError } from '../../../shared/errors';
import { readWorkbook, type WorkbookSheet } from '../documents/preview';
import { type StoredRow } from './entry.repository';

/** The headings stand in one of the first rows; below that a sheet is not one of the lists. */
const HEADING_ROWS = 10;
/** A name and at least one more column of the list: «الاسم» alone heads many a sheet. */
const COLUMNS_NEEDED = 2;

/** The most Excel itself keeps in one cell: past it a text was never whole, and is not kept as if. */
const EXCEL_CELL_CHARS = 32_767;
/** A heading is a few words; an essay in a heading's place is not compared with them. */
const HEADING_CHARS = 300;

/**
 * Several times the department's workbook (four thousand rows: 1.4 MB of sheet, 0.4 million
 * characters), and no more: a sheet is parsed in one go, and nothing else is answered meanwhile.
 */
const LIMITS = {
  sheets: 20,
  rows: COMPLIANCE_IMPORT_ROWS,
  columns: 60,
  cellChars: EXCEL_CELL_CHARS,
  characters: 8_000_000,
  partBytes: 12 * 1024 * 1024,
  sheetsBytes: 24 * 1024 * 1024,
} as const;
const DEADLINE_MS = 15_000;

export interface SheetRow {
  sheet: string;
  /** The row's number in the sheet, as Excel shows it. */
  row: number;
  values: ComplianceEntryValues;
  /** A cell of it is longer than the reader reads, so its text here is not all of it. */
  cut?: true;
  /**
   * The cells of it that say no day and hold a real date: Excel's reading of a number typed as the
   * lists write it («8-2017»), and what was typed is no longer in the workbook.
   */
  madeDates?: readonly ComplianceEntryField[];
}

export interface SheetList {
  list: ComplianceList;
  sheets: string[];
  rows: SheetRow[];
}

/** 422 — the workbook cannot be read as the lists; nothing was written. */
export const workbookRefused = (code: 'unreadable' | 'noList' | 'tooLarge'): AppError =>
  new AppError(
    ErrorCodes.COMPLIANCE_IMPORT_UNREADABLE,
    422,
    'the workbook could not be read as the negative lists',
    { details: [{ field: 'file', code, message: code }] },
  );

const HEADINGS: ReadonlyMap<ComplianceList, ReadonlyMap<string, ComplianceEntryField>> = new Map(
  COMPLIANCE_LISTS.map((list) => [
    list,
    new Map(
      COMPLIANCE_LIST_FIELDS[list].flatMap((field) =>
        (COMPLIANCE_LIST_HEADINGS[list][field] ?? []).map(
          (heading) => [complianceHeadingKey(heading), field] as const,
        ),
      ),
    ),
  ]),
);

/** What heads the running number every sheet starts with; the table numbers nothing. */
const SERIAL_HEADINGS: ReadonlySet<string> = new Set(
  ['م', 'مسلسل', 'المسلسل', 'رقم مسلسل', 'الرقم المسلسل', 'ت'].map(complianceHeadingKey),
);

/** The list a row of headings belongs to and which column each of its fields is in, or null. */
export const listOfHeadings = (
  cells: readonly string[],
): { list: ComplianceList; columns: Map<ComplianceEntryField, number> } | null => {
  let best: { list: ComplianceList; columns: Map<ComplianceEntryField, number> } | null = null;
  for (const [list, headings] of HEADINGS) {
    const columns = new Map<ComplianceEntryField, number>();
    cells.forEach((text, column) => {
      if (text.length > HEADING_CHARS) return;
      // The workbook writes a note under some headings («ترجمة غير رسمية»), on a line of its own.
      const field =
        headings.get(complianceHeadingKey(text)) ??
        headings.get(complianceHeadingKey(text.trim().split('\n')[0] ?? ''));
      if (field !== undefined && !columns.has(field)) columns.set(field, column);
    });
    if (!columns.has('name') || columns.size < COLUMNS_NEEDED) continue;
    if (best === null || columns.size > best.columns.size) best = { list, columns };
  }
  return best;
};

/**
 * A real date cell as the lists write a day: the day first, and no time. It is read as `yyyy-mm-dd`,
 * with the time after it when it carries one.
 */
const dayFirst = (text: string): string => {
  const real = /^(\d{4})-(\d{2})-(\d{2})(?: |$)/.exec(text);
  return real === null ? text : `${Number(real[3])}/${Number(real[2])}/${real[1]}`;
};

/** The rows under one sheet's headings; a row with nothing in any of the list's columns is none. */
const rowsUnder = (
  { name: sheet, rows: grid, dates }: WorkbookSheet,
  headingRow: number,
  columns: ReadonlyMap<ComplianceEntryField, number>,
): SheetRow[] => {
  const rows: SheetRow[] = [];
  for (let index = headingRow + 1; index < grid.length; index += 1) {
    const values: ComplianceEntryValues = {};
    let filled = false;
    let cut = false;
    const madeDates: ComplianceEntryField[] = [];
    for (const [field, column] of columns) {
      const read = grid[index]?.[column] ?? '';
      const date = dates.get(index)?.has(column) === true;
      const text = date ? dayFirst(read) : tidyComplianceText(read);
      values[field] = text === '' ? null : text;
      filled ||= text !== '';
      cut ||= read.length > EXCEL_CELL_CHARS;
      if (date && !COMPLIANCE_DATED_FIELDS.includes(field)) madeDates.push(field);
    }
    if (filled) {
      rows.push({
        sheet,
        row: index + 1,
        values,
        ...(cut ? { cut } : {}),
        ...(madeDates.length > 0 ? { madeDates } : {}),
      });
    }
  }
  return rows;
};

/** 0 → «A», 27 → «AB»: a column as Excel names it. */
const columnLetters = (index: number): string => {
  let letters = '';
  for (let left = index; left >= 0; left = Math.floor(left / 26) - 1) {
    letters = String.fromCharCode(65 + (left % 26)) + letters;
  }
  return letters;
};

/** The columns under a list's headings that hold text and that nothing reads. */
const unreadColumns = (
  sheet: string,
  grid: readonly (readonly string[])[],
  headingRow: number,
  columns: ReadonlyMap<ComplianceEntryField, number>,
): ComplianceImportColumnDto[] => {
  const read = new Set(columns.values());
  const headings = grid[headingRow] ?? [];
  const holding = new Set<number>();
  for (const line of grid.slice(headingRow + 1)) {
    line.forEach((text, column) => {
      if (!read.has(column) && text.trim() !== '') holding.add(column);
    });
  }
  return [...holding]
    .sort((a, b) => a - b)
    .filter((column) => !SERIAL_HEADINGS.has(complianceHeadingKey(headings[column] ?? '')))
    .map((column) => ({
      sheet,
      column: columnLetters(column),
      heading: tidyComplianceText(headings[column] ?? '')
        .replace(/\n/g, ' ')
        .slice(0, 100),
    }));
};

export interface ListsRead {
  lists: SheetList[];
  unknownSheets: string[];
  unknownColumns: ComplianceImportColumnDto[];
}

/** The lists a workbook holds, and what of it is none of them: whole sheets, and columns. */
export const readLists = async (buffer: Buffer): Promise<ListsRead> => {
  const workbook = await readWorkbook(buffer, LIMITS, Date.now() + DEADLINE_MS);
  if (workbook === null) throw workbookRefused('unreadable');
  // Half a workbook is not read: a list cut short would look like rows taken out of it.
  if (workbook.truncated) throw workbookRefused('tooLarge');

  const found = new Map<ComplianceList, SheetList>();
  const unknownSheets: string[] = [];
  const unknownColumns: ComplianceImportColumnDto[] = [];
  for (const read of workbook.sheets) {
    const { name, rows: grid } = read;
    let headingRow = -1;
    let known: ReturnType<typeof listOfHeadings> = null;
    for (let index = 0; index < Math.min(HEADING_ROWS, grid.length) && known === null; index += 1) {
      known = listOfHeadings(grid[index] ?? []);
      headingRow = index;
    }
    if (known === null) {
      if (grid.length > 0) unknownSheets.push(name);
      continue;
    }
    const entry = found.get(known.list) ?? { list: known.list, sheets: [], rows: [] };
    entry.sheets.push(name);
    // `concat`, not a spread: a list of twenty thousand rows is too many arguments for one call.
    entry.rows = entry.rows.concat(rowsUnder(read, headingRow, known.columns));
    unknownColumns.push(...unreadColumns(name, grid, headingRow, known.columns));
    found.set(known.list, entry);
  }
  if (found.size === 0) throw workbookRefused('noList');
  return {
    lists: COMPLIANCE_LISTS.flatMap((list) => found.get(list) ?? []),
    unknownSheets,
    unknownColumns,
  };
};

export interface ListPlan {
  adds: ComplianceEntryValues[];
  updates: { row: StoredRow; values: ComplianceEntryValues }[];
  unchanged: number;
  leftOut: number;
  /** The rows the list has that the workbook does not. */
  missing: StoredRow[];
  problems: ComplianceImportProblemDto[];
}

/** The cell of each list that says when it was published. */
const publishedIn = (list: ComplianceList): ComplianceEntryField =>
  list === 'persons' ? 'publishedOn' : 'gazette';

/**
 * One list of the workbook against the list's rows. A cell left empty in the workbook, or a column it
 * does not have, leaves what the table has: an upload corrects and completes, and only a person
 * clears a cell. A name stored twice — its first day let two people enter one (`ownerEmployeeId`) —
 * is corrected in both places, or the list would say two things of one person.
 */
export const planList = (from: SheetList, stored: readonly StoredRow[]): ListPlan => {
  const { list } = from;
  const byKey = new Map<string, StoredRow[]>();
  for (const row of stored) byKey.set(row.key, [...(byKey.get(row.key) ?? []), row]);
  const seen = new Set<string>();
  // Rows left out before they could be told from the stored ones: by their names — and one whose name
  // itself is gone could be any of them.
  const unsure = new Set<string>();
  let nameless = false;
  const plan: ListPlan = {
    adds: [],
    updates: [],
    unchanged: 0,
    leftOut: 0,
    missing: [],
    problems: [],
  };
  for (const { sheet, row, values, cut, madeDates = [] } of from.rows) {
    const say = (problem: ComplianceImportProblem): void => {
      plan.problems.push({ sheet, row, problem });
    };
    const leaveOut = (problem: ComplianceImportProblem): void => {
      plan.leftOut += 1;
      say(problem);
    };
    if (!complianceNames(values.name)) {
      leaveOut('noName');
      continue;
    }
    if (madeDates.length > 0) {
      nameless ||= madeDates.includes('name');
      unsure.add(complianceValueKey(values.name));
      leaveOut('madeDate');
      continue;
    }
    const key = complianceEntryKey(list, values);
    if (seen.has(key)) {
      leaveOut('repeated');
      continue;
    }
    seen.add(key);
    const cells = Object.entries(values) as [ComplianceEntryField, string | null][];
    if (
      cut === true ||
      cells.some(([field, text]) => (text ?? '').length > complianceFieldMax(field))
    ) {
      leaveOut('tooLong');
      continue;
    }
    const published = values[publishedIn(list)] ?? null;
    if (published !== null && complianceDaysIn(published).length === 0) say('noDay');

    const before = byKey.get(key);
    if (before === undefined) {
      plan.adds.push(values);
      continue;
    }
    const updates = before.flatMap((stands) => {
      const changed = cells.filter(
        ([field, text]) => text !== null && text !== (stands.values[field] ?? null),
      );
      return changed.length === 0
        ? []
        : [{ row: stands, values: { ...stands.values, ...Object.fromEntries(changed) } }];
    });
    if (updates.length === 0) plan.unchanged += 1;
    plan.updates.push(...updates);
  }
  plan.missing = nameless
    ? []
    : stored.filter(
        (row) => !seen.has(row.key) && !unsure.has(complianceValueKey(row.values.name)),
      );
  return plan;
};
