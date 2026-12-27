// The stock adjustment's state machine (P5 plan §7.3) — PURE: no database, no clock, no request. The
// whole table ships at once (P5.3a), so every slice after it reads one table; an act of a record joins
// `STOCK_ADJUSTMENT_ACTS` with the slice that ships its route.
//
//   — → draft ──submit──▶ pendingApproval ──decide──▶ posted
//        ▲ │                 │   │   └────decide──▶ rejected
//        │ │                 │   │
//        └─┼─────return──────┘   │
//          └──cancel─────────────┴──▶ cancelled
//
// There is no `approved` status between the last decision and the stock: the decision that settles the
// chain posts, in one transaction, or neither happens.
import {
  ADJ_APPROVAL_PENDING,
  ADJ_CANCELLABLE,
  ADJ_CONTENT_EDITABLE,
  ADJ_TAKES_SIGNED_COPY,
  type AdministrationStockAdjustmentAction,
  type AdministrationStockAdjustmentStatus,
} from '@ecms/contracts';
import { APPROVAL_OVERRIDE } from '../../shared/chain-acts';
import { statusesWhere, type ActDef, type TransitionTable } from '../../shared/lifecycle';

/** The table's actions: the dispatch keys, the audit mapping (design §10.2). */
export type StockAdjustmentTransitionAction = 'create' | 'submit' | 'decide' | 'return' | 'cancel';

const CREATE = 'administrationStockAdjustment.create';
const APPROVE = 'administrationStockAdjustment.approve';
const VIEW = 'administrationStockAdjustment.view';

/** The plan's rows, in its order. */
export const STOCK_ADJUSTMENT_TRANSITIONS: TransitionTable<
  AdministrationStockAdjustmentStatus,
  StockAdjustmentTransitionAction
> = [
  { action: 'create', from: null, to: 'draft', permission: CREATE },
  // Numbered; what it holds is fixed from here.
  {
    action: 'submit',
    from: 'draft',
    to: 'pendingApproval',
    permission: CREATE,
    stamps: 'submitted',
  },
  // The decision that settles the chain moves the stock. A rejection is final; a return amends.
  {
    action: 'decide',
    from: 'pendingApproval',
    to: 'posted',
    permission: APPROVE,
    substitute: APPROVAL_OVERRIDE,
    stamps: 'posted',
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
  // A draft that never took a number needs no reason: once numbered it does, by rule. After a
  // submission the reason is the row's own.
  { action: 'cancel', from: 'draft', to: 'cancelled', permission: CREATE, stamps: 'cancelled' },
  {
    action: 'cancel',
    from: 'pendingApproval',
    to: 'cancelled',
    permission: CREATE,
    stamps: 'cancelled',
    requiresReason: true,
  },
];

/** The acts a record may offer (P5 plan §4.4), each with the guard set its write starts from. */
export const STOCK_ADJUSTMENT_ACTS: readonly ActDef<
  AdministrationStockAdjustmentStatus,
  AdministrationStockAdjustmentAction
>[] = [
  { key: 'edit', from: statusesWhere(ADJ_CONTENT_EDITABLE) },
  { key: 'submit', from: statusesWhere(ADJ_CONTENT_EDITABLE) },
  { key: 'decide', from: statusesWhere(ADJ_APPROVAL_PENDING) },
  { key: 'return', from: statusesWhere(ADJ_APPROVAL_PENDING) },
  { key: 'print', from: statusesWhere(ADJ_TAKES_SIGNED_COPY) },
  { key: 'signedCopy', from: statusesWhere(ADJ_TAKES_SIGNED_COPY) },
  { key: 'cancel', from: statusesWhere(ADJ_CANCELLABLE) },
];

/**
 * The key each act of the record runs under; a decision's and a return's may be stood in for by the
 * platform's override (`shared/chain-acts.ts`).
 */
export const STOCK_ADJUSTMENT_ACT_KEYS: Readonly<
  Record<AdministrationStockAdjustmentAction, string>
> = {
  edit: CREATE,
  submit: CREATE,
  decide: APPROVE,
  return: APPROVE,
  print: VIEW,
  signedCopy: CREATE,
  cancel: CREATE,
};
