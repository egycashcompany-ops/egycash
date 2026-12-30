// Compliance and Risks — «القوائم السلبية», the negative lists as a table inside a folder
// (docs/12-planning/compliance-negative-lists-design.md).
//
// A folder may open on a TABLE instead of on its files. The table holds three lists, one per sheet
// of the workbook the department works from: the listed persons, the listed entities and the listed
// legal persons. Each list has its own columns, all of them text — the workbook writes a date and
// its later extensions in one cell («1/2/2018», then «مد القرار», then «3/4/2023»), and that is what
// is kept. The days inside the text are read out beside it, so a list can be filtered by day.
//
// WHO SEES A ROW (§3). The folder's list decides who opens the table, exactly as it decides who
// opens the folder's files. Each of those people enters rows and changes them, and sees the rows
// they entered and no others; only the responsible person (`complianceFile.manage`) sees every row.
import { z } from 'zod';
import { foldName } from '../common/fold-name.js';
import { foldText } from '../common/fold-text.js';
import { PaginationQuerySchema } from '../common/index.js';
import { asciiDigits } from '../common/value-objects.js';
import {
  integer,
  utf16Max,
  validBeforeTransform,
  zod3CoercedNumber,
} from '../common/zod-compat.js';

/** What a folder opens on, when it is not its files. */
export const COMPLIANCE_FOLDER_TABLES = ['negativeLists'] as const;
export type ComplianceFolderTable = (typeof COMPLIANCE_FOLDER_TABLES)[number];

/** The three lists, in the order of the workbook's sheets. */
export const COMPLIANCE_LISTS = ['persons', 'entities', 'companies'] as const;
export type ComplianceList = (typeof COMPLIANCE_LISTS)[number];

// ── The columns (§2) ────────────────────────────────────────────────────────

export const COMPLIANCE_ENTRY_FIELDS = [
  'name',
  'alias',
  'nationalId',
  'passport',
  'nationality',
  'country',
  'nameEn',
  'nameLocal',
  'registration',
  'address',
  'caseNo',
  'decisionNo',
  'publishedOn',
  'issueNo',
  'gazette',
  'updates',
] as const;
export type ComplianceEntryField = (typeof COMPLIANCE_ENTRY_FIELDS)[number];

/** Each list's columns, in the order its sheet writes them. `name` is the only one required. */
export const COMPLIANCE_LIST_FIELDS: Readonly<
  Record<ComplianceList, readonly ComplianceEntryField[]>
> = {
  persons: [
    'name',
    'alias',
    'nationalId',
    'passport',
    'nationality',
    'caseNo',
    'decisionNo',
    'publishedOn',
    'issueNo',
  ],
  entities: ['name', 'country', 'nameEn', 'nameLocal', 'caseNo', 'gazette', 'updates'],
  companies: ['name', 'registration', 'address', 'caseNo', 'gazette', 'updates'],
};

/**
 * What each column may be headed in a workbook, the workbook's own words first — the empty form a
 * person downloads is headed with those. Compared through `complianceHeadingKey`.
 */
export const COMPLIANCE_LIST_HEADINGS: Readonly<
  Record<ComplianceList, Readonly<Partial<Record<ComplianceEntryField, readonly string[]>>>>
> = {
  persons: {
    name: ['الاسم', 'الاسم بالكامل', 'اسم الشخص'],
    alias: ['اسم آخر', 'اسم الشهرة', 'الشهرة'],
    nationalId: ['الرقم القومي', 'رقم قومي'],
    passport: ['جواز السفر', 'رقم جواز السفر'],
    nationality: ['الجنسية'],
    caseNo: ['رقم القضية', 'القضية'],
    decisionNo: ['رقم قرار ادراج الارهابيين', 'رقم قرار الإدراج', 'قرار الإدراج'],
    publishedOn: ['تاريخ النشر'],
    issueNo: ['عدد النشر', 'رقم العدد', 'العدد'],
  },
  entities: {
    name: ['اسم الكيان'],
    country: ['الدولة'],
    nameEn: ['الاسم بالإنجليزية'],
    nameLocal: ['الاسم بلغة البلد / الأجنبي', 'الاسم بلغة البلد'],
    caseNo: ['رقم القضية', 'القضية'],
    gazette: ['العدد بالجريدة الرسمية', 'الجريدة الرسمية'],
    updates: ['التحديثات'],
  },
  companies: {
    name: ['اسم الشخص الاعتباري', 'اسم الشركة'],
    registration: ['رقم السجل التجاري / مشهرة برقم', 'رقم السجل التجاري', 'السجل التجاري'],
    address: ['المقر', 'العنوان'],
    caseNo: ['رقم القضية', 'القضية'],
    gazette: ['العدد بالجريدة الرسمية', 'الجريدة الرسمية'],
    updates: ['التحديثات'],
  },
};

