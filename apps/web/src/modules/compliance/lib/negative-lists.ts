// The negative lists' pure rules, so a spec reaches them without a browser.
import {
  COMPLIANCE_ENTRY_SORTS,
  COMPLIANCE_LISTS,
  COMPLIANCE_LIST_FIELDS,
  COMPLIANCE_LIST_HEADINGS,
  COMPLIANCE_LIST_SHEET_NAMES,
  tidyComplianceText,
  type ComplianceChoiceField,
  type ComplianceEntryField,
  type ComplianceEntrySort,
  type ComplianceEntryValues,
  type ComplianceList,
} from '@ecms/contracts';
import { type XlsxSheet } from '../../../shared/lib/xlsx-writer';

/** What a list is read by: its filters and its order — the page's and the printed list's alike. */
export interface EntryFilters {
  list: ComplianceList;
  search?: string | undefined;
  nationality?: string | undefined;
  country?: string | undefined;
  caseNo?: string | undefined;
  decisionNo?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
  owner?: string | undefined;
  sortBy: ComplianceEntrySort;
  sortDir: 'asc' | 'desc';
}

/** Each filter by a column's value, and the name it has in the address. */
export const CHOICE_PARAM: Readonly<Record<ComplianceChoiceField, string>> = {
  nationality: 'nat',
  country: 'country',
  caseNo: 'case',
  decisionNo: 'decision',
};

/**
 * What takes every filter off the address: the «clear» button's, and a change of list's. The browser
 * remembers none of them (`REMEMBERED_FILTERS`), so nothing else would — and a case chosen on one
 * list would go on emptying the next, where a reader could take it that nobody is listed.
 */
export const NO_FILTERS: Readonly<Record<string, null>> = Object.fromEntries(
  ['q', ...Object.values(CHOICE_PARAM), 'from', 'to', 'owner'].map((name) => [name, null]),
);

/** The list the address names; the persons', the workbook's first sheet, when it names none. */
export const listNamed = (tab: string | null): ComplianceList =>
  COMPLIANCE_LISTS.find((list) => list === tab) ?? 'persons';

const orderInAddress = (sp: URLSearchParams): Pick<EntryFilters, 'sortBy' | 'sortDir'> => {
  const [by, dir] = (sp.get('sort') ?? '').split(':');
  return {
    sortBy: COMPLIANCE_ENTRY_SORTS.find((sort) => sort === by) ?? 'name',
    sortDir: dir === 'desc' ? 'desc' : 'asc',
  };
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * What the address asks. A choice of another list's column asks nothing, and neither does a day
 * typed into the address that is not one: the server would refuse the read, and the reader would
 * meet an error instead of the list.
 */
export const filtersInAddress = (sp: URLSearchParams): EntryFilters => {
  const list = listNamed(sp.get('tab'));
  const said = (name: string): string | undefined => sp.get(name) || undefined;
  const choice = (field: ComplianceChoiceField): string | undefined =>
    COMPLIANCE_LIST_FIELDS[list].includes(field) ? said(CHOICE_PARAM[field]) : undefined;
  const day = (name: string): string | undefined =>
    DAY.test(sp.get(name) ?? '') ? said(name) : undefined;
  return {
    list,
    // Asked without the spaces at its ends, which stay in the address: the box is written from there,
    // and would lose the space of a name typed with a pause after its first word.
    search: sp.get('q')?.trim() || undefined,
    nationality: choice('nationality'),
    country: choice('country'),
    caseNo: choice('caseNo'),
    decisionNo: choice('decisionNo'),
    from: day('from'),
    to: day('to'),
    owner: said('owner'),
    ...orderInAddress(sp),
  };
};

/** Is anything narrowing the list? The order is not a filter, and neither is which list it is. */
export const narrows = ({
  list: _list,
  sortBy: _by,
  sortDir: _dir,
  ...rest
}: EntryFilters): boolean => Object.values(rest).some((value) => value !== undefined);

/** What a column is called: `name` is the person's, the entity's or the company's. */
export const fieldLabelKey = (list: ComplianceList, field: ComplianceEntryField): string =>
  field === 'name' ? `compliance.lists.name.${list}` : `compliance.lists.field.${field}`;

const NUMBER_FIELDS: ReadonlySet<ComplianceEntryField> = new Set(['nationalId', 'passport']);
/**
 * Whether a cell is a document's number, read left to right in any language: the stars that hide its
 * digits would otherwise move to their other side. The lists as published write a date of birth in
 * words where a number is not known, and that is a sentence like any other.
 */
export const readsLeftToRight = (field: ComplianceEntryField, value: string): boolean =>
  NUMBER_FIELDS.has(field) && !/\p{Script=Arabic}/u.test(value);

/** The columns a sentence is written in: they wrap in the table and take a box of lines in the form. */
const PROSE_FIELDS: ReadonlySet<ComplianceEntryField> = new Set(['address', 'gazette', 'updates']);
export const isProse = (field: ComplianceEntryField): boolean => PROSE_FIELDS.has(field);

/**
 * Whether a cell is typed in a box of several lines: the prose, the publishing date with its later
 * extensions each on a line, and any cell that already holds lines — a one-line box would join them
 * the moment it was typed in.
 */
export const takesLines = (
  field: ComplianceEntryField,
  value: string | null | undefined,
): boolean => isProse(field) || field === 'publishedOn' || (value ?? '').includes('\n');

/** What an edit sends: the cells whose text changed, an emptied one as null; null when none did. */
export const changedCells = (
  list: ComplianceList,
  before: ComplianceEntryValues,
  typed: ComplianceEntryValues,
): ComplianceEntryValues | null => {
  const changes: ComplianceEntryValues = {};
  for (const field of COMPLIANCE_LIST_FIELDS[list]) {
    if (typed[field] === undefined) continue;
    const next = tidyComplianceText(typed[field] ?? '') || null;
    if (next !== (before[field] ?? null)) changes[field] = next;
  }
  return Object.keys(changes).length === 0 ? null : changes;
};

/**
 * What of the boxes goes on over a row somebody else saved meanwhile: those this person changed. A
 * box typed in and put back holds the text of the row as it was, and kept it would undo theirs.
 */
export const carriedCells = (
  list: ComplianceList,
  before: ComplianceEntryValues,
  typed: ComplianceEntryValues,
): ComplianceEntryValues => {
  const changed = changedCells(list, before, typed) ?? {};
  return Object.fromEntries(Object.entries(typed).filter(([field]) => field in changed));
};

/**
 * The empty workbook a person fills: the three sheets, each under the headings an upload reads. Its
 * columns are text, so that Excel leaves «8-2017» and «1/2/2018» as they are typed.
 */
export const emptyWorkbook = (): XlsxSheet[] =>
  COMPLIANCE_LISTS.map((list) => ({
    name: COMPLIANCE_LIST_SHEET_NAMES[list],
    serialHeader: 'م',
    header: COMPLIANCE_LIST_FIELDS[list].map(
      (field) => COMPLIANCE_LIST_HEADINGS[list][field]?.[0] ?? field,
    ),
    rows: [],
    look: { textColumns: true },
  }));
