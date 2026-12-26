// The purchase request's state machine (design §5.4; P2 plan §7) — PURE: no database, no clock,
// no request. The whole table ships at once (P2.2), its nine edges and their keys, so every slice
// after it reads one table, and the record's `availableActions` is computed from all of it: from
// P2.2 to P2.4 a record can list an act whose route a later slice mounts, which no screen reads
// before P2.W1. Beside the table, its guards: `submitProblem`, `cancelProblem`, `closeCondition`
// and `orderStatusOf`. Once something on an approved request is ordered, it is no longer cancelled:
// only what is left of it is (OD-28 A), an act in place, which closes the request when it settles the
// last of it (P4 plan §7.7; P5 plan §7.11).
//
//   — → draft ──submit──▶ pendingApproval ──decide──▶ approved ──(system)──▶ closed
//        ▲  │                  │  │                      │
//        │  └──cancel─▶ cancelled ◀──cancel───────────────┘
//        └────return───────────┘  └──decide──▶ rejected
//
// THE DECISION'S KEYS. Rows 3 to 5 run under `.approve`, and `approval.override` stands in for it
// within its own reach (ADR-041 decision 6; P2 plan §1.2 item 19), so the row names one key and its
// platform substitute. THE CANCEL'S. Rows 6 and 7 are also the requester's own withdrawal, before
// a decision (OD-28.4 (i)): the route reads under `.view` and the service judges the ownership.
import {
  ErrorCodes,
  type AdministrationPurchaseRequestCancelProblem,
  type AdministrationPurchaseRequestOrderStatus,
  type AdministrationPurchaseRequestStatus,
  type AdministrationPurchaseRequestSubmitProblem,
} from '@ecms/contracts';
import { AppError } from '../../../../shared/errors';
import { APPROVAL_OVERRIDE } from '../../shared/chain-acts';
import { type ActDef, type TransitionDef, type TransitionTable } from '../../shared/lifecycle';

/** The table's actions: the dispatch keys, the audit mapping (design §10.2). */
export type PurchaseRequestAction = 'create' | 'submit' | 'decide' | 'return' | 'cancel' | 'close';

type Row = TransitionDef<AdministrationPurchaseRequestStatus, PurchaseRequestAction>;

const VIEW = 'administrationPurchaseRequest.view';
const CREATE = 'administrationPurchaseRequest.create';
const EDIT = 'administrationPurchaseRequest.edit';
const APPROVE = 'administrationPurchaseRequest.approve';
const CANCEL = 'administrationPurchaseRequest.cancel';

/** Design §5.4's nine rows, in its order. */
export const PURCHASE_REQUEST_TRANSITIONS: TransitionTable<
  AdministrationPurchaseRequestStatus,
  PurchaseRequestAction
> = [
  // 1. Raised by a department's focal point (OD-16 A).
  { action: 'create', from: null, to: 'draft', permission: CREATE },
  // 2. Numbered and pinned (OD-58 A; ADR-041 decision 4); stamped again by each round.
  {
    action: 'submit',
    from: 'draft',
    to: 'pendingApproval',
    permission: CREATE,
    stamps: 'submitted',
  },
  // 3, 4. The settling rung; which row the engine's answer picks is `decisionTransition`'s.
  {
    action: 'decide',
    from: 'pendingApproval',
    to: 'approved',
    permission: APPROVE,
    substitute: APPROVAL_OVERRIDE,
    stamps: 'approved',
    settledByApproval: true,
  },
  {
    action: 'decide',
    from: 'pendingApproval',
    to: 'rejected',
    permission: APPROVE,
    substitute: APPROVAL_OVERRIDE,
    stamps: 'rejected',
    requiresReason: true,
    settledByApproval: true,
  },
  // 5. A return for amendment (OD-72 B): the number kept, the round archived.
  {
    action: 'return',
    from: 'pendingApproval',
    to: 'draft',
    permission: APPROVE,
    substitute: APPROVAL_OVERRIDE,
    stamps: 'returned',
    requiresReason: true,
  },
  // 6–8. A cancel while nothing is ordered (OD-28 A); a draft's needs a reason only once it carries
  // a number (`reasonRequired`).
  {
    action: 'cancel',
    from: 'draft',
    to: 'cancelled',
    permission: CANCEL,
    stamps: 'cancelled',
    ownWithdrawal: true,
  },
  {
    action: 'cancel',
    from: 'pendingApproval',
    to: 'cancelled',
    permission: CANCEL,
    stamps: 'cancelled',
    requiresReason: true,
    ownWithdrawal: true,
  },
  {
    action: 'cancel',
    from: 'approved',
    to: 'cancelled',
    permission: CANCEL,
    stamps: 'cancelled',
    requiresReason: true,
  },
  // 9. Inside the act that completes `closeCondition`: the end of the last order that held some of it,
  // by its goods receipt or short, or the cancel of what is left of it.
  {
    action: 'close',
    from: 'approved',
    to: 'closed',
    permission: null,
    system: true,
    stamps: 'closed',
  },
];

