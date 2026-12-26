// The purchase order's state machine (design §5.6; P4 plan §7.2) — PURE: no database, no clock, no
// request. The whole table ships at once (P4.4), its thirteen rows and their keys, so every slice
// after it reads one table; an act of a record joins `PURCHASE_ORDER_ACTS` with the slice that ships
// its route.
//
//   — → draft ──submit──▶ pendingApproval ──decide──▶ approved ──issue──▶ issued ──▶ closed
//        ▲ │                 │   │   └───decide──▶ rejected │                │  ◀──────┘
//        │ │                 │   │                          │                │
//        └─┼────return───────┘   │                          │                │
//          └──cancel─────────────┴──────────────────────────┴────────────────┴──▶ cancelled
//
// Two rows are no route's (`purchase-order-receiving.ts`): the close of what fully arrived, inside the
// posting of its last goods receipt, and the reopening, inside the return of one entered in error.
import {
  PO_APPROVAL_PENDING,
  PO_CANCELLABLE,
  PO_CONTENT_EDITABLE,
  PO_ISSUABLE,
  PO_PRINTS_RECORD,
  PO_RECEIVABLE,
  PO_REMAINDER_CANCELLABLE,
  PO_TAKES_SIGNED_COPY,
  type AdministrationPurchaseOrderAction,
  type AdministrationPurchaseOrderStatus,
} from '@ecms/contracts';
import { APPROVAL_OVERRIDE } from '../../shared/chain-acts';
import { statusesWhere, type ActDef, type TransitionTable } from '../../shared/lifecycle';

/** The table's actions: the dispatch keys, the audit mapping (design §10.2). */
export type PurchaseOrderTransitionAction =
  | 'create'
  | 'submit'
  | 'decide'
  | 'return'
  | 'issue'
  | 'receive'
  | 'shortClose'
  | 'cancel'
  | 'reopen';

const CREATE = 'administrationPurchaseOrder.create';
const EDIT = 'administrationPurchaseOrder.edit';
const APPROVE = 'administrationPurchaseOrder.approve';
const PRINT = 'administrationPurchaseOrder.print';
const ISSUE = 'administrationPurchaseOrder.issue';
const CLOSE = 'administrationPurchaseOrder.close';

/** Design §5.6's rows, in its order. */
export const PURCHASE_ORDER_TRANSITIONS: TransitionTable<
  AdministrationPurchaseOrderStatus,
  PurchaseOrderTransitionAction
> = [
  // PO1. From an RFQ's award, at its prices (OD-27 A).
  { action: 'create', from: null, to: 'draft', permission: CREATE },
  // PO2. Numbered, and its quantities claimed; its content is fixed from here.
  {
    action: 'submit',
    from: 'draft',
    to: 'pendingApproval',
    permission: CREATE,
    stamps: 'submitted',
  },
  // PO3–PO5. On the chain of its band. A rejection is final; a return amends (OD-72 B).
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
  {
    action: 'return',
    from: 'pendingApproval',
    to: 'draft',
    permission: APPROVE,
    substitute: APPROVAL_OVERRIDE,
    stamps: 'returned',
    requiresReason: true,
  },
  // PO6. Sent to the supplier.
  { action: 'issue', from: 'approved', to: 'issued', permission: ISSUE, stamps: 'issued' },
  // PO7, PO8. Closed by the receipt that completes it, or short, once a receipt was posted on it.
  {
    action: 'receive',
    from: 'issued',
    to: 'closed',
    permission: null,
    stamps: 'closed',
    system: true,
  },
  {
    action: 'shortClose',
    from: 'issued',
    to: 'closed',
    permission: CLOSE,
    stamps: 'closed',
    requiresReason: true,
  },
  // PO9–PO12. A draft that never took a number tells nobody, and needs no reason: once numbered it
  // does, by rule. After a submission the reason is the row's own.
  { action: 'cancel', from: 'draft', to: 'cancelled', permission: CLOSE, stamps: 'cancelled' },
  {
    action: 'cancel',
    from: 'pendingApproval',
    to: 'cancelled',
    permission: CLOSE,
    stamps: 'cancelled',
    requiresReason: true,
  },
  {
    action: 'cancel',
    from: 'approved',
    to: 'cancelled',
    permission: CLOSE,
    stamps: 'cancelled',
    requiresReason: true,
  },
  {
    action: 'cancel',
    from: 'issued',
    to: 'cancelled',
    permission: CLOSE,
    stamps: 'cancelled',
    requiresReason: true,
  },
  // PO13. A receipt keyed in error is reversed, and the order waits for its goods again.
  { action: 'reopen', from: 'closed', to: 'issued', permission: null, system: true },
];

/** The acts a record may offer (P4 plan §4.4), each with the guard set its write starts from. */
export const PURCHASE_ORDER_ACTS: readonly ActDef<
  AdministrationPurchaseOrderStatus,
  AdministrationPurchaseOrderAction
>[] = [
  { key: 'edit', from: statusesWhere(PO_CONTENT_EDITABLE) },
  { key: 'submit', from: statusesWhere(PO_CONTENT_EDITABLE) },
  { key: 'decide', from: statusesWhere(PO_APPROVAL_PENDING) },
  { key: 'return', from: statusesWhere(PO_APPROVAL_PENDING) },
  // A preview until the chain settles, then the paper; `printsAs` says which cancelled order has one.
  {
    key: 'print',
    from: [
      ...statusesWhere(PO_CONTENT_EDITABLE),
      ...statusesWhere(PO_APPROVAL_PENDING),
      ...statusesWhere(PO_PRINTS_RECORD),
    ],
  },
  { key: 'issue', from: statusesWhere(PO_ISSUABLE) },
  // Its withdrawal, from fewer statuses, is the copy's own act on the screen.
  { key: 'signedCopy', from: statusesWhere(PO_TAKES_SIGNED_COPY) },
  { key: 'cancel', from: statusesWhere(PO_CANCELLABLE) },
  // The short-close, offered in the cancel's place once a goods receipt was posted on the order.
  { key: 'close', from: statusesWhere(PO_RECEIVABLE) },
  // A part of it, the order staying where it is; `hasRemainder` says whether there is a part.
  { key: 'cancelRemainder', from: statusesWhere(PO_REMAINDER_CANCELLABLE) },
];

/** The key each act of the record runs under. */
export const PURCHASE_ORDER_ACT_KEYS: Readonly<Record<AdministrationPurchaseOrderAction, string>> =
  {
    edit: EDIT,
    submit: CREATE,
    decide: APPROVE,
    return: APPROVE,
    print: PRINT,
    issue: ISSUE,
    signedCopy: ISSUE,
    cancel: CLOSE,
    close: CLOSE,
    cancelRemainder: CLOSE,
  };
