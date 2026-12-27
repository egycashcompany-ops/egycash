// What every master register of the module does the same way — units, categories, items,
// warehouses and suppliers — written once so the five cannot drift apart: the answer to a
// duplicate (design §5.15), a stale edit's (§19.3), the audit verb of each act (§10.2) and the
// text search (§19.4).
// Each feature keeps what is its own: its checks, its literal entity ref, its snapshot, its signal.
//
// The rules themselves are shared code since Marketing needed them (`shared/base/master-data.ts`);
// the module's refusal, its field names and its search stay here.
import {
  ErrorCodes,
  foldName,
  type AdministrationDuplicateField,
  type AdministrationQuotationDuplicateField,
} from '@ecms/contracts';
import {
  assertNotTaken as assertFieldNotTaken,
  explainDuplicate as explainDuplicateField,
  type TakenField as TakenFieldOf,
} from '../../../shared/base/master-data';
import { AppError } from '../../../shared/errors';

export {
  MASTER_DATA_AUDIT_ACTION,
  assertCurrentVersion,
  isDuplicateWrite,
  masterDataEditAct,
  needsExplicitSignal,
  type MasterDataAct,
} from '../../../shared/base/master-data';

// ── Duplicates ──────────────────────────────────────────────────────────────

/** What a live row may hold already: a master row's field, or what a quotation takes. */
type DuplicateField = AdministrationDuplicateField | AdministrationQuotationDuplicateField;

/**
 * The module's 409 (RK-23). A quotation's recording answers the same way for its supplier and its
 * file (P3 plan §1.4 item 11).
 */
export const duplicateRefusal = (field: DuplicateField): AppError =>
  new AppError(
    ErrorCodes.ADMINISTRATION_DUPLICATE,
    409,
    `another live row already holds this ${field}`,
    { details: [{ field, code: 'duplicate', message: `the ${field} is taken` }] },
  );

/** A register's own question, "which field would this write take from a live row?" */
export type TakenField = TakenFieldOf<DuplicateField>;

/** The early answer: refuse before writing when a live row already holds the name or the code. */
export const assertNotTaken = (taken: TakenField): Promise<void> =>
  assertFieldNotTaken(taken, duplicateRefusal);

/** What to throw after a failed write: the module's 409 when a unique index refused it. */
export const explainDuplicate = (error: unknown, taken: TakenField): Promise<unknown> =>
  explainDuplicateField(error, taken, duplicateRefusal);

// ── Search ──────────────────────────────────────────────────────────────────

/**
 * What a gap of a search matches: any run of blanks and control characters. The contract reads such a
 * character as a space (`administrationSearch`), while a stored name may hold it: a field keeps the tab
 * of two cells pasted from a sheet.
 */
const GAP = '[\\s\\x00-\\x1f\\x7f-\\x9f]+';

/** Text as a regular expression matches it, literal but for its gaps: every search of the module. */
export const escapeRegExp = (text: string): string =>
  text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ +/g, GAP);

/**
 * A register's `search`, server-side (ADR-019 rule 5): the text as typed, case ignored, for codes
 * and names — and folded, for the stored `nameKey`, so «قطعه» finds «قطعة», the two spellings the
 * unique index already treats as one. Null when there is nothing to search for.
 */
export const searchPatterns = (
  search: string | undefined,
): { typed: RegExp; folded: RegExp | null } | null => {
  if (search === undefined || search === '') return null;
  const folded = foldName(search);
  return {
    typed: new RegExp(escapeRegExp(search), 'i'),
    folded: folded === '' ? null : new RegExp(escapeRegExp(folded)),
  };
};

/**
 * The `$or` a register's list filters on — its code, both names and the folded key, and any field
 * of its own the text is matched against as typed (an item's barcode) — or null when nothing is
 * searched.
 */
export const masterSearchClause = (
  search: string | undefined,
  alsoTyped: readonly string[] = [],
): Record<string, RegExp>[] | null => {
  const patterns = searchPatterns(search);
  if (patterns === null) return null;
  return [
    { code: patterns.typed },
    { 'name.ar': patterns.typed },
    { 'name.en': patterns.typed },
    ...(patterns.folded === null ? [] : [{ nameKey: patterns.folded }]),
    ...alsoTyped.map((field) => ({ [field]: patterns.typed })),
  ];
};
