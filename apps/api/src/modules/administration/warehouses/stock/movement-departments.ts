// "Which department asked for these goods?" (P6 plan §7.11) — asked of a stock issue's movements and of a
// stock return's, by an item's card and by the movements' file. Consumption is counted by that department
// (OD-41 A), and a movement keeps none.
//
// The ledger imports no document, so the question is inverted as "what went back of this receipt?" is
// (`goods-receipt-returns.ts`): this file holds the reader that each of the two features registers as it
// loads, and nothing is known of a kind while nobody has.
import type { AdministrationStockDocumentKind, LocalizedString } from '@ecms/contracts';
import type { Types } from 'mongoose';

/** The documents that move goods for a department. */
export const DEPARTMENT_DOCUMENT_KINDS = [
  'stockIssue',
  'stockReturn',
] as const satisfies readonly AdministrationStockDocumentKind[];
type DepartmentDocumentKind = (typeof DEPARTMENT_DOCUMENT_KINDS)[number];

/** A document, and the department that asked, as the document holds its name. */
export interface DocumentDepartment {
  _id: Types.ObjectId;
  department: { departmentName: LocalizedString | null };
}

/**
 * The documents of `ids`, whoever asks. NO SCOPE: the movements that cite them were found within the reader's,
 * in the stores that the documents are of.
 */
export type MovementDepartmentReader = (
  ids: readonly string[],
) => Promise<readonly DocumentDepartment[]>;

/** What asked for the goods of each document, by the document's id. One whose department has no name is absent. */
export type MovementDepartments = ReadonlyMap<string, LocalizedString>;

const nobody: MovementDepartmentReader = () => Promise.resolve([]);
const readers: Record<DepartmentDocumentKind, MovementDepartmentReader> = {
  stockIssue: nobody,
  stockReturn: nobody,
};

/** Called once for each kind, at module load, by the feature that writes its documents. */
export const registerMovementDepartmentReader = (
  kind: DepartmentDocumentKind,
  reader: MovementDepartmentReader,
): void => {
  readers[kind] = reader;
};

/**
 * The departments of the documents that `cited` names by their kind: each kind asked once, and one of which
 * nothing is cited not at all. A reader that fails, fails the read: an empty cell would say "no department".
 */
export const departmentsOfMovements = async (
  cited: Readonly<Record<DepartmentDocumentKind, readonly string[]>>,
): Promise<MovementDepartments> => {
  const found = await Promise.all(
    DEPARTMENT_DOCUMENT_KINDS.map((kind) =>
      cited[kind].length === 0 ? [] : readers[kind](cited[kind]),
    ),
  );
  return new Map(
    found
      .flat()
      .flatMap(({ _id, department: { departmentName } }) =>
        departmentName === null ? [] : [[String(_id), departmentName] as const],
      ),
  );
};