/** The sheet names of the workbook, which the empty form repeats. A sheet is known by its columns. */
export const COMPLIANCE_LIST_SHEET_NAMES: Readonly<Record<ComplianceList, string>> = {
  persons: 'الإرهابيين',
  entities: 'الكيانات الإرهابية',
  companies: 'الشخصيات الاعتبارية',
};

/** A text with nothing in brackets, however deep; one never closed runs to the end. */
const outsideBrackets = (text: string): string => {
  let depth = 0;
  let kept = '';
  for (const mark of text) {
    if (mark === '(') depth += 1;
    else if (mark === ')') depth = Math.max(0, depth - 1);
    else if (depth === 0) kept += mark;
  }
  return kept;
};

/** A heading as it is compared: its letters and digits, folded, with nothing in brackets. */
export const complianceHeadingKey = (heading: string): string =>
  foldName(outsideBrackets(heading)).replace(/[^\p{L}\p{N}]/gu, '');

/** The columns whose text a person writes at length; every other one is a line or a few. */
const LONG_FIELDS: ReadonlySet<ComplianceEntryField> = new Set(['updates', 'gazette']);

export const complianceFieldMax = (field: ComplianceEntryField): number =>
  LONG_FIELDS.has(field) ? 10_000 : 500;

/** The columns that say days: publishing, and every extension since. */
export const COMPLIANCE_DATED_FIELDS: readonly ComplianceEntryField[] = [
  'publishedOn',
  'gazette',
  'updates',
];

// ── The text of a cell ──────────────────────────────────────────────────────