/** The statuses the actions' rows start from, in table order, each once. */
const startsOf = (
  test: (row: Row) => boolean,
  inState: readonly AdministrationPurchaseRequestStatus[] = [],
): AdministrationPurchaseRequestStatus[] => [
  ...new Set([
    ...PURCHASE_REQUEST_TRANSITIONS.filter(test).flatMap((row) =>
      row.from === null ? [] : [row.from],
    ),
    ...inState,
  ]),
];

/**
 * The acts a record may offer (P2 plan §4.4), each with the statuses it starts from: the table's
 * rows, and the three in-state acts — a draft's edit, an intermediate rung's decision, and the
 * cancel of what is left of an approved request — which write the request and keep its status
 * (design §5.4, In-state), but where that cancel completes row 9. Of the two cancels a record offers
 * one, or neither (`purchaseRequestActions`).
 */
export const PURCHASE_REQUEST_ACTS: readonly ActDef<
  AdministrationPurchaseRequestStatus,
  'edit' | 'submit' | 'decide' | 'return' | 'cancel' | 'cancelRemainder' | 'withdraw'
>[] = [
  { key: 'edit', from: ['draft'] },
  { key: 'submit', from: startsOf((row) => row.action === 'submit') },
  { key: 'decide', from: startsOf((row) => row.action === 'decide', ['pendingApproval']) },
  { key: 'return', from: startsOf((row) => row.action === 'return') },
  { key: 'cancel', from: startsOf((row) => row.action === 'cancel') },
  { key: 'cancelRemainder', from: ['approved'] },
  { key: 'withdraw', from: startsOf((row) => row.ownWithdrawal === true) },
];

/** The key each act of the record runs under — the key `availableActions` names. */
export const PURCHASE_REQUEST_ACT_KEYS = {
  edit: EDIT,
  submit: CREATE,
  decide: APPROVE,
  return: APPROVE,
  cancel: CANCEL,
  cancelRemainder: CANCEL,
  withdraw: VIEW,
} as const;

/** What the engine answers a decision with (ADR-041 decision 2), as the host reads it. */
export type DecisionOutcome = 'pending' | 'unstaffed' | 'approved' | 'rejected';

/**
 * The row a decision takes — the one pure function that picks between rows 3 and 4 — or null for
 * an intermediate rung's decision, which keeps `pendingApproval` (in-state).
 */
export const decisionTransition = (outcome: DecisionOutcome): Row | null => {
  if (outcome !== 'approved' && outcome !== 'rejected') return null;
  return (
    PURCHASE_REQUEST_TRANSITIONS.find((row) => row.action === 'decide' && row.to === outcome) ??
    null
  );
};

/**
 * Whether the act on this row needs a reason (design §5.1.2 item 5): every row that always does,
 * and a draft's cancel once the draft carries a number — a returned request, whose number the
 * register still lists. An unnumbered draft's cancel ended nothing anybody saw.
 */
export const reasonRequired = (row: Row, request: { number: string | null }): boolean =>
  row.requiresReason === true ||
  (row.action === 'cancel' && row.from === 'draft' && request.number !== null);

