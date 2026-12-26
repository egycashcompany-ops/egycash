// "Does this warehouse hold stock, or does a document not yet ended name it?" (design §3.6) —
// asked by a warehouse's retirement (OD-70 B), answered by the features that put things in it.
//
// The question runs against the import direction: the stock ledger (P5) and every document that
// names a warehouse import this feature, so this feature cannot import them back without closing a
// cycle. It is inverted instead, as HR recruitment's engine inverts its stage bindings: this file
// owns a small registry, and each answering feature registers its checker at module load. The first
// is the purchase order (P4.4), for the warehouses its lines are delivered to; the ledger answers from
// P5.2, and the documents that move stock with their slices.
//
// THE DOCUMENTS ARE ASKED FIRST, AND THE STOCK AFTER THEM. A posting ends its document and brings the
// stock in at one instant. Asked together, or in the other order, the stock could answer "none" just
// before that instant and the documents "none" just after it, and a store with goods in it would retire.
import {
  ADMINISTRATION_DEACTIVATION_PROBLEMS,
  type AdministrationDeactivationProblem,
} from '@ecms/contracts';

/** Whether one feature holds a warehouse now. */
export type WarehouseHoldChecker = (warehouseId: string) => Promise<boolean>;

const checkers: Record<AdministrationDeactivationProblem, WarehouseHoldChecker[]> = {
  openDocument: [],
  holdsStock: [],
};

/** The order they are asked in, each only once the one before has answered. */
const ASKED = [
  'openDocument',
  'holdsStock',
] as const satisfies readonly AdministrationDeactivationProblem[];

/** Called once, at module load, by each feature that can hold a warehouse, with the word it answers. */
export const registerWarehouseHoldChecker = (
  hold: AdministrationDeactivationProblem,
  checker: WarehouseHoldChecker,
): void => {
  checkers[hold].push(checker);
};

/** What holds this warehouse now, each hold once, in the vocabulary's order: none, unregistered. */
export const warehouseHolds = async (
  warehouseId: string,
): Promise<AdministrationDeactivationProblem[]> => {
  const held = new Set<AdministrationDeactivationProblem>();
  for (const hold of ASKED) {
    const answers = await Promise.all(checkers[hold].map((checker) => checker(warehouseId)));
    if (answers.includes(true)) held.add(hold);
  }
  return ADMINISTRATION_DEACTIVATION_PROBLEMS.filter((hold) => held.has(hold));
};