/** The marks a text copied out of a document carries unseen; they are no part of it. */
const UNSEEN_MARKS = /[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/gu;

/** A cell's text as it is kept: no unseen marks, one space between words, no empty lines. */
export const tidyComplianceText = (text: string): string =>
  text
    .replace(UNSEEN_MARKS, '')
    .split(/\r\n|\r|\n/)
    .map((line) => line.split(/\s+/u).filter(Boolean).join(' '))
    .filter((line) => line !== '')
    .join('\n');

/** The months as Egypt names them, folded as `foldName` folds; «يونيو» and «يونيه» are one. */
const MONTH_NUMBER: ReadonlyMap<string, number> = new Map([
  ['يناير', 1],
  ['فبراير', 2],
  ['مارس', 3],
  ['ابريل', 4],
  ['مايو', 5],
  ['يونيو', 6],
  ['يونيه', 6],
  ['يوليو', 7],
  ['يوليه', 7],
  ['اغسطس', 8],
  ['سبتمبر', 9],
  ['اكتوبر', 10],
  ['نوفمبر', 11],
  ['ديسمبر', 12],
]);

const isoDay = (year: number, month: number, day: number): string | null => {
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const at = new Date(Date.UTC(year, month - 1, day));
  // The 31st of a month of thirty days rolls into the next one: no calendar has it.
  return at.getUTCMonth() === month - 1 ? at.toISOString().slice(0, 10) : null;
};

/**
 * Figures joined by marks: «1/2/2018 - 3/4/2023» is one run of six. It begins where a figure does, or
 * a long row of digits would be read again from each of them.
 */
const FIGURES = /(?<!\d)\d+(?: ?[/\-.] ?\d+)+/g;
const JOINT = / ?[/\-.] ?/g;

const isYear = (figure: string | undefined): boolean => /^\d{4}$/.test(figure ?? '');
const isShort = (figure: string | undefined): boolean => /^\d{1,2}$/.test(figure ?? '');

/**
 * The days one run of figures writes, in either order. It is read from its start and a figure read
 * as part of one day is no part of another, so that in «1/2/2018 - 3/4/2023» the year of the first
 * is not the start of a third.
 *
 * What a year stands for is told by what joins it. A day with its year first has one mark
 * throughout; where the mark goes on to another year, or is spaced one way and then the other, the
 * first year is something else's — «لسنة 2018 - 29-11-2018», «48/2018/29/11/2018». A day first may
 * mix its marks, unless the year they lead to starts a day of its own: «5/2 - 2018/11/29».
 */
const daysInRun = (run: string): string[] => {
  const figures = run.split(JOINT);
  const joints = run.match(JOINT) ?? [];
  const mark = (at: number): string => (joints[at] ?? '').trim();
  const day = (year: number, month: number, of: number): string | null =>
    isoDay(Number(figures[year]), Number(figures[month]), Number(figures[of]));

  const yearFirst = (at: number): string | null => {
    const [year, month, of, next, after, last] = figures.slice(at, at + 6);
    if (!isYear(year) || !isShort(month) || !isShort(of) || mark(at) !== mark(at + 1)) return null;
    const even = joints[at] === joints[at + 1];
    const goesOn = even ? joints[at + 2] === joints[at] : mark(at + 2) === mark(at);
    const nextIsADay =
      even &&
      isShort(after) &&
      isShort(last) &&
      joints[at + 3] === joints[at] &&
      joints[at + 4] === joints[at] &&
      day(at + 3, at + 4, at + 5) !== null;
    return isYear(next) && goesOn && !nextIsADay ? null : day(at, at + 1, at + 2);
  };
  const dayFirst = (at: number): string | null => {
    if (!isShort(figures[at]) || !isShort(figures[at + 1]) || !isYear(figures[at + 2])) return null;
    const mixed = mark(at) !== mark(at + 1);
    return mixed && yearFirst(at + 2) !== null ? null : day(at + 2, at + 1, at);
  };

  const days: string[] = [];
  for (let at = 0; at + 2 < figures.length; at += 1) {
    const found = yearFirst(at) ?? dayFirst(at);
    if (found === null) continue;
    days.push(found);
    at += 2;
  }
  return days;
};

/**
 * The days a text names, as `yyyy-mm-dd`, each once, earliest first: «1/2/2018», «1-2-2018»,
 * «2018/2/1», «1 فبراير 2018» and «١ فبراير ٢٠١٨». A day no calendar has is not one.
 */
export const complianceDaysIn = (text: string | null | undefined): string[] => {
  if (text === null || text === undefined || text === '') return [];
  const plain = asciiDigits(text)
    .replace(UNSEEN_MARKS, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه');
  const days = new Set((plain.match(FIGURES) ?? []).flatMap(daysInRun));
  const named = /(?<!\d)(\d{1,2}) ?([ء-ي]{4,7}) ?(\d{4})(?!\d)/g;
  for (const [, d = '', month = '', y = ''] of plain.matchAll(named)) {
    const iso = isoDay(Number(y), MONTH_NUMBER.get(month) ?? 0, Number(d));
    if (iso !== null) days.add(iso);
  }
  return [...days].sort();
};

// ── A row's values ──────────────────────────────────────────────────────────

/** A row's cells: a column absent, or null, is an empty cell. */
export type ComplianceEntryValues = {
  [Field in ComplianceEntryField]?: string | null | undefined;
};

/** One value as two spellings of it are compared — a filter's choice, and a part of a row's key. */
export const complianceValueKey = (value: string | null | undefined): string =>
  foldName(asciiDigits(value ?? ''));

/** Whether a cell names anything: a dash, or a row of stars, in the name's place is no name. */
export const complianceNames = (value: string | null | undefined): boolean =>
  /[\p{L}\p{N}]/u.test(complianceValueKey(value));

/**
 * What makes two rows of a list one: a person's name, national number and case — the workbook lists
 * a person once per case — and an entity's or a legal person's name. The same workbook, or a newer
 * one, uploaded again therefore updates the rows it finds and repeats none.
 */
export const complianceEntryKey = (list: ComplianceList, values: ComplianceEntryValues): string =>
  list === 'persons'
    ? [values.name, values.nationalId, values.caseNo].map(complianceValueKey).join('|')
    : complianceValueKey(values.name);

/**
 * A text folded for searching. A letter drawn out («محـمد»), or two written as one sign («ﻻ»), is
 * undone first, as the row's key undoes it: a name on the list is found however it was typeset.
 */
const foldSearched = (text: string): string =>
  foldText(
    text
      .normalize('NFKC')
      .replace(/\u0640/g, '')
      .replace(/\s+/g, ' '),
  );

/**
 * A row's text as it is searched: every cell folded, its spaces taken out, a bar between cells. With
 * the spaces out, «عبد الرحمن» and «عبدالرحمن» are one name.
 */
export const complianceSearchText = (list: ComplianceList, values: ComplianceEntryValues): string =>
  COMPLIANCE_LIST_FIELDS[list]
    .map((field) => foldSearched(values[field] ?? '').replace(/ /g, ''))
    .filter((text) => text !== '')
    .join('|');

/** The words of a search, each folded as `complianceSearchText` folds a cell; a row holds them all. */
export const complianceSearchWords = (typed: string): string[] =>
  foldSearched(typed)
    .split(' ')
    .filter((word) => word !== '');

/** Why a row's cells cannot be saved, if they cannot — the form and the server ask the same. */
export type ComplianceEntryProblem = 'required' | 'notInList' | 'noDay';

/**
 * What is wrong with the cells a person typed: a column the list does not have, no name, or a
 * publishing date with no day in it, which no filter by day would ever find. `partial` is an edit,
 * which names only the cells that changed.
 */
export const complianceEntryProblems = (
  list: ComplianceList,
  values: ComplianceEntryValues,
  partial = false,
): { field: ComplianceEntryField; problem: ComplianceEntryProblem }[] => {
  const problems: { field: ComplianceEntryField; problem: ComplianceEntryProblem }[] = [];
  for (const field of COMPLIANCE_ENTRY_FIELDS) {
    if (values[field] !== undefined && !COMPLIANCE_LIST_FIELDS[list].includes(field)) {
      problems.push({ field, problem: 'notInList' });
    }
  }
  if (!(partial && values.name === undefined) && !complianceNames(values.name)) {
    problems.push({ field: 'name', problem: 'required' });
  }
  const published = tidyComplianceText(values.publishedOn ?? '');
  if (published !== '' && complianceDaysIn(published).length === 0) {
    problems.push({ field: 'publishedOn', problem: 'noDay' });
  }
  return problems;
};

/** One typed cell: tidied as it is kept, and an empty one is null. */
const cell = (field: ComplianceEntryField) =>
  z
    .string()
    .check(utf16Max(complianceFieldMax(field)), validBeforeTransform())
    .transform((text): string | null => tidyComplianceText(text) || null)
    .nullable()
    .optional();

const ComplianceEntryValuesSchema = z
  .object(
    Object.fromEntries(COMPLIANCE_ENTRY_FIELDS.map((field) => [field, cell(field)])) as Record<
      ComplianceEntryField,
      ReturnType<typeof cell>
    >,
  )
  .strict();

const list = z.enum(COMPLIANCE_LISTS);
const version = zod3CoercedNumber().check(integer()).min(0);

/** A new row. What `complianceEntryProblems` finds in it is refused by the service, per cell. */
export const CreateComplianceEntrySchema = z
  .object({ list, values: ComplianceEntryValuesSchema })
  .strict();
export type CreateComplianceEntry = z.infer<typeof CreateComplianceEntrySchema>;

/** The cells that changed, under the version the person saw. The list a row is in never changes. */
export const UpdateComplianceEntrySchema = z
  .object({ values: ComplianceEntryValuesSchema, version })
  .strict()
  .refine((body) => Object.values(body.values).some((value) => value !== undefined), {
    message: 'nothing to change',
  });
export type UpdateComplianceEntry = z.infer<typeof UpdateComplianceEntrySchema>;

// ── Reading (§5) ────────────────────────────────────────────────────────────

/** Who entered a row: one of the folder's people. */
export interface ComplianceEntryOwnerDto {
  employeeId: string;
  /** The name HR keeps; null once the record is gone. */
  name: string | null;
}

export interface ComplianceEntryDto {
  id: string;
  folderId: string;
  list: ComplianceList;
  /** The list's own columns, each with its text or null. */
  values: ComplianceEntryValues;
  /**
   * Who entered it, told to the responsible person only. Null for a row of the department's own —
   * entered or uploaded by the responsible person — and always null to anyone else, whose rows are
   * all their own.
   */
  owner: ComplianceEntryOwnerDto | null;
  createdAt: string;
  updatedAt: string;
  version: number;
}

/** `?owner=` for the rows the responsible person entered or uploaded. */
export const COMPLIANCE_DEPARTMENT_OWNER = 'department';

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
/** A choice is a folded value (`complianceValueKey`), as `ComplianceEntryOptionsDto` names it. */
const choice = z.string().min(1).check(utf16Max(2_000)).optional();

const entryFilters = {
  list,
  search: z.string().trim().check(utf16Max(200)).optional(),
  nationality: choice,
  country: choice,
  caseNo: choice,
  decisionNo: choice,
  /** Rows with a day — published, or extended — on or after `from` and on or before `to`. */
  from: day.optional(),
  to: day.optional(),
  /** The responsible person's filter: one person's rows, or the department's own. */
  owner: z
    .string()
    .regex(/^(?:department|[0-9a-fA-F]{24})$/)
    .optional(),
};

/** The columns whose distinct values a list is filtered by. */
export const COMPLIANCE_CHOICE_FIELDS = ['nationality', 'country', 'caseNo', 'decisionNo'] as const;
export type ComplianceChoiceField = (typeof COMPLIANCE_CHOICE_FIELDS)[number];

export const COMPLIANCE_ENTRY_SORTS = ['name', 'day', 'createdAt'] as const;
export type ComplianceEntrySort = (typeof COMPLIANCE_ENTRY_SORTS)[number];

const sorting = {
  sortBy: z.enum(COMPLIANCE_ENTRY_SORTS).default('name'),
  sortDir: z.enum(['asc', 'desc']).default('asc'),
};

export const ListComplianceEntriesQuerySchema = PaginationQuerySchema.extend({
  ...entryFilters,
  ...sorting,
}).strict();
export type ListComplianceEntriesQuery = z.infer<typeof ListComplianceEntriesQuerySchema>;

/** The same filters with no page: everything they find, for the printed list. */
export const PrintComplianceEntriesQuerySchema = z.object({ ...entryFilters, ...sorting }).strict();
export type PrintComplianceEntriesQuery = z.infer<typeof PrintComplianceEntriesQuerySchema>;

/** The most rows one printed list carries. */
export const COMPLIANCE_PRINT_ROWS = 10_000;

export interface CompliancePrintDto {
  items: ComplianceEntryDto[];
  /** How many the filters find: more than `items` holds only past `COMPLIANCE_PRINT_ROWS`. */
  total: number;
}

export const ComplianceEntryOptionsQuerySchema = z.object({ list }).strict();
export type ComplianceEntryOptionsQuery = z.infer<typeof ComplianceEntryOptionsQuerySchema>;

/** One value a filter offers: two spellings of one value are one choice. */
export interface ComplianceEntryOptionDto {
  key: string;
  label: string;
}

/** What the filters of one list offer, read from the rows the caller sees. */
export interface ComplianceEntryOptionsDto {
  choices: Record<ComplianceChoiceField, ComplianceEntryOptionDto[]>;
  /** The people who entered rows; empty to anyone but the responsible person. */
  owners: ComplianceEntryOwnerDto[];
}

// ── Bulk upload (§6) ────────────────────────────────────────────────────────

/** The largest workbook a bulk upload takes, and the most rows of one sheet it reads. */
export const COMPLIANCE_IMPORT_MAX_MB = 20;
export const COMPLIANCE_IMPORT_ROWS = 20_000;

/**
 * The text fields beside the workbook. `apply` writes; without it the answer says what would be
 * written. `removeMissing` also takes out the rows a list had and its sheet no longer has — the
 * responsible person's choice alone, as deleting a row is.
 */
export const ImportComplianceEntriesSchema = z
  .object({
    apply: z.enum(['true', 'false']).default('false'),
    removeMissing: z.enum(['true', 'false']).default('false'),
  })
  .strict();
export type ImportComplianceEntries = z.infer<typeof ImportComplianceEntriesSchema>;

export const COMPLIANCE_IMPORT_PROBLEMS = [
  'noName',
  'repeated',
  'tooLong',
  'madeDate',
  'noDay',
] as const;
export type ComplianceImportProblem = (typeof COMPLIANCE_IMPORT_PROBLEMS)[number];

/**
 * A row to look at, by its number in the sheet. All but `noDay` are left out; that one is kept, but
 * no filter by day finds it.
 */
export interface ComplianceImportProblemDto {
  sheet: string;
  row: number;
  problem: ComplianceImportProblem;
}

export interface ComplianceImportListDto {
  list: ComplianceList;
  /** The sheets it was read from — one, unless the workbook writes a list on two. */
  sheets: string[];
  /** Rows read, empty ones aside. */
  rows: number;
  added: number;
  updated: number;
  unchanged: number;
  /** Rows left out: no name, repeated in the workbook, a cell too long, or a number made a date. */
  leftOut: number;
  /** Rows the table has that the workbook does not; taken out only when `removeMissing` asked. */
  missing: number;
}

/** A column by its letter in the sheet, and what heads it — nothing, for one with no heading. */
export interface ComplianceImportColumnDto {
  sheet: string;
  column: string;
  heading: string;
}

export interface ComplianceImportReportDto {
  mode: 'preview' | 'applied';
  removedMissing: boolean;
  /** One line per list the workbook holds, in the table's order. */
  lists: ComplianceImportListDto[];
  /** Visible sheets whose columns are none of the three lists'. */
  unknownSheets: string[];
  /** Columns that hold text and are none of their list's: what they say is not read. */
  unknownColumns: ComplianceImportColumnDto[];
  /** The first `COMPLIANCE_IMPORT_PROBLEMS_SHOWN`; `problemCount` is all of them. */
  problems: ComplianceImportProblemDto[];
  problemCount: number;
}

export const COMPLIANCE_IMPORT_PROBLEMS_SHOWN = 100;
