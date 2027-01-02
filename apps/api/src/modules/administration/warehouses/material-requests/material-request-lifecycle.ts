// The material request's state machine (P6 plan §7.2) — PURE: no database, no clock, no request. Its nine
// rows are the purchase request's, under this document's own keys, and they ship whole with the draft, so
// that each later slice reads one table.
//
//   — → draft ──submit──▶ pendingApproval ──decide──▶ approved ──(system)──▶ closed
//        ▲  │                  │  │                      │
//        │  └──cancel─▶ cancelled ◀──cancel───────────────┘
//        └────return───────────┘  └──decide──▶ rejected
//
// Nothing leaves `rejected`, `cancelled` or `closed`: goods that come back never open a request again. What
// is left of an approved request is cancelled in place, which closes it when nothing remains.
import {
  MR_ISSUABLE,
  type AdministrationMaterialRequestRemainderDoor,
  type AdministrationMaterialRequestStatus,
} from '@ecms/contracts';
import { APPROVAL_OVERRIDE } from '../../shared/chain-acts';
import { statusesWhere, type ActDef, type TransitionTable } from '../../shared/lifecycle';

/** The table's actions: the dispatch keys, and the audit's mapping. */
export type MaterialRequestAction = 'create' | 'submit' | 'decide' | 'return' | 'cancel' | 'close';

const VIEW = 'administrationMaterialRequest.view';
const CREATE = 'administrationMaterialRequest.create';
const EDIT = 'administrationMaterialRequest.edit';
const APPROVE = 'administrationMaterialRequest.approve';
const CANCEL = 'administrationMaterialRequest.cancel';
/** The stock issue's own key, over the store's branch: whoever keeps the store gives the request out. */
const ISSUE = 'administrationStockIssue.create';

/** The nine rows, in the plan's order. */
export const MATERIAL_REQUEST_TRANSITIONS: TransitionTable<
  AdministrationMaterialRequestStatus,
  MaterialRequestAction
> = [
  { action: 'create', from: null, to: 'draft', permission: CREATE },
  {
    action: 'submit',
    from: 'draft',
    to: 'pendingApproval',
    permission: CREATE,
    stamps: 'submitted',
  },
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
  // A draft's cancel needs its reason only once it carries a number (`reasonRequired`).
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
  // Inside the act that settles the last of it: an issue, or the cancel of what is left.
  {
    action: 'close',
    from: 'approved',
    to: 'closed',
    permission: null,
    system: true,
    stamps: 'closed',
  },
];

/**
 * The acts a record offers, each with the statuses it starts from: a draft's edit, which has no row, the
 * rows above, a rung that does not settle the chain among the decisions, the cancel of what is left, which
 * keeps the status while something is, and the issue of it, which begins a document of its own.
 */
export const MATERIAL_REQUEST_ACTS: readonly ActDef<
  AdministrationMaterialRequestStatus,
  'edit' | 'submit' | 'decide' | 'return' | 'cancel' | 'cancelRemainder' | 'withdraw' | 'issue'
>[] = [
  { key: 'edit', from: ['draft'] },
  { key: 'submit', from: ['draft'] },
  { key: 'decide', from: ['pendingApproval'] },
  { key: 'return', from: ['pendingApproval'] },
  { key: 'cancel', from: ['draft', 'pendingApproval', 'approved'] },
  { key: 'cancelRemainder', from: statusesWhere(MR_ISSUABLE) },
  { key: 'withdraw', from: ['draft', 'pendingApproval'] },
  { key: 'issue', from: statusesWhere(MR_ISSUABLE) },
];

/**
 * The two keys that end what is left of a request, by whose act it then is (P6 plan §7.5): whoever may cancel
 * the department's requests is asked first, and then whoever keeps the store.
 */
export const MATERIAL_REQUEST_REMAINDER_KEYS = {
  department: CANCEL,
  keeper: ISSUE,
} as const satisfies Record<AdministrationMaterialRequestRemainderDoor, string>;

/**
 * The key each act of the record runs under, which `availableActions` names. What is left of it has two, and
 * runs under the one that reached it.
 */
export const MATERIAL_REQUEST_ACT_KEYS = {
  edit: EDIT,
  submit: CREATE,
  decide: APPROVE,
  return: APPROVE,
  cancel: CANCEL,
  withdraw: VIEW,
  issue: ISSUE,
} as const;
