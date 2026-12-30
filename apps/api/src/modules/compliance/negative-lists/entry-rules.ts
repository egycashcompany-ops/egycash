// The negative lists' pure rules (compliance-negative-lists-design.md §2-§5), apart from any
// database so they can be tested alone.
import {
  COMPLIANCE_CHOICE_FIELDS,
  COMPLIANCE_DATED_FIELDS,
  COMPLIANCE_DEPARTMENT_OWNER,
  COMPLIANCE_LIST_FIELDS,
  ErrorCodes,
  complianceDaysIn,
  complianceEntryKey,
  complianceSearchText,
  complianceSearchWords,
  complianceValueKey,
  type ComplianceEntryProblem,
  type ComplianceEntryValues,
  type ComplianceList,
  type PrintComplianceEntriesQuery,
} from '@ecms/contracts';
import { Types, type QueryFilter } from 'mongoose';
import { AppError, ValidationError } from '../../../shared/errors';
import { type ComplianceEntryDoc } from './entry.model';

/**
 * Whose rows a caller works with. The responsible person sees every row, and what they enter is the
 * department's (`ownerEmployeeId` null); anyone else sees, enters and changes their own alone.
 */
export type EntryReach =
  { all: true; ownerEmployeeId: null } | { all: false; ownerEmployeeId: string };

const ownerId = (reach: EntryReach): Types.ObjectId | null =>
  reach.ownerEmployeeId === null ? null : new Types.ObjectId(reach.ownerEmployeeId);

/** The rows of one folder the caller may see. */
export const visibleRows = (
  folderId: string,
  reach: EntryReach,
): QueryFilter<ComplianceEntryDoc> => ({
  folderId: new Types.ObjectId(folderId),
  ...(reach.all ? {} : { ownerEmployeeId: ownerId(reach) }),
});

/**
 * The rows of one list that are the WRITER's own: what a new row is compared with, and what an
 * upload updates. For the responsible person those are the department's, never a person's.
 */
export const ownRows = (
  folderId: string,
  list: ComplianceList,
  reach: EntryReach,
): QueryFilter<ComplianceEntryDoc> => ({
  folderId: new Types.ObjectId(folderId),
  list,
  ownerEmployeeId: ownerId(reach),
});

/** A row's cells as they are stored: the list's own columns, an empty one null. */
export const storedValues = (
  list: ComplianceList,
  values: ComplianceEntryValues,
): ComplianceEntryValues =>
  Object.fromEntries(COMPLIANCE_LIST_FIELDS[list].map((field) => [field, values[field] ?? null]));

/** Everything a write stores for these cells: the cells, and what is read out of them. */
export const entryFacts = (
  list: ComplianceList,
  cells: ComplianceEntryValues,
): Pick<
  ComplianceEntryDoc,
  'values' | 'key' | 'nameKey' | 'searchText' | 'days' | 'firstDay' | 'choices'
> => {
  const values = storedValues(list, cells);
  const days = [
    ...new Set(COMPLIANCE_DATED_FIELDS.flatMap((field) => complianceDaysIn(values[field]))),
  ].sort();
  return {
    values,
    key: complianceEntryKey(list, values),
    nameKey: complianceValueKey(values.name),
    searchText: complianceSearchText(list, values),
    days,
    firstDay: days[0] ?? null,
    choices: Object.fromEntries(
      COMPLIANCE_CHOICE_FIELDS.map((field) => [field, complianceValueKey(values[field]) || null]),
    ),
  };
};

/** Digits as a cell may write them, on whichever keyboard: «4», «٤» or «۴». */
const anyDigits = (digits: string): string =>
  [...digits]
    .map((digit) => {
      const n = Number(digit);
      return `[${digit}${String.fromCharCode(0x0660 + n)}${String.fromCharCode(0x06f0 + n)}]`;
    })
    .join('');

/**
 * A national number whose middle the list hides — stars and the last four digits, or the first four
 * and stars — as a pattern a whole number is looked for by. Null for a word that is not one: the
 * visible digits alone say «maybe», and only a full number can say that much.
 */
export const maskedIdPattern = (word: string): string | null =>
  /^\d{14}$/.test(word)
    ? `^(?:\\*+${anyDigits(word.slice(-4))}|${anyDigits(word.slice(0, 4))}\\*+)$`
    : null;

/** One word of a search: somewhere in the row's text, or a hidden national number that could be it. */
const holdsWord = (word: string): QueryFilter<ComplianceEntryDoc> => {
  // A word is letters and digits only (`complianceSearchWords`), so it is no pattern of its own.
  const inText = { searchText: { $regex: word } };
  const masked = maskedIdPattern(word);
  return (
    masked === null ? inText : { $or: [inText, { 'values.nationalId': { $regex: masked } }] }
  ) as QueryFilter<ComplianceEntryDoc>;
};

/** What a list's filters ask, over the rows the caller may see — which no filter can widen. */
export const entryFilter = (
  folderId: string,
  reach: EntryReach,
  query: PrintComplianceEntriesQuery,
): QueryFilter<ComplianceEntryDoc> => {
  const words = complianceSearchWords(query.search ?? '');
  const clauses: Record<string, unknown>[] = words.map(
    (word) => holdsWord(word) as Record<string, unknown>,
  );
  // Asked for something no row can hold — stars, a dash — the list is empty, never the whole of it.
  if (words.length === 0 && (query.search ?? '').trim() !== '') clauses.push({ _id: { $in: [] } });
  for (const field of COMPLIANCE_CHOICE_FIELDS) {
    const key = query[field];
    if (key !== undefined) clauses.push({ [`choices.${field}`]: key });
  }
  if (query.from !== undefined || query.to !== undefined) {
    clauses.push({
      days: {
        $elemMatch: {
          ...(query.from === undefined ? {} : { $gte: query.from }),
          ...(query.to === undefined ? {} : { $lte: query.to }),
        },
      },
    });
  }
  if (reach.all && query.owner !== undefined) {
    clauses.push({
      ownerEmployeeId:
        query.owner === COMPLIANCE_DEPARTMENT_OWNER ? null : new Types.ObjectId(query.owner),
    });
  }
  return {
    ...visibleRows(folderId, reach),
    list: query.list,
    ...(clauses.length === 0 ? {} : { $and: clauses }),
  } as QueryFilter<ComplianceEntryDoc>;
};

/** The stored field each order reads. */
export const ENTRY_SORT_FIELD = {
  name: 'nameKey',
  day: 'firstDay',
  createdAt: 'createdAt',
} as const;

/** 400 — cells that cannot be saved, one detail per cell. */
export const cellsRefused = (
  problems: readonly { field: string; problem: ComplianceEntryProblem }[],
): ValidationError =>
  new ValidationError(
    problems.map(({ field, problem }) => ({
      field: `values.${field}`,
      code: problem,
      message: problem,
    })),
  );

/** 409 — the writer's own rows already have this one. */
export const entryDuplicate = (): AppError =>
  new AppError(ErrorCodes.COMPLIANCE_ENTRY_DUPLICATE, 409, 'the list already has this row', {
    details: [{ field: 'name', code: 'duplicate', message: 'the list already has this row' }],
  });