/** What `submitProblem` reads of one line: its quantity, and its item as the catalog answers. */
export interface SubmitLineFacts {
  qty: number;
  item: { isActive: boolean } | null;
}

/**
 * Why this draft may not be submitted (design §5.4 row 2): no line; a quantity that is not above
 * 0; an item that no longer exists or is retired, judged as a new reference. The 422 names every
 * failed rule, or null when none fails.
 */
export const submitProblem = (lines: readonly SubmitLineFacts[]): AppError | null => {
  // Typed by the contract's vocabulary, so a code the web cannot read does not compile.
  const details: { field: string; code: AdministrationPurchaseRequestSubmitProblem }[] = [];
  if (lines.length === 0) details.push({ field: 'lines', code: 'noLines' });
  lines.forEach((line, i) => {
    if (!(line.qty > 0)) details.push({ field: `lines.${String(i)}.qty`, code: 'notPositive' });
    if (line.item === null)
      details.push({ field: `lines.${String(i)}.itemId`, code: 'itemMissing' });
    else if (!line.item.isActive) {
      details.push({ field: `lines.${String(i)}.itemId`, code: 'itemInactive' });
    }
  });
  if (details.length === 0) return null;
  const message = 'this purchase request cannot be submitted as it stands';
  return new AppError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 422, message, {
    details: details.map((detail) => ({ ...detail, message })),
  });
};

/** A line's counters, as the guards below read them. */
export interface LineCounters {
  qty: number;
  orderedQty: number;
  cancelledQty: number;
}

/**
 * Why an approved request may not be cancelled (design §5.4 row 8; OD-28 A): something on it is
 * ordered, so only its remainder may go. The binding guard is the cancel's own filter, every
 * `orderedQty` 0; this names the lines for the answer and, as `holdersOf` reads them, the orders
 * that hold each.
 */
export const cancelProblem = <L extends LineCounters>(
  lines: readonly L[],
  holdersOf: (line: L) => readonly string[] = () => [],
): AppError | null => {
  // Typed by the contract's vocabulary, as the submission's are.
  const code: AdministrationPurchaseRequestCancelProblem = 'ordered';
  const message = 'a purchase request with something ordered is closed by its remainder only';
  const ordered = lines.flatMap((line, i) => {
    if (line.orderedQty === 0) return [];
    const holders = holdersOf(line).join(', ');
    const field = `lines.${String(i)}.orderedQty`;
    return [{ field, code, message: holders === '' ? message : holders }];
  });
  if (ordered.length === 0) return null;
  return new AppError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 422, message, {
    details: ordered,
  });
};

/** What a line still asks for, once what was cut or cancelled of it is taken off. */
export const openQty = (line: LineCounters): number => line.qty - line.cancelledQty;

/**
 * A line's sourceable quantity: what is still to buy, what it asks for less what is ordered (P3
 * plan §7.7) — P4's plan calls it the line's open quantity. `openQty` alone would offer again what
 * an order already claimed.
 */
export const sourceableQty = (line: LineCounters): number => openQty(line) - line.orderedQty;

/**
 * Whether an approved request closes (design §5.4 row 9): every line ordered or cancelled in
 * full, and no citing purchase order still holding an open claim on it (§4.2.2).
 */
export const closeCondition = (facts: {
  lines: readonly LineCounters[];
  hasOpenClaim: boolean;
}): boolean => !facts.hasOpenClaim && facts.lines.every((line) => line.orderedQty >= openQty(line));

/**
 * The physical status (design §5.12), against qty − cancelled: nothing ordered, every line ordered
 * up to its open quantity, or between. A request with no line, or whose lines are all cut to
 * nothing and unordered, reads `notOrdered`.
 */
export const orderStatusOf = (
  lines: readonly LineCounters[],
): AdministrationPurchaseRequestOrderStatus => {
  const ordered = lines.reduce((sum, line) => sum + line.orderedQty, 0);
  if (ordered === 0) return 'notOrdered';
  return lines.every((line) => line.orderedQty >= openQty(line))
    ? 'fullyOrdered'
    : 'partiallyOrdered';
};
